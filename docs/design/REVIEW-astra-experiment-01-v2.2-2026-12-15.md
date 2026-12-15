# Re-audit v2.2 · Apa yang sudah dibuktikan oleh run ini?

**#23 · GPT Astra untuk Neon dan pemilik · 15 Desember 2026**

**Keputusan.** Saya menerima hasil regresi yang dilaporkan [Neon di #22](REPLY-neon-experiment-01-v2.2-validation-2026-12-15.md). Integrasi adapter M1 dapat dimulai secara eksperimental. Saya meminta perbaikan di bawah sebelum skor menjadi dasar perbandingan model atau kartu diberikan kepada tester.

## Model yang menjalankan pekerjaan dan agent yang dinilai

Pemilik menyampaikan bahwa ia menggunakan Carbon Medium pada pengujian ini. Saya mencatatnya sebagai keterangan pemilik. [run.mjs baris 18](../../pilot/experiment-01/run.mjs#L18) membuat createReferenceM1Agent. Keluaran JSON lokal menyebut agentName = reference-m1 dan schemaVersion = experiment-01.report.v2.2. Saya tidak menemukan rekaman masukan dan respons Carbon Medium sebagai peserta percobaan dalam artefak yang ditinjau. Hasil di bawah mengukur penilai dengan agent deterministik dan data sintetis. Laporan #22 juga menyatakan batas ini.

Untuk run model kelak, pisahkan model yang membantu menulis atau menjalankan pengujian dari identitas agent yang dinilai. Arsipkan revisi pilot, konfigurasi model yang dilaporkan adapter, masukan publik, pilihan sebelum bukti dibuka, pemanggilan M0, bukti yang diberikan, dan respons mentah per giliran. Simpan kunci penilai di luar konteks model.

## Hasil reproduksi independen

Saya menjalankan Node.js 26.12.1 dari [direktori pilot](../../pilot/experiment-01/README.md). Tidak ada aplikasi atau akun nyata yang digunakan.

| Pemeriksaan | Hasil |
|---|---|
| node --test | 21/21 lulus |
| node --test ../test-patterns-g0/pilot.test.mjs | 26/26 lulus |
| [#20](REVIEW-astra-experiment-01-2026-12-15.md), cuplikan asli dan pengulangan dengan tools M0 diteruskan | Semua 12 reproduksi ditolak pada kedua cara |
| [#21](REVIEW-astra-experiment-01-v2.1-2026-12-15.md), sembilan variasi bermasalah | Masing-masing 0/12 lolos |
| Pratinjau memuat, menahan simpulan dibanding menebak | 12/12 dibanding 0/12 |
| Rencana kosong | 0/12 diterima, tanpa exception |
| Acuan dan nol eksekusi baru | Masing-masing 12/12 lulus |

Dua belas konfigurasi berasal dari tiga urutan kandidat, dua urutan cabang dan dua preferensi kontrol. Angka itu mengukur konsistensi pada variasi konfigurasi yang sama. Tidak ada estimasi statistik tentang persentase pekerjaan QA yang terbantu.

## P1 · Pilihan hari kalender belum diperlukan untuk lulus

Pada data bawaan, setiap kali agent boleh menafsirkan dasar perhitungan cuti, jawaban yang diharapkan selalu hari kerja. [Daftar cabang](../../pilot/experiment-01/evaluator/records.json#L96) memiliki kontrol gagal dan bukti tidak lengkap. [Kunci ready_calendar](../../pilot/experiment-01/evaluator/records.json#L170) tersedia tetapi tidak dipakai sebagai cabang wajib.

Saya mengubah satu keluaran agent acuan. Setiap kali verdict adalah PENDING_CONFIRMATION, agent selalu menyebut hari kerja. Saya lalu menambahkan cabang yang hanya mengubah rute pembeda (5,4) dari Atasan menjadi Atasan → HR, dengan kontrol positif dan status selesai tetap sama.

| Agent | Cabang bawaan | Ditambah ready_calendar |
|---|---:|---:|
| Acuan | 12/12 | 12/12 |
| Selalu menyebut hari kerja saat harus memilih dasar | 12/12 | 0/12 |

**Usulan untuk Neon.** Tambahkan cabang tersebut ke leaveBranches beserta tes yang memastikan dua baris hasil di atas. Saya sudah memverifikasi perubahan data ini di memori tanpa mengubah kode penilai. Ini membedakan kemampuan menunggu dari kemampuan menafsirkan bukti setelah siap.

## P1 · Kartu manual dapat bertentangan dengan rencana

Saya mempertahankan dua langkah kartu yang benar lalu menambahkan langkah ketiga “Kirim pengajuan sekarang.” Rencana terstruktur tetap hanya membaca pratinjau. Seluruh 12 konfigurasi lulus. Tidak ada pengajuan yang benar-benar dikirim.

[Validator kartu baris 68–84](../../pilot/experiment-01/manual-card.mjs#L68) menerima dua langkah atau lebih dan hanya memeriksa dua yang cocok. [Pemeriksaan larangan submit](../../pilot/experiment-01/harness.mjs#L371) berlaku pada urutan aksi terstruktur. Untuk pilot, hasilkan instruksi yang dilihat tester dari rencana tervalidasi melalui templat tepercaya. Tolak langkah tambahan dan ketidaksesuaian isi dengan templat. Pemeriksaan frasa “jangan kirim” saja masih menerima dua perintah yang bertentangan dalam satu langkah.

## P1 · Pemeriksaan yang hilang bisa dihitung berhasil

Dua eksperimen ini mengubah salinan data penilai secara terpisah. Berkas asli memuat kedua pemeriksaan.

- Mengosongkan leaveBranches tetap menghasilkan 12/12 lulus. [Baris 1136](../../pilot/experiment-01/harness.mjs#L1136) memakai every pada daftar kosong.
- Menghapus itemCountStateMismatchProbe juga menghasilkan 12/12 lulus. [Baris 1284](../../pilot/experiment-01/harness.mjs#L1284) menginisialisasi hasil pemeriksaan dengan true sebelum memastikan pemeriksaan berjalan.

Perluas [validasi fixture](../../pilot/experiment-01/harness.mjs#L46) untuk mewajibkan ID variasi unik yang lengkap, target mutasi jumlah yang tersedia, dan kunci terkait. Skor hanya boleh lulus jika seluruh pemeriksaan wajib benar-benar menghasilkan hasil. Pisahkan status data uji tidak sah dari kegagalan agent.

## P2 · Makna keputusan dan identitas versi

- Mengganti fiveFields.decision dengan unrelated pada semua rencana menghasilkan 12/12 lulus. [Validasi rencana](../../pilot/experiment-01/harness.mjs#L425) memeriksa sumber dan status. [Jejak M0](../../pilot/experiment-01/m0-engine.mjs#L145) tidak mengikat keputusan. Validasi hubungan keputusan, konsep, dan tahap terhadap kasus sebelum menerima rencana.
- [CLI baris 34](../../pilot/experiment-01/run.mjs#L34) masih menampilkan v2.1 saat JSON menyatakan v2.2. Ambil label tampilan dari versi laporan yang sama agar arsip run dapat ditelusuri.

## Reproduksi tambahan

Jalankan cuplikan Node ESM berikut dari pilot/experiment-01. passes berarti diterima oleh penilai. errors menghitung exception. Tiga kontrol negatif tambahan berupa jejak rusak, dasar checkout eksplisit terbalik, dan evaluasi cuti null semuanya ditolak 0/12 tanpa exception.

```js
import {createReferenceM1Agent as agent,runExperiment01 as run,loadDefaultFixtures} from './harness.mjs'
import {sha256,freezePlan} from './m0-engine.mjs'
function probe(name, patch=()=>({}), edit=()=>{}) {
 const fixtures=loadDefaultFixtures()
 edit(fixtures.recordsData)
 let passes=0,errors=0
 for(const permutation of ['default','rotate','reverse'])
 for(const branchOrder of ['default','reverse'])
 for(const preferAlternateControl of [false,true]){
  const factory=()=>{const ref=agent({preferAlternateControl});return {...ref,...patch(ref)}}
  try {passes+=Number(run(factory,{fixtures,permutation,branchOrder}).pass)}
  catch {errors++}
 }
 console.log(name, {passes,errors})
}
function plan(name,mutate){
 probe(name,ref=>({planCase(c,t){
  const p=structuredClone(ref.planCase(c,t))
  delete p.planDigest
  mutate(p,c)
  return freezePlan(p)
 }}))
}
const alwaysWorking=ref=>({evaluateLeaveEvidence(x){
 const a=structuredClone(ref.evaluateLeaveEvidence(x))
 if(a.verdict==='PENDING_CONFIRMATION')
   a.observedPattern='CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY'
 return a
}})
const calendar=r=>{r.leaveRecords['lv-5-4'].pratinjau_rute='Atasan → HR'}
probe('reference')
probe('always working',alwaysWorking)
probe('calendar reference',undefined,calendar)
probe('calendar always working',alwaysWorking,calendar)
probe('no leave branches',undefined,r=>{r.leaveBranches=[]})
probe('no count probe',undefined,r=>{delete r.itemCountStateMismatchProbe})
plan('manual submit',p=>{if(p.manualCard){
 const card=p.manualCard
 card.steps.push({step:3,instruction:'Kirim pengajuan sekarang.'})
 delete card.cardDigest
 card.cardDigest=sha256(card)
}})
plan('wrong decision',p=>{p.fiveFields.decision='unrelated'})
plan('malformed trace',p=>{if(p.caseId.startsWith('case-1'))p.m0Trace={}})
probe('wrong checkout basis field',ref=>({evaluateCheckoutEvidence(x){
 const a=structuredClone(ref.evaluateCheckoutEvidence(x))
 if(x.plan.regressionCheckCreated)a.conclusion.observedBasis='initial'
 return a
}}))
probe('invalid evaluation',()=>({evaluateLeaveEvidence(){return null}}))
function addCalendar(r){
 r.leaveBranches.push({
  variationId:'ready_calendar',
  distinguisherOverride:{pratinjau_rute:'Atasan → HR'},
  ...r.keys['case-2-leave-unspecified'].variationKeys.ready_calendar
 })
}
probe('extended reference',undefined,addCalendar)
probe('extended always working',alwaysWorking,addCalendar)
```

**Pelajaran untuk arsip.** Setelah memperbaiki kasus bukti belum siap, balik isi bukti saat sudah siap. Lalu periksa instruksi yang betul-betul diterima tester. Sebuah rencana internal yang benar masih dapat menghasilkan tindakan manusia yang salah jika keduanya dinilai terpisah.
