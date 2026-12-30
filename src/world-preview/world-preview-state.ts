import type { WorldQualityPreset, WorldSectorPreset, WorldTimeOfDay } from '../world/index.ts'

export type WorldViewPresetId =
  | 'airfield-overview'
  | 'runway-threshold'
  | 'hangar-apron'
  | 'high-altitude'
  | 'river-bridge'
  | 'village-church'
  | 'approach-final'
  | 'front-trenches'
  | 'supply-depot'

export interface WorldViewPreset {
  readonly id: WorldViewPresetId
  readonly label: string
  /** Orbit azimuth around target in radians. */
  readonly azimuth: number
  /** Elevation above horizontal plane in radians. */
  readonly elevation: number
  /** Distance from look-at target in meters. */
  readonly distance: number
  /** Look-at target in world meters [x, y, z]. */
  readonly target: readonly [number, number, number]
}

export interface WorldOrbitState {
  azimuth: number
  elevation: number
  distance: number
  target: [number, number, number]
}

export interface WorldPreviewState {
  preset: WorldViewPresetId
  sectorPreset: WorldSectorPreset
  quality: WorldQualityPreset
  timeOfDay: WorldTimeOfDay
  windPresetIndex: number
  wireframe: boolean
  showZoneGuides: boolean
  hudVisible: boolean
}

export const WIND_PRESETS: ReadonlyArray<{
  readonly id: string
  readonly label: string
  readonly speedMps: number
  readonly directionRad: number
}> = [
  { id: 'breezy', label: 'Wind: Breezy', speedMps: 6.5, directionRad: 0.32 },
  { id: 'gusty', label: 'Wind: Gusty', speedMps: 14.5, directionRad: 0.78 },
  { id: 'calm', label: 'Wind: Calm', speedMps: 1.2, directionRad: 0.15 },
]

export const TIME_OF_DAY_ORDER: readonly WorldTimeOfDay[] = ['morning', 'midday', 'dusk']
export const SECTOR_PRESET_ORDER: readonly WorldSectorPreset[] = ['8km', '4km', '20km']

export const MIN_WORLD_DISTANCE = 18
export const MAX_WORLD_DISTANCE = 2200
export const MIN_WORLD_ELEVATION = 0.04
export const MAX_WORLD_ELEVATION = 1.46

/** Curated scenic and operational inspection viewpoints across the Western Front sector. */
export const WORLD_VIEW_PRESETS: readonly WorldViewPreset[] = [
  {
    id: 'airfield-overview',
    label: 'Airfield',
    azimuth: 0.78,
    elevation: 0.34,
    distance: 235,
    target: [-32, 6, -12],
  },
  {
    id: 'runway-threshold',
    label: 'Takeoff View',
    azimuth: 0.02,
    elevation: 0.09,
    distance: 72,
    target: [-6, 6, 175],
  },
  {
    id: 'hangar-apron',
    label: 'Hangar Apron',
    azimuth: 1.22,
    elevation: 0.22,
    distance: 88,
    target: [-82, 5, -38],
  },
  {
    id: 'high-altitude',
    label: 'High Altitude',
    azimuth: 0.56,
    elevation: 0.62,
    distance: 1080,
    target: [120, 15, -140],
  },
  {
    id: 'river-bridge',
    label: 'River & Bridge',
    azimuth: 2.32,
    elevation: 0.30,
    distance: 210,
    target: [707, 2, -520],
  },
  {
    id: 'village-church',
    label: 'Village',
    azimuth: 0.68,
    elevation: 0.28,
    distance: 195,
    target: [-540, 16, 560],
  },
  {
    id: 'approach-final',
    label: 'Final Approach',
    azimuth: 0.06,
    elevation: 0.18,
    distance: 320,
    target: [0, 4, 150],
  },
  {
    id: 'front-trenches',
    label: 'Front Trenches',
    azimuth: 0.32,
    elevation: 0.34,
    distance: 340,
    target: [-460, 16, -1080],
  },
  {
    id: 'supply-depot',
    label: 'Supply Depot',
    azimuth: 0.85,
    elevation: 0.30,
    distance: 215,
    target: [-420, 12, -520],
  },
] as const

export function getWorldViewPreset(id: WorldViewPresetId): WorldViewPreset {
  return WORLD_VIEW_PRESETS.find(p => p.id === id) ?? WORLD_VIEW_PRESETS[0]!
}

export function cycleWorldViewPreset(current: WorldViewPresetId, step: 1 | -1): WorldViewPreset {
  const idx = WORLD_VIEW_PRESETS.findIndex(p => p.id === current)
  const next = (idx + step + WORLD_VIEW_PRESETS.length) % WORLD_VIEW_PRESETS.length
  return WORLD_VIEW_PRESETS[next]!
}

export function createInitialWorldPreviewState(sectorPreset: WorldSectorPreset = '8km'): WorldPreviewState {
  return {
    preset: 'airfield-overview',
    sectorPreset,
    quality: 'high',
    timeOfDay: 'morning',
    windPresetIndex: 0,
    wireframe: false,
    showZoneGuides: false,
    hudVisible: true,
  }
}

export function clampWorldOrbit(state: WorldOrbitState, maxTargetRadius = 1550): WorldOrbitState {
  const twoPi = Math.PI * 2
  let az = state.azimuth % twoPi
  if (az < -Math.PI) az += twoPi
  if (az > Math.PI) az -= twoPi
  const tx = Math.max(-maxTargetRadius, Math.min(maxTargetRadius, state.target[0]))
  const tz = Math.max(-maxTargetRadius, Math.min(maxTargetRadius, state.target[2]))
  return {
    azimuth: az,
    elevation: Math.max(MIN_WORLD_ELEVATION, Math.min(MAX_WORLD_ELEVATION, state.elevation)),
    distance: Math.max(MIN_WORLD_DISTANCE, Math.min(MAX_WORLD_DISTANCE, state.distance)),
    target: [tx, state.target[1], tz],
  }
}

export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2)
  if (diff > Math.PI) diff -= Math.PI * 2
  if (diff < -Math.PI) diff += Math.PI * 2
  return diff
}
