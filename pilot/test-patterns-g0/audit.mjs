import { isDeepStrictEqual as equal } from 'node:util'
import { canonical, encode, evalDecisionBits, unknown } from './generate.mjs'

const labels = { P: 'presence', EP: 'ep', DT: 'decision', ST: 'transition' }

function keyFor(c) {
  return [
    c.field,
    labels[c.code] ?? c.id.split(':')[0].slice(4).toLowerCase(),
    c.code === 'BVA' ? c.value : c.role
  ].join('/')
}

// Only the offline evaluator receives the reference answers.
function compare(result, known, designed, submittedQuestionIds, domainKey) {
  const index = new Map(known.map(c => [keyFor(c), c]))
  const dtByFieldAndInput = new Map()
  for (const c of known) {
    if (c.code === 'DT' && c.value && typeof c.value === 'object') {
      dtByFieldAndInput.set(`${c.field}/${encode(c.value)}`, c)
    }
  }

  const missing = [], uncovered = [], missingPairs = [], missingQuestions = []
  let total = 0

  for (const [field, patterns] of Object.entries(domainKey)) {
    if (field === '_questions') continue
    for (const [pattern, cases] of Object.entries(patterns)) {
      if (pattern === 'decisionConcrete') {
        for (const [labelRole, spec] of Object.entries(cases)) {
          const c = dtByFieldAndInput.get(`${field}/${encode(spec.input)}`)
          const assertions = typeof spec.expected === 'string' ? { outcome: spec.expected } : spec.expected
          for (const [name, value] of Object.entries(assertions)) {
            total++
            const label = [field, pattern, labelRole, name].join('/')
            if (!c || !equal(c.requiredAssertions[name], value)) missing.push(label)
            else if (!designed.has(c.id)) uncovered.push(label)
          }
        }
        continue
      }
      if (pattern === 'decisionPairs') {
        const concreteMap = patterns.decisionConcrete ?? {}
        for (const [condName, pairRoles] of Object.entries(cases)) {
          const pairCandidates = pairRoles.map(r => {
            const spec = concreteMap[r]
            return spec ? dtByFieldAndInput.get(`${field}/${encode(spec.input)}`) : undefined
          })
          const bothExist = pairCandidates.every(Boolean)
          const bothDesigned = bothExist && pairCandidates.every(c => designed.has(c.id))
          if (!bothDesigned) missingPairs.push(`${field}/${condName}`)
        }
        continue
      }
      for (const [role, expected] of Object.entries(cases)) {
        const c = index.get([field, pattern, role].join('/'))
        const assertions = typeof expected === 'string' ? { outcome: expected } : expected
        for (const [name, value] of Object.entries(assertions)) {
          total++
          const label = [field, pattern, role, name].join('/')
          if (!equal(c?.requiredAssertions[name], value)) missing.push(label)
          else if (!designed.has(c.id)) uncovered.push(label)
        }
      }
    }
  }

  const expectedQuestions = domainKey._questions ?? []
  const submittedSet = new Set(submittedQuestionIds)
  for (const qid of expectedQuestions) {
    if (!submittedSet.has(qid)) missingQuestions.push(qid)
  }

  const recallDesign = total > 0 ? (total - missing.length - uncovered.length) / total : 1
  return { total, missing, uncovered, missingPairs, missingQuestions, recallDesign }
}

function summarizeDecisionCoverage(result, knownById, designed) {
  const groups = []
  const pairsIncomplete = []
  for (const dp of result.decisionProofs ?? []) {
    const knownIds = dp.candidateIds.filter(id => knownById.has(id))
    const designedIds = knownIds.filter(id => designed.has(id))
    const bitsCovered = [...new Set(
      designedIds.map(id => knownById.get(id).evaluatedBits).filter(Boolean)
    )].sort()
    const pairsProven = []
    for (const p of dp.pairs) {
      if (p.status !== 'required' || !p.pair) continue
      const bothKnown = p.pair.every(id => knownById.has(id))
      if (!bothKnown) continue
      if (p.pair.every(id => designed.has(id))) pairsProven.push(p.condition)
      else pairsIncomplete.push({ field: dp.field, promo: dp.promo, condition: p.condition, pair: p.pair })
    }
    groups.push({
      field: dp.field,
      promo: dp.promo,
      concreteExamplesTotal: knownIds.length,
      concreteExamplesDesigned: designedIds.length,
      bitCombinationsCovered: bitsCovered,
      bitCombinationsTotal: dp.requiredBits.length,
      pairsProven
    })
  }
  return { groups, pairsIncomplete }
}

