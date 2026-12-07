/** SVG path fragments for each playbook schematic (shared viewBox 0 0 260 320). */

export function BounceShape() {
  return (
    <>
      <path
        d="M20 96 C48 110, 68 138, 88 174 C100 198, 110 206, 124 184 C140 156, 156 122, 172 96"
        className="desk-pattern__path"
        fill="none"
      />
      <polygon points="172,96 160,104 166,112" className="desk-pattern__arrow" />
    </>
  )
}

export function ReclaimShape() {
  return (
    <>
      <path
        d="M24 120 C48 150, 62 210, 78 228 C92 214, 104 188, 118 168 C136 140, 154 112, 176 92"
        className="desk-pattern__path"
        fill="none"
      />
      <polygon points="176,92 164,100 170,108" className="desk-pattern__arrow" />
    </>
  )
}

export function FailedBreakShape() {
  return (
    <>
      <path
        d="M24 150 C48 110, 70 72, 96 58 C112 72, 122 110, 134 148 C146 186, 158 220, 176 248"
        className="desk-pattern__path"
        fill="none"
      />
      <polygon points="176,248 168,234 160,242" className="desk-pattern__arrow" />
    </>
  )
}

export function BreakoutShape() {
  return (
    <>
      <path
        d="M24 200 C52 188, 72 170, 92 156 C108 168, 118 178, 132 166 C148 148, 162 118, 180 88"
        className="desk-pattern__path"
        fill="none"
      />
      <polygon points="180,88 168,96 174,104" className="desk-pattern__arrow" />
    </>
  )
}

export const PATTERN_SHAPE = {
  liquidity_sweep_fade: BounceShape,
  value_reclaim_mean_reversion: ReclaimShape,
  failed_auction_reversal: FailedBreakShape,
  range_breakout_squeeze: BreakoutShape
}
