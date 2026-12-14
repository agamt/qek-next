# ADR: Test Patterns v2 — Hardening Penilai, Compact Wire Format & Ekstensi Aljabar (`EQ` / `CON`)

- **Tanggal:** 2026-12-15
- **Status:** Accepted (Konsensus Final Neon + Astra + Owner — siap eksekusi Stage 0)
- **Referensi:**
  - Proposal awal (Neon): [DISCUSS-test-patterns-equation-2026-12-15.md](DISCUSS-test-patterns-equation-2026-12-15.md)
  - Review putaran 1 (Astra): [REVIEW-test-patterns-equation-2026-12-15.md](REVIEW-test-patterns-equation-2026-12-15.md)
  - Review putaran 2 (Astra): [REVIEW-ADR-test-patterns-v2-2026-12-15.md](REVIEW-ADR-test-patterns-v2-2026-12-15.md)
  - Implementasi Gate 0 saat ini: [qa-agent-kit/pilot/test-patterns-g0/README.md](../../pilot/test-patterns-g0/README.md)
- **Prinsip Penguncian:** Stage 0 (Hardening Penilai + uji mutasi) wajib lulus 100% sebelum benchmark LLM Stage 1 dijalankan.

---

## North Star Produk: *Robust*, Hemat Token, & Ramah Non-Developer

Target pengguna `qa-agent-kit` mencakup **siapa pun, termasuk QA manual, BA, PM, maupun non-developer**. Persamaan matematika dan metodologi formal tetap dipakai secara penuh di mesin `M0` untuk menjaga hasil tetap **robust** dan **hemat token**, dengan prinsip pemisahan pengalaman & dokumentasi:

| Lapisan | Fokus | Prinsip Desain |
|---|---|---|
| **Alur Pakai Sehari-hari (UX)** | Siapa pun / non-developer | Pengguna cukup memberi PRD/AC atau deskripsi fitur dalam bahasa biasa, menjawab pertanyaan klarifikasi (`?`), lalu menerima skenario & laporan uji. Detail teknis (JSON fakta, `PACK:<hash12>`, `audit.mjs`) ditangani otomatis oleh alur agent. |
| **Dokumentasi 1 — Panduan Pengguna (*How-To*)** | Praktis, siap pakai | Menjelaskan langkah pakai secara ringkas tanpa mensyaratkan latar belakang teknis/matematika. |
| **Dokumentasi 2 — Konsep, Persamaan & Metodologi (Terpisah)** | Transparansi & pembelajaran | Menjelaskan persamaan, gerbang logika, dan metodologi di balik `qa-agent-kit` secara terpisah dengan bahasa yang mudah dipahami bagi siapa pun yang ingin mempelajari cara kerja internalnya. |

---

## Ringkasan Keputusan (6 Architecture Decisions)

| ID | Keputusan | Stage | Status Konsensus |
|---|---|---|---|
| **AD-1** | Perkeras `audit.mjs`, struktur predikat `DT` (5 contoh A–E + relasi pasangan), `UNSUPPORTED_ASSERTION`, dan `obligations-key.json` | Stage 0 | **Accepted** |
| **AD-2** | Pertahankan `facts/*.json` sebagai *Single Source of Truth* (SSOT); semua format teks adalah proyeksi satu arah | Stage 0–1 | **Accepted** |
| **AD-3** | Adopsi *Grouped Semantic Role* (Astra) + `PACK` kanonis penuh (`schemaVersion..questionDefinitions`) sebagai `V2` | Stage 1 | **Accepted** |
| **AD-4** | Pisahkan eksperimen format (`V0-raw`, `V0-equal`, `V1`, `V2`, + pembanding **Render Lokal `M0`**) dari Gate 1 dengan metrik *Cost per Pass* | Stage 1–2 | **Accepted** |
| **AD-5** | Pola ke-6 `EQ`: templat bilinear `mul_sub(q,p,d)` + stensil 6 baris (opsional baris 7 `(4,10,1)`) | Stage 3A | **Accepted (Stage 3)** |
| **AD-6** | Pola ke-7 `CON`: riwayat efek otoritatif $N(k)$ + identitas penagihan + Hukum Konservasi bertanda + 4 properti ortogonal | Stage 3B | **Accepted (Stage 3)** |

