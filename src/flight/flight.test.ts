import { sampleRiverCenterX } from '../world/terrain'
import { createSopwithCamel } from '../aircraft'
import { readGear } from './ground'
import { expect, test } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { Flight, surface } from './simulation'
import { readControls } from './input'
import { Chase } from './camera'
import { STEP_SECONDS } from '../physics/flight'

const plane = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(plane)
plane.dispose()
const cruise = { power: 0, roll: 0, pitch: 0, boost: false }

test('spawn is level above Vert Galant and remains still until activated', () => {
  const flight = new Flight(gear)
  flight.advance(1, cruise)
  expect(flight.state.position.toArray()).toEqual([0, 300, 210])
  expect(flight.telemetry.velocity.toArray()).toEqual([0, 0, -40])
  expect(flight.throttle).toBe(0.64)
  expect(flight.clearance).toBe(300)
})

test('fixed ticks match at 30 and 144 Hz and long frames are bounded', () => {
  function run(hz: number) {
    const flight = new Flight(gear)
    flight.fly()
    for (let i = 0; i < hz; i++) flight.advance(1 / hz, { ...cruise, power: 1, roll: 0.3 })
    return flight
  }
  const a = run(30)
  expect(a.state).toEqual(run(144).state)
  expect(a.throttle).toBeCloseTo(0.99)
  a.advance(10, { ...cruise, power: -1 })
  expect(a.throttle).toBeCloseTo(0.92)
})

test('can stop on the report tick even when a frame has more flight ticks queued', () => {
  const flight = new Flight(gear)
  const singleStep = new Flight(gear)
  flight.fly()
  singleStep.fly()
  flight.advance(4 * STEP_SECONDS, cruise, () => false)
  singleStep.advance(STEP_SECONDS, cruise)
  expect(flight.state).toEqual(singleStep.state)
  expect(flight.alpha).toBe(0)
})

test('boost expires even while held', () => {
  const flight = new Flight(gear)
  flight.fly()
  const boost = { ...cruise, boost: true }
  flight.advance(0.2, boost)
  expect(flight.state.speed).toBeGreaterThan(40)
  for (let i = 0; i < 20; i++) flight.advance(0.2, boost)
  expect(flight.boosting).toBe(false)
  expect(flight.throttle).toBe(0.64)
})

test('standard controller maps sticks, dead zone, shoulders, stick clicks and shortcuts', () => {
  const result = readControls({
    status: 'connected', index: 0, mapping: 'standard', axes: [0.1,-1,0.6,1],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: [0,5,9,10,11,12].includes(i), touched: false, value: 0 })),
  }, new Set(), { deadZone: 0.2, sensitivity: 0.8 })
  expect(result).toMatchObject({ roll: 0, pitch: -0.8, power: 1, boost: true, rear: true, pause: true, level: true, distance: true })
  expect(result.lookX).toBeCloseTo(0.4)
  expect(result.lookY).toBeCloseTo(0.8)
})

test('disconnect pauses and reconnect waits for deliberate resume', () => {
  const flight = new Flight(gear)
  flight.controller(0)
  flight.fly()
  flight.controller()
  flight.controller(1)
  expect(flight.mode).toBe('paused')
  flight.advance(0.1, cruise)
  expect(flight.state.position.z).toBe(210)
  flight.fly()
  flight.advance(0.1, cruise)
  expect(flight.state.position.z).toBeCloseTo(206)
})

test('terrain strike stops time until restart', () => {
  const flight = new Flight(gear)
  flight.fly()
  flight.state.position.set(420, surface(420, 500) + 1.5, 500)
  flight.state.orientation.setFromAxisAngle(new Vector3(1, 0, 0), -0.8)
  flight.advance(0.1, cruise)
  expect(flight.mode).toBe('crashed')
  const impact = flight.state
  flight.advance(0.1, cruise)
  expect(flight.state).toBe(impact)
  flight.fly()
  expect(flight.clearance).toBe(300)
  expect(flight.mode).toBe('flying')
})

