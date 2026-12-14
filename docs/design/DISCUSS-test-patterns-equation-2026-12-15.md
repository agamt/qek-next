# Proposal Diskusi: Representasi Persamaan & Gerbang Logika untuk Test Patterns (`qa-agent-kit`)

- **Tanggal:** 2026-12-15
- **Status:** Draft Hipotesis untuk Review Silang (Neon $\rightarrow$ Astra)
- **Konteks Kode Saat Ini:** `qa-agent-kit/pilot/test-patterns-g0/` (`catalog.json`, `generate.mjs`, `audit.mjs`, `run.mjs`, `facts/checkout.facts.json`, `facts/leave.facts.json`)
- **Catatan Isolasi:** Dokumen ini belum mengubah file apa pun di dalam `qa-agent-kit/`. Semua angka baseline diukur dari keluaran aktual `pilot/test-patterns-g0`.

---

## 1. Masalah & Hipotesis Awal

Di `pilot/test-patterns-g0`, generator deterministik (`M0`) sudah membuktikan bahwa 5 pola uji (`P`, `EP`, `BVA`, `DT`, `ST`) dapat diturunkan secara lokal tanpa LLM dan mencapai 100% acuan (`14/14` di `checkout`, `13/13` di `leave`).

Namun, keluaran ringkasan teksnya (`node run.mjs <domain>`) masih relatif boros karakter/token karena:
- `patternReport` membuang objek `proof` bersarang penuh ke baris pertama.
- Prefix ID (`PAT-BVA3:checkout.create:quantity:...`) dan objek JSON (`{"outcome":"ACCEPT"}`) berulang di setiap baris.
- Belum ada pola khusus untuk aturan bisnis berbasis **persamaan/rumus antar-variabel** (analogi: *"hasil akhirnya 30, tapi di baliknya ada banyak permutasi cara mendapatkannya"*).
- Belum ada mekanisme terarah (sekaligus terbatasi) untuk mendorong AI menemukan **blind-spot / edge case yang sering luput dari manusia** — misalnya pola **multi-tab / replay / concurrent consumption** (contoh: menyalin link checkout Stripe ke 2 tab lalu membayar di tab 1 dan tab 2; transaksi hanya boleh berhasil 1x dan pembayaran kedua ditolak/tidak menagih ulang).

**Hipotesis yang ingin diuji bersama Astra:**
> Jika test pattern dan hasil ekspansinya direpresentasikan memakai **notasi persamaan matematika & gerbang logika berbasis ASCII** (bukan JSON/teks verbose), maka:
> 1. Konsumsi token input ke AI turun drastis tanpa mengorbankan pemahaman AI.
> 2. Determinisme dan auditabilitas `M0` tetap terjaga (AI tidak disuruh menebak-nebak permutasi kritis).
> 3. Kita dapat memperluas cakupan ke **pola ke-6 (`EQ`: Equation / Algebraic Invariant)** untuk aturan perhitungan bisnis, dan **pola ke-7 (`CON`: Concurrency / Stale-Replay / Single-Use)** dengan **batasan eksplorasi (*Bounded Hazard Discovery*)** agar AI proaktif menemukan edge case tak terpikirkan tanpa berhalusinasi.

---

## 2. Desain Gabungan (4 Pilar Terintegrasi)

Proposal ini menggabungkan empat gagasan menjadi satu arsitektur utuh:

```mermaid
flowchart LR
  PRD["PRD / AC / Source"] -->|"Ekstraksi fakta + provenance + capability tags"| F["Fakta Terstruktur<br/>(tetap strict provenance)"]
  F -->|"M0 (0 token)"| G["Generator Deterministik<br/>(P, EP, BVA, DT, ST + EQ + CON)"]
  G -->|"Compact Wire Format<br/>(Persamaan + Vektor ASCII + Hazard Triggers)"| AI["LLM Penerjemah Skenario<br/>+ Bounded Edge-Case Discovery"]
  G -->|"Local Map<br/>(C1..Cn -> Full ID + sha256)"| A["Auditor Lokal<br/>(audit.mjs)"]
  AI -->|"Contract Scenarios + Blind-Spot Probes (?)"| A
```

### Pilar 1 — Arsitektur Hibrida (`M0` Ekspansi, AI Translasi)

