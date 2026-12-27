import { describe, expect, it } from 'vitest'
import {
  CAMERA_PRESETS,
  clampOrbitState,
  computeControlDemoDeflections,
  createInitialHangarState,
  cycleCameraPreset,
  getCameraPreset,
  getCameraPresetForAircraft,
  MAX_CAMERA_DISTANCE,
  MAX_CAMERA_ELEVATION,
  MIN_CAMERA_DISTANCE,
  MIN_CAMERA_ELEVATION,
  shortestAngleDelta,
} from './hangar-state.ts'

describe('hangar camera and inspection state', () => {
  it('provides all required standard inspection views', () => {
    const ids = CAMERA_PRESETS.map(p => p.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'front-quarter',
        'rear-quarter',
        'side',
        'top',
        'front',
        'rear',
        'cockpit',
        'underside',
      ]),
    )
    expect(getCameraPreset('underside').hideGround).toBe(true)
  })

  it('cycles presets forward and backward cleanly', () => {
    const first = CAMERA_PRESETS[0]!.id
    const second = cycleCameraPreset(first, 1)
    expect(second.id).toBe(CAMERA_PRESETS[1]!.id)
    expect(cycleCameraPreset(second.id, -1).id).toBe(first)
    expect(cycleCameraPreset(first, -1).id).toBe(CAMERA_PRESETS[CAMERA_PRESETS.length - 1]!.id)
  })

  it('adapts cockpit camera framing per inspectable aircraft and defaults to Sopwith Camel', () => {
    const initial = createInitialHangarState()
    expect(initial.aircraftId).toBe('sopwith-camel-f1')
    expect(initial.detailLevel).toBe('high')

    const camelCockpit = getCameraPresetForAircraft('cockpit', 'sopwith-camel-f1')
    const fokkerCockpit = getCameraPresetForAircraft('cockpit', 'fokker-dri')
    expect(fokkerCockpit.target).not.toEqual(camelCockpit.target)
    expect(fokkerCockpit.target[1]).toBeGreaterThan(camelCockpit.target[1])
  })

  it('clamps orbit elevation, distance, and wraps azimuth', () => {
    const clamped = clampOrbitState({
      azimuth: Math.PI * 3.5,
      elevation: 99,
      distance: 0.1,
      target: [0, 1, 0],
    })
    expect(clamped.elevation).toBe(MAX_CAMERA_ELEVATION)
    expect(clamped.distance).toBe(MIN_CAMERA_DISTANCE)
    expect(clamped.azimuth).toBeGreaterThanOrEqual(-Math.PI)
    expect(clamped.azimuth).toBeLessThanOrEqual(Math.PI)

    const low = clampOrbitState({
      azimuth: 0,
      elevation: -99,
      distance: 999,
      target: [0, 1, 0],
    })
    expect(low.elevation).toBe(MIN_CAMERA_ELEVATION)
    expect(low.distance).toBe(MAX_CAMERA_DISTANCE)
  })

  it('computes shortest angle delta across wrap boundary and bounded control demo waves', () => {
    expect(shortestAngleDelta(Math.PI * 0.95, -Math.PI * 0.95)).toBeCloseTo(Math.PI * 0.1, 5)

    for (let t = 0; t < 10; t += 0.37) {
      const d = computeControlDemoDeflections(t)
      expect(Math.abs(d.aileron)).toBeLessThanOrEqual(1)
      expect(Math.abs(d.elevator)).toBeLessThanOrEqual(1)
      expect(Math.abs(d.rudder)).toBeLessThanOrEqual(1)
    }
  })
})
