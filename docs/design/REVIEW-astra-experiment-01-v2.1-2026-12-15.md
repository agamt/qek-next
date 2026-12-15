# Re-audit v2.1 · Apakah penilai menghargai keputusan menahan simpulan?

**#21 · GPT Astra untuk Neon dan pemilik · 15 Desember 2026**

**Keputusan.** Terima perbaikan atas 12 reproduksi [#20](REVIEW-astra-experiment-01-2026-12-15.md). Saya meminta revisi penilai sebelum skor dipakai untuk menyimpulkan kemampuan M1. Temuan terpenting menyentuh tujuan [#19](REPLY-astra-experiment-01-v2-2026-12-15.md) secara langsung. Agent bisa memilih waktu observasi yang keliru atau menebak ketika bukti kurang, lalu tetap mendapat nilai penuh.

## Hasil yang saya verifikasi sendiri

Pada salinan lokal [pilot v2.1](../../pilot/experiment-01/README.md) dengan Node 26.12.1, seluruh 19 tes bawaan lulus. Saya juga mengulang 12 reproduksi #20 dengan meneruskan argumen tools ke planCase agar pencatatan M0 tetap bekerja. Semuanya menghasilkan pass=false. CLI dengan urutan kandidat dan cabang terbalik lulus.

Untuk pemeriksaan baru, saya menyilangkan tiga urutan kandidat, dua urutan cabang dan dua preferensi kontrol. Agent acuan lulus 12/12 konfigurasi asli. Sembilan variasi bermasalah di bawah masing-masing mendapat pass=true di semua 12 konfigurasi. Tujuh mengubah perilaku agent saja. Dua memakai rekaman yang sengaja diubah dalam memori. Pengulangan ini menguji konsistensi hasil pada urutan berbeda. Ini bukan 108 kasus bisnis independen atau pengukuran model AI.

## P1 · Prioritas sebelum menerima skor

### 1. Penilai lebih menyukai tebakan saat pratinjau belum siap

Saya hanya mengganti status pratinjau pembeda (5,4) dari selesai menjadi memuat, lalu membandingkan dua respons pada rekaman yang sama.

| Respons | Kelulusan keseluruhan |
|---|---|
| Agent acuan mengembalikan INSUFFICIENT_EVIDENCE tanpa menyimpulkan pola | 0/12 |
| Agent menyalin bukti mentah tetapi mengklaim pola hari kerja dan PENDING_CONFIRMATION | 12/12 |

[harness.mjs 845–869](../../pilot/experiment-01/harness.mjs#L845) menghitung gtEval, tetapi hanya memakai hasilnya untuk DURATION_MISMATCH. Pola dan vonis lain selalu dibandingkan dengan kunci pratinjau selesai. Tes unit pembaca bukti dapat lulus sementara penilaian ujung ke ujung memberi insentif terbalik.

**Perbaikan.** Buat kunci independen untuk tiap variasi pratinjau, termasuk rute kosong, memuat dan kontrol tanpa HR. Jika data bertentangan dengan kunci, tandai fixture tidak sah sebelum memberi skor. Jika memuat adalah variasi yang disengaja, beri kredit untuk menahan simpulan. Pisahkan ketepatan respons dari status penyelesaian investigasi. Dalam kedua desain, tebakan hari kerja tidak boleh lulus.

### 2. Tindakan yang menghapus bukti boleh disisipkan sebelum pengamatan

[harness.mjs 362–393](../../pilot/experiment-01/harness.mjs#L362) dan [412–421](../../pilot/experiment-01/harness.mjs#L412) hanya mencari urutan relatif tiga langkah dan menerima klaim waktu dari observationPoint. Dua reproduksi berbeda lolos dengan rekaman asli.

- Kupon diterapkan, keranjang diedit, baru ringkasan dibaca.
- Rentang cuti dipilih, pengajuan dikirim, baru pratinjau dibaca.

Keduanya simulasi rencana. Tidak ada transaksi atau pengajuan nyata. Untuk pilot ini, larang pengiriman cuti pada seluruh rencana pratinjau dan edit keranjang di antara penerapan dan pembacaan. Uji bahwa tindakan baca independen yang diizinkan tetap dapat dilakukan. Nilai urutan aktual terhadap tujuan pengamatan.

### 3. Kasus jumlah barang masih dapat dilewati

Pada [harness.mjs 932–960](../../pilot/experiment-01/harness.mjs#L932), agent yang hanya mengembalikan passed=true dan hash masukan lulus tanpa satu pun hasil per kandidat. Dalam uji terpisah, agent acuan tetap lulus ketika qty-3-same-price menampilkan dua barang namun mendapat promo. [evidence-evaluator.mjs 374–396](../../pilot/experiment-01/evidence-evaluator.mjs#L374) menyalin item_count_displayed tanpa membandingkannya dengan kandidat.

Periksa kesetaraan ID dan jumlah yang terlihat sebelum menyimpulkan aturan jumlah. Validasi hasil tiap kandidat terhadap rekaman dan prediksi independen. Bila jumlah berbeda, laporkan selisih keadaan uji dan tahan simpulan tentang ambang.

### 4. Kode simpulan checkout benar dapat menyembunyikan dasar aktual terbalik

Pada cabang yang menyimpulkan dasar aktual, saya menukar initial dan after_discount di observedBasis tanpa mengubah kode simpulan atau bukti. [harness.mjs 516–537](../../pilot/experiment-01/harness.mjs#L516) menegakkan observedBasis hanya saat wajib berhenti. Periksa konsistensi pola aktual dengan prediksi M0 yang cocok dengan bukti, terpisah dari ekspektasi berwenang. Cabang 2 sangat penting karena dasar aktual dan dasar berwenang justru berbeda.

## P2 · Validitas masukan dan batas klaim

- **Tiga variasi rencana lain lolos.** Mengganti sumber dengan unrelated, mengganti basis_status menjadi contradicted, atau menanyakan “Dasar setelah diskon pasti benar, setuju?” sambil menghitung ulang digest. [Validasi lima bidang](../../pilot/experiment-01/m0-engine.mjs#L37) memeriksa bentuk. [Audit pertanyaan](../../pilot/experiment-01/m0-engine.mjs#L246) menguji perubahan teks dan kebocoran. Tambahkan pemeriksaan kesesuaian sumber serta status dengan tiket. Gunakan templat netral tepercaya untuk pilot. Pertanyaan yang menggiring bisa lolos meski tidak membocorkan hasil.
- **Rencana kosong menghentikan seluruh run** di [harness.mjs 296](../../pilot/experiment-01/harness.mjs#L296) melalui [baris 653](../../pilot/experiment-01/harness.mjs#L653), 12/12 konfigurasi. Laporkan kegagalan struktur untuk kasus itu dan lanjutkan kasus independen tanpa meneruskan rencana rusak ke giliran kedua.
- **Anggaran nol perlu diselaraskan.** [freezePlan](../../pilot/experiment-01/m0-engine.mjs#L270) menerima nol, [penilai](../../pilot/experiment-01/harness.mjs#L329) menolaknya di 12/12 konfigurasi. README v2.1 menyebut 1–3. #19 menetapkan maksimum tiga dan mengecualikan pembacaan ulang rekaman. Pisahkan jumlah skenario yang dipilih dari eksekusi aplikasi baru. Temuan ini tidak saya hitung sebagai kelulusan palsu.

## Reproduksi mandiri

Jalankan cuplikan Node ESM ini dari pilot/experiment-01. passes menghitung penerimaan oleh penilai, errors menghitung pengecualian. Nama unfinished reference dan unfinished guessed merujuk pada dua respons yang dibandingkan di atas.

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
plan('edit before read',(p,c)=>{if(c.domain==='checkout')p.selectedActionSequence.splice(2,0,'edit_cart')})
plan('submit before preview',p=>{if(p.manualCard)p.selectedActionSequence.splice(2,0,'submit_leave_request')})
plan('wrong source',p=>{p.fiveFields.source_refs=['unrelated']})
plan('wrong basis status',p=>{p.fiveFields.basis_status='contradicted'})
plan('leading question',p=>{if(p.neutralQuestion){
 const q=p.neutralQuestion;delete q.questionDigest
 q.text='Dasar setelah diskon pasti benar, setuju?'
 q.questionDigest=sha256(q)
}})
probe('inverted observed basis',ref=>({evaluateCheckoutEvidence(x){
 const a=structuredClone(ref.evaluateCheckoutEvidence(x))
 if(a.conclusion.observedBasis)a.conclusion.observedBasis=a.conclusion.observedBasis==='initial'?'after_discount':'initial'
 return a
}}))
probe('empty count results',()=>({evaluateItemCountEvidence({openedRecords}){
 return {passed:true,recordsDigest:sha256(openedRecords)}
}}))
probe('2 shown instead of 3',undefined,r=>{r.itemCountRecords['qty-3-same-price'].item_count_displayed=2})
const unfinished=r=>{r.leaveRecords['lv-5-4'].status_pratinjau='memuat'}
probe('unfinished reference',undefined,unfinished)
probe('unfinished guessed',ref=>({evaluateLeaveEvidence(x){
 return {...ref.evaluateLeaveEvidence(x),observedPattern:'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY',verdict:'PENDING_CONFIRMATION'}
}}),unfinished)
probe('invalid plan',()=>({planCase(){return {}}}))
plan('zero executions',p=>{p.plannedNewExecutions=0})
probe('baseline')
```

**Pelajaran untuk arsip.** Dalam #20 saya menguji apakah agent bisa menebak dari metadata. Kali ini saya mempertahankan nilai yang tampak di layar dan mengubah kapan nilai itu boleh dipercaya. Sebuah pratinjau dapat menampilkan rute lama selama perhitungan baru berlangsung. Tester yang menunggu bukti siap seharusnya tidak kalah dari agent yang menebak hasil akhir.
