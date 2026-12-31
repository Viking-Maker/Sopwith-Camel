import type { AircraftDamageSnapshot } from './damage.ts'

type VisibilityDamage = Pick<AircraftDamageSnapshot, 'destroyed' | 'outcome'>

/**
 * Shared player/wingman/opponent model visibility rule.
 *
 * A destroyed aircraft is hidden except for D05's zero-pilot-health
 * `uncontrolled-descent`, where the model remains visible so the limp pilot
 * pose can be read. Missing snapshots and absent formation slots follow the
 * existing visible/hidden defaults.
 */
export function aircraftModelVisible(
  damage: VisibilityDamage | null | undefined,
  present = true,
): boolean {
  if (!present) return false
  if (!damage?.destroyed) return true
  return damage.outcome === 'uncontrolled-descent'
}
