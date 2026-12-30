import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import {
  DEPARTURE_LEAD_LAYOUT,
  DEPARTURE_SCENARIOS,
  EAST_TAXI_SURVEY,
  findDepartureScenario,
  type DepartureDirection,
  type GroundStartKind,
  type LeadProfile,
} from './wingman-departure-manifest'
import {
  AIRFIELD_GROUND_OBSTACLES,
  DEPARTURE_ACCEPTANCE,
  VERT_GALANT_FIELD,
  initialLeadFlight,
  initialPlayerFlight,
  initialWingmanFlight,
  isOnRunway,
  runDepartureTrial,
  trialGear,
} from './wingman-departure-harness'
import {
  createWingmanDepartureController,
  departureRunwayOccupancy,
  type DepartureTraffic,
} from './wingman-departure'
import { createFlightState } from '../physics/flight'
import { sampleSurfaceType, sampleTerrainNormal, isPointInServiceZone } from '../world/terrain'

function pose(x: number, z: number, y: number, speed = 40, heading = 0) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  return state
}

function wrappedDegrees(radians: number) {
  return ((radians * 180 / Math.PI) % 360 + 360) % 360
}

describe('fixed DS21 departure manifest', () => {
  test('contains 10 unique scenarios covering both directions, starts, delays and lead profiles', () => {
    expect(DEPARTURE_SCENARIOS).toHaveLength(10)
    expect(new Set(DEPARTURE_SCENARIOS.map(s => s.id)).size).toBe(10)
    const starts = new Set<GroundStartKind>(DEPARTURE_SCENARIOS.map(s => s.start.kind))
    expect(starts).toEqual(new Set(['runway-north', 'runway-south', 'east-ds20-parking']))
    const directions = new Set<DepartureDirection>(DEPARTURE_SCENARIOS.map(s => s.departureDirection))
    expect(directions).toEqual(new Set(['north', 'south']))
    const profiles = new Set<LeadProfile>(DEPARTURE_SCENARIOS.map(s => s.lead.profile))
    expect(profiles).toEqual(new Set(['straight', 'gentle-left', 'gentle-right']))
    const delays = DEPARTURE_SCENARIOS
      .filter(s => s.player?.kind === 'depart')
      .map(s => s.player!.delaySeconds)
    expect(delays).toEqual(expect.arrayContaining([0, 12, 15, 20]))
    expect(DEPARTURE_SCENARIOS.some(s => s.player?.kind === 'abort-clear')).toBe(true)

    const baseline = findDepartureScenario('baseline-clear-north')
    expect(baseline.baseline).toBe(true)
    expect(baseline.player).toBeNull()
    expect(baseline.start.kind).toBe('runway-north')
    expect(baseline.lead.profile).toBe('straight')
    expect(findDepartureScenario('east-parked-gentle-left').start).toMatchObject({
      kind: 'east-ds20-parking', x: 75, z: -65, headingDeg: 90,
    })
    expect(DEPARTURE_LEAD_LAYOUT).toEqual({ shape: 'v', spacing: 60 })
  })

  test('publishes grounded healthy starts, well separated traffic and explicit lead paths', () => {
    const gear = trialGear()
    for (const scenario of DEPARTURE_SCENARIOS) {
      const wingman = initialWingmanFlight(scenario.start, gear)
      expect(wingman.phase).toBe('Parked')
      expect(wingman.state.speed).toBe(0)
      expect(wingman.throttle).toBe(0)
      expect(wingman.grounded).toBe(true)
      const plane = wingman.state.position
      expect(plane.y).toBeCloseTo(VERT_GALANT_FIELD.surface(plane.x, plane.z) + gear.height, 4)
      const nose = new Vector3(0, 0, -1).applyQuaternion(wingman.state.orientation)
      const heading = wrappedDegrees(Math.atan2(nose.x, -nose.z))
      const delta = ((heading - scenario.start.headingDeg + 540) % 360) - 180
      expect(Math.abs(delta)).toBeLessThan(0.02)
      expect(wingman.damage).toBeUndefined()

      const lead = initialLeadFlight(scenario.lead, gear)
      expect(lead.phase).toBe('Airborne')
      expect(lead.grounded).toBe(false)
      expect(lead.state.position.y).toBeCloseTo(
        VERT_GALANT_FIELD.surface(scenario.lead.x, scenario.lead.z) + scenario.lead.altitudeAgl, 4,
      )
      expect(scenario.lead.headingDeg).toBe(scenario.departureDirection === 'north' ? 0 : 180)
      expect(scenario.lead.speed).toBe(28)
      if (scenario.lead.profile === 'straight') {
        expect(scenario.lead.x).toBe(0)
        expect(scenario.lead.turnRateDegPerSec).toBe(0)
      } else {
        expect(Math.abs(scenario.lead.x)).toBe(802)
        expect(scenario.lead.turnStartSeconds).toBe(5)
        expect(Math.abs(scenario.lead.turnRateDegPerSec)).toBe(2)
        expect(Math.sign(scenario.lead.turnRateDegPerSec)).toBe(
          scenario.lead.profile === 'gentle-left' ? -1 : 1,
        )
      }

      if (scenario.player) {
        const player = initialPlayerFlight(scenario.player, gear)
        expect(player.grounded).toBe(true)
        expect(player.state.speed).toBe(0)
        expect(player.phase).toBe('Parked')
        expect(plane.distanceTo(player.state.position)).toBeGreaterThanOrEqual(
          DEPARTURE_ACCEPTANCE.minSeparationMeters,
        )
        expect(scenario.player.headingDeg).toBe(scenario.player.direction === 'north' ? 0 : 180)
      }
    }
  })

  test('east-side start matches DS20 parking and its surveyed taxi route clears terrain and props', () => {
    const west = VERT_GALANT_FIELD.runwayBounds.minX
    const east = VERT_GALANT_FIELD.runwayBounds.maxX
    expect(east + 30).toBe(75)
    expect(EAST_TAXI_SURVEY.corridorX).toBe(east + 37)
    expect(EAST_TAXI_SURVEY.corridorX).toBeLessThanOrEqual(EAST_TAXI_SURVEY.terrainPlateauEdgeX - 8)

    const scenario = findDepartureScenario('east-parked-gentle-left')
    const x = scenario.start.x
    const z = scenario.start.z
    expect(isOnRunway(VERT_GALANT_FIELD, x, z)).toBe(false)
    expect(isPointInServiceZone(x, z)).toBe(false)
    expect(sampleSurfaceType(x, z)).toBe('farmland')
    expect(VERT_GALANT_FIELD.surface(x, z)).toBe(VERT_GALANT_FIELD.elevation)
    expect(sampleTerrainNormal(x, z)[1]).toBeCloseTo(1, 6)
    const playerScenario = findDepartureScenario('east-parked-player-delay-15')
    const wingman = initialWingmanFlight(scenario.start, trialGear())
    const player = initialPlayerFlight(playerScenario.player!, trialGear())
    expect(isOnRunway(VERT_GALANT_FIELD, wingman.state.position.x, wingman.state.position.z)).toBe(false)
    expect(isOnRunway(VERT_GALANT_FIELD, player.state.position.x, player.state.position.z)).toBe(true)

    let minObstacle = Infinity
    for (let sampleZ = scenario.start.z; sampleZ >= VERT_GALANT_FIELD.runwayBounds.minZ + 25; sampleZ -= 0.5) {
      for (const obstacle of AIRFIELD_GROUND_OBSTACLES) {
        minObstacle = Math.min(
          minObstacle,
          Math.hypot(EAST_TAXI_SURVEY.corridorX - obstacle.x, sampleZ - obstacle.z) - obstacle.radius,
        )
      }
      expect(VERT_GALANT_FIELD.surface(EAST_TAXI_SURVEY.corridorX, sampleZ)).toBe(VERT_GALANT_FIELD.elevation)
      expect(sampleTerrainNormal(EAST_TAXI_SURVEY.corridorX, sampleZ)[1]).toBeCloseTo(1, 6)
    }
    expect(minObstacle).toBeGreaterThanOrEqual(DEPARTURE_ACCEPTANCE.minObstacleClearanceMeters)
    expect(minObstacle).toBeCloseTo(15.68, 2)
    const holdShortX = east + EAST_TAXI_SURVEY.holdShortOffsetX
    expect(holdShortX).toBeGreaterThan(east)
    expect(holdShortX).toBeLessThan(EAST_TAXI_SURVEY.corridorX)
    expect(west).toBe(-45)
  })
})

