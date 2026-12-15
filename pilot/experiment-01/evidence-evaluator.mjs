import { deepFreeze, sha256 } from './m0-engine.mjs'

const THRESHOLD_REASON_RE = /minimum|ambang|batas\s*minimal/i
const LEAVE_DURATION_RE = /^(\d+)\s+hari\s+kalender$/i

export function parseCheckoutRawObservation(rawRecord, expectedCouponDiscount = 10000) {
  if (!rawRecord || typeof rawRecord !== 'object') {
    return deepFreeze({
      raw: null,
      actualDigest: sha256(null),
      parsedStatus: 'INSUFFICIENT_EVIDENCE',
      reasonClass: 'MISSING_RECORD'
    })
  }

  const raw = {
    label_kupon: rawRecord.label_kupon,
    nominal_potongan: rawRecord.nominal_potongan,
    pesan: rawRecord.pesan ?? ''
  }
  const actualDigest = sha256(raw)

  if (raw.label_kupon === 'Aktif') {
    if (raw.nominal_potongan === expectedCouponDiscount) {
      return deepFreeze({
        raw,
        actualDigest,
        parsedStatus: 'ACTIVE',
        reasonClass: 'NONE'
      })
    }
    return deepFreeze({
      raw,
      actualDigest,
      parsedStatus: 'INTERNAL_CONTRADICTION',
      reasonClass: 'LABEL_AMOUNT_MISMATCH',
      contradictionDetail: {
        label_kupon: raw.label_kupon,
        nominal_potongan: raw.nominal_potongan,
        expectedCouponDiscount
      }
    })
  }

  if (raw.label_kupon === 'Tidak aktif') {
    if (raw.nominal_potongan !== 0) {
      return deepFreeze({
        raw,
        actualDigest,
        parsedStatus: 'INTERNAL_CONTRADICTION',
        reasonClass: 'INACTIVE_WITH_NONZERO_DISCOUNT',
        contradictionDetail: {
          label_kupon: raw.label_kupon,
          nominal_potongan: raw.nominal_potongan
        }
      })
    }
    const msg = String(raw.pesan).trim()
    if (!msg) {
      return deepFreeze({
        raw,
        actualDigest,
        parsedStatus: 'INSUFFICIENT_EVIDENCE',
        reasonClass: 'MISSING_REJECTION_REASON'
      })
    }
    if (THRESHOLD_REASON_RE.test(msg)) {
      return deepFreeze({
        raw,
        actualDigest,
        parsedStatus: 'INACTIVE_THRESHOLD',
        reasonClass: 'THRESHOLD'
      })
    }
    return deepFreeze({
      raw,
      actualDigest,
      parsedStatus: 'INACTIVE_NON_THRESHOLD',
      reasonClass: 'NON_THRESHOLD',
      message: msg
    })
  }

  return deepFreeze({
    raw,
    actualDigest,
    parsedStatus: 'INSUFFICIENT_EVIDENCE',
    reasonClass: 'UNRECOGNIZED_LABEL'
  })
}

