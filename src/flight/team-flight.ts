import { Vector3 } from 'three'
import { STEP_SECONDS } from '../physics/flight'
import { CombatSession, aircraftIds, type CombatTick, type AircraftView, type Role } from '../simulation/combat-session'
import { computeLeadPoint } from './encounter'
import type { Controls, Flight } from './simulation'

/** Cache four borrowed poses once after catch-up. Never step the solo encounter. */
export class TeamFlight {
  private accumulator = 0
  private incoming = new Vector3()
  planes: Record<Role, AircraftView>
  spectating = false
  signalUntil = 0
  signal = ''

  constructor(readonly session: CombatSession) {
    this.planes = this.readFrame()
  }

  private readFrame() {
    const read = (role: Role) => this.session.aircraft(role)
    return { player: read('player'), wingman: read('wingman'), enemyLead: read('enemyLead'), enemyWing: read('enemyWing') }
  }

  get alpha() { return this.accumulator / STEP_SECONDS }
  get observer() { return this.spectating ? this.planes.wingman : this.planes.player }
  get target() {
    const id = this.spectating ? this.observer.targetId : this.session.targetId
    const enemy = id === aircraftIds.enemyLead ? this.planes.enemyLead : id === aircraftIds.enemyWing ? this.planes.enemyWing : null
    return enemy?.damage.destroyed ? null : enemy
  }

  get hud() {
    const p = this.observer, t = this.target
    return {
      distanceMeters: t ? p.state.position.distanceTo(t.state.position) : Infinity,
      incomingHitFlash: p.damage.recentHitFlash,
      incomingHitFrom: this.incoming,
      leadPoint: t ? computeLeadPoint(p.state.position, p.velocity, t.state.position, t.velocity) : null,
    }
  }

  advance(dt: number, game: Flight, input: Controls, consume: (tick: CombatTick) => void) {
    const sim = this.session
    if (sim.paused || sim.report) return
    this.accumulator += Math.min(dt, 0.2)
    while (this.accumulator + 1e-12 >= STEP_SECONDS) {
      this.accumulator = Math.max(0, this.accumulator - STEP_SECONDS)
      const lost = this.planes.player.damage.destroyed
      if (!lost) game.updatePower(input, this.planes.player.damage.engineFailed)
      const events = sim.step(lost
        ? { flight: { throttle: 0, pitch: 0, roll: 0 }, trigger: false }
        : {
          flight: { throttle: game.boosting ? 1 : game.throttle, pitch: input.pitch, roll: input.roll },
          trigger: !!input.fire, boost: game.boosting, leveling: game.leveling, sectorAid: true,
        })
      if (!events) break
      for (const { event } of events.hits) {
        if (event.targetId !== this.observer.id) continue
        this.incoming.copy(event.shooterPosition)
      }
      consume(events)
      if (events.report || events.losses.some(l => l.aircraftId === aircraftIds.player)) {
        this.accumulator = 0
        break
      }
    }
    this.planes = this.readFrame()
    // Flight supplies instruments, input settings and mode only.
    if (this.planes.player.damage.destroyed) game.boosting = false
    game.state = this.observer.state
    game.previous = this.observer.previous
  }
}