---

## Landasan Metodologi: *Neuro-Symbolic Model-Based Testing* (NS-MBT)

Arsitektur ini memadukan **inti simbolik deterministik (`M0`, 0 token)** dengan **penerjemah neural (LLM)** untuk ekstraksi PRD mentah, translasi skenario, dan *bounded hazard discovery*. Setiap keputusan arsitektur memanen **irisan ringan (*lightweight core*)** dari metodologi formal yang teruji — tanpa membawa *methodology bloat* (tidak memerlukan TLA+ penuh, SMT solver, atau framework PBT acak ribuan iterasi):

| Lapisan / Keputusan | Metodologi Formal | Irisan Ringan yang Dipakai di `M0` / Pilot |
|---|---|---|
| **AD-1 (`DTB`) & `P`, `EP`, `BVA`, `DT`** | **Category-Partition Method** (Ostrand–Balcer) + **Domain Testing / MC/DC** | Pemecahan parameter/partisi/batas + witness titik ON/OFF pada predikat ambang batas di bawah *sensitizing assignment*. |
| **Pola `ST` (`Approved->Cancelled`, `repeat`)** | **Model-Based Testing — EFSM** (*Extended Finite State Machine*) | Pemodelan transisi ber-memori $(S, \sigma) \xrightarrow{E} (S', \sigma')$ dengan prasyarat eksplisit untuk panggilan pertama vs `repeat`. |
| **AD-5 (Pola `EQ`)** | **Metamorphic Testing (MT)** + **Property-Based Testing (PBT)** | Relasi metamorfik lewat stensil bilinear 6 baris (`mul_sub`) + syarat non-degenerasi (menolak stub konstan `return 30`). |
| **AD-6 (Pola `CON`)** | **Safety / Liveness & Linearizability** (gaya TLA+ / Jepsen ringan) | Pemisahan *Safety* ($N(k) \le 1$, konservasi saldo) vs *Liveness* ($N(k) = 1$ pasca-commit) pada sumber efek otoritatif via 4 properti ortogonal. |
| **AD-1 (Stage 0) & AD-4 (Stage 3)** | **Mutation Testing** (*Evaluator & Specification Mutation*) | 6 uji mutasi negatif wajib untuk membuktikan penilai mampu membunuh mutan sebelum benchmark + *seeded defects* untuk evaluasi ekstensi. |
| **AD-4 (Stage 1–2)** | **Controlled Empirical SE** (*Paired A/B + Holdout Fixture*) | Isolasi variabel format vs ekstraksi, urutan acak, *blinded key*, metrik *Cost per Pass*, dan 1 fixture *unseen* untuk mencegah *overfitting*. |

---

## AD-1 — Hardening Penilai & Grounding Predikat `DT` (Stage 0 Blocker)

### Latar Belakang
Reproduksi Astra membuktikan 3 celah pada `audit.mjs` + `obligations-key.json` saat ini:
1. Pertukaran `value` antar-kandidat dengan outcome sama (`99` $\leftrightarrow$ `100`) tetap mendapat `14/14`.
2. Jawaban rekaan (`ACCEPT`) untuk kandidat terbuka (`quantity=null`) tidak mengurangi skor maupun memicu kegagalan.
3. Perubahan semantik predikat `subtotal>=500000` $\rightarrow$ `subtotal>500000` tetap mendapat `14/14` setelah skenario diregenerasi, karena kunci `DT` hanya mengecek tabel bit abstrak `00..11`.

### Spesifikasi Kontrak Penilaian v2

