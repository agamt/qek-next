import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { httpTransport, replayTransport, runSession } from './m1/session.mjs'

const { values: args } = parseArgs({ options: {
  model: { type: 'string' }, interactive: { type: 'boolean' }, http: { type: 'boolean' },
  replay: { type: 'string' }, permutation: { type: 'string' }, 'branch-order': { type: 'string' },
  help: { type: 'boolean' }
} })
const usage = `node run-m1.mjs (--interactive | --http) --model NAME [--permutation default|rotate|reverse] [--branch-order default|reverse]
node run-m1.mjs --replay FILE
HTTP uses M1_ENDPOINT (full chat completions URL) and optional M1_API_KEY.`

async function main() {
  if (args.help) return console.log(usage)
  if ([args.http, args.interactive, args.replay].filter(Boolean).length !== 1 ||
      (args.replay && Object.keys(args).length !== 1) ||
      (!args.replay && !args.model?.trim()) ||
      !['default','rotate','reverse'].includes(args.permutation ?? 'default') ||
      !['default','reverse'].includes(args['branch-order'] ?? 'default')) throw new Error(usage)

  const replay = args.replay ? replayTransport(args.replay) : null
  const config = replay?.header.config ?? {
    transport: args.http ? 'http' : 'interactive', model: args.model,
    permutation: args.permutation ?? 'default', branchOrder: args['branch-order'] ?? 'default'
  }

  let complete = replay?.complete
  let reader
  if (args.http) {
    const endpoint = process.env.M1_ENDPOINT
    if (!endpoint) throw new Error('Set M1_ENDPOINT to an explicit chat completions URL')
    complete = httpTransport({ endpoint, model: args.model, key: process.env.M1_API_KEY })
    config.origin = new URL(endpoint).origin
    config.stream = false
  }

  const directory = fileURLToPath(new URL('./reports/m1/', import.meta.url))
  mkdirSync(directory, { recursive: true })
  const path = join(directory, randomUUID() + '.jsonl')
  writeFileSync(path, '', { flag: 'wx', mode: 0o600 })
  console.error('Archive:', path)
  const record = event => appendFileSync(path, JSON.stringify({ time: new Date().toISOString(), ...event }) + '\n')
  if (args.interactive) {
    reader = createInterface({ input: process.stdin, crlfDelay: Infinity })
    const lines = reader[Symbol.asyncIterator]()
    complete = async messages => {
      console.log(JSON.stringify(messages))
      console.error('Gunakan konteks baru. Tempel satu objek JSON dalam satu baris.')
      const line = await lines.next()
      if (line.done) throw new Error('Input ended before completion')
      return { content: line.value, reportedModel: null }
    }
  }

  try {
    const report = await runSession({ config, complete, record, replay })
    console.log(JSON.stringify({ mode: replay ? 'replay' : config.transport,
      schemaVersion: report.schemaVersion, ...report.modelRun, pass: report.pass,
      cases: Object.fromEntries(Object.entries(report.cases).map(([id, c]) => [id, c.passed])) }, null, 2))
    if (!report.pass) process.exitCode = 1
  } catch (err) {
    record({ type: 'aborted', error: err.name })
    throw err
  } finally {
    reader?.close()
  }
}

main().catch(err => {
  console.error(err.message)
  process.exitCode = 2
})
