// Ask AI — the desk partner (C2). Docked in the left rail by default; ⤢ widens it (Ctrl/Cmd+Shift+A, Esc docks).
// Replies are typed cards: the message (each statement tagged with its source), view changes, a Before → After
// proposal (Preview on grid · Apply · Ignore) and a news/catalyst impact card. Nothing here changes a trade by
// itself: Apply goes through the server's guardrails and saves a version marked AI-proposed, user-approved.
import { sourceLabel } from '../../../server/src/v2/copyTokens.js'
import { useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'
import { usePolling, postV2 } from './api.js'
import { setupName, dollars, ctTime, minutesLabel, hhmmToMinutes, zoneLabel } from './format.js'
import { starterPrompts, selectedIdeaId } from './askAi.js'

const STANCE = { take: 'Matches your rules', wait: 'Check caution', skip: 'Conflicts with your rules' }
const LEVEL = { noise: 'Noise', watch: 'Watch', high_risk: 'High risk' }
const ACTION = { hold_steady: 'Hold steady — no change', wait: 'Wait before acting', skip_today: 'Skip it today', propose_change: 'See the proposed change' }
const money = (v) => (v == null ? '—' : `$${Number(v).toFixed(2)}`)

function Claims({ claims }) {
  if (!claims?.length) return null
  const hasOpinion = claims.some((c) => c.source === 'opinion')
  return (
    <>
      <ul className="ai-claims">
        {claims.map((c, i) => (
          <li key={i}>
            {c.source !== 'opinion' && <span className={`src src-${c.source}`}>{sourceLabel(c.source)}</span>}
            <span>{c.text}</span>
          </li>
        ))}
      </ul>
      {hasOpinion && <p className="muted tiny ai-opinion-note">Suggestion only — not backtested</p>}
    </>
  )
}

function StanceCard({ u, label }) {
  return (
    <div className={`ai-card stance stance-${u.stance}`}>
      <div className="ai-card-head">
        <strong>{label}</strong>
        <span className="stance-move">{u.from ? `${STANCE[u.from]} → ` : ''}<b>{STANCE[u.stance]}</b></span>
      </div>
      {u.from && u.cause && <p className="muted small">Changed because: {u.cause}</p>}
      <Claims claims={u.reasons} />
      {u.condition && <p className="small">Condition: {u.condition}</p>}
    </div>
  )
}

function ProposalCard({ p, turnId, onPreview, previewing, onDecided, enabled }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const decide = async (decision) => {
    setBusy(true); setError(null)
    try { await postV2(`/v2/ai/turns/${turnId}/proposal`, { decision }); await onDecided?.() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const diffs = [['entry', 'Move entry'], ['stop', 'Move stop'], ['goal', 'Move target']]
    .filter(([k]) => p.before[k] !== p.after[k])
    .map(([k, verb]) => `${verb} ${money(p.before[k])} → ${money(p.after[k])}`)
  if (p.after.window_end_ct) {
    diffs.push(`Window end → ${p.after.window_end_ct}`)
  }
  const headline = `${p.symbol} · ${diffs.length ? diffs.join(' · ') : 'Proposed update'}`
  const riskValue = Number(p.risk_dollars)
  const impactText = Number.isFinite(riskValue)
    ? `${p.shares} shares · $${riskValue.toFixed(2)} risk`
    : `${p.shares} shares`
  return (
    <div className="ai-card proposal proposal-compact">
      <p className="proposal-line1"><strong>{headline}</strong></p>
      <p className="proposal-line2 muted small tabular-nums">{impactText}</p>
      {p.status === 'pending' ? (
        <div className="ai-actions">
          <button type="button" className={`btn outline small${previewing ? ' on' : ''}`} onClick={() => onPreview(previewing ? null : p)}>{previewing ? 'Hide preview' : 'Preview'}</button>
          <button type="button" className="btn primary small" disabled={busy || !enabled} onClick={() => decide('apply')}>Apply</button>
          <button type="button" className="btn ghost small" disabled={busy || !enabled} onClick={() => decide('ignore')}>Dismiss</button>
        </div>
      ) : (
        <p className="muted small proposal-status">{p.status === 'applied' ? 'Applied' : 'Dismissed'}</p>
      )}
      <p className="muted tiny ai-opinion-note">Suggestion only — not backtested</p>
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}

function ImpactCard({ impact }) {
  return (
    <div className={`ai-card impact impact-${impact.level}`}>
      <div className="ai-card-head">
        <span className="ticker">{impact.symbol}</span>
        <strong>{impact.headline}</strong>
      </div>
      <div className="meter" aria-label={`Impact: ${LEVEL[impact.level]}`}>
        {['noise', 'watch', 'high_risk'].map((l) => <span key={l} className={l === impact.level ? 'on' : ''}>{LEVEL[l]}</span>)}
      </div>
      <p className="small"><b>Today:</b> {impact.relevance_today}</p>
      {impact.conflicts_with_plan && <p className="small"><b>Against the plan:</b> {impact.conflicts_with_plan}</p>}
      <p className="small"><b>Rule check:</b> {ACTION[impact.action]}</p>
      <p className="muted tiny">{impact.source === 'user' ? `From text you pasted — ${BRAND.name} cannot verify it.` : 'From the news feed.'}</p>
    </div>
  )
}

function labelFor(day, id) {
  const p = day?.plan?.predictions?.find((x) => x.id === id)
  if (p) return `${p.symbol} · ${setupName(p.setupId)}`
  const e = day?.events?.find((x) => x.id === id)
  return e ? `${e.symbol} · My plan` : id
}

function Turn({ t, day, onPreview, preview, onReload, onChanged, enabled }) {
  const r = t.reply ?? {}
  return (
    <li className="ai-turn">
      <div className="ai-user">{t.action === 'desk_view' ? 'Review today’s plan' : t.message}</div>
      <div className="ai-reply">
        <Claims claims={r.claims} />
        {r.impact && <ImpactCard impact={r.impact} />}
        {(r.stance_updates ?? []).map((u) => <StanceCard key={u.idea_id} u={u} label={labelFor(day, u.idea_id)} />)}
        {r.proposal && <ProposalCard p={r.proposal} turnId={t.id} onPreview={onPreview} previewing={preview?.turnId === t.id} enabled={enabled}
          onDecided={async () => { onPreview(null); await Promise.all([onReload(), onChanged()]) }} />}
        {(r.removed?.length ?? 0) > 0 && <p className="muted tiny">{r.removed.length} statement{r.removed.length > 1 ? 's' : ''} removed — {r.removed.length > 1 ? 'they' : 'it'} used a number that is not present in {BRAND.name}’s data.</p>}
      </div>
    </li>
  )
}

export function AskAiPanel({ selected = null, activeTicker = null, day = null, session = null, expanded = false, onToggleExpand = () => {}, collapsed = false, onToggleCollapse = null, preview = null, onPreview = () => {}, onChanged = () => {}, request = null }) {
  const usage = usePolling('/v2/ai/usage', {}, 60_000)
  const th = usePolling(session ? '/v2/ai/thread' : null, { session }, 0)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(null)
  const [error, setError] = useState(null)
  const listRef = useRef(null)
  const enabled = Boolean(usage.data?.enabled)
  const ideaId = selectedIdeaId(selected)
  const turns = th.data?.turns ?? []

  useEffect(() => { listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight }) }, [turns.length, sending])

  async function send({ message = '', action = 'chat', selectedId = ideaId, days = undefined }) {
    if (!enabled || sending) return
    const pendingLabel = action === 'desk_view'
      ? 'Review today’s plan'
      : action === 'weekly_review' && !message
        ? (days === 30 ? 'Review past 30 days' : 'Review my week')
        : message
    setSending(pendingLabel); setError(null)
    try {
      await postV2('/v2/ai/turn', { session, message, action, selectedId, ...(days != null ? { days } : {}) })
      setText('')
      await Promise.all([th.reload(), usage.reload()])
      onChanged()
    } catch (e) { setError(e.message) } finally { setSending(null) }
  }

  // A request from another view (News triage, Weekly review): send it once, quietly.
  const handled = useRef(null)
  useEffect(() => {
    if (!request || handled.current === request.id || !enabled) return
    handled.current = request.id
    send({ message: request.message, action: request.action, selectedId: request.selectedId, days: request.days })
  }, [request, enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  const starter = (t) => (t.startsWith('Check ') && t.endsWith(' news') ? send({ message: t, action: 'news' }) : send({ message: t }))
  const risk = day?.risk
  const closeOutLabel = (() => {
    if (day?.closeOutTimer?.closeOutAt) return `${ctTime(day.closeOutTimer.closeOutAt)} ${zoneLabel()}`
    if (day?.calendar?.closeAt && risk?.closeOutMinutesBeforeClose != null) {
      const at = new Date(Date.parse(day.calendar.closeAt) - risk.closeOutMinutesBeforeClose * 60_000)
      return `${ctTime(at)} ${zoneLabel()}`
    }
    const mins = hhmmToMinutes(risk?.autoFlattenAtCt)
    return mins != null ? `${minutesLabel(mins)} ${zoneLabel()}` : null
  })()
  const limitsSummary = [
    risk?.riskPerTradeCents != null ? `${dollars(risk.riskPerTradeCents)} a trade` : null,
    closeOutLabel ? `close-out ${closeOutLabel}` : null,
  ].filter(Boolean).join(' · ')
  // A quiet one-tap chip for each block that is Watching. Never expands the panel or pops anything up.
  // After a close: one optional chip for a two-sentence debrief of the latest closed trade (until it's asked).
  const lastClosed = (day?.session === day?.today ? day?.events ?? [] : [])
    .filter((e) => e.state === 'done' && (e.fills ?? []).some((f) => f.side === 'sell'))
    .sort((a, b) => Date.parse(b.fills.at(-1).filledAt) - Date.parse(a.fills.at(-1).filledAt))[0] ?? null
  const debriefText = lastClosed ? `Debrief my ${lastClosed.symbol} trade in two sentences: what went to plan, and what didn’t.` : null
  const debriefAsked = debriefText && turns.some((t) => t.message === debriefText)
  const watching = [...new Set((day?.session === day?.today ? day?.events ?? [] : []).filter((e) => e.state === 'watching').map((e) => e.symbol))].slice(0, 2)
  if (collapsed && !expanded) {
    return (
      <section className="panel ai ai-collapsed" aria-label="Ask AI">
        <button type="button" className="ai-collapsed-bar" aria-expanded={false} onClick={() => onToggleCollapse?.(false)}>
          <strong>Ask AI</strong>
          <span className="muted tiny">Suggests edits · never trades</span>
          <span className="ai-collapsed-caret" aria-hidden="true">▴</span>
        </button>
      </section>
    )
  }
  return (
    <section className={`panel ai${expanded ? ' expanded' : ''}`} aria-label="Ask AI">
      <div className="panel-head stacked">
        <div className="ai-title">
          <h2>Ask AI</h2>
          <div className="ai-head-actions">
            {onToggleCollapse && !expanded && (
              <button type="button" className="btn ghost small" aria-label="Collapse Ask AI" onClick={() => onToggleCollapse(true)}>▾</button>
            )}
            <button type="button" className="btn ghost small expand" aria-keyshortcuts="Control+Shift+A Meta+Shift+A" onClick={onToggleExpand} title={`${expanded ? 'Dock' : 'Expand'} (Ctrl/⌘ + Shift + A${expanded ? ', Esc' : ''})`} aria-label={expanded ? 'Dock Ask AI' : 'Expand Ask AI'}>
              {expanded ? '⤡ Dock' : '⤢ Expand'}
            </button>
          </div>
        </div>
        <span className="muted small guardrail">Suggests edits · never trades</span>
      </div>
      {expanded && (
        <div className="ai-context" aria-label="Context">
          <span><b>{ideaId ? labelFor(day, ideaId) : 'No idea selected'}</b></span>
          {risk && <span>Budget left ${((risk.lossBudgetLeftCents ?? 0) / 100).toFixed(0)} · {risk.tradesLeft} trade{risk.tradesLeft === 1 ? '' : 's'} left{risk.locked ? ' · locked' : ''}</span>}
          {limitsSummary && <span>{limitsSummary}</span>}
          {usage.data?.model && <span className="muted">{usage.data.model}</span>}
        </div>
      )}
      <div className="ai-body" ref={listRef}>
        {!enabled && !usage.loading && <p className="muted small">Ask AI is off right now.</p>}
        {turns.length > 0 && <ol className="ai-thread">{turns.map((t) => <Turn key={t.id} t={t} day={day} onPreview={(p) => onPreview(p ? { ...p, turnId: t.id } : null)} preview={preview} onReload={th.reload} onChanged={onChanged} enabled={enabled} />)}</ol>}
        {sending && <p className="ai-user pending">{sending}</p>}
        {sending && <p className="muted small" role="status">Reading the plan and checking the numbers…</p>}
        <div className="starters">
          <button type="button" className="starter strong" disabled={!enabled || Boolean(sending)} onClick={() => send({ action: 'desk_view' })}>Review today’s plan</button>
          {starterPrompts(selected, activeTicker).map((t) => (
            <button key={t} type="button" className="starter" disabled={!enabled || Boolean(sending)} onClick={() => starter(t)}>{t}</button>
          ))}
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
      {enabled && (watching.length > 0 || (debriefText && !debriefAsked) || (day?.loggedTrades ?? 0) > 0) && (
        <div className="ai-chips">
          {(day?.loggedTrades ?? 0) > 0 && (
            <button
              type="button"
              className="ai-chip"
              disabled={Boolean(sending)}
              onClick={() => send({
                action: 'weekly_review',
                days: 7,
                message: 'Review my week: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.',
              })}
            >
              Review my week
            </button>
          )}
          {debriefText && !debriefAsked && (
            <button type="button" className="ai-chip" disabled={Boolean(sending)} onClick={() => send({ message: debriefText, selectedId: lastClosed.id })}>Debrief my {lastClosed.symbol} trade</button>
          )}
          {watching.map((sym) => (
            <button key={sym} type="button" className="ai-chip" disabled={Boolean(sending)} onClick={() => send({ message: `Check ${sym} catalysts`, action: 'news' })}>Check {sym} catalysts</button>
          ))}
        </div>
      )}
      <form className="ai-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ message: text.trim() }) }}>
        <input placeholder="Ask or paste news…" value={text} onChange={(e) => setText(e.target.value)} disabled={!enabled || Boolean(sending)} aria-label="Ask or paste news" />
        <button type="submit" className="btn ghost" disabled={!enabled || Boolean(sending) || !text.trim()} aria-label="Send">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 8h10.5M9 4l4 4-4 4" />
          </svg>
        </button>
      </form>
    </section>
  )
}
