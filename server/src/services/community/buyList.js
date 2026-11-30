/**
 * A Buy List is a proposed collection of securities.
 * Member lists, personality snapshots, and site Grab Bags are the same record.
 * A published version is immutable and is not a portfolio or a performance history.
 */
import { createHash } from 'node:crypto'
import { toMicros } from '../../domain/money.js'
import { canonicalJson } from './profileDomain.js'
import { CommunityValidationError } from './errors.js'

export const BUY_LIST_PUBLISHERS = Object.freeze(['member', 'personality', 'site'])
export const BUY_LIST_SOURCES = Object.freeze(['proposal', 'recorded_snapshot'])
export const LIST_KINDS = Object.freeze(['buy', 'sell', 'trade'])

const SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const LINE_LIMIT = 25
const MAX_LINE_MICROS = 10_000_000n * 1_000_000n
const FORBIDDEN = new Set([
  'portfolioId', 'holdings', 'fills', 'performance', 'pnl', 'equity', 'trades',
  'quantity', 'shares', 'result', 'thesis', 'prompt', 'systemPrompt'
])

function rejectForbidden(record, field) {
  for (const key of Object.keys(record || {})) {
    if (FORBIDDEN.has(key)) {
      throw new CommunityValidationError(`${field} cannot include ${key}`, { field: key })
    }
  }
}

function text(value, field, max, required) {
  const clean = String(value ?? '').trim()
  if ((required && !clean) || clean.length > max) {
    throw new CommunityValidationError(`${field} must be ${required ? '1' : '0'} to ${max} characters`, { field })
  }
  return clean
}

function snapshotDate(value, sourceKind) {
  if (sourceKind === 'proposal') {
    if (value != null && value !== '') {
      throw new CommunityValidationError('A proposal has no snapshot date', { field: 'snapshotAt' })
    }
    return null
  }
  const day = String(value ?? '').slice(0, 10)
  if (!DATE.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    throw new CommunityValidationError('snapshotAt must be YYYY-MM-DD', { field: 'snapshotAt' })
  }
  return new Date(`${day}T00:00:00.000Z`)
}

export function validateBuyList(input) {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input : null
  if (!record) throw new CommunityValidationError('Buy List must be an object', { field: 'buyList' })
  rejectForbidden(record, 'buyList')
  const publisherKind = String(record.publisherKind || 'member')
  if (!BUY_LIST_PUBLISHERS.includes(publisherKind)) {
    throw new CommunityValidationError('publisherKind is not supported', { field: 'publisherKind' })
  }
  const profileId = record.profileId ? String(record.profileId).trim() : null
  if (publisherKind === 'personality' && !profileId) {
    throw new CommunityValidationError('A personality list requires a profile', { field: 'profileId' })
  }
  if (publisherKind !== 'personality' && profileId) {
    throw new CommunityValidationError('Only a personality list can name a profile', { field: 'profileId' })
  }
  const sourceKind = String(record.sourceKind || 'proposal')
  if (!BUY_LIST_SOURCES.includes(sourceKind)) {
    throw new CommunityValidationError('sourceKind is not supported', { field: 'sourceKind' })
  }
  const listKind = String(record.listKind || 'buy')
  if (!LIST_KINDS.includes(listKind)) {
    throw new CommunityValidationError('listKind is not supported', { field: 'listKind' })
  }
  if (!Array.isArray(record.lines) || record.lines.length < 1 || record.lines.length > LINE_LIMIT) {
    throw new CommunityValidationError(`A Buy List needs 1 to ${LINE_LIMIT} securities`, { field: 'lines' })
  }
  const seen = new Set()
  const lines = record.lines.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      throw new CommunityValidationError('Each security needs a symbol and an amount', { field: `lines.${index}` })
    }
    rejectForbidden(line, `lines.${index}`)
    const symbol = String(line.symbol || '').trim().toUpperCase()
    if (!SYMBOL.test(symbol)) {
      throw new CommunityValidationError(`${symbol || 'symbol'} is not a ticker`, { field: `lines.${index}.symbol` })
    }
    if (seen.has(symbol)) {
      throw new CommunityValidationError(`${symbol} is listed more than once`, { field: `lines.${index}.symbol` })
    }
    seen.add(symbol)
    const side = line.side == null || line.side === ''
      ? (listKind === 'sell' ? 'sell' : 'buy')
      : String(line.side)
    if (side !== 'buy' && side !== 'sell') {
      throw new CommunityValidationError(`${symbol} needs a buy or sell direction`, { field: `lines.${index}.side` })
    }
    if (listKind === 'buy' && side !== 'buy') {
      throw new CommunityValidationError('A Buy List can only propose purchases', { field: `lines.${index}.side` })
    }
    if (listKind === 'sell' && side !== 'sell') {
      throw new CommunityValidationError('A Sell List can only propose sales', { field: `lines.${index}.side` })
    }
    let allocationMicros
    try {
      allocationMicros = toMicros(line.amount)
    } catch {
      throw new CommunityValidationError(`${symbol} needs a dollar amount`, { field: `lines.${index}.amount` })
    }
    if (allocationMicros <= 0n || allocationMicros > MAX_LINE_MICROS) {
      throw new CommunityValidationError(`${symbol} needs an amount above zero`, { field: `lines.${index}.amount` })
    }
    return { symbol, side, allocationMicros: allocationMicros.toString() }
  }).sort((a, b) => a.symbol.localeCompare(b.symbol) || a.side.localeCompare(b.side))
  if (listKind === 'trade' && (!lines.some(line => line.side === 'buy') || !lines.some(line => line.side === 'sell'))) {
    throw new CommunityValidationError('A Trade List needs at least one purchase and one sale', { field: 'lines' })
  }
  const total = lines.reduce((sum, line) => sum + BigInt(line.allocationMicros), 0n)
  const snapshotAt = snapshotDate(record.snapshotAt, sourceKind)
  return {
    name: text(record.name, 'name', 120, true),
    description: text(record.description, 'description', 600, false),
    publisherKind,
    profileId,
    sourceKind,
    snapshotAt,
    listKind,
    lines,
    totalValueMicros: total.toString()
  }
}

export function asDraft(row) {
  return {
    name: row.name,
    description: row.description ?? '',
    publisherKind: row.publisherKind,
    profileId: row.profileId ?? null,
    listKind: row.listKind || 'buy',
    sourceKind: row.sourceKind,
    snapshotAt: row.snapshotAt ? new Date(row.snapshotAt) : null,
    lines: row.lines,
    totalValueMicros: String(row.totalValueMicros)
  }
}

export function buyListContentHash(draft) {
  return createHash('sha256').update(canonicalJson({
    name: draft.name,
    description: draft.description,
    publisherKind: draft.publisherKind,
    profileId: draft.profileId,
    listKind: draft.listKind,
    sourceKind: draft.sourceKind,
    snapshotAt: draft.snapshotAt ? draft.snapshotAt.toISOString() : null,
    lines: draft.lines,
    totalValueMicros: draft.totalValueMicros
  })).digest('hex')
}

export function buyListVersionId(buyListId, version, contentHash) {
  return `blv_${createHash('sha256').update(`${buyListId}:${version}:${contentHash}`).digest('hex').slice(0, 28)}`
}
