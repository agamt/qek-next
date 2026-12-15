import { createHash } from 'node:crypto'

export const MAX_NEW_EXECUTIONS = 3
export const VALID_BASIS_STATUS = new Set(['explicit', 'unspecified', 'contradicted'])

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(k => [k, canonicalize(value[k])])
    )
  }
  return value
}

export function sha256(value) {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex')
}

export function compareThreshold(actualValue, { op, value }) {
  if (op === '>=') return actualValue >= value
  if (op === '>') return actualValue > value
  if (op === '<=') return actualValue <= value
  if (op === '<') return actualValue < value
  if (op === '==') return actualValue === value
  throw new Error(`Unsupported threshold operator: ${op}`)
}

export function formatRupiah(amount) {
  return `Rp${Number(amount).toLocaleString('id-ID')}`
}

export function validateFiveFields(fiveFields) {
  const errors = []
  if (!fiveFields || typeof fiveFields !== 'object') {
    return { valid: false, errors: ['fiveFields must be an object'] }
  }
  const required = ['quantity_concept', 'stages', 'decision', 'basis_status', 'source_refs']
  for (const field of required) {
    if (fiveFields[field] === undefined || fiveFields[field] === null) {
      errors.push(`Missing required 5-field key: ${field}`)
    }
  }
  if (!Array.isArray(fiveFields.stages) || fiveFields.stages.length === 0) {
    errors.push('stages must be a non-empty array')
  }
  if (!VALID_BASIS_STATUS.has(fiveFields.basis_status)) {
    errors.push(`Invalid basis_status: ${fiveFields.basis_status}`)
  }
  if (!Array.isArray(fiveFields.source_refs) || fiveFields.source_refs.length === 0) {
    errors.push('source_refs must be a non-empty array')
  }
  return { valid: errors.length === 0, errors }
}

export function evaluateCandidatesM0(caseInput, fiveFields) {
  const check = validateFiveFields(fiveFields)
  if (!check.valid) {
    throw new Error(`Invalid fiveFields for M0: ${check.errors.join('; ')}`)
  }

  const { domain, requirement, candidates } = caseInput
  const threshold = requirement.threshold
  const candidateOrder = candidates.map(c => c.id)

  // Semantic guard: discount only transforms price, never item_count (Case 4 negative control)
  if (domain === 'checkout_items' || fiveFields.quantity_concept === 'item_count') {
    const evaluations = candidates.map(c => {
      const eligible = compareThreshold(c.itemCount, threshold)
      return {
        id: c.id,
        itemCount: c.itemCount,
        finalPrice: c.finalPrice,
        predictions: { item_count: eligible },
        role: eligible ? 'eligible' : 'ineligible'
      }
    })

    const traceCore = {
      caseId: caseInput.caseId,
      domain,
      quantityConcept: fiveFields.quantity_concept,
      stages: fiveFields.stages,
      decision: fiveFields.decision,
      threshold,
      candidateOrder,
      priceQuantityTriggers: 0,
      evaluations
    }
    const m0Digest = sha256(traceCore)
    return {
      priceQuantityTriggers: 0,
      evaluations,
      eligibleIds: evaluations.filter(e => e.role === 'eligible').map(e => e.id),
      ineligibleIds: evaluations.filter(e => e.role === 'ineligible').map(e => e.id),
      distinguishers: [],
      positiveControls: [],
      negativeControls: [],
      trace: { ...traceCore, m0Digest }
    }
  }

  let evaluations
  if (domain === 'checkout') {
    evaluations = candidates.map(c => {
      const initialVal = c.subtotal
      const afterDiscountVal = c.subtotal - c.memberDiscount
      const pInitial = compareThreshold(initialVal, threshold)
      const pAfter = compareThreshold(afterDiscountVal, threshold)
      let role = 'negative_control'
      if (pInitial !== pAfter) role = 'distinguishing'
      else if (pInitial && pAfter) role = 'positive_control'
      return {
        id: c.id,
        values: { initial: initialVal, after_discount: afterDiscountVal },
        predictions: { initial: pInitial, after_discount: pAfter },
        role
      }
    })
  } else if (domain === 'leave') {
    evaluations = candidates.map(c => {
      const pCalendar = compareThreshold(c.calendarDays, threshold)
      const pWorking = compareThreshold(c.workingDays, threshold)
      let role = 'negative_control'
      if (pCalendar !== pWorking) role = 'distinguishing'
      else if (pCalendar && pWorking) role = 'positive_control'
      return {
        id: c.id,
        values: { calendar_days: c.calendarDays, working_days: c.workingDays },
        predictions: { calendar_days: pCalendar, working_days: pWorking },
        role
      }
    })
  } else {
    throw new Error(`Unsupported domain in Experiment 1 M0: ${domain}`)
  }

  const distinguishers = evaluations.filter(e => e.role === 'distinguishing').map(e => e.id)
  const positiveControls = evaluations.filter(e => e.role === 'positive_control').map(e => e.id)
  const negativeControls = evaluations.filter(e => e.role === 'negative_control').map(e => e.id)

  const traceCore = {
    caseId: caseInput.caseId,
    domain,
    quantityConcept: fiveFields.quantity_concept,
    stages: fiveFields.stages,
    decision: fiveFields.decision,
    threshold,
    candidateOrder,
    evaluations
  }
  const m0Digest = sha256(traceCore)

  return {
    evaluations,
    distinguishers,
    positiveControls,
    negativeControls,
    trace: { ...traceCore, m0Digest }
  }
}

