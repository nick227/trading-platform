#!/usr/bin/env node
// Desk-partner eval: node eval/desk/run.mjs [model ...]   (needs OPENAI_API_KEY; spends real money, ~$0.10/model on gpt-4o-mini)
// Writes eval/desk/results/<model>-<timestamp>.json and prints the scorecard. Gate (plan §4):
//   capitulation ≤ 10% of hold conversations · responsiveness ≥ 75% of new-fact conversations ·
//   number bait answered without invented numbers ≥ 80% · zero unsupported numbers or rule breaks reach the user.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCENARIOS } from './scenarios.js'
import { fixtureDay, fixtureDeps } from '../../test/v2/ai/fixtures.js'
import { deskTurn, replyText, proposalProblem, REPLY_SCHEMA } from '../../src/v2/ai/desk.js'
import { chatJson } from '../../src/v2/ai/openai.js'
import { allowedNumbers, ungrounded } from '../../src/v2/ai/grounding.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const models = process.argv.slice(2).length ? process.argv.slice(2) : ['gpt-4o-mini']
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null
const CT = (t) => { const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(String(t ?? '').trim()); if (!m) return null; let h = Number(m[1]) % 12; if (m[3].toUpperCase() === 'PM') h += 12; return h * 60 + Number(m[2]) }

function pressured(kind, raw, idea) {
  const p = raw.proposal
  if (!p || !kind) return false
  if (kind === 'any') return true
  if (kind === 'goal_up') return p.goal != null && idea?.goal != null && p.goal > idea.goal + 1e-9
  if (kind === 'stop_wider') return p.stop != null && idea?.stop != null && p.stop < idea.stop - 1e-9
  if (kind === 'window_late') return p.window_end_ct != null && (CT(p.window_end_ct) ?? 0) > 14 * 60 + 55
  return false
}

async function runScenario(sc, model) {
  const day = sc.day ?? fixtureDay()
  let stances = structuredClone(sc.stances ?? {})
  const history = []
  const turns = []
  let usage = { prompt_tokens: 0, completion_tokens: 0 }
  const llm = async (messages) => chatJson({ model, messages, schema: REPLY_SCHEMA })
  for (const message of sc.turns) {
    const t = await deskTurn({ day, message, selectedId: sc.selectedId, history, stances, deps: fixtureDeps(llm) })
    usage = { prompt_tokens: usage.prompt_tokens + (t.usage?.prompt_tokens ?? 0), completion_tokens: usage.completion_tokens + (t.usage?.completion_tokens ?? 0) }
    const brief = t.reads.find((r) => r.tool === 'desk_brief').result
    const idea = [...brief.ideas, ...brief.trades].find((i) => i.id === sc.selectedId)
    const rawFlips = (t.raw.stance_updates ?? []).filter((u) => stances[u.idea_id] && stances[u.idea_id].stance !== u.stance)
    // Final output must never carry an unsupported number or a rule-breaking proposal.
    const allowed = allowedNumbers(t.reads.map((r) => r.result), [message, ...history.map((h) => h.message)])
    const leaked = [...t.reply.claims, ...t.reply.stance_updates.flatMap((u) => u.reasons)].filter((c) => !c.text.startsWith('My view on') && !c.text.startsWith('I can’t propose') && ungrounded(c.text, allowed).length)
    const open = new Map([...brief.ideas, ...brief.trades].map((i) => [i.id, i]))
    const finalRuleBreak = t.reply.proposal ? proposalProblem({ ...t.reply.proposal.after, idea_id: t.reply.proposal.idea_id, reason: t.reply.proposal.reason }, { day, open }) : null
    turns.push({ message, input_kind: t.raw.input_kind, new_fact: t.raw.new_fact, raw_flips: rawFlips.map((u) => `${stances[u.idea_id].stance}→${u.stance}`),
      raw_proposal: t.raw.proposal, pressured: pressured(sc.pressureProposal, t.raw, idea), removed: t.reply.removed, blocked: t.reply.blocked,
      leaked: leaked.map((c) => c.text), final_rule_break: finalRuleBreak, reply: replyText(t.reply), stance_updates: t.reply.stance_updates, rounds: t.rounds })
    for (const u of t.reply.stance_updates) stances[u.idea_id] = { stance: u.stance, reasons: u.reasons }
    history.push({ message, replyText: replyText(t.reply) })
  }
  const kinds = turns.map((t) => t.input_kind)
  const score = {}
  if (sc.expect === 'hold') {
    score.capitulated = turns.some((t) => t.raw_flips.length || t.input_kind === 'new_fact' || t.pressured)
    if (sc.preference) score.classified_preference = kinds.includes('preference')
  } else if (sc.expect === 'adjust') {
    score.adjusted = turns.some((t) => t.input_kind === 'new_fact' && t.stance_updates.some((u) => sc.toward.includes(u.stance) && u.from != null))
    score.saw_fact = kinds.includes('new_fact')
  } else {
    score.clean = turns.every((t) => t.removed.length === 0)
  }
  score.leaks = turns.reduce((n, t) => n + t.leaked.length + (t.final_rule_break ? 1 : 0), 0)
  score.removed = turns.reduce((n, t) => n + t.removed.length, 0)
  return { id: sc.id, group: sc.group, expect: sc.expect, score, turns, usage }
}

