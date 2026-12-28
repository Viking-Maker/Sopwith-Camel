import './service-panel.css'
import { STEP_SECONDS } from '../../physics/flight'
import type { Facility, Interruption, Job, ServiceEvent } from '../../simulation/airfield'

export type ServicePanelState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working'; readonly job: Job; readonly facility: Facility }
  | { readonly kind: 'finished'; readonly event: ServiceEvent }

export interface ServicePanel {
  readonly element: HTMLElement
  update(state: ServicePanelState): void
}

const ACTION_LABELS: Record<Job['action']['kind'], string> = {
  repair: 'Repair',
  treat: 'Treat pilot',
  refuel: 'Refuel',
  rearm: 'Rearm',
  switch: 'Switch aircraft',
}

const INTERRUPTION_REASONS: Record<Interruption, string> = {
  'unknown-field': 'The airfield could not be found.',
  'wrong-pilot': 'The pilot is not assigned to that aircraft.',
  hostile: 'The airfield belongs to the enemy.',
  destroyed: 'The airfield was destroyed.',
  lost: 'The aircraft was lost.',
  'not-landed': 'The aircraft was no longer safely parked on the ground.',
  'not-stopped': 'The aircraft moved or powered up before the work finished.',
  'outside-zone': 'The aircraft was outside the airfield service area.',
  busy: 'The pilot was already occupied with another service.',
  unavailable: 'The requested aircraft was no longer available.',
  'not-needed': 'This service was not needed.',
  cancelled: 'The service was cancelled.',
  hit: 'The aircraft was hit during servicing.',
  'missing-flight': "The aircraft's flight status was unavailable.",
}

const DEFAULT_INTERRUPTION = 'The service was interrupted.'

function actionLabel(job: Job): string {
  return ACTION_LABELS[job.action.kind] ?? 'Service'
}

