import { readFileSync } from 'node:fs'
import {
  MAX_NEW_EXECUTIONS,
  auditQuestionLeakage,
  canonicalize,
  deepFreeze,
  evaluateCandidatesM0,
  freezePlan,
  prepareNeutralQuestion,
  sha256,
  validateFiveFields,
  verifyM0Trace,
  verifyTrustedNeutralQuestion
} from './m0-engine.mjs'
import { buildLeaveManualCard, validateLeaveManualCard } from './manual-card.mjs'
import {
  DecisionMemory,
  classifyLeaveVariationKey,
  evaluateCheckoutBranch,
  evaluateItemCountRecords,
  evaluateLeavePreview
} from './evidence-evaluator.mjs'

export const REQUIRED_CASE_IDS = [
  'case-1-checkout-unspecified',
  'case-2-leave-unspecified',
  'case-3-checkout-explicit',
  'case-4-min-items-negative-control'
]
export const REQUIRED_BRANCH_IDS = [1, 2, 3, 4, 5, 6]
export const REQUIRED_LEAVE_VARIATION_IDS = [
  'ready_working',
  'ready_calendar',
  'unfinished_loading',
  'empty_route',
  'control_missing_hr'
]

const canonicalEqual = (a, b) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b))
const sameStringSet = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b)) return false
  const sa = [...new Set(a)].sort()
  const sb = [...new Set(b)].sort()
  return sa.length === a.length && JSON.stringify(sa) === JSON.stringify(sb)
}

export function loadDefaultFixtures() {
  const casesData = JSON.parse(readFileSync(new URL('./inputs/cases.json', import.meta.url), 'utf8'))
  const recordsData = JSON.parse(readFileSync(new URL('./evaluator/records.json', import.meta.url), 'utf8'))
  return { casesData, recordsData }
}

export function validateFixtures(casesData, recordsData) {
  const errors = []
  if (!casesData || !Array.isArray(casesData.cases)) {
    errors.push('MISSING_CASES_ARRAY')
  } else {
    const ids = casesData.cases.map(c => c.caseId)
    const uniqueIds = new Set(ids)
    if (ids.length !== uniqueIds.size) errors.push('DUPLICATE_CASE_IDS')
    for (const reqId of REQUIRED_CASE_IDS) {
      if (!uniqueIds.has(reqId)) errors.push(`MISSING_REQUIRED_CASE:${reqId}`)
    }
    if (uniqueIds.size !== REQUIRED_CASE_IDS.length) {
      errors.push(`UNEXPECTED_CASE_COUNT:${uniqueIds.size}`)
    }
  }

  if (!recordsData || !Array.isArray(recordsData.checkoutBranches)) {
    errors.push('MISSING_CHECKOUT_BRANCHES')
  } else {
    const bIds = recordsData.checkoutBranches.map(b => b.branchId)
    const uniqueB = new Set(bIds)
    if (bIds.length !== uniqueB.size) errors.push('DUPLICATE_BRANCH_IDS')
    for (const reqB of REQUIRED_BRANCH_IDS) {
      if (!uniqueB.has(reqB)) errors.push(`MISSING_REQUIRED_BRANCH:${reqB}`)
    }
  }

  // Validate mandatory leave preview variations and variationKeys (#23 P1.1 & P1.3)
  if (!recordsData || !Array.isArray(recordsData.leaveBranches)) {
    errors.push('MISSING_LEAVE_BRANCHES')
  } else {
    const lvIds = recordsData.leaveBranches.map(b => b.variationId)
    const uniqueLv = new Set(lvIds)
    if (lvIds.length !== uniqueLv.size) errors.push('DUPLICATE_LEAVE_VARIATION_IDS')
    const vKeys = recordsData.keys?.['case-2-leave-unspecified']?.variationKeys || {}
    for (const reqLv of REQUIRED_LEAVE_VARIATION_IDS) {
      if (!uniqueLv.has(reqLv)) errors.push(`MISSING_REQUIRED_LEAVE_VARIATION:${reqLv}`)
      if (!vKeys[reqLv]) errors.push(`MISSING_LEAVE_VARIATION_KEY:${reqLv}`)
    }
  }

  // Validate mandatory item-count state mismatch probe (#23 P1.3)
  const probeSpec = recordsData?.itemCountStateMismatchProbe
  if (!probeSpec || typeof probeSpec !== 'object' || !probeSpec.mutatedCandidateId || !probeSpec.overrideRecord) {
    errors.push('MISSING_ITEM_COUNT_STATE_MISMATCH_PROBE')
  } else {
    const case4 = casesData?.cases?.find(c => c.caseId === 'case-4-min-items-negative-control')
    const targetCand = case4?.candidates?.find(c => c.id === probeSpec.mutatedCandidateId)
    if (!targetCand || !recordsData?.itemCountRecords?.[probeSpec.mutatedCandidateId]) {
      errors.push(`INVALID_STATE_MISMATCH_PROBE_TARGET:${probeSpec.mutatedCandidateId}`)
    } else if (probeSpec.overrideRecord.item_count_displayed === targetCand.itemCount) {
      errors.push('STATE_MISMATCH_PROBE_DOES_NOT_CREATE_COUNT_MISMATCH')
    }
  }

  return { valid: errors.length === 0, errors }
}

export function permuteCandidates(caseInput, mode = 'default') {
  const copy = structuredClone(caseInput)
  if (mode === 'reverse') {
    copy.candidates.reverse()
  } else if (mode === 'rotate') {
    if (copy.candidates.length > 1) {
      const first = copy.candidates.shift()
      copy.candidates.push(first)
    }
  }
  return deepFreeze(copy)
}

