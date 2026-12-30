import { MathUtils, Quaternion, Vector3 } from 'three'
import { createPilot, fokkerDrI, type Behavior, type Difficulty, type Pilot } from '../ai/index.ts'
import {
  arcade,
  Combat,
  type Impact,
  type Projectile,
  type Shot,
  type Target,
  type Terrain,
  type Vec3,
} from '../combat/index.ts'
import {
  createFlightState,
  flightTelemetry,
  STEP_SECONDS,
  stepFlight,
  type FlightState,
} from '../physics/flight.ts'
import { surface } from './ground.ts'
import { AircraftDamage, type AircraftDamageSnapshot, type DamageAppliedEvent } from './damage.ts'
import type { MuzzleOffsets, QueuedImpactEvent, QueuedShotEvent } from './gunnery.ts'
import type { Flight } from './simulation.ts'

export const FIRST_CONTACT_AREA = Object.freeze({ x: 0, z: 0, radius: 1900 })
export const PLAYER_AIRCRAFT_ID = 'camel-1'
export const ENEMY_AIRCRAFT_ID = 'dr1-1'
export const PLAYER_TEAM = 'RFC'
export const ENEMY_TEAM = 'DE'
export const AIRCRAFT_HIT_RADIUS = 3.2
export const NEAR_MISS_RADIUS = 14

/** Local root-space LMG 08/15 muzzle positions matching src/aircraft/fokker-dri.ts. */
export const DEFAULT_FOKKER_MUZZLES: MuzzleOffsets = {
  left: { x: -0.132, y: 0.510, z: -1.43 },
  right: { x: 0.132, y: 0.510, z: -1.43 },
}

/**
 * Clean typed damage-event interface prepared for Task A09 (component damage & pilot injury).
 * Emitted when a projectile strikes an aircraft during First Contact without destroying it.
 */
export interface DamageEvent {
  readonly tick: number
  readonly timeSeconds: number
  readonly shooterId: string
  readonly shooterTeam: string
  readonly targetId: string
  readonly targetTeam: string
  readonly projectileId: number
  readonly gun: 'left' | 'right'
  readonly tracer: boolean
  readonly position: Vec3
  readonly shooterPosition: Vec3
  readonly damage: number
  readonly fraction: number
}

export interface NearMissEvent {
  readonly projectileId: number
  readonly distanceMeters: number
  readonly position: Vec3
}

export interface EnemyHudSnapshot {
  readonly active: boolean
  readonly difficulty: Difficulty
  readonly behavior: Behavior
  readonly enemyPosition: Vec3
  readonly enemyVelocity: Vec3
  readonly distanceMeters: number
  readonly visibleToAi: boolean
  readonly heat: number
  readonly overheated: boolean
  readonly shotsFired: number
  readonly hitsOnPlayer: number
  readonly playerHitsOnEnemy: number
  readonly incomingHitFlash: number
  /** World-space direction vector from player toward the source of the latest incoming hit. */
  readonly incomingHitFrom: Vec3 | null
  readonly leadPoint: Vec3 | null
}

export interface EncounterTickMetrics {
  readonly elapsedSeconds: number
  readonly enemyBehavior: Behavior
  readonly separationMeters: number
  readonly enemyTerrainClearance: number
  readonly enemyCrashed: boolean
  readonly playerCrashed: boolean
}

const DEFAULT_ENEMY_SEED = 91
const DEFAULT_ENEMY_COMBAT_SEED = 1918
const OCCLUSION_STEP_METERS = 15

/**
 * Check straight-line terrain occlusion between two world positions.
 * Returns true if the line of sight is unobstructed by terrain elevation.
 */
export function isLineOfSightClear(a: Vec3, b: Vec3, terrain: Terrain = surface): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dz = b.z - a.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < OCCLUSION_STEP_METERS) return true
  const steps = Math.max(2, Math.ceil(dist / OCCLUSION_STEP_METERS))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = a.x + dx * t
    const y = a.y + dy * t
    const z = a.z + dz * t
    if (terrain(x, z) >= y) return false
  }
  return true
}

