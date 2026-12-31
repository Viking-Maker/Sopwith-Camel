import { presets, type Difficulty } from '../ai'
import type { Impact, Shot, Terrain } from '../combat'
import {
  createEnemySpawnState, ENEMY_AIRCRAFT_ID, ENEMY_TEAM, isLineOfSightClear,
  PLAYER_AIRCRAFT_ID, PLAYER_TEAM,
} from '../flight/encounter'
import { createFlightState, STEP_SECONDS, type FlightState } from '../physics/flight'
import type { Observation } from './airfield'
import { CombatLedger, type Loss, type TeamReport } from './combat-ledger'
import { Sortie, station, type Aircraft, type Controls, type Layout, type Order, type Spawn } from './sortie'
import { WingmanReturn, type RunwayTraffic, type WingmanReturnOptions, type WingmanReturnSnapshot } from './wingman-return'
import type { WingmanRejoinBlocked } from './wingman-service'
import {
  WINGMAN_EMERGENCY_CRITERIA,
  WingmanDeparture,
  isWingmanAssistOrder,
  type WingmanDepartureEmergencyInput,
  type WingmanDepartureHandoffReason,
  type WingmanDepartureLead,
  type WingmanDepartureOptions,
  type WingmanDepartureSnapshot,
  type WingmanDepartureTraffic,
} from './wingman-departure'

export type { AircraftResult, CombatStats, Loss, TeamReport } from './combat-ledger'
export type { Controls, Layout, Order, Status } from './sortie'
export type { WingmanReturnOptions, WingmanReturnSnapshot } from './wingman-return'
export type {
  WingmanDepartureHandoffReason,
  WingmanDepartureOptions,
  WingmanDepartureSnapshot,
} from './wingman-departure'

export interface DepartureHandoff {
  readonly tick: number
  readonly reason: WingmanDepartureHandoffReason
}

export const aircraftIds = Object.freeze({
  player: PLAYER_AIRCRAFT_ID, wingman: 'camel-2',
  enemyLead: ENEMY_AIRCRAFT_ID, enemyWing: 'dr1-2',
})
export const ESCORT_AIRCRAFT_ID = 'camel-escort'
export const roles = Object.freeze(['player', 'wingman', 'enemyLead', 'enemyWing'] as const)
export type Role = typeof roles[number]
export type WingmanCommand = Order['kind']

export interface EscortRouteOptions {
  readonly label: string
  readonly model: 'camel'
  readonly altitudeMeters: number
  readonly speedMps: number
  readonly waypointRadiusMeters: number
  readonly spawn: { readonly x: number, readonly z: number }
  readonly waypoints: readonly { readonly x: number, readonly z: number }[]
}

export interface EscortAircraftSnapshot {
  readonly id: string
  readonly label: string
  readonly previous: FlightState
  readonly state: FlightState
  readonly velocity: ReturnType<typeof createFlightState>['position']
  readonly damage: ReturnType<Aircraft['damage']['getSnapshot']>
  readonly destroyed: boolean
  readonly waypointIndex: number
  readonly totalWaypoints: number
  readonly completed: boolean
  readonly nextWaypoint: { readonly x: number, readonly z: number } | null
}

export interface SessionOptions {
  continuous?: boolean
  solo?: boolean
  seed?: number
  difficulty?: Difficulty
  layout?: Layout
  poses?: Partial<Record<Role, FlightState>>
  area?: { x: number, z: number, radius: number }
  /** Active world square extent in meters for SectorTurn bounds (defaults to WESTERN_FRONT_WORLD_SPEC.sizeMeters). */
  sectorSizeMeters?: number
  friendlyBase?: { x: number, z: number }
  enemyBase?: { x: number, z: number }
  /** Enables the DS19 landing controller for a living campaign wingman's Return to Base order. */
  wingmanReturn?: WingmanReturnOptions
  /** Enables the DS21 departure controller for a living campaign wingman starting on the ground. */
  wingmanDeparture?: WingmanDepartureOptions
  /** Spawns a protected Allied aircraft flying a deterministic waypoint route (AG18 Escort). */
  escort?: EscortRouteOptions
}

