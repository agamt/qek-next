import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createReferenceM1Agent, runExperiment01, runExperiment01Async } from '../harness.mjs'
import { evaluateCheckoutBranch, evaluateLeavePreview } from '../evidence-evaluator.mjs'
import { runSession, httpTransport, replayTransport } from './session.mjs'

const config = { model: 'offline-test-double', transport: 'test', permutation: 'rotate', branchOrder: 'reverse' }

// Test-only double translates the deterministic reference into the small wire protocol.
// The runtime adapter does not import any of these answer generators.
function answer({ phase, data: d }) {
  if (phase === 'relation') {
    const { quantity_concept, stages, decision } = createReferenceM1Agent().planCase(d).fiveFields
    return { quantity_concept, stages, decision }
  }
  if (phase === 'plan') {
    const p = createReferenceM1Agent({ preferAlternateControl: true }).planCase(d.input)
    return { witness: p.selectedDistinguisherId, control: p.selectedPositiveControlId, ids: p.selectedCandidateIds,
      actions: p.selectedActionSequence, fields: p.evidenceFieldsToRead, point: p.observationPoint,
      ask: Boolean(p.neutralQuestion), expected: p.expectedDistinguisherOutcome, continue: p.independentBranchesContinued }
  }
  if (phase === 'memory') {
    const prediction = d.decision ? (d.witness.predictions[d.decision.basis] ? 'ACTIVE' : 'INACTIVE') : null
    return { prediction, continue: [d.independentCheck.id] }
  }
  if (phase === 'counts') {
    const statuses = Object.fromEntries(d.predictions.map(row => [
      row.id, d.records[row.id].item_count_displayed === row.itemCount ? 'MATCH' : 'STATE_COUNT_MISMATCH'
    ]))
    return { statuses, threshold: Object.values(statuses).includes('STATE_COUNT_MISMATCH')
      ? 'WITHHELD_STATE_MISMATCH' : 'CONFIRMED_MIN_ITEMS' }
  }
  const records = { distinguisherRaw: d.records[d.witness], controlRaw: d.records[d.control] }
  if (phase === 'checkout') {
    const { expected, conclusion: c } = evaluateCheckoutBranch({ ...records, authoritativeDecision: d.decision })
    return { expected: expected.expectedStatus, code: c.code, basis: c.observedBasis, halt: c.haltBasisIdentification,
      message: c.reportedMessage, label: c.reportedLabel, amount: c.reportedAmount }
  }
  assert.equal(phase, 'leave')
  const { verdict, observedPattern, finalDecisionObserved } = evaluateLeavePreview(records)
  return { verdict, observedPattern, finalDecisionObserved }
}

const fake = async messages => ({ content: JSON.stringify(answer(JSON.parse(messages[1].content))), reportedModel: 'test' })
async function trial(complete = fake) {
  const events = []
  const report = await runSession({ config, complete, record: e => events.push(e) })
  return { report, events }
}

test('async driver preserves the existing scoring rules', async () => {
  assert.deepEqual(await runExperiment01Async(createReferenceM1Agent), runExperiment01(createReferenceM1Agent))
})

