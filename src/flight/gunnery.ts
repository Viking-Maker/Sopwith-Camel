import {
  Combat,
  type Impact,
  type Projectile,
  type Shot,
  type Target,
  type Terrain,
  type Tuning,
  type Vec3,
} from '../combat/index.ts'
import { flightTelemetry, STEP_SECONDS } from '../physics/flight.ts'
import { surface } from './ground.ts'
import type { Flight } from './simulation.ts'

export interface PracticeTargetSpec {
  readonly id: string
  readonly name: string
  /** World-space center of the painted bullseye & hit sphere (meters). */
  readonly position: Readonly<Vec3>
  /** Forgiving arcade collision radius in meters aligned with visible bullseye + balloon. */
  readonly radius: number
  /** Damage required to destroy the practice target (C08 default is 10 dmg per hit). */
  readonly maxHealth: number
}

export interface PracticeTargetState {
  readonly spec: PracticeTargetSpec
  health: number
  destroyed: boolean
  /** Decaying visual hit reaction timer in [0, 1]. */
  hitFlash: number
  /** World-space hit impact direction hint for recoil wobble. */
  lastHitTime: number
}

export interface QueuedShotEvent {
  readonly shooterId?: string
  readonly projectileId: number
  readonly gun: 'left' | 'right'
  readonly tracer: boolean
  readonly position: Vec3
  readonly velocity: Vec3
}

export interface QueuedImpactEvent {
  readonly shooterId?: string
  readonly projectileId: number
  readonly gun: 'left' | 'right'
  readonly tracer: boolean
  readonly position: Vec3
  readonly targetId: string | null
  readonly damage: number
  readonly destroyedTarget: boolean
}

export interface GunneryHudSnapshot {
  readonly heat: number
  readonly overheated: boolean
  readonly canFire: boolean
  readonly firing: boolean
  readonly hitConfirm: number
  readonly killConfirm: number
  readonly practiceEnabled: boolean
  readonly targetsTotal: number
  readonly targetsDestroyed: number
  readonly practiceComplete: boolean
  readonly shotsFired: number
  readonly hitsLanded: number
}

/**
 * Five tethered WWI practice balloon targets near Vert Galant.
 * Positioned at approachable altitudes and kept clear of the grass runway (y = 0, z in [-340, 260])
 * and low-altitude takeoff/landing approach corridors.
 */
export const VERT_GALANT_PRACTICE_TARGETS: readonly PracticeTargetSpec[] = [
  {
    // Straight ahead of the airborne start (0, 300, 210) facing -Z north — immediate rewarding opening shot!
    id: 'practice-1',
    name: 'North Field Balloon',
    position: { x: 0, y: 296, z: -210 },
    radius: 7.5,
    maxHealth: 40,
  },
  {
    // Gentle right bank toward Saint-Leger ridge
    id: 'practice-2',
    name: 'Saint-Leger Ridge Balloon',
    position: { x: 320, y: 268, z: -500 },
    radius: 7.5,
    maxHealth: 40,
  },
  {
    // Scenic descent above the Somme stone bridge valley
    id: 'practice-3',
    name: 'Somme Crossing Balloon',
    position: { x: 600, y: 215, z: -320 },
    radius: 7.5,
    maxHealth: 40,
  },
  {
    // Sweeping east meadow turn well clear of the airfield apron
    id: 'practice-4',
    name: 'East Meadow Balloon',
    position: { x: 420, y: 245, z: 130 },
    radius: 7.5,
    maxHealth: 40,
  },
  {
    // West flank over patchwork fields near Bois de la Cote
    id: 'practice-5',
    name: 'West Woods Balloon',
    position: { x: -350, y: 280, z: -280 },
    radius: 7.5,
    maxHealth: 40,
  },
] as const

export interface MuzzleOffsets {
  readonly left: Readonly<Vec3>
  readonly right: Readonly<Vec3>
}

export const DEFAULT_CAMEL_MUZZLES: MuzzleOffsets = {
  left: { x: -0.125, y: 0.515, z: -1.51 },
  right: { x: 0.125, y: 0.515, z: -1.51 },
}

/**
 * Coordinates the authoritative C08 `Combat` simulation with Free Flight's 60 Hz fixed-step loop
 * and the optional Vert Galant target practice range.
 * Pure TypeScript / zero Three.js rendering or DOM dependencies.
 */
