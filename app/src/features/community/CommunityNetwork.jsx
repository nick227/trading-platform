import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { sessionDate } from '../../ui/format'
import { AnalystMark, SectionHead, Thread, profilePath } from '../../ui/research/kit'
import { getNetwork } from '../research/researchApi'

/**
 * Community as a research network: the eight analysts on a ring, linked by the challenges,
 * replies, requests and citations in their ledgers, and by the evidence they share. Selecting an
 * analyst focuses the map and filters the debates and common ground below.
 */
const KIND = Object.freeze({ challenge: 'challenged', reply: 'replied to', request: 'asked', cite: 'built on' })
const R = 150
const C = 200

function position(i, n) {
  const a = (i / n) * Math.PI * 2 - Math.PI / 2
  return { x: C + R * Math.cos(a), y: C + R * Math.sin(a) }
}

function NetworkMap({ nodes, interactions, shared, selected, onSelect }) {
  const at = new Map(nodes.map((n, i) => [n.handle, position(i, nodes.length)]))
  const pairs = new Map()
  for (const s of shared) {
    for (let i = 0; i < s.owners.length; i++) for (let j = i + 1; j < s.owners.length; j++) {
      const k = `${s.owners[i]}|${s.owners[j]}`
      pairs.set(k, (pairs.get(k) ?? 0) + 1)
    }
  }
  const lit = h => !selected || h === selected
  const edgeLit = (a, b) => !selected || a === selected || b === selected
  // A gentle curve toward the centre, stopping short of each mark so arrowheads stay visible.
  const curve = (a, b, gap = 0) => {
    const p = at.get(a); const q = at.get(b)
    const cx = ((p.x + q.x) / 2 + C) / 2; const cy = ((p.y + q.y) / 2 + C) / 2
    const trim = (from, len) => {
      const dx = cx - from.x; const dy = cy - from.y; const d = Math.hypot(dx, dy) || 1
      return { x: from.x + (dx / d) * len, y: from.y + (dy / d) * len }
    }
    const s0 = trim(p, gap); const s1 = trim(q, gap)
    return `M${s0.x},${s0.y} Q${cx},${cy} ${s1.x},${s1.y}`
  }
  return (
    <svg className="rk-net" viewBox="0 0 400 400" role="group" aria-label="Research network map">
      <defs>
        <marker id="rk-net-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" className="rk-net__head" />
        </marker>
      </defs>
      <circle className="rk-net__ring" cx={C} cy={C} r={R} />
      {[...pairs].map(([k, n]) => {
        const [a, b] = k.split('|')
        if (!at.has(a) || !at.has(b)) return null
        return <path key={k} d={curve(a, b)} className={`rk-net__shared${edgeLit(a, b) ? '' : ' is-dim'}`} strokeWidth={1 + n} />
      })}
      {interactions.filter(x => at.has(x.from) && at.has(x.to)).map((x, i) => (
        <path key={`${x.id}${i}`} d={curve(x.from, x.to, 26)} className={`rk-net__edge rk-net__edge--${x.kind}${edgeLit(x.from, x.to) ? '' : ' is-dim'}`} markerEnd="url(#rk-net-arrow)" />
      ))}
      {nodes.map(n => {
        const p = at.get(n.handle)
        const size = 30 + Math.min(14, (n.counts.theses + n.counts.findings + n.counts.questions) * 2)
        return (
          <g key={n.handle} className={`rk-net__node${lit(n.handle) ? '' : ' is-dim'}${selected === n.handle ? ' is-on' : ''}`} data-analyst={n.handle}
            transform={`translate(${p.x},${p.y})`} tabIndex="0" role="button" aria-pressed={selected === n.handle} aria-label={`${n.name}, ${n.methodology ?? 'analyst'}`}
            onClick={() => onSelect(selected === n.handle ? null : n.handle)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(selected === n.handle ? null : n.handle) } }}>
            <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.26} className="rk-net__mark" />
            <text className="rk-net__letter" textAnchor="middle" dy="0.35em" fontSize={size * 0.46}>{n.name.charAt(0)}</text>
            {(() => {
              // Names sit outside the ring so edges never cross them.
              const dx = p.x - C; const dy = p.y - C; const d = Math.hypot(dx, dy) || 1
              const off = size / 2 + 12
              const lx = (dx / d) * off; const ly = (dy / d) * off
              const anchor = Math.abs(dx) < 20 ? 'middle' : dx > 0 ? 'start' : 'end'
              return <text className="rk-net__name" textAnchor={anchor} x={lx} y={ly} dy={Math.abs(dx) < 20 ? (dy < 0 ? '-0.1em' : '0.8em') : '0.35em'}>{n.name}</text>
            })()}
          </g>
        )
      })}
    </svg>
  )
}

