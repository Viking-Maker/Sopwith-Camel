import { expect, test } from 'vitest'
import { createPadNavigation } from './gamepad-nav'
import type { Controller } from './snapshot'

function pad(x = 0, button = -1, index = 0): Controller {
  return {
    status: 'connected', index, mapping: 'standard', axes: [x, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({
      value: Number(i === button), pressed: i === button, touched: i === button,
    })),
  }
}

test('dead zone, hysteresis, initial delay and held-direction repeat', () => {
  const { sample } = createPadNavigation()
  expect(sample(pad(0.1), 0)).toBeUndefined()
  expect(sample(pad(0.45), 10)).toBeUndefined()
  expect(sample(pad(0.8), 20)).toBe('right')
  expect(sample(pad(0.4), 419)).toBeUndefined()
  expect(sample(pad(0.8), 420)).toBe('right')
  expect(sample(pad(0.8), 559)).toBeUndefined()
  expect(sample(pad(0.8), 560)).toBe('right')
  expect(sample(pad(0.2), 800)).toBeUndefined()
  expect(sample(pad(0, 12), 810)).toBe('up')
  expect(sample(pad(0, 12), 1210)).toBe('up')
})

test('held confirm cannot activate on connect, reconnect or controller change', () => {
  const { sample } = createPadNavigation()
  const held = pad(0, 0)
  expect(sample(held, 0)).toBeUndefined()
  sample(pad(), 1)
  expect(sample(held, 2)).toBe('confirm')
  expect(sample(held, 900)).toBeUndefined()
  sample({ status: 'disconnected' }, 901)
  expect(sample(held, 902)).toBeUndefined()
  sample(pad(), 903)
  expect(sample(pad(0, 1), 904)).toBe('back')
  expect(sample(pad(0, 0, 1), 905)).toBeUndefined()
})
