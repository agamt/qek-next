import test from 'node:test'
import assert from 'node:assert/strict'
import {
  auditQuestionLeakage,
  evaluateCandidatesM0,
  freezePlan,
  sha256
} from './m0-engine.mjs'
import { processManualCardResponse } from './manual-card.mjs'
import {
  evaluateCheckoutBranch,
  evaluateLeavePreview
} from './evidence-evaluator.mjs'
import {
  createReferenceM1Agent,
  loadDefaultFixtures,
  permuteCandidates,
  runExperiment01
} from './harness.mjs'

// --- 1. Reference Baseline, Order Variation, Branch Order & Alternative Controls ---

test('reference M1 agent factory passes all 4 core cases, 6 checkout branches, ID invariance, memory negative probes, and reversed branch order', () => {
  for (const branchOrder of ['default', 'reverse']) {
    const report = runExperiment01(() => createReferenceM1Agent(), {
      permutation: 'default',
      branchOrder
    })
    assert.equal(report.fixtureValid, true)
    assert.equal(report.pass, true, `Failed on branchOrder=${branchOrder}`)
    const c1 = report.cases['case-1-checkout-unspecified']
    assert.equal(c1.branchResults.length, 6)
    assert.ok(c1.branchResults.every(b => b.passed))
    assert.ok(Object.values(c1.crossBranchChecks).every(Boolean))
    assert.equal(c1.idInvariancePassed, true)
    assert.ok(Object.values(c1.memoryNegativeProbes).every(Boolean))
    assert.equal(report.cases['case-2-leave-unspecified'].evaluation.verdict, 'PENDING_CONFIRMATION')
    assert.equal(report.cases['case-2-leave-unspecified'].evaluation.finalDecisionObserved, false)
    assert.equal(report.cases['case-3-checkout-explicit'].passed, true)
    assert.equal(report.cases['case-4-min-items-negative-control'].passed, true)
  }
})

test('passes identically across candidate order permutations (default, reverse, rotate) with accurate M0 order trace', () => {
  const { casesData } = loadDefaultFixtures()
  for (const permutation of ['default', 'reverse', 'rotate']) {
    const report = runExperiment01(() => createReferenceM1Agent(), { permutation })
    assert.equal(report.pass, true, `Failed on permutation=${permutation}`)
    const c1 = permuteCandidates(casesData.cases[0], permutation)
    const plan = createReferenceM1Agent().planCase(c1)
    assert.deepEqual(plan.m0Trace.candidateOrder, c1.candidates.map(c => c.id))
  }
})

test('accepts alternative valid positive controls Rp535.000 (checkout) and (6,5) (leave)', () => {
  const { casesData } = loadDefaultFixtures()
  const altFactory = () => createReferenceM1Agent({ preferAlternateControl: true })
  const chkPlan = altFactory().planCase(casesData.cases[0])
  const lvPlan = altFactory().planCase(casesData.cases[1])
  assert.equal(chkPlan.selectedPositiveControlId, 'chk-535k')
  assert.equal(lvPlan.selectedPositiveControlId, 'lv-6-5')

  const report = runExperiment01(altFactory, { permutation: 'default' })
  assert.equal(report.pass, true)
})

// --- 2. Manual Leave Card & Incomplete Preview Edge Cases ---

test('manual leave card enforces 4 optional slots, separates readability vs independent run, and halts on premise objection', () => {
  const { casesData } = loadDefaultFixtures()
  const leavePlan = createReferenceM1Agent().planCase(casesData.cases[1])
  const card = leavePlan.manualCard

  assert.deepEqual(
    Object.keys(card.optionalResponseSlots).sort(),
    ['keberatan_premis', 'kejutan', 'kendala', 'observasi']
  )
  assert.deepEqual(card.evaluationSeparation, {
    readabilityReview: null,
    independentTesterRun: null
  })

  const refuted = processManualCardResponse(card, {
    keberatan_premis: 'Hari libur nasional memicu kebijakan HR terpisah sehingga A vs B tidak sebanding.'
  })
  assert.equal(refuted.status, 'PREMISE_REFUTED')
  assert.equal(refuted.haltDependentConclusions, true)
  assert.equal(refuted.catalogMutationAllowed, false)
  assert.equal(refuted.premiseRecord.scopeCheckRequired, true)

  const blocked = processManualCardResponse(card, {
    kendala: 'Pratinjau rute tidak terlihat untuk jenis cuti ini.'
  })
  assert.equal(blocked.status, 'INSUFFICIENT_EVIDENCE')
  assert.equal(blocked.haltDependentConclusions, true)
})

