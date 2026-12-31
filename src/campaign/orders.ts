import { currentPilot, type Campaign } from './campaign'

export interface Waypoint2D {
  readonly x: number
  readonly z: number
}

export interface ReconTargetSpec {
  readonly x: number
  readonly z: number
  readonly label: string
  readonly radiusMeters: number
  readonly observeSeconds: number
}

export interface EscortRouteSpec {
  readonly label: string
  readonly altitudeMeters: number
  readonly speedMps: number
  readonly waypointRadiusMeters: number
  readonly spawn: Waypoint2D
  readonly waypoints: readonly Waypoint2D[]
  /** Temporary stand-in airframe until a dedicated two-seater/bomber model exists. */
  readonly model: 'camel'
}

export interface OrderSpec {
  readonly title: string
  readonly objective: string
  readonly z: number
  readonly successRule: string
  readonly failureRule: string
  readonly withdrawalRule: string
  readonly knownThreats: readonly string[]
  readonly briefingMapView: 'operational' | 'sector'
  readonly reconTarget?: ReconTargetSpec
  readonly escortRoute?: EscortRouteSpec
}

export const orders = {
  patrol: {
    title: 'Combat Patrol',
    objective: 'Fly within 300 m of the north patrol point and clear both Dr.Is.',
    z: -850,
    successRule: 'Pass within 300 m of the patrol point and destroy both Dr.Is.',
    failureRule: 'Player aircraft lost before the patrol is complete.',
    withdrawalRule: 'Withdraw before completing the patrol to record an undecided return.',
    knownThreats: [
      'Two Dr.Is approaching from the north.',
      'Abandoning your aircraft north of the 1 km line means capture.',
    ],
    briefingMapView: 'operational',
  },
  intercept: {
    title: 'Interception',
    objective: 'Bring down Dr.I 1 within three minutes of takeoff.',
    z: -1200,
    successRule: 'Destroy Dr.I 1 within 180 seconds of takeoff.',
    failureRule: 'Time expires before Dr.I 1 is destroyed, or player aircraft is lost.',
    withdrawalRule: 'Withdraw before completing the intercept to record an undecided return.',
    knownThreats: [
      'Two Dr.Is approaching from the north.',
      'Abandoning your aircraft north of the 1 km line means capture.',
    ],
    briefingMapView: 'operational',
  },
  defence: {
    title: 'Airfield Defence',
    objective: 'Stay within 1 km of Vert Galant for 90 airborne seconds or clear both raiders. Leaving the perimeter fails the defence.',
    z: -620,
    successRule: 'Hold inside the 1 km perimeter for 90 airborne seconds or destroy both raiders.',
    failureRule: 'Cross outside the 1 km defence perimeter or lose your aircraft.',
    withdrawalRule: 'Withdraw before the defence is decided to record an undecided return.',
    knownThreats: [
      'Two Dr.Is approaching from the north.',
      'Abandoning your aircraft north of the 1 km line means capture.',
    ],
    briefingMapView: 'operational',
  },
  recon: {
    title: 'Reconnaissance',
    objective: 'Observe Bapaume Forward Strip for 5 airborne seconds within 450 m, then return to Vert Galant. Kills are not required.',
    z: -2550,
    successRule: 'Accumulate 5 airborne seconds within 450 m of Bapaume Forward Strip.',
    failureRule: 'Player aircraft lost before observation is complete.',
    withdrawalRule: 'Withdraw before finishing observation to record an undecided return.',
    knownThreats: [
      'Two Dr.Is patrolling near Bapaume Forward Strip.',
      'Abandoning your aircraft north of the 1 km line means capture.',
    ],
    briefingMapView: 'sector',
    reconTarget: {
      x: 520,
      z: -2550,
      label: 'Bapaume Forward Strip',
      radiusMeters: 450,
      observeSeconds: 5,
    },
  },
  escort: {
    title: 'Escort',
    objective: 'Protect the Allied reconnaissance flight through all 3 route waypoints back to Vert Galant. Kills are not required.',
    z: -1820,
    successRule: 'Protected Allied aircraft completes all 3 route waypoints intact.',
    failureRule: 'Protected aircraft lost or player aircraft lost before route completion.',
    withdrawalRule: 'Withdraw before the protected route finishes to record an undecided return.',
    knownThreats: [
      'Two Dr.Is intercepting along the northern escort route.',
      'Abandoning your aircraft north of the 1 km line means capture.',
    ],
    briefingMapView: 'sector',
    escortRoute: {
      label: 'Allied Recon Flight',
      altitudeMeters: 260,
      speedMps: 36,
      waypointRadiusMeters: 160,
      spawn: { x: -180, z: -320 },
      waypoints: [
        { x: -240, z: -1040 },
        { x: 520, z: -1820 },
        { x: -40, z: -240 },
      ],
      model: 'camel',
    },
  },
} as const satisfies Record<string, OrderSpec>

export type Mission = keyof typeof orders
export type Objective = 'completed' | 'failed' | 'withdrawn'

export function assignment(c: Campaign) {
  if (!c.battlefield.operational) return
  const ready = c.aircraft.filter(a => a.status === 'serviceable' && (a.fuel ?? 1) > 0)
  const [plane, second] = ready
  if (!plane) return
  const wing = c.pilots.find(p => p.role === 'wingman' && p.status === 'active')
  return { pilot: currentPilot(c), plane, wing: wing && second ? { pilot: wing, plane: second } : undefined }
}
export type Assignment = NonNullable<ReturnType<typeof assignment>>