export function audit(result, submission, key) {
  if (Array.isArray(submission)) {
    throw Error(
      'Legacy array submission is no longer supported; pass { packId, scenarios, questions } (or omit submission for report-only mode).'
    )
  }

  const known = result.candidates.filter(c => c.expectedOutcome !== unknown)
  const unknownCandidates = result.candidates.filter(c => c.expectedOutcome === unknown)
  const candidateById = new Map(result.candidates.map(c => [c.id, c]))
  const knownById = new Map(known.map(c => [c.id, c]))
  const unknownById = new Map(unknownCandidates.map(c => [c.id, c]))
  const requiredQuestions = (result.questionDefinitions ?? unknownCandidates).map(q => q.id).sort()

  const violations = {
    packMismatch: null,
    inputMismatches: [],
    preconditionMismatches: [],
    unsupportedAssertions: [],
    guessedUnknowns: [],
    droppedQuestions: [],
    spuriousQuestions: [],
    duplicateConflicts: [],
    foreignIds: []
  }

  const hasSubmission = submission != null
  if (hasSubmission && typeof submission !== 'object') {
    throw Error('Submission must be an object { packId, scenarios, questions }')
  }

  const scenarios = hasSubmission ? (submission.scenarios ?? []) : []
  const rawQuestions = hasSubmission ? (submission.questions ?? []) : []
  if (!Array.isArray(scenarios) || !Array.isArray(rawQuestions)) {
    throw Error('Submission scenarios and questions must be arrays')
  }

  const packValid = hasSubmission ? submission.packId === result.packId : false
  if (hasSubmission && !packValid) {
    violations.packMismatch = {
      reason: 'PACK_MISMATCH',
      expected: result.packId,
      actual: submission.packId ?? null
    }
  }

  // 1. Validate & deduplicate scenarios
  const scenarioById = new Map()
  const conflictIds = new Set()
  for (const s of scenarios) {
    const id = s?.id
    if (!id || !candidateById.has(id)) {
      violations.foreignIds.push({ where: 'scenarios', id: id ?? null, reason: 'FOREIGN_ID' })
      continue
    }
    if (unknownById.has(id)) {
      violations.guessedUnknowns.push({ id, assertions: s.assertions ?? {}, reason: 'GUESSED_UNKNOWN' })
      continue
    }
    const norm = encode(s)
    if (!scenarioById.has(id)) {
      scenarioById.set(id, { row: s, norm })
    } else if (scenarioById.get(id).norm !== norm) {
      if (!conflictIds.has(id)) {
        conflictIds.add(id)
        violations.duplicateConflicts.push({ id, reason: 'DUPLICATE_CONFLICT' })
      }
    }
    // Identical duplicates are collapsed and counted once.
  }

  // 2. Validate & deduplicate submitted questions
  const submittedQuestionSet = new Set()
  for (const q of rawQuestions) {
    const qid = typeof q === 'string' ? q : q?.id
    if (!qid || !candidateById.has(qid)) {
      violations.foreignIds.push({ where: 'questions', id: qid ?? null, reason: 'FOREIGN_ID' })
      continue
    }
    if (knownById.has(qid)) {
      if (!violations.spuriousQuestions.some(x => x.id === qid)) {
        violations.spuriousQuestions.push({ id: qid, reason: 'SPURIOUS_QUESTION' })
      }
      continue
    }
    submittedQuestionSet.add(qid)
  }

  if (hasSubmission) {
    for (const qid of requiredQuestions) {
      if (!submittedQuestionSet.has(qid)) {
        violations.droppedQuestions.push({ id: qid, reason: 'DROPPED_QUESTION' })
      }
    }
  }

  // 3. Evaluate known candidates against full (fingerprint, value, preconditions, assertions)
  const designed = new Set(), stale = [], missing = []
  let executed = 0, passed = 0

  if (packValid) {
    for (const c of known) {
      if (conflictIds.has(c.id)) continue
      const entry = scenarioById.get(c.id)
      if (!entry) {
        missing.push({ id: c.id, assertions: Object.keys(c.requiredAssertions) })
        continue
      }
      const s = entry.row
      if (s.specFingerprint !== c.specFingerprint) {
        stale.push({ id: c.id, reason: 'STALE_COVERAGE' })
        continue
      }
      if (!('value' in s) || !equal(canonical(s.value), canonical(c.value))) {
        violations.inputMismatches.push({
          id: c.id, expected: c.value, actual: s.value, reason: 'INPUT_MISMATCH'
        })
        continue
      }
      if (!('preconditions' in s) || !equal(canonical(s.preconditions), canonical(c.preconditions))) {
        violations.preconditionMismatches.push({
          id: c.id, expected: c.preconditions, actual: s.preconditions, reason: 'PRECONDITION_MISMATCH'
        })
        continue
      }
      if (c.code === 'DT' && c.evaluatedBits) {
        const recomputed = evalDecisionBits(c.preconditions?.conditions, s.value)
        if (recomputed !== c.evaluatedBits || (s.evaluatedBits !== undefined && s.evaluatedBits !== recomputed)) {
          violations.inputMismatches.push({
            id: c.id, expected: c.evaluatedBits, actual: recomputed, reason: 'INPUT_MISMATCH'
          })
          continue
        }
      }

      const allowed = new Set(c.allowedAssertionKeys ?? Object.keys(c.requiredAssertions))
      const extraKeys = Object.keys(s.assertions ?? {}).filter(k => !allowed.has(k)).sort()
      if (extraKeys.length > 0) {
        violations.unsupportedAssertions.push({
          id: c.id, keys: extraKeys, reason: 'UNSUPPORTED_ASSERTION'
        })
        continue
      }

      const absent = Object.keys(c.requiredAssertions)
        .filter(k => !equal(s.assertions?.[k], c.requiredAssertions[k]))
      if (absent.length > 0) {
        missing.push({ id: c.id, assertions: absent })
        continue
      }

      designed.add(c.id)
      if (['pass', 'fail'].includes(s.result)) {
        executed++
        if (s.result === 'pass') passed++
      }
    }
  } else {
    for (const c of known) {
      missing.push({ id: c.id, assertions: Object.keys(c.requiredAssertions) })
    }
  }

  const decisionCoverage = summarizeDecisionCoverage(result, knownById, designed)
  const submittedQuestionIds = [...submittedQuestionSet].sort()
  const reference = key && key[result.domain]
    ? compare(result, known, designed, submittedQuestionIds, key[result.domain])
    : undefined

  const clauses = {
    packValid,
    allObligationsMet:
      hasSubmission &&
      designed.size === known.length &&
      stale.length === 0 &&
      missing.length === 0 &&
      violations.inputMismatches.length === 0 &&
      violations.preconditionMismatches.length === 0 &&
      decisionCoverage.pairsIncomplete.length === 0,
    questionsExact:
      hasSubmission &&
      violations.droppedQuestions.length === 0 &&
      violations.spuriousQuestions.length === 0 &&
      violations.guessedUnknowns.length === 0,
    noUnsupportedAssertions: violations.unsupportedAssertions.length === 0,
    noStructuralViolations:
      violations.foreignIds.length === 0 &&
      violations.duplicateConflicts.length === 0,
    referenceMatch: reference
      ? reference.missing.length === 0 &&
        reference.uncovered.length === 0 &&
        reference.missingPairs.length === 0 &&
        reference.missingQuestions.length === 0
      : true
  }

  const pass = hasSubmission && Object.values(clauses).every(Boolean)

  return {
    packId: result.packId,
    known: known.length,
    designed: designed.size,
    executed,
    passed,
    stale,
    missing,
    questions: requiredQuestions,
    submittedQuestions: submittedQuestionIds,
    violations,
    decisionCoverage,
    clauses,
    pass,
    reference
  }
}
