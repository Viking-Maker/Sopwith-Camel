import { CAMERA_STORAGE_KEY } from '../settings/preferences'
import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { surface } from './simulation'

export type CameraMode = 'chase' | 'cockpit'

export { CAMERA_STORAGE_KEY }

export interface CameraStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): CameraStorageLike | undefined {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

export function isCameraMode(value: unknown): value is CameraMode {
  return value === 'chase' || value === 'cockpit'
}

/** Resolve initial camera mode: explicit URL override > saved local choice > chase default. */
export function resolveInitialCameraMode(
  urlParam?: string | null,
  storage: CameraStorageLike | undefined = defaultStorage(),
): CameraMode {
  if (isCameraMode(urlParam)) return urlParam
  if (storage) {
    try {
      const saved = storage.getItem(CAMERA_STORAGE_KEY)
      if (isCameraMode(saved)) return saved
    } catch {
      // Blocked or unavailable storage falls back cleanly to chase default.
    }
  }
  return 'chase'
}

/** Persist chosen camera mode locally without throwing when storage is unavailable. */
export function saveCameraMode(
  mode: CameraMode,
  storage: CameraStorageLike | undefined = defaultStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(CAMERA_STORAGE_KEY, mode)
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}

export interface CockpitUpdateParams {
  readonly position: Vector3
  readonly attitude: Quaternion
  readonly eyeLocal: Vector3
  readonly speed: number
  readonly throttle: number
  readonly rollRate: number
  readonly pitchRate: number
  readonly firing: boolean
  readonly engineSputter: number
  readonly lookX: number
  readonly lookY: number
  readonly rear: boolean
  readonly dt: number
  readonly snap?: boolean
  readonly focusTarget?: Vector3 | null
}

const right = new Vector3(1, 0, 0)
const up = new Vector3(0, 1, 0)
const back = new Vector3(0, 0, 1)
const distances = [12.8, 16, 10.5]
const COCKPIT_REST_PITCH = -0.055

export class Chase {
  readonly camera = new PerspectiveCamera(50, 1, 0.15, 5600)
  distance = 0
  private terrain: (x: number, z: number) => number = surface
  private orbit = new Quaternion()
  private desired = new Quaternion()
  private delta = new Quaternion()
  private offset = new Vector3()
  private target = new Vector3()
  private axis = new Vector3()
  private focusDir = new Vector3()
  private focusQuat = new Quaternion()
  private focusLookMat = new Matrix4()
  private focusUp = new Vector3(0, 1, 0)
  private focusBlend = 0

  // Cockpit camera state (zero per-frame allocations)
  private cockpitYaw = 0
  private cockpitPitch = COCKPIT_REST_PITCH
  private cockpitFocusBlend = 0
  private cockpitSwayX = 0
  private cockpitSwayY = 0
  private cockpitRearLean = 0
  private vibPhase = 0
  private invAttitude = new Quaternion()
  private localEye = new Vector3()
  private localTarget = new Vector3()

  setTerrain(sampler: (x: number, z: number) => number) {
    this.terrain = sampler
  }

  update(position: Vector3, attitude: Quaternion, speed: number,
    lookX: number, lookY: number, rear: boolean, dt: number, snap = false,
    focusTarget?: Vector3 | null) {
    const camera = this.camera
    if (camera.near !== 0.15) camera.near = 0.15
    const nearGround = 1 - MathUtils.smoothstep(position.y - this.terrain(position.x, position.z), 2, 20)
    const attitudePitch = this.axis.copy(back).applyQuaternion(attitude).y * (rear ? 1 : -1)
    // Remove part of the bank without extracting Euler angles at the loop poles.
    const bank = this.axis.copy(right).applyQuaternion(attitude).y
    const upright = this.axis.copy(up).applyQuaternion(attitude).y
    this.desired.copy(attitude)
      .multiply(this.delta.setFromAxisAngle(back, -0.78 * bank * upright))
      .multiply(this.delta.setFromAxisAngle(up, rear ? Math.PI : -lookX * 2.4))
      .multiply(this.delta.setFromAxisAngle(right, -0.38 - nearGround * (0.05 + attitudePitch) - lookY * 0.85))

    const wantFocus = !!focusTarget && !rear
    const focusTargetBlend = wantFocus ? 1 : 0
    this.focusBlend = snap
      ? focusTargetBlend
      : MathUtils.damp(this.focusBlend, focusTargetBlend, wantFocus ? 7.5 : 5.5, dt)

    if (focusTarget && this.focusBlend > 0.002 && !rear) {
      this.focusDir.subVectors(focusTarget, position)
      if (this.focusDir.lengthSq() > 4) {
        this.focusLookMat.lookAt(position, focusTarget, this.focusUp)
        this.focusQuat.setFromRotationMatrix(this.focusLookMat)
        // Slight upward pitch so the player's own Camel sits neatly below the enemy line of sight
        this.focusQuat.multiply(this.delta.setFromAxisAngle(right, -0.14))
        this.desired.slerp(this.focusQuat, this.focusBlend)
      }
    }

    this.orbit.slerp(this.desired, snap ? 1 : 1 - Math.exp(-12 * dt))
    const distance = distances[this.distance]! * Math.max(1, 1.15 / camera.aspect)
    this.target.copy(back).applyQuaternion(this.orbit).multiplyScalar(distance)
    this.offset.lerp(this.target, snap ? 1 : 1 - Math.exp(-22 * dt))
    camera.position.copy(position).add(this.offset)
    camera.position.y = Math.max(camera.position.y, this.terrain(camera.position.x, camera.position.z) + 2)
    // Aim from the actual damped, terrain-cleared position, retaining orbital roll.
    this.axis.subVectors(camera.position, position).normalize()
    this.target.copy(back).applyQuaternion(this.orbit)
    camera.quaternion.copy(this.orbit).premultiply(this.delta.setFromUnitVectors(this.target, this.axis))
    camera.rotateX(0.15)
    const fov = MathUtils.clamp(50 + (speed - 40) * 0.18 - this.focusBlend * 4.5, 44, 57)
    camera.fov = snap ? fov : MathUtils.damp(camera.fov, fov, 4, dt)
    camera.updateProjectionMatrix()
  }

