import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { AircraftInstance } from '../aircraft'
import { STEP_SECONDS, type FlightState } from '../physics/flight'
import { isPointOnRunway, sampleSurfaceType, sampleTerrainHeight, sampleTerrainNormal,
  WESTERN_FRONT_AIRFIELD as field, WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import type { CountrysideWorldSpec } from '../world/types'

export type Phase = 'Parked' | 'Taxiing' | 'Takeoff roll' | 'Airborne' | 'Landing rollout' | 'Crashed'
export type Landing = 'Smooth' | 'Acceptable' | 'Hard' | 'Crash'
export const tuning = {
  tailUp: 16, rotate: 21, approach: 25,
  smooth: { sink: 1.5, speed: 28, bank: 5, pitch: 5 },
  acceptable: { sink: 3, speed: 34, bank: 10, pitch: 10 },
  hard: { sink: 5, speed: 42, bank: 18, pitch: 16 },
}

export function readGear(plane: AircraftInstance) {
  const { leftWheel, rightWheel, tailSkid } = plane.attachments.groundContacts
  return {
    points: [leftWheel, rightWheel, tailSkid].map(p => p.position.clone()),
    pitch: plane.spec.groundPitchRad, height: plane.spec.groundRestHeight,
    radius: plane.spec.dimensions.wheelDiameter.value / 2,
  }
}
export type Gear = ReturnType<typeof readGear>

export function surface(x: number, z: number, spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC) {
  return Math.max(sampleTerrainHeight(x, z, spec), spec.riverWaterLevel)
}

export function createSurfaceSampler(spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC) {
  return (x: number, z: number) => surface(x, z, spec)
}

export function attitude(state: FlightState) {
  return new Euler().setFromQuaternion(state.orientation, 'YXZ')
}

// Minimum origin height that clears all three contacts in the current attitude.
export function contact(state: FlightState, gear: Gear, spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC) {
  const heights = gear.points.map(point => {
    const p = point.clone().applyQuaternion(state.orientation)
    return surface(state.position.x + p.x, state.position.z + p.z, spec) - p.y
  })
  const wheels = Math.max(heights[0]!, heights[1]!)
  return { height: Math.max(wheels, heights[2]!), wheels }
}

export function groundPose(
  position: Vector3,
  speed: number,
  yaw: number,
  gear: Gear,
  pull = 0,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
) {
  const normal = new Vector3(...sampleTerrainNormal(position.x, position.z, spec))
  // Resolve grade along and across the heading so slope never feeds back into yaw.
  normal.applyAxisAngle(new Vector3(0, 1, 0), -yaw)
  const grade = Math.atan2(normal.z, normal.y)
  const bank = -Math.asin(normal.x)
  const pitch = gear.pitch * (1 - MathUtils.smoothstep(speed, 5, tuning.tailUp)) + pull
  const orientation = new Quaternion().setFromEuler(new Euler(pitch + grade, yaw, bank, 'YXZ'))
  const state = { position, orientation, speed, pitchRate: 0, rollRate: 0 }
  position.y = Math.max(contact(state, gear, spec).height, surface(position.x, position.z, spec) + gear.height)
  return state
}

export function roll(
  state: FlightState,
  gear: Gear,
  throttle: number,
  steer: number,
  brake: boolean,
  pitch: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
) {
  const dt = STEP_SECONDS
  const acceleration = throttle * 7 - 1 - 0.003 * state.speed ** 2 - (brake ? 10 : 0)
  const speed = Math.max(0, state.speed + acceleration * dt)
  const steering = Math.min(speed / 4, 1) / (1 + (speed / 10) ** 2)
  const yaw = attitude(state).y - steer * steering * dt
  const position = state.position.clone().addScaledVector(new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), speed * dt)
  const lift = speed >= tuning.rotate && pitch > 0.08 && !brake
  const pull = brake ? 0 : MathUtils.smoothstep(speed, tuning.tailUp, tuning.rotate) * MathUtils.clamp(pitch * 0.4, 0, 0.12)
  return { state: groundPose(position, speed, yaw, gear, pull, spec), lift }
}

export function unsafe(position: Vector3, spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC) {
  const { x, z } = position
  return ['river', 'forest', 'village'].includes(sampleSurfaceType(x, z, spec)) ||
    sampleTerrainHeight(x, z, spec) <= spec.riverWaterLevel ||
    sampleTerrainNormal(x, z, spec)[1] < 0.985
}

export function evaluate(
  state: FlightState,
  sink: number,
  wheels: boolean,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): Landing {
  if (!wheels || unsafe(state.position, spec)) return 'Crash'
  const { x, z } = attitude(state)
  const speed = state.speed * Math.cos(x)
  const fits = (limit: typeof tuning.hard) => sink <= limit.sink && speed <= limit.speed &&
    Math.abs(MathUtils.radToDeg(z)) <= limit.bank && Math.abs(MathUtils.radToDeg(x)) <= limit.pitch
  if (!fits(tuning.hard)) return 'Crash'
  if (!fits(tuning.acceptable)) return 'Hard'
  return fits(tuning.smooth) ? 'Smooth' : 'Acceptable'
}

export function runwayOffset({ x, z }: Vector3) {
  const bounds = field.runwayBounds
  const dx = field.center[0] - x
  const dz = MathUtils.clamp(z, bounds.minZ, bounds.maxZ) - z
  const distance = Math.hypot(dx, dz)
  return { distance, dx, dz }
}

export function guidance(state: FlightState, climb: number) {
  const { x, z } = state.position
  const { distance, dx, dz } = runwayOffset(state.position)
  const bearing = (Math.round(MathUtils.radToDeg(Math.atan2(dx, -dz))) + 360) % 360
  const direction = isPointOnRunway(x, z) ? 'Over runway' : 'RWY ' + bearing + '° · ' + Math.round(distance) + ' m'
  const descent = climb < -2 ? 'Ease up' : climb > -0.4 ? 'Descend' : 'Sink OK'
  const angles = attitude(state)
  const aligned = Math.abs(dx) < field.runwayWidth / 2 && Math.abs(Math.sin(angles.y)) < 0.2 &&
    (dz === 0 || dz * Math.cos(angles.y) < 0)
  const stable = Math.abs(state.speed - tuning.approach) <= 4 && Math.abs(angles.z) < 0.16
  const status = !aligned ? 'Align N/S' : !stable ? 'Check speed & bank' : Math.abs(climb) <= 2 ? 'Ready' : 'Level out'
  return { distance, text: [direction, 'N/S · Target ' + Math.round(tuning.approach * 2.23694) + ' mph',
    descent, status].join(' · ') }
}
