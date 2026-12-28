import { expect, test } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { Combat } from '../combat'
import { createSopwithCamel } from '../aircraft'
import { readGear } from '../flight/ground'
import { Flight } from '../flight/simulation'
import { STEP_SECONDS } from '../physics/flight'
import { WESTERN_FRONT_AIRFIELD } from '../world/terrain'
import { AirfieldService, type Airframe, type Field, type Observation, type Service } from './airfield'

const home: Field = { ...WESTERN_FRONT_AIRFIELD, facility: 'operational' }
const fields: Field[] = [home, { ...home, id: 'remote' }, { ...home, faction: 'central', id: 'enemy' }]
const a: Airframe = { id: 'A', model: 'camel', faction: 'allied', location: { pilotId: 'one' },
  fuel: 0.25, stores: 0.5 }
const spare: Airframe = { ...a, id: 'B', location: { fieldId: home.id } }
const swap = { kind: 'switch', targetId: 'B' } as const

function setup() {
  const service = new AirfieldService(fields, [a, spare,
    { ...a, id: 'C', location: { pilotId: 'two' } },
    { ...spare, id: 'D', location: { fieldId: 'remote' } },
    { ...spare, id: 'E', faction: 'central' }, { ...spare, id: 'F', fuel: 0 }])
  const damage = service.damageFor('A')!
  const position = new Vector3(-60, 1.4, 0)
  const flight: Observation = { damage, phase: 'Parked', landing: 'Smooth', throttle: 0, boosting: false,
    state: { position, speed: 0 } }
  const flights = new Map([['A', flight], ['C', { ...flight, damage: service.damageFor('C') }]])
  function start(action: Service) { return service.request('one', 'A', home.id, flight, action) }
  function advance(ticks: number) {
    return Array.from({ length: ticks }, () => service.step(flights)).flat()
  }
  function hit(component: 'pilot' | 'engine', amount = 10) {
    return damage.applyDamageEvent({ tick: 1, timeSeconds: STEP_SECONDS, shooterId: 'enemy',
      projectileId: 1, shooterTeam: 'central', targetTeam: 'allied', targetId: 'A', gun: 'left',
      fraction: 0, damage: amount, position, shooterPosition: position, tracer: false },
    position, new Quaternion(), component)
  }
  return { service, flight, flights, start, advance, hit, damage }
}

test('identities, assignments and supply fractions are validated and snapshots are detached', () => {
  for (const invalid of [a, { ...a, id: 'X' }, { ...spare, fuel: NaN },
    { ...spare, location: { fieldId: 'absent' } }]) {
    expect(() => new AirfieldService(fields, [a, invalid])).toThrow()
  }
  expect(() => new AirfieldService([home, home], [])).toThrow()
  const { service, start } = setup()
  start(swap)
  const snapshot = service.snapshot()
  snapshot.aircraft[0]!.location = { fieldId: home.id }
  snapshot.jobs[0]!.action = { kind: 'repair' }
  expect(service.snapshot().aircraft[1]!.reservedBy).toBe('one')
  expect(service.snapshot().aircraft[0]!.location).toEqual(a.location)
})

test('a real landing and full stop on the friendly apron permit service', () => {
  const { service, damage } = setup()
  const plane = createSopwithCamel({ detailLevel: 'low' })
  const flight = new Flight(readGear(plane), 'air', damage)
  plane.dispose()
  flight.state = { ...flight.state, speed: 25 }
  flight.state.position.set(-60, 1.4, 85)
  flight.state.orientation.setFromAxisAngle(new Vector3(1, 0, 0), -0.04)
  flight.throttle = 0
  flight.fly()
  const check = () => service.blocked('one', 'A', home.id, flight, swap)
  expect(check()).toBe('not-landed')
  const controls = { power: 0, roll: 0, pitch: 0, boost: false, brake: true }
  flight.advance(0.1, controls)
  expect(flight.phase).toBe('Landing rollout')
  expect(check()).toBe('not-landed')
  for (let i = 0; i < 600 && !flight.serviceEligible; i++) flight.advance(STEP_SECONDS, controls)
  expect(check()).toBeNull()
})

