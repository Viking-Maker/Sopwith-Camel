import { MathUtils, Quaternion, Vector3 } from 'three'
import type { AircraftConfig, FlightInput } from '../physics/flight.ts'
import type { DamageEvent } from './encounter.ts'

export type DamageComponent =
  | 'structure'
  | 'engine'
  | 'leftWing'
  | 'rightWing'
  | 'tail'
  | 'fuel'
  | 'guns'
  | 'pilot'

export type DestructionOutcome =
  | 'none'
  | 'engine-failure'
  | 'forced-landing'
  | 'uncontrolled-descent'
  | 'structural-failure'
  | 'burning'
  | 'ground-impact'

export type SmokeLevel = 'none' | 'light' | 'heavy'

export interface DamageTuning {
  readonly baseImpactDamage: number
  readonly structureShare: number
  readonly componentDamageScale: number
  readonly enginePowerFloor: number
  readonly wingRollFloor: number
  readonly tailTurnFloor: number
  readonly tailPitchFloor: number
  readonly maxAsymmetricRollBias: number
  readonly dragIncreaseMax: number
  readonly fuelLeakThreshold: number
  readonly fuelFireThreshold: number
  readonly fuelFireChancePerHit: number
  readonly fireDpsFuel: number
  readonly fireDpsStructure: number
  readonly fireDpsEngine: number
  readonly fireDpsPilot: number
  readonly gunDamagePerHit: number
  readonly gunMisfireThreshold: number
  readonly pilotHitChance: number
  readonly pilotDamagePerHit: number
  readonly wingLossThreshold: number
  readonly engineFailureThreshold: number
  readonly criticalThreshold: number
  readonly damagedThreshold: number
}

/**
 * Default arcade-friendly WWI damage tuning.
 * Keeps aircraft survivable for rewarding dogfights while producing clear progressive consequences.
 */
export const DEFAULT_DAMAGE_TUNING: DamageTuning = Object.freeze({
  baseImpactDamage: 10,
  structureShare: 0.45,
  componentDamageScale: 1.8,
  enginePowerFloor: 0.0,
  wingRollFloor: 0.35,
  tailTurnFloor: 0.38,
  tailPitchFloor: 0.48,
  maxAsymmetricRollBias: 0.16,
  dragIncreaseMax: 0.0014,
  fuelLeakThreshold: 0.68,
  fuelFireThreshold: 0.45,
  fuelFireChancePerHit: 0.28,
  fireDpsFuel: 0.035,
  fireDpsStructure: 0.042,
  fireDpsEngine: 0.025,
  fireDpsPilot: 0.015,
  gunDamagePerHit: 0.26,
  gunMisfireThreshold: 0.55,
  pilotHitChance: 0.32,
  pilotDamagePerHit: 0.24,
  wingLossThreshold: 0.0,
  engineFailureThreshold: 0.0,
  criticalThreshold: 0.3,
  damagedThreshold: 0.72,
})

export interface AircraftCondition {
  structure: number
  engine: number
  leftWing: number
  rightWing: number
  tail: number
  fuel: number
  guns: number
  pilot: number
}

export interface DamageAppliedEvent {
  readonly aircraftId: string
  readonly component: DamageComponent
  readonly localHit: { readonly x: number; readonly y: number; readonly z: number }
  readonly worldHit: { readonly x: number; readonly y: number; readonly z: number }
  readonly damageAmount: number
  readonly startedLeak: boolean
  readonly startedFire: boolean
  readonly pilotInjured: boolean
  readonly outcome: DestructionOutcome
  readonly newlyDestroyed: boolean
}

export interface AircraftDamageSnapshot {
  readonly aircraftId: string
  readonly condition: Readonly<AircraftCondition>
  readonly leakingFuel: boolean
  readonly onFire: boolean
  readonly fireIntensity: number
  readonly smokeLevel: SmokeLevel
  readonly destroyed: boolean
  readonly outcome: DestructionOutcome
  readonly engineFailed: boolean
  readonly wingDetached: 'left' | 'right' | null
  readonly propellerFactor: number
  readonly canFireGuns: boolean
  readonly hitCount: number
  readonly detachedPartsCount: number
  readonly lastComponentHit: DamageComponent | null
  readonly recentHitFlash: number
  /** True only when the aircraft is damaged and the player meets existing Flight.serviceEligible. */
  readonly repairAvailable: boolean
}