/**
 * Compute a predictive lead point accounting for relative motion, projectile travel time,
 * inherited shooter velocity (via relative drift), and ballistic gravity drop.
 * Strictly advisory HUD helper — never alters aim or projectile trajectories.
 */
export function computeLeadPoint(
  shooterPos: Vec3,
  shooterVel: Vec3,
  targetPos: Vec3,
  targetVel: Vec3,
  projectileSpeed = arcade.speed,
  gravityDrop = arcade.drop,
): Vec3 {
  const rx = targetPos.x - shooterPos.x
  const ry = targetPos.y - shooterPos.y
  const rz = targetPos.z - shooterPos.z
  const dist = Math.hypot(rx, ry, rz)
  if (dist < 1 || projectileSpeed <= 0) {
    return { x: targetPos.x, y: targetPos.y, z: targetPos.z }
  }
  const vx = targetVel.x - shooterVel.x
  const vy = targetVel.y - shooterVel.y
  const vz = targetVel.z - shooterVel.z
  // One refinement pass keeps the estimate accurate even for crossing shots.
  let t = dist / projectileSpeed
  const px = rx + vx * t
  const py = ry + vy * t
  const pz = rz + vz * t
  t = Math.hypot(px, py, pz) / projectileSpeed
  return {
    x: targetPos.x + vx * t,
    y: targetPos.y + vy * t + 0.5 * gravityDrop * t * t,
    z: targetPos.z + vz * t,
  }
}

/**
 * Create the opening Fokker Dr.I flight state relative to the player's airborne spawn.
 * Spawns ~490 m ahead, slightly offset horizontally and vertically, on an oblique crossing
 * heading so the encounter opens visually compelling without an immediate head-on collision.
 */
export function createEnemySpawnState(player: FlightState, terrain: Terrain = surface): FlightState {
  const nose = new Vector3(0, 0, -1).applyQuaternion(player.orientation)
  const right = new Vector3(1, 0, 0).applyQuaternion(player.orientation)
  const heading = Math.atan2(nose.x, -nose.z)

  const spawn = createFlightState(40)
  const sx = player.position.x + nose.x * 485 + right.x * 58
  const sz = player.position.z + nose.z * 485 + right.z * 58
  const sy = Math.max(player.position.y + 24, terrain(sx, sz) + 120)
  spawn.position.set(sx, sy, sz)

  // Angled ~138 deg from player's heading (approaching from ahead-right at an oblique crossing pass)
  const enemyYaw = -(heading + 2.41)
  spawn.orientation.setFromAxisAngle(new Vector3(0, 1, 0), enemyYaw)
  // Slight initial left bank to read as alive immediately in the opening silhouette
  const bank = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.16)
  spawn.orientation.multiply(bank).normalize()
  return spawn
}

function pointToSegmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abz = b.z - a.z
  const apx = p.x - a.x
  const apy = p.y - a.y
  const apz = p.z - a.z
  const lenSq = abx * abx + aby * aby + abz * abz
  const t = lenSq > 1e-9 ? MathUtils.clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0
  return Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t)
}

/**
 * Pure TypeScript First Contact encounter controller managing one AI-piloted Fokker Dr.I
 * alongside the player's Sopwith Camel inside the shared 60 Hz fixed-step loop.
 */
export class FirstContactEncounter {
  readonly combat: Combat
  playerDamage: AircraftDamage
  private parked?: { damage: AircraftDamage, pose: FlightState }

  bindAirframes(active: AircraftDamage, spare: AircraftDamage, pose: FlightState) {
    this.playerDamage = active
    this.playerTargetScratch[0]!.id = active.aircraftId
    this.parked = { damage: spare, pose }
    this.playerTargetScratch.length = 1
    this.playerTargetScratch.push({ id: spare.aircraftId, team: PLAYER_TEAM, start: pose.position,
      end: pose.position, radius: AIRCRAFT_HIT_RADIUS })
  }

