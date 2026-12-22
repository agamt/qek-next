// Run one local decision. A successful retry decision consumes the permit.
import fs from 'node:fs';
import { FileAtomicInvestigationStore, runPersistentCallerPipeline } from './lib/investigation-gate.mjs';

try {
  const [storePath, inputPath] = process.argv.slice(2);
  if (process.argv.length !== 4 || !storePath || !inputPath) {
    throw new Error('Usage: node scripts/investigation-check.mjs STORE.json CALL.json');
  }
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const result = runPersistentCallerPipeline(new FileAtomicInvestigationStore(storePath), input);
  console.log(JSON.stringify(result));
  process.exitCode = result.permitCode === 'PERMIT_CONSUMED' && result.dispatchedCount === 1 ? 0 : 2;
} catch (err) {
  // Avoid printing raw evidence from JSON parse errors.
  console.error(JSON.stringify({ error: err.code || (err instanceof SyntaxError ? 'INVALID_JSON' : err.message) }));
  process.exitCode = 1;
}
