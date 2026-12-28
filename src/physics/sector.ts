import { MathUtils, Quaternion, Vector3 } from 'three'
import { STEP_SECONDS, type FlightState } from './flight'

const up = new Vector3(0, 1, 0)

export class SectorTurn {
  returning = false
  private turnSide = 1
  private turn = new Quaternion()
  private forward = new Vector3()

  // Keep the direction of the first turn even when the nose points straight out.
  // Start with room for a half-circle at terminal dive speed. Never teleport.
  guide(state: FlightState) {
    const range = Math.max(Math.abs(state.position.x), Math.abs(state.position.z))
    if (range < 1400) this.returning = false
    if (!this.returning && range < 1600) return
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
