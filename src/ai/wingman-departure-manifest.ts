/**
 * Fixed DS21 departure manifest.
 *
 * Established before controller implementation or tuning and kept immutable.
 * Every starting value, player plan and moving-lead profile is explicit so
 * another runtime can reproduce each trial without guessing.
 *
 * Layout:
 * - a clear-runway baseline in each runway direction, plus gentle left/right
 *   moving leads,
 * - north/south runway starts with delayed player departures (0/12/20 s),
 * - an aborted player takeoff that stops and taxis clear,
 * - the east-side grass parking spot used by DS20, both clear and with a
 *   delayed southbound player departure.
 *
 * Moving leads use the production Camel autopilot physics. Straight runs
 * start over the field at 28 m/s and finish their join inside the 1.6 km
 * sector boundary. Gentle-turn runs start near the tangent point of an
 * approximately 802 m radius circle around the field (speed 28 m/s at 2 deg/s)
 * so the moving lead stays inside the playable sector even through long
 * player departure delays without invoking the shared boundary turn aid.
 *
 * Taxiing for the east-side start uses a surveyed pasture taxiway at
 * x = runwayBounds.maxX + 37 = 82 m to a hold-short point 10 m east of the
 * runway edge near the north threshold, then lines up inside the runway on
 * the north end for a south departure. The nearest flat plateau edge is 8 m
 * east of that taxiway; the only east-side scenery obstacle is the sandbagged
 * Lewis pit at (62, -180) with an approximate 4.32 m footprint radius, giving
 * 15.7 m from the taxiway centerline to the pit edge (11.4 m from the Camel
 * wingtip). No other surveyed east-side props lie on the route. Ground starts
 * on the runway need no taxi and line up directly at the existing takeoff
 * spawn (north) or its south symmetric point.
 */
export type DepartureDirection = 'north' | 'south'
export type GroundStartKind = 'runway-north' | 'runway-south' | 'east-ds20-parking'
export type LeadProfile = 'straight' | 'gentle-left' | 'gentle-right'

export interface GroundStart {
  readonly kind: GroundStartKind
  readonly x: number
  readonly z: number
  /** Heading in degrees clockwise from north (-Z). */
  readonly headingDeg: number
}

export interface PlayerScenario {
  readonly kind: 'depart' | 'abort-clear'
  readonly x: number
  readonly z: number
  readonly headingDeg: number
  readonly direction: DepartureDirection
  /** Seconds before the player releases brakes and begins the takeoff roll. */
  readonly delaySeconds: number
  /** For abort-clear: seconds of full-power roll before aborting. */
  readonly abortAfterSeconds?: number
  /** For abort-clear: eastward x coordinate where the player stops clear. */
  readonly clearX?: number
}

export interface LeadScenario {
  readonly profile: LeadProfile
  readonly x: number
  readonly z: number
  /** Lead start altitude above the sampled terrain surface, in metres. */
  readonly altitudeAgl: number
  readonly headingDeg: number
  readonly speed: number
  readonly throttle: number
  /** Seconds of straight flight before a turn profile begins. */
  readonly turnStartSeconds: number
  /** Signed heading rate, degrees clockwise per second (left negative). */
  readonly turnRateDegPerSec: number
}

export interface DepartureScenario {
  readonly id: string
  readonly baseline: boolean
  readonly start: GroundStart
  readonly departureDirection: DepartureDirection
  readonly player: PlayerScenario | null
  readonly lead: LeadScenario
}

export const DEPARTURE_LEAD_LAYOUT = Object.freeze({ shape: 'v', spacing: 60 } as const)

export const EAST_TAXI_SURVEY = Object.freeze({
  /** Surveyed pasture taxiway centerline east of Vert Galant runway edge. */
  corridorX: 82,
  holdShortOffsetX: 10,
  obstacle: Object.freeze({ id: 'lewis-aa-pit', x: 62, z: -180, radius: 4.32 }),
  terrainPlateauEdgeX: 90,
} as const)

function lead(profile: LeadProfile, direction: DepartureDirection): LeadScenario {
  const left = profile === 'gentle-left'
  const right = profile === 'gentle-right'
  const north = direction === 'north'
  const turnRadius = 802
  const x = profile === 'straight'
    ? 0
    : (left === north ? turnRadius : -turnRadius)
  return Object.freeze({
    profile,
    x,
    z: 0,
    altitudeAgl: 80,
    headingDeg: north ? 0 : 180,
    speed: 28,
    throttle: 0.64,
    turnStartSeconds: profile === 'straight' ? 0 : 5,
    turnRateDegPerSec: left ? -2 : right ? 2 : 0,
  })
}

const northStart: GroundStart = Object.freeze({
  kind: 'runway-north', x: 0, z: 210, headingDeg: 0,
})
const southStart: GroundStart = Object.freeze({
  kind: 'runway-south', x: 0, z: -290, headingDeg: 180,
})
const eastStart: GroundStart = Object.freeze({
  kind: 'east-ds20-parking', x: 75, z: -65, headingDeg: 90,
})

function player(
  kind: PlayerScenario['kind'],
  direction: DepartureDirection,
  delaySeconds: number,
  options: { abortAfterSeconds?: number; clearX?: number } = {},
): PlayerScenario {
  return Object.freeze({
    kind,
    x: 0,
    z: direction === 'north' ? 170 : -250,
    headingDeg: direction === 'north' ? 0 : 180,
    direction,
    delaySeconds,
    ...options,
  })
}

function scenario(
  id: string,
  baseline: boolean,
  start: GroundStart,
  departureDirection: DepartureDirection,
  playerPlan: PlayerScenario | null,
  leadProfile: LeadProfile,
): DepartureScenario {
  return Object.freeze({
    id,
    baseline,
    start,
    departureDirection,
    player: playerPlan,
    lead: lead(leadProfile, departureDirection),
  })
}

/** Immutable 10-trial manifest used by acceptance and benchmark runs. */
export const DEPARTURE_SCENARIOS: readonly DepartureScenario[] = Object.freeze([
  scenario('baseline-clear-north', true, northStart, 'north', null, 'straight'),
  scenario('baseline-clear-south', true, southStart, 'south', null, 'straight'),
  scenario('clear-north-left', true, northStart, 'north', null, 'gentle-left'),
  scenario('clear-south-right', true, southStart, 'south', null, 'gentle-right'),
  scenario('north-player-delay-0', false, northStart, 'north', player('depart', 'north', 0), 'gentle-left'),
  scenario('north-player-delay-12', false, northStart, 'north', player('depart', 'north', 12), 'gentle-right'),
  scenario('south-player-delay-20', false, southStart, 'south', player('depart', 'south', 20), 'gentle-right'),
  scenario('north-player-abort-clear', false, northStart, 'north',
    player('abort-clear', 'north', 4, { abortAfterSeconds: 3, clearX: 64 }), 'gentle-left'),
  scenario('east-parked-gentle-left', true, eastStart, 'south', null, 'gentle-left'),
  scenario('east-parked-player-delay-15', false, eastStart, 'south',
    player('depart', 'south', 15), 'gentle-right'),
])

export function findDepartureScenario(id: string): DepartureScenario {
  const scenarioEntry = DEPARTURE_SCENARIOS.find(entry => entry.id === id)
  if (!scenarioEntry) throw new RangeError(`Unknown departure scenario: ${id}`)
  return scenarioEntry
}