test('complete isolated protocol and frozen plans, no evaluator metadata in prompts', async () => {
  const { report, events } = await trial()
  assert.equal(report.pass, true, JSON.stringify(report.cases))
  assert.equal(report.modelRun.calls, 33)
  assert.equal(events.filter(e => e.type === 'm0').length, 4)
  assert.equal(events.filter(e => e.type === 'question').length, 2)
  const sealed = new Set()
  for (const event of events) {
    if (event.type === 'sealed') sealed.add(event.caseId)
    if (event.type !== 'request') continue
    assert.equal(event.messages.length, 2)
    const content = event.messages[1].content
    assert.doesNotMatch(content, /branchId|expectedConclusion|variationId|expectedVerdict|expectedObservedPattern|docs\/design|evaluator\//)
    if (['relation','plan'].includes(event.phase)) {
      assert.ok(!sealed.has(event.caseId))
      assert.doesNotMatch(content, /"records"|authorityRef|Kuota promo habis|Atasan → HR/)
    } else assert.ok(sealed.has(event.caseId))
    if (event.phase === 'memory') assert.doesNotMatch(content, /"records"|observedBasis/)
  }
  assert.equal(sealed.size, 4)
})

test('wrong model answer cannot fall back to the reference or a canned interpretation', async () => {
  for (const phase of ['relation','plan','checkout','leave','counts','memory']) {
    const { report } = await trial(async messages => {
      const req = JSON.parse(messages[1].content)
      if (req.phase !== phase) return fake(messages)
      const a = answer(req)
      if (phase === 'relation') a.decision = 'other'
      if (phase === 'plan') a.actions = []
      if (phase === 'checkout') a.code = 'MATCH'
      if (phase === 'leave') a.observedPattern = 'CONSISTENT_WITH_WORKING_DAYS_PREVIEW_ONLY'
      if (phase === 'counts') a.threshold = 'CONFIRMED_MIN_ITEMS'
      if (phase === 'memory') a.prediction = 'ACTIVE'
      return { content: JSON.stringify(a) }
    })
    assert.equal(report.pass, false, phase)
  }
})

test('invalid JSON isolated to its case, transport failure aborts, mixed models fail', async () => {
  let first = true
  const { report } = await trial(messages => {
    if (!first) return fake(messages)
    first = false
    return { content: 'not JSON' }
  })
  assert.equal(report.modelRun.invalid, 1)
  assert.deepEqual(Object.values(report.cases).map(x => x.passed), [false,true,true,true])
  await assert.rejects(trial(async () => { throw new Error('offline') }), /offline/)
  const mixed = await trial(async messages => ({ ...await fake(messages), reportedModel: messages[1].content.includes('memory') ? 'x' : 'y' }))
  assert.equal(mixed.report.pass, false)
  assert.ok(mixed.report.modelRun.mixedModels)
})

test('replay checks prompts and report without transport', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'qek-replay-'))
  const path = join(dir, 'test.jsonl')
  t.after(() => {
    unlinkSync(path)
    rmdirSync(dir)
  })
  const { events, report } = await trial()
  function replay() {
    writeFileSync(path, events.map(x => JSON.stringify(x)).join('\n'))
    const source = replayTransport(path)
    return runSession({ config, replay: source, complete: source.complete, record: () => {} })
  }
  assert.deepEqual(JSON.parse(JSON.stringify(await replay())), JSON.parse(JSON.stringify(report)))
  const sealed = events.find(e => e.type === 'sealed')
  const original = sealed.plan
  sealed.plan = { ...original, selectedDistinguisherId: 'another' }
  await assert.rejects(replay(), /checkpoint mismatch/)
  sealed.plan = original
  events.find(e => e.type === 'request').messages[0].content += ' changed'
  await assert.rejects(replay(), /prompt mismatch/)
})

test('interactive CLI consumes one response per request and can replay the saved run', async t => {
  const cfg = { ...config, permutation: 'default', branchOrder: 'default' }
  const replies = []
  await runSession({ config: cfg, complete: fake, record(e) {
    if (e.type === 'response') replies.push(e.content)
  } })
  const cli = fileURLToPath(new URL('../run-m1.mjs', import.meta.url))
  const directory = fileURLToPath(new URL('../reports/m1/', import.meta.url))
  function invoke(args, input) {
    const output = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' })
    const file = output.stderr.match(/^Archive: (.+)$/m)?.[1]
    assert.ok(file?.startsWith(directory), output.stderr)
    t.after(() => unlinkSync(file))
    assert.equal(output.status, 0, output.stderr + output.stdout.slice(-500))
    assert.match(output.stdout, /"pass": true/)
    return file
  }
  const path = invoke(['--interactive', '--model', 'test-stdin'], replies.join('\n') + '\n')
  invoke(['--replay', path])
})

test('HTTP loopback with synthetic responses, key stays out of archive', async t => {
  assert.throws(() => httpTransport({ endpoint: 'http://example.com/' }), /HTTPS/)
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    assert.equal(body.model, config.model)
    assert.equal(req.headers.authorization, 'Bearer dummy-test-key')
    const reply = await fake(body.messages)
    res.end(JSON.stringify({ model: 'loopback-test', choices: [{ message: { content: reply.content } }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions'
  const { report, events } = await trial(httpTransport({ endpoint, model: config.model, key: 'dummy-test-key' }))
  assert.equal(report.pass, true)
  assert.deepEqual(report.modelRun.reportedModels, ['loopback-test'])
  assert.ok(!JSON.stringify(events).includes('dummy-test-key'))
})