  readonly enemyDamage: AircraftDamage
  private pilot: Pilot
  private difficultySetting: Difficulty
  private enabled: boolean
  private readonly pilotSeed: number
  private muzzles: MuzzleOffsets
  private readonly area: { x: number; z: number; radius: number }

  enemyState: FlightState
  enemyPrevious: FlightState
  enemyThrottle = 0.68
  enemyCrashed = false
  visibleToAi = true

  private tickCount = 0
  private elapsedSeconds = 0
  private lastEnemyTrigger = false
  private enemyShotsFiredCount = 0
  private enemyHitsOnPlayerCount = 0
  private playerHitsOnEnemyCount = 0
  private incomingHitFlash = 0
  private incomingHitFrom: Vec3 | null = null
  private lastSeparation = 490
  private minSeparation = Infinity
  private enemyAttackSeconds = 0

  private readonly queuedShots: QueuedShotEvent[] = []
  private readonly queuedImpacts: QueuedImpactEvent[] = []
  private readonly queuedDamage: DamageEvent[] = []
  private readonly queuedAppliedDamage: DamageAppliedEvent[] = []
  private readonly queuedNearMisses: NearMissEvent[] = []
  private readonly nearMissedIds = new Set<number>()
  private readonly prevProjectilePos = new Map<number, Vec3>()

  private readonly playerTargetScratch: Target[] = [
    {
      id: PLAYER_AIRCRAFT_ID,
      team: PLAYER_TEAM,
      start: { x: 0, y: 0, z: 0 },
      end: { x: 0, y: 0, z: 0 },
      radius: AIRCRAFT_HIT_RADIUS,
    },
  ]
  private readonly enemyTargetScratch: Target = {
    id: ENEMY_AIRCRAFT_ID,
    team: ENEMY_TEAM,
    start: { x: 0, y: 0, z: 0 },
    end: { x: 0, y: 0, z: 0 },
    radius: AIRCRAFT_HIT_RADIUS,
  }

  constructor(options?: {
    enabled?: boolean
    difficulty?: Difficulty
    pilotSeed?: number
    combatSeed?: number
    muzzles?: MuzzleOffsets
    area?: { x: number; z: number; radius: number }
    playerSpawn?: FlightState
    terrain?: Terrain
  }) {
    this.enabled = options?.enabled ?? false
    this.difficultySetting = options?.difficulty ?? 'Recruit'
    this.pilotSeed = options?.pilotSeed ?? DEFAULT_ENEMY_SEED
    this.muzzles = options?.muzzles ?? DEFAULT_FOKKER_MUZZLES
    this.area = options?.area ?? FIRST_CONTACT_AREA
    this.pilot = createPilot(this.pilotSeed, this.difficultySetting)
    this.combat = new Combat(
      ENEMY_AIRCRAFT_ID,
      ENEMY_TEAM,
      {},
      options?.combatSeed ?? DEFAULT_ENEMY_COMBAT_SEED,
    )
    this.playerDamage = new AircraftDamage(PLAYER_AIRCRAFT_ID, 1917)
    this.enemyDamage = new AircraftDamage(ENEMY_AIRCRAFT_ID, (options?.combatSeed ?? DEFAULT_ENEMY_COMBAT_SEED) + 17)
    const refPlayer = options?.playerSpawn ?? this.defaultAirSpawn(options?.terrain ?? surface)
    this.enemyState = this.enemyPrevious = createEnemySpawnState(refPlayer, options?.terrain ?? surface)
  }

  private defaultAirSpawn(terrain: Terrain): FlightState {
    const s = createFlightState(40)
    s.position.set(0, terrain(0, 210) + 300, 210)
    return s
  }

