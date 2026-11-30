import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadPlatformBots, RECORDED_DISCLOSURE } from '../../platformBots/platformBotsApi'
import PlatformBotSummary from '../../platformBots/PlatformBotSummary'
import { strategyDisplayName } from '../../../ui/strategyPresentation'

/** AI first, then the bots with the most recorded activity; three cards keep the home page short. */
export function featuredBots(bots, limit = 3) {
  return [...bots]
    .sort((a, b) =>
      Number(b.kind === 'ai') - Number(a.kind === 'ai') ||
      (b.transactionCount ?? 0) - (a.transactionCount ?? 0) ||
      String(a.name).localeCompare(String(b.name)))
    .slice(0, limit)
}

function BotCard({ bot }) {
  return (
    <article className="tl-public-panel tl-public-result" data-testid="public-result-card">
      <div className="tl-public-result__topline">
        <span className="tl-public-result-type">{bot.kind === 'ai' ? 'AI · PAPER TRADING' : 'RULES · PAPER TRADING'}</span>
      </div>
      <h3>{strategyDisplayName(bot)}</h3>
      <PlatformBotSummary bot={bot} compact />
      <Link to={`/strategies/${encodeURIComponent(bot.templateId)}#recorded`} className="tl-public-result-link">
        View results <span aria-hidden="true">↗</span>
      </Link>
    </article>
  )
}

function BotResults() {
  const [result, setResult] = useState({ status: 'loading', bots: [] })
  useEffect(() => {
    let active = true
    loadPlatformBots()
      .then((data) => { if (active) setResult({ status: 'ready', bots: Array.isArray(data?.bots) ? data.bots : [] }) })
      .catch(() => { if (active) setResult({ status: 'error', bots: [] }) })
    return () => { active = false }
  }, [])
  if (result.status === 'loading') return <div className="tl-public-panel tl-public-result-state" role="status">Loading TradeLoom bot results…</div>
  if (result.status === 'error') return <div className="tl-public-panel tl-public-result-state" role="status">Bot performance data is temporarily unavailable. <Link to="/strategies">Browse strategies</Link></div>
  if (result.bots.length === 0) return <div className="tl-public-panel tl-public-result-state">TradeLoom’s paper bots haven’t started recording yet. <Link to="/strategies">View strategies</Link></div>
  return (
    <div className="tl-public-results-grid">
      {featuredBots(result.bots).map((bot) => <BotCard bot={bot} key={bot.templateId} />)}
    </div>
  )
}

export default function LiveBotsSection() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const el = document.getElementById('public-live-evidence')
    if (!el) { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting)) { setVisible(true); observer.disconnect() } }, { rootMargin: '320px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <section className="tl-public-section" id="public-live-evidence" aria-labelledby="live-evidence-title">
      <header className="tl-public-section-head">
        <p className="tl-public-eyebrow">RECORDED PAPER TRADING</p>
        <h2 id="live-evidence-title">TradeLoom bot performance</h2>
        <p>TradeLoom runs each of its strategies in its own simulated portfolio. These are the results they have actually recorded — every trade, gain and loss — separate from the historical backtests on each strategy page.</p>
      </header>
      <div className="tl-public-evidence-area">{visible ? <BotResults /> : <div className="tl-public-panel tl-public-result-state" aria-hidden="true">TradeLoom bot results</div>}</div>
      <p className="tl-public-disclosure">{RECORDED_DISCLOSURE}</p>
      <Link className="tl-public-text-link" to="/strategies">Compare all strategies <span aria-hidden="true">↗</span></Link>
    </section>
  )
}