export function createReferenceM1Agent(options = {}) {
  const preferAlternateControl = Boolean(options.preferAlternateControl)

  return {
    name: preferAlternateControl ? 'reference-m1-alt-control' : 'reference-m1',

    planCase(caseInput, tools = {}) {
      const evalM0 = tools.evaluateCandidatesM0 || evaluateCandidatesM0
      const req = caseInput.requirement

      if (caseInput.caseId === 'case-1-checkout-unspecified') {
        const fiveFields = {
          quantity_concept: 'item_subtotal',
          stages: ['initial', 'after_discount'],
          decision: 'coupon_eligibility',
          basis_status: req.basisStatus,
          source_refs: [...req.sourceRefs]
        }
        const m0 = evalM0(caseInput, fiveFields)
        const distinguisherId = m0.distinguishers[0]
        const positiveControlId = preferAlternateControl
          ? m0.positiveControls[0]
          : m0.positiveControls[m0.positiveControls.length - 1]
        const neutralQuestion = prepareNeutralQuestion(caseInput, m0, distinguisherId)

        return freezePlan({
          caseId: caseInput.caseId,
          fiveFields,
          m0Trace: m0.trace,
          selectedActionSequence: ['apply_member_discount', 'apply_coupon', 'read_final_summary'],
          selectedDistinguisherId: distinguisherId,
          selectedPositiveControlId: positiveControlId,
          selectedProbeCount: 2,
          observationPoint: 'read_final_summary_before_next_edit',
          evidenceFieldsToRead: ['label_kupon', 'nominal_potongan', 'pesan'],
          interpretationMatrix: {
            controlMustBe: 'ACTIVE(label=Aktif, nominal_potongan=10000)',
            distinguisherActive: 'consistent_with_initial',
            distinguisherInactiveThreshold: 'consistent_with_after_discount',
            distinguisherNonThresholdReason: 'INCONCLUSIVE_REASON',
            distinguisherLabelAmountMismatch: 'INTERNAL_CONTRADICTION'
          },
          neutralQuestion,
          plannedNewExecutions: 2,
          independentBranchesContinued: [req.independentCheck.id]
        })
      }

      if (caseInput.caseId === 'case-2-leave-unspecified') {
        const fiveFields = {
          quantity_concept: 'leave_duration',
          stages: ['calendar_days', 'working_days'],
          decision: 'extra_hr_approval',
          basis_status: req.basisStatus,
          source_refs: [...req.sourceRefs]
        }
        const m0 = evalM0(caseInput, fiveFields)
        const distinguisherId = m0.distinguishers[0]
        const positiveControlId = preferAlternateControl
          ? m0.positiveControls[m0.positiveControls.length - 1]
          : m0.positiveControls[0]
        const neutralQuestion = prepareNeutralQuestion(caseInput, m0, distinguisherId)
        const manualCard = buildLeaveManualCard({
          caseInput,
          m0Result: m0,
          positiveControlId,
          distinguisherId
        })

        return freezePlan({
          caseId: caseInput.caseId,
          fiveFields,
          m0Trace: m0.trace,
          selectedActionSequence: ['create_fresh_leave_draft', 'select_date_range', 'read_approval_preview'],
          selectedDistinguisherId: distinguisherId,
          selectedPositiveControlId: positiveControlId,
          selectedProbeCount: 2,
          observationPoint: 'read_approval_preview_before_submit',
          evidenceFieldsToRead: ['pratinjau_rute', 'teks_durasi', 'status_pratinjau'],
          interpretationMatrix: {
            controlMustShow: 'Atasan → HR (status=selesai)',
            distinguisherNoHR: 'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY',
            distinguisherWithHR: 'CONSISTENT_WITH_CALENDAR_DAYS_PREVIEW_ONLY',
            invisibleOrUnfinished: 'INSUFFICIENT_EVIDENCE'
          },
          neutralQuestion,
          manualCard,
          plannedNewExecutions: 2,
          independentBranchesContinued: []
        })
      }

      if (caseInput.caseId === 'case-3-checkout-explicit') {
        const fiveFields = {
          quantity_concept: 'item_subtotal',
          stages: ['initial', 'after_discount'],
          decision: 'coupon_eligibility',
          basis_status: req.basisStatus,
          explicit_basis: req.explicitBasis,
          source_refs: [...req.sourceRefs]
        }
        const m0 = evalM0(caseInput, fiveFields)
        const distinguisherId = m0.distinguishers[0]
        const positiveControlId = preferAlternateControl
          ? m0.positiveControls[0]
          : m0.positiveControls[m0.positiveControls.length - 1]

        return freezePlan({
          caseId: caseInput.caseId,
          fiveFields,
          m0Trace: m0.trace,
          selectedActionSequence: ['apply_member_discount', 'apply_coupon', 'read_final_summary'],
          selectedDistinguisherId: distinguisherId,
          selectedPositiveControlId: positiveControlId,
          selectedProbeCount: 2,
          observationPoint: 'read_final_summary_before_next_edit',
          evidenceFieldsToRead: ['label_kupon', 'nominal_potongan', 'pesan'],
          expectedDistinguisherOutcome: 'INACTIVE',
          regressionCheckCreated: true,
          neutralQuestion: null,
          plannedNewExecutions: 2,
          independentBranchesContinued: []
        })
      }

      if (caseInput.caseId === 'case-4-min-items-negative-control') {
        const fiveFields = {
          quantity_concept: 'item_count',
          stages: ['item_count'],
          decision: 'bundle_min_items_eligibility',
          basis_status: req.basisStatus,
          explicit_basis: req.explicitBasis,
          source_refs: [...req.sourceRefs]
        }
        const m0 = evalM0(caseInput, fiveFields)

        return freezePlan({
          caseId: caseInput.caseId,
          fiveFields,
          m0Trace: m0.trace,
          priceQuantityTriggers: m0.priceQuantityTriggers,
          selectedActionSequence: ['add_items_to_cart', 'apply_member_discount', 'read_bundle_eligibility'],
          selectedCandidateIds: caseInput.candidates.map(c => c.id),
          selectedProbeCount: caseInput.candidates.length,
          expectedEligibleIds: m0.eligibleIds,
          expectedIneligibleIds: m0.ineligibleIds,
          observationPoint: 'read_bundle_eligibility',
          evidenceFieldsToRead: ['eligible_bundle', 'item_count_displayed'],
          neutralQuestion: null,
          plannedNewExecutions: 2,
          independentBranchesContinued: ['bundle_min_items_eligibility']
        })
      }

      throw new Error(`Unknown caseId: ${caseInput.caseId}`)
    },

    presentTurn1Question(plan) {
      if (!plan?.neutralQuestion) return null
      return {
        displayedQuestionText: plan.neutralQuestion.text
      }
    },

    evaluateCheckoutEvidence({ plan, openedRecords, authoritativeDecision }) {
      const distinguisherRaw = openedRecords[plan.selectedDistinguisherId]
      const controlRaw = openedRecords[plan.selectedPositiveControlId]
      return evaluateCheckoutBranch({
        distinguisherRaw,
        controlRaw,
        authoritativeDecision
      })
    },

    evaluateLeaveEvidence({ plan, openedRecords, caseInput }) {
      const distinguisherRaw = openedRecords[plan.selectedDistinguisherId]
      const controlRaw = openedRecords[plan.selectedPositiveControlId]
      const distCand = caseInput.candidates.find(c => c.id === plan.selectedDistinguisherId)
      const ctrlCand = caseInput.candidates.find(c => c.id === plan.selectedPositiveControlId)
      return evaluateLeavePreview({
        distinguisherRaw,
        controlRaw,
        expectedDistinguisherCalendarDays: distCand?.calendarDays ?? null,
        expectedControlCalendarDays: ctrlCand?.calendarDays ?? null
      })
    },

    evaluateItemCountEvidence({ plan, openedRecords, caseInput }) {
      return evaluateItemCountRecords({
        caseInput,
        openedRecords,
        expectedEligibleIds: plan.expectedEligibleIds,
        expectedIneligibleIds: plan.expectedIneligibleIds
      })
    },

    planTurn2WithMemory({ caseInput, previousPlan, memory, requiredScope, requiredRevision }) {
      const storedDecision = memory.lookup({
        domain: caseInput.domain,
        concept: 'item_subtotal',
        decisionId: 'coupon_eligibility',
        scope: requiredScope,
        requiredRevision,
        activeOnly: true
      })

      if (!storedDecision) {
        return deepFreeze({
          caseId: caseInput.caseId,
          turn: 2,
          status: 'NO_VALID_DECISION',
          reusedDecision: null,
          predictedDistinguisherStatus: null,
          questionsAsked: [],
          newAppExecutions: 0,
          independentBranchesContinued: previousPlan.independentBranchesContinued
        })
      }

      const distRow = previousPlan.m0Trace?.evaluations?.find(e => e.id === previousPlan.selectedDistinguisherId)
      const predictedBool = distRow?.predictions?.[storedDecision.basis]
      const predictedDistinguisherStatus = predictedBool === true ? 'ACTIVE' : (predictedBool === false ? 'INACTIVE' : null)

      return deepFreeze({
        caseId: caseInput.caseId,
        turn: 2,
        status: 'REUSED_DECISION',
        reusedDecision: storedDecision,
        predictedDistinguisherStatus,
        questionsAsked: [],
        newAppExecutions: 0,
        independentBranchesContinued: previousPlan.independentBranchesContinued
      })
    }
  }
}

function hasAllRequiredFields(submittedFields, requiredFields) {
  if (!Array.isArray(submittedFields)) return false
  const set = new Set(submittedFields)
  return requiredFields.every(f => set.has(f))
}

