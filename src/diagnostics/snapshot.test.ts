import { expect, test } from 'vitest'
import { diagnosticsFixtures as fixtures } from './fixtures'
import { statusText, type DiagnosticsSnapshot } from './snapshot'

test('a disconnected controller cannot leave stale stick or button readings', () => {
  function inputs({ controller }: DiagnosticsSnapshot) {
    return controller.status === 'connected'
      ? [controller.axes[1], controller.buttons[0]?.pressed, controller.buttons[7]?.value]
      : []
  }
  expect(inputs(fixtures.connected)).toEqual([-0.5, true, 0.75])
  expect(inputs(fixtures.disconnected)).toEqual([])
  expect(fixtures.disconnected.controller).not.toHaveProperty('buttons')
  expect(fixtures.disconnected.controller).not.toHaveProperty('axes')
  expect(statusText(fixtures.disconnected.controller)).toBe('Disconnected')
})

test('missing graphics leaves controller information available without reporting fake FPS', () => {
  const { controller, webgl2, frameTiming } = fixtures.missingWebGL
  expect(statusText(controller)).toBe('Connected')
  expect(statusText(webgl2)).toContain('Unsupported')
  expect(statusText(frameTiming)).toContain('requires WebGL 2')
  expect(frameTiming).not.toHaveProperty('fps')
})

test('unsupported browser capabilities each explain the limitation without browser globals', () => {
  const { controller, webgl2, frameTiming, audio, fullscreen } = fixtures.unsupported
  for (const reading of [controller, webgl2, frameTiming, audio, fullscreen]) {
    expect(statusText(reading)).toMatch(/^Unsupported — .+/)
  }
})

test('distinguishes pending, measured and interrupted benchmarks', () => {
  expect(statusText(fixtures.disconnected.frameTiming)).toBe('Waiting for data')
  expect(statusText(fixtures.connected.frameTiming)).toBe('60 FPS')
  expect(statusText(fixtures.error.frameTiming)).toBe('Error — Benchmark interrupted.')
  expect(statusText(fixtures.error.webgl2)).toBe('Graphics context lost')
  expect(fixtures.error.errors[0].message).toContain('Restart')
})

test.each(Object.entries(fixtures))('%s survives a JSON round trip', (_, snapshot) => {
  expect(JSON.parse(JSON.stringify(snapshot))).toStrictEqual(snapshot)
})
