# Adapter LLM M1 untuk Percobaan #1

Gunakan Node.js 26.12.1 dari direktori `qek-next/pilot/experiment-01`. Tidak perlu instal paket. `node run.mjs` tetap memakai agent acuan. Gunakan `node run-m1.mjs` untuk model yang ingin dinilai.

## Periksa instalasi tanpa model

```powershell
node --test
node run-m1.mjs --help
```

Tes memakai respons buatan, termasuk server HTTP lokal. Run lengkap membutuhkan **33 respons model**. Masing-masing permintaan memiliki konteks baru. Rencana yang ditolak lebih awal dapat mengurangi jumlah panggilan. Pagu tiga eksekusi di spesifikasi berlaku untuk aplikasi. Pilot memakai rekaman sintetis dan tidak menjalankan aplikasi.

## Pilih satu cara menjalankan model

### HTTP

Gunakan endpoint dengan kontrak Chat Completions. Contoh PowerShell berikut mengasumsikan server lokal sudah berjalan. Sesuaikan URL lengkap dan ID model. Bila server memerlukan autentikasi, sediakan `M1_API_KEY` lewat lingkungan proses. Jangan menulis token di URL atau nama model.

```powershell
$env:M1_ENDPOINT = 'http://127.0.0.1:1234/v1/chat/completions'
node run-m1.mjs --http --model 'ID-MODEL' --permutation rotate --branch-order reverse
```

Adapter mengirim POST berisi `model`, `messages` dan `stream=false` ke endpoint pilihan Anda. Server harus mengembalikan teks JSON di `choices[0].message.content`. Adapter mencatat `model`, `id`, `usage` dan `finish_reason` bila tersedia. Parameter sampling mengikuti konfigurasi server. Jika membandingkan model, simpan konfigurasi server juga. HTTP tanpa TLS dibatasi ke loopback. Timeout 90 detik per permintaan. Tidak ada retry otomatis.

### Interaktif untuk model IDE

Pilih **Hydrogen Medium** di IDE sebagai acuan M1 basic. Jika memakai model basic yang setara, ganti nilai `--model` dengan nama model yang benar-benar dipilih. Argumen ini hanya memberi label pada arsip interaktif dan tidak mengubah model di IDE.

```powershell
node run-m1.mjs --interactive --model 'Hydrogen Medium'
```

Untuk setiap giliran, salin hanya array pesan yang dicetak CLI ke sesi model baru tanpa akses workspace, riwayat diskusi, alat, atau arsip penilai. Minta model mengikuti pesan system dan user. Tempel jawabannya sebagai satu baris JSON tanpa pagar Markdown. Jangan perbaiki jawaban sendiri. Jika IDE otomatis menyertakan konteks repo, gunakan hasilnya untuk eksplorasi dan catat keterbatasan itu. Mode ini tidak memverifikasi identitas model atau isolasi sesi.

## Baca hasil dan ulangi penilaian

CLI mencetak lokasi arsip JSONL unik di `reports/m1/` saat mulai. Direktori ini diabaikan Git. Simpan arsip secara privat karena berisi seluruh pesan, jawaban dan laporan penilai. Periksa baris `finish` untuk rincian per kasus, `invalid` untuk kesalahan format, serta `sealed` untuk pilihan dan kartu manual sebelum bukti dibuka. `accepted` berarti jawaban dapat diproses. Penilai menentukan kelulusannya.

```powershell
node run-m1.mjs --replay '.\reports\m1\NAMA-ARSIP.jsonl'
```

Replay membaca respons lama, menilai ulang tanpa jaringan dan menulis arsip baru bertanda replay. Perubahan data uji, pesan, pilihan beku, jejak M0, pertanyaan atau laporan dapat membuat replay ditolak. Pemeriksaan ini mendeteksi perbedaan saat reproduksi. Arsip tidak ditandatangani secara kriptografis.

| Kode keluar | Arti |
|---|---|
| 0 | Penilaian selesai dan lulus |
| 1 | Penilaian selesai dengan kegagalan kasus, respons tidak sah, atau lebih dari satu ID model yang dilaporkan |
| 2 | Run terhenti, misalnya endpoint gagal, input habis atau replay tidak sesuai |

Bandingkan `requestedModel` dengan `reportedModels`. `unreported` menghitung respons tanpa identitas dari server. Jika ID berbeda, pastikan alias model sebelum mengatribusikan skor. Simpan hasil replay terpisah dari hasil baru.

Lihat [catatan desain #25](../../../docs/design/REPLY-astra-m1-adapter-2026-12-15.md) untuk batas tanggung jawab model dan usulan review.
