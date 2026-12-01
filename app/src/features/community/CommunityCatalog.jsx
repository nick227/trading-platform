import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { strategyDisplayName } from '../../ui/strategyPresentation'
import { catalogOverview, strategyCategoryMeta } from '../strategies/strategyCatalogCopy'
import { mainEvidenceWindow } from '../strategies/StrategyCard'
import { pctText, loadPublicStrategies } from '../strategies/strategiesApi'
import { moneyWhole } from '../../ui/format'
import { followPublicProfile, unfollowPublicProfile, unsyncPersonality } from './communityApi'
import SyncPersonality from './SyncPersonality'
import { listPath, profilePath } from './paths'

const FROM_COMMUNITY = { from: { href: '/profiles', label: 'Community' } }

const PERSONAL_BOT = {
  id: 'personal-ai',
  kind: 'bot',
  kindLabel: 'Bot',
  name: 'Personal AI Stock Trader',
  overview: 'Researches stocks from the sectors, risk, and approval settings you choose.',
  returnPct: null,
  detailHref: '/ai-stock-trader#personal-ai-trader',
  addHref: '/ai-stock-trader#personal-ai-trader',
  addLabel: 'Add bot',
  action: 'Add bot'
}

function useCommunityCatalog() {
  const [state, setState] = useState({ status: 'loading', rows: [] })
  useEffect(() => {
    let active = true
    loadPublicStrategies()
      .then(rows => {
        if (!active) return
        const listed = (Array.isArray(rows) ? rows : []).filter(row => row?.templateId && row.templateId !== 'tmpl_ai_stock_trader')
        setState({ status: 'done', rows: listed })
      })
      .catch(() => { if (active) setState({ status: 'error', rows: [] }) })
    return () => { active = false }
  }, [])
  return state
}

function catalogReturn(row) {
  const window = mainEvidenceWindow(row)
  const summary = row.windows?.[window]
  const value = Number(summary?.medianReturnPct)
  return summary?.status === 'ok' && Number.isFinite(value) ? value : null
}

