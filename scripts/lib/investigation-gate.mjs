// QEK Next · Pelaksana Sintetis M0 B3 Revisi 16 · Neon (Terpisah dari kode produk qek-next/)
// Nol dependensi eksternal (Node.js >= 20). Tersimpan sebagai .txt agar sesuai allowlist ctx-fold.
// Revisi 16 (Neon) menutup tuntas seluruh temuan A–D pada 38-review-astra.md & 39-permintaan-perbaikan-astra-untuk-neon.md:
//   - A (F2/I1/I2 · Validasi ketat setiap anggota identitas booking paket):
//       * parsePackBookings() memvalidasi setiap anggota bookingTokens/bookingToken (menolak non-string,
//         string kosong/spasi, array kosong, serta duplikat setelah trim) di gateEvidenceForModel(),
//         checkTargetBookingAttribution(), dan runCallerPipeline() tanpa pernah membuang elemen lewat
//         filter() yang menyusutkan paket multi-elemen menjadi tunggal.
//   - B (F1/I2 · Atribusi per-booking ketat untuk temuan agregat):
//       * evidenceProvesBanOnTarget mensyaratkan bukti konfirmasi terhitung langsung pada reqBookingKey
//         ((evidenceCheck.perBookingUniqueCounts?.[reqBookingKey] || 0) >= 1) — temuan agregat milik
//         booking asing (CONFIRMED+PENDING atau 2x CONFIRMED B9 di luar paket B2) tidak pernah membekukan B2,
//         baik saat profil mengizinkan maupun saat profil/konflik aksi menolak lebih awal.
//   - C (F3/I2 · Representasi pasangan sesi–booking tanpa ambiguitas pemisah):
//       * DEFAULT_SESSION_PERMANENT_BANS dan AtomicPermitLedger.permanentlyBannedSessionBookings diganti
//         dari kunci string `${s}::${b}` menjadi Map<sessionId, Set<bookingToken>> di seluruh alur
//         (recordBookingPermanentBan, syncSessionPermanentBans, reserve, consume, priorBookingPermanentBan),
//         sehingga ('S1::X', '[BOOKING_2]') dan ('S1', 'X::[BOOKING_2]') tidak pernah bertabrakan.
//   - D (F5/F6/I3 · Normalisasi pemisah baris laporan termasuk CR tunggal):
//       * splitReportLines() menormalkan CRLF, CR tunggal, dan LF secara seragam pada validateReportBlock()
//         (header, isi kontradiktif, kutipan > Bukti) maupun deteksi reportRequiresHold di runCallerPipeline().
// Revisi 15 (Neon) menutup tuntas seluruh temuan F1–F6 serta batas ledger detached pada 36-review-astra.md:
//   - F1 (I1/I2 · Fakta konfirmasi tidak hilang di gerbang awal):
//       * Fakta konfirmasi yang teratribusi positif dari evidencePack atau dispatchedAttempts
//         (evidenceProvesBanOnTarget || stateProvesBanOnTarget) disimpan ke larangan permanen secara
//         independen dari izin aksi pertama (mis. BLOCKED_BY_PROFILE_POLICY atau ACTION_KIND_CONFLICT),
//         tanpa mengubah penolakan aksi pertama dan tanpa mempercayai liveState sebelum consume.
//   - F2 (I1/I2 · Konsistensi identitas booking):
//       * Seluruh keanggotaan paket (packBookings), pencocokan bookingMatches, hitungan bukti, atribusi
//         target, dan penyimpanan larangan memakai satu bentuk identitas booking ter-trim.
//   - F3 (I1/I2 · Isolasi larangan permanen per sesi pada ledger tanpa sesi):
//       * AtomicPermitLedger menyimpan pasangan sesi–booking (permanentlyBannedSessionBookings) sejak awal
//         dan membatasi permanentlyBannedBookings & sinkronisasi/pembacaan hanya pada sesi yang cocok,
//         sehingga ledger tanpa boundSessionId tidak pernah memindahkan larangan S1 ke S2.
//   - F4 (I2 · Pewarisan identitas booking di rantai induk upaya):
//       * resolvePaymentAttemptDetails() menurunkan effectiveBookingToken di sepanjang rantai parentAttemptId/
//         parentPayToken dan menandai konflik booking sebagai UNKNOWN_OR_AMBIGUOUS_PARENT, sehingga anak
//         tanpa bookingToken yang merujuk induk asing (mis. B9) tidak pernah melarang B2 pada paket tunggal.
//   - F5 & F6 (I3 · Blockquote berulang/rapat & kompatibilitas minus rapat):
//       * extractNormalizedHeaderLabel() mengenali awalan blockquote berulang dengan spasi opsional (>+\s*)
//         serta minus rapat (-\s*) selaras dengan regex kanonis & deteksi HOLD.
//   - Batas detached (I1):
//       * AtomicPermitLedger.reserve() dan consume() juga memeriksa DEFAULT_SESSION_PERMANENT_BANS untuk
//         pasangan (sessionId, bookingToken) sehingga ledger yang sempat lolos dari pendaftaran saat profil
//         menolak tidak lagi dapat mengeksekusi izin lama setelah konfirmasi sesi tercatat.
// Revisi 14 (Neon) menutup tuntas 3 celah tersisa pada 34-review-astra.md §3 berbasis invariant:
//   - I1 (R1/R2 · Larangan permanen mengikat izin lama & baru di semua jalur):
//       * AtomicPermitLedger.consume() memeriksa permanentlyBannedBookings pada booking milik izin tersimpan
//         (p.bookingToken.trim()) sebelum eksekusi -> mencabut izin lama & menolak BLOCKED_BY_PRIOR_PERMANENT_BAN.
//       * recordBookingPermanentBan() & syncSessionPermanentBans() menyinkronkan larangan permanen secara
//         dua arah antara DEFAULT_SESSION_PERMANENT_BANS dan ledger kanonik/eksplisit, sehingga izin lama
//         tetap diblokir baik konfirmasi datang dari liveState, evidencePack, maupun dispatchedAttempts.
//   - I2 (R1/R2 · Nol false-positive ban lintas booking):
//       * Larangan permanen untuk booking B hanya ditulis bila konteks cocok (bookingMatches && accountMatches)
//         DAN bukti/status konfirmasi benar-benar teratribusi positif pada B (bukan dari paket tak terkait
//         maupun booking lain B' != B). Permintaan booking 3 terhadap paket [BOOKING_2, BOOKING_9] tidak
//         pernah membekukan booking 3.
//   - I3 (R4/#112 · Normalisasi kelas sintaks header laporan):
//       * extractNormalizedHeaderLabel() mengekstrak dan menormalkan label sebelum ':'/'：' (menghapus tanda
//         daftar/heading Markdown di awal baris, token penekanan inline * _ ~ `, serta merapatkan seluruh spasi)
//         untuk ketiga keluarga header (Status persetujuan, Status publikasi, Rekomendasi rilis) sambil tetap
//         mewajibkan tepat satu header kanonis.
// Revisi 13 (Neon) menutup seluruh temuan 32-review-astra.md (§3–§4) secara tuntas:
//   - §3.1 (R2 · API langsung pada ledger berkonflik saldo): AtomicPermitLedger memiliki state balanceConflictHold
//              yang terikat langsung saat konflik saldo terdeteksi; baik reserve() maupun consume() (termasuk izin
//              lama yang terbit sebelum konflik) ditolak SESSION_BALANCE_CONFLICT_RECONCILE tanpa mutasi saldo/kuota.
//   - §3.2 (R1/R2 · Persistensi FORBIDDEN_PERMANENT per sesi+booking): konfirmasi otoritatif / larangan permanen
//              dipertahankan pada DEFAULT_SESSION_PERMANENT_BANS (dan ledger.permanentlyBannedBookings) sehingga
//              panggilan berikutnya dengan potret lama pada booking yang sama ditahan BLOCKED_BY_PRIOR_PERMANENT_BAN
//              (FORBIDDEN_PERMANENT, 0 pengiriman), tanpa membekukan booking lain yang sah (mis. [BOOKING_3]).
//   - §3.3 (R2 · Karakter kontrol/format Unicode pada actionId): normalizeActionId menolak seluruh kategori
//              Unicode Cc & Cf (/[\p{Cc}\p{Cf}]/u) setelah trim standar (0/65 Cc & 0/170 Cf lolos di dalam/pinggir ID,
//              sekaligus mempertahankan 25 spasi ECMAScript dan pengikatan rawActionId saat consume).
//   - §4.1 (D1 · Kuota ledger cacat): !ledger.maxReproAttemptsValid ditolak sebelum recordSessionBalanceClaim
//              agar maxReproAttempts 0/-1/1.5/"2" tidak meracuni klaim saldo sesi baru.
//   - §4.2 (R1 · Konflik payToken lintas booking): satu payToken yang muncul di dua booking berbeda atau dengan
//              status bertentangan dalam payChannel.entries ditahan AGGREGATE_ENTRY_MISMATCH_OR_UNVERIFIED_UNIQUENESS
//              (0 pengiriman), selaras dengan keunikan global payToken.
//   - §4.3 (R1 · 3 TypeError masukan JSON): elemen non-objek di localTokenAuditPairs, bookingTokens non-array,
//              dan elemen non-objek di dispatchedAttempts ditahan secara terstruktur tanpa pengecualian crash.
//   - §4.4 (R4/#112 · Header laporan bertentangan): deteksi duplikasi/konflik header mengenali variasi spasi
//              sebelum ':' dan cetak tebal/miring Markdown (* / _), tetap mewajibkan satu header kanonis.
// Revisi 12 (Neon) menutup seluruh temuan 30-review-astra.md (§3–§6) secara tuntas:
//   - §3 D1 (Regresi konflik saldo lintas jalur): saat ledger berriwayat sah dijangkarkan setelah klaim saldo
//              lebih tinggi sudah teramati, riwayat ledger tetap dipertahankan DAN sesi ditandai di
//              DEFAULT_SESSION_BALANCE_CONFLICTS sehingga panggilan berikutnya (bawaan maupun eksplisit)
//              ditahan SESSION_BALANCE_CONFLICT_RECONCILE (0 pengiriman) tanpa merusak sesi konsisten (T110).
//   - §3 D1 (Peracunan sesi baru): INVALID_PERMIT_AMOUNT (0/-1) dan CURRENCY_MISMATCH (USD pada profil IDR)
//              diperiksa sebelum recordSessionBalanceClaim sehingga tidak pernah mencemari klaim saldo sesi baru.
//   - §4 D2 (Identitas aksi): normalizeActionId menolak karakter kontrol/format tersembunyi (U+0085, U+200B,
//              U+2060, dll.) pada kedua jalur, dan consume() API langsung menyamakan rawActionId terhadap
//              reserve() agar spasi pinggir pada consumeArgs saja konsisten ditolak di kedua jalur.
//   - §5 D3 (Kanal & entri bukti): daftar izin peran kanal berlaku untuk SEMUA tipe (null/angka/boolean/objek/
//              array/string kosong/spasi -> UNKNOWN_CHANNEL_ROLE), pencarian kanal memakai peran ternormalisasi,
//              dan elemen entries non-objek (mis. [null]) ditolak fail-closed INVALID_CHANNEL_ENTRY tanpa crash.
//   - §6 (Lintas jalur R2/R3/K4): actionType jalur pembayaran dibatasi ke ALLOWED_PAYMENT_ACTION_TYPES
//              ({'PAYMENT_RETRY'}) + konsistensi stateInput.requestedActionType; penghitung polling R3 wajib
//              bilangan bulat tak negatif; jumlah sumber Gerbang 0 K4 wajib bilangan bulat positif.
// Revisi 11 (Neon) memperdalam audit adversarial atas Revisi 10 Opus (28-*):
//   - D1 (R2 · Anti-peracunan klaim saldo): recordSessionBalanceClaim tidak lagi dijalankan di awal pipeline
//              sebelum gerbang validasi, dan tidak pernah menimpa sesi yang sudah memiliki ledger kanonik
//              terdaftar — permintaan cacat/salah akun/konflik tidak lagi bisa mengunci sesi sah (DoS),
//              sementara seluruh proteksi §4 Astra, cermin T104 (V3/V4), dan T104 tetap utuh.
//   - D2 (R2 · Normalisasi actionId): AtomicPermitLedger menormalkan spasi pinggir pada actionId saat cek/simpan
//              permits agar ' ACT-POS ' tidak bisa membypass DUPLICATE_ACTION_ID_REJECTED terhadap 'ACT-POS'.
//   - D3 (R1 · Pengerasan kontrak kanal bukti): elemen kanal null/non-objek ditolak fail-closed tanpa crash
//              (INVALID_CHANNEL_OBJECT), peran kanal di luar daftar izin {authoritative_payment, user_history_ui}
//              ditolak (UNKNOWN_CHANNEL_ROLE) agar bukti CONFIRMED pada kanal ber-role asing tidak terabaikan,
//              dan bookingToken pada entri bukti di-trim agar CONFIRMED berspasi tetap memicu FORBIDDEN_PERMANENT.
// Revisi 10 (Opus) menutup temuan 27-review-astra.md yang terverifikasi independen:
//   - R2 (§3): Ledger eksplisit yang sudah memiliki riwayat sah (izin/reproUsed > 0, terikat sesi) dijangkarkan ke
//              registri sesi begitu terlihat oleh pipeline, sebelum penolakan apa pun — riwayat sah tidak lagi hilang.
//   - R2 (§4): Konflik saldo antara permintaan dan ledger eksplisit ditahan juga pada panggilan pertama; klaim saldo
//              yang pernah teramati untuk sesi dicatat (maksimum), sehingga klaim lebih rendah tidak dapat membuka saldo
//              baru (menutup juga cermin T104 yang ditemukan Opus). T104 dipertahankan.
//   - R1 (§5): Peran kanal ganda (mis. dua authoritative_payment) membuat kontrak bukti tidak valid sebelum keputusan
//              (hasil tidak lagi bergantung urutan kanal); upaya bertoken booking di luar paket ditahan untuk rekonsiliasi.
// Revisi 9 (Neon) menutup seluruh temuan 25-review-astra.md:
//   - R1 (§3): Mengikat consume pada izin yang baru diberikan dan memeriksa kesamaan identitas aksi serta
//              seluruh konteks terikat (actionId, sessionId, accountToken, scenarioId, bookingToken, actionType,
//              amount, currency, stateVersion) SEBELUM reserve() — pengalihan ke izin lain (mis. ACT-9)
//              ditolak PERMIT_REDIRECT_OR_BINDING_MISMATCH_RECONCILE tanpa menyentuh izin lain maupun membuat reservasi baru.
//   - R2 (§4): Menunda pendaftaran ledger baru ke registri sesi sampai seluruh validasi pra-mutasi & reserve()
//              selesai, serta menahan konflik initialSpent terhadap ledger sesi sah yang sudah terdaftar
//              (SESSION_BALANCE_CONFLICT_RECONCILE). Permintaan ditolak tidak pernah menetapkan saldo sesi.
//   - R1 (§5): Pada paket lintas booking (bookingTokens.length > 1), mewajibkan atribusi bookingToken positif
//              pada bukti kanal DAN seluruh upaya di dispatchedAttempts — termasuk saat seluruh token upaya hilang
//              atau kanal kosong — sebelum mengizinkan pembayaran ulang.
//   - R2 (§2): Memverifikasi langsung status permit.revoked = true saat consume() API langsung gagal tanpa stateVersion.
//
// Cara reproduksi independen dua urutan pada dua proses Node terpisah (tanpa mengubah berkas apa pun):
//   node --input-type=module -e "import fs from 'node:fs'; const code = fs.readFileSync('d:/Workarround/memori-qek-next/diskusi/rilis-2027/40-pelaksana-sintetis-b3-neon.txt','utf8'); const m = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')); m.verifyMatrixFile('d:/Workarround/memori-qek-next/diskusi/rilis-2027/40-matriks-uji-b3-neon.json');"
//   node --input-type=module -e "import fs from 'node:fs'; const code = fs.readFileSync('d:/Workarround/memori-qek-next/diskusi/rilis-2027/40-pelaksana-sintetis-b3-neon.txt','utf8'); const m = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')); m.verifyMatrixReverse('d:/Workarround/memori-qek-next/diskusi/rilis-2027/40-matriks-uji-b3-neon.json');"

// QEK Next · Investigation Gate M0 Module (B3 Integration, Revisi 16 Core + Cross-Process Atomic Persistence)
// Zero external dependencies (Node.js >= 20).
// Single Source of Truth for:
//   - Evidence Pack Gating & Booking Identity Validation (parsePackBookings, gateEvidenceForModel)
//   - Parent-Chain Attempt Resolution (resolvePaymentAttemptStatuses)
//   - Multi-Axis Investigation State Machine & Repro Classification (evaluateInvestigationState, classifyReproOutcome)
//   - Atomic Permit Ledger & Session Ban Isolation (AtomicPermitLedger, Map<sessionId, Set<bookingToken>>)
//   - #112 Report Block & Release Readiness Validation (validateReportBlock, evaluateReleaseReadiness)
//   - Cross-Process Atomic Persistent Operations (runPersistentCallerPipeline, persistentLedgerReserve/Consume)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FileAtomicInvestigationStore, addBanToMap } from './investigation-store.mjs';
export { FileAtomicInvestigationStore };

