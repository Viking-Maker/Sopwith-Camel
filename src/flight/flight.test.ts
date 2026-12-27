import { expect, test } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { Flight, surface } from './simulation'
import { readControls } from './input'
import { Chase } from './camera'

const cruise = { power: 0, roll: 0, pitch: 0, boost: false }

test('spawn is level above Vert Galant and remains still until activated', () => {
  const flight = new Flight()
  flight.advance(1, cruise)
  expect(flight.state.position.toArray()).toEqual([0, 300, 210])
  expect(flight.telemetry.velocity.toArray()).toEqual([0, 0, -40])
  expect(flight.throttle).toBe(0.64)
  expect(flight.clearance).toBe(300)
})

test('fixed ticks match at 30 and 144 Hz and long frames are bounded', () => {
  function run(hz: number) {
    const flight = new Flight()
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

test('boost expires even while held', () => {
  const flight = new Flight()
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
  const flight = new Flight()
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
  const flight = new Flight()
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

test('automatic turn stays inside the sector and returns control', () => {
  const flight = new Flight()
  flight.state.position.z = -1599
  flight.fly()
  flight.advance(0.1, cruise)
  expect(flight.returning).toBe(true)
  let max = flight.range
  for (let i = 0; i < 150; i++) {
    flight.advance(0.1, cruise)
    max = Math.max(max, flight.range)
  }
  expect(max).toBeLessThan(2000)
  expect(flight.range).toBeLessThan(1400)
  expect(flight.returning).toBe(false)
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
