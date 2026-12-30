import { describe, expect, test } from 'vitest'
import { Vector3 } from 'three'
import { createSopwithCamel } from '../aircraft'
import { approach } from '../flight/airfield-drill'
import { AircraftDamage } from '../flight/damage'
import { readGear } from '../flight/ground'
import { Flight, type Controls } from '../flight/simulation'
import { TeamFlight } from '../flight/team-flight'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { newCampaign } from './campaign'
import { gentlePilotControls } from './campaign-flight-test-helpers'
import { CampaignMission } from './mission'
import type { Mission } from './orders'
import { recruit } from './personnel'

const model = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(model)
model.dispose()
const create = (id: string) => newCampaign(id, 98, recruit(() => 0.25), 21)

function placeEnemy(
  mission: CampaignMission,
  role: 'enemyLead' | 'enemyWing',
  position: { x: number; y: number; z: number },
  heading: number,
  speed = 40,
) {
  const state = mission.session.aircraft(role).state as unknown as {
    position: { set(x: number, y: number, z: number): void }
    orientation: { setFromAxisAngle(axis: Vector3, angle: number): void }
    speed: number
  }
  state.position.set(position.x, position.y, position.z)
  state.orientation.setFromAxisAngle(new Vector3(0, 1, 0), heading)
  state.speed = speed
}

describe('DS26 campaign demonstration with live enemies', () => {
  test('a live interception sortie hands off in the air, consumes stores and keeps the mission timer', () => {
    const c = create('ds26-live')
    const wingPlane = c.aircraft[1]!
    const damage = new AircraftDamage(wingPlane.id)
    const snapshot = damage.getSnapshot()
    damage.restoreCondition({
      ...snapshot,
      condition: { ...snapshot.condition, engine: 0.85, structure: 0.9 },
    })
    wingPlane.damage = damage.getSnapshot()
    wingPlane.fuel = 0.8
    wingPlane.stores = 0.6
    const flight = new Flight(gear, 'ground')
    const m = new CampaignMission(c, 'intercept' as Mission, flight, 'Recruit')
    const team = new TeamFlight(m.session, m)
    flight.fly()
    let clock = 0
    let liftoffAt = -1
    const advance = (n: number, input: boolean | Partial<Controls> = true) => {
      for (let i = 0; i < n; i++) {
        const preset = input === true
          ? gentlePilotControls(flight, clock, liftoffAt)
          : input === false ? {} : input
        const controls: Controls = {
          boost: false, roll: 0, pitch: 0, power: 0, ...preset,
        }
        team.advance(STEP_SECONDS, flight, controls, () => {})
        clock += STEP_SECONDS
        if (!flight.grounded && liftoffAt < 0) liftoffAt = clock
      }
    }
    // Keep both real mission enemies off-stage until No. 2 is about to complete the join.
    placeEnemy(m, 'enemyLead', { x: 5000, y: 500, z: 5000 }, Math.PI, 40)
    placeEnemy(m, 'enemyWing', { x: 5100, y: 500, z: 5100 }, Math.PI, 40)

    let formationTick = -1
    for (let tick = 0; tick < 220 * 60 && formationTick < 0; tick++) {
      advance(1)
      const wing = m.session.aircraft('wingman')
      if (wing.departure?.phase === 'formation') {
        formationTick = m.session.tick
        break
      }
    }
    expect(formationTick).toBeGreaterThan(0)
    expect(m.objective).toBeUndefined()
    expect(m.session.aircraft('wingman').departureHandoff).toBeNull()
    const external = m as unknown as { elapsed: number }
    const elapsedBefore = external.elapsed
    const airbornePlayers = Math.round((clock - liftoffAt) / STEP_SECONDS)
    expect(elapsedBefore).toBeGreaterThan(0)
    expect(Math.abs(elapsedBefore - airbornePlayers)).toBeLessThanOrEqual(2)

    const wing = m.session.aircraft('wingman')
    const p = wing.state.position
    placeEnemy(m, 'enemyLead', { x: p.x + 230, y: p.y + 10, z: p.z - 90 }, 1.1, 40)
    placeEnemy(m, 'enemyWing', { x: p.x + 300, y: p.y + 30, z: p.z + 60 }, -0.8, 40)
    expect(m.session.aircraft('enemyLead').damage.destroyed).toBe(false)
    expect(m.session.aircraft('enemyWing').damage.destroyed).toBe(false)
    let handoffTicks = 0
    for (; handoffTicks < 30 && m.session.aircraft('wingman').departure !== null; handoffTicks++) {
      advance(1)
    }
    expect(handoffTicks).toBeLessThanOrEqual(15)
    const handedOff = m.session.aircraft('wingman')
    expect(handedOff.departure).toBeNull()
    expect(handedOff.departureHandoff?.reason).toBe('visible-threat')
    expect(handedOff.order).toEqual({ kind: 'engage-freely' })
    expect(handedOff.id).toBe('camel-2')
    expect(handedOff.pilotId).toBe('P2')
    expect(handedOff.damage.condition.engine).toBeCloseTo(0.85)
    expect(handedOff.damage.condition.structure).toBeCloseTo(0.9)

    // Mission time advances only with the player's airborne ticks, not the handoff.
    const timerTick = m.session.tick
    const elapsedAtHandoff = external.elapsed
    advance(120)
    expect(external.elapsed).toBe(elapsedAtHandoff + 120)
    expect(m.guidance()).toMatch(/^Intercept · \d+ s/)
    expect(m.objective).toBeUndefined()
    expect(m.session.tick - timerTick).toBe(120)

    let shots = 0
    for (let tick = 0; tick < 90 * 60 && shots === 0; tick++) {
      advance(1)
      shots = m.session.aircraft('wingman').stats.shots
      expect(m.session.aircraft('wingman').departure).toBeNull()
      expect(m.session.aircraft('wingman').departureHandoff?.reason).toBe('visible-threat')
    }
    expect(shots).toBeGreaterThan(0)
    const firing = m.session.aircraft('wingman')
    expect(firing.damage.condition.engine).toBeLessThanOrEqual(0.85)
    expect(firing.damage.condition.structure).toBeLessThanOrEqual(0.9)
    expect(firing.order).toEqual({ kind: 'engage-freely' })

    // Clear the remaining live enemies, land and file once to verify supplies survived the response.
    placeEnemy(m, 'enemyLead', { x: 0, y: -10, z: -1200 }, 0, 0)
    placeEnemy(m, 'enemyWing', { x: 100, y: -10, z: -1200 }, 0, 0)
    advance(2)
    const landing = createFlightState(25)
    landing.position.set(approach.x, gear.height + 1.5, approach.z)
    landing.orientation.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.08)
    flight.state = flight.previous = landing
    flight.phase = 'Airborne'
    flight.landing = undefined
    flight.throttle = 0
    advance(95, { brake: true })
    advance(160, { brake: true })
    expect(m.stopped).toBe(true)
    const result = m.result()
    const wingFrame = result.frames.find(frame => frame.id === wingPlane.id)!
    expect(wingFrame.fuel).toBeLessThan(0.8)
    expect(wingFrame.fuel).toBeGreaterThan(0.7)
    expect(wingFrame.stores).toBeLessThan(0.6)
    expect(wingFrame.damage!.condition.engine).toBeLessThanOrEqual(0.85)
    expect(wingFrame.damage!.condition.structure).toBeLessThanOrEqual(0.9)
    const wingCrew = result.crew.find(row => row.pilotId === 'P2')!
    expect(wingCrew.fate).toBe('returned')
    expect(wingCrew.victories).toBe(firing.stats.kills)
  }, 60000)
})
