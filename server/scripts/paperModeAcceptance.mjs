import prisma from '../src/loaders/prisma.js'
import { paperAcceptanceGate, runPaperModeAcceptance } from '../src/acceptance/runPaperModeAcceptance.js'

const gate = paperAcceptanceGate()
if (!gate.run) {
  console.error(gate.message)
  process.exit(gate.reason === 'not_opted_in' ? 2 : 1)
}

let code = 1
try {
  const report = await runPaperModeAcceptance()
  console.log(JSON.stringify(report, null, 2))
  code = report.ok ? 0 : 1
} finally {
  await prisma.$disconnect()
}
process.exit(code)