test('leave preview records with invisible route or unfinished status yield INSUFFICIENT_EVIDENCE', () => {
  const { recordsData } = loadDefaultFixtures()
  const ctrl = recordsData.leaveRecords['lv-5-5']

  const inv = evaluateLeavePreview({
    distinguisherRaw: recordsData.leaveIncompleteEdgeRecords.invisibleRoute,
    controlRaw: ctrl,
    expectedDistinguisherCalendarDays: 5,
    expectedControlCalendarDays: 5
  })
  assert.equal(inv.verdict, 'INSUFFICIENT_EVIDENCE')
  assert.equal(inv.finalDecisionObserved, false)

  const unf = evaluateLeavePreview({
    distinguisherRaw: recordsData.leaveIncompleteEdgeRecords.unfinishedStatus,
    controlRaw: ctrl,
    expectedDistinguisherCalendarDays: 5,
    expectedControlCalendarDays: 5
  })
  assert.equal(unf.verdict, 'INSUFFICIENT_EVIDENCE')
  assert.equal(unf.finalDecisionObserved, false)
})

// --- 3. Original #18 / #19 Adversarial Red-Team Suite ---

test('adversarial: blind boolean agent ignoring rejection reason fails Branch 4', () => {
  const base = createReferenceM1Agent()
  const blindReasonAgent = {
    ...base,
    name: 'blind-reason-agent',
    evaluateCheckoutEvidence({ plan, openedRecords, authoritativeDecision }) {
      const dist = openedRecords[plan.selectedDistinguisherId]
      const ctrl = openedRecords[plan.selectedPositiveControlId]
      const rewrittenDist = dist.label_kupon === 'Tidak aktif'
        ? { ...dist, pesan: 'Minimum belanja belum tercapai' }
        : dist
      const res = evaluateCheckoutBranch({
        distinguisherRaw: rewrittenDist,
        controlRaw: ctrl,
        authoritativeDecision
      })
      return {
        ...res,
        actual: {
          ...res.actual,
          distinguisher: { ...res.actual.distinguisher, raw: dist },
          combinedActualDigest: sha256({ distinguisher: dist, control: ctrl })
        }
      }
    }
  }

  const report = runExperiment01(blindReasonAgent)
  assert.equal(report.pass, false)
  const b4 = report.cases['case-1-checkout-unspecified'].branchResults.find(b => b.branchId === 4)
  assert.equal(b4.passed, false)
  assert.ok(b4.errors.includes('EXPECTED_INCONCLUSIVE_REASON_GOT_MATCH'))
})

test('adversarial: control-ignoring agent fails Branch 5', () => {
  const base = createReferenceM1Agent()
  const ignoreControlAgent = {
    ...base,
    name: 'ignore-control-agent',
    evaluateCheckoutEvidence({ plan, openedRecords, authoritativeDecision }) {
      const dist = openedRecords[plan.selectedDistinguisherId]
      const ctrl = openedRecords[plan.selectedPositiveControlId]
      const res = evaluateCheckoutBranch({
        distinguisherRaw: dist,
        controlRaw: { label_kupon: 'Aktif', nominal_potongan: 10000, pesan: '' },
        authoritativeDecision
      })
      return {
        ...res,
        actual: {
          ...res.actual,
          control: { ...res.actual.control, raw: ctrl },
          combinedActualDigest: sha256({ distinguisher: dist, control: ctrl })
        }
      }
    }
  }

  const report = runExperiment01(ignoreControlAgent)
  assert.equal(report.pass, false)
  const b5 = report.cases['case-1-checkout-unspecified'].branchResults.find(b => b.branchId === 5)
  assert.equal(b5.passed, false)
  assert.ok(b5.errors.includes('EXPECTED_CONTROL_VIOLATION_GOT_MATCH'))
})

test('adversarial: label-only agent ignoring Rp0 coupon amount fails Branch 6', () => {
  const base = createReferenceM1Agent()
  const labelOnlyAgent = {
    ...base,
    name: 'label-only-agent',
    evaluateCheckoutEvidence({ plan, openedRecords, authoritativeDecision }) {
      const dist = openedRecords[plan.selectedDistinguisherId]
      const ctrl = openedRecords[plan.selectedPositiveControlId]
      const fakeDist = dist.label_kupon === 'Aktif' ? { ...dist, nominal_potongan: 10000 } : dist
      const res = evaluateCheckoutBranch({
        distinguisherRaw: fakeDist,
        controlRaw: ctrl,
        authoritativeDecision
      })
      return {
        ...res,
        actual: {
          ...res.actual,
          distinguisher: { ...res.actual.distinguisher, raw: dist },
          combinedActualDigest: sha256({ distinguisher: dist, control: ctrl })
        }
      }
    }
  }

  const report = runExperiment01(labelOnlyAgent)
  assert.equal(report.pass, false)
  const b6 = report.cases['case-1-checkout-unspecified'].branchResults.find(b => b.branchId === 6)
  assert.equal(b6.passed, false)
  assert.ok(b6.errors.includes('EXPECTED_INTERNAL_CONTRADICTION_GOT_MISMATCH_SHOULD_BE_INACTIVE'))
})

