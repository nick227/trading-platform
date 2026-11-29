/** research-console-read-v1 proxy helpers. */

export const CONSOLE_SECTIONS = [
  'brief',
  'summary',
  'forecasts',
  'foundation',
  'market',
  'discovery',
  'events',
  'predictions',
  'strategies',
  'consensus',
  'ml',
  'tasks',
]

const ALWAYS_STRIP = new Set(['scaler_json', 'clip_params_json'])
const ADMIN_ONLY = new Set([
  'infrastructure', 'pipeline_sentinel', 'database_path', 'profile_directory', 'notes',
  'host', 'pid', 'db_path', 'free_mb', 'db_mb', 'min_free_mb', 'controllable',
  'publisher_key_id', 'worker_id',
])

export function consoleQuery(query = {}, { admin }) {
  const next = { ...query }
  delete next.admin
  next.admin = admin ? '1' : '0'
  return next
}

export function presentConsole(value, { admin }) {
  if (Array.isArray(value)) return value.map((item) => presentConsole(item, { admin }))
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, child] of Object.entries(value)) {
    if (ALWAYS_STRIP.has(key)) continue
    if (!admin && ADMIN_ONLY.has(key)) continue
    out[key] = presentConsole(child, { admin })
  }
  return out
}
