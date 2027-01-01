import type { Difficulty } from '../ai'
import { createVertGalantField } from '../ai/wingman-landing-field'
import { FieldOperations, fuelSeconds, rackSize, volley } from '../flight/airfield-drill'
import type { Flight } from '../flight/simulation'
import { createFlightState, STEP_SECONDS } from '../physics/flight'
import { AirfieldService, type Observation, type ServiceEvent } from '../simulation/airfield'
import { CombatSession, aircraftIds, type CombatTick } from '../simulation/combat-session'
import { wingmanDeparturePose } from '../simulation/wingman-departure'
import {
  WINGMAN_SERVICE_JOBS,
  WINGMAN_SERVICE_LABELS,
  type WingmanAction,
  type WingmanRejoinBlocked,
  type WingmanServiceBlocked,
  type WingmanServiceJob,
  type WingmanServiceSnapshot,
} from '../simulation/wingman-service'
import { isPointOnRunway, isPointInServiceZone, WESTERN_FRONT_AIRFIELD as home } from '../world/terrain'
import type { Aircraft, Campaign, MissionResult, Pilot } from './campaign'
import { sectorSummary } from './sector'
import { assignment, orders, type Assignment, type Mission, type Objective } from './orders'

export class CampaignMission extends FieldOperations {
  readonly session: CombatSession
  readonly crew: Assignment
  private readonly used = new Set<string>()
  private elapsed = 0
  private airborne = 0
  private visited = false
  private observedTicks = 0
  get patrolVisited() { return this.visited }
  get reconProgress() {
    if (this.mission !== 'recon') return null
    const target = orders.recon.reconTarget
    const requiredTicks = target.observeSeconds * 60
    return {
      x: target.x,
      z: target.z,
      label: target.label,
      radiusMeters: target.radiusMeters,
      requiredSeconds: target.observeSeconds,
      observedSeconds: Math.min(target.observeSeconds, this.observedTicks / 60),
      completed: this.observedTicks >= requiredTicks,
    }
  }
  get escortProgress() {
    if (this.mission !== 'escort') return null
    const e = this.session.escort
    if (!e) return null
    return {
      label: e.label,
      waypointIndex: e.waypointIndex,
      totalWaypoints: e.totalWaypoints,
      completed: e.completed,
      destroyed: e.destroyed,
      x: e.state.position.x,
      z: e.state.position.z,
      nextWaypoint: e.nextWaypoint,
    }
  }
  private decision?: Objective
  private failureReason?: string
  get objective() { return this.decision }
  withdraw() { this.decision ??= 'withdrawn' }
  private wingFuel: number
  private wingStores: number
  private wingEvent?: ServiceEvent
  private wingAuto?: { active: boolean; blocked: string | null }

