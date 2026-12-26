// Runs writes that share a key one after another inside this process.
//
// Why: the desk's writes read, decide, then write (how many shares are held, whether a suggestion is already
// scheduled). Two identical requests in flight at once (a double click, a retried request) would both read the
// same state and both write. Serializing per trade or per suggestion makes the second request see the first one's
// result, so it becomes a no-op or a clear refusal.
//
// Scope: one API process. Production runs a single API instance. If the API is ever scaled out, replace this with a
// database row lock (SELECT … FOR UPDATE in an interactive transaction) keyed the same way.
const tails = new Map()

export function serially(key, fn) {
  const prev = tails.get(key) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  const tail = run.then(() => {}, () => {})
  tails.set(key, tail)
  tail.then(() => { if (tails.get(key) === tail) tails.delete(key) })
  return run
}

/** Wraps an async service function `(prisma, args) => …` so calls with the same key run one at a time. */
export const serializedBy = (keyOf, fn) => (prisma, args) => serially(keyOf(args), () => fn(prisma, args))

export const pendingKeys = () => tails.size // tests
