import { Quaternion, Vector3 } from 'three'
import { FirstContactEncounter } from './encounter'
import { expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { STEP_SECONDS } from '../physics/flight'
import { AirfieldDrill } from './airfield-drill'
import { attitude, readGear } from './ground'
import { Flight, type Controls } from './simulation'

const plane = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(plane)
plane.dispose()

function advance(drill: AirfieldDrill, ticks: number, controls: Partial<Controls> = {}) {
  const input = { brake: true, boost: false, roll: 0, pitch: 0, power: 0, ...controls }
  for (let i = 0; i < ticks; i++) {
    drill.flight.advance(STEP_SECONDS, input, () => drill.afterCombat(0))
  }
}

test('short final, rollout, switch, reload and takeoff preserve serials and injuries', () => {
  const flight = new Flight(gear)
  const drill = new AirfieldDrill(flight)
  flight.fly()
  expect(drill.request({ kind: 'treat' })).toBe('not-landed')
  advance(drill, 95)
  expect(flight.phase).toBe('Landing rollout')
  expect(drill.ready).toBe(false)
  advance(drill, 160)
  expect(flight.phase).toBe('Parked')
  expect(drill.ready).toBe(true)
  const pilot = flight.damage!.state.pilot
  expect(pilot).toBeLessThan(1)
  expect(drill.request({ kind: 'switch', targetId: 'B6289' })).toBeNull()
  advance(drill, 180)
  expect(flight.damage!.state.pilot).toBe(pilot)
  expect(drill.aircraftId).toBe('B6289')
  expect(drill.blocked({ kind: 'switch', targetId: 'B3889' })).toBe('unavailable')
  const reload = new AirfieldDrill(new Flight(gear), JSON.parse(JSON.stringify(drill.snapshot)))
  expect(reload.aircraftId).toBe('B6289')
  expect(reload.flight.damage!.state.pilot).toBe(pilot)
  expect(reload.snapshot.aircraft[0]).toMatchObject({ availability: 'needs-repair', fuel: 0.55, stores: 0.4 })
  advance(drill, 420, { brake: false, pitch: 0.2, power: 1 })
  expect(flight.phase).toBe('Airborne')
  expect(drill.request({ kind: 'repair' })).toBe('not-landed')
  expect(flight.damage!.state.pilot).toBe(pilot)
})

test('spawn cannot service, power interrupts refuel and a pause freezes work', () => {
  expect(new AirfieldDrill(new Flight(gear, 'ground')).ready).toBe(false)
  const drill = new AirfieldDrill(new Flight(gear))
  drill.flight.fly()
  advance(drill, 250)
  expect(drill.request({ kind: 'refuel' })).toBeNull()
  advance(drill, 179)
  drill.flight.pause()
  advance(drill, 10)
  expect(drill.snapshot.jobs[0]?.work).toBe(179)
  drill.flight.fly()
  advance(drill, 1, { power: 1 })
  expect(drill.event).toMatchObject({ result: 'interrupted', reason: 'not-stopped' })
  expect(drill.snapshot.aircraft[0]!.fuel).toBeLessThan(0.56)
})

test('enemy projectiles invalidate a reserved spare in the live encounter', () => {
  const flight = new Flight(gear)
  const drill = new AirfieldDrill(flight)
  flight.fly()
  advance(drill, 250)
  const battle = new FirstContactEncounter({ enabled: true, playerSpawn: flight.state })
  const position = new Vector3(-80, gear.height, 32)
  battle.bindAirframes(flight.damage!, drill.spare, { ...flight.state, position })
  expect(drill.request({ kind: 'switch', targetId: 'B6289' })).toBeNull()
  const zero = new Vector3()
  battle.combat.step({
    position: position.clone().add(new Vector3(0, 0, 60)), orientation: new Quaternion(),
    velocity: zero, muzzles: { left: zero, right: zero }, trigger: true,
  }, [])
  for (let i = 0; i < 6; i++) {
    battle.stepFromFlight(flight)
    drill.afterCombat(0)
  }
  expect(drill.spare.hitsReceived).toBe(2)
  expect(drill.event).toMatchObject({ result: 'interrupted', reason: 'unavailable' })
  expect(drill.snapshot.aircraft[1]).toMatchObject({ reservedBy: null, availability: 'needs-repair' })
  expect(drill.aircraftId).toBe('B3889')
})

test('only treatment clears injury and only completed replenishment restores depleted supplies', () => {
  const flight = new Flight(gear)
  const drill = new AirfieldDrill(flight)
  flight.fly()
  advance(drill, 250)
  drill.afterCombat(160)
  expect(drill.armed).toBe(false)
  const health = flight.damage!.state.pilot
  expect(drill.request({ kind: 'repair' })).toBeNull()
  advance(drill, 300)
  expect(flight.damage!.state.pilot).toBe(health)
  expect(flight.damage!.state.structure).toBe(1)
  expect(drill.request({ kind: 'treat' })).toBeNull()
  advance(drill, 599)
  expect(flight.damage!.state.pilot).toBe(health)
  advance(drill, 1)
  expect(flight.damage!.state.pilot).toBe(1)
  expect(drill.request({ kind: 'rearm' })).toBeNull()
  advance(drill, 179)
  expect(drill.armed).toBe(false)
  advance(drill, 1)
  expect(drill.armed).toBe(true)
  expect(drill.request({ kind: 'refuel' })).toBeNull()
  advance(drill, 180)
  expect(drill.snapshot.aircraft[0]).toMatchObject({ fuel: 1, stores: 1 })
})

test('runway start can take off, land, taxi west and service without resetting the flight', () => {
  const flight = new Flight(gear, 'ground')
  const drill = new AirfieldDrill(flight)
  flight.fly()
  for (let i = 0; i < 500 && flight.grounded; i++) {
    advance(drill, 1, { power: 1, brake: false, pitch: 0.25 })
  }
  expect(flight.phase).toBe('Airborne')
  // A short hop along the strip. Hold the nose a few degrees below the horizon.
  for (let i = 0; i < 400 && !flight.grounded; i++) {
    advance(drill, 1, { power: -1, brake: false, pitch: -0.08 - attitude(flight.state).x })
  }
  expect(flight.phase).toBe('Landing rollout')
  advance(drill, 200, { power: -1 })
  expect(drill.blocked({ kind: 'refuel' })).toBe('outside-zone')
  for (let i = 0; i < 800 && flight.state.position.x > -60; i++) {
    const steer = attitude(flight.state).y < Math.PI / 2 ? -1 : 0
    advance(drill, 1, { brake: false, power: flight.throttle < 0.35 ? 1 : 0, roll: steer })
  }
  expect(drill.ready).toBe(false)
  advance(drill, 120, { power: -1 })
  expect(drill.request({ kind: 'refuel' })).toBeNull()
})

test('an empty tank prevents a powered departure, including boost, after reload', () => {
  const record = new AirfieldDrill(new Flight(gear)).snapshot
  record.aircraft[0]!.fuel = 0
  const flight = new Flight(gear, 'ground')
  const drill = new AirfieldDrill(flight, record)
  flight.fly()
  advance(drill, 400, { power: 1, brake: false, boost: true, pitch: 1 })
  expect(flight.state.speed).toBe(0)
  expect(flight.outOfFuel).toBe(true)
  expect(flight.boosting).toBe(false)
  expect(drill.ready).toBe(false)
})
