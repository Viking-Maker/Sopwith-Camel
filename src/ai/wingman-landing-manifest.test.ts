import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import {
  LANDING_SCENARIOS, findLandingScenario,
  type ApproachAltitude, type ApproachDirection, type ApproachHeading,
} from './wingman-landing-manifest'
import {
  VERT_GALANT_FIELD, initialFlight, runLandingTrial, trialGear,
} from './wingman-landing-harness'
import type {
  WingmanLandingController, WingmanLandingDecision, WingmanLandingPhase,
} from './wingman-landing'

function wrappedDegrees(radians: number) {
  return ((radians * 180 / Math.PI) % 360 + 360) % 360
}

describe('fixed DS19 scenario manifest', () => {
  test('contains 24 unique starts balanced across directions, altitudes and headings', () => {
    expect(LANDING_SCENARIOS).toHaveLength(24)
    expect(new Set(LANDING_SCENARIOS.map(s => s.id)).size).toBe(24)
    const directions: ApproachDirection[] = ['north', 'east', 'south', 'west']
    const altitudes: ApproachAltitude[] = [120, 220, 320]
    const headings: ApproachHeading[] = ['toward', 'away']
    for (const direction of directions) {
      for (const altitude of altitudes) {
        for (const heading of headings) {
          const matches = LANDING_SCENARIOS.filter(s =>
            s.direction === direction && s.altitudeAgl === altitude && s.headingKind === heading)
          expect(matches).toHaveLength(1)
        }
      }
    }
    expect(findLandingScenario('north-120-toward').headingDeg).toBe(190.08)
  })

  test('publishes healthy, clear starts inside the playable sector', () => {
    const gear = trialGear()
    for (const scenario of LANDING_SCENARIOS) {
      const [x, y, z] = scenario.position
      const clearance = y - VERT_GALANT_FIELD.surface(x, z)
      expect(clearance).toBeCloseTo(scenario.altitudeAgl, 3)
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(1400)
      expect(scenario.speed).toBeGreaterThan(24)
      expect(scenario.speed).toBeLessThan(50)
      expect(scenario.throttle).toBe(0.64)

      const flight = initialFlight(scenario, gear)
      expect(flight.damage).toBeUndefined()
      expect(flight.mode).toBe('flying')
      expect(flight.phase).toBe('Airborne')
      expect(flight.state.position.toArray()).toEqual(scenario.position)
      expect(flight.state.speed).toBe(scenario.speed)
      expect(flight.throttle).toBe(scenario.throttle)
      const nose = new Vector3(0, 0, -1).applyQuaternion(flight.state.orientation)
      const heading = wrappedDegrees(Math.atan2(nose.x, -nose.z))
      const delta = ((heading - scenario.headingDeg + 540) % 360) - 180
      expect(Math.abs(delta)).toBeLessThan(0.02)
      expect(flight.clearance).toBeCloseTo(scenario.altitudeAgl, 3)
    }
  })
})

function levelController(): WingmanLandingController {
  let phase: WingmanLandingPhase = 'navigate'
  const decision = (): WingmanLandingDecision => ({
    controls: { roll: 0, pitch: 0, power: 0, brake: false, boost: false, fire: false },
    phase,
    goArounds: 0,
    landingDirection: null,
    runwayBlocked: false,
  })
  return {
    get phase() { return phase },
    get goArounds() { return 0 },
    get landingDirection() { return null },
    step() {
      phase = 'navigate'
      return decision()
    },
    cancel() { phase = 'aborted' },
    reset() { phase = 'navigate' },
  }
}

describe('fixed-step trial harness', () => {
  test('render cadence does not alter fixed physics or controller ticks', () => {
    const scenario = LANDING_SCENARIOS[0]!
    const results = [30, 60, 144].map(renderCadenceHz => runLandingTrial(scenario, {
      controller: levelController(),
      gear: trialGear(),
      maxSeconds: 2,
      renderCadenceHz,
    }))
    expect(results[0]!.replayDigest).toBe(results[1]!.replayDigest)
    expect(results[1]!.replayDigest).toBe(results[2]!.replayDigest)
    expect(results[0]!.finalPosition).toEqual(results[1]!.finalPosition)
    expect(results[1]!.finalPosition).toEqual(results[2]!.finalPosition)
    expect(results[0]!.renderFrames).not.toBe(results[2]!.renderFrames)
  })

  test('unfinished trials classify as timeout failures', () => {
    const scenario = LANDING_SCENARIOS[0]!
    const result = runLandingTrial(scenario, {
      controller: levelController(), gear: trialGear(), maxSeconds: 5,
    })
    expect(result.outcome).toBe('timeout')
    expect(result.passed).toBe(false)
    expect(result.issues).toContain('timeout')
  })
})