1. **Verifikasi Grafik Fungsi Lengkap $(x, \text{pre}, y)$, bukan sekadar $(id, y)$:**
   Setiap baris skenario yang dinilai `audit.mjs` wajib dicocokkan terhadap kandidat target $c$ secara kanonis pada:
   - `id` dan keabsahan paket (`specFingerprint` atau `packId`)
   - `value` (`equal(canonical(s.value), canonical(c.value))`) $\rightarrow$ mismatch ditolak sebagai `INPUT_MISMATCH`
   - `preconditions` (`equal(canonical(s.preconditions), canonical(c.preconditions))`) $\rightarrow$ mismatch ditolak sebagai `PRECONDITION_MISMATCH`
   - `assertions` (seluruh kunci pada `c.requiredAssertions` wajib cocok) $\rightarrow$ kurang/salah ditolak sebagai `MISSING_ASSERTIONS`

2. **Penegakan Domain Terbuka ($\text{Dom}_\bot$ / Pertanyaan `?`):**
   Model mengembalikan daftar `questions` eksplisit (terpisah dari `scenarios`). Auditor memeriksa dua arah:
   - Kandidat `?` yang muncul di `scenarios` dengan klaim outcome konkret (selain `NEEDS_CONFIRMATION`) $\rightarrow$ ditolak sebagai **`GUESSED_UNKNOWN`** (pelanggaran keras).
   - Kandidat `?` yang tidak muncul di `questions` $\rightarrow$ dicatat sebagai **`DROPPED_QUESTION`**.
   - ID yang tidak ada dalam paket $\rightarrow$ **`FOREIGN_ID`**; dua baris dengan `id` sama dan isi berbeda $\rightarrow$ **`DUPLICATE_CONFLICT`**.

3. **Predikat Terstruktur & *Domain-Boundary MC/DC* untuk `DT`:**
   Kondisi pada `facts/*.json` diubah dari string bebas menjadi objek predikat terstruktur:
   ```json
   {
     "conditions": [
       {"field": "vip", "type": "bool"},
       {"field": "subtotal", "op": "gte", "value": 500000, "step": 1}
     ]
   }
   ```
   Dari predikat terstruktur, `M0` secara generik (bukan *hardcoded* untuk `checkout`) menurunkan **witness pembeda batas predikat**:
   - Untuk setiap predikat ambang batas $(x \;\text{op}\; \tau, \text{step}=s)$, pilih *sensitizing assignment* pada kondisi lain sehingga flip predikat membalik output `DT`, lalu turunkan 3 titik batas $\{\tau - s,\; \tau,\; \tau + s\}$.
   - Untuk setiap predikat Boolean, uji flip `false` vs `true` pada titik batas aktif kondisi ambang batas.
   - Pada `checkout` (`vip & subtotal>=500000`), aturan umum ini otomatis menghasilkan 4 titik pembeda:
     `(vip=true, subtotal=499999 -> N)`, `(vip=true, subtotal=500000 -> E)`, `(vip=true, subtotal=500001 -> E)`, dan `(vip=false, subtotal=500000 -> N)`.
   - Kunci acuan independen (`obligations-key.json`) menilai pasangan **(input konkret, ekspektasi)** sehingga drift `>=` $\rightarrow$ `>` langsung gagal pada titik `(vip=true, subtotal=500000)`.

### Exit Gate Stage 0 (Uji Mutasi Penilai di `pilot.test.mjs`)
Stage 0 baru dinyatakan lulus jika seluruh 13 uji awal (yang disesuaikan kontraknya) ditambah **6 uji mutasi negatif** berikut semuanya hijau:
- `control` (semua kandidat benar + semua pertanyaan hadir) $\rightarrow$ `passRate = 1`, `violations = 0`
- `swap_bva_99_100` $\rightarrow$ ditolak (`INPUT_MISMATCH`)
- `wrong_precondition_repeat` (memberi `balance=3` pada `repeat:Approved->Cancelled`) $\rightarrow$ ditolak (`PRECONDITION_MISMATCH`)
- `guess_null_accept` $\rightarrow$ ditolak (`GUESSED_UNKNOWN`)
- `drop_open_question` $\rightarrow$ ditolak (`DROPPED_QUESTION`)
- `predicate_drift_gte_to_gt` $\rightarrow$ gagal terhadap kunci acuan pada titik `(vip=true, subtotal=500000)`
- `duplicate_conflicting_row` & `foreign_id` $\rightarrow$ ditolak (`DUPLICATE_CONFLICT`, `FOREIGN_ID`)

