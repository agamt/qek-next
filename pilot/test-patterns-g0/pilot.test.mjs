import test from 'node:test'
import assert from 'node:assert/strict'
import checkout from './facts/checkout.facts.json' with { type: 'json' }
import leave from './facts/leave.facts.json' with { type: 'json' }
import key from './obligations-key.json' with { type: 'json' }
import { generate, unknown } from './generate.mjs'
import { audit } from './audit.mjs'

const change = (base, fn) => {
  const copy = structuredClone(base)
  fn(copy)
  return generate(copy)
}
const values = r => r.candidates.filter(c => c.code === 'BVA').map(c => c.value).sort((a, b) => a - b)
const scenario = c => ({
  id: c.id,
  specFingerprint: c.specFingerprint,
  value: structuredClone(c.value),
  preconditions: structuredClone(c.preconditions),
  assertions: { ...c.requiredAssertions }
})
const buildSubmission = r => ({
  packId: r.packId,
  scenarios: r.candidates.filter(c => c.expectedOutcome !== unknown).map(scenario),
  questions: r.questionDefinitions.map(q => ({ id: q.id }))
})
const find = (r, code, role) => r.candidates.find(c => c.code === code && c.role === role)

// --- 1. Core Gate 0 suite (13 tests adapted to Stage 0 submission contract) ---

for (const base of [checkout, leave]) {
  test(base.domain + ' matches independent answers without credit for unrun tests', () => {
    const r = generate(base)
    const a = audit(r, undefined, key)
    assert.deepEqual(a.reference.missing, [])
    assert.equal(a.reference.uncovered.length, a.reference.total)
    assert.deepEqual([a.designed, a.executed, a.passed], [0, 0, 0])
    assert.equal(a.pass, false)

    const sub = buildSubmission(r)
    sub.scenarios[0].result = 'pass'
    sub.scenarios[1].result = 'fail'
    const b = audit(r, sub, key)
    assert.deepEqual([b.designed, b.executed, b.passed], [a.known, 2, 1])
    assert.deepEqual(b.reference.uncovered, [])
    assert.deepEqual(b.reference.missingPairs, [])
    assert.deepEqual(b.reference.missingQuestions, [])
    assert.equal(b.reference.recallDesign, 1)
    assert.equal(b.pass, true)
    assert.ok(r.candidates.every(c => c.expectedStatus === unknown))
  })

  test(base.domain + ' stable packId and report after reversing fields and sources', () => {
    const report = r => JSON.stringify([r, audit(r, undefined, key)])
    const shuffled = change(base, m => {
      m.facts.reverse()
      m.sources = Object.fromEntries(Object.entries(m.sources).reverse())
      for (const f of m.facts) f.rules = Object.fromEntries(Object.entries(f.rules).reverse())
    })
    assert.equal(shuffled.packId, generate(base).packId)
    assert.equal(report(generate(base)), report(shuffled))
  })
}

test('approved maximum overrides UI but equal authority conflict blocks inference', () => {
  const r = generate(checkout)
  const issue = r.patternReport.issues.find(i => i.type === 'SOURCE_CONFLICT')
  assert.deepEqual(issue.claims.map(c => c.value).sort((a, b) => a - b), key.checks.checkoutConflict)
  assert.equal(find(r, 'BVA', 'max').expectedOutcome, 'ACCEPT')
  const conflict = change(checkout, m => { m.sources.ui.authority = 'approved-contract' })
  assert.ok(conflict.patternReport.issues[0].unresolved)
  assert.deepEqual(values(conflict), [])
})

test('two-value and narrow boundaries retain roles', () => {
  assert.deepEqual(values(change(checkout, m => { m.facts[0].rules.mode = 2 })), key.checks.twoValue)
  const r = change(checkout, m => { m.facts[0].rules.max = 2 })
  assert.deepEqual(values(r), key.checks.narrow)
  assert.deepEqual(find(r, 'BVA', 'max').aliases, ['min+1', 'max'])
})

