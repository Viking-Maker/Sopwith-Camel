import type { Aircraft } from '../campaign'
import './aircraft-board.css'

export type AircraftCondition = Aircraft['status']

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

const MODEL_LABELS: Record<Aircraft['model'], string> = {
  camel: 'Sopwith Camel F.1',
}

function conditionFor(status: AircraftCondition) {
  return CONDITIONS.find(condition => condition.status === status)!
}

function sortieCountLabel(sorties: number): string {
  return `${sorties} ${sorties === 1 ? 'sortie' : 'sorties'}`
}

function aircraftCountLabel(count: number): string {
  return `${count} aircraft`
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

  const details = document.createElement('dl')
  details.className = 'aircraft-board__details'

  function detail(field: string, labelText: string, valueText: string): HTMLElement {
    const row = document.createElement('div')
    row.className = 'aircraft-board__row'
    row.dataset.field = `${field}-row`

    const label = document.createElement('dt')
    label.className = 'aircraft-board__label'
    label.textContent = labelText

    const value = document.createElement('dd')
    value.className = 'aircraft-board__value'
    value.dataset.field = field
    value.textContent = valueText

    row.append(label, value)
    details.append(row)
    return value
  }

  detail('model', 'Model', MODEL_LABELS[aircraft.model] ?? aircraft.model)
  detail('sorties', 'Sorties', sortieCountLabel(aircraft.sorties))

  record.append(head, details)
  item.append(record)
  return item
}

let boardSequence = 0

/**
 * Builds a read-only aircraft readiness board from the campaign inventory.
 * Totals, condition text and geometric shapes make each state legible without
 * color. The board never offers service actions, allocation or flight release;
 * the surrounding screen owns navigation.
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