// =========================================================================
// Shared Canonical Payment Status Taxonomy & Unified Parent Resolution (R1)
// =========================================================================
export const PAYMENT_STATUS_CONFIRMED = 'CONFIRMED';
export const PAYMENT_STATUS_TERMINAL_NO_EFFECT = 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT';
export const PAYMENT_STATUS_DUPLICATE_REJECTED = 'DUPLICATE_REJECTED';

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function isFiniteNonNegTime(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isPositiveFiniteTtl(nowMs, ttlMs) {
  return (
    isFiniteNonNegTime(nowMs) &&
    typeof ttlMs === 'number' &&
    Number.isFinite(ttlMs) &&
    ttlMs > 0 &&
    Number.isFinite(nowMs + ttlMs) &&
    nowMs + ttlMs > nowMs
  );
}

function isTerminalNoEffectStatus(status) {
  return status === PAYMENT_STATUS_TERMINAL_NO_EFFECT;
}

function isConfirmedStatus(status) {
  return status === PAYMENT_STATUS_CONFIRMED;
}

function normalizeUsablePayToken(tok) {
  if (!isNonEmptyString(tok)) return null;
  const trimmed = tok.trim();
  if (trimmed === '[NO_PAY_ID]' || trimmed === '[REDACTED]') return null;
  return trimmed;
}

function resolvePaymentAttemptDetails(items) {
  const list = Array.isArray(items) ? items : [];

  function resolveAt(idx, visited) {
    const it = list[idx] || {};
    const st = it.status;
    const ownBooking = isNonEmptyString(it.bookingToken) ? it.bookingToken.trim() : null;
    if (st !== PAYMENT_STATUS_DUPLICATE_REJECTED) {
      if (isConfirmedStatus(st)) {
        return { status: PAYMENT_STATUS_CONFIRMED, effectiveBookingToken: ownBooking };
      }
      if (isTerminalNoEffectStatus(st)) {
        return { status: PAYMENT_STATUS_TERMINAL_NO_EFFECT, effectiveBookingToken: ownBooking };
      }
      return { status: 'OPEN_OR_UNKNOWN', effectiveBookingToken: ownBooking };
    }

    if (visited.has(idx)) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }

    const parentAttemptId = isNonEmptyString(it.parentAttemptId) ? it.parentAttemptId.trim() : null;
    const parentPayToken = normalizeUsablePayToken(it.parentPayToken);
    if (!parentAttemptId && !parentPayToken) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }

    const selfAttemptId = isNonEmptyString(it.attemptId) ? it.attemptId.trim() : null;
    if (parentAttemptId && selfAttemptId && parentAttemptId === selfAttemptId) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }

    let matchedByAttempt = null;
    if (parentAttemptId) {
      const candidates = [];
      for (let j = 0; j < list.length; j++) {
        if (j === idx) continue;
        const cand = list[j] || {};
        if (isNonEmptyString(cand.attemptId) && cand.attemptId.trim() === parentAttemptId) {
          candidates.push(j);
        }
      }
      if (candidates.length !== 1) {
        return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
      }
      matchedByAttempt = candidates[0];
    }

    let matchedByPayToken = null;
    if (parentPayToken) {
      const candidates = [];
      for (let j = 0; j < list.length; j++) {
        if (j === idx) continue;
        const cand = list[j] || {};
        if (normalizeUsablePayToken(cand.payToken) === parentPayToken) {
          candidates.push(j);
        }
      }
      if (candidates.length !== 1) {
        return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
      }
      matchedByPayToken = candidates[0];
    }

    if (matchedByAttempt !== null && matchedByPayToken !== null && matchedByAttempt !== matchedByPayToken) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }

    const parentIdx = matchedByAttempt !== null ? matchedByAttempt : matchedByPayToken;
    const parentItem = list[parentIdx] || {};
    const directParentBooking = isNonEmptyString(parentItem.bookingToken) ? parentItem.bookingToken.trim() : null;
    if (ownBooking && directParentBooking && ownBooking !== directParentBooking) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }

    const nextVisited = new Set(visited);
    nextVisited.add(idx);
    const parentRes = resolveAt(parentIdx, nextVisited);
    const parentOutcome = parentRes.status;
    const inheritedBooking = parentRes.effectiveBookingToken;

    // R1/I2 (36-review-astra F4, Revisi 15): propagate booking identity down the parent chain and reject
    // any cross-booking conflict even through intermediate tokenless duplicate-rejected attempts.
    if (ownBooking && inheritedBooking && ownBooking !== inheritedBooking) {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }
    const effectiveBookingToken = ownBooking || inheritedBooking;

    if (parentOutcome === PAYMENT_STATUS_CONFIRMED || parentOutcome === 'PARENT_CONFIRMED') {
      return { status: 'PARENT_CONFIRMED', effectiveBookingToken };
    }
    if (parentOutcome === PAYMENT_STATUS_TERMINAL_NO_EFFECT || parentOutcome === 'PARENT_TERMINAL_NO_EFFECT') {
      return { status: 'PARENT_TERMINAL_NO_EFFECT', effectiveBookingToken };
    }
    if (parentOutcome === 'UNKNOWN_OR_AMBIGUOUS_PARENT') {
      return { status: 'UNKNOWN_OR_AMBIGUOUS_PARENT', effectiveBookingToken: null };
    }
    return { status: 'PARENT_OPEN', effectiveBookingToken };
  }

  return list.map((_, idx) => resolveAt(idx, new Set()));
}

export function resolvePaymentAttemptStatuses(items) {
  return resolvePaymentAttemptDetails(items).map((r) => r.status);
}

const VALID_SEVERITIES = new Set(['S1', 'S2', 'S3', 'S4']);
function normalizeSeverity(sev) {
  if (typeof sev !== 'string') return '';
  return sev.trim().toUpperCase();
}

const ALLOWED_PAYMENT_ACTION_TYPES = new Set(['PAYMENT_RETRY']);
// R2 (32-review-astra §3, Revisi 13): reject ALL Unicode Cc (control) and Cf (format) characters after standard trim.
const CONTROL_OR_FORMAT_CHAR_RE = /[\p{Cc}\p{Cf}]/u;

function normalizeActionId(val) {
  if (!isNonEmptyString(val)) return null;
  const trimmed = val.trim();
  if (!trimmed || CONTROL_OR_FORMAT_CHAR_RE.test(trimmed)) return null;
  return trimmed;
}

const DEFAULT_SESSION_LEDGERS = new Map();
// R2 (27-review-astra §4, Revisi 10): highest starting-balance claim ever observed per session (validated or not).
// It never creates a ledger or a snapshot; it only prevents a later, lower claim from unlocking new balance.
const DEFAULT_SESSION_BALANCE_CLAIMS = new Map();
// R2 (30-review-astra §3, Revisi 12): sessions where an anchored historical ledger conflicts with a higher prior claim.
const DEFAULT_SESSION_BALANCE_CONFLICTS = new Set();
// R1/R2 (32-review-astra §3, Revisi 13 + 34-review-astra §3, Revisi 14 + 38-review-astra C, Revisi 16):
// per-(session, booking) permanent bans stored as Map<sessionId, Set<bookingToken>> so delimiter characters
// such as '::' inside sessionId or bookingToken can never alias two distinct pairs.
const DEFAULT_SESSION_PERMANENT_BANS = new Map();

function addSessionBookingBan(banMap, sessionId, bookingToken) {
  let set = banMap.get(sessionId);
  if (!set) {
    set = new Set();
    banMap.set(sessionId, set);
  }
  set.add(bookingToken);
}

function hasSessionBookingBan(banMap, sessionId, bookingToken) {
  const set = banMap.get(sessionId);
  return Boolean(set && set.has(bookingToken));
}

// R1/I2 (38-review-astra A, Revisi 16): strict validation of bookingTokens / bookingToken without silently
// dropping invalid elements via filter() or collapsing duplicate entries into a single-booking pack.
export function parsePackBookings(evidencePack) {
  if (!evidencePack || typeof evidencePack !== 'object') {
    return { ok: false, tokens: [], rawCount: 0, reason: 'MISSING_bookingToken' };
  }
  if ('bookingTokens' in evidencePack && evidencePack.bookingTokens !== undefined) {
    if (!Array.isArray(evidencePack.bookingTokens)) {
      return { ok: false, tokens: [], rawCount: 0, reason: 'INVALID_BOOKING_TOKENS_TYPE' };
    }
    if (evidencePack.bookingTokens.length === 0) {
      return { ok: false, tokens: [], rawCount: 0, reason: 'MISSING_bookingToken' };
    }
    const trimmed = [];
    const seen = new Set();
    for (const item of evidencePack.bookingTokens) {
      if (!isNonEmptyString(item)) {
        return {
          ok: false,
          tokens: [],
          rawCount: evidencePack.bookingTokens.length,
          reason: 'INVALID_BOOKING_TOKEN_ENTRY',
        };
      }
      const norm = item.trim();
      if (seen.has(norm)) {
        return {
          ok: false,
          tokens: [],
          rawCount: evidencePack.bookingTokens.length,
          reason: 'DUPLICATE_BOOKING_TOKEN_IN_PACK',
        };
      }
      seen.add(norm);
      trimmed.push(norm);
    }
    return { ok: true, tokens: trimmed, rawCount: trimmed.length, reason: null };
  }
  if (isNonEmptyString(evidencePack.bookingToken)) {
    return { ok: true, tokens: [evidencePack.bookingToken.trim()], rawCount: 1, reason: null };
  }
  return { ok: false, tokens: [], rawCount: 0, reason: 'MISSING_bookingToken' };
}

function recordBookingPermanentBan(sessionId, bookingToken, explicitLedger = null) {
  const s = isNonEmptyString(sessionId) ? sessionId.trim() : '';
  const b = isNonEmptyString(bookingToken) ? bookingToken.trim() : '';
  if (!s || !b) return;
  addSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, s, b);
  const canonical = DEFAULT_SESSION_LEDGERS.get(s);
  if (canonical instanceof AtomicPermitLedger) {
    addSessionBookingBan(canonical.permanentlyBannedSessionBookings, s, b);
    if (canonical.boundSessionId === s) {
      canonical.permanentlyBannedBookings.add(b);
    }
  }
  if (
    explicitLedger instanceof AtomicPermitLedger &&
    (explicitLedger.boundSessionId === null || explicitLedger.boundSessionId === s)
  ) {
    // R1/I2 (36-review-astra F3 + 38-review-astra C, Revisi 16): always store session-scoped pair on the ledger
    // via Map<sessionId, Set<bookingToken>>, and only project into permanentlyBannedBookings once bound to s.
    addSessionBookingBan(explicitLedger.permanentlyBannedSessionBookings, s, b);
    if (explicitLedger.boundSessionId === s) {
      explicitLedger.permanentlyBannedBookings.add(b);
    }
  }
}

function syncSessionPermanentBans(sessionId, ledger) {
  const s = isNonEmptyString(sessionId) ? sessionId.trim() : '';
  if (!s || !(ledger instanceof AtomicPermitLedger)) return;
  if (ledger.boundSessionId !== null && ledger.boundSessionId !== s) return;
  const globalSet = DEFAULT_SESSION_PERMANENT_BANS.get(s);
  if (globalSet) {
    for (const b of globalSet) {
      addSessionBookingBan(ledger.permanentlyBannedSessionBookings, s, b);
      if (ledger.boundSessionId === s) {
        ledger.permanentlyBannedBookings.add(b);
      }
    }
  }
  const ledgerSessionSet = ledger.permanentlyBannedSessionBookings.get(s);
  if (ledgerSessionSet) {
    for (const b of ledgerSessionSet) {
      addSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, s, b);
      if (ledger.boundSessionId === s) {
        ledger.permanentlyBannedBookings.add(b);
      }
    }
  }
  if (ledger.boundSessionId === s) {
    for (const b of ledger.permanentlyBannedBookings) {
      addSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, s, b);
      addSessionBookingBan(ledger.permanentlyBannedSessionBookings, s, b);
    }
  }
}

export function resetSessionLedgers() {
  DEFAULT_SESSION_LEDGERS.clear();
  DEFAULT_SESSION_BALANCE_CLAIMS.clear();
  DEFAULT_SESSION_BALANCE_CONFLICTS.clear();
  DEFAULT_SESSION_PERMANENT_BANS.clear();
}

export function getSessionBalanceClaim(sessionId) {
  const key = isNonEmptyString(sessionId) ? sessionId.trim() : '';
  return DEFAULT_SESSION_BALANCE_CLAIMS.has(key) ? DEFAULT_SESSION_BALANCE_CLAIMS.get(key) : null;
}

