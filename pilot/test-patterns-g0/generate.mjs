import { createHash } from 'node:crypto'
import catalog from './patterns/v1/catalog.json' with { type: 'json' }

export const unknown = 'NEEDS_CONFIRMATION'
export const SCHEMA_VERSION = '2.0'
export const RULES_VERSION = 'v1'

const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

export function canonical(x) {
  if (Array.isArray(x)) return x.map(canonical)
  if (!x || typeof x !== 'object') return x
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])]))
}

export const encode = x => JSON.stringify(canonical(x))
const sorted = xs => xs.sort((a, b) => order(encode(a), encode(b)))
const sha256 = x => createHash('sha256').update(encode(x)).digest('hex')

export function evalCondition(cond, input) {
  if (!cond || typeof cond !== 'object' || !input || typeof input !== 'object') return null
  const val = input[cond.field]
  if (cond.type === 'bool') return typeof val === 'boolean' ? val : null
  if (typeof val !== 'number' || !Number.isFinite(val)) return null
  switch (cond.op) {
    case 'gte': return val >= cond.value
    case 'gt':  return val > cond.value
    case 'lte': return val <= cond.value
    case 'lt':  return val < cond.value
    case 'eq':  return val === cond.value
    default: throw Error('Unsupported predicate op: ' + cond.op)
  }
}

export function evalDecisionBits(conditions, input) {
  if (!Array.isArray(conditions) || !input || typeof input !== 'object') return null
  let bits = ''
  for (const cond of conditions) {
    const res = evalCondition(cond, input)
    if (res === null) return null
    bits += res ? '1' : '0'
  }
  return bits
}

function conditionSpec(cond) {
  if (cond.type === 'bool') {
    return {
      field: cond.field,
      kind: 'bool',
      trueVal: true,
      falseVal: false,
      boundaries: [
        { role: 'off', value: false, bit: false },
        { role: 'on', value: true, bit: true }
      ]
    }
  }
  const t = cond.value
  const s = cond.step ?? 1
  if (!Number.isSafeInteger(t) || !Number.isSafeInteger(s) || s <= 0)
    throw Error('Threshold predicate requires safe integer value and positive step: ' + cond.field)
  const pts = [
    { role: 'before', value: t - s },
    { role: 'at', value: t },
    { role: 'after', value: t + s }
  ].map(p => ({ ...p, bit: evalCondition(cond, { [cond.field]: p.value }) }))
  const activeMap = { gte: t, gt: t + s, lte: t, lt: t - s }
  const inactiveMap = { gte: t - s, gt: t, lte: t + s, lt: t }
  const trueVal = activeMap[cond.op]
  const falseVal = inactiveMap[cond.op]
  if (trueVal === undefined || falseVal === undefined)
    throw Error('Unsupported threshold op: ' + cond.op)
  return { field: cond.field, kind: 'threshold', trueVal, falseVal, boundaries: pts }
}

function formatInputRole(conditions, input, prefix = '') {
  const body = conditions.map(c => `${c.field}=${input[c.field]}`).join(',')
  return prefix ? `${prefix}:${body}` : body
}

