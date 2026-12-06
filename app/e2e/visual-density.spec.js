import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

// A real production publication (public research), including risk_off prose.
const REAL_PUB = JSON.parse(readFileSync(new URL('./fixtures/publication-risk-off.json', import.meta.url), 'utf8'))

// Information-design contract (VH1): every text size comes from the type scale, headings are never
// smaller than the reading text they introduce, and reading paragraphs stay within ~80 characters.
// Budgets are per page and tighten as the visual hierarchy release lands.

const author = (handle, name) => ({ handle, name, methodology: 'Filings-led business ownership', mentality: null })
const PUB = {
  id: 'f1', slug: 'cost-8-k', title: 'COST 8-K filing is the key new evidence for business review', symbol: 'COST', session: '2026-12-04', status: 'published', corrected: false,
  author: author('eleanor', 'Eleanor'),
  claim: 'The November 10, 2026 8-K filing is the most relevant new evidence for assessing whether Costco’s business fundamentals have changed.',
  basis: 'The recent 8-K is the only new filing for COST and could contain material updates on operations or risks, which are central to the ownership thesis while the index sits in a risk_off regime.',
  implications: ['Reviewing this 8-K is the top priority for evaluating COST’s business strength.'],
  limitations: ['The filing text was not read; actual business impact is unknown until reviewed.'],
  citations: [{ ref: 'sec:cost:8k', title: 'COST Form 8-K Filing (2026-11-10)', note: 'Metadata only (form type and date); the filing text was not read.', kind: 'sec_filing' }],
  related: { latest: [{ id: 'f2', slug: 'nvda', title: 'NVDA normal move size and exit implication', claim: 'A weekly range, not a direction.', symbol: 'NVDA', session: '2026-12-04', author: author('adrian', 'Adrian') }] }
}
const PULSE = {
  asOfSession: '2026-12-05', lastResearchSession: '2026-12-04',
  publications: [PUB, ...PUB.related.latest],
  upcoming: [{ id: 'w1', handle: 'maya', name: 'Maya', title: 'ORCL Q2 2027 earnings report', symbol: 'ORCL', eventDate: '2026-12-09', eventDateBasis: 'estimated' }],
  checks: [], perspectives: [], investigations: [], longView: [], debates: [], wrong: [], resolved: []
}
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })

async function mock(page) {
  await page.route((url) => new URL(url).pathname.startsWith('/api/'), (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/public/profiles/research-pulse') return route.fulfill(json(PULSE))
    if (path === '/api/public/research/findings') return route.fulfill(json([PUB, ...PUB.related.latest]))
    if (path.startsWith('/api/public/research/findings/')) return route.fulfill(json(path.endsWith('/prices') ? { symbol: REAL_PUB.symbol, closes: [] } : REAL_PUB))
    if (path === '/api/auth/me') return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
    return route.fulfill(json(null))
  })
}

/** Reads the page against the type scale. */
async function measure(page) {
  return page.evaluate(() => {
    const probe = document.createElement('div')
    document.body.appendChild(probe)
    const scale = new Set(['meta', 'ui', 'input', 'read', 'section', 'lead', 'title', 'figure'].map((t) => {
      probe.style.fontSize = `var(--tl-fs-${t})`
      return Math.round(parseFloat(getComputedStyle(probe).fontSize))
    }))
    probe.remove()
    const main = document.querySelector('main')
    const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
    const texts = [...main.querySelectorAll('*')].filter((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1))
    const size = (e) => Math.round(parseFloat(getComputedStyle(e).fontSize))
    const offScale = [...new Set(texts.map(size).filter((s) => !scale.has(s)))]
    const read = Math.max(...[...main.querySelectorAll('p')].filter(shown).map(size), 0)
    const smallHeadings = [...main.querySelectorAll('h1, h2, h3')].filter(shown).filter((h) => size(h) < Math.min(read, 18)).map((h) => h.textContent.trim().slice(0, 40))
    const ctx = document.createElement('canvas').getContext('2d')
    const cpl = [...main.querySelectorAll('p')].filter((p) => shown(p) && p.textContent.length > 180).map((p) => {
      const s = getComputedStyle(p); ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
      return Math.round(p.getBoundingClientRect().width / (ctx.measureText('abcdefghijklmnopqrstuvwxyz ').width / 27))
    })
    return { sizes: new Set(texts.map(size)).size, offScale, smallHeadings, maxCpl: Math.max(0, ...cpl), rawTokens: /\b[a-z]+_[a-z]+\b/.test(main.innerText) }
  })
}

const PAGES = [
  { name: 'publication', path: `/research/${REAL_PUB.id}/${REAL_PUB.slug}`, ready: (p) => p.getByRole('heading', { level: 1 }), budget: { sizes: 7, cpl: 80 } },
  { name: 'research index', path: '/research', ready: (p) => p.getByRole('heading', { name: 'Research', level: 1 }), budget: { sizes: 7, cpl: 80 } },
  { name: 'home', path: '/', ready: (p) => p.getByTestId('research-front'), budget: { sizes: 7, cpl: null } }
]

for (const width of [375, 1280]) {
  for (const { name, path, ready, budget } of PAGES) {
    test(`${name} follows the type scale at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await mock(page)
      await page.goto(path)
      await expect(ready(page).first()).toBeVisible()
      const m = await measure(page)
      expect(m.offScale, 'text sizes outside the type scale').toEqual([])
      expect(m.sizes).toBeLessThanOrEqual(budget.sizes)
      expect(m.smallHeadings, 'headings smaller than the reading text').toEqual([])
      if (budget.cpl) expect(m.maxCpl).toBeLessThanOrEqual(budget.cpl)
      expect(m.rawTokens, 'machine tokens such as risk_off in reading text').toBe(false)
    })
  }
}
