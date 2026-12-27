import { statusText, type DiagnosticsSnapshot } from '../../diagnostics/snapshot.ts'
import {
  createControllerSvgView,
  createTimingDialSvgView,
  type ConnectedController,
  type ControllerSvgView,
  type TimingDialSvgView,
} from './controller-svg.ts'
import {
  audioDetailText,
  audioTone,
  axisLabel,
  buttonLabel,
  clampAxis,
  clampUnit,
  controllerDetailText,
  controllerTone,
  errorSourceLabel,
  formatAxisValue,
  formatDiagnosticReport,
  formatFrameTiming,
  formatPercent,
  formatViewport,
  fullscreenDetailText,
  fullscreenTone,
  overallSnapshotTone,
  overallSummaryText,
  toneGlyph,
  webglDetailText,
  webglTone,
  type FixtureOption,
  type StatusTone,
} from './format.ts'
import {
  createDiagnosticsNavigation,
  type DiagnosticsNavigation,
  type NavAction,
} from './navigation.ts'

export interface DiagnosticsDashboardMeta {
  readonly simulated?: boolean
  readonly fixtureId?: string
  readonly fixtureLabel?: string
}

export interface DiagnosticsDashboardOptions {
  readonly container: HTMLElement
  readonly snapshot: DiagnosticsSnapshot
  readonly meta?: DiagnosticsDashboardMeta
  readonly fixtures?: readonly FixtureOption[]
  readonly initialReportOpen?: boolean
  readonly initialSafeFrame?: boolean
  readonly onSelectFixture?: (fixtureId: string) => void
  readonly onCopyReport?: (reportText: string) => Promise<boolean> | boolean
}

export interface DiagnosticsDashboard {
  readonly element: HTMLElement
  update(snapshot: DiagnosticsSnapshot, meta?: DiagnosticsDashboardMeta): void
  setReportOpen(open: boolean): void
  setSafeFrame(enabled: boolean): void
  dispatchNav(action: NavAction): boolean
  destroy(): void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function setTextIfChanged(node: Node, next: string, prev: string): string {
  if (next === prev) return prev
  const first = node.firstChild
  if (first && first.nodeType === 3 && !first.nextSibling) {
    first.nodeValue = next
  } else {
    node.textContent = next
  }
  return next
}

interface BadgeView {
  readonly root: HTMLSpanElement
  update(tone: StatusTone, label: string): void
}

function createBadgeView(initialTone: StatusTone, initialLabel: string, extraClass = ''): BadgeView {
  const suffix = extraClass ? ` ${extraClass}` : ''
  const root = el('span', `status-badge tone-${initialTone}${suffix}`)
  const glyph = el('span', 'status-glyph', toneGlyph(initialTone))
  glyph.setAttribute('aria-hidden', 'true')
  const text = el('span', 'status-text', initialLabel)
  root.append(glyph, text)

  let lastTone = initialTone
  let lastLabel = initialLabel

  return {
    root,
    update(tone, label) {
      if (tone !== lastTone) {
        lastTone = tone
        root.className = `status-badge tone-${tone}${suffix}`
        setTextIfChanged(glyph, toneGlyph(tone), '')
      }
      lastLabel = setTextIfChanged(text, label, lastLabel)
    },
  }
}

function createRoundelSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 320 80')
  svg.setAttribute('class', 'brand-roundel')
  svg.setAttribute('aria-hidden', 'true')

  const g = document.createElementNS(ns, 'g')
  g.setAttribute('fill', 'currentColor')

  const wingL = document.createElementNS(ns, 'g')
  wingL.setAttribute('id', 'diag-wing')
  for (const d of [
    'M128 22H2Q9 36 32 36H128Z',
    'M127 40H34Q48 53 68 53H130Z',
    'M131 57H71Q92 72 138 66Z',
  ]) {
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', d)
    wingL.append(p)
  }
  const wingR = document.createElementNS(ns, 'use')
  wingR.setAttribute('href', '#diag-wing')
  wingR.setAttribute('transform', 'translate(320 0) scale(-1 1)')

  const circles: { r: number; fill?: string }[] = [
    { r: 39 },
    { r: 36, fill: '#21364d' },
    { r: 24, fill: '#fff3d8' },
    { r: 12, fill: '#b73828' },
  ]
  g.append(wingL, wingR)
  for (const c of circles) {
    const circle = document.createElementNS(ns, 'circle')
    circle.setAttribute('cx', '160')
    circle.setAttribute('cy', '40')
    circle.setAttribute('r', String(c.r))
    if (c.fill) circle.setAttribute('fill', c.fill)
    g.append(circle)
  }
  svg.append(g)
  return svg
}

interface ErrorBannerItem {
  readonly li: HTMLLIElement
  readonly sourceEl: HTMLSpanElement
  readonly messageEl: HTMLSpanElement
  lastSource: string
  lastMessage: string
}

interface ErrorBannerView {
  readonly root: HTMLElement
  update(errors: DiagnosticsSnapshot['errors']): void
}