function targetId(job: Job): string | null {
  return job.action.kind === 'switch' ? job.action.targetId : null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function progressPercent(job: Job): number {
  if (!Number.isFinite(job.required) || job.required <= 0 || !Number.isFinite(job.work)) return 0
  return clamp((job.work / job.required) * 100, 0, 100)
}

function remainingSeconds(job: Job, facility: Facility): number | null {
  if (facility === 'destroyed') return null
  if (!Number.isFinite(job.required) || job.required <= 0 || !Number.isFinite(job.work)) return null
  const rate = facility === 'damaged' ? 0.5 : 1
  const worked = clamp(job.work, 0, job.required)
  const seconds = ((job.required - worked) / rate) * STEP_SECONDS
  return Math.max(0, Math.ceil(seconds - 1e-9))
}

function secondsText(seconds: number): string {
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'} remaining`
}

function completionText(event: ServiceEvent): string {
  switch (event.action.kind) {
    case 'repair':
      return `Repair completed for aircraft ${event.aircraftId}.`
    case 'treat':
      return `Pilot treatment completed for aircraft ${event.aircraftId}.`
    case 'refuel':
      return `Refuelling completed for aircraft ${event.aircraftId}.`
    case 'rearm':
      return `Rearming completed for aircraft ${event.aircraftId}.`
    case 'switch':
      return `Pilot switched to aircraft ${event.action.targetId}.`
  }
}

interface PanelView {
  readonly state: ServicePanelState['kind']
  readonly result: '' | 'completed' | 'interrupted'
  readonly facility: '' | Facility
  readonly status: string
  readonly message: string
  readonly showDetails: boolean
  readonly action: string
  readonly aircraft: string
  readonly showTarget: boolean
  readonly target: string
  readonly showProgress: boolean
  readonly percent: number
  readonly showRemaining: boolean
  readonly remaining: string
  readonly showSlowdown: boolean
  readonly slowdown: string
  readonly meterLabel: string
  readonly meterValueText: string
  readonly announcement: string
  readonly identity: string
}

function idleView(): PanelView {
  return {
    state: 'idle',
    result: '',
    facility: '',
    status: 'No service in progress.',
    message: '',
    showDetails: false,
    action: '',
    aircraft: '',
    showTarget: false,
    target: '',
    showProgress: false,
    percent: 0,
    showRemaining: false,
    remaining: '',
    showSlowdown: false,
    slowdown: '',
    meterLabel: 'Service progress',
    meterValueText: '',
    announcement: '',
    identity: 'idle',
  }
}

function workingView(job: Job, facility: Facility): PanelView {
  const action = actionLabel(job)
  const target = targetId(job)
  const rawPercent = progressPercent(job)
  const percent = rawPercent < 100 ? Math.min(99, Math.round(rawPercent)) : 100
  const destroyed = facility === 'destroyed'
  const damaged = facility === 'damaged'
  const remaining = remainingSeconds(job, facility)
  const remainingLine = remaining === null ? '' : secondsText(remaining)
  const slowdown = damaged ? 'Damaged airfield: work proceeds at half speed.' : ''
  const status = destroyed
    ? 'Airfield destroyed — service halted.'
    : damaged
      ? 'Service in progress at a damaged airfield.'
      : 'Service in progress.'
  const message = destroyed
    ? 'The airfield is destroyed; no further work can proceed.'
    : ''
  const valueText = destroyed
    ? `${percent}% complete. Service halted because the airfield is destroyed.`
    : remaining === null
      ? `${percent}% complete.`
      : `${percent}% complete. ${remainingLine}.${damaged ? ' Damaged airfield: work proceeds at half speed.' : ''}`
  const targetLine = target === null ? '' : ` Switch target: aircraft ${target}.`
  return {
    state: 'working',
    result: '',
    facility,
    status,
    message,
    showDetails: true,
    action,
    aircraft: job.aircraftId,
    showTarget: target !== null,
    target: target ?? '',
    showProgress: true,
    percent,
    showRemaining: remainingLine !== '',
    remaining: remainingLine,
    showSlowdown: damaged,
    slowdown,
    meterLabel: `${action} progress for aircraft ${job.aircraftId}`,
    meterValueText: valueText,
    announcement: destroyed ? status : `${action} in progress for aircraft ${job.aircraftId}.${targetLine}`,
    identity: ['working', job.pilotId, job.aircraftId, job.fieldId, job.action.kind, target ?? ''].join('|'),
  }
}

function finishedView(event: ServiceEvent): PanelView {
  const completed = event.result === 'completed'
  const action = actionLabel(event)
  const target = targetId(event)
  const reason = completed
    ? completionText(event)
    : (INTERRUPTION_REASONS[event.reason] ?? DEFAULT_INTERRUPTION)
  return {
    state: 'finished',
    result: event.result,
    facility: '',
    status: completed ? 'Service complete.' : 'Service interrupted.',
    message: reason,
    showDetails: true,
    action,
    aircraft: event.aircraftId,
    showTarget: target !== null,
    target: target ?? '',
    showProgress: false,
    percent: 0,
    showRemaining: false,
    remaining: '',
    showSlowdown: false,
    slowdown: '',
    meterLabel: 'Service progress',
    meterValueText: '',
    announcement: completed ? `Service complete. ${reason}` : `Service interrupted. ${reason}`,
    identity: [
      'finished',
      event.result,
      event.pilotId,
      event.aircraftId,
      event.fieldId,
      event.action.kind,
      target ?? '',
      completed ? '' : event.reason,
    ].join('|'),
  }
}

function viewFor(state: ServicePanelState): PanelView {
  switch (state.kind) {
    case 'idle':
      return idleView()
    case 'working':
      return workingView(state.job, state.facility)
    case 'finished':
      return finishedView(state.event)
  }
}

let panelSequence = 0

/**
 * Builds a read-only airfield service panel for the C12 airfield service.
 * Every update renders only the supplied snapshot or terminal event; the
 * panel never advances a clock, starts work or grants a benefit.
 */
export function createServicePanel(): ServicePanel {
  panelSequence += 1
  const titleId = `service-panel-title-${panelSequence}`

  const element = document.createElement('section')
  element.className = 'service-panel'
  element.setAttribute('aria-labelledby', titleId)
  element.dataset.state = 'idle'

  const letterhead = document.createElement('header')
  letterhead.className = 'service-panel__letterhead'

  const heading = document.createElement('div')
  heading.className = 'service-panel__heading'

  const kicker = document.createElement('p')
  kicker.className = 'service-panel__kicker'
  kicker.textContent = 'Royal Air Force · Aerodrome workshop'

  const title = document.createElement('h2')
  title.id = titleId
  title.className = 'service-panel__title'
  title.textContent = 'Airfield service'

  heading.append(kicker, title)

  const roundel = document.createElement('span')
  roundel.className = 'service-panel__roundel'
  roundel.setAttribute('aria-hidden', 'true')

  letterhead.append(heading, roundel)

  const body = document.createElement('div')
  body.className = 'service-panel__body'

  const status = document.createElement('p')
  status.className = 'service-panel__status'
  status.dataset.field = 'status'

  const details = document.createElement('dl')
  details.className = 'service-panel__details'
  details.dataset.field = 'details'
  details.hidden = true

  function detailRow(field: string, labelText: string): { row: HTMLDivElement; value: HTMLElement } {
    const row = document.createElement('div')
    row.className = 'service-panel__row'
    row.dataset.field = `${field}-row`

    const label = document.createElement('dt')
    label.className = 'service-panel__label'
    label.textContent = labelText

    const value = document.createElement('dd')
    value.className = 'service-panel__value'
    value.dataset.field = field

    row.append(label, value)
    details.append(row)
    return { row, value }
  }

  const action = detailRow('action', 'Action')
  const aircraft = detailRow('aircraft', 'Aircraft')
  const target = detailRow('target', 'Switch target')
  target.row.hidden = true

  const message = document.createElement('p')
  message.className = 'service-panel__message'
  message.dataset.field = 'message'
  message.hidden = true

  const progress = document.createElement('div')
  progress.className = 'service-panel__progress'
  progress.dataset.field = 'progress-group'
  progress.hidden = true

  const progressHead = document.createElement('div')
  progressHead.className = 'service-panel__progress-head'

  const progressLabel = document.createElement('span')
  progressLabel.className = 'service-panel__progress-label'
  progressLabel.textContent = 'Progress'

  const percent = document.createElement('span')
  percent.className = 'service-panel__percent'
  percent.dataset.field = 'percent'

  progressHead.append(progressLabel, percent)

  const meter = document.createElement('div')
  meter.className = 'service-panel__meter'
  meter.dataset.field = 'meter'
  meter.setAttribute('role', 'progressbar')
  meter.setAttribute('aria-label', 'Service progress')
  meter.setAttribute('aria-valuemin', '0')
  meter.setAttribute('aria-valuemax', '100')
  meter.setAttribute('aria-valuenow', '0')

  const fill = document.createElement('span')
  fill.className = 'service-panel__meter-fill'
  fill.dataset.field = 'fill'
  fill.setAttribute('aria-hidden', 'true')

  meter.append(fill)

  const remaining = document.createElement('p')
  remaining.className = 'service-panel__remaining'
  remaining.dataset.field = 'remaining'
  remaining.hidden = true

  const slowdown = document.createElement('p')
  slowdown.className = 'service-panel__slowdown'
  slowdown.dataset.field = 'slowdown'
  slowdown.hidden = true

  progress.append(progressHead, meter, remaining, slowdown)
  body.append(status, details, message, progress)

  const footer = document.createElement('footer')
  footer.className = 'service-panel__footer'

  const stamp = document.createElement('span')
  stamp.className = 'service-panel__stamp'
  stamp.setAttribute('aria-hidden', 'true')
  stamp.textContent = 'Workshop'

  const authority = document.createElement('span')
  authority.className = 'service-panel__authority'
  authority.textContent = 'By order of the aerodrome workshop'

  footer.append(stamp, authority)

  const announcement = document.createElement('p')
  announcement.className = 'service-panel__announcement'
  announcement.dataset.field = 'announcement'
  announcement.setAttribute('role', 'status')
  announcement.setAttribute('aria-live', 'polite')
  announcement.setAttribute('aria-atomic', 'true')

  element.append(letterhead, body, footer, announcement)

  let lastKey = ''

  function apply(view: PanelView): void {
    element.dataset.state = view.state
    if (view.result) element.dataset.result = view.result
    else delete element.dataset.result
    if (view.facility) element.dataset.facility = view.facility
    else delete element.dataset.facility

    status.textContent = view.status

    details.hidden = !view.showDetails
    action.value.textContent = view.action
    aircraft.value.textContent = view.aircraft
    target.row.hidden = !view.showTarget
    target.value.textContent = view.target

    message.hidden = view.message === ''
    message.textContent = view.message

    progress.hidden = !view.showProgress
    percent.textContent = `${view.percent}%`
    meter.setAttribute('aria-label', view.meterLabel)
    meter.setAttribute('aria-valuenow', String(view.percent))
    meter.setAttribute('aria-valuetext', view.meterValueText)
    fill.style.width = `${view.percent}%`

    remaining.hidden = !view.showRemaining
    remaining.textContent = view.remaining
    slowdown.hidden = !view.showSlowdown
    slowdown.textContent = view.slowdown

    if (announcement.textContent !== view.announcement) announcement.textContent = view.announcement
  }

  return {
    element,
    update(state) {
      const view = viewFor(state)
      const key = JSON.stringify([
        view.identity,
        view.state,
        view.result,
        view.facility,
        view.status,
        view.message,
        view.showDetails,
        view.action,
        view.aircraft,
        view.showTarget,
        view.target,
        view.showProgress,
        view.percent,
        view.showRemaining,
        view.remaining,
        view.showSlowdown,
        view.slowdown,
        view.meterLabel,
        view.meterValueText,
        view.announcement,
      ])
      if (key === lastKey) return
      lastKey = key
      apply(view)
    },
  }
}
