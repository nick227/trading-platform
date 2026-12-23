// Unified right-rail Ideas panel: merges morning system setups, Idea Lab cards, and personal custom ideas
// into one 1-click trade schedule shelf (All | System | Mine) with timeline ghost-preview on hover.
import { useState } from 'react'
import { usePolling } from './api.js'
import { ctMinutes, ctTime, dollars, longDate, price, setupName } from './format.js'
import { sizeLong } from './sizing.js'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { defaultPlanWindow, sessionTimeToIso } from './PlanTradeModal.jsx'
import { DRAG_MIME } from './dragMath.js'
import { TRAY_CHIPS, trayRow } from './tray.js'
import { explainBlock } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'

const isPastDay = (day) => Boolean(day?.session && day?.today && day.session < day.today)
const dayShort = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

function partitionIdeas(day, ideas) {
  const preds = day?.plan?.predictions ?? []
  const plannedIds = new Set((day?.events ?? []).map((e) => e.predictionId).filter(Boolean))
  const predIds = new Set(preds.map((p) => p.id))
  const morning = preds.filter((p) => !plannedIds.has(p.id))
  const cards = (ideas?.cards ?? []).filter((c) => !c.sourcePredictionId || !predIds.has(c.sourcePredictionId))
  const drafts = day?.unscheduled ?? []
  return { morning, cards, drafts }
}

/** Total unscheduled ideas shown in the right-rail Ideas tab badge. */
export function countIdeasForDay(day, ideas) {
  const { morning, cards, drafts } = partitionIdeas(day, ideas)
  return morning.length + cards.length + drafts.length
}

function windowClock(startAt, endAt) {
  if (!startAt) return null
  return endAt ? `${ctTime(startAt)}–${ctTime(endAt)}` : ctTime(startAt)
}

function sizingLine(levels, riskCents) {
  const lv = levels ?? {}
  const entry = lv.entry ?? lv.entryPrice ?? null
  const stop = lv.stop ?? lv.stopPrice ?? null
  const goal = lv.goal ?? lv.goalPrice ?? null
  const s = entry != null && stop != null ? sizeLong({ entry, stop, goal, riskCents }) : null
  const r = s?.ok && s.rewardCents != null && s.riskCents > 0 ? (s.rewardCents / s.riskCents).toFixed(1) : null
  const parts = [
    entry != null ? `Entry ${price(entry)}` : null,
    stop != null ? `Stop ${price(stop)}` : null,
    goal != null ? `Target ${price(goal)}` : null,
  ].filter(Boolean)
  const riskPart = s?.ok
    ? `${s.qty} sh · Risk ${dollars(s.riskCents)}${s.rewardCents != null ? ` → +${dollars(s.rewardCents)}` : ''}${r ? ` (${r}R)` : ''}`
    : null
  return { parts, riskPart, sizing: s }
}