test('reject stale bindings, wrong ownership, missing landing, throttle, motion and wrong field', () => {
  const { service, flight, start } = setup()
  expect(service.request('two', 'A', home.id, flight, swap)).toBe('wrong-pilot')
  expect(service.request('one', 'A', 'enemy', flight, swap)).toBe('hostile')
  for (const targetId of ['A', 'C', 'D', 'E', 'F', 'unknown']) {
    expect(start({ kind: 'switch', targetId })).toBe('unavailable')
  }
  for (const patch of [{ damage: undefined }, { landing: undefined }, { landing: 'Crash' },
    { phase: 'Airborne' }, { throttle: 0.01 }, { boosting: true }] as const) {
    expect(service.request('one', 'A', home.id, { ...flight, ...patch }, swap)).toBeTruthy()
  }
  flight.state = { ...flight.state, speed: 0.001 }
  expect(start(swap)).toBe('not-stopped')
  flight.state = { ...flight.state, speed: 0 }
  flight.state.position.x = 0
  expect(start(swap)).toBe('outside-zone')
})

test.each([[10, 300], [30, 900], [50, 1800]])('repair damage %i at exactly %i ticks', (amount, ticks) => {
  const { start, advance, hit, damage } = setup()
  hit('engine', amount)
  expect(start({ kind: 'repair' })).toBeNull()
  expect(advance(ticks - 1)).toEqual([])
  expect(damage.state.engine).toBeLessThan(1)
  expect(advance(1)).toMatchObject([{ result: 'completed' }])
  expect(damage.state.engine).toBe(1)
  expect(hit('engine', amount)).toBeNull()
  expect(start({ kind: 'repair' })).toBe('not-needed')
})

test('repair, pilot care, stores and fuel are independent', () => {
  const { start, service, advance, hit, damage } = setup()
  hit('pilot')
  start({ kind: 'repair' })
  advance(300)
  expect(damage.state.structure).toBe(1)
  expect(damage.state.pilot).toBeLessThan(1)
  start({ kind: 'treat' })
  advance(599)
  expect(damage.state.pilot).toBeLessThan(1)
  advance(1)
  expect(damage.state.pilot).toBe(1)
  expect(service.expend('A', 0.125, 0.25)).toBe(true)
  expect(service.expend('A', 1, 1)).toBe(false)
  start({ kind: 'rearm' })
  advance(180)
  expect(service.snapshot().aircraft[0]).toMatchObject({ fuel: 0.125, stores: 1 })
  start({ kind: 'refuel' })
  advance(180)
  expect(service.snapshot().aircraft[0]).toMatchObject({ fuel: 1, stores: 1 })
})

test('one reservation wins, cancellation releases it and switching carries only the pilot', () => {
  const { start, service, flights, advance, hit, damage } = setup()
  hit('pilot')
  const health = damage.state.pilot
  const other = () => service.request('two', 'C', home.id, flights.get('C')!, swap)
  expect(start(swap)).toBeNull()
  expect(start(swap)).toBe('busy')
  expect(other()).toBe('unavailable')
  expect(service.cancel('one')?.result).toBe('interrupted')
  expect(other()).toBeNull()
  service.cancel('two')
  start(swap)
  advance(179)
  expect(service.snapshot().aircraft[1]!.availability).toBe('reserved')
  expect(advance(1)).toMatchObject([{ result: 'completed', action: swap }])
  expect(service.snapshot().aircraft.slice(0, 2)).toMatchObject([
    { availability: 'needs-repair', location: spare.location },
    { availability: 'assigned', location: a.location, damage: { condition: { pilot: health, structure: 1 } } },
  ])
  expect(start(swap)).toBe('wrong-pilot')
  expect(other()).toBe('unavailable')
})