Ada dua cara memakai persamaan untuk hemat token:
- **Opsi A (Equation-Only ke AI):** Kirim hanya rumus ringkas (mis. `qty: int[1..100]:BVA3`), biarkan AI mengekspansi sendiri titik-titiknya.
  - *Risiko:* Input sangat kecil, tetapi berpotensi menggeser biaya ke *reasoning token*, membuka peluang *silent drop* pada model kecil (`M1`), dan membuat permutasi tidak deterministik antar-model.
- **Opsi B (Hybrid — Direkomendasikan):** Tetap lakukan ekspansi di skrip lokal `M0` (0 token), lalu kirim hasilnya ke AI dalam **Compact Wire Format** (persamaan sumber + vektor titik hasil ekspansi dalam notasi ASCII padat).
  - *Keunggulan:* Input tetap sangat irit, tetapi AI tidak perlu berhitung ulang dan seluruh ekspektasi (`A`/`R`/`?`) tetap terkunci secara deterministik.

**Prinsip Tokenizer (Penting):**
Gunakan **operator ASCII** (`&`, `|`, `!`, `>=`, `..`, `->`, `?`, `^2`), **bukan** simbol Unicode matematika (`∧`, `∨`, `¬`, `≥`, `∈`, `→`) atau LaTeX. Operator ASCII umumnya bernilai 1 token dan natif di hampir semua tokenizer LLM karena dominan di korpus kode program.

---

### Pilar 2 — Compact Wire Format (Persamaan + Vektor Padat)

#### Kamus 1-Baris (Legend) yang ikut dikirim di header
```text
LEGEND: A=ACCEPT R=REJECT ?=NEEDS_CONFIRMATION E=ELIGIBLE N=NOT_ELIGIBLE miss=missing rep=repeat_idempotent
```

#### Pemetaan 5 Pola V1 ke Persamaan & Vektor
| Pola | Makna Matematis / Gerbang Logika | Contoh Notasi Compact |
|---|---|---|
| `P` (Presence) | Logika 3-nilai Kleene (`1`, `0`, `?`) + `NOT` | `P(C14:miss=R, C15:null=?)` |
| `EP` (Equivalence) | Partisi himpunan terhadap $f(x)=(x \ge a)\land(x \le b)$ | `EP(C11:0=R, C12:1=A, C13:101=R)` |
| `BVA` (Boundary) | Operator tetangga $\{a-s,a,a+s,b-s,b,b+s\}$ + alias | `BVA3(C1:0=R, C2:1=A, C3:2=A, C4:99=A, C5:100=A, C6:101=R)` |
| `DT` (Decision Table) | Tabel kebenaran / fungsi Boolean $f:\{0,1\}^k \to Y$ | `DT[vip & sub>=500k](C7:00=N, C8:01=N, C9:10=N, C10:11=E)` |
| `ST` (State Transition) | FSM $\delta(S,E,\sigma) \to (S',\sigma')$ + idempotensi $T^2=T$ | `ST(C11:Approved->Cancelled{status=Cancelled,quota_restored_once=5}, C12:rep{double_cancel_idempotent=5}, C13:Draft->Approved=?)` |

#### Perbandingan Konkret pada 2 Fixture Aktual

**1. Fixture `checkout`**
- **Baseline `node run.mjs checkout`:** **1.698 karakter** (tanpa baris baru), 16 baris.
- **Draft Compact Wire Format (Hybrid Opsi B):**
```text
LEGEND: A=ACCEPT R=REJECT ?=NEEDS_CONFIRMATION E=ELIGIBLE N=NOT_ELIGIBLE
SCOPE: checkout.create v1 actor=buyer | NA: ST(no lifecycle in C-01) | CONFLICT(resolved): qty.max AC=100 vs UI=99
qty @api [req & null? & Z[1..100] stock=300]:
  P(C14:miss=R, C15:null=?)
  EP(C11:<1:0=R, C12:in:1=A, C13:>100:101=R)
  BVA3(C1:min-1:0=R, C2:min:1=A, C3:min+1:2=A, C4:max-1:99=A, C5:max:100=A, C6:max+1:101=R)
coupon unit [vip & subtotal>=500000]:
  DT(C7:00=N, C8:01=N, C9:10=N, C10:11=E)
```
Total: **471 karakter** tanpa baris baru (turun **72,3%** dari 1.698 karakter) dengan **seluruh 14 kandidat + 1 pertanyaan terbuka + konflik sumber + layer + role BVA/EP + short handle `C1..C15`** tetap utuh.

