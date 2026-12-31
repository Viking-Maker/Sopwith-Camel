import { sectorRules } from '../sector'
import './squadron-news.css'

export type SquadronNewsFate = 'returned' | 'killed' | 'captured'
export type SquadronNewsCondition = 'serviceable' | 'damaged' | 'lost'
export type SquadronNewsMission = 'patrol' | 'intercept' | 'defence' | 'recon' | 'escort'
export type SquadronNewsObjective = 'completed' | 'failed' | 'withdrawn'
export type SquadronNewsEnemySupply = 'delivered' | 'denied' | 'unchanged'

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
  readonly replacementPilotId?: string
}

/**
 * Local read-only structural copy of a Campaign.sectorTurns row. Turns are
 * matched strictly by missionId, never by array position or latest turn.
 */
export interface SquadronNewsSectorTurn {
  readonly missionId: string
  readonly mission: SquadronNewsMission
  readonly objective: SquadronNewsObjective
  readonly failureReason?: string
  readonly startControl: number
  readonly endControl: number
  readonly controlChangeRequested: number
  readonly enemySupply: SquadronNewsEnemySupply
  readonly startStage: number
  readonly endStage: number
  readonly emergencySerial?: string
}

export interface SquadronNewsInput {
  /** Selected ISO day, matched exactly against history row dates. */
  readonly day: string
  /** Supplied display date, for example "3 April 1918"; never derived here. */
  readonly displayDate: string
  readonly squadronName: string
  readonly pilots: readonly SquadronNewsPilot[]
  readonly history: readonly SquadronNewsHistoryRow[]
  /** Optional strategic turns; legacy v1/v2 inputs omit this list. */
  readonly sectorTurns?: readonly SquadronNewsSectorTurn[]
}

export interface SquadronNewsEntry {
  readonly id: string
  readonly pilotId: string
  readonly pilotName: string
  readonly aircraftId: string
  readonly fate: SquadronNewsFate
  readonly condition: SquadronNewsCondition
  readonly victories: number
  readonly replacementPilotId?: string
  readonly replacementPilotName?: string
}

export type SquadronNewsItemKind = 'losses' | 'victories' | 'returns' | 'quiet'

export interface SquadronNewsItem {
  readonly kind: SquadronNewsItemKind
  readonly heading: string
  readonly entries: readonly SquadronNewsEntry[]
}

export type SquadronNewsRecordState = 'recorded' | 'incomplete' | 'contradictory'
export type SquadronNewsStrategicState = 'recorded' | 'historical' | 'contradictory'

export interface SquadronNewsReplacement {
  readonly forPilotId: string
  readonly forPilotName: string
  readonly pilotId: string
  readonly pilotName: string
}

/** Read-only interpretation of one recorded sector turn, matching DS24. */
export interface SquadronNewsSectorFact {
  readonly startControl: number
  readonly endControl: number
  readonly requestedChange: number
  /** Actual displayed change: endControl - startControl, so clamping is respected. */
  readonly actualChange: number
  readonly clamped: boolean
  readonly rangeText: string
  readonly changeText: string
  readonly boundNote?: string
  readonly enemySupply: { readonly value: SquadronNewsEnemySupply; readonly label: string }
  readonly startStage: number
  readonly endStage: number
  readonly maxStage: number
  readonly changeMetres: number
  readonly atForwardCap: boolean
  readonly atMinimum: boolean
  readonly stageRangeText: string
  readonly movementText: string
  readonly failureReason?: string
  readonly emergencySerial?: string
  readonly summary: string
}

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
  readonly replacements: readonly SquadronNewsReplacement[]
  readonly historical: boolean
  readonly strategicState: SquadronNewsStrategicState
  readonly strategic?: SquadronNewsSectorFact
  readonly strategicNote?: string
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

const SUPPLY_LABELS: Record<SquadronNewsEnemySupply, string> = {
  delivered: 'Delivered',
  denied: 'Denied',
  unchanged: 'Unchanged',
}

