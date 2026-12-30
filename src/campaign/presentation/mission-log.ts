import type { Campaign, Outcome, Pilot } from '../campaign'
import { orders, type Mission, type Objective } from '../orders'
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

const OBJECTIVE_LABELS: Record<Objective, string> = {
  completed: 'Completed',
  failed: 'Failed',
  withdrawn: 'Withdrawn',
}

const UNKNOWN_PILOT = 'Unknown pilot'

function isMission(value: unknown): value is Mission {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(orders, value)
}

function isObjective(value: unknown): value is Objective {
  return value === 'completed' || value === 'failed' || value === 'withdrawn'
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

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

function collectRecorded<T>(
  values: readonly unknown[],
  isValid: (value: unknown) => value is T,
): { readonly value?: T; readonly contradictory: boolean } {
  const recorded = new Set<T>()
  for (const value of values) {
    if (isValid(value)) recorded.add(value)
  }
  if (recorded.size === 1) return { value: [...recorded][0]!, contradictory: false }
  return { contradictory: recorded.size > 1 }
}

interface IndexedEntry {
  readonly entry: HistoryEntry
  readonly index: number
}

function compareRecorded(a: IndexedEntry, b: IndexedEntry): number {
  if (a.entry.date !== b.entry.date) return a.entry.date < b.entry.date ? -1 : 1
  return a.index - b.index
}

interface MissionUnit {
  readonly kind: 'mission'
  readonly missionId: string
  readonly rows: readonly IndexedEntry[]
  readonly latest: IndexedEntry
}

interface LegacyUnit {
  readonly kind: 'legacy'
  readonly rows: readonly IndexedEntry[]
  readonly latest: IndexedEntry
}

type LogUnit = MissionUnit | LegacyUnit

/**
 * Groups mission rows strictly by missionId. Legacy rows without a usable
 * missionId stay standalone. Units are newest first by their last recorded
 * occurrence; crew rows inside a mission keep their recorded order.
 */
function buildUnits(history: readonly HistoryEntry[]): readonly LogUnit[] {
  const indexed = history.map((entry, index) => ({ entry, index }))
  const missionGroups = new Map<string, IndexedEntry[]>()
  const legacy: LegacyUnit[] = []

  for (const row of indexed) {
    const missionId = isNonBlank(row.entry.missionId) ? row.entry.missionId : undefined
    if (missionId === undefined) {
      legacy.push({ kind: 'legacy', rows: [row], latest: row })
      continue
    }
    const group = missionGroups.get(missionId) ?? []
    group.push(row)
    missionGroups.set(missionId, group)
  }

  const missionUnits: MissionUnit[] = []
  for (const [missionId, rows] of missionGroups) {
    const orderedRows = rows.slice().sort((a, b) => a.index - b.index)
    let latest = orderedRows[0]!
    for (const row of orderedRows.slice(1)) {
      if (compareRecorded(latest, row) < 0) latest = row
    }
    missionUnits.push({ kind: 'mission', missionId, rows: orderedRows, latest })
  }

  const units: LogUnit[] = [...missionUnits, ...legacy]
  units.sort((a, b) => {
    if (a.latest.entry.date !== b.latest.entry.date) {
      return a.latest.entry.date < b.latest.entry.date ? 1 : -1
    }
    return b.latest.index - a.latest.index
  })
  return units
}

interface MissionMeta {
  readonly missionId: string
  readonly mission?: Mission
  readonly objective?: Objective
  readonly title: string
  readonly dateText: string
  readonly outcomeLabel: string
  readonly recordState: 'recorded' | 'incomplete' | 'contradictory'
  readonly crewCount: number
}

function missionMeta(unit: MissionUnit): MissionMeta {
  const missionRecord = collectRecorded(unit.rows.map(row => row.entry.mission), isMission)
  const objectiveRecord = collectRecorded(unit.rows.map(row => row.entry.objective), isObjective)
  const dateRecord = collectRecorded(unit.rows.map(row => row.entry.date), isNonBlank)
  const mission = missionRecord.value
  const objective = objectiveRecord.value
  const contradictory = missionRecord.contradictory || objectiveRecord.contradictory || dateRecord.contradictory
  const recordState = contradictory
    ? 'contradictory'
    : mission && objective && dateRecord.value
      ? 'recorded'
      : 'incomplete'
  const dateText = dateRecord.value
    ? formatCampaignDate(dateRecord.value)
    : dateRecord.contradictory
      ? 'Multiple dates recorded'
      : formatCampaignDate('')
  return {
    missionId: unit.missionId,
    mission,
    objective,
    title: mission ? orders[mission].title : 'Operation',
    dateText,
    outcomeLabel: objective
      ? OBJECTIVE_LABELS[objective]
      : objectiveRecord.contradictory
        ? 'Outcome unclear'
        : 'Outcome not recorded',
    recordState,
    crewCount: unit.rows.length,
  }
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

function createMissionHeader(meta: MissionMeta, baseId: string, index: number): HTMLElement {
  const header = document.createElement('header')
  header.className = 'mission-log__mission'
  header.dataset.missionId = meta.missionId
  header.dataset.mission = meta.mission ?? 'unknown'
  header.dataset.objective = meta.objective ?? 'unknown'
  header.dataset.recordState = meta.recordState

  const heading = document.createElement('div')
  heading.className = 'mission-log__mission-heading'

  const kicker = document.createElement('p')
  kicker.className = 'mission-log__mission-kicker'
  kicker.textContent = `Operation · ${meta.crewCount} ${meta.crewCount === 1 ? 'crew record' : 'crew records'}`

  const title = document.createElement('h3')
  title.id = `${baseId}-mission-${index}`
  title.className = 'mission-log__mission-title'
  title.dataset.field = 'mission-title'
  title.textContent = meta.title

  heading.append(kicker, title)

  const metaRow = document.createElement('div')
  metaRow.className = 'mission-log__mission-meta'

  const dateBlock = document.createElement('div')
  dateBlock.className = 'mission-log__mission-meta-item'
  const dateLabel = document.createElement('span')
  dateLabel.className = 'mission-log__mission-label'
  dateLabel.textContent = 'Recorded'
  const date = document.createElement('time')
  date.className = 'mission-log__date mission-log__mission-date'
  date.dataset.field = 'date'
  date.textContent = meta.dateText
  dateBlock.append(dateLabel, date)

  const outcomeBlock = document.createElement('div')
  outcomeBlock.className = 'mission-log__mission-meta-item mission-log__mission-meta-item--outcome'
  const outcomeLabel = document.createElement('span')
  outcomeLabel.className = 'mission-log__mission-label'
  outcomeLabel.textContent = 'Outcome'
  const outcome = document.createElement('strong')
  outcome.className = 'mission-log__mission-outcome'
  outcome.dataset.field = 'mission-outcome'
  outcome.dataset.objective = meta.objective ?? 'unknown'
  outcome.dataset.state = meta.objective ?? (meta.recordState === 'contradictory' ? 'contradictory' : 'unknown')
  outcome.textContent = meta.outcomeLabel
  outcomeBlock.append(outcomeLabel, outcome)

  metaRow.append(dateBlock, outcomeBlock)
  header.append(heading, metaRow)
  return header
}

interface EntryOptions {
  readonly meta?: MissionMeta
  readonly crewPosition?: number
  readonly includeMissionHeader?: boolean
}

function createEntry(
  row: HistoryEntry,
  index: number,
  directory: ReadonlyMap<string, Pilot>,
  baseId: string,
  options: EntryOptions = {},
): HTMLLIElement {
  const meta = options.meta
  const item = document.createElement('li')
  item.className = 'mission-log__item'
  if (meta) {
    item.classList.add('mission-log__item--mission')
    item.classList.add(
      options.includeMissionHeader
        ? 'mission-log__item--mission-first'
        : 'mission-log__item--mission-continuation',
    )
    item.dataset.missionId = meta.missionId
  }

  const entry = document.createElement('article')
  entry.className = 'mission-log__entry'
  entry.dataset.outcomeId = row.id
  entry.dataset.pilotId = row.pilotId
  entry.dataset.fate = row.fate
  entry.dataset.condition = row.condition
  entry.dataset.date = row.date
  if (meta) {
    entry.dataset.missionId = meta.missionId
    entry.dataset.missionPosition = String(options.crewPosition ?? 1)
    entry.dataset.missionCrew = String(meta.crewCount)
  }
  const dateId = `${baseId}-date-${index}`
  const crewId = `${baseId}-crew-${index}`
  entry.setAttribute('aria-labelledby', meta ? crewId : dateId)

  if (meta && options.includeMissionHeader) {
    entry.append(createMissionHeader(meta, baseId, index))
  }

  const head = document.createElement('header')
  head.className = 'mission-log__entry-head'

  if (meta) {
    const crew = document.createElement('p')
    crew.className = 'mission-log__crew-mark'
    crew.id = crewId
    crew.dataset.field = 'crew-position'
    crew.textContent = `Crew ${options.crewPosition ?? 1} of ${meta.crewCount}`
    head.append(crew)
  } else {
    const date = document.createElement('h3')
    date.className = 'mission-log__date'
    date.id = dateId

    const time = document.createElement('time')
    time.dataset.field = 'date'
    time.textContent = formatCampaignDate(row.date)
    date.append(time)
    head.append(date)
  }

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
  head.append(victories)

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
 * Mission rows are grouped strictly by missionId with one group header on the
 * first crew record; ungrouped legacy rows remain standalone. The input history
 * is never mutated and every list item remains one direct child per crew row.
 * The host owns paging and navigation.
 */
export function createMissionLog(campaign: Campaign): HTMLElement {
  logSequence += 1
  const baseId = `mission-log-${logSequence}`
  const titleId = `${baseId}-title`

  const units = buildUnits(campaign.history)
  const entryCount = campaign.history.length
  const directory = pilotDirectory(campaign.pilots)

  const log = document.createElement('article')
  log.className = 'mission-log'
  log.dataset.entryCount = String(entryCount)
  log.dataset.empty = String(entryCount === 0)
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

  if (entryCount === 0) {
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

  let entryIndex = 0
  for (const unit of units) {
    if (unit.kind === 'legacy') {
      list.append(createEntry(unit.rows[0]!.entry, entryIndex, directory, baseId))
      entryIndex += 1
      continue
    }
    const meta = missionMeta(unit)
    unit.rows.forEach((row, position) => {
      list.append(createEntry(row.entry, entryIndex, directory, baseId, {
        meta,
        crewPosition: position + 1,
        includeMissionHeader: position === 0,
      }))
      entryIndex += 1
    })
  }

  log.append(note, list)
  return log
}
