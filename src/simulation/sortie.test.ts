import { expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createEnemySpawnState, FirstContactEncounter } from '../flight/encounter'
import { surface } from '../flight/ground'
import { createFlightState } from '../physics/flight'
import { Sortie, station, type Aircraft, type Spawn } from './sortie'

const flat = () => 0
const level = { flight: { roll: 0, pitch: 0, throttle: 0.64 }, trigger: false }
const up = new Vector3(0, 1, 0)

function spec(id: string, x = 0, z = 0, team = 'RFC'): Spawn {
  const state = createFlightState()
  state.position.set(x, 300, z)
  return { id, pilotId: 'pilot-' + id, state, team, seed: 91, difficulty: 'Regular',
    model: team === 'RFC' ? 'camel' : 'dr1' }
}

it('matches First Contact flight, behavior and fire tick by tick', () => {
  const s = new Sortie(flat)
  const player = s.spawn(spec('camel-1', 0, 210))
  const duel = new FirstContactEncounter({ enabled: true, terrain: flat,
    playerSpawn: player.state, difficulty: 'Regular' })
  const enemy = s.spawn({ ...spec('dr1-1', 0, 0, 'DE'), combatSeed: 1918,
    state: createEnemySpawnState(player.state, flat) })
  const manual = new Map([[player.id, level]])
  for (let i = 0; i < 1800; i++) {
    s.step(manual)
    duel.stepTick(player.previous, player.state, flat)
    expect(enemy.state).toEqual(duel.enemyState)
    expect(enemy.pilot.behavior).toBe(duel.behavior)
    expect(enemy.trigger).toBe(duel.triggering)
    expect(s.metrics.shots).toBe(duel.shotsFired)
    expect(s.metrics.hits).toBe(duel.hitsOnPlayer)
  }
  expect(s.metrics.shots).toBeGreaterThan(0)
})

it('coordinates attacks, respects occlusion and replaces lost assignments', () => {
  let ridge = false
  const s = new Sortie((_, z) => ridge && z < -180 && z > -220 ? 600 : 0)
  const a = s.spawn(spec('a'))
  const wing = s.spawn(spec('b', 60))
  const c = s.spawn(spec('c', 0, -350, 'DE'))
  s.spawn(spec('d', 70, -350, 'DE'))
  s.step()
  expect([a.targetId, wing.targetId]).toEqual(['c', 'd'])
  s.command('b', { kind: 'attack-my-target', targetId: 'c' })
  s.step()
  expect(wing.targetId).toBe('c')
  ridge = true
  for (let i = 0; i < 13; i++) s.step()
  expect(wing.contacts).toEqual([])
  expect(wing.trigger).toBe(false)
  ridge = false
  c.damage.recordGroundImpact()
  s.step()
  expect(wing.status).toBe('lost-assignment')
  expect(a.targetId).toBe('d')
  for (const kind of ['protect', 'help-me', 'cover-me'] as const) {
    s.command('b', { kind, allyId: 'a' })
    s.step()
    expect(wing.targetId).toBe('d')
  }
  s.command('b', { kind: 'form-up' })
  a.damage.recordGroundImpact()
  s.step()
  expect(wing.leaderId).toBe('b')
  expect(wing.targetId).toBeNull()
  for (const kind of ['disengage', 'return-to-base', 'engage-freely'] as const) {
    s.command('b', { kind })
    s.step()
    expect(wing.status).toBe(kind === 'disengage' ? 'disengaging' :
      kind === 'return-to-base' ? 'returning' : 'engaging')
  }
  s.remove('d')
  s.step()
  expect(wing.contacts).toEqual([])
})

function weaken(a: Aircraft, damage: number) {
  a.damage.applyDamageEvent({ tick: 0, timeSeconds: 0, shooterId: 'test', shooterTeam: 'test',
    targetId: a.id, targetTeam: a.team, projectileId: 0, gun: 'left', tracer: false,
    position: a.state.position, shooterPosition: a.state.position, damage, fraction: 0 },
  a.state.position, a.state.orientation, 'structure')
}