const SUPPLY_SENTENCES: Record<SquadronNewsEnemySupply, string> = {
  delivered: 'Enemy supply was delivered.',
  denied: 'Enemy supply was denied.',
  unchanged: 'Enemy supply was unchanged.',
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

function isEnemySupply(value: unknown): value is SquadronNewsEnemySupply {
  return value === 'delivered' || value === 'denied' || value === 'unchanged'
}

function isControlValue(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 100
}

function isStageValue(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= sectorRules.maxStage
}

function isValidSectorTurn(turn: SquadronNewsSectorTurn): boolean {
  if (!isNonBlank(turn.missionId) || !isMission(turn.mission) || !isObjective(turn.objective)) return false
  if (!isControlValue(turn.startControl) || !isControlValue(turn.endControl)) return false
  if (!Number.isSafeInteger(turn.controlChangeRequested)) return false
  if (!isEnemySupply(turn.enemySupply)) return false
  if (!isStageValue(turn.startStage) || !isStageValue(turn.endStage)) return false
  if (turn.failureReason !== undefined && (turn.objective !== 'failed' || !isNonBlank(turn.failureReason))) return false
  if (turn.emergencySerial !== undefined && !isNonBlank(turn.emergencySerial)) return false
  return true
}

function sameSectorTurn(a: SquadronNewsSectorTurn, b: SquadronNewsSectorTurn): boolean {
  return a.missionId.trim() === b.missionId.trim() &&
    a.mission === b.mission &&
    a.objective === b.objective &&
    (a.failureReason ?? '') === (b.failureReason ?? '') &&
    a.startControl === b.startControl &&
    a.endControl === b.endControl &&
    a.controlChangeRequested === b.controlChangeRequested &&
    a.enemySupply === b.enemySupply &&
    a.startStage === b.startStage &&
    a.endStage === b.endStage &&
    (a.emergencySerial ?? '') === (b.emergencySerial ?? '')
}

export function formatSignedPoints(value: number): string {
  return value > 0 ? `+${value} pp` : `${value} pp`
}

function sectorFact(turn: SquadronNewsSectorTurn): SquadronNewsSectorFact {
  const start = turn.startControl
  const end = turn.endControl
  const requestedChange = turn.controlChangeRequested
  const actualChange = end - start
  const clamped = actualChange !== requestedChange
  const boundNote = clamped
    ? `recorded request ${formatSignedPoints(requestedChange)}; bounded at the ${end}% limit`
    : undefined
  const maxStage = sectorRules.maxStage
  const startStage = turn.startStage
  const endStage = turn.endStage
  const changeMetres = (endStage - startStage) * sectorRules.metresPerStage
  const atForwardCap = startStage === maxStage && endStage === maxStage
  const atMinimum = startStage === 0 && endStage === 0
  let stageRangeText = `${startStage} \u2192 ${endStage} of ${maxStage}`
  if (atForwardCap) stageRangeText += ' (at cap)'
  else if (atMinimum) stageRangeText += ' (at minimum)'
  let movementText: string
  if (changeMetres > 0) {
    movementText = `${changeMetres} m closer to Vert Galant`
  } else if (changeMetres < 0) {
    movementText = `${Math.abs(changeMetres)} m further from Vert Galant`
  } else if (turn.enemySupply === 'delivered' && atForwardCap) {
    movementText = `No change \u2014 already at the forward cap (${maxStage} of ${maxStage})`
  } else if (turn.enemySupply === 'denied' && atMinimum) {
    movementText = `No change \u2014 already at the minimum stage (0 of ${maxStage})`
  } else {
    movementText = 'No change'
  }
  const failureReason = turn.objective === 'failed' && isNonBlank(turn.failureReason)
    ? turn.failureReason
    : undefined
  const emergencySerial = isNonBlank(turn.emergencySerial) ? turn.emergencySerial : undefined
  const summaryParts: string[] = []
  if (failureReason) summaryParts.push(`Failure reason: ${failureReason}.`)
  summaryParts.push(
    `Allied control moved from ${start}% to ${end}% (${formatSignedPoints(actualChange)}` +
    `${boundNote ? `; ${boundNote}` : ''}).`,
  )
  summaryParts.push(SUPPLY_SENTENCES[turn.enemySupply])
  summaryParts.push(`Enemy forward stage: ${stageRangeText}; ${movementText}.`)
  if (emergencySerial) summaryParts.push(`Emergency Camel ${emergencySerial} was issued.`)
  return {
    startControl: start,
    endControl: end,
    requestedChange,
    actualChange,
    clamped,
    rangeText: `${start}% \u2192 ${end}%`,
    changeText: formatSignedPoints(actualChange),
    ...(boundNote ? { boundNote } : {}),
    enemySupply: { value: turn.enemySupply, label: SUPPLY_LABELS[turn.enemySupply] },
    startStage,
    endStage,
    maxStage,
    changeMetres,
    atForwardCap,
    atMinimum,
    stageRangeText,
    movementText,
    ...(failureReason ? { failureReason } : {}),
    ...(emergencySerial ? { emergencySerial } : {}),
    summary: summaryParts.join(' '),
  }
}

function stableHash(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function chooseHeadline(seed: string, variants: readonly string[]): string {
  return variants[stableHash(seed) % variants.length]!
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
  turnsByMission: ReadonlyMap<string, readonly SquadronNewsSectorTurn[]>,
): SquadronNewsOperation[] {
  const operations: SquadronNewsOperation[] = []
  for (const [missionId, rows] of groups) {
    const crew = rows.map(row => row.entry)
    const missionRecord = collectRecorded(rows.map(row => row.mission), isMission)
    const objectiveRecord = collectRecorded(rows.map(row => row.objective), isObjective)
    const rawTurns = turnsByMission.get(missionId) ?? []
    const validTurns = rawTurns.filter((turn): turn is SquadronNewsSectorTurn =>
      typeof turn === 'object' && turn !== null && isValidSectorTurn(turn),
    )
    const invalidTurnPresent = validTurns.length !== rawTurns.length
    let turn: SquadronNewsSectorTurn | undefined
    let strategicState: SquadronNewsStrategicState
    if (validTurns.length > 0) {
      const first = validTurns[0]!
      if (!invalidTurnPresent && validTurns.every(candidate => sameSectorTurn(candidate, first))) {
        turn = first
        strategicState = 'recorded'
      } else {
        strategicState = 'contradictory'
      }
    } else {
      strategicState = invalidTurnPresent ? 'contradictory' : 'historical'
    }

    // A matching recorded turn is the mission record, as in the combat report.
    const mission = turn ? turn.mission : missionRecord.value
    const objective = turn ? turn.objective : objectiveRecord.value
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

    const replacements: SquadronNewsReplacement[] = []
    const seenReplacements = new Set<string>()
    for (const entry of crew) {
      if (!entry.replacementPilotId) continue
      const key = `${entry.id}:${entry.replacementPilotId}`
      if (seenReplacements.has(key)) continue
      seenReplacements.add(key)
      replacements.push({
        forPilotId: entry.pilotId,
        forPilotName: entry.pilotName,
        pilotId: entry.replacementPilotId,
        pilotName: entry.replacementPilotName ?? UNKNOWN_PILOT,
      })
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

    const strategic = turn ? sectorFact(turn) : undefined
    const strategicNote = strategicState === 'historical'
      ? 'No strategic record was filed for this earlier sortie.'
      : strategicState === 'contradictory'
        ? 'The strategic records for this operation disagree.'
        : undefined
    const accountParts = [
      missionClause,
      outcomeClause,
      aircraftLossSentence(aircraftLost),
      casualtySentence(killed, captured),
    ]
    for (const entry of crew) {
      if (entry.victories <= 0) continue
      accountParts.push(
        `${entry.pilotName} was credited with ${entry.victories} confirmed ` +
        `${entry.victories === 1 ? 'victory' : 'victories'}.`,
      )
    }
    for (const replacement of replacements) {
      accountParts.push(
        `${replacement.pilotName} was posted as replacement for ${replacement.forPilotName}.`,
      )
    }
    if (strategic) accountParts.push(strategic.summary)
    else if (strategicNote) accountParts.push(strategicNote)

    operations.push({
      missionId,
      mission,
      objective,
      title,
      outcomeLabel,
      recordState,
      account: accountParts.join(' '),
      crew,
      replacements,
      historical: strategicState === 'historical',
      strategicState,
      ...(strategic ? { strategic } : {}),
      ...(strategicNote ? { strategicNote } : {}),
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
    const replacementPilotId = isNonBlank(row.replacementPilotId)
      ? row.replacementPilotId.trim()
      : undefined
    const entry: SquadronNewsEntry = {
      id: row.id,
      pilotId: row.pilotId,
      pilotName: pilotNameFor(directory, row.pilotId),
      aircraftId: row.aircraftId,
      fate: row.fate,
      condition: row.condition,
      victories: row.victories,
      ...(replacementPilotId
        ? {
            replacementPilotId,
            replacementPilotName: pilotNameFor(directory, replacementPilotId),
          }
        : {}),
    }
    entries.push(entry)
    if (isNonBlank(row.missionId)) {
      const missionId = row.missionId.trim()
      const group = missionGroups.get(missionId) ?? []
      group.push({ entry, mission: row.mission, objective: row.objective })
      missionGroups.set(missionId, group)
    }
  }

  const turnsByMission = new Map<string, SquadronNewsSectorTurn[]>()
  for (const candidate of input.sectorTurns ?? []) {
    if (!candidate || typeof candidate !== 'object' || !isNonBlank(candidate.missionId)) continue
    const missionId = candidate.missionId.trim()
    const list = turnsByMission.get(missionId) ?? []
    list.push(candidate)
    turnsByMission.set(missionId, list)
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

  const operations = buildOperations(missionGroups, turnsByMission)
  const hasCompleted = operations.some(operation => operation.objective === 'completed')
  const hasFailed = operations.some(operation => operation.objective === 'failed')
  const hasWithdrawn = operations.some(operation => operation.objective === 'withdrawn')
  const headlineSeed = [
    input.day,
    input.squadronName,
    ...entries
      .map(entry => [entry.id, entry.pilotId, entry.fate, entry.condition, entry.victories].join(':'))
      .sort(),
    ...operations
      .map(operation => [
        operation.missionId,
        operation.mission ?? '',
        operation.objective ?? '',
        operation.strategicState,
      ].join(':'))
      .sort(),
  ].join('|')
  let headline: string
  if (missionGroups.size === 0) {
    // Legacy rows without mission IDs keep the original deterministic headlines.
    headline = lossEntries.length > 0
      ? (pilotsLostOrCaptured > 0 ? 'Losses and captures' : 'Aircraft losses')
      : victoryEntries.length > 0
        ? 'Confirmed victories'
        : 'Pilots return'
  } else if (lossEntries.length > 0) {
    if (pilotsLostOrCaptured > 0 && aircraftLost > 0) {
      headline = chooseHeadline(headlineSeed, [
        'Losses and captures',
        'Pilots lost and aircraft down',
        'Setback for the Squadron',
      ])
    } else if (pilotsLostOrCaptured > 0) {
      headline = chooseHeadline(headlineSeed, [
        'Losses and captures',
        'Casualties reported',
        'Pilots lost or captured',
      ])
    } else {
      headline = chooseHeadline(headlineSeed, [
        'Aircraft losses',
        'Aircraft lost on sortie',
        'Airframe losses',
      ])
    }
  } else if (victoryEntries.length > 0) {
    headline = chooseHeadline(
      headlineSeed,
      hasCompleted
        ? ['Confirmed victories', 'Victories and success', 'Squadron triumphs in the air']
        : ['Confirmed victories', 'Pilots credit victories', 'Victories reported'],
    )
  } else if (hasCompleted) {
    headline = chooseHeadline(headlineSeed, [
      'Objectives achieved',
      'Squadron reports success',
      'Sorties succeed',
    ])
  } else if (hasFailed) {
    headline = chooseHeadline(headlineSeed, [
      'Setback for the Squadron',
      'Objective fails',
      'Hard sortie for the Squadron',
    ])
  } else if (hasWithdrawn) {
    headline = chooseHeadline(headlineSeed, [
      'Operation withdrawn',
      'Squadron breaks off',
      'Withdrawal reported',
    ])
  } else {
    headline = chooseHeadline(headlineSeed, [
      'Pilots return',
      'All pilots return',
      'Squadron returns safely',
    ])
  }

  const issue: SquadronNewsIssue = {
    day: input.day,
    displayDate: input.displayDate,
    squadronName: input.squadronName,
    headline,
    quiet: false,
    totals,
    items,
  }
  return operations.length > 0 ? { ...issue, operations } : issue
}

function entryText(kind: SquadronNewsItemKind, entry: SquadronNewsEntry): string {
  const condition = CONDITION_WORDS[entry.condition] ?? entry.condition
  if (kind === 'victories') {
    return `${entry.pilotName} \u2014 ${entry.victories} confirmed ${entry.victories === 1 ? 'victory' : 'victories'}.`
  }
  if (kind === 'returns') {
    return `${entry.pilotName} \u2014 returned; aircraft ${entry.aircraftId} ${condition}.`
  }
  const fate = FATE_WORDS[entry.fate] ?? entry.fate
  return `${entry.pilotName} \u2014 ${fate}; aircraft ${entry.aircraftId} ${condition}.`
}

function operationCrewText(entry: SquadronNewsEntry): string {
  const fate = FATE_WORDS[entry.fate] ?? entry.fate
  const condition = CONDITION_WORDS[entry.condition] ?? entry.condition
  const credit = entry.victories > 0
    ? `; ${entry.victories} confirmed ${entry.victories === 1 ? 'victory' : 'victories'}`
    : ''
  const replacement = entry.replacementPilotId
    ? ` Replacement: ${entry.replacementPilotName ?? UNKNOWN_PILOT}.`
    : ''
  return `${entry.pilotName} \u2014 ${fate}${credit}; aircraft ${entry.aircraftId} ${condition}.${replacement}`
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
    block.dataset.strategicState = operation.strategicState
    if (operation.strategic) {
      block.dataset.controlStart = String(operation.strategic.startControl)
      block.dataset.controlEnd = String(operation.strategic.endControl)
      block.dataset.controlChange = String(operation.strategic.actualChange)
      block.dataset.enemySupply = operation.strategic.enemySupply.value
      block.dataset.stageStart = String(operation.strategic.startStage)
      block.dataset.stageEnd = String(operation.strategic.endStage)
      block.dataset.changeMetres = String(operation.strategic.changeMetres)
      if (operation.strategic.emergencySerial) {
        block.dataset.emergencySerial = operation.strategic.emergencySerial
      }
    }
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
    if (operation.crew.length > 0) {
      const crew = document.createElement('ul')
      crew.className = 'squadron-news__operation-crew'
      crew.dataset.field = 'operation-crew'
      crew.setAttribute('aria-label', 'Pilot records')
      for (const entry of operation.crew) {
        const line = document.createElement('li')
        line.dataset.field = 'operation-crew-entry'
        line.dataset.pilotId = entry.pilotId
        line.dataset.aircraftId = entry.aircraftId
        line.dataset.fate = entry.fate
        line.dataset.condition = entry.condition
        line.dataset.victories = String(entry.victories)
        if (entry.replacementPilotId) line.dataset.replacementPilotId = entry.replacementPilotId
        line.textContent = operationCrewText(entry)
        crew.append(line)
      }
      block.append(crew)
    }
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