export interface Contact {
  readonly role: Role
  readonly id: string
  readonly team: string
  readonly friendly: boolean
  readonly range: number
  readonly closingSpeed: number
  readonly sinceTick: number
}

export interface CombatTick {
  readonly tick: number
  readonly shots: readonly Shot[]
  readonly impacts: readonly Impact[]
  readonly hits: Readonly<Sortie['hits']>
  readonly losses: readonly Loss[]
  readonly report: TeamReport | null
}

function opening(terrain: Terrain, options: SessionOptions, layout: Layout): Spawn[] {
  const { poses, seed = 91, difficulty = 'Recruit' } = options
  const player = poses?.player ?? createFlightState(40)
  if (!poses?.player) player.position.set(0, terrain(0, 210) + 300, 210)
  const enemy = poses?.enemyLead ?? createEnemySpawnState(player, terrain)
  const states = {
    player, enemyLead: enemy,
    wingman: poses?.wingman ?? { ...player, position: station(player, 1, layout) },
    enemyWing: poses?.enemyWing ?? { ...enemy, position: station(enemy, 1, layout) },
  }
  return roles.map((role, index) => {
    const pose = states[role]
    const friendly = role === 'player' || role === 'wingman'
    const id = aircraftIds[role]
    const base = friendly ? options.friendlyBase : options.enemyBase
    return {
      id, pilotId: 'pilot-' + id, team: friendly ? PLAYER_TEAM : ENEMY_TEAM,
      base: base && { ...base },
      model: friendly ? 'camel' : 'dr1', difficulty, seed: seed + index * 2,
      state: { ...pose, position: pose.position.clone(), orientation: pose.orientation.clone() },
      // A manual pilot must not reserve a fictitious AI target during C10 allocation.
      order: role === 'player' ? { kind: 'form-up' } : { kind: 'engage-freely' },
    }
  })
}

/** Airborne 2v2. Only Sortie advances the aircraft, weapons and damage. */
export class CombatSession {
  private readonly sim: Sortie
  private readonly continuous: boolean
  private readonly difficulty: Difficulty
  readonly solo: boolean
  private absentWing?: Aircraft
  private readonly initial: Spawn[]
  private readonly layout: Layout
  private readonly manual = new Map<string, Controls>()
  private readonly returnSystem?: WingmanReturn
  private readonly departureSystem?: WingmanDeparture
  private readonly escortOptions?: EscortRouteOptions
  private readonly escortSeed: number
  private escortWaypointIndex = 0
  private escortCompleted = false
  private ledger!: CombatLedger
  private selected: string | null = null
  private tracked: Contact[] = []
  private final: TeamReport | null = null
  private resolving = false
  private playerHitsSeen = 0
  private playerAttackTick = -Infinity
  private handoff: DepartureHandoff | null = null

  constructor(private readonly terrain: Terrain, options: SessionOptions = {}) {
    this.continuous = !!options.continuous
    this.solo = !!options.solo
    this.difficulty = options.difficulty ?? 'Recruit'
    this.escortOptions = options.escort
    this.escortSeed = (options.seed ?? 91) + 41
    this.sim = new Sortie(terrain, options.area && { ...options.area }, options.sectorSizeMeters)
    this.layout = options.layout ? { ...options.layout } : { shape: 'v', spacing: 60 }
    this.initial = opening(terrain, options, this.layout)
    this.returnSystem = options.wingmanReturn ? new WingmanReturn(options.wingmanReturn) : undefined
    this.departureSystem = options.wingmanDeparture && !this.solo
      ? new WingmanDeparture({ ...options.wingmanDeparture, layout: this.layout })
      : undefined
    this.restart()
  }

