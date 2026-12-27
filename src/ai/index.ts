import { MathUtils, Vector3 } from 'three'
import { arcade, type Combat, type Terrain, type Vec3 } from '../combat'
import { flightTelemetry, STEP_SECONDS as dt, type FlightInput, type FlightState } from '../physics/flight'
import { fokkerDrI, presets, type Difficulty, type PilotTuning } from './tuning'
export * from './tuning'

export type Behavior = 'patrol' | 'acquire' | 'pursuit' | 'attack' | 'break' |
  'reposition' | 'evade' | 'recover' | 'return' | 'search'

export interface Guidance {
  course: number
  elevation: number
  throttle: number
}

export interface PilotInput {
  guidance?: Guidance
  stallSpeed?: number
  targetId?: string
  own: FlightState
  target: { position: Vec3, velocity: Vec3 } | null
  terrain: Terrain
  area: { x: number, z: number, radius: number }
  weapon: Pick<Combat, 'heat' | 'canFire' | 'overheated'>
}

export interface Pilot {
  readonly behavior: Behavior
  step(input: PilotInput): { flight: FlightInput, trigger: boolean }
  reset(): void
}

const { clamp } = MathUtils
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export function createPilot(seed: number, difficulty: Difficulty = 'Recruit',
  overrides: Partial<PilotTuning> = {}): Pilot {
  const config = { ...presets[difficulty], ...overrides }
  let pilot = controller(seed, config)
  return {
    get behavior() { return pilot.behavior },
    step: input => pilot.step(input),
    reset() { pilot = controller(seed, config) },
  }
}

