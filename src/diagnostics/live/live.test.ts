import { expect, test } from 'vitest'
import { summarize } from './benchmark'
import { fullscreenState, pollController } from './devices'

test('computes FPS from total elapsed time, median, nearest-rank p95 and stalls', () => {
  expect(summarize([])).toEqual({ status: 'pending' })
  expect(summarize([60, 50, ...Array(18).fill(10)])).toEqual({
    status: 'measured', samples: 20, fps: 69, medianMs: 10, p95Ms: 50, stalls: 2,
  })
  expect(summarize([15, 12])).toMatchObject({ medianMs: 13.5 })
})

test('copies sparse controller inputs, preferring Xbox and respecting raw mappings', () => {
  const pad = {
    id: 'Xbox Wireless Controller', connected: true, mapping: '' as const, index: 2,
    axes: [-0.8, 0, 0.25, 0.5], buttons: [{ value: 0.3, touched: true, pressed: false }],
  }
  const source = { getGamepads: () => [{ ...pad, id: 'Generic', mapping: 'standard' as const }, null, pad] }
  const first = pollController(source)
  pad.buttons[0]!.value = 0
  pad.axes[0] = 0
  pad.connected = false
  expect(pollController(source).controller).toEqual({ status: 'disconnected' })
  expect(first).toMatchObject({ xbox: true, controller: {
    index: 2, mapping: '', axes: [-0.8, 0, 0.25, 0.5],
    buttons: [{ value: 0.3, pressed: false, touched: true }],
  } })
  pad.connected = true
  expect(pollController(source).controller).toMatchObject({ status: 'connected', axes: [0, 0, 0.25, 0.5] })
})

test('handles standard, prefixed and unavailable fullscreen', () => {
  expect(fullscreenState({ fullscreenEnabled: true } as Document).status).toBe('windowed')
  expect(fullscreenState(Object.assign({} as Document, { webkitFullscreenElement: {} as Element })).status).toBe('active')
  expect(fullscreenState({} as Document).status).toBe('unsupported')
})
