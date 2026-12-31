import type { Blocked, ServiceEvent } from './airfield'

/** Campaign wingman service jobs reuse the C12 airfield-service contract. */
export type WingmanServiceJob = 'repair' | 'treat' | 'refuel' | 'rearm'

export const WINGMAN_SERVICE_JOBS: readonly WingmanServiceJob[] = Object.freeze([
  'repair', 'treat', 'refuel', 'rearm',
])

export const WINGMAN_SERVICE_LABELS: Readonly<Record<WingmanServiceJob, string>> = Object.freeze({
  repair: 'Repairing',
  treat: 'Treating',
  refuel: 'Refuelling',
  rearm: 'Rearming',
})

export type WingmanServiceBlocked = Blocked | 'solo' | 'departing'

export type WingmanRejoinBlocked =
  | 'solo'
  | 'destroyed'
  | 'lost'
  | 'departing'
  | 'servicing'
  | 'not-parked'
  | 'not-stopped'
  | 'outside-zone'
  | 'no-fuel'
  | 'destroyed-facility'
  | 'unknown-field'

export interface WingmanServiceJobSnapshot {
  readonly kind: WingmanServiceJob
  readonly progress: number
  readonly work: number
  readonly required: number
}

export interface WingmanServiceSnapshot {
  readonly present: boolean
  readonly aircraftId: string | null
  readonly pilotId: string | null
  readonly parked: boolean
  readonly inServiceZone: boolean
  readonly waitingForServiceSpot: boolean
  readonly serviceSpotOccupied: boolean
  readonly job: WingmanServiceJobSnapshot | null
  readonly label: string
  readonly lastEvent: ServiceEvent | null
  readonly rejoinBlocked: WingmanRejoinBlocked | null
  readonly fuel: number | null
  readonly stores: number | null
}

/** Typed wingman operations shared with the DS28 context-sensitive order menu. */
export type WingmanAction =
  | { readonly kind: 'service'; readonly job: WingmanServiceJob }
  | { readonly kind: 'cancel-service' }
  | { readonly kind: 'rejoin' }

export function isWingmanServiceJob(value: string): value is WingmanServiceJob {
  return (WINGMAN_SERVICE_JOBS as readonly string[]).includes(value)
}
