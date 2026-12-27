import { statusText, type DiagnosticsSnapshot } from '../../diagnostics/snapshot.ts'
import { createControllerSvg, createTimingDialSvg } from './controller-svg.ts'
import {
  activeControllerButtons,
  audioDetailText,
  audioTone,
  controllerDetailText,
  controllerTone,
  errorSourceLabel,
  formatControllerAxes,
  formatControllerButtons,
  formatDiagnosticReport,
  formatFrameTiming,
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

function createBadge(tone: StatusTone, label: string, extraClass = ''): HTMLElement {
  const badge = el('span', `status-badge tone-${tone}${extraClass ? ` ${extraClass}` : ''}`)
  const glyph = el('span', 'status-glyph', toneGlyph(tone))
  glyph.setAttribute('aria-hidden', 'true')
  const text = el('span', 'status-text', label)
  badge.append(glyph, text)
  return badge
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

function buildErrorBanner(snapshot: DiagnosticsSnapshot): HTMLElement | null {
  if (snapshot.errors.length === 0) return null

  const banner = el('section', 'error-banner')
  banner.setAttribute('role', 'alert')
  banner.setAttribute('aria-live', 'assertive')

  const header = el('div', 'error-banner-header')
  const title = el('h2', 'error-banner-title')
  const glyph = el('span', 'status-glyph', '▲')
  glyph.setAttribute('aria-hidden', 'true')
  title.append(
    glyph,
    document.createTextNode(
      ` ${snapshot.errors.length === 1 ? 'Active Error Detected' : `${snapshot.errors.length} Active Errors Detected`}`,
    ),
  )
  const hint = el('span', 'error-banner-hint', 'Screenshot-friendly alert · Recovery required')
  header.append(title, hint)

  const list = el('ul', 'error-list')
  for (const err of snapshot.errors) {
    const item = el('li', 'error-item')
    const src = el('span', 'error-source', errorSourceLabel(err.source))
    const msg = el('span', 'error-message', err.message)
    item.append(src, msg)
    list.append(item)
  }

  banner.append(header, list)
  return banner
}

function buildControllerPanel(snapshot: DiagnosticsSnapshot): HTMLElement {
  const { controller } = snapshot
  const tone = controllerTone(controller)
  const panel = el('section', `instrument-card controller-panel tone-border-${tone}`)
  panel.setAttribute('aria-labelledby', 'diag-controller-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Controller & Input')
  heading.id = 'diag-controller-heading'
  const badge = createBadge(tone, statusText(controller))
  header.append(heading, badge)

  const subline = el('p', 'card-subtitle', controllerDetailText(controller))
  panel.append(header, subline)

  if (controller.status !== 'connected') {
    const empty = el('div', `controller-offline tone-${tone}`)
    const icon = el('div', 'offline-glyph', toneGlyph(tone))
    icon.setAttribute('aria-hidden', 'true')
    const statusHeading = el('p', 'offline-title', statusText(controller))
    const detail = el(
      'p',
      'offline-note',
      controller.status === 'disconnected'
        ? 'No analog stick or button values are active. Connect an Xbox controller or switch fixture state to inspect inputs.'
        : controller.status === 'pending'
          ? 'Awaiting first controller reading.'
          : 'Input inspection is unavailable in this environment.',
    )
    empty.append(icon, statusHeading, detail)
    panel.append(empty)
    return panel
  }

  // Live/fixture connected controller diagram
  const stage = el('div', 'controller-stage')
  stage.append(createControllerSvg(controller))
  panel.append(stage)

  // Active inputs highlight bar (easy to verify from across the room or in a screenshot)
  const active = activeControllerButtons(controller)
  const activeBar = el('div', 'active-inputs-bar')
  const activeLabel = el('span', 'active-inputs-label', 'Active:')
  activeBar.append(activeLabel)
  if (active.length === 0) {
    activeBar.append(el('span', 'active-none', 'No buttons held'))
  } else {
    for (const input of active) {
      const chip = el(
        'span',
        `active-chip${input.pressed ? ' is-pressed' : ''}`,
        `${input.label} ${input.percentText}${input.pressed ? ' · HELD' : ''}`,
      )
      activeBar.append(chip)
    }
  }
  panel.append(activeBar)

  // Axes bars
  const axes = formatControllerAxes(controller)
  const axesWrap = el('div', 'axes-grid')
  for (const axis of axes) {
    const row = el('div', 'axis-meter')
    const meta = el('div', 'axis-meta')
    meta.append(el('span', 'axis-name', axis.label), el('span', 'axis-value', axis.formatted))
    const track = el('div', 'axis-track')
    const centerTick = el('div', 'axis-center-tick')
    const fill = el('div', 'axis-fill')
    const pct = Math.abs(axis.value) * 50
    fill.style.width = `${pct}%`
    fill.style.left = axis.value >= 0 ? '50%' : `${50 - pct}%`
    track.append(centerTick, fill)
    row.append(meta, track)
    axesWrap.append(row)
  }
  panel.append(axesWrap)

  // Button matrix
  const buttons = formatControllerButtons(controller)
  const btnGrid = el('div', 'buttons-matrix')
  btnGrid.setAttribute('aria-label', 'Controller button values')
  for (const btn of buttons) {
    const cell = el(
      'div',
      `btn-cell${btn.pressed ? ' is-pressed' : btn.touched || btn.value > 0 ? ' is-partial' : ''}`,
    )
    const name = el('span', 'btn-cell-label', btn.label)
    const val = el('span', 'btn-cell-value', btn.percentText)
    cell.append(name, val)
    btnGrid.append(cell)
  }
  panel.append(btnGrid)

  return panel
}

function buildTimingPanel(snapshot: DiagnosticsSnapshot): HTMLElement {
  const timing = formatFrameTiming(snapshot.frameTiming)
  const panel = el('section', `instrument-card timing-panel tone-border-${timing.tone}`)
  panel.setAttribute('aria-labelledby', 'diag-timing-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Frame Rate & Timing')
  heading.id = 'diag-timing-heading'
  header.append(heading, createBadge(timing.tone, timing.label))

  const body = el('div', 'timing-body')

  const dialWrap = el('div', 'dial-wrap')
  dialWrap.append(createTimingDialSvg(timing.fps, timing.measured, timing.tone))
  const readout = el('div', 'dial-readout')
  readout.append(
    el('span', `dial-fps${timing.measured ? '' : ' is-unmeasured'}`, timing.fpsText),
    el('span', 'dial-unit', timing.measured ? 'FPS' : 'UNMEASURED'),
  )
  dialWrap.append(readout)

  const stats = el('div', 'timing-stats')
  if (timing.measured) {
    const items: [string, string][] = [
      ['Median', timing.medianText ?? '—'],
      ['95th pct', timing.p95Text ?? '—'],
      ['Samples', timing.samplesText ?? '—'],
      ['Stalls', timing.stallsText ?? '—'],
    ]
    for (const [k, v] of items) {
      const box = el('div', 'metric-tile')
      box.append(el('span', 'metric-label', k), el('span', 'metric-value', v))
      stats.append(box)
    }
  } else {
    const note = el('div', `timing-note tone-${timing.tone}`)
    const noteTitle =
      snapshot.frameTiming.status === 'pending'
        ? 'Benchmark Not Yet Run'
        : snapshot.frameTiming.status === 'unsupported'
          ? 'Benchmark Unavailable'
          : 'Benchmark Interrupted'
    note.append(
      el('p', 'timing-note-title', noteTitle),
      el('p', 'timing-note-copy', timing.detail),
    )
    stats.append(note)
  }

  body.append(dialWrap, stats)
  panel.append(header, body)
  return panel
}

function buildCapabilityCard(
  id: string,
  title: string,
  tone: StatusTone,
  statusLabel: string,
  detail: string,
  extra?: HTMLElement,
): HTMLElement {
  const card = el('section', `instrument-card capability-card tone-border-${tone}`)
  card.setAttribute('aria-labelledby', id)

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', title)
  heading.id = id
  header.append(heading)

  const badge = createBadge(tone, statusLabel, 'capability-badge')
  const copy = el('p', 'capability-detail', detail)

  card.append(header, badge, copy)
  if (extra) card.append(extra)
  return card
}

function buildViewportCard(snapshot: DiagnosticsSnapshot): HTMLElement {
  const vp = formatViewport(snapshot.viewport)
  const card = el('section', 'instrument-card capability-card tone-border-ok')
  card.setAttribute('aria-labelledby', 'diag-viewport-heading')

  const header = el('div', 'card-header')
  const heading = el('h2', 'card-title', 'Display & Viewport')
  heading.id = 'diag-viewport-heading'
  header.append(heading, createBadge('ok', `${vp.orientation} · ${vp.aspectText}`))

  const primary = el('p', 'viewport-primary', vp.cssText)
  const meta = el('p', 'capability-detail', `${vp.pixelRatioText} · Backing ${vp.backingText}`)
  card.append(header, primary, meta)
  return card
}

function buildReportSheet(
  snapshot: DiagnosticsSnapshot,
  meta: DiagnosticsDashboardMeta,
  onClose: () => void,
  onCopy?: (text: string) => Promise<boolean> | boolean,
): HTMLElement {
  const overlay = el('div', 'report-overlay')
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-labelledby', 'diag-report-title')

  const sheet = el('div', 'report-sheet')
  const header = el('div', 'report-header')
  const titleBlock = el('div', 'report-title-block')
  const title = el('h2', 'report-title', 'Diagnostic Report')
  title.id = 'diag-report-title'
  const subtitle = el(
    'p',
    'report-subtitle',
    meta.simulated
      ? 'Screenshot-friendly summary · Simulated fixture data · Safe to share'
      : 'Screenshot-friendly summary · Sanitized (no hardware IDs or URLs)',
  )
  titleBlock.append(title, subtitle)

  const actions = el('div', 'report-actions')
  const copyFeedback = el('span', 'copy-feedback')
  copyFeedback.setAttribute('role', 'status')
  copyFeedback.setAttribute('aria-live', 'polite')

  const reportText = formatDiagnosticReport(snapshot, {
    simulated: meta.simulated,
    fixtureName: meta.fixtureLabel ?? meta.fixtureId,
  })

  if (onCopy) {
    const copyBtn = el('button', 'brass-btn')
    copyBtn.type = 'button'
    copyBtn.dataset.navItem = ''
    copyBtn.textContent = 'Copy Text'
    copyBtn.addEventListener('click', () => {
      Promise.resolve(onCopy(reportText))
        .then((ok) => {
          copyFeedback.textContent = ok ? 'Copied to clipboard.' : 'Clipboard unavailable — capture a screenshot.'
        })
        .catch(() => {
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

  // Quick-scan grid of key fields for effortless screenshot reading
  const summaryGrid = el('div', 'report-grid')
  const vp = formatViewport(snapshot.viewport)
  const timing = formatFrameTiming(snapshot.frameTiming)
  const summaryRows: [string, string, StatusTone][] = [
    ['Build ID', snapshot.buildId, 'ok'],
    ['Source', meta.simulated ? 'Simulated Fixture' : 'Live Telemetry', meta.simulated ? 'warn' : 'ok'],
    ['Controller', statusText(snapshot.controller), controllerTone(snapshot.controller)],
    ['Viewport', `${vp.cssText} (${vp.pixelRatioText})`, 'ok'],
    ['WebGL 2', statusText(snapshot.webgl2), webglTone(snapshot.webgl2)],
    ['Frame Timing', timing.label, timing.tone],
    ['Audio', statusText(snapshot.audio), audioTone(snapshot.audio)],
    ['Fullscreen', statusText(snapshot.fullscreen), fullscreenTone(snapshot.fullscreen)],
  ]
  for (const [label, value, tone] of summaryRows) {
    const cell = el('div', `report-cell tone-border-${tone}`)
    cell.append(el('span', 'report-cell-label', label), el('span', 'report-cell-value', value))
    summaryGrid.append(cell)
  }

  const preWrap = el('div', 'report-pre-wrap')
  const pre = el('pre', 'report-pre', reportText)
  pre.setAttribute('aria-label', 'Sanitized diagnostic report text')
  preWrap.append(pre)

  sheet.append(header, copyFeedback, summaryGrid, preWrap)
  overlay.append(sheet)
  return overlay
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
  const buildPlate = el('div', 'build-plate')
  buildPlate.append(el('span', 'build-label', 'BUILD'), el('span', 'build-value'))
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

  // Dynamic snapshot body containers (re-rendered without resetting toolbar focus)
  const alertSlot = el('div', 'alert-slot')
  const mainGrid = el('main', 'diag-grid')
  const leftCol = el('div', 'diag-col diag-col-left')
  const rightCol = el('div', 'diag-col diag-col-right')
  mainGrid.append(leftCol, rightCol)

  const reportSlot = el('div', 'report-slot')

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

  function renderHeaderState(): void {
    simulatedBadge.hidden = !currentMeta.simulated
    const overallTone = overallSnapshotTone(currentSnapshot)
    overallBadgeWrap.replaceChildren(createBadge(overallTone, overallSummaryText(currentSnapshot), 'overall-badge'))

    const buildValue = buildPlate.querySelector('.build-value')
    if (buildValue) buildValue.textContent = currentSnapshot.buildId

    for (const [id, btn] of fixtureButtons.entries()) {
      const selected = currentMeta.fixtureId === id
      btn.setAttribute('aria-pressed', String(selected))
      btn.classList.toggle('is-active', selected)
    }

    safeFrameBtn.setAttribute('aria-pressed', String(safeFrameEnabled))
    safeFrameBtn.classList.toggle('is-active', safeFrameEnabled)
    reportBtn.setAttribute('aria-expanded', String(reportOpen))

    sourceNote.textContent = currentMeta.simulated
      ? `Displaying simulated fixture${currentMeta.fixtureLabel ? `: ${currentMeta.fixtureLabel}` : ''}`
      : 'Live snapshot feed'
  }

  function renderBody(): void {
    const banner = buildErrorBanner(currentSnapshot)
    alertSlot.replaceChildren(...(banner ? [banner] : []))

    leftCol.replaceChildren(buildControllerPanel(currentSnapshot))

    const capGrid = el('div', 'capabilities-grid')
    capGrid.append(
      buildCapabilityCard(
        'diag-webgl-heading',
        'Graphics / WebGL 2',
        webglTone(currentSnapshot.webgl2),
        statusText(currentSnapshot.webgl2),
        webglDetailText(currentSnapshot.webgl2),
      ),
      buildViewportCard(currentSnapshot),
      buildCapabilityCard(
        'diag-audio-heading',
        'Audio Output',
        audioTone(currentSnapshot.audio),
        statusText(currentSnapshot.audio),
        audioDetailText(currentSnapshot.audio),
      ),
      buildCapabilityCard(
        'diag-fullscreen-heading',
        'Fullscreen',
        fullscreenTone(currentSnapshot.fullscreen),
        statusText(currentSnapshot.fullscreen),
        fullscreenDetailText(currentSnapshot.fullscreen),
      ),
    )

    const buildCard = el('section', 'instrument-card build-card tone-border-ok')
    buildCard.setAttribute('aria-labelledby', 'diag-build-heading')
    const bHeader = el('div', 'card-header')
    const bTitle = el('h2', 'card-title', 'Build & Diagnostics Status')
    bTitle.id = 'diag-build-heading'
    bHeader.append(
      bTitle,
      createBadge(
        currentSnapshot.errors.length > 0 ? 'error' : 'ok',
        currentSnapshot.errors.length === 0
          ? '0 Errors'
          : `${currentSnapshot.errors.length} ${currentSnapshot.errors.length === 1 ? 'Error' : 'Errors'}`,
      ),
    )
    const bMeta = el('div', 'build-card-meta')
    const rows: [string, string][] = [
      ['Build ID', currentSnapshot.buildId],
      ['Telemetry', currentMeta.simulated ? 'Simulated Fixture (A01 Preview)' : 'Live Device Snapshot'],
    ]
    for (const [label, value] of rows) {
      const row = el('div', 'build-meta-row')
      row.append(el('span', 'build-meta-key', label), el('span', 'build-meta-val', value))
      bMeta.append(row)
    }
    buildCard.append(bHeader, bMeta)

    rightCol.replaceChildren(buildTimingPanel(currentSnapshot), capGrid, buildCard)
  }

  function renderReport(): void {
    if (!reportOpen) {
      reportSlot.replaceChildren()
      mainGrid.removeAttribute('inert')
      toolbar.removeAttribute('inert')
      header.removeAttribute('inert')
      footer.removeAttribute('inert')
      return
    }
    mainGrid.setAttribute('inert', '')
    toolbar.setAttribute('inert', '')
    header.setAttribute('inert', '')
    footer.setAttribute('inert', '')
    reportSlot.replaceChildren(
      buildReportSheet(currentSnapshot, currentMeta, () => setReportOpen(false), onCopyReport),
    )
  }

  function setReportOpen(open: boolean): void {
    if (reportOpen === open) return
    if (open) {
      const active = document.activeElement
      lastTriggerBeforeReport = active instanceof HTMLElement ? active : reportBtn
    }
    reportOpen = open
    renderHeaderState()
    renderReport()
    if (open) {
      const closeBtn = reportSlot.querySelector<HTMLElement>('.brass-btn-primary')
      closeBtn?.focus({ preventScroll: true })
    } else if (lastTriggerBeforeReport && root.contains(lastTriggerBeforeReport)) {
      lastTriggerBeforeReport.focus({ preventScroll: true })
    } else {
      navigation.ensureFocus()
    }
  }

  function setSafeFrame(enabled: boolean): void {
    safeFrameEnabled = enabled
    safeFrameOverlay.hidden = !safeFrameEnabled
    renderHeaderState()
  }

  function update(snapshot: DiagnosticsSnapshot, meta?: DiagnosticsDashboardMeta): void {
    currentSnapshot = snapshot
    if (meta !== undefined) currentMeta = meta
    renderHeaderState()
    renderBody()
    if (reportOpen) renderReport()
  }

  renderHeaderState()
  renderBody()
  renderReport()
  if (reportOpen) {
    const closeBtn = reportSlot.querySelector<HTMLElement>('.brass-btn-primary')
    closeBtn?.focus({ preventScroll: true })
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
