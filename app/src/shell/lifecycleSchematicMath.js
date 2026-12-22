// Pure geometry helpers for LifecycleSchematic SVG (zero React/DOM dependencies).
export const SCHEMATIC_WIDTH = 640
export const SCHEMATIC_HEIGHT = 168
export const SPINE_Y = 76
export const TRACK_START_X = 24
export const TRACK_END_X = 616
export const FIRST_STAGE_X = 48
export const STAGE_STEP_X = 136
export const BROKER_BOUNDARY_X = 388

export const LIFECYCLE_STAGES = Object.freeze([
  Object.freeze({
    id: 'unscheduled',
    label: 'Unscheduled',
    sublabel: 'Draft or Idea Lab',
  }),
  Object.freeze({
    id: 'planned',
    label: 'Planned',
    sublabel: 'Window & size locked',
  }),
  Object.freeze({
    id: 'watching',
    label: 'Watching',
    sublabel: 'Levels monitored',
  }),
  Object.freeze({
    id: 'broker',
    label: 'Broker / Live',
    sublabel: 'Order placed · fill logged',
  }),
  Object.freeze({
    id: 'closed',
    label: 'Closed',
    sublabel: 'Exit & check-in',
  }),
])

export function xForStage(index) {
  return FIRST_STAGE_X + index * STAGE_STEP_X
}