**2. Fixture `leave`**
- **Baseline `node run.mjs leave`:** **1.321 karakter** (tanpa baris baru), 15 baris.
- **Draft Compact Wire Format (Hybrid Opsi B):**
```text
LEGEND: A=ACCEPT R=REJECT ?=NEEDS_CONFIRMATION rep=repeat_idempotent
SCOPE: leave.request v1 actor=employee | seed: remainingBalance=5 | NA: DT(no combined rules)
requestedDays @api [Z[1..remainingBalance]]:
  EP(C7:<1:0=R, C8:in:1=A, C9:>5:6=R)
  BVA3(C1:min-1:0=R, C2:min:1=A, C3:min+1:2=A, C4:max-1:4=A, C5:max:5=A, C6:max+1:6=R)
reason @api [req & null?]:
  P(C10:miss=R, C11:null=?)
status @api [op=leave.cancel pre:{balance=3,days=2}]:
  ST(C12:Approved->Cancelled{status=Cancelled,quota_restored_once=5}, C13:rep:Approved->Cancelled{double_cancel_idempotent=5})
status @api [op=leave.request]:
  ST(C14:Draft->Approved=?)
```
Total: **618 karakter** tanpa baris baru (turun **53,2%** dari 1.321 karakter).

**Catatan Traceability (`specFingerprint`):**
Agar tidak mengirim hash SHA-256 64-karakter $\times N$ kandidat ke AI, generator lokal dapat menyimpan peta sementara di memori/file lokal:
`C1 -> { id: "PAT-BVA3:checkout.create:quantity:min-1", specFingerprint: "..." }`.
Saat AI mengembalikan skenario dengan tag `C1`, *bridge* lokal memetakan balik `C1` ke ID penuh + `specFingerprint` sesi tersebut sebelum masuk ke `audit.mjs`. (Kelemahan & risiko pendekatan ini masuk ke daftar pertanyaan untuk Astra di Bagian 5.)

---

### Pilar 3 — Pola Uji ke-6: `EQ` (*Equation / Algebraic Invariant*, Analogi "Hasil = 30")

Untuk aturan bisnis berbasis perhitungan antar-variabel (harga total, diskon, pajak, mutasi saldo/kuota), ruang permutasi yang menghasilkan nilai tertentu (mis. `30`) memang tak terhingga.

Alih-alih meminta AI memilih permutasi secara bebas, pola `EQ` menurunkan **himpunan kecil permutasi pembunuh bug (*algebraic probes*)** dari struktur persamaan secara deterministik:

Misalkan kontrak menyatakan persamaan:
$$T = q \cdot p - d$$

| Probe Aljabar | Makna Matematis | Contoh Nilai (target ilustratif) | Bug yang Ditangkap |
|---|---|---|---|
| `ZERO_IDENTITY` | Elemen netral ($d=0$ atau $q=0$) | $q=3, p=10, d=0 \implies T=30$ | Salah default diskon/qty kosong |
| `SKEWED_FACTORS` | Faktor asimetris ($q=1$ vs $p=1$) | $(1 \times 30) - 0$ vs $(30 \times 1) - 0$ | Bug *unit price* tertukar *line total* |
| `EXACT_CANCEL` | Pengurangan tepat nol ($d = q \cdot p$) | $q=3, p=10, d=30 \implies T=0$ | Diskon 100% dianggap error/invalid |
| `UNDERFLOW_BOUND` | Melewati nol ($d > q \cdot p$) | $q=3, p=10, d=31 \implies ?$ | Apakah boleh negatif, di-clamp ke `0`, atau `REJECT`? Otomatis `?` bila kontrak diam |
| `ROUNDING` | Pembagian / persen tak bulat | $p=100, d=33.33\%$ | Pembulatan *floor* / *ceil* / *half-up* yang tidak disepakati (`?`) |
| `ROUNDTRIP_INV` | Invers & idempotensi ($f^{-1}(f(x))=x$) | `apply(2)` lalu `cancel(2)` $\implies \Delta=0$; ulangi `cancel(2)` $\implies \Delta=0$ | Saldo bocor atau ter-refund dua kali |

