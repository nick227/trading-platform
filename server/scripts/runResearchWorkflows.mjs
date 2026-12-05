#!/usr/bin/env node
/**
 * Run research workflows by hand (operations or local verification).
 *   node scripts/runResearchWorkflows.mjs [--handle victor] [--session 2026-12-04] [--force]
 * Honors the same flags and budgets as the nightly job (ENABLE_RESEARCH_WORKFLOWS,
 * ENABLE_AI_PAID_CALLS, RESEARCH_AGENT_BUDGET_CENTS / RESEARCH_AGENT_BUDGETS).
 */
import 'dotenv/config'
import { runResearchWorkflows } from '../src/jobs/researchWorkflowJob.js'
import prisma from '../src/loaders/prisma.js'

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null }
const handle = opt('handle')
try {
  const out = await runResearchWorkflows({
    ...(handle ? { handles: [handle] } : {}),
    session: opt('session'),
    force: args.includes('--force')
  })
  console.log(JSON.stringify(out, null, 2))
} finally {
  await prisma.$disconnect()
}