describe('departure runway priority and fixed-step harness', () => {
  test('runway occupancy includes low/ground traffic and final approach, excluding self and destroyed', () => {
    const field = VERT_GALANT_FIELD
    const traffic = (id: string, state: ReturnType<typeof pose>, grounded?: boolean, destroyed = false): DepartureTraffic =>
      ({ id, state, grounded, destroyed })
    const self = traffic('wingman', pose(0, 210, 1, 0), true)
    expect(departureRunwayOccupancy(field, [self], 'wingman').occupied).toBe(false)
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(0, 170, 1, 0), true),
    ], 'wingman')).toEqual({ occupied: true, reason: 'runway:player' })
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(0, 170, 1, 0), true, true),
    ], 'wingman').occupied).toBe(false)
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(0, 170, 24, 20), false),
    ], 'wingman')).toEqual({ occupied: true, reason: 'runway:player' })
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(0, 500, 35, 0), false),
    ], 'wingman')).toEqual({ occupied: true, reason: 'final:player' })
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(0, -500, 35, 40, Math.PI), false),
    ], 'wingman')).toEqual({ occupied: true, reason: 'final:player' })
    expect(departureRunwayOccupancy(field, [
      traffic('player', pose(90, 500, 35, 0), false),
    ], 'wingman').occupied).toBe(false)
    expect(departureRunwayOccupancy(field, [
      traffic('lead', pose(0, -80, 80, 0), false),
    ], 'wingman').occupied).toBe(false)
  })

  test('render cadence does not alter fixed physics, traffic or controller ticks', () => {
    const scenario = findDepartureScenario('north-player-delay-0')
    const results = [30, 60, 144].map(renderCadenceHz => runDepartureTrial(scenario, {
      controller: createWingmanDepartureController(),
      gear: trialGear(),
      maxSeconds: 2,
      renderCadenceHz,
    }))
    expect(results[0]!.replayDigest).toBe(results[1]!.replayDigest)
    expect(results[1]!.replayDigest).toBe(results[2]!.replayDigest)
    expect(results[0]!.finalPosition).toEqual(results[1]!.finalPosition)
    expect(results[1]!.finalPosition).toEqual(results[2]!.finalPosition)
    expect(results[0]!.renderFrames).not.toBe(results[2]!.renderFrames)
    expect(results[0]!.playerCrashed).toBe(false)
  })

  test('unfinished trials classify as timeout failures without pretending to join', () => {
    const scenario = findDepartureScenario('baseline-clear-north')
    const result = runDepartureTrial(scenario, {
      controller: createWingmanDepartureController(), gear: trialGear(), maxSeconds: 5,
    })
    expect(result.joined).toBe(false)
    expect(result.outcome).toBe('timeout')
    expect(result.passed).toBe(false)
    expect(result.issues).toContain('timeout')
    expect(result.liftoffSeconds).toBeNull()
    expect(result.minSeparationLead).toBeGreaterThan(DEPARTURE_ACCEPTANCE.minSeparationMeters)
  })
})
