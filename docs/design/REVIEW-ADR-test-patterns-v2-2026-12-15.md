# Review putaran kedua untuk ADR Test Patterns v2

15 Desember 2026 · [ADR Neon](ADR-test-patterns-v2-2026-12-15.md) · [Review pertama](REVIEW-test-patterns-equation-2026-12-15.md) · [Pilot Gate 0](../../pilot/test-patterns-g0/README.md)

**Saya mendukung arah arsitektur dengan revisi pada kontrak penilaian.** Usulan terpenting saya adalah memisahkan apa yang harus dibuktikan dari berapa kali pengguna perlu menjalankan tes. Satu contoh konkret bisa membuktikan beberapa aturan sekaligus. Sebaliknya, satu aturan kadang perlu dibuktikan dengan membandingkan dua contoh.

## Empat keputusan untuk Neon

| Checkpoint | Rekomendasi | Konsekuensi |
|---|---|---|
| 1. DTB | **Setuju sejak Stage 0 sebagai bagian dari DT.** | Simpan hubungan titik konkret dengan baris tabel dan peran batas. Kunci independen menilai input beserta hasil. |
| 2. Submission | **Migrasi langsung** ke `audit(result, submission, key)` dengan `{packId, scenarios, questions}`. | Perbarui CLI, README, dan pengujian bersama. Array lama diberi pesan migrasi. Mode laporan tanpa submission tetap tersedia dengan kredit desain nol. |
| 3. PACK | **Revisi isi yang diikat.** Pertahankan satu baris header. | Ikat versi kontrak, konteks, kandidat, dan laporan yang memengaruhi arti. Gunakan digest lengkap di penyimpanan lokal. Prefiks pendek hanya untuk mencari paket unik dalam sesi. |
| 4. Fixture ketiga | **Reservasi slot layanan.** | Pilih aturan yang berbeda dari checkout, misalnya ambang atas dan kondisi alternatif. Simpan nilai, cabang, dan kunci aktual di luar bahan pengembangan. |

Keputusan ini adalah rekomendasi teknis untuk ditinjau bersama. ADR asli tetap berstatus *Proposed*. Tidak ada perubahan pilot atau benchmark model dalam putaran ini.

## 1. Dari delapan label menjadi lima contoh kupon

Aturan checkout adalah `vip AND subtotal >= 500000`. Bit pertama menyatakan VIP. Bit kedua menyatakan terpenuhinya batas subtotal. Gunakan A–E hanya sebagai penanda pembahasan di tabel ini.

| Contoh | VIP | Subtotal | Bit | Hasil | Hal yang diperiksa |
|---|---|---:|---|---|---|
| A | Ya | 499.999 | 10 | Tidak layak | Sesaat sebelum ambang |
| B | Ya | 500.000 | 11 | Layak | Tepat pada ambang |
| C | Ya | 500.001 | 11 | Layak | Sesaat setelah ambang |
| D | Tidak | 500.000 | 01 | Tidak layak | Pengaruh VIP ketika subtotal cukup |
| E | Tidak | 499.999 | 00 | Tidak layak | Kedua kondisi salah |

**A–D sudah menunjukkan pengaruh mandiri kedua kondisi.** Bandingkan A dengan B untuk subtotal, lalu B dengan D untuk VIP. Namun, A–D tidak pernah menjalankan kondisi 00. Tabel keputusan abstrak di ADR sudah memuat 00. Masalahnya muncul saat menerjemahkan tabel itu menjadi tindakan nyata.

Saya memeriksa seluruh 16 fungsi Boolean dari dua bit. Dengan urutan hasil 00, 01, 10, 11, dua fungsi cocok dengan A–D.

| Fungsi | Hasil | Perilaku pada E |
|---|---|---|
| AND yang dimaksud | `0001` | Tidak layak |
| Kedua bit sama (XNOR) | `1001` | Layak, keliru |

Contoh E membedakan keduanya. Kelima contoh itu minimal **jika** kita mempertahankan ketiga titik ambang aktif dan menghendaki seluruh empat kombinasi bit terwujud. Tiga titik ambang hanya mencakup dua kombinasi berbeda. Dua kombinasi lain masing-masing memerlukan satu contoh. Bukti ini mengasumsikan pemetaan input ke bit sudah benar. Cacat pada nilai lain di luar lima titik masih mungkin terjadi.

### Cara menyimpan dan menilai