test('automatic turn stays inside the expanded 8 km sector and preserves 4 km fallback', () => {
  const flight = new Flight(gear)
  flight.state.position.z = -1599
  flight.fly()
  flight.advance(0.2, cruise)
  expect(flight.returning).toBe(false)

  flight.state.position.z = -3599
  flight.advance(0.1, cruise)
  expect(flight.returning).toBe(true)
  let max = flight.range
  for (let i = 0; i < 150; i++) {
    flight.advance(0.1, cruise)
    max = Math.max(max, flight.range)
  }
  expect(max).toBeLessThan(4000)
  expect(flight.range).toBeLessThan(3400)
  expect(flight.returning).toBe(false)

  const fallback = new Flight(gear, 'air', undefined, 4000)
  fallback.state.position.z = -1599
  fallback.fly()
  fallback.advance(0.1, cruise)
  expect(fallback.returning).toBe(true)
  let maxFallback = fallback.range
  for (let i = 0; i < 150; i++) {
    fallback.advance(0.1, cruise)
    maxFallback = Math.max(maxFallback, fallback.range)
  }
  expect(maxFallback).toBeLessThan(2000)
  expect(fallback.range).toBeLessThan(1400)
  expect(fallback.returning).toBe(false)
})

test('chase remains continuous and keeps the aircraft framed through a loop', () => {
  const chase = new Chase()
  const position = new Vector3(0, 300, 0)
  const attitude = new Quaternion()
  const right = new Vector3(1, 0, 0)
  const camera = chase.camera
  camera.aspect = 16 / 9
  for (let i = 0; i <= 360; i++) {
    const prev = camera.quaternion.clone()
    attitude.setFromAxisAngle(right, i * Math.PI / 180)
    chase.update(position, attitude, 40, 0, 0, false, 1/60, i === 0)
    camera.updateMatrixWorld()
    if (i) expect(prev.angleTo(camera.quaternion)).toBeLessThan(0.04)
    const projected = position.clone().project(camera)
    expect(projected.y).toBeGreaterThan(-0.5)
    expect(projected.y).toBeLessThan(-0.1)
    expect(projected.x).toBeCloseTo(0)
  }
  chase.update(position.set(0, 3, 0), attitude, 40, 0, -1, false, 1/60, true)
  expect(camera.position.y).toBeGreaterThanOrEqual(2)
})

function taxi() {
  const game = new Flight(gear, 'ground')
  game.fly()
  return game
}

test('idle and restart stay parked tail down, even with stick input', () => {
  const game = taxi()
  const initial = game.state
  for (let i = 0; i < 600; i++) game.advance(1/60, { ...cruise, roll: 1, pitch: 1 })
  expect(game.state).toEqual(initial)
  expect(initial.position.y).toBeCloseTo(gear.height, 2)
  expect(initial.orientation.x).toBeCloseTo(Math.sin(gear.pitch / 2))
  expect(game.wheelAngle).toBe(0)
  game.advance(0.2, { ...cruise, power: 1 })
  game.restart()
  expect(game.state).toEqual(initial)
  expect(game.phase).toBe('Parked')
  expect(game.throttle).toBe(0)
})

test('steer right, brake to a stop and hold still', () => {
  const game = taxi()
  game.throttle = 0.45
  for (let i = 0; i < 20; i++) game.advance(0.1, { ...cruise, roll: 1 })
  expect(game.state.position.x).toBeGreaterThan(0)
  expect(game.phase).toBe('Taxiing')
  expect(game.wheelAngle).toBeLessThan(0)
  for (let i = 0; i < 10; i++) game.advance(0.1, { ...cruise, brake: true })
  expect(game.state.speed).toBe(0)
  expect(game.braking).toBe(true)
})

test('accelerate, raise tail, rotate and climb at identical ticks across frame rates', () => {
  function run(hz: number) {
    const game = taxi()
    for (let i = 0; i < hz * 5; i++) game.advance(1/hz, { ...cruise, power: 1 })
    expect(game.phase).toBe('Takeoff roll')
    expect(game.state.orientation.x).toBeCloseTo(0, 2)
    for (let i = 0; i < hz; i++) game.advance(1/hz, { ...cruise, pitch: 0.18 })
    expect(game.phase).toBe('Airborne')
    expect(game.clearance).toBeGreaterThan(2)
    return game.state
  }
  expect(run(30)).toEqual(run(144))
})

