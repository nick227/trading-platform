// Candle helpers for the Live chart. Pure.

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