it('resolves simultaneous kills, pause, removal and replay without stale rounds', () => {
  const s = new Sortie(flat)
  const firing = { ...level, trigger: true }
  const controls = new Map([['a', firing], ['b', firing]])
  function replay() {
    const a = s.spawn(spec('a'))
    const other = spec('b', 0, -80, 'DE')
    other.state.orientation.setFromAxisAngle(up, Math.PI)
    const b = s.spawn(other)
    weaken(a, 68)
    weaken(b, 68)
    s.step(controls)
    expect(a.guns.projectiles).toHaveLength(2)
    s.paused = true
    s.step(controls)
    expect(s.tick).toBe(1)
    s.paused = false
    for (let i = 0; i < 10 && !s.metrics.losses; i++) s.step(controls)
    expect(s.metrics.losses).toBe(2)
    expect([a.lastHitBy, b.lastHitBy]).toEqual(['b', 'a'])
    s.remove('a')
    expect(() => s.spawn(spec('a'))).toThrow()
    return JSON.stringify([s.metrics, s.hits])
  }
  const first = replay()
  s.reset()
  expect(s.aircraft.size).toBe(0)
  expect(s.hits).toHaveLength(0)
  expect(replay()).toBe(first)
})

it('allies intercept crossfire and severe damage overrides attack', () => {
  const s = new Sortie(flat)
  s.spawn(spec('a'))
  const wing = s.spawn(spec('wing', 0, -60))
  const enemy = s.spawn(spec('enemy', 0, -120, 'DE'))
  weaken(enemy, 55)
  for (let i = 0; i < 6; i++) s.step(new Map([['a', { ...level, trigger: true }]]))
  expect(wing.lastHitBy).toBe('a')
  expect(enemy.lastHitBy).toBeNull()
  expect(enemy.status).toBe('retreating')
})

it('predicts a head-on conflict and prioritizes low terrain recovery', () => {
  const s = new Sortie(flat)
  const a = s.spawn(spec('a'))
  const b = spec('b', 0, -145)
  b.state.orientation.setFromAxisAngle(up, Math.PI)
  s.spawn(b)
  s.step()
  expect(a.avoiding).toBe(true)
  for (let i = 0; i < 140; i++) s.step()
  expect(s.metrics.collisions).toBe(0)
  const low = spec('low', 200)
  low.state.position.y = 30
  const plane = s.spawn(low)
  for (let i = 0; i < 120; i++) s.step()
  expect(plane.state.position.y).toBeGreaterThan(40)
})

it.each(['v', 'echelon-left', 'echelon-right', 'line-abreast', 'trail'] as const)(
  'joins %s from behind using bounded flight steps', shape => {
    const s = new Sortie(flat)
    const layout = { shape, spacing: 55 }
    s.formation('RFC', layout)
    const lead = s.spawn(spec('a'))
    const slot = station(lead.state, 2, layout)
    s.spawn(spec('b', -140, 120))
    const wing = s.spawn(spec('c', slot.x + 30, slot.z + 60))
    for (let i = 0; i < 1800; i++) {
      s.step()
      expect(wing.previous.position.distanceTo(wing.state.position)).toBeLessThan(1)
    }
    expect(wing.stationError).toBeLessThan(5)
    expect(Math.abs(wing.state.speed - lead.state.speed)).toBeLessThan(1)
  })

