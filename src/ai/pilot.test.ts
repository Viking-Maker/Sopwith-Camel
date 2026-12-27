import { expect, it } from 'vitest'
import { Vector3 } from 'three'
import { Combat } from '../combat'
import { createFlightState, flightTelemetry, stepFlight, STEP_SECONDS as dt } from '../physics/flight'
import { createPilot, fokkerDrI, presets, type PilotInput } from './index'

function scene(): PilotInput {
  const own = createFlightState()
  own.position.y = 300
  return { own, target: { position: new Vector3(0, 300, -220), velocity: new Vector3(0, 0, -40) },
    area: { x: 0, z: 0, radius: 1900 }, terrain: () => 0,
    weapon: { canFire: true, heat: 0, overheated: false } }
}

it('delays acquisition and banks toward a right crossing', () => {
  const input = scene()
  input.target!.position.x = 350
  const pilot = createPilot(4)
  pilot.step(input)
  expect(pilot.behavior).toBe('acquire')
  for (let i = 0; i < 80; i++) pilot.step(input)
  expect(pilot.behavior).toBe('pursuit')
  expect(pilot.step(input).flight.roll).toBeGreaterThan(0)
})

it('prioritizes projected terrain and stall over the boundary', () => {
  const input = scene()
  input.area.x = 1800
  const pilot = createPilot(5)
  expect(pilot.step(input).flight.roll).toBeGreaterThan(0)
  expect(pilot.behavior).toBe('return')
  input.terrain = (_, z) => z < -80 ? 270 : 0
  expect(pilot.step(input).flight.pitch).toBeGreaterThan(0)
  expect(pilot.behavior).toBe('recover')
  input.own = createFlightState(12)
  input.own.position.y = 300
  input.terrain = () => 0
  for (let i = 0; i < 240; i++) {
    input.own = stepFlight(input.own, pilot.step(input).flight, fokkerDrI)
  }
  expect(input.own.speed).toBeGreaterThan(27)
  expect(pilot.behavior).toBe('return')
})

it('breaks after an overshoot and waits for separation', () => {
  const input = scene()
  const pilot = createPilot(5, 'Veteran')
  for (let i = 0; i < 90; i++) pilot.step(input)
  expect(pilot.behavior).toBe('attack')
  input.target!.position.z = 90
  input.target!.velocity.z = -25
  for (let i = 0; i < 30; i++) pilot.step(input)
  expect(pilot.behavior).toBe('break')
  input.target!.position.z = 350
  for (let i = 0; i < 35; i++) pilot.step(input)
  expect(pilot.behavior).toBe('reposition')
})

it('drops fire immediately, searches, forgets and reacquires', () => {
  const input = scene()
  const target = input.target
  const pilot = createPilot(3, 'Regular')
  const run = (n: number) => Array.from({length:n}, () => pilot.step(input)).some(x => x.trigger)
  expect(run(120)).toBe(true)
  input.target = null
  expect(run(30)).toBe(false)
  expect(pilot.behavior).toBe('search')
  run(400)
  expect(pilot.behavior).toBe('patrol')
  input.target = target
  expect(run(120)).toBe(true)
})

it('respects range, cone, readiness, heat and burst gaps', () => {
  const input = scene()
  const run = () => {
    const pilot = createPilot(9, 'Veteran')
    return Array.from({length:240}, () => pilot.step(input).trigger)
  }
  const shots = run()
  const start = shots.indexOf(true)
  expect(start).toBeGreaterThan(0)
  const stop = shots.indexOf(false, start)
  expect(stop - start).toBeLessThanOrEqual(44)
  expect(shots.indexOf(true, stop) - stop).toBeGreaterThanOrEqual(47)
  input.target!.position.x = 35
  expect(run()).not.toContain(true)
  input.target!.position.x = 0
  input.target!.position.z = -550
  expect(run()).not.toContain(true)
  input.target!.position.z = -220
  for (const status of [{heat:0.9}, {canFire:false}, {overheated:true}]) {
    input.weapon = {...scene().weapon, ...status}
    expect(run()).not.toContain(true)
  }
})

it('replays seeds and reset and gives Veteran longer reach', () => {
  const input = scene()
  input.target!.position.z = -390
  const pilot = createPilot(42, 'Veteran')
  const run = (p = pilot) => Array.from({length:180}, () => p.step(input))
  const first = run()
  pilot.reset()
  expect(pilot.behavior).toBe('patrol')
  expect(run()).toEqual(first)
  expect(run(createPilot(42, 'Veteran'))).toEqual(first)
  expect(run(createPilot(43, 'Veteran'))).not.toEqual(first)
  expect(first.some(x => x.trigger)).toBe(true)
  expect(run(createPilot(42)).some(x => x.trigger)).toBe(false)
})

