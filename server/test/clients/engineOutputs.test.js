import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { engineClient } from '../../src/clients/engine.js'
import { AE_OUTPUTS, AE_VIEWS, ENGINE_METHOD_OUTPUTS, isApplicationGrade } from '../../src/clients/engineOutputs.js'

const here = dirname(fileURLToPath(import.meta.url))
const USES = new Set(['application', 'research', 'display', 'admin', 'operational'])

describe('Alpha Engine method map (alpha-engine-outputs/v1, Trading Platform side)', () => {
  it('classifies every engineClient method, and nothing else', () => {
    const methods = Object.keys(engineClient).filter(k => typeof engineClient[k] === 'function').sort()
    expect(Object.keys(ENGINE_METHOD_OUTPUTS).sort()).toEqual(methods)
  })

  it('references only declared outputs and views, with a known use', () => {
    for (const [method, entry] of Object.entries(ENGINE_METHOD_OUTPUTS)) {
      expect(USES.has(entry.use), method).toBe(true)
      for (const id of entry.outputs) expect(AE_OUTPUTS[id], `${method} → ${id}`).toBeDefined()
      for (const v of entry.views) expect(AE_VIEWS, `${method} → ${v}`).toContain(v)
      if (entry.use !== 'operational') expect(entry.outputs.length + entry.views.length, method).toBeGreaterThan(0)
    }
  })

  it('application methods read only production calculations, unless pending verified retirement', () => {
    for (const [method, entry] of Object.entries(ENGINE_METHOD_OUTPUTS)) {
      if (entry.use !== 'application' || entry.pendingRetirement) continue
      for (const id of entry.outputs) expect(isApplicationGrade(id), `${method} reads ${id}`).toBe(true)
    }
  })

  it('findings never reach an application method', () => {
    for (const [method, entry] of Object.entries(ENGINE_METHOD_OUTPUTS)) {
      if (entry.use !== 'application') continue
      for (const id of entry.outputs) expect(AE_OUTPUTS[id].family, `${method} reads ${id}`).toBe('calculation')
    }
  })

  // CI compares the snapshot to the recording (alphaEngineContracts.test.js). This checks the recording itself against a
  // local alpha-engine checkout, so drift shows up the moment Alpha Engine changes its inventory.
  it('the recorded inventory is current when alpha-engine is checked out beside (else re-record)', () => {
    const candidates = [process.env.ALPHA_ENGINE_CHECKOUT, resolve(here, '../../../../alpha-engine')].filter(Boolean).map(d => resolve(d, 'app/contracts/outputs.py'))
    const file = candidates.find(existsSync)
    if (!file) return
    const src = readFileSync(file, 'utf8')
    const declared = {}
    for (const [, id, family, cls, status] of src.matchAll(/Output\(\s*"([a-z0-9_]+)",\s*"(calculation|finding)",\s*"([a-z_]+)",\s*"([a-z]+)"/g)) {
      declared[id] = { family, class: cls, status }
    }
    const views = [...src.matchAll(/DerivedView\(\s*"([a-z0-9_]+)"/g)].map(x => x[1])
    if (!Object.keys(declared).length) return
    const recorded = JSON.parse(readFileSync(resolve(here, '../fixtures/alpha-engine/outputs.v1.json'), 'utf8'))
    const hint = 'Alpha Engine changed its inventory: run scripts/contracts/record_alpha_engine.py and update AE_OUTPUTS'
    expect(recorded.outputs, hint).toEqual(declared)
    expect(recorded.views, hint).toEqual(views.sort())
  })
})