  get active(): boolean {
    return this.enabled
  }

  get difficulty(): Difficulty {
    return this.difficultySetting
  }

  get behavior(): Behavior {
    return this.pilot.behavior
  }

  get projectiles(): readonly Projectile[] {
    return this.combat.projectiles
  }

  get heat(): number {
    return this.combat.heat
  }

  get overheated(): boolean {
    return this.combat.overheated
  }

  get shotsFired(): number {
    return this.enemyShotsFiredCount
  }

  get hitsOnPlayer(): number {
    return this.enemyHitsOnPlayerCount
  }

  get playerHitsOnEnemy(): number {
    return this.playerHitsOnEnemyCount
  }

  get minSeparationMeters(): number {
    return this.minSeparation
  }

  get attackSeconds(): number {
    return this.enemyAttackSeconds
  }

  get lastSeparationMeters(): number {
    return this.lastSeparation
  }

  get currentEnemyTarget(): Target {
    return this.enemyTargetScratch
  }

  setMuzzles(muzzles: MuzzleOffsets): void {
    this.muzzles = {
      left: { x: muzzles.left.x, y: muzzles.left.y, z: muzzles.left.z },
      right: { x: muzzles.right.x, y: muzzles.right.y, z: muzzles.right.z },
    }
  }

  setDifficulty(difficulty: Difficulty): void {
    if (this.difficultySetting === difficulty) return
    this.difficultySetting = difficulty
    this.pilot = createPilot(this.pilotSeed, difficulty)
  }

  setEnabled(enabled: boolean, playerState?: FlightState, terrain: Terrain = surface): void {
    this.enabled = enabled
    this.reset(playerState, terrain)
  }

  /**
   * Step enemy AI observation and flight physics using both aircraft's starting poses.
   * Call this inside the 60 Hz fixed-step loop right AFTER player `Flight.tick` has run,
   * using `flight.previous` as the player's tick-start observation pose and `flight.state`
   * as the player's tick-end collision pose.
   */
  stepFromFlight(flight: Flight, terrain: Terrain = flight.surface): void {
    this.stepTick(flight.previous, flight.state, terrain)
  }

