import { useEffect, useMemo, useRef, useState } from 'react'
import { CopyButton } from '../alerts.jsx'
import { INFO_AUTO_DISMISS_MS } from '../utils/deskNotifications.js'
import './deskToasts.css'

const SEVERITY_RANK = { urgent: 3, warning: 2, info: 1 }
const SWIPE_DISMISS_PX = 80
const URGENT_RESIST_FACTOR = 0.22
const URGENT_RESIST_MAX_PX = 28
const DEFAULT_MAX_DESKTOP = 3
const DEFAULT_MAX_MOBILE_EXPANDED = 2
const MOBILE_QUERY = '(max-width: 640px)'

function useIsMobile(override) {
  const [matches, setMatches] = useState(() => {
    if (typeof override === 'boolean') return override
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return window.matchMedia(MOBILE_QUERY).matches
  })

  useEffect(() => {
    if (typeof override === 'boolean') return undefined
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const mql = window.matchMedia(MOBILE_QUERY)
    const onChange = (e) => setMatches(e.matches)
    onChange(mql)
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    }
    mql.addListener?.(onChange)
    return () => mql.removeListener?.(onChange)
  }, [override])

  return typeof override === 'boolean' ? override : matches
}

function accentFor(toast) {
  if (toast.accent === 'danger' || toast.accent === 'amber' || toast.accent === 'green' || toast.accent === 'steel') {
    return toast.accent
  }
  if (toast.severity === 'urgent') return 'danger'
  if (toast.severity === 'warning') return 'amber'
  if (toast.eventType === 'shadow_intent') return 'steel'
  return 'green'
}

function isSticky(toast) {
  if (typeof toast.sticky === 'boolean') return toast.sticky
  return toast.severity === 'urgent' || toast.severity === 'warning'
}

function renderMonospaceText(text) {
  if (!text) return null
  // Highlight prices ($138.42), elapsed timers (94s), share counts (50 sh), and R-multiples (2.0R) in tabular-nums mono.
  const parts = String(text).split(/(\$[\d,]+(?:\.\d+)?|\b\d+s\b|\b\d+\s+sh\b|\b\d+(?:\.\d+)?R\b)/g)
  return parts.map((part, idx) => (idx % 2 === 1 ? <span key={idx} className="desk-mono">{part}</span> : part))
}

function getClientX(event) {
  if (event.touches?.length) return event.touches[0].clientX
  if (event.changedTouches?.length) return event.changedTouches[0].clientX
  return event.clientX
}

