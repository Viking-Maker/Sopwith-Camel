import './squadron-news.css'

export type SquadronNewsFate = 'returned' | 'killed' | 'captured'
export type SquadronNewsCondition = 'serviceable' | 'damaged' | 'lost'
export type SquadronNewsMission = 'patrol' | 'intercept' | 'defence' | 'recon' | 'escort'
export type SquadronNewsObjective = 'completed' | 'failed' | 'withdrawn'

export interface SquadronNewsPilot {
  readonly id: string
  readonly name: string
}

/**
 * Local read-only structural copy of a Campaign.history row. No campaign or
 * storage modules are imported so this builds independently of Astra16.
 * Mission fields are optional so v1 history rows keep their legacy fallback.
 */
export interface SquadronNewsHistoryRow {
  readonly id: string
  readonly date: string
  readonly pilotId: string
  readonly aircraftId: string
  readonly fate: SquadronNewsFate
  readonly condition: SquadronNewsCondition
  readonly victories: number
  readonly missionId?: string
  readonly mission?: SquadronNewsMission
  readonly objective?: SquadronNewsObjective
}

export interface SquadronNewsInput {
  /** Selected ISO day, matched exactly against history row dates. */
  readonly day: string
  /** Supplied display date, for example "3 April 1918"; never derived here. */
  readonly displayDate: string
  readonly squadronName: string
  readonly pilots: readonly SquadronNewsPilot[]
  readonly history: readonly SquadronNewsHistoryRow[]
}

export interface SquadronNewsEntry {
  readonly id: string
  readonly pilotId: string
  readonly pilotName: string
  readonly aircraftId: string
  readonly fate: SquadronNewsFate
  readonly condition: SquadronNewsCondition
  readonly victories: number
}

export type SquadronNewsItemKind = 'losses' | 'victories' | 'returns' | 'quiet'

export interface SquadronNewsItem {
  readonly kind: SquadronNewsItemKind
  readonly heading: string
  readonly entries: readonly SquadronNewsEntry[]
}

export type SquadronNewsRecordState = 'recorded' | 'incomplete' | 'contradictory'

/**
 * One grouped Astra18 operation, keyed by missionId after date filtering and
 * row-ID deduplication. Missing or conflicting mission data stays neutral.
 */
export interface SquadronNewsOperation {
  readonly missionId: string
  readonly mission?: SquadronNewsMission
  readonly objective?: SquadronNewsObjective
  readonly title: string
  readonly outcomeLabel: string
  readonly recordState: SquadronNewsRecordState
  readonly account: string
  readonly crew: readonly SquadronNewsEntry[]
  readonly aircraftLost: number
  readonly killed: number
  readonly captured: number
  readonly returned: number
  readonly victories: number
}

export interface SquadronNewsTotals {
  readonly pilotsLostOrCaptured: number
  readonly killed: number
  readonly captured: number
  readonly aircraftLost: number
  readonly victories: number
  readonly returned: number
}

export interface SquadronNewsIssue {
  readonly day: string
  readonly displayDate: string
  readonly squadronName: string
  readonly headline: string
  readonly quiet: boolean
  readonly totals: SquadronNewsTotals
  readonly items: readonly SquadronNewsItem[]
  /** Present only when dated history rows carry a usable missionId. */
  readonly operations?: readonly SquadronNewsOperation[]
}

export const UNKNOWN_PILOT = 'Unknown pilot'

const MISSION_TITLES: Record<SquadronNewsMission, string> = {
  patrol: 'Combat Patrol',
  intercept: 'Interception',
  defence: 'Airfield Defence',
  recon: 'Reconnaissance',
  escort: 'Escort',
}

const MISSION_ARTICLES: Record<SquadronNewsMission, string> = {
  patrol: 'a',
  intercept: 'an',
  defence: 'an',
  recon: 'a',
  escort: 'an',
}

const OBJECTIVE_SENTENCES: Record<SquadronNewsObjective, string> = {
  completed: 'The objective was completed.',
  failed: 'The objective failed.',
  withdrawn: 'The objective was withdrawn.',
}

const OBJECTIVE_LABELS: Record<SquadronNewsObjective, string> = {
  completed: 'Completed',
  failed: 'Failed',
  withdrawn: 'Withdrawn',
}

const NUMBER_WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
] as const

function isMission(value: unknown): value is SquadronNewsMission {
  return value === 'patrol' || value === 'intercept' || value === 'defence' || value === 'recon' || value === 'escort'
}