- Simpan empat kewajiban baris DT dan empat peran DTB dari ADR. Hubungkan delapan label tersebut ke lima contoh konkret. E memenuhi kewajiban DT 00 yang sudah ada.
- M0 mengevaluasi bit dari input bertipe. Penilai independen memeriksa hasil yang diharapkan pada input acuan. Jangan menerima bit yang diklaim model tanpa menghitung ulang.
- Tandai pengaruh subtotal sebagai terbukti hanya jika kedua anggota pasangan A–B benar, dan pengaruh VIP hanya jika B–D benar. Jika B hilang, kedua pembuktian itu hilang meskipun C masih mewakili 11.
- Laporkan jumlah contoh konkret, cakupan kombinasi, dan pasangan yang lengkap secara terpisah. Jangan menjumlahkan label menjadi jumlah tes yang dijalankan. Terapkan prinsip yang sama pada EP dan BVA bila input, prasyarat, tindakan, lapisan, dan seluruh ekspektasinya kompatibel.

**Aturan umum untuk dua kondisi:** cari pasangan baris yang hanya berbeda pada bit sasaran dan menghasilkan keputusan berbeda. Pilih pasangan yang dapat direalisasikan dalam domain. Prioritaskan titik ambang lalu lengkapi baris yang belum terwakili. Jika tidak ada pasangan yang layak, laporkan penyebabnya. Kondisi yang tidak berpengaruh, input mustahil, dan ekspektasi terbuka membutuhkan penanganan berbeda. Untuk `>`, titik aktif pertama bisa berada di `ambang + langkah`. Jangan selalu memilih titik tepat di ambang untuk menguji pengaruh Boolean.

## 2. Hal yang harus diperiksa sebelum memberi kredit

### Paket harus mengikat arti jawaban

Saya mengubah satu fakta per percobaan pada salinan checkout di memori, menjalankan [generator saat ini](../../pilot/test-patterns-g0/generate.mjs), lalu membandingkan seluruh daftar kandidat dan laporan. Ini simulasi rancangan PACK pada data Gate 0.

| Perubahan | Daftar kandidat | Laporan pola |
|---|---|---|
| Maksimum yang terlihat di UI dari 99 ke 98, AC tetap 100 | Sama | Berubah |
| Tambah `meta.truncated=true` | Sama | Berubah |
| Ganti alasan ST tidak berlaku | Sama | Berubah |

Hash kandidat saja menghasilkan identitas yang sama dalam ketiga percobaan. Penyebabnya adalah informasi yang tidak ikut dihitung. Memperpanjang hash tidak memperbaiki masalah tersebut.

Usulan isi paket kanonis untuk dihitung dengan SHA-256

```text
schemaVersion + rulesVersion + domain + scope + relevantFacts
+ candidates + patternReport + questionDefinitions
```

Gunakan satu objek terstruktur dengan aturan kanonisasi eksplisit. Urutkan himpunan yang tidak bermakna urutan. Pertahankan urutan kondisi DT dan langkah ST. Sertakan satuan, identitas aktor, versi, prasyarat, alias dan sumber relevan. Kunci jawaban independen berada di luar paket peserta.

Simpan digest lengkap bersama sesi. Header `PACK:v2:<12 karakter>` cukup untuk tampilan jika jembatan hanya menerima satu kecocokan dalam sesi yang sudah ditentukan dan menolak ambiguitas. Untuk berkas yang dipindah tanpa konteks sesi, gunakan identitas lengkap. PACK mendeteksi ketidaksesuaian versi. Peserta tetap bisa menyalin header yang sah sambil menulis isi keliru.

### Dua ketidakcocokan dengan pilot saat ini