function createErrorBannerView(): ErrorBannerView {
  const root = el('section', 'error-banner')
  root.setAttribute('role', 'alert')
  root.setAttribute('aria-live', 'assertive')
  root.hidden = true

  const header = el('div', 'error-banner-header')
  const title = el('h2', 'error-banner-title')
  const glyph = el('span', 'status-glyph', '▲')
  glyph.setAttribute('aria-hidden', 'true')
  const titleText = document.createTextNode('')
  title.append(glyph, titleText)
  const hint = el('span', 'error-banner-hint', 'Screenshot-friendly alert · Recovery required')
  header.append(title, hint)

  const list = el('ul', 'error-list')
  root.append(header, list)

  const items: ErrorBannerItem[] = []
  let lastCount = -1

  return {
    root,
    update(errors) {
      const count = errors.length
      if (count === 0) {
        if (!root.hidden) root.hidden = true
        lastCount = 0
        return
      }
      if (root.hidden) root.hidden = false

      if (count !== lastCount) {
        lastCount = count
        titleText.nodeValue = ` ${count === 1 ? 'Active Error Detected' : `${count} Active Errors Detected`}`
      }

      for (let i = 0; i < count; i++) {
        const err = errors[i]!
        const srcText = errorSourceLabel(err.source)
        let entry = items[i]
        if (!entry) {
          const li = el('li', 'error-item')
          const sourceEl = el('span', 'error-source', srcText)
          const messageEl = el('span', 'error-message', err.message)
          li.append(sourceEl, messageEl)
          list.append(li)
          entry = { li, sourceEl, messageEl, lastSource: srcText, lastMessage: err.message }
          items.push(entry)
        } else {
          if (entry.li.hidden) entry.li.hidden = false
          entry.lastSource = setTextIfChanged(entry.sourceEl, srcText, entry.lastSource)
          entry.lastMessage = setTextIfChanged(entry.messageEl, err.message, entry.lastMessage)
        }
      }

      for (let i = count; i < items.length; i++) {
        const extra = items[i]!
        if (!extra.li.hidden) extra.li.hidden = true
      }
    },
  }
}

interface ActiveChipItem {
  readonly el: HTMLSpanElement
  lastText: string
  lastPressed: boolean
}

interface AxisMeterItem {
  readonly row: HTMLDivElement
  readonly nameEl: HTMLSpanElement
  readonly valueEl: HTMLSpanElement
  readonly fillEl: HTMLDivElement
  lastLabel: string
  lastFormatted: string
  lastScale: number
}

interface ButtonCellItem {
  readonly cell: HTMLDivElement
  readonly labelEl: HTMLSpanElement
  readonly valueEl: HTMLSpanElement
  lastLabel: string
  lastValueText: string
  lastState: 0 | 1 | 2
}

interface ControllerPanelView {
  readonly root: HTMLElement
  update(controller: DiagnosticsSnapshot['controller']): void
}