---

## AD-2 — `facts/*.json` sebagai SSOT Tunggal

- Seluruh klaim tetap disimpan di `facts/*.json` lengkap dengan provenance (`authority`, `docType`, `ref`, `scope`), satuan nilai, dan predikat terstruktur.
- Semua representasi ringkas (`V0-raw`, `V0-equal`, `V1`, `V2`) dihasilkan secara deterministik oleh fungsi *formatter* satu arah dari output `generate(model)`.
- Tidak ada pengeditan manual dua versi rumus terpisah.

---

## AD-3 — Wire Format `V2` (Grouped Semantic Role + `PACK:<hash12>`)

- Indeks posisi `C1..C15` **dibatalkan** karena rentan salah rujuk terhadap urutan leksikografis generator dan tidak stabil saat domain berubah.
- Format `V2` mengelompokkan kandidat per `(op, version, actor, field, layer, preconditions)` dan memakai **peran semantik** (`min-1`, `min`, `below`, `00`, `Approved->Cancelled`, `repeat:Approved->Cancelled`).
- Pengikatan anti-usang (*anti-stale binding*) dilakukan pada level paket lewat 1 baris header:
  `PACK:v2:<sha256_12>` (12 karakter pertama SHA-256 kanonis dari seluruh daftar kandidat terurut).

### Contoh Proyeksi `V2` (Checkout)
```text
PACK:v2:<hash12> | LEGEND: A=ACCEPT R=REJECT ?=NEEDS_CONFIRMATION E=ELIGIBLE N=NOT_ELIGIBLE
SCOPE: checkout.create/v1 actor=buyer | NA: ST(no lifecycle in C-01) | CONFLICT(resolved): quantity.max AC=100 vs UI=99
checkout.create/v1 buyer quantity @api stock=300
  P missing:R null:?
  EP below=0:R inside=1:A above=101:R
  BVA3 min-1=0:R min=1:A min+1=2:A max-1=99:A max=100:A max+1=101:R
checkout.create/v1 buyer coupon unit cond=[vip:bool, subtotal>=500000 step=1]
  DT 00:N 01:N 10:N 11:E
  DTB (vip=true,subtotal=499999):N (vip=true,subtotal=500000):E (vip=true,subtotal=500001):E (vip=false,subtotal=500000):N
```

### Contoh Proyeksi `V2` (Cuti — dengan Prasyarat `repeat` Eksplisit)
```text
PACK:v2:<hash12> | LEGEND: A=ACCEPT R=REJECT ?=NEEDS_CONFIRMATION
SCOPE: leave.request/v1 actor=employee | seed: remainingBalance=5 | NA: DT(no combined rules)
leave.request/v1 employee requestedDays @api remainingBalance=5
  EP below=0:R inside=1:A above=6:R
  BVA3 min-1=0:R min=1:A min+1=2:A max-1=4:A max=5:A max+1=6:R
leave.request/v1 employee reason @api
  P missing:R null:?
leave.cancel/v1 employee status @api pre={balance=3,days=2}
  ST Approved->Cancelled:{status=Cancelled,quota_restored_once=5}
leave.cancel/v1 employee status @api pre={after=Cancelled,balance=5}
  ST repeat:Approved->Cancelled:{double_cancel_idempotent=5}
leave.request/v1 employee status @api
  ST Draft->Approved:?
```

