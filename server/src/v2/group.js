// One pass instead of a filter/find per parent: index child rows by a key, keeping their order.

/** Map of key → rows with that key, in input order. */
export function groupBy(rows, key) {
  const out = new Map()
  for (const r of rows) {
    const k = r[key]
    const list = out.get(k)
    if (list) list.push(r)
    else out.set(k, [r])
  }
  return out
}

/** Map of key → the first row with that key. */
export function indexBy(rows, key) {
  const out = new Map()
  for (const r of rows) if (!out.has(r[key])) out.set(r[key], r)
  return out
}