function createControllerPanelView(initialController: DiagnosticsSnapshot['controller']): ControllerPanelView {
  const initialTone = controllerTone(initialController)
  const panel = el('section', `instrument-card controller-panel tone-border-${initialTone}`)
  panel.setAttribute('aria-labelledby', 'diag-controller-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Controller & Input')
  heading.id = 'diag-controller-heading'
  const badge = createBadgeView(initialTone, statusText(initialController))
  header.append(heading, badge.root)

  const initialSub = controllerDetailText(initialController)
  const subline = el('p', 'card-subtitle', initialSub)
  panel.append(header, subline)

  // Offline / pending / unsupported / error plate (retained and toggled via hidden)
  const offlineView = el('div', `controller-offline tone-${initialTone}`)
  const offlineGlyph = el('div', 'offline-glyph', toneGlyph(initialTone))
  offlineGlyph.setAttribute('aria-hidden', 'true')
  const offlineTitle = el('p', 'offline-title', statusText(initialController))
  const offlineNote = el('p', 'offline-note')
  offlineView.append(offlineGlyph, offlineTitle, offlineNote)

  // Connected view (lazily created on first connected reading, then retained forever)
  let connectedView: HTMLDivElement | null = null
  let svgView: ControllerSvgView | null = null
  let activeBar: HTMLDivElement | null = null
  let activeNone: HTMLSpanElement | null = null
  let axesWrap: HTMLDivElement | null = null
  let btnGrid: HTMLDivElement | null = null
  const activeChips: ActiveChipItem[] = []
  const axisItems: AxisMeterItem[] = []
  const btnItems: ButtonCellItem[] = []

  function ensureConnectedView(controller: ConnectedController): void {
    if (connectedView) return
    connectedView = el('div', 'controller-connected-body')

    const stage = el('div', 'controller-stage')
    svgView = createControllerSvgView(controller)
    stage.append(svgView.element)

    activeBar = el('div', 'active-inputs-bar')
    activeBar.append(el('span', 'active-inputs-label', 'Active:'))
    activeNone = el('span', 'active-none', 'No buttons held')
    activeBar.append(activeNone)

    axesWrap = el('div', 'axes-grid')
    btnGrid = el('div', 'buttons-matrix')
    btnGrid.setAttribute('aria-label', 'Controller button values')

    connectedView.append(stage, activeBar, axesWrap, btnGrid)
    panel.append(connectedView)
  }

  let lastTone: StatusTone = initialTone
  let lastSubline = initialSub
  let lastStatus: DiagnosticsSnapshot['controller']['status'] | '' = ''
  let lastOfflineStatusText = ''
  let lastOfflineNote = ''
  let lastActiveCount = -1

  function updateConnectedBody(controller: ConnectedController): void {
    ensureConnectedView(controller)
    if (connectedView!.hidden) connectedView!.hidden = false
    if (!offlineView.hidden) offlineView.hidden = true

    svgView!.update(controller)

    const { mapping, axes, buttons } = controller

    // Active inputs bar (updated in place with zero intermediate array allocations)
    let activeCount = 0
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i]!
      if (!btn.pressed && !btn.touched && btn.value <= 0) continue

      const text = `${buttonLabel(i, mapping)} ${formatPercent(btn.value)}${btn.pressed ? ' · HELD' : ''}`
      let chip = activeChips[activeCount]
      if (!chip) {
        const span = el('span', `active-chip${btn.pressed ? ' is-pressed' : ''}`, text)
        activeBar!.append(span)
        chip = { el: span, lastText: text, lastPressed: btn.pressed }
        activeChips.push(chip)
      } else {
        if (chip.el.hidden) chip.el.hidden = false
        chip.lastText = setTextIfChanged(chip.el, text, chip.lastText)
        if (btn.pressed !== chip.lastPressed) {
          chip.lastPressed = btn.pressed
          chip.el.classList.toggle('is-pressed', btn.pressed)
        }
      }
      activeCount++
    }

    if (activeCount !== lastActiveCount) {
      lastActiveCount = activeCount
      activeNone!.hidden = activeCount > 0
      for (let i = activeCount; i < activeChips.length; i++) {
        const extra = activeChips[i]!
        if (!extra.el.hidden) extra.el.hidden = true
      }
    }

    // Axes meters (updated in place using GPU-friendly transform: scaleX)
    for (let i = 0; i < axes.length; i++) {
      const clamped = clampAxis(axes[i]!)
      const label = axisLabel(i, mapping)
      const formatted = formatAxisValue(clamped)
      const roundedScale = Math.round(clamped * 200) / 200

      let item = axisItems[i]
      if (!item) {
        const row = el('div', 'axis-meter')
        const meta = el('div', 'axis-meta')
        const nameEl = el('span', 'axis-name', label)
        const valueEl = el('span', 'axis-value', formatted)
        meta.append(nameEl, valueEl)
        const track = el('div', 'axis-track')
        const centerTick = el('div', 'axis-center-tick')
        const fillEl = el('div', 'axis-fill')
        fillEl.style.transform = `scaleX(${roundedScale})`
        track.append(centerTick, fillEl)
        row.append(meta, track)
        axesWrap!.append(row)
        item = {
          row,
          nameEl,
          valueEl,
          fillEl,
          lastLabel: label,
          lastFormatted: formatted,
          lastScale: roundedScale,
        }
        axisItems.push(item)
      } else {
        if (item.row.hidden) item.row.hidden = false
        item.lastLabel = setTextIfChanged(item.nameEl, label, item.lastLabel)
        item.lastFormatted = setTextIfChanged(item.valueEl, formatted, item.lastFormatted)
        if (roundedScale !== item.lastScale) {
          item.lastScale = roundedScale
          item.fillEl.style.transform = `scaleX(${roundedScale})`
        }
      }
    }
    for (let i = axes.length; i < axisItems.length; i++) {
      const extra = axisItems[i]!
      if (!extra.row.hidden) extra.row.hidden = true
    }

    // Button matrix (updated in place)
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i]!
      const label = buttonLabel(i, mapping)
      const valueText = formatPercent(clampUnit(btn.value))
      const state: 0 | 1 | 2 = btn.pressed ? 2 : btn.touched || btn.value > 0 ? 1 : 0

      let item = btnItems[i]
      if (!item) {
        const cell = el(
          'div',
          `btn-cell${state === 2 ? ' is-pressed' : state === 1 ? ' is-partial' : ''}`,
        )
        const labelEl = el('span', 'btn-cell-label', label)
        const valueEl = el('span', 'btn-cell-value', valueText)
        cell.append(labelEl, valueEl)
        btnGrid!.append(cell)
        item = { cell, labelEl, valueEl, lastLabel: label, lastValueText: valueText, lastState: state }
        btnItems.push(item)
      } else {
        if (item.cell.hidden) item.cell.hidden = false
        item.lastLabel = setTextIfChanged(item.labelEl, label, item.lastLabel)
        item.lastValueText = setTextIfChanged(item.valueEl, valueText, item.lastValueText)
        if (state !== item.lastState) {
          item.lastState = state
          item.cell.classList.toggle('is-pressed', state === 2)
          item.cell.classList.toggle('is-partial', state === 1)
        }
      }
    }
    for (let i = buttons.length; i < btnItems.length; i++) {
      const extra = btnItems[i]!
      if (!extra.cell.hidden) extra.cell.hidden = true
    }
  }

  panel.append(offlineView)

  function update(controller: DiagnosticsSnapshot['controller']): void {
    const tone = controllerTone(controller)
    const status = statusText(controller)
    const sub = controllerDetailText(controller)

    if (tone !== lastTone) {
      panel.classList.remove(`tone-border-${lastTone}`)
      panel.classList.add(`tone-border-${tone}`)
      offlineView.className = `controller-offline tone-${tone}`
      setTextIfChanged(offlineGlyph, toneGlyph(tone), toneGlyph(lastTone))
      lastTone = tone
    }

    badge.update(tone, status)
    lastSubline = setTextIfChanged(subline, sub, lastSubline)

    if (controller.status === 'connected') {
      lastStatus = 'connected'
      updateConnectedBody(controller)
      return
    }

    if (connectedView && !connectedView.hidden) connectedView.hidden = true
    if (offlineView.hidden) offlineView.hidden = false
    lastOfflineStatusText = setTextIfChanged(offlineTitle, status, lastOfflineStatusText)

    const note =
      controller.status === 'disconnected'
        ? 'No analog stick or button values are active. Connect an Xbox controller or switch fixture state to inspect inputs.'
        : controller.status === 'pending'
          ? 'Awaiting first controller reading.'
          : 'Input inspection is unavailable in this environment.'
    if (controller.status !== lastStatus || note !== lastOfflineNote) {
      lastStatus = controller.status
      lastOfflineNote = setTextIfChanged(offlineNote, note, lastOfflineNote)
    }
  }

  update(initialController)
  return { root: panel, update }
}

interface TimingPanelView {
  readonly root: HTMLElement
  update(frameTiming: DiagnosticsSnapshot['frameTiming']): void
}

