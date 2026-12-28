import type { AircraftDamageSnapshot, DestructionOutcome } from '../flight/damage'
import type { Aircraft, Sortie } from './sortie'

export interface Loss {
  readonly tick: number
  readonly aircraftId: string
  readonly cause: DestructionOutcome
  readonly shooterId: string | null
}

function counters() {
  return {
    shots: 0, hits: 0, friendlyHits: 0, hitsReceived: 0,
    damageDealt: 0, damageReceived: 0, kills: 0, friendlyKills: 0,
    damageByShooter: {} as Readonly<Partial<Record<string, number>>>,
    loss: null as Loss | null,
  }
}

export type CombatStats = Readonly<ReturnType<typeof counters>>

export interface AircraftResult {
  readonly id: string
  readonly pilotId: string
  readonly team: string
  readonly stats: CombatStats
  readonly damage: AircraftDamageSnapshot
}

export interface TeamReport {
  readonly tick: number
  readonly outcome: 'victory' | 'defeat' | 'draw'
  readonly aircraft: readonly AircraftResult[]
}

// One ledger per sortie. Read only applied hits and never apply damage here.
export class CombatLedger {
  private readonly records = new Map<string, ReturnType<typeof counters>>()
  private readonly ignition = new Map<string, string>()

  constructor(aircraft: Iterable<Aircraft>) {
    for (const a of aircraft) this.records.set(a.id, counters())
  }

  stats(id: string): CombatStats {
    return this.records.get(id)!
  }

  record(sim: Sortie) {
    const losses: Loss[] = []
    const fatal = new Map<string, string>()
    for (const { event, applied } of sim.hits) {
      const { shooterId, targetId, damage } = event
      const shooter = this.records.get(shooterId)!
      const target = this.records.get(targetId)!
      shooter.hits++
      if (event.shooterTeam === event.targetTeam) shooter.friendlyHits++
      shooter.damageDealt += damage
      target.hitsReceived++
      target.damageReceived += damage
      target.damageByShooter = Object.freeze({
        ...target.damageByShooter, [shooterId]: (target.damageByShooter[shooterId] ?? 0) + damage,
      })
      if (applied.startedFire) this.ignition.set(targetId, shooterId)
      if (applied.newlyDestroyed) fatal.set(targetId, shooterId)
    }

    for (const a of sim.aircraft.values()) {
      const stats = this.records.get(a.id)!
      stats.shots += a.guns.shots.length
      if (!a.damage.isDestroyed || stats.loss) continue
      const cause = a.damage.destructionOutcome
      // A subsequent crash is not a kill. A delayed fire loss belongs to
      // the igniting round even if someone else hit the aircraft later.
      const burned = cause !== 'ground-impact' && a.damage.isOnFire
      const shooterId = fatal.get(a.id) ?? (burned ? this.ignition.get(a.id) ?? null : null)
      stats.loss = Object.freeze({ tick: sim.tick, aircraftId: a.id, cause, shooterId })
      losses.push(stats.loss)
      if (shooterId) {
        const shooter = this.records.get(shooterId)!
        if (sim.aircraft.get(shooterId)!.team === a.team) shooter.friendlyKills++
        else shooter.kills++
      }
    }
    return losses
  }

  report(sim: Sortie, outcome: TeamReport['outcome']): TeamReport {
    const aircraft = Array.from(sim.aircraft.values(), a => {
      const damage = a.damage.getSnapshot()
      Object.freeze(damage.condition)
      return Object.freeze({
        id: a.id, pilotId: a.pilotId, team: a.team,
        stats: Object.freeze({ ...this.stats(a.id) }), damage: Object.freeze(damage),
      })
    })
    return Object.freeze({ tick: sim.tick, outcome, aircraft: Object.freeze(aircraft) })
  }
}
