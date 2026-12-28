import './squadron-news.css'

export type SquadronNewsFate = 'returned' | 'killed' | 'captured'
export type SquadronNewsCondition = 'serviceable' | 'damaged' | 'lost'

export interface SquadronNewsPilot {
  readonly id: string
  readonly name: string
}

/**
 * Local read-only structural copy of a Campaign.history row. No campaign or
 * storage modules are imported so this builds independently of Astra16.
 */
export interface SquadronNewsHistoryRow {
  readonly id: string
  readonly date: string
  readonly pilotId: string
  readonly aircraftId: string
  readonly fate: SquadronNewsFate
  readonly condition: SquadronNewsCondition
  readonly victories: number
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
}

export const UNKNOWN_PILOT = 'Unknown pilot'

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
  for (const row of input.history) {
    if (row.date !== input.day) continue
    if (seen.has(row.id)) continue
    seen.add(row.id)
    entries.push({
      id: row.id,
      pilotId: row.pilotId,
      pilotName: pilotNameFor(directory, row.pilotId),
      aircraftId: row.aircraftId,
      fate: row.fate,
      condition: row.condition,
      victories: row.victories,
    })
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

  return {
    day: input.day,
    displayDate: input.displayDate,
    squadronName: input.squadronName,
    headline,
    quiet: false,
    totals,
    items,
  }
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

  article.append(masthead, totals, items)
  return article
}