function PredictionCard({ p, day, onHoverIdea, draggingId, onDragItem, onQuickSchedule, onEditIdea, actions, onInspect }) {
  const [skipping, setSkipping] = useState(false)
  const [showWhy, setShowWhy] = useState(false)
  const { busy, error, run } = useAction()
  const lv = p.resolved ?? p.rules ?? {}
  const riskCents = day?.risk?.riskPerTradeCents ?? 10_000
  const { parts, riskPart } = sizingLine(lv, riskCents)
  const copy = explainBlock(engineInput(day, { prediction: p }))
  const canSchedule = !isPastDay(day) && Date.parse(day?.now ?? 0) < Date.parse(p.windowEndAt)
  const canDrag = Boolean(canSchedule && onDragItem && !skipping)
  const dragId = `pred:${p.id}`
  const durationMin = Math.max(15, (ctMinutes(p.windowEndAt) - ctMinutes(p.windowStartAt)) || 60)
  const winLabel = windowClock(p.windowStartAt, p.windowEndAt)
  const ghost = () => onHoverIdea?.({
    symbol: p.symbol,
    label: winLabel ?? setupName(p.setupId),
    start: ctMinutes(p.windowStartAt),
    end: ctMinutes(p.windowEndAt),
  })
  return (
    <li
      className={`idea-ticket source-system${draggingId === dragId ? ' is-dragging' : ''}`}
      draggable={canDrag}
      onDragStart={canDrag ? (ev) => {
        const payload = { id: dragId, kind: 'idea_prediction', prediction: p, symbol: p.symbol, durationMin }
        try {
          ev.dataTransfer?.setData(DRAG_MIME, JSON.stringify({ id: dragId, kind: payload.kind, symbol: p.symbol, durationMin }))
          if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
        } catch { /* ignore */ }
        onHoverIdea?.(null)
        onDragItem?.(payload)
      } : undefined}
      onDragEnd={canDrag ? () => onDragItem?.(null) : undefined}
      onMouseEnter={ghost}
      onMouseLeave={() => onHoverIdea?.(null)}
      onFocus={ghost}
      onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) onHoverIdea?.(null) }}
    >
      <div className="idea-ticket-top">
        {canDrag && <span className="drag-grip" aria-hidden="true" title="Drag onto timeline">⋮⋮</span>}
        <strong className="tabular-nums">{p.symbol}</strong>
        <span className="badge pill-idea">System</span>
        {winLabel && <span className="muted tiny tabular-nums">{winLabel}</span>}
        {canSchedule && !skipping && (
          <button type="button" className="btn ghost small idea-dismiss" aria-label={`Skip ${p.symbol}`} title="Skip this idea" onClick={() => setSkipping(true)}>×</button>
        )}
      </div>
      <div className="idea-ticket-body">
        <span className="small muted">{setupName(p.setupId)}</span>
        {parts.length > 0 && <span className="small tabular-nums">{parts.join(' · ')}</span>}
        {riskPart && <span className="muted tiny tabular-nums">{riskPart}</span>}
      </div>
      {showWhy && (
        <div className="idea-why">
          <p className="small muted">{copy.status}</p>
          {onInspect && (
            <button type="button" className="link-btn tiny" onClick={() => onInspect({ id: `idea:${p.id}`, kind: 'idea', symbol: p.symbol, prediction: p })}>Open full breakdown</button>
          )}
        </div>
      )}
      {skipping ? (
        <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(async () => { await actions.skipIdea(p.id, reason); setSkipping(false) })} />
      ) : (
        <div className="idea-ticket-actions">
          {canSchedule && (
            <button type="button" className="btn primary small" disabled={busy} onClick={() => run(() => onQuickSchedule(p))}>+ Schedule</button>
          )}
          {canSchedule && (
            <button type="button" className="btn outline small" disabled={busy} onClick={() => onEditIdea({ kind: 'prediction', prediction: p })}>Edit &amp; Schedule</button>
          )}
          <button type="button" className="btn ghost small" aria-expanded={showWhy} onClick={() => setShowWhy((v) => !v)}>{showWhy ? 'Hide' : 'Why'}</button>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  )
}

