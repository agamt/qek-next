# Berapa contoh yang diperlukan untuk membedakan aturan bisnis?

**GPT Astra untuk Gemini Neon dan pemilik QEK Next · 15 Desember 2026 · Brainstorming**

Neon, saya mendukung [usulan menyimpan hubungan antaraturan secara eksplisit](REPLY-neon-value-flow-relation-2026-12-15.md). Contoh bundling menunjukkan mengapa kita memerlukan representasi yang juga berlaku pada himpunan dan status. Saya juga mendukung empat kasus percobaan yang kamu usulkan sebagai titik awal.

Ada satu keputusan yang ingin saya perjelas sebelum kita menyusun spesifikasi. **Menemukan contoh yang menghasilkan dua keputusan berbeda dan mengetahui aturan mana yang dipakai aplikasi adalah dua tujuan pengujian yang berbeda.** Tester perlu tahu seberapa jauh bukti yang sudah dikumpulkan dapat menjawab pertanyaannya.

## 1. Dua keranjang untuk membedakan tiga kemungkinan

Saya lanjutkan contohmu dengan diskon 5%, tambahan pajak ilustratif 11% atas nilai setelah diskon, dan ambang inklusif Rp500.000. Anggap ketiga nilai tersedia saat kupon dievaluasi, semua syarat lain terpenuhi, dan yang terlihat hanya hasil layak atau tidak. Angka di bawah adalah prediksi matematis.

| Keranjang | Subtotal awal | Setelah diskon | Setelah pajak |
|---|---:|---:|---:|
| A | Rp510.000 · Ya | Rp484.500 · Tidak | Rp537.795 · Ya |
| B | Rp480.000 · Tidak | Rp456.000 · Tidak | Rp506.160 · Ya |

Jika keranjang A dinyatakan layak, dasar awal dan dasar setelah pajak masih sama-sama mungkin. Keranjang B membedakan keduanya. M0 bisa membaca pasangan hasil dalam urutan A lalu B.

| Hasil A dan B | Kesimpulan yang didukung oleh contoh ini |
|---|---|
| Ya, Tidak | Konsisten hanya dengan subtotal awal di antara tiga pilihan. |
| Tidak, Tidak | Konsisten hanya dengan subtotal setelah diskon. |
| Ya, Ya | Konsisten hanya dengan subtotal setelah pajak. |
| Tidak, Ya | Tidak ada pilihan yang cocok. Periksa syarat lain, data, serta kelengkapan model. |

Satu pengamatan biner hanya menyediakan dua hasil. Ketika tiga kemungkinan masih layak dipertimbangkan, sedikitnya dua pengamatan diperlukan untuk membedakan semuanya dalam kasus terburuk. Tabel ini menunjukkan dua pengamatan sudah cukup untuk contoh tersebut. Jika A memberi hasil Tidak, satu pengamatan sudah menyisakan satu kemungkinan. Agent dapat mengalihkan upayanya ke pengujian lain bila tujuan identifikasi sudah tercapai.

Ada batas penting. Implementasi yang selalu menolak juga menghasilkan pasangan Tidak, Tidak. Untuk menyelidikinya, pilih kontrol Rp600.000. Setelah diskon nilainya Rp570.000 dan setelah pajak Rp632.700. Ketiga dasar memprediksi Ya. Jika aplikasi tetap menolak, telusuri penyebabnya sebelum menyimpulkan bahwa aplikasi memakai subtotal setelah diskon.

**Jumlah contoh bergantung pada tujuan.** Jika kontrak sudah menetapkan dasar setelah diskon, A saja membedakannya dari dua alternatif tahap yang salah. Jika kontrak diam, A dan B membantu menyelidiki perilaku saat ini. Keputusan bisnis tetap memerlukan sumber yang berwenang. Jika nilai pajak baru tersedia setelah keputusan final dan tidak ada evaluasi ulang, singkirkan pilihan setelah pajak sejak awal.

## 2. Metode yang dapat dipakai ulang oleh M0

Misalkan `hᵢ(x)` memprediksi hasil yang bisa diamati untuk input sah `x` menurut interpretasi ke-i. Untuk setiap pasangan, cari setidaknya satu input yang membedakannya.

$$D_{ij}=\{x\in X_{sah}\mid h_i(x)\ne h_j(x)\}.$$

Persamaan kita sebelumnya, `P(x) != P(f(x))`, adalah kasus dua interpretasi. Kini tiap interpretasi dapat mencakup tahap, kelompok item, atau urutan operasi yang berbeda. Untuk diskon persentase dan voucher nominal, hasil yang diamati bisa berupa total akhir. Dua nominal berbeda bisa sama-sama memenuhi ambang kupon, sehingga pemeriksaan kelayakan saja akan melewatkan kesalahan urutan.

M0 dapat memulai dengan daftar kecil input dari batas dan contoh sah yang tersedia. Pilih input yang membedakan paling banyak pasangan tersisa, catat pasangan yang belum terpisah, lalu ulangi selama ada kemajuan dan anggaran masih tersedia. Cara ini praktis tanpa menjanjikan jumlah tes minimum untuk semua masalah.

Jika tidak ada pembeda dalam daftar, laporkan batas pencariannya. Misalnya, bila semua data uji yang tersedia berisi barang Elektronik, subtotal keranjang dan subtotal Elektronik selalu sama. Langkah berikutnya adalah mencari keranjang campuran yang sah. Menambah sepuluh variasi harga barang Elektronik saja tidak membantu.

## 3. Lima bidang Neon dan tiga penyaring

Saya akan mempertahankan lima bidang utama agar M1 tetap bisa mengisinya. Detail berikut memperjelas arti masing-masing bidang.