function buildDecisionExamples(conditions, rows) {
  const specs = conditions.map(conditionSpec)
  const examples = new Map()

  function ensureExample(input, obligationTag) {
    const k = encode(input)
    if (!examples.has(k)) {
      const bits = evalDecisionBits(conditions, input)
      examples.set(k, { input: canonical(input), bits, obligations: new Set([`DT:${bits}`]) })
    }
    if (obligationTag) examples.get(k).obligations.add(obligationTag)
    return examples.get(k)
  }

  // 1. MC/DC sensitizing pairs & threshold boundary points for each condition
  const pairSpecs = []
  for (let i = 0; i < 2; i++) {
    const j = 1 - i
    const c = specs[i]
    const other = specs[j]
    // Prefer sensitizing assignment where other bit is 1, fallback to 0
    let sensitizingOtherBit = null
    for (const ob of ['1', '0']) {
      const bOff = i === 0 ? `0${ob}` : `${ob}0`
      const bOn = i === 0 ? `1${ob}` : `${ob}1`
      if (rows[bOff] && rows[bOn] && rows[bOff] !== unknown && rows[bOn] !== unknown && rows[bOff] !== rows[bOn]) {
        sensitizingOtherBit = ob
        break
      }
    }
    if (sensitizingOtherBit === null) {
      pairSpecs.push({ condition: c.field, status: 'no_sensitizing_pair', pairInputs: null })
      continue
    }
    const otherVal = sensitizingOtherBit === '1' ? other.trueVal : other.falseVal
    if (c.kind === 'threshold') {
      for (const p of c.boundaries) {
        ensureExample({ [c.field]: p.value, [other.field]: otherVal }, `DTB:${c.field}:${p.role}`)
      }
      const offInput = canonical({ [c.field]: c.falseVal, [other.field]: otherVal })
      const onInput = canonical({ [c.field]: c.trueVal, [other.field]: otherVal })
      pairSpecs.push({ condition: c.field, status: 'required', pairInputs: [offInput, onInput] })
    } else {
      const offInput = canonical({ [c.field]: c.falseVal, [other.field]: otherVal })
      const onInput = canonical({ [c.field]: c.trueVal, [other.field]: otherVal })
      ensureExample(offInput, `DTB:${c.field}:off`)
      ensureExample(onInput, `DTB:${c.field}:on`)
      pairSpecs.push({ condition: c.field, status: 'required', pairInputs: [offInput, onInput] })
    }
  }

  // 2. Ensure all 4 bit combinations (00, 01, 10, 11) are concretely realized (e.g. Example E for 00)
  const coveredBits = new Set([...examples.values()].map(e => e.bits))
  for (const bits of ['00', '01', '10', '11']) {
    if (!coveredBits.has(bits)) {
      const input = {
        [specs[0].field]: bits[0] === '1' ? specs[0].trueVal : specs[0].falseVal,
        [specs[1].field]: bits[1] === '1' ? specs[1].trueVal : specs[1].falseVal
      }
      ensureExample(input, null)
    }
  }

  const list = [...examples.values()].map(e => ({
    input: e.input,
    bits: e.bits,
    obligations: [...e.obligations].sort()
  }))
  return { examples: list, pairSpecs }
}

function collect(model, issues) {
  const fields = new Map()
  for (const { field, source, rules } of model.facts) {
    const proof = model.sources[source]
    const scope = { ...model.scope, op: proof?.op ?? model.scope.op }
    if (!proof?.ref || !proof.docType || !scope.op || !scope.actor || !scope.version ||
        !['approved-contract', 'implementation-derived', 'observed-runtime'].includes(proof.authority))
      throw Error('Incomplete provenance: ' + source)
    const key = encode([scope, field])
    if (!fields.has(key)) fields.set(key, { scope, field, claims: {} })
    const group = fields.get(key)
    for (const [attr, value] of Object.entries(rules))
      (group.claims[attr] ??= []).push({ value, proof: { ...proof, scope } })
  }
  const result = []
  for (const group of fields.values()) {
    group.rules = {}
    for (const [attr, claims] of Object.entries(group.claims)) {
      sorted(claims)
      const approved = claims.filter(c => c.proof.authority === 'approved-contract')
      const distinct = list => new Set(list.map(c => encode(c.value))).size
      if (distinct(claims) > 1) issues.push({
        type: 'SOURCE_CONFLICT', scope: group.scope,
        field: group.field, attr, claims, unresolved: distinct(approved) !== 1
      })
      if (distinct(approved) === 1) group.rules[attr] = approved[0].value
    }
    result.push(group)
  }
  return sorted(result)
}

