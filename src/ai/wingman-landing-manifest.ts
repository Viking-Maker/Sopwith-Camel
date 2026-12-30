/**
 * Fixed DS19 acceptance manifest.
 *
 * Established before controller tuning and kept immutable. Every starting value is
 * published explicitly so another runtime can reproduce each trial without guessing.
 *
 * Layout: four approach quadrants around Vert Galant x three usable altitudes
 * x two headings (toward home and away from home) = 24 healthy starts.
 */
export type ApproachDirection = 'north' | 'east' | 'south' | 'west'
export type ApproachAltitude = 120 | 220 | 320
export type ApproachHeading = 'toward' | 'away'

export interface LandingScenario {
  readonly id: string
  readonly direction: ApproachDirection
  readonly altitudeAgl: ApproachAltitude
  readonly headingKind: ApproachHeading
  /** World position [x, y, z] in meters. y is surface(x, z) + altitudeAgl. */
  readonly position: readonly [number, number, number]
  /** Heading in degrees clockwise from north (-Z). */
  readonly headingDeg: number
  /** Initial airspeed in m/s. */
  readonly speed: number
  /** Initial throttle setting (the standard Flight spawn value). */
  readonly throttle: number
}

interface Cluster {
  readonly direction: ApproachDirection
  readonly x: number
  readonly z: number
  /** Surface height at (x, z) in meters. */
  readonly surface: number
  readonly towardDeg: number
  readonly awayDeg: number
}

const clusters: readonly Cluster[] = [
  { direction: 'north', x: 160, z: -900, surface: 9.19223235, towardDeg: 190.08, awayDeg: 10.08 },
  { direction: 'east', x: 1000, z: -220, surface: 22.28345987, towardDeg: 257.59, awayDeg: 77.59 },
  { direction: 'south', x: -160, z: 900, surface: 9.25907741, towardDeg: 10.08, awayDeg: 190.08 },
  { direction: 'west', x: -780, z: 500, surface: -3.03316032, towardDeg: 57.34, awayDeg: 237.34 },
]

const altitudes: readonly { altitude: ApproachAltitude; speed: number }[] = [
  { altitude: 120, speed: 34 },
  { altitude: 220, speed: 40 },
  { altitude: 320, speed: 46 },
]

function y(value: number) {
  return Math.round(value * 10000) / 10000
}

function buildManifest(): LandingScenario[] {
  const scenarios: LandingScenario[] = []
  for (const cluster of clusters) {
    for (const { altitude, speed } of altitudes) {
      for (const headingKind of ['toward', 'away'] as const) {
        scenarios.push(Object.freeze({
          id: `${cluster.direction}-${altitude}-${headingKind}`,
          direction: cluster.direction,
          altitudeAgl: altitude,
          headingKind,
          position: Object.freeze([cluster.x, y(cluster.surface + altitude), cluster.z] as const),
          headingDeg: headingKind === 'toward' ? cluster.towardDeg : cluster.awayDeg,
          speed,
          throttle: 0.64,
        }))
      }
    }
  }
  return scenarios
}

/** Immutable 24-trial manifest used by acceptance and benchmark runs. */
export const LANDING_SCENARIOS: readonly LandingScenario[] = Object.freeze(buildManifest())

export function findLandingScenario(id: string): LandingScenario {
  const scenario = LANDING_SCENARIOS.find(entry => entry.id === id)
  if (!scenario) throw new RangeError(`Unknown landing scenario: ${id}`)
  return scenario
}