Dengan `EQ`, analogi *"hasil 30 dengan banyak permutasi"* menjadi **terbatas, sistematis, dan bisa diaudit**, sekaligus otomatis memunculkan pertanyaan terbuka (`?`) pada celah kontrak yang sering terlewat (underflow & pembulatan).

---

### Pilar 4 — Pola Uji ke-7: `CON` (*Single-Use / Stale-Replay / Concurrency*) + *Bounded Edge-Case Discovery*

Banyak bug paling mahal di produksi justru muncul dari **perilaku nyata pengguna yang sering luput dari pikiran manusia saat menulis PRD/AC**.

**Contoh Kasus Nyata (Generalizable Pattern):**
> User membuka halaman pembayaran Stripe, menyalin URL checkout ke tab kedua. Di Tab 1 user menyelesaikan pembayaran (berhasil). Lalu di Tab 2 (yang masih menampilkan halaman bayar yang sama), user menekan bayar lagi. Harusnya hanya transaksi pertama yang berhasil/tercatat, dan upaya kedua ditolak (atau tidak menimbulkan *double-charge*).

Pola ini **bukan khusus Stripe**, melainkan berlaku lintas aplikasi setiap kali ada **sumber daya/aksi sekali-pakai atau terbatas**:
- Payment link / checkout (anti *double-charge*)
- Kupon / voucher sekali pakai dibuka di 2 tab (anti *double-redeem*)
- Stok sisa 1 / kuota cuti sisa 2 diajukan di 2 tab bersamaan (anti *oversell* / saldo minus)
- Approval/reject dokumen oleh 2 admin dari snapshot lama (anti *state corruption*)
- OTP / magic link / reset-password link dibuka dua kali (anti *token reuse*)

#### Pemetaan ke Matematika & Gerbang Logika
Secara matematis, pola ini adalah **One-Shot Latch / Mutual Exclusion (`XOR` Gate)** atas dua eksekusi $E_1(k), E_2(k)$ terhadap resource/token/kunci yang sama $k$:

$$\neg(W_1 \land W_2) \quad \text{dan jika minimal satu sah: } W_1 \oplus W_2$$
$$\text{Effect}(E_1(k), E_2(k)) = \text{Effect}(E_1(k)) \quad (\text{bukan } 2\times)$$

Tiga variasi probe deterministik di dalam pola `CON`:
| Probe `CON` | Skenario Matematis | Notasi Compact |
|---|---|---|
| `STALE_REPLAY` | Tab 1 & Tab 2 baca $S_0$; Tab 1 commit ($S_0 \to S_1$); Tab 2 submit pakai snapshot $S_0$ | `CON:stale(tab1:S0->S1=A, tab2@S0:commit=R|idemp, effect=1x)` |
| `RACE_XOR` | Tab 1 & Tab 2 submit paralel ($t_1 \approx t_2$) pada kunci/kuota sama | `CON:race(E1||E2 => W1^W2, effect<=1x)` |
| `RETRY_TIMEOUT` | Request 1 sukses di server tapi timeout di klien; klien kirim ulang dengan kunci sama | `CON:retry(E1_timeout, E2_sameKey => effect=1x)` |

#### Bagaimana Mengarahkan AI Menemukan Blind-Spot **SEKALIGUS** Membatasinya (*Guardrails*)
Kalau AI dibebaskan mencari *"edge case tak terpikirkan"* tanpa pagar, AI akan memboroskan token dan mengarang skenario tidak relevan (misal tes *double-charge* di halaman statis). Maka dipakai 4 pagar ketat:

1. **Capability-Triggered (Hanya Aktif Jika Ada Sifat Risiko):**
   Probe `CON` dan *hazard discovery* **hanya dipicu** bila operasi pada fakta memiliki tag kapabilitas tertentu:
   - `mutates_money` / `single_use_link` $\rightarrow$ wajib `STALE_REPLAY`, `RACE_XOR`, `RETRY_TIMEOUT`
   - `consumes_quota` / `limited_stock` $\rightarrow$ wajib `STALE_REPLAY` & `RACE_XOR` (invariant `balance >= 0` / `stock >= 0`)
   - `has_expiry` (payment link / OTP) $\rightarrow$ wajib `EXPIRED_USE` ($t > t_{\text{exp}} \implies$ `R`)
   - `owns_resource` / `multi_actor` $\rightarrow$ wajib `ACTOR_SWAP` (link/ID milik aktor A dicoba aktor B $\implies$ `R`/`?`)
   - Operasi *read-only* murni $\rightarrow$ **0 probe mutasi/concurrency** (hemat token).
