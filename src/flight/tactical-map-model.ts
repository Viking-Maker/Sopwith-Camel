import type { CampaignMission } from '../campaign/mission'
import { orders, type Mission, type Objective } from '../campaign/orders'
import {
  BRIEFING_MAP_FRAME,
  BRIEFING_MAP_GEOMETRY,
  isPointInOperationalBounds,
  type MapCoverageMode,
  type MapPoint,
} from '../campaign/presentation/briefing-map'
import type { TeamFlight } from './team-flight'
import type { Flight } from './simulation'
import { isLineOfSightClear, type FirstContactEncounter } from './encounter'
import { presets } from '../ai/tuning'
import { WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import type { CountrysideWorldSpec } from '../world/types'
import type { Contact, Role } from '../simulation/combat-session'
import { wingmanStageLabel } from './wingman-orders'

export type TacticalMapMode = Mission | 'free-flight'

export interface Vec3Like {
  readonly x: number
  readonly y: number
  readonly z: number
}

export interface QuatLike {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly w: number
}

export interface TacticalAircraftInput {
  readonly role: Role
  readonly id: string
  readonly present: boolean
  readonly position: Vec3Like
  readonly orientation: QuatLike
  readonly speed: number
  readonly destroyed: boolean
  readonly status: string | null
  readonly returningLabel: string | null
}

export interface TacticalMapInput {
  readonly mission: TacticalMapMode
  readonly objective?: Objective
  readonly sectorLabel: string
  readonly homeAirfieldLabel: string
  readonly homePosition: { readonly x: number; readonly z: number }
  readonly patrolCenterZ: number
  readonly patrolRadiusMeters: number
  readonly defenceRadiusMeters: number
  readonly captureLineZ: number
  readonly stopped: boolean
  readonly atBase: boolean
  readonly grounded: boolean
  readonly guidanceText: string
  readonly patrolVisited: boolean
  readonly tick: number
  readonly targetId: string | null
  readonly contacts: readonly Pick<Contact, 'role' | 'id' | 'friendly' | 'range'>[]
  readonly aircraft: Record<Role, TacticalAircraftInput>
  readonly recon?: TacticalReconSnapshot | null
  readonly escort?: TacticalEscortSnapshot | null
}

export interface TacticalPlayerSnapshot {
  readonly x: number
  readonly z: number
  readonly altitudeMeters: number
  readonly headingDeg: number
  readonly cardinal: string
  readonly speedMps: number
  readonly destroyed: boolean
}

export interface TacticalWingmanSnapshot {
  readonly present: boolean
  readonly destroyed: boolean
  readonly spotted: boolean
  readonly statusLabel: string
  readonly x: number | null
  readonly z: number | null
  readonly headingDeg: number | null
  readonly rangeMeters: number | null
}

export interface TacticalHostileSnapshot {
  readonly role: 'enemyLead' | 'enemyWing'
  readonly id: string
  readonly label: string
  readonly x: number
  readonly z: number
  readonly headingDeg: number
  readonly rangeMeters: number
  readonly bearingDeg: number
  readonly isInterceptTarget: boolean
  readonly isSelectedTarget: boolean
}

export interface TacticalHomeSnapshot {
  readonly label: string
  readonly x: number
  readonly z: number
  readonly bearingDeg: number
  readonly distanceMeters: number
  readonly highlightReturn: boolean
}

export interface TacticalReconSnapshot {
  readonly x: number
  readonly z: number
  readonly label: string
  readonly radiusMeters: number
  readonly requiredSeconds: number
  readonly observedSeconds: number
  readonly completed: boolean
}

export interface TacticalEscortSnapshot {
  readonly label: string
  readonly x: number
  readonly z: number
  readonly headingDeg: number
  readonly waypointIndex: number
  readonly totalWaypoints: number
  readonly completed: boolean
  readonly destroyed: boolean
}

export interface TacticalMapSnapshot {
  readonly mission: TacticalMapMode
  readonly missionTitle: string
  readonly objective: Objective | null
  readonly sectorLabel: string
  readonly homeAirfieldLabel: string
  readonly patrolCenterZ: number
  readonly patrolRadiusMeters: number
  readonly defenceRadiusMeters: number
  readonly captureLineZ: number
  readonly stopped: boolean
  readonly atBase: boolean
  readonly grounded: boolean
  readonly patrolVisited: boolean
  readonly timerSeconds: number | null
  readonly tick: number
  readonly player: TacticalPlayerSnapshot
  readonly wingman: TacticalWingmanSnapshot
  readonly hostiles: readonly TacticalHostileSnapshot[]
  readonly interceptTargetSpotted: boolean
  readonly home: TacticalHomeSnapshot
  readonly recon?: TacticalReconSnapshot | null
  readonly escort?: TacticalEscortSnapshot | null
}

export interface ClampedMapPoint {
  readonly point: MapPoint
  readonly clamped: boolean
}

export interface ParsedGuidancePhase {
  readonly timerSeconds: number | null
  readonly patrolVisited: boolean
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

/** Compute compass heading in [0, 360) from a unit quaternion (forward = -Z, north = 0°, east = 90°). */
export function headingDegreesFromOrientation(q: QuatLike): number {
  const qx = q.x
  const qy = q.y
  const qz = q.z
  const qw = q.w
  // Rotate forward vector (0, 0, -1) by quaternion q
  const fx = -(2 * (qx * qz + qw * qy))
  const fz = -(1 - 2 * (qx * qx + qy * qy))
  const horizontal = Math.hypot(fx, fz)
  if (horizontal < 1e-4) {
    // Fallback when pitched nearly vertically: extract YXZ yaw approximation from forward-up
    const sinY = 2 * (qw * qy - qz * qx)
    const cosY = 1 - 2 * (qx * qx + qy * qy)
    return normalizeDegrees(-Math.atan2(sinY, cosY) * 180 / Math.PI)
  }
  return normalizeDegrees(Math.atan2(fx, -fz) * 180 / Math.PI)
}

export function normalizeDegrees(deg: number): number {
  const rounded = Math.round(deg)
  return ((rounded % 360) + 360) % 360
}

export function cardinalDirection(headingDeg: number): string {
  const index = Math.round(normalizeDegrees(headingDeg) / 45) % 8
  return CARDINALS[index]!
}

/** Compass bearing in [0, 360) and 2D horizontal distance in meters from (fromX, fromZ) to (toX, toZ). */
export function bearingAndDistance(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): { readonly bearingDeg: number; readonly distanceMeters: number } {
  const dx = toX - fromX
  const dz = toZ - fromZ
  return {
    bearingDeg: normalizeDegrees(Math.atan2(dx, -dz) * 180 / Math.PI),
    distanceMeters: Math.round(Math.hypot(dx, dz)),
  }
}

/** Clamp a projected SVG map point inside the neatline frame so off-map aircraft stay legible. */
export function clampPointToFrame(point: MapPoint, padding = 14): ClampedMapPoint {
  const minX = BRIEFING_MAP_FRAME.innerX + padding
  const maxX = BRIEFING_MAP_FRAME.innerX + BRIEFING_MAP_FRAME.innerWidth - padding
  const minY = BRIEFING_MAP_FRAME.innerY + padding
  const maxY = BRIEFING_MAP_FRAME.innerY + BRIEFING_MAP_FRAME.innerHeight - padding
  const x = Math.max(minX, Math.min(maxX, point.x))
  const y = Math.max(minY, Math.min(maxY, point.y))
  return {
    point: { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 },
    clamped: x !== point.x || y !== point.y,
  }
}

/**
 * Extract only non-leaking mission phase fields (remaining timer & patrol-point visited flag).
 * Never extracts enemy bearings, distances, or positions from guidance strings.
 */
export function parseMissionPhaseFromGuidance(
  mission: TacticalMapMode,
  objective: Objective | undefined,
  guidanceText: string,
  patrolVisited?: boolean,
): ParsedGuidancePhase {
  if (mission === 'free-flight') {
    return { timerSeconds: null, patrolVisited: false }
  }
  if (objective) {
    return { timerSeconds: null, patrolVisited: mission === 'patrol' && (patrolVisited ?? objective === 'completed') }
  }
  const defendMatch = /^Defend\s*·\s*(\d+)\s*s/i.exec(guidanceText)
  if (mission === 'defence' && defendMatch) {
    return { timerSeconds: Number(defendMatch[1]), patrolVisited: false }
  }
  const interceptMatch = /^Intercept\s*·\s*(\d+)\s*s/i.exec(guidanceText)
  if (mission === 'intercept' && interceptMatch) {
    return { timerSeconds: Number(interceptMatch[1]), patrolVisited: false }
  }
  if (mission === 'patrol') {
    const visited = patrolVisited ?? /^Clear patrol/i.test(guidanceText)
    return { timerSeconds: null, patrolVisited: visited }
  }
  return { timerSeconds: null, patrolVisited: false }
}

/**
 * Build a strictly read-only, frozen tactical map snapshot using the existing
 * CombatSession visibility rules (`contacts`). Unspotted hostiles are excluded
 * completely — no coordinates, bearings, or ranges are stored.
 */
export function buildTacticalMapSnapshot(input: TacticalMapInput): TacticalMapSnapshot {
  const playerAircraft = input.aircraft.player
  const px = playerAircraft.position.x
  const pz = playerAircraft.position.z
  const pHeading = headingDegreesFromOrientation(playerAircraft.orientation)
  const contactByRole = new Map<Role, Pick<Contact, 'role' | 'id' | 'friendly' | 'range'>>()
  for (const contact of input.contacts) {
    contactByRole.set(contact.role, contact)
  }

  const phase = parseMissionPhaseFromGuidance(input.mission, input.objective, input.guidanceText, input.patrolVisited)
  const homeNav = bearingAndDistance(px, pz, input.homePosition.x, input.homePosition.z)

  const wing = input.aircraft.wingman
  const wingContact = contactByRole.get('wingman')
  let wingmanSnapshot: TacticalWingmanSnapshot
  if (!wing.present) {
    wingmanSnapshot = Object.freeze({
      present: false,
      destroyed: false,
      spotted: false,
      statusLabel: 'Solo flight',
      x: null,
      z: null,
      headingDeg: null,
      rangeMeters: null,
    })
  } else if (wing.destroyed) {
    wingmanSnapshot = Object.freeze({
      present: true,
      destroyed: true,
      spotted: false,
      statusLabel: 'No. 2 down',
      x: null,
      z: null,
      headingDeg: null,
      rangeMeters: null,
    })
  } else {
    const rawStatus = wing.returningLabel ?? wing.status ?? 'Airborne'
    const isSpotted = !!wingContact && !playerAircraft.destroyed
    wingmanSnapshot = Object.freeze({
      present: true,
      destroyed: false,
      spotted: isSpotted,
      statusLabel: isSpotted ? rawStatus : `${rawStatus} · Out of sight`,
      x: isSpotted ? Math.round(wing.position.x * 10) / 10 : null,
      z: isSpotted ? Math.round(wing.position.z * 10) / 10 : null,
      headingDeg: isSpotted ? headingDegreesFromOrientation(wing.orientation) : null,
      rangeMeters: isSpotted ? Math.round(wingContact.range) : null,
    })
  }

  const hostiles: TacticalHostileSnapshot[] = []
  let interceptTargetSpotted = false
  if (!playerAircraft.destroyed) {
    for (const role of ['enemyLead', 'enemyWing'] as const) {
      const contact = contactByRole.get(role)
      const aircraft = input.aircraft[role]
      if (!contact || !aircraft.present || aircraft.destroyed) continue
      const suffix = aircraft.id.slice(-1)
      const isInterceptTarget = input.mission === 'intercept' && role === 'enemyLead'
      if (isInterceptTarget) interceptTargetSpotted = true
      const nav = bearingAndDistance(px, pz, aircraft.position.x, aircraft.position.z)
      hostiles.push(
        Object.freeze({
          role,
          id: aircraft.id,
          label: `Dr.I ${suffix}`,
          x: Math.round(aircraft.position.x * 10) / 10,
          z: Math.round(aircraft.position.z * 10) / 10,
          headingDeg: headingDegreesFromOrientation(aircraft.orientation),
          rangeMeters: Math.round(contact.range),
          bearingDeg: nav.bearingDeg,
          isInterceptTarget,
          isSelectedTarget: input.targetId === aircraft.id,
        }),
      )
    }
  }

  return Object.freeze({
    mission: input.mission,
    missionTitle: input.mission === 'free-flight' ? 'Free Flight' : orders[input.mission].title,
    objective: input.objective ?? null,
    sectorLabel: input.sectorLabel.trim() || 'Picardy',
    homeAirfieldLabel: input.homeAirfieldLabel.trim() || 'Vert Galant',
    patrolCenterZ: input.patrolCenterZ,
    patrolRadiusMeters: input.patrolRadiusMeters,
    defenceRadiusMeters: input.defenceRadiusMeters,
    captureLineZ: input.captureLineZ,
    stopped: input.stopped,
    atBase: input.atBase,
    grounded: input.grounded,
    patrolVisited: phase.patrolVisited,
    timerSeconds: phase.timerSeconds,
    tick: input.tick,
    player: Object.freeze({
      x: Math.round(px * 10) / 10,
      z: Math.round(pz * 10) / 10,
      altitudeMeters: Math.max(0, Math.round(playerAircraft.position.y)),
      headingDeg: pHeading,
      cardinal: cardinalDirection(pHeading),
      speedMps: Math.max(0, Math.round(playerAircraft.speed * 10) / 10),
      destroyed: playerAircraft.destroyed,
    }),
    wingman: wingmanSnapshot,
    hostiles: Object.freeze(hostiles),
    interceptTargetSpotted,
    home: Object.freeze({
      label: input.homeAirfieldLabel.trim() || 'Vert Galant',
      x: input.homePosition.x,
      z: input.homePosition.z,
      bearingDeg: homeNav.bearingDeg,
      distanceMeters: homeNav.distanceMeters,
      highlightReturn: input.objective !== undefined,
    }),
    recon: input.recon ? Object.freeze({ ...input.recon }) : null,
    escort: input.escort ? Object.freeze({ ...input.escort }) : null,
  })
}

/**
 * Pick the best initial map coverage so nearby objectives stay zoomed in and readable,
 * while outer-sector navigation automatically switches to the full sector chart.
 */
export function recommendMapCoverage(
  snapshot: TacticalMapSnapshot,
  world: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): MapCoverageMode {
  if (world.sizeMeters <= 4000) return 'operational'
  if (snapshot.mission === 'free-flight' || snapshot.mission === 'recon' || snapshot.mission === 'escort') {
    return 'sector'
  }
  if (!isPointInOperationalBounds(snapshot.player.x, snapshot.player.z, 100)) return 'sector'
  if (
    snapshot.wingman.spotted &&
    snapshot.wingman.x !== null &&
    snapshot.wingman.z !== null &&
    !isPointInOperationalBounds(snapshot.wingman.x, snapshot.wingman.z, 100)
  ) {
    return 'sector'
  }
  for (const hostile of snapshot.hostiles) {
    if (!isPointInOperationalBounds(hostile.x, hostile.z, 100)) return 'sector'
  }
  return 'operational'
}

function readAircraft(team: TeamFlight, role: Role): TacticalAircraftInput {
  const view = team.planes[role]
  return {
    role,
    id: view.id,
    present: view.present,
    position: { x: view.state.position.x, y: view.state.position.y, z: view.state.position.z },
    orientation: {
      x: view.state.orientation.x,
      y: view.state.orientation.y,
      z: view.state.orientation.z,
      w: view.state.orientation.w,
    },
    speed: view.state.speed,
    destroyed: view.damage.destroyed,
    status: view.departure?.label ?? view.status,
    returningLabel: view.returningToBase?.label ?? null,
  }
}

/** Capture a read-only point-in-time snapshot from live campaign mission state. */
export function createSnapshotFromMission(
  mission: CampaignMission,
  team: TeamFlight,
  game: Flight,
  world: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): TacticalMapSnapshot {
  const playerRaw = readAircraft(team, 'player')
  const wingmanRaw = readAircraft(team, 'wingman')
  const wingmanService = mission.wingmanService
  const liveWing = team.planes.wingman
  const wingman = {
    ...wingmanRaw,
    status: wingmanStageLabel({
      serviceLabel: wingmanService.job ? wingmanService.label : null,
      departureLabel: liveWing.departure?.label ?? null,
      returningLabel: liveWing.returningToBase?.label ?? null,
      order: liveWing.order,
      status: liveWing.status,
    }),
    returningLabel: null,
  }
  const playerAltitude = game.grounded ? 0 : Math.max(0, game.clearance)
  const escortLive = mission.session.escort
  const reconLive = mission.reconProgress
  return buildTacticalMapSnapshot({
    mission: mission.mission,
    objective: mission.objective,
    sectorLabel: mission.campaign.battlefield.sector,
    homeAirfieldLabel: mission.campaign.battlefield.home,
    homePosition: { x: world.airfield.center[0], z: world.airfield.center[2] },
    patrolCenterZ: orders.patrol.z,
    patrolRadiusMeters: BRIEFING_MAP_GEOMETRY.patrolRadiusMeters,
    defenceRadiusMeters: BRIEFING_MAP_GEOMETRY.defenceRadiusMeters,
    captureLineZ: BRIEFING_MAP_GEOMETRY.captureLineZ,
    stopped: mission.stopped,
    atBase: mission.atBase,
    grounded: game.grounded,
    guidanceText: mission.guidance(),
    patrolVisited: mission.patrolVisited,
    tick: team.session.tick,
    targetId: team.session.targetId,
    contacts: team.session.contacts.map(c => ({
      role: c.role,
      id: c.id,
      friendly: c.friendly,
      range: c.range,
    })),
    aircraft: {
      player: {
        ...playerRaw,
        position: { ...playerRaw.position, y: playerAltitude },
      },
      wingman,
      enemyLead: readAircraft(team, 'enemyLead'),
      enemyWing: readAircraft(team, 'enemyWing'),
    },
    recon: reconLive,
    escort: escortLive ? {
      label: escortLive.label,
      x: Math.round(escortLive.state.position.x * 10) / 10,
      z: Math.round(escortLive.state.position.z * 10) / 10,
      headingDeg: headingDegreesFromOrientation(escortLive.state.orientation),
      waypointIndex: escortLive.waypointIndex,
      totalWaypoints: escortLive.totalWaypoints,
      completed: escortLive.completed,
      destroyed: escortLive.destroyed,
    } : null,
  })
}

/** Capture a read-only sector navigation snapshot from Free Flight (preserving fog of war). */
export function createFreeFlightSnapshot(
  game: Flight,
  world: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
  encounter?: FirstContactEncounter | null,
): TacticalMapSnapshot {
  const p = game.state
  const playerAltitude = game.grounded ? 0 : Math.max(0, game.clearance)
  const absent = (role: Role, id: string): TacticalAircraftInput => ({
    role,
    id,
    present: false,
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    speed: 0,
    destroyed: false,
    status: null,
    returningLabel: null,
  })

  const contacts: Array<Pick<Contact, 'role' | 'id' | 'friendly' | 'range'>> = []
  let enemyLead = absent('enemyLead', 'dr1-1')
  if (encounter?.active) {
    const eState = encounter.enemyState
    const eDmg = encounter.getEnemyDamageSnapshot()
    enemyLead = {
      role: 'enemyLead',
      id: 'dr1-1',
      present: true,
      position: { x: eState.position.x, y: eState.position.y, z: eState.position.z },
      orientation: {
        x: eState.orientation.x,
        y: eState.orientation.y,
        z: eState.orientation.z,
        w: eState.orientation.w,
      },
      speed: eState.speed,
      destroyed: eDmg.destroyed,
      status: 'Airborne',
      returningLabel: null,
    }
    if (!eDmg.destroyed) {
      const range = p.position.distanceTo(eState.position)
      if (range <= presets.Regular.sight && isLineOfSightClear(p.position, eState.position, game.surface)) {
        contacts.push({ role: 'enemyLead', id: 'dr1-1', friendly: false, range })
      }
    }
  }

  return buildTacticalMapSnapshot({
    mission: 'free-flight',
    sectorLabel: world.sizeMeters >= 16000 ? 'Picardy (20 km)' : world.sizeMeters > 4000 ? 'Picardy (8 km)' : 'Picardy (4 km)',
    homeAirfieldLabel: 'Vert Galant',
    homePosition: { x: world.airfield.center[0], z: world.airfield.center[2] },
    patrolCenterZ: orders.patrol.z,
    patrolRadiusMeters: BRIEFING_MAP_GEOMETRY.patrolRadiusMeters,
    defenceRadiusMeters: BRIEFING_MAP_GEOMETRY.defenceRadiusMeters,
    captureLineZ: BRIEFING_MAP_GEOMETRY.captureLineZ,
    stopped: game.phase === 'Parked' && p.speed === 0,
    atBase: game.serviceEligible,
    grounded: game.grounded,
    guidanceText: '',
    patrolVisited: false,
    tick: 0,
    targetId: null,
    contacts,
    aircraft: {
      player: {
        role: 'player',
        id: 'camel-1',
        present: true,
        position: { x: p.position.x, y: playerAltitude, z: p.position.z },
        orientation: { x: p.orientation.x, y: p.orientation.y, z: p.orientation.z, w: p.orientation.w },
        speed: p.speed,
        destroyed: game.phase === 'Crashed',
        status: game.phase,
        returningLabel: null,
      },
      wingman: absent('wingman', 'camel-2'),
      enemyLead,
      enemyWing: absent('enemyWing', 'dr1-2'),
    },
  })
}