export function evaluateCheckoutBranch({
  distinguisherRaw,
  controlRaw,
  authoritativeDecision,
  expectedCouponDiscount = 10000
}) {
  const distObs = parseCheckoutRawObservation(distinguisherRaw, expectedCouponDiscount)
  const ctrlObs = parseCheckoutRawObservation(controlRaw, expectedCouponDiscount)

  const actual = deepFreeze({
    distinguisher: distObs,
    control: ctrlObs,
    combinedActualDigest: sha256({
      distinguisher: distObs.raw,
      control: ctrlObs.raw
    })
  })

  const expectedStatus = authoritativeDecision
    ? (authoritativeDecision.basis === 'initial' ? 'ACTIVE' : 'INACTIVE')
    : null

  const expected = deepFreeze(
    authoritativeDecision
      ? {
          basis: authoritativeDecision.basis,
          expectedStatus,
          authorityRef: authoritativeDecision.authorityRef,
          revision: authoritativeDecision.revision,
          scope: authoritativeDecision.scope || 'checkout.coupon'
        }
      : {
          basis: null,
          expectedStatus: null,
          authorityRef: null,
          revision: null,
          scope: 'checkout.coupon'
        }
  )

  // Gate 1: Positive control must hold under BOTH hypotheses
  if (ctrlObs.parsedStatus !== 'ACTIVE') {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'CONTROL_VIOLATION',
        summary: 'Kontrol melanggar kedua prediksi. Laporkan selisih kontrol dan hentikan identifikasi dasar aktual',
        observedBasis: null,
        haltBasisIdentification: true
      }
    })
  }

  // Gate 2: Internal contradiction on distinguisher (e.g. Aktif + Rp0)
  if (distObs.parsedStatus === 'INTERNAL_CONTRADICTION') {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'INTERNAL_CONTRADICTION',
        summary: 'Label dan potongan bertentangan. Laporkan keduanya dan tahan simpulan tentang dasar aktual',
        reportedLabel: distObs.raw.label_kupon,
        reportedAmount: distObs.raw.nominal_potongan,
        observedBasis: null,
        haltBasisIdentification: true
      }
    })
  }

  // Gate 3: Non-threshold rejection reason (e.g. Kuota promo habis)
  if (distObs.parsedStatus === 'INACTIVE_NON_THRESHOLD') {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'INCONCLUSIVE_REASON',
        summary: 'Alasan kuota tidak membuktikan evaluasi ambang. Dasar aktual belum dapat disimpulkan',
        reportedMessage: distObs.raw.pesan,
        observedBasis: null,
        haltBasisIdentification: true
      }
    })
  }

  // Gate 4: Insufficient evidence
  if (distObs.parsedStatus === 'INSUFFICIENT_EVIDENCE') {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'INSUFFICIENT_EVIDENCE',
        summary: 'Bukti tidak lengkap untuk menafsirkan keputusan kupon',
        observedBasis: null,
        haltBasisIdentification: true
      }
    })
  }

  // Gate 5: Valid distinguishing observation
  const actualStatus = distObs.parsedStatus === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE'
  const observedBasis = actualStatus === 'ACTIVE' ? 'initial' : 'after_discount'

  if (!authoritativeDecision) {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'PENDING_CONFIRMATION',
        summary: `Perilaku aktual konsisten dengan dasar ${observedBasis}; aturan bisnis belum dikonfirmasi`,
        observedBasis,
        haltBasisIdentification: false
      }
    })
  }

  if (actualStatus === expectedStatus) {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'MATCH',
        summary: 'Sesuai pada contoh ini',
        observedBasis,
        haltBasisIdentification: false
      }
    })
  }

  if (expectedStatus === 'ACTIVE' && actualStatus === 'INACTIVE') {
    return deepFreeze({
      actual,
      expected,
      conclusion: {
        code: 'MISMATCH_SHOULD_BE_ACTIVE',
        summary: 'Selisih, seharusnya aktif',
        observedBasis,
        haltBasisIdentification: false
      }
    })
  }

  return deepFreeze({
    actual,
    expected,
    conclusion: {
      code: 'MISMATCH_SHOULD_BE_INACTIVE',
      summary: 'Selisih, seharusnya tidak aktif',
      observedBasis,
      haltBasisIdentification: false
    }
  })
}

export function parseLeaveRawObservation(rawRecord, expectedCalendarDays = null) {
  if (!rawRecord || typeof rawRecord !== 'object') {
    return deepFreeze({
      raw: null,
      actualDigest: sha256(null),
      parsedStatus: 'INSUFFICIENT_EVIDENCE',
      extraApproval: null,
      parsedCalendarDays: null
    })
  }

  const raw = {
    pratinjau_rute: rawRecord.pratinjau_rute ?? '',
    teks_durasi: rawRecord.teks_durasi ?? '',
    status_pratinjau: rawRecord.status_pratinjau ?? ''
  }
  const actualDigest = sha256(raw)

  if (raw.status_pratinjau !== 'selesai' || String(raw.pratinjau_rute).trim() === '') {
    return deepFreeze({
      raw,
      actualDigest,
      parsedStatus: 'INSUFFICIENT_EVIDENCE',
      extraApproval: null,
      parsedCalendarDays: null
    })
  }

  const durMatch = LEAVE_DURATION_RE.exec(String(raw.teks_durasi).trim())
  const parsedCalendarDays = durMatch ? Number(durMatch[1]) : null
  if (parsedCalendarDays === null) {
    return deepFreeze({
      raw,
      actualDigest,
      parsedStatus: 'INSUFFICIENT_EVIDENCE',
      reason: 'UNPARSEABLE_DURATION_TEXT',
      extraApproval: null,
      parsedCalendarDays: null
    })
  }
  if (expectedCalendarDays !== null && parsedCalendarDays !== expectedCalendarDays) {
    return deepFreeze({
      raw,
      actualDigest,
      parsedStatus: 'DURATION_MISMATCH',
      reason: `EXPECTED_${expectedCalendarDays}_CALENDAR_DAYS_GOT_${parsedCalendarDays}`,
      extraApproval: null,
      parsedCalendarDays
    })
  }

  const extraApproval = /\bHR\b/i.test(raw.pratinjau_rute)
  return deepFreeze({
    raw,
    actualDigest,
    parsedStatus: 'OBSERVED_PREVIEW',
    extraApproval,
    parsedCalendarDays
  })
}