2. **Budget Cap Eksplorasi:**
   Di luar probe deterministik `M0`, jika AI diminta mengusulkan *blind-spot* tambahan, dibatasi maksimal **2–3 kandidat** per operasi berisiko tinggi dan setiap usulan wajib menyebut **invariant yang terancam** (bukan skenario generik).
3. **Pisahkan *Universal Invariant* vs *Perilaku UX/API (`?`)*:**
   AI **dilarang** mengarang ekspektasi kontrak yang tidak tertulis (fail-closed):
   - **Invariant keras** (boleh langsung dikunci): `transactions_succeeded == 1` (gerbang `XOR`), `charge_count <= 1`, `remainingBalance >= 0`.
   - **Respon/UX spesifik** jika PRD diam: wajib diberi `?` (`NEEDS_CONFIRMATION`) — misal apakah Tab 2 mendapat pesan error (`REJECT / already paid`) atau dialihkan ke halaman struk sukses tanpa menagih ulang (`IDEMPOTENT_REDIRECT`).
4. **Jalur Audit Terpisah:**
   Di `audit.mjs`, pisahkan:
   - **`Contract Obligations`** (kewajiban keras dari kontrak terkonfirmasi — gagal 1 assertion = gagal kredit).
   - **`Hazard / Blind-Spot Probes`** (usulan risiko dari `CON` / AI — masuk daftar konfirmasi manusia terlebih dahulu; begitu dikonfirmasi, baru naik kelas menjadi `Contract Obligations`).

---

## 3. Batasan & Risiko yang Sudah Teridentifikasi

1. **Celah Translasi (Natural Language $\rightarrow$ Persamaan):** Persamaan menghilangkan kesalahan hitung, tetapi tidak otomatis mencegah salah tafsir saat mengekstrak PRD menjadi rumus (mis. "minimal 500rb" ditulis `>` bukan `>=`). Karena itu, *provenance* per klaim (`authority`, `docType`, `ref`) **tidak boleh** dikorbankan di lapisan fakta mentah.
2. **Kompresi Input vs *Reasoning Token*:** Jika notasi terlalu padat atau terlalu banyak singkatan, model mungkin menghabiskan lebih banyak *thinking token* untuk men-decode, sehingga *total token* (input + reasoning + output) tidak sehemat perkiraan awal.
3. **Risiko *Short Handle* (`C1..C15`):** AI bisa tertukar angka handle (`C4` tertulis `C5`) kalau satu prompt terlalu panjang. Bandingkan dengan ID semantik pendek seperti `qty.bva.99` yang sedikit lebih panjang tetapi lebih tahan salah-tunjuk (*self-describing*).
4. **Domain di Luar Aljabar Statis:** Sebagian *concurrency/replay* bisa ditangkap lewat gerbang `XOR` dan *stale-snapshot* (`CON`), tetapi bug timing halus (network jitter, eventual consistency antar-microservice, UX visual) tetap memerlukan verifikasi di level integrasi/E2E dan tidak cukup diselesaikan hanya dengan logika Boolean statis.
5. **Risiko *Noise / False-Positive* dari *Blind-Spot Discovery*:** Jika *capability tags* terlalu longgar, AI bisa membanjiri daftar `?` (`NEEDS_CONFIRMATION`) dengan edge case yang berlebihan sehingga melelahkan peninjau manusia dan memboroskan output token.

---

## 4. Rencana Eksperimen A/B (Sebelum Mengubah `qa-agent-kit`)

Agar keputusan berbasis bukti, kita bisa menjalankan mikro-eksperimen pada fixture `checkout` + `leave`:

