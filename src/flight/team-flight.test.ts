import { expect, test } from 'vitest'
import { createSopwithCamel } from '../aircraft'
import { CombatSession } from '../simulation/combat-session'
import { readGear, surface } from './ground'
import { Flight } from './simulation'
import { TeamFlight } from './team-flight'

const plane = createSopwithCamel({ detailLevel: 'low' })
const gear = readGear(plane)
plane.dispose()
const input = { power: 0, roll: 0, pitch: 0, boost: false, fire: true }

test('patrol consumes every fixed tick once, independent of frame rate and pause', () => {
  const run = (hz: number) => {
    const team = new TeamFlight(new CombatSession(surface))
    const flight = new Flight(gear)
    flight.fly()
    let shots = 0
    const sim = team.session
    for (let i = 0; i < hz; i++) {
      team.advance(1 / hz, flight, input, tick => {
        shots += tick.shots.filter(s => s.shooterId === team.observer.id).length
      })
    }
    expect(sim.tick).toBe(60)
    expect(shots).toBeGreaterThan(0)
    expect(team.observer.stats.shots).toBe(shots)
    sim.paused = true
    team.advance(1, flight, input, () => { throw Error('paused tick') })
    expect(sim.tick).toBe(60)
    expect(flight.state).toBe(team.observer.state)
    return team.planes
  }
  expect(run(30)).toEqual(run(144))
})

test('spectator ignores held controls and preserves the final team result', () => {
  const team = new TeamFlight(new CombatSession(surface, { difficulty: 'Regular' }))
  const flight = new Flight(gear)
  const sim = team.session
  const tick = () => team.advance(1 / 60, flight, { ...input, pitch: sim.tick < 340 ? 1 : 0,
    fire: team.spectating }, () => {})
  while (!team.observer.damage.destroyed && sim.tick < 2000) tick()
  expect(team.planes.player.damage.destroyed).toBe(true)
  expect(team.planes.wingman.damage.destroyed).toBe(false)
  team.spectating = true
  while (!sim.report && sim.tick < 5000) tick()
  expect(sim.report?.outcome).toBe('defeat')
  expect(sim.report?.aircraft).toHaveLength(4)
  expect(team.planes.player.stats.shots).toBe(0)
  expect(team.observer.stats.shots).toBeGreaterThan(0)
  const end = sim.tick
  tick()
  expect(sim.tick).toBe(end)
})
