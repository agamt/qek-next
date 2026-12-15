import { readFileSync } from 'node:fs'
import { createM1Factory } from './adapter.mjs'
import { loadDefaultFixtures, runExperiment01Async } from '../harness.mjs'
import { sha256 } from '../m0-engine.mjs'

export function httpTransport({ endpoint, model, key, timeoutMs = 90000 }) {
  const url = new URL(endpoint)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('Use HTTPS or loopback HTTP, without embedded credentials, query or fragment')
  }
  return async messages => {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({ model, messages, stream: false })
    })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const body = await response.json()
    const content = body.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('Missing choices[0].message.content')
    return { content, reportedModel: body.model ?? null, usage: body.usage ?? null,
      responseId: body.id ?? null, finishReason: body.choices[0].finish_reason ?? null }
  }
}

// A replay uses only recorded responses. Never substitute an answer for a different prompt.
export function replayTransport(path) {
  const events = readFileSync(path, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line))
  const header = events[0]
  const last = events.at(-1)
  if (header?.type !== 'start' || last?.type !== 'finish') throw new Error('Incomplete archive')
  const turns = events.filter(event => ['request', 'response'].includes(event.type))
  const checkpoints = events.filter(e => ['public','sealed','m0','question'].includes(e.type))
  let index = 0
  let checked = 0
  return {
    header,
    check(event) {
      if (!['public','sealed','m0','question'].includes(event.type)) return
      const { time, ...original } = checkpoints[checked++] ?? {}
      if (sha256(original) !== sha256(event)) throw new Error('Replay checkpoint mismatch: ' + event.type)
    },
    async complete(messages) {
      const request = turns[index++]
      const response = turns[index++]
      if (request?.type !== 'request' || response?.type !== 'response' ||
          JSON.stringify(request.messages) !== JSON.stringify(messages)) {
        throw new Error('Replay prompt mismatch at request ' + index / 2)
      }
      const { content, reportedModel, usage, responseId, finishReason } = response
      return { content, reportedModel, usage, responseId, finishReason }
    },
    verify(report) {
      if (turns.length !== index || checked !== checkpoints.length || sha256(report) !== sha256(last.report)) {
        throw new Error('Replay diverged from archived report')
      }
    }
  }
}

export async function runSession({ config, complete, record, replay }) {
  const fixtures = loadDefaultFixtures()
  const fixtureDigest = sha256(fixtures)
  if (replay && replay.header.fixtureDigest !== fixtureDigest) throw new Error('Replay fixture mismatch')
  const { permutation, branchOrder, model } = config
  const reportedModels = new Set()
  let calls = 0
  let unreported = 0
  let invalid = 0
  function log(event) {
    replay?.check(event)
    if (event.type === 'response') {
      calls++
      if (event.reportedModel) reportedModels.add(event.reportedModel)
      else unreported++
    }
    if (event.type === 'invalid') invalid++
    record(event)
  }
  log({ type: 'start', protocol: 'm1-json-v1', config, fixtureDigest, replay: Boolean(replay) })
  const factory = createM1Factory({ name: 'm1/' + model, complete, record: log })
  const report = await runExperiment01Async(factory, { fixtures, permutation, branchOrder })
  report.modelRun = { requestedModel: model, reportedModels: [...reportedModels], calls, unreported, invalid }
  if (invalid) report.pass = false
  if (reportedModels.size > 1) {
    report.modelRun.mixedModels = true
    report.pass = false
  }
  replay?.verify(report)
  log({ type: 'finish', report })
  return report
}
