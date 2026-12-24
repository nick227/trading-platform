// Partner — the desk's message feed. Docked in the left rail by default; ⤢ widens it (Ctrl/Cmd+Shift+A, Esc docks).
// Most of it costs no AI call: the welcome, the getting-started checklist (ticked off from account facts) and canned
// answers come from server/src/v2/deskTemplates.js, and their buttons are declarative (client handler, page, or an AI
// prompt that only runs on a click). It works with AI off. Ask AI replies are typed cards: the message (each statement tagged with its source), view changes, a Before → After
// proposal (Preview on grid · Apply · Ignore) and a news/catalyst impact card. Nothing here changes a trade by
// itself: Apply goes through the server's guardrails and saves a version marked AI-proposed, user-approved.
import { sourceLabel } from '../../../server/src/v2/copyTokens.js'
import { useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'
import { usePolling, postV2 } from './api.js'
import { PROMPTS, QA, allowedActions, matchQuestions } from '../../../server/src/v2/deskTemplates.js'
import { CopyButton } from './alerts.jsx'
import { setupName, dollars, ctTime, minutesLabel, hhmmToMinutes, zoneLabel } from './format.js'
import { starterPrompts, selectedIdeaId } from './askAi.js'
import { liveBudgetCard } from './budgetCard.js'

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

function ActionButtons({ actions, enabled, busy, onAction, onPrompt }) {
  // AI buttons only appear while AI is on; with AI off they are left out rather than shown disabled.
  const list = allowedActions(actions).filter((a) => enabled || a.type !== 'prompt')
  if (!list.length) return null
  return (
    <div className="ai-actions desk-actions">
      {list.map((a) => {
        if (a.type === 'prompt') {
          return (
            <button key={a.id ?? a.label} type="button" className="btn outline small" disabled={busy} onClick={() => onPrompt(a.prompt)}>{a.label}</button>
          )
        }
        // Copy stop order only puts the ticket on the clipboard; the trade itself is placed at the broker.
        if (a.type === 'client' && a.handler === 'copy_stop_order') {
          return <CopyButton key={a.id ?? a.label} text={a.text} label={a.label} className={`btn ${a.primary ? 'primary' : 'outline'} small`} />
        }
        return <button key={a.id ?? a.label} type="button" className={`btn ${a.primary ? 'primary' : 'outline'} small`} disabled={busy} onClick={() => onAction(a)}>{a.label}</button>
      })}
    </div>
  )
}

function SystemMessage({ m, enabled, busy, onAction, onPrompt, onDismiss }) {
  const dismiss = m.dismissible && !String(m.id).startsWith('local:')
    ? <button type="button" className="btn ghost small desk-dismiss" aria-label={`Dismiss ${m.title ?? m.question ?? 'message'}`} onClick={() => onDismiss(m.id)}>×</button>
    : null
  // A resolved issue: one quiet line, so only open items draw attention.
  if (m.resolved) {
    return (
      <li className={`ai-turn desk-msg desk-resolved desk-${m.templateKey}`}>
        <span className="desk-check" aria-hidden="true">✓</span>
        <span className="small muted desk-resolved-text">{m.resolvedText}{m.resolvedAt ? ` · ${ctTime(m.resolvedAt)} ${zoneLabel()}` : ''}</span>
        {dismiss}
      </li>
    )
  }
  if (m.question) {
    return (
      <li className="ai-turn desk-msg desk-qa">
        <div className="ai-user">{m.question}</div>
        <div className="ai-reply">
          <div className="desk-card-row"><p className="small desk-body">{m.body}</p>{dismiss}</div>
          <ActionButtons actions={m.actions} enabled={enabled} busy={busy} onAction={onAction} onPrompt={onPrompt} />
        </div>
      </li>
    )
  }
  return (
    <li className={`ai-turn desk-msg desk-${m.templateKey}`}>
      <div className="ai-card desk-card">
        <div className="ai-card-head"><strong>{m.title}</strong>{dismiss}</div>
        {m.body && <p className="small desk-body">{m.body}</p>}
        {m.rows?.length > 0 && (
          <dl className="desk-rows">
            {m.rows.map((r) => (
              <div key={r.label} className="desk-row"><dt className="muted">{r.label}</dt><dd className="tabular-nums">{r.value}</dd></div>
            ))}
          </dl>
        )}
        {m.preview && (
          <div className="desk-preview">
            {m.previewLabel && <span className="muted tiny">{m.previewLabel}</span>}
            <code className="desk-ticket">{m.preview}</code>
            {m.previewNote && <span className="small">{m.previewNote}</span>}
          </div>
        )}
        {m.checklist && (
          <ol className="desk-checklist" aria-label="Getting started steps">
            {m.checklist.map((step) => (
              <li key={step.key} className={step.done ? 'done' : ''}>
                <span className="desk-check" aria-hidden="true">{step.done ? '✓' : ''}</span>
                <span className="desk-step-label">{step.label}<span className="sr-only">{step.done ? ' (done)' : ' (to do)'}</span></span>
                {(step.actions?.length > 0 || step.action) && <ActionButtons actions={step.actions ?? [step.action]} enabled={enabled} busy={busy} onAction={onAction} onPrompt={onPrompt} />}
              </li>
            ))}
          </ol>
        )}
        <ActionButtons actions={m.actions} enabled={enabled} busy={busy} onAction={onAction} onPrompt={onPrompt} />
      </div>
    </li>
  )
}

/** Pinned at the top of the feed: re-rendered from each day refresh, so it changes in place and never piles up. */
function BudgetCard({ day }) {
  const card = liveBudgetCard(day)
  if (!card) return null
  const status = card.phase === 'pre'
    ? `Market opens at ${ctTime(day.calendar.openAt)} ${zoneLabel()}`
    : 'Market open'
  return (
    <section className={`ai-card desk-budget desk-budget-${card.tone}`} aria-label="Today’s limits" aria-live="polite">
      <div className="ai-card-head"><strong>{card.title}</strong><span className="muted tiny">{status}</span></div>
      <p className="small desk-body">{card.body}</p>
    </section>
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

export function PartnerPanel({ signal = '', onAttention = () => {}, onAction = () => {}, selected = null, activeTicker = null, day = null, session = null, expanded = false, onToggleExpand = () => {}, collapsed = false, onToggleCollapse = null, preview = null, onPreview = () => {}, onChanged = () => {}, request = null }) {
  const usage = usePolling('/v2/ai/usage', {}, 60_000)
  const th = usePolling(session ? '/v2/feed' : null, { session }, 60_000)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(null)
  const [error, setError] = useState(null)
  const listRef = useRef(null)
  const enabled = Boolean(usage.data?.enabled)
  const ideaId = selectedIdeaId(selected)
  const [local, setLocal] = useState([]) // answers shown before the server has them, and AI-off notes
  const [moreQuestions, setMoreQuestions] = useState(false)
  const items = [...(th.data?.items ?? []), ...local.filter((l) => l.session === session)]
  const turns = items.filter((i) => i.type === 'ai')

  // Urgency first: open action items (missing stop, Schwab sign-in, loss lock), then everything else in time order.
  const openItems = items.filter((i) => i.type === 'system' && i.open && !i.resolved)
  const logItems = items.filter((i) => !(i.type === 'system' && i.open && !i.resolved))
  const openKey = openItems.map((i) => i.id).join(',')
  // Scroll to the newest message only after the user asked something; otherwise keep the open items in view.
  const followRef = useRef(false)
  useEffect(() => {
    const el = listRef.current
    if (!el?.scrollTo) return
    if (followRef.current || sending) { el.scrollTo({ top: el.scrollHeight }); if (!sending) followRef.current = false }
    else if (openKey) el.scrollTo({ top: 0 })
  }, [items.length, sending, openKey])
  // `signal` names today's open issues from the 5-second day data (missing stop, lock, Schwab sign-in). When it changes,
  // the feed is read again right away instead of at the next 60-second refresh, so the card arrives with the issue.
  const lastSignal = useRef(signal)
  useEffect(() => {
    if (signal === lastSignal.current) return
    lastSignal.current = signal
    th.reload()
  }, [signal]) // eslint-disable-line react-hooks/exhaustive-deps
  // The top bar shows a dot on the Partner button while it is closed and something here needs attention.
  useEffect(() => { onAttention(openItems.length) }, [openItems.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // A canned question: the answer shows at once from the template; the server keeps it in today's feed.
  async function ask(key) {
    followRef.current = true
    const q = QA.find((x) => x.key === key)
    if (!q) return
    setLocal((l) => [...l.filter((x) => x.id !== `local:${key}`), { type: 'system', id: `local:${key}`, templateKey: `qa.${key}`, question: q.question, body: q.answer, actions: q.actions, session, at: new Date().toISOString() }])
    try {
      await postV2('/v2/feed/qa', { session, key })
      await th.reload()
      setLocal((l) => l.filter((x) => x.id !== `local:${key}`))
    } catch { /* the answer stays on screen; it just isn't kept */ }
  }
  async function dismiss(id) {
    setError(null)
    try { await postV2(`/v2/feed/${id}/dismiss`, {}); await th.reload() } catch (e) { setError(e.message) }
  }
  const asked = new Set(items.filter((i) => i.question && String(i.templateKey).startsWith('qa.')).map((i) => i.templateKey.slice(3)))
  const questions = (th.data?.questions ?? QA.map(({ key, question }) => ({ key, question }))).filter((q) => !asked.has(q.key))
  async function act(a) {
    setError(null)
    try {
      await onAction(a)
      if (a.handler === 'acknowledge_mental_stop' || a.handler === 'keep_risk_limits') await th.reload()
    } catch (e) { setError(e?.message ?? 'Something went wrong — try again') }
  }
  const prompt = (key) => { const p = PROMPTS[key]; if (p) send({ message: p.message, action: p.action, days: p.days }) }


  async function send({ message = '', action = 'chat', selectedId = ideaId, days = undefined }) {
    if (!enabled || sending) return
    const pendingLabel = action === 'desk_view'
      ? 'Review today’s plan'
      : action === 'weekly_review' && !message
        ? (days === 30 ? 'Review past 30 days' : 'Review my week')
        : message
    followRef.current = true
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
    if (!request || handled.current === request.id) return
    if (request.qaKey) { handled.current = request.id; Promise.resolve(request.qaKey).then(ask); return } // a written answer: no AI needed
    if (!enabled) return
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
      <section className="panel ai ai-collapsed" aria-label="Partner">
        <button type="button" className="ai-collapsed-bar" aria-expanded={false} onClick={() => onToggleCollapse?.(false)}>
          <strong>Partner</strong>
          <span className="muted tiny">Suggests edits · never trades</span>
          <span className="ai-collapsed-caret" aria-hidden="true">▴</span>
        </button>
      </section>
    )
  }
  return (
    <section className={`panel ai${expanded ? ' expanded' : ''}`} aria-label="Partner">
      <div className="panel-head stacked">
        <div className="ai-title">
          <h2>Partner</h2>
          <div className="ai-head-actions">
            {onToggleCollapse && !expanded && (
              <button type="button" className="btn ghost small" aria-label="Collapse Partner" onClick={() => onToggleCollapse(true)}>▾</button>
            )}
            <button type="button" className="btn ghost small expand" aria-keyshortcuts="Control+Shift+A Meta+Shift+A" onClick={onToggleExpand} title={`${expanded ? 'Dock' : 'Expand'} (Ctrl/⌘ + Shift + A${expanded ? ', Esc' : ''})`} aria-label={expanded ? 'Dock Partner' : 'Expand Partner'}>
              {expanded ? '⤡ Dock' : '⤢ Expand'}
            </button>
          </div>
        </div>
        <span className="muted small guardrail">Suggests edits · never trades</span>
        {openItems.length > 0 && (
          <button type="button" className="desk-attention" onClick={() => { if (!expanded) onToggleExpand(); listRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' }) }}>
            <span className="ai-toggle-dot" aria-hidden="true" />
            {openItems.length === 1 ? '1 item needs your attention' : `${openItems.length} items need your attention`}
          </button>
        )}
      </div>
      {expanded && (
        <div className="ai-context" aria-label="Context">
          <span><b>{ideaId ? labelFor(day, ideaId) : 'No idea selected'}</b></span>
          {risk && <span>Budget left ${((risk.lossBudgetLeftCents ?? 0) / 100).toFixed(0)} · {risk.tradesLeft} trade{risk.tradesLeft === 1 ? '' : 's'} left{risk.locked ? ' · locked' : ''}</span>}
          {limitsSummary && <span>{limitsSummary}</span>}
          {/* The model name only matters while AI is on. */}
          {enabled && usage.data?.model && <span className="muted">{usage.data.model}</span>}
        </div>
      )}
      <div className="ai-body" ref={listRef}>
        <BudgetCard day={day} />
        {items.length > 0 && (
          <>
            {openItems.length > 0 && (
              <ol className="ai-thread desk-open" aria-label="Needs your attention">
                {openItems.map((t) => <SystemMessage key={t.id} m={t} enabled={enabled} busy={Boolean(sending)} onAction={act} onPrompt={prompt} onDismiss={dismiss} />)}
              </ol>
            )}
            {openItems.length > 0 && logItems.length > 0 && <p className="desk-divider muted tiny" role="separator">Earlier messages</p>}
            {logItems.length > 0 && (
              <ol className="ai-thread" aria-label="Messages">
                {logItems.map((t) => (t.type === 'ai'
                  ? <Turn key={t.id} t={t} day={day} onPreview={(p) => onPreview(p ? { ...p, turnId: t.id } : null)} preview={preview} onReload={th.reload} onChanged={onChanged} enabled={enabled} />
                  : <SystemMessage key={t.id} m={t} enabled={enabled} busy={Boolean(sending)} onAction={act} onPrompt={prompt} onDismiss={dismiss} />))}
              </ol>
            )}
          </>
        )}
        {sending && <p className="ai-user pending">{sending}</p>}
        {sending && <p className="muted small" role="status">Reading the plan and checking the numbers…</p>}
        {enabled ? (
          <div className="starters">
            <button type="button" className="starter strong" disabled={Boolean(sending)} onClick={() => send({ action: 'desk_view' })}>Review today’s plan</button>
            {starterPrompts(selected, activeTicker).map((t) => (
              <button key={t} type="button" className="starter" disabled={Boolean(sending)} onClick={() => starter(t)}>{t}</button>
            ))}
          </div>
        ) : (!usage.loading && <p className="muted small">AI is off right now. Setup steps and common questions still work.</p>)}
        {questions.length > 0 && (
          <div className="desk-questions" aria-label="Common questions">
            <p className="muted tiny desk-questions-label">Common questions</p>
            {(moreQuestions ? questions : questions.slice(0, 3)).map((q) => (
              <button key={q.key} type="button" className="ai-chip desk-question" onClick={() => ask(q.key)}>{q.question}</button>
            ))}
            {!moreQuestions && questions.length > 3 && (
              <button type="button" className="btn ghost small desk-more" onClick={() => setMoreQuestions(true)}>More questions</button>
            )}
          </div>
        )}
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
      <form className="ai-input" onSubmit={(e) => {
        e.preventDefault()
        const msg = text.trim()
        if (!msg) return
        if (enabled) { send({ message: msg }); return }
        // AI is off: answer from the closest written question instead of a dead end.
        const match = matchQuestions(msg, 1)[0]
        if (match) { setText(''); ask(match.key); return }
        setLocal((l) => [...l, { type: 'system', id: `local:off:${Date.now()}`, templateKey: 'qa.off', question: msg, body: 'AI is off right now, so I can’t answer free-text questions. Try one of the common questions below.', actions: [], session, at: new Date().toISOString() }])
        setText('')
      }}>
        <input placeholder={enabled ? 'Ask or paste news…' : 'Type a question, or pick one above.'} value={text} onChange={(e) => setText(e.target.value)} disabled={Boolean(sending)} aria-label="Ask or paste news" />
        <button type="submit" className="btn ghost" disabled={Boolean(sending) || !text.trim()} aria-label="Send">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 8h10.5M9 4l4 4-4 4" />
          </svg>
        </button>
      </form>
    </section>
  )
}