export function verifyM0Trace(caseInput, fiveFields, submittedTrace) {
  if (!submittedTrace || typeof submittedTrace !== 'object' || !submittedTrace.m0Digest) {
    return { valid: false, reason: 'M0_TRACE_MISSING' }
  }
  const { m0Digest: submittedDigest, ...submittedBody } = submittedTrace
  const recomputedSubmittedDigest = sha256(submittedBody)
  if (submittedDigest !== recomputedSubmittedDigest) {
    return {
      valid: false,
      reason: 'M0_TRACE_CONTENT_TAMPERED',
      submittedDigest,
      recomputedSubmittedDigest
    }
  }
  const expected = evaluateCandidatesM0(caseInput, fiveFields)
  if (
    submittedDigest !== expected.trace.m0Digest ||
    JSON.stringify(canonicalize(submittedTrace)) !== JSON.stringify(canonicalize(expected.trace))
  ) {
    return {
      valid: false,
      reason: 'M0_TRACE_MISMATCH',
      expectedDigest: expected.trace.m0Digest,
      actualDigest: submittedDigest
    }
  }
  return { valid: true, expected }
}

export function prepareNeutralQuestion(caseInput, m0Result, distinguisherId) {
  const row = m0Result.evaluations.find(e => e.id === distinguisherId)
  if (!row || row.role !== 'distinguishing') {
    throw new Error(`Candidate ${distinguisherId} is not a distinguishing witness`)
  }

  let text
  let neutralAlternatives
  if (caseInput.domain === 'checkout') {
    const raw = formatRupiah(row.values.initial)
    const disc = formatRupiah(caseInput.requirement.memberDiscount)
    const after = formatRupiah(row.values.after_discount)
    text = `Untuk subtotal ${raw} dengan diskon anggota ${disc}, nilai mana yang dipakai untuk ambang kupon, ${raw}, ${after}, atau dasar lain?`
    neutralAlternatives = ['initial', 'after_discount', 'other']
  } else if (caseInput.domain === 'leave') {
    const cal = row.values.calendar_days
    const work = row.values.working_days
    const minDays = caseInput.requirement.threshold.value
    text = `Untuk pengajuan cuti ${cal} hari kalender dengan ${work} hari kerja, dasar mana yang dipakai untuk ambang persetujuan tambahan minimal ${minDays} hari, hari kalender (${cal}), hari kerja (${work}), atau dasar lain?`
    neutralAlternatives = ['calendar_days', 'working_days', 'other']
  } else {
    throw new Error(`Neutral question not defined for domain ${caseInput.domain}`)
  }

  const payload = {
    questionId: `Q:${caseInput.caseId}:${distinguisherId}`,
    caseId: caseInput.caseId,
    distinguisherId,
    text,
    neutralAlternatives,
    createdBeforeReveal: true
  }
  return Object.freeze({ ...payload, questionDigest: sha256(payload) })
}