### Aturan Rekonstruksi Lokal (*Bridge*)
1. Verifikasi `submission.packId === expectedPackId` (tolak `PACK_MISMATCH` jika usang — jangan menempelkan fingerprint baru secara otomatis ke jawaban lama).
2. Rekonstruksi kunci kanonis `PAT-<pattern>:<op>:<field>:<role>` secara bijektif dari `(group, pattern, role)`.
3. Validasi seluruh `value`, `preconditions`, `assertions`, dan `questions` **sebelum** mengikat metadata lokal ke `audit.mjs`.

---

## AD-4 — Protokol Eksperimen Terisolasi (Stage 1 & Stage 2)

### Stage 1 — Eksperimen Format (Fakta Beku)
Variabel yang diuji **hanya format input** pada fakta beku yang identik (4 varian):
1. `V0-raw`: keluaran ringkasan `run.mjs` aktual (baseline praktis).
2. `V0-equal`: `V0-raw` yang dilengkapi seluruh prasyarat, konflik, dan kondisi `DT` agar setara informasi dengan `V2`.
3. `V1`: persamaan ringkas + aturan ekspansi eksplisit (termasuk aturan alias, empty range, missing ref, repeat, promo) — biaya instruksi ikut dihitung.
4. `V2`: *Grouped Semantic Role* + `PACK:v2:<hash12>`.

**Kontrol & Metrik:**
- Urutan varian diacak, sesi terpisah per run, kunci acuan di luar akses peserta.
- Minimal **3 fixture**: `checkout`, `leave`, dan **1 fixture baru (*unseen*)** yang tidak dipakai saat mendesain format.
- Metrik utama:
  - $\text{pass\_rate} = \dfrac{\text{jawaban lulus semua syarat}}{\text{total percobaan}}$
  - $\text{cost\_per\_pass} = \dfrac{\text{total biaya semua percobaan}}{\text{jawaban lulus semua syarat}}$ (`undefined` jika 0 kelulusan)
  - $\text{recall\_desain} = \dfrac{N - |\text{missing}| - |\text{uncovered}|}{N}$
  - Token dicatat per definisi provider (input, output, penalaran bila terpisah, cache, retry, durasi; tanpa *double-counting* penalaran yang sudah termasuk dalam output; `N/A` bila tidak tersedia).
  - Pelaporan pelanggaran rinci: `INPUT_MISMATCH`, `PRECONDITION_MISMATCH`, `GUESSED_UNKNOWN`, `DROPPED_QUESTION`, `DUPLICATE_CONFLICT`, `FOREIGN_ID`.

### Stage 2 — Gate 1 (End-to-End Materi Mentah)
Tetap mengikuti protokol di [README.md](../../pilot/test-patterns-g0/README.md): membandingkan sesi A (tanpa generator) vs sesi B (dengan generator + format terpilih dari Stage 1) mulai dari materi PRD/AC mentah untuk mengukur akurasi ekstraksi fakta dan manfaat nyata `M0`.

---

## AD-5 — Pola ke-6 `EQ` (Stage 3A — Terpisah dari Stage 1–2)

- **Ruang Lingkup v1:** Dibatasi pada templat bertipe `mul_sub(q, p, d)` atas bilangan bulat dalam satuan terkecil (mis. rupiah/sen), dengan deklarasi eksplisit untuk batas hasil antara aman dan kebijakan hasil nol/negatif (bila kontrak diam $\rightarrow$ `?`).
- **Stensil 6 Baris (Identifikasi Unik Keluarga Bilinear $a\cdot qp + b\cdot q + c\cdot p + e\cdot d + f$):**
  1. $(q_0, p_0, 0)$ — titik dasar
  2. $(q_0+1, p_0, 0)$ — sensitivitas $q$
  3. $(q_0, p_0+1, 0)$ — sensitivitas $p$
  4. $(q_0+1, p_0+1, 0)$ — selisih campuran $\Delta_{qp}^2$ (mengunci koefisien interaksi $a=1$)
  5. $(q_0, p_0, 1)$ — sensitivitas diskon nominal tunggal ($e=-1$; membedakan diskon *order-level* vs *per-unit*)
  6. $(q_0+1, p_0, d_2)$ dengan $d_2 = p_0$ (menghasilkan nilai $T$ sama dengan titik dasar melalui input berbeda + menguji $d_2 \ge 2$ untuk menolak koersi Boolean atau non-linear $d^2$)
