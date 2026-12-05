import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { useWidth } from './TrackRecordCharts'
import { cleanScientificCopy, loadGraph } from './data'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const NODE_COLS = {
  dataset: 0,
  hypothesis: 1,
  experiment: 2,
  finding: 3,
  discovery: 3,
  open_question: 4,
}
const COL_LABELS = ['Datasets', 'Hypotheses', 'Experiments', 'Findings & Discoveries', 'Open Questions']

const NODE_TYPE_FILTERS = [
  ['all', 'All nodes'],
  ['dataset', 'Datasets'],
  ['hypothesis', 'Hypotheses'],
  ['experiment', 'Experiments'],
  ['finding', 'Findings'],
  ['discovery', 'Discoveries'],
  ['open_question', 'Open questions'],
]

const EDGE_TYPE_FILTERS = [
  ['all', 'All links'],
  ['uses_dataset', 'uses_dataset'],
  ['contradicts', 'contradicts'],
  ['supports', 'supports'],
  ['extends', 'extends'],
  ['motivates', 'motivates'],
  ['tested_by', 'tested_by'],
]

const STATUS_TONE = {
  supported: 'pos',
  active: 'accent',
  open: 'warn',
  inconclusive: 'warn',
  informative: 'accent',
  not_supported: 'muted',
  unsupported: 'muted',
  closed: 'muted',
}

/**
 * Interactive Scientific Knowledge Graph (Req #4):
 * Layered lineage Explorer with neighborhood highlighting, node/edge filters, and record dossier traversal.
 */
