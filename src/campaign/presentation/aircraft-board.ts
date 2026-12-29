import type { Aircraft } from '../campaign'
import './aircraft-board.css'

export type AircraftCondition = Aircraft['status']
type AircraftDamageCondition = NonNullable<Aircraft['damage']>['condition']

export interface AircraftBoardGroup {
  readonly condition: AircraftCondition
  readonly heading: string
  readonly aircraft: readonly Aircraft[]
}

export interface AircraftBoardModel {
  readonly totals: Readonly<Record<AircraftCondition, number>>
  readonly groups: readonly AircraftBoardGroup[]
  readonly zeroReady: boolean
}

const CONDITIONS = [
  { status: 'serviceable', label: 'Serviceable', heading: 'Serviceable aircraft', shape: 'circle' },
  { status: 'damaged', label: 'Damaged', heading: 'Damaged aircraft', shape: 'triangle' },
  { status: 'lost', label: 'Lost', heading: 'Lost aircraft', shape: 'diamond' },
] as const satisfies readonly {
  readonly status: AircraftCondition
  readonly label: string
  readonly heading: string
  readonly shape: string
}[]

const AIRFRAME_COMPONENTS = [
  { key: 'structure', label: 'Structure' },
  { key: 'engine', label: 'Engine' },
  { key: 'leftWing', label: 'Left wing' },
  { key: 'rightWing', label: 'Right wing' },
  { key: 'tail', label: 'Tail' },
] as const satisfies readonly {
  readonly key: keyof AircraftDamageCondition
  readonly label: string
}[]

const SUMMARY_COMPONENTS = [
  ...AIRFRAME_COMPONENTS,
  { key: 'fuel', label: 'Tank' },
  { key: 'guns', label: 'Guns' },
] as const satisfies readonly {
  readonly key: keyof AircraftDamageCondition
  readonly label: string
}[]

const MODEL_LABELS: Record<Aircraft['model'], string> = {
  camel: 'Sopwith Camel F.1',
}

const NOT_RECORDED = 'Not recorded'

function conditionFor(status: AircraftCondition) {
  return CONDITIONS.find(condition => condition.status === status)!
}

function sortieCountLabel(sorties: number): string {
  return `${sorties} ${sorties === 1 ? 'sortie' : 'sorties'}`
}

function aircraftCountLabel(count: number): string {
  return `${count} aircraft`
}

