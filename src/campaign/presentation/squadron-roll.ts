import { formatCampaignDate } from './campaign-date'
import './squadron-roll.css'

export type SquadronRollRole = 'player' | 'wingman'
export type SquadronRollStatus = 'active' | 'killed' | 'captured'

/**
 * Local read-only structural input matching the Pilot fields owned by the
 * campaign. Campaign/storage modules stay independent until integration.
 * `health` and `posted` are optional so legacy callers can omit them.
 */
export interface SquadronRollPilot {
  readonly id: string
  readonly name: string
  readonly role: SquadronRollRole
  readonly rank: string
  readonly origin: string
  readonly status: SquadronRollStatus
  readonly victories: number
  readonly sorties: number
  readonly medals: readonly string[]
  readonly health?: number
  readonly posted?: string
}

const ROLE_LABELS: Record<SquadronRollRole, string> = {
  player: 'Player',
  wingman: 'Wingman',
}

const STATUS_LABELS: Record<SquadronRollStatus, string> = {
  active: 'Active',
  killed: 'Killed in action',
  captured: 'Captured',
}

const GROUPS = [
  { key: 'serving', title: 'Serving pilots' },
  { key: 'killed', title: 'Killed in action' },
  { key: 'captured', title: 'Captured' },
] as const

type GroupKey = (typeof GROUPS)[number]['key']

function pilotCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'pilot' : 'pilots'}`
}

type HealthState = 'unknown' | 'uninjured' | 'injured' | 'critical'

interface HealthDisplay {
  readonly label: string
  readonly state: HealthState
}

const NOT_RECORDED = 'Not recorded'

function isFraction(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function healthDisplay(health: number | undefined): HealthDisplay {
  if (!isFraction(health)) return { label: NOT_RECORDED, state: 'unknown' }
  const percent = `${Math.round(health * 100)}%`
  if (health >= 1) return { label: `Uninjured (${percent})`, state: 'uninjured' }
  return {
    label: `Injured (${percent})`,
    state: health < 0.5 ? 'critical' : 'injured',
  }
}

let rollSequence = 0

function createRecord(pilot: SquadronRollPilot, playerId: string, baseId: string, index: number): HTMLLIElement {
  const current = pilot.id === playerId
  const item = document.createElement('li')
  item.className = 'squadron-roll__item'

  const record = document.createElement('article')
  record.className = 'squadron-roll__record'
  record.dataset.pilotId = pilot.id
  record.dataset.role = pilot.role
  record.dataset.status = pilot.status
  if (current) record.dataset.current = 'true'

  const nameId = `${baseId}-name-${index}`
  record.setAttribute('aria-labelledby', nameId)

  const head = document.createElement('header')
  head.className = 'squadron-roll__record-head'

  const identity = document.createElement('div')
  identity.className = 'squadron-roll__identity'

  const rank = document.createElement('p')
  rank.className = 'squadron-roll__rank'
  rank.textContent = pilot.rank

  const name = document.createElement('h4')
  name.className = 'squadron-roll__name'
  name.id = nameId
  name.textContent = pilot.name

  identity.append(rank, name)

  const badges = document.createElement('div')
  badges.className = 'squadron-roll__badges'

  if (current) {
    const currentBadge = document.createElement('span')
    currentBadge.className = 'squadron-roll__badge squadron-roll__badge--current'
    currentBadge.dataset.field = 'current'
    currentBadge.textContent = 'Current pilot'
    badges.append(currentBadge)
  }

  const statusBadge = document.createElement('span')
  statusBadge.className = 'squadron-roll__badge squadron-roll__badge--status'
  statusBadge.dataset.field = 'status'
  statusBadge.textContent = STATUS_LABELS[pilot.status] ?? pilot.status
  badges.append(statusBadge)

  head.append(identity, badges)

  const details = document.createElement('dl')
  details.className = 'squadron-roll__details'

  function detail(field: string, labelText: string, valueText: string, state?: string): HTMLElement {
    const row = document.createElement('div')
    row.className = 'squadron-roll__row'
    row.dataset.field = `${field}-row`

    const label = document.createElement('dt')
    label.className = 'squadron-roll__label'
    label.textContent = labelText

    const value = document.createElement('dd')
    value.className = 'squadron-roll__value'
    value.dataset.field = field
    if (state) value.dataset.state = state
    value.textContent = valueText

    row.append(label, value)
    details.append(row)
    return value
  }

  detail('origin', 'Origin', pilot.origin)
  detail('role', 'Role', ROLE_LABELS[pilot.role] ?? pilot.role)
  detail('posted', 'Posted', formatCampaignDate(pilot.posted ?? ''))
  detail('sorties', 'Sorties', String(pilot.sorties))
  detail('victories', 'Victories', String(pilot.victories))
  if (pilot.status === 'active') {
    // Saved health is only meaningful for serving pilots. Missing or invalid
    // values stay unknown, and zero is reported as injury rather than death.
    const health = healthDisplay(pilot.health)
    detail('health', 'Health', health.label, health.state)
  }

  const medalsRow = document.createElement('div')
  medalsRow.className = 'squadron-roll__row squadron-roll__row--medals'
  medalsRow.dataset.field = 'medals-row'

  const medalsLabel = document.createElement('dt')
  medalsLabel.className = 'squadron-roll__label'
  medalsLabel.textContent = 'Medals'

  const medalsValue = document.createElement('dd')
  medalsValue.className = 'squadron-roll__value squadron-roll__medals-value'
  medalsValue.dataset.field = 'medals'

  if (pilot.medals.length === 0) {
    const none = document.createElement('span')
    none.className = 'squadron-roll__no-medals'
    none.textContent = 'No medals recorded'
    medalsValue.append(none)
  } else {
    const medals = document.createElement('ul')
    medals.className = 'squadron-roll__medals'
    for (const medal of pilot.medals) {
      const entry = document.createElement('li')
      entry.textContent = medal
      medals.append(entry)
    }
    medalsValue.append(medals)
  }

  medalsRow.append(medalsLabel, medalsValue)
  details.append(medalsRow)

  record.append(head, details)
  item.append(record)
  return item
}

/**
 * Builds a read-only squadron roll. The active player appears first, followed
 * by active wingmen, with killed and captured members in their own sections.
 * Input order is preserved inside each group and the source array is never
 * mutated. The surrounding screen owns all navigation and actions.
 */
export function createSquadronRoll(pilots: readonly SquadronRollPilot[], playerId: string): HTMLElement {
  rollSequence += 1
  const baseId = `squadron-roll-${rollSequence}`
  const titleId = `${baseId}-title`

  const roll = document.createElement('section')
  roll.className = 'squadron-roll'
  roll.setAttribute('aria-labelledby', titleId)

  const masthead = document.createElement('header')
  masthead.className = 'squadron-roll__masthead'

  const heading = document.createElement('div')
  heading.className = 'squadron-roll__heading'

  const kicker = document.createElement('p')
  kicker.className = 'squadron-roll__kicker'
  kicker.textContent = 'Royal Air Force · Personnel records'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'squadron-roll__title'
  title.textContent = 'Squadron roll'

  heading.append(kicker, title)

  const roundel = document.createElement('span')
  roundel.className = 'squadron-roll__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  masthead.append(heading, roundel)

  const active = pilots.filter(pilot => pilot.status === 'active')
  const groups: Record<GroupKey, SquadronRollPilot[]> = {
    serving: [
      ...active.filter(pilot => pilot.id === playerId),
      ...active.filter(pilot => pilot.id !== playerId && pilot.role === 'wingman'),
      ...active.filter(pilot => pilot.id !== playerId && pilot.role !== 'wingman'),
    ],
    killed: pilots.filter(pilot => pilot.status === 'killed'),
    captured: pilots.filter(pilot => pilot.status === 'captured'),
  }

  const content = document.createElement('div')
  content.className = 'squadron-roll__groups'

  let recordIndex = 0
  for (const group of GROUPS) {
    const members = groups[group.key]
    if (members.length === 0) continue

    const section = document.createElement('section')
    section.className = 'squadron-roll__group'
    section.dataset.group = group.key
    const groupTitleId = `${baseId}-${group.key}-title`
    section.setAttribute('aria-labelledby', groupTitleId)

    const groupHead = document.createElement('header')
    groupHead.className = 'squadron-roll__group-head'

    const groupTitle = document.createElement('h3')
    groupTitle.id = groupTitleId
    groupTitle.className = 'squadron-roll__group-title'
    groupTitle.textContent = group.title

    const count = document.createElement('span')
    count.className = 'squadron-roll__count'
    count.dataset.field = `${group.key}-count`
    count.textContent = pilotCountLabel(members.length)

    groupHead.append(groupTitle, count)

    const list = document.createElement('ul')
    list.className = 'squadron-roll__list'

    for (const pilot of members) {
      list.append(createRecord(pilot, playerId, baseId, recordIndex))
      recordIndex += 1
    }

    section.append(groupHead, list)
    content.append(section)
  }

  if (recordIndex === 0) {
    const empty = document.createElement('p')
    empty.className = 'squadron-roll__empty'
    empty.textContent = 'No pilots on the squadron roll.'
    content.append(empty)
  }

  roll.append(masthead, content)
  return roll
}
