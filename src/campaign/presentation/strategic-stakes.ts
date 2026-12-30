import type { Campaign } from '../campaign'
import { orders, type Mission, type Objective } from '../orders'
import { enemyRecovery, sectorRules, sectorSummary } from '../sector'
import './strategic-stakes.css'

export type MissionPriority = 'High' | 'Moderate' | 'Low'
export type EnemySupply = 'delivered' | 'denied' | 'unchanged'

export const OBJECTIVE_ORDER = ['completed', 'failed', 'withdrawn'] as const satisfies readonly Objective[]

const OBJECTIVE_LABELS: Record<Objective, string> = {
  completed: 'Success',
  failed: 'Failure',
  withdrawn: 'Withdrawal',
}

const SUPPLY_LABELS: Record<EnemySupply, string> = {
  delivered: 'Delivered',
  denied: 'Denied',
  unchanged: 'Unchanged',
}

const BALANCE_LABELS = {
  central: 'Central Powers favour',
  contested: 'Contested',
  allied: 'Allied favour',
} as const

const MISSION_KEYS = Object.keys(orders) as Mission[]

export interface OutcomeProjection {
  readonly objective: Objective
  readonly label: string
  readonly requestedChange: number
  /** Actual change after Allied control is bounded to 0-100. */
  readonly actualChange: number
  readonly projectedControl: number
  readonly enemySupply: EnemySupply
  readonly enemyStage: number
  readonly enemyAdvanceMetres: number
}

export interface MissionStakes {
  readonly mission: Mission
  readonly title: string
  /** Largest possible absolute control change, used to rank relative priority. */
  readonly stake: number
  readonly priority: MissionPriority
  /** Dense rank by stake; 1 is the highest priority. */
  readonly priorityRank: number
  readonly outcomes: Readonly<Record<Objective, OutcomeProjection>>
}

export interface StrategicStakes {
  readonly control: number
  readonly balance: keyof typeof BALANCE_LABELS
  readonly enemyStage: number
  readonly enemyMaxStage: number
  readonly enemyAdvanceMetres: number
  readonly enemySupply: EnemySupply | null
  readonly turnsRecorded: number
  readonly missions: Readonly<Record<Mission, MissionStakes>>
  /** Missions ordered by descending stake, preserving order for ties. */
  readonly priorityOrder: readonly Mission[]
}

const clampControl = (value: number) => Math.max(0, Math.min(100, value))

function stakeFor(mission: Mission): number {
  const rules = sectorRules[mission]
  return Math.max(
    Math.abs(rules.completed),
    Math.abs(rules.failed),
    Math.abs(rules.withdrawn),
  )
}

/**
 * Relative priority is derived from the existing sector rules rather than a
 * separate balance table. Each mission's stake is the largest absolute control
 * change it can request across success, failure and withdrawal. Distinct stakes
 * are ranked highest to lowest: the top tier is High, the bottom tier Low and
 * any middle tier Moderate. Ties share the same tier and dense rank.
 */
function priorityTier(index: number, count: number): MissionPriority {
  if (count <= 1 || index === 0) return 'High'
  if (index === count - 1) return 'Low'
  return 'Moderate'
}

export function buildStrategicStakes(c: Campaign): StrategicStakes {
  const summary = sectorSummary(c)
  const control = clampControl(summary.control)
  const maxStage = sectorRules.maxStage
  const enemyStage = Math.max(0, Math.min(maxStage, summary.last?.endStage ?? 0))
  const turnsRecorded = c.sectorTurns?.length ?? 0
  const stakes = MISSION_KEYS.map(mission => ({ mission, stake: stakeFor(mission) }))
  const distinctStakes = [...new Set(stakes.map(item => item.stake))].sort((a, b) => b - a)
  const priorityOrder = [...stakes]
    .sort((a, b) => b.stake - a.stake)
    .map(item => item.mission)
  const missions = {} as Record<Mission, MissionStakes>

  for (const { mission, stake } of stakes) {
    const tierIndex = distinctStakes.indexOf(stake)
    const priority = priorityTier(tierIndex, distinctStakes.length)
    const outcomes = {} as Record<Objective, OutcomeProjection>
    for (const objective of OBJECTIVE_ORDER) {
      const requestedChange = sectorRules[mission][objective]
      const projectedControl = clampControl(control + requestedChange)
      const recovery = enemyRecovery(enemyStage, objective)
      outcomes[objective] = {
        objective,
        label: OBJECTIVE_LABELS[objective],
        requestedChange,
        actualChange: projectedControl - control,
        projectedControl,
        enemySupply: recovery.enemySupply,
        enemyStage: recovery.endStage,
        enemyAdvanceMetres: recovery.endStage * sectorRules.metresPerStage,
      }
    }
    missions[mission] = {
      mission,
      title: orders[mission].title,
      stake,
      priority,
      priorityRank: tierIndex + 1,
      outcomes,
    }
  }

  return {
    control,
    balance: summary.balance,
    enemyStage,
    enemyMaxStage: maxStage,
    enemyAdvanceMetres: summary.enemyAdvanceMetres,
    enemySupply: summary.last?.enemySupply ?? null,
    turnsRecorded,
    missions,
    priorityOrder,
  }
}