test('facility damage halves work immediately and destruction cancels without partial credit', () => {
  const { service, start, advance } = setup()
  start({ kind: 'refuel' })
  advance(100)
  service.setFacility(home.id, 'damaged')
  advance(159)
  expect(service.snapshot().aircraft[0]!.fuel).toBe(a.fuel)
  expect(advance(1)).toMatchObject([{ result: 'completed' }])
  start(swap)
  advance(359)
  expect(service.setFacility(home.id, 'destroyed')).toMatchObject([{ reason: 'destroyed' }])
  expect(start(swap)).toBe('destroyed')
  expect(service.snapshot().aircraft[1]!.availability).toBe('stranded')
  service.setFacility(home.id, 'operational')
  expect(start(swap)).toBeNull()
  expect(advance(179)).toEqual([])
})

test('movement, absent flight, loss of reserved spare and loss of source release claims', () => {
  const { service, start, flight, advance, damage } = setup()
  start(swap)
  flight.throttle = 0.1
  expect(advance(1)).toMatchObject([{ reason: 'not-stopped' }])
  flight.throttle = 0
  start(swap)
  expect(service.step(new Map())).toMatchObject([{ reason: 'missing-flight' }])
  start(swap)
  service.damageFor('B')!.recordGroundImpact()
  expect(advance(1)).toMatchObject([{ reason: 'unavailable' }])
  expect(start(swap)).toBe('unavailable')
  start({ kind: 'rearm' })
  damage.recordGroundImpact()
  expect(advance(1)).toMatchObject([{ reason: 'lost' }])
  expect(start({ kind: 'repair' })).toBe('lost')
  expect(service.snapshot().aircraft[1]).toMatchObject({ availability: 'lost', reservedBy: null })
})

test('live rounds interrupt the last service tick before supplies are granted', () => {
  const { start, service, flights, flight, damage } = setup()
  const guns = new Combat('enemy', 'central', {}, 91)
  const zero = new Vector3()
  const p = flight.state.position
  const position = p.clone().add(new Vector3(0, 0, 60))
  const orientation = new Quaternion()
  start({ kind: 'refuel' })
  for (let tick = 1; tick <= 180; tick++) {
    guns.step({ position, orientation, velocity: zero, muzzles: { left: zero, right: zero },
      trigger: tick === 176 }, [{ id: 'A', team: 'allied', start: p, end: p, radius: 2 }])
    for (const hit of guns.impacts) {
      damage.applyDamageEvent({ ...hit, shooterTeam: hit.team, targetId: 'A', targetTeam: 'allied',
        shooterPosition: position, timeSeconds: tick * STEP_SECONDS, tick }, p, orientation)
    }
    const events = service.step(flights)
    if (tick < 180) expect(events).toEqual([])
    else expect(events).toMatchObject([{ result: 'interrupted', reason: 'hit' }])
  }
  expect(damage.hitsReceived).toBe(2)
  expect(service.snapshot().aircraft[0]!.fuel).toBe(a.fuel)
})

test('a surviving deadstick landing can be repaired, fatal damage cannot', () => {
  const { damage, start, advance } = setup()
  damage.recordGroundImpact(true)
  expect(start({ kind: 'repair' })).toBeNull()
  expect(advance(1800)).toMatchObject([{ result: 'completed' }])
  expect(damage.isDestroyed).toBe(false)
  expect(damage.state.engine).toBe(1)
  damage.recordGroundImpact()
  expect(start({ kind: 'repair' })).toBe('lost')
})

test('concurrent work is independent and a sound returned aircraft can be claimed once', () => {
  const { service, flights, start, advance } = setup()
  const second = (action: Service) => service.request('two', 'C', home.id, flights.get('C')!, action)
  expect(start(swap)).toBeNull()
  expect(second({ kind: 'refuel' })).toBeNull()
  expect(advance(180)).toHaveLength(2)
  expect(service.snapshot().aircraft[0]).toMatchObject({ availability: 'available', fuel: a.fuel })
  expect(second({ kind: 'switch', targetId: 'A' })).toBeNull()
  expect(advance(180)).toHaveLength(1)
  expect(service.snapshot().aircraft.slice(0, 3).map(frame => frame.location))
    .toEqual([{ pilotId: 'two' }, { pilotId: 'one' }, { fieldId: home.id }])
  expect(advance(1)).toEqual([])
})
