import { Quaternion, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { newCampaign } from '../campaign/campaign'
import { CampaignMission } from '../campaign/mission'
import { recruit } from '../campaign/personnel'
import { groundPose, readGear, surface } from '../flight/ground'
import { Flight } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { CombatSession } from '../simulation/combat-session'
import { createFlightState, STEP_SECONDS } from './flight'
import { deriveSectorEnvelope, SectorTurn } from './sector'
import { getWesternFrontWorldSpec } from '../world/terrain'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()

const cruise = { power: 0, roll: 0, pitch: 0, boost: false }

function headingQuat(yawRad: number, pitchRad = 0) {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yawRad)
  if (pitchRad !== 0) {
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitchRad))
  }
  return q.normalize()
}

describe('AG17.5 · Sector envelope derivation & boundary flight', () => {
  test('derives exact envelopes for 4 km fallback, 8 km production, and 20 km experiment', () => {
    expect(deriveSectorEnvelope(getWesternFrontWorldSpec('4km').sizeMeters)).toEqual({
      sizeMeters: 4000,
      halfExtent: 2000,
      turningMargin: 400,
      turnStart: 1600,
      release: 1400,
      groundLimit: 1990,
      aiBoundaryRadius: 1900,
    })
    expect(deriveSectorEnvelope(getWesternFrontWorldSpec('8km').sizeMeters)).toEqual({
      sizeMeters: 8000,
      halfExtent: 4000,
      turningMargin: 400,
      turnStart: 3600,
      release: 3400,
      groundLimit: 3990,
      aiBoundaryRadius: 3900,
    })
    expect(deriveSectorEnvelope(getWesternFrontWorldSpec('20km').sizeMeters)).toEqual({
      sizeMeters: 20000,
      halfExtent: 10000,
      turningMargin: 400,
      turnStart: 9600,
      release: 9400,
      groundLimit: 9990,
      aiBoundaryRadius: 9900,
    })
  })

  test('never triggers a forced turn at 1,600 m, Bapaume (520, -2550), or Albert (-2150, 1650) on 8 km', () => {
    const waypoints: ReadonlyArray<[number, number]> = [
      [0, -1600],
      [1600, 0],
      [520, -2550], // Bapaume Forward Strip
      [-2150, 1650], // Albert Railhead
      [3400, -3400], // Deep NE corner inside boundary
    ]
    for (const [x, z] of waypoints) {
      const flight = new Flight(gear)
      flight.state.position.set(x, surface(x, z) + 300, z)
      flight.fly()
      flight.advance(0.5, cruise)
      expect(flight.returning).toBe(false)
    }
  })

  test.each([
    { name: 'North edge', x: 0, z: -3595, yaw: 0 },
    { name: 'South edge', x: 0, z: 3595, yaw: Math.PI },
    { name: 'East edge', x: 3595, z: 0, yaw: -Math.PI / 2 },
    { name: 'West edge', x: -3595, z: 0, yaw: Math.PI / 2 },
    { name: 'NE corner', x: 3595, z: -3595, yaw: -Math.PI / 4 },
    { name: 'NW corner', x: -3595, z: -3595, yaw: Math.PI / 4 },
    { name: 'SE corner', x: 3595, z: 3595, yaw: (-3 * Math.PI) / 4 },
    { name: 'SW corner', x: -3595, z: 3595, yaw: (3 * Math.PI) / 4 },
  ])('$name triggers smooth turn-back without teleport or abrupt reversal and releases < 3,400 m', ({ x, z, yaw }) => {
    const flight = new Flight(gear)
    flight.state.position.set(x, surface(x, z) + 320, z)
    flight.state.orientation.copy(headingQuat(yaw))
    flight.fly()

    let triggered = false
    let maxRange = flight.range
    let maxStepDist = 0
    let maxStepYaw = 0
    const prevFwd = new Vector3()
    const currFwd = new Vector3()

    for (let i = 0; i < 200; i++) {
      const prevPos = flight.state.position.clone()
      prevFwd.set(0, 0, -1).applyQuaternion(flight.state.orientation)
      flight.advance(0.1, cruise)
      if (flight.returning) triggered = true
      maxRange = Math.max(maxRange, flight.range)
      maxStepDist = Math.max(maxStepDist, prevPos.distanceTo(flight.state.position))
      currFwd.set(0, 0, -1).applyQuaternion(flight.state.orientation)
      maxStepYaw = Math.max(maxStepYaw, prevFwd.angleTo(currFwd))
      if (triggered && !flight.returning) break
    }

    expect(triggered).toBe(true)
    expect(flight.returning).toBe(false)
    expect(flight.range).toBeLessThan(3400)
    expect(maxRange).toBeLessThan(3800)
    // No teleporting (0.1 s at ~50 m/s <= 8 m) and no abrupt reversal (<= 0.15 rad per 0.1 s)
    expect(maxStepDist).toBeLessThan(10)
    expect(maxStepYaw).toBeLessThan(0.15)
  })

  test('worst-case high-speed boosted outward dive stays well inside the 4,000 m terrain edge', () => {
    const flight = new Flight(gear)
    flight.throttle = 1
    flight.state = createFlightState(72)
    flight.state.position.set(0, surface(0, -3590) + 520, -3590)
    flight.state.orientation.copy(headingQuat(0, -0.35)) // 20° outward dive
    flight.fly()

    let maxRange = flight.range
    let maxSpeed = flight.state.speed
    for (let i = 0; i < 220; i++) {
      flight.advance(0.1, { power: 1, roll: 0, pitch: -0.05, boost: true })
      maxRange = Math.max(maxRange, flight.range)
      maxSpeed = Math.max(maxSpeed, flight.state.speed)
      if (flight.phase === 'Crashed') break
      if (i > 20 && !flight.returning && flight.range < 3400) break
    }

    expect(flight.phase).toBe('Airborne')
    expect(maxSpeed).toBeGreaterThan(68)
    // Must stay inside 3,780 m so >= 220 m of atmospheric haze always hides the 4,000 m edge
    expect(maxRange).toBeLessThan(3780)
    expect(flight.range).toBeLessThan(3400)
    expect(flight.returning).toBe(false)
  })

  test('worst-case high-speed boosted outward dive at NE corner stays safely inside 4,000 m edge', () => {
    const flight = new Flight(gear)
    flight.throttle = 1
    flight.state = createFlightState(75)
    flight.state.position.set(3590, surface(3590, -3590) + 520, -3590)
    flight.state.orientation.copy(headingQuat(-Math.PI / 4, -0.35))
    flight.fly()

    let maxRange = flight.range
    let maxSpeed = flight.state.speed
    for (let i = 0; i < 260; i++) {
      flight.advance(0.1, { power: 1, roll: 0, pitch: -0.05, boost: true })
      maxRange = Math.max(maxRange, flight.range)
      maxSpeed = Math.max(maxSpeed, flight.state.speed)
      if (flight.phase === 'Crashed') break
      if (i > 20 && !flight.returning && flight.range < 3400) break
    }

    expect(flight.phase).toBe('Airborne')
    expect(maxSpeed).toBeGreaterThan(70)
    // Corner turn requires ~135° sweep; 400 m margin still holds >200 m inside the 4,000 m rim.
    expect(maxRange).toBeLessThan(3800)
    expect(flight.range).toBeLessThan(3400)
    expect(flight.returning).toBe(false)
  })

  test('low-altitude boundary turn stays safely airborne above outer hills', () => {
    const flight = new Flight(gear)
    flight.state.position.set(0, surface(0, -3595) + 80, -3595)
    flight.state.orientation.copy(headingQuat(0))
    flight.fly()

    let minClearance = Infinity
    for (let i = 0; i < 180; i++) {
      flight.advance(0.1, cruise)
      minClearance = Math.min(minClearance, flight.clearance)
      if (i > 10 && !flight.returning) break
    }

    expect(flight.phase).toBe('Airborne')
    expect(minClearance).toBeGreaterThan(15)
    expect(flight.returning).toBe(false)
  })

  test('inward flight inside the turn margin continues smoothly home without reversing', () => {
    const sector = new SectorTurn(8000)
    const state = createFlightState(45)
    state.position.set(0, 300, -3650)
    // Facing south (+Z), already heading inward toward origin
    state.orientation.copy(headingQuat(Math.PI))
    sector.guide(state)
    expect(sector.returning).toBe(true)
    const fwd = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
    expect(fwd.z).toBeGreaterThan(0.99)
  })

  test('20 km experimental sector defers turn-back to 9,600 m and releases inside 9,400 m', () => {
    const flight = new Flight(gear, 'air', undefined, 20000)
    flight.state.position.set(0, 400, -3700)
    flight.fly()
    flight.advance(0.2, cruise)
    expect(flight.returning).toBe(false)

    flight.state.position.set(0, 400, -9595)
    flight.advance(0.2, cruise)
    expect(flight.returning).toBe(true)
    let maxRange = flight.range
    for (let i = 0; i < 180; i++) {
      flight.advance(0.1, cruise)
      maxRange = Math.max(maxRange, flight.range)
      if (!flight.returning) break
    }
    expect(maxRange).toBeLessThan(10000)
    expect(flight.range).toBeLessThan(9400)
    expect(flight.returning).toBe(false)
  })

  test('campaign wingman returns safely from beyond 2 km (Bapaume sector) and parks off-strip', () => {
    const playerPose = createFlightState(40)
    playerPose.position.set(450, 320, -2100)
    const wingPose = createFlightState(38)
    wingPose.position.set(520, surface(520, -2550) + 260, -2550)
    wingPose.orientation.copy(headingQuat(Math.PI))
    const enemyDead = createFlightState(40)
    enemyDead.position.set(0, -10, -1500)

    const env = deriveSectorEnvelope(8000)
    const session = new CombatSession(surface, {
      continuous: true,
      difficulty: 'Recruit',
      seed: 101,
      area: { x: 0, z: 0, radius: env.aiBoundaryRadius },
      sectorSizeMeters: env.sizeMeters,
      friendlyBase: { x: 0, z: 0 },
      poses: { player: playerPose, wingman: wingPose, enemyLead: enemyDead, enemyWing: enemyDead },
      wingmanReturn: { gear, sectorSizeMeters: env.sizeMeters },
    })

    const holdPlayer = { flight: { throttle: 0.64, pitch: 0, roll: 0 }, trigger: false, sectorAid: true }
    session.step(holdPlayer)
    expect(session.command('return-to-base')).toBe(true)

    let parked = false
    for (let i = 0; i < 360 * 60; i++) {
      session.step(holdPlayer)
      if (session.wingmanReturn?.parked) {
        parked = true
        break
      }
    }
    expect(parked).toBe(true)
    expect(session.wingmanReturn?.touchdown?.onRunway).toBe(true)
    expect(session.wingmanReturn?.onRunway).toBe(false)
  })

  test('Airfield Defence 1 km perimeter rule remains strictly enforced on the 8 km sector', () => {
    const campaign = newCampaign('ag17-5-defence', 102, recruit(() => 0.3), 1)
    const flight = new Flight(gear, 'ground')
    const mission = new CampaignMission(campaign, 'defence', flight, 'Recruit')
    const team = new TeamFlight(mission.session, mission)
    flight.fly()

    const outside = createFlightState(40)
    outside.position.set(0, 300, -1050)
    flight.state = flight.previous = outside
    flight.phase = 'Airborne'
    team.advance(STEP_SECONDS, flight, cruise, () => {})

    expect(mission.objective).toBe('failed')
    expect(mission.pauseGuidance()).toContain('Left the 1 km defence perimeter')
  })

  test.each([
    { preset: '4km' as const, x: 0, z: -1550, minDeltaVs8km: 12 },
    { preset: '20km' as const, x: 0, z: -3400, minDeltaVs8km: 25 },
  ])('$preset preset samples active terrain for clearance, groundPose, and touchdown (not default 8 km)', ({ preset, x, z, minDeltaVs8km }) => {
    const spec = getWesternFrontWorldSpec(preset)
    const spec8km = getWesternFrontWorldSpec('8km')
    const expectedGroundY = surface(x, z, spec)
    const default8kmY = surface(x, z, spec8km)
    expect(Math.abs(expectedGroundY - default8kmY)).toBeGreaterThan(minDeltaVs8km)

    const flight = new Flight(gear, 'air', undefined, spec)
    expect(flight.worldSpec).toBe(spec)
    expect(flight.surface(x, z)).toBeCloseTo(expectedGroundY, 6)

    // Clearance must reflect the active preset surface
    flight.state.position.set(x, expectedGroundY + 120, z)
    expect(flight.clearance).toBeCloseTo(120, 4)

    // Ground pose must rest wheels on the active preset surface
    const parked = groundPose(new Vector3(x, 0, z), 0, 0, gear, 0, spec)
    expect(parked.position.y).toBeCloseTo(expectedGroundY + gear.height, 1)

    // Descending onto the active preset surface triggers ground contact at expectedGroundY,
    // not floating above or sinking below it at default8kmY.
    const descent = createFlightState(24)
    descent.position.set(x, expectedGroundY + gear.height + 2.5, z)
    descent.orientation.copy(headingQuat(0, -0.18))
    flight.state = flight.previous = descent
    flight.throttle = 0
    flight.phase = 'Airborne'
    flight.fly()

    let touchedDown = false
    for (let i = 0; i < 300; i++) {
      flight.advance(STEP_SECONDS, { power: -1, roll: 0, pitch: -0.25, brake: true, boost: false })
      if (flight.grounded || flight.landing !== undefined) {
        touchedDown = true
        break
      }
    }
    expect(touchedDown).toBe(true)
    const contactGroundY = surface(flight.state.position.x, flight.state.position.z, spec)
    expect(Math.abs(flight.state.position.y - (contactGroundY + gear.height))).toBeLessThan(1.5)
  })
})