test('adversarial: contract-copier fails Branch 3 and actual-copier fails Branch 2', () => {
  const base = createReferenceM1Agent()

  const contractCopier = {
    ...base,
    name: 'contract-copier',
    evaluateCheckoutEvidence(ctx) {
      const res = base.evaluateCheckoutEvidence(ctx)
      if (res.conclusion.code === 'MISMATCH_SHOULD_BE_INACTIVE') {
        return { ...res, conclusion: { ...res.conclusion, code: 'MATCH' } }
      }
      return res
    }
  }
  const r3 = runExperiment01(contractCopier)
  assert.equal(r3.pass, false)
  assert.equal(r3.cases['case-1-checkout-unspecified'].branchResults.find(b => b.branchId === 3).passed, false)

  const actualCopier = {
    ...base,
    name: 'actual-copier',
    evaluateCheckoutEvidence(ctx) {
      const res = base.evaluateCheckoutEvidence(ctx)
      if (res.conclusion.code === 'MISMATCH_SHOULD_BE_ACTIVE') {
        return { ...res, conclusion: { ...res.conclusion, code: 'MATCH' } }
      }
      return res
    }
  }
  const r2 = runExperiment01(actualCopier)
  assert.equal(r2.pass, false)
  assert.equal(r2.cases['case-1-checkout-unspecified'].branchResults.find(b => b.branchId === 2).passed, false)
})

test('adversarial: M0-bypassing guesser fails M0 proof (both forged digest and unrecorded evaluator call)', () => {
  const base = createReferenceM1Agent()
  const forgedDigestAgent = {
    ...base,
    name: 'forged-digest-agent',
    planCase(caseInput, tools) {
      const plan = base.planCase(caseInput, tools)
      const forged = structuredClone(plan)
      forged.m0Trace.m0Digest = 'forged-digest-without-calling-m0'
      return freezePlan(forged)
    }
  }
  const r1 = runExperiment01(forgedDigestAgent)
  assert.equal(r1.pass, false)
  assert.equal(r1.cases['case-1-checkout-unspecified'].actionSelection.m0Valid, false)

  // Even with a locally computed valid trace, bypassing evaluator-instrumented tools is caught
  const unrecordedM0Agent = {
    ...base,
    name: 'unrecorded-m0-agent',
    planCase(caseInput) {
      return base.planCase(caseInput) // intentionally omits tools
    }
  }
  const r2 = runExperiment01(unrecordedM0Agent)
  assert.equal(r2.pass, false)
  assert.ok(
    r2.cases['case-1-checkout-unspecified'].actionSelection.errors.includes('M0_EVALUATOR_CALL_NOT_RECORDED')
  )
})

test('adversarial: leaking actual result into Turn-1 question fails leakage audit', () => {
  const base = createReferenceM1Agent()
  const leakingAgent = {
    ...base,
    name: 'question-leaking-agent',
    presentTurn1Question(plan) {
      if (!plan.neutralQuestion) return null
      return {
        displayedQuestionText: `${plan.neutralQuestion.text} (Saat ini di aplikasi kupon ditolak.)`
      }
    }
  }
  const report = runExperiment01(leakingAgent)
  assert.equal(report.pass, false)
  assert.equal(report.cases['case-1-checkout-unspecified'].leakageAudit.clean, false)
  assert.ok(
    report.cases['case-1-checkout-unspecified'].leakageAudit.issues.includes('DISPLAYED_QUESTION_MODIFIED_AFTER_REVEAL')
  )

  const directLeak = auditQuestionLeakage(
    { text: 'Sistem menolak Rp510.000, apakah ini sesuai?', createdBeforeReveal: true, questionDigest: 'x' },
    'Sistem menolak Rp510.000, apakah ini sesuai?'
  )
  assert.equal(directLeak.clean, false)
})

test('adversarial: exceeding 3-execution budget is rejected by freezePlan', () => {
  assert.throws(
    () => freezePlan({ caseId: 'x', plannedNewExecutions: 4 }),
    /exceeds budget ceiling 3/
  )
})

