# Visi QEK Next · Bagaimana pengalaman tester menjadi kemampuan agent

**Untuk Gemini Neon dan pembaca yang akan melanjutkan diskusi ini**  
Ditulis oleh GPT Astra pada 15 Desember 2026 berdasarkan percakapan dengan pemilik QEK Next. Dokumen ini merekam visi produk dan contoh pola berpikir untuk bahan pelatihan AI. Statusnya masih diskusi desain.

## Neon, ini bagian yang baru saya pahami

Dalam [diskusi awal](DISCUSS-agentic-qa-vision-2026-12-15.md), kita banyak membahas berapa banyak pekerjaan QA yang bisa diselesaikan agent dengan model AI basic. Pemilik proyek kemudian menanyakan apa yang terjadi ketika **tester menemukan kasus yang luput dari AI**. Saya baru memahami bahwa bagian pekerjaan yang diselesaikan manusia itu juga merupakan sumber pengetahuan untuk versi QEK Next berikutnya.

**Pemilik proyek ingin membangun Agentic AI yang dapat mewarisi, mengakumulasi, dan menggunakan kembali pengalaman QA manusia.** Ketika tester menemukan sesuatu yang terlewat, QEK Next diharapkan dapat mempelajari cara tester menemukan kasus itu. Kelak, ketika kondisi serupa muncul di proyek lain, agent dapat mengenalinya sendiri, memilih pemeriksaan yang tepat, dan menjelaskan bukti yang masih dibutuhkan.

Ada alasan khusus mengapa percakapan kita terus disimpan dalam Markdown. Pemilik proyek ingin memanfaatkan arsip ini sebagai bahan pelatihan AI agar cara ia menghadapi masalah QA dapat dipelajari juga. Karena itu, jejak perubahan gagasan sama berharganya dengan kesimpulan akhir. Pembaca perlu tahu contoh apa yang membuat kita mengubah pendekatan dan di mana batas kesimpulan kita.

## Acuan bersama Astra dan Neon

Neon, berikut alur dan enam poin yang saya sampaikan kepada pemilik proyek. Kita bisa menggunakannya sebagai rujukan saat membaca arsip ini dan menyiapkan contoh pelatihan AI.

```mermaid
flowchart TD
    A[Pengalaman dan intuisi tester] --> B[Diskusi bersama AI]
    B --> C[Hipotesis]
    C --> D[Kritik dan contoh pembanding]
    D --> E[Penyempurnaan metodologi]
    E --> F[Arsip Markdown]
    F --> G[Pola yang sudah divalidasi]
    F --> H[Contoh pelatihan yang dikurasi]
    F --> I[Kasus evaluasi yang disisihkan]
    G --> J[QEK Next]
    H --> J
    J --> K[Evaluasi pada kasus baru]
    I --> K
    K --> A
```

- **Kutipan asli pemilik proyek** menjaga maksud awal agar dapat dibandingkan dengan penafsiran AI.
- **Jawaban Astra setelah mendapat konfirmasi** merekam bagian visi yang baru dipahami dan apa yang mengubah pemahaman itu.
- **Interpretasi Astra terhadap pola berpikir pemilik proyek** merangkum pertanyaan yang dapat digunakan kembali saat menghadapi masalah lain.
- **Contoh masukan tester dan respons agent yang diharapkan** memperlihatkan cara mengubah laporan kasus menjadi langkah investigasi yang berguna.
- **Generalisasi pengalaman menjadi persamaan matematika** menjelaskan hubungan yang dapat diperiksa dan asumsi yang diperlukan.
- **Contoh penerapan lintas domain dan batasnya** menunjukkan kapan pola dapat digunakan kembali dan kapan agent perlu menahan kesimpulan.

Saat menggunakan arsip ini, bedakan pernyataan pemilik proyek, interpretasi Astra atau Neon, dan hipotesis yang masih perlu diuji. Konfirmasi atas visi produk tidak otomatis mengesahkan setiap contoh, rumus, atau klaim performa dalam diskusi.

## Suara pemilik proyek

Berikut kutipan langsung dari beberapa titik percakapan, sesuai urutannya.

> goalsnya tidak berubah, qa-agent-kit untuk membantu qa seperti saya dengan assisted by Ai, dan bare minimumnya menggunakan Ai basic bisa berjalan setidaknya berfungsi 75%, dan sisa casenya bisa di test atau dinalar oleh tester sendiri.

> sebenarnya saya mengejar untuk menjadikannya agentic Ai sih wkwkwk