export interface FlightDamageModifiers {
  readonly powerFactor: number
  readonly rollBias: number
  readonly pitchBias: number
  readonly fireDisabled: boolean
  readonly engineSputter: number
  readonly propellerFactor: number
}

/**
 * Classify an impact position in aircraft-local space (+X right, +Y up, -Z forward).
 * Dimensions match both Sopwith Camel (8.53 m span, 5.72 m length) and Fokker Dr.I (7.19 m span, 5.77 m length).
 */
export function classifyLocalHit(
  localPos: { x: number; y: number; z: number },
  rollRandom: number,
): DamageComponent {
  const { x, y, z } = localPos

  // Tailplane, elevators, rudder, aft fuselage
  if (z > 1.35) {
    return 'tail'
  }
  // Outer and mid wings (port / starboard)
  if (x < -0.68) {
    return 'leftWing'
  }
  if (x > 0.68) {
    return 'rightWing'
  }
  // Forward nose, cowling, rotary engine & propeller
  if (z < -0.95) {
    if (y > 0.36 && Math.abs(x) < 0.38) {
      return 'guns'
    }
    return 'engine'
  }
  // Forward-upper fuselage deck around synchronized machine guns
  if (z < -0.15 && y > 0.38 && Math.abs(x) < 0.34) {
    return 'guns'
  }
  // Cockpit area: separate chance to injure pilot
  if (z >= -0.25 && z <= 0.95 && y > 0.12 && Math.abs(x) < 0.45 && rollRandom < 0.42) {
    return 'pilot'
  }
  // Central fuselage tank behind cockpit / firewall
  if (z >= -0.95 && z <= 0.55) {
    return 'fuel'
  }
  return 'structure'
}

function clamp01(value: number): number {
  return MathUtils.clamp(value, 0, 1)
}

/**
 * Shared, typed, renderer-independent aircraft damage tracker for both Sopwith Camel and Fokker Dr.I.
 * Strictly deterministic via seeded LCG randomness, prevents duplicate impact & destruction events,
 * and never regenerates health or repairs aircraft in flight.
 */
export class AircraftDamage {
  readonly aircraftId: string
  readonly tuning: DamageTuning

  private readonly initialSeed: number
  private rngState: number
  private readonly condition: AircraftCondition
  private readonly consumedKeys = new Set<string>()
  private readonly detachedParts: string[] = []

  private leakingFuel = false
  private onFire = false
  private fireAge = 0
  private destroyed = false
  private outcome: DestructionOutcome = 'none'
  private wingDetached: 'left' | 'right' | null = null
  private hitCount = 0
  private lastComponentHit: DamageComponent | null = null
  private recentHitFlash = 0
  private elapsedSeconds = 0
  private readonly worldScratch = new Vector3()
  private readonly invQuat = new Quaternion()

  constructor(
    aircraftId: string,
    seed = 1917,
    tuning: Partial<DamageTuning> = {},
  ) {
    this.aircraftId = aircraftId
    this.initialSeed = seed >>> 0
    this.rngState = this.initialSeed
    this.tuning = { ...DEFAULT_DAMAGE_TUNING, ...tuning }
    this.condition = {
      structure: 1,
      engine: 1,
      leftWing: 1,
      rightWing: 1,
      tail: 1,
      fuel: 1,
      guns: 1,
      pilot: 1,
    }
  }

