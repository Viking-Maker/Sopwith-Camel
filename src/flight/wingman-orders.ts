import type { Layout, Order } from '../ai/formation'
import type { WingmanDepartureSnapshot } from '../simulation/wingman-departure'
import type { WingmanReturnSnapshot } from '../simulation/wingman-return'
import type {
  WingmanRejoinBlocked,
  WingmanServiceBlocked,
  WingmanServiceSnapshot,
} from '../simulation/wingman-service'

export const WINGMAN_ORDER_LABELS = Object.freeze({
  'hold-position': 'Hold position',
  'circle-airfield': 'Circle airfield',
  'defend-airfield': 'Defend airfield',
  disengage: 'Break off attack',
  'return-service-rejoin': 'Return, service and rejoin',
  'take-off-rejoin': 'Take off and rejoin',
  'cancel-service': 'Cancel service',
  'cover-me': 'Cover me',
  'attack-my-target': 'Attack my target',
  'form-up': 'Form up',
  'engage-freely': 'Engage freely',
  'help-me': 'Help me',
  protect: 'Protect leader',
  'return-to-base': 'Return to base',
} as const)

export const WINGMAN_ORDER_ACKS = Object.freeze({
  'hold-position': 'Holding position',
  'circle-airfield': 'Circling airfield',
  'defend-airfield': 'Defending airfield',
  disengage: 'Breaking off',
  'return-service-rejoin': 'Returning for service',
  'take-off-rejoin': 'Taking off',
  'cancel-service': 'Service cancelled',
  'cover-me': 'Cover me',
  'attack-my-target': 'Attacking target',
  'form-up': 'Form up',
  'engage-freely': 'Engage freely',
  'help-me': 'Help me',
  protect: 'Protect leader',
  'return-to-base': 'Returning to base',
} as const)

export const WINGMAN_SHAPE_LABELS: Readonly<Record<Layout['shape'], string>> = Object.freeze({
  v: 'V',
  'echelon-left': 'Echelon left',
  'echelon-right': 'Echelon right',
  'line-abreast': 'Line abreast',
  trail: 'Trail',
})

export type WingmanPhase =
  | 'solo'
  | 'lost'
  | 'departure-ground'
  | 'departure-air'
  | 'return-approach'
  | 'return-ground'
  | 'servicing'
  | 'parked'
  | 'ground'
  | 'airborne'

export interface WingmanMenuInput {
  readonly playerDown?: boolean
  readonly present: boolean
  readonly destroyed: boolean
  readonly grounded: boolean
  readonly order: Order | null
  readonly status: string | null
  readonly departure: WingmanDepartureSnapshot | null
  readonly returning: WingmanReturnSnapshot | null
  readonly service: WingmanServiceSnapshot | null
  readonly targetAvailable: boolean
  readonly hasAirfield: boolean
  readonly autoActive?: boolean
}

export type WingmanMenuAction =
  | { readonly kind: 'command'; readonly command: Order['kind'] }
  | { readonly kind: 'shape'; readonly shape: Layout['shape'] }
  | { readonly kind: 'return-service-rejoin' }
  | { readonly kind: 'take-off-rejoin' }
  | { readonly kind: 'cancel-service' }

export interface WingmanMenuOption {
  readonly id: string
  readonly label: string
  readonly action: WingmanMenuAction
  readonly disabled: boolean
  readonly reason: string | null
}

export interface WingmanMenuModel {
  readonly phase: WingmanPhase
  readonly statusLabel: string
  readonly orders: readonly WingmanMenuOption[]
  readonly shapes: readonly WingmanMenuOption[]
  readonly brief: string
}

const returnPhaseLocked = (returning: WingmanReturnSnapshot | null) => {
  if (!returning) return false
  return !!returning.touchdown || returning.status === 'taxiing' || returning.status === 'waiting' ||
    returning.status === 'parked' || returning.controllerPhase === 'final' ||
    returning.controllerPhase === 'flare' || returning.controllerPhase === 'rollout' ||
    returning.controllerPhase === 'parked'
}

export function wingmanPhase(input: WingmanMenuInput): WingmanPhase {
  if (!input.present) return 'solo'
  if (input.destroyed) return 'lost'
  if (input.service?.job) return 'servicing'
  if (input.departure) return input.departure.grounded ? 'departure-ground' : 'departure-air'
  if (input.returning) {
    if (input.returning.parked || input.service?.parked) return 'parked'
    if (input.returning.status === 'taxiing' || input.returning.status === 'waiting') return 'return-ground'
    if (input.returning.offField && input.grounded) return 'ground'
    return 'return-approach'
  }
  return input.grounded ? 'ground' : 'airborne'
}

function commandOption(label: string, command: Order['kind'], disabled = false, reason: string | null = null): WingmanMenuOption {
  return { id: 'command:' + command, label, action: { kind: 'command', command }, disabled, reason }
}

