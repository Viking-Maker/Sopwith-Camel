import {
  statusText,
  type Controller,
  type DiagnosticsSnapshot,
  type FrameTiming,
} from '../../diagnostics/snapshot.ts'

export type StatusTone = 'ok' | 'warn' | 'pending' | 'unsupported' | 'error'

export type ErrorSource = DiagnosticsSnapshot['errors'][number]['source']

export interface FixtureOption {
  readonly id: string
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly tone: StatusTone
  readonly snapshot: DiagnosticsSnapshot
}

export interface FormattedInputReading {
  readonly index: number
  readonly label: string
  readonly value: number
  readonly percentText: string
  readonly pressed: boolean
  readonly touched: boolean
}

export interface FormattedAxisReading {
  readonly index: number
  readonly label: string
  readonly value: number
  readonly formatted: string
}

export interface FormattedViewport {
  readonly cssText: string
  readonly pixelRatioText: string
  readonly backingText: string
  readonly orientation: 'Landscape' | 'Portrait' | 'Square'
  readonly aspectText: string
}

export interface FormattedFrameTiming {
  readonly label: string
  readonly tone: StatusTone
  readonly measured: boolean
  readonly fps: number | null
  readonly fpsText: string
  readonly medianText: string | null
  readonly p95Text: string | null
  readonly samplesText: string | null
  readonly stallsText: string | null
  readonly detail: string
}

const STANDARD_BUTTON_LABELS: readonly string[] = [
  'A',
  'B',
  'X',
  'Y',
  'LB',
  'RB',
  'LT',
  'RT',
  'View',
  'Menu',
  'LS',
  'RS',
  'D-Up',
  'D-Down',
  'D-Left',
  'D-Right',
  'Xbox',
]

const STANDARD_AXIS_LABELS: readonly string[] = [
  'LS X',
  'LS Y',
  'RS X',
  'RS Y',
]

const ERROR_SOURCE_LABELS: Readonly<Record<ErrorSource, string>> = {
  controller: 'Controller',
  webgl2: 'WebGL 2',
  frameTiming: 'Frame Timing',
  audio: 'Audio',
  fullscreen: 'Fullscreen',
  app: 'Application',
}

const TONE_GLYPHS: Readonly<Record<StatusTone, string>> = {
  ok: '●',
  warn: '◐',
  pending: '○',
  unsupported: '⊘',
  error: '▲',
}

export function toneGlyph(tone: StatusTone): string {
  return TONE_GLYPHS[tone]
}

export function errorSourceLabel(source: ErrorSource): string {
  return ERROR_SOURCE_LABELS[source]
}

export function controllerTone(controller: Controller): StatusTone {
  switch (controller.status) {
    case 'connected': return 'ok'
    case 'disconnected': return 'warn'
    case 'pending': return 'pending'
    case 'unsupported': return 'unsupported'
    case 'error': return 'error'
  }
}

export function webglTone(webgl2: DiagnosticsSnapshot['webgl2']): StatusTone {
  switch (webgl2.status) {
    case 'available': return 'ok'
    case 'lost': return 'error'
    case 'pending': return 'pending'
    case 'unsupported': return 'unsupported'
    case 'error': return 'error'
  }
}

export function frameTimingTone(frameTiming: FrameTiming): StatusTone {
  switch (frameTiming.status) {
    case 'measured': return frameTiming.stalls > 0 || frameTiming.fps < 30 ? 'warn' : 'ok'
    case 'pending': return 'pending'
    case 'unsupported': return 'unsupported'
    case 'error': return 'error'
  }
}

export function audioTone(audio: DiagnosticsSnapshot['audio']): StatusTone {
  switch (audio.status) {
    case 'running': return 'ok'
    case 'locked':
    case 'suspended': return 'warn'
    case 'pending': return 'pending'
    case 'unsupported': return 'unsupported'
    case 'error': return 'error'
  }
}

export function fullscreenTone(fullscreen: DiagnosticsSnapshot['fullscreen']): StatusTone {
  switch (fullscreen.status) {
    case 'active': return 'ok'
    case 'windowed': return 'warn'
    case 'pending': return 'pending'
    case 'unsupported': return 'unsupported'
    case 'error': return 'error'
  }
}

export function overallSnapshotTone(snapshot: DiagnosticsSnapshot): StatusTone {
  if (
    snapshot.errors.length > 0 ||
    snapshot.webgl2.status === 'lost' ||
    snapshot.webgl2.status === 'error' ||
    snapshot.frameTiming.status === 'error' ||
    snapshot.controller.status === 'error' ||
    snapshot.audio.status === 'error' ||
    snapshot.fullscreen.status === 'error'
  ) {
    return 'error'
  }
  if (
    snapshot.webgl2.status === 'unsupported' ||
    snapshot.frameTiming.status === 'unsupported' ||
    snapshot.controller.status === 'unsupported' ||
    snapshot.audio.status === 'unsupported' ||
    snapshot.fullscreen.status === 'unsupported'
  ) {
    return 'unsupported'
  }
  if (
    snapshot.controller.status !== 'connected' ||
    snapshot.frameTiming.status !== 'measured' ||
    snapshot.audio.status !== 'running' ||
    snapshot.fullscreen.status !== 'active'
  ) {
    return 'warn'
  }
  return 'ok'
}