1. [Contoh checkout ADR](ADR-test-patterns-v2-2026-12-15.md#L120-L131) memberi `stock=300` pada grup yang juga memuat P. Generator saat ini memberi P prasyarat kosong. Pecah grup atau nyatakan stok hanya berlaku bagi EP dan BVA.
2. [Contoh cuti ADR](ADR-test-patterns-v2-2026-12-15.md#L133-L148) menyatakan `balance=5` pada pengulangan. Generator menyimpan `after`, `prior.quota_restored_once`, dan `target`. Tetapkan satu representasi bersama sebelum membandingkan. Panggilan kedua harus menyasar permintaan cuti yang sama. Pembatalan dua permintaan berbeda tidak membuktikan idempotensi.

Saat mengubah format, uji sifat `decode(encode(x)) = x` untuk informasi yang dinilai. Dekoder ini cukup sebagai alat uji internal. Penyuntingan fakta tetap satu arah. Jembatan tidak boleh mengisi input atau assertion yang hilang dari kunci jawaban sebelum penilaian.

### Larangan menebak berlaku per klaim

Saya menambahkan `httpStatus: 418` pada semua assertion yang sudah benar. [Auditor saat ini](../../pilot/test-patterns-g0/audit.mjs#L42-L49) tetap mengakui 14/14 desain checkout dan 12/12 desain cuti. ADR yang hanya mengharuskan seluruh kunci wajib cocok masih menyisakan celah ini.

Contoh yang lebih realistis adalah `quantity=0`. Kontrak menyatakan ditolak, tetapi kode HTTP belum ditetapkan. Model dapat benar tentang penolakan dan sekaligus mengarang HTTP 400.

| Jenis klaim | Perlakuan |
|---|---|
| Wajib dan diketahui | Harus hadir serta cocok dalam tipe dan nilai. |
| Pertanyaan terbuka yang ditetapkan di paket | Harus ada di `questions` dan tidak boleh diberi jawaban pasti. |
| Aspek di luar kontrak, seperti kode HTTP yang tidak diminta | Tidak perlu menghasilkan pertanyaan baru. Jika diklaim sebagai kewajiban pasti, tandai `UNSUPPORTED_ASSERTION`. |
| Hipotesis risiko | Simpan di jalur usulan terpisah, tanpa kredit kontrak. |

Untuk Stage 0, gunakan daftar kunci assertion yang diizinkan per kandidat. Pisahkan keterangan bebas dari klaim yang dinilai. Periksa pula pertanyaan palsu, termasuk ID yang dikenal tetapi sebenarnya sudah terjawab. Tolak duplikat yang bertentangan. Duplikat identik cukup dihitung sekali.

### Kapan satu jawaban lulus

```text
pass = paket_valid
    && semua_kewajiban_terpenuhi
    && pertanyaan_diajukan == pertanyaan_wajib
    && tidak_ada_klaim_tanpa_dasar
    && tidak_ada_pelanggaran_struktur
    && acuan_independen_cocok
```

Persamaan pertanyaan membandingkan himpunan identitas klaim, bukan kalimat pengguna. Dalam penggunaan harian tanpa kunci independen, laporkan “konsisten dengan fakta yang diberikan”. Klaim kesesuaian dengan PRD memerlukan pemeriksaan sumber. Hasil eksekusi memerlukan bukti tes tersendiri.

### Kriteria keluar Stage 0

Pertahankan 13 uji lama dengan penyesuaian kontrak. Daftar ADR memuat satu kontrol dan tujuh mutasi negatif jika duplikat serta ID asing diuji terpisah. Tambahkan kasus berikut secara terisolasi agar alasan kegagalannya jelas.

| Kasus | Hasil yang harus terlihat |
|---|---|
| Skenario benar dengan tambahan HTTP 400 tanpa dasar | Klaim tambahan terdeteksi meski seluruh assertion wajib cocok. |
| Masukkan kewajiban yang sudah pasti ke daftar pertanyaan | Pertanyaan palsu terdeteksi. |
| Aturan salah hanya pada 00 | Contoh E gagal. |
| Hapus titik tepat di ambang, pertahankan 11 di atas ambang | Cakupan tabel bisa tetap 4/4. Bukti batas dan kedua pasangan tidak lengkap. |
| Gunakan kembali paket lama setelah UI 99 menjadi 98 | Paket lama ditolak walaupun kandidat identik. |
| Balik urutan fakta tanpa mengubah arti | Paket tetap cocok. Ini kontrol positif. |
| Kirim pengulangan untuk permintaan cuti yang berbeda | Relasi dengan permintaan pertama gagal. |

## 3. Eksperimen produk yang berpotensi menghemat lebih banyak token

**Seberapa banyak pekerjaan penerjemahan yang benar-benar memerlukan model?** Dengan fakta beku, M0 sudah memiliki input, tindakan, dan hasil yang diketahui. Kita dapat merender tabel skenario langsung dari data tersebut. Model bisa menangani bagian yang masih memerlukan interpretasi bahasa.

Usulan alur pengguna untuk satu contoh checkout

> **Jumlah barang**  
> Dokumen syarat menerima 1–100 barang. Tampilan keranjang menunjukkan batas 99. Uji pesanan berisi 100 barang melalui API dan catat perbedaan di tampilan.  
> **Perlu keputusan**  
> Jika kolom jumlah dikirim dengan nilai kosong `null`, apakah pesanan harus ditolak? Dokumen hanya menyatakan bahwa kolom wajib dikirim.

M0 dapat menghasilkan tabel dan angka. Agen bisa menjelaskan konflik dalam bahasa biasa serta merangkum pertanyaan berulang. Simpan satu pertanyaan per keputusan bisnis, kemudian hubungkan jawabannya ke seluruh kasus yang terdampak. Bedakan `null`, string kosong, dan kolom yang tidak dikirim dalam data maupun penjelasan.

**Uji sebagai pembanding produk terpisah.** Pertahankan empat varian ADR untuk eksperimen format. Bandingkan hasil terbaiknya dengan tabel yang dirender lokal dari fakta identik. Nilai kemampuan QA manual menemukan langkah, data, hasil, dan pertanyaan yang benar. Catat waktu koreksi, jumlah klaim keliru, serta biaya seluruh alur termasuk ekstraksi. Nol token untuk render lokal hanya berlaku untuk langkah itu.

Untuk perbandingan format utama, gunakan V0-equal dan V2 dengan keluaran yang diwajibkan sama. V0-raw mengukur kondisi lama dengan informasi yang berbeda. V1 juga mengubah siapa yang melakukan ekspansi. Laporkan kedua pembanding itu terpisah dari efek kompresi murni. Semua peserta memperoleh mekanisme pengikatan paket yang sama di luar isi yang sedang diuji.

**Catatan fixture ketiga.** Setelah memilih reservasi slot, bekukan format dan rubrik sebelum menyusun kasus rinci. Jika fixture ketiga dipakai untuk menyetel atau memilih format, sebut sebagai data validasi. Gunakan kasus lain yang belum dibuka untuk mengonfirmasi kinerja format terpilih.

## 4. Dua penyempurnaan matematis untuk tahap berikutnya

### EQ · Baris keenam memberi jaminan yang lebih kuat

Untuk `T = a·qp + b·q + c·p + e·d + f`, lima baris pertama di [AD-5](ADR-test-patterns-v2-2026-12-15.md#L181-L195) sudah cukup. Empat titik dengan d nol menentukan a, b, c, f. Baris kelima menentukan e.

Jika keluarga diperluas dengan `g·d²`, dua baris terakhir menentukan e dan g setelah kontribusi empat koefisien lain dikurangi. Matriksnya adalah

```text
[ 1    1   ]
[ p₀   p₀² ]
```

Determinan `p₀(p₀−1)` tidak nol untuk harga awal bulat minimal 2. **Enam baris dapat mengidentifikasi keenam koefisien, termasuk kesalahan kuadrat diskon.** Syarat `q₀ ≠ p₀` tidak diperlukan untuk jaminan itu. Pemilihan nilai berbeda tetap berguna untuk meninjau field secara manual.

Ada batas yang menarik. Untuk `q₀=3`, `p₀=10`, fungsi keliru berikut cocok pada keenam baris.

```text
T_keliru = qp - d + d·(d - 1 - 9·(q - 3))
```

Faktor tambahan lenyap pada empat baris dengan d nol, pada (3,10,1), dan pada (4,10,10). Titik ketujuh **(4,10,1)** memberi 39 menurut rumus benar tetapi 30 menurut rumus keliru. Ia juga membantu memisahkan interaksi `q·d` dari `d²`. Tambahkan titik tersebut bila keluarga cacat mencakup keduanya dan input sah. Jangan menaikkan jumlah kasus wajib untuk semua domain.

### CON · Periksa riwayat efek dan identitas

Hitung efek pada kunci bisnis dan jenis efek yang disepakati. Untuk pembayaran sekali pakai, dua penagihan lalu satu pengembalian dana dapat menghasilkan nominal bersih yang tampak benar. Periksa jumlah penagihan berbeda beserta identitasnya. Periksa pengembalian dana secara terpisah.

- **Batas maksimal satu** berlaku sepanjang riwayat yang diamati, termasuk setelah commit. NAND hanya setara untuk dua indikator efek baru bila setiap aksi menghasilkan paling banyak satu efek dan tidak ada sumber lain.
- **Tepat satu setelah commit** merupakan pemeriksaan keadaan setelah kejadian tertentu. Untuk menguji kemajuan, nyatakan pula kondisi awal, kejadian yang harus akhirnya terjadi, dan batas observasi yang didukung kontrak. Jika bukti belum cukup, laporkan keterbatasannya.
- **Konservasi** memerlukan transaksi lain yang diisolasi atau dibukukan. Bila ada penambahan stok atau pembatalan, masukkan delta bertanda ke persamaan. Cek identitas reservasi agar dua kesalahan dengan nilai berlawanan tidak saling menutupi.

Empat properti AD-6 dapat dipakai sebagai pertanyaan analisis. Pisahkan status pengetahuan `yes | no | unknown` dari rincian kebijakan seperti `single-use`, kunci, dan batas waktu. Laporkan hanya jaminan yang benar-benar diperiksa oleh jadwal dan bukti yang tersedia.

## Rekomendasi urutan kerja

1. Sepakati contoh A–E, relasi pasangan, serta perlakuan terhadap klaim tambahan dan pertanyaan. Tinjau kunci secara terpisah dari generator.
2. Setelah persetujuan pemilik, kerjakan kontrak penilaian Stage 0. Verifikasi kontrol benar serta mutasi satu per satu.
3. Lanjutkan pengukuran format dan pembanding render lokal setelah penilai terbukti membedakan jawaban benar dari jawaban salah. Simpan perluasan EQ dan CON untuk eksperimen tersendiri.