export function formatSignedPoints(value: number): string {
  return value > 0 ? `+${value} pp` : `${value} pp`
}

export function formatControlRange(from: number, to: number): string {
  return `${from}% \u2192 ${to}%`
}

export function formatEnemySupplyReport(stakes: StrategicStakes): string {
  if (stakes.enemySupply === null) return 'No prior sector reports'
  return `Last report: ${SUPPLY_LABELS[stakes.enemySupply].toLowerCase()}`
}

export function formatPriorityOrder(stakes: StrategicStakes): string {
  return stakes.priorityOrder
    .map(mission => `${stakes.missions[mission].title} (${stakes.missions[mission].priority})`)
    .join(' \u00b7 ')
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

function valueSpan(field: string, text: string, className = 'strategic-stakes__value'): HTMLSpanElement {
  const span = element('span', className, text)
  span.dataset.field = field
  return span
}

function ledgerRow(label: string, values: readonly Node[]): HTMLDivElement {
  const row = element('div', 'strategic-stakes__row')
  row.append(element('dt', 'strategic-stakes__label', label))
  const detail = element('dd', 'strategic-stakes__detail')
  detail.append(...values)
  row.append(detail)
  return row
}

let sequence = 0

function createSummaryRows(stakes: StrategicStakes): HTMLDListElement {
  const ledger = element('dl', 'strategic-stakes__ledger')
  const control = element('span', 'strategic-stakes__line')
  control.append(
    valueSpan('allied-control', `${stakes.control}%`),
    document.createTextNode(' \u00b7 '),
    valueSpan('balance', BALANCE_LABELS[stakes.balance]),
  )

  const supply = element('span', 'strategic-stakes__line')
  supply.append(
    valueSpan('enemy-supply-stage', `Stage ${stakes.enemyStage} of ${stakes.enemyMaxStage}`),
    document.createTextNode(' \u00b7 '),
    valueSpan('enemy-supply-advance', `${stakes.enemyAdvanceMetres} m advanced`),
    document.createTextNode(' \u00b7 '),
    valueSpan('enemy-supply-report', formatEnemySupplyReport(stakes)),
  )

  ledger.append(
    ledgerRow('Allied control', [control]),
    ledgerRow('Known enemy resupply', [supply]),
  )
  return ledger
}

function createNote(text: string): HTMLParagraphElement {
  return element('p', 'strategic-stakes__note', text)
}

/** Read-only strategic situation shown above the Mission Orders list. */
export function createStrategicOverview(c: Campaign): HTMLElement {
  const stakes = buildStrategicStakes(c)
  sequence += 1
  const headingId = `strategic-overview-${sequence}`
  const section = element('section', 'strategic-stakes strategic-stakes--overview')
  section.dataset.section = 'strategic-stakes-overview'
  section.setAttribute('aria-labelledby', headingId)

  const heading = element('h3', 'strategic-stakes__title', 'Strategic situation')
  heading.id = headingId
  section.append(heading, createSummaryRows(stakes))

  const priority = ledgerRow('Mission priority', [valueSpan('priority-order', formatPriorityOrder(stakes))])
  section.querySelector<HTMLDListElement>('.strategic-stakes__ledger')!.append(priority)
  section.append(createNote(
    'Priority ranks each mission by its largest possible Allied control swing. ' +
    'Projected changes bound control to 0-100% and do not promise rewards.',
  ))
  return section
}

/** Compact stakes line paired with each mission button in Mission Orders. */
export function createMissionOrderSummary(stakes: StrategicStakes, mission: Mission): HTMLElement {
  const missionStakes = stakes.missions[mission]
  const summary = element('p', 'mission-orders__stakes')
  summary.dataset.mission = mission
  summary.append(
    valueSpan('mission-priority', `${missionStakes.priority} priority`, 'mission-orders__priority'),
    document.createTextNode(' \u00b7 '),
    valueSpan('mission-stake', `${missionStakes.stake}-point maximum swing`, 'mission-orders__stake'),
    document.createTextNode(' \u00b7 Success '),
    valueSpan('success-change', formatSignedPoints(missionStakes.outcomes.completed.actualChange), 'mission-orders__change'),
    document.createTextNode(' / Failure '),
    valueSpan('failure-change', formatSignedPoints(missionStakes.outcomes.failed.actualChange), 'mission-orders__change'),
    document.createTextNode(' / Withdrawal '),
    valueSpan('withdrawal-change', formatSignedPoints(missionStakes.outcomes.withdrawn.actualChange), 'mission-orders__change'),
  )
  return summary
}

/** Read-only projected stakes for one mission, appended below its briefing. */
export function createMissionStakes(stakes: StrategicStakes, mission: Mission): HTMLElement {
  const missionStakes = stakes.missions[mission]
  sequence += 1
  const headingId = `strategic-stakes-${sequence}`
  const section = element('section', 'strategic-stakes strategic-stakes--mission')
  section.dataset.section = 'strategic-stakes'
  section.dataset.mission = mission
  section.setAttribute('aria-labelledby', headingId)

  const header = element('div', 'strategic-stakes__header')
  const heading = element('h3', 'strategic-stakes__title', 'Strategic stakes')
  heading.id = headingId
  const priority = element('p', 'strategic-stakes__priority')
  priority.append(
    valueSpan('mission-priority', `${missionStakes.priority} priority`, 'strategic-stakes__priority-value'),
    document.createTextNode(' \u00b7 '),
    valueSpan('priority-rank', `${missionStakes.priorityRank} of ${MISSION_KEYS.length} by control swing`),
    document.createTextNode(' \u00b7 '),
    valueSpan('mission-stake', `${missionStakes.stake}-point maximum swing`),
  )
  header.append(heading, priority)
  section.append(header, createSummaryRows(stakes))

  const outcomes = element('div', 'strategic-stakes__outcomes')
  outcomes.setAttribute('role', 'list')
  for (const objective of OBJECTIVE_ORDER) {
    const outcome = missionStakes.outcomes[objective]
    const card = element('article', 'strategic-stakes__outcome')
    card.dataset.outcome = objective
    card.setAttribute('role', 'listitem')

    const title = element('h4', 'strategic-stakes__outcome-title', outcome.label)
    const control = element('p', 'strategic-stakes__outcome-line')
    control.append(
      valueSpan('control-change', formatSignedPoints(outcome.actualChange), 'strategic-stakes__change'),
      document.createTextNode(' \u00b7 '),
      valueSpan('control-projection', formatControlRange(stakes.control, outcome.projectedControl)),
    )
    const resupply = element('p', 'strategic-stakes__outcome-line')
    resupply.append(
      valueSpan('resupply-effect', `Enemy supply ${SUPPLY_LABELS[outcome.enemySupply].toLowerCase()}`),
      document.createTextNode(' \u00b7 '),
      valueSpan('resupply-stage', `stage ${outcome.enemyStage} of ${stakes.enemyMaxStage}`),
      document.createTextNode(' \u00b7 '),
      valueSpan('resupply-advance', `${outcome.enemyAdvanceMetres} m`),
    )
    card.append(title, control, resupply)
    outcomes.append(card)
  }
  section.append(outcomes)
  section.append(createNote(
    'Projected from current Allied control, bounded to 0-100%; pp means percentage points. ' +
    'Enemy resupply shows only the known stage change from previous sector reports; ' +
    'it does not reveal hidden contacts or promise rewards.',
  ))
  return section
}