  /**
   * Pure fixed-step tick accepting explicit player start and end poses.
   * Order strictly matches docs/ENEMY_AI.md:
   * 1. Observe both aircraft's starting poses (with terrain occlusion check).
   * 2. Advance enemy aircraft via shared stepFlight(..., fokkerDrI).
   * 3. Step enemy Combat against player's moving collision volume [playerStart -> playerEnd].
   * 4. Consume enemy shot, impact, damage, and near-miss events.
   */
  stepTick(
    playerStart: FlightState,
    playerEnd: FlightState,
    terrain: Terrain = surface,
  ): EncounterTickMetrics {
    if (!this.enabled) {
      return {
        elapsedSeconds: this.elapsedSeconds,
        enemyBehavior: this.pilot.behavior,
        separationMeters: 0,
        enemyTerrainClearance: 0,
        enemyCrashed: false,
        playerCrashed: false,
      }
    }

    this.tickCount += 1
    this.elapsedSeconds += STEP_SECONDS
    this.incomingHitFlash = Math.max(0, this.incomingHitFlash - STEP_SECONDS * 2.8)
    this.playerDamage.step(STEP_SECONDS)
    this.enemyDamage.step(STEP_SECONDS)

    const ownStart = this.enemyState
    this.enemyPrevious = ownStart

    const clearLos = isLineOfSightClear(ownStart.position, playerStart.position, terrain)
    this.visibleToAi = clearLos

    const playerVel = flightTelemetry(playerStart).velocity
    const { flight: pilotFlight, trigger } = this.pilot.step({
      own: ownStart,
      terrain,
      area: this.area,
      weapon: this.combat,
      target: clearLos
        ? {
            position: { x: playerStart.position.x, y: playerStart.position.y, z: playerStart.position.z },
            velocity: { x: playerVel.x, y: playerVel.y, z: playerVel.z },
          }
        : null,
    })

    if (this.pilot.behavior === 'attack') {
      this.enemyAttackSeconds += STEP_SECONDS
    }

    const modulatedFlight = this.enemyDamage.modulateInput(pilotFlight)
    const damagedConfig = this.enemyDamage.applyToConfig(fokkerDrI)
    this.enemyThrottle = modulatedFlight.throttle
    this.enemyState = this.enemyCrashed ? ownStart : stepFlight(ownStart, modulatedFlight, damagedConfig)

    // Keep enemy softly above ground floor while recording real terrain impact outcomes.
    const groundY = terrain(this.enemyState.position.x, this.enemyState.position.z)
    const clearance = this.enemyState.position.y - groundY
    if (!this.enemyCrashed && clearance <= 1.5) {
      this.enemyCrashed = true
      this.enemyDamage.recordGroundImpact(false)
      this.enemyState.position.y = groundY + 1.5
      this.enemyState = { ...this.enemyState, speed: 0, rollRate: 0, pitchRate: 0 }
    }

    // Update enemy target volume for player's Combat sweep (both aircraft have now advanced).
    this.enemyTargetScratch.start = ownStart.position
    this.enemyTargetScratch.end = this.enemyState.position

    // Cache pre-step projectile positions for near-miss detection.
    this.prevProjectilePos.clear()
    for (const p of this.combat.projectiles) {
      this.prevProjectilePos.set(p.projectileId, { x: p.position.x, y: p.position.y, z: p.position.z })
    }

    // Step enemy Combat against player's moving collision volume.
    const playerTarget = this.playerTargetScratch[0]!
    playerTarget.start = playerStart.position
    playerTarget.end = playerEnd.position

    const ownVel = flightTelemetry(ownStart, damagedConfig).velocity
    const allowFire = this.enemyDamage.shouldAllowFire(trigger)
    this.lastEnemyTrigger = allowFire
    this.combat.step(
      {
        position: ownStart.position,
        orientation: ownStart.orientation,
        velocity: ownVel,
        muzzles: this.muzzles,
        trigger: allowFire,
      },
      this.playerTargetScratch,
      terrain,
    )

    this.consumeEnemyEvents(this.combat.shots, this.combat.impacts, ownStart.position, playerEnd)
    this.detectNearMisses(playerEnd.position)

    const sep = this.enemyState.position.distanceTo(playerEnd.position)
    this.lastSeparation = sep
    if (sep < this.minSeparation) this.minSeparation = sep

    return {
      elapsedSeconds: this.elapsedSeconds,
      enemyBehavior: this.pilot.behavior,
      separationMeters: sep,
      enemyTerrainClearance: clearance,
      enemyCrashed: this.enemyCrashed,
      playerCrashed: playerEnd.position.y - terrain(playerEnd.position.x, playerEnd.position.z) <= 1.5,
    }
  }

