/** Replay packs pack_01–pack_04. Prices are fixture scale, not a listed equity. */

function bar(timestamp, open, high, low, close, volume, timeframe = '5m') {
  return { timestamp, open, high, low, close, volume, timeframe }
}

function flow(barTimestamp, totalVolume, netDelta, pocPrice, maxAskImbalancePct, maxBidImbalancePct, wickAbsorptionScore) {
  return { barTimestamp, totalVolume, netDelta, pocPrice, maxAskImbalancePct, maxBidImbalancePct, wickAbsorptionScore }
}

const pack01Levels = {
  vah: 21480, poc: 21420, val: 21365,
  zoneHigh: 21348, zoneLow: 21322, hardInvalidation: 21295,
  gammaFlip: 21310, callWall: 21550, putWall: 21250
}

export const replayPacks = Object.freeze([
  {
    id: 'pack_01_absorption_win',
    slug: 'pack_01_absorption_win',
    title: 'Absorption win',
    symbol: 'MNQ',
    structureState: 'value_up',
    volatilityState: 'negative_gamma',
    calculationType: 'naive',
    isProxy: false,
    isReplay: true,
    activePlaybookId: 'failed_auction_reversal',
    suppressedPlaybooks: ['value_reclaim_mean_reversion', 'range_breakout_squeeze'],
    levels: pack01Levels,
    bars: [
      bar('2026-01-06T15:00:00.000Z', 21410, 21440, 21390, 21420, 24000),
      bar('2026-01-06T15:05:00.000Z', 21420, 21428, 21340, 21355, 26000),
      bar('2026-01-06T15:10:00.000Z', 21355, 21362, 21322, 21348, 31000)
    ],
    footprints: [
      flow('2026-01-06T15:10:00.000Z', 31000, 1800, 21340, 420, 40, 0.86)
    ]
  },
  {
    id: 'pack_02_low_participation_skip',
    slug: 'pack_02_low_participation_skip',
    title: 'Low participation skip',
    symbol: 'MNQ',
    structureState: 'value_up',
    volatilityState: 'positive_gamma',
    calculationType: 'naive',
    isProxy: false,
    isReplay: true,
    activePlaybookId: 'failed_auction_reversal',
    suppressedPlaybooks: ['range_breakout_squeeze'],
    levels: {
      vah: 21480, poc: 21420, val: 21365,
      zoneHigh: 21348, zoneLow: 21322, hardInvalidation: 21295,
      gammaFlip: 21200, callWall: 21550, putWall: 21100
    },
    bars: [
      bar('2026-01-07T16:00:00.000Z', 21360, 21370, 21330, 21340, 13200),
      bar('2026-01-07T16:05:00.000Z', 21340, 21345, 21280, 21290, 15000)
    ],
    footprints: [
      flow('2026-01-07T16:00:00.000Z', 13200, -200, 21338, 80, 90, 0.2)
    ]
  },
  {
    id: 'pack_03_two_loss_stand_down',
    slug: 'pack_03_two_loss_stand_down',
    title: 'Two-loss stand-down',
    symbol: 'MNQ',
    structureState: 'balanced',
    volatilityState: 'neutral',
    calculationType: 'naive',
    isProxy: false,
    isReplay: true,
    activePlaybookId: 'liquidity_sweep_fade',
    suppressedPlaybooks: ['failed_auction_reversal', 'range_breakout_squeeze'],
    levels: {
      vah: 20120, poc: 20100, val: 20080,
      zoneHigh: 20110, zoneLow: 20090, hardInvalidation: 20070,
      gammaFlip: 20100, callWall: 20180, putWall: 20040
    },
    bars: [
      bar('2026-01-08T15:00:00.000Z', 20100, 20118, 20092, 20114, 22000),
      bar('2026-01-08T15:05:00.000Z', 20114, 20122, 20088, 20116, 21000),
      bar('2026-01-08T15:10:00.000Z', 20096, 20105, 20084, 20090, 24000)
    ],
    footprints: [
      flow('2026-01-08T15:10:00.000Z', 24000, 900, 20094, 410, 30, 0.72)
    ]
  },
  {
    id: 'pack_04_hourly_drift',
    slug: 'pack_04_hourly_drift',
    title: 'Hourly drift',
    symbol: 'MNQ',
    structureState: 'value_up',
    volatilityState: 'negative_gamma',
    calculationType: 'naive',
    isProxy: false,
    isReplay: true,
    activePlaybookId: 'failed_auction_reversal',
    suppressedPlaybooks: ['value_reclaim_mean_reversion', 'range_breakout_squeeze'],
    levels: pack01Levels,
    bars: [
      bar('2026-01-09T15:00:00.000Z', 21400, 21450, 21380, 21430, 80000, '1h'),
      bar('2026-01-09T16:00:00.000Z', 21430, 21436, 21370, 21390, 28000, '1h')
    ],
    footprints: [
      flow('2026-01-09T16:00:00.000Z', 28000, -600, 21388, 90, 140, 0.25)
    ]
  },
  {
    id: 'pack_05_mes_range_fade',
    slug: 'pack_05_mes_range_fade',
    title: 'MES range fade',
    symbol: 'MES',
    structureState: 'balanced',
    volatilityState: 'neutral',
    calculationType: 'naive',
    isProxy: false,
    isReplay: true,
    activePlaybookId: 'liquidity_sweep_fade',
    suppressedPlaybooks: ['failed_auction_reversal', 'range_breakout_squeeze'],
    levels: {
      vah: 5920, poc: 5900, val: 5880,
      zoneHigh: 5910, zoneLow: 5890, hardInvalidation: 5870,
      gammaFlip: 5900, callWall: 5980, putWall: 5840
    },
    bars: [
      bar('2026-01-10T15:00:00.000Z', 5900, 5918, 5892, 5914, 22000),
      bar('2026-01-10T15:05:00.000Z', 5914, 5922, 5888, 5916, 21000),
      bar('2026-01-10T15:10:00.000Z', 5896, 5905, 5884, 5890, 24000)
    ],
    footprints: [
      flow('2026-01-10T15:10:00.000Z', 24000, 900, 5894, 410, 30, 0.72)
    ]
  }
])

export function packBySlug(slug) {
  return replayPacks.find(pack => pack.slug === slug)
}
