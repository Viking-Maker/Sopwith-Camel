import { surface } from '../flight/ground'
import { WESTERN_FRONT_AIRFIELD } from '../world/terrain'
import type { LandingFieldGeometry } from './wingman-landing'

/** Lightweight field geometry shared by the live campaign adapter and DS19 trials. */
export const VERT_GALANT_FIELD: LandingFieldGeometry = Object.freeze({
  centerX: 0,
  centerZ: 0,
  elevation: WESTERN_FRONT_AIRFIELD.elevation,
  runwayBounds: Object.freeze({ ...WESTERN_FRONT_AIRFIELD.runwayBounds }),
  runwayWidth: WESTERN_FRONT_AIRFIELD.runwayWidth,
  runwayLength: WESTERN_FRONT_AIRFIELD.runwayLength,
  surface,
})

export function isOnRunway(field: LandingFieldGeometry, x: number, z: number) {
  const b = field.runwayBounds
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
}
