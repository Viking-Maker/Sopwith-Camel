import { expect, it } from 'vitest'
import { buildWingmanMenu, wingmanHudLabel, wingmanStageLabel, type WingmanMenuInput } from './wingman-orders'
import type { WingmanDepartureSnapshot } from '../simulation/wingman-departure'
import type { WingmanReturnSnapshot } from '../simulation/wingman-return'
import type { WingmanServiceSnapshot } from '../simulation/wingman-service'

const departure = (grounded: boolean): WingmanDepartureSnapshot => ({
  phase: grounded ? 'taxi' : 'climb', label: grounded ? 'Taxiing' : 'Climbing',
  departureDirection: 'south', joined: false, runwayBlocked: false, runwayReason: null,
  stationError: null, grounded, held: false,
  emergency: { reasons: [], reason: null, safe: false, clearance: 0, airspeed: 0,
    separation: null, visibleThreat: false, leadAttacked: false, assistanceOrder: false,
    threatResponseAllowed: true, blockedBy: [] },
})

const returning = (patch: Partial<WingmanReturnSnapshot>): WingmanReturnSnapshot => ({
  status: 'landing', label: 'Landing', controllerPhase: 'navigate', goArounds: 0,
  landingDirection: null, runwayBlocked: false, runwayReason: null, onRunway: false,
  offField: false, landing: null, touchdown: null, taxiing: false, waiting: false,
  parked: false, taxiSpot: null, waitSpot: null, serviceSpotOccupied: false,
  ...patch,
})

const service = (patch: Partial<WingmanServiceSnapshot>): WingmanServiceSnapshot => ({
  present: true, aircraftId: 'B1', pilotId: 'P2', parked: false, inServiceZone: false,
  waitingForServiceSpot: false, serviceSpotOccupied: false, job: null,
  label: 'Parked', lastEvent: null, rejoinBlocked: null, fuel: 1, stores: 1,
  ...patch,
})

const base: WingmanMenuInput = {
  present: true, destroyed: false, grounded: false,
  order: { kind: 'engage-freely' }, status: 'forming',
  departure: null, returning: null, service: service({}),
  targetAvailable: true, hasAirfield: true,
}


it('keeps the airborne menu short but offers every context-sensitive order', () => {
  const menu = buildWingmanMenu({ ...base, targetAvailable: false })
  const labels = menu.orders.map(o => o.label)
  expect(labels).toEqual(expect.arrayContaining([
    'Hold position', 'Circle airfield', 'Defend airfield', 'Break off attack',
    'Return to base', 'Return, service and rejoin', 'Attack my target',
  ]))
  expect(labels).toContain('Circle airfield')
  expect(labels).toContain('Defend airfield')
  expect(labels).not.toContain('Protect leader')
  expect(menu.shapes.map(s => s.label)).toEqual([
    'V', 'Echelon left', 'Echelon right', 'Line abreast', 'Trail',
  ])
  const attack = menu.orders.find(o => o.label === 'Attack my target')!
  expect(attack.disabled).toBe(true)
  expect(attack.reason).toBe('No enemy target selected')
  const hold = menu.orders.find(o => o.label === 'Hold position')!
  expect(hold.disabled).toBe(false)
  expect(menu.orders.find(o => o.label === 'Return to base')!.disabled).toBe(false)
})

it('uses a short grounded departure menu and blocks airborne switching there', () => {
  const menu = buildWingmanMenu({ ...base, grounded: true, departure: departure(true) })
  expect(menu.phase).toBe('departure-ground')
  expect(menu.orders.map(o => o.label)).toEqual(['Hold position', 'Help me', 'Cover me', 'Return to base'])
  expect(menu.shapes).toEqual([])
  expect(menu.orders.find(o => o.label === 'Help me')!.disabled).toBe(false)
})

it('offers service, cancel and takeoff only with eligibility and shows busy service', () => {
  const parked = buildWingmanMenu({
    ...base, grounded: true, service: service({ parked: true, inServiceZone: true }),
    returning: returning({ status: 'parked', label: 'Parked', parked: true }),
  })
  expect(parked.phase).toBe('parked')
  expect(parked.orders.map(o => o.label)).toEqual(['Return, service and rejoin', 'Take off and rejoin'])
  expect(parked.orders.every(o => !o.disabled)).toBe(true)

  const busy = buildWingmanMenu({
    ...base, grounded: true, service: service({
      parked: true, inServiceZone: true, label: 'Repairing',
      job: { kind: 'repair', progress: 0.4, work: 120, required: 300 }, rejoinBlocked: 'servicing',
    }),
    returning: returning({ status: 'parked', label: 'Parked', parked: true }),
  })
  expect(busy.phase).toBe('servicing')
  expect(busy.orders.map(o => o.label)).toEqual(['Cancel service', 'Return, service and rejoin', 'Take off and rejoin'])
  const takeoff = busy.orders.find(o => o.label === 'Take off and rejoin')!
  expect(takeoff.disabled).toBe(true)
  expect(takeoff.reason).toBe('Service in progress')

  const noFuel = buildWingmanMenu({
    ...base, grounded: true, service: service({
      parked: true, inServiceZone: true, rejoinBlocked: 'no-fuel', fuel: 0,
    }),
    returning: returning({ status: 'parked', label: 'Parked', parked: true }),
  })
  const blockedTakeoff = noFuel.orders.find(o => o.label === 'Take off and rejoin')!
  expect(blockedTakeoff.disabled).toBe(true)
  expect(blockedTakeoff.reason).toBe('No fuel')
})

it('locks orders during final approach and hides everything for solo or lost wingmen', () => {
  const final = buildWingmanMenu({
    ...base, returning: returning({ controllerPhase: 'flare', status: 'landing' }),
  })
  expect(final.phase).toBe('return-approach')
  expect(final.orders).toEqual([])
  expect(final.brief).toContain('Landing in progress')

  const solo = buildWingmanMenu({ ...base, present: false })
  expect(solo.phase).toBe('solo')
  expect(solo.orders).toEqual([])
  expect(solo.statusLabel).toBe('Solo flight')

  const lost = buildWingmanMenu({ ...base, destroyed: true, grounded: true })
  expect(lost.phase).toBe('lost')
  expect(lost.orders).toEqual([])
  expect(lost.statusLabel).toBe('No. 2 down')
})

it('shares consistent No. 2 status labels between HUD and tactical map', () => {
  const labels = [
    ['hold-position', 'Holding'], ['circle-airfield', 'Circling airfield'],
    ['defend-airfield', 'Defending airfield'], ['disengage', 'Breaking off'],
  ] as const
  for (const [kind, label] of labels) {
    expect(wingmanStageLabel({ order: { kind }, status: 'engaging' })).toBe(label)
    expect(wingmanHudLabel({
      present: true, destroyed: false, mission: true, order: { kind }, status: 'engaging',
    })).toBe('No. 2 · ' + label)
  }
  expect(wingmanStageLabel({ serviceLabel: 'Repairing', order: { kind: 'hold-position' } })).toBe('Repairing')
  expect(wingmanHudLabel({
    present: true, destroyed: false, signal: 'Holding position', mission: true,
  })).toBe('No. 2 · Holding position')
})