function exercise(size: number, terrain: typeof surface = flat) {
  const s = new Sortie(terrain, { x: 0, z: 0, radius: 3500 })
  const layout = { shape: 'v', spacing: 60 } as const
  for (const team of ['RFC', 'DE']) {
    const direction = team === 'RFC' ? 1 : -1
    const lead = spec(team, 25 * direction, 1600 * direction, team)
    if (direction < 0) lead.state.orientation.setFromAxisAngle(up, Math.PI)
    for (let i = 0; i < size; i++) {
      const member = spec(team + i, 0, 0, team)
      member.state.orientation.copy(lead.state.orientation)
      member.state.position.copy(station(lead.state, i, layout))
      if (i) member.state.position.z += 45 * direction
      s.spawn({ ...member, seed: 91 + i + (direction < 0 ? 100 : 0) })
    }
  }
  let error = 0, samples = 0
  const start = performance.now()
  for (let tick = 0; tick < 7200; tick++) {
    s.step()
    if (tick >= 1200 && tick < 1440) {
      for (const a of s.aircraft.values()) {
        if (a.stationError !== null) {
          error += a.stationError
          samples++
        }
      }
    }
  }
  const ms = (performance.now() - start) / s.tick
  const result = { ...s.metrics, meanError: samples ? error / samples : null }
  console.log({ size, ms, ...result })
  return result
}

it('replays a seeded 2v2', () => {
  const result = exercise(2)
  expect(result.shots).toBeGreaterThan(0)
  expect(result.meanError).toBeLessThan(5)
  expect(exercise(2)).toEqual(result)
}, 30000)

it.runIf(process.env.C10_BENCH)('measures 120 seconds at each scale', () => {
  for (const n of [1, 2, 4, 8]) exercise(n, surface)
}, 60000)

it('rejects ambiguous identities and bounds an entire sortie including removals', () => {
  const s = new Sortie(flat)
  s.spawn(spec('0'))
  expect(() => s.spawn({ ...spec('1'), pilotId: 'pilot-0' })).toThrow()
  expect(() => s.formation('RFC', { shape: 'v', spacing: NaN })).toThrow()
  for (let i = 1; i < 32; i++) {
    s.remove(String(i - 1))
    s.spawn(spec(String(i)))
  }
  expect(() => s.spawn(spec('overflow'))).toThrow()
  expect(s.command('missing', { kind: 'form-up' })).toBe(false)
})

it('rotates slots with the leader and responds to a layout change', () => {
  const s = new Sortie(flat)
  const leader = spec('leader')
  leader.state.orientation.setFromAxisAngle(up, -Math.PI / 2)
  const a = s.spawn(leader)
  const b = s.spawn(spec('wing', 0, -50))
  s.formation('RFC', { shape: 'line-abreast', spacing: 50 })
  s.step()
  expect(b.status).toBe('holding')
  s.formation('RFC', { shape: 'trail', spacing: 80 })
  s.step()
  expect(b.status).toBe('forming')
  for (let i = 0; i < 2100; i++) s.step()
  expect(b.stationError).toBeLessThan(5)
  expect(a.velocity.angleTo(b.velocity)).toBeLessThan(0.02)
})

it('keeps rounds in flight after shooter loss and counts each loss once', () => {
  const s = new Sortie(flat)
  const shooter = s.spawn(spec('shooter'))
  const target = s.spawn(spec('target', 0, -100, 'DE'))
  s.step(new Map([[shooter.id, { ...level, trigger: true }]]))
  shooter.damage.recordGroundImpact()
  for (let i = 0; i < 12; i++) s.step()
  expect(shooter.guns.projectiles).toHaveLength(0)
  expect(target.lastHitBy).toBe(shooter.id)
  expect(s.metrics).toMatchObject({ shots: 2, hits: 2, losses: 1 })
})

it('waits for a fresh delayed observation after switching opponents', () => {
  const s = new Sortie(flat)
  const a = s.spawn(spec('a'))
  s.spawn(spec('c', 0, -250, 'DE'))
  s.spawn(spec('d', 40, -250, 'DE'))
  const manual = new Map([['c', level], ['d', level]])
  s.command('a', { kind: 'attack-my-target', targetId: 'c' })
  for (let i = 0; i < 100; i++) s.step(manual)
  expect(a.pilot.behavior).toBe('attack')
  s.command('a', { kind: 'attack-my-target', targetId: 'd' })
  for (let i = 0; i < 21; i++) {
    s.step(manual)
    expect(a.targetId).toBe('d')
    expect(a.trigger).toBe(false)
    expect(a.pilot.behavior).not.toBe('attack')
  }
})