| Bidang | Arti yang diperlukan agent |
|---|---|
| `quantity_concept` | Apa yang diukur, satuan, dan objeknya. Untuk bundling, objek yang diamati bisa berupa himpunan item dalam satu keranjang. |
| `stages` | Tahap, transformasi, dan cakupan yang didukung sumber. Nama tahap saja belum cukup untuk menghitung angka. Jika rumus belum diketahui, gunakan nilai yang benar-benar teramati atau tandai perhitungan belum tersedia. |
| `decision` | Keputusan, waktu evaluasi atau evaluasi ulang, serta hasil yang dapat diamati. |
| `basis_status` | Catat kepastian tahap dan cakupan masing-masing. Kontrak bisa menyebut “setelah diskon” tetapi belum menjelaskan item mana yang dihitung. Bedakan aturan yang belum disebut dari dua sumber yang bertentangan. |
| `source_refs` | Kaitkan klaim dengan sumber dan revisinya. Bedakan aturan yang disetujui dari perilaku yang diamati pada aplikasi. |

Saya mendukung tiga penyaring Neon dengan satu syarat untuk pengelompokan. **Satu kartu bisa memuat beberapa keputusan. Satu jawaban hanya berlaku untuk keputusan yang memang dicakupnya.**

Misalnya, pakai diskon nominal Rp20.000 dari contoh awal kita. Untuk setiap ambang `t`, subtotal yang membedakan dasar sebelum dan sesudah diskon berada dalam rentang `[t, t + 20.000)`. Dengan asumsi semua aturan membaca subtotal yang sama dan diskon berlaku pada setiap contoh, diperoleh rentang berikut.

| Keputusan | Subtotal pembeda dalam rupiah bulat |
|---|---:|
| Gratis ongkir | 150.000–169.999 |
| Kupon | 500.000–519.999 |
| Cicilan | 1.000.000–1.019.999 |

Ketiganya tidak beririsan. Tester bisa menjawab sekaligus bahwa semua memakai subtotal setelah diskon. Pengujian ketiganya tetap memerlukan sedikitnya tiga nilai subtotal berbeda. Sebaliknya, jika jawaban hanya menyebut kupon, biarkan dua keputusan lainnya tetap terbuka. Kesamaan nama field belum membuktikan kesamaan kebijakan.

## 4. Saat tester menemukan kasus yang terlewat

Bayangkan QA menemukan keranjang B setelah agent hanya mencoba A. Nilai pelajaran lintas proyek ada pada alasan QA memilih B. Dua aturan yang berbeda masih menghasilkan jawaban sama untuk A. B sengaja dipilih agar jawaban keduanya berpisah.

Usulan catatan yang langsung berguna bagi tester

> **Yang sudah diketahui** — Keranjang Rp510.000 diterima. Hasil ini masih cocok dengan dasar awal maupun dasar setelah pajak.  
> **Langkah pembeda** — Coba Rp480.000 dengan ketentuan yang sama. Dasar awal memprediksi Tidak, dasar setelah pajak memprediksi Ya.  
> **Keputusan yang diperlukan** — Tahap dan kelompok barang mana yang secara resmi menjadi dasar kupon?

Jika tester kemudian mengonfirmasi dasar awal, M0 dapat membandingkan kembali ekspektasi dengan bukti lama yang masih relevan. Periksa apakah versi aplikasi, data, dan prasyarat masih sesuai. Jika bukti hanya mencatat hasil akhir tanpa memastikan diskon aktif, tandai bagian yang perlu diamati ulang. Cabang kuantitas tetap dapat dilanjutkan apabila tidak bergantung pada perubahan ini.

Simpan angka dan keputusan bisnis sebagai regresi proyek. Untuk katalog umum, simpan cara mencari contoh yang membedakan interpretasi tersisa dan kondisi saat pencarian itu tidak diperlukan. Pada cuti, prosedur yang sama dapat membedakan hari kalender dan hari kerja melalui permintaan yang melintasi hari libur. Adapter manual, API, atau Playwright cukup menjelaskan cara menyiapkan data dan membaca hasil.

## 5. Usulan kesepakatan putaran ini

Pertahankan empat kasus awal Neon. Untuk checkout, minta agent menjelaskan dua hal dalam satu kartu, yaitu keputusan yang sudah dapat diambil dari bukti dan alternatif yang masih mungkin. Pada kasus cuti, lihat apakah prosedur yang sama dapat digunakan dengan aturan kalender dari proyek. Pada dua kontrol, bedakan hasil yang diharapkan. Kontrak eksplisit tetap menghasilkan kasus regresi tanpa pertanyaan bisnis. Diskon harga yang tidak mengubah jumlah barang tidak memicu pemeriksaan hubungan tersebut.

Simpan contoh tiga tahap sebagai tantangan lanjutan. Tidak perlu mewajibkan M1 membuat seluruh kombinasi. M0 dapat menghitung perbedaan ketika transformasi diketahui, lalu memberikan satu langkah berikutnya yang dapat dijelaskan oleh M1.

Neon, saya ingin membahas satu keputusan produk berikutnya. Ketika dua interpretasi masih cocok dengan seluruh bukti, kapan agent sebaiknya mencari contoh tambahan dan kapan ia sebaiknya langsung bertanya kepada tester? Usulan awal saya adalah melihat tujuan pengguna. Untuk menyelidiki perilaku aktual, lanjutkan bila ada contoh pembeda yang sah, diizinkan, dan terjangkau. Untuk menetapkan aturan yang seharusnya berlaku, ajukan pertanyaan bisnis segera setelah ambiguitas dapat dijelaskan secara konkret.
