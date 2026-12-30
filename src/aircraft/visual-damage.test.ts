import * as THREE from 'three'
import { describe, expect, test } from 'vitest'
import { createFokkerDrI, createSopwithCamel } from './index.ts'
import {
  createAircraftVisualDamage,
  computeVisualDamageState,
  getVisualDamageResourceStats,
  VISUAL_DAMAGE_THRESHOLDS,
  visualDamageSignature,
  visualDamageTier,
  type VisualDamageInput,
} from './visual-damage.ts'
import { AircraftDamage } from '../flight/damage.ts'
import type { DamageEvent } from '../flight/encounter.ts'
import { STEP_SECONDS } from '../physics/flight.ts'

const INTACT = { tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0 } as const

function input(
  values: Partial<Record<'leftWing' | 'rightWing' | 'tail', number>>,
  extra: { aircraftId?: string; wingDetached?: 'left' | 'right' | null } = {},
): VisualDamageInput {
  return {
    aircraftId: extra.aircraftId ?? 'camel-1',
    condition: {
      leftWing: values.leftWing ?? 1,
      rightWing: values.rightWing ?? 1,
      tail: values.tail ?? 1,
    },
    wingDetached: extra.wingDetached ?? null,
  }
}

function damageEvent(projectileId: number, damage = 10): DamageEvent {
  return {
    tick: projectileId,
    timeSeconds: STEP_SECONDS,
    shooterId: 'dr1-1',
    shooterTeam: 'DE',
    targetId: 'camel-1',
    targetTeam: 'RFC',
    projectileId,
    gun: 'left',
    tracer: false,
    position: { x: -2.2, y: 300, z: 0 },
    shooterPosition: { x: 0, y: 300, z: 100 },
    damage,
    fraction: 0.5,
  }
}