  private random(): number {
    this.rngState = (Math.imul(1664525, this.rngState) + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  // Load a detached roster into a fresh battle. Projectile IDs belong to the old battle.
  restoreCondition(snapshot: AircraftDamageSnapshot) {
    if (snapshot.aircraftId !== this.aircraftId || !Number.isSafeInteger(snapshot.hitCount) ||
      snapshot.hitCount < 0 || !['none', 'engine-failure', 'forced-landing', 'uncontrolled-descent',
        'structural-failure', 'burning', 'ground-impact'].includes(snapshot.outcome) ||
      ![null, 'left', 'right'].includes(snapshot.wingDetached) ||
      [snapshot.leakingFuel, snapshot.onFire, snapshot.destroyed]
        .some(value => typeof value !== 'boolean')) throw new Error('Invalid damage record')
    for (const part of Object.keys(this.condition) as DamageComponent[]) {
      const value = snapshot.condition[part]
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid aircraft condition')
    }
    for (const part of Object.keys(this.condition) as DamageComponent[]) this.condition[part] = snapshot.condition[part]
    this.leakingFuel = snapshot.leakingFuel
    this.onFire = snapshot.onFire
    this.fireAge = snapshot.onFire ? 2.5 : 0
    this.destroyed = snapshot.destroyed
    this.outcome = snapshot.outcome
    this.wingDetached = snapshot.wingDetached
    this.hitCount = snapshot.hitCount
    this.lastComponentHit = snapshot.lastComponentHit
  }

  get state(): Readonly<AircraftCondition> {
    return this.condition
  }

  get hitsReceived() { return this.hitCount }

  // A surviving deadstick landing ends a duel but can leave a repairable airframe.
  get isLost() {
    const c = this.condition
    return this.destroyed && (this.outcome !== 'forced-landing' || c.structure <= 0 ||
      c.pilot <= 0 || this.wingDetached !== null || (this.onFire && c.fuel <= 0))
  }

  // Timed ground work preserves projectile deduplication, combat history and RNG.
  repairAirframe() {
    if (this.isLost) return
    const c = this.condition
    c.structure = c.engine = c.leftWing = c.rightWing = c.tail = c.fuel = c.guns = 1
    this.leakingFuel = this.onFire = this.destroyed = false
    this.fireAge = 0
    this.outcome = 'none'
  }

  treatPilot() {
    if (this.condition.pilot > 0) this.condition.pilot = 1
  }

  transferPilotTo(replacement: AircraftDamage) {
    replacement.condition.pilot = this.condition.pilot
    this.condition.pilot = 1
  }

  get isDestroyed(): boolean {
    return this.destroyed
  }

  get isOnFire(): boolean {
    return this.onFire
  }

  get isLeakingFuel(): boolean {
    return this.leakingFuel
  }

  get destructionOutcome(): DestructionOutcome {
    return this.outcome
  }

  get engineFailed(): boolean {
    return this.condition.engine <= this.tuning.engineFailureThreshold
  }

  get isDamaged(): boolean {
    const c = this.condition
    return (
      c.structure < 1 ||
      c.engine < 1 ||
      c.leftWing < 1 ||
      c.rightWing < 1 ||
      c.tail < 1 ||
      c.fuel < 1 ||
      c.guns < 1 ||
      c.pilot < 1 ||
      this.leakingFuel ||
      this.onFire ||
      this.destroyed
    )
  }

  /**
   * Apply one authoritative A08 DamageEvent using aircraft pose to map the world hit
   * into aircraft-local component regions. Duplicate `(shooterId, projectileId)` events are ignored.
   */
  applyDamageEvent(
    event: DamageEvent,
    aircraftPos: { x: number; y: number; z: number },
    aircraftOrientation: Quaternion,
    explicitComponent?: DamageComponent,
  ): DamageAppliedEvent | null {
    if (event.targetId !== this.aircraftId) return null
    const key = `${event.shooterId}:${event.projectileId}`
    if (this.consumedKeys.has(key)) return null
    this.consumedKeys.add(key)
    if (this.consumedKeys.size > 512) {
      const oldest = this.consumedKeys.values().next().value
      if (oldest !== undefined) this.consumedKeys.delete(oldest)
    }

    this.invQuat.copy(aircraftOrientation).invert()
    this.worldScratch.set(
      event.position.x - aircraftPos.x,
      event.position.y - aircraftPos.y,
      event.position.z - aircraftPos.z,
    )
    this.worldScratch.applyQuaternion(this.invQuat)

    const component = explicitComponent ?? classifyLocalHit(this.worldScratch, this.random())
    const normalized = Math.max(0.02, (event.damage / Math.max(1, this.tuning.baseImpactDamage)) * 0.1)
    const compDelta = normalized * this.tuning.componentDamageScale
    const structDelta = normalized * this.tuning.structureShare

    const wasLeaking = this.leakingFuel
    const wasOnFire = this.onFire
    const prevPilot = this.condition.pilot

    this.hitCount += 1
    this.lastComponentHit = component
    this.recentHitFlash = 1

    this.condition.structure = clamp01(this.condition.structure - structDelta)

    let pilotInjured = false
    switch (component) {
      case 'engine':
        this.condition.engine = clamp01(this.condition.engine - compDelta)
        break
      case 'leftWing':
        this.condition.leftWing = clamp01(this.condition.leftWing - compDelta)
        break
      case 'rightWing':
        this.condition.rightWing = clamp01(this.condition.rightWing - compDelta)
        break
      case 'tail':
        this.condition.tail = clamp01(this.condition.tail - compDelta)
        break
      case 'fuel':
        this.condition.fuel = clamp01(this.condition.fuel - compDelta * 1.15)
        if (this.condition.fuel <= this.tuning.fuelLeakThreshold) {
          this.leakingFuel = true
        }
        if (
          !this.onFire &&
          this.condition.fuel <= this.tuning.fuelFireThreshold &&
          this.random() < this.tuning.fuelFireChancePerHit
        ) {
          this.onFire = true
        }
        break
      case 'guns':
        this.condition.guns = clamp01(this.condition.guns - this.tuning.gunDamagePerHit)
        break
      case 'pilot':
        this.condition.pilot = clamp01(this.condition.pilot - this.tuning.pilotDamagePerHit)
        pilotInjured = this.condition.pilot < prevPilot
        break
      case 'structure':
        this.condition.structure = clamp01(this.condition.structure - compDelta * 0.55)
        break
    }

    // Secondary pilot injury chance on cockpit/fuselage hits
    if (component !== 'pilot' && component === 'fuel' && this.random() < this.tuning.pilotHitChance * 0.5) {
      this.condition.pilot = clamp01(this.condition.pilot - this.tuning.pilotDamagePerHit * 0.65)
      pilotInjured = this.condition.pilot < prevPilot
    }

    // Trigger detached wing once if a wing reaches complete structural loss
    if (!this.wingDetached) {
      if (this.condition.leftWing <= this.tuning.wingLossThreshold) {
        this.wingDetached = 'left'
        this.detachedParts.push('left-wing')
      } else if (this.condition.rightWing <= this.tuning.wingLossThreshold) {
        this.wingDetached = 'right'
        this.detachedParts.push('right-wing')
      }
    }

    const newlyDestroyed = this.evaluateDestructionOutcome()

    return {
      aircraftId: this.aircraftId,
      component,
      localHit: { x: this.worldScratch.x, y: this.worldScratch.y, z: this.worldScratch.z },
      worldHit: { x: event.position.x, y: event.position.y, z: event.position.z },
      damageAmount: compDelta,
      startedLeak: !wasLeaking && this.leakingFuel,
      startedFire: !wasOnFire && this.onFire,
      pilotInjured,
      outcome: this.outcome,
      newlyDestroyed,
    }
  }

  /**
   * Advance progressive fire damage and decaying hit flash timers.
   * Strictly NEVER repairs or heals any component or pilot health during flight.
   */
  step(dt: number): boolean {
    if (dt <= 0) return false
    this.elapsedSeconds += dt
    this.recentHitFlash = Math.max(0, this.recentHitFlash - dt * 2.8)

    if (this.onFire) {
      this.fireAge += dt
      this.condition.fuel = clamp01(this.condition.fuel - this.tuning.fireDpsFuel * dt)
      this.condition.structure = clamp01(this.condition.structure - this.tuning.fireDpsStructure * dt)
      this.condition.engine = clamp01(this.condition.engine - this.tuning.fireDpsEngine * dt)
      if (this.fireAge > 2.5) {
        this.condition.pilot = clamp01(this.condition.pilot - this.tuning.fireDpsPilot * dt)
      }
    }

    return this.evaluateDestructionOutcome()
  }

  /**
   * Record a terrain collision or hard crash landing outcome (one-shot, never duplicates).
   */
  recordGroundImpact(safeForcedLanding = false): boolean {
    if (this.destroyed) {
      if (safeForcedLanding && this.outcome === 'engine-failure') {
        this.outcome = 'forced-landing'
      }
      return false
    }
    this.condition.structure = safeForcedLanding ? Math.min(this.condition.structure, 0.35) : 0
    this.condition.engine = Math.min(this.condition.engine, safeForcedLanding ? 0.1 : 0)
    this.destroyed = true
    this.outcome = safeForcedLanding ? 'forced-landing' : 'ground-impact'
    if (!safeForcedLanding) {
      this.detachedParts.push('undercarriage')
    }
    return true
  }

  private evaluateDestructionOutcome(): boolean {
    if (this.destroyed) return false

    if (this.condition.pilot <= 0) {
      this.destroyed = true
      this.outcome = 'uncontrolled-descent'
      return true
    }
    if (this.wingDetached !== null) {
      this.destroyed = true
      this.outcome = 'structural-failure'
      return true
    }
    if (this.condition.structure <= 0) {
      this.destroyed = true
      this.outcome = this.onFire ? 'burning' : 'structural-failure'
      if (this.outcome === 'structural-failure') {
        this.detachedParts.push('tail-fin')
      }
      return true
    }
    if (this.onFire && this.condition.fuel <= 0) {
      this.destroyed = true
      this.outcome = 'burning'
      return true
    }
    return false
  }

  /**
   * Check whether a player trigger pull actually fires this tick given gun damage & destroyed state.
   * Destroyed aircraft strictly stop firing.
   */
  shouldAllowFire(requestedTrigger: boolean): boolean {
    if (!requestedTrigger) return false
    if (this.destroyed || this.condition.guns <= 0) return false
    if (this.condition.guns >= this.tuning.gunMisfireThreshold) return true
    const healthRatio = this.condition.guns / this.tuning.gunMisfireThreshold
    return this.random() < 0.25 + 0.75 * healthRatio
  }

  /**
   * Apply bounded damage modifiers to an existing AircraftConfig without rewriting flight physics.
   */
  applyToConfig(base: AircraftConfig): AircraftConfig {
    if (!this.isDamaged) return base
    const { engine, leftWing, rightWing, tail } = this.condition
    const wingMin = Math.min(leftWing, rightWing)
    const wingAvg = (leftWing + rightWing) * 0.5
    const powerFactor = this.engineFailed
      ? 0
      : MathUtils.lerp(0.28, 1, engine)
    const rollFactor = MathUtils.lerp(this.tuning.wingRollFloor, 1, wingAvg)
    const turnFactor = MathUtils.lerp(this.tuning.tailTurnFloor, 1, tail)
    const pitchFactor = MathUtils.lerp(this.tuning.tailPitchFloor, 1, tail)
    const extraDrag = (1 - wingMin) * this.tuning.dragIncreaseMax

    return {
      ...base,
      maxThrustAcceleration: base.maxThrustAcceleration * powerFactor,
      rollRate: base.rollRate * rollFactor,
      pitchRate: base.pitchRate * pitchFactor,
      turnAssist: base.turnAssist * turnFactor,
      drag: base.drag + extraDrag,
      leveling: this.destroyed ? 0 : base.leveling * MathUtils.lerp(0.45, 1, wingAvg),
    }
  }

  /**
   * Compute runtime FlightInput adjustments (power flutter, mild asymmetric wing roll bias,
   * uncontrolled descent spiral on catastrophic failure).
   */
  getControlModifiers(): FlightDamageModifiers {
    const { engine, leftWing, rightWing, tail } = this.condition
    let engineSputter = 0
    let powerFactor = this.engineFailed ? 0 : MathUtils.lerp(0.32, 1, engine)

    if (!this.engineFailed && engine < this.tuning.damagedThreshold) {
      const severity = 1 - engine / this.tuning.damagedThreshold
      const pulse = Math.sin(this.elapsedSeconds * (13 + severity * 9))
      if (pulse > 0.65 - severity * 0.35) {
        engineSputter = severity
        powerFactor *= 1 - severity * 0.55
      }
    }

    // Mild asymmetric roll toward the more damaged wing (right wing damage rolls right +)
    const wingDiff = leftWing - rightWing
    let rollBias = MathUtils.clamp(
      wingDiff * this.tuning.maxAsymmetricRollBias * 1.4,
      -this.tuning.maxAsymmetricRollBias,
      this.tuning.maxAsymmetricRollBias,
    )
    let pitchBias = 0

    if (this.destroyed) {
      if (this.outcome === 'uncontrolled-descent' || this.outcome === 'structural-failure') {
        rollBias = this.wingDetached === 'left' ? -0.68 : 0.68
        pitchBias = -0.34
      } else if (this.outcome === 'burning') {
        rollBias = 0.28
        pitchBias = -0.22
      }
      powerFactor = 0
    } else if (tail < this.tuning.criticalThreshold) {
      pitchBias -= (this.tuning.criticalThreshold - tail) * 0.22
    }

    const propellerFactor = this.engineFailed
      ? 0.08
      : MathUtils.lerp(0.35, 1, engine) * (1 - engineSputter * 0.35)

    return {
      powerFactor,
      rollBias,
      pitchBias,
      fireDisabled: this.destroyed || this.condition.guns <= 0,
      engineSputter,
      propellerFactor,
    }
  }

  /**
   * Modulate a FlightInput cleanly using current damage modifiers.
   */
  modulateInput(input: FlightInput): FlightInput {
    const mod = this.getControlModifiers()
    if (this.destroyed && (this.outcome === 'uncontrolled-descent' || this.outcome === 'structural-failure')) {
      return {
        throttle: 0,
        roll: mod.rollBias,
        pitch: mod.pitchBias,
      }
    }
    return {
      throttle: MathUtils.clamp(input.throttle * mod.powerFactor, 0, 1),
      roll: MathUtils.clamp(input.roll + mod.rollBias, -1, 1),
      pitch: MathUtils.clamp(input.pitch + mod.pitchBias, -1, 1),
    }
  }

  getSmokeLevel(): SmokeLevel {
    if (this.onFire || this.condition.engine < 0.38 || this.condition.structure < 0.35) return 'heavy'
    if (this.leakingFuel || this.condition.engine < 0.72 || this.condition.structure < 0.68) return 'light'
    return 'none'
  }

  getSnapshot(serviceEligible = false): AircraftDamageSnapshot {
    return {
      aircraftId: this.aircraftId,
      condition: { ...this.condition },
      leakingFuel: this.leakingFuel,
      onFire: this.onFire,
      fireIntensity: this.onFire ? clamp01(0.65 + (1 - this.condition.fuel) * 0.35) : 0,
      smokeLevel: this.getSmokeLevel(),
      destroyed: this.destroyed,
      outcome: this.outcome,
      engineFailed: this.engineFailed,
      wingDetached: this.wingDetached,
      propellerFactor: this.getControlModifiers().propellerFactor,
      canFireGuns: !this.destroyed && this.condition.guns > 0,
      hitCount: this.hitCount,
      detachedPartsCount: this.detachedParts.length,
      lastComponentHit: this.lastComponentHit,
      recentHitFlash: this.recentHitFlash,
      // Approved design: repair/healing is only eligible when stopped & parked in a friendly service zone
      repairAvailable: serviceEligible && this.isDamaged,
    }
  }

  /**
   * Explicitly apply full service repair ONLY when `serviceEligible` is true.
   * Never invoked automatically in flight.
   */
  serviceRepair(serviceEligible: boolean): boolean {
    if (!serviceEligible) return false
    this.reset()
    return true
  }

  reset(): void {
    this.rngState = this.initialSeed
    this.condition.structure = 1
    this.condition.engine = 1
    this.condition.leftWing = 1
    this.condition.rightWing = 1
    this.condition.tail = 1
    this.condition.fuel = 1
    this.condition.guns = 1
    this.condition.pilot = 1
    this.consumedKeys.clear()
    this.detachedParts.length = 0
    this.leakingFuel = false
    this.onFire = false
    this.fireAge = 0
    this.destroyed = false
    this.outcome = 'none'
    this.wingDetached = null
    this.hitCount = 0
    this.lastComponentHit = null
    this.recentHitFlash = 0
    this.elapsedSeconds = 0
  }
}
