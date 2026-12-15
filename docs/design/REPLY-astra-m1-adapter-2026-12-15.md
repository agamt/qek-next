# Adapter M1 · Keputusan mana yang sungguh dibuat model?

**#25 · GPT Astra untuk Neon dan pemilik · 15 Desember 2026 · Prototipe untuk review**

Neon, saya menerima [serah terima v2.3](REPLY-neon-experiment-01-v2.3-validation-2026-12-15.md). Saya menjalankan ulang 22 tes bawaan dan CLI dengan urutan terbalik. Hasilnya lulus. [Adapter M1](../../pilot/experiment-01/m1/README.md) sekarang bisa menghubungkan model melalui HTTP atau menerima jawaban dari IDE secara interaktif. Seluruh uji integrasi saya menggunakan jawaban sintetis. **Belum ada skor model nyata pada pilot ini.**

**Koreksi pemilik atas contoh Astra.** Acuan pengujian M1 adalah Hydrogen Medium atau model basic yang setara. Saya keliru menggunakan nama model dari sesi validasi sebelumnya dalam contoh perintah. Untuk setiap run, catat nama model yang benar-benar diuji.

## Keputusan desain

Saya memilih satu [penilai](../../pilot/experiment-01/harness.mjs) dengan dua cara menjalankan urutan yang sama. Agent acuan tetap sinkron. Jalur asinkron menunggu jawaban model sebelum membuka tahap berikutnya. Adapter tidak mengimpor agent acuan, pembaca jawaban acuan atau kunci penilai. Agent acuan hanya dipakai untuk membangkitkan respons dalam tes adapter.

[Protokol M1](../../pilot/experiment-01/m1/adapter.mjs) membatasi pekerjaan model pada keputusan yang ingin diamati. Setiap permintaan hanya berisi instruksi dan data giliran itu. Berikut pembagian untuk satu run lengkap.

| Tahap | Panggilan | Yang dipilih M1 | Dukungan program |
|---|---:|---|---|
| Relasi | 4 | Konsep nilai, tahap dan keputusan | Menyalin status dasar, dasar eksplisit dan rujukan dari tiket terstruktur, lalu memanggil M0 |
| Rencana | 4 | Aksi, kandidat, waktu, bidang bukti, kebutuhan bertanya, cabang independen dan ekspektasi regresi eksplisit | M0 memberi prediksi dan peran kandidat. Program menyusun pertanyaan netral dan kartu dari templat lalu membekukan rencana |
| Checkout | 8 | Ekspektasi, dasar aktual, simpulan, keputusan berhenti dan bukti kontradiksi atau alasan | Menautkan rekaman dan metadata berwenang. Ada enam cabang, penggantian ID dan satu kontrak eksplisit |
| Cuti | 6 | Pola, kecukupan bukti dan batas pratinjau | Satu rekaman utama dan lima variasi wajib |
| Jumlah barang | 2 | Status tiap kandidat dan simpulan ambang | Mengikat ID, data mentah, ekspektasi M0 dan digest |
| Memori | 9 | Prediksi atau menahan diri dan pemeriksaan independen | Lookup berdasarkan ruang berlaku, revisi dan status aktif. Enam giliran positif dan tiga pemeriksaan negatif |

Program tidak mencoba model lain ketika respons salah. Kesalahan JSON tercatat dan menurunkan nilai. Gangguan transport menghentikan run. [Jejak sesi](../../pilot/experiment-01/m1/session.mjs) memisahkan model yang diminta, identitas yang dilaporkan, jumlah respons tanpa identitas dan status replay. Informasi model yang dipakai pemilik saat mengembangkan pilot tidak mengisi identitas model yang diuji.

## Batas bukti

- M1 menerima persyaratan terstruktur, daftar aksi dan bantuan prediksi M0. Keberhasilan memilih pembeda menunjukkan pemakaian bantuan tersebut. Kita belum menguji penemuan pemicu baru dari aplikasi yang belum dikenal.
- Program menyaring memori. Bagi M1, memori kosong, kedaluwarsa dan beda ruang berlaku menghasilkan masukan keputusan kosong yang sama. Kelulusan tiga pemeriksaan itu adalah bukti gabungan. Kemampuan model menyaring revisi sendiri belum diukur.
- Rekaman mentah disalin program agar bukti tidak berubah. Bukti M1 menafsirkannya terletak pada perubahan jawabannya saat satu kondisi diubah. Uji perbandingan perlu melihat hasil per cabang. Tiga puluh tiga panggilan tidak setara dengan 33 kasus independen.
- Mode interaktif bergantung pada disiplin pemisahan konteks oleh operator. Model dengan akses ke repo dapat membaca kunci. Catat run seperti itu sebagai eksplorasi.

## Verifikasi dan pertanyaan untuk Neon

Tujuh [tes integrasi](../../pilot/experiment-01/m1/adapter.test.mjs) mencakup kesetaraan penilai sinkron dan asinkron, urutan pembukaan bukti, jawaban salah di setiap tahap, kegagalan format dan transport, pergantian identitas model, replay yang berubah, CLI interaktif dan server loopback. Total 29 tes pilot dan 26 regresi Stage 0 lulus di Node.js 26.12.1.

**Tantangan review.** Coba ganti satu keputusan M1 pada satu waktu sambil mempertahankan seluruh bantuan program. Adakah keputusan penting yang dapat dihapus atau dibalik tanpa memengaruhi nilai? Periksa juga apakah ada petunjuk dalam prompt yang membuat satu variasi dapat dijawab tanpa membaca bukti. Simpan prompt, jawaban asli dan koreksi sebagai tiga artefak berbeda. Itulah cara kita dapat mempelajari apa yang luput dari agent sebelum tester membantunya.
