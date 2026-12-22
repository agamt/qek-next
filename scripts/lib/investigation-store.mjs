/**
 * Cross-Process Atomic Persistent Store for QEK Next Investigation Gate (M0, 0 External Dependencies)
 *
 * Guarantees:
 * - Unambiguous (sessionId, bookingToken) identity via Map<string, Set<string>> serialized as
 *   tuple arrays [[sessionId, [bookingToken, ...]], ...] (immune to '::' aliasing and __proto__ keys).
 * - Local lock directory with a unique owner marker, recovered only after process death.
 * - Atomic crash-safe write (temp file + fsync + rename with Windows EPERM/EBUSY retry).
 * - Read-modify-write linearizability across concurrent Node processes and process restarts.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STORE_SCHEMA_VERSION = 1;

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function waitBriefMs(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

export function createEmptyStoreData() {
  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    revision: 0,
    sessionBans: new Map(), // Map<sessionId, Set<bookingToken>>
    balanceClaims: new Map(), // Map<sessionId, number>
    balanceConflicts: new Set(), // Set<sessionId>
    sessionCanonicalLedger: new Map(), // Map<sessionId, ledgerId>
    ledgers: new Map(), // Map<ledgerId, serializedLedgerState>
  };
}

export function addBanToMap(banMap, sessionId, bookingToken) {
  let set = banMap.get(sessionId);
  if (!set) {
    set = new Set();
    banMap.set(sessionId, set);
  }
  set.add(bookingToken);
}

export function hasBanInMap(banMap, sessionId, bookingToken) {
  const set = banMap.get(sessionId);
  return Boolean(set && set.has(bookingToken));
}

export function serializeStoreData(data) {
  return JSON.stringify(
    {
      schemaVersion: STORE_SCHEMA_VERSION,
      revision: data.revision,
      sessionBans: [...data.sessionBans.entries()].map(([s, set]) => [s, [...set]]),
      balanceClaims: [...data.balanceClaims.entries()],
      balanceConflicts: [...data.balanceConflicts],
      sessionCanonicalLedger: [...data.sessionCanonicalLedger.entries()],
      ledgers: [...data.ledgers.entries()].map(([id, l]) => [
        id,
        {
          ...l,
          permits: l.permits instanceof Map ? [...l.permits.entries()] : l.permits,
          permanentlyBannedBookings:
            l.permanentlyBannedBookings instanceof Set
              ? [...l.permanentlyBannedBookings]
              : l.permanentlyBannedBookings,
          permanentlyBannedSessionBookings:
            l.permanentlyBannedSessionBookings instanceof Map
              ? [...l.permanentlyBannedSessionBookings.entries()].map(([s, set]) => [s, [...set]])
              : l.permanentlyBannedSessionBookings,
        },
      ]),
    },
    null,
    2,
  );
}

function requireValid(ok, field) {
  if (!ok) throw new Error('INVALID_INVESTIGATION_STORE: ' + field);
}

const identifier = value => typeof value === 'string' && value.trim() !== '';
const money = value => Number.isFinite(value) && value >= 0;

function readSet(values) {
  requireValid(Array.isArray(values) && values.every(identifier), 'set');
  const result = new Set(values);
  requireValid(result.size === values.length, 'duplicate set member');
  return result;
}

function readMap(entries, decode) {
  requireValid(Array.isArray(entries), 'map');
  const result = new Map();
  for (const pair of entries) {
    requireValid(Array.isArray(pair) && pair.length === 2, 'tuple');
    const [key, value] = pair;
    requireValid(identifier(key) && !result.has(key), 'map key');
    result.set(key, decode(value, key));
  }
  return result;
}

function readLedger(l) {
  requireValid(l && (l.boundSessionId === null || identifier(l.boundSessionId)), 'session');
  for (const flag of ['invalidInitSession', 'maxReproAttemptsValid', 'initialSpentValid', 'balanceConflictHold']) {
    requireValid(typeof l[flag] === 'boolean', flag);
  }
  requireValid(l.initialSpentValid ? money(l.initialSpent) : l.initialSpent === null, 'initialSpent');
  requireValid(!l.maxReproAttemptsValid || (Number.isInteger(l.maxReproAttempts) && l.maxReproAttempts > 0), 'quota');
  let spent = l.initialSpent ?? 0;
  const permits = readMap(l.permits, (p, id) => {
    requireValid(p && p.actionId === id && identifier(p.sessionId) &&
      p.sessionId.trim() === l.boundSessionId && identifier(p.rawActionId) && p.rawActionId.trim() === id &&
      [p.bookingToken, p.accountToken, p.scenarioId, p.actionType, p.stateVersion].every(identifier) &&
      identifier(p.currency) && p.currency === l.currency && money(p.amount) && p.amount > 0 &&
      Number.isFinite(p.reservedAtMs) && Number.isFinite(p.expiresAtMs) && p.expiresAtMs > p.reservedAtMs &&
      typeof p.consumed === 'boolean' && typeof p.revoked === 'boolean', 'permit');
    spent += p.amount;
    return p;
  });
  requireValid(l.reproUsed === permits.size && money(l.spentAndReserved) && spent === l.spentAndReserved, 'balance');
  requireValid(!permits.size || (l.maxReproAttemptsValid && l.initialSpentValid && !l.invalidInitSession &&
    permits.size <= l.maxReproAttempts && money(l.maxSessionPaymentAmount) && spent <= l.maxSessionPaymentAmount), 'limits');
  return { ...l, permits, permanentlyBannedBookings: readSet(l.permanentlyBannedBookings),
    permanentlyBannedSessionBookings: readMap(l.permanentlyBannedSessionBookings, readSet) };
}

export function deserializeStoreData(rawText) {
  const p = JSON.parse(rawText);
  requireValid(p?.schemaVersion === STORE_SCHEMA_VERSION, 'schemaVersion');
  requireValid(Number.isSafeInteger(p.revision) && p.revision >= 0, 'revision');
  const ledgers = readMap(p.ledgers, readLedger);
  const sessionCanonicalLedger = readMap(p.sessionCanonicalLedger, (id, session) => {
    requireValid(ledgers.get(id)?.boundSessionId === session, 'canonical ledger');
    return id;
  });
  const balanceClaims = readMap(p.balanceClaims, value => {
    requireValid(money(value), 'balance claim');
    return value;
  });
  const sessionBans = readMap(p.sessionBans, readSet);
  for (const ledger of ledgers.values()) {
    for (const [session, bookings] of ledger.permanentlyBannedSessionBookings) {
      for (const b of bookings) requireValid(sessionBans.get(session)?.has(b), 'missing session ban');
    }
    for (const b of ledger.permanentlyBannedBookings) {
      requireValid(sessionBans.get(ledger.boundSessionId)?.has(b), 'missing booking ban');
    }
  }
  return { schemaVersion: p.schemaVersion, revision: p.revision, ledgers, sessionCanonicalLedger,
    balanceClaims, sessionBans, balanceConflicts: readSet(p.balanceConflicts) };
}

export class FileAtomicInvestigationStore {
  constructor(storePath, { lockTimeoutMs = 5000 } = {}) {
    if (typeof storePath !== 'string' || !storePath.trim()) {
      throw new Error('STORE_PATH_REQUIRED');
    }
    this.storePath = path.resolve(storePath);
    this.lockPath = `${this.storePath}.lock`;
    this.lockTimeoutMs = lockTimeoutMs;
    if (!money(lockTimeoutMs)) throw new Error('INVALID_LOCK_TIMEOUT');
  }

  // Publish a populated directory in one rename. A contender can only unlink the
  // exact marker it observed. rmdir cannot remove a new owner's populated lock.
  _acquireLock() {
    fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
    const deadline = performance.now() + this.lockTimeoutMs;
    const marker = process.pid + '-' + crypto.randomUUID();
    const staging = fs.mkdtempSync(this.lockPath + '.pending-');
    const pending = path.join(staging, marker);
    fs.writeFileSync(pending, '', { flag: 'wx' });
    try {
      while (true) {
        // Windows can replace a legacy flat lock during rename. Check every
        // attempt. Migration still requires stopping legacy writers first.
        const existing = fs.lstatSync(this.lockPath, { throwIfNoEntry: false });
        if (existing && !existing.isDirectory()) {
          throw new Error('INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED');
        }
        try {
          fs.renameSync(staging, this.lockPath);
          return marker;
        } catch (err) {
          if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
        }
        try {
          const entries = fs.readdirSync(this.lockPath);
          if (!entries.length) {
            fs.rmdirSync(this.lockPath);
          } else if (entries.length === 1 && /^[1-9]\d*-[a-f0-9-]{36}$/.test(entries[0])) {
            const owner = entries[0];
            try {
              process.kill(Number(owner.split('-')[0]), 0);
            } catch (err) {
              if (err.code === 'ESRCH') this._releaseLock(owner);
            }
          }
        } catch (err) {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
        }
        if (performance.now() >= deadline) throw new Error('INVESTIGATION_STORE_LOCK_TIMEOUT: ' + this.lockPath);
        waitBriefMs(5);
      }
    } catch (err) {
      fs.unlinkSync(pending);
      fs.rmdirSync(staging);
      throw err;
    }
  }

  _releaseLock(marker) {
    fs.unlinkSync(path.join(this.lockPath, marker));
    try {
      fs.rmdirSync(this.lockPath);
    } catch (err) {
      // Another waiter may have removed or replaced the empty directory.
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM', 'EBUSY'].includes(err.code)) throw err;
    }
  }

  _readUnlocked() {
    try {
      return deserializeStoreData(fs.readFileSync(this.storePath, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return createEmptyStoreData();
      throw err;
    }
  }

  _writeAtomicUnlocked(data) {
    data.revision += 1;
    const payload = serializeStoreData(data);
    deserializeStoreData(payload);
    const tmpPath = `${this.storePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, payload, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    let lastErr = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        fs.renameSync(tmpPath, this.storePath);
        return;
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
          waitBriefMs(5);
          continue;
        }
        break;
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch (cleanupErr) {
      if (cleanupErr && cleanupErr.code !== 'ENOENT') {
        lastErr = cleanupErr;
      }
    }
    throw lastErr;
  }

  /**
   * Execute a read-modify-write transaction atomically across processes.
   * Callback receives `data` (deserialized store state) and returns `{ commit: boolean, result }`.
   */
  transact(fn) {
    const marker = this._acquireLock();
    try {
      const data = this._readUnlocked();
      const out = fn(data);
      if (out && out.commit === true) {
        this._writeAtomicUnlocked(data);
      }
      return out ? out.result : undefined;
    } finally {
      this._releaseLock(marker);
    }
  }

  readSnapshot() {
    return this.transact((data) => ({ commit: false, result: data }));
  }

  recordBan(sessionId, bookingToken) {
    const s = typeof sessionId === 'string' ? sessionId.trim() : '';
    const b = typeof bookingToken === 'string' ? bookingToken.trim() : '';
    if (!s || !b) return false;
    return this.transact((data) => {
      addBanToMap(data.sessionBans, s, b);
      const canonId = data.sessionCanonicalLedger.get(s);
      if (canonId && data.ledgers.has(canonId)) {
        const l = data.ledgers.get(canonId);
        addBanToMap(l.permanentlyBannedSessionBookings, s, b);
        if (l.boundSessionId === s) l.permanentlyBannedBookings.add(b);
      }
      return { commit: true, result: true };
    });
  }

  hasBan(sessionId, bookingToken) {
    const s = typeof sessionId === 'string' ? sessionId.trim() : '';
    const b = typeof bookingToken === 'string' ? bookingToken.trim() : '';
    if (!s || !b) return false;
    return this.transact((data) => ({
      commit: false,
      result: hasBanInMap(data.sessionBans, s, b),
    }));
  }

  reset() {
    const marker = this._acquireLock();
    try {
      if (fs.existsSync(this.storePath)) {
        fs.unlinkSync(this.storePath);
      }
    } finally {
      this._releaseLock(marker);
    }
  }
}
