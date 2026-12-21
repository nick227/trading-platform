// The "expected path": an illustrative shape of what a setup looks for, drawn forward from the latest
// real price into the idea's window. It is a picture of the rule, not a forecast — the caption says so.
//
// Each shape is a list of [fraction of the remaining window, price in R from the buy price], R = buy − get out.
// `cross` marks the point where price goes through the buy price; the "if it fails" branch starts there.
const SHAPES = Object.freeze({
  // Morning Breakout: holds just under the buy price, pushes through, retests, then runs.
  orb: { points: [[0.15, -0.35], [0.28, -0.15], [0.38, 0.1], [0.48, -0.03], [0.75, 1.2]], cross: 2 },
  // Back Above Yesterday's High: dips under yesterday's high, reclaims it, then runs.
  pd_reclaim: { points: [[0.15, -0.6], [0.3, -0.3], [0.42, 0.15], [0.55, 0.05], [0.8, 1.3]], cross: 2 },
  // Back Above Today's Avg Price: drifts under the average, crosses back above, then runs.
  vwap_reclaim: { points: [[0.2, -0.5], [0.35, -0.4], [0.5, 0.1], [0.62, 0.0], [0.85, 1.4]], cross: 2 },
})
const DEFAULT_SHAPE = SHAPES.orb

/**
 * @returns {{ main: {t:number,p:number}[], fail: {t:number,p:number}[] } | null}  t in ms, p in dollars
 */
export function expectedPath({ setupId, entry, stop, goal, windowStartAt, windowEndAt, startAt, startPrice }) {
  const e = Number(entry); const s = Number(stop); const g = Number(goal)
  if (!(e > s) || !(g > e)) return null
  const R = e - s
  const winStart = Date.parse(windowStartAt)
  const winEnd = Date.parse(windowEndAt)
  const t0 = Math.max(Number.isFinite(startAt) ? startAt : winStart, winStart)
  if (!(winEnd > t0 + 60_000)) return null
  const span = winEnd - t0
  const at = (f) => Math.round(t0 + f * span)
  const shape = SHAPES[setupId] ?? DEFAULT_SHAPE
  const p0 = Number.isFinite(startPrice) ? startPrice : e - 0.5 * R
  const main = [{ t: t0, p: p0 }, ...shape.points.map(([f, r]) => ({ t: at(f), p: e + r * R })), { t: at(0.95), p: g }]
  const crossAt = main[shape.cross + 1]
  const fail = [crossAt, { t: crossAt.t + 0.1 * span, p: e - 0.2 * R }, { t: Math.min(crossAt.t + 0.25 * span, winEnd), p: s }]
  return { main, fail }
}

/** Smooth SVG path through points (Catmull-Rom → cubic Bézier). */
export function smoothPath(pts) {
  if (pts.length < 2) return ''
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] ?? pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d
}

/** Group 1-minute bars into n-minute candles. */
export function aggregate(bars, minutes) {
  if (minutes <= 1) return bars
  const out = []
  for (const b of bars) {
    const t = Date.parse(b.t)
    const bucket = t - (t % (minutes * 60_000))
    const last = out.at(-1)
    if (last && last.bucket === bucket) {
      last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; last.v += b.v
    } else out.push({ bucket, t: new Date(bucket).toISOString(), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })
  }
  return out.map(({ bucket, ...rest }) => rest)
}
