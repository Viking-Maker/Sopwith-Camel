import { expect, it } from 'vitest'
import { Combat, type FireInput, type Target, type Tuning } from './index'
import { STEP_SECONDS } from '../physics/flight'

const point = (x = 0, y = 0, z = 0) => ({ x, y, z })
const fire: FireInput = {
  position: point(), orientation: { ...point(), w: 1 }, velocity: point(),
  muzzles: { left: point(-0.125), right: point(0.125) }, trigger: true,
}
const idle = { ...fire, trigger: false }
function guns(tuning: Partial<Tuning> = {}) {
  return new Combat('me', 'RFC', { speed: 600, drop: 0, dispersionRadians: 0, ...tuning })
}
function target(id: string, z: number): Target {
  return { id, team: 'other', start: point(0, 0, z), end: point(0, 0, z), radius: 1 }
}

it('fires synchronized pairs at fractional cadence and counts tracers across guns', () => {
  const g = guns({ volleysPerSecond: 7 })
  const tracers = []
  let count = 0
  for (let i = 0; i < 60; i++) {
    g.step(fire, [])
    if (!g.shots.length) continue
    expect(g.shots.map(s => s.gun)).toEqual(['left', 'right'])
    expect(g.shots.map(s => s.position.x)).toEqual([-0.125, 0.125])
    tracers.push(...g.shots.filter(s => s.tracer).map(s => s.projectileId))
    count++
  }
  expect(count).toBe(7)
  expect(tracers).toEqual([5, 10])
})

it('rotates local origins and aim, inherits velocity and integrates drop', () => {
  const g = guns({ drop: 6 })
  g.step({ ...fire, position: point(3), orientation: { ...point(0, 1), w: 0 },
    direction: point(1), velocity: point(0, 0, 60) }, [])
  expect(g.shots[0]?.position.x).toBe(3.125)
  expect(g.shots[0]?.velocity).toEqual(point(-600, 0, 60))
  expect(g.projectiles[0]?.position.y).toBeCloseTo(-3 * STEP_SECONDS ** 2, 8)
  expect(g.projectiles[0]?.position.z).toBe(1)
})

it('stops on release without bypassing cadence, cools and recovers while held', () => {
  const g = guns()
  for (let i = 0; i < 7; i++) g.step(fire, [])
  const heat = g.heat
  g.step(idle, [])
  expect(g.heat).toBeLessThan(heat)
  g.step(fire, [])
  expect(g.shots).toHaveLength(0)
  g.reset()
  for (let i = 0; i < 300; i++) g.step(fire, [])
  expect(g.heat).toBe(1)
  expect(g.overheated).toBe(true)
  for (let i = 0; i < 103; i++) {
    g.step(fire, [])
    expect(g.shots).toHaveLength(0)
  }
  expect(g.canFire).toBe(true)
  g.step(fire, [])
  expect(g.shots).toHaveLength(2)
})

it('clips both lifetime and range without hitting beyond expiry', () => {
  for (const tuning of [{ lifetime: 0.025 }, { range: 15 }]) {
    const g = guns(tuning)
    g.step(fire, [])
    expect(g.projectiles).toHaveLength(2)
    g.step(idle, [target('far', -17)])
    expect(g.impacts).toHaveLength(0)
    expect(g.projectiles).toHaveLength(0)
  }
})

it('intercepts a crossing sphere between samples only at matching times', () => {
  const g = guns({ speed: 6000 })
  const crossing = { ...target('cross', -50), start: point(-20, 0, -50), end: point(20, 0, -50) }
  g.step(fire, [{ ...crossing, id: 'early', start: point(-2, 0, -50) }, crossing])
  expect(g.impacts.map(h => h.targetId)).toEqual(['cross', 'cross'])
})

it('excludes shooter, chooses nearest thin target and consumes each round once', () => {
  const g = guns({ speed: 6000 })
  const targets = [target('me', 0), target('far', -90), { ...target('near', -20), radius: 0.2 }]
  g.step(fire, targets)
  expect(g.impacts).toHaveLength(2)
  expect(g.impacts[0]).toMatchObject({ targetId: 'near', projectileId: 1, damage: 10, targetTeam: 'other' })
  expect(g.impacts[0]?.position.z).toBeCloseTo(-19.844)
  g.step(idle, targets)
  expect(g.impacts).toHaveLength(0)
  expect(g.projectiles).toHaveLength(0)
})

it('resolves an interior ridge before a farther target and after a nearer one', () => {
  const g = guns()
  const ridge = (_x: number, z: number) => 2 - Math.abs(z + 6)
  g.step(fire, [target('far', -9)], ridge)
  expect(g.impacts[0]?.position.z).toBeCloseTo(-4)
  expect(g.impacts[0]?.targetId).toBeNull()
  g.reset()
  g.step(fire, [target('near', -3)], ridge)
  expect(g.impacts[0]?.targetId).toBe('near')
})

it('resets events, heat, rounds, identifiers and seeded dispersion', () => {
  const g = new Combat('me', 'RFC', {}, 42)
  g.step(fire, [])
  const first = structuredClone(g.shots)
  expect(first[0]?.velocity.x).not.toBe(0)
  g.reset()
  expect([g.heat, g.shots.length, g.projectiles.length, g.impacts.length]).toEqual([0, 0, 0, 0])
  g.step(fire, [])
  expect(g.shots).toEqual(first)
})

it('replays identical fixed inputs at 30, 60 and 144 render Hz', () => {
  function run(fps: number) {
    const g = new Combat('me', 'RFC')
    let ticks = 0
    for (let frame = 1; frame <= fps * 4; frame++) {
      while (ticks < Math.floor(frame / (fps * STEP_SECONDS))) {
        g.step(ticks++ % 40 < 30 ? fire : idle, [])
      }
    }
    return [g.heat, g.projectiles]
  }
  expect(run(30)).toEqual(run(60))
  expect(run(144)).toEqual(run(60))
})

it('bounds live rounds and tick events during sustained fire', () => {
  const g = guns({ capacity: 5, volleysPerSecond: 60, heatPerSecond: 0 })
  let peak = 0
  for (let i = 0; i < 10000; i++) {
    g.step(fire, [])
    peak = Math.max(peak, g.projectiles.length, g.shots.length)
  }
  expect(peak).toBe(4)
})

it('keeps a released trigger silent beyond the next scheduled volley', () => {
  const g = guns()
  g.step(fire, [])
  for (let i = 0; i < 15; i++) {
    g.step(idle, [])
    expect(g.shots).toHaveLength(0)
  }
  expect(g.heat).toBe(0)
  expect(g.canFire).toBe(true)
})

it('handles initial overlap and exact co-motion without dividing by zero', () => {
  const g = guns()
  g.step(fire, [
    { ...target('ahead', -2), end: point(0, 0, -12) },
    { ...target('inside', 0), end: point(0, 0, -10) },
  ])
  expect(g.impacts[0]).toMatchObject({ targetId: 'inside', fraction: 0 })
  g.reset()
  expect(g.impacts).toHaveLength(0)
})

it('stops heating when storage blocks a scheduled volley', () => {
  const g = guns({ capacity: 2, volleysPerSecond: 60 })
  g.step(fire, [])
  const heat = g.heat
  g.step(fire, [])
  expect(g.shots).toHaveLength(0)
  expect(g.heat).toBeLessThan(heat)
})
