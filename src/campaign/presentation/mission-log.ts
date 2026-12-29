import type { Campaign, Outcome, Pilot } from '../campaign'
import { formatCampaignDate } from './campaign-date'
import './mission-log.css'

type HistoryEntry = Outcome & { date: string }

const FATE_LABELS: Record<Outcome['fate'], string> = {
  returned: 'Returned',
  killed: 'Killed in action',
  captured: 'Captured',
}

const CONDITION_LABELS: Record<Outcome['condition'], string> = {
  serviceable: 'Serviceable',
  damaged: 'Damaged',
  lost: 'Lost',
}

const UNKNOWN_PILOT = 'Unknown pilot'

function pilotDirectory(pilots: readonly Pilot[]): Map<string, Pilot> {
  const directory = new Map<string, Pilot>()
  for (const pilot of pilots) {
    if (!directory.has(pilot.id)) directory.set(pilot.id, pilot)
  }
  return directory
}

function pilotNameFor(directory: ReadonlyMap<string, Pilot>, pilotId: string): string {
  const pilot = directory.get(pilotId)
  return pilot && pilot.name.trim() !== '' ? pilot.name : UNKNOWN_PILOT
}

function pilotIdFor(pilotId: string): string {
  return pilotId.trim() === '' ? 'Unknown ID' : pilotId
}

/**
 * Newest first by recorded date. Same-day records keep a deterministic order:
 * the later-recorded row appears first. The source history is never mutated.
 */
function orderedHistory(history: readonly HistoryEntry[]): readonly HistoryEntry[] {
  return history
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      if (a.entry.date !== b.entry.date) return a.entry.date < b.entry.date ? 1 : -1
      return b.index - a.index
    })
    .map(({ entry }) => entry)
}

function createBadge(
  field: 'fate' | 'condition',
  attr: 'fate' | 'condition',
  value: string,
  label: string,
): HTMLSpanElement {
  const badge = document.createElement('span')
  badge.className = 'mission-log__badge'
  badge.dataset.field = field
  badge.dataset[attr] = value
  badge.textContent = label
  return badge
}

function createEntry(
  row: HistoryEntry,
  index: number,
  directory: ReadonlyMap<string, Pilot>,
  baseId: string,
): HTMLLIElement {
  const item = document.createElement('li')
  item.className = 'mission-log__item'

  const entry = document.createElement('article')
  entry.className = 'mission-log__entry'
  entry.dataset.outcomeId = row.id
  entry.dataset.pilotId = row.pilotId
  entry.dataset.fate = row.fate
  entry.dataset.condition = row.condition
  entry.dataset.date = row.date
  const dateId = `${baseId}-date-${index}`
  entry.setAttribute('aria-labelledby', dateId)

  const head = document.createElement('header')
  head.className = 'mission-log__entry-head'

  const date = document.createElement('h3')
  date.className = 'mission-log__date'
  date.id = dateId

  const time = document.createElement('time')
  time.dataset.field = 'date'
  time.textContent = formatCampaignDate(row.date)
  date.append(time)

  const victories = document.createElement('p')
  victories.className = 'mission-log__victories'

  const victoriesLabel = document.createElement('span')
  victoriesLabel.className = 'mission-log__victories-label'
  victoriesLabel.textContent = 'Confirmed victories'

  const victoriesValue = document.createElement('strong')
  victoriesValue.className = 'mission-log__victories-value'
  victoriesValue.dataset.field = 'victories'
  victoriesValue.textContent = String(row.victories)

  victories.append(victoriesLabel, victoriesValue)
  head.append(date, victories)

  const details = document.createElement('dl')
  details.className = 'mission-log__details'

  const pilotField = document.createElement('div')
  pilotField.className = 'mission-log__field mission-log__field--pilot'
  const pilotLabel = document.createElement('dt')
  pilotLabel.className = 'mission-log__label'
  pilotLabel.textContent = 'Pilot'
  const pilotValue = document.createElement('dd')
  pilotValue.className = 'mission-log__value mission-log__value--pilot'
  const pilotName = document.createElement('span')
  pilotName.className = 'mission-log__pilot-name'
  pilotName.dataset.field = 'pilot-name'
  pilotName.textContent = pilotNameFor(directory, row.pilotId)
  const pilotId = document.createElement('span')
  pilotId.className = 'mission-log__pilot-id'
  pilotId.dataset.field = 'pilot-id'
  pilotId.textContent = pilotIdFor(row.pilotId)
  pilotValue.append(pilotName, pilotId)
  pilotField.append(pilotLabel, pilotValue)

  const aircraftField = document.createElement('div')
  aircraftField.className = 'mission-log__field'
  const aircraftLabel = document.createElement('dt')
  aircraftLabel.className = 'mission-log__label'
  aircraftLabel.textContent = 'Aircraft'
  const aircraftValue = document.createElement('dd')
  aircraftValue.className = 'mission-log__value'
  aircraftValue.dataset.field = 'aircraft-serial'
  aircraftValue.textContent = row.aircraftId
  aircraftField.append(aircraftLabel, aircraftValue)

  const fateField = document.createElement('div')
  fateField.className = 'mission-log__field'
  const fateLabel = document.createElement('dt')
  fateLabel.className = 'mission-log__label'
  fateLabel.textContent = 'Pilot fate'
  const fateValue = document.createElement('dd')
  fateValue.className = 'mission-log__value mission-log__value--badge'
  fateValue.append(
    createBadge('fate', 'fate', row.fate, FATE_LABELS[row.fate] ?? row.fate),
  )
  fateField.append(fateLabel, fateValue)

  const conditionField = document.createElement('div')
  conditionField.className = 'mission-log__field'
  const conditionLabel = document.createElement('dt')
  conditionLabel.className = 'mission-log__label'
  conditionLabel.textContent = 'Aircraft condition'
  const conditionValue = document.createElement('dd')
  conditionValue.className = 'mission-log__value mission-log__value--badge'
  conditionValue.append(
    createBadge('condition', 'condition', row.condition, CONDITION_LABELS[row.condition] ?? row.condition),
  )
  conditionField.append(conditionLabel, conditionValue)

  details.append(pilotField, aircraftField, fateField, conditionField)
  entry.append(head, details)
  item.append(entry)
  return item
}