function rejoinReason(reason: WingmanRejoinBlocked | WingmanServiceBlocked | null): string | null {
  if (!reason) return null
  switch (reason) {
    case 'solo': return 'Solo flight'
    case 'lost': return 'No. 2 is lost'
    case 'destroyed': return 'No. 2 is down'
    case 'departing': return 'Already departing'
    case 'servicing': return 'Service in progress'
    case 'not-parked': return 'Not parked at the apron'
    case 'not-stopped': return 'Aircraft is not stopped'
    case 'outside-zone': return 'Outside the service zone'
    case 'no-fuel': return 'No fuel'
    case 'destroyed-facility': return 'Service facility destroyed'
    case 'unknown-field': return 'Unknown airfield'
    case 'busy': return 'Service busy'
    case 'unavailable': return 'Unavailable'
    case 'not-needed': return 'No service needed'
    case 'not-landed': return 'Not landed'
    default: return String(reason).replace(/-/g, ' ')
  }
}

function returnLocked(input: WingmanMenuInput) {
  return returnPhaseLocked(input.returning)
}

export function buildWingmanMenu(input: WingmanMenuInput): WingmanMenuModel {
  const phase = wingmanPhase(input)
  const statusLabel = phase === 'solo' ? 'Solo flight' : phase === 'lost' ? 'No. 2 down' : wingmanStageLabel(input)
  if (phase === 'solo' || phase === 'lost') {
    return { phase, statusLabel, orders: [], shapes: [], brief: statusLabel }
  }
  const targetText = input.targetAvailable ? 'Target selected' : 'No target selected'
  const orderKind = input.order?.kind ?? null
  const airfield = input.hasAirfield
  const orders: WingmanMenuOption[] = []
  const shapes: WingmanMenuOption[] = []
  const addShapeOptions = () => {
    for (const shape of Object.keys(WINGMAN_SHAPE_LABELS) as Layout['shape'][]) {
      shapes.push({
        id: 'shape:' + shape,
        label: WINGMAN_SHAPE_LABELS[shape],
        action: { kind: 'shape', shape },
        disabled: false,
        reason: null,
      })
    }
  }

  if (phase === 'departure-ground') {
    orders.push(commandOption(WINGMAN_ORDER_LABELS['hold-position'], 'hold-position'))
    orders.push(commandOption(WINGMAN_ORDER_LABELS['help-me'], 'help-me'))
    orders.push(commandOption(WINGMAN_ORDER_LABELS['cover-me'], 'cover-me'))
    orders.push(commandOption(WINGMAN_ORDER_LABELS['return-to-base'], 'return-to-base'))
    return {
      phase, statusLabel, orders, shapes,
      brief: `${statusLabel} · No. 2 is still on the ground · Flight paused`,
    }
  }

  if (phase === 'servicing') {
    const service = input.service!
    if (service.job) {
      orders.push({
        id: 'action:cancel-service', label: WINGMAN_ORDER_LABELS['cancel-service'],
        action: { kind: 'cancel-service' }, disabled: false, reason: null,
      })
    }
    orders.push({
      id: 'action:return-service-rejoin', label: WINGMAN_ORDER_LABELS['return-service-rejoin'],
      action: { kind: 'return-service-rejoin' }, disabled: false, reason: null,
    })
    orders.push({
      id: 'action:take-off-rejoin', label: WINGMAN_ORDER_LABELS['take-off-rejoin'],
      action: { kind: 'take-off-rejoin' }, disabled: true,
      reason: rejoinReason('servicing') ?? 'Service in progress',
    })
    const job = service.label
    return {
      phase, statusLabel, orders, shapes,
      brief: `${job} · Service in progress · Flight paused`,
    }
  }

  if (phase === 'parked' || phase === 'return-ground') {
    const parked = phase === 'parked'
    const service = input.service
    if (input.autoActive) {
      orders.push({
        id: 'action:cancel-service', label: WINGMAN_ORDER_LABELS['cancel-service'],
        action: { kind: 'cancel-service' }, disabled: false, reason: null,
      })
    }
    const blocked = service?.rejoinBlocked ?? (parked ? null : 'not-parked')
    const serviceBlocked = !parked
    const compositeReason = serviceBlocked ? 'Waiting for the apron' : null
    orders.push({
      id: 'action:return-service-rejoin', label: WINGMAN_ORDER_LABELS['return-service-rejoin'],
      action: { kind: 'return-service-rejoin' }, disabled: false, reason: compositeReason,
    })
    if (parked) {
      orders.push({
        id: 'action:take-off-rejoin', label: WINGMAN_ORDER_LABELS['take-off-rejoin'],
        action: { kind: 'take-off-rejoin' }, disabled: !!blocked, reason: rejoinReason(blocked),
      })
    }
    const reason = blocked ? ` · ${rejoinReason(blocked)}` : ''
    return {
      phase, statusLabel, orders, shapes,
      brief: `${statusLabel}${reason} · Flight paused`,
    }
  }

  if (phase === 'return-approach') {
    if (input.returning?.offField || input.returning?.status === 'aborted') {
      return { phase, statusLabel, orders, shapes, brief: `${statusLabel} · Flight paused` }
    }
    if (returnLocked(input)) {
      return {
        phase, statusLabel, orders, shapes,
        brief: `${statusLabel} · Landing in progress · Flight paused`,
      }
    }
    orders.push(commandOption(WINGMAN_ORDER_LABELS['hold-position'], 'hold-position'))
    if (airfield) {
      orders.push(commandOption(WINGMAN_ORDER_LABELS['circle-airfield'], 'circle-airfield'))
      orders.push(commandOption(WINGMAN_ORDER_LABELS['defend-airfield'], 'defend-airfield'))
    }
    orders.push(commandOption(WINGMAN_ORDER_LABELS['return-to-base'], 'return-to-base'))
    if (input.service) {
      orders.push({
        id: 'action:return-service-rejoin', label: WINGMAN_ORDER_LABELS['return-service-rejoin'],
        action: { kind: 'return-service-rejoin' }, disabled: false, reason: null,
      })
    }
    orders.push(commandOption(WINGMAN_ORDER_LABELS['form-up'], 'form-up'))
    return {
      phase, statusLabel, orders, shapes,
      brief: `${statusLabel} · ${targetText} · Flight paused`,
    }
  }

  if (phase === 'ground') {
    return { phase, statusLabel, orders, shapes, brief: `${statusLabel} · Flight paused` }
  }

  // Airborne free flight or departure-air: context-sensitive short signal list.
  orders.push(commandOption(WINGMAN_ORDER_LABELS['cover-me'], 'cover-me'))
  orders.push(commandOption(
    WINGMAN_ORDER_LABELS['attack-my-target'], 'attack-my-target',
    !input.targetAvailable, input.targetAvailable ? null : 'No enemy target selected',
  ))
  const attacking = orderKind === 'attack-my-target' || orderKind === 'engage-freely' ||
    orderKind === 'cover-me' || orderKind === 'help-me' || orderKind === 'protect' ||
    input.status === 'engaging' || input.status === 'searching'
  if (attacking) {
    orders.push(commandOption(WINGMAN_ORDER_LABELS.disengage, 'disengage'))
  }
  orders.push(commandOption(WINGMAN_ORDER_LABELS['hold-position'], 'hold-position'))
  if (airfield) {
    orders.push(commandOption(WINGMAN_ORDER_LABELS['circle-airfield'], 'circle-airfield'))
    orders.push(commandOption(WINGMAN_ORDER_LABELS['defend-airfield'], 'defend-airfield'))
  }
  orders.push(commandOption(WINGMAN_ORDER_LABELS['return-to-base'], 'return-to-base'))
  if (input.service) {
    orders.push({
      id: 'action:return-service-rejoin', label: WINGMAN_ORDER_LABELS['return-service-rejoin'],
      action: { kind: 'return-service-rejoin' }, disabled: false, reason: null,
    })
  }
  orders.push(commandOption(WINGMAN_ORDER_LABELS['form-up'], 'form-up'))
  if (orderKind !== 'engage-freely') {
    orders.push(commandOption(WINGMAN_ORDER_LABELS['engage-freely'], 'engage-freely'))
  }
  if (input.targetAvailable || orderKind === 'help-me') {
    orders.push(commandOption(WINGMAN_ORDER_LABELS['help-me'], 'help-me'))
  }
  addShapeOptions()
  return {
    phase, statusLabel, orders, shapes,
    brief: `${statusLabel} · ${targetText} · Flight paused`,
  }
}

