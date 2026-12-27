import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { surface } from './simulation'

const right = new Vector3(1, 0, 0)
const up = new Vector3(0, 1, 0)
const back = new Vector3(0, 0, 1)
const distances = [12.8, 16, 10.5]

export class Chase {
  readonly camera = new PerspectiveCamera(50, 1, 0.15, 3600)
  distance = 0
  private orbit = new Quaternion()
  private desired = new Quaternion()
  private delta = new Quaternion()
  private offset = new Vector3()
  private target = new Vector3()
  private axis = new Vector3()

  update(position: Vector3, attitude: Quaternion, speed: number,
    lookX: number, lookY: number, rear: boolean, dt: number, snap = false) {
    const camera = this.camera
    const nearGround = 1 - MathUtils.smoothstep(position.y - surface(position.x, position.z), 2, 20)
    const attitudePitch = this.axis.copy(back).applyQuaternion(attitude).y * (rear ? 1 : -1)
    // Remove part of the bank without extracting Euler angles at the loop poles.
    const bank = this.axis.copy(right).applyQuaternion(attitude).y
    const upright = this.axis.copy(up).applyQuaternion(attitude).y
    this.desired.copy(attitude)
      .multiply(this.delta.setFromAxisAngle(back, -0.78 * bank * upright))
      .multiply(this.delta.setFromAxisAngle(up, rear ? Math.PI : -lookX * 2.4))
      .multiply(this.delta.setFromAxisAngle(right, -0.38 - nearGround * (0.05 + attitudePitch) - lookY * 0.85))
    this.orbit.slerp(this.desired, snap ? 1 : 1 - Math.exp(-12 * dt))
    const distance = distances[this.distance]! * Math.max(1, 1.15 / camera.aspect)
    this.target.copy(back).applyQuaternion(this.orbit).multiplyScalar(distance)
    this.offset.lerp(this.target, snap ? 1 : 1 - Math.exp(-22 * dt))
    camera.position.copy(position).add(this.offset)
    camera.position.y = Math.max(camera.position.y, surface(camera.position.x, camera.position.z) + 2)
    // Aim from the actual damped, terrain-cleared position, retaining orbital roll.
    this.axis.subVectors(camera.position, position).normalize()
    this.target.copy(back).applyQuaternion(this.orbit)
    camera.quaternion.copy(this.orbit).premultiply(this.delta.setFromUnitVectors(this.target, this.axis))
    camera.rotateX(0.15)
    const fov = MathUtils.clamp(50 + (speed - 40) * 0.18, 46, 57)
    camera.fov = snap ? fov : MathUtils.damp(camera.fov, fov, 4, dt)
    camera.updateProjectionMatrix()
  }
}