function createTimingPanelView(initialTiming: DiagnosticsSnapshot['frameTiming']): TimingPanelView {
  const initial = formatFrameTiming(initialTiming)
  const panel = el('section', `instrument-card timing-panel tone-border-${initial.tone}`)
  panel.setAttribute('aria-labelledby', 'diag-timing-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Frame Rate & Timing')
  heading.id = 'diag-timing-heading'
  const badge = createBadgeView(initial.tone, initial.label)
  header.append(heading, badge.root)

  const body = el('div', 'timing-body')

  const dialWrap = el('div', 'dial-wrap')
  const dialView: TimingDialSvgView = createTimingDialSvgView(initial.fps, initial.measured, initial.tone)
  const readout = el('div', 'dial-readout')
  const fpsEl = el('span', `dial-fps${initial.measured ? '' : ' is-unmeasured'}`, initial.fpsText)
  const unitEl = el('span', 'dial-unit', initial.measured ? 'FPS' : 'UNMEASURED')
  readout.append(fpsEl, unitEl)
  dialWrap.append(dialView.element, readout)

  const stats = el('div', 'timing-stats')
  const metricLabels = ['Median', '95th pct', 'Samples', 'Stalls'] as const
  const tiles = metricLabels.map((label) => {
    const box = el('div', 'metric-tile')
    const valEl = el('span', 'metric-value', '—')
    box.append(el('span', 'metric-label', label), valEl)
    stats.append(box)
    return { box, valEl, lastVal: '—' }
  })

  const noteBox = el('div', `timing-note tone-${initial.tone}`)
  const noteTitle = el('p', 'timing-note-title')
  const noteCopy = el('p', 'timing-note-copy')
  noteBox.append(noteTitle, noteCopy)
  stats.append(noteBox)

  body.append(dialWrap, stats)
  panel.append(header, body)

  let lastTone: StatusTone = initial.tone
  let lastMeasured: boolean | null = null
  let lastFpsText = initial.fpsText
  let lastUnitText = initial.measured ? 'FPS' : 'UNMEASURED'
  let lastNoteTitle = ''
  let lastNoteCopy = ''

  function update(frameTiming: DiagnosticsSnapshot['frameTiming']): void {
    const timing = formatFrameTiming(frameTiming)

    if (timing.tone !== lastTone) {
      panel.classList.remove(`tone-border-${lastTone}`)
      panel.classList.add(`tone-border-${timing.tone}`)
      noteBox.className = `timing-note tone-${timing.tone}`
      lastTone = timing.tone
    }

    badge.update(timing.tone, timing.label)
    dialView.update(timing.fps, timing.measured, timing.tone)
    lastFpsText = setTextIfChanged(fpsEl, timing.fpsText, lastFpsText)

    const unit = timing.measured ? 'FPS' : 'UNMEASURED'
    lastUnitText = setTextIfChanged(unitEl, unit, lastUnitText)

    if (timing.measured !== lastMeasured) {
      lastMeasured = timing.measured
      fpsEl.classList.toggle('is-unmeasured', !timing.measured)
      for (const tile of tiles) {
        tile.box.hidden = !timing.measured
      }
      noteBox.hidden = timing.measured
    }

    if (timing.measured) {
      const vals = [
        timing.medianText ?? '—',
        timing.p95Text ?? '—',
        timing.samplesText ?? '—',
        timing.stallsText ?? '—',
      ] as const
      for (let i = 0; i < 4; i++) {
        const tile = tiles[i]!
        tile.lastVal = setTextIfChanged(tile.valEl, vals[i]!, tile.lastVal)
      }
    } else {
      const titleText =
        frameTiming.status === 'pending'
          ? 'Benchmark Not Yet Run'
          : frameTiming.status === 'unsupported'
            ? 'Benchmark Unavailable'
            : 'Benchmark Interrupted'
      lastNoteTitle = setTextIfChanged(noteTitle, titleText, lastNoteTitle)
      lastNoteCopy = setTextIfChanged(noteCopy, timing.detail, lastNoteCopy)
    }
  }

  update(initialTiming)
  return { root: panel, update }
}

interface CapabilityCardView {
  readonly root: HTMLElement
  update(tone: StatusTone, label: string, detail: string): void
}

function createCapabilityCardView(
  id: string,
  title: string,
  initialTone: StatusTone,
  initialLabel: string,
  initialDetail: string,
): CapabilityCardView {
  const card = el('section', `instrument-card capability-card tone-border-${initialTone}`)
  card.setAttribute('aria-labelledby', id)

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', title)
  heading.id = id
  header.append(heading)

  const badge = createBadgeView(initialTone, initialLabel, 'capability-badge')
  const copy = el('p', 'capability-detail', initialDetail)
  card.append(header, badge.root, copy)

  let lastTone = initialTone
  let lastDetail = initialDetail

  return {
    root: card,
    update(tone, label, detail) {
      if (tone !== lastTone) {
        card.classList.remove(`tone-border-${lastTone}`)
        card.classList.add(`tone-border-${tone}`)
        lastTone = tone
      }
      badge.update(tone, label)
      lastDetail = setTextIfChanged(copy, detail, lastDetail)
    },
  }
}

interface ViewportCardView {
  readonly root: HTMLElement
  update(viewport: DiagnosticsSnapshot['viewport']): void
}