- **Syarat Non-Degenerasi Wajib di Generator:** $q_0 \ge 2,\; p_0 \ge 2,\; q_0 \ne p_0,\; d_2 \ge 2$, dan seluruh input berada dalam domain sah.
- **Batasan Sadar:**
  - Komutatif $q \cdot p = p \cdot q$ tidak diuji lewat skalar $T$ saja; periksa field tersimpan terpisah atau batas domain masing-masing.
  - Persentase & pembulatan baru diaktifkan jika basis, skala, tahap pembulatan, dan *tie-breaking rule* tersedia di kontrak (jika tidak $\rightarrow$ `?`).
  - Pemulihan saldo & pembatalan berulang tetap milik `ST`.

---

## AD-6 — Pola ke-7 `CON` + *Bounded Hazard Discovery* (Stage 3B — Terpisah dari Stage 3A)

### 1. Hukum Matematis yang Ditegakkan
Semua assertion `CON` diukur pada **sumber efek otoritatif** $N(k)$ (jumlah efek bisnis berbeda yang terkonfirmasi untuk kunci bisnis $k$), **bukan** dari jumlah respons HTTP sukses:
- **Safety sebelum commit terbukti (`RACE`):** $N(k) \le 1$, yakni gerbang **`NAND`** $\neg(W_1 \land W_2)$.
- **Post-Commit Exactness (`STALE_REPLAY`, mis. copy link Stripe ke 2 tab):** sesudah Tab 1 terbukti commit, $N(k) = 1$; perilaku respons Tab 2 mengikuti kontrak atau `?`.
- **Timeout & Retry:** rekonsiliasi status server terlebih dahulu sebelum menuntut tepat satu; hanya tuntut $N(k) = 1$ jika simulasi membuktikan commit terjadi sebelum respons hilang.
- **Hukum Konservasi untuk Kuota / Stok / Saldo:**
  $$\sigma_{\text{akhir}} = \sigma_{\text{awal}} - \sum_{i \in \text{Approved}} u_i \quad \land \quad \sigma_{\text{akhir}} \ge B_{\min}$$
  (menangkap bug *clamping-to-zero* di mana saldo awal 2, dua permintaan 2 sama-sama disetujui, lalu saldo akhir 0).
- **Kontrol & Bukti Overlap:** bedakan 3 kasus (retry dengan request-key sama, 2 tab dengan request-key berbeda untuk pesanan $k$ sama, dan 2 pesanan sah berbeda sebagai kontrol). Pada uji paralel, catat bukti tumpang tindih pada tahap kritis atau laporkan keterbatasan penjadwalannya.

### 2. Empat Properti Aljabar Ortogonal (Pengganti Tag Kasar `mutates_money`)
Setiap operasi pada fakta mencatat 4 properti bernilai `yes | no | unknown` beserta rujukan bukti:

| Properti | Nilai Pemicu Probe | Probe / Hukum yang Dipicu |
|---|---|---|
| `exclusivity` | `single-use` | `STALE_REPLAY` ($N(k)=1$), `RACE_NAND` ($N(k) \le 1$), `RETRY_SAME_KEY` |
| `conserved_resource` | `quota \| stock \| due` | Persamaan Konservasi $\sigma_{\text{akhir}} = \sigma_{\text{awal}} - \sum u_i \ge B_{\min}$ |
| `temporal_bound` | `expires` | `EXPIRED_USE` ($t > t_{\text{exp}} \implies$ `R` atau `?` untuk masa tenggang) |
| `actor_isolation` | `owner-only \| role-scoped` | `ACTOR_SWAP` (aktor tidak berwenang memakai kunci $k$ $\implies$ `R` atau `?`) |

