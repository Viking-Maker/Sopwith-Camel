import { expect, test } from 'vitest'
import type { Aircraft } from '../campaign'
import { buildAircraftBoard } from './aircraft-board'

function camel(
  id: string,
  status: Aircraft['status'] = 'serviceable',
  sorties = 0,
): Aircraft {
  return { id, model: 'camel', status, sorties }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

test('fresh stock shows four serviceable Camels in source order', () => {
  const aircraft = deepFreeze([
    camel('B7214'),
    camel('B7218'),
    camel('B7225'),
    camel('B7231'),
  ])
  const board = buildAircraftBoard(aircraft)

  expect(board.totals).toEqual({ serviceable: 4, damaged: 0, lost: 0 })
  expect(board.zeroReady).toBe(false)
  expect(board.groups.map(group => group.condition)).toEqual(['serviceable', 'damaged', 'lost'])
  expect(board.groups.map(group => group.aircraft.map(item => item.id))).toEqual([
    ['B7214', 'B7218', 'B7225', 'B7231'],
    [],
    [],
  ])
  expect(aircraft.map(item => item.id)).toEqual(['B7214', 'B7218', 'B7225', 'B7231'])
})

test('mixed inventory sorts by condition and preserves source order inside each group', () => {
  const board = buildAircraftBoard([
    camel('B7231', 'lost', 7),
    camel('B7218', 'damaged', 2),
    camel('B7214', 'serviceable', 5),
    camel('B7225', 'lost', 1),
    camel('B7221', 'damaged', 4),
    camel('B7219', 'serviceable', 0),
  ])

  expect(board.totals).toEqual({ serviceable: 2, damaged: 2, lost: 2 })
  expect(board.zeroReady).toBe(false)
  expect(board.groups.map(group => group.aircraft.map(item => item.id))).toEqual([
    ['B7214', 'B7219'],
    ['B7218', 'B7221'],
    ['B7231', 'B7225'],
  ])
})

test('all-unavailable inventory is zero-ready while keeping damaged and lost counts', () => {
  const board = buildAircraftBoard([
    camel('B7231', 'lost', 3),
    camel('B7218', 'damaged', 1),
    camel('B7225', 'damaged', 2),
  ])

  expect(board.totals).toEqual({ serviceable: 0, damaged: 2, lost: 1 })
  expect(board.zeroReady).toBe(true)
  expect(board.groups.map(group => group.aircraft.map(item => item.id))).toEqual([
    [],
    ['B7218', 'B7225'],
    ['B7231'],
  ])
})

test('empty inventory is zero-ready with zero totals', () => {
  const board = buildAircraftBoard([])

  expect(board.totals).toEqual({ serviceable: 0, damaged: 0, lost: 0 })
  expect(board.zeroReady).toBe(true)
  expect(board.groups.every(group => group.aircraft.length === 0)).toBe(true)
})

test('duplicate models with distinct serials remain separate inventory records', () => {
  const board = buildAircraftBoard([
    camel('B100', 'serviceable', 1),
    camel('B200', 'serviceable', 4),
    camel('B300', 'damaged', 2),
  ])
  const serviceable = board.groups[0]!.aircraft

  expect(board.totals).toEqual({ serviceable: 2, damaged: 1, lost: 0 })
  expect(serviceable.map(item => item.id)).toEqual(['B100', 'B200'])
  expect(serviceable.map(item => item.model)).toEqual(['camel', 'camel'])
  expect(serviceable.map(item => item.sorties)).toEqual([1, 4])
})

test('Astra18 supplies and damage stay on their own records without changing grouping or mutation', () => {
  const condition = {
    structure: 1,
    engine: 1,
    leftWing: 0.45,
    rightWing: 1,
    tail: 1,
    fuel: 1,
    guns: 1,
    pilot: 0.6,
  }
  const snapshot = {
    aircraftId: 'B7214',
    condition,
    leakingFuel: false,
    onFire: false,
    fireIntensity: 0,
    smokeLevel: 'none' as const,
    destroyed: false,
    outcome: 'none' as const,
    engineFailed: false,
    wingDetached: null,
    propellerFactor: 1,
    canFireGuns: true,
    hitCount: 1,
    detachedPartsCount: 0,
    lastComponentHit: null,
    recentHitFlash: 0,
    repairAvailable: false,
  }
  const v2 = deepFreeze<Aircraft>({
    ...camel('B7214', 'serviceable', 1),
    fuel: 0,
    stores: 0,
    damage: snapshot,
  })
  const legacy = deepFreeze(camel('B7218', 'serviceable', 2))
  const lost = deepFreeze<Aircraft>({
    ...camel('B7225', 'lost', 3),
    fuel: 0.25,
    stores: 0.5,
    damage: { ...snapshot, aircraftId: 'B7225', destroyed: true, outcome: 'ground-impact' },
  })
  const before = JSON.stringify([v2, legacy, lost])

  const board = buildAircraftBoard([v2, legacy, lost])

  expect(board.totals).toEqual({ serviceable: 2, damaged: 0, lost: 1 })
  expect(board.zeroReady).toBe(false)
  expect(board.groups.map(group => group.aircraft.map(item => item.id))).toEqual([
    ['B7214', 'B7218'],
    [],
    ['B7225'],
  ])
  expect(v2.fuel).toBe(0)
  expect(v2.stores).toBe(0)
  expect(v2.damage?.condition.leftWing).toBe(0.45)
  expect(legacy.fuel).toBeUndefined()
  expect(legacy.damage).toBeUndefined()
  expect(JSON.stringify([v2, legacy, lost])).toBe(before)
})
