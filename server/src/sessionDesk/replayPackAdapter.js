/** ReplayPackAdapter. Canonical snapshots only. No vendor payload, no network. */

function meta(pack, fetchedAt) {
  return {
    provider: 'replay-pack',
    isDelayed: false,
    isProxy: pack.isProxy,
    isReplay: true,
    fetchedAt
  }
}

export function canonicalFromPack(pack) {
  const fetchedAt = pack.bars[0].timestamp
  const stamp = meta(pack, fetchedAt)
  return {
    bars: pack.bars.map(bar => ({
      symbol: pack.symbol,
      timeframe: bar.timeframe,
      timestamp: bar.timestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      meta: stamp
    })),
    flow: pack.footprints.map(window => ({
      symbol: pack.symbol,
      barTimestamp: window.barTimestamp,
      totalVolume: window.totalVolume,
      netDelta: window.netDelta,
      pocPrice: window.pocPrice,
      maxAskImbalancePct: window.maxAskImbalancePct,
      maxBidImbalancePct: window.maxBidImbalancePct,
      wickAbsorptionScore: window.wickAbsorptionScore,
      meta: stamp
    })),
    gex: {
      underlying: pack.symbol,
      asOf: fetchedAt,
      volatilityState: pack.volatilityState,
      gammaFlipPrice: pack.levels.gammaFlip,
      callWallPrice: pack.levels.callWall,
      putWallPrice: pack.levels.putWall,
      calculationType: 'naive',
      meta: stamp
    }
  }
}