function controller(seed: number, c: PilotTuning) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  let behavior: Behavior = 'patrol'
  let time = 0, entered = 0, decision = 0, lastSeen = -Infinity
  let burstEnd = 0, ready = 0, side = 1, escapeHeading = 0
  let flight: FlightInput = { pitch: 0, roll: 0, throttle: 0.65 }
  const position = new Vector3(), velocity = new Vector3(), error = new Vector3()
  type Sample = { at: number, point: Vector3, motion: Vector3 }
  const pending: Sample[] = []
  let track: Sample | undefined

  function change(next: Behavior) {
    if (next === behavior) return
    behavior = next
    entered = time
    if (next === 'evade' || next === 'break') side = random() < 0.5 ? -1 : 1
  }

  function observe(p: Vector3, target: PilotInput['target'], decide: boolean) {
    // The caller withholds occluded targets. Copy observations before delaying them.
    const seen = target && p.distanceTo(target.position) <= c.sight
    if (!seen) {
      pending.length = 0
      track = undefined
    } else if (decide) {
      pending.push({ at: time, point: new Vector3().copy(target.position),
        motion: new Vector3().copy(target.velocity) })
      lastSeen = time
      position.copy(target.position)
      velocity.copy(target.velocity)
    }
    while (pending.length && pending[0]!.at + c.reaction <= time) track = pending.shift()
    return seen
  }

  let trackedId: string | undefined
  function step({ own, target, terrain, area, weapon, guidance, targetId, stallSpeed }: PilotInput) {
    // Never aim at a new contact with a previous opponent's delayed samples.
    if (targetId !== trackedId) {
      trackedId = targetId
      pending.length = 0
      track = undefined
      lastSeen = -Infinity
      if (behavior !== 'recover' && behavior !== 'return') change('patrol')
    }
    time += dt
    const p = own.position
    const motion = flightTelemetry(own, fokkerDrI).velocity
    const nose = new Vector3(0, 0, -1).applyQuaternion(own.orientation)
    const heading = Math.atan2(nose.x, -nose.z)
    const center = new Vector3(area.x - p.x, 0, area.z - p.z)
    const edge = area.radius - center.length()
    const margin = Math.min(c.boundaryMargin, area.radius * 0.35)
    let clearance = Infinity
    for (let t = 0; t <= c.lookAhead; t += 0.25) {
      clearance = Math.min(clearance, p.y + t * motion.y -
        terrain(p.x + t * motion.x, p.z + t * motion.z))
    }

    const decide = time >= decision
    const seen = observe(p, target, decide)
    const age = time - lastSeen
    const relative = track
      ? track.point.clone().addScaledVector(track.motion, time - track.at).sub(p)
      : position.clone().addScaledVector(velocity, Math.min(2, age)).sub(p)
    const distance = relative.length()
    const ahead = nose.dot(relative) / Math.max(distance, 0.01)
    const drift = (track?.motion ?? velocity).clone().sub(motion)
    const closing = -drift.dot(relative) / Math.max(distance, 0.01)
    const elapsed = time - entered
    const slow = (stallSpeed ?? fokkerDrI.stallSpeed) + c.speedMargin
    const stillRecovering = behavior === 'recover' && (clearance < c.clearance + c.extraClearance ||
      own.speed < slow + c.extraSpeed || elapsed < c.minimum)
    if (clearance < c.clearance || own.speed < slow || stillRecovering) change('recover')
    else if (edge < margin || (behavior === 'return' && edge < margin * 1.5)) change('return')
    else if (decide) {
      if (!seen) change(age < c.memory ? 'search' : 'patrol')
      else if (!track || behavior === 'search' || behavior === 'patrol') change('acquire')
      else if (behavior === 'recover' || behavior === 'return') change('pursuit')
      else if (behavior === 'break') {
        if (elapsed >= c.minimum && (distance > c.separation || elapsed > c.maxBreak)) change('reposition')
      } else if (behavior === 'evade') {
        if (elapsed >= Math.max(c.minimum, c.evadeSeconds)) change('reposition')
      } else if (behavior !== 'reposition' && (distance < c.breakRange ||
        (distance < c.separation && closing < 0 && ahead < 0 && behavior === 'attack'))) {
        escapeHeading = heading
        change('break')
      } else if (elapsed >= c.minimum) {
        if (ahead < c.threatCos && distance < c.threatRange && random() < c.evasion) change('evade')
        else if (ahead > c.attackCos && distance < c.range) change('attack')
        else if (behavior !== 'attack' || ahead < c.exitCos || distance > c.range * c.exitRangeFactor) change('pursuit')
      }
    }
    if (decide) {
      decision = time + c.interval
      error.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).multiplyScalar(c.aimError)
    }

    // C08 adds shooter velocity to muzzle velocity.
    const travel = distance / arcade.speed
    const aim = relative.clone().addScaledVector(drift, travel)
    aim.y += arcade.drop * travel ** 2 / 2
    aim.addScaledVector(error, distance)
    let course = heading, elevation = 0, throttle = 0.68
    switch (behavior) {
      case 'recover':
        if (edge < margin && own.speed > slow && clearance > c.clearance / 2) {
          course = Math.atan2(center.x, -center.z)
        }
        throttle = 1
        elevation = clearance < c.clearance + c.extraClearance ? (own.speed < slow ? 0.1 : 0.36) : -0.12
        break
      case 'return':
        course = Math.atan2(center.x, -center.z)
        break
      case 'break':
        course = escapeHeading + side * 0.45
        throttle = 1
        break
      case 'evade':
        course += side * 1.4
        elevation = 0.16
        throttle = 1
        break
      case 'search':
      case 'pursuit':
      case 'reposition':
      case 'attack': {
        const goal = behavior === 'attack' ? aim : relative.clone().addScaledVector(
          track?.motion ?? velocity, behavior === 'search' ? 0 : Math.min(c.maxLead, distance / 100) * c.aggression)
        course = Math.atan2(goal.x, -goal.z)
        elevation = clamp(Math.atan2(goal.y, Math.hypot(goal.x, goal.z)), -0.36, 0.36)
        throttle = behavior === 'attack' && closing > 5 ? 0.48 : 0.62 + 0.38 * c.aggression
        if (Math.abs(wrap(course - heading)) > c.turnAngle) throttle = c.turnThrottle
        break
      }
    }

    if (guidance && behavior !== 'recover' && behavior !== 'return') {
      course = guidance.course
      elevation = guidance.elevation
      throttle = guidance.throttle
    }
    steer(own, nose, wrap(course - heading), elevation, throttle, relative, drift)

    const aligned = !guidance && behavior === 'attack' && !!track && distance >= c.breakRange &&
      distance <= c.range && nose.angleTo(aim) <= c.cone
    return { flight, trigger: triggerIntent(aligned, weapon) }
  }

  function steer(own: FlightState, nose: Vector3, turn: number, elevation: number,
    throttle: number, relative: Vector3, drift: Vector3) {
    const right = new Vector3(1, 0, 0).applyQuaternion(own.orientation)
    const up = new Vector3(0, 1, 0).applyQuaternion(own.orientation)
    const bank = Math.atan2(-right.y, up.y)
    // Feed forward the observed line-of-sight rate during a turning shot.
    const bearingRate = (relative.x * drift.z - relative.z * drift.x) / Math.max(1, relative.x ** 2 + relative.z ** 2)
    const leadBank = behavior === 'attack' ? Math.atan(bearingRate * own.speed / 9.81) : 0
    const desired = clamp(turn * c.headingGain + leadBank, -c.maxBank, c.maxBank)
    const roll = c.bankGain * wrap(desired - bank) - c.rollDamping * own.rollRate
    const pitch = (elevation - Math.asin(clamp(nose.y, -1, 1))) * c.pitchGain * Math.cos(bank)
    const ease = (from: number, to: number) => from + clamp(clamp(to, -1, 1) - from, -c.slew * dt, c.slew * dt)
    flight = { roll: ease(flight.roll, roll), pitch: ease(flight.pitch, pitch),
      throttle: ease(flight.throttle, throttle) }
  }

  // canFire includes cadence. Hold through cycling so Combat accounts for heat.
  function triggerIntent(aligned: boolean, weapon: PilotInput['weapon']) {
    if (!aligned || weapon.overheated || weapon.heat >= c.heatLimit) {
      if (burstEnd > time) ready = time + c.rest
      burstEnd = 0
    } else if (time >= ready && weapon.canFire) {
      burstEnd = time + c.burst * (0.65 + random() * 0.35)
      ready = burstEnd + c.rest
    }
    return time < burstEnd
  }
  return { get behavior() { return behavior }, step }
}