function isObjective(value: unknown): value is SquadronNewsObjective {
  return value === 'completed' || value === 'failed' || value === 'withdrawn'
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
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

function capitalizeFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function countWord(value: number): string {
  return NUMBER_WORDS[value] ?? String(value)
}

function joinNames(names: readonly string[]): string {
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`
}

function aircraftLossSentence(aircraftLost: number): string {
  if (aircraftLost === 0) return 'No aircraft were lost.'
  return `${capitalizeFirst(countWord(aircraftLost))} ${aircraftLost === 1 ? 'aircraft was' : 'aircraft were'} lost.`
}

function casualtySentence(killed: number, captured: number): string {
  if (killed === 0 && captured === 0) return 'No pilots were killed or captured.'
  if (killed > 0 && captured === 0) {
    return `${capitalizeFirst(countWord(killed))} ${killed === 1 ? 'pilot was' : 'pilots were'} killed; no pilots were captured.`
  }
  if (killed === 0 && captured > 0) {
    return `No pilots were killed; ${countWord(captured)} ${captured === 1 ? 'pilot was' : 'pilots were'} captured.`
  }
  return `${capitalizeFirst(countWord(killed))} ${killed === 1 ? 'pilot was' : 'pilots were'} killed and ${countWord(captured)} ${captured === 1 ? 'pilot was' : 'pilots were'} captured.`
}

const FATE_WORDS: Record<SquadronNewsFate, string> = {
  returned: 'returned',
  killed: 'killed',
  captured: 'captured',
}

const CONDITION_WORDS: Record<SquadronNewsCondition, string> = {
  serviceable: 'serviceable',
  damaged: 'damaged',
  lost: 'lost',
}

const TOTAL_ROWS = [
  { key: 'pilotsLostOrCaptured', label: 'Pilots lost or captured' },
  { key: 'aircraftLost', label: 'Aircraft lost' },
  { key: 'victories', label: 'Confirmed victories' },
  { key: 'returned', label: 'Returns' },
] as const

function pilotNameFor(directory: ReadonlyMap<string, string>, pilotId: string): string {
  const name = directory.get(pilotId)
  return name !== undefined && name.trim() !== '' ? name : UNKNOWN_PILOT
}

interface MissionGroupRow {
  readonly entry: SquadronNewsEntry
  readonly mission: unknown
  readonly objective: unknown
}

function buildOperations(
  groups: ReadonlyMap<string, readonly MissionGroupRow[]>,
): SquadronNewsOperation[] {
  const operations: SquadronNewsOperation[] = []
  for (const [missionId, rows] of groups) {
    const crew = rows.map(row => row.entry)
    const missionRecord = collectRecorded(rows.map(row => row.mission), isMission)
    const objectiveRecord = collectRecorded(rows.map(row => row.objective), isObjective)
    const mission = missionRecord.value
    const objective = objectiveRecord.value
    const title = mission ? MISSION_TITLES[mission] : 'Operation'
    const outcomeLabel = objective
      ? OBJECTIVE_LABELS[objective]
      : objectiveRecord.contradictory ? 'Outcome unclear' : 'Outcome not recorded'
    const recordState: SquadronNewsRecordState = mission && objective
      ? 'recorded'
      : missionRecord.contradictory || objectiveRecord.contradictory
        ? 'contradictory'
        : 'incomplete'

    let killed = 0
    let captured = 0
    let aircraftLost = 0
    let returned = 0
    let victories = 0
    for (const entry of crew) {
      if (entry.fate === 'killed') killed += 1
      else if (entry.fate === 'captured') captured += 1
      else if (entry.fate === 'returned') returned += 1
      if (entry.condition === 'lost') aircraftLost += 1
      victories += entry.victories
    }

    const names = joinNames(crew.map(entry => entry.pilotName))
    let missionClause: string
    if (mission) {
      missionClause = `${names} flew ${MISSION_ARTICLES[mission]} ${MISSION_TITLES[mission]}.`
    } else if (missionRecord.contradictory) {
      missionClause = `${names} took part in an operation; the records disagree on the mission type.`
    } else {
      missionClause = `${names} took part in an operation; the mission type was not recorded.`
    }

    let outcomeClause: string
    if (objective) {
      outcomeClause = OBJECTIVE_SENTENCES[objective]
    } else if (objectiveRecord.contradictory) {
      outcomeClause = 'The records disagree on the objective outcome.'
    } else {
      outcomeClause = 'The objective outcome was not recorded.'
    }

    operations.push({
      missionId,
      mission,
      objective,
      title,
      outcomeLabel,
      recordState,
      account: [
        missionClause,
        outcomeClause,
        aircraftLossSentence(aircraftLost),
        casualtySentence(killed, captured),
      ].join(' '),
      crew,
      aircraftLost,
      killed,
      captured,
      returned,
      victories,
    })
  }
  return operations
}

/**
 * Turns recorded campaign history for one selected day into a deterministic,
 * factual newspaper issue. No outcome is inferred and each history ID counts
 * once; the input arrays and rows are never mutated.
 */
export function buildSquadronNews(input: SquadronNewsInput): SquadronNewsIssue {
  const directory = new Map<string, string>()
  for (const pilot of input.pilots) {
    if (!directory.has(pilot.id)) directory.set(pilot.id, pilot.name)
  }

  const seen = new Set<string>()
  const entries: SquadronNewsEntry[] = []
  const missionGroups = new Map<string, MissionGroupRow[]>()
  for (const row of input.history) {
    if (row.date !== input.day) continue
    if (seen.has(row.id)) continue
    seen.add(row.id)
    const entry: SquadronNewsEntry = {
      id: row.id,
      pilotId: row.pilotId,
      pilotName: pilotNameFor(directory, row.pilotId),
      aircraftId: row.aircraftId,
      fate: row.fate,
      condition: row.condition,
      victories: row.victories,
    }
    entries.push(entry)
    if (isNonBlank(row.missionId)) {
      const missionId = row.missionId.trim()
      const group = missionGroups.get(missionId) ?? []
      group.push({ entry, mission: row.mission, objective: row.objective })
      missionGroups.set(missionId, group)
    }
  }

  let killed = 0
  let captured = 0
  let aircraftLost = 0
  let victories = 0
  let returned = 0
  for (const entry of entries) {
    if (entry.fate === 'killed') killed += 1
    else if (entry.fate === 'captured') captured += 1
    else if (entry.fate === 'returned') returned += 1
    if (entry.condition === 'lost') aircraftLost += 1
    victories += entry.victories
  }
  const pilotsLostOrCaptured = killed + captured
  const totals: SquadronNewsTotals = {
    pilotsLostOrCaptured,
    killed,
    captured,
    aircraftLost,
    victories,
    returned,
  }

  if (entries.length === 0) {
    const issue: SquadronNewsIssue = {
      day: input.day,
      displayDate: input.displayDate,
      squadronName: input.squadronName,
      headline: 'No sorties recorded',
      quiet: true,
      totals,
      items: [{ kind: 'quiet', heading: 'Quiet day', entries: [] }],
    }
    return issue
  }

  const lossEntries = entries.filter(
    entry => entry.fate === 'killed' || entry.fate === 'captured' || entry.condition === 'lost',
  )
  const victoryEntries = entries.filter(entry => entry.victories > 0)
  const returnEntries = entries.filter(entry => entry.fate === 'returned')

  const items: SquadronNewsItem[] = []
  if (lossEntries.length > 0) {
    items.push({
      kind: 'losses',
      heading: pilotsLostOrCaptured > 0 ? 'Losses and captures' : 'Aircraft losses',
      entries: lossEntries,
    })
  }
  if (victoryEntries.length > 0) {
    items.push({
      kind: 'victories',
      heading: 'Confirmed victories',
      entries: victoryEntries,
    })
  }
  if (returnEntries.length > 0) {
    items.push({
      kind: 'returns',
      heading: 'Returns',
      entries: returnEntries,
    })
  }

  const headline = lossEntries.length > 0
    ? (pilotsLostOrCaptured > 0 ? 'Losses and captures' : 'Aircraft losses')
    : victoryEntries.length > 0
      ? 'Confirmed victories'
      : 'Pilots return'

  const issue: SquadronNewsIssue = {
    day: input.day,
    displayDate: input.displayDate,
    squadronName: input.squadronName,
    headline,
    quiet: false,
    totals,
    items,
  }
  const operations = buildOperations(missionGroups)
  return operations.length > 0 ? { ...issue, operations } : issue
}

function entryText(kind: SquadronNewsItemKind, entry: SquadronNewsEntry): string {
  const condition = CONDITION_WORDS[entry.condition] ?? entry.condition
  if (kind === 'victories') {
    return `${entry.pilotName} — ${entry.victories} confirmed ${entry.victories === 1 ? 'victory' : 'victories'}.`
  }
  if (kind === 'returns') {
    return `${entry.pilotName} — returned; aircraft ${entry.aircraftId} ${condition}.`
  }
  const fate = FATE_WORDS[entry.fate] ?? entry.fate
  return `${entry.pilotName} — ${fate}; aircraft ${entry.aircraftId} ${condition}.`
}

function createOperationsSection(issue: SquadronNewsIssue, baseId: string): HTMLElement {
  const section = document.createElement('section')
  section.className = 'squadron-news__operations'
  const titleId = `${baseId}-operations`
  section.setAttribute('aria-labelledby', titleId)

  const title = document.createElement('h3')
  title.id = titleId
  title.className = 'squadron-news__operations-title'
  title.textContent = 'Operations'

  const list = document.createElement('div')
  list.className = 'squadron-news__operations-list'

  for (const [index, operation] of (issue.operations ?? []).entries()) {
    const block = document.createElement('article')
    block.className = 'squadron-news__operation'
    block.dataset.missionId = operation.missionId
    block.dataset.mission = operation.mission ?? 'unknown'
    block.dataset.objective = operation.objective ?? 'unknown'
    block.dataset.recordState = operation.recordState
    const blockTitleId = `${baseId}-operation-${index}`
    block.setAttribute('aria-labelledby', blockTitleId)

    const head = document.createElement('header')
    head.className = 'squadron-news__operation-head'

    const operationTitle = document.createElement('h4')
    operationTitle.id = blockTitleId
    operationTitle.className = 'squadron-news__operation-title'
    operationTitle.dataset.field = 'operation-title'
    operationTitle.textContent = operation.title

    const outcome = document.createElement('span')
    outcome.className = 'squadron-news__outcome'
    outcome.dataset.field = 'operation-outcome'
    outcome.dataset.state = operation.objective
      ?? (operation.recordState === 'contradictory' ? 'contradictory' : 'unknown')
    outcome.textContent = operation.outcomeLabel

    head.append(operationTitle, outcome)

    const account = document.createElement('p')
    account.className = 'squadron-news__operation-account'
    account.dataset.field = 'operation-account'
    account.textContent = operation.account

    block.append(head, account)
    list.append(block)
  }

  section.append(title, list)
  return section
}

let newsSequence = 0

/**
 * Renders a prebuilt newspaper issue as a compact, read-only period sheet.
 * Every supplied value is written with textContent; Astra owns when the sheet
 * is shown, skipped or archived.
 */
export function createSquadronNews(issue: SquadronNewsIssue): HTMLElement {
  newsSequence += 1
  const baseId = `squadron-news-${newsSequence}`
  const headlineId = `${baseId}-headline`

  const article = document.createElement('article')
  article.className = 'squadron-news'
  article.setAttribute('aria-labelledby', headlineId)
  article.dataset.day = issue.day
  article.dataset.quiet = String(issue.quiet)

  const masthead = document.createElement('header')
  masthead.className = 'squadron-news__masthead'

  const kicker = document.createElement('p')
  kicker.className = 'squadron-news__kicker'
  kicker.textContent = 'Squadron newspaper'

  const headline = document.createElement('h2')
  headline.id = headlineId
  headline.className = 'squadron-news__headline'
  headline.dataset.field = 'headline'
  headline.textContent = issue.headline

  const dateline = document.createElement('p')
  dateline.className = 'squadron-news__dateline'

  const squadron = document.createElement('span')
  squadron.className = 'squadron-news__squadron'
  squadron.dataset.field = 'squadron'
  squadron.textContent = issue.squadronName

  const separator = document.createElement('span')
  separator.className = 'squadron-news__separator'
  separator.setAttribute('aria-hidden', 'true')
  separator.textContent = '·'

  const date = document.createElement('span')
  date.className = 'squadron-news__date'
  date.dataset.field = 'display-date'
  date.textContent = issue.displayDate

  dateline.append(squadron, separator, date)
  masthead.append(kicker, headline, dateline)

  const totals = document.createElement('dl')
  totals.className = 'squadron-news__totals'
  totals.setAttribute('aria-label', 'Squadron totals')

  for (const row of TOTAL_ROWS) {
    const item = document.createElement('div')
    item.className = 'squadron-news__total'
    item.dataset.total = row.key

    const label = document.createElement('dt')
    label.textContent = row.label

    const value = document.createElement('dd')
    value.dataset.totalValue = row.key
    value.textContent = String(issue.totals[row.key])

    item.append(label, value)
    totals.append(item)
  }

  article.append(masthead, totals)
  if (issue.operations && issue.operations.length > 0) {
    article.append(createOperationsSection(issue, baseId))
  }

  const items = document.createElement('div')
  items.className = 'squadron-news__items'

  for (const [index, item] of issue.items.entries()) {
    const section = document.createElement('section')
    section.className = 'squadron-news__item'
    section.dataset.kind = item.kind
    const titleId = `${baseId}-item-${index}`
    section.setAttribute('aria-labelledby', titleId)

    const title = document.createElement('h3')
    title.id = titleId
    title.className = 'squadron-news__item-title'
    title.textContent = item.heading

    section.append(title)

    if (item.kind === 'quiet') {
      const quiet = document.createElement('p')
      quiet.className = 'squadron-news__quiet'
      quiet.dataset.field = 'quiet-message'
      quiet.textContent = `No sorties were recorded for ${issue.squadronName} on ${issue.displayDate}.`
      section.append(quiet)
    } else if (item.entries.length > 0) {
      const list = document.createElement('ul')
      list.className = 'squadron-news__entries'

      for (const entry of item.entries) {
        const line = document.createElement('li')
        line.textContent = entryText(item.kind, entry)
        list.append(line)
      }

      section.append(list)
    }

    items.append(section)
  }

  article.append(items)
  return article
}