  updateCockpit(params: CockpitUpdateParams) {
    const {
      position,
      attitude,
      eyeLocal,
      speed,
      throttle,
      rollRate,
      pitchRate,
      firing,
      engineSputter,
      lookX,
      lookY,
      rear,
      dt,
      snap = false,
      focusTarget = null,
    } = params
    const camera = this.camera
    if (camera.near !== 0.08) camera.near = 0.08

    // Subtle rotary-engine vibration & gun recoil tremor (kept tiny so sight stays rock-steady)
    if (dt > 0) {
      const freq = 26 + MathUtils.clamp(throttle, 0, 1) * 54 + (firing ? 24 : 0)
      this.vibPhase = (this.vibPhase + dt * freq) % (Math.PI * 200)
    }
    const engineRunning = MathUtils.clamp(throttle, 0, 1) > 0.04 || speed > 5
    const vibAmp = engineRunning
      ? 0.00035 + MathUtils.clamp(throttle, 0, 1) * 0.00085 + (firing ? 0.00085 : 0) + engineSputter * 0.0014
      : 0
    const vibX = Math.sin(this.vibPhase) * vibAmp
    const vibY = Math.cos(this.vibPhase * 1.37) * vibAmp * 0.85

    // Subtle damped inertial banking/pitching feel, returning cleanly to center for straight aiming
    const targetSwayX = MathUtils.clamp(-rollRate * 0.0055, -0.014, 0.014)
    const targetSwayY = MathUtils.clamp(-pitchRate * 0.0055, -0.012, 0.012)
    const targetRearLean = rear ? 1 : 0
    if (snap) {
      this.cockpitSwayX = targetSwayX
      this.cockpitSwayY = targetSwayY
      this.cockpitRearLean = targetRearLean
    } else {
      this.cockpitSwayX = MathUtils.damp(this.cockpitSwayX, targetSwayX, 8, dt)
      this.cockpitSwayY = MathUtils.damp(this.cockpitSwayY, targetSwayY, 8, dt)
      this.cockpitRearLean = MathUtils.damp(this.cockpitRearLean, targetRearLean, 12, dt)
    }

    // Compute world-space eye position from aircraft cockpit anchor
    this.localEye.set(
      eyeLocal.x + vibX + this.cockpitSwayX + this.cockpitRearLean * 0.075,
      eyeLocal.y + vibY + this.cockpitSwayY + this.cockpitRearLean * 0.035,
      eyeLocal.z,
    )
    camera.position.copy(this.localEye).applyQuaternion(attitude).add(position)
    camera.position.y = Math.max(camera.position.y, this.terrain(camera.position.x, camera.position.z) + 0.35)

    // Determine desired head yaw/pitch in aircraft-local frame
    let desiredYaw = rear ? -Math.PI * 0.86 : MathUtils.clamp(-lookX * 2.0, -2.05, 2.05)
    let desiredPitch = rear ? 0.06 : MathUtils.clamp(COCKPIT_REST_PITCH - lookY * 0.85, -0.65, 0.95)

    const wantFocus = !!focusTarget && !rear
    this.cockpitFocusBlend = snap
      ? (wantFocus ? 1 : 0)
      : MathUtils.damp(this.cockpitFocusBlend, wantFocus ? 1 : 0, wantFocus ? 8 : 6, dt)

    if (focusTarget && this.cockpitFocusBlend > 0.002 && !rear) {
      this.localTarget.subVectors(focusTarget, camera.position)
      const dist = this.localTarget.length()
      if (dist > 2) {
        this.invAttitude.copy(attitude).invert()
        this.localTarget.applyQuaternion(this.invAttitude)
        const focusYaw = MathUtils.clamp(Math.atan2(-this.localTarget.x, -this.localTarget.z), -2.05, 2.05)
        const focusPitch = MathUtils.clamp(Math.asin(MathUtils.clamp(this.localTarget.y / dist, -1, 1)), -0.55, 1.05)
        desiredYaw = MathUtils.lerp(desiredYaw, focusYaw, this.cockpitFocusBlend)
        desiredPitch = MathUtils.lerp(desiredPitch, focusPitch, this.cockpitFocusBlend)
      }
    }

    if (snap) {
      this.cockpitYaw = desiredYaw
      this.cockpitPitch = desiredPitch
    } else {
      this.cockpitYaw = MathUtils.damp(this.cockpitYaw, desiredYaw, 14, dt)
      this.cockpitPitch = MathUtils.damp(this.cockpitPitch, desiredPitch, 14, dt)
    }

    // Natural aircraft banking and pitching with pilot head turn on top
    camera.quaternion.copy(attitude)
      .multiply(this.delta.setFromAxisAngle(up, this.cockpitYaw))
      .multiply(this.delta.setFromAxisAngle(right, this.cockpitPitch))

    const baseFov = camera.aspect < 1.35 ? 68 : 64
    const fov = MathUtils.clamp(baseFov + (speed - 40) * 0.10 - this.cockpitFocusBlend * 6.0, 54, 72)
    camera.fov = snap ? fov : MathUtils.damp(camera.fov, fov, 5, dt)
    camera.updateProjectionMatrix()
  }
}