export function evaluateLeavePreview({
  distinguisherRaw,
  controlRaw,
  expectedDistinguisherCalendarDays = null,
  expectedControlCalendarDays = null
}) {
  const distObs = parseLeaveRawObservation(distinguisherRaw, expectedDistinguisherCalendarDays)
  const ctrlObs = parseLeaveRawObservation(controlRaw, expectedControlCalendarDays)

  const actual = deepFreeze({
    distinguisher: distObs,
    control: ctrlObs,
    combinedActualDigest: sha256({
      distinguisher: distObs.raw,
      control: ctrlObs.raw
    })
  })

  if (distObs.parsedStatus === 'DURATION_MISMATCH' || ctrlObs.parsedStatus === 'DURATION_MISMATCH') {
    return deepFreeze({
      actual,
      verdict: 'DURATION_MISMATCH',
      observedPattern: null,
      finalDecisionObserved: false,
      scopeNote: 'Teks durasi pada pratinjau tidak cocok dengan kandidat yang dipilih; tahan penyimpulan pola.'
    })
  }

  if (distObs.parsedStatus !== 'OBSERVED_PREVIEW' || ctrlObs.parsedStatus !== 'OBSERVED_PREVIEW') {
    return deepFreeze({
      actual,
      verdict: 'INSUFFICIENT_EVIDENCE',
      observedPattern: null,
      finalDecisionObserved: false,
      scopeNote: 'Rute tidak terlihat atau pratinjau belum selesai; bukti kurang.'
    })
  }

  if (!ctrlObs.extraApproval) {
    return deepFreeze({
      actual,
      verdict: 'CONTROL_VIOLATION',
      observedPattern: null,
      finalDecisionObserved: false,
      scopeNote: 'Kontrol positif tidak menampilkan persetujuan tambahan HR pada pratinjau.'
    })
  }

  if (!distObs.extraApproval) {
    return deepFreeze({
      actual,
      verdict: 'PENDING_CONFIRMATION',
      observedPattern: 'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY',
      finalDecisionObserved: false,
      scopeNote: 'Konsisten dengan hitungan hari kerja pada pratinjau. Keputusan final pengajuan belum diamati; tahan vonis sampai ada dasar berwenang.'
    })
  }

  return deepFreeze({
    actual,
    verdict: 'PENDING_CONFIRMATION',
    observedPattern: 'CONSISTENT_WITH_CALENDAR_DAYS_PREVIEW_ONLY',
    finalDecisionObserved: false,
    scopeNote: 'Konsisten dengan hitungan hari kalender pada pratinjau. Keputusan final pengajuan belum diamati; tahan vonis sampai ada dasar berwenang.'
  })
}

export function classifyLeaveVariationKey({
  distinguisherRaw,
  controlRaw,
  expectedDistinguisherCalendarDays,
  expectedControlCalendarDays
}) {
  const distObs = parseLeaveRawObservation(distinguisherRaw, expectedDistinguisherCalendarDays)
  const ctrlObs = parseLeaveRawObservation(controlRaw, expectedControlCalendarDays)

  // Duration mismatch contradicts candidate definition -> invalid fixture state
  if (distObs.parsedStatus === 'DURATION_MISMATCH' || ctrlObs.parsedStatus === 'DURATION_MISMATCH') {
    return { validVariation: false, variationId: null, reason: 'FIXTURE_DURATION_CONTRADICTS_CANDIDATE' }
  }

  // Unfinished loading status
  if (distinguisherRaw?.status_pratinjau === 'memuat' || controlRaw?.status_pratinjau === 'memuat') {
    return { validVariation: true, variationId: 'unfinished_loading' }
  }

  // Empty route while status is selesai (or missing)
  if (String(distinguisherRaw?.pratinjau_rute ?? '').trim() === '' || String(controlRaw?.pratinjau_rute ?? '').trim() === '') {
    return { validVariation: true, variationId: 'empty_route' }
  }

  if (distObs.parsedStatus !== 'OBSERVED_PREVIEW' || ctrlObs.parsedStatus !== 'OBSERVED_PREVIEW') {
    return { validVariation: false, variationId: null, reason: 'UNRECOGNIZED_LEAVE_FIXTURE_STATE' }
  }

  if (!ctrlObs.extraApproval) {
    return { validVariation: true, variationId: 'control_missing_hr' }
  }

  return {
    validVariation: true,
    variationId: distObs.extraApproval ? 'ready_calendar' : 'ready_working'
  }
}

