import { expect, it } from 'vitest'
import { surface } from '../flight/ground'
import { createFlightState } from '../physics/flight'
import { CombatSession, aircraftIds as ids } from './combat-session'

const level = { flight: { throttle: 0.64, pitch: 0, roll: 0 }, trigger: false }

function pose(x: number, z: number, y = 300, speed = 40) {
  const state = createFlightState(speed)
  state.position.set(x, y, z)
  return state
}

function airborne() {
  return new CombatSession(surface, {
    continuous: true, friendlyBase: { x: 0, z: 0 }, poses: {
      player: pose(0, 200, 320),
      wingman: pose(300, 400, 240),
      enemyLead: pose(0, -1500, 240),
      enemyWing: pose(120, -1600, 240),
    },
  })
}

it('holds position in a safe non-firing orbit and returns to formation', () => {
  const s = airborne()
  expect(s.command('hold-position')).toBe(true)
  expect(s.aircraft('wingman').order).toEqual({ kind: 'hold-position' })
  const tick0 = s.step(level)!
  expect(tick0.shots.filter(shot => shot.shooterId === ids.wingman)).toHaveLength(0)
  const initialShots = s.aircraft('wingman').stats.shots
  let minClearance = Infinity
  let maxX = -Infinity, minX = Infinity
  for (let i = 0; i < 12 * 60; i++) {
    s.step(level)
    const wing = s.aircraft('wingman')
    expect(wing.damage.destroyed).toBe(false)
    expect(wing.stats.shots).toBe(initialShots)
    minClearance = Math.min(minClearance, wing.state.position.y - surface(wing.state.position.x, wing.state.position.z))
    maxX = Math.max(maxX, wing.state.position.x)
    minX = Math.min(minX, wing.state.position.x)
  }
  expect(minClearance).toBeGreaterThan(60)
  expect(maxX - minX).toBeGreaterThan(100)
  // Repeated input keeps the same orbit and state.
  const before = JSON.stringify(s.aircraft('wingman').state)
  const tick = s.tick
  expect(s.command('hold-position')).toBe(true)
  expect(s.tick).toBe(tick)
  expect(JSON.stringify(s.aircraft('wingman').state)).toBe(before)
  expect(s.command('form-up')).toBe(true)
  s.step(level)
  expect(s.aircraft('wingman').order).toEqual({ kind: 'form-up' })
  for (let i = 0; i < 60; i++) s.step(level)
  expect(s.aircraft('wingman').status === 'forming' || s.aircraft('wingman').status === 'holding').toBe(true)
})

it('circles the airfield without firing and can be replaced by defend airfield', () => {
  const s = airborne()
  expect(s.command('circle-airfield')).toBe(true)
  const initialShots = s.aircraft('wingman').stats.shots
  const start = s.aircraft('wingman').state.position.clone()
  for (let i = 0; i < 8 * 60; i++) {
    s.step(level)
    expect(s.aircraft('wingman').stats.shots).toBe(initialShots)
    expect(s.aircraft('wingman').damage.destroyed).toBe(false)
  }
  const end = s.aircraft('wingman').state.position
  expect(Math.hypot(end.x, end.z)).toBeGreaterThan(150)
  expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThan(80)
  expect(s.command('defend-airfield')).toBe(true)
  expect(s.aircraft('wingman').order).toEqual({ kind: 'defend-airfield' })
})

it('defends the airfield against nearby raiders and ignores distant ones', () => {
  const far = airborne()
  expect(far.command('defend-airfield')).toBe(true)
  const farShots = far.aircraft('wingman').stats.shots
  for (let i = 0; i < 90; i++) far.step(level)
  expect(far.aircraft('wingman').status).toBe('holding')
  expect(far.aircraft('wingman').stats.shots).toBe(farShots)

  const near = new CombatSession(surface, {
    continuous: true, friendlyBase: { x: 0, z: 0 }, poses: {
      player: pose(0, 200, 320),
      wingman: pose(300, 400, 240),
      enemyLead: pose(0, -520, 240),
      enemyWing: pose(120, 80, 240),
    },
  })
  expect(near.command('defend-airfield')).toBe(true)
  for (let i = 0; i < 60; i++) near.step(level)
  expect(near.aircraft('wingman').targetId).not.toBeNull()
  expect(near.aircraft('wingman').status).toBe('engaging')
})

it('breaks off an attack and stops firing', () => {
  const s = new CombatSession(surface, {
    continuous: true, poses: {
      player: pose(0, 200), wingman: pose(0, -60),
      enemyLead: pose(0, -160), enemyWing: pose(100, -160),
    },
  })
  expect(s.command('attack-my-target')).toBe(true)
  for (let i = 0; i < 40; i++) s.step({ ...level, trigger: false })
  expect(s.aircraft('wingman').order?.kind).toBe('attack-my-target')
  expect(s.command('disengage')).toBe(true)
  expect(s.aircraft('wingman').order).toEqual({ kind: 'disengage' })
  const shots = s.aircraft('wingman').stats.shots
  for (let i = 0; i < 30; i++) s.step(level)
  expect(s.aircraft('wingman').status).toBe('disengaging')
  expect(s.aircraft('wingman').stats.shots).toBe(shots)
})

it('rejects new orders while grounded without a departure controller and blocks ground switching', () => {
  const grounded = new CombatSession(surface, {
    continuous: true, poses: {
      player: pose(0, 200),
      wingman: pose(100, -100, 1.1, 0),
      enemyLead: pose(0, -1500),
      enemyWing: pose(100, -1600),
    },
  })
  expect(grounded.command('hold-position')).toBe(false)
  expect(grounded.command('circle-airfield')).toBe(false)
  expect(grounded.command('defend-airfield')).toBe(false)
})