function isFraction(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function quantityText(value: number | undefined): string {
  return isFraction(value) ? `${Math.round(value * 100)}%` : NOT_RECORDED
}

interface ComponentState {
  readonly label: string
  readonly state: 'unknown' | 'intact' | 'damaged' | 'critical' | 'lost'
}

function componentState(value: unknown, detached = false): ComponentState {
  if (detached) return { label: 'Detached', state: 'lost' }
  if (!isFraction(value)) return { label: NOT_RECORDED, state: 'unknown' }
  const percent = `${Math.round(value * 100)}%`
  if (value < 0.35) return { label: `Critical (${percent})`, state: 'critical' }
  if (value < 1) return { label: `Damaged (${percent})`, state: 'damaged' }
  return { label: `Intact (${percent})`, state: 'intact' }
}

function conditionValue(aircraft: Aircraft, key: keyof AircraftDamageCondition): unknown {
  return aircraft.damage?.condition?.[key]
}

function pilotHealthState(value: unknown): ComponentState {
  if (!isFraction(value)) return { label: NOT_RECORDED, state: 'unknown' }
  const percent = `${Math.round(value * 100)}%`
  if (value >= 1) return { label: `Uninjured (${percent})`, state: 'intact' }
  if (value < 0.5) return { label: `Injured (${percent})`, state: 'critical' }
  return { label: `Injured (${percent})`, state: 'damaged' }
}

function damageComponentState(aircraft: Aircraft, key: keyof AircraftDamageCondition): ComponentState {
  const detached = key === 'leftWing'
    ? aircraft.damage?.wingDetached === 'left'
    : key === 'rightWing'
      ? aircraft.damage?.wingDetached === 'right'
      : false
  return componentState(conditionValue(aircraft, key), detached)
}

function damageSummary(aircraft: Aircraft): string {
  if (aircraft.status === 'lost') {
    const damaged = SUMMARY_COMPONENTS
      .map(component => ({ label: component.label, detail: damageComponentState(aircraft, component.key) }))
      .filter(item => item.detail.state !== 'intact' && item.detail.state !== 'unknown')
      .map(item => `${item.label} ${item.detail.label.toLowerCase()}`)
    return damaged.length > 0
      ? `Airframe lost; ${damaged.join(', ')}`
      : 'Airframe lost'
  }
  if (!aircraft.damage) return 'Damage not recorded'
  const damaged = SUMMARY_COMPONENTS
    .map(component => ({ label: component.label, detail: damageComponentState(aircraft, component.key) }))
    .filter(item => item.detail.state !== 'intact')
    .map(item => item.detail.state === 'unknown'
      ? `${item.label} not recorded`
      : `${item.label} ${item.detail.label.toLowerCase()}`)
  if (aircraft.damage.engineFailed) damaged.push('engine failure recorded')
  if (aircraft.damage.leakingFuel) damaged.push('fuel leak recorded')
  if (aircraft.damage.onFire) damaged.push('fire recorded')
  return damaged.length > 0
    ? `Damage: ${damaged.join(', ')}`
    : 'No recorded damage'
}

function damageSummaryState(aircraft: Aircraft): 'unknown' | 'intact' | 'damaged' | 'lost' {
  if (aircraft.status === 'lost') return 'lost'
  if (!aircraft.damage) return 'unknown'
  const states = SUMMARY_COMPONENTS.map(component => damageComponentState(aircraft, component.key).state)
  if (states.some(state => state === 'critical' || state === 'damaged' || state === 'lost')) return 'damaged'
  if (states.some(state => state === 'unknown')) return 'unknown'
  if (aircraft.damage.engineFailed || aircraft.damage.leakingFuel || aircraft.damage.onFire) return 'damaged'
  return 'intact'
}

/**
 * Builds the read-only display model for the aircraft readiness board.
 * Serviceable aircraft come first, then damaged and lost, preserving source
 * order inside each condition. The source array and its records are untouched.
 */
export function buildAircraftBoard(aircraft: readonly Aircraft[]): AircraftBoardModel {
  const groups = CONDITIONS.map(condition => ({
    condition: condition.status,
    heading: condition.heading,
    aircraft: aircraft.filter(item => item.status === condition.status),
  }))
  const count = (status: AircraftCondition) =>
    aircraft.filter(item => item.status === status).length
  return {
    totals: {
      serviceable: count('serviceable'),
      damaged: count('damaged'),
      lost: count('lost'),
    },
    groups,
    zeroReady: count('serviceable') === 0,
  }
}

function createShape(condition: AircraftCondition): HTMLSpanElement {
  const shape = document.createElement('span')
  shape.className = 'aircraft-board__shape'
  shape.dataset.shape = conditionFor(condition).shape
  shape.setAttribute('aria-hidden', 'true')
  return shape
}

function createRecord(
  aircraft: Aircraft,
  baseId: string,
  index: number,
): HTMLLIElement {
  const condition = conditionFor(aircraft.status)
  const item = document.createElement('li')
  item.className = 'aircraft-board__item'

  const record = document.createElement('article')
  record.className = 'aircraft-board__record'
  record.dataset.aircraftId = aircraft.id
  record.dataset.model = aircraft.model
  record.dataset.condition = aircraft.status
  record.dataset.status = aircraft.status

  const serialId = `${baseId}-serial-${index}`
  record.setAttribute('aria-labelledby', serialId)

  const head = document.createElement('header')
  head.className = 'aircraft-board__record-head'

  const identity = document.createElement('div')
  identity.className = 'aircraft-board__identity'

  const serialLabel = document.createElement('p')
  serialLabel.className = 'aircraft-board__serial-label'
  serialLabel.textContent = 'Serial'

  const serial = document.createElement('h4')
  serial.id = serialId
  serial.className = 'aircraft-board__serial'
  serial.dataset.field = 'serial'
  serial.textContent = aircraft.id

  identity.append(serialLabel, serial)

  const badge = document.createElement('span')
  badge.className = 'aircraft-board__condition'
  badge.dataset.field = 'condition'
  badge.dataset.condition = aircraft.status
  badge.append(createShape(aircraft.status))

  const conditionLabel = document.createElement('span')
  conditionLabel.className = 'aircraft-board__condition-label'
  conditionLabel.textContent = condition.label
  badge.append(conditionLabel)

  head.append(identity, badge)

  const summary = document.createElement('div')
  summary.className = 'aircraft-board__summary'
  summary.dataset.field = 'summary'

  function summaryItem(field: string, text: string, state?: string): HTMLSpanElement {
    const span = document.createElement('span')
    span.className = 'aircraft-board__summary-item'
    span.dataset.field = field
    if (state) span.dataset.state = state
    span.textContent = text
    return span
  }

  const fuelText = quantityText(aircraft.fuel)
  const ammunitionText = quantityText(aircraft.stores)
  const tankState = componentState(conditionValue(aircraft, 'fuel'))
  const gunState = componentState(conditionValue(aircraft, 'guns'))
  const pilotState = pilotHealthState(conditionValue(aircraft, 'pilot'))
  summary.append(
    summaryItem('summary-fuel', `Fuel ${fuelText}`, isFraction(aircraft.fuel) ? undefined : 'unknown'),
    summaryItem(
      'summary-ammunition',
      `Ammunition ${ammunitionText}`,
      isFraction(aircraft.stores) ? undefined : 'unknown',
    ),
    summaryItem('summary-damage', damageSummary(aircraft), damageSummaryState(aircraft)),
    summaryItem(
      'summary-pilot',
      `Pilot health ${pilotState.state === 'unknown' ? NOT_RECORDED : pilotState.label}`,
      pilotState.state,
    ),
  )

  const details = document.createElement('dl')
  details.className = 'aircraft-board__details'

  function detail(
    field: string,
    labelText: string,
    valueText: string,
    options: { alias?: string; state?: string } = {},
  ): HTMLElement {
    const row = document.createElement('div')
    row.className = 'aircraft-board__row'
    row.dataset.field = `${field}-row`

    const label = document.createElement('dt')
    label.className = 'aircraft-board__label'
    label.textContent = labelText

    const value = document.createElement('dd')
    value.className = 'aircraft-board__value'
    value.dataset.field = field
    if (options.state) value.dataset.state = options.state
    if (options.alias) {
      const alias = document.createElement('span')
      alias.dataset.field = options.alias
      alias.textContent = valueText
      value.append(alias)
    } else {
      value.textContent = valueText
    }

    row.append(label, value)
    details.append(row)
    return value
  }

  detail('model', 'Model', MODEL_LABELS[aircraft.model] ?? aircraft.model)
  detail('sorties', 'Sorties', sortieCountLabel(aircraft.sorties))
  detail('fuel', 'Fuel quantity', fuelText, {
    state: isFraction(aircraft.fuel) ? undefined : 'unknown',
  })
  detail('stores', 'Ammunition', ammunitionText, {
    alias: 'ammunition',
    state: isFraction(aircraft.stores) ? undefined : 'unknown',
  })
  detail('tank', 'Tank condition', tankState.label, {
    alias: 'tank-condition',
    state: tankState.state,
  })
  detail('guns', 'Gun condition', gunState.label, {
    alias: 'gun-condition',
    state: gunState.state,
  })
  detail('pilot', 'Pilot health', pilotState.label, {
    alias: 'pilot-health',
    state: pilotState.state,
  })
  // Pilot condition is recorded separately from airframe damage and is never
  // folded into the damage summary or used to change the aircraft condition.

  const damage = document.createElement('div')
  damage.className = 'aircraft-board__damage'

  const damageLabel = document.createElement('p')
  damageLabel.className = 'aircraft-board__section-label'
  damageLabel.textContent = 'Airframe damage'

  const damageList = document.createElement('dl')
  damageList.className = 'aircraft-board__damage-list'

  for (const component of AIRFRAME_COMPONENTS) {
    const state = damageComponentState(aircraft, component.key)
    const row = document.createElement('div')
    row.className = 'aircraft-board__damage-item'
    row.dataset.field = `${component.key}-row`

    const label = document.createElement('dt')
    label.className = 'aircraft-board__damage-label'
    label.textContent = component.label

    const value = document.createElement('dd')
    value.className = 'aircraft-board__damage-value'
    value.dataset.field = component.key
    value.dataset.state = state.state
    value.textContent = state.label

    row.append(label, value)
    damageList.append(row)
  }

  damage.append(damageLabel, damageList)
  record.append(head, summary, details, damage)
  item.append(record)
  return item
}

let boardSequence = 0

/**
 * Builds a read-only aircraft readiness board from the campaign inventory.
 * Totals, condition text and geometric shapes make each state legible without
 * color. Fuel and ammunition quantities stay separate from tank and gun
 * condition, and recorded damage shows wing and component states without
 * inventing values for legacy saves. The board never offers service actions,
 * allocation or flight release; the surrounding screen owns navigation.
 */
export function createAircraftBoard(aircraft: readonly Aircraft[]): HTMLElement {
  boardSequence += 1
  const baseId = `aircraft-board-${boardSequence}`
  const titleId = `${baseId}-title`
  const model = buildAircraftBoard(aircraft)

  const board = document.createElement('article')
  board.className = 'aircraft-board'
  board.setAttribute('aria-labelledby', titleId)
  board.dataset.zeroReady = String(model.zeroReady)

  const masthead = document.createElement('header')
  masthead.className = 'aircraft-board__masthead'

  const heading = document.createElement('div')
  heading.className = 'aircraft-board__heading'

  const kicker = document.createElement('p')
  kicker.className = 'aircraft-board__kicker'
  kicker.textContent = 'Royal Air Force \u2014 Squadron equipment'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'aircraft-board__title'
  title.textContent = 'Aircraft readiness'

  heading.append(kicker, title)

  const roundel = document.createElement('span')
  roundel.className = 'aircraft-board__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  masthead.append(heading, roundel)

  const totals = document.createElement('dl')
  totals.className = 'aircraft-board__totals'
  totals.setAttribute('aria-label', 'Aircraft condition totals')

  for (const condition of CONDITIONS) {
    const total = document.createElement('div')
    total.className = 'aircraft-board__total'
    total.dataset.total = condition.status
    total.dataset.condition = condition.status

    const label = document.createElement('dt')
    label.className = 'aircraft-board__total-label'
    label.append(createShape(condition.status))

    const labelText = document.createElement('span')
    labelText.textContent = condition.label
    label.append(labelText)

    const value = document.createElement('dd')
    value.className = 'aircraft-board__total-value'
    value.dataset.totalValue = condition.status
    value.textContent = String(model.totals[condition.status])

    total.append(label, value)
    totals.append(total)
  }

  const note = document.createElement('p')
  note.className = 'aircraft-board__note'
  note.dataset.field = 'readiness-note'
  note.textContent =
    'Recorded condition only. This board does not reserve aircraft or clear them for takeoff.'

  const elements: HTMLElement[] = [masthead, totals]

  if (model.zeroReady) {
    const zero = document.createElement('p')
    zero.className = 'aircraft-board__zero'
    zero.dataset.field = 'zero-ready'
    zero.setAttribute('role', 'status')
    zero.textContent = 'No serviceable aircraft available.'
    elements.push(zero)
  }

  elements.push(note)

  const groups = document.createElement('div')
  groups.className = 'aircraft-board__groups'

  let recordIndex = 0
  for (const group of model.groups) {
    if (group.aircraft.length === 0) continue

    const section = document.createElement('section')
    section.className = 'aircraft-board__group'
    section.dataset.condition = group.condition
    section.dataset.group = group.condition
    const groupTitleId = `${baseId}-${group.condition}-title`
    section.setAttribute('aria-labelledby', groupTitleId)

    const groupHead = document.createElement('header')
    groupHead.className = 'aircraft-board__group-head'

    const groupTitle = document.createElement('h3')
    groupTitle.id = groupTitleId
    groupTitle.className = 'aircraft-board__group-title'
    groupTitle.textContent = group.heading

    const count = document.createElement('span')
    count.className = 'aircraft-board__count'
    count.dataset.field = `${group.condition}-count`
    count.textContent = aircraftCountLabel(group.aircraft.length)

    groupHead.append(groupTitle, count)

    const list = document.createElement('ul')
    list.className = 'aircraft-board__list'

    for (const item of group.aircraft) {
      list.append(createRecord(item, baseId, recordIndex))
      recordIndex += 1
    }

    section.append(groupHead, list)
    groups.append(section)
  }

  elements.push(groups)
  board.append(...elements)
  return board
}
