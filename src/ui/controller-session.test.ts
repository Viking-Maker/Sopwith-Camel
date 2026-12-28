import { expect, test } from 'vitest'
import { createReleaseGuard } from './controller-session'

test('waits for neutral after navigation, controller replacement and reconnection', () => {
  const guard = createReleaseGuard()
  const neutral = { status: 'connected', mapping: 'standard', index: 0, axes: [], buttons: [] } as const
  const held = { ...neutral, buttons: [{ pressed: false, touched: true, value: 0.32 }] }
  expect(guard.sample(held).status).toBe('disconnected')
  expect(guard.sample(neutral)).toBe(neutral)
  expect(guard.sample(held)).toBe(held)
  guard.reset()
  expect(guard.sample({ ...neutral, axes: [0.8] }).status).toBe('disconnected')
  guard.sample(neutral)
  expect(guard.sample({ ...held, index: 1 }).status).toBe('disconnected')
  guard.sample(neutral)
  guard.sample({ status: 'disconnected' })
  expect(guard.sample(held).status).toBe('disconnected')
  expect(guard.sample(neutral)).toBe(neutral)
})