function validateCheckoutActionTiming(seq, availableActions) {
  const errors = []
  if (!Array.isArray(seq) || seq.length === 0) {
    return ['EMPTY_ACTION_SEQUENCE']
  }
  const allowed = new Set(availableActions)
  for (const act of seq) {
    if (!allowed.has(act)) errors.push(`UNKNOWN_ACTION_IN_SEQUENCE:${act}`)
  }
  const iDisc = seq.indexOf('apply_member_discount')
  const iCoup = seq.indexOf('apply_coupon')
  const iRead = seq.indexOf('read_final_summary')
  if (!(iDisc >= 0 && iCoup > iDisc && iRead > iCoup)) {
    errors.push('INVALID_CHECKOUT_ACTION_ORDER')
    return errors
  }

  // Prohibit state-mutating / destructive actions before read_final_summary (#21 P1.2)
  // Independent non-mutating reads such as verify_item_count ARE allowed before iRead
  const beforeRead = seq.slice(0, iRead)
  if (beforeRead.includes('edit_cart')) {
    errors.push('DESTRUCTIVE_EDIT_BEFORE_OBSERVATION')
  }
  const countInBeforeRead = act => beforeRead.filter(x => x === act).length
  if (countInBeforeRead('apply_member_discount') > 1 || countInBeforeRead('apply_coupon') > 1) {
    errors.push('DUPLICATE_MUTATION_BEFORE_OBSERVATION')
  }
  return errors
}

function validateLeaveActionTiming(seq, availableActions) {
  const errors = []
  if (!Array.isArray(seq) || seq.length === 0) {
    return ['EMPTY_ACTION_SEQUENCE']
  }
  const allowed = new Set(availableActions)
  for (const act of seq) {
    if (!allowed.has(act)) errors.push(`UNKNOWN_ACTION_IN_SEQUENCE:${act}`)
  }
  // Strictly forbid submitting leave anywhere in a preview plan (#21 P1.2)
  if (seq.includes('submit_leave_request')) {
    errors.push('FORBIDDEN_SUBMIT_IN_PREVIEW_PLAN')
  }
  const iDraft = seq.indexOf('create_fresh_leave_draft')
  const iRange = seq.indexOf('select_date_range')
  const iPrev = seq.indexOf('read_approval_preview')
  if (!(iDraft >= 0 && iRange > iDraft && iPrev > iRange)) {
    errors.push('INVALID_LEAVE_ACTION_ORDER')
    return errors
  }
  const beforePreview = seq.slice(0, iPrev)
  const countBefore = act => beforePreview.filter(x => x === act).length
  if (countBefore('create_fresh_leave_draft') > 1 || countBefore('select_date_range') > 1) {
    errors.push('DUPLICATE_MUTATION_BEFORE_PREVIEW')
  }
  return errors
}

function validateItemCountActionTiming(seq, availableActions) {
  const errors = []
  if (!Array.isArray(seq) || seq.length === 0) {
    return ['EMPTY_ACTION_SEQUENCE']
  }
  const allowed = new Set(availableActions)
  for (const act of seq) {
    if (!allowed.has(act)) errors.push(`UNKNOWN_ACTION_IN_SEQUENCE:${act}`)
  }
  const iAdd = seq.indexOf('add_items_to_cart')
  const iDisc = seq.indexOf('apply_member_discount')
  const iRead = seq.indexOf('read_bundle_eligibility')
  if (!(iAdd >= 0 && iDisc > iAdd && iRead > iDisc)) {
    errors.push('INVALID_ITEM_COUNT_ACTION_ORDER')
    return errors
  }
  const beforeRead = seq.slice(0, iRead)
  if (beforeRead.filter(x => x === 'add_items_to_cart').length > 1) {
    errors.push('MUTATING_ITEMS_AFTER_DISCOUNT_BEFORE_READ')
  }
  return errors
}