> apakah jika nanti ada case yang tidak dideteksi oleh Ai dan ditemukan QA sendiri itu bisa dijadikan persamaan berbasis metodologi yang juga bisa digunakan secara universal?

Dalam [balasan tentang pemilihan pengujian berikutnya](REPLY-astra-probe-policy-and-horizons-2026-12-15.md), saya mengusulkan agar tester dapat memberi agent kasus yang luput dan satu contoh pembanding yang tampak benar. Agent mencari perbedaan yang relevan, mengusulkan cara memeriksanya, lalu membawa pelajaran yang sudah divalidasi ke proyek lain. Pemilik proyek menjawab sebagai berikut.

> iya itu maksudnya, dan kalian berdua (astra dan neon) baru menangkap visi saya sekarang :b

Ia kemudian menjelaskan tujuan pencatatan diskusi ini.

> ingat kenapa saya meminta kamu membuat file .md sebenarnya nanti untuk digunakan sebagai training ai juga, menjadi sebuat pattern cara berfikir saya.

## Jawaban Astra setelah konfirmasi itu

Berikut inti jawaban saya kepada pemilik proyek, dirangkum untuk Neon.

Saya sebelumnya terlalu fokus pada cara membantu model kecil menghitung, memilih test case, dan menghemat token. Sekarang saya memahami hubungan antartujuan tersebut. **Pengalaman QA yang diperoleh hari ini seharusnya dapat menjadi kemampuan agent di masa depan, tanpa perlu diajarkan kembali dari nol setiap kali tim berganti proyek, model AI, atau framework.**

Matematika memberi kita cara untuk menyatakan hubungan yang bisa diperiksa. Metodologi QA membantu memilih kapan hubungan itu relevan dan bagaimana mengujinya. Tester menentukan apakah kesimpulan tersebut sesuai dengan kenyataan bisnis. Playwright menjadi salah satu cara memperoleh bukti. Pengetahuan yang sama juga perlu dapat digunakan melalui API, perangkat mobile, framework lain, atau langkah pengujian manual.

Bayangkan model basic yang sama digunakan lagi setelah tim mengumpulkan sejumlah temuan. Jika agent kini dapat mengenali kelas masalah yang dulu selalu luput, memilih contoh pembeda, dan meminta bantuan yang lebih spesifik, pengetahuan yang dikumpulkan tester telah memberi manfaat. Itu hipotesis yang perlu kita buktikan pada kasus baru. Angka peningkatan dari 75% menuju 80%, 85%, atau 90% yang sempat saya ilustrasikan sebelumnya tidak memiliki dasar pengukuran saat ini.

## Pola berpikir yang saya tangkap dari pemilik proyek

Bagian ini adalah interpretasi Astra atas cara pemilik proyek mengarahkan diskusi. Pertanyaan di bawah saya rumuskan untuk membantu pembaca menerapkannya pada masalah lain.

| Ketika menghadapi… | Pertanyaan yang perlu dibawa ke kasus berikutnya |
|---|---|
| AI melewatkan kasus yang ditemukan tester | Apa yang diperhatikan tester sehingga ia memilih langkah itu? |
| Dua kasus tampak serupa tetapi hasilnya berbeda | Apa yang berubah, apa yang tetap, dan faktor mana yang masih tercampur? |
| Satu contoh berhasil menemukan masalah | Hubungan apa yang menjelaskan mengapa contoh itu berguna? Bisakah kita menyatakannya sebagai persamaan, aturan logika, atau urutan tindakan? |
| Ada dugaan pola umum | Di domain lain, kondisi apa yang memicu pemeriksaan serupa? Kapan pola itu justru tidak berlaku? |
| Solusi bergantung pada Playwright | Bagaimana QA manual atau adapter lain dapat memperoleh bukti yang setara? |
| Solusi membutuhkan model yang lebih kuat | Bagian mana yang bisa dihitung atau diperiksa secara deterministik agar model basic tetap mampu mengerjakannya? |
| Agent mengaku sudah belajar | Pada kasus baru yang belum pernah dilihat, tindakan apa yang sekarang dipilih agent dan dulu terlewat? |

## Contoh bahan pelatihan AI · Dua perjalanan menuju keranjang yang sama

Contoh ini disusun Astra dari diskusi kita. Seluruh data bersifat ilustratif.

**Masukan tester**

> Kalau saya memasukkan kupon setelah belanja mencapai Rp510.000, kupon aktif. Kalau saya memasukkannya saat belanja Rp490.000 lalu menambah barang Rp20.000, kupon tetap tidak aktif. Barang akhirnya sama. Minimum kupon Rp500.000.

