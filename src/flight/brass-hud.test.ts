import { describe, expect, it } from 'vitest'
import {
  airspeedNeedleAngle,
  altimeterNeedleAngle,
  arcStrokeOffset,
  clampOffscreenCue,
  compassPipState,
  formatCompactClock,
  parseMissionWing,
  shortestBearingDelta,
  throttleArcPoint,
} from './brass-hud'

describe('brass-hud helpers', () => {
  it('maps airspeed onto vintage brass dial sweep and clamps out-of-range values', () => {
    expect(airspeedNeedleAngle(0)).toBe(-130)
    expect(airspeedNeedleAngle(70)).toBeCloseTo(0, 5)
    expect(airspeedNeedleAngle(140)).toBe(130)
    expect(airspeedNeedleAngle(-20)).toBe(-130)
    expect(airspeedNeedleAngle(220)).toBe(130)
  })

  it('wraps altimeter needle cleanly per 1000 feet', () => {
    expect(altimeterNeedleAngle(0)).toBe(0)
    expect(altimeterNeedleAngle(500)).toBe(180)
    expect(altimeterNeedleAngle(781)).toBeCloseTo(281.16, 2)
    expect(altimeterNeedleAngle(1250)).toBe(90)
    expect(altimeterNeedleAngle(-10)).toBe(0)
  })

  it('computes SVG stroke offsets and curved throttle handle coordinates', () => {
    expect(arcStrokeOffset(0, 100)).toBe(100)
    expect(arcStrokeOffset(0.75, 100)).toBe(25)
    expect(arcStrokeOffset(1, 100)).toBe(0)

    const bottom = throttleArcPoint(0)
    const mid = throttleArcPoint(0.5)
    const top = throttleArcPoint(1)
    expect(bottom.y).toBeGreaterThan(mid.y)
    expect(mid.y).toBeGreaterThan(top.y)
    expect(mid.x).toBeLessThan(bottom.x)
    expect(bottom.x).toBeCloseTo(top.x, 4)
  })

  it('places compass bearing pips using shortest angular wrap-around', () => {
    expect(shortestBearingDelta(10, 350)).toBe(20)
    expect(shortestBearingDelta(350, 10)).toBe(-20)
    expect(compassPipState(null, 317)).toEqual({ visible: false, percent: 50 })
    const ahead = compassPipState(317, 317)
    expect(ahead.visible).toBe(true)
    expect(ahead.percent).toBeCloseTo(50, 4)
    const leftEdge = compassPipState(200, 317)
    expect(leftEdge.percent).toBeCloseTo(6, 4)
  })

  it('condenses verbose campaign guidance into compact wing labels and bearings', () => {
    expect(formatCompactClock(47)).toBe('0:47')
    expect(formatCompactClock(125)).toBe('2:05')

    expect(parseMissionWing('Defend · 47 s · Base 224° · 263 m', 'Airfield Defence')).toEqual({
      label: 'Defend 0:47 · 263/1000 m',
      bearingDeg: 224,
      distanceMeters: 263,
    })
    expect(parseMissionWing('Intercept · 142 s · Dr.I 1 · 085° · 410 m', 'Interception')).toEqual({
      label: 'Intercept Dr.I 1 · 2:22',
      bearingDeg: 85,
      distanceMeters: 410,
    })
    expect(parseMissionWing('Patrol point 015° · 620 m', 'Front Patrol')).toEqual({
      label: 'Fly to patrol point · 620 m',
      bearingDeg: 15,
      distanceMeters: 620,
    })
    expect(parseMissionWing('completed · Vert Galant 180° · 510 m', 'Airfield Defence')).toEqual({
      label: 'Success · Return · 510 m',
      bearingDeg: 180,
      distanceMeters: 510,
    })
    expect(parseMissionWing('failed · Vert Galant 180° · 510 m', '').label).toBe('Failed · Return · 510 m')
    expect(parseMissionWing('withdrawn · Vert Galant 0° · 20 m', '').label).toBe('Withdrawn · Return · 20 m')
    expect(parseMissionWing('completed · Pause to file report or depart', '').label).toBe('Success · Pause to file')
    expect(parseMissionWing('failed · Off field · Pause to abandon aircraft', '').label).toBe('Failed · Off field · Pause')
    expect(parseMissionWing('Patrol point 015° · 620 m · Both down', '')).toEqual({
      label: 'Both down · Fly to point · 620 m', bearingDeg: 15, distanceMeters: 620,
    })
    expect(parseMissionWing(undefined, 'First Contact')).toEqual({
      label: 'First Contact',
      bearingDeg: null,
      distanceMeters: null,
    })
  })

  it('clamps off-screen cues away from gauges and right-thumb touch controls', () => {
    expect(clampOffscreenCue(2, 95, true)).toEqual({ x: 15, y: 80 })
    expect(clampOffscreenCue(98, 5, true)).toEqual({ x: 76, y: 8 })
    expect(clampOffscreenCue(98, 50, false)).toEqual({ x: 91, y: 50 })
  })
})