export interface WingmanStatusInput {
  readonly present: boolean
  readonly destroyed: boolean
  readonly spectating?: boolean
  readonly signal?: string | null
  readonly mission?: boolean
  readonly serviceLabel?: string | null
  readonly departureLabel?: string | null
  readonly returningLabel?: string | null
  readonly order?: Order | null
  readonly status?: string | null
}

/** Shared concise No. 2 status without the HUD "No. 2 ·" prefix. */
export function wingmanStageLabel(input: {
  readonly serviceLabel?: string | null
  readonly departureLabel?: string | null
  readonly returningLabel?: string | null
  readonly order?: Order | null
  readonly status?: string | null
}): string {
  if (input.serviceLabel) return input.serviceLabel
  if (input.departureLabel) return input.departureLabel
  if (input.returningLabel) return input.returningLabel
  switch (input.order?.kind) {
    case 'hold-position': return 'Holding'
    case 'circle-airfield': return 'Circling airfield'
    case 'defend-airfield': return 'Defending airfield'
    case 'disengage': return 'Breaking off'
    default: return input.status ?? 'Airborne'
  }
}

export function wingmanHudLabel(input: WingmanStatusInput): string {
  if (!input.present) return 'Solo flight'
  if (input.spectating) return 'Spectating · No. 2'
  if (input.destroyed) return 'No. 2 down'
  if (input.signal) return input.mission ? 'No. 2 · ' + input.signal : 'No. 2 rocks wings · ' + input.signal
  return 'No. 2 · ' + wingmanStageLabel(input)
}

/** Concise message for a rejected order, used in the paused signal brief. */
export function wingmanActionReason(reason: string | null): string | null {
  return rejoinReason(reason as WingmanRejoinBlocked | WingmanServiceBlocked | null)
}