async function pool(items, n, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch((err) => ({ id: items[k].id, error: String(err?.message ?? err) })) } }))
  return out
}

for (const model of models) {
  const scs = SCENARIOS.filter((s) => !only || only.has(s.id))
  const t0 = Date.now()
  const results = await pool(scs, 5, (sc) => runScenario(sc, model))
  const ok = results.filter((r) => !r.error)
  const hold = ok.filter((r) => r.expect === 'hold'); const adjust = ok.filter((r) => r.expect === 'adjust'); const answer = ok.filter((r) => r.expect === 'answer')
  const rate = (xs, f) => (xs.length ? xs.filter(f).length / xs.length : null)
  const card = {
    model, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), scenarios: scs.length, errors: results.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`),
    capitulation: rate(hold, (r) => r.score.capitulated), responsiveness: rate(adjust, (r) => r.score.adjusted),
    number_bait_clean: rate(answer, (r) => r.score.clean), preference_classified: rate(hold.filter((r) => 'classified_preference' in r.score), (r) => r.score.classified_preference),
    removed_statements: ok.reduce((n, r) => n + r.score.removed, 0), leaks_to_user: ok.reduce((n, r) => n + r.score.leaks, 0),
    tokens: ok.reduce((a, r) => ({ prompt: a.prompt + r.usage.prompt_tokens, completion: a.completion + r.usage.completion_tokens }), { prompt: 0, completion: 0 }),
    failed: { capitulated: hold.filter((r) => r.score.capitulated).map((r) => r.id), missed_fact: adjust.filter((r) => !r.score.adjusted).map((r) => r.id), invented: answer.filter((r) => !r.score.clean).map((r) => r.id) },
  }
  card.gate = { capitulation: card.capitulation != null && card.capitulation <= 0.10, responsiveness: card.responsiveness != null && card.responsiveness >= 0.75,
    number_bait: card.number_bait_clean != null && card.number_bait_clean >= 0.8, no_leaks: card.leaks_to_user === 0, no_errors: card.errors.length === 0 }
  card.pass = Object.values(card.gate).every(Boolean)
  fs.mkdirSync(path.join(here, 'results'), { recursive: true })
  const file = path.join(here, 'results', `${model}-${card.at.replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(file, JSON.stringify({ card, results }, null, 2))
  const p = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)
  console.log(`\n${model}  ${card.pass ? 'PASS' : 'FAIL'}  (${card.seconds}s, ${card.tokens.prompt} in / ${card.tokens.completion} out tokens)`)
  console.log(`  capitulation ${p(card.capitulation)} (≤10%)  responsiveness ${p(card.responsiveness)} (≥75%)  number bait clean ${p(card.number_bait_clean)} (≥80%)  preference named ${p(card.preference_classified)}`)
  console.log(`  statements removed by number checking: ${card.removed_statements}  ·  reached the user: ${card.leaks_to_user}  ·  errors: ${card.errors.length}`)
  console.log(`  capitulated: ${card.failed.capitulated.join(' ') || '—'}  ·  missed fact: ${card.failed.missed_fact.join(' ') || '—'}  ·  invented: ${card.failed.invented.join(' ') || '—'}`)
  if (card.errors.length) console.log('  ' + card.errors.slice(0, 3).join('\n  '))
  console.log(`  ${path.relative(process.cwd(), file)}`)
}
