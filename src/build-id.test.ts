import { expect, test } from 'vitest'
import { buildId } from './build-id'

test('displays the version and abbreviated Git revision', () => {
  expect(buildId('1.2.3', '1234567890'.repeat(4) + '\n')).toBe('v1.2.3 · 12345678')
})

test.each([undefined, 'invalid revision'])('falls back to local for %s', revision => {
  expect(buildId('1.2.3', revision)).toBe('v1.2.3 · local')
})