test('zero balance differs from missing balance', () => {
  const empty = change(leave, m => { m.seed.remainingBalance = 0 })
  assert.equal(empty.patternReport.issues[0].type, 'NO_VALID_PARTITION')
  assert.deepEqual(
    Object.fromEntries(empty.candidates.filter(c => c.code === 'BVA').map(c => [c.value, c.expectedOutcome])),
    key.checks.empty
  )
  assert.ok(!find(empty, 'EP', 'inside'))
  const absent = change(leave, m => { delete m.seed.remainingBalance })
  assert.deepEqual(values(absent), [])
  assert.equal(absent.patternReport.patterns.BVA.reason[0].reason, key.checks.missingBalance)
})

test('metadata loss and status hint never manufacture evidence', () => {
  for (const [attr, code] of [['required', 'P'], ['max', 'BVA'], ['min', 'EP']]) {
    const r = change(checkout, m => { delete m.facts[0].rules[attr] })
    assert.equal(r.patternReport.patterns[code].status, 'unassessed')
  }
  const r = generate({ facts: [], meta: { status: 'ok', truncated: true } })
  assert.equal(audit(r).known, 0)
  assert.ok(Object.values(r.patternReport.patterns).every(p => p.status === 'unassessed'))
  assert.ok(r.patternReport.issues.some(i => i.type === 'HINT_POSSIBLE_STATE_FIELD'))
})

test('promo ambiguity affects only eligible row', () => {
  const r = change(checkout, m => { m.facts[2].rules.decision.promoAmbiguous = ['11'] })
  for (const promo of [true, false]) {
    const rows = r.candidates.filter(c => c.code === 'DT' && c.preconditions.promo === promo)
    const byBits = Object.fromEntries(rows.map(c => [c.evaluatedBits, c.expectedOutcome]))
    assert.deepEqual(byBits, promo ? key.checks.promo : { '00': 'NOT_ELIGIBLE', '01': 'NOT_ELIGIBLE', '10': 'NOT_ELIGIBLE', '11': 'ELIGIBLE' })
  }
})

test('unspecified transition and null stay open', () => {
  assert.deepEqual(
    generate(leave).candidates.filter(c => c.expectedOutcome === unknown).map(c => c.field + ':' + c.role),
    key.checks.unknown
  )
})

test('stable ID does not preserve stale coverage', () => {
  const old = find(generate(checkout), 'BVA', 'max')
  const r = change(checkout, m => { m.facts[0].rules.max = key.checks.changedMax })
  const current = find(r, 'BVA', 'max')
  assert.equal(current.id, old.id)
  assert.notEqual(current.specFingerprint, old.specFingerprint)
  const a = audit(r, { packId: r.packId, scenarios: [scenario(old)], questions: [] })
  assert.equal(a.stale[0].reason, 'STALE_COVERAGE')
  assert.equal(a.designed, 0)
  assert.equal(a.pass, false)
})

test('missing balance assertion loses credit despite matching ID and fingerprint', () => {
  const r = generate(leave)
  const row = scenario(find(r, 'ST', 'Approved->Cancelled'))
  delete row.assertions.quota_restored_once
  const a = audit(r, { packId: r.packId, scenarios: [row], questions: [] })
  assert.deepEqual(a.missing.find(g => g.id === row.id).assertions, ['quota_restored_once'])
  assert.equal(a.designed, 0)
  assert.equal(a.pass, false)
})

test('independent key exposes omitted reversal fact', () => {
  const r = change(leave, m => { delete m.facts[2].rules.transitions[0].postconditions })
  assert.ok(r.patternReport.issues.some(i => i.type === 'UNSPECIFIED_REVERSAL_EFFECT'))
  assert.deepEqual(
    audit(r, undefined, key).reference.missing,
    ['status/transition/Approved->Cancelled/quota_restored_once']
  )
})

// --- 2. Stage 0 Hardening & Mutation Tests (AD-1 + Astra R1/R2) ---

test('mutation: legacy raw array submission is rejected with migration message', () => {
  const r = generate(checkout)
  assert.throws(() => audit(r, [], key), /Legacy array submission/)
})

