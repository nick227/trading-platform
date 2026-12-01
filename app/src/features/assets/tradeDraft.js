export function tradeDraft({ symbol, name, price, side, quantity, when = null }) {
  const qty = Number(quantity)
  const px = Number(price)
  return {
    id: Date.now(),
    type: side,
    asset: symbol,
    assetName: name || symbol,
    quantity: qty,
    amount: qty * px,
    price: px,
    fillType: 'MARKET',
    timestamp: new Date().toISOString(),
    scheduledFor: when,
    scheduledForLocal: when
  }
}

export function readyToReview({ quantity, price, when }) {
  const qty = Number(quantity)
  const px = Number(price)
  if (!Number.isFinite(qty) || qty <= 0) return false
  if (!Number.isFinite(px) || px <= 0) return false
  if (when === '') return false
  return true
}

export function orderSpend(quantity, price) {
  const qty = Number(quantity)
  const px = Number(price)
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(px) || px <= 0) return null
  return qty * px
}
