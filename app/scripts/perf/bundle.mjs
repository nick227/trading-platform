// Bundle report for the frontend correctness and efficiency release.
// Run after `npm run build`: node scripts/perf/bundle.mjs [--json out.json]
// Reports the JavaScript every first visit downloads (entry + modulepreloads named in
// dist/index.html), all JavaScript, and the largest chunks. Sizes are raw and gzip.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs'
import { gzipSync } from 'zlib'
import { join, resolve } from 'path'

const dist = resolve(process.cwd(), 'dist')
const html = readFileSync(join(dist, 'index.html'), 'utf8')
const kb = n => Math.round(n / 102.4) / 10
const size = rel => {
  const buf = readFileSync(join(dist, rel.replace(/^\//, '')))
  return { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length }
}

const entry = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map(m => m[1])
const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)].map(m => m[1])
const initial = [...new Set([...entry, ...preloads])]
const sum = files => files.map(size).reduce((a, s) => ({ raw: a.raw + s.raw, gzip: a.gzip + s.gzip }), { raw: 0, gzip: 0 })

const jsFiles = []
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (name.endsWith('.js')) jsFiles.push('/' + p.slice(dist.length + 1))
  }
}
walk(dist)

const report = {
  initialJs: { files: initial.length, ...sum(initial) },
  allJs: { files: jsFiles.length, ...sum(jsFiles) },
  largest: jsFiles.map(f => ({ file: f.replace(/-[\w-]{8}\.js$/, '.js'), ...size(f) })).sort((a, b) => b.raw - a.raw).slice(0, 8)
}

console.log(`initial JS  ${report.initialJs.files} files  ${kb(report.initialJs.raw)} KB raw  ${kb(report.initialJs.gzip)} KB gzip`)
console.log(`all JS      ${report.allJs.files} files  ${kb(report.allJs.raw)} KB raw  ${kb(report.allJs.gzip)} KB gzip`)
for (const c of report.largest) console.log(`  ${c.file.padEnd(48)} ${String(kb(c.raw)).padStart(7)} KB  ${String(kb(c.gzip)).padStart(6)} KB gz`)
const out = process.argv.indexOf('--json')
if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify(report, null, 2))