test.each([
  [-0.04, 0, 'Smooth'], [-0.1, 0, 'Acceptable'], [-0.17, 0, 'Hard'],
  [-0.25, 0, 'Crash'], [-0.04, 0.55, 'Crash'],
] as const)('terrain contact at pitch %f bank %f gives %s', (pitch, bank, result) => {
  const game = new Flight(gear)
  game.state = { ...game.state, speed: 24 }
  game.state.position.y = 1.45
  game.state.orientation.setFromAxisAngle(new Vector3(1,0,0), pitch)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), bank))
  game.fly()
  game.advance(0.1, cruise)
  expect(game.landing).toBe(result)
  expect(game.phase).toBe(result === 'Crash' ? 'Crashed' : 'Landing rollout')
})

test('water impact crashes even with a gentle approach', () => {
  const game = new Flight(gear)
  const x = sampleRiverCenterX(0)
  game.state.position.set(x, surface(x, 0) + 1.3, 0)
  game.fly()
  game.advance(1/60, cruise)
  expect(game.mode).toBe('crashed')
})

test('friendly apron requires a complete stop, never a flyover or taxi', () => {
  const game = taxi()
  const air = new Flight(gear)
  air.state.position.x = -60
  air.state.position.z = 0
  expect(air.serviceEligible).toBe(false)
  expect(game.serviceEligible).toBe(false)
  game.state.position.set(-60, gear.height, 0)
  game.throttle = 0.3
  game.advance(0.2, cruise)
  expect(game.serviceEligible).toBe(false)
  game.throttle = 0
  game.advance(0.2, { ...cruise, brake: true })
  expect(game.serviceEligible).toBe(true)
})

test('a controlled farmland landing settles without bouncing on a held stick', () => {
  const game = new Flight(gear)
  game.state = { ...game.state, speed: 25 }
  game.state.position.set(90, surface(90, 200) + 1.4, 200)
  game.state.orientation.setFromAxisAngle(new Vector3(1,0,0), -0.04)
  game.throttle = 0
  game.fly()
  game.advance(0.1, cruise)
  expect(game.phase).toBe('Landing rollout')
  game.advance(0.2, { ...cruise, pitch: 1 })
  expect(game.phase).toBe('Landing rollout')
})

test('early back pressure cannot lift off below rotation speed', () => {
  const game = taxi()
  for (let i = 0; i < 300; i++) game.advance(1/60, { ...cruise, power: 1, pitch: 1 })
  expect(game.phase).toBe('Takeoff roll')
  expect(game.state.speed).toBeLessThan(21)
})

test('landing aid levels near the runway and yields to manual bank input', () => {
  function run(assist: boolean, roll: number, x: number) {
    const game = new Flight(gear)
    game.leveling = false
    game.assist = assist
    game.state.position.x = x
    game.state.orientation.setFromAxisAngle(new Vector3(0, 0, 1), 0.2)
    game.fly()
    game.advance(0.2, { ...cruise, roll })
    return game.state.orientation.z
  }
  expect(run(true, 0, 0)).toBeLessThan(run(false, 0, 0))
  expect(run(true, -0.4, 0)).toBe(run(false, -0.4, 0))
  expect(run(true, 0, 1200)).toBe(run(false, 0, 1200))
})

test('ground controls map brake and aid on keyboard and standard pads', () => {
  const tuning = { sensitivity: 1, deadZone: 0.14 }
  const keys = readControls({ status: 'disconnected' }, new Set(['ShiftRight', 'KeyG']), tuning)
  const pad = readControls({
    status: 'connected', index: 0, mapping: 'standard', axes: [],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: [6,13].includes(i), touched: false, value: 0 })),
  }, new Set(), tuning)
  for (const controls of [pad, keys]) expect(controls).toMatchObject({ brake: true, assist: true })
})
