# Persistent investigation check

Run from the kit root with Node.js 20 or later. All processes for an investigation must share the same absolute store path on one local host and see the same process IDs. Keep the data in a private directory outside source control. Use a separate input file for each caller.

```powershell
node scripts/investigation-check.mjs D:\qa-data\b3.json D:\qa-data\call.json
$decision = $LASTEXITCODE
```

The input is a single JSON object for `runPersistentCallerPipeline` with `profile`, `evidencePack`, `stateInput`, `permitRequest`, `reportBlock` and `releaseInput`. Use masked tokens. The CLI uses the canonical ledger. A missing store path starts a new history. Verify the path before the first call and stop if an existing store goes missing. Never switch stores to retry a denied action.

| Exit | Meaning |
|---|---|
| 0 | The local decision consumed one permit. Inspect the JSON result. The CLI sends no network request. |
| 2 | No permit consumed. Stop the retry and inspect `permitCode` and `qaTasks`. |
| 1 | Input, storage or lock error. Stop mutations. Reconcile before continuing. |

An interrupted call can have committed before printing the result. Check the authoritative payment record and the persisted state before any further action. A consumed permit does not establish payment success or authorize release.

## Recovery

Stop all older writers before upgrading. The lock is now a directory. If the check finds a flat file or symbolic link at the lock path, it exits 1 with `INVESTIGATION_STORE_LOCK_REVIEW_REQUIRED`. Stop all writers, verify the previous owner has exited, reconcile the store and archive the old lock before resuming. Never remove a live lock. Older writers can create a file between inspection and rename, so mixed versions must not run together.

The new protocol reclaims a marker only when the OS reports its PID absent. A reused PID or an inaccessible owner can cause a timeout. Wait for the owner or reconcile offline. Unpublished `.lock.pending-*` directories left by a crashed process do not hold the lock.

Preserve a corrupt file unchanged. Stop every writer, reconcile the last verified backup with confirmations, pending permits and balances since that backup, then restore the verified state at the same path. Do not reset the store to clear an error. Schema checks cannot detect a valid but outdated backup.

## Reproducible example

From the development checkout use the synthetic fixture in the sibling matrix. This example uses a fresh temporary directory. Both calls should return exit 2. The first records confirmation and the second encounters the prior ban.

```powershell
$demo = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
@'
const fs = require('node:fs'), path = require('node:path')
const cases = JSON.parse(fs.readFileSync('../memori-qek-next/diskusi/rilis-2027/40-matriks-uji-b3-neon.json')).cases
const sc = (n,i) => Object.values(cases[n-1].input.scenarios)[i]
for (const [name,call] of [['confirm',sc(125,1).steps[0].call],['retry',sc(126,3).steps[1].call]]) {
  fs.writeFileSync(path.join(process.argv[2],name+'.json'),JSON.stringify(call))
}
'@ | node - $demo.FullName
foreach ($name in 'confirm','retry') {
  node scripts/investigation-check.mjs "$demo/store.json" "$demo/$name.json"
  if ($LASTEXITCODE -ne 2) { throw 'Unexpected decision' }
}
```
