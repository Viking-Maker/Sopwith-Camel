import { describe, expect, test } from 'vitest'
import { aircraftModelVisible } from './aircraft-visibility.ts'

describe('D05 aircraft visibility policy', () => {
  test('keeps uncontrolled-descent models visible for player and wingman slots', () => {
    expect(aircraftModelVisible({ destroyed: false, outcome: 'none' })).toBe(true)
    expect(aircraftModelVisible({ destroyed: true, outcome: 'uncontrolled-descent' })).toBe(true)
    expect(aircraftModelVisible({ destroyed: true, outcome: 'uncontrolled-descent' }, true)).toBe(true)
    expect(aircraftModelVisible(null)).toBe(true)
  })

  test('hides other destroyed outcomes and absent formation slots', () => {
    for (const outcome of ['engine-failure', 'forced-landing', 'structural-failure', 'burning', 'ground-impact'] as const) {
      expect(aircraftModelVisible({ destroyed: true, outcome })).toBe(false)
    }
    expect(aircraftModelVisible({ destroyed: false, outcome: 'none' }, false)).toBe(false)
    expect(aircraftModelVisible({ destroyed: true, outcome: 'uncontrolled-descent' }, false)).toBe(false)
  })
})
