import { expect, test } from 'vitest'
import { diagnosticsFixtures as fixtures } from '../../diagnostics/fixtures.ts'
import type { DiagnosticsSnapshot } from '../../diagnostics/snapshot.ts'
import {
  activeControllerButtons,
  axisLabel,
  buttonLabel,
  formatControllerAxes,
  formatControllerButtons,
  formatDiagnosticReport,
  formatFrameTiming,
  formatViewport,
  overallSnapshotTone,
  overallSummaryText,
} from './format.ts'
import { mapKeyToNavAction } from './navigation.ts'

test('connected fixture exposes standard A press, RT 75%, stick axes and measured timing', () => {
  const { connected } = fixtures
  expect(overallSnapshotTone(connected)).toBe('ok')
  expect(overallSummaryText(connected)).toBe('All Systems Ready')

  const active = activeControllerButtons(connected.controller)
  expect(active.map((b) => [b.label, b.percentText, b.pressed])).toEqual([
    ['A', '100%', true],
    ['RT', '75%', true],
  ])

  const axes = formatControllerAxes(connected.controller)
  expect(axes.map((a) => [a.label, a.formatted])).toEqual([
    ['LS X', '+0.25'],
    ['LS Y', '-0.50'],
    ['RS X', '0.00'],
    ['RS Y', '+0.10'],
  ])

  const timing = formatFrameTiming(connected.frameTiming)
  expect(timing.measured).toBe(true)
  expect(timing.fpsText).toBe('60')
  expect(timing.medianText).toBe('16.6 ms')
  expect(timing.p95Text).toBe('18.0 ms')
  expect(timing.samplesText).toBe('600')
  expect(timing.stallsText).toBe('0')
})

test('disconnected landscape phone clears controller readings and leaves FPS unmeasured', () => {
  const { disconnected } = fixtures
  expect(overallSnapshotTone(disconnected)).toBe('warn')
  expect(formatControllerButtons(disconnected.controller)).toEqual([])
  expect(formatControllerAxes(disconnected.controller)).toEqual([])

  const timing = formatFrameTiming(disconnected.frameTiming)
  expect(timing.measured).toBe(false)
  expect(timing.fps).toBeNull()
  expect(timing.fpsText).toBe('—')

  const vp = formatViewport(disconnected.viewport)
  expect(vp.cssText).toBe('844 × 390 CSS px')
  expect(vp.pixelRatioText).toBe('3× DPR')
  expect(vp.backingText).toBe('2532 × 1170 px')
  expect(vp.orientation).toBe('Landscape')
})

test('uses raw index labels for non-standard controller mappings', () => {
  expect(buttonLabel(0, 'standard')).toBe('A')
  expect(buttonLabel(7, 'standard')).toBe('RT')
  expect(buttonLabel(0, '')).toBe('Btn 0')
  expect(buttonLabel(7, 'xr-standard')).toBe('Btn 7')
  expect(axisLabel(1, 'standard')).toBe('LS Y')
  expect(axisLabel(1, '')).toBe('Axis 1')
})

test('missingWebGL and unsupported fixtures report clear reasons without fake FPS', () => {
  const missingReport = formatDiagnosticReport(fixtures.missingWebGL, {
    simulated: true,
    fixtureName: 'Missing WebGL 2',
  })
  expect(overallSnapshotTone(fixtures.missingWebGL)).toBe('unsupported')
  expect(missingReport).toContain('WebGL 2 is unavailable.')
  expect(missingReport).toContain('The benchmark requires WebGL 2.')
  expect(missingReport).not.toContain('60 FPS')

  const unsupportedReport = formatDiagnosticReport(fixtures.unsupported, {
    simulated: true,
    fixtureName: 'Unsupported Features',
  })
  expect(unsupportedReport).toContain('Gamepad API unavailable.')
  expect(unsupportedReport).toContain('Web Audio unavailable.')
  expect(unsupportedReport).toContain('Fullscreen API unavailable.')
  expect(unsupportedReport).toContain('Simulated fixture')
})

test('error fixture surfaces lost context, interrupted benchmark and recovery guidance', () => {
  expect(overallSnapshotTone(fixtures.error)).toBe('error')
  expect(overallSummaryText(fixtures.error)).toContain('1 error')

  const report = formatDiagnosticReport(fixtures.error, {
    simulated: true,
    fixtureName: 'Lost Context Error',
  })
  expect(report).toContain('Graphics context lost')
  expect(report).toContain('Benchmark interrupted.')
  expect(report).toContain('[WebGL 2] Graphics context lost. Restart the benchmark.')
})

test('diagnostic report sanitizes embedded URLs and control characters', () => {
  const snapshot: DiagnosticsSnapshot = {
    ...fixtures.error,
    errors: [
      { source: 'app', message: 'Failed loading\nhttps://example.com/private?token=123' },
    ],
  }
  const report = formatDiagnosticReport(snapshot)
  expect(report).not.toContain('https://example.com')
  expect(report).toContain('[redacted-url]')
  expect(report).toContain('Failed loading [redacted-url]')
})

test('maps keyboard inputs to controller-equivalent navigation actions', () => {
  expect(mapKeyToNavAction('ArrowLeft')).toBe('left')
  expect(mapKeyToNavAction('ArrowRight')).toBe('right')
  expect(mapKeyToNavAction('ArrowUp')).toBe('up')
  expect(mapKeyToNavAction('ArrowDown')).toBe('down')
  expect(mapKeyToNavAction('Enter')).toBe('confirm')
  expect(mapKeyToNavAction(' ')).toBe('confirm')
  expect(mapKeyToNavAction('Escape')).toBe('back')
  expect(mapKeyToNavAction('r')).toBe('report')
  expect(mapKeyToNavAction('f')).toBe('safeFrame')
  expect(mapKeyToNavAction('Shift')).toBeNull()
})
