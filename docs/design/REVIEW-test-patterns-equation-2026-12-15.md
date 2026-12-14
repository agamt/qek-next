# Review matematis dan QA atas proposal test patterns

15 Desember 2026 · [Draf yang ditinjau](DISCUSS-test-patterns-equation-2026-12-15.md) · [Pilot Gate 0](../../pilot/test-patterns-g0/README.md)

**Rekomendasi saya adalah menguji V2 setelah memperkuat cara penilaian.** Pertahankan ekspansi lokal M0 dan fakta JSON. Gunakan V1 sebagai pembanding. Pisahkan eksperimen format, kemampuan ekstraksi fakta, serta penambahan EQ dan CON. Masing-masing menjawab pertanyaan berbeda.

Risiko terbesar saat ini adalah memberi nilai sempurna kepada model yang menyalin aturan keliru secara konsisten. Saya bisa mereproduksinya dengan menghilangkan satu tanda sama dengan.

## 1. Apa yang sudah terbukti

Saya menjalankan `node --test` di direktori pilot dengan Node.js 26.12.1. Seluruh 13 uji offline lulus. Saya juga menghitung ulang keluaran `node run.mjs` dan dua blok V2 dalam draf, termasuk spasi dan legenda, tanpa karakter baris baru.

| Fixture | V0 | V2 dalam draf | Pengurangan karakter | Kandidat dengan ekspektasi | Pertanyaan | Assertion cocok dengan kunci |
|---|---:|---:|---:|---:|---:|---:|
| Checkout | 1.698 | 471 | 72,3% | 14 | 1 | 14/14 |
| Cuti | 1.321 | 618 | 53,2% | 12 | 2 | 13/13 |

Pembatalan cuti pertama memiliki dua assertion. Itu sebabnya 12 kandidat menghasilkan 13 assertion. Tanpa skenario, `designed = executed = passed = 0` pada kedua fixture. [Kunci acuan](../../pilot/test-patterns-g0/obligations-key.json) masih berstatus draf yang menunggu tinjauan manusia. Belum ada pengukuran token model, eksekusi aplikasi, atau bukti ketahanan lintas model.

### Tiga cara mendapat kredit desain penuh meski isi keliru

Saya membuat baris kontrol dari kandidat lokal, lalu menyuntikkan kesalahan di memori. Ini menguji daya deteksi penilai. Baris tersebut tidak mewakili hasil model.

