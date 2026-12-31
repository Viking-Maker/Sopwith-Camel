import { describe, expect, it } from 'vitest'
import {
  clampWorldOrbit,
  createInitialWorldPreviewState,
  cycleWorldViewPreset,
  getWorldViewPreset,
  MAX_WORLD_DISTANCE,
  MAX_WORLD_ELEVATION,
  MIN_WORLD_DISTANCE,
  MIN_WORLD_ELEVATION,
  shortestAngleDelta,
  WORLD_VIEW_PRESETS,
} from './world-preview-state.ts'

describe('world preview camera and UI state', () => {
  it('provides curated presets covering airfield, takeoff, apron, high altitude, bridge, village, approach, trenches, and depot', () => {
    const ids = WORLD_VIEW_PRESETS.map(p => p.id)
    expect(ids).toEqual([
      'airfield-overview',
      'runway-threshold',
      'hangar-apron',
      'high-altitude',
      'river-bridge',
      'village-church',
      'approach-final',
      'front-trenches',
      'supply-depot',
    ])

    for (const preset of WORLD_VIEW_PRESETS) {
      expect(getWorldViewPreset(preset.id).id).toBe(preset.id)
      expect(preset.distance).toBeGreaterThanOrEqual(MIN_WORLD_DISTANCE)
      expect(preset.distance).toBeLessThanOrEqual(MAX_WORLD_DISTANCE)
      expect(preset.elevation).toBeGreaterThanOrEqual(MIN_WORLD_ELEVATION)
      expect(preset.elevation).toBeLessThanOrEqual(MAX_WORLD_ELEVATION)
    }
  })

  it('cycles presets forward and backward seamlessly', () => {
    const first = WORLD_VIEW_PRESETS[0]!
    const last = WORLD_VIEW_PRESETS[WORLD_VIEW_PRESETS.length - 1]!
    expect(cycleWorldViewPreset(first.id, -1).id).toBe(last.id)
    expect(cycleWorldViewPreset(last.id, 1).id).toBe(first.id)
    expect(cycleWorldViewPreset(first.id, 1).id).toBe(WORLD_VIEW_PRESETS[1]!.id)
  })

  it('clamps orbit distance, elevation, azimuth wrapping, and horizontal target bounds', () => {
    const clamped = clampWorldOrbit({
      azimuth: Math.PI * 3.5,
      elevation: 4,
      distance: 99999,
      target: [5000, 12, -4000],
    })
    expect(clamped.distance).toBe(MAX_WORLD_DISTANCE)
    expect(clamped.elevation).toBe(MAX_WORLD_ELEVATION)
    expect(clamped.azimuth).toBeGreaterThanOrEqual(-Math.PI)
    expect(clamped.azimuth).toBeLessThanOrEqual(Math.PI)
    expect(clamped.target[0]).toBe(1550)
    expect(clamped.target[2]).toBe(-1550)

    const minClamped = clampWorldOrbit({
      azimuth: -Math.PI * 3.2,
      elevation: -2,
      distance: 1,
      target: [0, 0, 0],
    })
    expect(minClamped.distance).toBe(MIN_WORLD_DISTANCE)
    expect(minClamped.elevation).toBe(MIN_WORLD_ELEVATION)
  })

  it('computes shortest wrapped angle deltas and clean initial state', () => {
    expect(shortestAngleDelta(Math.PI * 0.95, -Math.PI * 0.95)).toBeCloseTo(Math.PI * 0.1, 4)
    expect(shortestAngleDelta(-Math.PI * 0.95, Math.PI * 0.95)).toBeCloseTo(-Math.PI * 0.1, 4)

    const init = createInitialWorldPreviewState()
    expect(init.preset).toBe('airfield-overview')
    expect(init.quality).toBe('high')
    expect(init.timeOfDay).toBe('morning')
    expect(init.hudVisible).toBe(true)
  })
})
