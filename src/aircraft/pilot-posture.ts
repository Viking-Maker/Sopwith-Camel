import type { AircraftInstance, AircraftPilotRig } from './types.ts'

/**
 * D05 renderer-side pilot injury posture.
 *
 * Maps the existing pilot health bands (intact >= 0.72, wounded 0.35-<0.72,
 * critically wounded > 0-<0.35, incapacitated only at exactly zero health) onto
 * four body-language poses. The controller only reads the pilot field of the
 * damage snapshot; airframe condition, destruction outcome and fate rules never
 * influence the pose. Airframe loss alone therefore cannot collapse a healthy
 * pilot, and incapacitation is reserved for zero pilot health.
 */

export type PilotPostureTier = 'upright' | 'wounded' | 'critical' | 'incapacitated'
export type InjuryEffects = 'Full' | 'Reduced' | 'Off'

export const PILOT_POSTURE_THRESHOLDS = Object.freeze({
  woundedBelow: 0.72,
  criticalBelow: 0.35,
})

/** Roughly 0.3-0.5 s, matching the D05 acceptance band. */
export const PILOT_POSTURE_BLEND_SECONDS = 0.4

export interface PilotPostureInput {
  readonly aircraftId?: string
  readonly condition: { readonly pilot: number }
}

export interface PilotPosturePose {
  readonly torso: readonly [number, number, number]
  readonly head: readonly [number, number, number]
  readonly leftArm: readonly [number, number, number]
  readonly rightArm: readonly [number, number, number]
}

export interface PilotPostureState {
  readonly tier: PilotPostureTier
  readonly targetTier: PilotPostureTier
  readonly effects: InjuryEffects
  readonly blend: number
  readonly transitioning: boolean
  readonly marksVisible: boolean
  readonly pose: PilotPosturePose
}

export function pilotPostureTier(health: number): PilotPostureTier {
  if (!Number.isFinite(health) || health >= PILOT_POSTURE_THRESHOLDS.woundedBelow) return 'upright'
  if (health >= PILOT_POSTURE_THRESHOLDS.criticalBelow) return 'wounded'
  if (health > 0) return 'critical'
  return 'incapacitated'
}

type PoseArray = Float32Array

// Index order: torso XYZ, head XYZ, leftArm XYZ, rightArm XYZ (radians).
const UPRIGHT: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]

const POSES: Readonly<Record<PilotPostureTier, readonly number[]>> = Object.freeze({
  upright: UPRIGHT,
  // Head tilts left and drops; left shoulder hunches and left arm guards the ribs,
  // right hand remains on the stick.
  wounded: [
    -0.18, 0.02, 0.28,
    -0.30, -0.18, 0.52,
    0.30, -0.40, -0.90,
    0.05, 0, 0.02,
  ],
  // Torso slumps onto the left cockpit rim; head hangs low; left arm dangles
  // outboard; right hand barely holds the stick.
  critical: [
    -0.28, 0.04, 0.68,
    -0.55, -0.22, 0.78,
    0.94, 0.78, -1.67,
    -0.05, -0.33, 0.39,
  ],
  // Collapsed forward-left over the coaming; face hidden; both arms hang limp
  // outside the cockpit with the right arm clearly over the right rim.
  incapacitated: [
    -0.90, 0, 0.35,
    -0.65, -0.25, 0.50,
    -0.32, 0.92, -1.21,
    -0.60, -0.87, 1.08,
  ],
})

function copyPose(destination: PoseArray, source: ArrayLike<number>): void {
  for (let i = 0; i < 12; i++) destination[i] = source[i]!
}

export class AircraftPilotPosture {
  private readonly rig: AircraftPilotRig | null
  private readonly current = new Float32Array(12)
  private readonly from = new Float32Array(12)
  private readonly target = new Float32Array(12)
  private effects: InjuryEffects = 'Full'
  private conditionTier: PilotPostureTier = 'upright'
  private targetTier: PilotPostureTier = 'upright'
  private blend = 1
  private elapsed = 1
  private transitioning = false
  private marksVisible = false
  private lastAircraftId: string | null = null
  private disposed = false

  constructor(aircraft: AircraftInstance) {
    this.rig = aircraft.components.pilotRig ?? null
    copyPose(this.current, UPRIGHT)
    copyPose(this.target, UPRIGHT)
    copyPose(this.from, UPRIGHT)
    this.applyPose()
  }

