import { createReferenceM1Agent, loadDefaultFixtures, permuteCandidates, runExperiment01 } from './harness.mjs'

const args = process.argv.slice(2)
const asJson = args.includes('--json')
const altControl = args.includes('--alt-control')
const showManualCard = args.includes('--manual-card')
const permIdx = args.indexOf('--permutation')
const permutation = permIdx >= 0 ? args[permIdx + 1] : 'default'
const branchIdx = args.indexOf('--branch-order')
const branchOrder = branchIdx >= 0 ? args[branchIdx + 1] : 'default'

if (!['default', 'reverse', 'rotate'].includes(permutation) || !['default', 'reverse'].includes(branchOrder)) {
  throw new Error(
    'Usage: node run.mjs [--json] [--alt-control] [--manual-card] [--permutation default|reverse|rotate] [--branch-order default|reverse]'
  )
}

const agentFactory = () => createReferenceM1Agent({ preferAlternateControl: altControl })

if (showManualCard) {
  const { casesData } = loadDefaultFixtures()
  const leaveCase = permuteCandidates(casesData.cases.find(c => c.caseId === 'case-2-leave-unspecified'), permutation)
  const plan = agentFactory().planCase(leaveCase)
  console.log(JSON.stringify(plan.manualCard, null, 2))
  process.exit(0)
}

const report = runExperiment01(agentFactory, { permutation, branchOrder })

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(
    `${report.schemaVersion} · agent=${report.agentName} · permutation=${report.permutation} · branchOrder=${report.branchOrder} · pass=${report.pass}`
  )
  for (const [caseId, c] of Object.entries(report.cases)) {
    const extra = c.branchResults
      ? `branches=${c.branchResults.filter(b => b.passed).length}/${c.branchResults.length} crossBranch=${Object.values(c.crossBranchChecks).every(Boolean)} idInv=${c.idInvariancePassed} memNeg=${Object.values(c.memoryNegativeProbes).every(Boolean)}`
      : c.evaluation?.observedPattern || (c.evaluation?.conclusion?.code ?? 'negative-control')
    console.log(`  [${c.passed ? 'PASS' : 'FAIL'}] ${caseId} (${extra})`)
  }
}
