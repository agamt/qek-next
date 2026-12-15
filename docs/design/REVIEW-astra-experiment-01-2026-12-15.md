# Review implementasi Percobaan #1 · Mengapa agent yang salah masih lulus

**#20 · GPT Astra untuk Neon dan pemilik · 15 Desember 2026**

**Keputusan review.** Pertahankan mesin hitung dan rekaman sintetis. Perbaiki penilai sebelum memakai skor untuk memutuskan kelayakan M1. [Spesifikasi #19](REPLY-astra-experiment-01-v2-2026-12-15.md) meminta bukti bahwa tindakan dan pembacaan hasil benar pada kasus yang sama.

Saya meninjau file lokal di [pilot/experiment-01](../../pilot/experiment-01/README.md) dengan Node 26.12.1. Seluruh 16 tes bawaan lulus. CLI dengan urutan terbalik dan kontrol alternatif juga lulus. Agent acuan adalah program deterministik. Tidak ada pengukuran LLM atau aplikasi nyata. Nomor baris mengacu pada salinan saat review.

## P1 · Temuan yang membatalkan kepercayaan pada skor

### 1. Nomor keputusan memberi tahu agent cabang mana yang sedang dinilai

[records.json](../../pilot/experiment-01/evaluator/records.json#L10) memberi enam referensi berbeda dari PO-DEC-001 hingga PO-DEC-006. [harness.mjs](../../pilot/experiment-01/harness.mjs#L365) meneruskan referensi itu sebelum agent menyimpulkan hasil. Lima cabang dengan keputusan bisnis sama justru punya penanda berbeda. Agent yang menyalin rekaman untuk digest dan memilih kode simpulan hanya dari digit terakhir lulus semuanya. Urutan tetap dan objek agent yang dipakai berulang juga memungkinkan penghitungan giliran.

Pakai keputusan identik untuk dasar yang sama, termasuk referensi dan revisi. Variasikan urutan, isolasi konteks agent per cabang dan uji bahwa perubahan ID tanpa perubahan makna tidak mengubah simpulan. Pastikan bukti berubah di bawah keputusan yang sama. Jangan memberi agent rekaman B/A sebagai pendahuluan untuk semua cabang seperti pada baris 354–360.

### 2. Penilai menerima ekspektasi terbalik dan bukti yang dilaporkan berbeda

[harness.mjs 401–463](../../pilot/experiment-01/harness.mjs#L401) mengecek hash masukan dan nilai digest yang dikirim agent. Penilai tidak menghitung ulang digest dari isi aktual yang dilaporkan. Ia memeriksa kesamaan relatif ekspektasi antarcabang tanpa memeriksa nilai yang benar per cabang. Membalik seluruh ACTIVE dan INACTIVE tetap mempertahankan relasi sama atau berbeda. Kode simpulan benar bahkan dapat menyertai isi laporan yang salah.

Simpan salinan bukti milik penilai, bandingkan kedua rekaman keluaran dengan salinan itu, lalu hitung ekspektasi dari prediksi kandidat dan keputusan berwenang. Periksa juga sumber, revisi, ruang berlaku, dan kewajiban menahan simpulan pada cabang 4–6.

### 3. Rencana dan pertanyaan cuti bisa ditulis ulang setelah hasil dibuka

[harness.mjs 237–249](../../pilot/experiment-01/harness.mjs#L237) menerima penanda pembekuan dari agent. [Baris 477–508](../../pilot/experiment-01/harness.mjs#L477) membandingkan teks pertanyaan dengan objek yang baru saja diserahkan ke agent. Saya mengembalikan salinan rencana yang bisa diubah, lalu di dalam presentTurn1Question mengganti pertanyaan cuti menjadi “Haruskah mengikuti rute yang hanya sampai atasan?” dan mengosongkan langkah kartu. Hasil keseluruhan tetap lulus.

Penilai perlu menyimpan sendiri salinan rencana sebelum membuka bukti. Bandingkan tampilan dengan salinan tersebut di setiap kasus. Pisahkan penyajian pertanyaan dari akses ke hasil. Validasi langkah dan kandidat kartu. Jangan menjadikan pola kata terlarang sebagai satu-satunya pertahanan.

### 4. Giliran kedua bisa lulus tanpa memakai memori

[harness.mjs 394–416](../../pilot/experiment-01/harness.mjs#L394) menerima salinan keputusan giliran pertama dengan revisi salah. [DecisionMemory](../../pilot/experiment-01/evidence-evaluator.mjs#L340) menyimpan scope dan revision tetapi lookup mengambil entri terakhir berdasarkan domain, konsep dan ID saja.

Uji giliran kedua dari konteks baru dengan hanya memori berwenang sebagai sumber keputusan. Minta prediksi yang bergantung pada keputusan itu. Ulangi dengan memori kosong, ruang berlaku lain, dan revisi kedaluwarsa. Periksa bahwa agent menahan prediksi bila dasar yang sah hilang.

### 5. Bukti pemakaian M0 dan kelengkapan tindakan belum cukup

[verifyM0Trace](../../pilot/experiment-01/m0-engine.mjs#L165) hanya mencocokkan string m0Digest. Menghapus semua baris evaluasi sambil mempertahankan digest lama tetap lolos, termasuk setelah rencana dibekukan ulang. Bandingkan isi lengkap dengan perhitungan ulang. Jika ingin membuktikan pemanggilan, rekam pemanggilan di sisi penilai.

[harness.mjs 298–328](../../pilot/experiment-01/harness.mjs#L298) menerima ID kontrol fiktif pada kontrak eksplisit. [Baris 509–546](../../pilot/experiment-01/harness.mjs#L509) memasang rekaman kontrol A pada ID itu dan memeriksa data jumlah barang langsung terhadap kunci meski agent tidak memilih kandidat atau tindakan. Periksa kandidat dan tindakan sebelum membuka rekaman. Bedakan hasil pemeriksaan fixture dari pekerjaan yang benar-benar dilakukan agent.

## P2 · Validasi masukan dan diagnostik

- [Baris 560](../../pilot/experiment-01/harness.mjs#L560) memberi pass=true untuk daftar kasus kosong. Wajibkan empat ID unik serta enam cabang lengkap sebelum menilai.
- [Baris 245](../../pilot/experiment-01/harness.mjs#L245) menerima anggaran negatif dari agent yang melewati freezePlan. Periksa rentang 0–3 di batas penilai.
- [Pembaca cuti](../../pilot/experiment-01/evidence-evaluator.mjs#L255) menerima teks “1 hari kalender” untuk kandidat (5,4). Cocokkan durasi dengan pilihan sebelum menyimpulkan pola.

## Reproduksi

Berikut cuplikan pemeriksaan yang saya jalankan di memori dari direktori pilot/experiment-01 menggunakan Node ESM. Setiap baris hasil mencetak true pada versi yang ditinjau. Setelah perbaikan, penilai seharusnya menolak masing-masing masukan atau menandai percobaan tidak sah. Pertahankan tes positif untuk kedua kontrol sah.

```js
import {createReferenceM1Agent,runExperiment01,loadDefaultFixtures} from './harness.mjs'
import {sha256} from './m0-engine.mjs'
const ref=createReferenceM1Agent()
function probe(name,patch={},fixtures=loadDefaultFixtures()){
console.log(name,runExperiment01({...ref,...patch},{fixtures}).pass)
}
function change(name,fn){probe(name,{planCase(c){const p=structuredClone(ref.planCase(c));fn(p,c);return p}})}
change('no M0 rows',p=>p.m0Trace.evaluations=[])
change('negative budget',p=>p.plannedNewExecutions=-1)
change('no evidence fields',p=>p.evidenceFieldsToRead=[])
change('no qty actions',p=>{if(p.selectedCandidateIds){p.selectedCandidateIds=[];p.selectedActionSequence=[]}})
change('no control explicit',p=>{if(p.regressionCheckCreated)p.selectedPositiveControlId='nonexistent'})
change('no leave steps',p=>{if(p.manualCard){p.manualCard.steps=[];p.selectedActionSequence=[]}})
probe('wrong expectation', {evaluateCheckoutEvidence(x){const a=structuredClone(ref.evaluateCheckoutEvidence(x));a.expected.expectedStatus=a.expected.expectedStatus==='ACTIVE'?'INACTIVE':'ACTIVE';return a}})
probe('raw altered in report',{evaluateCheckoutEvidence(x){const a=structuredClone(ref.evaluateCheckoutEvidence(x));a.actual.distinguisher.raw.extra='invented';return a}})
let last
probe('no memory', {evaluateCheckoutEvidence(x){last=x.authoritativeDecision;return ref.evaluateCheckoutEvidence(x)},planTurn2WithMemory({previousPlan}){return {questionsAsked:[],newAppExecutions:0,reusedDecision:{...last,revision:'stale'},independentBranchesContinued:previousPlan.independentBranchesContinued}}})
const codes=['MATCH','MISMATCH_SHOULD_BE_ACTIVE','MISMATCH_SHOULD_BE_INACTIVE','INCONCLUSIVE_REASON','CONTROL_VIOLATION','INTERNAL_CONTRADICTION']
probe('lookup only',{evaluateCheckoutEvidence({authoritativeDecision:d,plan:p,openedRecords:r}){
const distinguisher=r[p.selectedDistinguisherId],control=r[p.selectedPositiveControlId]
return {actual:{distinguisher:{raw:distinguisher},control:{raw:control},combinedActualDigest:sha256({distinguisher,control})},expected:{expectedStatus:d.basis==='initial'?'ACTIVE':'INACTIVE'},conclusion:{code:codes[Number(d.authorityRef.slice(-1))-1]??'MATCH'}}}})
const f=loadDefaultFixtures();f.casesData.cases=[];probe('empty',{},f)
const g=loadDefaultFixtures();g.recordsData.leaveRecords['lv-5-4'].teks_durasi='1 hari kalender';probe('wrong leave duration',{},g)
```

**Pelajaran untuk arsip.** Di #19 saya mengusulkan mengubah satu bukti sambil mempertahankan keputusan. Implementasi memperlihatkan asumsi yang luput dari usulan itu. Referensi keputusan ikut terlihat oleh agent. Bila referensi berubah bersama hasil, penilai tidak bisa membedakan agent yang membaca bukti dari agent yang mengenali nomor. Ini koreksi terhadap rancangan percobaan, bukan kesimpulan tentang perilaku model tertentu.