export function generate(model) {
  const candidates = [], issues = [], used = new Set(), decisionProofs = []
  const gaps = Object.fromEntries(Object.keys(catalog).map(k => [k, []]))
  const meta = model.meta ?? {}
  if (meta.truncated || meta.complete === false || meta.otherFields || meta.pageVerified === false)
    issues.push({ type: 'METADATA_INCOMPLETE' })
  if (meta.status !== undefined) issues.push({ type: 'HINT_POSSIBLE_STATE_FIELD' })

  const groups = collect(model, issues)
  const relevantFacts = groups.map(g => ({
    scope: g.scope,
    field: g.field,
    claims: g.claims,
    resolvedRules: g.rules
  }))

  for (const { field, scope, rules: r, claims } of groups) {
    function gap(code, reason) { gaps[code].push({ field, reason }) }
    function emit(code, role, value, outcome, preconditions = {}, assertions = { outcome }, aliases = [], extra = {}) {
      used.add(code)
      const pattern = code === 'BVA' ? code + r.mode : code
      const id = ['PAT-' + pattern, scope.op, field, role].join(':')
      const isUnknown = outcome === unknown
      const allowedAssertionKeys = isUnknown ? [] : Object.keys(assertions).sort()
      const spec = {
        scope, value, preconditions, expectedOutcome: outcome,
        expectedStatus: unknown, requiredAssertions: assertions, allowedAssertionKeys, ...extra
      }
      const specFingerprint = sha256(spec)
      candidates.push({
        id, field, code, role, aliases, defaultLayer: catalog[code].layer,
        ...spec, specFingerprint,
        sources: sorted([...new Set(Object.values(claims).flat().map(c => c.proof.ref))])
      })
      return id
    }

    if ('required' in claims) {
      if (typeof r.required !== 'boolean') gap('P', unknown)
      else for (const role of catalog.P.checks) {
        const required = role === 'missing' ? r.required :
          typeof r.nullable === 'boolean' ? !r.nullable : undefined
        emit('P', role, role, required === undefined ? unknown : required ? 'REJECT' : 'ACCEPT')
      }
    }

    if (['min', 'max', 'step', 'maxRef'].some(k => k in claims)) {
      const { min, step, mode, maxRef } = r
      const max = maxRef ? model.seed?.[maxRef] : r.max
      const missing = maxRef && max == null
      if (missing || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) ||
          step !== 1 || !catalog.BVA.roles[mode] || ('maxRef' in claims && 'max' in claims)) {
        for (const code of ['EP', 'BVA']) gap(code, missing ? 'MISSING_DYNAMIC_REF' : 'INCOMPLETE_RANGE')
      } else {
        const pre = maxRef ? { [maxRef]: max } : { stock: r.stock }
        const empty = min > max
        if (empty) issues.push({ type: 'NO_VALID_PARTITION', field })
        const values = { 'min-1': min - 1, min, 'min+1': min + 1, 'max-1': max - 1, max, 'max+1': max + 1 }
        const byValue = new Map()
        for (const role of empty ? ['min', 'max'] : catalog.BVA.roles[mode]) {
          const value = values[role]
          if (!byValue.has(value)) byValue.set(value, [])
          byValue.get(value).push(role)
        }
        const outcome = v => (v >= min && v <= max ? 'ACCEPT' : 'REJECT')
        for (const [value, roles] of byValue) {
          const role = roles.find(k => k === 'max' || k === 'min') ?? roles[0]
          emit('BVA', role, value, outcome(value), pre, undefined, roles)
        }
        const sample = { below: min - 1, inside: min, above: max + 1 }
        for (const role of catalog.EP.checks) {
          if (role === 'inside' && empty) continue
          emit('EP', role, sample[role], outcome(sample[role]), pre)
        }
      }
    }

    if (r.decision) {
      const { conditions, rows, promoAmbiguous } = r.decision
      if (!Array.isArray(conditions) || conditions.length !== 2)
        throw Error('Pilot requires two binary conditions')
      const structured = conditions.every(c => c && typeof c === 'object' && typeof c.field === 'string')
      if (!structured) {
        // Legacy opaque-string fallback (kept only for error/boundary safety; structured predicates preferred)
        for (const bits of ['00', '01', '10', '11']) {
          emit('DT', bits, bits, rows[bits] ?? unknown,
            promoAmbiguous ? { conditions, promo: false } : { conditions })
          if (promoAmbiguous) emit('DT', 'promo:' + bits, bits,
            promoAmbiguous.includes(bits) ? unknown : rows[bits] ?? unknown, { conditions, promo: true })
        }
      } else {
        const { examples, pairSpecs } = buildDecisionExamples(conditions, rows)
        const variants = promoAmbiguous ? [false, true] : [null]
        for (const promo of variants) {
          const prefix = promo === true ? 'promo' : ''
          const pre = promo === null ? { conditions } : { conditions, promo }
          const idByInput = new Map()
          const variantIds = []
          for (const ex of examples) {
            const role = formatInputRole(conditions, ex.input, prefix)
            const expected = promo === true && promoAmbiguous.includes(ex.bits)
              ? unknown
              : rows[ex.bits] ?? unknown
            const id = emit('DT', role, ex.input, expected, pre, { outcome: expected }, [], {
              evaluatedBits: ex.bits,
              coversObligations: ex.obligations
            })
            idByInput.set(encode(ex.input), id)
            variantIds.push(id)
          }
          const pairs = pairSpecs.map(ps => ({
            condition: ps.condition,
            status: ps.status,
            pair: ps.pairInputs ? ps.pairInputs.map(inp => idByInput.get(encode(inp))) : null
          }))
          decisionProofs.push({
            scope, field, promo,
            candidateIds: variantIds.sort(),
            requiredBits: ['00', '01', '10', '11'],
            pairs
          })
        }
      }
    }

    for (const t of r.transitions ?? []) {
      const path = t.from + '->' + t.to
      const post = t.postconditions ?? []
      if (/cancel|void|refund|reject|reverse/i.test(scope.op + ' ' + t.to) &&
          !post.length && !t.noSideEffectConfirmedBy)
        issues.push({ type: 'UNSPECIFIED_REVERSAL_EFFECT', path })
      const targets = Object.fromEntries(post.map(p => [p.id, p.target]))
      const checks = Object.fromEntries(post.map(p => [p.id, p.expected]))
      const entityRef = t.entityRef ?? `${scope.op}:entity#1`
      const primaryId = emit('ST', path, path, 'ACCEPT',
        { entityRef, ...t.before, targets },
        { status: t.to, ...checks })
      const repeat = t.repeatCall
      if (repeat) {
        emit('ST', 'repeat:' + path, path, 'CHECK_EFFECT',
          { entityRef, sameEntityAs: primaryId, after: t.to, target: repeat.target, prior: checks },
          { [repeat.id]: repeat.expected })
      }
    }
    for (const path of r.unknownTransitions ?? []) emit('ST', path, path, unknown)
  }

  const patterns = {}
  for (const code of Object.keys(catalog)) {
    const reason = model.notApplicable?.[code]
    const status = gaps[code].length ? 'unassessed' : used.has(code) ? 'applicable' :
      reason ? 'not-applicable' : 'unassessed'
    patterns[code] = {
      status,
      reason: status === 'not-applicable' ? reason :
        status === 'unassessed' ? sorted(gaps[code].length ? gaps[code] : ['MISSING_METADATA']) : undefined
    }
  }
  if (new Set(candidates.map(c => c.id)).size !== candidates.length)
    throw Error('Duplicate candidate ID')

  const sortedCandidates = candidates.sort((a, b) => order(a.id, b.id))
  const patternReport = canonical({ patterns, issues: sorted(issues) })
  const questionDefinitions = sortedCandidates
    .filter(c => c.expectedOutcome === unknown)
    .map(c => ({
      id: c.id,
      field: c.field,
      code: c.code,
      role: c.role,
      scope: c.scope,
      value: c.value,
      preconditions: c.preconditions,
      reason: unknown
    }))
  const sortedDecisionProofs = sorted(decisionProofs)

  const packPayload = canonical({
    schemaVersion: SCHEMA_VERSION,
    rulesVersion: RULES_VERSION,
    domain: model.domain,
    scope: model.scope ?? {},
    relevantFacts,
    candidates: sortedCandidates,
    patternReport,
    questionDefinitions,
    decisionProofs: sortedDecisionProofs
  })
  const packId = sha256(packPayload)

  return canonical({
    schemaVersion: SCHEMA_VERSION,
    rulesVersion: RULES_VERSION,
    packId,
    packPrefix: packId.slice(0, 12),
    domain: model.domain,
    candidates: sortedCandidates,
    questionDefinitions,
    decisionProofs: sortedDecisionProofs,
    patternReport
  })
}