export class GunnerySession {
  readonly combat: Combat
  private readonly targets: PracticeTargetState[]
  private readonly activeSphereTargets: Target[] = []
  private readonly queuedShots: QueuedShotEvent[] = []
  private readonly queuedImpacts: QueuedImpactEvent[] = []
  private readonly velocityScratch: Vec3 = { x: 0, y: 0, z: 0 }
  private muzzles: MuzzleOffsets
  private practiceActive: boolean
  private elapsedSeconds = 0
  private hitConfirmTimer = 0
  private killConfirmTimer = 0
  private lastTrigger = false
  private shotsFiredCount = 0
  private hitsLandedCount = 0
  private wasOverheated = false
  private overheatTriggered = false

  constructor(options?: {
    shooterId?: string
    team?: string
    seed?: number
    tuning?: Partial<Tuning>
    muzzles?: MuzzleOffsets
    practiceEnabled?: boolean
    practiceSpecs?: readonly PracticeTargetSpec[]
  }) {
    this.combat = new Combat(
      options?.shooterId ?? 'camel-1',
      options?.team ?? 'RFC',
      options?.tuning,
      options?.seed ?? 1917,
    )
    this.muzzles = options?.muzzles ?? DEFAULT_CAMEL_MUZZLES
    this.practiceActive = options?.practiceEnabled ?? false
    const specs = options?.practiceSpecs ?? VERT_GALANT_PRACTICE_TARGETS
    this.targets = specs.map(spec => ({
      spec,
      health: spec.maxHealth,
      destroyed: false,
      hitFlash: 0,
      lastHitTime: -10,
    }))
    this.rebuildActiveTargets()
  }

  setMuzzles(muzzles: MuzzleOffsets): void {
    this.muzzles = {
      left: { x: muzzles.left.x, y: muzzles.left.y, z: muzzles.left.z },
      right: { x: muzzles.right.x, y: muzzles.right.y, z: muzzles.right.z },
    }
  }

  get practiceEnabled(): boolean {
    return this.practiceActive
  }

  setPracticeEnabled(enabled: boolean): void {
    if (this.practiceActive === enabled) return
    this.practiceActive = enabled
    this.resetTargets()
    this.rebuildActiveTargets()
  }