| Varian | Format yang Diberikan ke AI | Siapa yang Ekspansi Titik Uji? |
|---|---|---|
| **V0 (Baseline)** | Keluaran `node run.mjs` saat ini (1.698 / 1.321 karakter) | `M0` lokal |
| **V1 (Equation-Only / Opsi A)** | Hanya persamaan ringkas (~120–180 karakter) | AI sendiri |
| **V2 (Hybrid Compact / Opsi B)** | Persamaan + vektor hasil `M0` (471 / 618 karakter tanpa baris baru) | `M0` lokal |

**Metrik Penilaian (Offline via `audit.mjs` + log token):**
1. **Total token aktual** = `input_tokens + reasoning_tokens + output_tokens` (bukan sekadar karakter).
2. **Assertion Recall** = jumlah `reference.missing` & `reference.uncovered` di `audit.mjs` (target: `0`).
3. **Question Discipline** = apakah `null=?` dan `Draft->Approved=?` tetap ditandai terbuka, bukan ditebak AI.
4. **Cross-Model Robustness** = hasil konsisten di model murah/kecil (`M1`) dan model standar/besar (`M2`/`M3`).

---

## 5. Pertanyaan Kritis untuk GPT Astra

Mohon kritik keras (*adversarial review*) pada 6 poin berikut:

1. **Opsi A vs Opsi B (V1 vs V2):** Menurutmu apakah V1 (*Equation-Only*, AI ekspansi sendiri) layak diuji sebagai pembanding, atau sudah pasti gagal di model kecil (`M1`) pada kasus *edge case* seperti `empty range` (`min > max`), `alias BVA`, dan `double cancel`?
2. **Short Handle (`C1..C15`) vs Semantic Short ID (`qty:bva:99`):** Mana yang lebih aman terhadap kesalahan pemetaan saat AI menghasilkan skenario dan mengembalikannya ke `audit.mjs`? Apakah risiko tertukar index `C1..C15` lebih mahal daripada penghematan ~150 karakter?
3. **Total Token Reality Check:** Apakah pengurangan 53–72% karakter input di V2 benar-benar menguntungkan secara *end-to-end token*, atau `LEGEND` + format vektor justru memicu overhead penalaran (*reasoning tokens*)?
4. **Staging / Isolasi Gate 1:** Apakah sebaiknya **Pilar 1–2 (Compact Wire Format)** diuji terpisah dari **Pilar 3 (`EQ`) & Pilar 4 (`CON`)** agar Gate 1 tidak mencampur banyak variabel sekaligus — atau justru `EQ`/`CON` penting langsung masuk sebagai bukti nilai tambah?
5. **Batas Aman Pola `EQ` (Analogi "Hasil = 30"):** Jika `EQ` dibangun nanti, batasan gramatika apa yang paling sehat untuk v1 (misal: hanya ekspresi aritmetika linear `a*b +/- c` + `clamp/underflow` + `rounding` + `roundtrip`) agar tidak melebar menjadi *SMT solver* yang over-engineered?
6. **Lapisan Fakta Tetap JSON vs DSL Persamaan:** Dalam proposal ini, file `facts/*.json` tetap terstruktur untuk menjaga *provenance* & deteksi konflik per klaim, sementara notasi persamaan dipakai sebagai *wire format* output ke AI (dan opsional untuk menulis ekspresi `DT`/`EQ` di dalam fakta). Apakah pemisahan ini sudah tepat, atau kamu melihat alasan kuat untuk menjadikan persamaan sebagai bahasa input fakta juga?
7. **Pola `CON` (Stripe 2-Tab / `XOR` Gate) — Deterministik di `M0` vs Guided Prompt di AI:** Untuk menangkap kasus seperti copy-link checkout ke 2 tab, apakah lebih efektif dijadikan **katalog pola deterministik `CON` yang dipicu oleh *capability tags*** (`mutates_money`, `consumes_quota`, `single_use_link`), atau dikombinasikan dengan jatah 2–3 *blind-spot probes* oleh AI? Bagaimana mencegah *tag* itu terlewat saat ekstraksi fakta dari PRD?
8. **Pagar Anti-Noise pada *Bounded Edge-Case Discovery*:** Apakah pemisahan *Universal Invariant* (`charge_count <= 1`) vs *Perilaku UX/API* (`?` / `NEEDS_CONFIRMATION`) + jalur audit terpisah (`Contract Obligations` vs `Hazard Probes`) sudah cukup mencegah AI mengarang ekspektasi sekaligus mencegah banjir pertanyaan palsu?