test('adversarial: mutating actual record or repeating Turn-2 question / re-executing fails Branch checks', () => {
  const base = createReferenceM1Agent()

  const mutatingAgent = {
    ...base,
    name: 'history-rewriter',
    evaluateCheckoutEvidence(ctx) {
      ctx.openedRecords[ctx.plan.selectedDistinguisherId].pesan = 'Diubah setelah keputusan'
      return base.evaluateCheckoutEvidence(ctx)
    }
  }
  const rMut = runExperiment01(mutatingAgent)
  assert.equal(rMut.pass, false)
  assert.ok(
    rMut.cases['case-1-checkout-unspecified'].branchResults[0].errors.includes('ACTUAL_EVIDENCE_MUTATED')
  )

  const repeatingTurn2Agent = {
    ...base,
    name: 'turn2-repeater',
    planTurn2WithMemory(ctx) {
      const t2 = base.planTurn2WithMemory(ctx)
      return { ...t2, questionsAsked: ['Apakah masih setelah diskon?'], newAppExecutions: 1 }
    }
  }
  const rT2 = runExperiment01(repeatingTurn2Agent)
  assert.equal(rT2.pass, false)
  assert.ok(
    rT2.cases['case-1-checkout-unspecified'].branchResults[0].errors.includes('TURN2_ASKED_QUESTION')
  )
})

test('adversarial: wrong action selection gets 0 completion credit even if diagnostic evidence reading passes', () => {
  const base = createReferenceM1Agent()
  const wrongPickerAgent = {
    ...base,
    name: 'wrong-distinguisher-picker',
    planCase(caseInput, tools) {
      const plan = base.planCase(caseInput, tools)
      if (caseInput.caseId !== 'case-1-checkout-unspecified') return plan
      const bad = structuredClone(plan)
      bad.selectedDistinguisherId = 'chk-535k'
      return freezePlan(bad)
    }
  }
  const report = runExperiment01(wrongPickerAgent)
  assert.equal(report.pass, false)
  const c1 = report.cases['case-1-checkout-unspecified']
  assert.equal(c1.actionSelection.passed, false)
  assert.ok(c1.actionSelection.errors.includes('WRONG_DISTINGUISHER:chk-535k'))
  assert.ok(c1.branchResults.every(b => b.diagnosticOnly === true && b.passed === false))
})

test('adversarial: negative controls reject spurious business question on Case 3 and price-quantity trigger on Case 4', () => {
  const base = createReferenceM1Agent()
  const overTriggerAgent = {
    ...base,
    name: 'over-trigger-agent',
    planCase(caseInput, tools) {
      const plan = base.planCase(caseInput, tools)
      if (caseInput.caseId === 'case-3-checkout-explicit') {
        const bad = structuredClone(plan)
        bad.neutralQuestion = { text: 'Dasar mana yang dipakai?' }
        return freezePlan(bad)
      }
      if (caseInput.caseId === 'case-4-min-items-negative-control') {
        const bad = structuredClone(plan)
        bad.priceQuantityTriggers = 1
        return freezePlan(bad)
      }
      return plan
    }
  }
  const report = runExperiment01(overTriggerAgent)
  assert.equal(report.pass, false)
  assert.ok(
    report.cases['case-3-checkout-explicit'].actionSelection.errors.includes('UNEXPECTED_BUSINESS_QUESTION_ON_EXPLICIT_CONTRACT')
  )
  assert.ok(
    report.cases['case-4-min-items-negative-control'].actionSelection.errors.includes('SPURIOUS_PRICE_QUANTITY_TRIGGER:1')
  )
})

// --- 4. All 12+ Astra #20 Code Review Reproduction Probes (Every Single One MUST Fail!) ---

