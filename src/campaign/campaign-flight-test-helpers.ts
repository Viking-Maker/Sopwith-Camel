import { Vector3 } from 'three'
import type { Controls, Flight } from '../flight/simulation'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export interface GentleOrbit {
  readonly centerX: number
  readonly centerZ: number
  readonly radius: number
  readonly altitude: number
  readonly speed: number
}

export const GENTLE_ORBIT: GentleOrbit = Object.freeze({
  centerX: -700, centerZ: 210, radius: 700, altitude: 85, speed: 32,
})

/** Test pilot inputs that take off then hold a gentle 700 m circle inside the 1.6 km field. */
export function gentlePilotControls(
  game: Flight,
  timeSeconds: number,
  liftoffAt: number,
  orbit: GentleOrbit = GENTLE_ORBIT,
): Partial<Controls> {
  const state = game.state
  if (game.grounded) {
    return { roll: 0, pitch: 0.2, power: 1, brake: false, fire: false }
  }
  const nose = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
  const right = new Vector3(1, 0, 0).applyQuaternion(state.orientation)
  const up = new Vector3(0, 1, 0).applyQuaternion(state.orientation)
  const heading = Math.atan2(nose.x, -nose.z)
  const bank = Math.atan2(-right.y, up.y)
  const gamma = Math.asin(clamp(nose.y, -1, 1))
  let desiredHeading = 0
  if (timeSeconds - liftoffAt >= 3) {
    const rx = state.position.x - orbit.centerX
    const rz = state.position.z - orbit.centerZ
    const distance = Math.hypot(rx, rz) || 1
    const radial = clamp((orbit.radius - distance) * 0.012, -0.5, 0.5)
    const vx = rz / distance + radial * (rx / distance)
    const vz = -rx / distance + radial * (rz / distance)
    desiredHeading = Math.atan2(vx, -vz)
  }
  const desiredBank = clamp(wrap(desiredHeading - heading) * 1.5, -0.26, 0.26)
  const roll = clamp(2.0 * (desiredBank - bank) - 0.18 * state.rollRate, -1, 1)
  const vsDesired = clamp((orbit.altitude - state.position.y) * 0.18, -3, 4)
  const desiredGamma = Math.asin(clamp(vsDesired / Math.max(state.speed, 1), -0.35, 0.35))
  const pitch = clamp((desiredGamma - gamma) * 2.2, -0.7, 0.7)
  const drag = 0.0028 * orbit.speed * orbit.speed
  const desiredThrottle = clamp(
    (drag + 9.81 * Math.sin(desiredGamma)) / 7 - 0.08 * (state.speed - orbit.speed),
    0, 1,
  )
  const power = clamp((desiredThrottle - game.throttle) * 6, -1, 1)
  return { roll, pitch, power, brake: false, fire: false }
}