  restart() {
    this.returnSystem?.stop()
    this.departureSystem?.stop()
    this.sim.reset()
    this.manual.clear()
    this.final = null
    this.resolving = false
    this.selected = null
    this.tracked = []
    this.handoff = null
    this.escortWaypointIndex = 0
    this.escortCompleted = false
    this.sim.formation(PLAYER_TEAM, this.layout)
    this.sim.formation(ENEMY_TEAM, this.layout)
    for (const spec of this.initial) this.sim.spawn(spec)
    if (this.escortOptions) {
      const opt = this.escortOptions
      const spawnY = Math.max(opt.altitudeMeters, this.terrain(opt.spawn.x, opt.spawn.z) + 80)
      const pose = createFlightState(opt.speedMps)
      pose.position.set(opt.spawn.x, spawnY, opt.spawn.z)
      const first = opt.waypoints[0]
      if (first) {
        const yaw = Math.atan2(-(first.x - opt.spawn.x), -(first.z - opt.spawn.z))
        pose.orientation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw)
      }
      this.sim.spawn({
        id: ESCORT_AIRCRAFT_ID,
        pilotId: 'pilot-' + ESCORT_AIRCRAFT_ID,
        team: PLAYER_TEAM,
        base: { x: 0, z: 0 },
        model: opt.model,
        difficulty: this.difficulty,
        seed: this.escortSeed,
        state: pose,
        order: { kind: 'form-up' },
      })
    }
    this.ledger = new CombatLedger(this.sim.aircraft.values())
    this.playerHitsSeen = this.sim.aircraft.get(aircraftIds.player)?.damage.hitsReceived ?? 0
    this.playerAttackTick = -Infinity
    if (this.solo) {
      // Keep an invisible presentation slot, without a simulated pilot or loss.
      this.absentWing = this.member('wingman')
      this.sim.remove(aircraftIds.wingman)
    } else if (this.departureSystem) {
      const wing = this.sim.aircraft.get(aircraftIds.wingman)
      if (wing && !wing.damage.isDestroyed) {
        this.departureSystem.begin({
          state: wing.state,
          previous: wing.previous,
          throttle: wing.throttle,
          damage: wing.damage,
          hasFuel: wing.hasFuel,
        })
      }
    }
    this.refreshContacts()
  }

  bindFriendly(role: 'player' | 'wingman', pilotId: string, damage: Aircraft['damage']) {
    const aircraft = this.member(role)
    aircraft.pilotId = pilotId
    aircraft.damage = damage
    if (role === 'player') {
      this.playerHitsSeen = damage.hitsReceived
      this.playerAttackTick = -Infinity
    }
  }

  limitWing(hasFuel: boolean, hasAmmo: boolean) {
    const wing = this.member('wingman')
    wing.hasFuel = hasFuel
    wing.hasAmmo = hasAmmo
  }

  get tick() { return this.sim.tick }
  get paused() { return this.sim.paused }
  set paused(value: boolean) { this.sim.paused = value }
  get phase(): 'active' | 'resolving' | 'finished' {
    return this.final ? 'finished' : this.resolving ? 'resolving' : 'active'
  }
  get report() { return this.final }
  get contacts(): readonly Contact[] { return this.tracked }
  get targetId() { return this.selected }
  get metrics(): Readonly<Sortie['metrics']> { return this.sim.metrics }

  private member(role: Role): Aircraft {
    return this.sim.aircraft.get(aircraftIds[role]) ?? this.absentWing!
  }

  private beginReturn(aircraft: Aircraft) {
    this.returnSystem?.begin({
      state: aircraft.state,
      previous: aircraft.previous,
      throttle: aircraft.throttle,
      damage: aircraft.damage,
      hasFuel: aircraft.hasFuel,
    })
  }

  lost(role: Role) { return this.member(role).damage.isLost }
  get wingThrottle() { return this.member('wingman').throttle }

  aircraft(role: Role) {
    const a = this.member(role)
    return {
      present: a !== this.absentWing, role, id: a.id, team: a.team, pilotId: a.pilotId, previous: a.previous, state: a.state,
      velocity: a.velocity, damage: a.damage.getSnapshot(), stats: { ...this.ledger.stats(a.id) },
      throttle: a.throttle, returning: a.sector.returning, sputter: a.damage.getControlModifiers().engineSputter,
      heat: a.guns.heat, overheated: a.guns.overheated, projectiles: a.guns.projectiles,
      targetId: role === 'player' ? this.selected : a.targetId,
      order: role === 'player' ? null : { ...a.order }, status: role === 'player' ? null : a.status,
      leaderId: a.leaderId, slot: a.slot, stationError: a.stationError,
      grounded: a.state.position.y - this.terrain(a.state.position.x, a.state.position.z) <= 2,
      avoiding: role !== 'player' && a.avoiding, behavior: role === 'player' ? null : a.pilot.behavior,
      returningToBase: role === 'wingman' ? this.returnSystem?.snapshot() ?? null : null,
      departure: role === 'wingman' ? this.departureSystem?.snapshot() ?? null : null,
      departureHandoff: role === 'wingman' && this.handoff ? { ...this.handoff } : null,
    } as const
  }

  get wingmanReturn(): WingmanReturnSnapshot | null {
    return this.returnSystem?.snapshot() ?? null
  }

  get wingmanDeparture(): WingmanDepartureSnapshot | null {
    return this.departureSystem?.snapshot() ?? null
  }

  get wingmanDepartureHandoff(): DepartureHandoff | null {
    return this.handoff ? { ...this.handoff } : null
  }

  /** Shared C12 observation for the live wingman; parked return uses its real Flight. */
  wingmanObservation(): Observation | null {
    if (this.solo) return null
    const wing = this.sim.aircraft.get(aircraftIds.wingman)
    if (!wing) return null
    const returned = this.returnSystem?.observation()
    if (returned && !wing.damage.isDestroyed) return returned
    return {
      damage: wing.damage,
      phase: wing.damage.isDestroyed ? 'Crashed' : 'Airborne',
      landing: this.returnSystem?.snapshot()?.landing ?? undefined,
      throttle: wing.throttle,
      boosting: false,
      state: { position: wing.state.position, speed: wing.state.speed },
    }
  }

  wingmanRelaunchBlocked(): WingmanRejoinBlocked | null {
    if (this.solo) return 'solo'
    const wing = this.sim.aircraft.get(aircraftIds.wingman)
    if (!wing) return 'solo'
    if (wing.damage.isLost) return 'lost'
    if (wing.damage.isDestroyed) return 'destroyed'
    if (this.departureSystem?.active) return 'departing'
    const parked = this.returnSystem?.active && this.returnSystem.snapshot()?.parked
    if (!parked) return 'not-parked'
    if (wing.state.speed !== 0 || wing.throttle !== 0 || (this.returnSystem?.observation()?.boosting ?? false)) {
      return 'not-stopped'
    }
    if (!wing.hasFuel) return 'no-fuel'
    return null
  }

  /** Typed relaunch for a parked serviced wingman, using its actual ground pose. */
  relaunchWingman(order: 'form-up' | 'engage-freely' = 'form-up'): WingmanRejoinBlocked | null {
    const reason = this.wingmanRelaunchBlocked()
    if (reason) return reason
    if (!this.departureSystem) return 'not-parked'
    const wing = this.sim.aircraft.get(aircraftIds.wingman)!
    this.returnSystem?.stop()
    if (!this.sim.command(aircraftIds.wingman, { kind: order })) return 'destroyed'
    this.handoff = null
    this.departureSystem.begin({
      state: wing.state,
      previous: wing.previous,
      throttle: wing.throttle,
      damage: wing.damage,
      hasFuel: wing.hasFuel,
    })
    return null
  }

  get escort(): EscortAircraftSnapshot | null {
    if (!this.escortOptions) return null
    const a = this.sim.aircraft.get(ESCORT_AIRCRAFT_ID)
    if (!a) return null
    const wp = this.escortCompleted ? null : (this.escortOptions.waypoints[this.escortWaypointIndex] ?? null)
    return {
      id: a.id,
      label: this.escortOptions.label,
      previous: a.previous,
      state: a.state,
      velocity: a.velocity,
      damage: a.damage.getSnapshot(),
      destroyed: a.damage.isDestroyed,
      waypointIndex: this.escortWaypointIndex,
      totalWaypoints: this.escortOptions.waypoints.length,
      completed: this.escortCompleted,
      nextWaypoint: wp ? { ...wp } : null,
    }
  }

  private get canDirect() {
    return !this.paused && this.phase === 'active' && !this.member('player').damage.isDestroyed
  }

  private refreshContacts() {
    const player = this.member('player')
    const previous = this.tracked
    this.tracked = []
    if (!player.damage.isDestroyed) {
      for (const role of roles) {
        const a = this.member(role)
        if (a === this.absentWing || a === player || a.damage.isDestroyed) continue
        const delta = a.state.position.clone().sub(player.state.position)
        const range = delta.length()
        if (range > presets.Regular.sight ||
          !isLineOfSightClear(player.state.position, a.state.position, this.terrain)) continue
        this.tracked.push({
          role, id: a.id, team: a.team, friendly: a.team === player.team, range,
          closingSpeed: delta.normalize().dot(player.velocity.clone().sub(a.velocity)),
          sinceTick: previous.find(c => c.id === a.id)?.sinceTick ?? this.tick,
        })
      }
    }
    if (!this.tracked.some(c => c.id === this.selected)) {
      let nearest: Contact | undefined
      for (const c of this.tracked) {
        if (!c.friendly && (!nearest || c.range < nearest.range)) nearest = c
      }
      this.selected = nearest?.id ?? null
    }
  }

  selectTarget(id: string) {
    if (!this.canDirect || !this.tracked.some(c => c.id === id && !c.friendly)) return false
    this.selected = id
    return true
  }

  cycleTarget(direction: 1 | -1 = 1) {
    const enemies = this.tracked.filter(c => !c.friendly)
    if (!this.canDirect || !enemies.length) return false
    const index = enemies.findIndex(c => c.id === this.selected)
    return this.selectTarget(enemies[(index + direction + enemies.length) % enemies.length]!.id)
  }

  // After touchdown ground physics must own the wingman through rollout, taxi and parking.
  get wingmanLanded() {
    return !!this.returnSystem?.snapshot()?.touchdown
  }

  formation(layout: Layout) {
    if (this.solo || !this.canDirect || this.wingmanLanded || this.member('wingman').damage.isDestroyed) return false
    this.sim.formation(PLAYER_TEAM, layout)
    return true
  }

  private returnPhaseLocked() {
    const snap = this.returnSystem?.snapshot()
    if (!snap) return false
    return !!snap.touchdown || snap.status === 'taxiing' || snap.status === 'waiting' ||
      snap.status === 'parked' || snap.controllerPhase === 'final' ||
      snap.controllerPhase === 'flare' || snap.controllerPhase === 'rollout' ||
      snap.controllerPhase === 'parked'
  }

  command(kind: WingmanCommand) {
    if (!this.canDirect || this.wingmanLanded) return false
    const wing = aircraftIds.wingman
    const target = this.sim.aircraft.get(wing)
    if (!target || target.damage.isDestroyed) return false
    if (kind === 'hold-position') {
      // Repeated command is idempotent and never resets an existing hold or orbit.
      if (target.order.kind === kind) return true
      if (this.departureSystem?.active) {
        if (this.departureSystem.grounded) {
          if (!this.sim.command(wing, { kind })) return false
          this.departureSystem.holdForReturn()
          return true
        }
        this.departureSystem.stop()
        if (this.returnSystem?.active) {
          if (this.returnPhaseLocked()) return false
          this.returnSystem.cancel()
        }
        return this.sim.command(wing, { kind })
      }
      if (this.returnSystem?.active) {
        if (this.returnPhaseLocked()) return false
        this.returnSystem.cancel()
      } else if (target.state.position.y - this.terrain(target.state.position.x, target.state.position.z) <= 2) {
        return false
      }
      return this.sim.command(wing, { kind })
    }
    if (kind === 'circle-airfield' || kind === 'defend-airfield') {
      if (target.order.kind === kind) return true
      if (target.state.position.y - this.terrain(target.state.position.x, target.state.position.z) <= 2) {
        return false
      }
      if (this.departureSystem?.active) {
        if (this.departureSystem.grounded) return false
        this.departureSystem.stop()
      }
      if (this.returnSystem?.active) {
        if (this.returnPhaseLocked()) return false
        this.returnSystem.cancel()
      }
      return this.sim.command(wing, { kind })
    }
    let accepted: boolean
    switch (kind) {
      case 'attack-my-target':
        accepted = !!this.selected && this.sim.command(wing, { kind, targetId: this.selected })
        break
      case 'protect':
      case 'cover-me':
      case 'help-me':
        accepted = this.sim.command(wing, { kind, allyId: aircraftIds.player })
        break
      default:
        accepted = this.sim.command(wing, { kind })
    }
    if (!accepted) return false
    if (kind === 'return-to-base') {
      if (this.departureSystem?.active) {
        if (this.departureSystem.grounded) {
          // A grounded wingman brakes and waits in place; no landing controller starts from the ground.
          this.departureSystem.holdForReturn()
        } else {
          this.departureSystem.stop()
          if (this.returnSystem && !target.damage.isDestroyed) this.beginReturn(target)
        }
      } else if (this.returnSystem && !target.damage.isDestroyed) {
        this.beginReturn(target)
      }
    } else {
      this.returnSystem?.cancel()
      this.departureSystem?.releaseHold()
    }
    return true
  }

  private hasContactThreat(wing: Aircraft): boolean {
    if (wing.damage.isDestroyed) return false
    for (const id of wing.contacts) {
      const a = this.sim.aircraft.get(id)
      if (!a || a.team === wing.team || a.damage.isDestroyed) continue
      const { x, y, z } = a.state.position
      if (y - this.terrain(x, z) <= 2) continue
      return true
    }
    return false
  }

  private hasFreshVisibleThreat(wing: Aircraft): boolean {
    if (wing.damage.isDestroyed) return false
    const sightSq = presets[this.difficulty].sight ** 2
    for (const id of wing.contacts) {
      const a = this.sim.aircraft.get(id)
      if (!a || a.team === wing.team || a.damage.isDestroyed) continue
      if (wing.state.position.distanceToSquared(a.state.position) > sightSq) continue
      const { x, y, z } = a.state.position
      if (y - this.terrain(x, z) <= 2) continue
      if (isLineOfSightClear(wing.state.position, a.state.position, this.terrain)) return true
    }
    return false
  }

  private emergencyInput(wing: Aircraft, player: Aircraft): WingmanDepartureEmergencyInput {
    const order = wing.order.kind
    const threatResponseAllowed = order !== 'form-up' && order !== 'disengage' &&
      order !== 'return-to-base' && order !== 'hold-position' && order !== 'circle-airfield'
    const attackMemoryTicks = Math.round(WINGMAN_EMERGENCY_CRITERIA.attackMemorySeconds / STEP_SECONDS)
    const leadAttacked = !player.damage.isDestroyed &&
      this.sim.tick - this.playerAttackTick <= attackMemoryTicks
    return {
      visibleThreat: this.hasContactThreat(wing),
      leadAttacked,
      assistanceOrder: isWingmanAssistOrder(order),
      threatResponseAllowed,
    }
  }

  step(input: Controls, playerGrounded?: boolean): CombatTick | null {
    if (this.paused || this.final) return null
    const wingId = aircraftIds.wingman
    this.manual.delete(wingId)
    this.manual.set(aircraftIds.player, this.resolving ? { ...input, trigger: false } : input)
    const wing = this.sim.aircraft.get(wingId)
    const player = this.member('player')
    const playerHits = player.damage.hitsReceived
    if (playerHits !== this.playerHitsSeen) {
      if (playerHits > this.playerHitsSeen) this.playerAttackTick = this.sim.tick
      this.playerHitsSeen = playerHits
    }
    const playerGround = playerGrounded ?? (
      player.state.position.y - this.terrain(player.state.position.x, player.state.position.z) <= 2
    )
    let emergencyReason: WingmanDepartureHandoffReason | null = null
    if (player.damage.isDestroyed && this.departureSystem?.active) {
      this.departureSystem.cancel()
    }
    if (this.returnSystem?.active) {
      this.departureSystem?.stop()
      if (!this.solo && wing && !wing.damage.isDestroyed && wing.order.kind === 'return-to-base') {
        const traffic: RunwayTraffic[] = []
        for (const a of this.sim.aircraft.values()) {
          if (a.id === wingId) continue
          traffic.push({ id: a.id, state: a.state, destroyed: a.damage.isDestroyed })
        }
        this.returnSystem.prepare(traffic, wingId)
        this.manual.set(wingId, {
          flight: { throttle: wing.throttle, roll: 0, pitch: 0 },
          trigger: false,
          boost: false,
          leveling: true,
          advancePose: () => {
            const live = this.sim.aircraft.get(wingId)!
            return this.returnSystem!.advance(live)
          },
        })
      } else {
        this.returnSystem.cancel()
      }
    } else if (this.departureSystem?.active) {
      if (!this.solo && wing && !wing.damage.isDestroyed) {
        const traffic: WingmanDepartureTraffic[] = []
        for (const a of this.sim.aircraft.values()) {
          if (a.id === wingId) continue
          traffic.push({
            id: a.id, state: a.state, destroyed: a.damage.isDestroyed,
            grounded: a.id === aircraftIds.player ? playerGround : undefined,
          })
        }
        const lead: WingmanDepartureLead = {
          id: aircraftIds.player,
          state: player.state,
          grounded: playerGround,
          destroyed: player.damage.isDestroyed,
        }
        const emergency = this.emergencyInput(wing, player)
        this.departureSystem.prepare(traffic, wingId, lead, emergency)
        let reason = this.departureSystem.emergencyReady
        if (reason === 'visible-threat' && !this.hasFreshVisibleThreat(wing)) {
          this.departureSystem.prepare(traffic, wingId, lead, { ...emergency, visibleThreat: false })
          reason = this.departureSystem.emergencyReady
        }
        if (reason) {
          emergencyReason = reason
          this.departureSystem.stop()
          // Force C10's next scan so the existing AI sees the threat on this first AI tick.
          this.sim.command(wingId, { ...wing.order })
        } else {
          this.manual.set(wingId, {
            flight: { throttle: wing.throttle, roll: 0, pitch: 0 },
            trigger: false,
            boost: false,
            leveling: true,
            advancePose: () => {
              const live = this.sim.aircraft.get(wingId)!
              return this.departureSystem!.advance(live)
            },
          })
        }
      } else {
        this.departureSystem.stop()
      }
    }
    if (this.escortOptions) {
      const escort = this.sim.aircraft.get(ESCORT_AIRCRAFT_ID)
      if (escort && !escort.damage.isDestroyed) {
        const opt = this.escortOptions
        const wp = this.escortCompleted
          ? opt.waypoints[opt.waypoints.length - 1]
          : opt.waypoints[this.escortWaypointIndex]
        if (wp) {
          const dx = wp.x - escort.state.position.x
          const dz = wp.z - escort.state.position.z
          const dist = Math.hypot(dx, dz)
          if (!this.escortCompleted && dist <= opt.waypointRadiusMeters) {
            this.escortWaypointIndex++
            if (this.escortWaypointIndex >= opt.waypoints.length) {
              this.escortCompleted = true
            }
          }
          const targetWp = this.escortCompleted
            ? opt.waypoints[opt.waypoints.length - 1]!
            : (opt.waypoints[this.escortWaypointIndex] ?? wp)
          const tdx = targetWp.x - escort.state.position.x
          const tdz = targetWp.z - escort.state.position.z
          const desiredYaw = Math.atan2(-tdx, -tdz)
          const targetY = Math.max(opt.altitudeMeters, this.terrain(escort.state.position.x, escort.state.position.z) + 80)
          this.manual.set(ESCORT_AIRCRAFT_ID, {
            flight: { throttle: 0.72, roll: 0, pitch: 0 },
            trigger: false,
            boost: false,
            leveling: true,
            advancePose: () => {
              const live = this.sim.aircraft.get(ESCORT_AIRCRAFT_ID)!
              const p = live.state.position.clone()
              const q = live.state.orientation.clone().normalize()
              const fx = -(2 * (q.x * q.z + q.w * q.y))
              const fz = -(1 - 2 * (q.x * q.x + q.y * q.y))
              const currentYaw = Math.atan2(-fx, -fz)
              let diff = desiredYaw - currentYaw
              while (diff > Math.PI) diff -= Math.PI * 2
              while (diff < -Math.PI) diff += Math.PI * 2
              const maxTurn = 0.55 * STEP_SECONDS
              const nextYaw = currentYaw + Math.max(-maxTurn, Math.min(maxTurn, diff))
              const nextQ = q.setFromAxisAngle({ x: 0, y: 1, z: 0 }, nextYaw)
              const speed = opt.speedMps * live.damage.getControlModifiers().powerFactor
              const effSpeed = Math.max(18, speed)
              p.x += -Math.sin(nextYaw) * effSpeed * STEP_SECONDS
              p.z += -Math.cos(nextYaw) * effSpeed * STEP_SECONDS
              const dy = targetY - p.y
              p.y += Math.max(-8 * STEP_SECONDS, Math.min(8 * STEP_SECONDS, dy * 0.5))
              return { position: p, orientation: nextQ, speed: effSpeed, pitchRate: 0, rollRate: 0 }
            },
          })
        }
      } else {
        this.manual.delete(ESCORT_AIRCRAFT_ID)
      }
    }
    this.sim.step(this.manual)
    this.manual.delete(wingId)
    this.manual.delete(ESCORT_AIRCRAFT_ID)
    const wingAfter = this.sim.aircraft.get(wingId)
    if (emergencyReason) this.handoff = { tick: this.sim.tick, reason: emergencyReason }
    if (this.returnSystem?.active &&
        (!wingAfter || wingAfter.damage.isDestroyed || wingAfter.order.kind !== 'return-to-base' || this.solo)) {
      this.returnSystem.cancel()
    }
    if (this.departureSystem?.active) {
      if (!wingAfter || wingAfter.damage.isDestroyed || this.solo) {
        this.departureSystem.stop()
      } else if (this.departureSystem.handoffReady) {
        const reason = this.departureSystem.handoffReason ?? 'formation'
        this.departureSystem.stop()
        this.handoff = { tick: this.sim.tick, reason }
      }
    }
    const losses = this.ledger.record(this.sim)
    this.refreshContacts()
    if (losses.some(loss => loss.aircraftId === aircraftIds.player)) {
      const departureActive = this.departureSystem?.active
      if (!this.wingmanLanded && this.sim.command(aircraftIds.wingman, { kind: 'engage-freely' })) {
        this.returnSystem?.cancel()
        if (departureActive) this.departureSystem!.cancel()
      }
    }

    const shots: Shot[] = [], impacts: Impact[] = []
    let friendly = false, enemy = false, rounds = false
    for (const a of this.sim.aircraft.values()) {
      shots.push(...a.guns.shots)
      impacts.push(...a.guns.impacts)
      if (a.guns.projectiles.length) rounds = true
      if (a.damage.isDestroyed) continue
      if (a.team === PLAYER_TEAM) friendly = true
      else enemy = true
    }
    // Continue sweeping rounds from destroyed shooters before declaring a winner.
    if (!this.continuous && (!friendly || !enemy)) {
      this.resolving = rounds && (friendly || enemy)
      if (!this.resolving) {
        this.final = this.ledger.report(this.sim, friendly ? 'victory' : enemy ? 'defeat' : 'draw')
      }
    }
    return { tick: this.tick, shots, impacts, hits: [...this.sim.hits], losses, report: this.final }
  }
}

export type AircraftView = ReturnType<CombatSession['aircraft']>
