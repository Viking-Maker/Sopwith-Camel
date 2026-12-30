import { currentPilot, type Campaign } from '../campaign'
import { formatCampaignDate } from './campaign-date'
import { formatPilotName } from './pilot-name'
import './campaign-slot.css'

const MINIMUM_SLOT_ID_LENGTH = 6

export interface CampaignSlotSummary {
  readonly id: string
  readonly shortId: string
  readonly pilotName: string
  readonly squadronName: string
  readonly campaignDate: string
  readonly homeField: string
  readonly lastSortie: string
  readonly hasSorties: boolean
}

/**
 * Returns the shortest distinguishing prefixes for saved campaign slots.
 * Every result is at least six characters unless the identifier itself is
 * shorter; collisions, including one identifier being a prefix of another,
 * extend the displayed prefixes until every slot is distinct.
 */
export function shortSlotIds(ids: readonly string[]): string[] {
  const lengths = ids.map(id => Math.min(Math.max(MINIMUM_SLOT_ID_LENGTH, 1), id.length))
  for (let i = 0; i < ids.length; i++) {
    for (let j = 0; j < ids.length; j++) {
      if (i === j) continue
      const a = ids[i]!
      const b = ids[j]!
      let common = 0
      while (common < a.length && common < b.length && a[common] === b[common]) common += 1
      if (common < a.length) lengths[i] = Math.max(lengths[i]!, Math.min(a.length, common + 1))
    }
  }
  return ids.map((id, index) => id.slice(0, lengths[index]!))
}

function pilotName(campaign: Campaign): string {
  const name = formatPilotName(currentPilot(campaign).name)
  return name || 'Unknown pilot'
}

function lastSortie(campaign: Campaign): { label: string; hasSorties: boolean } {
  const last = campaign.history[campaign.history.length - 1]
  if (!last) return { label: 'No sorties yet', hasSorties: false }
  return { label: formatCampaignDate(last.date), hasSorties: true }
}

/** Builds a read-only summary for each saved campaign without mutating input. */
export function buildCampaignSlotSummaries(campaigns: readonly Campaign[]): CampaignSlotSummary[] {
  const shortIds = shortSlotIds(campaigns.map(campaign => campaign.id))
  return campaigns.map((campaign, index) => {
    const sortie = lastSortie(campaign)
    return {
      id: campaign.id,
      shortId: shortIds[index]!,
      pilotName: pilotName(campaign),
      squadronName: campaign.squadron.name,
      campaignDate: formatCampaignDate(campaign.date),
      homeField: campaign.battlefield.home,
      lastSortie: sortie.label,
      hasSorties: sortie.hasSorties,
    }
  })
}

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}

function createField(field: string, labelText: string, valueText: string): HTMLSpanElement {
  const wrapper = document.createElement('span')
  wrapper.className = 'campaign-slot__field'
  wrapper.dataset.field = field

  const label = document.createElement('span')
  label.className = 'campaign-slot__label'
  label.textContent = labelText

  const value = document.createElement('span')
  value.className = 'campaign-slot__value'
  value.dataset.value = field
  value.textContent = valueText

  wrapper.append(label, value)
  return wrapper
}

function createSlotButton(
  summary: CampaignSlotSummary,
  onOpen: () => void,
): HTMLButtonElement {
  const slot = document.createElement('button')
  slot.type = 'button'
  slot.className = 'campaign-slot'
  slot.dataset.slotId = summary.id
  slot.dataset.hasSorties = String(summary.hasSorties)
  slot.setAttribute(
    'aria-label',
    `${summary.pilotName} · ${summary.campaignDate} · ${summary.squadronName} · ${summary.homeField} · ${summary.lastSortie} · Slot ${summary.shortId}`,
  )
  slot.onclick = onOpen

  const head = document.createElement('span')
  head.className = 'campaign-slot__head'

  const pilot = textElement('span', 'campaign-slot__pilot', summary.pilotName)
  pilot.dataset.field = 'pilot-name'
  pilot.dataset.value = 'pilot-name'

  const id = createField('slot-id', 'Slot', summary.shortId)
  id.classList.add('campaign-slot__field--slot')

  head.append(pilot, id)

  const details = document.createElement('span')
  details.className = 'campaign-slot__details'
  details.append(
    createField('squadron', 'Squadron', summary.squadronName),
    createField('campaign-date', 'Campaign date', summary.campaignDate),
    createField('home-field', 'Home field', summary.homeField),
    createField('last-sortie', 'Last sortie', summary.lastSortie),
  )

  const lastSortieField = details.querySelector<HTMLElement>('[data-field="last-sortie"]')
  if (lastSortieField) lastSortieField.dataset.state = summary.hasSorties ? 'recorded' : 'empty'

  slot.append(head, details)
  return slot
}

/**
 * Renders the Continue Campaign slot picker. Each saved campaign has exactly
 * one button. The host owns loading, navigation and focus.
 */
export function createCampaignSlots(
  campaigns: readonly Campaign[],
  onOpen: (campaign: Campaign) => void,
): HTMLElement {
  const summaries = buildCampaignSlotSummaries(campaigns)
  const root = document.createElement('div')
  root.className = 'campaign-slots'

  const list = document.createElement('ol')
  list.className = 'campaign-slots__list'
  list.setAttribute('aria-label', 'Saved campaigns')

  summaries.forEach((summary, index) => {
    const item = document.createElement('li')
    item.className = 'campaign-slots__item'
    item.append(createSlotButton(summary, () => onOpen(campaigns[index]!)))
    list.append(item)
  })

  root.append(list)
  return root
}