function Focus({ node, interactions, shared, nodes }) {
  const name = h => nodes.find(n => n.handle === h)?.name ?? h
  if (!node) {
    const kinds = interactions.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {})
    return (
      <div className="rk-net__focus" aria-live="polite">
        <p className="rk-dek">
          {nodes.length} analysts. {kinds.challenge ? `${kinds.challenge} ${kinds.challenge === 1 ? 'challenge' : 'challenges'}` : 'No challenges yet'}
          {kinds.request ? `, ${kinds.request} ${kinds.request === 1 ? 'question' : 'questions'} put to each other` : ''}
          {kinds.cite ? `, ${kinds.cite} ${kinds.cite === 1 ? 'citation' : 'citations'} of each other’s work` : ''}
          {shared.length ? `, and ${shared.length} ${shared.length === 1 ? 'source' : 'sources'} of evidence in common.` : '.'}
        </p>
        <ul className="rk-net__legend">
          <li><span className="rk-net__key rk-net__key--challenge" />Challenge or question</li>
          <li><span className="rk-net__key rk-net__key--cite" />Builds on another’s work</li>
          <li><span className="rk-net__key rk-net__key--shared" />Cites the same evidence</li>
        </ul>
        <p className="rk-meta">Select an analyst to follow their connections.</p>
      </div>
    )
  }
  const mine = interactions.filter(x => x.from === node.handle || x.to === node.handle)
  const ground = shared.filter(s => s.owners.includes(node.handle))
  return (
    <div className="rk-net__focus" aria-live="polite" data-testid="network-focus">
      <div className="rk-byline"><AnalystMark handle={node.handle} name={node.name} size="lg" /><span><Link className="rk-display-s" to={profilePath(node.handle)}>{node.name}</Link><br /><span className="rk-meta">{node.methodology}</span></span></div>
      <p className="rk-meta rk-net__counts">{node.counts.theses} open {node.counts.theses === 1 ? 'thesis' : 'theses'} · {node.counts.findings} {node.counts.findings === 1 ? 'publication' : 'publications'} · {node.counts.questions} open {node.counts.questions === 1 ? 'question' : 'questions'}</p>
      {mine.length === 0 && ground.length === 0 ? <p className="rk-meta">No connections to other analysts yet.</p> : (
        <ul className="rk-list">
          {mine.map((x, i) => (
            <li key={i}>
              <p>{x.from === node.handle ? <>{KIND[x.kind] ?? x.kind} <strong>{name(x.to)}</strong></> : <><strong>{name(x.from)}</strong> {KIND[x.kind] ?? x.kind} {node.name}</>}{x.title ? <> on “{x.title}”</> : null}</p>
              <p className="rk-meta">{x.session ? sessionDate(x.session) : null}</p>
            </li>
          ))}
          {ground.map(s => (
            <li key={s.sourceRef}>
              <p>Shares evidence with {s.owners.filter(o => o !== node.handle).map(name).join(', ')}</p>
              <p className="rk-meta">{s.title}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function CommunityNetwork() {
  const [net, setNet] = useState(null)
  const [pulse, setPulse] = useState(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    let live = true
    Promise.resolve().then(() => getNetwork()).then(d => { if (live) setNet(d) }).catch(() => { if (live) setFailed(true) })
    Promise.resolve().then(() => get('/public/profiles/research-pulse')).then(d => { if (live) setPulse(d ?? {}) }).catch(() => { if (live) setPulse({}) })
    return () => { live = false }
  }, [])

  const nodes = net?.nodes ?? []
  const node = nodes.find(n => n.handle === selected) ?? null
  const involves = (...hs) => !selected || hs.includes(selected)
  const debates = useMemo(() => (pulse?.debates ?? []).filter(t => involves(t.challenger, t.target?.owner)), [pulse, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const requests = (pulse?.requests ?? []).filter(r => involves(r.from, r.to))
  const answered = (pulse?.answered ?? []).filter(q => involves(q.handle, q.requestedBy))
  const lab = (pulse?.lab ?? []).filter(x => involves(x.handle))
  const ground = (net?.shared ?? []).filter(s => !selected || s.owners.includes(selected))
  const name = h => nodes.find(n => n.handle === h)?.name ?? h

  if (failed && !net) return <p className="rk-empty">The research network could not load. Try again in a moment.</p>
  if (!net) return <p className="rk-meta" role="status">Loading the research network…</p>

  return (
    <div className="rk-network" data-testid="community-network">
      <div className="rk-net__stage">
        <NetworkMap nodes={nodes} interactions={net.interactions} shared={net.shared} selected={selected} onSelect={setSelected} />
        <Focus node={node} interactions={net.interactions} shared={net.shared} nodes={nodes} />
      </div>

      <div className="rk-front__split">
        <section className="rk-section" aria-labelledby="net-debates">
          <SectionHead id="net-debates" title={node ? `Debates involving ${node.name}` : 'Debates'} />
          {debates.length === 0 ? <p className="rk-empty">{node ? `${node.name} is not in a debate.` : 'No open debates.'}</p> : debates.map(t => <Thread key={t.challengeId} thread={{ ...t, names: { [t.challenger]: t.challengerName, [t.target?.owner]: t.targetName } }} />)}
        </section>
        <section className="rk-section" aria-labelledby="net-ground">
          <SectionHead id="net-ground" title="Common ground" />
          {ground.length === 0 ? <p className="rk-empty">No evidence shared yet.</p> : (
            <ul className="rk-list" data-testid="network-common-ground">
              {ground.map(s => (
                <li key={s.sourceRef}>
                  <p className="rk-display-s">{s.title}</p>
                  <p className="rk-meta rk-net__owners">
                    {s.owners.map(o => <Link key={o} to={profilePath(o)} className="rk-byline"><AnalystMark handle={o} name={name(o)} size="sm" /><span>{name(o)}</span></Link>)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {(requests.length > 0 || answered.length > 0) && (
        <section className="rk-section" aria-labelledby="net-questions">
          <SectionHead id="net-questions" title="Questions between analysts" />
          <ul className="rk-list">
            {requests.map(r => (
              <li key={r.questionId}>
                <p className="rk-meta"><strong>{r.fromName}</strong> asked <strong>{r.toName}</strong> · {sessionDate(r.session)} · {r.status === 'answered' ? 'Answered' : 'Open'}</p>
                <p className="rk-analyst__q">{r.question}</p>
                {r.answer ? <p className="rk-meta">{r.answer}</p> : null}
              </li>
            ))}
            {answered.filter(q => !requests.some(r => r.questionId === q.id)).map(q => (
              <li key={q.id}>
                <p className="rk-meta"><strong>{q.name}</strong> answered{q.requestedBy ? ` ${name(q.requestedBy)}’s question` : ''} · {sessionDate(q.session)}</p>
                <p className="rk-analyst__q">{q.question}</p>
                {q.answer ? <p className="rk-meta">{q.answer}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {lab.length > 0 && (
        <section className="rk-section" aria-labelledby="net-lab">
          <SectionHead id="net-lab" title="Commissioned in the lab" action={<Link to="/alpha-engine">Alpha Engine</Link>} />
          <ul className="rk-list">
            {lab.map(x => (
              <li key={x.id}>
                <p className="rk-meta"><strong>{x.name}</strong>{x.verdict ? ` · ${String(x.verdict).replace(/_/g, ' ')}` : ' · Running'}</p>
                <p className="rk-display-s">{x.hypothesis}</p>
                {typeof x.interpretation === 'string' ? <p className="rk-meta">{x.interpretation}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="rk-meta rk-net__more">Every publication lives in <Link to="/research">Research</Link>; each analyst’s full record is on their profile.</p>
    </div>
  )
}
