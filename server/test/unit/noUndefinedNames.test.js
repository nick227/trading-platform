// A name used but never defined only fails when that line runs, and a try/catch can hide it for months (the stock
// history lookup did exactly that). The server has no lint step, so this test runs ESLint's no-undef rule over the
// server and worker sources.
import { describe, it, expect } from 'vitest'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('server and worker sources', () => {
  it('use no undefined names', async () => {
    const eslint = new ESLint({
      cwd: root,
      useEslintrc: false,
      overrideConfig: {
        parserOptions: { ecmaVersion: 2024, sourceType: 'module' },
        env: { node: true, es2022: true },
        globals: { fetch: 'readonly', AbortSignal: 'readonly', structuredClone: 'readonly', AbortController: 'readonly' },
        rules: { 'no-undef': 'error' },
      },
    })
    const results = await eslint.lintFiles(['server/src/**/*.js', 'worker/src/**/*.js'])
    const undefinedNames = results.flatMap((r) => r.messages.filter((m) => m.ruleId === 'no-undef').map((m) => `${r.filePath.replace(root + '/', '')}:${m.line} ${m.message}`))
    expect(undefinedNames).toEqual([])
  }, 120_000)
})
