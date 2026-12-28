import './assignment-notice.css'

export type AssignmentRole = 'player' | 'wingman'

/**
 * Already formatted display strings supplied by Headquarters. Every value is
 * rendered as literal text through `textContent`; nothing is interpreted.
 */
export interface AssignmentNoticeData {
  readonly name: string
  readonly rank: string
  readonly origin: string
  readonly squadron: string
  readonly date: string
  readonly age: number
  readonly role: AssignmentRole
  /**
   * Optional service name for the letterhead, for example "Royal Air Force"
   * or "Royal Flying Corps". Missing or blank values use the current 1918
   * campaign default, "Royal Air Force".
   */
  readonly serviceName?: string
}

const DEFAULT_SERVICE_NAME = 'Royal Air Force'

const ROLE_HEADINGS: Record<AssignmentRole, string> = {
  player: 'Report for duty',
  wingman: 'Replacement wingman assigned',
}

const DETAIL_ROWS: readonly {
  readonly field: string
  readonly label: string
  readonly read: (data: AssignmentNoticeData) => string
}[] = [
  { field: 'name', label: 'Name', read: data => data.name },
  { field: 'rank', label: 'Rank', read: data => data.rank },
  { field: 'age', label: 'Age', read: data => String(data.age) },
  { field: 'origin', label: 'Origin', read: data => data.origin },
  { field: 'squadron', label: 'Squadron', read: data => data.squadron },
  { field: 'date', label: 'Date', read: data => data.date },
]

let noticeSequence = 0

/**
 * Builds a compact, read-only personnel notice for the moment a pilot or a
 * replacement wingman joins a squadron. The notice has no choices, fields or
 * side effects; the surrounding screen owns confirmation and navigation.
 */
export function createAssignmentNotice(data: AssignmentNoticeData): HTMLElement {
  noticeSequence += 1
  const headingId = `assignment-notice-title-${noticeSequence}`

  const notice = document.createElement('article')
  notice.className = 'assignment-notice'
  notice.dataset.role = data.role
  notice.setAttribute('aria-labelledby', headingId)

  const letterhead = document.createElement('header')
  letterhead.className = 'assignment-notice__letterhead'

  const heading = document.createElement('div')
  heading.className = 'assignment-notice__heading'

  const serviceName = data.serviceName?.trim() || DEFAULT_SERVICE_NAME

  const kicker = document.createElement('p')
  kicker.className = 'assignment-notice__kicker'
  kicker.textContent = `${serviceName} · Headquarters`

  const title = document.createElement('h2')
  title.id = headingId
  title.className = 'assignment-notice__title'
  title.textContent = ROLE_HEADINGS[data.role]

  heading.append(kicker, title)

  const roundel = document.createElement('span')
  roundel.className = 'assignment-notice__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  letterhead.append(heading, roundel)

  const ledger = document.createElement('dl')
  ledger.className = 'assignment-notice__ledger'

  for (const row of DETAIL_ROWS) {
    const item = document.createElement('div')
    item.className = 'assignment-notice__row'
    item.dataset.field = row.field

    const label = document.createElement('dt')
    label.className = 'assignment-notice__label'
    label.textContent = row.label

    const value = document.createElement('dd')
    value.className = 'assignment-notice__value'
    value.textContent = row.read(data)

    item.append(label, value)
    ledger.append(item)
  }

  const footer = document.createElement('footer')
  footer.className = 'assignment-notice__footer'

  const stamp = document.createElement('span')
  stamp.className = 'assignment-notice__stamp'
  stamp.setAttribute('aria-hidden', 'true')
  stamp.textContent = 'Posted'

  const authority = document.createElement('span')
  authority.className = 'assignment-notice__authority'
  authority.textContent = 'By order of Headquarters'

  footer.append(stamp, authority)

  notice.append(letterhead, ledger, footer)
  return notice
}