for (const script of ['straight', 'turning', 'climbing', 'crossing']) {
  it('flies 120 seconds against ' + script, () => {
    const input = scene()
    const pilot = createPilot(91, 'Regular')
    const guns = new Combat('enemy', 'DE')
    input.weapon = guns
    input.terrain = (x,z) => 30 + 25 * Math.sin(x/200) * Math.cos(z/200)
    let target = createFlightState(34)
    target.position.set(0,300,-400)
    if (script === 'crossing') {
      target.position.x = -350
      target.orientation.setFromAxisAngle(new Vector3(0,1,0), -Math.PI/2)
    }
    let opportunities = 0, rounds = 0, maxDelta = 0, minimum = Infinity
    let previous = { pitch:0, roll:0, throttle:0.65 }
    const states = new Set<string>()
    const muzzle = new Vector3(0,0,-1)
    for (let i = 0; i < 7200; i++) {
      const own = input.own
      const velocity = flightTelemetry(own, fokkerDrI).velocity
      const other = flightTelemetry(target).velocity
      input.target = {position:target.position, velocity:other}
      const {flight, trigger} = pilot.step(input)
      states.add(pilot.behavior)
      for (const axis of ['pitch','roll','throttle'] as const)
        maxDelta = Math.max(maxDelta, Math.abs(flight[axis]-previous[axis]))
      previous = flight
      const offset = target.position.clone().sub(own.position)
      const d = offset.length()
      offset.addScaledVector(other.sub(velocity), d/740)
      if (d >= 65 && d <= 430 && velocity.angleTo(offset) <= presets.Regular.cone) opportunities++
      input.own = stepFlight(own, flight, fokkerDrI)
      target = stepFlight(target, { throttle:0.47, roll:script === 'turning' ? 0.48 : 0,
        pitch:script === 'climbing' && i < 1200 ? 0.08 : 0 })
      guns.step({ ...own, velocity, trigger, muzzles:{left:muzzle,right:muzzle} }, [], input.terrain)
      rounds += guns.shots.length
      const p = input.own.position
      minimum = Math.min(minimum, p.y - input.terrain(p.x,p.z))
    }
    console.log(script, opportunities * dt, rounds, minimum, [...states])
    expect(minimum).toBeGreaterThan(0)
    expect(maxDelta).toBeLessThan(3 * dt + 1e-9)
    expect(opportunities).toBeGreaterThan(0)
    expect(rounds).toBeGreaterThan(0)
    expect(states.has('attack')).toBe(true)
  })
}

it('holds through cadence but aborts a burst on heat or loss of sight', () => {
  for (const loss of [true, false]) {
    const input = scene()
    const pilot = createPilot(22, 'Veteran')
    for (let i = 0; i < 120; i++) {
      if (pilot.step(input).trigger) break
    }
    input.weapon = { ...input.weapon, canFire: false }
    expect(pilot.step(input).trigger).toBe(true)
    if (loss) input.target = null
    else input.weapon = { ...input.weapon, heat: 0.8 }
    expect(pilot.step(input).trigger).toBe(false)
  }
})

it('climbs over rising ground and turns back inside the perimeter', () => {
  const input = scene()
  input.target = null
  input.own.position.set(0, 60, -1580)
  input.terrain = (_, z) => Math.min(40, Math.max(0, (-z - 1580) / 4))
  const pilot = createPilot(12)
  let clearance = Infinity, radius = 0
  for (let i = 0; i < 1500; i++) {
    input.own = stepFlight(input.own, pilot.step(input).flight, fokkerDrI)
    const {x,y,z} = input.own.position
    clearance = Math.min(clearance, y - input.terrain(x,z))
    radius = Math.max(radius, Math.hypot(x,z))
  }
  expect(clearance).toBeGreaterThan(0)
  expect(radius).toBeLessThan(input.area.radius)
  expect(pilot.behavior).toBe('patrol')
})

it('evades a nearby pursuer when configured to always evade', () => {
  const input = scene()
  input.target!.position.z = 160
  const pilot = createPilot(23, 'Regular', {evasion: 1})
  for (let i = 0; i < 75; i++) pilot.step(input)
  expect(pilot.behavior).toBe('evade')
  expect(Math.abs(pilot.step(input).flight.roll)).toBeGreaterThan(0)
})

it('uses copied observations during search even if the caller reuses vectors', () => {
  const input = scene()
  const sample = input.target!
  const pilot = createPilot(18)
  sample.position.x = 300
  pilot.step(input)
  input.target = null
  sample.position.x = -300
  for (let i = 0; i < 45; i++) pilot.step(input)
  expect(pilot.behavior).toBe('search')
  expect(pilot.step(input).flight.roll).toBeGreaterThan(0)
})

it('requires lead for a fast crossing shot', () => {
  const input = scene()
  input.target!.velocity.x = 45
  const run = (x: number) => {
    input.target!.position.x = x
    const pilot = createPilot(1, 'Veteran', { reaction: 0, interval: dt, aimError: 0 })
    return Array.from({ length: 90 }, () => pilot.step(input).trigger)
  }
  expect(run(0)).not.toContain(true)
  expect(run(-13)).toContain(true)
})
