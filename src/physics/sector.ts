import { MathUtils, Quaternion, Vector3 } from 'three'
import { WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import { STEP_SECONDS, type FlightState } from './flight'

const up = new Vector3(0, 1, 0)

export const DEFAULT_SECTOR_TURNING_MARGIN = 400
export const DEFAULT_SECTOR_RELEASE_HYSTERESIS = 200
export const DEFAULT_GROUND_EDGE_MARGIN = 10

export interface SectorEnvelope {
  readonly sizeMeters: number
  readonly halfExtent: number
  readonly turningMargin: number
  readonly turnStart: number
  readonly release: number
  readonly groundLimit: number
  /** Circular boundary radius for AI pilots (turns back at radius - 300 m, matching turnStart). */
  readonly aiBoundaryRadius: number
}

/**
 * Derive usable flight boundaries from active square terrain bounds.
 * - 8 km production sector: turnStart 3,600 m, release 3,400 m, groundLimit 3,990 m, AI radius 3,900 m.
 * - 4 km fallback sector:   turnStart 1,600 m, release 1,400 m, groundLimit 1,990 m, AI radius 1,900 m.
 * - 20 km experiment:       turnStart 9,600 m, release 9,400 m, groundLimit 9,990 m, AI radius 9,900 m.
 */
export function deriveSectorEnvelope(
  sizeMeters: number = WESTERN_FRONT_WORLD_SPEC.sizeMeters,
  turningMargin: number = DEFAULT_SECTOR_TURNING_MARGIN,
): SectorEnvelope {
  const halfExtent = Math.max(1000, sizeMeters * 0.5)
  const clampedMargin = Math.min(Math.max(100, turningMargin), halfExtent * 0.45)
  const turnStart = halfExtent - clampedMargin
  const release = Math.max(0, turnStart - DEFAULT_SECTOR_RELEASE_HYSTERESIS)
  const groundLimit = halfExtent - DEFAULT_GROUND_EDGE_MARGIN
  const aiBoundaryRadius = halfExtent - 100
  return Object.freeze({
    sizeMeters,
    halfExtent,
    turningMargin: clampedMargin,
    turnStart,
    release,
    groundLimit,
    aiBoundaryRadius,
  })
}

export class SectorTurn {
  readonly envelope: SectorEnvelope
  returning = false
  private turnSide = 1
  private turn = new Quaternion()
  private forward = new Vector3()

  constructor(envelopeOrSize: SectorEnvelope | number = WESTERN_FRONT_WORLD_SPEC.sizeMeters) {
    this.envelope = typeof envelopeOrSize === 'number'
      ? deriveSectorEnvelope(envelopeOrSize)
      : envelopeOrSize
  }

  // Keep the direction of the first turn even when the nose points straight out.
  // Start with room for a half-circle at terminal dive speed. Never teleport.
  guide(state: FlightState) {
    const range = Math.max(Math.abs(state.position.x), Math.abs(state.position.z))
    if (range < this.envelope.release) this.returning = false
    if (!this.returning && range < this.envelope.turnStart) return
    const { position, orientation } = state
    const f = this.forward.set(0, 0, -1).applyQuaternion(orientation)
    const cross = f.x * position.z - f.z * position.x
    const dot = -f.x * position.x - f.z * position.z
    const angle = Math.atan2(cross, dot)
    if (!this.returning) {
      this.returning = true
      this.turnSide = Math.sign(angle) || 1
    }
    const turn = Math.abs(angle) > 2.6 ? this.turnSide : MathUtils.clamp(angle * 2, -1, 1)
    orientation.premultiply(this.turn.setFromAxisAngle(up, turn * 0.65 * STEP_SECONDS)).normalize()
  }
}
