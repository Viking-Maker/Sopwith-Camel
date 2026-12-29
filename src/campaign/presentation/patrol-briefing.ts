import type { Mission } from '../orders'
import { createBriefingMap, type BriefingMapData } from './briefing-map'
import { formatCampaignDate } from './campaign-date'
import './patrol-briefing.css'

/**
 * Read-only data supplied by mission generation for one patrol briefing.
 * Every string is rendered as literal text through textContent; blank or
 * missing optional values are omitted rather than filled in.
 */
export interface PatrolBriefingData {
  /** ISO calendar day, for example "1918-04-03". */
  readonly day: string
  readonly squadron: string
  readonly homeAirfield: string
  readonly sector: string
  readonly pilot: string
  readonly aircraftSerial: string
  readonly wingman?: string
  readonly objective: string
  readonly returnInstructions: string
  readonly knownThreats?: readonly string[]
  /** Optional campaign mission key; when supplied, renders the operational map. */
  readonly mission?: Mission
  /** Optional read-only map overrides (world geometry or mission parameters). */
  readonly map?: Omit<BriefingMapData, 'mission'>
}

function isPresent(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function createRow(labelText: string, valueText: string, field: string, labelId: string): HTMLDivElement {
  const row = document.createElement('div')
  row.className = 'patrol-briefing__row'
  row.dataset.field = `${field}-row`

  const label = document.createElement('dt')
  label.id = labelId
  label.className = 'patrol-briefing__label'
  label.textContent = labelText

  const value = document.createElement('dd')
  value.className = 'patrol-briefing__value'
  value.dataset.field = field
  value.textContent = valueText

  row.append(label, value)
  return row
}

let briefingSequence = 0

/**
 * Builds a read-only RAF patrol briefing for the campaign sheet. Objective
 * and return instructions come first, followed by only the particulars and
 * known threats supplied by the caller. The host owns Launch, Back and all
 * storage or navigation behaviour.
 */
export function createPatrolBriefing(data: PatrolBriefingData): HTMLElement {
  briefingSequence += 1
  const baseId = `patrol-briefing-${briefingSequence}`
  const titleId = `${baseId}-title`

  const wingman = isPresent(data.wingman) ? data.wingman : undefined
  const paired = wingman !== undefined

  const briefing = document.createElement('article')
  briefing.className = data.mission ? 'patrol-briefing patrol-briefing--with-map' : 'patrol-briefing'
  briefing.dataset.patrolType = paired ? 'paired' : 'solo'
  if (data.mission) briefing.dataset.mission = data.mission
  briefing.setAttribute('aria-labelledby', titleId)

  const letterhead = document.createElement('header')
  letterhead.className = 'patrol-briefing__letterhead'

  const heading = document.createElement('div')
  heading.className = 'patrol-briefing__heading'

  const kicker = document.createElement('p')
  kicker.className = 'patrol-briefing__kicker'
  kicker.textContent = 'Royal Air Force · Patrol orders'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'patrol-briefing__title'
  title.textContent = 'Patrol briefing'

  const patrolType = document.createElement('p')
  patrolType.className = 'patrol-briefing__patrol-type'
  patrolType.dataset.field = 'patrol-type'
  patrolType.textContent = paired ? 'Patrol with wingman' : 'Solo patrol'

  heading.append(kicker, title, patrolType)

  const roundel = document.createElement('span')
  roundel.className = 'patrol-briefing__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  letterhead.append(heading, roundel)
  briefing.append(letterhead)

  const orders = document.createElement('div')
  orders.className = 'patrol-briefing__orders'

  if (isPresent(data.objective)) {
    const objective = document.createElement('section')
    objective.className = 'patrol-briefing__order patrol-briefing__order--objective'
    objective.dataset.section = 'objective'
    const objectiveTitleId = `${baseId}-objective-title`
    objective.setAttribute('aria-labelledby', objectiveTitleId)

    const titleText = document.createElement('h3')
    titleText.id = objectiveTitleId
    titleText.className = 'patrol-briefing__section-title'
    titleText.textContent = 'Objective'

    const text = document.createElement('p')
    text.className = 'patrol-briefing__order-text'
    text.dataset.field = 'objective'
    text.textContent = data.objective

    objective.append(titleText, text)
    orders.append(objective)
  }

  if (isPresent(data.returnInstructions)) {
    const returning = document.createElement('section')
    returning.className = 'patrol-briefing__order patrol-briefing__order--return'
    returning.dataset.section = 'return'
    const returnTitleId = `${baseId}-return-title`
    returning.setAttribute('aria-labelledby', returnTitleId)

    const titleText = document.createElement('h3')
    titleText.id = returnTitleId
    titleText.className = 'patrol-briefing__section-title'
    titleText.textContent = 'Return instructions'

    const text = document.createElement('p')
    text.className = 'patrol-briefing__order-text'
    text.dataset.field = 'return-instructions'
    text.textContent = data.returnInstructions

    returning.append(titleText, text)
    orders.append(returning)
  }

  const contentHost = data.mission ? document.createElement('div') : briefing
  if (contentHost !== briefing) {
    contentHost.className = 'patrol-briefing__body'
    briefing.append(contentHost)
  }

  if (orders.childElementCount > 0) contentHost.append(orders)

  if (data.mission) {
    contentHost.append(
      createBriefingMap({
        mission: data.mission,
        sectorLabel: data.sector,
        homeAirfieldLabel: data.homeAirfield,
        ...data.map,
      }),
    )
  }

  const rows: { field: string; label: string; value: string }[] = []
  if (isPresent(data.day)) {
    rows.push({ field: 'date', label: 'Date', value: formatCampaignDate(data.day) })
  }
  if (isPresent(data.squadron)) {
    rows.push({ field: 'squadron', label: 'Squadron', value: data.squadron })
  }
  if (isPresent(data.homeAirfield)) {
    rows.push({ field: 'home-airfield', label: 'Home airfield', value: data.homeAirfield })
  }
  if (isPresent(data.sector)) {
    rows.push({ field: 'sector', label: 'Sector', value: data.sector })
  }
  if (isPresent(data.pilot)) {
    rows.push({ field: 'pilot', label: 'Assigned pilot', value: data.pilot })
  }
  if (isPresent(data.aircraftSerial)) {
    rows.push({ field: 'aircraft-serial', label: 'Aircraft', value: data.aircraftSerial })
  }
  if (wingman !== undefined) {
    rows.push({ field: 'wingman', label: 'Wingman', value: wingman })
  }

  if (rows.length > 0) {
    const particulars = document.createElement('section')
    particulars.className = 'patrol-briefing__particulars'
    particulars.dataset.section = 'particulars'
    const particularsTitleId = `${baseId}-particulars-title`
    particulars.setAttribute('aria-labelledby', particularsTitleId)

    const titleText = document.createElement('h3')
    titleText.id = particularsTitleId
    titleText.className = 'patrol-briefing__section-title'
    titleText.textContent = 'Patrol particulars'

    const ledger = document.createElement('dl')
    ledger.className = 'patrol-briefing__ledger'

    rows.forEach((row, index) => {
      ledger.append(createRow(row.label, row.value, row.field, `${baseId}-${index}-label`))
    })

    particulars.append(titleText, ledger)
    contentHost.append(particulars)
  }

  const threats = (data.knownThreats ?? []).filter(isPresent)
  if (threats.length > 0) {
    const section = document.createElement('section')
    section.className = 'patrol-briefing__threats'
    section.dataset.section = 'known-threats'
    const threatsTitleId = `${baseId}-threats-title`
    section.setAttribute('aria-labelledby', threatsTitleId)

    const titleText = document.createElement('h3')
    titleText.id = threatsTitleId
    titleText.className = 'patrol-briefing__section-title'
    titleText.textContent = 'Known threats'

    const list = document.createElement('ul')
    list.className = 'patrol-briefing__threat-list'

    for (const threat of threats) {
      const item = document.createElement('li')
      item.className = 'patrol-briefing__threat'
      item.dataset.field = 'known-threat'
      item.textContent = threat
      list.append(item)
    }

    section.append(titleText, list)
    contentHost.append(section)
  }

  return briefing
}