  constructor(readonly campaign: Campaign, readonly mission: Mission, flight: Flight, difficulty: Difficulty) {
    const crew = assignment(campaign)
    if (!crew) throw new Error('No available aircraft or field')
    const { pilot, plane, wing } = crew
    const inventory = campaign.aircraft.filter(a => a.status === 'serviceable')
    const service = new AirfieldService([{ ...home, facility: 'operational' }], inventory.map(a => ({
      id: a.id, model: a.model, faction: home.faction, fuel: a.fuel ?? 1, stores: a.stores ?? 1,
      location: a === plane ? { pilotId: pilot.id } : a === wing?.plane ? { pilotId: wing.pilot.id } : { fieldId: home.id },
    })))
    for (const a of inventory) {
      const damage = service.damageFor(a.id)!
      const snapshot = a.damage ?? damage.getSnapshot()
      const occupant = a === plane ? pilot : a === wing?.plane ? wing.pilot : undefined
      damage.restoreCondition({ ...snapshot, condition: { ...snapshot.condition, pilot: occupant?.health ?? 1 } })
    }
    super(flight, service, plane.id, pilot.id)
    this.crew = crew
    this.used.add(plane.id)
    const enemyLead = createFlightState(40)
    const leadX = mission === 'recon' ? orders.recon.reconTarget.x + 120 : 80
    enemyLead.position.set(leadX, 240, orders[mission].z + sectorSummary(campaign).enemyAdvanceMetres)
    enemyLead.orientation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI)
    const homeField = createVertGalantField(flight.worldSpec)
    const wingman = wing ? wingmanDeparturePose(flight.gear, homeField, undefined, flight.worldSpec) : undefined
    this.session = new CombatSession(flight.surface, {
      continuous: true, solo: !wing, difficulty, seed: campaign.seed + campaign.revision,
      area: { x: 0, z: 0, radius: flight.envelope.aiBoundaryRadius },
      sectorSizeMeters: flight.envelope.sizeMeters,
      friendlyBase: { x: 0, z: 0 },
      poses: { player: flight.state, enemyLead, ...(wingman ? { wingman } : {}) },
      wingmanReturn: {
        gear: flight.gear,
        field: homeField,
        sectorSizeMeters: flight.envelope.sizeMeters,
        worldSpec: flight.worldSpec,
      },
      ...(wing ? { wingmanDeparture: { gear: flight.gear, field: homeField, worldSpec: flight.worldSpec } } : {}),
      ...(mission === 'escort' ? { escort: orders.escort.escortRoute } : {}),
    })
    this.session.bindFriendly('player', pilot.id, flight.damage!)
    this.wingFuel = wing?.plane.fuel ?? 1
    this.wingStores = wing?.plane.stores ?? 1
    if (wing) {
      this.session.limitWing(this.wingFuel > 0, this.wingStores >= volley)
      this.used.add(wing.plane.id)
      this.session.bindFriendly('wingman', wing.pilot.id, service.damageFor(wing.plane.id)!)
    }
  }

  get pauseAction() {
    if (this.stopped) {
      if (!this.atBase) return 'Abandon aircraft'
      return this.objective ? 'File mission report' : 'Withdraw and file report'
    }
    if (this.objective) return ''
    return this.flight.grounded && !this.flight.landing ? 'Cancel launch' : 'Withdraw to Vert Galant'
  }

  get stopped() {
    const f = this.flight
    return !!f.landing && f.phase === 'Parked' && !f.state.speed && !f.throttle && !f.boosting
  }

  get atBase() {
    const { x, z } = this.flight.state.position
    return isPointOnRunway(x, z) || isPointInServiceZone(x, z)
  }

  protected override extraObservations(): readonly (readonly [string, Observation])[] {
    const wing = this.crew.wing
    if (!wing) return []
    const observation = this.session.wingmanObservation()
    return observation ? [[wing.plane.id, observation]] : []
  }

  protected override onServiceEvent(event: ServiceEvent) {
    this.wingEvent = {
      ...event,
      action: { ...event.action },
    }
    if (event.result === 'completed') this.syncWingSupply()
  }

  private syncWingSupply() {
    const wing = this.crew.wing
    if (!wing) return
    const frame = this.snapshot.aircraft.find(a => a.id === wing.plane.id)
    if (!frame) return
    this.wingFuel = frame.fuel
    this.wingStores = frame.stores
    this.session.limitWing(this.wingFuel > 0, this.wingStores >= volley)
  }

  private wingServiceJob() {
    const wing = this.crew.wing
    if (!wing) return undefined
    return this.snapshot.jobs.find(job => job.pilotId === wing.pilot.id)
  }

  /** Normal C12 eligibility for a wingman job, including its live observation. */
  wingmanServiceBlocked(job: WingmanServiceJob): WingmanServiceBlocked | null {
    const wing = this.crew.wing
    if (!wing || this.session.solo) return 'solo'
    if (this.session.wingmanDeparture) return 'departing'
    const observation = this.session.wingmanObservation()
    if (!observation) {
      const damage = this.session.aircraft('wingman').damage
      return damage.destroyed ? 'lost' : 'not-landed'
    }
    return this.service.blocked(wing.pilot.id, wing.plane.id, home.id, observation, { kind: job })
  }

  /** Request one existing C12 job for the parked wingman through the shared service. */
  serviceWingman(job: WingmanServiceJob): WingmanServiceBlocked | null {
    const reason = this.wingmanServiceBlocked(job)
    if (reason) return reason
    const wing = this.crew.wing!
    const observation = this.session.wingmanObservation()!
    const result = this.service.request(wing.pilot.id, wing.plane.id, home.id, observation, { kind: job })
    if (!result) this.wingEvent = undefined
    return result
  }

  clearWingmanAutoOrder() {
    this.wingAuto = undefined
  }

  get wingmanAutoOrder(): { readonly active: boolean; readonly blocked: string | null } | null {
    return this.wingAuto ? { ...this.wingAuto } : null
  }

  /** Stop manual or automatic wingman service; leaves the aircraft parked and crewed. */
  cancelWingmanService(): boolean {
    const wing = this.crew.wing
    if (!wing) return false
    const hadAuto = !!this.wingAuto
    this.wingAuto = undefined
    const event = this.service.cancel(wing.pilot.id)
    if (!event) return hadAuto
    this.onServiceEvent(event)
    return true
  }

  /**
   * Request the complete DS28 cycle: return to Vert Galant, run needed C12 jobs,
   * then relaunch and rejoin. Repeated requests during the same cycle are idempotent.
   */
  returnServiceRejoin(): WingmanServiceBlocked | WingmanRejoinBlocked | 'departing' | 'grounded' | null {
    const wing = this.crew.wing
    if (!wing || this.session.solo) return 'solo'
    const state = this.session.aircraft('wingman')
    if (state.damage.destroyed) return 'destroyed'
    if (this.wingAuto?.active) return null
    const departure = this.session.wingmanDeparture
    const returning = this.session.wingmanReturn
    if (departure) {
      if (departure.grounded) return 'departing'
      if (!this.session.command('return-to-base')) return 'lost'
    } else if (!returning) {
      if (!this.session.command('return-to-base')) return 'not-landed'
    } else if (returning.offField || (returning.status === 'aborted' && !returning.parked)) {
      return 'not-landed'
    }
    this.wingAuto = { active: true, blocked: null }
    return null
  }

  /** Typed relaunch blocker for the DS28 context-sensitive orders. */
  wingmanRejoinBlocked(): WingmanRejoinBlocked | null {
    const wing = this.crew.wing
    if (!wing || this.session.solo) return 'solo'
    const session = this.session.wingmanRelaunchBlocked()
    if (session && session !== 'not-parked') return session
    if (this.wingServiceJob()) return 'servicing'
    if (session) return session
    const field = this.snapshot.fields.find(f => f.id === home.id)
    if (!field) return 'unknown-field'
    if (field.facility === 'destroyed') return 'destroyed-facility'
    const position = this.session.aircraft('wingman').state.position
    if (!isPointInServiceZone(position.x, position.z)) return 'outside-zone'
    return null
  }

  /** Request departure from the actual parked service position after service. */
  rejoinWingman(): WingmanRejoinBlocked | null {
    const reason = this.wingmanRejoinBlocked()
    if (reason) return reason
    return this.session.relaunchWingman('form-up')
  }

  /** Typed action seam for the DS28 context-sensitive orders. */
  wingmanAction(action: WingmanAction): WingmanServiceBlocked | WingmanRejoinBlocked | null {
    switch (action.kind) {
      case 'service': return this.serviceWingman(action.job)
      case 'cancel-service':
        this.cancelWingmanService()
        return null
      case 'rejoin': return this.rejoinWingman()
    }
  }

  get wingmanService(): WingmanServiceSnapshot {
    const wing = this.crew.wing
    const returning = this.session.wingmanReturn
    const departure = this.session.wingmanDeparture
    if (!wing) {
      return {
        present: false, aircraftId: null, pilotId: null, parked: false, inServiceZone: false,
        waitingForServiceSpot: false, serviceSpotOccupied: false, job: null, label: 'Solo flight',
        lastEvent: null, rejoinBlocked: 'solo', fuel: null, stores: null,
      }
    }
    const frame = this.snapshot.aircraft.find(a => a.id === wing.plane.id)
    const job = this.wingServiceJob()
    const kind = job && (job.action.kind === 'repair' || job.action.kind === 'treat' ||
      job.action.kind === 'refuel' || job.action.kind === 'rearm') ? job.action.kind : null
    const parked = !!returning?.parked
    const position = this.session.aircraft('wingman').state.position
    const label = kind ? WINGMAN_SERVICE_LABELS[kind]
      : departure ? departure.label
        : returning ? returning.label
          : 'Airborne'
    return {
      present: true,
      aircraftId: wing.plane.id,
      pilotId: wing.pilot.id,
      parked,
      inServiceZone: isPointInServiceZone(position.x, position.z),
      waitingForServiceSpot: returning?.status === 'waiting',
      serviceSpotOccupied: returning?.serviceSpotOccupied ?? false,
      job: job && kind ? {
        kind,
        progress: job.required > 0 ? Math.min(1, job.work / job.required) : 0,
        work: job.work,
        required: job.required,
      } : null,
      label,
      lastEvent: this.wingEvent ? { ...this.wingEvent, action: { ...this.wingEvent.action } } : null,
      rejoinBlocked: this.wingmanRejoinBlocked(),
      fuel: frame?.fuel ?? null,
      stores: frame?.stores ?? null,
    }
  }

  private updateWingmanAutoOrder() {
    const auto = this.wingAuto
    if (!auto || !auto.active) return
    const wing = this.crew.wing
    if (!wing || this.session.solo) { this.wingAuto = undefined; return }
    const state = this.session.aircraft('wingman')
    if (state.damage.destroyed) { this.wingAuto = undefined; return }
    if (this.session.wingmanDeparture) { this.wingAuto = undefined; return }
    const returning = this.session.wingmanReturn
    if (!returning) {
      if (state.order?.kind !== 'return-to-base') this.wingAuto = undefined
      return
    }
    if (!returning.parked) return
    if (this.wingServiceJob()) return
    for (const job of WINGMAN_SERVICE_JOBS) {
      const reason = this.wingmanServiceBlocked(job)
      if (reason === 'not-needed') continue
      if (reason === null) {
        const result = this.serviceWingman(job)
        if (result === null) { auto.blocked = null; return }
        auto.blocked = result
        return
      }
      auto.blocked = reason
      return
    }
    const blocked = this.rejoinWingman()
    auto.blocked = blocked
  }

  afterTick(tick: CombatTick) {
    for (const id of this.used) {
      if (id !== this.aircraftId && id !== this.crew.wing?.plane.id) this.service.damageFor(id)!.step(STEP_SECONDS)
    }
    const previous = this.aircraftId
    this.afterCombat(tick.shots.filter(s => s.shooterId === aircraftIds.player).length)
    if (previous !== this.aircraftId) {
      this.used.add(this.aircraftId)
      this.session.bindFriendly('player', this.crew.pilot.id, this.flight.damage!)
    }
    const wing = this.crew.wing
    if (wing) {
      const leak = this.service.damageFor(wing.plane.id)!.isLeakingFuel
      const fuel = Math.min(this.wingFuel, (this.session.wingThrottle + Number(leak)) * STEP_SECONDS / fuelSeconds)
      const ammo = Math.min(this.wingStores, tick.shots.filter(s => s.shooterId === aircraftIds.wingman).length / rackSize)
      if (this.service.expend(wing.plane.id, fuel, ammo)) {
        this.wingFuel -= fuel
        this.wingStores -= ammo
        this.session.limitWing(this.wingFuel > 0, this.wingStores >= volley)
      }
      this.updateWingmanAutoOrder()
    }
    if (this.objective) return
    if (this.flight.damage!.isLost) {
      this.failureReason = 'Aircraft lost'
      this.decision = 'failed'
      return
    }
    if (this.flight.phase === 'Airborne') this.airborne++
    if (!this.airborne) return
    this.elapsed++
    const { x, z } = this.flight.state.position
    const leadDown = this.session.lost('enemyLead')
    const clear = leadDown && this.session.lost('enemyWing')
    switch (this.mission) {
      case 'patrol':
        if (!this.flight.grounded && Math.hypot(x, z - orders.patrol.z) <= 300) this.visited = true
        if (this.visited && clear) this.decision = 'completed'
        break
      case 'intercept':
        if (leadDown) this.decision = 'completed'
        else if (this.elapsed >= 180 * 60) {
          this.failureReason = 'Time expired before Dr.I 1 was down'
          this.decision = 'failed'
        }
        break
      case 'defence':
        if (Math.hypot(x, z) > 1000) {
          this.failureReason = 'Left the 1 km defence perimeter'
          this.decision = 'failed'
        } else if (clear || this.airborne >= 90 * 60) this.decision = 'completed'
        break
      case 'recon': {
        const target = orders.recon.reconTarget
        if (!this.flight.grounded && Math.hypot(x - target.x, z - target.z) <= target.radiusMeters) {
          this.observedTicks++
        }
        if (this.observedTicks >= target.observeSeconds * 60) this.decision = 'completed'
        break
      }
      case 'escort': {
        const escort = this.session.escort
        if (!escort || escort.destroyed) {
          this.failureReason = 'Protected aircraft lost'
          this.decision = 'failed'
        } else if (escort.completed) {
          this.decision = 'completed'
        }
        break
      }
    }
  }

  pauseGuidance() {
    const detail = this.failureReason ?? (this.objective ? '' : orders[this.mission].objective)
    const advance = sectorSummary(this.campaign).enemyAdvanceMetres
    const supply = advance && this.flight.grounded && !this.airborne && !this.objective
      ? 'Dr.Is resupplied · ' + advance + ' m closer' : ''
    return [this.guidance(), detail, supply].filter(Boolean).join(' · ')
  }

  guidance() {
    const { x, z } = this.flight.state.position
    const bearing = (dx: number, dz: number) =>
      (Math.round(Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360 + '° · ' + Math.round(Math.hypot(dx, dz)) + ' m'
    if (this.stopped) return this.atBase ? (this.objective ?? 'On station') + ' · Pause to file report or depart'
      : (this.objective ? this.objective + ' · ' : '') + 'Off field · Pause to abandon aircraft'
    if (this.objective) return this.objective + ' · Vert Galant ' + bearing(-x, -z)
    if (this.mission === 'defence') return 'Defend · ' + Math.ceil(90 - this.airborne / 60) + ' s · Base ' + bearing(-x, -z)
    if (this.mission === 'recon') {
      const target = orders.recon.reconTarget
      const remaining = Math.max(0, Math.ceil(target.observeSeconds - this.observedTicks / 60))
      const clear = this.session.lost('enemyLead') && this.session.lost('enemyWing')
      return `Observe · ${remaining} s · ${target.label} ` + bearing(target.x - x, target.z - z) + (clear ? ' · Both down' : '')
    }
    if (this.mission === 'escort') {
      const escort = this.session.escort
      if (!escort) return 'Escort · Vert Galant ' + bearing(-x, -z)
      const wpNum = Math.min(escort.waypointIndex + 1, escort.totalWaypoints)
      const clear = this.session.lost('enemyLead') && this.session.lost('enemyWing')
      return `Escort · WP ${wpNum}/${escort.totalWaypoints} · ` +
        bearing(escort.state.position.x - x, escort.state.position.z - z) + (clear ? ' · Both down' : '')
    }
    if (this.mission === 'patrol' && !this.visited) {
      const clear = this.session.lost('enemyLead') && this.session.lost('enemyWing')
      return 'Patrol point ' + bearing(-x, orders.patrol.z - z) + (clear ? ' · Both down' : '')
    }
    const target = this.session.aircraft(this.session.lost('enemyLead') ? 'enemyWing' : 'enemyLead')
    const p = target.state.position
    return (this.mission === 'intercept' ? 'Intercept · ' + Math.ceil(180 - this.elapsed / 60) + ' s' : 'Clear patrol') +
      ' · Dr.I ' + target.id.slice(-1) + ' · ' + bearing(p.x - x, p.z - z)
  }

  result(): MissionResult {
    if (!this.stopped && !this.flight.damage!.isLost) throw new Error('Land and stop first')
    const id = 'mission-' + this.campaign.revision + '-' + this.mission
    const frames = this.snapshot.aircraft.filter(a => this.used.has(a.id)).map((a): Aircraft => {
      const { damage, fuel, stores } = a
      const lost = damage.destroyed || (a.id === this.aircraftId && !this.atBase)
      const damaged = Object.entries(damage.condition).some(([k, v]) => k !== 'pilot' && v < 1)
      return { id: a.id, model: 'camel', fuel, stores, damage, sorties: 0,
        status: lost ? 'lost' : damaged ? 'damaged' : 'serviceable' }
    })
    const record = (pilot: Pilot, aircraftId: string): MissionResult['crew'][number] => {
      const plane = frames.find(a => a.id === aircraftId)!
      const a = this.session.aircraft(pilot.role)
      const fate = a.damage.destroyed ? 'killed'
        : plane.status === 'lost' && a.state.position.z < -1000 ? 'captured' : 'returned'
      return { id: id + '-' + pilot.id, pilotId: pilot.id, aircraftId, fate,
        health: fate === 'killed' ? 0 : a.damage.condition.pilot,
        condition: plane.status, victories: a.stats.kills }
    }
    const crew = [record(this.crew.pilot, this.aircraftId)]
    if (this.crew.wing) crew.push(record(this.crew.wing.pilot, this.crew.wing.plane.id))
    return { id, mission: this.mission, objective: this.objective ?? 'withdrawn',
      failureReason: this.failureReason, frames, crew }
  }
}