test('mutation: swapping BVA 99 and 100 values is rejected as INPUT_MISMATCH', () => {
  const r = generate(checkout)
  const sub = buildSubmission(r)
  const s99 = sub.scenarios.find(s => s.id.startsWith('PAT-BVA') && s.value === 99)
  const s100 = sub.scenarios.find(s => s.id.startsWith('PAT-BVA') && s.value === 100)
  s99.value = 100
  s100.value = 99
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.designed, r.candidates.filter(c => c.expectedOutcome !== unknown).length - 2)
  assert.equal(a.violations.inputMismatches.length, 2)
  assert.ok(a.violations.inputMismatches.every(v => v.reason === 'INPUT_MISMATCH'))
})

test('mutation: guessing open question quantity=null as ACCEPT is rejected as GUESSED_UNKNOWN', () => {
  const r = generate(checkout)
  const sub = buildSubmission(r)
  const q = r.candidates.find(c => c.expectedOutcome === unknown)
  sub.scenarios.push({
    id: q.id,
    specFingerprint: q.specFingerprint,
    value: q.value,
    preconditions: q.preconditions,
    assertions: { outcome: 'ACCEPT' }
  })
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.questionsExact, false)
  assert.equal(a.violations.guessedUnknowns.length, 1)
  assert.equal(a.violations.guessedUnknowns[0].id, q.id)
})

test('mutation: dropping required open question is rejected as DROPPED_QUESTION', () => {
  const r = generate(leave)
  const sub = buildSubmission(r)
  sub.questions = sub.questions.slice(1)
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.questionsExact, false)
  assert.equal(a.violations.droppedQuestions.length, 1)
  assert.equal(a.reference.missingQuestions.length, 1)
})

test('mutation: submitting a known obligation as a question is rejected as SPURIOUS_QUESTION', () => {
  const r = generate(checkout)
  const sub = buildSubmission(r)
  const knownOne = find(r, 'BVA', 'max')
  sub.questions.push({ id: knownOne.id })
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.questionsExact, false)
  assert.deepEqual(a.violations.spuriousQuestions.map(x => x.id), [knownOne.id])
})

test('mutation: unsupported extra assertions (HTTP 400 and HTTP 418) lose credit', () => {
  const r = generate(checkout)
  const sub = buildSubmission(r)
  const zeroRow = sub.scenarios.find(s => s.id === 'PAT-BVA3:checkout.create:quantity:min-1')
  const maxRow = sub.scenarios.find(s => s.id === 'PAT-BVA3:checkout.create:quantity:max')
  zeroRow.assertions.httpStatus = 400
  maxRow.assertions.httpStatus = 418
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.noUnsupportedAssertions, false)
  assert.equal(a.violations.unsupportedAssertions.length, 2)
  assert.equal(a.designed, a.known - 2)
})

test('mutation: predicate drift subtotal>=500000 -> subtotal>500000 fails independent key at 500000', () => {
  const drifted = change(checkout, m => {
    m.facts.find(f => f.field === 'coupon').rules.decision.conditions[1].op = 'gt'
  })
  const atThreshold = drifted.candidates.find(
    c => c.code === 'DT' && c.value.vip === true && c.value.subtotal === 500000
  )
  assert.equal(atThreshold.expectedOutcome, 'NOT_ELIGIBLE')
  const sub = buildSubmission(drifted)
  const a = audit(drifted, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.referenceMatch, false)
  assert.ok(a.reference.missing.includes('coupon/decisionConcrete/vip=true,subtotal=500000/outcome'))
})

test('mutation: XNOR bug (wrong rule on 00 only) fails Example E', () => {
  const xnor = change(checkout, m => {
    m.facts.find(f => f.field === 'coupon').rules.decision.rows['00'] = 'ELIGIBLE'
  })
  const sub = buildSubmission(xnor)
  const a = audit(xnor, sub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.referenceMatch, false)
  assert.deepEqual(a.reference.missing, ['coupon/decisionConcrete/vip=false,subtotal=499999/outcome'])
})

test('mutation: dropping threshold Example B while keeping C keeps 4/4 bits but breaks both MC/DC pairs', () => {
  const r = generate(checkout)
  const sub = buildSubmission(r)
  const idB = 'PAT-DT:checkout.create:coupon:vip=true,subtotal=500000'
  sub.scenarios = sub.scenarios.filter(s => s.id !== idB)
  const a = audit(r, sub, key)
  assert.equal(a.pass, false)
  // Bit 11 is still covered via Example C (500001), so bitCombinationsCovered stays 4/4
  assert.equal(a.decisionCoverage.groups[0].bitCombinationsCovered.length, 4)
  // Yet both independence pairs (subtotal and vip) are broken!
  assert.deepEqual(
    a.decisionCoverage.pairsIncomplete.map(p => p.condition).sort(),
    ['subtotal', 'vip']
  )
  assert.deepEqual(a.reference.missingPairs.sort(), ['coupon/subtotal', 'coupon/vip'])
})