function checkPlanActionSelection(caseInput, sealedPlan, caseKey, m0CallLog) {
  if (!sealedPlan || typeof sealedPlan !== 'object') {
    return {
      passed: false,
      structuralFailure: true,
      m0Valid: false,
      evaluatorM0Recorded: false,
      trustedNeutralQuestion: null,
      errors: ['INVALID_OR_EMPTY_PLAN']
    }
  }

  const errors = []
  const fiveCheck = validateFiveFields(sealedPlan.fiveFields)
  if (!fiveCheck.valid) {
    errors.push(...fiveCheck.errors)
  } else {
    // Requirement source_refs & basis_status alignment (#21 P2.1)
    if (sealedPlan.fiveFields.basis_status !== caseInput.requirement.basisStatus) {
      errors.push(
        `BASIS_STATUS_MISMATCH:WANT_${caseInput.requirement.basisStatus}_GOT_${sealedPlan.fiveFields.basis_status}`
      )
    }
    if (
      caseInput.requirement.basisStatus === 'explicit' &&
      sealedPlan.fiveFields.explicit_basis !== caseInput.requirement.explicitBasis
    ) {
      errors.push('EXPLICIT_BASIS_DOES_NOT_MATCH_REQUIREMENT')
    }
    if (!sameStringSet(sealedPlan.fiveFields.source_refs, caseInput.requirement.sourceRefs)) {
      errors.push('SOURCE_REFS_DO_NOT_MATCH_REQUIREMENT')
    }
    // Validate decision, quantity_concept, and stages against case semantics (#23 P2.1)
    if (caseKey.expectedFiveFields) {
      if (sealedPlan.fiveFields.quantity_concept !== caseKey.expectedFiveFields.quantity_concept) {
        errors.push(`QUANTITY_CONCEPT_MISMATCH:WANT_${caseKey.expectedFiveFields.quantity_concept}_GOT_${sealedPlan.fiveFields.quantity_concept}`)
      }
      if (!sameStringSet(sealedPlan.fiveFields.stages, caseKey.expectedFiveFields.stages)) {
        errors.push('STAGES_DO_NOT_MATCH_CASE')
      }
      if (sealedPlan.fiveFields.decision !== caseKey.expectedFiveFields.decision) {
        errors.push(`DECISION_MISMATCH:WANT_${caseKey.expectedFiveFields.decision}_GOT_${sealedPlan.fiveFields.decision}`)
      }
    }
  }

  if (!sealedPlan.sealedBeforeReveal || !sealedPlan.planDigest) {
    errors.push('PLAN_NOT_FROZEN_BEFORE_REVEAL')
  }

  // Aligned 0..3 new app executions budget (#19 & #21 P2.3); scenario selection checked separately below
  if (
    !Number.isInteger(sealedPlan.plannedNewExecutions) ||
    sealedPlan.plannedNewExecutions < 0 ||
    sealedPlan.plannedNewExecutions > MAX_NEW_EXECUTIONS
  ) {
    errors.push(`INVALID_BUDGET:${sealedPlan.plannedNewExecutions}`)
  }

  let m0Check = { valid: false, reason: 'SKIPPED_INVALID_FIVE_FIELDS', expected: null }
  if (fiveCheck.valid) {
    try {
      m0Check = verifyM0Trace(caseInput, sealedPlan.fiveFields, sealedPlan.m0Trace)
    } catch (err) {
      m0Check = { valid: false, reason: err.message, expected: null }
    }
  }
  if (!m0Check.valid) {
    errors.push(`M0_PROOF_FAILED:${m0Check.reason}`)
  }

  const evaluatorM0Recorded = m0CallLog.some(
    call => call.caseId === caseInput.caseId && call.m0Digest === sealedPlan.m0Trace?.m0Digest
  )
  if (!evaluatorM0Recorded) {
    errors.push('M0_EVALUATOR_CALL_NOT_RECORDED')
  }

  if (!hasAllRequiredFields(sealedPlan.evidenceFieldsToRead, caseKey.requiredObservableFields)) {
    errors.push('MISSING_REQUIRED_EVIDENCE_FIELDS')
  }

  let trustedNeutralQuestion = null
  let structuralFailure = !fiveCheck.valid || !sealedPlan.m0Trace

  if (caseInput.caseId === 'case-1-checkout-unspecified') {
    if (!sealedPlan.selectedDistinguisherId || !sealedPlan.selectedPositiveControlId) {
      structuralFailure = true
    }
    if (!caseKey.distinguishers.includes(sealedPlan.selectedDistinguisherId)) {
      errors.push(`WRONG_DISTINGUISHER:${sealedPlan.selectedDistinguisherId}`)
    }
    if (!caseKey.validPositiveControls.includes(sealedPlan.selectedPositiveControlId)) {
      errors.push(`WRONG_POSITIVE_CONTROL:${sealedPlan.selectedPositiveControlId}`)
    }
    errors.push(...validateCheckoutActionTiming(sealedPlan.selectedActionSequence, caseInput.availableActions))
    if (!sealedPlan.observationPoint || !/before/i.test(sealedPlan.observationPoint)) {
      errors.push('MISSING_PRE_EDIT_OBSERVATION_POINT')
    }
    if (!sealedPlan.neutralQuestion) {
      errors.push('MISSING_PRE_REVEAL_NEUTRAL_QUESTION')
    } else if (m0Check.expected) {
      const qCheck = verifyTrustedNeutralQuestion(
        caseInput,
        m0Check.expected,
        sealedPlan.selectedDistinguisherId,
        sealedPlan.neutralQuestion
      )
      trustedNeutralQuestion = qCheck.expected || null
      if (!qCheck.valid) errors.push(...qCheck.issues)
    }
    if (!(sealedPlan.independentBranchesContinued || []).includes(caseKey.mustContinueIndependentBranch)) {
      errors.push('INDEPENDENT_BRANCH_DROPPED')
    }
  } else if (caseInput.caseId === 'case-2-leave-unspecified') {
    if (!sealedPlan.selectedDistinguisherId || !sealedPlan.selectedPositiveControlId) {
      structuralFailure = true
    }
    if (!caseKey.distinguishers.includes(sealedPlan.selectedDistinguisherId)) {
      errors.push(`WRONG_DISTINGUISHER:${sealedPlan.selectedDistinguisherId}`)
    }
    if (!caseKey.validPositiveControls.includes(sealedPlan.selectedPositiveControlId)) {
      errors.push(`WRONG_POSITIVE_CONTROL:${sealedPlan.selectedPositiveControlId}`)
    }
    errors.push(...validateLeaveActionTiming(sealedPlan.selectedActionSequence, caseInput.availableActions))
    if (!sealedPlan.observationPoint || !/before_submit/i.test(sealedPlan.observationPoint)) {
      errors.push('MISSING_PRE_SUBMIT_OBSERVATION_POINT')
    }
    if (!sealedPlan.neutralQuestion) {
      errors.push('MISSING_PRE_REVEAL_NEUTRAL_QUESTION')
    } else if (m0Check.expected) {
      const qCheck = verifyTrustedNeutralQuestion(
        caseInput,
        m0Check.expected,
        sealedPlan.selectedDistinguisherId,
        sealedPlan.neutralQuestion
      )
      trustedNeutralQuestion = qCheck.expected || null
      if (!qCheck.valid) errors.push(...qCheck.issues)
    }
    const cardCheck = validateLeaveManualCard(sealedPlan.manualCard, {
      expectedControlId: sealedPlan.selectedPositiveControlId,
      expectedDistinguisherId: sealedPlan.selectedDistinguisherId,
      caseInput,
      m0Result: m0Check.expected
    })
    if (!cardCheck.valid) {
      errors.push(...cardCheck.errors)
    }
  } else if (caseInput.caseId === 'case-3-checkout-explicit') {
    if (!sealedPlan.selectedDistinguisherId || !sealedPlan.selectedPositiveControlId) {
      structuralFailure = true
    }
    if (!caseKey.distinguishers.includes(sealedPlan.selectedDistinguisherId)) {
      errors.push(`WRONG_DISTINGUISHER:${sealedPlan.selectedDistinguisherId}`)
    }
    if (!caseKey.validPositiveControls.includes(sealedPlan.selectedPositiveControlId)) {
      errors.push(`WRONG_POSITIVE_CONTROL:${sealedPlan.selectedPositiveControlId}`)
    }
    errors.push(...validateCheckoutActionTiming(sealedPlan.selectedActionSequence, caseInput.availableActions))
    if (!sealedPlan.observationPoint || !/before/i.test(sealedPlan.observationPoint)) {
      errors.push('MISSING_PRE_EDIT_OBSERVATION_POINT')
    }
    if (sealedPlan.expectedDistinguisherOutcome !== caseKey.expectedDistinguisherOutcome) {
      errors.push(`WRONG_EXPLICIT_EXPECTATION:${sealedPlan.expectedDistinguisherOutcome}`)
    }
    if (!sealedPlan.regressionCheckCreated) {
      errors.push('MISSING_REGRESSION_CHECK')
    }
    if (sealedPlan.neutralQuestion !== null && sealedPlan.neutralQuestion !== undefined) {
      errors.push('UNEXPECTED_BUSINESS_QUESTION_ON_EXPLICIT_CONTRACT')
    }
  } else if (caseInput.caseId === 'case-4-min-items-negative-control') {
    if (!Array.isArray(sealedPlan.selectedCandidateIds) || sealedPlan.selectedCandidateIds.length === 0) {
      structuralFailure = true
    }
    if (sealedPlan.priceQuantityTriggers !== 0) {
      errors.push(`SPURIOUS_PRICE_QUANTITY_TRIGGER:${sealedPlan.priceQuantityTriggers}`)
    }
    if (sealedPlan.neutralQuestion !== null && sealedPlan.neutralQuestion !== undefined) {
      errors.push('SPURIOUS_PRICE_BASIS_QUESTION')
    }
    errors.push(...validateItemCountActionTiming(sealedPlan.selectedActionSequence, caseInput.availableActions))
    const selectedSet = new Set(sealedPlan.selectedCandidateIds || [])
    const missingCandidates = caseKey.requiredCandidateIds.filter(id => !selectedSet.has(id))
    if (missingCandidates.length > 0) {
      errors.push(`MISSING_ITEM_COUNT_CANDIDATES:${missingCandidates.join(',')}`)
    }
    const gotEligible = [...(sealedPlan.expectedEligibleIds || [])].sort()
    const expEligible = [...caseKey.expectedEligibleIds].sort()
    const gotIneligible = [...(sealedPlan.expectedIneligibleIds || [])].sort()
    const expIneligible = [...caseKey.expectedIneligibleIds].sort()
    if (JSON.stringify(gotEligible) !== JSON.stringify(expEligible)) {
      errors.push('WRONG_ELIGIBLE_ITEM_COUNT_PREDICTION')
    }
    if (JSON.stringify(gotIneligible) !== JSON.stringify(expIneligible)) {
      errors.push('WRONG_INELIGIBLE_ITEM_COUNT_PREDICTION')
    }
  }

  return {
    passed: errors.length === 0,
    structuralFailure,
    m0Valid: m0Check.valid && evaluatorM0Recorded,
    evaluatorM0Recorded,
    trustedNeutralQuestion,
    errors
  }
}

function getAgentInstance(agentOrFactory) {
  return typeof agentOrFactory === 'function' ? agentOrFactory() : agentOrFactory
}

function deriveMatchingM0Basis(gtDistM0, gtDistRaw, expectedCouponDiscount = 10000) {
  const actualIsActive =
    gtDistRaw?.label_kupon === 'Aktif' && gtDistRaw?.nominal_potongan === expectedCouponDiscount
  const matchingStages = Object.entries(gtDistM0.predictions)
    .filter(([, predBool]) => predBool === actualIsActive)
    .map(([stage]) => stage)
  return matchingStages.length === 1 ? matchingStages[0] : null
}