export function overallSummaryText(snapshot: DiagnosticsSnapshot): string {
  const tone = overallSnapshotTone(snapshot)
  if (tone === 'error') {
    const count = snapshot.errors.length
    return count > 0
      ? `Attention Needed — ${count} ${count === 1 ? 'error' : 'errors'} reported`
      : 'Attention Needed — Subsystem error'
  }
  if (tone === 'unsupported') return 'Limited Capabilities — Unsupported features detected'
  if (tone === 'warn') return 'Partial Readiness — Check warnings below'
  return 'All Systems Ready'
}

export function mappingLabel(mapping: 'standard' | 'xr-standard' | ''): string {
  if (mapping === 'standard') return 'Standard mapping'
  if (mapping === 'xr-standard') return 'XR-standard mapping (raw indices)'
  return 'Non-standard mapping (raw indices)'
}

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(-1, Math.min(1, value))
}

export function formatAxisValue(value: number): string {
  const safe = clampAxis(value)
  const fixed = Math.abs(safe) < 0.005 ? '0.00' : safe.toFixed(2)
  return safe >= 0.005 ? `+${fixed}` : fixed
}

export function formatPercent(value: number): string {
  return `${Math.round(clampUnit(value) * 100)}%`
}

export function buttonLabel(index: number, mapping: 'standard' | 'xr-standard' | ''): string {
  if (mapping === 'standard') {
    return STANDARD_BUTTON_LABELS[index] ?? `Btn ${index}`
  }
  return `Btn ${index}`
}

export function axisLabel(index: number, mapping: 'standard' | 'xr-standard' | ''): string {
  if (mapping === 'standard') {
    return STANDARD_AXIS_LABELS[index] ?? `Axis ${index}`
  }
  return `Axis ${index}`
}

export function formatControllerButtons(controller: Controller): readonly FormattedInputReading[] {
  if (controller.status !== 'connected') return []
  return controller.buttons.map((button, index) => ({
    index,
    label: buttonLabel(index, controller.mapping),
    value: clampUnit(button.value),
    percentText: formatPercent(button.value),
    pressed: button.pressed,
    touched: button.touched,
  }))
}

export function formatControllerAxes(controller: Controller): readonly FormattedAxisReading[] {
  if (controller.status !== 'connected') return []
  return controller.axes.map((value, index) => ({
    index,
    label: axisLabel(index, controller.mapping),
    value: clampAxis(value),
    formatted: formatAxisValue(value),
  }))
}

export function activeControllerButtons(controller: Controller): readonly FormattedInputReading[] {
  return formatControllerButtons(controller).filter(
    (btn) => btn.pressed || btn.touched || btn.value > 0,
  )
}

export function controllerDetailText(controller: Controller): string {
  switch (controller.status) {
    case 'connected':
      return `Slot ${controller.index} · ${mappingLabel(controller.mapping)}`
    case 'disconnected':
      return 'No controller attached. No stale stick or trigger values are kept.'
    case 'pending':
      return 'Press a controller button to begin reporting input.'
    case 'unsupported':
      return 'Connect a supported browser/device or use keyboard navigation.'
    case 'error':
      return 'Controller input could not be read safely.'
  }
}

export function webglDetailText(webgl2: DiagnosticsSnapshot['webgl2']): string {
  switch (webgl2.status) {
    case 'available':
      return 'Hardware WebGL 2 context available for flight rendering.'
    case 'lost':
      return 'The graphics context was lost. Restart the benchmark to recover.'
    case 'pending':
      return 'Checking WebGL 2 graphics availability.'
    case 'unsupported':
      return '3D scene rendering and the WebGL 2 benchmark are disabled.'
    case 'error':
      return 'Graphics initialization failed; HTML diagnostics remain usable.'
  }
}

export function audioDetailText(audio: DiagnosticsSnapshot['audio']): string {
  switch (audio.status) {
    case 'running':
      return 'Web Audio output is unlocked and active.'
    case 'locked':
      return 'Browser requires a button press or tap to unlock audio.'
    case 'suspended':
      return 'Audio output is currently suspended by the browser.'
    case 'pending':
      return 'Checking Web Audio readiness.'
    case 'unsupported':
      return 'Engine audio, effects and briefing voices are disabled.'
    case 'error':
      return 'Audio output failed to initialize in this browser.'
  }
}

export function fullscreenDetailText(fullscreen: DiagnosticsSnapshot['fullscreen']): string {
  switch (fullscreen.status) {
    case 'active':
      return 'Running in fullscreen display mode.'
    case 'windowed':
      return 'Running in a browser window or frame.'
    case 'pending':
      return 'Checking fullscreen capability.'
    case 'unsupported':
      return 'Display stays inside the browser window on this device.'
    case 'error':
      return 'Fullscreen mode could not be activated.'
  }
}