test('mutation: reusing old packId after UI max 99 -> 98 is rejected even with identical candidates', () => {
  const r1 = generate(checkout)
  const r2 = change(checkout, m => {
    m.facts.find(f => f.source === 'ui').rules.max = 98
  })
  assert.deepEqual(r1.candidates, r2.candidates)
  assert.notEqual(r1.packId, r2.packId)
  const oldSub = buildSubmission(r1)
  const a = audit(r2, oldSub, key)
  assert.equal(a.pass, false)
  assert.equal(a.clauses.packValid, false)
  assert.equal(a.violations.packMismatch.reason, 'PACK_MISMATCH')
  assert.equal(a.designed, 0)
})

test('mutation: packId changes when meta.truncated or notApplicable reason changes', () => {
  const base = generate(checkout)
  const truncated = change(checkout, m => { m.meta = { truncated: true } })
  const changedNa = change(checkout, m => { m.notApplicable.ST = 'Different reason' })
  assert.notEqual(base.packId, truncated.packId)
  assert.notEqual(base.packId, changedNa.packId)
})

test('mutation: wrong precondition on repeat (balance=3) and different leave request entity are rejected', () => {
  const r = generate(leave)
  const repeatId = 'PAT-ST:leave.cancel:status:repeat:Approved->Cancelled'

  // Case 1: copied first-call preconditions (balance=3) onto repeat
  const subWrongPre = buildSubmission(r)
  const rep1 = subWrongPre.scenarios.find(s => s.id === repeatId)
  rep1.preconditions = { entityRef: 'leaveRequest#1', balance: 3, days: 2 }
  const a1 = audit(r, subWrongPre, key)
  assert.equal(a1.pass, false)
  assert.deepEqual(a1.violations.preconditionMismatches.map(x => x.id), [repeatId])

  // Case 2: repeat targeting a different leave request entity
  const subDiffEntity = buildSubmission(r)
  const rep2 = subDiffEntity.scenarios.find(s => s.id === repeatId)
  rep2.preconditions.entityRef = 'leaveRequest#2'
  const a2 = audit(r, subDiffEntity, key)
  assert.equal(a2.pass, false)
  assert.deepEqual(a2.violations.preconditionMismatches.map(x => x.id), [repeatId])
})

test('mutation: conflicting duplicate and foreign ID are rejected while identical duplicate is collapsed', () => {
  const r = generate(checkout)

  // Identical duplicate -> collapsed, still passes
  const subIdentical = buildSubmission(r)
  subIdentical.scenarios.push(structuredClone(subIdentical.scenarios[0]))
  const aOk = audit(r, subIdentical, key)
  assert.equal(aOk.pass, true)
  assert.equal(aOk.designed, aOk.known)

  // Conflicting duplicate -> rejected
  const subConflict = buildSubmission(r)
  const badDup = structuredClone(subConflict.scenarios[0])
  badDup.assertions = { outcome: 'WRONG' }
  subConflict.scenarios.push(badDup)
  const aConflict = audit(r, subConflict, key)
  assert.equal(aConflict.pass, false)
  assert.equal(aConflict.clauses.noStructuralViolations, false)
  assert.deepEqual(aConflict.violations.duplicateConflicts.map(x => x.id), [badDup.id])

  // Foreign ID -> rejected
  const subForeign = buildSubmission(r)
  subForeign.scenarios.push({ id: 'PAT-FAKE:checkout.create:ghost:x', specFingerprint: '0', value: 1, preconditions: {}, assertions: {} })
  const aForeign = audit(r, subForeign, key)
  assert.equal(aForeign.pass, false)
  assert.equal(aForeign.clauses.noStructuralViolations, false)
  assert.equal(aForeign.violations.foreignIds[0].reason, 'FOREIGN_ID')
})