function isValidBalanceClaim(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function recordSessionBalanceClaim(sessionKey, val) {
  if (!sessionKey || !isValidBalanceClaim(val)) return;
  const prev = DEFAULT_SESSION_BALANCE_CLAIMS.get(sessionKey);
  if (prev === undefined || val > prev) DEFAULT_SESSION_BALANCE_CLAIMS.set(sessionKey, val);
}

// R2 (27-review-astra §3, Revisi 10): a ledger whose history was produced by its own validating reserve()
// (bound session + at least one reservation) is a validated source and must never be silently dropped.
function ledgerHasValidatedHistory(ledger) {
  return (
    ledger instanceof AtomicPermitLedger &&
    ledger.initialSpentValid === true &&
    ledger.invalidInitSession !== true &&
    isNonEmptyString(ledger.boundSessionId) &&
    typeof ledger.maxSessionPaymentAmount === 'number' &&
    Number.isFinite(ledger.maxSessionPaymentAmount) &&
    ledger.maxSessionPaymentAmount > 0 &&
    typeof ledger.currency === 'string' &&
    /^[A-Z]{3}$/.test(ledger.currency) &&
    (ledger.permits.size > 0 || ledger.reproUsed > 0)
  );
}

export function getSessionLedgerSnapshot(sessionId) {
  const key = isNonEmptyString(sessionId) ? sessionId.trim() : '';
  const ledger = DEFAULT_SESSION_LEDGERS.get(key);
  if (!ledger) return null;
  return {
    boundSessionId: ledger.boundSessionId,
    maxSessionPaymentAmount: ledger.maxSessionPaymentAmount,
    currency: ledger.currency,
    spentAndReserved: ledger.spentAndReserved,
    reproUsed: ledger.reproUsed,
    permitsCount: ledger.permits.size,
  };
}

// =========================================================================
// 0. Per-Field Starter Profile Config Validator (Q1 / Q2 · Fail-Closed)
// =========================================================================
export function validateProjectConfig(cfg) {
  const errors = [];
  const profile = cfg || {};
  const starter = profile.starter || 'playwright-test';
  if (!['playwright-test', 'cucumber-bdd'].includes(starter)) {
    errors.push('UNKNOWN_STARTER_PROFILE');
  }

  if (profile.externalSideEffectAutonomousRetry !== 0) {
    errors.push('EXTERNAL_SIDE_EFFECT_RETRY_MUST_BE_ZERO');
  }
  if (profile.allowNewBookingOnOpenPayment !== false) {
    errors.push('NEW_BOOKING_ON_OPEN_PAYMENT_MUST_BE_FALSE');
  }
  if (typeof profile.paymentRetryPermitted !== 'boolean') {
    errors.push('MISSING_PAYMENT_RETRY_PERMITTED');
  } else if (profile.paymentRetryPermitted === false) {
    const okDisabledNom =
      profile.maxSessionPaymentAmount === 'N/A' ||
      profile.maxSessionPaymentAmount === null ||
      profile.maxSessionPaymentAmount === undefined ||
      (typeof profile.maxSessionPaymentAmount === 'number' &&
        Number.isFinite(profile.maxSessionPaymentAmount) &&
        profile.maxSessionPaymentAmount > 0);
    if (!okDisabledNom) errors.push('INVALID_NOMINAL_WHEN_RETRY_DISABLED');
  } else {
    if (
      typeof profile.maxSessionPaymentAmount !== 'number' ||
      !Number.isFinite(profile.maxSessionPaymentAmount) ||
      profile.maxSessionPaymentAmount <= 0
    ) {
      errors.push('INVALID_OR_MISSING_MAX_SESSION_PAYMENT_AMOUNT');
    }
    if (!profile.paymentCurrency || !/^[A-Z]{3}$/.test(profile.paymentCurrency)) {
      errors.push('MISSING_OR_INVALID_PAYMENT_CURRENCY');
    }
    if (profile.expectedCurrency && profile.paymentCurrency && profile.expectedCurrency !== profile.paymentCurrency) {
      errors.push('CURRENCY_MISMATCH');
    }
  }

  const w = profile.settlementPollWindowSec;
  const mp = profile.settlementPollMaxCount;
  const mi = profile.settlementPollMinIntervalSec;
  const q2Valid =
    typeof w === 'number' &&
    Number.isFinite(w) &&
    w > 0 &&
    typeof mp === 'number' &&
    Number.isInteger(mp) &&
    mp >= 1 &&
    mp <= 5 &&
    typeof mi === 'number' &&
    Number.isFinite(mi) &&
    mi > 0 &&
    mi <= w;
  if (!q2Valid) errors.push('MISSING_OR_INVALID_Q2_SETTLEMENT_CONFIG');

  return { ok: errors.length === 0, starter, q2PollingAllowed: q2Valid, errors };
}

// =========================================================================
// 1. Control Scenario Gate (SC-01 vs SC-02..SC-04)
// =========================================================================
export function evaluateControlScenarioGate({ controlScenarioId, controlPassed, dependentScenarioIds }) {
  if (!controlPassed) {
    return {
      proceed: false,
      blocker: `CONTROL_FAILED_${controlScenarioId}`,
      dependentStatus: Object.fromEntries(dependentScenarioIds.map((id) => [id, 'BELUM_DIUJI_TERHALANG_KONTROL'])),
    };
  }
  return {
    proceed: true,
    blocker: null,
    dependentStatus: Object.fromEntries(dependentScenarioIds.map((id) => [id, 'SIAP_DIUJI'])),
  };
}

// =========================================================================
// 2. Evidence Contract, Unified Status/Parent Taxonomy & Per-Booking Attribution (R1)
// =========================================================================
const REQUIRED_CHANNEL_FIELDS = [
  'role',
  'accessStatus',
  'boundToBooking',
  'pageCoverage',
  'evidenceObservedAtUtc',
  'rawRowCount',
  'verifiedUniquePaymentCount',
  'totalsByCurrency',
  'clauseRefs',
];

function parseIsoMs(ts) {
  if (typeof ts !== 'string' || !ts.trim()) return NaN;
  return Date.parse(ts);
}

const ALLOWED_CHANNEL_ROLES = new Set(['authoritative_payment', 'user_history_ui']);

export function gateEvidenceForModel(rawPack) {
  if (!rawPack || typeof rawPack !== 'object' || Array.isArray(rawPack)) {
    return {
      ok: false,
      errors: ['INVALID_EVIDENCE_PACK'],
      sanitizedForModel: false,
      financialFinding: 'EVIDENCE_CONTRACT_INVALID',
      displayFinding: 'EVIDENCE_CONTRACT_INVALID',
      canClaimD2Violation: false,
      canClaimD3Violation: false,
    };
  }
  const errors = [];
  if (!rawPack.userToken) errors.push('MISSING_userToken');
  // R1 (38-review-astra A, Revisi 16): validate every bookingTokens/bookingToken member up front.
  const packBookingCheck = parsePackBookings(rawPack);
  if (!packBookingCheck.ok) {
    errors.push(packBookingCheck.reason);
  }

  if (Array.isArray(rawPack.unverifiedImages) && rawPack.unverifiedImages.length > 0) {
    errors.push('UNVERIFIED_IMAGE_REJECTED');
  }

  if (Array.isArray(rawPack.localTokenAuditPairs)) {
    const rawToTok = new Map();
    const tokToRaw = new Map();
    for (const pair of rawPack.localTokenAuditPairs) {
      if (!pair || typeof pair !== 'object' || Array.isArray(pair)) {
        errors.push('INVALID_TOKEN_AUDIT_PAIR');
        continue;
      }
      const { rawId, token } = pair;
      if (token === '[REDACTED]') {
        errors.push('COLLAPSED_PAY_TOKEN');
        continue;
      }
      if (rawToTok.has(rawId) && rawToTok.get(rawId) !== token) {
        errors.push('CROSS_CHANNEL_TOKEN_DRIFT');
      }
      if (tokToRaw.has(token) && tokToRaw.get(token) !== rawId) {
        errors.push('TOKEN_COLLISION_TWO_RAW_IDS');
      }
      rawToTok.set(rawId, token);
      tokToRaw.set(token, rawId);
    }
  }

  const { localTokenAuditPairs, rawMapping, unverifiedImages, ...sanitized } = rawPack;

  if (/@|\b\d{12,16}\b|Bearer\s+|cookie=/i.test(JSON.stringify(sanitized))) {
    errors.push('UNMASKED_SENSITIVE_DATA');
  }

  const channels = Array.isArray(rawPack.channels) ? rawPack.channels : [];
  // R1 (Revisi 10 §5 + Revisi 11 D3 + Revisi 12 §5): fail-closed on non-object channels, any non-string/empty/unknown
  // channel role, duplicate normalized roles, and non-object entry elements (e.g. entries: [null]).
  const roleCounts = new Map();
  for (const ch of channels) {
    if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
      errors.push('INVALID_CHANNEL_OBJECT');
      continue;
    }
    const hasRoleKey = 'role' in ch;
    const normRole = typeof ch.role === 'string' ? ch.role.trim() : null;
    if (hasRoleKey && (!normRole || !ALLOWED_CHANNEL_ROLES.has(normRole))) {
      errors.push('UNKNOWN_CHANNEL_ROLE');
    }
    if (normRole) {
      roleCounts.set(normRole, (roleCounts.get(normRole) || 0) + 1);
    }
  }
  if ([...roleCounts.values()].some((n) => n > 1)) {
    errors.push('DUPLICATE_CHANNEL_ROLE_CONFLICT');
  }
  for (const ch of channels) {
    if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
      continue;
    }
    for (const field of REQUIRED_CHANNEL_FIELDS) {
      if (!(field in ch)) {
        errors.push(`MISSING_CHANNEL_FIELD_${field}`);
      }
    }
    if (Array.isArray(ch.payTokens) && ch.payTokens.includes('[REDACTED]')) {
      errors.push('COLLAPSED_PAY_TOKEN');
    }
    if (Array.isArray(ch.entries)) {
      for (const e of ch.entries) {
        if (!e || typeof e !== 'object' || Array.isArray(e)) {
          errors.push('INVALID_CHANNEL_ENTRY');
          continue;
        }
        if (e.payToken === '[REDACTED]') {
          errors.push('COLLAPSED_PAY_TOKEN');
        }
      }
    }
    const chObsMs = parseIsoMs(ch.evidenceObservedAtUtc);
    if (Array.isArray(ch.entries) && Number.isFinite(chObsMs)) {
      for (const e of ch.entries) {
        if (e && typeof e === 'object' && !Array.isArray(e) && e.observedAtUtc) {
          const eMs = parseIsoMs(e.observedAtUtc);
          if (Number.isFinite(eMs) && eMs > chObsMs) {
            errors.push('FUTURE_ENTRY_TIMESTAMP_INCONSISTENCY');
          }
        }
      }
    }
  }

  const uniqueErrors = [...new Set(errors)];
  if (uniqueErrors.length > 0) {
    return {
      ok: false,
      errors: uniqueErrors,
      sanitizedForModel: false,
      financialFinding: 'EVIDENCE_CONTRACT_INVALID',
      displayFinding: 'EVIDENCE_CONTRACT_INVALID',
      canClaimD2Violation: false,
      canClaimD3Violation: false,
    };
  }

  const payChannel = channels.find((c) => typeof c?.role === 'string' && c.role.trim() === 'authoritative_payment');
  const uiChannel = channels.find((c) => typeof c?.role === 'string' && c.role.trim() === 'user_history_ui');
  const rules = rawPack.ruleStatuses || {};
  const d2Status = rules.D2 || 'RULE_OPEN';
  const d3Status = rules.D3 || 'RULE_OPEN';
  let lateSettlementRisk = Boolean(rawPack.hasUnconfirmedPendingTab);

  let financialFinding = 'NO_FINANCIAL_VIOLATION';
  let canClaimD2Violation = false;
  let perBookingUniqueCounts = null;

  const payUsable =
    payChannel &&
    payChannel.accessStatus === 'AVAILABLE' &&
    payChannel.boundToBooking === true &&
    payChannel.pageCoverage === 'COMPLETE';

  if (!payUsable) {
    financialFinding = 'DOUBLE_CHARGE_UNPROVEN_AND_UNRULED_OUT';
  } else {
    const rawTargetBookings = rawPack.bookingTokens || [rawPack.bookingToken];
    const targetBookings = rawTargetBookings.map((b) => (isNonEmptyString(b) ? b.trim() : b));
    if (Array.isArray(payChannel.entries)) {
      const mapByBooking = Object.fromEntries(targetBookings.map((b) => [b, new Set()]));
      const totalsByBookingCurrency = Object.fromEntries(targetBookings.map((b) => [b, {}]));
      const computedTotalsByCurrency = {};
      let missingBookingAttr = false;
      let hasUnknownPayId = false;
      let hasCrossBookingPayTokenConflict = false;
      let hasOpenEntry = false;
      const allUniquePayTokens = new Set();
      const payTokenSeen = new Map();

      const resolvedEntryStatuses = resolvePaymentAttemptStatuses(payChannel.entries);

      for (let idx = 0; idx < payChannel.entries.length; idx++) {
        const e = payChannel.entries[idx] || {};
        const entryBooking = isNonEmptyString(e.bookingToken) ? e.bookingToken.trim() : '';
        const resolved = resolvedEntryStatuses[idx];
        // R1 (32-review-astra §4, Revisi 13): payToken is globally unique in the pack; same payToken across
        // different bookings or with contradictory statuses must be reconciled before trusting terminal evidence.
        const usablePayTok = normalizeUsablePayToken(e.payToken);
        if (usablePayTok && entryBooking) {
          const prev = payTokenSeen.get(usablePayTok);
          if (prev) {
            if (prev.booking !== entryBooking || prev.status !== resolved) {
              hasCrossBookingPayTokenConflict = true;
            }
          } else {
            payTokenSeen.set(usablePayTok, { booking: entryBooking, status: resolved });
          }
        }

        if (
          resolved === 'OPEN_OR_UNKNOWN' ||
          resolved === 'PARENT_OPEN' ||
          resolved === 'UNKNOWN_OR_AMBIGUOUS_PARENT'
        ) {
          hasOpenEntry = true;
          continue;
        }
        if (resolved === PAYMENT_STATUS_TERMINAL_NO_EFFECT || resolved === 'PARENT_TERMINAL_NO_EFFECT') {
          if (!entryBooking) {
            missingBookingAttr = true;
          }
          continue;
        }
        if (resolved === 'PARENT_CONFIRMED') {
          if (!entryBooking) {
            missingBookingAttr = true;
          }
          continue;
        }
        if (resolved !== PAYMENT_STATUS_CONFIRMED) continue;

        if (!entryBooking) {
          missingBookingAttr = true;
          continue;
        }
        if (e.payToken === '[NO_PAY_ID]' || !e.payToken) {
          hasUnknownPayId = true;
          continue;
        }
        const firstGlobal = !allUniquePayTokens.has(e.payToken);
        allUniquePayTokens.add(e.payToken);
        if (!mapByBooking[entryBooking]) {
          mapByBooking[entryBooking] = new Set();
          totalsByBookingCurrency[entryBooking] = {};
        }
        const alreadyCounted = mapByBooking[entryBooking].has(e.payToken);
        mapByBooking[entryBooking].add(e.payToken);
        if (!alreadyCounted && typeof e.amount === 'number' && e.currency) {
          totalsByBookingCurrency[entryBooking][e.currency] =
            (totalsByBookingCurrency[entryBooking][e.currency] || 0) + e.amount;
        }
        if (firstGlobal && typeof e.amount === 'number' && e.currency) {
          computedTotalsByCurrency[e.currency] = (computedTotalsByCurrency[e.currency] || 0) + e.amount;
        }
      }

      const countMismatch =
        typeof payChannel.verifiedUniquePaymentCount === 'number' &&
        payChannel.verifiedUniquePaymentCount !== allUniquePayTokens.size;

      let nominalMismatch = false;
      if (payChannel.totalsByCurrency && typeof payChannel.totalsByCurrency === 'object') {
        const allCur = new Set([
          ...Object.keys(payChannel.totalsByCurrency),
          ...Object.keys(computedTotalsByCurrency),
        ]);
        for (const cur of allCur) {
          const reported = payChannel.totalsByCurrency[cur] ?? 0;
          const computed = computedTotalsByCurrency[cur] ?? 0;
          if (reported !== computed) nominalMismatch = true;
        }
      }

      if (hasOpenEntry) {
        lateSettlementRisk = true;
      }

      if (missingBookingAttr) {
        financialFinding = 'BOOKING_ATTRIBUTION_UNVERIFIED';
      } else if (hasUnknownPayId || countMismatch || nominalMismatch || hasCrossBookingPayTokenConflict) {
        financialFinding = 'AGGREGATE_ENTRY_MISMATCH_OR_UNVERIFIED_UNIQUENESS';
      } else if (hasOpenEntry && allUniquePayTokens.size === 0) {
        financialFinding = 'OPEN_PAYMENT_ATTEMPT_IN_EVIDENCE';
      } else {
        perBookingUniqueCounts = Object.fromEntries(
          Object.entries(mapByBooking).map(([b, s]) => [b, s.size]),
        );
        const counts = Object.values(perBookingUniqueCounts);
        const maxPerBooking = counts.length > 0 ? Math.max(...counts) : 0;

        if (d2Status === 'RULE_OPEN') {
          financialFinding = maxPerBooking >= 2 ? 'MULTI_PAYMENT_RULE_OPEN_CLARIFY_PO' : 'D2_RULE_OPEN_CLARIFY_PO';
        } else if (maxPerBooking >= 2) {
          if (rawPack.allowedPartialPayments) {
            const cur = rawPack.currency || 'IDR';
            const overCap = Object.values(totalsByBookingCurrency).some(
              (tc) => typeof rawPack.bookingCapAmount === 'number' && (tc[cur] || 0) > rawPack.bookingCapAmount,
            );
            if (overCap) {
              financialFinding = 'OVERPAYMENT_CAP_EXCEEDED';
              canClaimD2Violation = true;
            } else {
              financialFinding = 'VALID_PARTIAL_PAYMENTS_WITHIN_CAP';
            }
          } else if (rawPack.maxPaymentsPerBooking === 1) {
            financialFinding = 'DOUBLE_CHARGE_SUSPECTED';
            canClaimD2Violation = true;
          }
        } else if (hasOpenEntry && maxPerBooking >= 1) {
          financialFinding = 'CONFIRMED_WITH_OPEN_PENDING_ATTEMPT';
        } else if (targetBookings.length >= 2 && targetBookings.every((b) => perBookingUniqueCounts[b] === 1)) {
          financialFinding = 'VALID_SEPARATE_PAYMENTS';
        } else if (lateSettlementRisk) {
          financialFinding = 'NO_FINANCIAL_VIOLATION_AT_OBSERVATION_TIME_E3_OPEN';
        } else {
          financialFinding = 'NO_FINANCIAL_VIOLATION';
        }
      }
    } else {
      financialFinding = 'BOOKING_ATTRIBUTION_UNVERIFIED';
    }
  }

  let displayFinding = 'DISPLAY_UNOBSERVED';
  let canClaimD3Violation = false;
  if (uiChannel && uiChannel.accessStatus === 'AVAILABLE') {
    const uiEntries = Array.isArray(uiChannel.entries) ? uiChannel.entries : [];
    const uiHasBookingTokens = uiEntries.some((e) => Boolean(e.bookingToken));

    if (uiChannel.boundToBooking !== true && uiHasBookingTokens) {
      displayFinding = 'UI_BOOKING_BINDING_CONFLICT';
    } else if (uiChannel.boundToBooking !== true) {
      displayFinding = 'UNBOUND_UI_ROWS_CANNOT_PROVE_BOOKING_DUPLICATION';
    } else if (perBookingUniqueCounts) {
      const uiRowsByBooking = {};
      for (const e of uiEntries) {
        if (e.bookingToken) {
          uiRowsByBooking[e.bookingToken] = (uiRowsByBooking[e.bookingToken] || 0) + 1;
        }
      }
      const duplicatedBooking = Object.entries(perBookingUniqueCounts).some(
        ([b, payCount]) => payCount === 1 && (uiRowsByBooking[b] || 0) >= 2,
      );

      if (
        duplicatedBooking &&
        typeof rawPack.elapsedAfterConfirmSec === 'number' &&
        typeof rawPack.syncWindowSec === 'number'
      ) {
        if (rawPack.elapsedAfterConfirmSec > rawPack.syncWindowSec) {
          if (d3Status === 'RULE_CONFIRMED') {
            displayFinding = 'DISPLAY_DUPLICATION_SUSPECTED';
            canClaimD3Violation = true;
          } else {
            displayFinding = 'D3_RULE_OPEN_CLARIFY_PO';
          }
        } else {
          displayFinding = 'WITHIN_D3_SYNC_WINDOW';
        }
      } else {
        displayFinding = 'NO_DISPLAY_VIOLATION';
      }
    } else {
      displayFinding = 'NO_DISPLAY_VIOLATION';
    }
  }

  const modelPayloadContainsRawMap = 'localTokenAuditPairs' in sanitized || 'rawMapping' in sanitized;
  return {
    ok: true,
    errors: [],
    sanitizedForModel: !modelPayloadContainsRawMap,
    perBookingUniqueCounts,
    financialFinding,
    displayFinding,
    canClaimD2Violation,
    canClaimD3Violation,
    lateSettlementRisk,
    tabAttribution: rawPack.hasCorrelationId ? 'CORRELATED' : 'AMBIGUOUS_CORRELATION',
  };
}

/**
 * R1 (23 & 25-review-astra): Per-booking evidence & attempt-ledger attribution check.
 * - For single-booking packs: rejects foreign-booking entries/attempts outside the target booking.
 * - For multi-booking packs (packBookings.length > 1): ALWAYS requires explicit positive
 *   per-booking attribution on BOTH payChannel.entries AND ALL dispatchedAttempts (never
 *   skipping attribution when entries are empty or all attempt bookingTokens are missing!).
 */
function checkTargetBookingAttribution({ evidencePack, stateInput, targetBookingToken }) {
  const target = isNonEmptyString(targetBookingToken) ? targetBookingToken.trim() : '';
  if (!target) return { ok: false, code: 'BOOKING_CONTEXT_MISMATCH' };

  const packInfo = parsePackBookings(evidencePack);
  if (!packInfo.ok) {
    return { ok: false, code: 'BOOKING_CONTEXT_MISMATCH' };
  }
  const packBookings = packInfo.tokens;
  if (!packBookings.includes(target)) {
    return { ok: false, code: 'BOOKING_CONTEXT_MISMATCH' };
  }

  const isMultiBookingPack = packBookings.length > 1;
  const channels = Array.isArray(evidencePack?.channels) ? evidencePack.channels : [];
  const payChannels = channels.filter((c) => typeof c?.role === 'string' && c.role.trim() === 'authoritative_payment');
  // R1 (27-review-astra §5, Revisi 10): defence in depth — never pick one of several authoritative channels.
  if (payChannels.length > 1) {
    return { ok: false, code: 'BOOKING_EVIDENCE_OR_ATTEMPT_UNATTRIBUTED_RECONCILE' };
  }
  const payChannel = payChannels[0];
  const entries = payChannel && Array.isArray(payChannel.entries) ? payChannel.entries : [];

  if (entries.length > 0 || isMultiBookingPack) {
    if (entries.length === 0) {
      return { ok: false, code: 'BOOKING_EVIDENCE_OR_ATTEMPT_UNATTRIBUTED_RECONCILE' };
    }
    const resolvedEntries = resolvePaymentAttemptStatuses(entries);
    let hasForeignBookingOutsidePack = false;
    let targetHasPositiveTerminalEvidence = false;
    let targetHasConfirmedOrOpen = false;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i] || {};
      const eb = isNonEmptyString(e.bookingToken) ? e.bookingToken.trim() : '';
      const st = resolvedEntries[i];
      if (!eb || !packBookings.includes(eb)) {
        hasForeignBookingOutsidePack = true;
      }
      if (eb === target) {
        if (st === PAYMENT_STATUS_TERMINAL_NO_EFFECT || st === 'PARENT_TERMINAL_NO_EFFECT') {
          targetHasPositiveTerminalEvidence = true;
        } else {
          targetHasConfirmedOrOpen = true;
        }
      }
    }

    if (hasForeignBookingOutsidePack || !targetHasPositiveTerminalEvidence || targetHasConfirmedOrOpen) {
      return { ok: false, code: 'BOOKING_EVIDENCE_OR_ATTEMPT_UNATTRIBUTED_RECONCILE' };
    }
  }

  const attempts = Array.isArray(stateInput?.dispatchedAttempts) ? stateInput.dispatchedAttempts : [];
  const anyAttemptHasBooking = attempts.some((a) => a && a.bookingToken !== undefined && a.bookingToken !== null);
  if (anyAttemptHasBooking || isMultiBookingPack) {
    const resolvedAttempts = resolvePaymentAttemptStatuses(attempts);
    let hasUnattributedAttempt = false;
    let targetHasPositiveTerminalAttempt = false;
    let targetHasNonTerminalAttempt = false;

    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i] || {};
      const ab = isNonEmptyString(a.bookingToken) ? a.bookingToken.trim() : '';
      const st = resolvedAttempts[i];
      if (!ab) {
        hasUnattributedAttempt = true;
        continue;
      }
      // R1 (27-review-astra §5, Revisi 10): the attempt ledger is session-wide; an attempt on a booking outside the
      // evidence pack has no corroborating evidence in this pack, so it must be reconciled (mirrors entry rule).
      if (!packBookings.includes(ab)) {
        hasUnattributedAttempt = true;
        continue;
      }
      if (ab === target) {
        if (st === PAYMENT_STATUS_TERMINAL_NO_EFFECT || st === 'PARENT_TERMINAL_NO_EFFECT') {
          targetHasPositiveTerminalAttempt = true;
        } else {
          targetHasNonTerminalAttempt = true;
        }
      }
    }

    if (hasUnattributedAttempt || !targetHasPositiveTerminalAttempt || targetHasNonTerminalAttempt) {
      return { ok: false, code: 'BOOKING_EVIDENCE_OR_ATTEMPT_UNATTRIBUTED_RECONCILE' };
    }
  }

  return { ok: true, code: null };
}

