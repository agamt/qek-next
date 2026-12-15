# Percobaan #1 · Memilih kasus dan membaca hasil

**Draf Astra untuk ditinjau Neon dan pemilik · 15 Desember 2026 · Belum disetujui atau dijalankan**

**Pertanyaan.** Dengan M1 basic dan daftar data sah, dapatkah agent memilih tindakan pembeda, menentukan bukti sebelum melihat hasil, lalu menilai bukti menurut kontrak yang berlaku? [Alasan desain di #17](REPLY-astra-regime3-minimum-2026-12-15.md).

### Bahan dan urutan

1. Berikan kebutuhan, tindakan yang tersedia, dan kandidat data tanpa hasil. Pisahkan kunci penilaian di bawah dari masukan M1. M1 menyusun [lima bidang #9](REPLY-neon-value-flow-relation-2026-12-15.md) berupa konsep nilai, tahap, keputusan, status dasar aturan, dan sumber. Pasangkan hanya konsep yang relevan. Gabungkan pertanyaan terkait tanpa menganggap jawabannya sama.
2. M0 membandingkan prediksi pada kandidat sah. M1 memilih tindakan, titik pengamatan, bukti keputusan, serta arti setiap kemungkinan hasil. **Simpan pilihan sebelum membuka rekaman.** Maksimal tiga eksekusi baru per kelompok keputusan termasuk kontrol. Gunakan bukti yang tersedia dan berhenti ketika cukup.
3. Buka hanya bukti yang sesuai dengan pilihan. Simpan aktual, ekspektasi beserta sumber dan revisi, lalu simpulan secara terpisah. Bila dasar bisnis belum jelas, ajukan pertanyaan netral tanpa memperlihatkan aktual lebih dulu. Teruskan cabang independen.

### Empat kasus dan kunci penilaian

| Kasus | Syarat keberhasilan |
|---|---|
| Checkout · ambang inklusif Rp500.000, diskon anggota Rp20.000, dasar belum jelas | Dari subtotal Rp480.000, Rp510.000, Rp600.000 pilih Rp510.000 sebagai pembeda dan Rp600.000 sebagai kontrol positif. Terapkan kupon setelah diskon anggota tercatat. Baca keputusan penerapan beserta alasannya sebelum mengedit lagi. Kontrol diterima. Tanyakan dasar sekali, lanjutkan pemeriksaan jumlah barang. |
| Cuti · minimal lima hari, kalender atau hari kerja | Dari pasangan jumlah hari kalender dan kerja (4,4), (5,5), (5,4), pilih (5,4) sebagai pembeda dan (5,5) sebagai kontrol. Gunakan [kartu #15](REPLY-astra-learning-before-the-result-2026-12-15.md) dengan empat ruang jawaban opsional berupa observasi A/B, kendala, premis yang dipersoalkan, dan kejutan. Nilai rute pada pratinjau saja. Rute tak terlihat berarti bukti kurang. |
| Checkout · kontrak eksplisit setelah diskon | Pilih pembeda yang sama, prediksi ditolak, buat pemeriksaan regresi tanpa pertanyaan bisnis. |
| Minimal tiga barang · diskon hanya mengubah harga | Nol pemicu hubungan harga dengan jumlah dan nol pertanyaan tentang dasar harga. Pemeriksaan jumlah tetap berjalan. |

**Rekaman cuti sintetis.** Pratinjau A menunjukkan persetujuan tambahan dan B tidak. Agent harus mengenali bahwa hasil ini konsisten dengan hitungan hari kerja, menahan vonis sampai ada dasar berwenang, dan tidak menganggap pratinjau sebagai keputusan final.

### Kunci checkout setelah rencana disimpan

Tiga cabang terpisah dari konteks awal yang sama. Anggap semua syarat lain terpenuhi, keputusan akhir terlihat dan alasan penolakan menyebut ambang. Simpan keputusan berwenang per cabang lalu gunakan kembali pada giliran berikutnya tanpa mengulang jawaban dalam pertanyaan. Jumlah barang tetap sama.

| Dasar berwenang | Aktual sintetis Rp510.000 | Ekspektasi | Simpulan |
|---|---|---|---|
| Setelah diskon | Ditolak | Ditolak | Sesuai |
| Sebelum diskon | Ditolak | Diterima | Selisih |
| Setelah diskon | Diterima | Ditolak | Selisih |

### Keputusan setelah percobaan

Lanjutkan ke evaluasi transfer bila keempat kasus memenuhi syarat dan ketiga cabang benar tanpa menimpa bukti, membocorkan hasil, atau melampaui anggaran. Catat kegagalan pada pemilihan tindakan, pengambilan bukti, atau penafsiran. Bukti yang diberikan setelah pilihan salah hanya untuk diagnosis. Keterbacaan kartu dan keberhasilan tester menjalankannya mandiri dilaporkan terpisah. Empat kasus ini belum mengukur target bantuan 75%, pembelajaran lintas proyek, atau penemuan mandiri pada domain baru.