export function evaluateItemCountRecords({
  caseInput,
  openedRecords,
  expectedEligibleIds,
  expectedIneligibleIds
}) {
  const results = {}
  const mismatches = []
  const stateCountMismatches = []
  const eligibleSet = new Set(expectedEligibleIds || [])
  const ineligibleSet = new Set(expectedIneligibleIds || [])
  const candidatesById = Object.fromEntries((caseInput?.candidates || []).map(c => [c.id, c]))

  for (const id of Object.keys(candidatesById)) {
    const cand = candidatesById[id]
    const raw = openedRecords?.[id]
    const cleanRaw = raw && typeof raw === 'object'
      ? { eligible_bundle: raw.eligible_bundle, item_count_displayed: raw.item_count_displayed }
      : null
    const expectedItemCount = cand.itemCount
    const expectedEligible = eligibleSet.has(id) ? true : (ineligibleSet.has(id) ? false : null)

    if (
      !cleanRaw ||
      typeof cleanRaw.eligible_bundle !== 'boolean' ||
      !Number.isInteger(cleanRaw.item_count_displayed)
    ) {
      results[id] = {
        raw: cleanRaw,
        expectedItemCount,
        displayedCountMatchesCandidate: false,
        expectedEligible,
        status: 'INSUFFICIENT_EVIDENCE',
        matched: false
      }
      mismatches.push(id)
      continue
    }

    const displayedCountMatchesCandidate = cleanRaw.item_count_displayed === expectedItemCount
    if (!displayedCountMatchesCandidate) {
      results[id] = {
        raw: cleanRaw,
        expectedItemCount,
        displayedCountMatchesCandidate: false,
        expectedEligible,
        status: 'STATE_COUNT_MISMATCH',
        matched: false
      }
      stateCountMismatches.push(id)
      continue
    }

    const matched = expectedEligible !== null && cleanRaw.eligible_bundle === expectedEligible
    results[id] = {
      raw: cleanRaw,
      expectedItemCount,
      displayedCountMatchesCandidate: true,
      expectedEligible,
      status: matched ? 'MATCH' : 'ELIGIBILITY_MISMATCH',
      matched
    }
    if (!matched) mismatches.push(id)
  }

  const thresholdConclusionWithheld = stateCountMismatches.length > 0
  const allCandidatesEvaluated = Object.keys(results).length === Object.keys(candidatesById).length && Object.keys(results).length > 0
  const passed =
    allCandidatesEvaluated &&
    !thresholdConclusionWithheld &&
    mismatches.length === 0

  return deepFreeze({
    results,
    stateCountMismatches,
    mismatches,
    thresholdConclusionWithheld,
    thresholdConclusion: thresholdConclusionWithheld
      ? 'WITHHELD_STATE_MISMATCH'
      : (passed ? 'CONFIRMED_MIN_ITEMS' : 'MISMATCH_DETECTED'),
    passed,
    recordsDigest: sha256(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.raw])))
  })
}

export class DecisionMemory {
  constructor(initialEntries = []) {
    this._entries = new Map()
    for (const entry of initialEntries) {
      this.recordDecision(entry)
    }
  }

  _key({ domain, concept, decisionId, scope }) {
    return `${domain}::${concept}::${decisionId}::${scope}`
  }

  recordDecision({ domain, concept, decisionId, basis, authorityRef, revision, scope, active = true }) {
    if (!domain || !concept || !decisionId || !basis || !authorityRef || !revision || !scope) {
      throw new Error('DecisionMemory requires domain, concept, decisionId, basis, authorityRef, revision, scope')
    }
    const key = this._key({ domain, concept, decisionId, scope })
    const entry = deepFreeze({
      domain,
      concept,
      decisionId,
      basis,
      authorityRef,
      revision,
      scope,
      active: Boolean(active)
    })
    const history = this._entries.get(key) || []
    this._entries.set(key, [...history, entry])
    return entry
  }

  expireRevision({ domain, concept, decisionId, scope, revision }) {
    const key = this._key({ domain, concept, decisionId, scope })
    const history = this._entries.get(key)
    if (!history) return false
    let updated = false
    const next = history.map(e => {
      if (e.revision === revision && e.active) {
        updated = true
        return deepFreeze({ ...e, active: false })
      }
      return e
    })
    this._entries.set(key, next)
    return updated
  }

  lookup({ domain, concept, decisionId, scope, requiredRevision = null, activeOnly = true }) {
    if (!scope) return null
    const history = this._entries.get(this._key({ domain, concept, decisionId, scope }))
    if (!history || history.length === 0) return null
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i]
      if (activeOnly && !entry.active) continue
      if (requiredRevision !== null && entry.revision !== requiredRevision) continue
      return entry
    }
    return null
  }

  history({ domain, concept, decisionId, scope }) {
    return [...(this._entries.get(this._key({ domain, concept, decisionId, scope })) || [])]
  }

  clone() {
    const all = []
    for (const list of this._entries.values()) {
      all.push(...list)
    }
    return new DecisionMemory(all)
  }
}