function createViewportCardView(initialViewport: DiagnosticsSnapshot['viewport']): ViewportCardView {
  const initial = formatViewport(initialViewport)
  const card = el('section', 'instrument-card capability-card tone-border-ok')
  card.setAttribute('aria-labelledby', 'diag-viewport-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Display & Viewport')
  heading.id = 'diag-viewport-heading'
  const badge = createBadgeView('ok', `${initial.orientation} · ${initial.aspectText}`)
  header.append(heading, badge.root)

  const primary = el('p', 'viewport-primary', initial.cssText)
  const initialMeta = `${initial.pixelRatioText} · Backing ${initial.backingText}`
  const meta = el('p', 'capability-detail', initialMeta)
  card.append(header, primary, meta)

  let lastPrimary = initial.cssText
  let lastMeta = initialMeta
  let lastW = initialViewport.width
  let lastH = initialViewport.height
  let lastDpr = initialViewport.pixelRatio

  return {
    root: card,
    update(viewport) {
      if (viewport.width === lastW && viewport.height === lastH && viewport.pixelRatio === lastDpr) {
        return
      }
      lastW = viewport.width
      lastH = viewport.height
      lastDpr = viewport.pixelRatio
      const vp = formatViewport(viewport)
      badge.update('ok', `${vp.orientation} · ${vp.aspectText}`)
      lastPrimary = setTextIfChanged(primary, vp.cssText, lastPrimary)
      lastMeta = setTextIfChanged(meta, `${vp.pixelRatioText} · Backing ${vp.backingText}`, lastMeta)
    },
  }
}

interface ReportCellRef {
  readonly cell: HTMLDivElement
  readonly valueEl: HTMLSpanElement
  lastValue: string
  lastTone: StatusTone
}

interface ReportSheetView {
  readonly overlay: HTMLDivElement
  readonly closeBtn: HTMLButtonElement
  update(snapshot: DiagnosticsSnapshot, meta: DiagnosticsDashboardMeta): void
  setVisible(visible: boolean): void
  resetFreeze(): void
}

function createReportSheetView(
  initialSnapshot: DiagnosticsSnapshot,
  initialMeta: DiagnosticsDashboardMeta,
  onClose: () => void,
  onCopy?: (text: string) => Promise<boolean> | boolean,
): ReportSheetView {
  const overlay = el('div', 'report-overlay')
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-labelledby', 'diag-report-title')
  overlay.hidden = true

  const sheet = el('div', 'report-sheet')
  const header = el('div', 'report-header')
  const titleBlock = el('div', 'report-title-block')
  const title = el('h2', 'report-title', 'Diagnostic Report')
  title.id = 'diag-report-title'
  const subtitle = el('p', 'report-subtitle')
  titleBlock.append(title, subtitle)

  const actions = el('div', 'report-actions')
  const copyFeedback = el('span', 'copy-feedback')
  copyFeedback.setAttribute('role', 'status')
  copyFeedback.setAttribute('aria-live', 'polite')

  let frozen = false
  let displayedReportText = ''
  let latestSnapshot = initialSnapshot
  let latestMeta = initialMeta
  let lastSubtitle = ''
  let copyRequestSeq = 0

  const freezeBtn = el('button', 'brass-btn report-freeze-btn')
  freezeBtn.type = 'button'
  freezeBtn.dataset.navItem = ''
  freezeBtn.setAttribute('aria-pressed', 'false')
  freezeBtn.textContent = 'Freeze'
  freezeBtn.addEventListener('click', () => {
    frozen = !frozen
    freezeBtn.setAttribute('aria-pressed', String(frozen))
    freezeBtn.classList.toggle('is-active', frozen)
    freezeBtn.textContent = frozen ? 'Resume Live' : 'Freeze'
    updateSubtitle(latestMeta)
    if (!frozen) {
      applySnapshot(latestSnapshot, latestMeta)
    }
  })
  actions.append(freezeBtn)

  if (onCopy) {
    const copyBtn = el('button', 'brass-btn')
    copyBtn.type = 'button'
    copyBtn.dataset.navItem = ''
    copyBtn.textContent = 'Copy Text'
    copyBtn.addEventListener('click', () => {
      const seq = ++copyRequestSeq
      Promise.resolve(onCopy(displayedReportText))
        .then((ok) => {
          if (seq !== copyRequestSeq) return
          copyFeedback.textContent = ok
            ? 'Copied to clipboard.'
            : 'Clipboard unavailable — capture a screenshot.'
        })
        .catch(() => {
          if (seq !== copyRequestSeq) return
          copyFeedback.textContent = 'Clipboard unavailable — capture a screenshot.'
        })
    })
    actions.append(copyBtn)
  }

  const closeBtn = el('button', 'brass-btn brass-btn-primary')
  closeBtn.type = 'button'
  closeBtn.dataset.navItem = ''
  closeBtn.textContent = 'Close (B / Esc)'
  closeBtn.addEventListener('click', onClose)
  actions.append(closeBtn)

  header.append(titleBlock, actions)

  const summaryGrid = el('div', 'report-grid')
  const cellLabels = [
    'Build ID',
    'Source',
    'Controller',
    'Viewport',
    'WebGL 2',
    'Frame Timing',
    'Audio',
    'Fullscreen',
  ] as const
  const cells: ReportCellRef[] = cellLabels.map((label) => {
    const cell = el('div', 'report-cell tone-border-ok')
    const valueEl = el('span', 'report-cell-value')
    cell.append(el('span', 'report-cell-label', label), valueEl)
    summaryGrid.append(cell)
    return { cell, valueEl, lastValue: '', lastTone: 'ok' }
  })

  const preWrap = el('div', 'report-pre-wrap')
  const pre = el('pre', 'report-pre')
  pre.setAttribute('aria-label', 'Sanitized diagnostic report text')
  preWrap.append(pre)

  sheet.append(header, copyFeedback, summaryGrid, preWrap)
  overlay.append(sheet)

  function updateSubtitle(meta: DiagnosticsDashboardMeta): void {
    const base = meta.simulated
      ? 'Screenshot-friendly summary · Simulated fixture data · Safe to share'
      : 'Screenshot-friendly summary · Sanitized (no hardware IDs or URLs)'
    const next = frozen ? `${base} · Snapshot frozen for capture` : base
    lastSubtitle = setTextIfChanged(subtitle, next, lastSubtitle)
  }

  function applySnapshot(snapshot: DiagnosticsSnapshot, meta: DiagnosticsDashboardMeta): void {
    updateSubtitle(meta)

    const vp = formatViewport(snapshot.viewport)
    const timing = formatFrameTiming(snapshot.frameTiming)
    const rows: readonly [string, StatusTone][] = [
      [snapshot.buildId, 'ok'],
      [meta.simulated ? 'Simulated Fixture' : 'Live Telemetry', meta.simulated ? 'warn' : 'ok'],
      [statusText(snapshot.controller), controllerTone(snapshot.controller)],
      [`${vp.cssText} (${vp.pixelRatioText})`, 'ok'],
      [statusText(snapshot.webgl2), webglTone(snapshot.webgl2)],
      [timing.label, timing.tone],
      [statusText(snapshot.audio), audioTone(snapshot.audio)],
      [statusText(snapshot.fullscreen), fullscreenTone(snapshot.fullscreen)],
    ]

    for (let i = 0; i < cells.length; i++) {
      const ref = cells[i]!
      const [val, tone] = rows[i]!
      ref.lastValue = setTextIfChanged(ref.valueEl, val, ref.lastValue)
      if (tone !== ref.lastTone) {
        ref.cell.classList.remove(`tone-border-${ref.lastTone}`)
        ref.cell.classList.add(`tone-border-${tone}`)
        ref.lastTone = tone
      }
    }

    const reportText = formatDiagnosticReport(snapshot, {
      simulated: meta.simulated,
      fixtureName: meta.fixtureLabel ?? meta.fixtureId,
    })
    displayedReportText = setTextIfChanged(pre, reportText, displayedReportText)
  }

  return {
    overlay,
    closeBtn,
    update(snapshot, meta) {
      latestSnapshot = snapshot
      latestMeta = meta
      if (frozen) return
      applySnapshot(snapshot, meta)
    },
    setVisible(visible) {
      overlay.hidden = !visible
      if (visible) {
        applySnapshot(latestSnapshot, latestMeta)
      }
    },
    resetFreeze() {
      if (!frozen) return
      frozen = false
      freezeBtn.setAttribute('aria-pressed', 'false')
      freezeBtn.classList.remove('is-active')
      freezeBtn.textContent = 'Freeze'
    },
  }
}

