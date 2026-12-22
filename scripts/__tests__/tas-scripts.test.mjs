import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  validateQuarantineNote,
  analyzeReport,
  analyzeCucumberReport,
  buildMarkdownReport,
  evaluateReleaseGate,
} from '../parse-playwright-json.mjs';
import { scanForbidden, scanTraceability } from '../run-qa-checks.mjs';
import { KIT_TOKEN_CAPS, readKitBudget } from '../qa-snapshot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PARSER_PATH = path.resolve(__dirname, '../parse-playwright-json.mjs');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makePwSpec(title, { tags = ['@smoke', '@ui'], status = 'expected', expectedStatus = 'passed', results, annotations = [] } = {}) {
  return {
    title: 'checkout.spec.ts',
    specs: [
      {
        title,
        file: 'tests/ui/checkout.spec.ts',
        line: 10,
        tags,
        tests: [
          {
            projectName: 'chromium',
            status,
            expectedStatus,
            annotations,
            results: results || [{ status: expectedStatus, duration: 120, attachments: [] }],
          },
        ],
      },
    ],
  };
}

test('parse-playwright-json: empty suites fails closed (status Fail + CLI exit 1)', () => {
  const dir = makeTmpDir('qa-pw-empty-');
  try {
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify({ suites: [], errors: [] }), 'utf8');
    const summary = analyzeReport(file, { suites: [], errors: [] }, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');

    const res = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 1);
    assert.match(res.stdout, /0 tests executed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: globalSetup errors[] and hard failures exit 1', () => {
  const summaryErr = analyzeReport(
    'results.json',
    { suites: [makePwSpec('CHK-01')], errors: [{ message: 'globalSetup crash' }] },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summaryErr.canonicalStatus, 'Fail');
  assert.equal(summaryErr.globalErrors.length, 1);

  const summaryFail = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-01', {
          status: 'unexpected',
          results: [{ status: 'failed', duration: 90, error: { message: 'Expected 200 got 500' } }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summaryFail.canonicalStatus, 'Fail');
  assert.equal(summaryFail.failedItems.length, 1);
});

test('parse-playwright-json: flaky and soft-assert findings yield Pass with Findings and --fail-on-flaky exits 1', () => {
  const dir = makeTmpDir('qa-pw-flaky-');
  try {
    const data = {
      suites: [
        makePwSpec('CHK-01 flaky', {
          status: 'flaky',
          results: [
            { status: 'failed', duration: 80, error: { message: 'Timeout' } },
            { status: 'passed', duration: 100, attachments: [] },
          ],
        }),
        makePwSpec('CHK-02 soft-assert', {
          status: 'expected',
          results: [
            {
              status: 'passed',
              duration: 50,
              attachments: [
                {
                  name: 'soft-assert-finding',
                  contentType: 'text/plain',
                  body: Buffer.from('Total mismatch: expected 100 got 99').toString('base64'),
                },
              ],
            },
          ],
        }),
      ],
      errors: [],
    };
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');

    const summary = analyzeReport(file, data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Pass with Findings');
    assert.equal(summary.flakyItems.length, 1);
    assert.equal(summary.softFindingItems.length, 1);

    const resDefault = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(resDefault.status, 0);

    const resStrict = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--now', '2026-12-13', '--fail-on-flaky'],
      { encoding: 'utf8' },
    );
    assert.equal(resStrict.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: @quarantine governance validates issue, calendar date, expiry, and 14-day cap', () => {
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-12-20', '2026-12-13').valid, true);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-12-01', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2027-01-15', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('issue:QA-101 expires:2026-02-31', '2026-12-13').valid, false);
  assert.equal(validateQuarantineNote('expires:2026-12-20', '2026-12-13').valid, false);

  const expiredSummary = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-03', {
          tags: ['@regression', '@ui', '@quarantine'],
          annotations: [{ type: 'quarantine', description: 'issue:QA-101 expires:2026-12-01' }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(expiredSummary.canonicalStatus, 'Fail');
  assert.equal(expiredSummary.quarantineViolations.length, 1);
});

test('parse-playwright-json: unexpected pass on test.fail() triggers Fail', () => {
  const summary = analyzeReport(
    'results.json',
    {
      suites: [
        makePwSpec('CHK-04', {
          status: 'unexpected',
          expectedStatus: 'failed',
          results: [{ status: 'passed', duration: 60 }],
        }),
      ],
      errors: [],
    },
    '2026-12-13T00:00:00Z',
    '2026-12-13',
  );
  assert.equal(summary.canonicalStatus, 'Fail');
  assert.match(summary.failedItems[0].errors[0], /Confirmation Testing/);
});

test('parse-playwright-json: HTML + evidence extraction works via render-uat-html.mjs', () => {
  const dir = makeTmpDir('qa-pw-html-');
  try {
    const pngBase64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const jsonFile = path.join(dir, 'results.json');
    const htmlFile = path.join(dir, 'report.html');
    const data = {
      suites: [
        makePwSpec('CHK-05', {
          results: [
            {
              status: 'passed',
              duration: 100,
              attachments: [{ name: 'uat-step-final', contentType: 'image/png', body: pngBase64 }],
            },
          ],
        }),
      ],
      errors: [],
    };
    fs.writeFileSync(jsonFile, JSON.stringify(data), 'utf8');
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', jsonFile, '--html', htmlFile, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(htmlFile), true);
    const evFiles = fs.readdirSync(path.join(dir, 'evidence'));
    assert.equal(evFiles.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: Cucumber Track B array format + 0-scenario Fail guard', () => {
  const emptyCuke = analyzeCucumberReport('cucumber.json', [], '2026-12-13T00:00:00Z', '2026-12-13');
  assert.equal(emptyCuke.canonicalStatus, 'Fail');

  const cukeData = [
    {
      name: 'Checkout',
      uri: 'src/features/ui/checkout.feature',
      tags: [{ name: '@ui' }],
      elements: [
        {
          type: 'scenario',
          name: 'CHK-01 Happy Path',
          line: 5,
          tags: [{ name: '@smoke' }],
          steps: [{ keyword: 'Then ', name: 'ok', result: { status: 'passed', duration: 5000000 } }],
        },
        {
          type: 'scenario',
          name: 'CHK-02 Guard',
          line: 10,
          tags: [{ name: '@critical' }],
          steps: [
            {
              keyword: 'Then ',
              name: 'fails',
              result: { status: 'failed', duration: 2000000, error_message: 'Boom' },
            },
          ],
        },
      ],
    },
  ];
  const res = analyzeCucumberReport('cucumber.json', cukeData, '2026-12-13T00:00:00Z', '2026-12-13');
  assert.equal(res.canonicalStatus, 'Fail');
  assert.equal(res.counts.passed, 1);
  assert.equal(res.counts.failed, 1);
  assert.equal(res.tiers['@smoke'].passed, 1);
  assert.equal(res.tiers['@critical'].failed, 1);
  assert.match(buildMarkdownReport(res), /CHK-02 Guard/);
});

test('run-qa-checks: scanForbidden & scanTraceability enforce fixtures, steps, features, and Scenario IDs', () => {
  const dir = makeTmpDir('qa-checks-');
  try {
    fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/steps'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/features'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });

    fs.writeFileSync(path.join(dir, 'fixtures/auth.ts'), 'await page.waitFor' + 'Timeout(500);\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src/steps/cart.steps.ts'), 'await fn().' + 'catch(() => {});\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src/features/cart.feature'), '@only\nScenario: X\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'tests/ui/checkout-cart.spec.ts'),
      'await btn.click({ force: true }); // qa-kit-allow: legacy-portal\ntest("CHK-01: ok", async () => {});\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout-cart.md'),
      '| **Requirement / Contract Ref** | `JIRA-42` |\n### `CHK-01`: Ok\n### `CHK-02`: Missing\n',
      'utf8',
    );

    const forbidden = scanForbidden(dir);
    assert.equal(forbidden.length, 3);

    const trFail = scanTraceability(dir);
    assert.equal(trFail.hits.length, 1);
    assert.match(trFail.hits[0], /CHK-02/);

    fs.appendFileSync(path.join(dir, 'tests/ui/checkout-cart.spec.ts'), 'test("CHK-02: guard", async () => {});\n');
    const trPass = scanTraceability(dir);
    assert.equal(trPass.hits.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: 100% skipped suite fails closed (status Fail + CLI exit 1)', () => {
  const dir = makeTmpDir('qa-pw-allskip-');
  try {
    const data = {
      suites: [
        makePwSpec('CHK-01 skipped', { status: 'skipped', expectedStatus: 'skipped', results: [{ status: 'skipped', duration: 0 }] }),
        makePwSpec('CHK-02 skipped', { status: 'skipped', expectedStatus: 'skipped', results: [{ status: 'skipped', duration: 0 }] }),
      ],
      errors: [],
    };
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify(data), 'utf8');

    const summary = analyzeReport(file, data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');
    assert.match(summary.statusReason, /all-skipped Exit-0 Guard/);

    const res = spawnSync(process.execPath, [PARSER_PATH, '--file', file, '--now', '2026-12-13'], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: multi-file --file merges Cucumber Track B JSON shards', () => {
  const dir = makeTmpDir('qa-cuke-merge-');
  try {
    const shard1 = [
      {
        name: 'Auth',
        uri: 'src/features/api/auth.feature',
        tags: [{ name: '@api' }],
        elements: [
          {
            type: 'scenario',
            name: 'AUTH-01 Login',
            line: 4,
            tags: [{ name: '@smoke' }],
            steps: [{ keyword: 'Then ', name: 'ok', result: { status: 'passed', duration: 1000000 } }],
          },
        ],
      },
    ];
    const shard2 = [
      {
        name: 'Cart',
        uri: 'src/features/ui/cart.feature',
        tags: [{ name: '@ui' }],
        elements: [
          {
            type: 'scenario',
            name: 'CART-01 Add',
            line: 5,
            tags: [{ name: '@critical' }],
            steps: [{ keyword: 'Then ', name: 'fails', result: { status: 'failed', duration: 2000000, error_message: 'Err' } }],
          },
        ],
      },
    ];
    const f1 = path.join(dir, 'cuke-1.json');
    const f2 = path.join(dir, 'cuke-2.json');
    fs.writeFileSync(f1, JSON.stringify(shard1), 'utf8');
    fs.writeFileSync(f2, JSON.stringify(shard2), 'utf8');

    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', f1, '--file', f2, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 1);
    assert.match(res.stdout, /Total: 2 \| Passed: 1 \| Failed: 1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: catches fixme/@wip, blocks qa-kit-allow on .only, rejects wave* & comment-only IDs', () => {
  const dir = makeTmpDir('qa-checks-strict-');
  try {
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/features'), { recursive: true });

    fs.writeFileSync(
      path.join(dir, 'tests/ui/checkout-cart.spec.ts'),
      [
        'test.' + 'fixme("CHK-00: broken", async () => {});',
        'test.' + 'only("CHK-01: focused", async () => {}); // qa-kit-allow: temporary',
        'await btn.click({ force: true }); // qa-kit-allow: legacy-portal',
        '// CHK-02 only in comment',
        'test("CHK-01: ok", async () => {});',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(path.join(dir, 'src/features/other.feature'), '@wip\nScenario: Y\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout-cart.md'),
      '| **Requirement / Contract Ref** | `TBD` |\n### `CHK-01`: Ok\n### `CHK-02`: CommentOnly\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenarios/wave2-cart.md'),
      '| **Requirement / Contract Ref** | `JIRA-9` |\n',
      'utf8',
    );

    const forbidden = scanForbidden(dir);
    assert.equal(forbidden.length, 3);
    assert.equal(forbidden.suppressed, 1);

    const tr = scanTraceability(dir);
    assert.equal(tr.hits.length, 4);
    assert.ok(tr.hits.some((h) => /Requirement \/ Contract Ref/.test(h)));
    assert.ok(tr.hits.some((h) => /CHK-02/.test(h)));
    assert.ok(tr.hits.some((h) => /forbidden wave\* batch filename/.test(h)));
    assert.ok(tr.hits.some((h) => /missing mirrored 1-to-1/.test(h)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: scanTraceability fails closed on specs without scenarios/, root wave* plans, and Automatable Now with [UNEXPLORED]', () => {
  const dir = makeTmpDir('qa-checks-spec-gate-');
  try {
    fs.mkdirSync(path.join(dir, 'tests/ui'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tests/ui/checkout.spec.ts'), 'test("CHK-01: ok", async () => {});\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'wave1-toolshop-test-plan.md'), '# Plan\n', 'utf8');

    const noScenarios = scanTraceability(dir);
    assert.equal(noScenarios.skipped, false);
    assert.equal(noScenarios.hits.length, 2);
    assert.ok(noScenarios.hits.some((h) => /forbidden root wave\*/.test(h)));
    assert.ok(noScenarios.hits.some((h) => /Spec-Before-Code Gate/.test(h)));

    fs.rmSync(path.join(dir, 'wave1-toolshop-test-plan.md'));
    fs.mkdirSync(path.join(dir, 'scenarios'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'scenarios/checkout.md'),
      [
        '| **Requirement / Contract Ref** | `https://example.test/checkout` |',
        '| **Risk Severity** | `TBD` |',
        '| **Testability / Discovery** | `Automatable Now` |',
        '| **Discovery Evidence** | `<fill>` |',
        '### `CHK-01`: Ok',
        '- `[UNEXPLORED: payment step]`',
      ].join('\n'),
      'utf8',
    );

    const badSpec = scanTraceability(dir);
    assert.equal(badSpec.skipped, false);
    assert.equal(badSpec.hits.length, 3);
    assert.ok(badSpec.hits.some((h) => /Risk Severity/.test(h)));
    assert.ok(badSpec.hits.some((h) => /Discovery Evidence/.test(h)));
    assert.ok(badSpec.hits.some((h) => /Automatable Now is forbidden/.test(h)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-snapshot: readKitBudget enforces Two-Tier Token Budget caps (17000 total, 2500 max-file, 850 rule)', () => {
  assert.deepEqual(KIT_TOKEN_CAPS, { coreTotal: 17000, coreMaxFile: 2500, alwaysOnRule: 850 });
  const workspaceRoot = path.resolve(__dirname, '../../..');
  const liveSummary = readKitBudget(workspaceRoot);
  assert.match(liveSummary, /\/17000 tok/);
  assert.match(liveSummary, /\/2500\)/);
  assert.match(liveSummary, /\/850 tok/);
  assert.equal(/\[OVER CAP/.test(liveSummary), false);

  const dir = makeTmpDir('qa-budget-over-');
  try {
    fs.mkdirSync(path.join(dir, 'core'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'core/99-huge.md'), 'word '.repeat(2600), 'utf8');
    const overSummary = readKitBudget(dir);
    assert.match(overSummary, /\[OVER CAP: 99>2500\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-snapshot: review thresholds are inclusive and installed skills override portable copies', () => {
  const dir = makeTmpDir('qa-review-');
  function writeWords(file, count) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'word '.repeat(count));
  }
  try {
    writeWords('core/00-base.md', 1731);
    writeWords('core/06-author.md', 1500);
    writeWords('core/02-check.md', 961);
    for (const id of ['01', '03', '04', '05']) writeWords(`core/${id}-task.md`, 1730);
    writeWords('core/07-scout.md', 3);
    writeWords('wrappers/antigravity/rules/qa-kit-core.md', 577);
    const planning = 'skills/qa-planning-and-audit/SKILL.md';
    writeWords(`wrappers/antigravity/${planning}`, 1000);
    const portable = readKitBudget(dir);
    assert.match(portable, /14450\/17000/);
    assert.match(portable, /\[REVIEW\] 00:2250>=2250, CORE>=14450, RULE>=750/);
    assert.match(portable, /base\(rule\+00\)=3000, max=authoring:7499/);
    assert.match(portable, /authoring=7499, /);
    assert.match(portable, /triage=n\/a/);
    writeWords(`.agents/${planning}`, 1001);
    const installed = readKitBudget(dir);
    assert.match(installed, /authoring=7500 \[REVIEW\]/);
    assert.doesNotMatch(installed, /OVER CAP/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-snapshot: grill includes only the contract and isolation sections, missing sections report n/a', () => {
  const dir = makeTmpDir('qa-grill-path-');
  try {
    for (const file of ['core/00-base.md', 'core/09-grill.md', '.agents/rules/qa-kit-core.md', '.agents/skills/qa-grill/SKILL.md']) {
      const target = path.join(dir, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, 'one');
    }
    const authoring = path.join(dir, 'core/06-author.md');
    fs.writeFileSync(authoring, '### 0.1 Contract\r\n## 1. Skip this section\r\n');
    assert.match(readKitBudget(dir), /grill=n\/a/);
    fs.appendFileSync(authoring, '## 4. Isolation\r\n## 5. Skip this too');
    assert.match(readKitBudget(dir), /grill=12\b/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: REPORT_HISTORY default off writes latest only without runs/', () => {
  const dir = makeTmpDir('qa-hist-off-');
  try {
    const file = path.join(dir, 'results.json');
    const saveFile = path.join(dir, 'reports', 'summary.md');
    const runsDir = path.join(dir, 'reports', 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const env = { ...process.env, REPORT_HISTORY: '', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--save', saveFile, '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);
    assert.equal(fs.existsSync(saveFile), true);
    assert.equal(fs.existsSync(runsDir), false);

    const envFalse = { ...process.env, REPORT_HISTORY: 'false', CI: '' };
    const resFalse = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--save', saveFile, '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env: envFalse },
    );
    assert.equal(resFalse.status, 0);
    assert.equal(fs.existsSync(runsDir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: REPORT_HISTORY=true + --label creates archive folder, meta.json, and index.md', () => {
  const dir = makeTmpDir('qa-hist-basic-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--label', 'regression', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);

    const expectedFolder = '20261213-100000_local_regression_CLEAN-PASS';
    const runFolder = path.join(runsDir, expectedFolder);
    assert.equal(fs.existsSync(path.join(runFolder, 'summary.md')), true);
    const meta = JSON.parse(fs.readFileSync(path.join(runFolder, 'meta.json'), 'utf8'));
    assert.equal(meta.folder, expectedFolder);
    assert.equal(meta.timestamp, '2026-12-13T10:00:00.000Z');
    assert.equal(meta.env, 'local');
    assert.equal(meta.label, 'regression');
    assert.equal(meta.status, 'Clean Pass');
    assert.deepEqual(meta.counts, { passed: 1, failed: 0, flaky: 0, skipped: 0, total: 1 });
    assert.equal(meta.hasHtml, false);
    assert.equal(meta.hasEvidence, false);

    const indexMd = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(indexMd, /Total Archived Runs:\*\* 1/);
    assert.match(indexMd, /20261213-100000_local_regression_CLEAN-PASS\/summary\.md/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: archived HTML isolates ./evidence/ even if latest evidence/ is deleted', () => {
  const dir = makeTmpDir('qa-hist-html-');
  try {
    const pngBase64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const file = path.join(dir, 'results.json');
    const latestHtml = path.join(dir, 'reports', 'uat-report.html');
    const latestEvidence = path.join(dir, 'reports', 'evidence');
    const runsDir = path.join(dir, 'reports', 'runs');
    fs.writeFileSync(
      file,
      JSON.stringify({
        suites: [
          makePwSpec('CHK-05', {
            results: [
              {
                status: 'passed',
                duration: 100,
                attachments: [{ name: 'uat-step-final', contentType: 'image/png', body: pngBase64 }],
              },
            ],
          }),
        ],
        errors: [],
      }),
      'utf8',
    );

    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--html', latestHtml, '--runs-dir', runsDir, '--now', '2026-12-13T11:00:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(res.status, 0);
    assert.match(res.stderr, /\[warn\] UAT HTML archived without --meta/);

    fs.rmSync(latestEvidence, { recursive: true, force: true });

    const runFolder = path.join(runsDir, '20261213-110000_local_uat_CLEAN-PASS');
    const archivedHtml = fs.readFileSync(path.join(runFolder, 'uat-report.html'), 'utf8');
    assert.match(archivedHtml, /src="\.\/evidence\//);
    assert.equal(/\.\.\/evidence\//.test(archivedHtml), false);

    const archivedEvFiles = fs.readdirSync(path.join(runFolder, 'evidence'));
    assert.equal(archivedEvFiles.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: archive precedence (CI=true disables, --history overrides CI, --no-history always disables)', () => {
  const dir = makeTmpDir('qa-hist-prec-');
  try {
    const file = path.join(dir, 'results.json');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');

    const runsCi = path.join(dir, 'runs-ci');
    const resCi = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--runs-dir', runsCi, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: 'true', REPORT_HISTORY: 'true' } },
    );
    assert.equal(resCi.status, 0);
    assert.equal(fs.existsSync(runsCi), false);

    const runsCiForce = path.join(dir, 'runs-ci-force');
    const resCiForce = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--history', '--runs-dir', runsCiForce, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: 'true', REPORT_HISTORY: '' } },
    );
    assert.equal(resCiForce.status, 0);
    assert.equal(fs.existsSync(path.join(runsCiForce, 'index.md')), true);

    const runsNoHist = path.join(dir, 'runs-no-hist');
    const resNoHist = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', file, '--no-history', '--runs-dir', runsNoHist, '--now', '2026-12-13T12:00:00Z'],
      { encoding: 'utf8', env: { ...process.env, CI: '', REPORT_HISTORY: 'true' } },
    );
    assert.equal(resNoHist.status, 0);
    assert.equal(fs.existsSync(runsNoHist), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: --reindex self-heals index.md after manual folder deletion', () => {
  const dir = makeTmpDir('qa-hist-reindex-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');
    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };

    assert.equal(
      spawnSync(
        process.execPath,
        [PARSER_PATH, '--file', file, '--label', 'init', '--runs-dir', runsDir, '--now', '2026-12-13T09:00:00Z'],
        { encoding: 'utf8', env },
      ).status,
      0,
    );
    assert.equal(
      spawnSync(
        process.execPath,
        [PARSER_PATH, '--file', file, '--label', 'regression', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'],
        { encoding: 'utf8', env },
      ).status,
      0,
    );

    assert.match(fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8'), /Total Archived Runs:\*\* 2/);

    const deletedFolder = '20261213-090000_local_init_CLEAN-PASS';
    fs.rmSync(path.join(runsDir, deletedFolder), { recursive: true, force: true });

    const reindexRes = spawnSync(
      process.execPath,
      [PARSER_PATH, '--reindex', '--runs-dir', runsDir, '--now', '2026-12-13T10:05:00Z'],
      { encoding: 'utf8', env },
    );
    assert.equal(reindexRes.status, 0);

    const updatedIndex = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(updatedIndex, /Total Archived Runs:\*\* 1/);
    assert.equal(updatedIndex.includes(deletedFolder), false);
    assert.match(updatedIndex, /20261213-100000_local_regression_CLEAN-PASS/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parse-playwright-json: identical --now and parameters append -2 collision suffix without overwriting', () => {
  const dir = makeTmpDir('qa-hist-collision-');
  try {
    const file = path.join(dir, 'results.json');
    const runsDir = path.join(dir, 'runs');
    fs.writeFileSync(file, JSON.stringify({ suites: [makePwSpec('CHK-01')], errors: [] }), 'utf8');
    const env = { ...process.env, REPORT_HISTORY: 'true', TARGET_ENV: 'local', CI: '' };
    const cliArgs = [PARSER_PATH, '--file', file, '--label', 'init', '--runs-dir', runsDir, '--now', '2026-12-13T10:00:00Z'];

    assert.equal(spawnSync(process.execPath, cliArgs, { encoding: 'utf8', env }).status, 0);
    assert.equal(spawnSync(process.execPath, cliArgs, { encoding: 'utf8', env }).status, 0);

    assert.equal(fs.existsSync(path.join(runsDir, '20261213-100000_local_init_CLEAN-PASS', 'summary.md')), true);
    assert.equal(fs.existsSync(path.join(runsDir, '20261213-100000_local_init_CLEAN-PASS-2', 'summary.md')), true);
    const indexMd = fs.readFileSync(path.join(runsDir, 'index.md'), 'utf8');
    assert.match(indexMd, /Total Archived Runs:\*\* 2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('R1 Tier Gate: @smoke skipped + @regression passed fails closed; @smoke passed passes; --require-tier critical enforces', () => {
  const dir = makeTmpDir('qa-r1-tier-');
  try {
    const r1Data = {
      suites: [
        makePwSpec('SMK-01 skipped', {
          tags: ['@smoke', '@ui'],
          status: 'skipped',
          expectedStatus: 'skipped',
          results: [{ status: 'skipped', duration: 0 }],
        }),
        makePwSpec('REG-01 passed', {
          tags: ['@regression', '@ui'],
          status: 'expected',
          expectedStatus: 'passed',
          results: [{ status: 'passed', duration: 50 }],
        }),
      ],
      errors: [],
    };
    const f1 = path.join(dir, 'r1.json');
    fs.writeFileSync(f1, JSON.stringify(r1Data), 'utf8');

    const summary = analyzeReport(f1, r1Data, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(summary.canonicalStatus, 'Fail');
    assert.ok(summary.evaluation.reasons.some((r) => /REQUIRED_TIER_ZERO_PASSED/.test(r)));

    const resFail = spawnSync(process.execPath, [PARSER_PATH, '--file', f1, '--now', '2026-12-13'], { encoding: 'utf8' });
    assert.equal(resFail.status, 1);
    assert.match(resFail.stdout, /REQUIRED_TIER_ZERO_PASSED/);

    const smokePassData = {
      suites: [makePwSpec('SMK-01 passed', { tags: ['@smoke', '@ui'] })],
      errors: [],
    };
    const f2 = path.join(dir, 'smoke-pass.json');
    fs.writeFileSync(f2, JSON.stringify(smokePassData), 'utf8');
    const resPass = spawnSync(process.execPath, [PARSER_PATH, '--file', f2, '--now', '2026-12-13'], { encoding: 'utf8' });
    assert.equal(resPass.status, 0);
    assert.match(resPass.stdout, /Clean Pass/);

    const resReqCrit = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', f2, '--require-tier', 'critical', '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resReqCrit.status, 1);
    assert.match(resReqCrit.stdout, /REQUIRED_TIER_ZERO_PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-01 Playwright: empty results[] fails closed; expected test.fail() is not softFinding; unexpected pass fails', () => {
  const dir = makeTmpDir('qa-p101-');
  try {
    const emptyResData = {
      suites: [
        {
          title: 'empty.spec.ts',
          specs: [{ title: 'EMP-01', file: 'tests/ui/empty.spec.ts', line: 1, tags: ['@smoke'], tests: [{ results: [] }] }],
        },
      ],
      errors: [],
    };
    const fEmpty = path.join(dir, 'empty-res.json');
    fs.writeFileSync(fEmpty, JSON.stringify(emptyResData), 'utf8');
    const sEmpty = analyzeReport(fEmpty, emptyResData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sEmpty.canonicalStatus, 'Fail');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fEmpty, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);

    const expectedFailData = {
      suites: [
        makePwSpec('TF-01 known bug issue:BUG-42', {
          tags: ['@smoke'],
          status: 'expected',
          expectedStatus: 'failed',
          results: [{ status: 'failed', duration: 40, error: { message: 'Expected button disabled' } }],
        }),
      ],
      errors: [],
    };
    const fTf = path.join(dir, 'test-fail.json');
    fs.writeFileSync(fTf, JSON.stringify(expectedFailData), 'utf8');
    const sTf = analyzeReport(fTf, expectedFailData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sTf.softFindingItems.length, 0);
    assert.equal(sTf.expectedFailItems.length, 1);
    assert.equal(
      spawnSync(process.execPath, [PARSER_PATH, '--file', fTf, '--fail-on-flaky', '--now', '2026-12-13'], { encoding: 'utf8' }).status,
      0,
    );

    const unexpPassData = {
      suites: [
        makePwSpec('TF-02 unexpected pass', {
          tags: ['@smoke'],
          status: 'unexpected',
          expectedStatus: 'failed',
          results: [{ status: 'passed', duration: 40 }],
        }),
      ],
      errors: [],
    };
    const fUnexp = path.join(dir, 'test-fail-unexp.json');
    fs.writeFileSync(fUnexp, JSON.stringify(unexpPassData), 'utf8');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fUnexp, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R2 Cucumber: [passed, pending, skipped] and empty/missing-status steps fail closed; [passed] passes', () => {
  const dir = makeTmpDir('qa-r2-cuke-');
  try {
    const pendingData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          {
            type: 'scenario',
            name: 'CHK-01 partial',
            line: 5,
            tags: [{ name: '@smoke' }],
            steps: [
              { result: { status: 'passed', duration: 1000000 } },
              { result: { status: 'pending', duration: 0 } },
              { result: { status: 'skipped', duration: 0 } },
            ],
          },
        ],
      },
    ];
    const fPending = path.join(dir, 'cuke-pending.json');
    fs.writeFileSync(fPending, JSON.stringify(pendingData), 'utf8');
    const sPending = analyzeCucumberReport(fPending, pendingData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sPending.canonicalStatus, 'Fail');
    assert.ok(sPending.counts.pending > 0);
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fPending, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 1);

    const emptyStepsData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          { type: 'scenario', name: 'CHK-02 empty', line: 10, steps: [] },
          { type: 'scenario', name: 'CHK-03 nostatus', line: 15, steps: [{ name: 'no result' }] },
        ],
      },
    ];
    const sEmpty = analyzeCucumberReport('cuke-empty.json', emptyStepsData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sEmpty.canonicalStatus, 'Fail');

    const passData = [
      {
        name: 'Checkout',
        uri: 'features/checkout.feature',
        elements: [
          {
            type: 'scenario',
            name: 'CHK-04 ok',
            line: 20,
            tags: [{ name: '@smoke' }],
            steps: [{ result: { status: 'passed', duration: 1000000 } }],
          },
        ],
      },
    ];
    const fPass = path.join(dir, 'cuke-pass.json');
    fs.writeFileSync(fPass, JSON.stringify(passData), 'utf8');
    const sPass = analyzeCucumberReport(fPass, passData, '2026-12-13T00:00:00Z', '2026-12-13');
    assert.equal(sPass.canonicalStatus, 'Clean Pass');
    assert.equal(spawnSync(process.execPath, [PARSER_PATH, '--file', fPass, '--now', '2026-12-13'], { encoding: 'utf8' }).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R4 UAT HTML Parity & Defect Status: all-skipped + Ready to Ship shows Fail + CONFLICT; Closed S2 is 0 blockers', () => {
  const dir = makeTmpDir('qa-r4-html-');
  try {
    const skippedData = {
      suites: [
        makePwSpec('CHK-01 skipped', {
          tags: ['@smoke'],
          status: 'skipped',
          expectedStatus: 'skipped',
          results: [{ status: 'skipped', duration: 0 }],
        }),
      ],
      errors: [],
    };
    const metaFile = path.join(dir, 'meta.json');
    const jsonFile = path.join(dir, 'results.json');
    const htmlFile = path.join(dir, 'uat.html');
    fs.writeFileSync(jsonFile, JSON.stringify(skippedData), 'utf8');
    fs.writeFileSync(
      metaFile,
      JSON.stringify({
        reportTitle: 'UAT',
        releaseRecommendation: 'Ready to Ship',
        defects: [
          { id: 'DEF-1', classification: 'Confirmed Defect', severity: 'S2', status: 'Closed' },
        ],
      }),
      'utf8',
    );

    const res = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', jsonFile, '--html', htmlFile, '--meta', metaFile, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 1);
    const html = fs.readFileSync(htmlFile, 'utf8');
    assert.match(html, /class="pill-fail">Fail<\/span>/);
    assert.match(html, /CONFLICT/);
    assert.match(html, /Human Review Required/);
    assert.match(html, /<h2>2\. Exit Criteria Evaluation<\/h2>/);

    const passSummary = analyzeReport(jsonFile, { suites: [makePwSpec('CHK-01')], errors: [] }, '2026-12-13T00:00:00Z', '2026-12-13');
    const evalClosed = evaluateReleaseGate(passSummary, {
      meta: { defects: [{ id: 'D1', classification: 'Confirmed Defect', severity: 'S2', status: 'Closed' }] },
    });
    assert.equal(evalClosed.openBlockers, 0);
    assert.equal(evalClosed.canonicalStatus, 'Clean Pass');

    const evalOpen = evaluateReleaseGate(passSummary, {
      meta: { defects: [{ id: 'D2', classification: 'Confirmed Defect', severity: 'S2', status: 'Open' }] },
    });
    assert.equal(evalOpen.openBlockers, 1);
    assert.equal(evalOpen.canonicalStatus, 'Fail');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R5 Multi-file Merge & Evidence Origin: relative proof.png resolves regardless of order, no overwrite, rejects dupes & foreign JSON', () => {
  const dir = makeTmpDir('qa-r5-merge-');
  try {
    const pngBytes = Buffer.from('89504e470d0a1a0a', 'hex');
    const oneDir = path.join(dir, 'one');
    const twoDir = path.join(dir, 'two');
    fs.mkdirSync(oneDir, { recursive: true });
    fs.mkdirSync(twoDir, { recursive: true });
    fs.writeFileSync(path.join(oneDir, 'proof.png'), pngBytes);
    fs.writeFileSync(path.join(twoDir, 'proof.png'), pngBytes);

    const rOne = {
      suites: [
        makePwSpec('ONE-01', {
          tags: ['@smoke'],
          results: [{ status: 'passed', duration: 50, attachments: [{ name: 'proof', contentType: 'image/png', path: 'proof.png' }] }],
        }),
      ],
      errors: [],
    };
    const rTwo = {
      suites: [
        makePwSpec('TWO-01', {
          tags: ['@critical'],
          results: [{ status: 'passed', duration: 50, attachments: [{ name: 'proof', contentType: 'image/png', path: 'proof.png' }] }],
        }),
      ],
      errors: [],
    };
    const fOne = path.join(oneDir, 'report.json');
    const fTwo = path.join(twoDir, 'report.json');
    fs.writeFileSync(fOne, JSON.stringify(rOne), 'utf8');
    fs.writeFileSync(fTwo, JSON.stringify(rTwo), 'utf8');

    const htmlA = path.join(dir, 'out-a', 'uat.html');
    const evA = path.join(dir, 'out-a', 'evidence');
    const resA = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', fOne, '--file', fTwo, '--html', htmlA, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resA.status, 0);
    assert.equal(fs.readdirSync(evA).length, 2);

    const htmlB = path.join(dir, 'out-b', 'uat.html');
    const evB = path.join(dir, 'out-b', 'evidence');
    const resB = spawnSync(
      process.execPath,
      [PARSER_PATH, '--file', fTwo, '--file', fOne, '--html', htmlB, '--now', '2026-12-13'],
      { encoding: 'utf8' },
    );
    assert.equal(resB.status, 0);
    assert.equal(fs.readdirSync(evB).length, 2);

    const resDup = spawnSync(process.execPath, [PARSER_PATH, '--file', fOne, '--file', fOne], { encoding: 'utf8' });
    assert.equal(resDup.status, 1);
    assert.match(resDup.stderr, /DUPLICATE_INPUT_FILE/);

    const fForeign = path.join(dir, 'foreign.json');
    fs.writeFileSync(fForeign, JSON.stringify({ other: 123 }), 'utf8');
    const resForeign = spawnSync(process.execPath, [PARSER_PATH, '--file', fForeign], { encoding: 'utf8' });
    assert.equal(resForeign.status, 1);
    assert.match(resForeign.stderr, /INVALID_REPORT_FORMAT/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: scanForbidden distinguishes Node fs cleanup from UI forced clicks', () => {
  const dir = makeTmpDir('rm-force-');
  const forceOpt = 'force' + ': true';
  try {
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'tests', 'cleanup.spec.ts'),
      [
        "import fs, { rmSync } from 'node:fs';",
        "import fsp from 'node:fs/promises';",
        "import path from 'node:path';",
        `fs.rmSync(dir, { recursive: true, ${forceOpt} });`,
        `rmSync(path.resolve(path.join(dir, 'sub')), { recursive: true, ${forceOpt} });`,
        'fs.rmSync(dir, {',
        `  recursive: true, ${forceOpt}`,
        '});',
        `await fs.promises.rm(dir, { recursive: true, ${forceOpt} });`,
        `await fsp.rm(dir, { recursive: true, ${forceOpt} });`,
      ].join('\n'),
      'utf8',
    );
    assert.deepEqual([...scanForbidden(dir)], []);

    fs.writeFileSync(
      path.join(dir, 'tests', 'review.spec.ts'),
      [
        "import fs from 'node:fs';",
        "const rm = (opts) => page.getByRole('button').click(opts);",
        `await rm({ ${forceOpt} });`,
        `fs.rmSync(dir, { recursive: true, ${forceOpt} });`,
        `fs.rmSync(dir, { recursive: true, ${forceOpt} }); await page.click('#go', { ${forceOpt} });`,
        'fs.rmSync(dir, {',
        `  recursive: true, ${forceOpt}`,
        '});',
        `fs.rmSync(path.resolve(path.join(dir, 'tmp')), { ${forceOpt} });`,
        `await page.click('#go', { ${forceOpt} });`,
      ].join('\n'),
      'utf8',
    );
    const hits = scanForbidden(dir);
    assert.deepEqual(
      hits.map((h) => Number(h.split(':')[1])),
      [3, 5, 10],
      `expected hits on lines 3,5,10, got ${JSON.stringify(hits)}`,
    );
    assert.ok(hits.every((h) => h.includes('[force-interaction]')));

    // Valid JS modules (verified with node --input-type=module --check) covering:
    // local shadowing inside function, parameter shadowing, local fs namespace shadowing,
    // comment-wrapped active clicks, non-BMP Unicode emoji comments, plus valid cleanup outside shadowed scope.
    const validCases = [
      [
        'local-shadow.spec.js',
        [
          "import { rm } from 'node:fs/promises';",
          `async function act(page) { const rm = opts => page.click('#go', opts);`,
          `  await rm({ ${forceOpt} });`,
          '}',
          `await rm(dir, { ${forceOpt} });`,
        ],
        [3],
      ],
      [
        'param-shadow.spec.js',
        [
          "import { rm } from 'node:fs/promises';",
          'async function act(rm) {',
          `  await rm({ ${forceOpt} });`,
          '}',
          `await rm(dir, { ${forceOpt} });`,
        ],
        [3],
      ],
      [
        'ns-shadow.spec.js',
        [
          "import fs from 'node:fs';",
          'async function act(page) {',
          "  const fs = { rm: opts => page.click('#go', opts) };",
          `  await fs.rm({ ${forceOpt} });`,
          '}',
          `fs.rmSync(dir, { ${forceOpt} });`,
        ],
        [4],
      ],
      [
        'comment-click.spec.js',
        [
          "import fs from 'node:fs';",
          '// fs.rmSync(',
          `await page.click('#go', { ${forceOpt} });`,
          '// )',
        ],
        [3],
      ],
      [
        'unicode-emoji.spec.js',
        [
          "import fs from 'node:fs';",
          '// ' + '\u{1f600}'.repeat(28),
          `fs.rmSync(dir, { ${forceOpt} });`,
          `await page.click('#go', { ${forceOpt} });`,
        ],
        [4],
      ],
      [
        'hoist-shadow.spec.js',
        [
          "import { rm } from 'node:fs/promises';",
          'async function act(page) {',
          `  await rm({ ${forceOpt} });`,
          "  function rm(opts) { return page.click('#go', opts); }",
          '}',
          `await rm('tmp', { ${forceOpt} });`,
        ],
        [3],
      ],
      [
        'var-escape-if.spec.js',
        [
          "import { rm } from 'node:fs/promises';",
          'async function act(page) {',
          "  if (page) { var rm = opts => page.click('#go', opts); }",
          `  await rm({ ${forceOpt} });`,
          '}',
          `await rm('tmp', { ${forceOpt} });`,
        ],
        [4],
      ],
      [
        'default-call-param.spec.js',
        [
          "import { rm } from 'node:fs/promises';",
          'async function act(rm = makeClick()) {',
          `  await rm({ ${forceOpt} });`,
          '}',
          `await rm('tmp', { ${forceOpt} });`,
        ],
        [3],
      ],
      [
        'template-literal-import.spec.js',
        [
          'const doc = `',
          "import fs from 'node:fs';",
          '`;',
          "import fs from './ui.js';",
          `await fs.rm({ ${forceOpt} });`,
        ],
        [5],
      ],
      [
        'property-reassign.spec.js',
        [
          "import fs from 'node:fs';",
          "fs.rm = opts => page.click('#go', opts);",
          `await fs.rm({ ${forceOpt} });`,
        ],
        [3],
      ],
    ];

    const cliScript = path.resolve(__dirname, '../run-qa-checks.mjs');
    for (const [fname, srcLines, wantLines] of validCases) {
      const src = srcLines.join('\n');
      const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
      assert.equal(syntax.status, 0, `${fname} must be valid ESM syntax: ${syntax.stderr}`);
      const subDir = makeTmpDir('rm-case-');
      try {
        fs.mkdirSync(path.join(subDir, 'tests'), { recursive: true });
        fs.writeFileSync(path.join(subDir, 'tests', fname), src, 'utf8');
        const caseHits = scanForbidden(subDir);
        assert.deepEqual(
          caseHits.map((h) => Number(h.split(':')[1])),
          wantLines,
          `${fname}: expected lines ${wantLines}, got ${JSON.stringify(caseHits)}`,
        );
        if (fname === 'hoist-shadow.spec.js') {
          const cliRes = spawnSync(
            process.execPath,
            [cliScript, '--cwd', subDir, '--fail-fast', '--check-forbidden'],
            { encoding: 'utf8' },
          );
          assert.equal(cliRes.status, 1, `hoist CLI must exit 1, got ${cliRes.status}: ${cliRes.stdout}`);
          assert.match(cliRes.stdout, /tests\/hoist-shadow\.spec\.js:3: \[force-interaction\]/);
        }
      } finally {
        fs.rmSync(subDir, { recursive: true, force: true });
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: B5 Audit 59 regressions (A: narrow options masking, B: TS params, C: arrow/for-of scope, D: require & bracket taint)', () => {
  const dir = makeTmpDir('b5-audit59-');
  const cliScript = path.resolve(__dirname, '../run-qa-checks.mjs');
  const forceOpt = 'force' + ':true';
  const imp = "import {rm} from 'node:fs/promises';";
  const ns = "import fs from 'node:fs';";
  const click = `page.click('#go',{${forceOpt}})`;
  const call = `await rm({${forceOpt}});`;
  const clean = `await rm('tmp',{${forceOpt}});`;
  const fake = "opts=>page.click('#go',opts)";

  const cases = [
    ['cleanup', 'mjs', [ns, `fs.rm('tmp',{${forceOpt}},()=>{});`], []],
    ['after', 'mjs', [ns, `fs.rm('tmp',{${forceOpt}},()=>{});`, click], [3]],
    ['callback', 'mjs', [ns, `fs.rm('tmp',{${forceOpt}},()=>{`, click, '});'], [3]],
    ['syncArg', 'mjs', [ns, `fs.rmSync(await getPath(() => ${click}), {${forceOpt}});`], [2]],
    ['arrow1', 'mjs', [imp, `const act = rm => ready && rm({${forceOpt}});`, clean], [2]],
    ['arrow2', 'mjs', [imp, 'const act = rm => ready &&', `  rm({${forceOpt}});`, clean], [3]],
    ['arrow3', 'mjs', [imp, 'const act = (rm) => ready &&', `  rm({${forceOpt}});`, clean], [3]],
    ['typed', 'mts', [imp, 'async function act({rm}: {rm: Click}) {', call, '}', clean], [3]],
    ['noImport', 'mts', ['async function act({page}: {page: Page}) {', 'await page.close();', '}'], []],
    ['typedClean', 'mts', [imp, 'async function act({page}: {page: Page}) {', 'await page.close();', '}', clean], []],
    ['typeAlias', 'mts', [imp, 'type Args = {rm: Click};', 'async function act({rm}: Args) {', call, '}', clean], [4]],
    ['untyped', 'mjs', [imp, 'async function act({rm}) {', call, '}', clean], [3]],
    ['cjs', 'cjs', ["const {rm}=require('node:fs/promises');", `rm('tmp',{${forceOpt}});`], []],
    ['loader', 'cjs', ['async function act(require){', "const {rm}=require('node:fs/promises');", call, '}', `act(()=>({rm:${fake}}));`], [3]],
    ['loop', 'mjs', [imp, 'for (const rm of actions) {', call, '}', clean], [3]],
    ['bracket', 'mjs', [ns, `fs.promises['rm']=${fake};`, `await fs.promises.rm({${forceOpt}});`], [3]],
    ['assign', 'mjs', [ns, `fs.promises.rm=${fake};`, `await fs.promises.rm({${forceOpt}});`], [3]],
    ['unicode', 'mjs', [ns, '/* ' + '\u{1F604}'.repeat(30) + ' fs.rm( */', 'const re=/[(][)]/;', "const s='fs.rm(';", click, `fs.rmSync('x',{${forceOpt}});`], [5]],
  ];

  try {
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    for (const [name, ext, lines, want] of cases) {
      const file = path.join(dir, 'tests', `case.spec.${ext}`);
      const src = lines.join('\n');
      fs.writeFileSync(file, src, 'utf8');
      try {
        if (ext === 'mts') {
          if (typeof nodeModule.stripTypeScriptTypes === 'function') {
            const stripped = nodeModule.stripTypeScriptTypes(src);
            const syn = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: stripped, encoding: 'utf8' });
            assert.equal(syn.status, 0, `${name} (.mts) syntax check failed: ${syn.stderr}`);
          }
        } else {
          const syn = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
          assert.equal(syn.status, 0, `${name} (.${ext}) syntax check failed: ${syn.stderr}`);
        }

        const hits = scanForbidden(dir);
        assert.equal(hits.suppressed, 0, `${name}: unexpected suppressed count`);
        assert.deepEqual(
          hits.map((h) => Number(h.split(':')[1])),
          want,
          `${name}: expected lines ${JSON.stringify(want)}, got ${JSON.stringify(hits)}`,
        );

        const cli = spawnSync(process.execPath, [cliScript, '--cwd', dir, '--fail-fast', '--check-forbidden'], {
          encoding: 'utf8',
        });
        assert.equal(cli.stderr.includes('RangeError'), false, `${name}: CLI threw RangeError: ${cli.stderr}`);
        assert.equal(cli.status, want.length > 0 ? 1 : 0, `${name}: unexpected CLI exit ${cli.status}: ${cli.stdout}`);
        for (let i = 0; i < want.length; i++) {
          const msg = `tests/case.spec.${ext}:${want[i]}: [force-interaction] ${lines[want[i] - 1].trim()}`;
          assert.equal(hits[i], msg, `${name}: API hit mismatch`);
          assert.ok(cli.stdout.includes(msg), `${name}: CLI stdout missing "${msg}"`);
        }
      } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run-qa-checks: B5 Strategy 64 K1-K2 contracts, 2-arg controls, design comparisons, and C-await runtime proof', () => {
  const dir = makeTmpDir('b5-strat64-');
  const cliScript = path.resolve(__dirname, '../run-qa-checks.mjs');
  const forceOpt = 'force' + ':true';
  const opt = `{${forceOpt}}`;
  const imp = "import {rm} from 'node:fs/promises';";
  const ns = "import fs from 'node:fs';";
  const click = `page.click('#go',${opt})`;
  const invoke = `rm('#go',${opt})`;
  const use = `${invoke};`;
  const real = `await rm('tmp',${opt});`;
  const nodeCall = `fs.promises.${use}`;
  const pair = '(s,o)=>page.click(s,o)';
  const loader = "const {rm}=require('node:fs/promises');";

  // Covers all 6 Audit 62 failures with 2-arg calls, full A-D controls, Strategy 64 §2 comparisons,
  // and Note 63 §4 unrelated-property control.
  const cases = [
    // A · direct option property only
    ['A-clean', 'mjs', [ns, `fs.rmSync(path.join(dir,'x'),{recursive:true,${forceOpt}});`], []],
    ['A-first', 'mjs', [ns, `fs.rmSync(getPath(${opt}),${opt});`], [2]],
    ['A-callback', 'mjs', [ns, `fs.rm('tmp',${opt},()=>${click});`], [2]],
    ['A-nested', 'mjs', [ns, `fs.rmSync('tmp',{${forceOpt},extra:${opt}});`], [2]],
    ['A-utf', 'mjs', [ns, '/* ' + '\u{1F601}'.repeat(30) + ` */ fs.rmSync('tmp',${opt});`, click], [3]],
    ['A-value', 'mjs', [ns, `fs.rmSync('tmp',{${forceOpt} && enabled});`], [2]],
    ['A-third', 'mjs', [ns, "fs.rm('tmp',{},()=>{", click, '});'], [3]],
    // K1 · B-result vs B-alias comparison & TS param patterns
    ['B-obj', 'mts', [imp, 'function act({rm}: {rm: Click}) {', use, '}', real], [3]],
    ['B-tuple', 'mts', [imp, 'function act([rm]: [Click]) {', use, '}', real], [3]],
    ['B-nested', 'mts', [imp, 'function act({ui:{go:rm}}: {ui:{go: Click}}) {', use, '}', real], [3]],
    ['B-result', 'mts', [imp, 'function act({rm}: {rm: Click}): {done:boolean} {', use, 'return {done:true}; }', real], [3]],
    ['B-alias', 'mts', [imp, 'type Result={done:boolean};', 'function act({rm}: {rm: Click}): Result {', use, 'return {done:true}; }', real], [4]],
    ['B-clean', 'mts', [imp, 'async function act({page}: {page: Page}) {', real, '}'], []],
    // K1 · C-await vs C-inline, C-single vs C-braced, and C-in
    ['C-and', 'mjs', [imp, 'const act = rm => ready', `&& ${use}`, real], [3]],
    ['C-inline', 'mjs', [imp, `const act = async (rm) => await ${use}`, real], [2]],
    ['C-await', 'mjs', [imp, 'const act = async (rm) => await', use, real], [3]],
    ['C-ternary', 'mjs', [imp, 'const act = rm => ready ? ', `${invoke} : null;`, real], [3]],
    ['C-loop', 'mjs', [imp, 'for (const rm of actions) {', use, '}', real], [3]],
    ['C-braced', 'mjs', [imp, 'for (const rm of actions) {', '  if (ready)', `    ${use}`, '}', real], [4]],
    ['C-single', 'mjs', [imp, 'for (const rm of actions)', '  if (ready)', `    ${use}`, real], [4]],
    ['C-in', 'mjs', [imp, 'for (let rm in actions) {', 'rm=actions[rm];', use, '}', real], [4]],
    ['C-async', 'mjs', [imp, 'for await (const rm of actions) {', use, '}', real], [3]],
    // K2 · D-import (default & aliased require) vs D-real, D-indexed vs D-key vs unrelated property, D-cjsExpr
    ['D-real', 'cjs', [loader, use], []],
    ['D-local', 'cjs', ['function act(require){', loader, use, '}', `act(()=>({rm:${pair}}));`], [3]],
    ['D-scope', 'cjs', ['function cleanup(){', loader, use, '}', 'function act(rm){', use, '}'], [6]],
    ['D-import', 'mjs', ["import require from './ui.mjs';", loader, use], [3]],
    ['D-import-alias', 'mjs', ["import {load as require} from './ui.mjs';", loader, use], [3]],
    ['D-dot', 'mjs', [ns, "const keys=['rm'];", `fs.promises.rm=${pair};`, nodeCall], [4]],
    ['D-keys', 'mjs', [ns, "const keys=['rm'];", `fs['promises']['rm']=${pair};`, nodeCall], [4]],
    ['D-mixed', 'mjs', [ns, "const keys=['rm'];", `fs.promises['rm']=${pair};`, nodeCall], [4]],
    ['D-indexed', 'mjs', [ns, "const keys=['rm'];", `fs.promises[keys[0]]=${pair};`, nodeCall], [4]],
    ['D-key', 'mjs', [ns, "const key='rm';", `fs.promises[key]=${pair};`, nodeCall], [4]],
    ['D-unrelated-prop', 'mjs', [ns, "fs.promises['unlink']=()=>{};", `await fs.promises.rm('tmp',${opt});`], []],
    ['D-helper', 'mjs', [ns, `Reflect.set(fs['promises'],'rm',${pair});`, nodeCall], [3]],
    ['D-cjsExpr', 'cjs', [`const fs=require('node:fs') && {rm:${pair}};`, `fs.${use}`], [2]],
    ['D-cjsPure', 'cjs', ["const fs=require('node:fs');", `fs.rmSync('tmp',${opt});`], []],
  ];

  try {
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    for (const [name, ext, lines, want] of cases) {
      const file = path.join(dir, 'tests', `case.spec.${ext}`);
      const src = lines.join('\n');
      fs.writeFileSync(file, src, 'utf8');
      try {
        if (ext === 'mts') {
          if (typeof nodeModule.stripTypeScriptTypes === 'function') {
            const stripped = nodeModule.stripTypeScriptTypes(src);
            const syn = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: stripped, encoding: 'utf8' });
            assert.equal(syn.status, 0, `${name} (.mts) syntax check failed: ${syn.stderr}`);
          }
        } else {
          const syn = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
          assert.equal(syn.status, 0, `${name} (.${ext}) syntax check failed: ${syn.stderr}`);
        }

        const hits = scanForbidden(dir);
        assert.equal(hits.suppressed, 0, `${name}: unexpected suppressed count`);
        assert.deepEqual(
          hits.map((h) => Number(h.split(':')[1])),
          want,
          `${name}: expected lines ${JSON.stringify(want)}, got ${JSON.stringify(hits)}`,
        );

        const cli = spawnSync(process.execPath, [cliScript, '--cwd', dir, '--fail-fast', '--check-forbidden'], {
          encoding: 'utf8',
        });
        assert.equal(cli.stderr.includes('RangeError'), false, `${name}: CLI threw RangeError: ${cli.stderr}`);
        assert.equal(cli.status, want.length > 0 ? 1 : 0, `${name}: unexpected CLI exit ${cli.status}: ${cli.stdout}`);
        for (let i = 0; i < want.length; i++) {
          const msg = `tests/case.spec.${ext}:${want[i]}: [force-interaction] ${lines[want[i] - 1].trim()}`;
          assert.equal(hits[i], msg, `${name}: API hit mismatch`);
          assert.ok(cli.stdout.includes(msg), `${name}: CLI stdout missing "${msg}"`);
        }
      } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      }
    }

    // K3 runtime proof: C-await executes mock click (`#go true`) while API & CLI reject line 3
    const proofDir = makeTmpDir('b5-proof64-');
    const proofFile = path.join(proofDir, 'act.spec.mjs');
    try {
      const proofSrc = [
        imp,
        'const act = async (rm) => await',
        `  ${use}`,
        'const page = {click(selector, options){console.log(selector, options.force)}};',
        'await act(page.click.bind(page));',
      ].join('\n');
      fs.writeFileSync(proofFile, proofSrc, 'utf8');
      const expectedMsg = `act.spec.mjs:3: [force-interaction] ${use}`;
      const apiHits = scanForbidden(proofDir);
      assert.deepEqual([...apiHits], [expectedMsg]);
      assert.equal(apiHits.suppressed, 0);
      const cliProof = spawnSync(process.execPath, [cliScript, '--cwd', proofDir, '--fail-fast', '--check-forbidden'], {
        encoding: 'utf8',
      });
      assert.equal(cliProof.status, 1);
      assert.ok(cliProof.stdout.includes(expectedMsg));
      const runProof = spawnSync(process.execPath, [proofFile], { encoding: 'utf8' });
      assert.equal(runProof.status, 0);
      assert.equal(runProof.stdout.trim(), '#go true');
    } finally {
      fs.rmSync(proofDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
