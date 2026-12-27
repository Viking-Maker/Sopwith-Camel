import {
  getAircraftCatalogEntry,
  type AircraftCatalogId,
  type AircraftDetailLevel,
} from '../aircraft/index.ts'

export type CameraPresetId =
  | 'front-quarter'
  | 'rear-quarter'
  | 'side'
  | 'top'
  | 'front'
  | 'rear'
  | 'cockpit'
  | 'underside'

export interface CameraPreset {
  readonly id: CameraPresetId
  readonly label: string
  /** Azimuth angle around +Y in radians (0 = looking from +Z rear toward origin, PI = from -Z nose). */
  readonly azimuth: number
  /** Elevation angle above horizontal plane in radians (-PI/2 to +PI/2). */
  readonly elevation: number
  /** Distance from target in meters. */
  readonly distance: number
  /** Look-at target offset in world coordinates (meters). */
  readonly target: readonly [number, number, number]
  /** Whether the ground plane should hide so low underside angles are completely unobstructed. */
  readonly hideGround?: boolean
}

export interface OrbitCameraState {
  azimuth: number
  elevation: number
  distance: number
  target: [number, number, number]
}

export interface HangarControlState {
  aircraftId: AircraftCatalogId
  preset: CameraPresetId
  detailLevel: AircraftDetailLevel
  liveryIndex: number
  propellerRunning: boolean
  controlDemo: boolean
  wireframe: boolean
  hudVisible: boolean
}

export const MIN_CAMERA_DISTANCE = 1.6
export const MAX_CAMERA_DISTANCE = 18.0
export const MIN_CAMERA_ELEVATION = -1.25
export const MAX_CAMERA_ELEVATION = 1.48

/**
 * Curated inspection views framing parked WWI fighters (nose along -Z, +Y up).
 */
export const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'front-quarter',
    label: 'Front 3/4',
    azimuth: 2.40,
    elevation: 0.25,
    distance: 8.6,
    target: [0, 1.18, 0.10],
  },
  {
    id: 'rear-quarter',
    label: 'Rear 3/4',
    azimuth: 0.72,
    elevation: 0.30,
    distance: 8.4,
    target: [0, 1.24, 0.30],
  },
  {
    id: 'side',
    label: 'Side',
    azimuth: Math.PI * 0.5,
    elevation: 0.08,
    distance: 8.0,
    target: [0, 1.26, 0.45],
  },
  {
    id: 'top',
    label: 'Top',
    azimuth: Math.PI,
    elevation: 1.44,
    distance: 10.2,
    target: [0, 1.18, 0.38],
  },
  {
    id: 'front',
    label: 'Front',
    azimuth: Math.PI,
    elevation: 0.10,
    distance: 8.6,
    target: [0, 1.30, -0.20],
  },
  {
    id: 'rear',
    label: 'Rear',
    azimuth: 0.0,
    elevation: 0.18,
    distance: 8.2,
    target: [0, 1.30, 0.40],
  },
  {
    id: 'cockpit',
    label: 'Cockpit',
    azimuth: 0.92,
    elevation: 0.52,
    distance: 2.15,
    target: [0.02, 1.54, -0.18],
  },
  {
    id: 'underside',
    label: 'Underside',
    azimuth: 2.42,
    elevation: -0.58,
    distance: 8.4,
    target: [0, 1.18, 0.25],
    hideGround: true,
  },
] as const

export function getCameraPreset(id: CameraPresetId): CameraPreset {
  return CAMERA_PRESETS.find(p => p.id === id) ?? CAMERA_PRESETS[0]!
}

/** Return the camera preset tuned for the active aircraft (adapts close-cockpit target/distance). */
export function getCameraPresetForAircraft(
  id: CameraPresetId,
  aircraftId: AircraftCatalogId,
): CameraPreset {
  const base = getCameraPreset(id)
  if (id !== 'cockpit') return base
  const entry = getAircraftCatalogEntry(aircraftId)
  return {
    ...base,
    target: entry.cockpitCameraTarget,
    distance: entry.cockpitCameraDistance,
  }
}

export function cycleCameraPreset(current: CameraPresetId, step: 1 | -1): CameraPreset {
  const idx = CAMERA_PRESETS.findIndex(p => p.id === current)
  const nextIdx = (idx + step + CAMERA_PRESETS.length) % CAMERA_PRESETS.length
  return CAMERA_PRESETS[nextIdx]!
}

export function createInitialHangarState(): HangarControlState {
  return {
    aircraftId: 'sopwith-camel-f1',
    preset: 'front-quarter',
    detailLevel: 'high',
    liveryIndex: 0,
    propellerRunning: false,
    controlDemo: false,
    wireframe: false,
    hudVisible: true,
  }
}

export function clampOrbitState(state: OrbitCameraState): OrbitCameraState {
  const twoPi = Math.PI * 2
  let az = state.azimuth % twoPi
  if (az < -Math.PI) az += twoPi
  if (az > Math.PI) az -= twoPi
  return {
    azimuth: az,
    elevation: Math.max(MIN_CAMERA_ELEVATION, Math.min(MAX_CAMERA_ELEVATION, state.elevation)),
    distance: Math.max(MIN_CAMERA_DISTANCE, Math.min(MAX_CAMERA_DISTANCE, state.distance)),
    target: [state.target[0], state.target[1], state.target[2]],
  }
}

/** Shortest angular delta from angle a to angle b in radians. */
export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2)
  if (diff > Math.PI) diff -= Math.PI * 2
  if (diff < -Math.PI) diff += Math.PI * 2
  return diff
}

/** Compute deterministic demonstration control-surface deflections at elapsed time t (seconds). */
export function computeControlDemoDeflections(timeSec: number): {
  aileron: number
  elevator: number
  rudder: number
} {
  return {
    aileron: Math.sin(timeSec * 2.1),
    elevator: Math.sin(timeSec * 1.55 + 0.8),
    rudder: Math.sin(timeSec * 1.25 + 1.7),
  }
}