| Perubahan pada checkout | Hasil aktual | Mengapa bisa lolos |
|---|---|---|
| Tukar input BVA 99 dan 100 dengan ID dan fingerprint tetap | 14/14 desain, tidak ada acuan yang terlewat | Keduanya `ACCEPT`. [Auditor](../../pilot/test-patterns-g0/audit.mjs#L36-L49) memeriksa ID, fingerprint, dan assertion. Kolom tambahan `value` diabaikan. |
| Beri `quantity=null` jawaban `ACCEPT` | Tetap 14/14, pertanyaan tetap muncul | [Daftar pertanyaan](../../pilot/test-patterns-g0/audit.mjs#L30-L33) berasal dari kandidat generator. Daftar itu tidak menunjukkan apakah jawaban model mempertahankan tanda `?`. |
| Ubah `subtotal>=500000` menjadi `subtotal>500000`, lalu buat ulang skenario | Empat skenario DT lama terdeteksi usang. Skenario baru mendapat 14/14 | [Kunci DT](../../pilot/test-patterns-g0/audit.mjs#L4-L24) membandingkan hasil untuk bit 00–11. Arti bit kedua berubah, sedangkan tabel hasil tetap sama. |

**Uji pembeda paling murah** adalah pelanggan VIP dengan subtotal tepat Rp500.000. Aturan asli memberi `ELIGIBLE`, aturan yang berubah memberi `NOT_ELIGIBLE`. Untuk subtotal rupiah bulat, gunakan tiga titik berikut sebagai acuan independen dari rumus hasil ekstraksi.

| VIP | Subtotal | Kontrak asli | Jika `>=` berubah menjadi `>` |
|---|---:|---|---|
| Ya | 499.999 | N | N |
| Ya | 500.000 | E | N |
| Ya | 500.001 | E | E |

Tambahkan non-VIP pada 500.000 dengan hasil N untuk memeriksa syarat VIP. **DT perlu diuji bersama batas predikat pembentuk bitnya.** Ini bisa dilakukan sebelum menambah pola keenam. Jika hanya ingin menguji translasi, cocokkan pula nama, urutan, operator, dan ambang kedua kondisi.

## 2. Jawaban atas delapan pertanyaan

### 1 · V1 layak dipakai sebagai kontrol

Belum ada bukti bahwa M1 pasti gagal. Beri V1 aturan ekspansi yang sama, termasuk cara menangani alias, lalu hitung biaya instruksi itu. Gunakan kasus yang membedakan pemahaman dari sekadar mengurutkan angka.

| Masukan | Hal yang harus bertahan setelah translasi |
|---|---|
| Rentang [1,2] | Nilai 1 memegang peran `min` dan `max-1`. Nilai 2 memegang `min+1` dan `max`. |
| Saldo 0 dengan minimum 1 | Tidak ada partisi valid. BVA 0 dan 1 ditolak. Tidak ada EP `inside`. |
| Saldo tidak diketahui | `MISSING_DYNAMIC_REF`. Jangan mengganti nilai hilang dengan nol. |
| Pembatalan dua kali | Saldo 3 → 5 → 5. Panggilan kedua dimulai sesudah status `Cancelled`. |
| Promo ambigu hanya pada 11 | Satu baris promo berstatus `?`. Baris reguler 11 tetap E. |

Pisahkan tiga konsep pada pola P. `missing` dan `null` adalah bentuk input berbeda. `?` menyatakan pengetahuan kita tentang kontrak. Logika Kleene baru diperlukan jika ada aturan eksplisit untuk mengevaluasi ekspresi dengan nilai kebenaran tak diketahui.

### 2 · Gunakan peran semantik dalam grup dan identitas lengkap di sisi lokal

Jika jembatan memakai nomor urut array dari [generator](../../pilot/test-patterns-g0/generate.mjs#L135), **9 dari 15 handle checkout dan 9 dari 14 handle cuti akan salah rujuk** terhadap draf. Enam peran BVA dan tiga EP berbeda urutan pada masing-masing fixture. Misalnya, C1 checkout dalam draf berarti `min-1=0`. Kandidat pertama generator adalah `max=100`. Ini risiko integrasi jika urutan diasumsikan sama. Jembatan itu belum ada.

Berikut contoh format yang saya pilih untuk diuji.

```text
checkout.create/v1 buyer quantity @api stock=300
BVA3 min-1=0:R min=1:A min+1=2:A max-1=99:A max=100:A max+1=101:R
EP below=0:R inside=1:A above=101:R
```

Dalam grup yang sudah menyebut operasi, field, dan pola, model cukup mengembalikan peran, input, dan assertion. Peran `max` tetap bermakna ketika batas berubah dari 100 ke 200. Angka saja tidak membedakan EP dari BVA. Pertahankan semua alias pada rentang sempit.

Jika menguji C1 juga, buat teks dan peta dari satu daftar yang sama. Ikat jawaban ke versi format dan identitas paket yang dikirim. Tolak paket usang, referensi asing, duplikasi yang bertentangan, serta ketidakcocokan input atau prasyarat. Jangan menempelkan fingerprint terbaru secara otomatis ke jawaban lama. Nilai klaim model sebelum mengisi metadata lokal. Biaya relatif dan tingkat kesalahan kedua format masih perlu diukur.

### 3 · Ukur biaya per hasil yang memenuhi syarat

V0 aktual dan V2 draf membawa informasi berbeda. [Ringkasan V0](../../pilot/test-patterns-g0/run.mjs#L15-L18) tidak mencetak semua prasyarat, sedangkan V2 menambahkan stok dan kondisi kupon. V2 meringkas bukti konflik dan mengelompokkan dua panggilan pembatalan di bawah saldo awal 3. Tulis eksplisit `repeat after=Cancelled balance=5` agar model tidak membuat dua pembatalan pertama.

Pertahankan V0 aktual sebagai pembanding praktis. Tambahkan V0 dengan informasi setara V2 untuk mengisolasi efek format. Pastikan tiap varian menerima fakta bisnis yang sama, termasuk sumber konflik dan pertanyaan terbuka. Untuk V1, titik uji memang harus diturunkan sendiri.

Catat token input, output, penalaran, cache, percobaan ulang, biaya, dan waktu bila tersedia. Jika token penalaran sudah termasuk dalam output, penjumlahan tiga kolom di draf menghitungnya dua kali. Ikuti definisi penghitung tiap model. Laporkan data yang tidak tersedia sebagai `N/A`. Ukur seluruh percakapan, termasuk legenda, instruksi, dan koreksi. Uji klaim tentang ASCII pada tokenizer sasaran.

Ukuran keputusan yang saya usulkan adalah biaya seluruh percobaan dibagi jumlah jawaban yang lolos semua syarat. Jika tidak ada yang lolos, laporkan 0 kelulusan dan biaya per kelulusan tidak terdefinisi. Tampilkan juga tingkat kelulusan agar format murah yang sering gagal mudah dikenali.

### 4 · Pisahkan eksperimen format dari Gate 1

| Tahap | Yang dibuat tetap | Yang diubah | Keputusan |
|---|---|---|---|
| Validasi penilai | Contoh benar dan kunci yang ditinjau | Satu kesalahan per salinan | Penilai harus menerima kontrol dan mendeteksi setiap kesalahan yang ditargetkan. |
| Eksperimen format | Fakta beku, model, tugas, format jawaban, batas percobaan | V0 aktual, V0 setara, V1, V2 | Bandingkan ketepatan dahulu, lalu biaya. Uji variasi handle secara terpisah. |
| Gate 1 sebagaimana [rencana pilot](../../pilot/test-patterns-g0/README.md) | Materi mentah, kit dasar, rubrik, akses | Tanpa atau dengan generator | Ukur manfaat M0 termasuk akurasi ekstraksi fakta dari sumber mentah. |
| Ekstensi | Format terpilih, kasus dengan cacat yang disengaja | Tambah EQ atau CON secara terpisah | Hitung cacat tambahan yang terdeteksi dan usulan tanpa dasar. |

Acak urutan varian, gunakan sesi terpisah, dan pasangkan hasil per fixture serta model. Bekukan kunci di luar akses peserta. Dua fixture cukup untuk menemukan kegagalan metode. Tambahkan kasus baru yang tidak dipakai saat merancang format sebelum menyimpulkan model mana yang lebih tahan.

Untuk kunci berisi `N > 0` assertion, kita dapat menghitung proporsi acuan yang mendapat kredit desain dengan rumus berikut.

```text
recall_desain = (N - jumlah_missing - jumlah_uncovered) / N
```

Gunakan `reference.missing` dan `reference.uncovered` yang saling lepas di [compare](../../pilot/test-patterns-g0/audit.mjs#L14-L27). Assertion yang benar pada kandidat dengan desain parsial tetap kehilangan kredit sesuai kebijakan pilot. Laporkan pula jumlah input salah, prasyarat salah, pertanyaan hilang, jawaban rekaan, dan klaim tambahan tanpa dasar. Minta model mengembalikan daftar pertanyaan eksplisit. Nilai daftar itu terhadap kunci terpisah.

### 5 · Batasi EQ pada satu bentuk rumus dan pilih titik yang membedakan cacat

Untuk target 30, persamaan `qp - d = 30` memberi `d = qp - 30`. Setelah q dan p dipilih, d sudah ditentukan. Banyaknya solusi bergantung pada domain. Bila q dan p bilangan bulat dengan batas hingga, himpunan solusi juga hingga. Dengan d tetap nol dan q,p bilangan bulat positif, hanya ada delapan pasangan berurutan.

**Jika seluruh contoh bernilai 30, implementasi `return 30` lolos semuanya.** Tambahkan perubahan satu variabel dan satu kombinasi untuk menguji interaksi. Contoh berikut mengasumsikan seluruh input sah dan diskon berupa nominal dalam satuan yang sama dengan harga.

| q | p | d | T | Tujuan |
|---:|---:|---:|---:|---|
| 3 | 10 | 0 | 30 | Titik awal |
| 4 | 10 | 0 | 40 | Tambah satu unit, total naik 10 |
| 3 | 11 | 0 | 33 | Naikkan harga satu satuan, total naik 3 |
| 4 | 11 | 0 | 44 | Ukur interaksi kuantitas dan harga |
| 3 | 10 | 1 | 29 | Diskon nominal dipotong sekali |
| 4 | 10 | 10 | 30 | Hasil sama lewat input berbeda, dengan diskon aktif |

Empat baris pertama memberi selisih campuran `44 - 40 - 33 + 30 = 1`. Untuk keluarga fungsi `a·qp + b·q + c·p + e·d + f`, nilai ini menentukan `a=1`. Selisih terhadap titik awal kemudian menentukan `b=c=0`, `e=-1` dan `f=0`. Jadi lima baris pertama membedakan semua fungsi lain dalam keluarga tersebut. Baris keenam menguji konsistensi di titik lain. Jaminan ini terbatas pada keluarga fungsi yang disebutkan. Cabang khusus, pembulatan dan batas domain memerlukan uji tersendiri.

Koreksi untuk katalog EQ dalam draf

- `q*p = p*q`. Menukar kedua faktor tidak terdeteksi lewat total saja. Periksa kuantitas dan harga yang disimpan secara terpisah, atau pakai batas domain masing-masing.
- `d=0` menetralkan pengurangan. `q=0` meniadakan hasil perkalian dan bisa melanggar batas minimal. Nilai nol eksplisit juga berbeda dari field yang hilang.
- `q*p-d` bersifat bilinear pada bagian perkalian jika q dan p sama-sama variabel. Mulai dengan templat bertipe `mul_sub(q,p,d)`, bilangan bulat dalam satuan terkecil, batas input dan hasil antara yang aman, serta kebijakan untuk hasil negatif. Pisahkan nilai hitung dari keputusan menerima transaksi nol atau negatif.
- Tambahkan persen hanya ketika basis, skala, tahap pembulatan, dan aturan nilai tepat di tengah sudah jelas. Saat kontrak diam, tandai aspek itu `?`. Uji pemulihan saldo dan pembatalan berulang di ST.

### 6 · Pertahankan JSON sebagai sumber fakta

Simpan referensi per klaim, versi, operasi, aktor, satuan, dan sumber otoritatif. Gunakan struktur terbatas untuk predikat seperti `{"field":"subtotal","op":"gte","value":500000}`. Format ringkas dapat diturunkan dari struktur tersebut. Hindari dua sumber rumus yang diedit terpisah. Simpan bukti lengkap secara lokal dan kirim rujukan pendek yang bisa dilacak kembali.

### 7 · Pakai M0 untuk pola CON dan beri AI ruang terbatas

**Dua respons sukses dapat merujuk ke satu pembayaran yang sama.** Sebaliknya, satu respons sukses bisa menyembunyikan dua efek. Hitung efek bisnis yang dikonfirmasi pada sumber otoritatif. Tetapkan kunci bisnis k, kondisi awal, jenis efek, serta kapan pencatatan dianggap selesai. Kunci permintaan ulang dapat berbeda dari kunci bisnis.

Misalkan `N(k)` adalah jumlah penagihan berbeda yang tercatat untuk satu pesanan yang menurut kontrak hanya boleh ditagih sekali, dimulai dari nol.

| Keadaan | Syarat yang dapat diuji |
|---|---|
| Dua upaya, belum ada bukti commit | `N(k) <= 1` untuk aturan sekali pakai. Nilai nol masih memenuhi batas ini. |
| Upaya pertama terbukti commit, lalu tab lama mengirim ulang | Setelah proses selesai, `N(k) = 1`. Respons kedua mengikuti kontrak atau tetap `?`. |
| Klien timeout, hasil server belum diketahui | Rekonsiliasi hasil sebelum menuntut tepat satu. Jika simulasi membuktikan commit sebelum respons hilang, gunakan syarat baris sebelumnya. |
| Dua permintaan berbeda memakai kuota yang sama | Dalam fixture terisolasi tanpa perubahan lain, periksa `saldo_akhir = saldo_awal - jumlah_unit_disetujui` dan batas saldo yang disepakati. |

XOR berarti tepat satu bernilai benar. Untuk dua indikator efek baru, paling banyak satu berarti `!(W1 && W2)`. Agar tepat satu, perlu jaminan tambahan bahwa setidaknya satu efek terjadi. Dua upaya sah saja tidak membuktikan bahwa salah satunya berhasil.

Contoh penting untuk kuota adalah saldo awal 2, dua permintaan masing-masing 2 disetujui, dan saldo akhir 0. Pemeriksaan `saldo >= 0` lolos meski total persetujuan 4. Persamaan konservasi mendeteksi selisih tersebut. Cocokkan daftar persetujuan dan saldo lewat sumber yang dapat diperiksa terpisah.

Untuk M0, bedakan pengiriman ulang dengan kunci permintaan sama, dua tab dengan kunci permintaan berbeda untuk pesanan sama, dan dua pesanan sah yang berbeda sebagai kontrol. Pada uji paralel, catat bukti kedua permintaan benar-benar bertumpang tindih di tahap kritis. Tanpa bukti itu, laporkan keterbatasan jadwal yang diuji.

### 8 · Batasi pertanyaan berdasarkan bukti dan keputusan yang berubah

Pisahkan kewajiban kontrak dari usulan risiko. Tambahkan tiga aturan agar pembagian tersebut bekerja.

1. **Catat kapabilitas per operasi** sebagai `ya / tidak / belum diketahui` dengan rujukan bukti. Cocokkan mutasi, perubahan stok, kuota, dan siklus status dengan tag. Jika ada selisih, ajukan satu pertanyaan tentang sifat operasi. Tag yang hilang tidak otomatis berarti aman.
2. **Gunakan tag untuk memilih probe.** Tag `mutates_money` saja tidak menetapkan larangan pembayaran bertahap. Tag `has_expiry` saja tidak menetapkan batas inklusif atau masa tenggang. Tanpa dasar kontrak, pertahankan dugaan sebagai risiko yang belum dikonfirmasi.
3. **Batasi AI hingga dua usulan tambahan per operasi berisiko tinggi sebagai awal eksperimen.** Izinkan nol. Minta rujukan, kunci bisnis, urutan kejadian, efek yang terancam, dan bukti yang bisa membedakannya. Gabungkan usulan yang memerlukan keputusan sama. Ukur berapa yang unik, relevan, dan dikonfirmasi peninjau.

## 3. Reproduksi singkat

Jalankan blok PowerShell ini dari direktori [pilot](../../pilot/test-patterns-g0/). Kode hanya mengubah salinan dalam memori. Ringkasan menampilkan jumlah desain, acuan yang hilang, acuan yang belum tercakup, skenario usang, dan pertanyaan dari generator.

```powershell
@'
import {generate,unknown} from './generate.mjs'
import {audit} from './audit.mjs'
import checkout from './facts/checkout.facts.json' with {type:'json'}
import key from './obligations-key.json' with {type:'json'}
const rows = r => r.candidates.filter(c => c.expectedOutcome !== unknown)
  .map(c => ({id:c.id, specFingerprint:c.specFingerprint,
    value:c.value, assertions:{...c.requiredAssertions}}))
function show(label, r, s) {
  const a = audit(r,s,key)
  console.log(label, a.designed, a.reference.missing.length,
    a.reference.uncovered.length, a.stale.length, a.questions.length)
}
const r = generate(checkout)
show('control',r,rows(r))
const swapped = rows(r)
const [a,b] = [99,100].map(n =>
  swapped.find(s => s.id.startsWith('PAT-BVA') && s.value === n))
a.value = 100
b.value = 99
show('swap',r,swapped)
const q = r.candidates.find(c => c.expectedOutcome === unknown)
show('guess',r,[...rows(r),{id:q.id,specFingerprint:q.specFingerprint,
  assertions:{outcome:'ACCEPT'}}])
const m = structuredClone(checkout)
m.facts.find(f => f.field === 'coupon').rules.decision.conditions[1] = 'subtotal>500000'
const changed = generate(m)
show('old rows',changed,rows(r))
show('new rows',changed,rows(changed))
'@ | node --input-type=module
```

Hasil yang saya peroleh dari pilot saat ini

| Baris | Desain | Acuan hilang | Belum tercakup | Usang | Pertanyaan generator |
|---|---:|---:|---:|---:|---:|
| control | 14 | 0 | 0 | 0 | 1 |
| swap | 14 | 0 | 0 | 0 | 1 |
| guess | 14 | 0 | 0 | 0 | 1 |
| old rows | 10 | 0 | 4 | 4 | 1 |
| new rows | 14 | 0 | 0 | 0 | 1 |

**Keputusan berikutnya** adalah membuat penilai menolak pertukaran input, jawaban rekaan, dan perubahan makna predikat tersebut, sambil tetap menerima kontrol benar. Setelah itu perbandingan biaya V0, V1, dan V2 bisa dipakai untuk memilih format.