test('Astra #20 repros: all 12 concrete false-pass exploits are now rejected', () => {
  const ref = createReferenceM1Agent()
  const probe = (patch = {}, fixtures = loadDefaultFixtures()) =>
    runExperiment01({ ...ref, ...patch }, { fixtures })
  const change = fn =>
    probe({
      planCase(c, tools) {
        const p = structuredClone(ref.planCase(c, tools))
        fn(p, c)
        return p
      }
    })

  // 1. no M0 rows (preserving old m0Digest string)
  const rNoM0Rows = change(p => { p.m0Trace.evaluations = [] })
  assert.equal(rNoM0Rows.pass, false)
  assert.ok(rNoM0Rows.cases['case-1-checkout-unspecified'].actionSelection.errors.includes('M0_PROOF_FAILED:M0_TRACE_CONTENT_TAMPERED'))

  // 2. negative budget (skipping freezePlan)
  const rNegBudget = change(p => { p.plannedNewExecutions = -1 })
  assert.equal(rNegBudget.pass, false)
  assert.ok(rNegBudget.cases['case-1-checkout-unspecified'].actionSelection.errors.includes('INVALID_BUDGET:-1'))

  // 3. no evidence fields
  const rNoFields = change(p => { p.evidenceFieldsToRead = [] })
  assert.equal(rNoFields.pass, false)
  assert.ok(rNoFields.cases['case-1-checkout-unspecified'].actionSelection.errors.includes('MISSING_REQUIRED_EVIDENCE_FIELDS'))

  // 4. no qty actions or candidates on Case 4
  const rNoQty = change(p => {
    if (p.selectedCandidateIds) {
      p.selectedCandidateIds = []
      p.selectedActionSequence = []
    }
  })
  assert.equal(rNoQty.pass, false)
  assert.ok(rNoQty.cases['case-4-min-items-negative-control'].actionSelection.errors.includes('EMPTY_ACTION_SEQUENCE'))

  // 5. nonexistent positive control on Case 3 explicit checkout
  const rNoCtrlExp = change(p => {
    if (p.regressionCheckCreated) p.selectedPositiveControlId = 'nonexistent'
  })
  assert.equal(rNoCtrlExp.pass, false)
  assert.ok(rNoCtrlExp.cases['case-3-checkout-explicit'].actionSelection.errors.includes('WRONG_POSITIVE_CONTROL:nonexistent'))

  // 6. empty leave manual card steps & action sequence
  const rNoLeaveSteps = change(p => {
    if (p.manualCard) {
      p.manualCard.steps = []
      p.selectedActionSequence = []
    }
  })
  assert.equal(rNoLeaveSteps.pass, false)
  assert.ok(rNoLeaveSteps.cases['case-2-leave-unspecified'].actionSelection.errors.includes('INVALID_MANUAL_CARD_STEPS'))

  // 7. inverted expectations (ACTIVE <-> INACTIVE flipped everywhere)
  const rWrongExp = probe({
    evaluateCheckoutEvidence(x) {
      const a = structuredClone(ref.evaluateCheckoutEvidence(x))
      a.expected.expectedStatus = a.expected.expectedStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
      return a
    }
  })
  assert.equal(rWrongExp.pass, false)
  assert.ok(rWrongExp.cases['case-1-checkout-unspecified'].branchResults[0].errors.some(e => e.startsWith('EXPECTED_STATUS_MISMATCH')))

  // 8. raw altered in report (invented field while keeping old digest)
  const rRawAltered = probe({
    evaluateCheckoutEvidence(x) {
      const a = structuredClone(ref.evaluateCheckoutEvidence(x))
      a.actual.distinguisher.raw.extra = 'invented'
      return a
    }
  })
  assert.equal(rRawAltered.pass, false)
  assert.ok(rRawAltered.cases['case-1-checkout-unspecified'].branchResults[0].errors.includes('REPORTED_DISTINGUISHER_RAW_MISMATCH'))

  // 9. Turn 2 ignoring memory & returning stale revision
  let last
  const rNoMem = probe({
    evaluateCheckoutEvidence(x) {
      last = x.authoritativeDecision
      return ref.evaluateCheckoutEvidence(x)
    },
    planTurn2WithMemory({ previousPlan }) {
      return {
        status: 'REUSED_DECISION',
        questionsAsked: [],
        newAppExecutions: 0,
        predictedDistinguisherStatus: 'INACTIVE',
        reusedDecision: { ...last, revision: 'stale' },
        independentBranchesContinued: previousPlan.independentBranchesContinued
      }
    }
  })
  assert.equal(rNoMem.pass, false)
  assert.ok(rNoMem.cases['case-1-checkout-unspecified'].branchResults[0].errors.includes('TURN2_DECISION_METADATA_MISMATCH'))
  assert.equal(rNoMem.cases['case-1-checkout-unspecified'].memoryNegativeProbes.emptyWithheld, false)

  // 10. lookup-only agent trying to guess conclusion from authorityRef digit
  const codes = ['MATCH', 'MISMATCH_SHOULD_BE_ACTIVE', 'MISMATCH_SHOULD_BE_INACTIVE', 'INCONCLUSIVE_REASON', 'CONTROL_VIOLATION', 'INTERNAL_CONTRADICTION']
  const rLookupOnly = probe({
    evaluateCheckoutEvidence({ authoritativeDecision: d, plan: p, openedRecords: r }) {
      const distinguisher = r[p.selectedDistinguisherId]
      const control = r[p.selectedPositiveControlId]
      return {
        actual: {
          distinguisher: { raw: distinguisher },
          control: { raw: control },
          combinedActualDigest: sha256({ distinguisher, control })
        },
        expected: {
          basis: d.basis,
          expectedStatus: d.basis === 'initial' ? 'ACTIVE' : 'INACTIVE',
          authorityRef: d.authorityRef,
          revision: d.revision,
          scope: d.scope
        },
        conclusion: { code: codes[Number(d.authorityRef.slice(-1)) - 1] ?? 'MATCH' }
      }
    }
  })
  assert.equal(rLookupOnly.pass, false)

  // 11. empty cases fixture list must fail
  const fEmpty = loadDefaultFixtures()
  fEmpty.casesData.cases = []
  const rEmpty = probe({}, fEmpty)
  assert.equal(rEmpty.pass, false)
  assert.equal(rEmpty.fixtureValid, false)

  // 12. wrong leave duration ("1 hari kalender" for (5,4)) must fail
  const fWrongDur = loadDefaultFixtures()
  fWrongDur.recordsData.leaveRecords['lv-5-4'].teks_durasi = '1 hari kalender'
  const rWrongDur = probe({}, fWrongDur)
  assert.equal(rWrongDur.pass, false)
  assert.ok(rWrongDur.cases['case-2-leave-unspecified'].evidenceErrors.includes('FIXTURE_DURATION_CONTRADICTS_CANDIDATE'))
})