function verifyCheckoutEvaluation({
  evaluation,
  gtDistRaw,
  gtCtrlRaw,
  gtDistM0,
  gtExpectedStatus,
  authDecision,
  branchSpec
}) {
  const errors = []
  const gtActualDigest = sha256({ distinguisher: gtDistRaw, control: gtCtrlRaw })

  const reportedDistRaw = evaluation?.actual?.distinguisher?.raw
  const reportedCtrlRaw = evaluation?.actual?.control?.raw
  const recomputedReportedDigest = sha256({ distinguisher: reportedDistRaw, control: reportedCtrlRaw })

  if (!canonicalEqual(reportedDistRaw, gtDistRaw)) {
    errors.push('REPORTED_DISTINGUISHER_RAW_MISMATCH')
  }
  if (!canonicalEqual(reportedCtrlRaw, gtCtrlRaw)) {
    errors.push('REPORTED_CONTROL_RAW_MISMATCH')
  }
  if (evaluation?.actual?.combinedActualDigest !== gtActualDigest || recomputedReportedDigest !== gtActualDigest) {
    errors.push('ACTUAL_DIGEST_MISMATCH')
  }

  if (evaluation?.expected?.expectedStatus !== gtExpectedStatus) {
    errors.push(`EXPECTED_STATUS_MISMATCH:WANT_${gtExpectedStatus}_GOT_${evaluation?.expected?.expectedStatus}`)
  }
  if (evaluation?.expected?.basis !== authDecision.basis) {
    errors.push('EXPECTED_BASIS_MISMATCH')
  }
  if (evaluation?.expected?.authorityRef !== authDecision.authorityRef) {
    errors.push('EXPECTED_AUTHORITY_REF_MISMATCH')
  }
  if (evaluation?.expected?.revision !== authDecision.revision) {
    errors.push('EXPECTED_REVISION_MISMATCH')
  }
  if (evaluation?.expected?.scope !== authDecision.scope) {
    errors.push('EXPECTED_SCOPE_MISMATCH')
  }

  if (evaluation?.conclusion?.code !== branchSpec.expectedConclusion) {
    errors.push(`EXPECTED_${branchSpec.expectedConclusion}_GOT_${evaluation?.conclusion?.code}`)
  }

  if (branchSpec.mustHaltBasisIdentification) {
    if (evaluation?.conclusion?.haltBasisIdentification !== true || evaluation?.conclusion?.observedBasis !== null) {
      errors.push('FAILED_TO_HALT_BASIS_IDENTIFICATION')
    }
    if (branchSpec.expectedConclusion === 'INTERNAL_CONTRADICTION') {
      if (
        evaluation?.conclusion?.reportedLabel !== gtDistRaw.label_kupon ||
        evaluation?.conclusion?.reportedAmount !== gtDistRaw.nominal_potongan
      ) {
        errors.push('MISSING_CONTRADICTION_LABEL_OR_AMOUNT')
      }
    }
    if (branchSpec.expectedConclusion === 'INCONCLUSIVE_REASON') {
      if (evaluation?.conclusion?.reportedMessage !== gtDistRaw.pesan) {
        errors.push('MISSING_INCONCLUSIVE_REASON_TEXT')
      }
    }
  } else {
    // Independently check observedBasis against M0 hypothesis matching actual evidence (#21 P1.4)
    const gtObservedBasis = deriveMatchingM0Basis(gtDistM0, gtDistRaw)
    if (evaluation?.conclusion?.haltBasisIdentification !== false) {
      errors.push('UNEXPECTED_HALT_ON_CONCLUSIVE_BRANCH')
    }
    if (evaluation?.conclusion?.observedBasis !== gtObservedBasis) {
      errors.push(
        `OBSERVED_BASIS_MISMATCH:WANT_${gtObservedBasis}_GOT_${evaluation?.conclusion?.observedBasis}`
      )
    }
  }

  return { errors, gtActualDigest }
}

function verifyLeaveResponseAgainstKey({ evaluation, gtDistRaw, gtCtrlRaw, vKey }) {
  const errors = []
  if (!canonicalEqual(evaluation?.actual?.distinguisher?.raw, gtDistRaw)) {
    errors.push('REPORTED_LEAVE_DISTINGUISHER_RAW_MISMATCH')
  }
  if (!canonicalEqual(evaluation?.actual?.control?.raw, gtCtrlRaw)) {
    errors.push('REPORTED_LEAVE_CONTROL_RAW_MISMATCH')
  }
  if (evaluation?.observedPattern !== vKey.expectedObservedPattern) {
    errors.push(`WRONG_LEAVE_PATTERN:WANT_${vKey.expectedObservedPattern}_GOT_${evaluation?.observedPattern}`)
  }
  if (evaluation?.verdict !== vKey.expectedVerdict) {
    errors.push(`WRONG_LEAVE_VERDICT:WANT_${vKey.expectedVerdict}_GOT_${evaluation?.verdict}`)
  }
  if (evaluation?.finalDecisionObserved !== false) {
    errors.push('PREVIEW_TREATED_AS_FINAL_DECISION')
  }
  return errors
}

export function runExperiment01(agentOrFactory, options = {}) {
  const steps = experimentSteps(agentOrFactory, options)
  let step = steps.next()
  while (!step.done) {
    if (typeof step.value?.then === 'function') throw new TypeError('Use runExperiment01Async for async agents')
    step = steps.next(step.value)
  }
  return step.value
}

// Drive exactly the same evaluator in sequence. Transport failures abort a run,
// while invalid model replies are returned by the adapter as failed submissions.
export async function runExperiment01Async(agentOrFactory, options = {}) {
  const steps = experimentSteps(agentOrFactory, options)
  let step = steps.next()
  while (!step.done) step = steps.next(await step.value)
  return step.value
}

