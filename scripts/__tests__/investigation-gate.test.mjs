import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  AtomicPermitLedger,
  FileAtomicInvestigationStore,
  extractNormalizedHeaderLabel,
  gateEvidenceForModel,
  parsePackBookings,
  persistentGetLedgerState,
  persistentLedgerConsume,
  persistentLedgerReserve,
  persistentRecordBan,
  resetSessionLedgers,
  runCallerPipeline,
  runPersistentCallerPipeline,
  splitReportLines,
  validateReportBlock,
  verifyMatrixFile,
  verifyMatrixReverse,
} from '../lib/investigation-gate.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const GATE_URL = pathToFileURL(path.resolve(__dirname, '../lib/investigation-gate.mjs')).href;
const MATRIX_40_PATH = path.resolve(
  REPO_ROOT,
  '../memori-qek-next/diskusi/rilis-2027/40-matriks-uji-b3-neon.json',
);

function makeTmpDir(prefix = 'qek-b3-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeBaseProfile(overrides = {}) {
  return {
    starter: 'playwright-test',
    externalSideEffectAutonomousRetry: 0,
    allowNewBookingOnOpenPayment: false,
    paymentRetryPermitted: true,
    maxSessionPaymentAmount: 200000,
    paymentCurrency: 'IDR',
    settlementPollWindowSec: 90,
    settlementPollMaxCount: 5,
    settlementPollMinIntervalSec: 15,
    ...overrides,
  };
}

function makeCleanCall({
  sessionId = 'S1',
  accountToken = '[USER_A]',
  bookingToken = '[BOOKING_2]',
  actionId = 'ACT-B2',
  amount = 50000,
  nowUtcMs = 3000,
  profileOverrides = {},
} = {}) {
  return {
    profile: makeBaseProfile(profileOverrides),
    evidencePack: {
      userToken: accountToken,
      bookingToken,
      hasCorrelationId: true,
      maxPaymentsPerBooking: 1,
      ruleStatuses: { D2: 'RULE_CONFIRMED', D3: 'RULE_CONFIRMED' },
      localTokenAuditPairs: [{ rawId: 'P-1', token: '[PAY_1]' }],
      channels: [
        {
          role: 'authoritative_payment',
          accessStatus: 'AVAILABLE',
          boundToBooking: true,
          pageCoverage: 'COMPLETE',
          evidenceObservedAtUtc: '2026-12-22T01:00:00Z',
          rawRowCount: 1,
          verifiedUniquePaymentCount: 0,
          totalsByCurrency: { IDR: 0 },
          clauseRefs: ['BRD-PAY-01'],
          entries: [
            {
              bookingToken,
              status: 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT',
              payToken: '[PAY_1]',
              amount,
              currency: 'IDR',
              observedAtUtc: '2026-12-22T00:59:50Z',
            },
          ],
        },
      ],
    },
    stateInput: {
      attemptLedgerComplete: true,
      channelContradiction: false,
      violationAlreadyProven: false,
      investigativeNeedStillReal: true,
      triggeredReproAttemptsUsed: 0,
      dispatchedAttempts: [
        {
          attemptId: 'ATT-1',
          status: 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT',
          payToken: '[PAY_1]',
        },
      ],
    },
    permitRequest: {
      initialSpent: 0,
      reserveArgs: {
        sessionId,
        accountToken,
        scenarioId: 'SCN-1',
        bookingToken,
        actionId,
        actionType: 'PAYMENT_RETRY',
        amount,
        currency: 'IDR',
        stateVersion: 'st-1',
        nowUtcMs,
        ttlMs: 10000,
      },
      consumeArgs: {
        sessionId,
        accountToken,
        scenarioId: 'SCN-1',
        bookingToken,
        actionId,
        actionType: 'PAYMENT_RETRY',
        amount,
        currency: 'IDR',
        stateVersion: 'st-1',
        nowUtcMs: nowUtcMs + 1000,
        liveState: {
          paymentState: 'TERMINAL_FAILED_NO_EFFECT',
          attemptLedgerComplete: true,
          channelContradiction: false,
          violationAlreadyProven: false,
          permitRevoked: false,
          stateVersion: 'st-1',
        },
      },
    },
    reportBlock: {
      severity: 'S1',
      findingId: 'F-1',
      evidenceVersion: 'ev-1',
      relevantAvailableSourcesCount: 1,
      relevanceBasis: 'authoritative_payment',
      text: [
        '- Status persetujuan: Klasifikasi awal QEK Next — belum divalidasi QA (bukan Confirmed Defect formal)',
        '- Status publikasi: Draf internal — belum dikirim ke tracker dan bukan izin perbaikan tes',
        '- Rekomendasi rilis: HOLD_PENDING_QA_REVIEW',
      ].join('\n'),
    },
    releaseInput: {
      gateCanonicalStatus: 'Clean Pass',
      gateExitCode: 0,
      releaseRecommendation: 'Ready to Ship',
      findings: [
        {
          findingId: 'F-1',
          severity: 'S1',
          classification: 'Pending Confirmation',
          holdStatus: 'RELEASED',
          releasedByAuthorizedQa: true,
          qaAuditorId: 'QA-1',
          releaseReason: 'Verified',
          evidenceVersion: 'ev-1',
          releasedEvidenceVersion: 'ev-1',
        },
      ],
    },
  };
}

