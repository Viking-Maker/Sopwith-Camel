import type { Campaign, Outcome } from '../campaign'
import { orders, type Mission, type Objective } from '../orders'
import { sectorRules, type SectorTurn } from '../sector'
import './sector-report.css'

type EnemySupply = SectorTurn['enemySupply']

const OBJECTIVE_LABELS: Record<Objective, string> = {
  completed: 'Completed',
  failed: 'Failed',
  withdrawn: 'Withdrawn',
}

const SUPPLY_LABELS: Record<EnemySupply, string> = {
  delivered: 'Delivered',
  denied: 'Denied',
  unchanged: 'Unchanged',
}

const OBJECTIVES: readonly Objective[] = ['completed', 'failed', 'withdrawn']

function isObjective(value: unknown): value is Objective {
  return typeof value === 'string' && OBJECTIVES.includes(value as Objective)
}

function isMission(value: unknown): value is Mission {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(orders, value)
}

function isPresent(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

export function formatSignedPoints(value: number): string {
  return value > 0 ? `+${value} pp` : `${value} pp`
}

export interface SectorControlFact {
  readonly start: number
  readonly end: number
  readonly requestedChange: number
  /** Actual displayed change: endControl - startControl, so clamping is respected. */
  readonly actualChange: number
  readonly clamped: boolean
  readonly rangeText: string
  readonly changeText: string
  readonly boundNote?: string
}

export interface SectorStageFact {
  readonly start: number
  readonly end: number
  readonly max: number
  readonly changeMetres: number
  readonly atForwardCap: boolean
  readonly atMinimum: boolean
  readonly rangeText: string
  readonly movementText: string
}

export interface SectorReportFacts {
  readonly missionId: string
  readonly mission?: Mission
  readonly title: string
  readonly objective?: Objective
  readonly resultLabel: string
  readonly failureReason?: string
  readonly historical: boolean
  readonly control?: SectorControlFact
  readonly enemySupply?: { readonly value: EnemySupply; readonly label: string }
  readonly stage?: SectorStageFact
  readonly emergencySerial?: string
}

function recordedObjective(outcomes: readonly (Outcome & { date: string })[]): Objective | undefined {
  const recorded = new Set<Objective>()
  for (const outcome of outcomes) {
    if (isObjective(outcome.objective)) recorded.add(outcome.objective)
  }
  return recorded.size === 1 ? [...recorded][0] : undefined
}

function recordedMission(outcomes: readonly (Outcome & { date: string })[]): Mission | undefined {
  const recorded = new Set<Mission>()
  for (const outcome of outcomes) {
    if (isMission(outcome.mission)) recorded.add(outcome.mission)
  }
  return recorded.size === 1 ? [...recorded][0] : undefined
}

function controlFact(turn: SectorTurn): SectorControlFact {
  const start = turn.startControl
  const end = turn.endControl
  const requestedChange = turn.controlChangeRequested
  const actualChange = end - start
  const clamped = actualChange !== requestedChange
  const boundNote = clamped
    ? `recorded request ${formatSignedPoints(requestedChange)}; bounded at the ${end}% limit`
    : undefined
  return {
    start,
    end,
    requestedChange,
    actualChange,
    clamped,
    rangeText: `${start}% \u2192 ${end}%`,
    changeText: formatSignedPoints(actualChange),
    boundNote,
  }
}

function stageFact(turn: SectorTurn): SectorStageFact {
  const max = sectorRules.maxStage
  const start = turn.startStage
  const end = turn.endStage
  const changeMetres = (end - start) * sectorRules.metresPerStage
  const atForwardCap = start === max && end === max
  const atMinimum = start === 0 && end === 0
  let rangeText = `${start} \u2192 ${end} of ${max}`
  if (atForwardCap) rangeText += ' (at cap)'
  else if (atMinimum) rangeText += ' (at minimum)'
  let movementText: string
  if (changeMetres > 0) {
    movementText = `${changeMetres} m closer to Vert Galant`
  } else if (changeMetres < 0) {
    movementText = `${Math.abs(changeMetres)} m further from Vert Galant`
  } else if (turn.enemySupply === 'delivered' && atForwardCap) {
    movementText = `No change \u2014 already at the forward cap (${max} of ${max})`
  } else if (turn.enemySupply === 'denied' && atMinimum) {
    movementText = `No change \u2014 already at the minimum stage (0 of ${max})`
  } else {
    movementText = 'No change'
  }
  return {
    start,
    end,
    max,
    changeMetres,
    atForwardCap,
    atMinimum,
    rangeText,
    movementText,
  }
}

/**
 * Read-only facts for one filed mission's strategic summary. The strategic
 * turn is matched strictly by missionId, never taken from the latest turn.
 * Historical saves without a matching turn expose only the recorded result.
 */
export function buildSectorReport(campaign: Campaign, missionId: string): SectorReportFacts {
  const outcomes = campaign.history.filter(outcome => outcome.missionId === missionId)
  const turn = campaign.sectorTurns?.find(candidate => candidate.missionId === missionId)
  if (!turn) {
    const mission = recordedMission(outcomes)
    const objective = recordedObjective(outcomes)
    return {
      missionId,
      mission,
      title: mission ? orders[mission].title : 'Operation',
      objective,
      resultLabel: objective ? OBJECTIVE_LABELS[objective] : 'Outcome not recorded',
      historical: true,
    }
  }

  const mission = isMission(turn.mission) ? turn.mission : recordedMission(outcomes)
  const objective = isObjective(turn.objective) ? turn.objective : recordedObjective(outcomes)
  const failureReason = objective === 'failed' && isPresent(turn.failureReason)
    ? turn.failureReason
    : undefined
  return {
    missionId,
    mission,
    title: mission ? orders[mission].title : 'Operation',
    objective,
    resultLabel: objective ? OBJECTIVE_LABELS[objective] : 'Outcome not recorded',
    failureReason,
    historical: false,
    control: controlFact(turn),
    enemySupply: {
      value: turn.enemySupply,
      label: SUPPLY_LABELS[turn.enemySupply] ?? turn.enemySupply,
    },
    stage: stageFact(turn),
    emergencySerial: isPresent(turn.emergencySerial) ? turn.emergencySerial : undefined,
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function valueSpan(field: string, text: string, className = 'sector-report__value'): HTMLSpanElement {
  const span = element('span', className, text)
  span.dataset.field = field
  return span
}

function ledgerRow(row: string, label: string, values: readonly Node[]): HTMLDivElement {
  const wrapper = element('div', 'sector-report__row')
  wrapper.dataset.row = row
  const term = element('dt', 'sector-report__label', label)
  const detail = element('dd', 'sector-report__detail')
  detail.append(...values)
  wrapper.append(term, detail)
  return wrapper
}

let sequence = 0

/**
 * Builds the single read-only strategic summary shown alongside a mission's
 * individual pilot reports. The committed campaign is never mutated and no
 * unsupported facts are inferred for historical saves.
 */
export function createSectorReport(campaign: Campaign, missionId: string): HTMLElement {
  const facts = buildSectorReport(campaign, missionId)
  sequence += 1
  const headingId = `sector-report-${sequence}-title`

  const article = element('article', 'sector-report')
  article.dataset.state = facts.historical ? 'historical' : 'recorded'
  article.dataset.missionId = facts.missionId
  if (facts.mission) article.dataset.mission = facts.mission
  if (facts.objective) article.dataset.objective = facts.objective
  article.setAttribute('aria-labelledby', headingId)

  const masthead = element('header', 'sector-report__masthead')
  const heading = element('div', 'sector-report__heading')
  const kicker = element('p', 'sector-report__kicker', 'Royal Air Force \u00b7 Squadron records')
  const title = element('h2', 'sector-report__title', 'Strategic summary')
  title.id = headingId
  heading.append(kicker, title)

  const roundel = element('span', 'sector-report__roundel')
  roundel.setAttribute('aria-hidden', 'true')
  masthead.append(heading, roundel)
  article.append(masthead)

  const ledger = element('dl', 'sector-report__ledger')
  const result = valueSpan('objective', facts.resultLabel, 'sector-report__result')
  if (facts.objective) result.dataset.objective = facts.objective
  ledger.append(ledgerRow('result', 'Result', [result]))

  if (facts.failureReason) {
    ledger.append(ledgerRow('failure-reason', 'Failure reason', [
      valueSpan('failure-reason', facts.failureReason),
    ]))
  }

  if (facts.control) {
    const range = element('span', 'sector-report__control-range')
    range.append(
      valueSpan('start-control', `${facts.control.start}%`),
      element('span', 'sector-report__arrow', ' \u2192 '),
      valueSpan('end-control', `${facts.control.end}%`),
    )
    const arrow = range.querySelector<HTMLElement>('.sector-report__arrow')
    arrow?.setAttribute('aria-hidden', 'true')
    ledger.append(ledgerRow('allied-control', 'Allied control', [range]))

    const change = element('span', 'sector-report__change')
    change.append(valueSpan('control-change', facts.control.changeText))
    if (facts.control.boundNote) {
      change.append(
        document.createTextNode(' '),
        valueSpan('control-bound', `(${facts.control.boundNote})`, 'sector-report__note-inline'),
      )
    }
    ledger.append(ledgerRow('control-change', 'Actual change', [change]))
  }

  if (facts.enemySupply) {
    const supply = valueSpan('enemy-supply', facts.enemySupply.label)
    supply.dataset.supply = facts.enemySupply.value
    ledger.append(ledgerRow('enemy-supply', 'Enemy supply', [supply]))
  }

  if (facts.stage) {
    const range = valueSpan('enemy-stage', facts.stage.rangeText)
    range.dataset.startStage = String(facts.stage.start)
    range.dataset.endStage = String(facts.stage.end)
    range.dataset.maxStage = String(facts.stage.max)
    if (facts.stage.atForwardCap) range.dataset.atCap = 'true'
    if (facts.stage.atMinimum) range.dataset.atMinimum = 'true'
    ledger.append(ledgerRow('enemy-stage', 'Enemy forward stage', [range]))

    const movement = valueSpan('enemy-position-change', facts.stage.movementText)
    movement.dataset.changeMetres = String(facts.stage.changeMetres)
    if (facts.stage.atForwardCap) movement.dataset.atCap = 'true'
    ledger.append(ledgerRow('enemy-position', 'Enemy position', [movement]))
  }

  if (facts.emergencySerial) {
    const issued = element('span', 'sector-report__emergency')
    issued.append(
      valueSpan('emergency-serial', facts.emergencySerial, 'sector-report__serial'),
      document.createTextNode(' issued'),
    )
    ledger.append(ledgerRow('emergency-aircraft', 'Emergency aircraft', [issued]))
  }

  article.append(ledger)

  if (facts.historical) {
    const note = element(
      'p',
      'sector-report__historical',
      'No strategic record was filed for this earlier sortie. Battlefield consequences and emergency aircraft are not available.',
    )
    note.dataset.field = 'historical-note'
    article.append(note)
  } else {
    const note = element(
      'p',
      'sector-report__footnote',
      'Actual change is recorded end control minus start control after bounding to 0-100%; pp means percentage points. ' +
      'Enemy movement reflects the recorded stage change only.',
    )
    article.append(note)
  }

  return article
}