function DeskToastCard({
  toast,
  isMobile,
  isPeek,
  onDismiss,
  onAction,
}) {
  const accent = accentFor(toast)
  const sticky = isSticky(toast)
  const urgent = toast.severity === 'urgent'
  const autoMs = sticky ? null : (toast.autoDismissMs ?? INFO_AUTO_DISMISS_MS)

  const [expanded, setExpanded] = useState(false)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [snapBack, setSnapBack] = useState(false)
  const [swipeResisted, setSwipeResisted] = useState(false)

  const dragStartRef = useRef(null)
  const dragXRef = useRef(0)
  const didSwipeRef = useRef(false)
  const resistTimerRef = useRef(null)

  const timerRef = useRef(null)
  const deadlineRef = useRef(null)
  const remainingRef = useRef(autoMs)
  const pausedRef = useRef(false)

  const onDismissRef = useRef(onDismiss)
  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  const clearAutoTimer = () => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const startAutoTimer = (ms) => {
    if (!autoMs || ms == null || pausedRef.current) return
    clearAutoTimer()
    deadlineRef.current = Date.now() + ms
    timerRef.current = setTimeout(() => {
      onDismissRef.current?.(toast.id)
    }, ms)
  }

  useEffect(() => {
    remainingRef.current = autoMs
    pausedRef.current = false
    if (!autoMs) return undefined
    startAutoTimer(autoMs)
    return clearAutoTimer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id, autoMs])

  useEffect(() => () => {
    if (resistTimerRef.current != null) clearTimeout(resistTimerRef.current)
  }, [])

  const handlePause = () => {
    if (!autoMs || pausedRef.current) return
    pausedRef.current = true
    if (deadlineRef.current != null) {
      remainingRef.current = Math.max(0, deadlineRef.current - Date.now())
    }
    clearAutoTimer()
  }

  const handleResume = () => {
    if (!autoMs || !pausedRef.current) return
    pausedRef.current = false
    startAutoTimer(remainingRef.current ?? autoMs)
  }

  const beginSwipe = (event) => {
    if (isPeek) return
    if (event.target?.closest?.('button.desk-toast-dismiss, button.desk-toast-action-btn, button.desk-toast-copy-btn')) return
    const x = getClientX(event)
    if (!Number.isFinite(x)) return
    dragStartRef.current = x
    dragXRef.current = 0
    didSwipeRef.current = false
    setSnapBack(false)
    setDragging(true)
    handlePause()
  }

  const moveSwipe = (event) => {
    if (dragStartRef.current == null) return
    const x = getClientX(event)
    if (!Number.isFinite(x)) return
    const rawDx = x - dragStartRef.current
    if (Math.abs(rawDx) > 8) didSwipeRef.current = true
    if (urgent) {
      const clamped = Math.max(-URGENT_RESIST_MAX_PX, Math.min(URGENT_RESIST_MAX_PX, rawDx * URGENT_RESIST_FACTOR))
      dragXRef.current = rawDx
      setDragX(clamped)
    } else {
      dragXRef.current = rawDx
      setDragX(rawDx)
    }
  }

  const endSwipe = () => {
    if (dragStartRef.current == null) return
    const finalRawDx = dragXRef.current
    dragStartRef.current = null
    setDragging(false)

    if (urgent) {
      if (Math.abs(finalRawDx) > 12) {
        setSwipeResisted(true)
        if (resistTimerRef.current != null) clearTimeout(resistTimerRef.current)
        resistTimerRef.current = setTimeout(() => setSwipeResisted(false), 600)
      }
      setSnapBack(true)
      setDragX(0)
      dragXRef.current = 0
      return
    }

    if (Math.abs(finalRawDx) >= SWIPE_DISMISS_PX) {
      setDragX(0)
      dragXRef.current = 0
      onDismiss?.(toast.id)
      return
    }

    setSnapBack(true)
    setDragX(0)
    dragXRef.current = 0
    handleResume()
  }

  const handleTapToggle = () => {
    if (!isMobile || isPeek) return
    if (didSwipeRef.current) {
      didSwipeRef.current = false
      return
    }
    setExpanded((prev) => !prev)
  }

  const hasActions = (toast.actions?.length ?? 0) > 0 || Boolean(toast.ticket)
  const showActions = hasActions && (!isMobile || expanded)

  const style = isPeek
    ? undefined
    : (dragX !== 0 || dragging ? { transform: `translateX(${dragX}px)` } : undefined)

  const classNames = [
    'desk-toast-card',
    'desk-accent',
    isPeek ? 'desk-toast-peek' : '',
    dragging ? 'desk-toast-dragging' : '',
    snapBack ? 'desk-toast-snapback' : '',
  ].filter(Boolean).join(' ')

  const titleContent = (
    <div className="desk-toast-title-wrap">
      <span className="desk-dot" data-pulsing={urgent && !isPeek ? 'true' : 'false'} aria-hidden="true" />
      <span className="desk-toast-title">{renderMonospaceText(toast.title)}</span>
    </div>
  )

  return (
    <div
      className={classNames}
      role={urgent ? 'alert' : 'status'}
      data-accent={accent}
      data-severity={toast.severity ?? 'info'}
      data-toast-id={toast.id}
      data-sticky={sticky ? 'true' : 'false'}
      data-peek={isPeek ? 'true' : 'false'}
      data-swipe-resisted={swipeResisted ? 'true' : 'false'}
      aria-hidden={isPeek ? 'true' : undefined}
      style={style}
      onMouseEnter={handlePause}
      onMouseLeave={handleResume}
      onFocus={handlePause}
      onBlur={handleResume}
      onPointerDown={beginSwipe}
      onPointerMove={moveSwipe}
      onPointerUp={endSwipe}
      onPointerCancel={endSwipe}
      onTouchStart={beginSwipe}
      onTouchMove={moveSwipe}
      onTouchEnd={endSwipe}
      onTouchCancel={endSwipe}
    >
      <div className="desk-toast-head">
        {isMobile ? (
          <button
            type="button"
            className="desk-toast-tap-area"
            aria-expanded={expanded}
            tabIndex={isPeek ? -1 : 0}
            onClick={handleTapToggle}
          >
            {titleContent}
            {toast.body && <span className="desk-toast-body">{toast.rawBody ? toast.body : renderMonospaceText(toast.body)}</span>}
          </button>
        ) : (
          titleContent
        )}
        <button
          type="button"
          className="desk-toast-dismiss"
          aria-label="Dismiss"
          tabIndex={isPeek ? -1 : 0}
          onClick={() => onDismiss?.(toast.id)}
        >
          ×
        </button>
      </div>

      {!isMobile && toast.body && (
        <p className="desk-toast-body">{toast.rawBody ? toast.body : renderMonospaceText(toast.body)}</p>
      )}

      {showActions && toast.hint && (
        <p className="desk-toast-hint">{toast.hint}</p>
      )}

      {showActions && (
        <div className="desk-toast-actions">
          {(toast.actions ?? []).map((act) => (
            <button
              key={`${toast.id}-${act.kind}-${act.label}`}
              type="button"
              className={`desk-toast-action-btn${act.primary ? ' primary' : ''}`}
              onClick={() => onAction?.(act, toast)}
            >
              {act.label}
            </button>
          ))}
          {toast.ticket && (
            <CopyButton text={toast.ticket} label="Copy order" className="desk-toast-copy-btn" />
          )}
        </div>
      )}
    </div>
  )
}

