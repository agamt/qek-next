# Investigation Handoff Report Template (Internal Draft — `#112` / B3)

> **Usage:** Draft template for financial/transactional or intermittent QA investigations before QA sign-off.
> Validate this block deterministically via `scripts/lib/investigation-gate.mjs` (`validateReportBlock`).
> Never paste raw secrets, cookies, bearer tokens, card/account numbers, or unmasked PII.

---

## Report Block (Keep All Required Headers Inside This Block)

- Status persetujuan: Klasifikasi awal QEK Next — belum divalidasi QA (bukan Confirmed Defect formal)
- Status publikasi: Draf internal — belum dikirim ke tracker dan bukan izin perbaikan tes
- Rekomendasi rilis: HOLD_PENDING_QA_REVIEW

> *(Omit `Rekomendasi rilis: HOLD_PENDING_QA_REVIEW` only for non-S1 drafts where release hold does not apply; exact S1 hold policy remains subject to Owner Q3.)*

### 1. Context & Rule Status (`RULE_CONFIRMED` | `RULE_OPEN`)
- **Finding Ref / Evidence Version:** `<FINDING-ID>` | `<ev-v1>`
- **Risk Severity (`S1–S4`):** `<S1 | S2 | S3 | S4>` *(preserve initial `S1` even when `INTERMITTENT_ISSUE`)*
- **Business Rule Ref & Status:** `<BRD/PO clause>` — `<RULE_CONFIRMED | RULE_OPEN>`
- **Session / Tokenized Entities:** `[USER_1]`, `[BOOKING_1]`, `[PAY_1]`, `[IDEM_1]` *(never collapse distinct pay IDs to `[REDACTED]`)*

### 2. Per-Booking Cross-Channel Aggregate Table

| Booking | Channel (`authoritative_payment` \| `user_history_ui`) | Access (`AVAILABLE` \| `UNAVAILABLE` \| `FORBIDDEN`) | Bound to Booking | Unique Pay Tokens | Total Amount | Entry Statuses | Observed UTC |
|---|---|---|---|---|---|---|---|
| `[BOOKING_1]` | `authoritative_payment` | `<...>` | `<true \| false>` | `<[PAY_1] \| [NO_PAY_ID]>` | `<amount>` | `<CONFIRMED \| PENDING \| TERMINAL_FAILED_NO_FINANCIAL_EFFECT>` | `<ISO-8601>` |

### 3. Reproduction & State-Machine Summary
- **Classification Order (`M0`):** `<MISSING_INITIAL_RECORD | NON_COMPARABLE_CONDITIONS | REPRODUCED | INTERMITTENT_ISSUE>`
- **Mutation / Retry Gate (`M0`):** `<permitCode>` | **Dispatched Count:** `<0 | 1>` | **Repro Quota Used:** `<0..2>` *(read-only polls excluded; Q1/Q2 limits from project profile)*
- **Late Settlement Risk:** `<true — require QA terminal check on pending attempts | false>`

### 4. QA Validation Checklist (`K4` D1 / D4)
- **Available Relevant Sources (`Gate 0`):** `<list only available relevant sources + relevance basis; never guess unavailable sources>`
- **Distinguishing Read-Only Check (D1):** `<1 concrete check with >= 2 distinct outcomes and different follow-up actions, noting timeline/sync window>`
- **Valid Control Comparison (D4):** `<explicit valid behavior control tied to confirmed rule without asserting unverified internal mechanism>`

### 5. Proposed Next Step (Awaiting Human Gate)
- **For QA:** `<confirm/reject classification, verify pending settlement status, release or maintain HOLD>`
- **For PO (if `RULE_OPEN`):** `<single concrete business-rule question>`
