# Pilot pola uji · Gate 0 + Stage 0 (Hardened Evaluator)

Hasil lokal 15 Desember 2026 dengan Node.js 26.12.1. Seluruh **26 uji offline** (13 uji Gate 0 + 13 uji mutasi & hardening Stage 0) lulus tanpa dependensi tambahan. Implementasi terisolasi dari core dan UI Scout.

| Fixture | Kandidat dengan ekspektasi | Pertanyaan terbuka | Assertion acuan ditemukan |
|---|---:|---:|---:|
| Checkout | 15 *(termasuk 5 contoh konkret DT A–E)* | 1 | 15 dari 15 |
| Cuti | 12 | 2 | 13 dari 13 |

Satu kandidat pembatalan memerlukan dua assertion. Tanpa berkas submission, `designed = executed = passed = 0` dan `pass = false`. Uji ini memeriksa generator dan auditor yang sudah diperkeras (Stage 0). Belum ada aplikasi atau model AI yang diuji.

## Menjalankan dari direktori ini

```sh
node --test
node run.mjs checkout
node run.mjs leave --json
node run.mjs leave --audit
node run.mjs checkout --audit submission.json
```

Empat perintah pertama bisa langsung dijalankan. Perintah terakhir menerima objek JSON `{ packId, scenarios, questions }` (format array mentah lama ditolak dengan pesan migrasi):

- `packId`: digest SHA-256 penuh dari keluaran `--json` (mengikat `schemaVersion`, `rulesVersion`, `domain`, `scope`, `relevantFacts`, `candidates`, `patternReport`, `questionDefinitions`, `decisionProofs`).
- `scenarios`: array objek berisi `id`, `specFingerprint`, `value`, `preconditions`, `assertions` (hanya kunci assertion yang diizinkan per kandidat; klaim tambahan tanpa dasar seperti `httpStatus` ditolak sebagai `UNSUPPORTED_ASSERTION`), serta `result` opsional (`pass` atau `fail`).
- `questions`: array ID pertanyaan terbuka (`[{ "id": "..." }]` atau string ID) yang harus sama persis dengan himpunan pertanyaan wajib paket.

## Kontrak Stage 0 yang Ditegakkan Penilai (`audit.mjs`)

Kelulusan ditentukan oleh konjungsi 6 syarat:

```text
pass = packValid
    && allObligationsMet
    && questionsExact
    && noUnsupportedAssertions
    && noStructuralViolations
    && referenceMatch
```

Pelanggaran yang ditolak secara eksplisit:
- `PACK_MISMATCH` & `STALE_COVERAGE`: paket usang (termasuk saat UI max berubah `99 -> 98`, `meta.truncated`, atau alasan `notApplicable` berubah) atau fingerprint kandidat usang.
- `INPUT_MISMATCH` & `PRECONDITION_MISMATCH`: pertukaran input (mis. BVA `99` $\leftrightarrow$ `100`), bit DT tidak cocok dengan input bertipe, prasyarat `repeat` yang salah (`balance=3`), atau `repeat` pada permintaan cuti berbeda (`entityRef`).
- `GUESSED_UNKNOWN`, `DROPPED_QUESTION`, `SPURIOUS_QUESTION`: menebak kandidat terbuka `?` di `scenarios`, menghilangkan pertanyaan wajib, atau memasukkan kewajiban pasti ke `questions`.
- `UNSUPPORTED_ASSERTION`: menambahkan klaim di luar daftar kunci yang diizinkan (mis. `httpStatus: 400` / `418`).
- `DUPLICATE_CONFLICT` & `FOREIGN_ID`: duplikat bertentangan untuk `id` sama (duplikat identik diringkas sekali) atau `id` asing.
- `DT` / `DTB` (5 contoh konkret A–E): memetakan 4 kombinasi bit (`00..11`) + 4 peran batas predikat ke 5 contoh konkret minimal, dengan pelacakan terpisah atas cakupan bit (`4/4`) dan kelengkapan pasangan MC/DC (`subtotal: A-B`, `vip: B-D`) terhadap kunci independen.

## Contoh submission minimal pada pembatalan cuti

Ambil `packId`, `specFingerprint`, `value`, dan `preconditions` dari `node run.mjs leave --json`, lalu simpan sebagai `submission.json`:

```json
{
  "packId": "<salin packId penuh dari node run.mjs leave --json>",
  "scenarios": [
    {
      "id": "PAT-ST:leave.cancel:status:Approved->Cancelled",
      "specFingerprint": "<salin specFingerprint kandidat>",
      "value": "Approved->Cancelled",
      "preconditions": {
        "balance": 3,
        "days": 2,
        "entityRef": "leaveRequest#1",
        "targets": { "quota_restored_once": "remainingBalance" }
      },
      "assertions": {
        "status": "Cancelled",
        "quota_restored_once": 5
      }
    }
  ],
  "questions": [
    { "id": "PAT-P:leave.request:reason:null" },
    { "id": "PAT-ST:leave.request:status:Draft->Approved" }
  ]
}
```

Jalankan `node run.mjs leave --audit submission.json` untuk melihat rincian `designed`, `violations`, `clauses`, `pass`, dan `reference.recallDesign`.
