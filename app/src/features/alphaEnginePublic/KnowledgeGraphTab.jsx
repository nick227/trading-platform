import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { useWidth } from './TrackRecordCharts'
import { cleanScientificCopy, loadGraph, statusLabel } from './data'

const NODE_COLS = {
  dataset: 0,
  hypothesis: 1,
  experiment: 2,
  finding: 3,
  discovery: 3,
  open_question: 4,
}
const COL_LABELS = ['Data', 'Questions', 'Tests', 'Results', 'Follow-ups']

const NODE_TYPE_FILTERS = [
  ['all', 'All topics'],
  ['finding', 'Results'],
  ['discovery', 'Discoveries'],
  ['hypothesis', 'Hypotheses'],
  ['experiment', 'Tests'],
  ['open_question', 'Open questions'],
  ['dataset', 'Datasets'],
]

const EDGE_PLAIN = {
  uses_dataset: 'Uses data',
  contradicts: 'Disagrees with',
  supports: 'Supports',
  extends: 'Builds on',
  motivates: 'Motivates',
  tested_by: 'Tested by',
  synthesizes: 'Synthesizes',
  follows_up: 'Follows up',
  inconclusive_on: 'Inconclusive on',
}

function dossierPathFor(node) {
  const id = String(node?.id || '')
  if (id.startsWith('synthesis:')) {
    return `/alpha-engine/syntheses/${encodeURIComponent(id.slice('synthesis:'.length))}`
  }
  return `/alpha-engine/records/${encodeURIComponent(id)}`
}

/**
 * Interactive Scientific Knowledge Graph — Boldly Simple, Mobile First.
 * Focuses on one study or question and lists every connected study cleanly, with a spacious SVG map on wider screens.
 */
