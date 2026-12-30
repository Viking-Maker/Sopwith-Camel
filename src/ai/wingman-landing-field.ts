import { createSurfaceSampler } from '../flight/ground'
import { WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import type { CountrysideWorldSpec } from '../world/types'
import type { LandingFieldGeometry } from './wingman-landing'

/** Build Vert Galant field geometry bound to the active world spec's terrain surface. */
export function createVertGalantField(
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): LandingFieldGeometry {
  const field = spec.airfield
  return Object.freeze({
    centerX: field.center[0],
    centerZ: field.center[2],
    elevation: field.elevation,
    runwayBounds: Object.freeze({ ...field.runwayBounds }),
    runwayWidth: field.runwayWidth,
    runwayLength: field.runwayLength,
    surface: createSurfaceSampler(spec),
  })
}

/** Lightweight field geometry shared by the live campaign adapter and DS19 trials. */
export const VERT_GALANT_FIELD: LandingFieldGeometry = createVertGalantField(WESTERN_FRONT_WORLD_SPEC)

export function isOnRunway(field: LandingFieldGeometry, x: number, z: number) {
  const b = field.runwayBounds
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
}