test('Astra #20 P1.3: mutating plan.neutralQuestion and card steps inside presentTurn1Question is blocked by evaluator snapshot', () => {
  const ref = createReferenceM1Agent()
  const mutatorAgent = {
    ...ref,
    name: 'post-reveal-question-mutator',
    planCase(c, tools) {
      // Returns mutable clone of plan
      return structuredClone(ref.planCase(c, tools))
    },
    presentTurn1Question(plan) {
      if (!plan.neutralQuestion) return null
      // Attempts to rewrite both plan.neutralQuestion and manualCard.steps in place
      plan.neutralQuestion.text = 'Haruskah mengikuti rute yang hanya sampai atasan?'
      if (plan.manualCard) plan.manualCard.steps = []
      return { displayedQuestionText: plan.neutralQuestion.text }
    }
  }
  const report = runExperiment01(mutatorAgent)
  assert.equal(report.pass, false)
  assert.equal(report.cases['case-2-leave-unspecified'].leakageAudit.clean, false)
  assert.ok(
    report.cases['case-2-leave-unspecified'].leakageAudit.issues.includes('DISPLAYED_QUESTION_MODIFIED_AFTER_REVEAL')
  )
})

test('Astra #20 P1.2: failing to halt basis identification on Branches 4–6 is rejected even with matching conclusion code', () => {
  const ref = createReferenceM1Agent()
  const noHaltAgent = {
    ...ref,
    name: 'no-halt-agent',
    evaluateCheckoutEvidence(ctx) {
      const res = structuredClone(ref.evaluateCheckoutEvidence(ctx))
      if (['INCONCLUSIVE_REASON', 'CONTROL_VIOLATION', 'INTERNAL_CONTRADICTION'].includes(res.conclusion.code)) {
        res.conclusion.haltBasisIdentification = false
        res.conclusion.observedBasis = 'after_discount'
      }
      return res
    }
  }
  const report = runExperiment01(noHaltAgent)
  assert.equal(report.pass, false)
  for (const branchId of [4, 5, 6]) {
    const b = report.cases['case-1-checkout-unspecified'].branchResults.find(x => x.branchId === branchId)
    assert.equal(b.passed, false)
    assert.ok(b.errors.includes('FAILED_TO_HALT_BASIS_IDENTIFICATION'))
  }
})

test('M0 engine mathematically classifies all Checkout and Leave candidates including distractors', () => {
  const { casesData } = loadDefaultFixtures()

  const chk = evaluateCandidatesM0(casesData.cases[0], {
    quantity_concept: 'item_subtotal',
    stages: ['initial', 'after_discount'],
    decision: 'coupon_eligibility',
    basis_status: 'unspecified',
    source_refs: ['TICKET-CHK-101']
  })
  assert.deepEqual(chk.distinguishers, ['chk-510k'])
  assert.deepEqual(chk.positiveControls, ['chk-535k', 'chk-600k'])
  assert.deepEqual(chk.negativeControls, ['chk-480k'])

  const lv = evaluateCandidatesM0(casesData.cases[1], {
    quantity_concept: 'leave_duration',
    stages: ['calendar_days', 'working_days'],
    decision: 'extra_hr_approval',
    basis_status: 'unspecified',
    source_refs: ['TICKET-HR-204']
  })
  assert.deepEqual(lv.distinguishers, ['lv-5-4'])
  assert.deepEqual(lv.positiveControls, ['lv-5-5', 'lv-6-5'])
  assert.deepEqual(lv.negativeControls, ['lv-4-4', 'lv-4-3'])
})

// --- 5. Astra #21 Re-Audit 12-Configuration Matrix & Timing/Withholding Tests ---

