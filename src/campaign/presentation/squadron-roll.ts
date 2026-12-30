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

/**
 * Read-only structural subset of Campaign.history used to link a fallen or
 * captured pilot to an explicitly recorded replacement. Legacy callers may
 * omit this argument entirely.
 */
export interface SquadronRollHistoryEntry {
  readonly pilotId: string
  readonly date: string
  readonly fate: 'returned' | SquadronRollStatus
  readonly replacementPilotId?: string
}

export interface SquadronRollSuccessionLink {
  readonly outgoingId: string
  readonly incomingId: string
  readonly date: string
}

interface SuccessionCandidate {
  readonly incomingId: string
  readonly date: string
  readonly index: number
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isLaterCandidate(
  candidate: SuccessionCandidate,
  existing: SuccessionCandidate | undefined,
): boolean {
  if (!existing) return true
  if (candidate.date !== existing.date) return candidate.date > existing.date
  return candidate.index > existing.index
}

/**
 * Builds proven replacement links from explicit killed/captured history rows.
 * Self-links, returned outcomes, missing or duplicate pilots, role mismatches,
 * conflicting claims and cycles are omitted rather than guessed.
 */
export function buildSuccessionLinks(
  pilots: readonly SquadronRollPilot[],
  history: readonly SquadronRollHistoryEntry[] = [],
): readonly SquadronRollSuccessionLink[] {
  const pilotById = new Map<string, SquadronRollPilot>()
  const duplicateIds = new Set<string>()
  for (const pilot of pilots) {
    if (!isNonBlank(pilot.id)) continue
    if (pilotById.has(pilot.id)) duplicateIds.add(pilot.id)
    else pilotById.set(pilot.id, pilot)
  }

  const raw = new Map<string, Map<string, SuccessionCandidate>>()
  history.forEach((row, index) => {
    if (!row || (row.fate !== 'killed' && row.fate !== 'captured')) return
    if (!isNonBlank(row.pilotId) || !isNonBlank(row.replacementPilotId)) return
    if (row.pilotId === row.replacementPilotId) return
    if (duplicateIds.has(row.pilotId) || duplicateIds.has(row.replacementPilotId)) return
    const outgoing = pilotById.get(row.pilotId)
    const incoming = pilotById.get(row.replacementPilotId)
    if (!outgoing || !incoming) return
    const fate = row.fate
    if (outgoing.status !== fate) return
    if (outgoing.role !== incoming.role) return
    const candidate: SuccessionCandidate = {
      incomingId: incoming.id,
      date: typeof row.date === 'string' ? row.date : '',
      index,
    }
    const byIncoming = raw.get(outgoing.id) ?? new Map<string, SuccessionCandidate>()
    const existing = byIncoming.get(incoming.id)
    if (!existing || isLaterCandidate(candidate, existing)) byIncoming.set(incoming.id, candidate)
    raw.set(outgoing.id, byIncoming)
  })

  // Conflicting replacement IDs for one outgoing pilot are omitted, not guessed.
  const candidates = new Map<string, SuccessionCandidate>()
  for (const [outgoingId, byIncoming] of raw) {
    if (byIncoming.size !== 1) continue
    candidates.set(outgoingId, [...byIncoming.values()][0]!)
  }

  // A single incoming recruit cannot be the proven replacement for two different pilots.
  const incomingOwners = new Map<string, Set<string>>()
  for (const [outgoingId, candidate] of candidates) {
    const owners = incomingOwners.get(candidate.incomingId) ?? new Set<string>()
    owners.add(outgoingId)
    incomingOwners.set(candidate.incomingId, owners)
  }
  for (const [outgoingId, candidate] of [...candidates]) {
    if ((incomingOwners.get(candidate.incomingId)?.size ?? 0) > 1) candidates.delete(outgoingId)
  }

  const links = new Map<string, SquadronRollSuccessionLink>()
  for (const [outgoingId, candidate] of candidates) {
    links.set(outgoingId, {
      outgoingId,
      incomingId: candidate.incomingId,
      date: candidate.date,
    })
  }

  // Break any impossible succession cycle instead of displaying circular claims.
  let changed = true
  while (changed) {
    changed = false
    for (const start of [...links.keys()]) {
      const path = new Set<string>()
      let current: string | undefined = start
      while (current && links.has(current)) {
        if (path.has(current)) {
          const cycle: string[] = []
          let node = current
          do {
            cycle.push(node)
            node = links.get(node)!.incomingId
          } while (node !== current)
          for (const id of cycle) if (links.delete(id)) changed = true
          break
        }
        path.add(current)
        current = links.get(current)!.incomingId
      }
    }
  }

  return pilots
    .map(pilot => links.get(pilot.id))
    .filter((link): link is SquadronRollSuccessionLink => Boolean(link))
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

interface PilotSuccession {
  readonly replacedBy?: SquadronRollSuccessionLink
  readonly replaced?: SquadronRollSuccessionLink
}

function createRecord(
  pilot: SquadronRollPilot,
  playerId: string,
  baseId: string,
  index: number,
  pilotById: ReadonlyMap<string, SquadronRollPilot>,
  succession?: PilotSuccession,
): HTMLLIElement {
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

  function detail(
    field: string,
    labelText: string,
    valueText: string,
    state?: string,
    extraClass?: string,
  ): HTMLElement {
    const row = document.createElement('div')
    row.className = 'squadron-roll__row'
    if (extraClass) row.classList.add(extraClass)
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

  function successionDetail(field: string, labelText: string, related: SquadronRollPilot): void {
    const row = document.createElement('div')
    row.className = 'squadron-roll__row squadron-roll__row--succession'
    row.dataset.field = `${field}-row`

    const label = document.createElement('dt')
    label.className = 'squadron-roll__label'
    label.textContent = labelText

    const value = document.createElement('dd')
    value.className = 'squadron-roll__value squadron-roll__value--succession'
    value.dataset.field = field

    const name = document.createElement('span')
    name.className = 'squadron-roll__succession-name'
    name.dataset.field = `${field}-name`
    name.textContent = related.name.trim() !== '' ? related.name : 'Unknown pilot'

    const separator = document.createElement('span')
    separator.className = 'squadron-roll__succession-separator'
    separator.textContent = ' · '

    const id = document.createElement('span')
    id.className = 'squadron-roll__succession-id'
    id.dataset.field = `${field}-id`
    id.textContent = related.id

    value.append(name, separator, id)
    row.append(label, value)
    details.append(row)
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

  const replacedBy = succession?.replacedBy
  if (replacedBy) {
    const successor = pilotById.get(replacedBy.incomingId)
    detail(
      'final-recorded',
      'Final recorded',
      formatCampaignDate(replacedBy.date),
      undefined,
      'squadron-roll__row--succession',
    )
    if (successor) successionDetail('replaced-by', 'Replaced by', successor)
  }

  const replaced = succession?.replaced
  if (replaced) {
    const predecessor = pilotById.get(replaced.outgoingId)
    if (predecessor) successionDetail('replaced', 'Replaced', predecessor)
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
export function createSquadronRoll(
  pilots: readonly SquadronRollPilot[],
  playerId: string,
  history: readonly SquadronRollHistoryEntry[] = [],
): HTMLElement {
  rollSequence += 1
  const baseId = `squadron-roll-${rollSequence}`
  const titleId = `${baseId}-title`
  const pilotById = new Map<string, SquadronRollPilot>()
  for (const pilot of pilots) {
    if (!pilotById.has(pilot.id)) pilotById.set(pilot.id, pilot)
  }
  const replacedBy = new Map<string, SquadronRollSuccessionLink>()
  const replaced = new Map<string, SquadronRollSuccessionLink>()
  for (const link of buildSuccessionLinks(pilots, history)) {
    replacedBy.set(link.outgoingId, link)
    replaced.set(link.incomingId, link)
  }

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
      list.append(createRecord(pilot, playerId, baseId, recordIndex, pilotById, {
        replacedBy: replacedBy.get(pilot.id),
        replaced: replaced.get(pilot.id),
      }))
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