function sameMeta(a: DiagnosticsDashboardMeta, b: DiagnosticsDashboardMeta): boolean {
  return (
    Boolean(a.simulated) === Boolean(b.simulated) &&
    a.fixtureId === b.fixtureId &&
    a.fixtureLabel === b.fixtureLabel
  )
}

export function createDiagnosticsDashboard(options: DiagnosticsDashboardOptions): DiagnosticsDashboard {
  const {
    container,
    fixtures,
    onSelectFixture,
    onCopyReport,
  } = options

  let currentSnapshot = options.snapshot
  let currentMeta: DiagnosticsDashboardMeta = options.meta ?? {}
  let reportOpen = Boolean(options.initialReportOpen)
  let safeFrameEnabled = Boolean(options.initialSafeFrame)
  let lastTriggerBeforeReport: HTMLElement | null = null

  const root = el('div', 'diagnostics-app')

  // Safe-margin visual guide overlay (optional toggle for Fire TV / phone notch checks)
  const safeFrameOverlay = el('div', 'safe-frame-overlay')
  safeFrameOverlay.setAttribute('aria-hidden', 'true')
  safeFrameOverlay.hidden = !safeFrameEnabled
  safeFrameOverlay.append(
    el('span', 'safe-frame-tag safe-frame-top', 'TV OVERSCAN SAFE MARGIN · 5%'),
    el('span', 'safe-frame-tag safe-frame-bottom', 'SAFE ACTION BOUNDARY'),
  )

  // Header
  const header = el('header', 'diag-header')
  const brand = el('div', 'diag-brand')
  brand.append(createRoundelSvg())
  const brandText = el('div', 'diag-brand-text')
  brandText.append(
    el('h1', 'diag-title', 'Sopwith Camel'),
    el('p', 'diag-subtitle', 'Preflight Diagnostics Instrument Panel'),
  )
  brand.append(brandText)

  const headerBadges = el('div', 'diag-header-badges')
  const simulatedBadge = el('span', 'simulated-badge', 'SIMULATED FIXTURE')
  const overallBadgeWrap = el('div', 'overall-badge-wrap')
  const overallBadge = createBadgeView(
    overallSnapshotTone(currentSnapshot),
    overallSummaryText(currentSnapshot),
    'overall-badge',
  )
  overallBadgeWrap.append(overallBadge.root)

  const buildPlate = el('div', 'build-plate')
  const buildValueEl = el('span', 'build-value', currentSnapshot.buildId)
  buildPlate.append(el('span', 'build-label', 'BUILD'), buildValueEl)
  headerBadges.append(simulatedBadge, overallBadgeWrap, buildPlate)
  header.append(brand, headerBadges)

  // Control / fixture selector bar
  const toolbar = el('nav', 'diag-toolbar')
  toolbar.setAttribute('aria-label', 'Diagnostics controls and fixture selector')

  const fixtureButtons = new Map<string, HTMLButtonElement>()
  if (fixtures && fixtures.length > 0) {
    const group = el('div', 'fixture-group')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', 'Diagnostic fixture presets')
    for (const fx of fixtures) {
      const btn = el('button', `fixture-btn tone-${fx.tone}`)
      btn.type = 'button'
      btn.dataset.navItem = ''
      btn.dataset.fixtureId = fx.id
      btn.title = fx.description
      const glyph = el('span', 'status-glyph', toneGlyph(fx.tone))
      glyph.setAttribute('aria-hidden', 'true')
      btn.append(glyph, el('span', 'fixture-btn-label', fx.shortLabel))
      btn.addEventListener('click', () => {
        onSelectFixture?.(fx.id)
      })
      fixtureButtons.set(fx.id, btn)
      group.append(btn)
    }
    toolbar.append(group)
  }

  const utilGroup = el('div', 'utility-group')
  const safeFrameBtn = el('button', 'brass-btn utility-btn')
  safeFrameBtn.type = 'button'
  safeFrameBtn.dataset.navItem = ''
  safeFrameBtn.textContent = 'Safe Frame'
  safeFrameBtn.addEventListener('click', () => setSafeFrame(!safeFrameEnabled))

  const reportBtn = el('button', 'brass-btn brass-btn-primary utility-btn')
  reportBtn.type = 'button'
  reportBtn.dataset.navItem = ''
  reportBtn.textContent = 'Report'
  reportBtn.addEventListener('click', () => setReportOpen(!reportOpen))

  utilGroup.append(safeFrameBtn, reportBtn)
  toolbar.append(utilGroup)

  // Retained snapshot body panels (updated in place without rebuilding DOM or losing focus)
  const alertSlot = el('div', 'alert-slot')
  const errorBanner = createErrorBannerView()
  alertSlot.append(errorBanner.root)

  const mainGrid = el('main', 'diag-grid')
  const leftCol = el('div', 'diag-col diag-col-left')
  const controllerPanel = createControllerPanelView(currentSnapshot.controller)
  leftCol.append(controllerPanel.root)

  const rightCol = el('div', 'diag-col diag-col-right')
  const timingPanel = createTimingPanelView(currentSnapshot.frameTiming)

  const capGrid = el('div', 'capabilities-grid')
  const webglCard = createCapabilityCardView(
    'diag-webgl-heading',
    'Graphics / WebGL 2',
    webglTone(currentSnapshot.webgl2),
    statusText(currentSnapshot.webgl2),
    webglDetailText(currentSnapshot.webgl2),
  )
  const viewportCard = createViewportCardView(currentSnapshot.viewport)
  const audioCard = createCapabilityCardView(
    'diag-audio-heading',
    'Audio Output',
    audioTone(currentSnapshot.audio),
    statusText(currentSnapshot.audio),
    audioDetailText(currentSnapshot.audio),
  )
  const fullscreenCard = createCapabilityCardView(
    'diag-fullscreen-heading',
    'Fullscreen',
    fullscreenTone(currentSnapshot.fullscreen),
    statusText(currentSnapshot.fullscreen),
    fullscreenDetailText(currentSnapshot.fullscreen),
  )
  capGrid.append(webglCard.root, viewportCard.root, audioCard.root, fullscreenCard.root)

  const buildCard = el('section', 'instrument-card build-card tone-border-ok')
  buildCard.setAttribute('aria-labelledby', 'diag-build-heading')
  const bHeader = el('div', 'card-header')
  const bTitle = el('h2', 'card-title', 'Build & Diagnostics Status')
  bTitle.id = 'diag-build-heading'
  const buildStatusBadge = createBadgeView('ok', '0 Errors')
  bHeader.append(bTitle, buildStatusBadge.root)
  const bMeta = el('div', 'build-card-meta')
  const buildCardRow1 = el('div', 'build-meta-row')
  const buildCardBuildVal = el('span', 'build-meta-val', currentSnapshot.buildId)
  buildCardRow1.append(el('span', 'build-meta-key', 'Build ID'), buildCardBuildVal)
  const buildCardRow2 = el('div', 'build-meta-row')
  const buildCardTelemetryVal = el('span', 'build-meta-val')
  buildCardRow2.append(el('span', 'build-meta-key', 'Telemetry'), buildCardTelemetryVal)
  bMeta.append(buildCardRow1, buildCardRow2)
  buildCard.append(bHeader, bMeta)

  rightCol.append(timingPanel.root, capGrid, buildCard)
  mainGrid.append(leftCol, rightCol)

  const reportSlot = el('div', 'report-slot')
  let reportView: ReportSheetView | null = null

  // Footer controller legend
  const footer = el('footer', 'diag-footer')
  const legendItems: [string, string][] = [
    ['D-Pad / Arrows', 'Navigate'],
    ['A / Enter', 'Select'],
    ['B / Esc', 'Close Report'],
    ['R', 'Report'],
    ['F', 'Safe Frame'],
  ]
  const legend = el('div', 'controller-legend')
  for (const [key, label] of legendItems) {
    const pair = el('span', 'legend-item')
    pair.append(el('kbd', 'legend-key', key), el('span', 'legend-label', label))
    legend.append(pair)
  }
  const sourceNote = el('span', 'footer-source-note')
  footer.append(legend, sourceNote)

  root.append(safeFrameOverlay, header, toolbar, alertSlot, mainGrid, footer, reportSlot)
  container.replaceChildren(root)

  const navigation: DiagnosticsNavigation = createDiagnosticsNavigation({
    root,
    onBack: () => {
      if (reportOpen) setReportOpen(false)
    },
    onToggleReport: () => setReportOpen(!reportOpen),
    onToggleSafeFrame: () => setSafeFrame(!safeFrameEnabled),
  })

  // Cached header/footer state for O(1) no-op updates
  let lastSimulated: boolean | null = null
  let lastBuildId = currentSnapshot.buildId
  let lastFixtureId: string | undefined | null = null
  let lastSafeFrame: boolean | null = null
  let lastReportOpen: boolean | null = null
  let lastSourceNote = ''
  let lastErrorCount = -1
  let lastBuildCardId = currentSnapshot.buildId
  let lastTelemetryLabel = ''

  function ensureReportView(): ReportSheetView {
    if (!reportView) {
      reportView = createReportSheetView(
        currentSnapshot,
        currentMeta,
        () => setReportOpen(false),
        onCopyReport,
      )
      reportSlot.append(reportView.overlay)
    }
    return reportView
  }

  function renderHeaderState(): void {
    const simulated = Boolean(currentMeta.simulated)
    if (simulated !== lastSimulated) {
      lastSimulated = simulated
      simulatedBadge.hidden = !simulated
    }

    overallBadge.update(overallSnapshotTone(currentSnapshot), overallSummaryText(currentSnapshot))

    lastBuildId = setTextIfChanged(buildValueEl, currentSnapshot.buildId, lastBuildId)

    if (currentMeta.fixtureId !== lastFixtureId) {
      lastFixtureId = currentMeta.fixtureId
      for (const [id, btn] of fixtureButtons.entries()) {
        const selected = currentMeta.fixtureId === id
        btn.setAttribute('aria-pressed', String(selected))
        btn.classList.toggle('is-active', selected)
      }
    }

    if (safeFrameEnabled !== lastSafeFrame) {
      lastSafeFrame = safeFrameEnabled
      safeFrameBtn.setAttribute('aria-pressed', String(safeFrameEnabled))
      safeFrameBtn.classList.toggle('is-active', safeFrameEnabled)
    }

    if (reportOpen !== lastReportOpen) {
      lastReportOpen = reportOpen
      reportBtn.setAttribute('aria-expanded', String(reportOpen))
    }

    const noteText = simulated
      ? `Displaying simulated fixture${currentMeta.fixtureLabel ? `: ${currentMeta.fixtureLabel}` : ''}`
      : 'Live snapshot feed'
    lastSourceNote = setTextIfChanged(sourceNote, noteText, lastSourceNote)
  }

  function renderBody(): void {
    const errCount = currentSnapshot.errors.length
    const hideAlert = errCount === 0
    if (alertSlot.hidden !== hideAlert) alertSlot.hidden = hideAlert
    errorBanner.update(currentSnapshot.errors)

    controllerPanel.update(currentSnapshot.controller)
    timingPanel.update(currentSnapshot.frameTiming)

    webglCard.update(
      webglTone(currentSnapshot.webgl2),
      statusText(currentSnapshot.webgl2),
      webglDetailText(currentSnapshot.webgl2),
    )
    viewportCard.update(currentSnapshot.viewport)
    audioCard.update(
      audioTone(currentSnapshot.audio),
      statusText(currentSnapshot.audio),
      audioDetailText(currentSnapshot.audio),
    )
    fullscreenCard.update(
      fullscreenTone(currentSnapshot.fullscreen),
      statusText(currentSnapshot.fullscreen),
      fullscreenDetailText(currentSnapshot.fullscreen),
    )

    if (errCount !== lastErrorCount) {
      lastErrorCount = errCount
      buildStatusBadge.update(
        errCount > 0 ? 'error' : 'ok',
        errCount === 0 ? '0 Errors' : `${errCount} ${errCount === 1 ? 'Error' : 'Errors'}`,
      )
    }

    lastBuildCardId = setTextIfChanged(buildCardBuildVal, currentSnapshot.buildId, lastBuildCardId)
    const telemetryLabel = currentMeta.simulated ? 'Simulated Fixture (A01 Preview)' : 'Live Device Snapshot'
    lastTelemetryLabel = setTextIfChanged(buildCardTelemetryVal, telemetryLabel, lastTelemetryLabel)
  }

  function syncReportVisibility(): ReportSheetView | null {
    if (!reportOpen) {
      if (reportView) {
        reportView.setVisible(false)
        reportView.resetFreeze()
      }
      mainGrid.removeAttribute('inert')
      toolbar.removeAttribute('inert')
      header.removeAttribute('inert')
      footer.removeAttribute('inert')
      return null
    }
    mainGrid.setAttribute('inert', '')
    toolbar.setAttribute('inert', '')
    header.setAttribute('inert', '')
    footer.setAttribute('inert', '')
    const view = ensureReportView()
    view.update(currentSnapshot, currentMeta)
    view.setVisible(true)
    return view
  }

  function setReportOpen(open: boolean): void {
    if (reportOpen === open) return
    if (open) {
      const active = document.activeElement
      lastTriggerBeforeReport = active instanceof HTMLElement ? active : reportBtn
    }
    reportOpen = open
    renderHeaderState()
    const view = syncReportVisibility()
    if (open && view) {
      view.closeBtn.focus({ preventScroll: true })
    } else if (lastTriggerBeforeReport && root.contains(lastTriggerBeforeReport)) {
      lastTriggerBeforeReport.focus({ preventScroll: true })
    } else {
      navigation.ensureFocus()
    }
  }

  function setSafeFrame(enabled: boolean): void {
    if (safeFrameEnabled === enabled) return
    safeFrameEnabled = enabled
    safeFrameOverlay.hidden = !safeFrameEnabled
    renderHeaderState()
  }

  function update(snapshot: DiagnosticsSnapshot, meta?: DiagnosticsDashboardMeta): void {
    const nextMeta = meta !== undefined ? meta : currentMeta
    if (snapshot === currentSnapshot && sameMeta(nextMeta, currentMeta)) {
      return
    }
    currentSnapshot = snapshot
    currentMeta = nextMeta
    renderHeaderState()
    renderBody()
    if (reportOpen && reportView) {
      reportView.update(currentSnapshot, currentMeta)
    }
  }

  renderHeaderState()
  renderBody()
  const initialReportView = syncReportVisibility()
  if (reportOpen && initialReportView) {
    initialReportView.closeBtn.focus({ preventScroll: true })
  } else {
    navigation.ensureFocus()
  }

  return {
    element: root,
    update,
    setReportOpen,
    setSafeFrame,
    dispatchNav: (action) => navigation.dispatch(action),
    destroy() {
      navigation.destroy()
      root.remove()
    },
  }
}