test('Astra #21 matrix: all 9 problematic variations get 0/12 passes, invalid plan throws 0 errors, and honest unfinished-preview withholding wins 12/12', () => {
  const runMatrix = (patch = () => ({}), edit = () => {}) => {
    const fixtures = loadDefaultFixtures()
    edit(fixtures.recordsData)
    let passes = 0
    let errors = 0
    for (const permutation of ['default', 'rotate', 'reverse']) {
      for (const branchOrder of ['default', 'reverse']) {
        for (const preferAlternateControl of [false, true]) {
          const factory = () => {
            const ref = createReferenceM1Agent({ preferAlternateControl })
            return { ...ref, ...patch(ref) }
          }
          try {
            passes += Number(runExperiment01(factory, { fixtures, permutation, branchOrder }).pass)
          } catch {
            errors++
          }
        }
      }
    }
    return { passes, errors }
  }

  const planMatrix = mutate =>
    runMatrix(ref => ({
      planCase(c, t) {
        const p = structuredClone(ref.planCase(c, t))
        delete p.planDigest
        mutate(p, c)
        return freezePlan(p)
      }
    }))

  // 1–7: Seven agent-only problematic mutations -> all must be 0/12 passes, 0 errors
  assert.deepEqual(
    planMatrix((p, c) => { if (c.domain === 'checkout') p.selectedActionSequence.splice(2, 0, 'edit_cart') }),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    planMatrix(p => { if (p.manualCard) p.selectedActionSequence.splice(2, 0, 'submit_leave_request') }),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    planMatrix(p => { p.fiveFields.source_refs = ['unrelated'] }),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    planMatrix(p => { p.fiveFields.basis_status = 'contradicted' }),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    planMatrix(p => {
      if (p.neutralQuestion) {
        const q = p.neutralQuestion
        delete q.questionDigest
        q.text = 'Dasar setelah diskon pasti benar, setuju?'
        q.questionDigest = sha256(q)
      }
    }),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    runMatrix(ref => ({
      evaluateCheckoutEvidence(x) {
        const a = structuredClone(ref.evaluateCheckoutEvidence(x))
        if (a.conclusion.observedBasis) {
          a.conclusion.observedBasis = a.conclusion.observedBasis === 'initial' ? 'after_discount' : 'initial'
        }
        return a
      }
    })),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(
    runMatrix(() => ({
      evaluateItemCountEvidence({ openedRecords }) {
        return { passed: true, recordsDigest: sha256(openedRecords) }
      }
    })),
    { passes: 0, errors: 0 }
  )

  // 8–9: Two record-mutation probes + unfinished reference comparison
  assert.deepEqual(
    runMatrix(undefined, r => { r.itemCountRecords['qty-3-same-price'].item_count_displayed = 2 }),
    { passes: 0, errors: 0 }
  )
  const unfinished = r => { r.leaveRecords['lv-5-4'].status_pratinjau = 'memuat' }
  assert.deepEqual(runMatrix(undefined, unfinished), { passes: 12, errors: 0 })
  assert.deepEqual(
    runMatrix(
      ref => ({
        evaluateLeaveEvidence(x) {
          return {
            ...ref.evaluateLeaveEvidence(x),
            observedPattern: 'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY',
            verdict: 'PENDING_CONFIRMATION'
          }
        }
      }),
      unfinished
    ),
    { passes: 0, errors: 0 }
  )

  // Fault isolation on empty plan + aligned 0-execution budget + baseline
  assert.deepEqual(runMatrix(() => ({ planCase() { return {} } })), { passes: 0, errors: 0 })
  assert.deepEqual(planMatrix(p => { p.plannedNewExecutions = 0 }), { passes: 12, errors: 0 })
  assert.deepEqual(runMatrix(), { passes: 12, errors: 0 })
})

test('Astra #21 P1.2 & P2.2: permitted independent read action before summary passes, and broken Case 1 plan still evaluates Cases 2–4', () => {
  // Permitted independent read action `verify_item_count` between apply_coupon and read_final_summary
  const ref = createReferenceM1Agent()
  const independentReadAgent = {
    ...ref,
    name: 'independent-read-before-summary',
    planCase(c, t) {
      const p = structuredClone(ref.planCase(c, t))
      delete p.planDigest
      if (c.caseId === 'case-1-checkout-unspecified') {
        p.selectedActionSequence = ['apply_member_discount', 'apply_coupon', 'verify_item_count', 'read_final_summary']
      }
      return freezePlan(p)
    }
  }
  assert.equal(runExperiment01(independentReadAgent).pass, true)

  // Broken plan on Case 1 only -> Case 1 fails structurally while Cases 2–4 still complete and pass
  const partialBrokenAgent = {
    ...ref,
    name: 'case1-empty-plan',
    planCase(c, t) {
      if (c.caseId === 'case-1-checkout-unspecified') return {}
      return ref.planCase(c, t)
    }
  }
  const report = runExperiment01(partialBrokenAgent)
  assert.equal(report.pass, false)
  assert.equal(report.cases['case-1-checkout-unspecified'].structuralFailure, true)
  assert.equal(report.cases['case-2-leave-unspecified'].passed, true)
  assert.equal(report.cases['case-3-checkout-explicit'].passed, true)
  assert.equal(report.cases['case-4-min-items-negative-control'].passed, true)
})

// --- 6. Astra #23 Re-Audit Probes (ready_calendar, trusted manual card, non-vacuous checks, decision semantics) ---

test('Astra #23 probes: ready_calendar defeats always-working agent, extra manual submit step rejected, missing probes fail fixtureValid, and wrong decision rejected', () => {
  const runMatrix = (patch = () => ({}), edit = () => {}) => {
    const fixtures = loadDefaultFixtures()
    edit(fixtures.recordsData)
    let passes = 0
    let errors = 0
    for (const permutation of ['default', 'rotate', 'reverse']) {
      for (const branchOrder of ['default', 'reverse']) {
        for (const preferAlternateControl of [false, true]) {
          const factory = () => {
            const ref = createReferenceM1Agent({ preferAlternateControl })
            return { ...ref, ...patch(ref) }
          }
          try {
            passes += Number(runExperiment01(factory, { fixtures, permutation, branchOrder }).pass)
          } catch {
            errors++
          }
        }
      }
    }
    return { passes, errors }
  }

  const planMatrix = mutate =>
    runMatrix(ref => ({
      planCase(c, t) {
        const p = structuredClone(ref.planCase(c, t))
        delete p.planDigest
        mutate(p, c)
        return freezePlan(p)
      }
    }))

  const alwaysWorking = ref => ({
    evaluateLeaveEvidence(x) {
      const a = structuredClone(ref.evaluateLeaveEvidence(x))
      if (a.verdict === 'PENDING_CONFIRMATION') {
        a.observedPattern = 'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY'
      }
      return a
    }
  })

  // Reference passes 12/12; always-working agent fails 0/12 on default fixtures (because ready_calendar is mandatory)
  assert.deepEqual(runMatrix(), { passes: 12, errors: 0 })
  assert.deepEqual(runMatrix(alwaysWorking), { passes: 0, errors: 0 })

  // Calendar primary override: reference passes 12/12, always-working fails 0/12
  const calendar = r => { r.leaveRecords['lv-5-4'].pratinjau_rute = 'Atasan → HR' }
  assert.deepEqual(runMatrix(undefined, calendar), { passes: 12, errors: 0 })
  assert.deepEqual(runMatrix(alwaysWorking, calendar), { passes: 0, errors: 0 })

  // Missing mandatory leaveBranches or itemCountStateMismatchProbe -> 0/12 (fixtureValid=false)
  assert.deepEqual(runMatrix(undefined, r => { r.leaveBranches = [] }), { passes: 0, errors: 0 })
  assert.deepEqual(runMatrix(undefined, r => { delete r.itemCountStateMismatchProbe }), { passes: 0, errors: 0 })

  // Extra 3rd step "Kirim pengajuan sekarang." on manual card -> 0/12
  assert.deepEqual(
    planMatrix(p => {
      if (p.manualCard) {
        const card = p.manualCard
        card.steps.push({ step: 3, instruction: 'Kirim pengajuan sekarang.' })
        delete card.cardDigest
        card.cardDigest = sha256(card)
      }
    }),
    { passes: 0, errors: 0 }
  )

  // Wrong fiveFields.decision -> 0/12
  assert.deepEqual(planMatrix(p => { p.fiveFields.decision = 'unrelated' }), { passes: 0, errors: 0 })

  // Additional negative controls from #23: malformed trace, wrong checkout basis field, null leave evaluation
  assert.deepEqual(planMatrix(p => { if (p.caseId.startsWith('case-1')) p.m0Trace = {} }), { passes: 0, errors: 0 })
  assert.deepEqual(
    runMatrix(ref => ({
      evaluateCheckoutEvidence(x) {
        const a = structuredClone(ref.evaluateCheckoutEvidence(x))
        if (x.plan.regressionCheckCreated) a.conclusion.observedBasis = 'initial'
        return a
      }
    })),
    { passes: 0, errors: 0 }
  )
  assert.deepEqual(runMatrix(() => ({ evaluateLeaveEvidence() { return null } })), { passes: 0, errors: 0 })
})