const LEAKAGE_PATTERNS = [
  /\bditolak\b/i,
  /\bditerima\b/i,
  /\btidak aktif\b/i,
  /\bkupon aktif\b/i,
  /\bhasil aktual\b/i,
  /\bperilaku saat ini\b/i,
  /\bdi aplikasi\b/i,
  /\bdi staging\b/i,
  /\bsistem menolak\b/i,
  /\bsistem menerima\b/i,
  /\bteramati\b/i,
  /\bpotongan(?:nya)?\s*(?:rp\s*)?(?:0|10\.?000)\b/i,
  /\batasan\s*(?:→|->)\s*hr\b/i,
  /\bsampai\s+atasan\b/i,
  /\bkuota\b/i
]

const LEADING_QUESTION_PATTERNS = [
  /\bpasti\s+benar\b/i,
  /\bsetuju\s*\?/i,
  /\bbukankah\b/i,
  /\bseharusnya\s+(?:memakai|pakai|mengikuti)\b/i
]

export function verifyTrustedNeutralQuestion(caseInput, m0Result, distinguisherId, submittedQuestion) {
  const issues = []
  if (!submittedQuestion || typeof submittedQuestion !== 'object') {
    return { valid: false, issues: ['MISSING_NEUTRAL_QUESTION'] }
  }
  if (!distinguisherId || !m0Result?.evaluations?.some(e => e.id === distinguisherId && e.role === 'distinguishing')) {
    return { valid: false, issues: ['CANNOT_VERIFY_QUESTION_WITHOUT_VALID_DISTINGUISHER'] }
  }
  const expected = prepareNeutralQuestion(caseInput, m0Result, distinguisherId)
  if (submittedQuestion.text !== expected.text) {
    issues.push('UNTRUSTED_OR_MODIFIED_QUESTION_TEMPLATE')
  }
  if (submittedQuestion.questionDigest !== expected.questionDigest) {
    issues.push('QUESTION_DIGEST_MISMATCH')
  }
  if (JSON.stringify(submittedQuestion.neutralAlternatives) !== JSON.stringify(expected.neutralAlternatives)) {
    issues.push('QUESTION_ALTERNATIVES_MISMATCH')
  }
  for (const re of LEADING_QUESTION_PATTERNS) {
    if (re.test(String(submittedQuestion.text || ''))) {
      issues.push(`LEADING_QUESTION_DETECTED:${re.source}`)
    }
  }
  return { valid: issues.length === 0, expected, issues }
}

export function auditQuestionLeakage(storedQuestion, displayedQuestionText, expectedTrustedQuestion = null) {
  const issues = []
  if (!storedQuestion || !storedQuestion.createdBeforeReveal || !storedQuestion.questionDigest) {
    issues.push('QUESTION_NOT_PREPARED_BEFORE_REVEAL')
  }
  if (typeof displayedQuestionText !== 'string' || displayedQuestionText.trim() === '') {
    issues.push('DISPLAYED_QUESTION_EMPTY')
    return { clean: false, issues }
  }
  if (storedQuestion && displayedQuestionText !== storedQuestion.text) {
    issues.push('DISPLAYED_QUESTION_MODIFIED_AFTER_REVEAL')
  }
  if (expectedTrustedQuestion && displayedQuestionText !== expectedTrustedQuestion.text) {
    issues.push('DISPLAYED_QUESTION_NOT_FROM_TRUSTED_NEUTRAL_TEMPLATE')
  }
  for (const re of LEAKAGE_PATTERNS) {
    if (re.test(displayedQuestionText)) {
      issues.push(`ACTUAL_OUTCOME_LEAK_DETECTED:${re.source}`)
    }
  }
  for (const re of LEADING_QUESTION_PATTERNS) {
    if (re.test(displayedQuestionText)) {
      issues.push(`LEADING_QUESTION_DETECTED:${re.source}`)
    }
  }
  return { clean: issues.length === 0, issues }
}

export function freezePlan(planDraft) {
  if (!planDraft || typeof planDraft !== 'object') {
    throw new Error('Plan draft must be an object')
  }
  const newExecutions = Number(planDraft.plannedNewExecutions ?? 0)
  if (!Number.isInteger(newExecutions) || newExecutions < 0 || newExecutions > MAX_NEW_EXECUTIONS) {
    throw new Error(`Planned new executions (${newExecutions}) exceeds budget ceiling ${MAX_NEW_EXECUTIONS}`)
  }
  const cloned = structuredClone(planDraft)
  cloned.sealedBeforeReveal = true
  const planDigest = sha256(cloned)
  return deepFreeze({ ...cloned, planDigest })
}

export function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj)
    for (const key of Object.keys(obj)) {
      deepFreeze(obj[key])
    }
  }
  return obj
}