describe('D02 reusable aircraft visual damage', () => {
  test('maps condition values onto the existing HUD damage thresholds', () => {
    expect(visualDamageTier(1)).toBe('intact')
    expect(visualDamageTier(VISUAL_DAMAGE_THRESHOLDS.damagedBelow)).toBe('intact')
    expect(visualDamageTier(VISUAL_DAMAGE_THRESHOLDS.damagedBelow - 0.0001)).toBe('damaged')
    expect(visualDamageTier(VISUAL_DAMAGE_THRESHOLDS.criticalBelow)).toBe('damaged')
    expect(visualDamageTier(VISUAL_DAMAGE_THRESHOLDS.criticalBelow - 0.0001)).toBe('critical')
    expect(visualDamageTier(0)).toBe('critical')
    expect(visualDamageTier(0.5, true)).toBe('lost')
    expect(visualDamageTier(Number.NaN)).toBe('intact')
  })

  test('keeps left wing, right wing and tail damage independent and localized', () => {
    const leftOnly = computeVisualDamageState(input({ leftWing: 0.55 }))
    expect(leftOnly.leftWing.tier).toBe('damaged')
    expect(leftOnly.leftWing.holes).toBeGreaterThan(0)
    expect(leftOnly.leftWing.tears).toBeGreaterThan(0)
    expect(leftOnly.leftWing.ribs).toBeGreaterThan(0)
    expect(leftOnly.rightWing).toEqual(INTACT)
    expect(leftOnly.tail).toEqual(INTACT)

    const rightOnly = computeVisualDamageState(input({ rightWing: 0.55 }))
    expect(rightOnly.rightWing.tier).toBe('damaged')
    expect(rightOnly.rightWing.holes).toBeGreaterThan(0)
    expect(rightOnly.leftWing).toEqual(INTACT)
    expect(rightOnly.tail).toEqual(INTACT)

    const tailOnly = computeVisualDamageState(input({ tail: 0.5 }))
    expect(tailOnly.tail.tier).toBe('damaged')
    expect(tailOnly.tail.holes).toBeGreaterThan(0)
    expect(tailOnly.tail.tears).toBeGreaterThan(0)
    expect(tailOnly.tail.strips).toBeGreaterThan(0)
    expect(tailOnly.leftWing).toEqual(INTACT)
    expect(tailOnly.rightWing).toEqual(INTACT)

    const tailLost = computeVisualDamageState(input({ tail: 0 }, { wingDetached: 'left' }))
    expect(tailLost.tail.tier).toBe('critical')
    expect(tailLost.leftWing.tier).toBe('lost')
    expect(tailLost.rightWing.tier).toBe('intact')
  })

  test('progresses holes, tears, ribs and strips as damage crosses thresholds', () => {
    const values = [0.72, 0.71, 0.6, 0.5, 0.36, 0.35, 0.34, 0.2, 0.05, 0]
    let previous = { holes: 0, tears: 0, ribs: 0, strips: 0 }
    for (const value of values) {
      const state = computeVisualDamageState(input({ leftWing: value })).leftWing
      expect(state.holes).toBeGreaterThanOrEqual(previous.holes)
      expect(state.tears).toBeGreaterThanOrEqual(previous.tears)
      expect(state.ribs).toBeGreaterThanOrEqual(previous.ribs)
      expect(state.strips).toBeGreaterThanOrEqual(previous.strips)
      previous = state
    }

    const damaged = computeVisualDamageState(input({ leftWing: 0.6 })).leftWing
    const critical = computeVisualDamageState(input({ leftWing: 0.2 })).leftWing
    expect(damaged.tier).toBe('damaged')
    expect(critical.tier).toBe('critical')
    expect(critical.holes).toBeGreaterThan(damaged.holes)
    expect(critical.tears).toBeGreaterThan(damaged.tears)
    expect(critical.ribs).toBeGreaterThan(damaged.ribs)
    expect(critical.strips).toBeGreaterThan(damaged.strips)

    const maxed = computeVisualDamageState(input({ leftWing: 0 })).leftWing
    expect(maxed).toMatchObject({ tier: 'critical', holes: 18, tears: 5, ribs: 10, strips: 4 })
  })

  test('is deterministic and stable across repeated identical snapshots', () => {
    const sample = input({ leftWing: 0.45, rightWing: 0.62, tail: 0.5 })
    expect(computeVisualDamageState(sample)).toEqual(computeVisualDamageState(sample))
    expect(visualDamageSignature(sample)).toBe(computeVisualDamageState(sample).key)
    expect(visualDamageSignature(sample)).not.toBe(
      visualDamageSignature(input({ leftWing: 0.45, rightWing: 1, tail: 1 })),
    )

    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)
    expect(visual.group.name).toBe('visual_damage')
    expect(visual.group.parent).toBe(camel.root)
    expect(visual.getStats()).toMatchObject({
      groupVisible: false,
      activeSections: 0,
      holes: 0,
      tears: 0,
      ribs: 0,
      strips: 0,
      drawCalls: 0,
      rebuilds: 0,
    })

    expect(visual.update(sample)).toBe(true)
    const firstStats = visual.getStats()
    expect(firstStats.groupVisible).toBe(true)
    expect(firstStats.activeSections).toBe(3)
    expect(firstStats.holes).toBeGreaterThan(0)
    expect(firstStats.tears).toBeGreaterThan(0)
    expect(firstStats.ribs).toBeGreaterThan(0)
    expect(firstStats.strips).toBeGreaterThan(0)
    expect(firstStats.drawCalls).toBe(3)
    expect(firstStats.rebuilds).toBe(1)
    expect(firstStats.sharedTextures).toBe(2)

    for (let i = 0; i < 100; i++) expect(visual.update(sample)).toBe(false)
    expect(visual.getStats().rebuilds).toBe(1)

    const secondCamel = createSopwithCamel({ detailLevel: 'high' })
    const secondVisual = createAircraftVisualDamage(secondCamel)
    secondVisual.update(sample)
    const firstHoles = camel.root.getObjectByName('visual_damage_holes') as THREE.InstancedMesh
    const secondHoles = secondCamel.root.getObjectByName('visual_damage_holes') as THREE.InstancedMesh
    expect(firstHoles.geometry).toBe(secondHoles.geometry)
    expect(firstHoles.material).toBe(secondHoles.material)
    expect(firstHoles.count).toBe(secondHoles.count)
    const a = new THREE.Matrix4()
    const b = new THREE.Matrix4()
    for (let i = 0; i < firstHoles.count; i++) {
      firstHoles.getMatrixAt(i, a)
      secondHoles.getMatrixAt(i, b)
      expect(a.elements).toEqual(b.elements)
    }

    visual.dispose()
    secondVisual.dispose()
    camel.dispose()
    secondCamel.dispose()
  })

  test('shares one geometry, two textures and three materials across every controller', () => {
    const baseline = getVisualDamageResourceStats()
    expect(baseline).toEqual({ geometries: 1, textures: 2, materials: 3, maxInstances: 103 })
    const models = [
      createSopwithCamel({ detailLevel: 'low' }),
      createSopwithCamel({ detailLevel: 'high' }),
      createFokkerDrI({ detailLevel: 'low' }),
    ]
    const visuals = models.map(model => createAircraftVisualDamage(model))
    for (const visual of visuals) visual.update(input({ leftWing: 0.2, rightWing: 0.5, tail: 0.4 }))
    expect(getVisualDamageResourceStats()).toEqual(baseline)
    for (let i = 0; i < visuals.length; i++) {
      expect(visuals[i]!.getStats().drawCalls).toBeLessThanOrEqual(3)
      visuals[i]!.dispose()
      models[i]!.dispose()
    }
    expect(getVisualDamageResourceStats()).toEqual(baseline)
  })

  test('persists damage, hides a lost wing and restores cleanly on repair', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)
    const leftBay = camel.components.breakaway.leftWingBay
    const leftAileron = camel.components.aileronUpperLeft

    expect(visual.update(input({ leftWing: 0.2 }, { wingDetached: 'left' }))).toBe(true)
    expect(visual.getState().leftWing).toMatchObject({ tier: 'lost', holes: 18, tears: 5, ribs: 10, strips: 4 })
    expect(leftBay.visible).toBe(false)
    expect(leftAileron.visible).toBe(false)
    const before = visual.getStats()
    expect(visual.update(input({ leftWing: 0.2 }, { wingDetached: 'left' }))).toBe(false)
    expect(visual.getStats()).toEqual(before)

    expect(visual.update(input({}))).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(leftBay.visible).toBe(true)
    expect(leftAileron.visible).toBe(true)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })

    expect(visual.update(input({ tail: 0.5 }))).toBe(true)
    expect(visual.getStats().activeSections).toBe(1)
    expect(visual.update(null)).toBe(true)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })
    visual.dispose()
    expect(visual.group.parent).toBeNull()
    camel.dispose()
  })

  test('clears stale damage on aircraft replacement using snapshot identity', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)

    visual.update(input({ leftWing: 0 }, { aircraftId: 'camel-1', wingDetached: 'left' }))
    expect(visual.getState().leftWing.tier).toBe('lost')
    expect(camel.components.breakaway.leftWingBay.visible).toBe(false)

    expect(visual.update(input({ rightWing: 0.5 }, { aircraftId: 'B6289' }))).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(visual.getState().rightWing.tier).toBe('damaged')
    expect(visual.getState().tail).toEqual(INTACT)
    expect(camel.components.breakaway.leftWingBay.visible).toBe(true)
    expect(visual.getStats().activeSections).toBe(1)

    const rightState = visual.getState().rightWing
    const rightOnly = computeVisualDamageState(input({ rightWing: 0.5 })).rightWing
    expect(rightState).toEqual(rightOnly)
    expect(visual.getStats().holes).toBe(rightOnly.holes)
    expect(visual.getStats().tears).toBe(rightOnly.tears)

    // Even an identical snapshot for a newly assigned airframe forces a clean bind.
    const rebuildsBefore = visual.getStats().rebuilds
    expect(visual.update(input({ rightWing: 0.5 }, { aircraftId: 'B3889' }))).toBe(true)
    expect(visual.getStats().rebuilds).toBeGreaterThan(rebuildsBefore)
    expect(visual.getStats().activeSections).toBe(1)

    expect(visual.update(input({}, { aircraftId: 'B3889' }))).toBe(true)
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })
    visual.dispose()
    camel.dispose()
  })

  test('is driven by live AircraftDamage snapshots and clears after service repair', () => {
    const damage = new AircraftDamage('camel-1', 4242)
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)
    const origin = { x: 0, y: 300, z: 0 }
    const identity = new THREE.Quaternion()

    for (let i = 1; i <= 2; i++) {
      damage.applyDamageEvent(damageEvent(i), origin, identity, 'leftWing')
    }
    expect(visual.update(damage.getSnapshot())).toBe(true)
    expect(visual.getState().leftWing.tier).toBe('damaged')
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getState().tail).toEqual(INTACT)
    const damagedHoles = visual.getStats().holes

    // In-flight stepping never heals, so the visual snapshot remains persistent.
    for (let i = 0; i < 30; i++) damage.step(STEP_SECONDS)
    expect(visual.update(damage.getSnapshot())).toBe(false)
    expect(visual.getStats().holes).toBe(damagedHoles)

    for (let i = 3; i <= 4; i++) {
      damage.applyDamageEvent(damageEvent(i), origin, identity, 'leftWing')
    }
    expect(visual.update(damage.getSnapshot())).toBe(true)
    expect(visual.getState().leftWing.tier).toBe('critical')
    expect(visual.getStats().holes).toBeGreaterThan(damagedHoles)

    expect(damage.serviceRepair(false)).toBe(false)
    expect(visual.update(damage.getSnapshot())).toBe(false)
    expect(damage.serviceRepair(true)).toBe(true)
    expect(visual.update(damage.getSnapshot())).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })

    visual.dispose()
    camel.dispose()
  })

  test('reuses the same system on the Fokker Dr.I triplane', () => {
    const fokker = createFokkerDrI({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(fokker)
    expect(visual.update(input({ leftWing: 0.5, tail: 0.2 }, { aircraftId: 'dr1-1' }))).toBe(true)
    expect(visual.getState().leftWing.tier).toBe('damaged')
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getState().tail.tier).toBe('critical')
    expect(visual.getStats().activeSections).toBe(2)
    expect(visual.getStats().drawCalls).toBe(3)
    visual.dispose()
    fokker.dispose()
  })
})