export default function KnowledgeGraphTab() {
  const res = useSection(() => loadGraph({}), [])
  const [box, W] = useWidth(760)
  const [nodeType, setNodeType] = useState('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('open_question:pit_horizon_63s_sample')

  const data = res.data
  const allNodes = data?.nodes ?? []
  const allEdges = data?.edges ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const nodesMatchingFilter = allNodes.filter((n) => {
      if (nodeType !== 'all' && n.node_type !== nodeType) return false
      if (q && !(`${n.id} ${n.label} ${n.family} ${n.status}`.toLowerCase().includes(q))) return false
      return true
    })
    const visibleIds = new Set(nodesMatchingFilter.map((n) => n.id))
    const activeEdges = allEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
    return { nodes: nodesMatchingFilter, edges: activeEdges }
  }, [allNodes, allEdges, nodeType, query])

  const selected = useMemo(
    () => allNodes.find((n) => n.id === selectedId) || filtered.nodes[0] || allNodes[0] || null,
    [allNodes, filtered.nodes, selectedId],
  )

  const neighborhood = useMemo(() => {
    if (!selected) return { ids: new Set(), incoming: [], outgoing: [] }
    const byId = new Map(allNodes.map((n) => [n.id, n]))
    const ids = new Set([selected.id])
    const incoming = []
    const outgoing = []
    for (const e of allEdges) {
      if (e.target === selected.id) {
        ids.add(e.source)
        incoming.push({ ...e, node: byId.get(e.source) })
      } else if (e.source === selected.id) {
        ids.add(e.target)
        outgoing.push({ ...e, node: byId.get(e.target) })
      }
    }
    return { ids, incoming, outgoing }
  }, [selected, allNodes, allEdges])

  const layout = useMemo(() => {
    const byCol = [[], [], [], [], []]
    for (const n of filtered.nodes) {
      byCol[NODE_COLS[n.node_type] ?? 3].push(n)
    }
    const capped = byCol.map((colNodes) => {
      const priority = colNodes.filter((n) => neighborhood.ids.has(n.id))
      const rest = colNodes.filter((n) => !neighborhood.ids.has(n.id))
      return [...priority, ...rest].slice(0, 8)
    })
    const canvasW = Math.max(660, W)
    const maxRows = Math.max(4, ...capped.map((c) => c.length))
    const canvasH = Math.max(300, maxRows * 42 + 60)
    const padX = 82
    const colW = (canvasW - padX * 2) / 4
    const pos = new Map()
    capped.forEach((colNodes, cIdx) => {
      const cx = padX + cIdx * colW
      const stepY = (canvasH - 60) / Math.max(1, colNodes.length)
      colNodes.forEach((n, rIdx) => {
        pos.set(n.id, { x: cx, y: 46 + stepY * (rIdx + 0.5), node: n })
      })
    })
    const drawnEdges = filtered.edges.filter((e) => pos.has(e.source) && pos.has(e.target))
    return { canvasW, canvasH, colW, padX, pos, drawnEdges }
  }, [filtered, neighborhood, W])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !data) {
    return (
      <section className="aep-ed-empty" id="graph-offline">
        <h2 className="rk-display-m">Knowledge graph unavailable</h2>
        <p className="rk-prose">No connections are displayed when the research server cannot be reached.</p>
      </section>
    )
  }

  const s = data.summary ?? {}

  return (
    <div className="aep-ed" data-testid="alpha-engine-graph">
      <nav className="aep-breadcrumb" aria-label="Knowledge graph breadcrumb">
        <Link to="/alpha-engine">← Research</Link>
        <span>·</span>
        <Link to="/alpha-engine/library">Library</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">Knowledge Graph</p>
        <h2 className="rk-display-l">
          How {s.total_nodes ?? allNodes.length} studies, datasets, and questions connect.
        </h2>
        <p className="rk-dek">
          Select any topic below to inspect what supports it, what contradicts it, and which follow-up questions it motivated.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="graph-explorer-head">
        <SectionHead
          id="graph-explorer-head"
          title="Explore connections"
          action={<Link to="/alpha-engine/library">Search Library →</Link>}
        />
        <div className="aep-ed-controls">
          <input
            type="search"
            aria-label="Search knowledge graph"
            className="aep-ed-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter topics (e.g. VIX, reversal, fundamentals)..."
          />
          <select
            aria-label="Filter graph topic type"
            className="aep-ed-select"
            value={nodeType}
            onChange={(e) => setNodeType(e.target.value)}
          >
            {NODE_TYPE_FILTERS.map(([val, lbl]) => (
              <option key={val} value={val}>{lbl}</option>
            ))}
          </select>
        </div>

        {selected ? (
          <div className="aep-graph-focus" aria-label="Focused topic">
            <p className="rk-kicker">
              {String(selected.node_type || '').replace(/_/g, ' ')} · {statusLabel(selected.status)}
            </p>
            <h3 className="rk-display-m">{tidyNumbers(cleanScientificCopy(selected.label || selected.id))}</h3>
            <p className="aep-ed-actions">
              <Link className="rk-link" to={dossierPathFor(selected)}>Open full study →</Link>
            </p>

            {(neighborhood.incoming.length || neighborhood.outgoing.length) ? (
              <ul className="aep-ed-list">
                {neighborhood.incoming.slice(0, 8).map((e, i) => (
                  <li key={`in-${i}`} className="aep-ed-row">
                    <div className="aep-ed-row__main">
                      <button type="button" className="aep-link-btn" onClick={() => setSelectedId(e.source)}>
                        {EDGE_PLAIN[e.edge_type] ?? e.edge_type} ← {tidyNumbers(cleanScientificCopy(e.node?.label || e.source))}
                      </button>
                    </div>
                    <span className="aep-ed-status">Incoming</span>
                  </li>
                ))}
                {neighborhood.outgoing.slice(0, 8).map((e, i) => (
                  <li key={`out-${i}`} className="aep-ed-row">
                    <div className="aep-ed-row__main">
                      <button type="button" className="aep-link-btn" onClick={() => setSelectedId(e.target)}>
                        → {EDGE_PLAIN[e.edge_type] ?? e.edge_type}: {tidyNumbers(cleanScientificCopy(e.node?.label || e.target))}
                      </button>
                    </div>
                    <span className="aep-ed-status">Outgoing</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rk-meta">No direct connections indexed for this topic yet.</p>
            )}
          </div>
        ) : null}

        <div className="aep-graph-svg-wrap aep-graph-desktop" ref={box}>
          <svg
            viewBox={`0 0 ${layout.canvasW} ${layout.canvasH}`}
            width={layout.canvasW}
            height={layout.canvasH}
            role="img"
            aria-label="Scientific knowledge graph neighborhood diagram"
          >
            {COL_LABELS.map((lbl, idx) => (
              <text key={lbl} x={layout.padX + idx * layout.colW} y={20} className="aep-graph-colhead" textAnchor="middle">
                {lbl}
              </text>
            ))}
            {layout.drawnEdges.map((e, i) => {
              const a = layout.pos.get(e.source)
              const b = layout.pos.get(e.target)
              const mx = (a.x + b.x) / 2
              const isRelated = selected && (e.source === selected.id || e.target === selected.id)
              return (
                <path
                  key={`${e.source}-${e.target}-${e.edge_type}-${i}`}
                  d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`}
                  className={`aep-graph-edge aep-graph-edge--${e.edge_type}${isRelated ? ' is-highlighted' : selected ? ' is-dimmed' : ''}`}
                />
              )
            })}
            {[...layout.pos.values()].map(({ x, y, node }) => {
              const isSel = selected?.id === node.id
              const isNeighbor = neighborhood.ids.has(node.id)
              const dimmed = selected && !isNeighbor
              const shortLbl = cleanScientificCopy(node.label || node.id).slice(0, 24)
              return (
                <g
                  key={node.id}
                  className={`aep-graph-node aep-graph-node--${node.status}${isSel ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`}
                  transform={`translate(${x}, ${y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.node_type}: ${cleanScientificCopy(node.label || node.id)}`}
                  onClick={() => setSelectedId(node.id)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault()
                      setSelectedId(node.id)
                    }
                  }}
                >
                  <rect x={-70} y={-14} width={140} height={28} rx={6} />
                  <text x={0} y={4} textAnchor="middle">{shortLbl}</text>
                </g>
              )
            })}
          </svg>
        </div>
      </section>

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Graph inventory &amp; verification ({filtered.nodes.length} topics)</summary>
          <p className="rk-meta">
            Total nodes: {s.total_nodes ?? allNodes.length} · Total verified edges: {s.total_edges ?? allEdges.length} ·{' '}
            Contract: <code>{data.contract}</code>
          </p>
        </details>
      </footer>
    </div>
  )
}