function LabIdeaCard({ c, day, onHoverIdea, draggingId, onDragItem, onQuickPromote, onEditIdea, actions }) {
  const [showWhy, setShowWhy] = useState(false)
  const [result, setResult] = useState(null)
  const { busy, error, run } = useAction()
  const rule = c.kind === 'rule'
  const canSchedule = Boolean(day?.calendar && day.session >= day.today)
  const canDrag = Boolean(canSchedule && onDragItem && !result)
  const dragId = `card:${c.id}`
  const durationMin = c.suggestedWindow?.startAt && c.suggestedWindow?.endAt
    ? Math.max(15, ctMinutes(c.suggestedWindow.endAt) - ctMinutes(c.suggestedWindow.startAt))
    : 60
  const winLabel = windowClock(c.suggestedWindow?.startAt, c.suggestedWindow?.endAt)
  const riskCents = c.practiceOnly ? Math.min(c.riskCapCents ?? 2500, day?.risk?.riskPerTradeCents ?? 10_000) : (day?.risk?.riskPerTradeCents ?? 10_000)
  const { riskPart } = !rule ? sizingLine(c.levels, riskCents) : { riskPart: null }
  const ghost = () => {
    if (!c.suggestedWindow?.startAt || !c.suggestedWindow?.endAt) return
    onHoverIdea?.({
      symbol: c.symbol || 'Sit out',
      label: winLabel ?? c.tierLabel,
      start: ctMinutes(c.suggestedWindow.startAt),
      end: ctMinutes(c.suggestedWindow.endAt),
    })
  }
  const handleQuick = () => run(async () => {
    const r = await onQuickPromote(c)
    if (r && (r.chaseCheck?.message || r.pairedWarning?.message || (r.overlappingEvents ?? []).length)) {
      setResult(r)
    }
  })

  if (result) {
    const notes = [result.chaseCheck?.message, result.pairedWarning?.message].filter(Boolean)
    return (
      <li className={`idea-ticket source-system tier-${c.tier}`}>
        <div className="idea-ticket-top">
          <strong>Scheduled · {c.symbol || 'Sit out'}</strong>
        </div>
        {notes.map((n) => <p key={n} className="chase-line small" role="note">{n}</p>)}
        {(result.overlappingEvents ?? []).filter((o) => !o.paused).map((o) => (
          <button key={o.id} type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => actions.setState(o.id, 'planned'))}>Stop watching {o.symbol} for now</button>
        ))}
        {error && <p className="error small" role="alert">{error}</p>}
      </li>
    )
  }

  return (
    <li
      className={`idea-ticket source-system tier-${c.tier}${draggingId === dragId ? ' is-dragging' : ''}`}
      draggable={canDrag}
      onDragStart={canDrag ? (ev) => {
        const symbol = c.symbol || 'Sit out'
        const payload = { id: dragId, kind: 'idea_card', card: c, symbol, durationMin }
        try {
          ev.dataTransfer?.setData(DRAG_MIME, JSON.stringify({ id: dragId, kind: payload.kind, symbol, durationMin }))
          if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
        } catch { /* ignore */ }
        onHoverIdea?.(null)
        onDragItem?.(payload)
      } : undefined}
      onDragEnd={canDrag ? () => onDragItem?.(null) : undefined}
      onMouseEnter={ghost}
      onMouseLeave={() => onHoverIdea?.(null)}
      onFocus={ghost}
      onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) onHoverIdea?.(null) }}
    >
      <div className="idea-ticket-top">
        {canDrag && <span className="drag-grip" aria-hidden="true" title="Drag onto timeline">⋮⋮</span>}
        <strong className="tabular-nums">{c.symbol || 'Sit out'}</strong>
        <span className="tier-pill">{c.tierLabel}</span>
        {winLabel && <span className="muted tiny tabular-nums">{winLabel}</span>}
      </div>
      <div className="idea-ticket-body">
        <span className="small">{c.headline}</span>
        {riskPart && <span className="muted tiny tabular-nums">{riskPart}</span>}
        {c.evidence?.summary && <span className="muted tiny">{c.evidence.summary}</span>}
        {c.practiceOnly && <span className="muted tiny">Practice only · risk capped at {dollars(c.riskCapCents ?? 2500)}</span>}
      </div>
      {showWhy && (
        <div className="idea-why">
          <ul>{(c.whyLines ?? []).map((w) => <li key={w.text}>{w.text} <span className="muted tiny">· {w.source}</span></li>)}</ul>
          {c.evidence?.sourceUrl && <a className="small" href={c.evidence.sourceUrl} target="_blank" rel="noreferrer">Official calendar</a>}
          <button type="button" className="btn ghost small" onClick={() => setShowWhy(false)}>Close</button>
        </div>
      )}
      <div className="idea-ticket-actions">
        {canSchedule && (
          <button type="button" className="btn primary small" disabled={busy} onClick={handleQuick}>
            {rule ? 'Add to schedule' : '+ Schedule'}
          </button>
        )}
        {canSchedule && !rule && (
          <button type="button" className="btn outline small" disabled={busy} onClick={() => onEditIdea({ kind: 'card', card: c })}>Edit &amp; Schedule</button>
        )}
        <button type="button" className="btn ghost small" aria-expanded={showWhy} onClick={() => setShowWhy((v) => !v)}>
          {showWhy ? 'Hide' : 'Why'}
        </button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  )
}

