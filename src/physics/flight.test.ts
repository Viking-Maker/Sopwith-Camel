import { expect, test } from 'vitest'
import { Vector3 } from 'three'
import {
  createFlightState, flightTelemetry, sopwithCamel, stepFlight, STEP_SECONDS,
  type FlightInput, type FlightState,
} from './flight'

const cruise = { throttle: 0.64, pitch: 0, roll: 0 }
const manual = { ...sopwithCamel, leveling: 0 }
const right = new Vector3(1, 0, 0)
const forward = new Vector3(0, 0, -1)

function fly(state: FlightState, ticks: number, input: FlightInput = cruise, config = sopwithCamel) {
  for (let i = 0; i < ticks; i++) state = stepFlight(state, input, config)
  return state
}

test('trim holds altitude and covers 400 metres in ten seconds without mutating the seed', () => {
  const start = createFlightState()
  const end = fly(start, 600)
  expect(STEP_SECONDS).toBe(1 / 60)
  expect(end.position.distanceTo(new Vector3(0, 0, -400))).toBeLessThan(1e-8)
  expect(start).toEqual(createFlightState())
  expect(end.orientation).not.toBe(start.orientation)
})

test('full throttle accelerates to drag-limited speed and idle slows down', () => {
  const fast = fly(createFlightState(30), 1800, { ...cruise, throttle: 1 })
  expect(fast.speed).toBeCloseTo(50, 1)
  expect(fly(fast, 120, { ...cruise, throttle: 0 }).speed).toBeLessThan(42)
})

test.each([-1, 1])('roll %i produces a coordinated turn with a small speed cost', sign => {
  const bank = fly(createFlightState(), 18, { ...cruise, roll: sign }, manual)
  const turn = fly(bank, 120, cruise, manual)
  const straight = fly(createFlightState(), 138, { ...cruise, roll: sign }, { ...manual, turnAssist: 0 })
  expect(turn.position.x * sign).toBeGreaterThan(10)
  expect(flightTelemetry(turn).velocity.x * sign).toBeGreaterThan(10)
  expect(turn.speed).toBeLessThan(40)
  expect(turn.position.y).toBeCloseTo(0)
  expect(straight.position.x).toBeCloseTo(0)
})

test('leveling removes bank after release and response controls pitch onset', () => {
  const bank = fly(createFlightState(), 18, { ...cruise, roll: 1 })
  const leveled = fly(bank, 180)
  expect(right.clone().applyQuaternion(leveled.orientation).y).toBeCloseTo(0, 2)
  expect(right.clone().applyQuaternion(fly(bank, 180, cruise, manual).orientation).y).toBeLessThan(-0.6)
  const pull = { ...cruise, pitch: 1 }
  const slow = stepFlight(bank, pull, { ...sopwithCamel, response: 2 })
  expect(slow.pitchRate).toBeLessThan(stepFlight(bank, pull).pitchRate)
})

test.each([-1, 1])('pitch %i trades airspeed and altitude', pitch => {
  const data = flightTelemetry(fly(createFlightState(), 45, { ...cruise, pitch }))
  expect(data.altitude * pitch).toBeGreaterThan(8)
  expect(data.climbRate * pitch).toBeGreaterThan(20)
  expect((40 - data.airspeed) * pitch).toBeGreaterThan(2)
})

test('soft stall lowers the nose and recovers at cruise power', () => {
  const start = createFlightState(4)
  expect(flightTelemetry(start).stalled).toBe(true)
  const dropping = fly(start, 60)
  expect(flightTelemetry(dropping).climbRate).toBeLessThan(-3)
  const recovered = flightTelemetry(fly(dropping, 540))
  expect(recovered.stalled).toBe(false)
  expect(recovered.airspeed).toBeGreaterThan(35)
  expect(Math.abs(recovered.climbRate)).toBeLessThan(0.2)
})

test('a stalled vertical climb can tip over even at zero airspeed', () => {
  const start = createFlightState(0)
  start.orientation.setFromAxisAngle(right, Math.PI / 2)
  expect(fly(start, 600).speed).toBeGreaterThan(sopwithCamel.stallSpeed)
})

test('inverted trim stays inverted without drifting', () => {
  const start = createFlightState()
  start.orientation.setFromAxisAngle(forward, Math.PI)
  const data = flightTelemetry(fly(start, 1800))
  expect(data.inverted).toBe(true)
  expect(data.altitude).toBeCloseTo(0)
  expect(data.velocity.z).toBeCloseTo(-40)
})

test('a continuous pull passes both verticals and returns upright', () => {
  const pull = { ...cruise, pitch: 1 }
  const top = fly(createFlightState(), 136, pull)
  expect(flightTelemetry(top).inverted).toBe(true)
  expect(flightTelemetry(top).velocity.z).toBeGreaterThan(25)
  expect(top.position.y).toBeGreaterThan(40)
  const bottom = flightTelemetry(fly(top, 130, pull))
  expect(bottom.inverted).toBe(false)
  expect(bottom.velocity.z).toBeLessThan(-35)
  expect(bottom.altitude).toBeLessThan(10)
})

function trace(ticks: number) {
  let state = createFlightState()
  for (let i = 0; i < ticks; i++) {
    state = stepFlight(state, {
      pitch: Math.sin(i / 70), roll: Math.cos(i / 113), throttle: (i % 600) / 600,
    })
    if (i % 600 === 0) {
      expect(state.orientation.length()).toBeCloseTo(1, 12)
      expect(state.speed).toBeGreaterThanOrEqual(0)
      expect(state.speed).toBeLessThan(80)
      expect(Number.isFinite(state.position.length())).toBe(true)
    }
  }
  return state
}

test('replaying a mixed control trace yields exactly the same state', () => {
  expect(trace(3600)).toEqual(trace(3600))
})

test('one simulated hour stays finite with normalized quaternions', () => {
  expect(trace(60 * 60 * 60).orientation.length()).toBeCloseTo(1, 12)
})