// =========================================================================
// 3. Full-Binding Atomic Permit Ledger (R2 · Mandatory ID, Time, Order, TTL, stateVersion & Strict Booleans)
// =========================================================================
export class AtomicPermitLedger {
  constructor({ sessionId = null, maxReproAttempts = 2, maxSessionPaymentAmount, currency, initialSpent = 0 } = {}) {
    const hasExplicitSession = sessionId !== null && sessionId !== undefined;
    this.boundSessionId = isNonEmptyString(sessionId) ? sessionId.trim() : null;
    this.invalidInitSession = hasExplicitSession && this.boundSessionId === null;
    this.maxReproAttemptsValid =
      typeof maxReproAttempts === 'number' && Number.isInteger(maxReproAttempts) && maxReproAttempts >= 1;
    this.maxReproAttempts = maxReproAttempts;
    this.maxSessionPaymentAmount = maxSessionPaymentAmount;
    this.currency = currency;
    this.initialSpentValid = typeof initialSpent === 'number' && Number.isFinite(initialSpent) && initialSpent >= 0;
    this.initialSpent = this.initialSpentValid ? initialSpent : null;
    this.reproUsed = 0;
    this.spentAndReserved = this.initialSpentValid ? initialSpent : 0;
    this.permits = new Map();
    // R2 (32-review-astra §3, Revisi 13 + 36-review-astra F3 + 38-review-astra C, Revisi 16): bind
    // balance-conflict hold & Map<sessionId, Set<bookingToken>> permanent booking bans directly on the ledger
    // so direct API reserve()/consume() cannot bypass holds, leak across sessions, or alias on '::'.
    this.balanceConflictHold = false;
    this.permanentlyBannedBookings = new Set();
    this.permanentlyBannedSessionBookings = new Map();
  }