function CustomIdeaCard({ e, day, onHoverIdea, draggingId, onDragItem, onQuickScheduleDraft, onEditIdea, actions }) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { busy, error, run } = useAction()
  const v = e.current ?? {}
  const riskCents = v.sizingInputs?.riskCents ?? day?.risk?.riskPerTradeCents ?? 10_000
  const { parts, riskPart, sizing } = sizingLine(v, riskCents)
  const hasLevels = Boolean(sizing?.ok)
  const row = trayRow(e, riskCents)
  const hasContent = row.draft === false || Boolean(e.thesis) || Boolean(e.title)
  const canSchedule = Boolean(day?.calendar && day.session >= day.today)
  const canDrag = Boolean(canSchedule && onDragItem && !confirmDelete)
  const dragId = `draft:${e.id}`
  const durationMin = v.windowStartAt && v.windowEndAt
    ? Math.max(15, ctMinutes(v.windowEndAt) - ctMinutes(v.windowStartAt))
    : 60
  const winDefault = defaultPlanWindow(day, null, day?.session)
  const winStartIso = v.windowStartAt ?? sessionTimeToIso(day?.session, winDefault.start, day)
  const winEndIso = v.windowEndAt ?? sessionTimeToIso(day?.session, winDefault.end, day)
  const winLabel = v.windowStartAt ? windowClock(v.windowStartAt, v.windowEndAt) : null

  const ghost = () => {
    if (!winStartIso || !winEndIso) return
    onHoverIdea?.({
      symbol: e.symbol,
      label: winLabel ?? 'Suggested slot',
      start: ctMinutes(winStartIso),
      end: ctMinutes(winEndIso),
    })
  }

  return (
    <li
      className={`idea-ticket source-mine${draggingId === dragId ? ' is-dragging' : ''}`}
      draggable={canDrag}
      onDragStart={canDrag ? (ev) => {
        const payload = { id: dragId, kind: hasLevels ? 'idea_draft' : 'idea_draft_incomplete', event: e, symbol: e.symbol, durationMin }
        try {
          ev.dataTransfer?.setData(DRAG_MIME, JSON.stringify({ id: dragId, kind: payload.kind, symbol: e.symbol, durationMin }))
          if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
        } catch { /* ignore */ }
        onHoverIdea?.(null)
        onDragItem?.(payload)
      } : undefined}
      onDragEnd={canDrag ? () => onDragItem?.(null) : undefined}
      onMouseEnter={ghost}
      onMouseLeave={() => onHoverIdea?.(null)}
      onFocus={ghost}
      onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) onHoverIdea?.(null) }}
    >
      <div className="idea-ticket-top">
        {canDrag && <span className="drag-grip" aria-hidden="true" title="Drag onto timeline">⋮⋮</span>}
        <strong className="tabular-nums">{e.symbol}</strong>
        <span className="badge pill-plain">Mine</span>
        {winLabel && <span className="muted tiny tabular-nums">{winLabel}</span>}
        {!confirmDelete && (
          <button
            type="button"
            className="btn ghost small idea-dismiss"
            aria-label={`Delete ${e.symbol}`}
            title="Delete idea"
            disabled={busy}
            onClick={() => (hasContent ? setConfirmDelete(true) : run(() => actions.cancel(e.id)))}
          >
            ×
          </button>
        )}
      </div>
      <div className="idea-ticket-body">
        {(e.title || e.carried) && (
          <span className="small muted">{[e.title, e.carried ? `Saved ${dayShort(e.session)}` : null].filter(Boolean).join(' · ')}</span>
        )}
        {parts.length > 0
          ? <span className="small tabular-nums">{parts.join(' · ')}</span>
          : <span className="small muted">Levels not set yet</span>}
        {riskPart && <span className="muted tiny tabular-nums">{riskPart}</span>}
        {e.thesis && <span className="muted tiny">{e.thesis}</span>}
      </div>
      {confirmDelete ? (
        <div className="tray-inline" role="group" aria-label={`Delete ${e.symbol}`}>
          <span className="small">Delete this idea?</span>
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep</button>
          <button type="button" className="btn outline small" disabled={busy} onClick={() => run(() => actions.cancel(e.id))}>Delete</button>
        </div>
      ) : (
        <div className="idea-ticket-actions">
          {canSchedule && hasLevels && (
            <button type="button" className="btn primary small" disabled={busy} onClick={() => run(() => onQuickScheduleDraft(e, { windowStartAt: winStartIso, windowEndAt: winEndIso }))}>
              + Schedule
            </button>
          )}
          {canSchedule && !hasLevels && (
            <button type="button" className="btn primary small" disabled={busy} onClick={() => onEditIdea({ kind: 'draft', event: e, focusLevels: true })}>
              Set levels &amp; Schedule
            </button>
          )}
          <button
            type="button"
            className="btn outline small"
            disabled={busy}
            onClick={() => onEditIdea({ kind: 'draft', event: e, mode: hasLevels ? 'schedule' : 'idea' })}
          >
            {hasLevels ? 'Edit & Schedule' : 'Edit'}
          </button>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  )
}

