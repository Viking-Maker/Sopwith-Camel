import { FOKKER_DRI_SPEC } from './fokker-dri.spec-data.ts'
import { fokkerDrIFactory } from './fokker-dri.ts'
import { SOPWITH_CAMEL_F1_SPEC } from './sopwith-camel.spec-data.ts'
import { sopwithCamelFactory } from './sopwith-camel.ts'
import type { AircraftFactory, AircraftSpec } from './types.ts'

export type AircraftCatalogId = 'sopwith-camel-f1' | 'fokker-dri'

export interface AircraftCatalogEntry {
  readonly id: AircraftCatalogId
  readonly shortLabel: string
  readonly nationality: string
  readonly serviceLabel: string
  readonly inspectionOnly: boolean
  readonly spec: AircraftSpec
  readonly factory: AircraftFactory
  /** Hangar close-cockpit framing target in world coordinates (meters) when parked tail-down. */
  readonly cockpitCameraTarget: readonly [number, number, number]
  readonly cockpitCameraDistance: number
  /** Compact historically inspired summary specifications displayed in the hangar dossier. */
  readonly summarySpecs: ReadonlyArray<{ readonly label: string; readonly value: string }>
}

/**
 * Shared hangar inspection roster.
 * Sopwith Camel F.1 remains the player's flight aircraft; Fokker Dr.I is inspection-only in A06.
 */
export const AIRCRAFT_CATALOG: readonly AircraftCatalogEntry[] = [
  {
    id: 'sopwith-camel-f1',
    shortLabel: 'Sopwith Camel',
    nationality: 'Britain · RFC / RNAS / RAF',
    serviceLabel: '1917–1918',
    inspectionOnly: false,
    spec: SOPWITH_CAMEL_F1_SPEC,
    factory: sopwithCamelFactory,
    cockpitCameraTarget: [0.02, 1.54, -0.18],
    cockpitCameraDistance: 2.15,
    summarySpecs: [
      { label: 'Wingspan', value: '8.53 m (biplane)' },
      { label: 'Length / Height', value: '5.72 m / 2.59 m' },
      { label: 'Engine', value: 'Clerget 9B (130 hp)' },
      { label: 'Armament', value: '2 × .303 Vickers Mk.I' },
    ],
  },
  {
    id: 'fokker-dri',
    shortLabel: 'Fokker Dr.I',
    nationality: 'Germany · Luftstreitkräfte',
    serviceLabel: '1917–1918',
    inspectionOnly: true,
    spec: FOKKER_DRI_SPEC,
    factory: fokkerDrIFactory,
    cockpitCameraTarget: [0.02, 1.66, 0.22],
    cockpitCameraDistance: 2.25,
    summarySpecs: [
      { label: 'Wingspan', value: '7.19 m / 6.23 m / 5.73 m' },
      { label: 'Length / Height', value: '5.77 m / 2.95 m' },
      { label: 'Engine', value: 'Oberursel Ur.II (110 hp)' },
      { label: 'Armament', value: '2 × 7.92 mm LMG 08/15' },
    ],
  },
] as const

export function getAircraftCatalogEntry(id: AircraftCatalogId): AircraftCatalogEntry {
  return AIRCRAFT_CATALOG.find(entry => entry.id === id) ?? AIRCRAFT_CATALOG[0]!
}

export function cycleAircraftCatalogId(current: AircraftCatalogId, step: 1 | -1): AircraftCatalogId {
  const idx = AIRCRAFT_CATALOG.findIndex(entry => entry.id === current)
  const next = (idx + step + AIRCRAFT_CATALOG.length) % AIRCRAFT_CATALOG.length
  return AIRCRAFT_CATALOG[next]!.id
}
