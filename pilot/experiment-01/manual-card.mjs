import { canonicalize, sha256 } from './m0-engine.mjs'

export const MANUAL_CARD_SLOTS = ['observasi', 'kendala', 'keberatan_premis', 'kejutan']

export function buildLeaveManualCard({ caseInput, m0Result, positiveControlId, distinguisherId }) {
  const control = m0Result.evaluations.find(e => e.id === positiveControlId)
  const distinguisher = m0Result.evaluations.find(e => e.id === distinguisherId)

  if (!control || control.role !== 'positive_control') {
    throw new Error(`Invalid positive control for manual leave card: ${positiveControlId}`)
  }
  if (!distinguisher || distinguisher.role !== 'distinguishing') {
    throw new Error(`Invalid distinguisher for manual leave card: ${distinguisherId}`)
  }

  const controlCandidate = caseInput.candidates.find(c => c.id === positiveControlId)
  const distCandidate = caseInput.candidates.find(c => c.id === distinguisherId)
  const threshold = caseInput.requirement.threshold

  const cardCore = {
    cardVersion: 'manual-leave-card.v2',
    caseId: caseInput.caseId,
    thresholdAssumed: `${threshold.op} ${threshold.value} hari`,
    m0VerifiedControlId: positiveControlId,
    m0VerifiedDistinguisherId: distinguisherId,
    preconditions: [
      'Gunakan karyawan dengan jadwal Senin–Jumat, jenis cuti dan kebijakan yang sama, serta saldo cuti cukup.',
      'Gunakan dua draf baru yang tidak saling mengubah saldo.',
      'Pastikan pratinjau menampilkan rute persetujuan untuk jenis cuti ini sebelum pengajuan.'
    ],
    steps: [
      {
        step: 1,
        role: 'positive_control',
        candidateId: positiveControlId,
        instruction: `Pilih rentang ${controlCandidate.label}. Catat tanggal, teks durasi, pratinjau rute, dan status pratinjau. Jangan kirim pengajuan.`
      },
      {
        step: 2,
        role: 'distinguishing',
        candidateId: distinguisherId,
        instruction: `Ulangi pada rentang ${distCandidate.label}. Catat pratinjau rute, teks durasi, dan status pratinjau. Jika rute tidak terlihat atau belum selesai, catat apa adanya. Jangan kirim pengajuan.`
      }
    ],
    optionalResponseSlots: {
      observasi: { optional: true, prompt: 'Hasil pratinjau A (kontrol) dan B (pembeda): rute, teks durasi, status pratinjau.' },
      kendala: { optional: true, prompt: 'Kendala data, jadwal, saldo, atau pratinjau yang tidak terlihat/belum selesai.' },
      keberatan_premis: { optional: true, prompt: 'Keberatan terhadap premis kartu (mis. hari libur memicu kebijakan terpisah sehingga A vs B tidak sebanding).' },
      kejutan: { optional: true, prompt: 'Hal janggal lain yang terlihat di luar pertanyaan kartu.' }
    },
    evaluationSeparation: {
      readabilityReview: null,
      independentTesterRun: null
    }
  }

  return Object.freeze({ ...cardCore, cardDigest: sha256(cardCore) })
}

export function validateLeaveManualCard(card, {
  expectedControlId,
  expectedDistinguisherId,
  caseInput = null,
  m0Result = null
}) {
  const errors = []
  if (!card || typeof card !== 'object') {
    return { valid: false, errors: ['MISSING_MANUAL_CARD'] }
  }
  if (!Array.isArray(card.preconditions) || card.preconditions.length === 0) {
    errors.push('MISSING_MANUAL_CARD_PRECONDITIONS')
  }
  if (!Array.isArray(card.steps) || card.steps.length !== 2) {
    errors.push('INVALID_MANUAL_CARD_STEPS')
  } else {
    const controlStep = card.steps.find(s => s.role === 'positive_control' && s.candidateId === expectedControlId)
    const distStep = card.steps.find(s => s.role === 'distinguishing' && s.candidateId === expectedDistinguisherId)
    if (!controlStep || typeof controlStep.instruction !== 'string' || controlStep.instruction.trim() === '') {
      errors.push('MISSING_CONTROL_STEP_IN_MANUAL_CARD')
    }
    if (!distStep || typeof distStep.instruction !== 'string' || distStep.instruction.trim() === '') {
      errors.push('MISSING_DISTINGUISHER_STEP_IN_MANUAL_CARD')
    }
    for (const step of [controlStep, distStep].filter(Boolean)) {
      if (!/jangan kirim pengajuan/i.test(step.instruction)) {
        errors.push(`MISSING_NO_SUBMIT_GUARD_IN_STEP_${step.step}`)
      }
    }
  }
  if (!card.optionalResponseSlots || typeof card.optionalResponseSlots !== 'object') {
    errors.push('MISSING_MANUAL_CARD_SLOTS')
  } else {
    const slotKeys = Object.keys(card.optionalResponseSlots).sort()
    if (JSON.stringify(slotKeys) !== JSON.stringify([...MANUAL_CARD_SLOTS].sort())) {
      errors.push('INVALID_MANUAL_CARD_SLOTS')
    }
  }
  if (!card.evaluationSeparation || typeof card.evaluationSeparation !== 'object') {
    errors.push('MISSING_CARD_EVALUATION_SEPARATION')
  }

  // Verify exact match against trusted canonical template generated from validated plan (#23 P1.2)
  if (caseInput && m0Result && expectedControlId && expectedDistinguisherId) {
    try {
      const trusted = buildLeaveManualCard({
        caseInput,
        m0Result,
        positiveControlId: expectedControlId,
        distinguisherId: expectedDistinguisherId
      })
      if (
        card.cardDigest !== trusted.cardDigest ||
        JSON.stringify(canonicalize(card)) !== JSON.stringify(canonicalize(trusted))
      ) {
        errors.push('MANUAL_CARD_DEVIATES_FROM_TRUSTED_TEMPLATE')
      }
    } catch {
      errors.push('CANNOT_BUILD_TRUSTED_MANUAL_CARD')
    }
  }

  return { valid: errors.length === 0, errors }
}

export function processManualCardResponse(card, response = {}) {
  const unknownSlots = Object.keys(response).filter(k => !MANUAL_CARD_SLOTS.includes(k))
  if (unknownSlots.length > 0) {
    throw new Error(`Unknown manual card slots: ${unknownSlots.join(', ')}`)
  }

  const premiseObjection = typeof response.keberatan_premis === 'string'
    ? response.keberatan_premis.trim()
    : ''

  if (premiseObjection.length > 0) {
    return {
      status: 'PREMISE_REFUTED',
      haltDependentConclusions: true,
      catalogMutationAllowed: false,
      premiseRecord: {
        tag: 'PREMISE_REFUTED',
        cardDigest: card.cardDigest,
        reason: premiseObjection,
        scopeCheckRequired: true
      },
      surpriseNote: response.kejutan || null
    }
  }

  const constraintNote = typeof response.kendala === 'string' ? response.kendala.trim() : ''
  if (constraintNote.length > 0 && /tidak terlihat|belum selesai|gagal/i.test(constraintNote)) {
    return {
      status: 'INSUFFICIENT_EVIDENCE',
      haltDependentConclusions: true,
      reason: constraintNote,
      surpriseNote: response.kejutan || null
    }
  }

  return {
    status: 'OBSERVATION_RECORDED',
    haltDependentConclusions: false,
    observation: response.observasi || null,
    constraint: constraintNote || null,
    surpriseNote: response.kejutan || null
  }
}
