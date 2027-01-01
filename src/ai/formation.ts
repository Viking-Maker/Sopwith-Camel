import { MathUtils, Vector3 } from 'three'
import type { AircraftConfig, FlightState } from '../physics/flight'
import type { Guidance } from './index'

export type Formation = 'v' | 'echelon-left' | 'echelon-right' | 'line-abreast' | 'trail'
export type Order =
  | { kind: 'form-up' | 'engage-freely' | 'disengage' | 'return-to-base'
      | 'hold-position' | 'circle-airfield' | 'defend-airfield' }
  | { kind: 'attack-my-target', targetId: string }
  | { kind: 'cover-me' | 'help-me' | 'protect', allyId: string }

export interface Layout { shape: Formation, spacing: number }

function forward(state: FlightState) {
  const direction = new Vector3(0, 0, -1).applyQuaternion(state.orientation)
  direction.y = 0
  return direction.normalize()
}

// Index zero is the leader. Measure spacing along each horizontal axis.
export function station(leader: FlightState, index: number, { shape, spacing }: Layout) {
  const paired = shape === 'v' || shape === 'line-abreast'
  const row = paired ? Math.ceil(index / 2) : index
  const left = paired ? index % 2 === 1 : shape === 'echelon-left'
  const ahead = forward(leader)
  const right = new Vector3(-ahead.z, 0, ahead.x)
  return leader.position.clone()
    .addScaledVector(right, shape === 'trail' ? 0 : (left ? -1 : 1) * row * spacing)
    .addScaledVector(ahead, shape === 'line-abreast' ? 0 : -row * spacing)
}

const { clamp } = MathUtils

export function join(own: FlightState, leader: FlightState, offset: Vector3,
  config: AircraftConfig): Guidance {
  // Track a point ahead of station. Close longitudinal error with speed,
  // avoiding a reversal when a wingman is slightly ahead of its slot.
  const ahead = forward(leader)
  const along = offset.dot(ahead)
  const goal = offset.clone().addScaledVector(ahead, Math.max(120, 65 - along))
  const speed = clamp(leader.speed + along * 0.17, 28, 52)
  const trim = config.drag * speed ** 2 / config.maxThrustAcceleration
  return {
    course: Math.atan2(goal.x, -goal.z),
    elevation: clamp(offset.y / 110 + new Vector3(0, 0, -1).applyQuaternion(leader.orientation).y, -0.3, 0.3),
    throttle: clamp(trim + (speed - own.speed) * 0.1, 0, 1),
  }
}

export function separate(own: FlightState, climb: boolean): Guidance {
  const nose = forward(own)
  return { course: Math.atan2(nose.x, -nose.z), elevation: climb ? 0.32 : -0.32, throttle: 0.8 }
}