export function formatViewport(viewport: DiagnosticsSnapshot['viewport']): FormattedViewport {
  const width = Math.max(0, Math.round(viewport.width))
  const height = Math.max(0, Math.round(viewport.height))
  const dpr = Number.isFinite(viewport.pixelRatio) && viewport.pixelRatio > 0 ? viewport.pixelRatio : 1
  const backingW = Math.round(width * dpr)
  const backingH = Math.round(height * dpr)
  const orientation = width > height ? 'Landscape' : width < height ? 'Portrait' : 'Square'

  let aspectText = '—'
  if (width > 0 && height > 0) {
    const ratio = width / height
    if (Math.abs(ratio - 16 / 9) < 0.04) aspectText = '16:9'
    else if (Math.abs(ratio - 4 / 3) < 0.04) aspectText = '4:3'
    else if (Math.abs(ratio - 16 / 10) < 0.04) aspectText = '16:10'
    else aspectText = `${ratio.toFixed(2)}:1`
  }

  return {
    cssText: `${width} × ${height} CSS px`,
    pixelRatioText: `${Number.isInteger(dpr) ? dpr : dpr.toFixed(2)}× DPR`,
    backingText: `${backingW} × ${backingH} px`,
    orientation,
    aspectText,
  }
}

export function formatFrameTiming(frameTiming: FrameTiming): FormattedFrameTiming {
  const label = statusText(frameTiming)
  const tone = frameTimingTone(frameTiming)

  if (frameTiming.status === 'measured') {
    return {
      label,
      tone,
      measured: true,
      fps: frameTiming.fps,
      fpsText: `${frameTiming.fps}`,
      medianText: `${frameTiming.medianMs.toFixed(1)} ms`,
      p95Text: `${frameTiming.p95Ms.toFixed(1)} ms`,
      samplesText: `${frameTiming.samples}`,
      stallsText: `${frameTiming.stalls}`,
      detail: `${frameTiming.samples} frames sampled · ${frameTiming.stalls} ${frameTiming.stalls === 1 ? 'stall' : 'stalls'}`,
    }
  }

  let detail = 'Benchmark has not run yet. No FPS reading is fabricated.'
  if (frameTiming.status === 'unsupported') detail = frameTiming.reason
  else if (frameTiming.status === 'error') detail = `${frameTiming.reason} Restart the benchmark to try again.`

  return {
    label,
    tone,
    measured: false,
    fps: null,
    fpsText: '—',
    medianText: null,
    p95Text: null,
    samplesText: null,
    stallsText: null,
    detail,
  }
}

function sanitizeText(value: string): string {
  // Strip control characters and any accidental URLs so shared screenshots stay safe.
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .trim()
}

export function formatDiagnosticReport(
  snapshot: DiagnosticsSnapshot,
  options?: { readonly simulated?: boolean; readonly fixtureName?: string },
): string {
  const viewport = formatViewport(snapshot.viewport)
  const timing = formatFrameTiming(snapshot.frameTiming)
  const lines: string[] = [
    'SOPWITH CAMEL — DIAGNOSTICS REPORT',
    `Build: ${sanitizeText(snapshot.buildId)}`,
    `Data Source: ${options?.simulated ? `Simulated fixture${options.fixtureName ? ` (${sanitizeText(options.fixtureName)})` : ''}` : 'Live telemetry'}`,
    `Overall: ${overallSummaryText(snapshot)}`,
    '',
    `Controller: ${sanitizeText(statusText(snapshot.controller))}`,
  ]

  if (snapshot.controller.status === 'connected') {
    lines.push(`  Slot / Mapping: ${snapshot.controller.index} / ${mappingLabel(snapshot.controller.mapping)}`)
    const axes = formatControllerAxes(snapshot.controller)
    lines.push(`  Axes: ${axes.map((a) => `${a.label}=${a.formatted}`).join(', ') || 'none'}`)
    const active = activeControllerButtons(snapshot.controller)
    lines.push(
      `  Active Inputs: ${active.map((b) => `${b.label}=${b.percentText}${b.pressed ? ' (pressed)' : ''}`).join(', ') || 'none'}`,
    )
  }

  lines.push(
    `Viewport: ${viewport.cssText} · ${viewport.pixelRatioText} (${viewport.backingText}) · ${viewport.orientation} ${viewport.aspectText}`,
    `WebGL 2: ${sanitizeText(statusText(snapshot.webgl2))}`,
  )

  if (timing.measured) {
    lines.push(
      `Frame Timing: ${timing.fps} FPS · median ${timing.medianText} · p95 ${timing.p95Text} · ${timing.samplesText} samples · ${timing.stallsText} stalls`,
    )
  } else {
    lines.push(`Frame Timing: ${sanitizeText(timing.label)}`)
  }

  lines.push(
    `Audio: ${sanitizeText(statusText(snapshot.audio))}`,
    `Fullscreen: ${sanitizeText(statusText(snapshot.fullscreen))}`,
    '',
  )

  if (snapshot.errors.length === 0) {
    lines.push('Errors: None')
  } else {
    lines.push(`Errors (${snapshot.errors.length}):`)
    for (const err of snapshot.errors) {
      lines.push(`  - [${errorSourceLabel(err.source)}] ${sanitizeText(err.message)}`)
    }
  }

  return lines.join('\n')
}