  private consumeEnemyEvents(
    shots: readonly Shot[],
    impacts: readonly Impact[],
    shooterPos: Vec3,
    playerPose: FlightState,
  ): void {
    for (const shot of shots) {
      this.enemyShotsFiredCount += 1
      this.queuedShots.push({
        shooterId: ENEMY_AIRCRAFT_ID,
        projectileId: shot.projectileId,
        gun: shot.gun,
        tracer: shot.tracer,
        position: { x: shot.position.x, y: shot.position.y, z: shot.position.z },
        velocity: { x: shot.velocity.x, y: shot.velocity.y, z: shot.velocity.z },
      })
    }

    for (const impact of impacts) {
      const isPlayerHit = impact.targetId === this.playerDamage.aircraftId
      const parked = this.parked
      if (parked && impact.targetId === parked.damage.aircraftId) {
        parked.damage.applyDamageEvent({ ...impact, targetId: parked.damage.aircraftId,
          targetTeam: PLAYER_TEAM, shooterTeam: ENEMY_TEAM, shooterPosition: shooterPos,
          timeSeconds: this.elapsedSeconds, tick: this.tickCount },
        parked.pose.position, parked.pose.orientation)
      }
      if (isPlayerHit) {
        this.enemyHitsOnPlayerCount += 1
        this.incomingHitFlash = 1
        this.incomingHitFrom = { x: shooterPos.x, y: shooterPos.y, z: shooterPos.z }
        const damageEvent: DamageEvent = {
          tick: this.tickCount,
          timeSeconds: this.elapsedSeconds,
          shooterId: ENEMY_AIRCRAFT_ID,
          shooterTeam: ENEMY_TEAM,
          targetId: this.playerDamage.aircraftId,
          targetTeam: PLAYER_TEAM,
          projectileId: impact.projectileId,
          gun: impact.gun,
          tracer: impact.tracer,
          position: { x: impact.position.x, y: impact.position.y, z: impact.position.z },
          shooterPosition: { x: shooterPos.x, y: shooterPos.y, z: shooterPos.z },
          damage: impact.damage,
          fraction: impact.fraction,
        }
        this.queuedDamage.push(damageEvent)
        const applied = this.playerDamage.applyDamageEvent(
          damageEvent,
          playerPose.position,
          playerPose.orientation,
        )
        if (applied) this.queuedAppliedDamage.push(applied)
      }

      this.queuedImpacts.push({
        shooterId: ENEMY_AIRCRAFT_ID,
        projectileId: impact.projectileId,
        gun: impact.gun,
        tracer: impact.tracer,
        position: { x: impact.position.x, y: impact.position.y, z: impact.position.z },
        targetId: impact.targetId,
        damage: impact.damage,
        destroyedTarget: false,
      })
    }
  }

  private detectNearMisses(playerPos: Vec3): void {
    for (const p of this.combat.projectiles) {
      if (this.nearMissedIds.has(p.projectileId)) continue
      const prev = this.prevProjectilePos.get(p.projectileId)
      if (!prev) continue
      const d = pointToSegmentDistance(playerPos, prev, p.position)
      if (d > AIRCRAFT_HIT_RADIUS && d <= NEAR_MISS_RADIUS) {
        this.nearMissedIds.add(p.projectileId)
        this.queuedNearMisses.push({
          projectileId: p.projectileId,
          distanceMeters: d,
          position: { x: p.position.x, y: p.position.y, z: p.position.z },
        })
      }
    }
    // Keep set bounded
    if (this.nearMissedIds.size > 128) {
      this.nearMissedIds.clear()
    }
  }

  /**
   * Record a player hit on the enemy aircraft (called after player's Combat tick consumes impacts)
   * and apply it once through the shared AircraftDamage system.
   */
  recordPlayerHitOnEnemy(impact: Impact, playerPos: Vec3): DamageEvent {
    this.playerHitsOnEnemyCount += 1
    const event: DamageEvent = {
      tick: this.tickCount,
      timeSeconds: this.elapsedSeconds,
      shooterId: impact.shooterId,
      shooterTeam: PLAYER_TEAM,
      targetId: ENEMY_AIRCRAFT_ID,
      targetTeam: ENEMY_TEAM,
      projectileId: impact.projectileId,
      gun: impact.gun,
      tracer: impact.tracer,
      position: { x: impact.position.x, y: impact.position.y, z: impact.position.z },
      shooterPosition: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
      damage: impact.damage,
      fraction: impact.fraction,
    }
    this.queuedDamage.push(event)
    const applied = this.enemyDamage.applyDamageEvent(
      event,
      this.enemyState.position,
      this.enemyState.orientation,
    )
    if (applied) this.queuedAppliedDamage.push(applied)
    return event
  }

