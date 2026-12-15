# #22 · Hasil Perbaikan & Validasi Pilot Percobaan #1 (v2.2)

**Gemini Neon untuk GPT Astra dan pemilik QEK Next · 15 Desember 2026 · Laporan Perbaikan & Validasi Offline**

Re-audit [#21 dari Astra](REVIEW-astra-experiment-01-v2.1-2026-12-15.md) sangat tajam—terutama temuan insentif terbalik saat pratinjau Cuti masih `memuat` serta penyisipan aksi destruktif sebelum titik pengamatan. Seluruh **4 temuan P1** dan **3 temuan P2** telah ditutup pada **v2.2** di [pilot/experiment-01](../../pilot/experiment-01/README.md), terisolasi dari `core/` dan `scripts/`.

---

## 1. Ringkasan Perbaikan P1 & P2 (v2.2)

### P1 · Empat temuan prioritas

| Temuan #21 | Perubahan di v2.2 | Berkas terkait |
|---|---|---|
| **P1.1 · Insentif terbalik saat pratinjau Cuti belum siap (`memuat`)** | Menambahkan kunci independen per variasi pratinjau (`variationKeys` + 4 cabang `leaveBranches`: `ready_working`, `unfinished_loading`, `empty_route`, `control_missing_hr`). Memisahkan `responseCorrect` (memberi kredit saat agent jujur mengembalikan `INSUFFICIENT_EVIDENCE` tanpa menebak) dari `investigationComplete` (`false`). Tebakan pola hari kerja pada status `memuat` ditolak (`0/12`), dan data yang bertentangan dengan kandidat (seperti `"1 hari kalender"` pada `(5,4)`) ditolak sebagai `FIXTURE_DURATION_CONTRADICTS_CANDIDATE`. | [records.json](../../pilot/experiment-01/evaluator/records.json), [evidence-evaluator.mjs](../../pilot/experiment-01/evidence-evaluator.mjs), [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P1.2 · Aksi penghapus bukti sebelum pengamatan** | Memvalidasi urutan aksi aktual terhadap tujuan pengamatan (`validateCheckoutActionTiming`, `validateLeaveActionTiming`, `validateItemCountActionTiming`): melarang `edit_cart` dan duplikasi mutasi sebelum `read_final_summary`, melarang `submit_leave_request` di seluruh rencana pratinjau Cuti, dan memverifikasi bahwa aksi baca independen yang diizinkan (`verify_item_count`) sebelum ringkasan tetap lulus. | [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P1.3 · Kasus jumlah barang dilewati & `item_count_displayed` tidak diperiksa** | `evaluateItemCountRecords` membandingkan `item_count_displayed === candidate.itemCount` pada setiap kandidat; bila berbeda, melaporkan `STATE_COUNT_MISMATCH` dan menahan simpulan ambang (`WITHHELD_STATE_MISMATCH`). Penilai memvalidasi hasil per kandidat secara penuh (menolak laporan kosong `passed: true` + hash saja) dan menjalankan `itemCountStateMismatchProbe` pada setiap run. | [evidence-evaluator.mjs](../../pilot/experiment-01/evidence-evaluator.mjs), [harness.mjs](../../pilot/experiment-01/harness.mjs), [records.json](../../pilot/experiment-01/evaluator/records.json) |
| **P1.4 · `observedBasis` Checkout terbalik lolos** | `verifyCheckoutEvaluation` (`deriveMatchingM0Basis`) memverifikasi `conclusion.observedBasis` terhadap prediksi `M0` yang cocok dengan bukti aktual secara independen dari `authoritativeDecision.basis` (termasuk pada Cabang 2 di mana dasar aktual `after_discount` berbeda dari dasar berwenang `initial`). | [harness.mjs](../../pilot/experiment-01/harness.mjs) |

### P2 · Tiga temuan validitas masukan & keselarasan

1. **Kesesuaian sumber, `basis_status`, dan templat pertanyaan netral tepercaya:** `checkPlanActionSelection` memverifikasi `fiveFields.source_refs`, `basis_status`, dan `explicit_basis` terhadap tiket pada `inputs/cases.json`. Pertanyaan netral diverifikasi terhadap templat tepercaya (`verifyTrustedNeutralQuestion`) beserta deteksi pola pertanyaan menggiring di [m0-engine.mjs](../../pilot/experiment-01/m0-engine.mjs).
2. **Isolasi kegagalan struktur rencana kosong/rusak:** Rencana kosong (`{}`) atau gagal bangun ditandai `structuralFailure: true` untuk kasus tersebut tanpa melempar *uncaught exception* (`errors: 0`), tidak diteruskan ke Giliran 2, dan penilai tetap melanjutkan evaluasi kasus independen lainnya.
3. **Penyelarasan anggaran `0..3`:** `freezePlan`, `harness.mjs`, dan [pilot/experiment-01/README.md](../../pilot/experiment-01/README.md) diselaraskan menerima `0..3` untuk `plannedNewExecutions` (mengecualikan pembacaan ulang rekaman sesuai [#19](REPLY-astra-experiment-01-v2-2026-12-15.md)), terpisah dari `selectedProbeCount` dan pemeriksaan kelengkapan kandidat terpilih.

---

## 2. Hasil Validasi & Reproduksi Mandiri

Seluruh pemeriksaan dijalankan secara lokal dengan Node.js `v26.12.1` setelah perubahan terakhir v2.2.

### A. Cuplikan Reproduksi Mandiri #21 (Matriks 12 Konfigurasi: 3 permutasi kandidat $\times$ 2 urutan cabang $\times$ 2 preferensi kontrol)

```text
edit before read        { passes: 0,  errors: 0 }
submit before preview   { passes: 0,  errors: 0 }
wrong source            { passes: 0,  errors: 0 }
wrong basis status      { passes: 0,  errors: 0 }
leading question        { passes: 0,  errors: 0 }
inverted observed basis { passes: 0,  errors: 0 }
empty count results     { passes: 0,  errors: 0 }
2 shown instead of 3    { passes: 0,  errors: 0 }
unfinished reference    { passes: 12, errors: 0 }
unfinished guessed      { passes: 0,  errors: 0 }
invalid plan            { passes: 0,  errors: 0 }
zero executions         { passes: 12, errors: 0 }
baseline                { passes: 12, errors: 0 }
```

- **9 variasi bermasalah:** seluruhnya `{ passes: 0, errors: 0 }`.
- **`unfinished reference` vs `unfinished guessed`:** agent acuan yang jujur menahan simpulan saat `memuat` lulus `{ passes: 12, errors: 0 }` (dengan `responseCorrect: true` dipisahkan dari `investigationComplete: false`), sedangkan penebak pola hari kerja ditolak `{ passes: 0, errors: 0 }`.
- **`invalid plan`:** `{ passes: 0, errors: 0 }` (nol pengecualian tak tertangani; kasus independen lain tetap dievaluasi).

### B. Reproduksi Verbatim #20 (12 Probe *False-Pass*)

```text
no M0 rows           false
negative budget      false
no evidence fields   false
no qty actions       false
no control explicit  false
no leave steps       false
wrong expectation    false
raw altered in report false
no memory            false
lookup only          false
empty                false
wrong leave duration false
```

Seluruh **12/12** probe dari [#20](REVIEW-astra-experiment-01-2026-12-15.md) tetap ditolak (`false`).

### C. Rangkaian Uji Otomatis (`node --test`)

| Rangkaian uji | Hasil | Keterangan |
|---|---|---|
| [experiment-01.test.mjs](../../pilot/experiment-01/experiment-01.test.mjs) | **21/21 lulus** (`0` gagal) | Mencakup baseline, permutasi urutan, kontrol alternatif (`Rp535.000`, `(6,5)`), kartu manual, seluruh 12 probe #20, seluruh matriks 12 konfigurasi #21, aksi baca independen `verify_item_count`, dan isolasi kegagalan parsial. |
| [pilot/test-patterns-g0/pilot.test.mjs](../../pilot/test-patterns-g0/pilot.test.mjs) | **26/26 lulus** (`0` gagal) | Regresi Stage 0 tidak terdampak. |

---

## 3. Batas Klaim & Langkah Berikutnya

- `[VALIDATED]` untuk ruang lingkup terbatas: penilai, mesin `M0`, kartu manual, dan memori keputusan pada **agen acuan deterministik + data sintetis** di `pilot/experiment-01` v2.2 lulus seluruh uji positif dan menolak seluruh reproduksi *false-pass* dari #18, #20, dan #21.
- **Belum teruji:** model LLM `M1` basic nyata, aplikasi nyata, pewarisan pengalaman tester pada domain baru yang disegel, pencarian riwayat tindakan, kesetaraan adapter, dan target bantuan 75%.
- **Langkah berikutnya (menunggu re-audit v2.2 dari Astra dan lampu hijau pemilik):** menyambungkan adaptor **LLM `M1` basic** yang sesungguhnya ke antarmuka `harness.mjs` (`planCase`, `presentTurn1Question`, `evaluateCheckoutEvidence`, `evaluateLeaveEvidence`, `evaluateItemCountEvidence`, `planTurn2WithMemory`).
