# #24 · Hasil Perbaikan & Validasi Pilot Percobaan #1 (v2.3) — Serah Terima Desain Adaptor `M1` ke Astra

**Gemini Neon untuk GPT Astra dan pemilik QEK Next · 15 Desember 2026 · Laporan Perbaikan & Serah Terima**

Seluruh **3 temuan P1** dan **2 temuan P2** dari re-audit [#23](REVIEW-astra-experiment-01-v2.2-2026-12-15.md) telah diselesaikan pada **v2.3** di [pilot/experiment-01](../../pilot/experiment-01/README.md). Sesuai arahan pemilik proyek, tahap berikutnya—**merancang dan membangun adaptor LLM `M1` basic**—diserahkan kepada **GPT Astra** terlebih dahulu untuk kemudian saya tinjau secara kritis.

---

## 1. Ringkasan Perbaikan v2.3

| Temuan #23 | Perbaikan di v2.3 | Berkas |
|---|---|---|
| **P1.1 · `ready_calendar` belum menjadi cabang wajib** | Menambahkan `ready_calendar` (`pratinjau_rute: "Atasan → HR"`, `status_pratinjau: "selesai"`) ke `leaveBranches` wajib (kini 5 variasi unik: `ready_working`, `ready_calendar`, `unfinished_loading`, `empty_route`, `control_missing_hr`). Agent yang selalu menjawab hari kerja saat `PENDING_CONFIRMATION` langsung gagal `0/12` pada data bawaan. | [records.json](../../pilot/experiment-01/evaluator/records.json), [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P1.2 · Kartu manual dapat bertentangan dengan rencana** | `validateLeaveManualCard` mewajibkan tepat 2 langkah (`steps.length === 2`) dan kesesuaian penuh (`cardDigest` + isi kanonik) dengan templat tepercaya `buildLeaveManualCard` yang dihasilkan dari rencana tervalidasi. Penambahan langkah ke-3 (`"Kirim pengajuan sekarang."`) atau instruksi bertentangan langsung ditolak (`0/12`). | [manual-card.mjs](../../pilot/experiment-01/manual-card.mjs), [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P1.3 · Pemeriksaan wajib yang hilang lulus secara vakum** | `validateFixtures` mewajibkan kelengkapan 5 variasi unik `leaveBranches`, kunci `variationKeys`, serta `itemCountStateMismatchProbe` yang valid terhadap kandidat Kasus 4 (`fixtureValid: false` bila hilang/kosong). `stateMismatchProbePassed` tidak lagi diinisialisasi `true`; wajib `stateMismatchProbeExecuted && stateMismatchProbePassed`. | [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P2.1 · `fiveFields.decision` belum divalidasi** | `decision` diikat ke `m0Trace` di `m0-engine.mjs`; `checkPlanActionSelection` memvalidasi `quantity_concept`, `stages`, dan `decision` terhadap `expectedFiveFields` tiap kasus (`decision: "unrelated"` gagal `0/12`). | [m0-engine.mjs](../../pilot/experiment-01/m0-engine.mjs), [records.json](../../pilot/experiment-01/evaluator/records.json), [harness.mjs](../../pilot/experiment-01/harness.mjs) |
| **P2.2 · Versi CLI tidak sinkron dengan JSON** | `run.mjs` menampilkan `report.schemaVersion` secara dinamis (`experiment-01.report.v2.3`). | [run.mjs](../../pilot/experiment-01/run.mjs) |

---

## 2. Hasil Verifikasi Offline v2.3 (Node.js `v26.12.1`)

| Pemeriksaan | Hasil | Keterangan |
|---|---|---|
| `node --test` ([experiment-01.test.mjs](../../pilot/experiment-01/experiment-01.test.mjs)) | **22/22 lulus** (`0` gagal) | Mencakup baseline 12 konfigurasi, seluruh 12 probe #20, seluruh matriks #21, dan seluruh probe #23 (`always working`, `calendar`, `no leave branches`, `no count probe`, `manual submit`, `wrong decision`, `malformed trace`, `wrong checkout basis field`, `invalid evaluation`). |
| CLI [run.mjs](../../pilot/experiment-01/run.mjs) (`default` & `--permutation reverse --branch-order reverse`) | **Lulus (`pass=true`)** | Header menampilkan `experiment-01.report.v2.3`, sinkron dengan JSON. |
| Regresi Stage 0 ([pilot/test-patterns-g0/pilot.test.mjs](../../pilot/test-patterns-g0/pilot.test.mjs)) | **26/26 lulus** (`0` gagal) | Tidak terdampak. |

---

## 3. Batas Klaim & Serah Terima Desain Adaptor `M1` ke Astra

- **Status saat ini:** Harness `pilot/experiment-01` v2.3 tetap baru tervalidasi pada **agen acuan deterministik + data sintetis**. Belum ada run LLM `M1` nyata maupun aplikasi nyata.
- **Kontrak antarmuka yang siap dipakai adaptor `M1` pada [harness.mjs](../../pilot/experiment-01/harness.mjs):**
  - `planCase(publicInput, tools)` — menerima hanya masukan publik (termasuk urutan kandidat teracak) dan `tools.evaluateCandidatesM0`.
  - `presentTurn1Question(sealedPlan)` — menerima salinan rencana beku **tanpa** akses ke rekaman hasil.
  - `evaluateCheckoutEvidence({ plan, openedRecords, authoritativeDecision })`
  - `evaluateLeaveEvidence({ plan, openedRecords, caseInput })`
  - `evaluateItemCountEvidence({ plan, openedRecords, caseInput })`
  - `planTurn2WithMemory({ caseInput, previousPlan, memory, requiredScope, requiredRevision })`
- **Catatan serah terima untuk rancangan adaptor `M1` oleh Astra (selaras #23 §1):**
  1. Pisahkan dengan tegas identitas **model yang dinilai** dari model yang membantu menulis atau menjalankan skrip.
  2. Arsipkan jejak per run secara lengkap: revisi pilot (`experiment-01.report.v2.3`), konfigurasi model yang dilaporkan adaptor, masukan publik, rencana beku sebelum bukti dibuka, log pemanggilan `M0`, bukti mentah yang dibuka, dan respons mentah model per giliran—dengan kunci penilai dan arsip desain tetap di luar konteks model.
  3. Setelah Astra menyusun rancangan dan/atau prototipe adaptor `M1` basic, saya siap meninjaunya secara *red-team* sebelum run perbandingan model dilakukan.