  reserve(args) {
    if (!args || typeof args !== 'object') {
      return { granted: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (this.balanceConflictHold) {
      return { granted: false, code: 'SESSION_BALANCE_CONFLICT_RECONCILE' };
    }
    const {
      sessionId,
      accountToken,
      scenarioId,
      bookingToken,
      actionId,
      actionType,
      amount,
      currency,
      stateVersion,
      nowUtcMs,
      ttlMs,
    } = args;

    if (!this.initialSpentValid) {
      return { granted: false, code: 'INVALID_INITIAL_SPENT' };
    }
    if (!this.maxReproAttemptsValid) {
      return { granted: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (!isNonEmptyString(sessionId)) {
      return { granted: false, code: 'MISSING_SESSION_CONTEXT' };
    }
    const trimmedSession = sessionId.trim();
    if (this.invalidInitSession || (this.boundSessionId !== null && this.boundSessionId !== trimmedSession)) {
      return { granted: false, code: 'LEDGER_SESSION_MISMATCH_RECONCILE' };
    }

    const trimmedActionId = normalizeActionId(actionId);
    if (
      !trimmedActionId ||
      !isNonEmptyString(accountToken) ||
      !isNonEmptyString(scenarioId) ||
      !isNonEmptyString(bookingToken) ||
      !isNonEmptyString(actionType) ||
      !ALLOWED_PAYMENT_ACTION_TYPES.has(actionType) ||
      !isNonEmptyString(stateVersion) ||
      typeof currency !== 'string' ||
      !/^[A-Z]{3}$/.test(currency)
    ) {
      return { granted: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (!isPositiveFiniteTtl(nowUtcMs, ttlMs)) {
      return { granted: false, code: 'PERMIT_TIME_INVALID_OR_OUT_OF_ORDER_RECONCILE' };
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      return { granted: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (amount <= 0) {
      return { granted: false, code: 'INVALID_PERMIT_AMOUNT' };
    }
    if (
      typeof this.maxSessionPaymentAmount !== 'number' ||
      !Number.isFinite(this.maxSessionPaymentAmount) ||
      this.maxSessionPaymentAmount <= 0
    ) {
      return { granted: false, code: 'MISSING_OR_INVALID_NOMINAL_CAP' };
    }
    if (currency !== this.currency) {
      return { granted: false, code: 'CURRENCY_MISMATCH' };
    }
    const trimmedBooking = bookingToken.trim();
    if (
      hasSessionBookingBan(this.permanentlyBannedSessionBookings, trimmedSession, trimmedBooking) ||
      hasSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, trimmedSession, trimmedBooking) ||
      (this.boundSessionId === trimmedSession && this.permanentlyBannedBookings.has(trimmedBooking))
    ) {
      return { granted: false, code: 'BLOCKED_BY_PRIOR_PERMANENT_BAN' };
    }
    // R2 (Revisi 11 D2 + Revisi 12 §4): normalized actionId blocks whitespace/control-char duplicate bypass.
    if (this.permits.has(trimmedActionId)) {
      return { granted: false, code: 'DUPLICATE_ACTION_ID_REJECTED' };
    }
    if (this.reproUsed + 1 > this.maxReproAttempts) {
      return { granted: false, code: 'REPRO_QUOTA_EXHAUSTED' };
    }
    if (amount > this.maxSessionPaymentAmount || this.spentAndReserved + amount > this.maxSessionPaymentAmount) {
      return { granted: false, code: 'NOMINAL_CAP_EXCEEDED' };
    }

    if (this.boundSessionId === null) {
      this.boundSessionId = trimmedSession;
      const boundBans = this.permanentlyBannedSessionBookings.get(trimmedSession);
      if (boundBans) {
        for (const b of boundBans) {
          this.permanentlyBannedBookings.add(b);
        }
      }
    }
    this.reproUsed += 1;
    this.spentAndReserved += amount;
    const permit = {
      sessionId,
      accountToken,
      scenarioId,
      bookingToken,
      actionId: trimmedActionId,
      rawActionId: actionId,
      actionType,
      amount,
      currency,
      stateVersion,
      reservedAtMs: nowUtcMs,
      expiresAtMs: nowUtcMs + ttlMs,
      consumed: false,
      revoked: false,
    };
    this.permits.set(trimmedActionId, permit);
    return { granted: true, code: 'PERMIT_RESERVED' };
  }

  consume(args) {
    if (!args || typeof args !== 'object') {
      return { executed: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (this.balanceConflictHold) {
      return { executed: false, code: 'SESSION_BALANCE_CONFLICT_RECONCILE' };
    }
    const {
      sessionId,
      accountToken,
      scenarioId,
      bookingToken,
      actionId,
      actionType,
      amount,
      currency,
      stateVersion,
      nowUtcMs,
      liveState,
    } = args;

    const trimmedActionId = normalizeActionId(actionId);
    if (!trimmedActionId) {
      return { executed: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      const existing = this.permits.get(trimmedActionId);
      if (existing && !existing.consumed) existing.revoked = true;
      return { executed: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }
    if (amount <= 0) {
      return { executed: false, code: 'INVALID_PERMIT_AMOUNT' };
    }

    const p = this.permits.get(trimmedActionId);
    if (!p) return { executed: false, code: 'UNKNOWN_PERMIT' };
    if (p.consumed) return { executed: false, code: 'PERMIT_ALREADY_USED' };
    if (p.revoked) return { executed: false, code: 'PERMIT_REVOKED' };
    // R1/R2 (34-review-astra §3, Revisi 14 + 36-review-astra F3 & detached + 38-review-astra C, Revisi 16):
    // a previously reserved permit for a permanently banned (session, booking) must NEVER execute once
    // confirmation/permanent ban is recorded on this ledger or in the session registry.
    const permitSession = isNonEmptyString(p.sessionId) ? p.sessionId.trim() : this.boundSessionId || '';
    const permitBooking = p.bookingToken.trim();
    if (
      (permitSession &&
        (hasSessionBookingBan(this.permanentlyBannedSessionBookings, permitSession, permitBooking) ||
          hasSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, permitSession, permitBooking))) ||
      (this.boundSessionId === permitSession && this.permanentlyBannedBookings.has(permitBooking))
    ) {
      p.revoked = true;
      return { executed: false, code: 'BLOCKED_BY_PRIOR_PERMANENT_BAN' };
    }

    if (
      !isNonEmptyString(sessionId) ||
      !isNonEmptyString(accountToken) ||
      !isNonEmptyString(scenarioId) ||
      !isNonEmptyString(bookingToken) ||
      !isNonEmptyString(actionType) ||
      !ALLOWED_PAYMENT_ACTION_TYPES.has(actionType) ||
      !isNonEmptyString(stateVersion) ||
      typeof currency !== 'string' ||
      !/^[A-Z]{3}$/.test(currency)
    ) {
      p.revoked = true;
      return { executed: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
    }

    if (!isFiniteNonNegTime(nowUtcMs) || nowUtcMs < p.reservedAtMs) {
      p.revoked = true;
      return { executed: false, code: 'PERMIT_TIME_INVALID_OR_OUT_OF_ORDER_RECONCILE' };
    }

    if (nowUtcMs >= p.expiresAtMs) {
      p.revoked = true;
      return { executed: false, code: 'PERMIT_EXPIRED' };
    }

    const bindingMatches =
      p.actionId === trimmedActionId &&
      p.rawActionId === actionId &&
      p.sessionId === sessionId &&
      p.accountToken === accountToken &&
      p.scenarioId === scenarioId &&
      p.bookingToken === bookingToken &&
      p.actionType === actionType &&
      p.amount === amount &&
      p.currency === currency &&
      p.stateVersion === stateVersion;
    if (!bindingMatches) {
      return { executed: false, code: 'PERMIT_BINDING_MISMATCH' };
    }

    if (
      !liveState ||
      typeof liveState !== 'object' ||
      Array.isArray(liveState) ||
      !isNonEmptyString(liveState.paymentState) ||
      !isNonEmptyString(liveState.stateVersion)
    ) {
      p.revoked = true;
      return { executed: false, code: 'PERMIT_REVOKED_MISSING_LIVE_STATE' };
    }
    if (
      typeof liveState.attemptLedgerComplete !== 'boolean' ||
      typeof liveState.channelContradiction !== 'boolean' ||
      typeof liveState.violationAlreadyProven !== 'boolean' ||
      typeof liveState.permitRevoked !== 'boolean'
    ) {
      p.revoked = true;
      return { executed: false, code: 'PERMIT_LIVE_STATE_INVALID_TYPE_RECONCILE' };
    }

    const stateOk =
      liveState.paymentState === 'TERMINAL_FAILED_NO_EFFECT' &&
      liveState.attemptLedgerComplete === true &&
      liveState.channelContradiction === false &&
      liveState.violationAlreadyProven === false &&
      liveState.permitRevoked === false &&
      liveState.stateVersion === p.stateVersion;
    if (!stateOk) {
      p.revoked = true;
      if (liveState.paymentState === 'CONFIRMED' || liveState.violationAlreadyProven === true) {
        const banSession = isNonEmptyString(p.sessionId) ? p.sessionId.trim() : this.boundSessionId || '';
        const banBooking = p.bookingToken.trim();
        if (banSession) {
          addSessionBookingBan(this.permanentlyBannedSessionBookings, banSession, banBooking);
          addSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, banSession, banBooking);
        }
        if (this.boundSessionId === null || this.boundSessionId === banSession) {
          this.permanentlyBannedBookings.add(banBooking);
        }
      }
      return { executed: false, code: 'PERMIT_REVOKED_STATE_CHANGED' };
    }

    p.consumed = true;
    return { executed: true, code: 'PERMIT_CONSUMED', spentAndReserved: this.spentAndReserved };
  }
}

function validatePermitRequestPreMutation(permitRequest) {
  const r = permitRequest?.reserveArgs;
  const c = permitRequest?.consumeArgs;
  if (!r || typeof r !== 'object' || Array.isArray(r) || !c || typeof c !== 'object' || Array.isArray(c)) {
    return { ok: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
  }
  if (
    !isNonEmptyString(r.sessionId) ||
    !isNonEmptyString(r.accountToken) ||
    !isNonEmptyString(r.scenarioId) ||
    !isNonEmptyString(r.bookingToken) ||
    !normalizeActionId(r.actionId) ||
    !isNonEmptyString(r.actionType) ||
    !ALLOWED_PAYMENT_ACTION_TYPES.has(r.actionType) ||
    !isNonEmptyString(r.stateVersion) ||
    typeof r.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(r.currency) ||
    !isNonEmptyString(c.sessionId) ||
    !isNonEmptyString(c.accountToken) ||
    !isNonEmptyString(c.scenarioId) ||
    !isNonEmptyString(c.bookingToken) ||
    !normalizeActionId(c.actionId) ||
    !isNonEmptyString(c.actionType) ||
    !ALLOWED_PAYMENT_ACTION_TYPES.has(c.actionType) ||
    !isNonEmptyString(c.stateVersion) ||
    typeof c.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(c.currency)
  ) {
    return { ok: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
  }
  if (
    typeof r.amount !== 'number' ||
    !Number.isFinite(r.amount) ||
    typeof c.amount !== 'number' ||
    !Number.isFinite(c.amount)
  ) {
    return { ok: false, code: 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE' };
  }
  // R1 (25-review-astra §3): Bind consumeArgs strictly to reserveArgs identity & full bound context BEFORE reserve!
  const contextMatches =
    c.actionId === r.actionId &&
    c.sessionId === r.sessionId &&
    c.accountToken === r.accountToken &&
    c.scenarioId === r.scenarioId &&
    c.bookingToken === r.bookingToken &&
    c.actionType === r.actionType &&
    c.amount === r.amount &&
    c.currency === r.currency &&
    c.stateVersion === r.stateVersion;
  if (!contextMatches) {
    return { ok: false, code: 'PERMIT_REDIRECT_OR_BINDING_MISMATCH_RECONCILE' };
  }
  if (
    !isPositiveFiniteTtl(r.nowUtcMs, r.ttlMs) ||
    !isFiniteNonNegTime(c.nowUtcMs) ||
    c.nowUtcMs < r.nowUtcMs
  ) {
    return { ok: false, code: 'PERMIT_TIME_INVALID_OR_OUT_OF_ORDER_RECONCILE' };
  }
  const ls = c.liveState;
  if (
    !ls ||
    typeof ls !== 'object' ||
    Array.isArray(ls) ||
    !isNonEmptyString(ls.paymentState) ||
    !isNonEmptyString(ls.stateVersion)
  ) {
    return { ok: false, code: 'PERMIT_REVOKED_MISSING_LIVE_STATE' };
  }
  if (
    typeof ls.attemptLedgerComplete !== 'boolean' ||
    typeof ls.channelContradiction !== 'boolean' ||
    typeof ls.violationAlreadyProven !== 'boolean' ||
    typeof ls.permitRevoked !== 'boolean'
  ) {
    return { ok: false, code: 'PERMIT_LIVE_STATE_INVALID_TYPE_RECONCILE' };
  }
  return { ok: true, code: null };
}

// =========================================================================
// 4. Multi-Axis Investigation State Machine (R1, R2, R3)
// =========================================================================
export function evaluateInvestigationState(input) {
  const qaTasks = [];
  const rawAttempts = Array.isArray(input.dispatchedAttempts) ? input.dispatchedAttempts : [];
  // R1 (32-review-astra §4, Revisi 13): fail-closed on non-object dispatchedAttempts elements without TypeError crash.
  const invalidAttemptEntry = rawAttempts.some((a) => !a || typeof a !== 'object' || Array.isArray(a));
  const attempts = rawAttempts.map((a) => {
    if (!a || typeof a !== 'object' || Array.isArray(a)) {
      return { status: 'INVALID_ATTEMPT_ENTRY' };
    }
    return a.dispatchedBeforeCrash && !a.status ? { ...a, status: 'UNKNOWN_CRASH_AFTER_DISPATCH' } : a;
  });
  const ledgerComplete = input.attemptLedgerComplete === true && attempts.length > 0;

  const resolvedStatuses = resolvePaymentAttemptStatuses(attempts);

  const confirmedAttempts = attempts.filter((a) => isConfirmedStatus(a.status));
  const hasAnyConfirmed = confirmedAttempts.length >= 1 || resolvedStatuses.includes('PARENT_CONFIRMED');
  const openAttempts = attempts.filter((_, idx) => {
    const st = resolvedStatuses[idx];
    return (
      st !== PAYMENT_STATUS_CONFIRMED &&
      st !== 'PARENT_CONFIRMED' &&
      st !== PAYMENT_STATUS_TERMINAL_NO_EFFECT &&
      st !== 'PARENT_TERMINAL_NO_EFFECT'
    );
  });
  const hasOpen = openAttempts.length > 0;

  const contradictionExplicitlyFalse = input.channelContradiction === false;
  const contradictionDetected = input.channelContradiction === true;
  const contradictionUnchecked = !contradictionExplicitlyFalse && !contradictionDetected;
  const invalidViolationType =
    input.violationAlreadyProven !== undefined && typeof input.violationAlreadyProven !== 'boolean';

  let paymentState = 'UNKNOWN';
  if (contradictionDetected) paymentState = 'CONFLICTING';
  else if (hasAnyConfirmed) paymentState = 'CONFIRMED';
  else if (!ledgerComplete) paymentState = 'INCOMPLETE_ATTEMPT_LEDGER';
  else if (hasOpen) paymentState = 'OPEN_PENDING';
  else if (contradictionUnchecked) paymentState = 'CONTRADICTION_UNCHECKED';
  else if (
    resolvedStatuses.every(
      (s) => s === PAYMENT_STATUS_TERMINAL_NO_EFFECT || s === 'PARENT_TERMINAL_NO_EFFECT',
    )
  ) {
    paymentState = 'TERMINAL_FAILED_NO_EFFECT';
  }

  if (confirmedAttempts.length >= 2) {
    const payTokens = confirmedAttempts.map((a) => a.payToken);
    const hasMissingPayToken = payTokens.some((t) => !t || t === '[NO_PAY_ID]');
    const distinctPayTokens = new Set(payTokens.filter((t) => t && t !== '[NO_PAY_ID]'));
    if (hasMissingPayToken) {
      qaTasks.push('REOPEN_FINANCIAL_UNIQUENESS_CHECK');
    } else if (distinctPayTokens.size >= 2 && input.priorE6DraftRecorded) {
      qaTasks.push('REOPEN_FINANCIAL_IMPACT_DOUBLE_CHARGE_PRESERVE_E6');
    } else if (distinctPayTokens.size === 1) {
      qaTasks.push('DEDUPLICATED_SINGLE_PAYMENT_CONFIRMATION');
    }
  }

  // R3 (30-review-astra §6, Revisi 12): counters must be non-negative integers; malformed values hold & escalate.
  const rawPolls = input.readOnlyPollsUsed;
  const invalidPollCounter =
    rawPolls !== undefined && !(typeof rawPolls === 'number' && Number.isInteger(rawPolls) && rawPolls >= 0);
  const rawRepro = input.triggeredReproAttemptsUsed;
  const invalidReproCounter =
    rawRepro !== undefined && !(typeof rawRepro === 'number' && Number.isInteger(rawRepro) && rawRepro >= 0);

  let readOnlyPollsUsed = invalidPollCounter ? rawPolls : (rawPolls ?? 0);
  let triggeredReproAttemptsUsed = invalidReproCounter ? rawRepro : (rawRepro ?? 0);
  let pollExecuted = false;
  let settlementPolling = { status: 'NOT_NEEDED' };

  const needsPollingAxis = hasOpen || contradictionDetected || !ledgerComplete;
  if (invalidPollCounter) {
    settlementPolling = { status: 'INVALID_POLL_COUNTER_ESCALATE', pollsUsed: readOnlyPollsUsed };
    qaTasks.push('ESCALATE_INVALID_POLL_COUNTER');
  } else if (needsPollingAxis) {
    const q2 = input.q2Config;
    const q2Valid =
      q2 &&
      typeof q2.settlementPollWindowSec === 'number' &&
      q2.settlementPollWindowSec > 0 &&
      typeof q2.maxPolls === 'number' &&
      Number.isInteger(q2.maxPolls) &&
      q2.maxPolls >= 1 &&
      q2.maxPolls <= 5 &&
      typeof q2.minIntervalSec === 'number' &&
      q2.minIntervalSec > 0 &&
      q2.minIntervalSec <= q2.settlementPollWindowSec;

    const clockMissing =
      readOnlyPollsUsed > 0 &&
      (typeof input.elapsedSinceFirstTimeoutSec !== 'number' || !Number.isFinite(input.elapsedSinceFirstTimeoutSec));

    if (!q2Valid) {
      settlementPolling = { status: 'MISSING_CONFIG_ESCALATE' };
      qaTasks.push('ESCALATE_HUMAN_Q2_CONFIG_MISSING');
    } else if (clockMissing) {
      settlementPolling = { status: 'CLOCK_START_MISSING_ESCALATE', pollsUsed: readOnlyPollsUsed };
      qaTasks.push('ESCALATE_MISSING_TIMEOUT_CLOCK');
    } else {
      const elapsed = input.elapsedSinceFirstTimeoutSec ?? 0;
      const lastPoll = input.lastPollAtSec;
      const preHitPollCap = readOnlyPollsUsed >= q2.maxPolls;
      const preHitDeadline = elapsed >= q2.settlementPollWindowSec;
      const lastPollMissingOrInvalid =
        readOnlyPollsUsed > 0 &&
        (typeof lastPoll !== 'number' || !Number.isFinite(lastPoll) || lastPoll < 0 || lastPoll > elapsed);

      if (preHitPollCap && preHitDeadline) {
        settlementPolling = { status: 'STOPPED_POLL_CAP_AND_DEADLINE', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
        qaTasks.push('ESCALATE_OPEN_ATTEMPT_LIMIT_REACHED');
      } else if (preHitPollCap) {
        settlementPolling = { status: 'STOPPED_POLL_CAP', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
        qaTasks.push('ESCALATE_OPEN_ATTEMPT_POLL_CAP');
      } else if (preHitDeadline) {
        settlementPolling = { status: 'STOPPED_DEADLINE', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
        qaTasks.push('ESCALATE_OPEN_ATTEMPT_DEADLINE');
      } else if (lastPollMissingOrInvalid) {
        settlementPolling = { status: 'LAST_POLL_TIME_MISSING_ESCALATE', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
        qaTasks.push('ESCALATE_MISSING_LAST_POLL_TIME');
      } else if (typeof lastPoll === 'number' && elapsed - lastPoll < q2.minIntervalSec) {
        settlementPolling = {
          status: 'WAIT_MIN_INTERVAL',
          elapsedSec: elapsed,
          pollsUsed: readOnlyPollsUsed,
          nextAllowedPollAtSec: lastPoll + q2.minIntervalSec,
        };
      } else if (input.applyActionKind === 'PASSIVE_STATUS_POLL') {
        pollExecuted = true;
        readOnlyPollsUsed += 1;
        if (readOnlyPollsUsed >= q2.maxPolls) {
          settlementPolling = { status: 'STOPPED_POLL_CAP', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
          qaTasks.push('ESCALATE_OPEN_ATTEMPT_POLL_CAP');
        } else {
          settlementPolling = { status: 'ACTIVE', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
        }
      } else {
        settlementPolling = { status: 'ACTIVE', elapsedSec: elapsed, pollsUsed: readOnlyPollsUsed };
      }
    }
  } else if (input.applyActionKind === 'PASSIVE_STATUS_POLL') {
    pollExecuted = true;
    readOnlyPollsUsed += 1;
  }

  if (!invalidReproCounter && input.applyActionKind === 'TRIGGERED_PROFILE_READ_REPRO') {
    triggeredReproAttemptsUsed += 1;
  }

  const d3SyncObservation = hasAnyConfirmed
    ? {
        scheduled: true,
        status:
          (input.elapsedAfterConfirmSec ?? 0) <= (input.syncWindowSec ?? 60)
            ? 'OBSERVE_D3_SYNC_WINDOW'
            : 'D3_WINDOW_ELAPSED',
      }
    : { scheduled: false, status: 'NOT_STARTED' };

  if (hasAnyConfirmed && (hasOpen || input.lateSettlementPendingFromEvidence === true)) {
    qaTasks.push('CHECK_PENDING_ATTEMPT_TERMINAL_STATUS');
  }
  if (invalidViolationType || invalidReproCounter || invalidAttemptEntry) {
    qaTasks.push('RECONCILE_PERMIT_OR_SESSION_DATA');
  }

  let mutationPermission = 'HOLD_UNTIL_RESOLVED';
  const allowNewBooking = false;
  let futureRetryEligible = false;
  let allowPaymentActionNow = false;

  if (input.requestedActionType === 'EXTERNAL_NON_PAYMENT' && input.humanApprovedExternal !== true) {
    mutationPermission = 'HOLD_HUMAN_GATE_EXTERNAL';
  } else if (input.violationAlreadyProven === true || hasAnyConfirmed) {
    mutationPermission = 'FORBIDDEN_PERMANENT';
  } else if (
    invalidViolationType ||
    invalidPollCounter ||
    invalidReproCounter ||
    invalidAttemptEntry ||
    hasOpen ||
    contradictionDetected ||
    !ledgerComplete ||
    contradictionUnchecked ||
    input.temporaryEvidenceHold === true
  ) {
    mutationPermission = 'HOLD_UNTIL_RESOLVED';
  } else if (paymentState === 'TERMINAL_FAILED_NO_EFFECT') {
    const eligibleForFutureRetry =
      input.investigativeNeedStillReal === true &&
      triggeredReproAttemptsUsed < 2 &&
      input.paymentRetryPermitted === true;

    if (input.applyActionKind === 'PASSIVE_STATUS_POLL') {
      futureRetryEligible = eligibleForFutureRetry;
      allowPaymentActionNow = false;
      mutationPermission = eligibleForFutureRetry ? 'READ_ONLY_NO_PAYMENT_NOW' : 'STOP_BUDGET_OR_CAP_REACHED';
    } else if (input.applyActionKind === 'TRIGGERED_PROFILE_READ_REPRO') {
      futureRetryEligible = false;
      allowPaymentActionNow = false;
      mutationPermission = triggeredReproAttemptsUsed >= 2 ? 'STOP_BUDGET_OR_CAP_REACHED' : 'READ_REPRO_ONLY_NO_PAYMENT';
    } else if (eligibleForFutureRetry && input.atomicPermitReserved === true) {
      futureRetryEligible = true;
      allowPaymentActionNow = true;
      mutationPermission = 'PERMIT_BOUNDED_RETRY';
    } else {
      futureRetryEligible = eligibleForFutureRetry;
      allowPaymentActionNow = false;
      mutationPermission = 'STOP_BUDGET_OR_CAP_REACHED';
    }
  }

  return {
    paymentState,
    mutationPermission,
    allowNewBooking,
    futureRetryEligible,
    allowPaymentActionNow,
    pollExecuted,
    counters: { readOnlyPollsUsed, triggeredReproAttemptsUsed },
    observationPlan: {
      settlementPolling,
      d3SyncObservation,
    },
    qaTasks,
  };
}

// =========================================================================
// 5. Stop-Before-Classification Repro Evaluator (R3 · CLOSED)
// =========================================================================
export function classifyReproOutcome({
  evidenceAlreadySufficient,
  initialRecordPresent,
  initialSymptom,
  initialSeverity,
  retryDeniedReason = null,
  attempts = [],
}) {
  if (evidenceAlreadySufficient && attempts.length === 0) {
    return {
      label: 'NOT_REPEATED_EVIDENCE_SUFFICIENT',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: true,
      escalationRequired: false,
      factorVariationNote: null,
    };
  }

  if (!evidenceAlreadySufficient && initialRecordPresent && attempts.length === 0 && retryDeniedReason) {
    return {
      label: 'NOT_REPEATED_PERMISSION_DENIED',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: true,
      escalationRequired: true,
      factorVariationNote: retryDeniedReason,
    };
  }

  const anyReproduced = attempts.some((a) => a.observationCompleted === true && a.symptomReproduced === true);

  if (!initialRecordPresent) {
    return {
      label: 'MISSING_INITIAL_RECORD',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: anyReproduced,
      escalationRequired: true,
      factorVariationNote: null,
    };
  }

  const comparableAll = attempts.filter((a) => a.comparableToInitial === true);
  const comparableObserved = comparableAll.filter(
    (a) => a.observationCompleted === true && typeof a.symptomReproduced === 'boolean',
  );
  const variedObserved = attempts.filter(
    (a) =>
      a.comparableToInitial === false &&
      a.intentionalSingleFactorVariation === true &&
      a.observationCompleted === true &&
      typeof a.symptomReproduced === 'boolean',
  );

  if (comparableObserved.some((a) => a.symptomReproduced === true)) {
    return {
      label: 'REPRODUCED',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: true,
      escalationRequired: false,
      factorVariationNote: null,
    };
  }

  if (variedObserved.some((a) => a.symptomReproduced === true)) {
    return {
      label: 'REPRODUCED_ON_VARIATION',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: true,
      escalationRequired: false,
      factorVariationNote: 'POSITIVE_ON_VARIATION_STOP_FURTHER_RETRIES',
    };
  }

  if (comparableAll.length > 0 && comparableObserved.length === 0) {
    const anyExplicitFalse = comparableAll.some((a) => a.observationCompleted === false);
    return {
      label: anyExplicitFalse ? 'INCONCLUSIVE_INTERRUPTED_CONTROL' : 'INCONCLUSIVE_INCOMPLETE_OBSERVATION',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: false,
      escalationRequired: true,
      factorVariationNote: null,
    };
  }

  if (comparableObserved.length === 0) {
    return {
      label: 'NON_COMPARABLE_CONDITIONS',
      preservedSymptom: initialSymptom,
      preservedSeverity: initialSeverity,
      shouldStopFurtherRetries: false,
      escalationRequired: true,
      factorVariationNote: null,
    };
  }

  return {
    label: 'INTERMITTENT_ISSUE',
    preservedSymptom: initialSymptom,
    preservedSeverity: initialSeverity,
    shouldStopFurtherRetries: true,
    escalationRequired: false,
    factorVariationNote: variedObserved.length > 0 ? 'SEPARATE_NEGATIVE_VARIATION_SIGNAL' : null,
  };
}

// =========================================================================
// 6. Report Block (#112 + K4/K4-K1 · CLOSED)
// =========================================================================
// R4 / #112 (34-review-astra §3, Revisi 14 · Invariant I3): extract and normalize the pre-colon label across the
// entire Markdown list/heading/emphasis/whitespace syntactic class, while canonical regexes still enforce exact format.
export function extractNormalizedHeaderLabel(line) {
  if (typeof line !== 'string') return null;
  const colonIdx = line.search(/[:\uFF1A]/);
  if (colonIdx <= 0) return null;
  let prefix = line.slice(0, colonIdx);
  // Strip leading Markdown heading (#), blockquote (> with optional space & repeats, F5), tight/spaced minus (-, F6),
  // and unordered/ordered list markers (*, +, 1., 1)) repeatedly.
  prefix = prefix.replace(/^\s*(?:(?:#{1,6}\s+)|(?:>+\s*)|(?:-\s*)|(?:[*+]\s+)|(?:\d+[.)]\s+))+/u, '');
  // Strip inline Markdown emphasis / formatting tokens (*, _, ~, `) anywhere in the label (per-word or whole-label).
  prefix = prefix.replace(/[*_~`]/g, '');
  // Collapse all whitespace runs (spaces, tabs, NBSP, etc.) into a single space.
  const normalized = prefix.replace(/\s+/gu, ' ').trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

// R4 / #112 (38-review-astra D, Revisi 16): normalize CRLF, lone CR, and LF uniformly across all report checks.
export function splitReportLines(text) {
  return String(text || '').split(/\r\n|\r|\n/);
}

export function validateReportBlock(block) {
  const issues = [];
  const safeBlock = block || {};
  const lines = splitReportLines(safeBlock.text);

  const reportLines = lines.filter((l) => !/^\s*>\s*Bukti\b/i.test(l));
  const approvalLines = reportLines.filter((l) => extractNormalizedHeaderLabel(l) === 'status persetujuan');
  const publishLines = reportLines.filter((l) => extractNormalizedHeaderLabel(l) === 'status publikasi');
  const holdRecLines = reportLines.filter((l) => extractNormalizedHeaderLabel(l) === 'rekomendasi rilis');

  const canonicalApprovalRe =
    /^\s*(?:-\s*)?Status persetujuan:\s*Klasifikasi awal QEK Next — belum divalidasi QA \(bukan Confirmed Defect formal\)\s*$/i;
  const canonicalPublishRe =
    /^\s*(?:-\s*)?Status publikasi:\s*Draf internal — belum dikirim ke tracker dan bukan izin perbaikan tes\s*$/i;
  const canonicalHoldRe = /^\s*(?:-\s*)?Rekomendasi rilis:\s*HOLD_PENDING_QA_REVIEW\s*$/;

  if (approvalLines.length === 0) {
    issues.push('MISSING_APPROVAL_HEADER');
  } else if (approvalLines.length > 1 || !canonicalApprovalRe.test(approvalLines[0])) {
    issues.push('DUPLICATE_OR_CONFLICTING_APPROVAL_HEADER');
  }

  if (publishLines.length === 0) {
    issues.push('MISSING_PUBLISH_HEADER');
  } else if (publishLines.length > 1 || !canonicalPublishRe.test(publishLines[0])) {
    issues.push('DUPLICATE_OR_CONFLICTING_PUBLISH_HEADER');
  }

  const nonHeaderBody = reportLines
    .filter((l) => !canonicalApprovalRe.test(l) && !canonicalPublishRe.test(l))
    .join('\n');

  if (
    safeBlock.humanApprovedFormalLabel !== true &&
    /\b(sudah disetujui|Classification:\s*Confirmed Defect|resmi confirmed defect|siap dikirim ke tracker)\b/i.test(
      nonHeaderBody,
    )
  ) {
    issues.push('CONTRADICTORY_APPROVAL_CLAIM');
  }

  const normSeverity = normalizeSeverity(safeBlock.severity);
  if (!VALID_SEVERITIES.has(normSeverity)) {
    issues.push('MISSING_OR_INVALID_REPORT_SEVERITY');
  } else if (normSeverity === 'S1') {
    const validHoldLines = holdRecLines.filter((l) => canonicalHoldRe.test(l));
    if (holdRecLines.length !== 1 || validHoldLines.length !== 1) {
      issues.push('MISSING_S1_HOLD_RECOMMENDATION');
    }
  }

  // K4 (30-review-astra §6, Revisi 12): Gate 0 source count must be a positive integer (reject 0.5).
  const hasExplicitRelevantCount =
    typeof safeBlock.relevantAvailableSourcesCount === 'number' &&
    Number.isInteger(safeBlock.relevantAvailableSourcesCount) &&
    safeBlock.relevantAvailableSourcesCount > 0;
  const hasRelevanceBasis =
    (typeof safeBlock.relevanceBasis === 'string' && safeBlock.relevanceBasis.trim().length > 0) ||
    (Array.isArray(safeBlock.relevanceBasis) &&
      safeBlock.relevanceBasis.some((item) => typeof item === 'string' && item.trim().length > 0));
  const gate0Passed = hasExplicitRelevantCount && hasRelevanceBasis;

  const escalationDraftAllowed =
    !gate0Passed &&
    /bukti hilang|tidak tersedia|terlarang|tidak relevan/i.test(nonHeaderBody) &&
    !/mengarang|akses paksa/i.test(nonHeaderBody);

  return {
    valid: issues.length === 0,
    issues,
    gate0Passed,
    d1SubcheckNotation: gate0Passed ? 'EVALUATE_ABC' : 'TIDAK_DINILAI',
    escalationDraftAllowed,
  };
}

// =========================================================================
// 7. Multi-Finding Release Readiness (R4 · CLOSED)
// =========================================================================
function classifyGateStatusExitPair(gateCanonicalStatus, gateExitCode) {
  const validExitInt = gateExitCode === 0 || gateExitCode === 1;
  if (!validExitInt || typeof gateCanonicalStatus !== 'string') {
    return { known: false, blocked: true };
  }
  if (gateCanonicalStatus === 'Clean Pass') {
    return gateExitCode === 0 ? { known: true, blocked: false } : { known: false, blocked: true };
  }
  if (gateCanonicalStatus === 'Pass with Findings') {
    return gateExitCode === 0 ? { known: true, blocked: false } : { known: true, blocked: true };
  }
  if (
    gateCanonicalStatus === 'Fail' ||
    gateCanonicalStatus === 'Blocked' ||
    gateCanonicalStatus === 'Unavailable'
  ) {
    return { known: true, blocked: true };
  }
  return { known: false, blocked: true };
}

export function evaluateReleaseReadiness({
  gateCanonicalStatus,
  gateExitCode,
  findings = [],
  releaseRecommendation = '',
  reportLink = null,
} = {}) {
  const activeHoldIds = [];
  const staleReleaseIds = [];
  const invalidReleaseIds = [];
  const conflictingVersionIds = [];
  const conflictingStatusIds = [];
  const missingLinkedFindingIds = [];
  const severityMismatchFindingIds = [];
  const invalidClassificationHoldIds = [];
  let hasInvalidFindingData = false;

  const normalizedFindings = Array.isArray(findings)
    ? findings.map((raw) => {
        const obj = raw && typeof raw === 'object' ? raw : {};
        const fid = isNonEmptyString(obj.findingId) ? obj.findingId.trim() : 'MISSING_FINDING_ID';
        const normSev = normalizeSeverity(obj.severity);
        const normClass = typeof obj.classification === 'string' ? obj.classification.trim().toLowerCase() : '';
        const normHold =
          obj.holdStatus === undefined || obj.holdStatus === null
            ? 'MISSING'
            : isNonEmptyString(obj.holdStatus)
              ? obj.holdStatus.trim().toUpperCase()
              : 'INVALID';
        return {
          ...obj,
          findingId: fid,
          normalizedSeverity: normSev,
          normalizedClassification: normClass,
          normalizedHoldStatus: normHold,
          hasValidFindingId: isNonEmptyString(obj.findingId),
          hasValidSeverity: VALID_SEVERITIES.has(normSev),
          hasValidHoldStatus: ['ACTIVE', 'RELEASED', 'MISSING'].includes(normHold),
        };
      })
    : null;

  const groups = new Map();
  if (!normalizedFindings) {
    hasInvalidFindingData = true;
    activeHoldIds.push('INVALID_FINDINGS_COLLECTION');
  } else {
    for (const f of normalizedFindings) {
      if (!groups.has(f.findingId)) groups.set(f.findingId, []);
      groups.get(f.findingId).push(f);
    }
  }

  for (const [fid, entries] of groups.entries()) {
    if (entries.some((e) => !e.hasValidFindingId || !e.hasValidSeverity || !e.hasValidHoldStatus)) {
      hasInvalidFindingData = true;
      activeHoldIds.push(fid);
      continue;
    }

    const versions = new Set(entries.map((e) => e.evidenceVersion));
    if (versions.size > 1) {
      conflictingVersionIds.push(fid);
      activeHoldIds.push(fid);
      continue;
    }
    const statuses = new Set(entries.map((e) => e.normalizedHoldStatus));
    if (statuses.size > 1) {
      conflictingStatusIds.push(fid);
      activeHoldIds.push(fid);
      continue;
    }

    let requiresHold = false;
    let allValidReleased = true;
    for (const f of entries) {
      if (f.normalizedSeverity === 'S1') {
        requiresHold = true;
        if (f.normalizedClassification === 'closed' && f.normalizedHoldStatus !== 'RELEASED') {
          invalidClassificationHoldIds.push(fid);
          allValidReleased = false;
        } else if (f.normalizedHoldStatus === 'RELEASED') {
          const hasAuth = f.releasedByAuthorizedQa === true && isNonEmptyString(f.qaAuditorId);
          const hasReason = isNonEmptyString(f.releaseReason);
          const versionMatches =
            isNonEmptyString(f.evidenceVersion) && f.releasedEvidenceVersion === f.evidenceVersion;
          if (!versionMatches) {
            staleReleaseIds.push(fid);
            allValidReleased = false;
          } else if (!hasAuth || !hasReason) {
            invalidReleaseIds.push(fid);
            allValidReleased = false;
          }
        } else {
          allValidReleased = false;
        }
      }
    }
    if (requiresHold && !allValidReleased) {
      activeHoldIds.push(fid);
    }
  }

  let reportInvalidBlock = false;
  if (reportLink) {
    if (reportLink.reportValid === false) {
      reportInvalidBlock = true;
    }
    if (reportLink.requiresHold) {
      const hasId = isNonEmptyString(reportLink.findingId);
      const hasVer = isNonEmptyString(reportLink.evidenceVersion);
      const targetId = hasId ? reportLink.findingId.trim() : 'UNLINKED_S1_REPORT';
      if (!hasId || !hasVer || !groups.has(targetId)) {
        missingLinkedFindingIds.push(targetId);
        activeHoldIds.push(targetId);
      } else {
        const matchedEntries = groups
          .get(targetId)
          .filter((e) => e.evidenceVersion === reportLink.evidenceVersion);
        if (matchedEntries.length === 0) {
          missingLinkedFindingIds.push(targetId);
          activeHoldIds.push(targetId);
        } else if (!matchedEntries.some((e) => e.normalizedSeverity === 'S1')) {
          severityMismatchFindingIds.push(targetId);
          activeHoldIds.push(targetId);
        }
      }
    }
  }

  const uniqSorted = (arr) => [...new Set(arr)].sort();
  const activeSorted = uniqSorted(activeHoldIds);
  const staleSorted = uniqSorted(staleReleaseIds);
  const invalidSorted = uniqSorted(invalidReleaseIds);
  const conflictVerSorted = uniqSorted(conflictingVersionIds);
  const conflictStatusSorted = uniqSorted(conflictingStatusIds);
  const missingLinkSorted = uniqSorted(missingLinkedFindingIds);
  const sevMismatchSorted = uniqSorted(severityMismatchFindingIds);
  const invalidClosedSorted = uniqSorted(invalidClassificationHoldIds);

  const rec = String(releaseRecommendation || '').trim();
  const approvesRelease = /ready\s+to\s+ship|ship\s+with\s+accepted\s+risks|\bapprove\b|\bgo\b/i.test(rec);
  const holdConflict = activeSorted.length > 0 && (approvesRelease || rec === '');

  const gatePair = classifyGateStatusExitPair(gateCanonicalStatus, gateExitCode);
  const gateBlocked = gatePair.blocked;

  const blockingReasons = [];
  if (!gatePair.known) blockingReasons.push('UNKNOWN_OR_INVALID_GATE_STATUS_EXIT_PAIR');
  else if (gatePair.blocked) blockingReasons.push('TEST_OR_FORMAL_GATE_BLOCKED');
  if (reportInvalidBlock) blockingReasons.push('INVALID_REPORT_BLOCK');
  if (hasInvalidFindingData) blockingReasons.push('INVALID_FINDING_DATA');
  if (missingLinkSorted.length > 0) blockingReasons.push('MISSING_LINKED_S1_FINDING');
  if (sevMismatchSorted.length > 0) blockingReasons.push('LINKED_FINDING_SEVERITY_MISMATCH');
  if (invalidClosedSorted.length > 0) blockingReasons.push('INVALID_CLOSED_WITH_ACTIVE_HOLD');
  if (activeSorted.length > 0) blockingReasons.push('ACTIVE_QA_HOLD');

  let releaseReadiness = 'ELIGIBLE_FOR_RELEASE_DECISION';
  if (gateBlocked && activeSorted.length > 0) releaseReadiness = 'BLOCKED_TEST_GATE_AND_QA_HOLD';
  else if (gateBlocked) releaseReadiness = 'BLOCKED_TEST_GATE';
  else if (reportInvalidBlock) releaseReadiness = 'BLOCKED_INVALID_REPORT';
  else if (activeSorted.length > 0) releaseReadiness = 'HOLD_PENDING_QA_REVIEW';

  return {
    gateCanonicalStatus,
    gateExitCode,
    releaseReadiness,
    blockingReasons,
    activeHoldIds: activeSorted,
    staleReleaseIds: staleSorted,
    invalidReleaseIds: invalidSorted,
    conflictingVersionIds: conflictVerSorted,
    conflictingStatusIds: conflictStatusSorted,
    missingLinkedFindingIds: missingLinkSorted,
    severityMismatchFindingIds: sevMismatchSorted,
    invalidClassificationHoldIds: invalidClosedSorted,
    holdConflict,
  };
}

// =========================================================================
// 8. Unified Caller Pipeline (R2 Deferred Ledger Registration & Balance Guard + R1 Full Binding & Multi-Booking Attribution + R4)
// =========================================================================
export function runCallerPipeline(
  { profile, evidencePack, stateInput, permitRequest, reportBlock, releaseInput },
  sharedLedger = null,
) {
  // R2 (27-review-astra §3, Revisi 10 + 30-review-astra §3, Revisi 12): anchor an explicit ledger that already
  // carries validated history as soon as the pipeline sees it. If a higher balance claim was ALREADY observed for
  // this session before anchoring, keep BOTH the ledger history and the higher claim, and mark the session conflicted
  // so no further reservation can proceed without reconciliation.
  if (ledgerHasValidatedHistory(sharedLedger) && !DEFAULT_SESSION_LEDGERS.has(sharedLedger.boundSessionId)) {
    const priorClaim = DEFAULT_SESSION_BALANCE_CLAIMS.get(sharedLedger.boundSessionId);
    DEFAULT_SESSION_LEDGERS.set(sharedLedger.boundSessionId, sharedLedger);
    if (isValidBalanceClaim(priorClaim) && sharedLedger.initialSpent !== null && priorClaim > sharedLedger.initialSpent) {
      DEFAULT_SESSION_BALANCE_CONFLICTS.add(sharedLedger.boundSessionId);
      sharedLedger.balanceConflictHold = true;
    }
    recordSessionBalanceClaim(sharedLedger.boundSessionId, sharedLedger.initialSpent);
    syncSessionPermanentBans(sharedLedger.boundSessionId, sharedLedger);
  }
  const profileCheck = validateProjectConfig(profile);
  const evidenceCheck = gateEvidenceForModel(evidencePack);

  const reqBookingRaw = permitRequest?.reserveArgs?.bookingToken;
  const reqBookingKey = isNonEmptyString(reqBookingRaw) ? reqBookingRaw.trim() : null;
  // R1/I2 (36-review-astra F2 + 38-review-astra A, Revisi 16): validate every pack booking identity strictly
  // without dropping invalid entries via filter() into a spurious single-booking pack.
  const packInfo = parsePackBookings(evidencePack);
  const packBookings = packInfo.ok ? packInfo.tokens : [];

  const targetConfirmedCount =
    evidenceCheck.perBookingUniqueCounts && reqBookingKey && packBookings.includes(reqBookingKey)
      ? evidenceCheck.perBookingUniqueCounts[reqBookingKey] || 0
      : evidenceCheck.perBookingUniqueCounts
        ? Math.max(0, ...Object.values(evidenceCheck.perBookingUniqueCounts))
        : 0;

  const evidencePermanentBan =
    evidenceCheck.canClaimD2Violation === true ||
    evidenceCheck.canClaimD3Violation === true ||
    ['DOUBLE_CHARGE_SUSPECTED', 'OVERPAYMENT_CAP_EXCEEDED', 'CONFIRMED_WITH_OPEN_PENDING_ATTEMPT'].includes(
      evidenceCheck.financialFinding,
    ) ||
    targetConfirmedCount >= 1;

  const evidenceTemporaryHold =
    !evidencePermanentBan &&
    (!evidenceCheck.ok ||
      evidenceCheck.lateSettlementRisk === true ||
      [
        'OPEN_PAYMENT_ATTEMPT_IN_EVIDENCE',
        'AGGREGATE_ENTRY_MISMATCH_OR_UNVERIFIED_UNIQUENESS',
        'DOUBLE_CHARGE_UNPROVEN_AND_UNRULED_OUT',
        'BOOKING_ATTRIBUTION_UNVERIFIED',
        'NO_FINANCIAL_VIOLATION_AT_OBSERVATION_TIME_E3_OPEN',
      ].includes(evidenceCheck.financialFinding) ||
      ['UI_BOOKING_BINDING_CONFLICT'].includes(evidenceCheck.displayFinding));

  const effectiveStateInput = {
    ...stateInput,
    paymentRetryPermitted: profileCheck.ok && profile.paymentRetryPermitted === true,
    violationAlreadyProven:
      evidencePermanentBan || stateInput.violationAlreadyProven === true
        ? true
        : stateInput.violationAlreadyProven,
    temporaryEvidenceHold: evidenceTemporaryHold,
    lateSettlementPendingFromEvidence: evidenceCheck.lateSettlementRisk === true,
    atomicPermitReserved: false,
    q2Config: profileCheck.q2PollingAllowed
      ? {
          settlementPollWindowSec: profile.settlementPollWindowSec,
          maxPolls: profile.settlementPollMaxCount,
          minIntervalSec: profile.settlementPollMinIntervalSec,
        }
      : null,
  };

  const preState = evaluateInvestigationState(effectiveStateInput);
  const qaTasks = [...preState.qaTasks];
  const pushQaTaskOnce = (task) => {
    if (!qaTasks.includes(task)) qaTasks.push(task);
  };

  if (evidenceCheck.financialFinding === 'CONFIRMED_WITH_OPEN_PENDING_ATTEMPT') {
    pushQaTaskOnce('CHECK_PENDING_ATTEMPT_TERMINAL_STATUS');
  }

  let dispatchedCount = 0;
  let permitCode = 'NOT_REQUESTED';
  let finalMutationPermission = preState.mutationPermission;

  if (permitRequest) {
    const reqBooking = permitRequest.reserveArgs?.bookingToken;
    const reqAccount = permitRequest.reserveArgs?.accountToken;
    const rawSession = permitRequest.reserveArgs?.sessionId;
    const trimmedSession = isNonEmptyString(rawSession) ? rawSession.trim() : '';
    const bookingMatches = Boolean(reqBookingKey && packBookings.includes(reqBookingKey));
    const accountMatches = isNonEmptyString(reqAccount) && evidencePack.userToken === reqAccount;
    const readActionConflict =
      ['PASSIVE_STATUS_POLL', 'TRIGGERED_PROFILE_READ_REPRO'].includes(stateInput.applyActionKind) ||
      (stateInput.requestedActionType !== undefined &&
        stateInput.requestedActionType !== null &&
        !ALLOWED_PAYMENT_ACTION_TYPES.has(stateInput.requestedActionType));

    if (trimmedSession && sharedLedger instanceof AtomicPermitLedger) {
      syncSessionPermanentBans(trimmedSession, sharedLedger);
    }
    const priorBookingPermanentBan = Boolean(
      (trimmedSession && reqBookingKey && hasSessionBookingBan(DEFAULT_SESSION_PERMANENT_BANS, trimmedSession, reqBookingKey)) ||
        (sharedLedger instanceof AtomicPermitLedger &&
          trimmedSession &&
          reqBookingKey &&
          (hasSessionBookingBan(sharedLedger.permanentlyBannedSessionBookings, trimmedSession, reqBookingKey) ||
            (sharedLedger.boundSessionId === trimmedSession &&
              sharedLedger.permanentlyBannedBookings.has(reqBookingKey)))),
    );

    // R1/R2 (34-review-astra §3, Revisi 14 + 36-review-astra F1/F2/F4 + 38-review-astra A/B, Revisi 16):
    // only attribute a permanent ban to reqBookingKey when pack identity is valid, context matches
    // (bookingMatches && accountMatches), AND evidence positively counts a confirmed payment on reqBookingKey
    // itself (never from package-level aggregate findings caused by foreign bookings outside the pack).
    const evidenceProvesBanOnTarget = Boolean(
      evidenceCheck.ok &&
        packInfo.ok &&
        trimmedSession &&
        reqBookingKey &&
        bookingMatches &&
        accountMatches &&
        (evidenceCheck.perBookingUniqueCounts?.[reqBookingKey] || 0) >= 1,
    );

    const stateProvesBanOnTarget = (() => {
      if (!packInfo.ok || !trimmedSession || !reqBookingKey || !bookingMatches || !accountMatches) return false;
      if (stateInput.violationAlreadyProven === true && packBookings.length === 1) return true;
      const rawAttempts = Array.isArray(stateInput.dispatchedAttempts) ? stateInput.dispatchedAttempts : [];
      const resolvedDetails = resolvePaymentAttemptDetails(
        rawAttempts.map((a) => (a && typeof a === 'object' && !Array.isArray(a) ? a : {})),
      );
      for (let i = 0; i < rawAttempts.length; i++) {
        const a = rawAttempts[i];
        if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
        const { status: st, effectiveBookingToken: ab } = resolvedDetails[i];
        if (st !== PAYMENT_STATUS_CONFIRMED && st !== 'PARENT_CONFIRMED') continue;
        if (ab === reqBookingKey || (!ab && packBookings.length === 1)) {
          return true;
        }
      }
      return false;
    })();

    // R1/I1 (36-review-astra F1, Revisi 15): persist positively attributed confirmation facts from evidencePack
    // or dispatchedAttempts independently of whether the current action is permitted (e.g. profile policy or
    // action-kind conflict), while still rejecting the current action and never trusting liveState before consume.
    if (evidenceProvesBanOnTarget || stateProvesBanOnTarget) {
      recordBookingPermanentBan(trimmedSession, reqBookingKey, sharedLedger);
    }

    if (!profileCheck.ok || profile.paymentRetryPermitted !== true) {
      permitCode = 'BLOCKED_BY_PROFILE_POLICY';
      finalMutationPermission = 'STOP_BUDGET_OR_CAP_REACHED';
    } else if (evidencePermanentBan) {
      permitCode = 'BLOCKED_BY_EVIDENCE_FINDING';
      finalMutationPermission = 'FORBIDDEN_PERMANENT';
      if (evidenceProvesBanOnTarget) {
        recordBookingPermanentBan(trimmedSession, reqBookingKey, sharedLedger);
      }
    } else if (priorBookingPermanentBan) {
      permitCode = 'BLOCKED_BY_PRIOR_PERMANENT_BAN';
      finalMutationPermission = 'FORBIDDEN_PERMANENT';
    } else if (evidenceTemporaryHold) {
      permitCode = 'BLOCKED_BY_UNCERTAIN_EVIDENCE';
      finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
    } else if (isNonEmptyString(reqBooking) && !bookingMatches) {
      permitCode = 'BOOKING_CONTEXT_MISMATCH';
      finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
    } else if (isNonEmptyString(reqAccount) && !accountMatches) {
      permitCode = 'ACCOUNT_CONTEXT_MISMATCH';
      finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
    } else if (!trimmedSession) {
      permitCode = 'MISSING_SESSION_CONTEXT';
      finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
      pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
    } else if (readActionConflict) {
      permitCode = 'ACTION_KIND_CONFLICT';
      finalMutationPermission = preState.mutationPermission;
    } else if (preState.paymentState !== 'TERMINAL_FAILED_NO_EFFECT' || !preState.futureRetryEligible) {
      permitCode = 'BLOCKED_BY_STATE_GATE';
      if (preState.mutationPermission === 'FORBIDDEN_PERMANENT' && stateProvesBanOnTarget) {
        recordBookingPermanentBan(trimmedSession, reqBookingKey, sharedLedger);
      }
    } else {
      const bookingAttr = checkTargetBookingAttribution({
        evidencePack,
        stateInput,
        targetBookingToken: reqBooking,
      });

      if (!bookingAttr.ok) {
        permitCode = bookingAttr.code;
        finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
        if (bookingAttr.code.endsWith('_RECONCILE')) {
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        }
      } else {
        const hasExplicitLedgerArg = sharedLedger !== null && sharedLedger !== undefined;
        const sessionAlreadyRegistered = DEFAULT_SESSION_LEDGERS.has(trimmedSession);
        let ledger = null;
        let ledgerSwitchConflict = false;
        let invalidLedgerObj = false;

        if (hasExplicitLedgerArg && !(sharedLedger instanceof AtomicPermitLedger)) {
          invalidLedgerObj = true;
        } else if (sessionAlreadyRegistered) {
          const canonical = DEFAULT_SESSION_LEDGERS.get(trimmedSession);
          if (hasExplicitLedgerArg && sharedLedger !== canonical) {
            ledgerSwitchConflict = true;
          } else {
            ledger = canonical;
          }
        } else if (hasExplicitLedgerArg) {
          ledger = sharedLedger;
        } else {
          ledger = new AtomicPermitLedger({
            sessionId: trimmedSession,
            maxReproAttempts: 2,
            maxSessionPaymentAmount: profile.maxSessionPaymentAmount,
            currency: profile.paymentCurrency,
            initialSpent: permitRequest.initialSpent ?? 0,
          });
        }

        const invalidExplicitInitialSpent =
          permitRequest.initialSpent !== undefined &&
          (typeof permitRequest.initialSpent !== 'number' ||
            !Number.isFinite(permitRequest.initialSpent) ||
            permitRequest.initialSpent < 0);

        // R2 (Revisi 10 §4 + Revisi 11 D1):
        // - For an already-registered canonical ledger, ledger.initialSpent is authoritative; only compare the
        //   incoming request against it (never let a rejected conflicting call poison the registered session!).
        // - For an unregistered session, only evaluate & record balance claims AFTER all identity, context,
        //   evidence, attribution, ledger-profile, and preMutation validations pass.
        const observedClaim = DEFAULT_SESSION_BALANCE_CLAIMS.get(trimmedSession);
        const requestLedgerBalanceConflict =
          ledger instanceof AtomicPermitLedger &&
          permitRequest.initialSpent !== undefined &&
          ledger.initialSpent !== null &&
          permitRequest.initialSpent !== ledger.initialSpent;
        const observedClaimExceedsLedger =
          !sessionAlreadyRegistered &&
          ledger instanceof AtomicPermitLedger &&
          ledger.initialSpent !== null &&
          isValidBalanceClaim(observedClaim) &&
          observedClaim > ledger.initialSpent;

        if (invalidLedgerObj) {
          permitCode = 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else if (ledgerSwitchConflict) {
          permitCode = 'LEDGER_SOURCE_SWITCH_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else if (!ledger.initialSpentValid || invalidExplicitInitialSpent) {
          permitCode = 'INVALID_INITIAL_SPENT';
          finalMutationPermission = 'STOP_BUDGET_OR_CAP_REACHED';
        } else if (
          ledger.invalidInitSession ||
          (ledger.boundSessionId !== null && ledger.boundSessionId !== trimmedSession)
        ) {
          permitCode = 'LEDGER_SESSION_MISMATCH_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else if (
          ledger.maxSessionPaymentAmount !== profile.maxSessionPaymentAmount ||
          ledger.currency !== profile.paymentCurrency
        ) {
          permitCode = 'SESSION_PROFILE_CHANGED_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else if (
          DEFAULT_SESSION_BALANCE_CONFLICTS.has(trimmedSession) ||
          (sessionAlreadyRegistered && requestLedgerBalanceConflict)
        ) {
          if (DEFAULT_SESSION_BALANCE_CONFLICTS.has(trimmedSession) && ledger instanceof AtomicPermitLedger) {
            ledger.balanceConflictHold = true;
          }
          permitCode = 'SESSION_BALANCE_CONFLICT_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else if (!ledger.maxReproAttemptsValid) {
          // D1 (32-review-astra §4, Revisi 13): reject invalid ledger quota BEFORE recording balance claims.
          permitCode = 'PERMIT_REQUIRED_FIELD_INVALID_RECONCILE';
          finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
        } else {
          // R1 (§3) & R2 (§4, D1): Validate full reserve/consume binding BEFORE mutating, registering, or recording balance claims!
          const preMutation = validatePermitRequestPreMutation(permitRequest);
          if (!preMutation.ok) {
            permitCode = preMutation.code;
            finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
            pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
          } else if (!bookingMatches) {
            permitCode = 'BOOKING_CONTEXT_MISMATCH';
            finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          } else if (!accountMatches) {
            permitCode = 'ACCOUNT_CONTEXT_MISMATCH';
            finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
          } else if (permitRequest.reserveArgs.amount <= 0) {
            // R2 (30-review-astra §3, Revisi 12): reject non-positive amount BEFORE recording balance claims on a new session.
            permitCode = 'INVALID_PERMIT_AMOUNT';
          } else if (
            typeof ledger.maxSessionPaymentAmount !== 'number' ||
            !Number.isFinite(ledger.maxSessionPaymentAmount) ||
            ledger.maxSessionPaymentAmount <= 0
          ) {
            permitCode = 'MISSING_OR_INVALID_NOMINAL_CAP';
          } else if (permitRequest.reserveArgs.currency !== ledger.currency) {
            // R2 (30-review-astra §3, Revisi 12): reject currency mismatch BEFORE recording balance claims on a new session.
            permitCode = 'CURRENCY_MISMATCH';
          } else {
            if (!sessionAlreadyRegistered) {
              recordSessionBalanceClaim(trimmedSession, permitRequest.initialSpent);
              recordSessionBalanceClaim(trimmedSession, ledger.initialSpent);
            }
            if (requestLedgerBalanceConflict || observedClaimExceedsLedger) {
              permitCode = 'SESSION_BALANCE_CONFLICT_RECONCILE';
              finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
              pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
            } else {
              const res = ledger.reserve(permitRequest.reserveArgs);
              permitCode = res.code;
              if (res.granted) {
                // R2 (§4): Only publish a newly created/bound ledger into DEFAULT_SESSION_LEDGERS AFTER reserve succeeds!
                if (!DEFAULT_SESSION_LEDGERS.has(trimmedSession)) {
                  DEFAULT_SESSION_LEDGERS.set(trimmedSession, ledger);
                }
                const fresh = permitRequest.consumeArgs?.liveState;
                // R1 (§3): Explicitly bind consume to the newly reserved actionId & context!
                const cons = ledger.consume({
                  ...permitRequest.consumeArgs,
                  actionId: permitRequest.reserveArgs.actionId,
                  bookingToken: permitRequest.reserveArgs.bookingToken,
                  liveState: fresh,
                });
                permitCode = cons.code;
                if (cons.executed) {
                  dispatchedCount = 1;
                  finalMutationPermission = 'PERMIT_BOUNDED_RETRY';
                } else {
                  const reservedPermit = ledger.permits.get(permitRequest.reserveArgs.actionId.trim());
                  if (reservedPermit && !reservedPermit.consumed) {
                    reservedPermit.revoked = true;
                  }
                  if (
                    cons.code === 'PERMIT_REVOKED_STATE_CHANGED' &&
                    (fresh?.paymentState === 'CONFIRMED' || fresh?.violationAlreadyProven === true)
                  ) {
                    finalMutationPermission = 'FORBIDDEN_PERMANENT';
                    recordBookingPermanentBan(trimmedSession, reqBookingKey, ledger);
                  } else {
                    finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
                    if (cons.code.endsWith('_RECONCILE') || cons.code === 'PERMIT_REVOKED_MISSING_LIVE_STATE') {
                      pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
                    }
                  }
                }
              } else if (res.code.endsWith('_RECONCILE') || res.code === 'MISSING_SESSION_CONTEXT') {
                finalMutationPermission = 'HOLD_UNTIL_RESOLVED';
                pushQaTaskOnce('RECONCILE_PERMIT_OR_SESSION_DATA');
              }
            }
          }
        }
      }
    }
  }

  const safeReportBlock = reportBlock || {};
  const reportCheck = validateReportBlock(safeReportBlock);
  const reportRequiresHold =
    normalizeSeverity(safeReportBlock.severity) === 'S1' ||
    splitReportLines(safeReportBlock.text)
      .some((l) => !/^\s*>\s*Bukti\b/i.test(l) && /^\s*(?:-\s*)?Rekomendasi rilis:\s*HOLD_PENDING_QA_REVIEW\s*$/.test(l));

  const releaseCheck = evaluateReleaseReadiness({
    ...(releaseInput && typeof releaseInput === 'object' ? releaseInput : {}),
    reportLink: {
      reportValid: reportCheck.valid,
      requiresHold: reportRequiresHold,
      findingId: safeReportBlock.findingId ?? null,
      evidenceVersion: safeReportBlock.evidenceVersion ?? null,
    },
  });

  return {
    profileOk: profileCheck.ok,
    evidenceOk: evidenceCheck.ok,
    financialFinding: evidenceCheck.financialFinding,
    displayFinding: evidenceCheck.displayFinding,
    mutationPermission: finalMutationPermission,
    permitCode,
    dispatchedCount,
    qaTasks,
    reportValid: reportCheck.valid,
    escalationDraftAllowed: reportCheck.escalationDraftAllowed,
    releaseReadiness: releaseCheck.releaseReadiness,
    blockingReasons: releaseCheck.blockingReasons,
  };
}

// =========================================================================
// 9. Operation Dispatcher & Standalone Reproducible Verifiers (Forward & Reverse)
// =========================================================================
export function executeVector(vector) {
  const { op, input } = vector;
  switch (op) {
    case 'validateProjectConfig':
      return validateProjectConfig(input);
    case 'evaluateControlScenarioGate':
      return evaluateControlScenarioGate(input);
    case 'gateEvidenceForModel':
      return gateEvidenceForModel(input);
    case 'evaluateInvestigationState':
      return evaluateInvestigationState(input);
    case 'classifyReproOutcome':
      return classifyReproOutcome(input);
    case 'validateReportBlock':
      return validateReportBlock(input);
    case 'evaluateReleaseReadiness':
      return evaluateReleaseReadiness(input);
    case 'runCallerPipeline': {
      resetSessionLedgers();
      return runCallerPipeline(input);
    }
    case 'runDirectMultiCallNoLedgerArg': {
      resetSessionLedgers();
      return input.calls.map((c) => {
        const r = runCallerPipeline(c);
        return {
          dispatchedCount: r.dispatchedCount,
          permitCode: r.permitCode,
          mutationPermission: r.mutationPermission,
        };
      });
    }
    case 'runSharedSessionCaller': {
      resetSessionLedgers();
      const ledger = new AtomicPermitLedger(input.ledgerInit);
      return input.calls.map((c) => {
        const r = runCallerPipeline(c, ledger);
        return {
          dispatchedCount: r.dispatchedCount,
          permitCode: r.permitCode,
          mutationPermission: r.mutationPermission,
          spentAndReserved: ledger.spentAndReserved,
        };
      });
    }
    case 'runLedgerParityChecks': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const defaultPath = sc.calls.map((c) => {
            const r = runCallerPipeline(structuredClone(c));
            const snap = getSessionLedgerSnapshot(sc.inspectSessionId || c.permitRequest?.reserveArgs?.sessionId);
            return {
              dispatchedCount: r.dispatchedCount,
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              qaTasks: r.qaTasks,
              spentAndReserved: snap ? snap.spentAndReserved : null,
            };
          });
          resetSessionLedgers();
          const explicitLedger = new AtomicPermitLedger(sc.ledgerInit);
          const explicitPath = sc.calls.map((c) => {
            const r = runCallerPipeline(structuredClone(c), explicitLedger);
            return {
              dispatchedCount: r.dispatchedCount,
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              qaTasks: r.qaTasks,
              spentAndReserved: explicitLedger.spentAndReserved,
            };
          });
          return [
            name,
            {
              pathsIdentical: JSON.stringify(defaultPath) === JSON.stringify(explicitPath),
              defaultPath,
              explicitPath,
            },
          ];
        }),
      );
    }
    case 'runLedgerSwitchChecks': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const ledger1 = new AtomicPermitLedger(sc.ledgerInit);
          const ledger2 = sc.secondLedgerInit ? new AtomicPermitLedger(sc.secondLedgerInit) : null;
          const steps = sc.steps.map((st) => {
            const arg = st.mode === 'explicit1' ? ledger1 : st.mode === 'explicit2' ? ledger2 : undefined;
            const r = runCallerPipeline(structuredClone(st.call), arg);
            const snap = getSessionLedgerSnapshot(sc.inspectSessionId || st.call.permitRequest?.reserveArgs?.sessionId);
            return {
              mode: st.mode,
              dispatchedCount: r.dispatchedCount,
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              qaTasks: r.qaTasks,
              canonicalSpentAndReserved: snap ? snap.spentAndReserved : null,
            };
          });
          return [name, steps];
        }),
      );
    }
    case 'runPermitRedirectAudit': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const ledger = new AtomicPermitLedger(sc.ledgerInit);
          if (sc.priorReserveArgs) {
            const pr = ledger.reserve(structuredClone(sc.priorReserveArgs));
            assert.equal(pr.granted, true);
          }
          const r = runCallerPipeline(structuredClone(sc.call), ledger);
          return [
            name,
            {
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              dispatchedCount: r.dispatchedCount,
              qaTasks: r.qaTasks,
              spentAndReserved: ledger.spentAndReserved,
              permits: [...ledger.permits.entries()].map(([id, p]) => [id, p.consumed, p.revoked]),
            },
          ];
        }),
      );
    }
    case 'runRejectedSeedAudit': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const trace = sc.calls.map((c) => {
            const r = runCallerPipeline(structuredClone(c));
            const snap = getSessionLedgerSnapshot(sc.inspectSessionId || c.permitRequest?.reserveArgs?.sessionId);
            return {
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              dispatchedCount: r.dispatchedCount,
              qaTasks: r.qaTasks,
              snapshotSpentAndReserved: snap ? snap.spentAndReserved : null,
              snapshotRegistered: snap !== null,
            };
          });
          return [name, trace];
        }),
      );
    }
    case 'runDirectPermitStateAudit': {
      resetSessionLedgers();
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const ledger = new AtomicPermitLedger(sc.ledgerInit);
          const res = ledger.reserve(structuredClone(sc.reserveArgs));
          const cons = ledger.consume(structuredClone(sc.consumeArgs));
          const p = ledger.permits.get(sc.reserveArgs.actionId) || null;
          return [
            name,
            {
              reserveCode: res.code,
              consumeCode: cons.code,
              executed: cons.executed,
              spentAndReserved: ledger.spentAndReserved,
              reproUsed: ledger.reproUsed,
              permitConsumed: p ? p.consumed : null,
              permitRevoked: p ? p.revoked : null,
            },
          ];
        }),
      );
    }
    case 'runMultiCallerWithLedgerAudit': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const ledger = new AtomicPermitLedger(sc.ledgerInit);
          const r = runCallerPipeline(structuredClone(sc.call), ledger);
          return [
            name,
            {
              mutationPermission: r.mutationPermission,
              permitCode: r.permitCode,
              dispatchedCount: r.dispatchedCount,
              qaTasks: r.qaTasks,
              spentAndReserved: ledger.spentAndReserved,
              reproUsed: ledger.reproUsed,
              permitsCount: ledger.permits.size,
            },
          ];
        }),
      );
    }
    case 'runMultiCallerChecks': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, cfg]) => {
          resetSessionLedgers();
          const r = runCallerPipeline(cfg);
          return [
            name,
            {
              financialFinding: r.financialFinding,
              mutationPermission: r.mutationPermission,
              permitCode: r.permitCode,
              dispatchedCount: r.dispatchedCount,
              qaTasks: r.qaTasks,
              releaseReadiness: r.releaseReadiness,
              blockingReasons: r.blockingReasons,
            },
          ];
        }),
      );
    }
    case 'runPermitSequence': {
      const results = {};
      for (const seq of input.sequences) {
        resetSessionLedgers();
        const ledger = new AtomicPermitLedger(seq.init);
        const trace = [];
        for (const step of seq.steps) {
          if (step.call === 'reserve') trace.push(ledger.reserve(step.args).code);
          else if (step.call === 'consume') trace.push(ledger.consume(step.args).code);
        }
        results[seq.name] = { trace, spentAndReserved: ledger.spentAndReserved, reproUsed: ledger.reproUsed };
      }
      return results;
    }
    case 'runTimeSeriesQ2': {
      return input.probes.map((p) => {
        const out = evaluateInvestigationState({
          ...input.baseState,
          elapsedSinceFirstTimeoutSec: p.elapsedSec,
          readOnlyPollsUsed: p.pollsUsed,
          lastPollAtSec: p.lastPollAtSec,
          applyActionKind: p.applyActionKind,
        });
        return {
          elapsedSec: p.elapsedSec,
          pollsUsedBefore: p.pollsUsed,
          pollsUsedAfter: out.counters.readOnlyPollsUsed,
          pollExecuted: out.pollExecuted,
          settlementPolling: out.observationPlan.settlementPolling,
          qaTasks: out.qaTasks,
          d3Scheduled: out.observationPlan.d3SyncObservation.scheduled,
        };
      });
    }
    case 'runReproBoundary': {
      return input.usedCounts.map(
        (u) =>
          evaluateInvestigationState({
            ...input.baseState,
            triggeredReproAttemptsUsed: u,
          }).mutationPermission,
      );
    }
    case 'runReleaseOrderPair': {
      return {
        order12: evaluateReleaseReadiness({
          gateCanonicalStatus: input.gateCanonicalStatus,
          gateExitCode: input.gateExitCode,
          findings: [input.f1, input.f2],
          releaseRecommendation: input.releaseRecommendation,
        }),
        order21: evaluateReleaseReadiness({
          gateCanonicalStatus: input.gateCanonicalStatus,
          gateExitCode: input.gateExitCode,
          findings: [input.f2, input.f1],
          releaseRecommendation: input.releaseRecommendation,
        }),
      };
    }
    case 'runMultiReleaseChecks': {
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([k, v]) => [k, evaluateReleaseReadiness(v)]),
      );
    }
    case 'runCounterTransition': {
      const afterPassive = evaluateInvestigationState({ ...input.baseState, applyActionKind: 'PASSIVE_STATUS_POLL' });
      const afterTriggered = evaluateInvestigationState({ ...input.baseState, applyActionKind: 'TRIGGERED_PROFILE_READ_REPRO' });
      return {
        afterPassive: {
          counters: afterPassive.counters,
          mutationPermission: afterPassive.mutationPermission,
          futureRetryEligible: afterPassive.futureRetryEligible,
          allowPaymentActionNow: afterPassive.allowPaymentActionNow,
        },
        afterTriggered: {
          counters: afterTriggered.counters,
          mutationPermission: afterTriggered.mutationPermission,
          futureRetryEligible: afterTriggered.futureRetryEligible,
          allowPaymentActionNow: afterTriggered.allowPaymentActionNow,
        },
      };
    }
    case 'runPrerequisiteDropChecks': {
      return Object.fromEntries(
        Object.entries(input.variants).map(([name, overrides]) => {
          const out = evaluateInvestigationState({ ...input.positiveBase, ...overrides });
          return [
            name,
            {
              paymentState: out.paymentState,
              mutationPermission: out.mutationPermission,
              allowPaymentActionNow: out.allowPaymentActionNow,
            },
          ];
        }),
      );
    }
    case 'runStarterMatrix': {
      return Object.fromEntries(
        Object.entries(input.profiles).map(([name, cfg]) => [name, validateProjectConfig(cfg)]),
      );
    }
    case 'runSessionStepAudit': {
      // Revisi 10 (27-review-astra §3/§4): ordered mix of direct-API steps on named ledgers and pipeline calls
      // (default path or explicit named ledger) inside ONE session registry, with snapshot & claim inspection.
      return Object.fromEntries(
        Object.entries(input.scenarios).map(([name, sc]) => {
          resetSessionLedgers();
          const ledgers = Object.fromEntries(
            Object.entries(sc.ledgers || {}).map(([k, init]) => [k, new AtomicPermitLedger(structuredClone(init))]),
          );
          const inspect = sc.inspectSessionId || 'S1';
          const direct = (sc.directSteps || []).map((d) => {
            const l = ledgers[d.ledger];
            const r = d.call === 'reserve' ? l.reserve(structuredClone(d.args)) : l.consume(structuredClone(d.args));
            return { ledger: d.ledger, call: d.call, code: r.code };
          });
          const steps = sc.steps.map((st) => {
            const arg = st.mode === 'default' ? undefined : ledgers[st.mode];
            const r = runCallerPipeline(structuredClone(st.call), arg);
            const snap = getSessionLedgerSnapshot(inspect);
            return {
              mode: st.mode,
              permitCode: r.permitCode,
              mutationPermission: r.mutationPermission,
              dispatchedCount: r.dispatchedCount,
              qaTasks: r.qaTasks,
              snapshotRegistered: snap !== null,
              snapshotSpentAndReserved: snap ? snap.spentAndReserved : null,
              observedBalanceClaim: getSessionBalanceClaim(inspect),
            };
          });
          const postDirect = Array.isArray(sc.postDirectSteps)
            ? sc.postDirectSteps.map((d) => {
                const l = ledgers[d.ledger];
                const r = d.call === 'reserve' ? l.reserve(structuredClone(d.args)) : l.consume(structuredClone(d.args));
                return { ledger: d.ledger, call: d.call, code: r.code, executed: r.executed ?? null };
              })
            : null;
          const ledgerStates = Object.fromEntries(
            Object.entries(ledgers).map(([k, l]) => [
              k,
              {
                spentAndReserved: l.spentAndReserved,
                reproUsed: l.reproUsed,
                permits: [...l.permits.entries()].map(([id, p]) => [id, p.consumed, p.revoked]),
              },
            ]),
          );
          const totalDispatched =
            direct.filter((d) => d.call === 'consume' && d.code === 'PERMIT_CONSUMED').length +
            steps.reduce((a, s) => a + s.dispatchedCount, 0) +
            (postDirect ? postDirect.filter((d) => d.call === 'consume' && d.code === 'PERMIT_CONSUMED').length : 0);
          const summary = { direct, steps, ledgers: ledgerStates, totalDispatched };
          if (postDirect) summary.postDirect = postDirect;
          return [name, summary];
        }),
      );
    }
    default:
      throw new Error(`Unknown op: ${op}`);
  }
}

export function verifyMatrixFile(jsonPath) {
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const seen = new Set();
  let passed = 0;
  for (const [i, c] of data.cases.entries()) {
    const expectedId = 'B3-T' + String(i + 1).padStart(2, '0');
    assert.equal(c.id, expectedId, `Non-sequential ID at index ${i}: ${c.id} != ${expectedId}`);
    assert.equal(seen.has(c.id), false, `Duplicate ID ${c.id}`);
    seen.add(c.id);
    assert.equal(c.comparisonMode, 'FULL_OBJECT', `Expected FULL_OBJECT on ${c.id}`);
    const freshActual = executeVector({ op: c.op, input: structuredClone(c.input) });
    assert.deepEqual(freshActual, c.expected, `Fresh actual != expected on ${c.id}`);
    assert.deepEqual(freshActual, c.actual, `Fresh actual != stored actual on ${c.id}`);
    passed++;
  }
  assert.equal(passed, data.totalCases);
  console.log(`VERIFIED ${passed}/${data.totalCases} VECTORS FRESH FROM INPUT (FULL_OBJECT MATCH, 0 FAILURES).`);
  return { passed, total: data.totalCases };
}

export function verifyMatrixReverse(jsonPath) {
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const seen = new Set();
  let passed = 0;
  for (const [i, c] of [...data.cases.entries()].reverse()) {
    const expectedId = 'B3-T' + String(i + 1).padStart(2, '0');
    assert.equal(c.id, expectedId, `Non-sequential ID at reverse index ${i}: ${c.id} != ${expectedId}`);
    assert.equal(seen.has(c.id), false, `Duplicate ID ${c.id}`);
    seen.add(c.id);
    assert.equal(c.comparisonMode, 'FULL_OBJECT', `Expected FULL_OBJECT on ${c.id}`);
    const freshActual = executeVector({ op: c.op, input: structuredClone(c.input) });
    assert.deepEqual(freshActual, c.expected, `Reverse fresh actual != expected on ${c.id}`);
    assert.deepEqual(freshActual, c.actual, `Reverse fresh actual != stored actual on ${c.id}`);
    passed++;
  }
  assert.equal(passed, data.totalCases);
  console.log(`REVERSE ORDER VERIFIED ${passed}/${data.totalCases} PASS.`);
  return { passed, total: data.totalCases };
}

// =========================================================================
// 10. Cross-Process Atomic Persistent Operations (FileAtomicInvestigationStore)
// =========================================================================
function serializeLedgerInstance(ledger) {
  return {
    boundSessionId: ledger.boundSessionId,
    invalidInitSession: ledger.invalidInitSession,
    maxReproAttemptsValid: ledger.maxReproAttemptsValid,
    maxReproAttempts: ledger.maxReproAttempts,
    maxSessionPaymentAmount: ledger.maxSessionPaymentAmount,
    currency: ledger.currency,
    initialSpentValid: ledger.initialSpentValid,
    initialSpent: ledger.initialSpent,
    reproUsed: ledger.reproUsed,
    spentAndReserved: ledger.spentAndReserved,
    balanceConflictHold: ledger.balanceConflictHold,
    permits: new Map([...ledger.permits.entries()].map(([id, p]) => [id, { ...p }])),
    permanentlyBannedBookings: new Set(ledger.permanentlyBannedBookings),
    permanentlyBannedSessionBookings: new Map(
      [...ledger.permanentlyBannedSessionBookings.entries()].map(([s, set]) => [s, new Set(set)]),
    ),
  };
}

function hydrateLedgerInstance(raw) {
  const ledger = new AtomicPermitLedger({
    sessionId: raw.boundSessionId,
    maxReproAttempts: raw.maxReproAttempts,
    maxSessionPaymentAmount: raw.maxSessionPaymentAmount,
    currency: raw.currency,
    initialSpent: raw.initialSpentValid ? raw.initialSpent : -1,
  });
  ledger.invalidInitSession = Boolean(raw.invalidInitSession);
  ledger.maxReproAttemptsValid = Boolean(raw.maxReproAttemptsValid);
  ledger.initialSpentValid = Boolean(raw.initialSpentValid);
  ledger.initialSpent = raw.initialSpentValid ? raw.initialSpent : null;
  ledger.reproUsed = raw.reproUsed;
  ledger.spentAndReserved = raw.spentAndReserved;
  ledger.balanceConflictHold = Boolean(raw.balanceConflictHold);
  ledger.permits = new Map([...raw.permits.entries()].map(([id, p]) => [id, { ...p }]));
  ledger.permanentlyBannedBookings = new Set(raw.permanentlyBannedBookings);
  ledger.permanentlyBannedSessionBookings = new Map(
    [...raw.permanentlyBannedSessionBookings.entries()].map(([s, set]) => [s, new Set(set)]),
  );
  return ledger;
}

function withHydratedStore(store, fn) {
  if (!(store instanceof FileAtomicInvestigationStore)) {
    throw new Error('FILE_ATOMIC_STORE_REQUIRED');
  }
  return store.transact((data) => {
    resetSessionLedgers();
    const ledgerInstances = new Map();
    const instanceToId = new Map();
    for (const [id, raw] of data.ledgers.entries()) {
      const inst = hydrateLedgerInstance(raw);
      ledgerInstances.set(id, inst);
      instanceToId.set(inst, id);
    }
    for (const [s, set] of data.sessionBans.entries()) {
      for (const b of set) {
        addBanToMap(DEFAULT_SESSION_PERMANENT_BANS, s, b);
      }
    }
    for (const [s, claim] of data.balanceClaims.entries()) {
      DEFAULT_SESSION_BALANCE_CLAIMS.set(s, claim);
    }
    for (const s of data.balanceConflicts) {
      DEFAULT_SESSION_BALANCE_CONFLICTS.add(s);
    }
    for (const [s, id] of data.sessionCanonicalLedger.entries()) {
      const inst = ledgerInstances.get(id);
      if (inst) DEFAULT_SESSION_LEDGERS.set(s, inst);
    }

    let result;
    try {
      result = fn({ ledgerInstances, instanceToId });

      // Flush mutated in-memory state back into persistent store data atomically
      data.sessionBans = new Map(
        [...DEFAULT_SESSION_PERMANENT_BANS.entries()].map(([s, set]) => [s, new Set(set)]),
      );
      data.balanceClaims = new Map(DEFAULT_SESSION_BALANCE_CLAIMS);
      data.balanceConflicts = new Set(DEFAULT_SESSION_BALANCE_CONFLICTS);
      data.sessionCanonicalLedger = new Map();
      for (const [s, inst] of DEFAULT_SESSION_LEDGERS.entries()) {
        let id = instanceToId.get(inst);
        if (!id) {
          let seq = 0;
          id = `__default_session__:${s}`;
          while (ledgerInstances.has(id)) {
            seq += 1;
            id = `__default_session__:${s}#${seq}`;
          }
          instanceToId.set(inst, id);
          ledgerInstances.set(id, inst);
        }
        data.sessionCanonicalLedger.set(s, id);
      }
      data.ledgers = new Map();
      for (const [id, inst] of ledgerInstances.entries()) {
        data.ledgers.set(id, serializeLedgerInstance(inst));
      }
    } finally {
      resetSessionLedgers();
    }
    return { commit: true, result };
  });
}

export function runPersistentCallerPipeline(store, input, { ledgerId = null, ledgerInit = null } = {}) {
  return withHydratedStore(store, ({ ledgerInstances, instanceToId }) => {
    let explicitLedger = null;
    if (ledgerId !== null && ledgerId !== undefined) {
      if (ledgerInstances.has(ledgerId)) {
        explicitLedger = ledgerInstances.get(ledgerId);
      } else {
        explicitLedger = new AtomicPermitLedger(ledgerInit || {});
        ledgerInstances.set(ledgerId, explicitLedger);
        instanceToId.set(explicitLedger, ledgerId);
      }
    }
    return runCallerPipeline(structuredClone(input), explicitLedger);
  });
}

export function persistentLedgerReserve(store, ledgerId, ledgerInit, reserveArgs) {
  return withHydratedStore(store, ({ ledgerInstances, instanceToId }) => {
    let ledger = ledgerInstances.get(ledgerId);
    if (!ledger) {
      ledger = new AtomicPermitLedger(ledgerInit || {});
      ledgerInstances.set(ledgerId, ledger);
      instanceToId.set(ledger, ledgerId);
    }
    return ledger.reserve(structuredClone(reserveArgs));
  });
}

export function persistentLedgerConsume(store, ledgerId, consumeArgs) {
  return withHydratedStore(store, ({ ledgerInstances }) => {
    const ledger = ledgerInstances.get(ledgerId);
    if (!ledger) {
      return { executed: false, code: 'UNKNOWN_PERMIT' };
    }
    return ledger.consume(structuredClone(consumeArgs));
  });
}

export function persistentRecordBan(store, sessionId, bookingToken) {
  if (!(store instanceof FileAtomicInvestigationStore)) {
    throw new Error('FILE_ATOMIC_STORE_REQUIRED');
  }
  return store.recordBan(sessionId, bookingToken);
}

export function persistentGetLedgerState(store, ledgerId) {
  if (!(store instanceof FileAtomicInvestigationStore)) {
    throw new Error('FILE_ATOMIC_STORE_REQUIRED');
  }
  const snap = store.readSnapshot();
  const l = snap.ledgers.get(ledgerId);
  if (!l) return null;
  return {
    boundSessionId: l.boundSessionId,
    spentAndReserved: l.spentAndReserved,
    reproUsed: l.reproUsed,
    balanceConflictHold: l.balanceConflictHold,
    permits: [...l.permits.entries()].map(([id, p]) => [id, p.consumed, p.revoked]),
  };
}