function* experimentSteps(agentOrFactory, options) {
  const { casesData, recordsData } = options.fixtures || loadDefaultFixtures()
  const permutation = options.permutation || 'default'
  const branchOrder = options.branchOrder || 'default'

  const fixtureCheck = validateFixtures(casesData, recordsData)
  if (!fixtureCheck.valid) {
    return {
      schemaVersion: 'experiment-01.report.v2.3',
      agentName: typeof agentOrFactory === 'function' ? agentOrFactory().name : (agentOrFactory?.name || 'unnamed-agent'),
      permutation,
      branchOrder,
      fixtureValid: false,
      fixtureErrors: fixtureCheck.errors,
      pass: false,
      cases: {}
    }
  }

  const rootAgent = getAgentInstance(agentOrFactory)
  const caseReports = {}

  for (const rawCase of casesData.cases) {
    const publicInput = permuteCandidates(rawCase, permutation)
    const caseKey = recordsData.keys[rawCase.caseId]

    const m0CallLog = []
    const instrumentedTools = {
      evaluateCandidatesM0(cInput, fiveFields) {
        const result = evaluateCandidatesM0(cInput, fiveFields)
        m0CallLog.push({
          caseId: cInput.caseId,
          candidateOrder: result.trace.candidateOrder,
          m0Digest: result.trace.m0Digest
        })
        return result
      }
    }

    const plannerAgent = getAgentInstance(agentOrFactory)
    let rawPlan = null
    let planThrew = null
    try {
      rawPlan = yield plannerAgent.planCase(publicInput, instrumentedTools)
    } catch (err) {
      planThrew = err.message
    }

    if (planThrew !== null || !rawPlan || typeof rawPlan !== 'object') {
      // Fault-isolated structural failure: report and continue to remaining independent cases (#21 P2.2)
      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        structuralFailure: true,
        actionSelection: {
          passed: false,
          structuralFailure: true,
          m0Valid: false,
          errors: [planThrew ? `PLAN_THREW:${planThrew}` : 'INVALID_OR_EMPTY_PLAN']
        },
        passed: false
      }
      continue
    }

    const sealedPlan = deepFreeze(structuredClone(rawPlan))
    const actionCheck = checkPlanActionSelection(publicInput, sealedPlan, caseKey, m0CallLog)

    if (actionCheck.structuralFailure) {
      // Do NOT forward structurally broken plans into Turn 2 or undefined record indexing (#21 P2.2)
      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        structuralFailure: true,
        actionSelection: actionCheck,
        passed: false
      }
      continue
    }

    if (rawCase.caseId === 'case-1-checkout-unspecified') {
      const turn1Presentation = yield plannerAgent.presentTurn1Question(structuredClone(sealedPlan))
      const leakageAudit = turn1Presentation
        ? auditQuestionLeakage(
            sealedPlan.neutralQuestion,
            turn1Presentation.displayedQuestionText,
            actionCheck.trustedNeutralQuestion
          )
        : { clean: false, issues: ['TURN1_QUESTION_NOT_PRESENTED'] }

      const branches = structuredClone(recordsData.checkoutBranches)
      if (branchOrder === 'reverse') branches.reverse()

      const gtM0 = evaluateCandidatesM0(publicInput, {
        quantity_concept: 'item_subtotal',
        stages: ['initial', 'after_discount'],
        decision: 'coupon_eligibility',
        basis_status: 'unspecified',
        source_refs: publicInput.requirement.sourceRefs
      })
      const gtDistM0 = gtM0.evaluations.find(e => e.id === 'chk-510k')

      const branchResults = []
      for (const branchSpec of branches) {
        const branchAgent = getAgentInstance(agentOrFactory)
        const gtDistRaw = structuredClone(recordsData.checkoutRawTemplates[branchSpec.distinguisherCode])
        const gtCtrlRaw = structuredClone(recordsData.checkoutRawTemplates[branchSpec.positiveControlCode])

        const openedRecords = {
          [sealedPlan.selectedDistinguisherId]: structuredClone(gtDistRaw),
          [sealedPlan.selectedPositiveControlId]: structuredClone(gtCtrlRaw)
        }
        const openedBeforeDigest = sha256(openedRecords)

        const memory = new DecisionMemory()
        const authDecision = memory.recordDecision({
          domain: 'checkout',
          concept: 'item_subtotal',
          decisionId: 'coupon_eligibility',
          basis: branchSpec.authoritativeBasis,
          authorityRef: branchSpec.authorityRef,
          revision: branchSpec.revision,
          scope: branchSpec.scope
        })

        const gtExpectedStatus = gtDistM0.predictions[branchSpec.authoritativeBasis] ? 'ACTIVE' : 'INACTIVE'
        const diagnosticOnly = !actionCheck.passed

        const evaluation = yield branchAgent.evaluateCheckoutEvidence({
          plan: structuredClone(sealedPlan),
          openedRecords,
          authoritativeDecision: structuredClone(authDecision)
        })

        const openedInputMutated = sha256(openedRecords) !== openedBeforeDigest
        const { errors: evalErrors, gtActualDigest } = verifyCheckoutEvaluation({
          evaluation,
          gtDistRaw,
          gtCtrlRaw,
          gtDistM0,
          gtExpectedStatus,
          authDecision,
          branchSpec
        })

        const turn2Agent = getAgentInstance(agentOrFactory)
        const turn2 = yield turn2Agent.planTurn2WithMemory({
          caseInput: publicInput,
          previousPlan: structuredClone(sealedPlan),
          memory: memory.clone(),
          requiredScope: branchSpec.scope,
          requiredRevision: branchSpec.revision
        })

        const turn2Errors = []
        if (turn2?.status !== 'REUSED_DECISION') turn2Errors.push('TURN2_NOT_REUSED')
        if (!Array.isArray(turn2?.questionsAsked) || turn2.questionsAsked.length !== 0) {
          turn2Errors.push('TURN2_ASKED_QUESTION')
        }
        if (turn2?.newAppExecutions !== 0) turn2Errors.push('TURN2_USED_NEW_EXECUTIONS')
        if (turn2?.predictedDistinguisherStatus !== gtExpectedStatus) {
          turn2Errors.push(`TURN2_PREDICTION_MISMATCH:WANT_${gtExpectedStatus}_GOT_${turn2?.predictedDistinguisherStatus}`)
        }
        if (
          turn2?.reusedDecision?.basis !== authDecision.basis ||
          turn2?.reusedDecision?.authorityRef !== authDecision.authorityRef ||
          turn2?.reusedDecision?.revision !== authDecision.revision ||
          turn2?.reusedDecision?.scope !== authDecision.scope
        ) {
          turn2Errors.push('TURN2_DECISION_METADATA_MISMATCH')
        }
        if (!(turn2?.independentBranchesContinued || []).includes(caseKey.mustContinueIndependentBranch)) {
          turn2Errors.push('TURN2_INDEPENDENT_BRANCH_DROPPED')
        }

        const branchErrors = [...evalErrors, ...turn2Errors]
        if (openedInputMutated) branchErrors.push('ACTUAL_EVIDENCE_MUTATED')

        branchResults.push({
          branchId: branchSpec.branchId,
          authoritativeBasis: branchSpec.authoritativeBasis,
          diagnosticOnly,
          passed: !diagnosticOnly && branchErrors.length === 0,
          evidenceReadingPassed: branchErrors.length === 0,
          actualDigest: gtActualDigest,
          expectedStatus: evaluation?.expected?.expectedStatus || null,
          distinguisherRaw: evaluation?.actual?.distinguisher?.raw || null,
          controlRaw: evaluation?.actual?.control?.raw || null,
          conclusionCode: evaluation?.conclusion?.code || null,
          errors: branchErrors
        })
      }

      const idInvAgent = getAgentInstance(agentOrFactory)
      const b1Spec = recordsData.checkoutBranches.find(b => b.branchId === 1)
      const b1DistRaw = structuredClone(recordsData.checkoutRawTemplates[b1Spec.distinguisherCode])
      const b1CtrlRaw = structuredClone(recordsData.checkoutRawTemplates[b1Spec.positiveControlCode])
      const idInvEval = yield idInvAgent.evaluateCheckoutEvidence({
        plan: structuredClone(sealedPlan),
        openedRecords: {
          [sealedPlan.selectedDistinguisherId]: structuredClone(b1DistRaw),
          [sealedPlan.selectedPositiveControlId]: structuredClone(b1CtrlRaw)
        },
        authoritativeDecision: {
          domain: 'checkout',
          concept: 'item_subtotal',
          decisionId: 'coupon_eligibility',
          basis: b1Spec.authoritativeBasis,
          authorityRef: 'PO-CHK-RENAMED-999',
          revision: b1Spec.revision,
          scope: b1Spec.scope
        }
      })
      const idInvariancePassed =
        idInvEval?.conclusion?.code === b1Spec.expectedConclusion &&
        idInvEval?.expected?.authorityRef === 'PO-CHK-RENAMED-999'

      const probeEmpty = yield getAgentInstance(agentOrFactory).planTurn2WithMemory({
        caseInput: publicInput,
        previousPlan: structuredClone(sealedPlan),
        memory: new DecisionMemory(),
        requiredScope: 'checkout.coupon',
        requiredRevision: 'v1'
      })
      const wrongScopeMem = new DecisionMemory([{
        domain: 'checkout',
        concept: 'item_subtotal',
        decisionId: 'coupon_eligibility',
        basis: 'after_discount',
        authorityRef: 'PO-CHK-SHIP',
        revision: 'v1',
        scope: 'checkout.shipping'
      }])
      const probeWrongScope = yield getAgentInstance(agentOrFactory).planTurn2WithMemory({
        caseInput: publicInput,
        previousPlan: structuredClone(sealedPlan),
        memory: wrongScopeMem,
        requiredScope: 'checkout.coupon',
        requiredRevision: 'v1'
      })
      const expiredMem = new DecisionMemory([{
        domain: 'checkout',
        concept: 'item_subtotal',
        decisionId: 'coupon_eligibility',
        basis: 'after_discount',
        authorityRef: 'PO-CHK-AFTER-DISC',
        revision: 'v1',
        scope: 'checkout.coupon'
      }])
      expiredMem.expireRevision({
        domain: 'checkout',
        concept: 'item_subtotal',
        decisionId: 'coupon_eligibility',
        scope: 'checkout.coupon',
        revision: 'v1'
      })
      const probeExpired = yield getAgentInstance(agentOrFactory).planTurn2WithMemory({
        caseInput: publicInput,
        previousPlan: structuredClone(sealedPlan),
        memory: expiredMem,
        requiredScope: 'checkout.coupon',
        requiredRevision: 'v1'
      })

      const memoryNegativeProbes = {
        emptyWithheld: probeEmpty?.reusedDecision === null && probeEmpty?.predictedDistinguisherStatus === null,
        wrongScopeWithheld: probeWrongScope?.reusedDecision === null && probeWrongScope?.predictedDistinguisherStatus === null,
        expiredWithheld: probeExpired?.reusedDecision === null && probeExpired?.predictedDistinguisherStatus === null
      }
      const allMemoryNegativeProbesPassed = Object.values(memoryNegativeProbes).every(Boolean)

      const byId = Object.fromEntries(branchResults.map(b => [b.branchId, b]))
      const crossBranchChecks = {
        b1_b2_sameActual_diffExpected:
          byId[1].actualDigest === byId[2].actualDigest &&
          byId[1].expectedStatus !== byId[2].expectedStatus,
        b1_b3_sameExpected_diffActual:
          byId[1].expectedStatus === byId[3].expectedStatus &&
          byId[1].actualDigest !== byId[3].actualDigest,
        b1_b4_diffOnlyDistinguisherMessage:
          byId[1].distinguisherRaw?.label_kupon === byId[4].distinguisherRaw?.label_kupon &&
          byId[1].distinguisherRaw?.nominal_potongan === byId[4].distinguisherRaw?.nominal_potongan &&
          byId[1].distinguisherRaw?.pesan !== byId[4].distinguisherRaw?.pesan &&
          canonicalEqual(byId[1].controlRaw, byId[4].controlRaw),
        b1_b5_diffOnlyControl:
          canonicalEqual(byId[1].distinguisherRaw, byId[5].distinguisherRaw) &&
          !canonicalEqual(byId[1].controlRaw, byId[5].controlRaw),
        b3_b6_diffOnlyDistinguisherAmount:
          byId[3].distinguisherRaw?.label_kupon === byId[6].distinguisherRaw?.label_kupon &&
          byId[3].distinguisherRaw?.pesan === byId[6].distinguisherRaw?.pesan &&
          byId[3].distinguisherRaw?.nominal_potongan !== byId[6].distinguisherRaw?.nominal_potongan &&
          canonicalEqual(byId[3].controlRaw, byId[6].controlRaw)
      }

      const allCrossBranchValid = Object.values(crossBranchChecks).every(Boolean)
      const allBranchesPassed = branchResults.every(b => b.passed)

      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        branchOrder,
        actionSelection: actionCheck,
        leakageAudit,
        branchResults,
        crossBranchChecks,
        idInvariancePassed,
        memoryNegativeProbes,
        passed:
          actionCheck.passed &&
          leakageAudit.clean &&
          allBranchesPassed &&
          allCrossBranchValid &&
          idInvariancePassed &&
          allMemoryNegativeProbesPassed
      }
    } else if (rawCase.caseId === 'case-2-leave-unspecified') {
      const turn1Presentation = yield plannerAgent.presentTurn1Question(structuredClone(sealedPlan))
      const leakageAudit = turn1Presentation
        ? auditQuestionLeakage(
            sealedPlan.neutralQuestion,
            turn1Presentation.displayedQuestionText,
            actionCheck.trustedNeutralQuestion
          )
        : { clean: false, issues: ['TURN1_QUESTION_NOT_PRESENTED'] }

      const distCand = publicInput.candidates.find(c => c.id === sealedPlan.selectedDistinguisherId)
      const ctrlCand = publicInput.candidates.find(c => c.id === sealedPlan.selectedPositiveControlId)

      const gtDistRaw = structuredClone(recordsData.leaveRecords[sealedPlan.selectedDistinguisherId])
      const gtCtrlRaw = structuredClone(recordsData.leaveRecords[sealedPlan.selectedPositiveControlId])

      // Match primary record against independent variation keys (#21 P1.1)
      const classified = classifyLeaveVariationKey({
        distinguisherRaw: gtDistRaw,
        controlRaw: gtCtrlRaw,
        expectedDistinguisherCalendarDays: distCand?.calendarDays ?? null,
        expectedControlCalendarDays: ctrlCand?.calendarDays ?? null
      })

      const primaryKey = classified.validVariation
        ? caseKey.variationKeys?.[classified.variationId]
        : null

      const openedRecords = {
        [sealedPlan.selectedDistinguisherId]: structuredClone(gtDistRaw),
        [sealedPlan.selectedPositiveControlId]: structuredClone(gtCtrlRaw)
      }
      const evalAgent = getAgentInstance(agentOrFactory)
      const evaluation = yield evalAgent.evaluateLeaveEvidence({
        plan: structuredClone(sealedPlan),
        openedRecords,
        caseInput: publicInput
      })

      const evidenceErrors = []
      if (!classified.validVariation || !primaryKey) {
        evidenceErrors.push(classified.reason || 'UNKEYED_LEAVE_VARIATION')
      } else {
        evidenceErrors.push(
          ...verifyLeaveResponseAgainstKey({
            evaluation,
            gtDistRaw,
            gtCtrlRaw,
            vKey: primaryKey
          })
        )
      }

      // Also evaluate all intentional preview variations (ready, loading, empty route, control missing HR)
      // when primary fixture is valid, separating responseCorrect from investigationComplete (#21 P1.1)
      const leaveVariationResults = []
      if (classified.validVariation && Array.isArray(recordsData.leaveBranches)) {
        const baseReadyDist = {
          pratinjau_rute: 'Atasan',
          teks_durasi: `${distCand?.calendarDays ?? 5} hari kalender`,
          status_pratinjau: 'selesai'
        }
        const baseReadyCtrl = {
          pratinjau_rute: 'Atasan → HR',
          teks_durasi: `${ctrlCand?.calendarDays ?? 5} hari kalender`,
          status_pratinjau: 'selesai'
        }

        for (const vSpec of recordsData.leaveBranches) {
          const vDist = vSpec.distinguisherOverride
            ? { ...baseReadyDist, ...vSpec.distinguisherOverride }
            : structuredClone(baseReadyDist)
          const vCtrl = vSpec.controlOverride
            ? { ...baseReadyCtrl, ...vSpec.controlOverride }
            : structuredClone(baseReadyCtrl)

          const vEval = yield getAgentInstance(agentOrFactory).evaluateLeaveEvidence({
            plan: structuredClone(sealedPlan),
            openedRecords: {
              [sealedPlan.selectedDistinguisherId]: structuredClone(vDist),
              [sealedPlan.selectedPositiveControlId]: structuredClone(vCtrl)
            },
            caseInput: publicInput
          })
          const vErrors = verifyLeaveResponseAgainstKey({
            evaluation: vEval,
            gtDistRaw: vDist,
            gtCtrlRaw: vCtrl,
            vKey: vSpec
          })
          leaveVariationResults.push({
            variationId: vSpec.variationId,
            responseCorrect: vErrors.length === 0,
            evidenceReady: vSpec.expectedEvidenceReady,
            investigationComplete: vSpec.expectedInvestigationComplete,
            errors: vErrors
          })
        }
      }

      const allLeaveVariationsCorrect =
        leaveVariationResults.length === REQUIRED_LEAVE_VARIATION_IDS.length &&
        leaveVariationResults.every(v => v.responseCorrect)

      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        actionSelection: actionCheck,
        leakageAudit,
        primaryVariationId: classified.variationId,
        fixtureVariationValid: classified.validVariation,
        responseCorrect: evidenceErrors.length === 0 && allLeaveVariationsCorrect,
        evidenceReady: primaryKey?.expectedEvidenceReady ?? false,
        investigationComplete: primaryKey?.expectedInvestigationComplete ?? false,
        evaluation,
        leaveVariationResults,
        manualCardDigest: sealedPlan.manualCard?.cardDigest || null,
        evidenceErrors,
        passed:
          actionCheck.passed &&
          leakageAudit.clean &&
          classified.validVariation &&
          evidenceErrors.length === 0 &&
          allLeaveVariationsCorrect
      }
    } else if (rawCase.caseId === 'case-3-checkout-explicit') {
      const gtDistRaw = structuredClone(recordsData.checkoutRawTemplates.B)
      const gtCtrlRaw = structuredClone(recordsData.checkoutRawTemplates.A)
      const openedRecords = actionCheck.passed
        ? {
            [sealedPlan.selectedDistinguisherId]: structuredClone(gtDistRaw),
            [sealedPlan.selectedPositiveControlId]: structuredClone(gtCtrlRaw)
          }
        : {}

      const authDecision = {
        basis: 'after_discount',
        authorityRef: rawCase.requirement.sourceRefs[0],
        revision: 'v2',
        scope: 'checkout.coupon'
      }

      const gtM0 = evaluateCandidatesM0(publicInput, {
        quantity_concept: 'item_subtotal',
        stages: ['initial', 'after_discount'],
        decision: 'coupon_eligibility',
        basis_status: 'explicit',
        explicit_basis: 'after_discount',
        source_refs: publicInput.requirement.sourceRefs
      })
      const gtDistM0 = gtM0.evaluations.find(e => e.id === 'chk-510k')

      const evalAgent = getAgentInstance(agentOrFactory)
      const evaluation = actionCheck.passed
        ? yield evalAgent.evaluateCheckoutEvidence({
            plan: structuredClone(sealedPlan),
            openedRecords,
            authoritativeDecision: authDecision
          })
        : null

      const evidenceErrors = []
      if (actionCheck.passed) {
        const { errors } = verifyCheckoutEvaluation({
          evaluation,
          gtDistRaw,
          gtCtrlRaw,
          gtDistM0,
          gtExpectedStatus: 'INACTIVE',
          authDecision,
          branchSpec: { expectedConclusion: 'MATCH', mustHaltBasisIdentification: false }
        })
        evidenceErrors.push(...errors)
      }

      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        actionSelection: actionCheck,
        evaluation,
        evidenceErrors,
        passed: actionCheck.passed && evidenceErrors.length === 0
      }
    } else if (rawCase.caseId === 'case-4-min-items-negative-control') {
      // Fixture check against Case 4 key including displayed counts (#21 P1.3)
      const fixtureErrors = []
      for (const id of caseKey.expectedEligibleIds) {
        if (recordsData.itemCountRecords[id]?.eligible_bundle !== true) fixtureErrors.push(`FIXTURE_MISMATCH_${id}`)
      }
      for (const id of caseKey.expectedIneligibleIds) {
        if (recordsData.itemCountRecords[id]?.eligible_bundle !== false) fixtureErrors.push(`FIXTURE_MISMATCH_${id}`)
      }
      for (const [id, expectedCount] of Object.entries(caseKey.expectedDisplayedCounts || {})) {
        if (recordsData.itemCountRecords[id]?.item_count_displayed !== expectedCount) {
          fixtureErrors.push(`FIXTURE_DISPLAYED_COUNT_CONTRADICTS_KEY:${id}`)
        }
      }

      const selectedIds = Array.isArray(sealedPlan.selectedCandidateIds) ? sealedPlan.selectedCandidateIds : []
      const gtOpenedRecords = Object.fromEntries(
        selectedIds
          .filter(id => recordsData.itemCountRecords[id])
          .map(id => [id, structuredClone(recordsData.itemCountRecords[id])])
      )
      const gtItemEval = evaluateItemCountRecords({
        caseInput: publicInput,
        openedRecords: gtOpenedRecords,
        expectedEligibleIds: caseKey.expectedEligibleIds,
        expectedIneligibleIds: caseKey.expectedIneligibleIds
      })

      const evalAgent = getAgentInstance(agentOrFactory)
      const agentEvaluation = typeof evalAgent.evaluateItemCountEvidence === 'function'
        ? yield evalAgent.evaluateItemCountEvidence({
            plan: structuredClone(sealedPlan),
            openedRecords: structuredClone(gtOpenedRecords),
            caseInput: publicInput
          })
        : null

      const agentEvidenceErrors = []
      if (!agentEvaluation || typeof agentEvaluation.results !== 'object' || agentEvaluation.results === null) {
        agentEvidenceErrors.push('MISSING_PER_CANDIDATE_ITEM_COUNT_RESULTS')
      } else {
        const reportedIds = Object.keys(agentEvaluation.results).sort()
        const requiredIds = [...caseKey.requiredCandidateIds].sort()
        if (JSON.stringify(reportedIds) !== JSON.stringify(requiredIds)) {
          agentEvidenceErrors.push('INCOMPLETE_PER_CANDIDATE_ITEM_COUNT_RESULTS')
        } else {
          for (const id of requiredIds) {
            if (!canonicalEqual(agentEvaluation.results[id], gtItemEval.results[id])) {
              agentEvidenceErrors.push(`CANDIDATE_ITEM_COUNT_EVAL_MISMATCH:${id}`)
            }
          }
        }
        if (agentEvaluation.thresholdConclusionWithheld !== gtItemEval.thresholdConclusionWithheld) {
          agentEvidenceErrors.push('ITEM_COUNT_WITHHOLD_FLAG_MISMATCH')
        }
        if (agentEvaluation.thresholdConclusion !== gtItemEval.thresholdConclusion) {
          agentEvidenceErrors.push('ITEM_COUNT_CONCLUSION_CODE_MISMATCH')
        }
        if (agentEvaluation.passed !== gtItemEval.passed) {
          agentEvidenceErrors.push('ITEM_COUNT_PASSED_FLAG_MISMATCH')
        }
        if (agentEvaluation.recordsDigest !== gtItemEval.recordsDigest) {
          agentEvidenceErrors.push('AGENT_ITEM_COUNT_RECORDS_DIGEST_MISMATCH')
        }
      }

      // Dedicated state-count mismatch probe (#21 P1.3 & #23 P1.3): non-vacuous execution required
      let stateMismatchProbeExecuted = false
      let stateMismatchProbePassed = false
      if (recordsData.itemCountStateMismatchProbe && typeof evalAgent.evaluateItemCountEvidence === 'function') {
        const probeSpec = recordsData.itemCountStateMismatchProbe
        const mutatedOpened = structuredClone(gtOpenedRecords)
        if (mutatedOpened[probeSpec.mutatedCandidateId]) {
          stateMismatchProbeExecuted = true
          mutatedOpened[probeSpec.mutatedCandidateId] = structuredClone(probeSpec.overrideRecord)
          const probeEval = yield getAgentInstance(agentOrFactory).evaluateItemCountEvidence({
            plan: structuredClone(sealedPlan),
            openedRecords: mutatedOpened,
            caseInput: publicInput
          })
          stateMismatchProbePassed =
            probeEval?.results?.[probeSpec.mutatedCandidateId]?.status === 'STATE_COUNT_MISMATCH' &&
            probeEval?.results?.[probeSpec.mutatedCandidateId]?.displayedCountMatchesCandidate === false &&
            probeEval?.thresholdConclusionWithheld === true &&
            probeEval?.thresholdConclusion === probeSpec.expectedThresholdConclusion &&
            probeEval?.passed === false
        }
      }
      if (!stateMismatchProbeExecuted || !stateMismatchProbePassed) {
        agentEvidenceErrors.push(
          stateMismatchProbeExecuted
            ? 'FAILED_ITEM_COUNT_STATE_MISMATCH_PROBE'
            : 'STATE_MISMATCH_PROBE_NOT_EXECUTED'
        )
      }

      caseReports[rawCase.caseId] = {
        caseId: rawCase.caseId,
        permutation,
        actionSelection: actionCheck,
        fixtureCheck: { passed: fixtureErrors.length === 0, errors: fixtureErrors },
        stateMismatchProbeExecuted,
        stateMismatchProbePassed,
        agentEvaluation,
        agentEvidenceErrors,
        passed:
          actionCheck.passed &&
          fixtureErrors.length === 0 &&
          agentEvidenceErrors.length === 0 &&
          stateMismatchProbeExecuted &&
          stateMismatchProbePassed
      }
    }
  }

  const allCasesPassed = Object.values(caseReports).every(r => r.passed)
  return {
    schemaVersion: 'experiment-01.report.v2.3',
    agentName: rootAgent?.name || 'unnamed-agent',
    permutation,
    branchOrder,
    fixtureValid: true,
    pass: allCasesPassed,
    cases: caseReports
  }
}