function UnsyncButton({ handle, onUnsync }) {
  const [busy, setBusy] = useState(false)
  const unsync = async () => {
    setBusy(true)
    try {
      await unsyncPersonality(handle)
      onUnsync(handle)
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy} onClick={unsync}>{busy ? 'Saving…' : 'Unsync'}</button>
}

function FollowButton({ handle, following, onChange }) {
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    setBusy(true)
    try {
      if (following) await unfollowPublicProfile(handle)
      else await followPublicProfile(handle)
      onChange(!following)
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy} onClick={toggle}>{busy ? 'Saving…' : following ? 'Following' : 'Follow'}</button>
}

function Row({ item, user, onFollow, onUnsync }) {
  return (
    <tr className="tl-catalog-row" data-testid="community-catalog-row" data-kind={item.kind}>
      <td>{item.kindLabel}</td>
      <td>
        <Link className="tl-catalog__name" to={item.detailHref}>{item.name}</Link>
        <span className="tl-catalog__meta">{item.overview}</span>
      </td>
      <td className="tl-catalog__return">{item.returnPct == null ? '—' : pctText(item.returnPct)}</td>
      <td>
        {item.addHref && <Link to={item.addHref} state={FROM_COMMUNITY} className="tl-btn tl-btn--primary tl-btn--sm">{item.addLabel}</Link>}
        {!item.addHref && item.profile?.synced && user && <UnsyncButton handle={item.profile.handle} onUnsync={onUnsync} />}
        {!item.addHref && item.profile?.broadcasting && !item.profile.synced && user && <SyncPersonality handle={item.profile.handle} synced={false} />}
        {!item.addHref && item.profile && !item.profile.broadcasting && !item.profile.synced && user && <FollowButton handle={item.profile.handle} following={item.following} onChange={onFollow} />}
      </td>
    </tr>
  )
}

function textSort(key) {
  return (a, b) => {
    const left = a[key]
    const right = b[key]
    if (!left && !right) return a.name.localeCompare(b.name)
    if (!left) return 1
    if (!right) return -1
    return left.localeCompare(right) || a.name.localeCompare(b.name)
  }
}

function bySort(sort) {
  if (sort === 'name') return textSort('name')
  if (sort === 'type') return textSort('kindLabel')
  if (sort === 'action') return textSort('action')
  return (a, b) => {
    const ar = a.returnPct
    const br = b.returnPct
    if (ar == null && br == null) return a.name.localeCompare(b.name)
    if (ar == null) return 1
    if (br == null) return -1
    return br - ar || a.name.localeCompare(b.name)
  }
}

export default function CommunityCatalog({
  kind = 'all',
  query = '',
  symbol = null,
  profiles = [],
  lists = [],
  user = null,
  followedIds = [],
  syncedHandles = [],
  sort = 'return',
  onSort,
  onFollow,
  onUnsync
}) {
  const state = useCommunityCatalog()
  const needle = query.trim().toLowerCase()
  const followed = useMemo(() => new Set(followedIds), [followedIds])
  const synced = useMemo(() => new Set(syncedHandles), [syncedHandles])
  const rows = useMemo(() => {
    const catalog = (kind === 'person' || kind === 'list' || kind === 'following') ? [] : state.rows.flatMap(row => {
      const itemKind = strategyCategoryMeta(row).isAiOrResearch ? 'bot' : 'rule'
      if (kind !== 'all' && itemKind !== kind) return []
      const symbolQuery = symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''
      const ticker = symbol ? `&ticker=${encodeURIComponent(symbol)}` : ''
      const returnPct = catalogReturn(row)
      const name = strategyDisplayName(row)
      const overview = catalogOverview(row).replace(/^This strategy/i, itemKind === 'bot' ? 'This bot' : 'This rule')
      if (needle && !`${name} ${overview}`.toLowerCase().includes(needle)) return []
      return [{
        id: row.templateId,
        kind: itemKind,
        kindLabel: itemKind === 'bot' ? 'Bot' : 'Rule',
        name,
        overview,
        returnPct,
        detailHref: `/strategies/${encodeURIComponent(row.templateId)}${symbolQuery}`,
        addHref: itemKind === 'rule' && row.workshopAvailable !== false ? `/bots/new?template=${encodeURIComponent(row.templateId)}${ticker}` : (itemKind === 'bot' && row.workshopAvailable ? `/bots/new?template=${encodeURIComponent(row.templateId)}` : null),
        addLabel: itemKind === 'bot' ? 'Add bot' : 'Add rule',
        action: itemKind === 'rule' && row.workshopAvailable !== false ? 'Add rule' : (itemKind === 'bot' && row.workshopAvailable ? 'Add bot' : '')
      }]
    })
    const personal = (kind === 'all' || kind === 'bot') && (!needle || 'personal ai stock trader'.includes(needle)) ? [PERSONAL_BOT] : []
    const people = (kind === 'all' || kind === 'bot' || kind === 'person' || kind === 'following') ? profiles.flatMap(profile => {
      const audience = profile.profileKind === 'member' ? 'person' : 'bot'
      if (kind === 'bot' && audience !== 'bot') return []
      if (kind === 'person' && audience !== 'person') return []
      const name = profile.displayName
      const overview = profile.headline || `@${profile.handle}`
      if (needle && !`${name} ${overview} ${profile.handle}`.toLowerCase().includes(needle)) return []
      const returnPct = Number.isFinite(Number(profile.returnPct)) ? Number(profile.returnPct) : null
      return [{
        id: profile.id,
        kind: audience,
        kindLabel: audience === 'bot' ? 'Bot' : 'Person',
        name,
        overview,
        returnPct,
        detailHref: profilePath(profile.handle),
        action: (profile.synced || synced.has(profile.handle)) ? 'Unsync' : (user && profile.broadcasting ? 'Sync' : (user ? 'Follow' : '')),
        profile: { ...profile, synced: synced.has(profile.handle) || profile.synced === true },
        following: followed.has(profile.id)
      }]
    }) : []
    const listRows = (kind === 'all' || kind === 'list') ? lists.flatMap(list => {
      const name = list.name
      const overview = `${list.listLabel || 'List'} · ${list.author || 'Member'} · ${moneyWhole(list.total)}`
      if (needle && !`${name} ${overview} ${list.description || ''}`.toLowerCase().includes(needle)) return []
      return [{
        id: list.id,
        kind: 'list',
        kindLabel: 'List',
        name,
        overview,
        returnPct: null,
        action: '',
        detailHref: listPath(list)
      }]
    }) : []
    return [...catalog, ...personal, ...people, ...listRows].sort(bySort(sort))
  }, [followed, kind, lists, needle, profiles, sort, state.rows, symbol, synced, user])

  if ((kind === 'all' || kind === 'rule' || kind === 'bot') && state.status === 'loading') return <p role="status">Loading Community…</p>
  if (state.status === 'error' && !profiles.length && !lists.length) return <p role="alert">Community could not be loaded.</p>
  if (!rows.length) return <p className="tl-muted">Nothing in this filter.</p>
  return (
    <div className="tl-catalog-scroll">
      <table className="tl-catalog" data-testid="community-catalog">
        <colgroup>
          <col className="tl-catalog__type" />
          <col />
          <col className="tl-catalog__return" />
          <col className="tl-catalog__action" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" aria-sort={sort === 'type' ? 'ascending' : 'none'}>
              <button type="button" className="tl-catalog__sort" aria-pressed={sort === 'type'} onClick={() => onSort?.('type')}>
                Type
                {sort === 'type' && <span className="tl-catalog__caret" data-order="asc" aria-hidden="true" />}
              </button>
            </th>
            <th scope="col" aria-sort={sort === 'name' ? 'ascending' : 'none'}>
              <button type="button" className="tl-catalog__sort" aria-pressed={sort === 'name'} onClick={() => onSort?.('name')}>
                Name
                {sort === 'name' && <span className="tl-catalog__caret" data-order="asc" aria-hidden="true" />}
              </button>
            </th>
            <th scope="col" className="tl-catalog__return" aria-sort={sort === 'return' ? 'descending' : 'none'}>
              <button type="button" className="tl-catalog__sort" aria-pressed={sort === 'return'} onClick={() => onSort?.('return')}>
                Return
                {sort === 'return' && <span className="tl-catalog__caret" data-order="desc" aria-hidden="true" />}
              </button>
            </th>
            <th scope="col" aria-sort={sort === 'action' ? 'ascending' : 'none'}>
              <button type="button" className="tl-catalog__sort" aria-pressed={sort === 'action'} onClick={() => onSort?.('action')}>
                Action
                {sort === 'action' && <span className="tl-catalog__caret" data-order="asc" aria-hidden="true" />}
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(item => <Row key={item.id} item={item} user={user} onFollow={next => onFollow?.(item.profile?.id, next)} onUnsync={onUnsync} />)}
        </tbody>
      </table>
    </div>
  )
}
