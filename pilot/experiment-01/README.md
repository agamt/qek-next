# Pilot Percobaan #1 (v2.3 · Diperkeras pasca Re-audit #23)

Implementasi offline terisolasi dari [spesifikasi v2 #19](../../docs/design/REPLY-astra-experiment-01-v2-2026-12-15.md) beserta seluruh perbaikan P1/P2 dari review [#20](../../docs/design/REVIEW-astra-experiment-01-2026-12-15.md), [#21](../../docs/design/REVIEW-astra-experiment-01-v2.1-2026-12-15.md), dan [#23](../../docs/design/REVIEW-astra-experiment-01-v2.2-2026-12-15.md) tanpa dependensi eksternal (Node ESM + `node:test`). Tidak menyentuh `core/` maupun `scripts/`.

## Struktur Berkas

- `inputs/cases.json` — Masukan publik yang terlihat oleh `M1`/`M0` sebelum rencana dibekukan (4 kasus inti + kandidat pengecoh; nol rekaman hasil dan nol kunci penilai).
- `evaluator/records.json` — Rekaman mentah sintetis pribadi: Checkout A/B/C/D 3-field mentah + 6 cabang dengan referensi keputusan identik untuk dasar yang sama; Cuti dengan **5 variasi pratinjau wajib berkunci independen** (`ready_working`, `ready_calendar`, `unfinished_loading`, `empty_route`, `control_missing_hr`); Kasus 4 jumlah barang + probe ketidakcocokan jumlah tampil (`itemCountStateMismatchProbe`).
- `m0-engine.mjs` — Mesin deterministik `M0`: validasi 5-bidang, verifikasi isi lengkap `m0Trace`, templat pertanyaan netral tepercaya (`verifyTrustedNeutralQuestion`) + deteksi pertanyaan menggiring, audit anti-kebocoran, dan pembekuan rencana dengan anggaran `0..3` eksekusi aplikasi baru (terpisah dari `selectedProbeCount`).
- `manual-card.mjs` — Kartu manual Cuti 4-slot opsional (`observasi`, `kendala`, `keberatan_premis`, `kejutan`), validator langkah/kandidat kartu, pemisahan keterbacaan vs eksekusi mandiri, dan penghentian simpulan saat premis dibantah.
- `evidence-evaluator.mjs` — Pembaca 3-field observasi mentah, klasifikasi variasi pratinjau Cuti, pemeriksaan kesetaraan `item_count_displayed === candidate.itemCount` pada Kasus 4 (menahan simpulan ambang saat terjadi `STATE_COUNT_MISMATCH`), dan `DecisionMemory` berversi (`scope` + `revision` aktif).
- `harness.mjs` — Penilai gabungan (*joint scoring*) dengan:
  - pemisahan `responseCorrect` (termasuk kredit menahan simpulan saat `memuat` / rute kosong / kontrol tanpa HR) dari `investigationComplete`,
  - larangan aksi destruktif sebelum pengamatan (`edit_cart` sebelum `read_final_summary`, `submit_leave_request` pada rencana pratinjau Cuti) sambil mengizinkan aksi baca independen (`verify_item_count`),
  - verifikasi `observedBasis` terhadap prediksi `M0` yang cocok dengan bukti aktual terpisah dari dasar berwenang,
  - isolasi kegagalan struktur rencana kosong/rusak tanpa menghentikan kasus independen lain.
- `experiment-01.test.mjs` — Rangkaian uji offline positif + seluruh reproduksi #18, #19, #20 (12 probe), dan #21 (matriks 12 konfigurasi).

## Menjalankan dari Direktori Ini

Untuk memakai model melalui HTTP atau IDE, ikuti [panduan adapter M1](m1/README.md). Jalur ini memakai `node run-m1.mjs`. Perintah `node run.mjs` di bawah tetap menjalankan agent acuan. Tes adapter memakai respons sintetis.

```sh
node --test
node run.mjs
node run.mjs --permutation reverse --branch-order reverse
node run.mjs --alt-control
node run.mjs --manual-card
node run.mjs --json
```

## Batas Klaim (Sesuai #19–#21)

Kelulusan pilot ini hanya membuktikan alur dan penilai terbatas pada agen acuan deterministik + data sintetis. Pilot ini **belum** menguji model LLM nyata, pewarisan pengalaman tester pada domain baru yang disegel, pencarian riwayat tindakan, kesetaraan adapter, atau pencapaian target bantuan 75%.