/**
 * First-line-of-offense notification stack:
 * - Desktop (> 640px): pinned bottom-right, 360px wide, max 3 visible.
 * - Mobile (<= 640px): native top-center overlapping stack inside safe-area-inset-top,
 *   frosted dark blur, peeking 3rd card + +{N} more pill, swipe-to-dismiss on info/warning,
 *   swipe-resistant urgent alerts, tap-to-expand quick actions.
 */
export function DeskToastStack({
  toasts = [],
  onDismiss,
  onAction,
  isMobile: isMobileProp,
  maxVisible = DEFAULT_MAX_DESKTOP,
}) {
  const isMobile = useIsMobile(isMobileProp)
  const [stackExpanded, setStackExpanded] = useState(false)

  // Defensive deduplication by id + priority sort (urgent → warning → info).
  const ordered = useMemo(() => {
    const seen = new Set()
    const deduped = []
    for (const t of toasts) {
      if (!t?.id || seen.has(t.id)) continue
      seen.add(t.id)
      deduped.push(t)
    }
    return deduped.sort((a, b) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0))
  }, [toasts])

  if (ordered.length === 0) return null

  const expandedLimit = isMobile ? DEFAULT_MAX_MOBILE_EXPANDED : maxVisible
  const showAll = stackExpanded
  const visible = showAll ? ordered : ordered.slice(0, expandedLimit)
  const peekToast = isMobile && !showAll && ordered.length > expandedLimit ? ordered[expandedLimit] : null
  const hiddenCount = showAll ? 0 : Math.max(0, ordered.length - expandedLimit)

  const urgentVisible = visible.filter((t) => t.severity === 'urgent')
  const politeVisible = visible.filter((t) => t.severity !== 'urgent')

  return (
    <div
      className="desk-toast-stack"
      data-mobile={isMobile ? 'true' : 'false'}
      data-stack-expanded={showAll ? 'true' : 'false'}
    >
      <div className="desk-toast-group" aria-live="assertive" aria-atomic="false">
        {urgentVisible.map((toast) => (
          <DeskToastCard
            key={toast.id}
            toast={toast}
            isMobile={isMobile}
            isPeek={false}
            onDismiss={onDismiss}
            onAction={onAction}
          />
        ))}
      </div>

      <div className="desk-toast-group" aria-live="polite" aria-atomic="false">
        {politeVisible.map((toast) => (
          <DeskToastCard
            key={toast.id}
            toast={toast}
            isMobile={isMobile}
            isPeek={false}
            onDismiss={onDismiss}
            onAction={onAction}
          />
        ))}
      </div>

      {peekToast && (
        <DeskToastCard
          key={`peek-${peekToast.id}`}
          toast={peekToast}
          isMobile={isMobile}
          isPeek
          onDismiss={onDismiss}
          onAction={onAction}
        />
      )}

      {hiddenCount > 0 && (
        <button
          type="button"
          className="desk-stack-more-pill"
          onClick={() => setStackExpanded(true)}
          aria-expanded={showAll}
        >
          {`+${hiddenCount} more`}
        </button>
      )}
      {showAll && ordered.length > expandedLimit && (
        <button
          type="button"
          className="desk-stack-more-pill"
          onClick={() => setStackExpanded(false)}
          aria-expanded="true"
        >
          Show less
        </button>
      )}
    </div>
  )
}
