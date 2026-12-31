import { SectorTurn } from '../physics/sector'
import { WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import { Vector3 } from 'three'
import { createPilot, fokkerDrI, presets, type Difficulty, type Guidance } from '../ai'
import { join, separate, station, type Layout, type Order } from '../ai/formation'
import { Combat, type Impact, type Target, type Terrain } from '../combat'
import { AircraftDamage, type DamageAppliedEvent } from '../flight/damage'
import { AIRCRAFT_HIT_RADIUS, DEFAULT_FOKKER_MUZZLES, FIRST_CONTACT_AREA,
  isLineOfSightClear, type DamageEvent } from '../flight/encounter'
import { DEFAULT_CAMEL_MUZZLES } from '../flight/gunnery'
import { flightTelemetry, sopwithCamel, STEP_SECONDS, stepFlight,
  type FlightInput, type FlightState } from '../physics/flight'

export type { Layout, Order, Formation } from '../ai/formation'
export { station } from '../ai/formation'

export interface Spawn {
  id: string
  pilotId: string
  team: string
  model: 'camel' | 'dr1'
  state: FlightState
  seed: number
  combatSeed?: number
  difficulty?: Difficulty
  order?: Order
  base?: { x: number, z: number }
}

export interface Controls { flight: FlightInput, trigger: boolean, boost?: boolean, leveling?: boolean, sectorAid?: boolean, advancePose?: () => FlightState }
export type Status = 'forming' | 'holding' | 'engaging' | 'searching' | 'returning' |
  'disengaging' | 'retreating' | 'lost-assignment' | 'destroyed'

function equip(spec: Spawn, sectorSizeMeters: number) {
  const { id, team, pilotId, model, seed, combatSeed = seed + 1, difficulty = 'Recruit' } = spec
  const state = { ...spec.state, position: spec.state.position.clone(),
    orientation: spec.state.orientation.clone() }
  const order: Order = spec.order ? { ...spec.order } : { kind: 'engage-freely' }
  return {
    id, team, pilotId, state, previous: state, difficulty,
    base: { x: spec.base?.x ?? state.position.x, z: spec.base?.z ?? state.position.z },
    hasFuel: true, hasAmmo: true, sector: new SectorTurn(sectorSizeMeters), throttle: 0,
    config: model === 'camel' ? sopwithCamel : fokkerDrI,
    muzzles: model === 'camel' ? DEFAULT_CAMEL_MUZZLES : DEFAULT_FOKKER_MUZZLES,
    damage: new AircraftDamage(id, combatSeed + 17),
    guns: new Combat(id, team, {}, combatSeed), pilot: createPilot(seed, difficulty),
    velocity: flightTelemetry(state).velocity,
    order,
    status: 'forming' as Status, leaderId: id, slot: 0, stationError: null as number | null,
    targetId: null as string | null, contacts: [] as string[],
    lastHitBy: null as string | null, avoiding: false, manual: false, trigger: false,
  }
}
export type Aircraft = ReturnType<typeof equip>
const standard: Layout = { shape: 'v', spacing: 60 }

function critical({ damage }: Aircraft) {
  return damage.isOnFire || damage.state.structure < 0.3 || damage.state.engine < 0.25
}

function visible(a: Aircraft, b: Aircraft, terrain: Terrain) {
  return a.team !== b.team && !b.damage.isDestroyed &&
    a.state.position.distanceToSquared(b.state.position) <= presets[a.difficulty].sight ** 2 &&
    isLineOfSightClear(a.state.position, b.state.position, terrain)
}

function avoidance(a: Aircraft, live: Aircraft[]): Guidance | undefined {
  const delta = new Vector3(), drift = new Vector3()
  let closest = 2
  let result
  for (const b of live) {
    if (a === b) continue
    delta.subVectors(b.state.position, a.state.position)
    drift.subVectors(b.velocity, a.velocity)
    const time = -delta.dot(drift) / Math.max(0.001, drift.lengthSq())
    if (time < 0 || time >= closest || delta.addScaledVector(drift, time).lengthSq() > 20 ** 2) continue
    closest = time
    const dy = b.state.position.y - a.state.position.y
    result = separate(a.state, dy === 0 ? a.id < b.id : dy < 0)
  }
  return result
}

export class Sortie {
  private readonly roster = new Map<string, Aircraft>()
  private readonly layouts = new Map<string, Layout>()
  private readonly used = new Set<string>()
  private dirty = true
  tick = 0
  paused = false
  readonly hits: { event: DamageEvent, applied: DamageAppliedEvent }[] = []
  readonly metrics = { shots: 0, hits: 0, losses: 0, collisions: 0, minDistance: Infinity }
  private overlaps = new Set<string>()

  constructor(
    private readonly terrain: Terrain,
    private readonly area: { x: number, z: number, radius: number } = FIRST_CONTACT_AREA,
    private readonly sectorSizeMeters: number = WESTERN_FRONT_WORLD_SPEC.sizeMeters,
  ) {}

  get aircraft(): ReadonlyMap<string, Aircraft> { return this.roster }

  spawn(spec: Spawn) {
    if (!spec.id || !spec.team || !spec.pilotId || this.used.has(spec.id) ||
      this.used.size >= 32 || [...this.roster.values()].some(a => a.pilotId === spec.pilotId)) {
      throw new RangeError('Invalid or duplicate identity, or sortie full')
    }
    const a = equip(spec, this.sectorSizeMeters)
    this.roster.set(a.id, a)
    this.used.add(a.id)
    this.dirty = true
    return a
  }

  remove(id: string) {
    this.dirty = true
    return this.roster.delete(id)
  }

  reset() {
    this.roster.clear()
    this.layouts.clear()
    this.used.clear()
    this.overlaps.clear()
    this.hits.length = this.tick = 0
    this.paused = false
    this.dirty = true
    Object.assign(this.metrics, { shots: 0, hits: 0, losses: 0, collisions: 0, minDistance: Infinity })
  }

  formation(team: string, layout: Layout) {
    if (!Number.isFinite(layout.spacing) || layout.spacing < 25) throw new RangeError('Unsafe spacing')
    this.layouts.set(team, { ...layout })
  }

  command(id: string, order: Order) {
    const a = this.roster.get(id)
    if (!a || a.damage.isDestroyed) return false
    a.order = { ...order }
    this.dirty = true
    return true
  }

  private assign(live: Aircraft[]) {
    const leaders = new Map<string, Aircraft>()
    const counts = new Map<string, number>()
    const claims = new Map<string, number>()
    for (const a of live) {
      if (!leaders.has(a.team)) leaders.set(a.team, a)
      a.leaderId = leaders.get(a.team)!.id
      a.slot = counts.get(a.team) ?? 0
      counts.set(a.team, a.slot + 1)
      a.contacts = live.filter(b => visible(a, b, this.terrain)).map(b => b.id)
    }
    for (const a of live) {
      const order = a.order
      const previous = a.targetId
      a.targetId = null
      a.status = 'forming'
      if (critical(a)) continue
      if (order.kind === 'return-to-base') a.status = 'returning'
      else if (order.kind === 'disengage') a.status = 'disengaging'
      else if (order.kind !== 'form-up') {
        const defended = 'allyId' in order ? this.roster.get(order.allyId) : undefined
        const requested = 'targetId' in order ? this.roster.get(order.targetId) : undefined
        if (('allyId' in order && (!defended || defended.team !== a.team || defended.damage.isDestroyed)) ||
          ('targetId' in order && (!requested || requested.team === a.team || requested.damage.isDestroyed))) {
          a.status = 'lost-assignment'
          continue
        }
        const anchor = defended ?? leaders.get(a.team)!
        let best = Infinity
        for (const id of a.contacts) {
          if (requested && requested.id !== id) continue
          const enemy = this.roster.get(id)!
          const threat = anchor.state.position.distanceTo(enemy.state.position)
          if (defended && threat > (order.kind === 'help-me' ? 900 : 500)) continue
          const score = a.state.position.distanceTo(enemy.state.position) +
            threat * (defended ? 2 : 0.25) + (claims.get(id) ?? 0) * 600 - (id === previous ? 160 : 0)
          if (score < best) {
            best = score
            a.targetId = id
          }
        }
        if (a.targetId) {
          a.status = 'engaging'
          claims.set(a.targetId, (claims.get(a.targetId) ?? 0) + 1)
        } else if (requested) a.status = 'searching'
      }
    }
  }

  private navigate(a: Aircraft): Guidance | undefined {
    a.stationError = null
    const p = a.state.position
    if (a.status === 'returning' || a.status === 'retreating') {
      return { course: Math.atan2(a.base.x - p.x, p.z - a.base.z), elevation: 0, throttle: 0.85 }
    }
    if (a.status === 'disengaging') {
      const threat = a.contacts.find(id => visible(a, this.roster.get(id)!, this.terrain))
      const from = threat ? this.roster.get(threat)!.state.position : this.area
      return { course: Math.atan2(p.x - from.x, from.z - p.z), elevation: 0.08, throttle: 1 }
    }
    if (a.targetId) return
    const escort = 'allyId' in a.order && a.status !== 'lost-assignment' ? a.order.allyId : a.leaderId
    if (escort === a.id) {
      if (a.status === 'forming') a.status = 'holding'
      return
    }
    const leader = this.roster.get(escort)!.state
    const offset = station(leader, a.slot || 1, this.layouts.get(a.team) ?? standard).sub(p)
    a.stationError = offset.length()
    if (a.status === 'forming' || a.status === 'holding') {
      a.status = a.stationError < 10 ? 'holding' : 'forming'
    }
    return join(a.state, leader, offset, a.config)
  }

  step(manual?: ReadonlyMap<string, Controls>) {
    if (this.paused) return
    this.hits.length = 0
    const all = [...this.roster.values()]
    for (const a of all) {
      a.previous = a.state
      a.trigger = false
      if (!a.damage.isDestroyed) a.damage.step(STEP_SECONDS)
    }
    const live = all.filter(a => !a.damage.isDestroyed)
    const scan = this.dirty || this.tick % 12 === 0 || all.length <= 2 ||
      all.some(a => a.damage.isDestroyed && a.status !== 'destroyed')
    if (scan) this.assign(live)
    this.dirty = false
    this.tick++
    // Keep the original single-opponent close-pass behavior in a duel.
    const duel = all.length === 2 && all[0]!.team !== all[1]!.team
    // Decide against tick-start poses before advancing any aircraft.
    const decisions = live.map(a => {
      if (critical(a)) {
        a.status = 'retreating'
        a.targetId = null
      }
      const b = a.targetId ? this.roster.get(a.targetId) : undefined
      const seen = b && (scan || visible(a, b, this.terrain))
      const route = this.navigate(a)
      const avoid = duel ? undefined : avoidance(a, live)
      a.avoiding = !!avoid
      const input = manual?.get(a.id)
      a.manual = !!input
      let controls = input ?? a.pilot.step({
        own: a.state, terrain: this.terrain, area: this.area, weapon: a.guns,
        target: seen ? { position: b.state.position, velocity: b.velocity } : null,
        // In a duel, retain the last observation through temporary occlusion.
        targetId: duel && live.length === 2 && a.order.kind === 'engage-freely'
          ? live.find(other => other !== a)!.id : b?.id,
        guidance: avoid ?? route, stallSpeed: a.config.stallSpeed,
      })
      if (!a.hasFuel) controls = { ...controls, flight: { ...controls.flight, throttle: 0 } }
      a.throttle = controls.flight.throttle
      a.trigger = a.hasAmmo && a.damage.shouldAllowFire(controls.trigger)
      return controls
    })
    const targets: Target[] = live.map((a, index) => {
      const controls = decisions[index]!
      const pilot = manual?.get(a.id)
      const config = pilot && (pilot.boost || pilot.leveling === false)
        ? { ...a.config, leveling: pilot.leveling === false ? 0 : a.config.leveling,
          maxThrustAcceleration: pilot.boost ? 14 : a.config.maxThrustAcceleration }
        : a.config
      const input = pilot?.sectorAid && a.sector.returning ? { ...controls.flight, roll: 0 } : controls.flight
      a.state = pilot?.advancePose ? pilot.advancePose() : stepFlight(a.state, a.damage.modulateInput(input), a.damage.applyToConfig(config))
      if (pilot?.sectorAid) a.sector.guide(a.state)
      return { id: a.id, team: a.team, radius: AIRCRAFT_HIT_RADIUS,
        start: a.previous.position, end: a.state.position }
    })

    // Destroyed shooters still own rounds in flight. Finish every sweep
    // before applying even the first hit, including mutual kills.
    const impacts: Impact[] = []
    for (const a of all) {
      a.guns.step({ ...a.previous, velocity: a.velocity, muzzles: a.muzzles, trigger: a.trigger },
        targets, this.terrain)
      this.metrics.shots += a.guns.shots.length
      impacts.push(...a.guns.impacts)
      a.velocity = flightTelemetry(a.state).velocity
    }
    for (const hit of impacts.sort((a, b) => a.fraction - b.fraction)) {
      if (!hit.targetId) continue
      const target = this.roster.get(hit.targetId)!
      const event: DamageEvent = { ...hit, targetId: target.id, targetTeam: target.team,
        shooterTeam: hit.team, shooterPosition: this.roster.get(hit.shooterId)!.previous.position,
        tick: this.tick, timeSeconds: this.tick * STEP_SECONDS }
      const applied = target.damage.applyDamageEvent(
        { ...event, targetId: target.damage.aircraftId }, target.state.position, target.state.orientation)
      if (!applied) continue
      if (!target.damage.isDestroyed || applied.newlyDestroyed) target.lastHitBy = hit.shooterId
      this.hits.push({ event, applied })
      this.metrics.hits++
    }
    this.finish(all, live, manual)
  }

  private finish(all: Aircraft[], live: Aircraft[], manual?: ReadonlyMap<string, Controls>) {
    const overlaps = new Set<string>()
    for (const [i, a] of live.entries()) {
      const p = a.state.position
      if (!manual?.get(a.id)?.advancePose && p.y <= this.terrain(p.x, p.z) + 1.5) a.damage.recordGroundImpact(false)
      for (let j = 0; j < i; j++) {
        const b = live[j]!
        const distance = p.distanceTo(b.state.position)
        this.metrics.minDistance = Math.min(this.metrics.minDistance, distance)
        if (distance < 2 * AIRCRAFT_HIT_RADIUS) {
          const pair = JSON.stringify([a.id, b.id])
          if (!this.overlaps.has(pair)) this.metrics.collisions++
          overlaps.add(pair)
        }
      }
    }
    this.overlaps = overlaps
    for (const a of all) {
      if (!a.damage.isDestroyed || a.status === 'destroyed') continue
      a.status = 'destroyed'
      a.targetId = null
      a.contacts = []
      this.metrics.losses++
      this.dirty = true
    }
  }
}
