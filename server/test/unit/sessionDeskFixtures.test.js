import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { auditDeskFixtures } from '../../src/sessionDesk/auditFixtures.js'
import { PLAYBOOK_IDS } from '../../src/sessionDesk/playbookPresets.js'

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../prisma/migrations/20261207120000_session_desk/migration.sql'
)

describe('session desk fixtures', () => {
  it('accepts the replay packs and their scripted sessions', () => {
    expect(auditDeskFixtures()).toEqual([])
  })

  it('keeps playbook ids stable', () => {
    expect(PLAYBOOK_IDS).toEqual([
      'failed_auction_reversal',
      'value_reclaim_mean_reversion',
      'range_breakout_squeeze',
      'liquidity_sweep_fade'
    ])
  })

  it('foreign keys stay inside the desk plus User', () => {
    const sql = readFileSync(migrationPath, 'utf8')
    const targets = [...sql.matchAll(/REFERENCES `([^`]+)`/g)].map(match => match[1])
    expect(targets.sort()).toEqual([
      'ReplayPack',
      'SessionBudgetProfile',
      'SessionDeskSession',
      'SessionDeskSession',
      'SessionDeskSession',
      'User'
    ])
    expect(sql).not.toMatch(/REFERENCES `(Portfolio|Bot|BotRule|Execution)`/)
  })
})