export default function KnowledgeGraphTab() {
  const res = useSection(() => loadGraph({}), [])
  const [box, W] = useWidth(760)
  const [nodeType, setNodeType] = useState('all')
  const [edgeType, setEdgeType] = useState('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('open_question:pit_horizon_63s_sample')
  const [scale, setScale] = useState(1)

  const data = res.data
  const allNodes = data?.nodes ?? []
  const allEdges = data?.edges ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const visibleEdges = allEdges.filter((e) => edgeType === 'all' || e.edge_type === edgeType)
    const nodesMatchingFilter = allNodes.filter((n) => {
      if (nodeType !== 'all' && n.node_type !== nodeType) return false
      if (q && !(`${n.id} ${n.label} ${n.family} ${n.status}`.toLowerCase().includes(q))) return false
      return true
    })
    const visibleIds = new Set(nodesMatchingFilter.map((n) => n.id))
    const activeEdges = visibleEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
    return { nodes: nodesMatchingFilter, edges: activeEdges }
  }, [allNodes, allEdges, nodeType, edgeType, query])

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

  // Lay out up to 10 representative nodes per column (always including selected & its neighbors)
  const layout = useMemo(() => {
    const byCol = [[], [], [], [], []]
    for (const n of filtered.nodes) {
      const col = NODE_COLS[n.node_type] ?? 3
      byCol[col].push(n)
    }
    const capped = byCol.map((colNodes) => {
      const priority = colNodes.filter((n) => neighborhood.ids.has(n.id))
      const rest = colNodes.filter((n) => !neighborhood.ids.has(n.id))
      return [...priority, ...rest].slice(0, 10)
    })
    const canvasW = Math.max(680, Math.round(W * scale))
    const maxRows = Math.max(4, ...capped.map((c) => c.length))
    const canvasH = Math.max(340, maxRows * 46 + 64)
    const padX = 88
    const colW = (canvasW - padX * 2) / 4
    const pos = new Map()
    capped.forEach((colNodes, cIdx) => {
      const cx = padX + cIdx * colW
      const stepY = (canvasH - 64) / Math.max(1, colNodes.length)
      colNodes.forEach((n, rIdx) => {
        pos.set(n.id, { x: cx, y: 48 + stepY * (rIdx + 0.5), node: n })
      })
    })
    const drawnEdges = filtered.edges.filter((e) => pos.has(e.source) && pos.has(e.target))
    return { canvasW, canvasH, colW, padX, pos, drawnEdges }
  }, [filtered, neighborhood, W, scale])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !data) {
    return (
      <Section id="graph-offline" title="Knowledge graph unavailable" lede="Scientific lineage data is temporarily unreachable.">
        {() => <p className="tl-muted">No placeholder graph is displayed when Alpha Engine is offline.</p>}
      </Section>
    )
  }

  const s = data.summary ?? {}
  return (
    <div data-testid="alpha-engine-graph">
      <TabIntro
        question="How do Alpha Engine datasets, tests, and questions connect?"
        value={`${s.total_nodes ?? allNodes.length} nodes`}
        answer={`${s.total_edges ?? allEdges.length} verified lineage links with strict referential integrity and zero holdout edges.`}
      >
        <span>Click any node to isolate its neighborhood and follow incoming or outgoing evidence links.</span>
      </TabIntro>

      <Stats
        cols={4}
        items={[
          ['Datasets', String(s.by_node_type?.dataset ?? 0), 'stock, macro, SEC, ALFRED, forward'],
          ['Hypotheses & Discoveries', String((s.by_node_type?.hypothesis ?? 0) + (s.by_node_type?.discovery ?? 0)), 'pre-registered & Holm scan'],
          ['Experiments & Findings', String((s.by_node_type?.experiment ?? 0) + (s.by_node_type?.finding ?? 0)), 'includes negative & closed paths'],
          ['Open Questions', String(s.by_node_type?.open_question ?? 0), 'next investigations motivated'],
        ]}
      />

      <Section
        id="knowledge-graph-canvas"
        title="Interactive Scientific Knowledge Graph"
        lede="Select any node to highlight direct lineage or filter by node and relationship type."
      >
        {() => (
          <>
            <div className="aep-lib-toolbar">
              <label className="aep-lib-search">
                <span className="tl-small tl-muted">Search graph nodes</span>
                <input
                  type="search"
                  aria-label="Search knowledge graph"
                  className="aep-lib-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by ID, family, hypothesis, VIX..."
                />
              </label>
              <div className="aep-filter-row" role="group" aria-label="Zoom graph">
                <button type="button" className="aep-filter-pill" onClick={() => setScale((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}>Zoom −</button>
                <button type="button" className="aep-filter-pill" onClick={() => setScale(1)}>Reset zoom</button>
                <button type="button" className="aep-filter-pill" onClick={() => setScale((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}>Zoom +</button>
              </div>
            </div>

            <div className="aep-filters">
              <div className="aep-filter-row" role="group" aria-label="Filter graph nodes">
                {NODE_TYPE_FILTERS.map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`aep-filter-pill${nodeType === val ? ' is-active' : ''}`}
                    onClick={() => setNodeType(val)}
                  >
                    {lbl} ({val === 'all' ? (s.total_nodes ?? allNodes.length) : (s.by_node_type?.[val] ?? 0)})
                  </button>
                ))}
              </div>
              <div className="aep-filter-row" role="group" aria-label="Filter graph edges">
                {EDGE_TYPE_FILTERS.map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`aep-filter-pill${edgeType === val ? ' is-active' : ''}`}
                    onClick={() => setEdgeType(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="aep-graph-shell">
              <div className="aep-graph-svg-wrap" ref={box}>
                <svg
                  viewBox={`0 0 ${layout.canvasW} ${layout.canvasH}`}
                  width={layout.canvasW}
                  height={layout.canvasH}
                  role="img"
                  aria-label="Interactive scientific knowledge graph"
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
                    const shortLbl = cleanScientificCopy(node.label || node.id).slice(0, 26)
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
                        <rect x={-72} y={-15} width={144} height={30} rx={8} />
                        <text x={0} y={4} textAnchor="middle">{shortLbl}</text>
                      </g>
                    )
                  })}
                </svg>
              </div>

              {selected ? (
                <aside className="aep-graph-inspector" aria-label="Selected node inspector">
                  <div className="aep-lib-item__chips">
                    <Chip tone={STATUS_TONE[selected.status] || 'muted'}>{selected.status}</Chip>
                    <span className="aep-meta-tag">{selected.node_type}</span>
                    {selected.family ? <code className="aep-meta-code">{selected.family}</code> : null}
                  </div>
                  <h3 className="aep-graph-inspector__title">{cleanScientificCopy(selected.label || selected.id)}</h3>
                  <p className="tl-small tl-muted"><code>{selected.id}</code></p>
                  <p className="tl-small">
                    <Link className="aep-link-more" to={`/alpha-engine/records/${encodeURIComponent(selected.id)}`}>
                      Open full dossier →
                    </Link>
                  </p>

                  {neighborhood.incoming.length ? (
                    <div className="aep-graph-rel-group">
                      <h4 className="aep-h4">Incoming links ({neighborhood.incoming.length})</h4>
                      <ul className="aep-compact-list">
                        {neighborhood.incoming.slice(0, 6).map((e, i) => (
                          <li key={`in-${i}`}>
                            <button type="button" className="aep-link-btn" onClick={() => setSelectedId(e.source)}>
                              <code>{e.edge_type}</code> ← {cleanScientificCopy(e.node?.label || e.source)}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {neighborhood.outgoing.length ? (
                    <div className="aep-graph-rel-group">
                      <h4 className="aep-h4">Outgoing links ({neighborhood.outgoing.length})</h4>
                      <ul className="aep-compact-list">
                        {neighborhood.outgoing.slice(0, 6).map((e, i) => (
                          <li key={`out-${i}`}>
                            <button type="button" className="aep-link-btn" onClick={() => setSelectedId(e.target)}>
                              <code>→ {e.edge_type}</code> {cleanScientificCopy(e.node?.label || e.target)}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </aside>
              ) : null}
            </div>

            <details className="aep-table-toggle">
              <summary>Show as table ({filtered.nodes.length} filtered nodes)</summary>
              <div className="aep-scroll">
                <table className="tl-table">
                  <thead><tr><th>ID</th><th>Type</th><th>Family</th><th>Description</th><th>Status</th><th className="r">Dossier</th></tr></thead>
                  <tbody>
                    {filtered.nodes.slice(0, 60).map((n) => (
                      <tr key={n.id}>
                        <td><code>{n.id}</code></td>
                        <td>{n.node_type}</td>
                        <td>{n.family}</td>
                        <td>{cleanScientificCopy(n.label)}</td>
                        <td><Chip tone={STATUS_TONE[n.status] || 'muted'}>{n.status}</Chip></td>
                        <td className="r"><Link to={`/alpha-engine/records/${encodeURIComponent(n.id)}`}>Open →</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Contract: <code>{data.contract}</code> · Graph SHA-256: <code>{data.graph_sha256}</code></p>
      </Details>
    </div>
  )
}
