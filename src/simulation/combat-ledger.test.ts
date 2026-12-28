import { expect, it } from 'vitest'
import type { DamageEvent } from '../flight/encounter'
import { createFlightState } from '../physics/flight'
import { CombatLedger } from './combat-ledger'
import { Sortie } from './sortie'

it.each([false, true])('tracks two shooters through progressive fire, ground impact = %s', crash => {
  const sim = new Sortie(() => 0)
  for (const id of ['first', 'second', 'victim']) {
    const enemy = id === 'victim'
    sim.spawn({ id, team: enemy ? 'DE' : 'RFC', pilotId: id, seed: 1,
      state: createFlightState(), model: enemy ? 'dr1' : 'camel' })
  }
  const ledger = new CombatLedger(sim.aircraft.values())
  const victim = sim.aircraft.get('victim')!
  const { position, orientation } = victim.state
  function hit(shooterId: string, damage: number, component: 'fuel' | 'tail') {
    const event: DamageEvent = {
      shooterId, shooterTeam: 'RFC', targetId: victim.id, targetTeam: victim.team,
      damage, position, shooterPosition: position, tick: 1, timeSeconds: 1 / 60,
      projectileId: 1, gun: 'left', tracer: false, fraction: 0,
    }
    const applied = victim.damage.applyDamageEvent(event, position, orientation, component)!
    sim.hits.push({ event, applied })
  }
  hit('first', 40, 'fuel')
  hit('second', 10, 'tail')
  expect(victim.damage.isOnFire).toBe(true)
  expect(ledger.record(sim)).toEqual([])
  sim.hits.length = 0
  if (crash) victim.damage.recordGroundImpact(false)
  else victim.damage.step(6)
  expect(ledger.record(sim)).toMatchObject([{
    cause: crash ? 'ground-impact' : 'burning', shooterId: crash ? null : 'first',
  }])
  expect(ledger.record(sim)).toEqual([])
  expect(ledger.stats('victim').damageByShooter).toEqual({ first: 40, second: 10 })
  expect(ledger.stats('first').kills).toBe(crash ? 0 : 1)
  expect(ledger.stats('second').kills).toBe(0)
})
