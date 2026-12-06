// Page code loads on first visit. The navigation preloads a destination's code on hover, focus or
// touch, so the click usually finds it ready. Each import() matches the lazy route in AppShell,
// so both resolve to the same chunk.
const PRELOAD = Object.freeze({
  '/portfolio': () => import('../features/home/PortfolioPage'),
  '/research': () => import('../features/research/ResearchIndexPage'),
  '/assets': () => import('../features/AssetsIndex'),
  '/analysts': () => import('../features/ai/StockTraderDashboard'),
  '/profiles': () => import('../features/community/ProfilesDirectoryPage'),
  '/alpha-engine': () => Promise.all([
    import('../features/alphaEnginePublic/AlphaEngineLayout'),
    import('../features/alphaEnginePublic/IndexTab')
  ])
})

const started = new Set()

export function preloadRoute(path) {
  const load = PRELOAD[path]
  if (!load || started.has(path)) return
  started.add(path)
  load().catch(() => started.delete(path))
}