  setEffects(effects: InjuryEffects): void {
    if (this.disposed || this.effects === effects) return
    this.effects = effects
  }

  /**
   * Apply a new snapshot and advance the pose blend.
   * Returns true only when a pivot, blend sample or mark visibility changed.
   */
  update(snapshot: PilotPostureInput | null | undefined, dt = 0): boolean {
    if (this.disposed) return false
    const conditionTier = pilotPostureTier(snapshot ? snapshot.condition.pilot : 1)
    const poseTier: PilotPostureTier = this.effects === 'Off' ? 'upright' : conditionTier

    let identityChanged = false
    if (snapshot?.aircraftId !== undefined) {
      if (this.lastAircraftId !== null && this.lastAircraftId !== snapshot.aircraftId) {
        identityChanged = true
      }
      this.lastAircraftId = snapshot.aircraftId
    }

    let changed = false
    if (identityChanged) {
      // A new airframe/pilot binding snaps to the matching pose so stale injury
      // posture from the previous aircraft can never survive a replacement.
      copyPose(this.target, POSES[poseTier])
      copyPose(this.current, this.target)
      copyPose(this.from, this.target)
      this.targetTier = poseTier
      this.elapsed = 1
      this.blend = 1
      this.transitioning = false
      changed = true
    } else if (poseTier !== this.targetTier) {
      copyPose(this.from, this.current)
      copyPose(this.target, POSES[poseTier])
      this.targetTier = poseTier
      this.elapsed = 0
      this.blend = 0
      this.transitioning = true
      changed = true
    }

    if (this.transitioning && dt > 0) {
      this.elapsed = Math.min(1, this.elapsed + dt / PILOT_POSTURE_BLEND_SECONDS)
      const linear = this.elapsed
      const smooth = linear * linear * (3 - 2 * linear)
      for (let i = 0; i < 12; i++) {
        this.current[i] = this.from[i]! + (this.target[i]! - this.from[i]!) * smooth
      }
      this.blend = smooth
      if (linear >= 1) this.transitioning = false
      changed = true
    }

    const marksVisible =
      this.effects === 'Full' && conditionTier !== 'upright' && this.rig?.injuryMarks != null
    if (marksVisible !== this.marksVisible) {
      this.marksVisible = marksVisible
      if (this.rig?.injuryMarks) this.rig.injuryMarks.visible = marksVisible
      changed = true
    }

    this.conditionTier = conditionTier
    if (changed) this.applyPose()
    return changed
  }

  reset(): void {
    if (this.disposed) return
    copyPose(this.current, UPRIGHT)
    copyPose(this.from, UPRIGHT)
    copyPose(this.target, UPRIGHT)
    this.conditionTier = 'upright'
    this.targetTier = 'upright'
    this.blend = 1
    this.elapsed = 1
    this.transitioning = false
    this.marksVisible = false
    this.lastAircraftId = null
    if (this.rig?.injuryMarks) this.rig.injuryMarks.visible = false
    this.applyPose()
  }

  getState(): PilotPostureState {
    const p = this.current
    return {
      tier: this.conditionTier,
      targetTier: this.targetTier,
      effects: this.effects,
      blend: this.blend,
      transitioning: this.transitioning,
      marksVisible: this.marksVisible,
      pose: {
        torso: [p[0]!, p[1]!, p[2]!],
        head: [p[3]!, p[4]!, p[5]!],
        leftArm: [p[6]!, p[7]!, p[8]!],
        rightArm: [p[9]!, p[10]!, p[11]!],
      },
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.rig?.injuryMarks) this.rig.injuryMarks.visible = false
  }

  private applyPose(): void {
    if (!this.rig) return
    const p = this.current
    this.rig.torso.rotation.set(p[0]!, p[1]!, p[2]!)
    this.rig.head.rotation.set(p[3]!, p[4]!, p[5]!)
    this.rig.leftArm.rotation.set(p[6]!, p[7]!, p[8]!)
    this.rig.rightArm.rotation.set(p[9]!, p[10]!, p[11]!)
  }
}

export function createAircraftPilotPosture(aircraft: AircraftInstance): AircraftPilotPosture {
  return new AircraftPilotPosture(aircraft)
}