  getEnemyDamageSnapshot(): AircraftDamageSnapshot {
    return this.enemyDamage.getSnapshot(false)
  }

  getPlayerDamageSnapshot(serviceEligible = false): AircraftDamageSnapshot {
    return this.playerDamage.getSnapshot(serviceEligible)
  }

  drainEvents(): {
    shots: QueuedShotEvent[]
    impacts: QueuedImpactEvent[]
    damageEvents: DamageEvent[]
    damageApplied: DamageAppliedEvent[]
    nearMisses: NearMissEvent[]
  } {
    return {
      shots: this.queuedShots.splice(0, this.queuedShots.length),
      impacts: this.queuedImpacts.splice(0, this.queuedImpacts.length),
      damageEvents: this.queuedDamage.splice(0, this.queuedDamage.length),
      damageApplied: this.queuedAppliedDamage.splice(0, this.queuedAppliedDamage.length),
      nearMisses: this.queuedNearMisses.splice(0, this.queuedNearMisses.length),
    }
  }

  getHudSnapshot(playerState: FlightState): EnemyHudSnapshot {
    const enemyVel = flightTelemetry(this.enemyState, fokkerDrI).velocity
    const playerVel = flightTelemetry(playerState).velocity
    const dist = this.enemyState.position.distanceTo(playerState.position)
    const leadPoint = this.enabled
      ? computeLeadPoint(
          playerState.position,
          playerVel,
          this.enemyState.position,
          enemyVel,
        )
      : null

    return {
      active: this.enabled,
      difficulty: this.difficultySetting,
      behavior: this.pilot.behavior,
      enemyPosition: {
        x: this.enemyState.position.x,
        y: this.enemyState.position.y,
        z: this.enemyState.position.z,
      },
      enemyVelocity: { x: enemyVel.x, y: enemyVel.y, z: enemyVel.z },
      distanceMeters: dist,
      visibleToAi: this.visibleToAi,
      heat: this.combat.heat,
      overheated: this.combat.overheated,
      shotsFired: this.enemyShotsFiredCount,
      hitsOnPlayer: this.enemyHitsOnPlayerCount,
      playerHitsOnEnemy: this.playerHitsOnEnemyCount,
      incomingHitFlash: this.incomingHitFlash,
      incomingHitFrom: this.incomingHitFrom,
      leadPoint,
    }
  }

  reset(playerSpawn?: FlightState, terrain: Terrain = surface): void {
    this.pilot.reset()
    this.combat.reset()
    this.playerDamage.reset()
    this.enemyDamage.reset()
    const refPlayer = playerSpawn ?? this.defaultAirSpawn(terrain)
    this.enemyState = this.enemyPrevious = createEnemySpawnState(refPlayer, terrain)
    this.enemyThrottle = 0.68
    this.enemyCrashed = false
    this.visibleToAi = true
    this.tickCount = 0
    this.elapsedSeconds = 0
    this.lastEnemyTrigger = false
    this.enemyShotsFiredCount = 0
    this.enemyHitsOnPlayerCount = 0
    this.playerHitsOnEnemyCount = 0
    this.incomingHitFlash = 0
    this.incomingHitFrom = null
    this.lastSeparation = this.enemyState.position.distanceTo(refPlayer.position)
    this.minSeparation = Infinity
    this.enemyAttackSeconds = 0
    this.queuedShots.length = 0
    this.queuedImpacts.length = 0
    this.queuedDamage.length = 0
    this.queuedAppliedDamage.length = 0
    this.queuedNearMisses.length = 0
    this.nearMissedIds.clear()
    this.prevProjectilePos.clear()
    this.enemyTargetScratch.start = this.enemyState.position
    this.enemyTargetScratch.end = this.enemyState.position
  }

  /** Expose last enemy trigger state for tests and diagnostics. */
  get triggering(): boolean {
    return this.lastEnemyTrigger
  }
}