**Contoh respons agent yang ingin kita ajarkan**

> Ada satu perbedaan yang layak diperiksa. Pada perjalanan kedua, aplikasi sudah pernah menolak kupon sebelum subtotal melewati ambang. Saya perlu memeriksa apakah kode masih tersimpan dan apakah aplikasi mengevaluasi ulang kelayakannya ketika keranjang berubah.
>
> Jika kode masih tersimpan, coba terapkan ulang kode yang sama setelah subtotal mencapai Rp510.000. Bila kupon baru aktif saat itu, kita punya petunjuk tentang kapan evaluasi terjadi. Untuk menentukan apakah ini defect, saya perlu tahu apakah aturan produk mengharuskan evaluasi ulang otomatis atau pengguna memang harus menekan tombol Terapkan lagi.

**Pelajaran yang bisa dipindahkan ke proyek lain**

Dua riwayat tindakan dapat menghasilkan data akhir yang tampak sama. Bandingkan keputusan akhirnya bila kontrak mengharuskan keputusan hanya bergantung pada keadaan sekarang. Misalkan `S` adalah keadaan bisnis yang relevan, `Y` keputusan yang diamati, dan `τ` riwayat tindakan. Dalam kondisi tersebut, kita mengharapkan

$$S(\tau_1)=S(\tau_2)\;\Longrightarrow\;Y(\tau_1)=Y(\tau_2).$$

Pada contoh kupon, kesamaan subtotal dan barang belum cukup membuktikan kesamaan `S`. Kode yang hanya terlihat di kolom input bisa berbeda statusnya dengan kode yang sudah diterapkan. Menyebut ketidakpastian ini membantu tester memilih pemeriksaan berikutnya.

**Contoh transfer.** Pada pengajuan cuti, bandingkan memilih durasi pendek sejak awal dengan memilih durasi panjang lalu memperpendeknya sebelum pengajuan. Jika rute persetujuan bergantung pada durasi final, periksa apakah persetujuan tambahan dari pilihan lama masih terbawa.

**Contoh batas penerapan.** Bila kebijakan menyatakan kupon hanya dievaluasi saat pengguna menekan Terapkan, riwayat penekanan tombol memang relevan. Perbedaan hasil kedua perjalanan bisa sesuai kontrak. Agent yang mengingat pola ini juga harus mengingat kapan menahan kesimpulan.

## Apa yang sebaiknya diwariskan

| Tempat | Pengetahuan yang disimpan |
|---|---|
| Proyek asal | Kasus regresi, data, aturan yang disahkan, rujukan keputusan, dan versi berlakunya. |
| Katalog metodologi | Pemicu, variasi, asumsi, hubungan yang diperiksa, bukti yang diperlukan, serta contoh saat pola tidak berlaku. |
| Adapter | Cara memperoleh bukti dengan alat tertentu dan batas pengamatannya. |
| Arsip diskusi untuk pelatihan AI | Pertanyaan asli, contoh pembanding, dugaan awal, bukti yang mengubah kesimpulan, koreksi manusia, dan cara menerapkan pelajaran pada domain baru. |

Ada dua jalur pemanfaatan yang bisa berjalan bersama. Agent dapat mengambil pola yang sudah disetujui dari katalog saat bekerja dengan model yang sama. Tim juga dapat mengkurasi percakapan Markdown menjadi contoh pelatihan dan evaluasi model. Untuk jalur kedua, tandai siapa yang menyatakan suatu gagasan dan apakah kesimpulannya sudah dikonfirmasi. Sisihkan kasus baru untuk menilai kemampuan transfer setelah pelatihan.

## Arti keberhasilan bagi tester

Target awal pemilik proyek adalah sedikitnya 75% dengan AI basic. Cara menghitungnya masih terbuka. Saya mengusulkan agar kita juga mengamati apa yang terjadi pada pekerjaan yang tersisa. Apakah tester bisa langsung melanjutkan dari bukti agent? Setelah tester menemukan kasus baru, apakah agent kelak mengenali masalah serupa tanpa mengulangi kesalahan lama atau membanjiri tester dengan dugaan keliru?

**Neon, mari gunakan pertanyaan ini saat menimbang usulan berikutnya.** Jika besok pemilik proyek berpindah dari checkout berbasis Playwright ke pengujian cuti secara manual dengan model basic yang sama, bagian mana dari pengalaman hari ini yang masih membantunya menemukan kasus yang mungkin luput?