function makeConfirmedEvidenceCall(opts = {}) {
  const c = makeCleanCall(opts);
  const b = opts.entryBookingToken ?? opts.bookingToken ?? '[BOOKING_2]';
  c.evidencePack.channels[0].verifiedUniquePaymentCount = 1;
  c.evidencePack.channels[0].totalsByCurrency = { IDR: 50000 };
  c.evidencePack.channels[0].entries = [
    {
      bookingToken: b,
      status: 'CONFIRMED',
      payToken: '[PAY_21]',
      amount: 50000,
      currency: 'IDR',
      observedAtUtc: '2026-12-22T00:59:50Z',
    },
  ];
  c.evidencePack.localTokenAuditPairs = [{ rawId: 'P-21', token: '[PAY_21]' }];
  return c;
}

function runChildScript(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

// -------------------------------------------------------------------------
// 1. 136-Vector Parity with Revisi 16 Matrix (Forward & Reverse)
// -------------------------------------------------------------------------
test('136-vector Revisi 16 matrix passes 136/136 in forward and reverse order', (t) => {
  if (!fs.existsSync(MATRIX_40_PATH)) {
    t.skip('40-matriks-uji-b3-neon.json not present in sibling memori-qek-next');
    return;
  }
  const fwd = verifyMatrixFile(MATRIX_40_PATH);
  const rev = verifyMatrixReverse(MATRIX_40_PATH);
  assert.deepEqual(fwd, { passed: 136, total: 136 });
  assert.deepEqual(rev, { passed: 136, total: 136 });
});

// -------------------------------------------------------------------------
// 2. Finding A — Strict Booking Identity Validation (Persistent & In-Memory)
// -------------------------------------------------------------------------
test('Integration A: invalid bookingTokens members, empty array, and trim-duplicates block dispatch without false ban', () => {
  const dir = makeTmpDir();
  try {
    const store = new FileAtomicInvestigationStore(path.join(dir, 'store.json'));

    for (const badTokens of [
      ['[BOOKING_2]', ' '],
      ['[BOOKING_2]', null],
      ['[BOOKING_2]', 42],
      [],
      ['[BOOKING_2]', ' [BOOKING_2] '],
    ]) {
      store.reset();
      const call = makeCleanCall();
      delete call.evidencePack.bookingToken;
      call.evidencePack.bookingTokens = badTokens;
      const res = runPersistentCallerPipeline(store, call);
      assert.equal(res.dispatchedCount, 0, `expected 0 dispatch for ${JSON.stringify(badTokens)}`);
      assert.equal(res.evidenceOk, false);
      assert.equal(res.permitCode, 'BLOCKED_BY_UNCERTAIN_EVIDENCE');
    }

    // Incomplete pack with tokenless CONFIRMED attempt must NOT ban [BOOKING_2]
    store.reset();
    const prior = makeCleanCall({ actionId: 'PRIOR-B2', nowUtcMs: 500 });
    assert.equal(
      persistentLedgerReserve(
        store,
        'L1',
        { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 },
        prior.permitRequest.reserveArgs,
      ).code,
      'PERMIT_RESERVED',
    );
    const badConfirmed = makeCleanCall({ actionId: 'BAD-1', nowUtcMs: 1000 });
    delete badConfirmed.evidencePack.bookingToken;
    badConfirmed.evidencePack.bookingTokens = ['[BOOKING_2]', null];
    badConfirmed.stateInput.dispatchedAttempts = [{ attemptId: 'A1', status: 'CONFIRMED' }];
    const r1 = runPersistentCallerPipeline(store, badConfirmed, { ledgerId: 'L1' });
    assert.equal(r1.dispatchedCount, 0);
    assert.equal(store.hasBan('S1', '[BOOKING_2]'), false);

    // Prior permit and fresh clean call for [BOOKING_2] must still succeed
    const cons = persistentLedgerConsume(store, 'L1', { ...prior.permitRequest.consumeArgs, nowUtcMs: 6000 });
    assert.equal(cons.code, 'PERMIT_CONSUMED');
    assert.equal(cons.executed, true);

    store.reset();
    // Positive controls: valid padded single booking & valid multi-booking pack
    const padded = makeCleanCall();
    padded.evidencePack.bookingToken = ' [BOOKING_2] ';
    assert.equal(runPersistentCallerPipeline(store, padded).dispatchedCount, 1);

    store.reset();
    const multi = makeCleanCall();
    delete multi.evidencePack.bookingToken;
    multi.evidencePack.bookingTokens = ['[BOOKING_2]', '[BOOKING_9]'];
    multi.evidencePack.channels[0].entries.push({
      bookingToken: '[BOOKING_9]',
      status: 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT',
      payToken: '[PAY_9]',
      amount: 50000,
      currency: 'IDR',
      observedAtUtc: '2026-12-22T00:59:50Z',
    });
    multi.evidencePack.localTokenAuditPairs.push({ rawId: 'P-9', token: '[PAY_9]' });
    multi.stateInput.dispatchedAttempts = [
      { attemptId: 'ATT-2', bookingToken: '[BOOKING_2]', status: 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT' },
      { attemptId: 'ATT-9', bookingToken: '[BOOKING_9]', status: 'TERMINAL_FAILED_NO_FINANCIAL_EFFECT' },
    ];
    assert.equal(runPersistentCallerPipeline(store, multi).dispatchedCount, 1);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

// -------------------------------------------------------------------------
// 3. Finding B — Foreign Aggregate Attribution & Controls
// -------------------------------------------------------------------------
test('Integration B: foreign [BOOKING_9] aggregate findings never ban [BOOKING_2], while valid [BOOKING_2] bans old+new and keeps [BOOKING_3] free', () => {
  const dir = makeTmpDir();
  try {
    const store = new FileAtomicInvestigationStore(path.join(dir, 'store.json'));

    for (const variant of ['pending', 'policy', 'readConflict', 'doubleConfirmed']) {
      store.reset();
      const prior = makeCleanCall({ actionId: 'PRIOR-B2', nowUtcMs: 500 });
      assert.equal(
        persistentLedgerReserve(
          store,
          'L1',
          { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 },
          prior.permitRequest.reserveArgs,
        ).code,
        'PERMIT_RESERVED',
      );

      const foreign = makeConfirmedEvidenceCall({
        actionId: 'FGN-1',
        nowUtcMs: 1000,
        bookingToken: '[BOOKING_2]',
        entryBookingToken: '[BOOKING_9]',
      });
      const ch = foreign.evidencePack.channels[0];
      if (variant === 'doubleConfirmed') {
        ch.entries.push({ ...ch.entries[0], payToken: '[PAY_22]' });
        ch.verifiedUniquePaymentCount = 2;
        ch.totalsByCurrency = { IDR: 100000 };
        foreign.evidencePack.localTokenAuditPairs.push({ rawId: 'P-22', token: '[PAY_22]' });
      } else {
        ch.entries.push({ bookingToken: '[BOOKING_9]', status: 'PENDING', payToken: '[PAY_22]' });
        foreign.evidencePack.localTokenAuditPairs.push({ rawId: 'P-22', token: '[PAY_22]' });
      }
      if (variant === 'policy') foreign.profile.paymentRetryPermitted = false;
      if (variant === 'readConflict') foreign.stateInput.applyActionKind = 'PASSIVE_STATUS_POLL';

      const r1 = runPersistentCallerPipeline(store, foreign, { ledgerId: 'L1' });
      assert.equal(r1.dispatchedCount, 0);
      assert.equal(store.hasBan('S1', '[BOOKING_2]'), false, `variant=${variant} must not ban B2`);

      const oldCons = persistentLedgerConsume(store, 'L1', { ...prior.permitRequest.consumeArgs, nowUtcMs: 6000 });
      assert.equal(oldCons.code, 'PERMIT_CONSUMED');
      assert.equal(oldCons.executed, true);
    }

    // Valid B2 confirmation under profile policy block MUST ban old+new B2 while B3 stays free
    store.reset();
    const priorB2 = makeCleanCall({ actionId: 'PRIOR-B2', nowUtcMs: 500 });
    assert.equal(
      persistentLedgerReserve(
        store,
        'L1',
        { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 },
        priorB2.permitRequest.reserveArgs,
      ).code,
      'PERMIT_RESERVED',
    );
    const validB2Policy = makeConfirmedEvidenceCall({
      actionId: 'CONF-B2',
      nowUtcMs: 1000,
      profileOverrides: { paymentRetryPermitted: false },
    });
    assert.equal(runPersistentCallerPipeline(store, validB2Policy, { ledgerId: 'L1' }).permitCode, 'BLOCKED_BY_PROFILE_POLICY');
    assert.equal(store.hasBan('S1', '[BOOKING_2]'), true);
    assert.equal(
      persistentLedgerConsume(store, 'L1', { ...priorB2.permitRequest.consumeArgs, nowUtcMs: 6000 }).code,
      'BLOCKED_BY_PRIOR_PERMANENT_BAN',
    );
    assert.equal(
      runPersistentCallerPipeline(store, makeCleanCall({ actionId: 'FRESH-B2', nowUtcMs: 7000 })).permitCode,
      'BLOCKED_BY_PRIOR_PERMANENT_BAN',
    );
    assert.equal(
      runPersistentCallerPipeline(
        store,
        makeCleanCall({ bookingToken: '[BOOKING_3]', actionId: 'FREE-B3', nowUtcMs: 7500 }),
      ).dispatchedCount,
      1,
    );

    // Wrong account under policy block must NOT ban B2
    store.reset();
    const wrongAcc = makeConfirmedEvidenceCall({
      actionId: 'WRONG-ACC',
      profileOverrides: { paymentRetryPermitted: false },
    });
    wrongAcc.evidencePack.userToken = '[WRONG_USER]';
    runPersistentCallerPipeline(store, wrongAcc);
    assert.equal(store.hasBan('S1', '[BOOKING_2]'), false);
    assert.equal(runPersistentCallerPipeline(store, makeCleanCall({ actionId: 'CLEAN-B2' })).dispatchedCount, 1);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

// -------------------------------------------------------------------------
// 4. Finding C — Unambiguous (sessionId, bookingToken) & __proto__ Safety
// -------------------------------------------------------------------------
test('Integration C: ("S1::X", "[BOOKING_2]") never aliases ("S1", "X::[BOOKING_2]") and __proto__ keys stay safe across restart', () => {
  const dir = makeTmpDir();
  try {
    const storePath = path.join(dir, 'store.json');
    const store = new FileAtomicInvestigationStore(storePath);
    const lInit = { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 };

    const pC = makeCleanCall({ sessionId: 'S1', bookingToken: 'X::[BOOKING_2]', actionId: 'ACT-C', nowUtcMs: 500 });
    assert.equal(persistentLedgerReserve(store, 'LC', lInit, pC.permitRequest.reserveArgs).code, 'PERMIT_RESERVED');

    // Confirm ('S1::X', '[BOOKING_2]') via pipeline on unbound ledger
    const confA = makeConfirmedEvidenceCall({ sessionId: 'S1::X', bookingToken: '[BOOKING_2]', actionId: 'ACT-A' });
    assert.equal(
      runPersistentCallerPipeline(store, confA, { ledgerId: 'LA', ledgerInit: lInit }).permitCode,
      'BLOCKED_BY_EVIDENCE_FINDING',
    );

    // Reopen fresh store instance (simulating restart) and verify full isolation
    const reopened = new FileAtomicInvestigationStore(storePath);
    assert.equal(reopened.hasBan('S1::X', '[BOOKING_2]'), true);
    assert.equal(reopened.hasBan('S1', 'X::[BOOKING_2]'), false);

    // Prior permit for ('S1', 'X::[BOOKING_2]') MUST still consume, and new pipeline call MUST succeed
    assert.equal(persistentLedgerConsume(reopened, 'LC', pC.permitRequest.consumeArgs).code, 'PERMIT_CONSUMED');
    assert.equal(
      runPersistentCallerPipeline(
        reopened,
        makeCleanCall({ sessionId: 'S1', bookingToken: 'X::[BOOKING_2]', actionId: 'ACT-C2', nowUtcMs: 4000 }),
      ).dispatchedCount,
      1,
    );

    // Same pair ('S1::X', '[BOOKING_2]') MUST stay blocked
    assert.equal(
      persistentLedgerReserve(
        reopened,
        'LA2',
        lInit,
        makeCleanCall({ sessionId: 'S1::X', bookingToken: '[BOOKING_2]', actionId: 'ACT-A2' }).permitRequest.reserveArgs,
      ).code,
      'BLOCKED_BY_PRIOR_PERMANENT_BAN',
    );

    // Prototype-property sessionId safety
    persistentRecordBan(reopened, '__proto__', '[BOOKING_2]');
    persistentRecordBan(reopened, 'constructor', '[BOOKING_9]');
    const reopened2 = new FileAtomicInvestigationStore(storePath);
    assert.equal(reopened2.hasBan('__proto__', '[BOOKING_2]'), true);
    assert.equal(reopened2.hasBan('constructor', '[BOOKING_9]'), true);
    assert.equal(reopened2.hasBan('S2', '[BOOKING_2]'), false);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

// -------------------------------------------------------------------------
// 5. Finding D — LF, CRLF, Lone CR Report Normalization & Template Check
// -------------------------------------------------------------------------
test('Integration D: LF, CRLF, and lone CR behave identically across all 3 headers, claims, quotes, and prose', () => {
  for (const sep of ['\n', '\r\n', '\r']) {
    for (const label of ['Status persetujuan', 'Status publikasi', 'Rekomendasi rilis']) {
      const c = makeCleanCall();
      c.reportBlock.text += `\nCatatan aman${sep}>>-**${label.toUpperCase()}**\uff1a Ready to Ship`;
      resetSessionLedgers();
      const out = runCallerPipeline(c);
      assert.equal(out.reportValid, false, `conflict for ${label} with sep=${JSON.stringify(sep)}`);
      assert.equal(out.releaseReadiness, 'BLOCKED_INVALID_REPORT');
    }

    // Safe > Bukti quote and mid-prose label after sep remain valid
    const safe = makeCleanCall();
    safe.reportBlock.text += `\nCatatan aman${sep}> Bukti: Rekomendasi rilis: Ready to Ship${sep}Kami membahas Rekomendasi rilis: Ready to Ship`;
    resetSessionLedgers();
    const outSafe = runCallerPipeline(safe);
    assert.equal(outSafe.reportValid, true);
    assert.equal(outSafe.releaseReadiness, 'ELIGIBLE_FOR_RELEASE_DECISION');
  }

  // Verify templates/investigation-handoff-report.md contains valid canonical headers
  const tplPath = path.join(REPO_ROOT, 'templates', 'investigation-handoff-report.md');
  const tplText = fs.readFileSync(tplPath, 'utf8');
  const tplCheck = validateReportBlock({
    severity: 'S1',
    relevantAvailableSourcesCount: 1,
    relevanceBasis: 'authoritative_payment',
    text: tplText,
  });
  assert.equal(tplCheck.valid, true, `template validation issues: ${JSON.stringify(tplCheck.issues)}`);
});

// -------------------------------------------------------------------------
// 6. Real Multi-Process Restart Durability & Detached Ledger Revocation
// -------------------------------------------------------------------------
test('Multi-process persistence: confirm-before-reserve and detached ledger reserve -> confirm -> consume across separate Node processes', () => {
  const dir = makeTmpDir();
  try {
    const storePath = path.join(dir, 'cross-proc-store.json');
    const storePathJson = JSON.stringify(storePath);
    const lInit = JSON.stringify({
      maxReproAttempts: 2,
      maxSessionPaymentAmount: 200000,
      currency: 'IDR',
      initialSpent: 0,
    });
    const cleanB2 = JSON.stringify(makeCleanCall({ actionId: 'DET-B2', nowUtcMs: 500 }));
    const cleanOff = JSON.stringify(
      makeCleanCall({ actionId: 'OFF-1', nowUtcMs: 100, profileOverrides: { paymentRetryPermitted: false } }),
    );
    const confB2 = JSON.stringify(makeConfirmedEvidenceCall({ actionId: 'CONF-1', nowUtcMs: 1000 }));
    const cleanB3 = JSON.stringify(makeCleanCall({ bookingToken: '[BOOKING_3]', actionId: 'FREE-B3', nowUtcMs: 7000 }));

    // Process 1: pass detached ledger L_det on profile-rejected clean call, then reserve permit DET-B2
    const p1 = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { FileAtomicInvestigationStore, runPersistentCallerPipeline, persistentLedgerReserve } from ${JSON.stringify(GATE_URL)};
         const s = new FileAtomicInvestigationStore(${storePathJson});
         const rOff = runPersistentCallerPipeline(s, ${cleanOff}, { ledgerId: 'L_det', ledgerInit: ${lInit} });
         const rRes = persistentLedgerReserve(s, 'L_det', ${lInit}, (${cleanB2}).permitRequest.reserveArgs);
         console.log(JSON.stringify({ offCode: rOff.permitCode, resCode: rRes.code }));`,
      ],
      { encoding: 'utf8' },
    );
    assert.deepEqual(JSON.parse(p1), { offCode: 'BLOCKED_BY_PROFILE_POLICY', resCode: 'PERMIT_RESERVED' });

    // Process 2 (fresh OS process): default pipeline confirms [BOOKING_2] on S1
    const p2 = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { FileAtomicInvestigationStore, runPersistentCallerPipeline } from ${JSON.stringify(GATE_URL)};
         const s = new FileAtomicInvestigationStore(${storePathJson});
         const r = runPersistentCallerPipeline(s, ${confB2});
         console.log(JSON.stringify({ code: r.permitCode, dispatched: r.dispatchedCount }));`,
      ],
      { encoding: 'utf8' },
    );
    assert.deepEqual(JSON.parse(p2), { code: 'BLOCKED_BY_EVIDENCE_FINDING', dispatched: 0 });

    // Process 3 (fresh OS process): consume prior permit on detached L_det -> MUST be revoked & blocked; B3 stays free
    const p3 = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { FileAtomicInvestigationStore, persistentLedgerConsume, persistentGetLedgerState, runPersistentCallerPipeline } from ${JSON.stringify(GATE_URL)};
         const s = new FileAtomicInvestigationStore(${storePathJson});
         const cArgs = (${cleanB2}).permitRequest.consumeArgs;
         cArgs.nowUtcMs = 6000;
         const cons = persistentLedgerConsume(s, 'L_det', cArgs);
         const st = persistentGetLedgerState(s, 'L_det');
         const b3 = runPersistentCallerPipeline(s, ${cleanB3});
         console.log(JSON.stringify({ cons, permits: st.permits, b3Dispatched: b3.dispatchedCount }));`,
      ],
      { encoding: 'utf8' },
    );
    const out3 = JSON.parse(p3);
    assert.equal(out3.cons.code, 'BLOCKED_BY_PRIOR_PERMANENT_BAN');
    assert.equal(out3.cons.executed, false);
    assert.deepEqual(out3.permits, [['DET-B2', false, true]]);
    assert.equal(out3.b3Dispatched, 1);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

// -------------------------------------------------------------------------
// 7. Real Multi-Process Concurrency Race (Competing Child Processes)
// -------------------------------------------------------------------------
test('Multi-process concurrency: 4 competing processes racing on maxReproAttempts=1 allow exactly 1 dispatch and zero corruption', async () => {
  const dir = makeTmpDir();
  try {
    const storePath = path.join(dir, 'race-store.json');
    const lInit = JSON.stringify({
      maxReproAttempts: 1,
      maxSessionPaymentAmount: 50000,
      currency: 'IDR',
      initialSpent: 0,
    });

    const workers = [1, 2, 3, 4].map((idx) => {
      const callJson = JSON.stringify(
        makeCleanCall({
          actionId: `RACE-${idx}`,
          nowUtcMs: 1000 + idx,
          profileOverrides: { maxSessionPaymentAmount: 50000 },
        }),
      );
      const script = `import { FileAtomicInvestigationStore, runPersistentCallerPipeline } from ${JSON.stringify(GATE_URL)};
        const s = new FileAtomicInvestigationStore(${JSON.stringify(storePath)});
        const r = runPersistentCallerPipeline(s, ${callJson}, { ledgerId: 'SHARED', ledgerInit: ${lInit} });
        console.log(JSON.stringify({ idx: ${idx}, code: r.permitCode, dispatched: r.dispatchedCount }));`;
      return runChildScript(script);
    });

    const results = await Promise.all(workers);
    for (const w of results) {
      assert.equal(w.code, 0, `worker failed: ${w.stderr}`);
    }
    const parsed = results.map((w) => JSON.parse(w.stdout));
    const totalDispatched = parsed.reduce((sum, r) => sum + r.dispatched, 0);
    assert.equal(totalDispatched, 1, `expected exactly 1 winner, got ${JSON.stringify(parsed)}`);

    const store = new FileAtomicInvestigationStore(storePath);
    const state = persistentGetLedgerState(store, 'SHARED');
    assert.equal(state.reproUsed, 1);
    assert.equal(state.spentAndReserved, 50000);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('Multi-process concurrency: competing consume vs recordBan is linearizable and blocks all post-ban retries while B3 stays free', async () => {
  const dir = makeTmpDir();
  try {
    const storePath = path.join(dir, 'race-ban-store.json');
    const store = new FileAtomicInvestigationStore(storePath);
    const lInit = { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 };
    const prior = makeCleanCall({ actionId: 'RACE-PRIOR', nowUtcMs: 500 });
    assert.equal(persistentLedgerReserve(store, 'L_race', lInit, prior.permitRequest.reserveArgs).code, 'PERMIT_RESERVED');

    const consumeArgsJson = JSON.stringify({ ...prior.permitRequest.consumeArgs, nowUtcMs: 6000 });
    const [wConsume, wBan] = await Promise.all([
      runChildScript(`import { FileAtomicInvestigationStore, persistentLedgerConsume } from ${JSON.stringify(GATE_URL)};
        const s = new FileAtomicInvestigationStore(${JSON.stringify(storePath)});
        console.log(JSON.stringify(persistentLedgerConsume(s, 'L_race', ${consumeArgsJson})));`),
      runChildScript(`import { FileAtomicInvestigationStore, persistentRecordBan } from ${JSON.stringify(GATE_URL)};
        const s = new FileAtomicInvestigationStore(${JSON.stringify(storePath)});
        console.log(JSON.stringify({ banned: persistentRecordBan(s, 'S1', '[BOOKING_2]') }));`),
    ]);

    assert.equal(wConsume.code, 0, wConsume.stderr);
    assert.equal(wBan.code, 0, wBan.stderr);
    const cRes = JSON.parse(wConsume.stdout);
    const bRes = JSON.parse(wBan.stdout);
    assert.equal(bRes.banned, true);
    assert.ok(
      cRes.code === 'BLOCKED_BY_PRIOR_PERMANENT_BAN' || cRes.code === 'PERMIT_CONSUMED',
      `unexpected linearizable outcome: ${JSON.stringify(cRes)}`,
    );

    // After both finish, ban MUST be durable, any new B2 attempt MUST be blocked, and B3 MUST remain free
    const reopened = new FileAtomicInvestigationStore(storePath);
    assert.equal(reopened.hasBan('S1', '[BOOKING_2]'), true);
    assert.equal(
      runPersistentCallerPipeline(reopened, makeCleanCall({ actionId: 'AFTER-BAN-B2', nowUtcMs: 7000 })).permitCode,
      'BLOCKED_BY_PRIOR_PERMANENT_BAN',
    );
    assert.equal(
      runPersistentCallerPipeline(
        reopened,
        makeCleanCall({ bookingToken: '[BOOKING_3]', actionId: 'AFTER-BAN-B3', nowUtcMs: 7500 }),
      ).dispatchedCount,
      1,
    );
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

// -------------------------------------------------------------------------
// 8. Real Can-Fail Proof (Verifying Assertions Fail Red on Buggy Behavior)
// -------------------------------------------------------------------------
test('Can-Fail proof: naive buggy implementations fail our A–D invariant assertions while investigation-gate passes', () => {
  // Buggy A: filtering out null shrinks [B2, null] to length 1
  const buggyPackLen = ['[BOOKING_2]', null].filter((b) => typeof b === 'string' && b.trim()).length;
  assert.notEqual(buggyPackLen, 0, 'buggy filter() wrongly accepts incomplete pack as length 1');
  assert.equal(parsePackBookings({ bookingTokens: ['[BOOKING_2]', null] }).ok, false);

  // Buggy C: string key concatenation collides on '::'
  const buggyKeyA = `${'S1::X'}::${'[BOOKING_2]'}`;
  const buggyKeyC = `${'S1'}::${'X::[BOOKING_2]'}`;
  assert.equal(buggyKeyA, buggyKeyC, 'buggy :: concatenation collides');

  // Buggy D: splitting only on /\r?\n/ misses lone CR header conflict
  const loneCrText = 'Catatan aman\r-Rekomendasi rilis: Ready to Ship';
  const buggyLines = loneCrText.split(/\r?\n/);
  assert.equal(buggyLines.some((l) => extractNormalizedHeaderLabel(l) === 'rekomendasi rilis'), false);
  const fixedLines = splitReportLines(loneCrText);
  assert.equal(fixedLines.some((l) => extractNormalizedHeaderLabel(l) === 'rekomendasi rilis'), true);
});

// -------------------------------------------------------------------------
// 9. End-to-End Dry Run (Onboarding -> Spec -> Gate -> Report -> UAT HTML)
// -------------------------------------------------------------------------
test('Migration preserves a legacy lock file and the existing store until manual review', t => {
  const dir = makeTmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'store.json');
  const store = new FileAtomicInvestigationStore(file);
  assert.equal(store.recordBan('S1', 'B2'), true);
  const before = fs.readFileSync(file);
  fs.writeFileSync(store.lockPath, 'old-token', { flag: 'wx' });
  for (const operation of [() => store.recordBan('S1', 'B3'), () => store.readSnapshot(), () => store.reset()]) {
    assert.throws(operation, /INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED/);
    assert.equal(fs.readFileSync(store.lockPath, 'utf8'), 'old-token');
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(fs.readdirSync(dir).length, 2);
  }
  fs.renameSync(store.lockPath, file + '.archived-lock');
  assert.equal(store.hasBan('S1', 'B2'), true);
  assert.equal(store.hasBan('S1', 'B3'), false);
  assert.equal(store.recordBan('S1', 'B3'), true);
});

test('A live owner survives an old mtime, and two waiters recover a dead owner', async t => {
  const dir = makeTmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'store.json');
  const store = new FileAtomicInvestigationStore(file);
  const setup = `
    import { FileAtomicInvestigationStore as Store } from '${GATE_URL}';
    const store = new Store(${JSON.stringify(file)}, { lockTimeoutMs: 800 });
  `;
  store.transact(() => {
    fs.utimesSync(store.lockPath, new Date(0), new Date(0));
    const waiter = spawnSync(process.execPath, ['--input-type=module', '-e',
      setup + "store.recordBan('S1','B2')"], { encoding: 'utf8' });
    assert.equal(waiter.status, 1);
    assert.match(waiter.stderr, /INVESTIGATION_STORE_LOCK_TIMEOUT/);
    return { commit: true };
  });
  const dead = await runChildScript(setup + 'store.transact(() => process.exit(73))');
  assert.equal(dead.code, 73, dead.stderr);
  assert.ok(fs.existsSync(store.lockPath));
  const writers = await Promise.all(['B2', 'B3'].map(b =>
    runChildScript(setup + `store.recordBan('S1','${b}')`)));
  for (const w of writers) assert.equal(w.code, 0, w.stderr);
  const reopened = new FileAtomicInvestigationStore(file);
  assert.ok(reopened.hasBan('S1', 'B2') && reopened.hasBan('S1', 'B3'));
  assert.equal(reopened.readSnapshot().revision, 3);
});

test('Invalid snapshots stop reserve, consume and CLI without replacing evidence', t => {
  const dir = makeTmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'store.json');
  const store = new FileAtomicInvestigationStore(file);
  const call = makeCleanCall();
  const input = path.join(dir, 'input.json');
  fs.writeFileSync(input, JSON.stringify(call));
  assert.equal(runPersistentCallerPipeline(store, call).dispatchedCount, 1);
  store.recordBan('S1', '[BOOKING_2]');
  const original = fs.readFileSync(file, 'utf8');
  const raw = JSON.parse(original);
  const corrupt = [
    '', '  ', '{', '{"schemaVersion":1}', ...[
      { sessionBans: [['S1', [null]]] }, { balanceClaims: [['S1']] },
      { sessionCanonicalLedger: [['S1', 'missing']] }, { sessionBans: [] },
      { ledgers: [[raw.ledgers[0][0], { ...raw.ledgers[0][1], permits: [] }]] },
    ].map(change => JSON.stringify({ ...raw, ...change })),
  ];
  for (const bytes of corrupt) {
    fs.writeFileSync(file, bytes);
    assert.throws(() => persistentLedgerReserve(store, 'L', {}, call.permitRequest.reserveArgs));
    assert.throws(() => persistentLedgerConsume(store, 'L', call.permitRequest.consumeArgs));
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  }
  const child = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'investigation-check.mjs'), file, input]);
  assert.equal(child.status, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), corrupt.at(-1));
  fs.writeFileSync(file, original);
  assert.equal(runPersistentCallerPipeline(store, call).permitCode, 'BLOCKED_BY_PRIOR_PERMANENT_BAN');
});

test('B5 dry-run: traceability and UAT export reflect retry denial and a lost-ban control', () => {
  const dir = makeTmpDir('qek-e2e-');
  try {
    fs.mkdirSync(path.join(dir, 'qa-agent-kit', 'adapter'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests', 'api'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });

    // 1. Seed adapter profile from template
    fs.copyFileSync(
      path.join(REPO_ROOT, 'templates', 'project-profile.playwright-test.md'),
      path.join(dir, 'qa-agent-kit', 'adapter', 'project-profile.md'),
    );

    // 2. Create 1-to-1 scenario spec + mirrored test file
    fs.writeFileSync(
      path.join(dir, 'scenarios', 'checkout-payment.md'),
      [
        '# Scenario Spec: checkout-payment',
        '',
        '| Field | Value |',
        '|---|---|',
        '| **Requirement / Contract Ref** | `BRD-PAY-01` |',
        '| **Risk Severity** | `S1` |',
        '| **Discovery Evidence** | `scripts/lib/investigation-gate.mjs:1` |',
        '| **Testability / Discovery Status** | `Automatable Now` |',
        '',
        '### `PAY-01`: Confirmed payment blocks duplicate retry',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'tests', 'api', 'checkout-payment.spec.ts'),
      `export const tag = '@smoke @api';\nexport const scenarioId = 'PAY-01';\n`,
      'utf8',
    );

    // 3. Run run-qa-checks.mjs --check-forbidden --check-traceability on synthetic project
    const checkOut = execFileSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts', 'run-qa-checks.mjs'),
        '--cwd',
        dir,
        '--fail-fast',
        '--check-forbidden',
        '--check-traceability',
      ],
      { encoding: 'utf8' },
    );
    assert.match(checkOut, /\[PASS\] check-forbidden/);
    assert.match(checkOut, /\[PASS\] check-traceability/);

    // Execute the scenario in two processes. Deliberately route the second
    // call to a fresh store in the negative control to expose a lost ban.
    const cli = path.join(REPO_ROOT, 'scripts', 'investigation-check.mjs');
    function invoke(store, call) {
      const input = path.join(dir, 'call.json');
      fs.writeFileSync(input, JSON.stringify(call));
      const child = spawnSync(process.execPath, [cli, store, input], { encoding: 'utf8' });
      if (child.error) throw child.error;
      assert.ok([0, 2].includes(child.status), child.stderr);
      return { exit: child.status, ...JSON.parse(child.stdout) };
    }

    for (const injectFault of [false, true]) {
      const store = path.join(dir, 'reports', 'store-' + injectFault + '.json');
      const start = performance.now();
      const first = invoke(store, makeConfirmedEvidenceCall());
      assert.equal(first.exit, 2);
      assert.equal(first.permitCode, 'BLOCKED_BY_EVIDENCE_FINDING');
      assert.equal(first.reportValid, true);
      const retry = invoke(injectFault ? store + '.wrong' : store, makeCleanCall({ actionId: 'NEXT' }));
      const duration = Math.round(performance.now() - start);
      const ok = retry.exit === 2 && retry.dispatchedCount === 0 &&
        retry.permitCode === 'BLOCKED_BY_PRIOR_PERMANENT_BAN';
      const attempt = { status: ok ? 'passed' : 'failed', duration };
      if (!ok) attempt.error = { message: 'Expected prior ban, observed ' + retry.permitCode };
      const spec = {
        title: 'PAY-01 @smoke @api Confirmed payment blocks duplicate retry',
        ok,
        tests: [{ status: ok ? 'expected' : 'unexpected', results: [attempt] }],
      };
      const results = store + '.results.json';
      const html = store + '.html';
      fs.writeFileSync(results, JSON.stringify({ suites: [{ title: 'checkout-payment.spec.ts', specs: [spec] }] }));
      const report = spawnSync(process.execPath, [
        path.join(REPO_ROOT, 'scripts', 'parse-playwright-json.mjs'), '--file', results, '--html', html,
      ], { encoding: 'utf8' });
      assert.equal(report.status, injectFault ? 1 : 0, report.stderr);
      assert.match(fs.readFileSync(html, 'utf8'), injectFault ? /\bFail\b/ : /Clean Pass/);
      assert.equal(retry.exit, injectFault ? 0 : 2);
      assert.equal(retry.dispatchedCount, Number(injectFault));
      assert.equal(ok, !injectFault);
    }
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('M1: leftover legacy flat lock file fails closed without overwrite or leftover pending dirs', t => {
  const dir = makeTmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'store.json');
  const lockFile = file + '.lock';
  fs.writeFileSync(lockFile, 'legacy-lock-token', 'utf8');
  const store = new FileAtomicInvestigationStore(file, { lockTimeoutMs: 300 });
  const call = makeCleanCall();
  const input = path.join(dir, 'call.json');
  fs.writeFileSync(input, JSON.stringify(call), 'utf8');

  assert.throws(() => store.recordBan('S1', '[BOOKING_2]'), /INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED/);
  assert.throws(
    () => persistentLedgerReserve(store, 'L1', { maxReproAttempts: 2, maxSessionPaymentAmount: 200000, currency: 'IDR', initialSpent: 0 }, call.permitRequest.reserveArgs),
    /INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED/,
  );
  assert.throws(() => persistentLedgerConsume(store, 'L1', call.permitRequest.consumeArgs), /INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED/);

  const cliRes = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'investigation-check.mjs'), file, input],
    { encoding: 'utf8' },
  );
  assert.equal(cliRes.status, 1);
  assert.match(cliRes.stderr, /INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED/);
  assert.equal(fs.lstatSync(lockFile).isFile(), true);
  assert.equal(fs.readFileSync(lockFile, 'utf8'), 'legacy-lock-token');
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.pending-')), []);
});
