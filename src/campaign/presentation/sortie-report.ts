import type { Campaign, Outcome, Pilot } from '../campaign'
import { createAssignmentNotice } from './assignment-notice'
import { formatCampaignDate } from './campaign-date'
import './sortie-report.css'

/**
 * Read-only input for a post-sortie report. The campaign must be the committed
 * snapshot that already contains the outcome; nothing is written or generated.
 */
export interface SortieReportInput {
  readonly campaign: Campaign
  readonly outcomeId: string
  /** Already supplied mission result, shown separately from sortie details. */
  readonly objectiveResult?: string
  /** Explicit replacement recruit ID; never inferred by name or position. */
  readonly replacementPilotId?: string
}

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

function isPresent(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function pilotNameFor(pilot: Pilot | undefined): string {
  return pilot && isPresent(pilot.name) ? pilot.name : UNKNOWN_PILOT
}

function findReplacement(
  campaign: Campaign,
  outcome: Outcome,
  original: Pilot | undefined,
  replacementPilotId: string | undefined,
): Pilot | undefined {
  if (!original) return undefined
  if (outcome.fate !== 'killed' && outcome.fate !== 'captured') return undefined
  if (!isPresent(replacementPilotId)) return undefined

  const replacement = campaign.pilots.find(pilot => pilot.id === replacementPilotId)
  if (!replacement) return undefined
  if (replacement.id === outcome.pilotId) return undefined
  if (replacement.status !== 'active') return undefined
  if (replacement.role !== original.role) return undefined
  return replacement
}

let reportSequence = 0

/**
 * Builds one read-only post-sortie report from a committed campaign snapshot.
 * The outcome is looked up by ID and its original pilot is resolved by ID.
 * A DS03 posting is appended only for a valid, distinct, active replacement
 * of the same role after a death or capture. The host owns sequencing,
 * acknowledgement and navigation.
 */
export function createSortieReport(input: SortieReportInput): HTMLElement {
  reportSequence += 1
  const baseId = `sortie-report-${reportSequence}`
  const titleId = `${baseId}-title`

  const campaign = input.campaign
  const outcome = campaign.history.find(entry => entry.id === input.outcomeId)

  const report = document.createElement('article')
  report.className = 'sortie-report'
  report.dataset.state = outcome ? 'found' : 'missing'
  report.setAttribute('aria-labelledby', titleId)

  const letterhead = document.createElement('header')
  letterhead.className = 'sortie-report__letterhead'

  const heading = document.createElement('div')
  heading.className = 'sortie-report__heading'

  const kicker = document.createElement('p')
  kicker.className = 'sortie-report__kicker'
  kicker.textContent = 'Royal Air Force · Squadron records'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'sortie-report__title'
  title.textContent = 'Sortie report'

  heading.append(kicker, title)

  if (outcome) {
    const dateline = document.createElement('p')
    dateline.className = 'sortie-report__dateline'

    const squadron = document.createElement('span')
    squadron.className = 'sortie-report__squadron'
    squadron.dataset.field = 'squadron'
    squadron.textContent = campaign.squadron.name

    const separator = document.createElement('span')
    separator.className = 'sortie-report__separator'
    separator.setAttribute('aria-hidden', 'true')
    separator.textContent = '·'

    const date = document.createElement('time')
    date.className = 'sortie-report__date'
    date.dataset.field = 'date'
    date.textContent = formatCampaignDate(outcome.date)

    dateline.append(squadron, separator, date)
    heading.append(dateline)
  }

  const roundel = document.createElement('span')
  roundel.className = 'sortie-report__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  letterhead.append(heading, roundel)
  report.append(letterhead)

  if (!outcome) {
    const missing = document.createElement('p')
    missing.className = 'sortie-report__missing'
    missing.dataset.field = 'missing-outcome'
    missing.setAttribute('role', 'status')
    missing.textContent = 'Sortie record not found in the committed campaign.'
    report.append(missing)
    return report
  }

  report.dataset.outcomeId = outcome.id
  report.dataset.fate = outcome.fate
  report.dataset.condition = outcome.condition

  const originalPilot = campaign.pilots.find(pilot => pilot.id === outcome.pilotId)

  const summary = document.createElement('div')
  summary.className = 'sortie-report__summary'

  const pilotBlock = document.createElement('section')
  pilotBlock.className = 'sortie-report__block sortie-report__block--pilot'
  const pilotTitleId = `${baseId}-pilot-title`
  pilotBlock.setAttribute('aria-labelledby', pilotTitleId)

  const pilotTitle = document.createElement('h3')
  pilotTitle.id = pilotTitleId
  pilotTitle.className = 'sortie-report__block-title'
  pilotTitle.textContent = 'Pilot'

  const name = document.createElement('p')
  name.className = 'sortie-report__name'
  name.dataset.field = 'pilot-name'
  name.textContent = pilotNameFor(originalPilot)

  const pilotMeta = document.createElement('p')
  pilotMeta.className = 'sortie-report__meta'
  const pilotMetaLabel = document.createElement('span')
  pilotMetaLabel.className = 'sortie-report__meta-label'
  pilotMetaLabel.textContent = 'Pilot ID'
  const pilotId = document.createElement('strong')
  pilotId.className = 'sortie-report__meta-value'
  pilotId.dataset.field = 'pilot-id'
  pilotId.textContent = outcome.pilotId
  pilotMeta.append(pilotMetaLabel, pilotId)

  const fate = document.createElement('span')
  fate.className = 'sortie-report__badge sortie-report__badge--fate'
  fate.dataset.field = 'fate'
  fate.dataset.fate = outcome.fate
  fate.textContent = FATE_LABELS[outcome.fate] ?? outcome.fate

  pilotBlock.append(pilotTitle, name, pilotMeta, fate)

  const aircraftBlock = document.createElement('section')
  aircraftBlock.className = 'sortie-report__block sortie-report__block--aircraft'
  const aircraftTitleId = `${baseId}-aircraft-title`
  aircraftBlock.setAttribute('aria-labelledby', aircraftTitleId)

  const aircraftTitle = document.createElement('h3')
  aircraftTitle.id = aircraftTitleId
  aircraftTitle.className = 'sortie-report__block-title'
  aircraftTitle.textContent = 'Aircraft'

  const serial = document.createElement('p')
  serial.className = 'sortie-report__serial'
  serial.dataset.field = 'aircraft-serial'
  serial.textContent = outcome.aircraftId

  const condition = document.createElement('span')
  condition.className = 'sortie-report__badge sortie-report__badge--condition'
  condition.dataset.field = 'aircraft-condition'
  condition.dataset.condition = outcome.condition
  condition.textContent = CONDITION_LABELS[outcome.condition] ?? outcome.condition

  aircraftBlock.append(aircraftTitle, serial, condition)

  summary.append(pilotBlock, aircraftBlock)

  const stats = document.createElement('dl')
  stats.className = 'sortie-report__stats'

  const victoriesRow = document.createElement('div')
  victoriesRow.className = 'sortie-report__stat'
  const victoriesLabel = document.createElement('dt')
  victoriesLabel.className = 'sortie-report__stat-label'
  victoriesLabel.textContent = 'Confirmed victories'
  const victories = document.createElement('dd')
  victories.className = 'sortie-report__stat-value'
  victories.dataset.field = 'victories'
  victories.textContent = String(outcome.victories)
  victoriesRow.append(victoriesLabel, victories)
  stats.append(victoriesRow)

  summary.append(stats)
  report.append(summary)

  if (isPresent(input.objectiveResult)) {
    const objective = document.createElement('section')
    objective.className = 'sortie-report__objective'
    objective.dataset.section = 'objective-result'
    const objectiveTitleId = `${baseId}-objective-title`
    objective.setAttribute('aria-labelledby', objectiveTitleId)

    const objectiveTitle = document.createElement('h3')
    objectiveTitle.id = objectiveTitleId
    objectiveTitle.className = 'sortie-report__section-title'
    objectiveTitle.textContent = 'Objective result'

    const objectiveText = document.createElement('p')
    objectiveText.className = 'sortie-report__objective-text'
    objectiveText.dataset.field = 'objective-result'
    objectiveText.textContent = input.objectiveResult

    objective.append(objectiveTitle, objectiveText)
    report.append(objective)
  }

  const replacement = findReplacement(campaign, outcome, originalPilot, input.replacementPilotId)
  if (replacement) {
    const posting = createAssignmentNotice({
      role: replacement.role,
      name: replacement.name,
      rank: replacement.rank,
      origin: replacement.origin,
      squadron: campaign.squadron.name,
      date: formatCampaignDate(replacement.posted),
      age: replacement.age,
    })
    report.append(posting)
  }

  return report
}