  get practiceTargets(): readonly PracticeTargetState[] {
    return this.targets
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

  get canFire(): boolean {
    return this.combat.canFire
  }

  get targetsDestroyed(): number {
    if (!this.practiceActive) return 0
    let count = 0
    for (const t of this.targets) {
      if (t.destroyed) count += 1
    }
    return count
  }

  get practiceComplete(): boolean {
    return this.practiceActive && this.targets.length > 0 && this.targetsDestroyed === this.targets.length
  }

  /** Advance one authoritative 60 Hz simulation step right after `Flight.tick`. */
  stepFromFlight(
    flight: Flight,
    trigger: boolean,
    terrain: Terrain = surface,
    extraTargets?: readonly Target[],
    onExternalHit?: (impact: Impact) => void,
  ): void {
    this.elapsedSeconds += STEP_SECONDS
    this.hitConfirmTimer = Math.max(0, this.hitConfirmTimer - STEP_SECONDS)
    this.killConfirmTimer = Math.max(0, this.killConfirmTimer - STEP_SECONDS)
    for (const target of this.targets) {
      if (target.hitFlash > 0) {
        target.hitFlash = Math.max(0, target.hitFlash - STEP_SECONDS * 4.5)
      }
    }

    const pose = flight.previous
    if (flight.grounded) {
      // Per docs/GUNNERY.md: use displacement / STEP_SECONDS on ground to avoid nose-up taxi drift
      this.velocityScratch.x = (flight.state.position.x - pose.position.x) / STEP_SECONDS
      this.velocityScratch.y = (flight.state.position.y - pose.position.y) / STEP_SECONDS
      this.velocityScratch.z = (flight.state.position.z - pose.position.z) / STEP_SECONDS
    } else {
      const vel = flightTelemetry(pose).velocity
      this.velocityScratch.x = vel.x
      this.velocityScratch.y = vel.y
      this.velocityScratch.z = vel.z
    }

    const effectiveTrigger = trigger && flight.mode === 'flying'
    this.lastTrigger = effectiveTrigger

    const targets = extraTargets && extraTargets.length > 0
      ? [...this.activeSphereTargets, ...extraTargets]
      : this.activeSphereTargets

    this.combat.step(
      {
        position: pose.position,
        orientation: pose.orientation,
        velocity: this.velocityScratch,
        muzzles: this.muzzles,
        trigger: effectiveTrigger,
      },
      targets,
      terrain,
    )

    if (this.combat.overheated && !this.wasOverheated) {
      this.overheatTriggered = true
    }
    this.wasOverheated = this.combat.overheated

    this.consumeTickEvents(this.combat.shots, this.combat.impacts, onExternalHit)
  }

  private consumeTickEvents(
    shots: readonly Shot[],
    impacts: readonly Impact[],
    onExternalHit?: (impact: Impact) => void,
  ): void {
    for (const shot of shots) {
      this.shotsFiredCount += 1
      this.queuedShots.push({
        shooterId: this.combat.shooterId,
        projectileId: shot.projectileId,
        gun: shot.gun,
        tracer: shot.tracer,
        position: { x: shot.position.x, y: shot.position.y, z: shot.position.z },
        velocity: { x: shot.velocity.x, y: shot.velocity.y, z: shot.velocity.z },
      })
    }

    let targetsChanged = false
    for (const impact of impacts) {
      let destroyedTarget = false
      if (impact.targetId) {
        const target = this.targets.find(t => t.spec.id === impact.targetId)
        if (target && !target.destroyed) {
          this.hitsLandedCount += 1
          target.health = Math.max(0, target.health - impact.damage)
          target.hitFlash = 1
          target.lastHitTime = this.elapsedSeconds
          this.hitConfirmTimer = 0.22
          if (target.health <= 0) {
            target.destroyed = true
            destroyedTarget = true
            this.killConfirmTimer = 0.48
            targetsChanged = true
          }
        } else if (!target) {
          // External moving target (e.g., Fokker Dr.I in First Contact)
          this.hitsLandedCount += 1
          this.hitConfirmTimer = 0.24
          onExternalHit?.(impact)
        }
      }

      this.queuedImpacts.push({
        shooterId: this.combat.shooterId,
        projectileId: impact.projectileId,
        gun: impact.gun,
        tracer: impact.tracer,
        position: { x: impact.position.x, y: impact.position.y, z: impact.position.z },
        targetId: impact.targetId,
        damage: impact.damage,
        destroyedTarget,
      })
    }

    if (targetsChanged) {
      this.rebuildActiveTargets()
    }
  }

  /** Drain queued shot/impact/overheat events for rendering and audio once per visual frame. */
  drainEvents(): {
    shots: QueuedShotEvent[]
    impacts: QueuedImpactEvent[]
    overheatJustTriggered: boolean
  } {
    const shots = this.queuedShots.splice(0, this.queuedShots.length)
    const impacts = this.queuedImpacts.splice(0, this.queuedImpacts.length)
    const overheatJustTriggered = this.overheatTriggered
    this.overheatTriggered = false
    return { shots, impacts, overheatJustTriggered }
  }

  getHudSnapshot(): GunneryHudSnapshot {
    const destroyed = this.targetsDestroyed
    const total = this.practiceActive ? this.targets.length : 0
    return {
      heat: this.combat.heat,
      overheated: this.combat.overheated,
      canFire: this.combat.canFire,
      firing: this.lastTrigger && !this.combat.overheated,
      hitConfirm: this.hitConfirmTimer,
      killConfirm: this.killConfirmTimer,
      practiceEnabled: this.practiceActive,
      targetsTotal: total,
      targetsDestroyed: destroyed,
      practiceComplete: this.practiceActive && total > 0 && destroyed === total,
      shotsFired: this.shotsFiredCount,
      hitsLanded: this.hitsLandedCount,
    }
  }

  private resetTargets(): void {
    for (const target of this.targets) {
      target.health = target.spec.maxHealth
      target.destroyed = false
      target.hitFlash = 0
      target.lastHitTime = -10
    }
  }

  private rebuildActiveTargets(): void {
    this.activeSphereTargets.length = 0
    if (!this.practiceActive) return
    for (const target of this.targets) {
      if (target.destroyed) continue
      this.activeSphereTargets.push({
        id: target.spec.id,
        team: 'PRACTICE',
        start: target.spec.position,
        end: target.spec.position,
        radius: target.spec.radius,
      })
    }
  }

  /** Clear all combat projectiles, heat, queued visual events, and restore practice targets. */
  reset(): void {
    this.combat.reset()
    this.queuedShots.length = 0
    this.queuedImpacts.length = 0
    this.elapsedSeconds = 0
    this.hitConfirmTimer = 0
    this.killConfirmTimer = 0
    this.lastTrigger = false
    this.shotsFiredCount = 0
    this.hitsLandedCount = 0
    this.wasOverheated = false
    this.overheatTriggered = false
    this.resetTargets()
    this.rebuildActiveTargets()
  }
}