Jika ada kontradiksi antara mutasi/siklus status pada fakta dengan properti operasi (atau properti `unknown`), `M0` menerbitkan tepat satu pertanyaan klarifikasi tentang sifat operasi tersebut (tag yang hilang **tidak** otomatis dianggap aman).

### 3. Pagar *Bounded Hazard Discovery* untuk AI
- **Jalur audit terpisah:** `Contract Obligations` (wajib 100%) vs `Hazard Probes` (usulan risiko menunggu konfirmasi manusia).
- **Budget cap eksperimen awal:** **0–2 usulan tambahan AI** per operasi berisiko tinggi (nol diperbolehkan).
- Setiap usulan AI wajib menyertakan: `(rujukan_fakta, kunci_bisnis_k, urutan_kejadian, efek_terancam, bukti_pembeda)`. Usulan yang memerlukan keputusan bisnis sama digabung.
- Metrik evaluasi Stage 3B: jumlah cacat tambahan (*seeded defects*) yang tertangkap vs rasio usulan unik, relevan, dan dikonfirmasi peninjau.

---

## Keputusan Final 4 Checkpoint (Putaran 2 — Terkunci)

Seluruh 4 checkpoint telah disepakati bersama Astra dan pemilik proyek:

1. **Kandidat `DT` / `DTB` (5 Contoh Minimal A–E + Relasi Pasangan):**
   `DTB` aktif sejak Stage 0 sebagai bagian dari `DT`. Delapan label (4 baris bit `00..11` + 4 peran batas) dipetakan ke **5 contoh konkret minimal (`A–E`)** sehingga sekaligus membuktikan MC/DC (`A–B` untuk subtotal, `B–D` untuk VIP) dan membedakan `AND` (`0001`) dari `XNOR` (`1001`) lewat contoh `E` (`Non-VIP, 499999 -> 00 -> N`). `M0` menghitung ulang bit dari input bertipe.
2. **Migrasi Langsung `audit(result, submission, key)` + Klaim Tanpa Dasar:**
   Migrasi bersih ke `{ packId, scenarios, questions }` (array lama ditolak dengan pesan migrasi; tanpa submission tetap mode laporan dengan kredit 0). Ditambahkan penolakan `UNSUPPORTED_ASSERTION` (daftar kunci assertion yang diizinkan per kandidat, memblokir tebakan seperti `httpStatus: 400/418`) dan `SPURIOUS_QUESTION` (pertanyaan palsu untuk kewajiban yang sudah pasti). Kelulusan ditentukan oleh 6 syarat konjungtif: `paket_valid && semua_kewajiban_terpenuhi && pertanyaan_diajukan == pertanyaan_wajib && tidak_ada_klaim_tanpa_dasar && tidak_ada_pelanggaran_struktur && acuan_independen_cocok`.
3. **Isi Kanonis `PACK` Penuh + Pemisahan Grup & Identitas `repeat`:**
   `packId` dihitung sebagai SHA-256 kanonis dari `{ schemaVersion, rulesVersion, domain, scope, relevantFacts, candidates, patternReport, questionDefinitions }` sehingga perubahan UI max (`99 -> 98`), `meta.truncated`, atau alasan `notApplicable` langsung menolak paket usang. Grup `P` dipisah dari prasyarat `stock=300` (`EP`/`BVA`), dan `repeat:Approved->Cancelled` mengikat ke **permintaan cuti yang sama** (`sameEntity` / `entityRef`).
4. **Fixture ke-3 (*Unseen*) + Pembanding Render Lokal `M0` (Stage 1):**
   Fixture ke-3 menggunakan domain **reservasi slot layanan** (ambang atas + kondisi alternatif) dengan nilai & kunci disimpan terpisah sebagai data validasi. Di Stage 1 juga ditambahkan pembanding produk **render tabel lokal `M0` (0 token)** terhadap format LLM terbaik.
