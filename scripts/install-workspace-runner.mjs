import { readFile, writeFile, access } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(repo, '..')
await access(resolve(workspace, 'alpha-engine/package.json'))
if (resolve(workspace, 'trading-platform') !== repo) throw new Error('Expected sibling alpha-engine and trading-platform checkouts')
const template = JSON.parse(await readFile(resolve(repo, 'scripts/workspace/package.json'), 'utf8'))
const target = resolve(workspace, 'package.json')
let current = {}
try { current = JSON.parse(await readFile(target, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
if (current.name && current.name !== template.name) throw new Error('Refusing to replace an unrelated parent workspace')
const matches = Object.entries(template.scripts).every(([key, value]) => current.scripts?.[key] === value)
  && Object.entries(template.devDependencies).every(([key, value]) => current.devDependencies?.[key] === value)
if (process.argv.includes('--check')) {
  if (!matches) throw new Error('Parent runner differs; run npm run workspace:install')
  console.log('Parent workspace runner matches the versioned configuration')
} else {
  await writeFile(target, JSON.stringify({ ...template, ...current,
    scripts: { ...current.scripts, ...template.scripts },
    devDependencies: { ...current.devDependencies, ...template.devDependencies },
  }, null, 2) + '\n')
  console.log('Installed parent workspace runner; run npm install in the parent if dependencies are missing')
}