let logSequence = 0

/**
 * Builds the read-only Headquarters mission log from the committed campaign
 * snapshot. Records are shown newest first, resolving former pilots by ID.
 * Only recorded fields are displayed: nothing is inferred, fabricated, archived
 * or written back to the campaign. The host owns paging and navigation.
 */
export function createMissionLog(campaign: Campaign): HTMLElement {
  logSequence += 1
  const baseId = `mission-log-${logSequence}`
  const titleId = `${baseId}-title`

  const entries = orderedHistory(campaign.history)
  const directory = pilotDirectory(campaign.pilots)

  const log = document.createElement('article')
  log.className = 'mission-log'
  log.dataset.entryCount = String(entries.length)
  log.dataset.empty = String(entries.length === 0)
  log.setAttribute('aria-labelledby', titleId)

  const masthead = document.createElement('header')
  masthead.className = 'mission-log__masthead'

  const heading = document.createElement('div')
  heading.className = 'mission-log__heading'

  const kicker = document.createElement('p')
  kicker.className = 'mission-log__kicker'
  kicker.textContent = 'Royal Air Force · Squadron records'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'mission-log__title'
  title.textContent = 'Mission log'

  heading.append(kicker, title)

  const roundel = document.createElement('span')
  roundel.className = 'mission-log__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  masthead.append(heading, roundel)
  log.append(masthead)

  if (entries.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'mission-log__empty'
    empty.dataset.field = 'empty'
    empty.setAttribute('role', 'status')

    const emptyTitle = document.createElement('p')
    emptyTitle.className = 'mission-log__empty-title'
    emptyTitle.textContent = 'No sorties recorded.'

    const emptyText = document.createElement('p')
    emptyText.className = 'mission-log__empty-text'
    emptyText.textContent = 'Recorded sorties will appear here, newest first.'

    empty.append(emptyTitle, emptyText)
    log.append(empty)
    return log
  }

  const note = document.createElement('p')
  note.className = 'mission-log__note'
  note.dataset.field = 'scope-note'
  note.textContent = 'Recorded sorties, newest first.'

  const list = document.createElement('ol')
  list.className = 'mission-log__entries'
  list.setAttribute('aria-label', 'Recorded sorties, newest first')

  entries.forEach((row, index) => {
    list.append(createEntry(row, index, directory, baseId))
  })

  log.append(note, list)
  return log
}