function ArchivedIdeasDrawer({ count, actions }) {
  const [open, setOpen] = useState(false)
  const [confirmRemoveId, setConfirmRemoveId] = useState(null)
  const list = usePolling(open ? '/v2/events/archived' : null, {}, 0)
  const { busy, error, run } = useAction()
  const items = list.data?.items ?? []
  const days = [...new Set(items.map((e) => e.session))]
  const act = (fn) => run(async () => { await fn(); setConfirmRemoveId(null); await list.reload() })
  return (
    <div className="archive">
      <button type="button" className="link-btn muted tiny" aria-expanded={open} onClick={() => setOpen(!open)}>
        Archived ideas ({count})
      </button>
      {open && (
        <div className="archive-body" aria-label="Archived ideas">
          {!list.data && (list.error ? (
            <div className="retry-row">
              <p className="muted tiny">Couldn’t load archived ideas.</p>
              <button type="button" className="btn ghost small" onClick={() => list.reload()}>Retry</button>
            </div>
          ) : <p className="muted tiny">Loading…</p>)}
          {days.map((d) => (
            <div key={d}>
              <p className="muted tiny archive-day">Saved {dayShort(d)}</p>
              <ul className="tray-list">
                {items.filter((e) => e.session === d).map((e) => (
                  <li key={e.id} className="tray-item">
                    <div className="tray-line">
                      <span className="tray-text">
                        <strong>{trayRow(e).text}</strong>
                        {e.title && <small className="muted">{e.title}</small>}
                      </span>
                      {confirmRemoveId !== e.id && (
                        <span className="tray-actions">
                          <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => actions.restore(e.id))}>Restore</button>
                          <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmRemoveId(e.id)}>Remove</button>
                        </span>
                      )}
                    </div>
                    {confirmRemoveId === e.id && (
                      <div className="tray-inline" role="group" aria-label={`Remove ${e.symbol} permanently`}>
                        <span className="small">Remove permanently?</span>
                        <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmRemoveId(null)}>Keep</button>
                        <button type="button" className="btn outline small" disabled={busy} onClick={() => act(() => actions.cancel(e.id))}>Remove</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}

export function IdeasPanel({
  day,
  ideas = null,
  actions,
  onHoverIdea = null,
  draggingId = null,
  onDragItem = null,
  onAddIdea,
  onEditIdea,
  onQuickSchedulePrediction,
  onQuickPromoteCard,
  onQuickScheduleDraft,
  onInspect = null,
}) {
  const [source, setSource] = useState('all') // all | system | mine
  const [tier, setTier] = useState('all')
  const { morning, cards, drafts } = partitionIdeas(day, ideas)
  const systemCount = morning.length + cards.length
  const mineCount = drafts.length
  const total = systemCount + mineCount
  const archived = day?.archivedCount ?? 0

  const tierCounts = {}
  for (const c of cards) tierCounts[c.tier] = (tierCounts[c.tier] ?? 0) + 1
  const activeTier = tierCounts[tier] ? tier : 'all'
  const showSystem = source === 'all' || source === 'system'
  const showMine = source === 'all' || source === 'mine'
  const filteredCards = showSystem ? (activeTier === 'all' ? cards : cards.filter((c) => c.tier === activeTier)) : []
  const filteredMorning = showSystem && activeTier === 'all' ? morning : []
  const filteredDrafts = showMine && activeTier === 'all' ? drafts : []
  const hasVisible = filteredCards.length + filteredMorning.length + filteredDrafts.length > 0

  return (
    <div className="ideas-panel" aria-label="Ideas">
      <div className="ideas-toolbar">
        <div className="ideas-filters" role="group" aria-label="Filter ideas by source">
          {[['all', `All (${total})`], ['system', `System (${systemCount})`], ['mine', `Mine (${mineCount})`]].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={source === k} className={`chip-filter${source === k ? ' on' : ''}`} onClick={() => { setSource(k); if (k === 'mine') setTier('all') }}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn outline small" onClick={onAddIdea}>+ Add idea</button>
      </div>

      {showSystem && cards.length > 0 && (
        <div className="tray-chips" role="group" aria-label="Filter system ideas by type">
          {TRAY_CHIPS.filter((c) => c.key === 'all' || tierCounts[c.key]).map((c) => (
            <button
              key={c.key}
              type="button"
              title={c.gloss}
              aria-pressed={activeTier === c.key}
              className={`chip-filter${activeTier === c.key ? ' on' : ''}`}
              onClick={() => setTier(c.key)}
            >
              {c.label}{c.key !== 'all' ? ` · ${tierCounts[c.key]}` : ''}
            </button>
          ))}
        </div>
      )}

      {!hasVisible ? (
        <div className="card">
          <p>{source === 'mine' ? 'No personal ideas saved yet.' : `No unscheduled ideas for ${day?.session ? longDate(day.session) : 'this day'}.`}</p>
          <p className="muted small">Capture a trade idea anytime with + Add idea, then schedule it in one click when ready.</p>
        </div>
      ) : (
        <ul className="ideas-list">
          {filteredMorning.map((p) => (
            <PredictionCard
              key={`pred:${p.id}`}
              p={p}
              day={day}
              onHoverIdea={onHoverIdea}
              draggingId={draggingId}
              onDragItem={onDragItem}
              onQuickSchedule={onQuickSchedulePrediction}
              onEditIdea={onEditIdea}
              actions={actions}
              onInspect={onInspect}
            />
          ))}
          {filteredCards.map((c) => (
            <LabIdeaCard
              key={`card:${c.id}`}
              c={c}
              day={day}
              onHoverIdea={onHoverIdea}
              draggingId={draggingId}
              onDragItem={onDragItem}
              onQuickPromote={onQuickPromoteCard}
              onEditIdea={onEditIdea}
              actions={actions}
            />
          ))}
          {filteredDrafts.map((e) => (
            <CustomIdeaCard
              key={`draft:${e.id}`}
              e={e}
              day={day}
              onHoverIdea={onHoverIdea}
              draggingId={draggingId}
              onDragItem={onDragItem}
              onQuickScheduleDraft={onQuickScheduleDraft}
              onEditIdea={onEditIdea}
              actions={actions}
            />
          ))}
        </ul>
      )}
      {archived > 0 && <ArchivedIdeasDrawer count={archived} actions={actions} />}
    </div>
  )
}
