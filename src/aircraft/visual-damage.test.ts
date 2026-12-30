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
  type VisualDamageSectionId,
} from './visual-damage.ts'
import { AircraftDamage } from '../flight/damage.ts'
import type { DamageEvent } from '../flight/encounter.ts'
import { STEP_SECONDS } from '../physics/flight.ts'

const INTACT = {
  tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0, stains: 0, fragments: 0,
} as const

function input(
  values: Partial<Record<VisualDamageSectionId, number>>,
  extra: {
    aircraftId?: string
    wingDetached?: 'left' | 'right' | null
    leakingFuel?: boolean
    onFire?: boolean
  } = {},
): VisualDamageInput {
  return {
    aircraftId: extra.aircraftId ?? 'camel-1',
    condition: {
      leftWing: values.leftWing ?? 1,
      rightWing: values.rightWing ?? 1,
      tail: values.tail ?? 1,
      structure: values.structure ?? 1,
      engine: values.engine ?? 1,
      fuel: values.fuel ?? 1,
      guns: values.guns ?? 1,
    },
    wingDetached: extra.wingDetached ?? null,
    leakingFuel: extra.leakingFuel ?? false,
    onFire: extra.onFire ?? false,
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

describe('D03 reusable aircraft visual damage', () => {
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
    expect(leftOnly.structure).toEqual(INTACT)
    expect(leftOnly.engine).toEqual(INTACT)
    expect(leftOnly.fuel).toEqual(INTACT)
    expect(leftOnly.guns).toEqual(INTACT)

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

  test('localizes structure, engine, fuel and gun damage to their own areas', () => {
    const structureOnly = computeVisualDamageState(input({ structure: 0.55 }))
    expect(structureOnly.structure.tier).toBe('damaged')
    expect(structureOnly.structure.holes).toBeGreaterThan(0)
    expect(structureOnly.structure.tears).toBeGreaterThan(0)
    expect(structureOnly.structure.ribs).toBeGreaterThan(0)
    expect(structureOnly.structure.strips).toBeGreaterThan(0)
    expect(structureOnly.structure.stains).toBe(0)
    for (const id of ['leftWing', 'rightWing', 'tail', 'engine', 'fuel', 'guns'] as const) {
      expect(structureOnly[id]).toEqual(INTACT)
    }

    const engineOnly = computeVisualDamageState(input({ engine: 0.5 }))
    expect(engineOnly.engine.tier).toBe('damaged')
    expect(engineOnly.engine.holes).toBeGreaterThan(0)
    expect(engineOnly.engine.tears).toBeGreaterThan(0)
    expect(engineOnly.engine.stains).toBeGreaterThan(0)
    expect(engineOnly.engine.ribs).toBe(0)
    expect(engineOnly.engine.strips).toBe(0)
    expect(engineOnly.fuel.stains).toBe(0)
    expect(engineOnly.structure).toEqual(INTACT)
    expect(engineOnly.guns).toEqual(INTACT)

    const fuelHoleOnly = computeVisualDamageState(input({ fuel: 0.5 }))
    expect(fuelHoleOnly.fuel.tier).toBe('damaged')
    expect(fuelHoleOnly.fuel.holes).toBeGreaterThan(0)
    expect(fuelHoleOnly.fuel.stains).toBe(0)
    for (const id of ['leftWing', 'rightWing', 'tail', 'structure', 'engine', 'guns'] as const) {
      expect(fuelHoleOnly[id]).toEqual(INTACT)
    }

    const fuelLeaking = computeVisualDamageState(input({ fuel: 0.5 }, { leakingFuel: true }))
    expect(fuelLeaking.fuel.tier).toBe('damaged')
    expect(fuelLeaking.fuel.stains).toBeGreaterThan(0)
    expect(fuelLeaking.structure.stains).toBe(0)
    expect(fuelLeaking.engine.stains).toBe(0)
    expect(fuelLeaking.leftWing).toEqual(INTACT)

    const gunsOnly = computeVisualDamageState(input({ guns: 0.5 }))
    expect(gunsOnly.guns.tier).toBe('damaged')
    expect(gunsOnly.guns.holes).toBeGreaterThan(0)
    expect(gunsOnly.guns.fragments).toBeGreaterThan(0)
    expect(gunsOnly.guns.tears).toBe(0)
    expect(gunsOnly.guns.stains).toBe(0)
    expect(gunsOnly.structure).toEqual(INTACT)
    expect(gunsOnly.engine).toEqual(INTACT)
  })

  test('holes alone never imply an active leak or fire', () => {
    for (const structure of [0.6, 0.2, 0]) {
      const fabric = computeVisualDamageState(input(
        { structure, leftWing: 0.2, tail: 0.2, fuel: 0.5 },
        { leakingFuel: false, onFire: true },
      ))
      expect(fabric.structure.stains).toBe(0)
      expect(fabric.fuel.stains).toBe(0)
      expect(fabric.engine.stains).toBe(0)
      expect(fabric.structure.holes).toBeGreaterThan(0)
    }
    const leakingCritical = computeVisualDamageState(input({ fuel: 0.2 }, { leakingFuel: false }))
    expect(leakingCritical.fuel.tier).toBe('critical')
    expect(leakingCritical.fuel.stains).toBe(0)
  })

  test('progresses holes, tears, ribs, strips, stains and fragments monotonically', () => {
    const values = [0.72, 0.71, 0.6, 0.5, 0.36, 0.35, 0.34, 0.2, 0.05, 0]
    for (const section of ['leftWing', 'structure', 'engine', 'guns'] as const) {
      let previous = { holes: 0, tears: 0, ribs: 0, strips: 0, stains: 0, fragments: 0 }
      for (const value of values) {
        const state = computeVisualDamageState(input({ [section]: value }))[section]
        expect(state.holes).toBeGreaterThanOrEqual(previous.holes)
        expect(state.tears).toBeGreaterThanOrEqual(previous.tears)
        expect(state.ribs).toBeGreaterThanOrEqual(previous.ribs)
        expect(state.strips).toBeGreaterThanOrEqual(previous.strips)
        expect(state.stains).toBeGreaterThanOrEqual(previous.stains)
        expect(state.fragments).toBeGreaterThanOrEqual(previous.fragments)
        previous = state
      }
    }

    let previousStains = 0
    for (const value of values) {
      const fuel = computeVisualDamageState(input({ fuel: value }, { leakingFuel: true })).fuel
      expect(fuel.stains).toBeGreaterThanOrEqual(previousStains)
      previousStains = fuel.stains
    }

    const damagedWing = computeVisualDamageState(input({ leftWing: 0.6 })).leftWing
    const criticalWing = computeVisualDamageState(input({ leftWing: 0.2 })).leftWing
    expect(damagedWing.tier).toBe('damaged')
    expect(criticalWing.tier).toBe('critical')
    expect(criticalWing.holes).toBeGreaterThan(damagedWing.holes)
    expect(criticalWing.tears).toBeGreaterThan(damagedWing.tears)
    expect(criticalWing.ribs).toBeGreaterThan(damagedWing.ribs)
    expect(criticalWing.strips).toBeGreaterThan(damagedWing.strips)

    const damagedStructure = computeVisualDamageState(input({ structure: 0.6 })).structure
    const criticalStructure = computeVisualDamageState(input({ structure: 0.05 })).structure
    expect(criticalStructure.holes).toBeGreaterThan(damagedStructure.holes)
    expect(criticalStructure.tears).toBeGreaterThan(damagedStructure.tears)
    expect(criticalStructure.ribs).toBeGreaterThan(damagedStructure.ribs)
    expect(criticalStructure.strips).toBeGreaterThan(damagedStructure.strips)

    const damagedEngine = computeVisualDamageState(input({ engine: 0.68 })).engine
    const criticalEngine = computeVisualDamageState(input({ engine: 0.05 })).engine
    expect(criticalEngine.holes).toBeGreaterThan(damagedEngine.holes)
    expect(criticalEngine.tears).toBeGreaterThan(damagedEngine.tears)
    expect(criticalEngine.stains).toBeGreaterThan(damagedEngine.stains)

    const maxedWing = computeVisualDamageState(input({ leftWing: 0 })).leftWing
    expect(maxedWing).toMatchObject({ tier: 'critical', holes: 18, tears: 5, ribs: 10, strips: 4 })
  })

  test('is deterministic, shares resources and stays within the padded capacity', () => {
    const sample = input({
      leftWing: 0.45, rightWing: 0.62, tail: 0.5,
      structure: 0.55, engine: 0.5, fuel: 0.55, guns: 0.5,
    }, { leakingFuel: true })
    expect(computeVisualDamageState(sample)).toEqual(computeVisualDamageState(sample))
    expect(visualDamageSignature(sample)).toBe(computeVisualDamageState(sample).key)
    expect(visualDamageSignature(input({}))).toBe(0)
    expect(visualDamageSignature(sample)).not.toBe(
      visualDamageSignature(input({ leftWing: 0.45, rightWing: 1, tail: 1 })),
    )
    // Same fabric holes but no leak flag must not collide with a leaking fuel state.
    expect(visualDamageSignature(input({ fuel: 0.5 }))).not.toBe(
      visualDamageSignature(input({ fuel: 0.5 }, { leakingFuel: true })),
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
      stains: 0,
      fragments: 0,
      drawCalls: 0,
      rebuilds: 0,
      sharedTextures: 3,
    })

    expect(visual.update(sample)).toBe(true)
    const firstStats = visual.getStats()
    expect(firstStats.groupVisible).toBe(true)
    expect(firstStats.activeSections).toBe(7)
    expect(firstStats.holes).toBeGreaterThan(0)
    expect(firstStats.tears).toBeGreaterThan(0)
    expect(firstStats.ribs).toBeGreaterThan(0)
    expect(firstStats.strips).toBeGreaterThan(0)
    expect(firstStats.stains).toBeGreaterThan(0)
    expect(firstStats.fragments).toBeGreaterThan(0)
    expect(firstStats.drawCalls).toBe(4)
    expect(firstStats.rebuilds).toBe(1)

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

    const allMax = input({
      leftWing: 0, rightWing: 0, tail: 0, structure: 0, engine: 0, fuel: 0, guns: 0,
    }, { leakingFuel: true, wingDetached: 'left' })
    expect(visual.update(allMax)).toBe(true)
    const maxed = visual.getStats()
    expect(maxed.drawCalls).toBe(4)
    expect(maxed.holes + maxed.tears + maxed.ribs + maxed.strips + maxed.stains + maxed.fragments)
      .toBeLessThanOrEqual(getVisualDamageResourceStats().maxInstances)

    visual.dispose()
    secondVisual.dispose()
    camel.dispose()
    secondCamel.dispose()
  })

  test('shares one geometry, three textures and four materials across every controller', () => {
    const baseline = getVisualDamageResourceStats()
    expect(baseline).toEqual({ geometries: 1, textures: 3, materials: 4, maxInstances: 173 })
    const models = [
      createSopwithCamel({ detailLevel: 'low' }),
      createSopwithCamel({ detailLevel: 'high' }),
      createFokkerDrI({ detailLevel: 'low' }),
    ]
    const visuals = models.map(model => createAircraftVisualDamage(model))
    for (const visual of visuals) {
      visual.update(input({
        leftWing: 0.2, rightWing: 0.5, tail: 0.4,
        structure: 0.5, engine: 0.5, fuel: 0.5, guns: 0.5,
      }, { leakingFuel: true }))
    }
    expect(getVisualDamageResourceStats()).toEqual(baseline)
    for (let i = 0; i < visuals.length; i++) {
      expect(visuals[i]!.getStats().drawCalls).toBeLessThanOrEqual(4)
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

  test('clears stale damage and preserves marks on a damaged replacement from its own snapshot', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)

    visual.update(input({
      leftWing: 0, structure: 0.4, engine: 0.4, fuel: 0.5, guns: 0.4,
    }, { aircraftId: 'camel-1', wingDetached: 'left', leakingFuel: true }))
    expect(visual.getState().leftWing.tier).toBe('lost')
    expect(visual.getState().structure.tier).toBe('damaged')
    expect(visual.getState().fuel.stains).toBeGreaterThan(0)
    expect(camel.components.breakaway.leftWingBay.visible).toBe(false)

    // Replacement airframe must clear all old marks and show only its own damaged snapshot.
    expect(visual.update(input({
      rightWing: 0.5, tail: 0.5, engine: 0.45, fuel: 0.5,
    }, { aircraftId: 'B6289', leakingFuel: true }))).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(visual.getState().structure).toEqual(INTACT)
    expect(visual.getState().guns).toEqual(INTACT)
    expect(visual.getState().rightWing.tier).toBe('damaged')
    expect(visual.getState().tail.tier).toBe('damaged')
    expect(visual.getState().engine.stains).toBeGreaterThan(0)
    expect(visual.getState().fuel.stains).toBeGreaterThan(0)
    expect(camel.components.breakaway.leftWingBay.visible).toBe(true)
    expect(visual.getStats().activeSections).toBe(4)
    const rightState = visual.getState().rightWing
    const rightOnly = computeVisualDamageState(input({ rightWing: 0.5 })).rightWing
    expect(rightState).toEqual(rightOnly)
    expect(visual.getStats().holes).toBeGreaterThan(rightState.holes)

    // Even an identical snapshot for a newly assigned clean airframe forces a clean bind.
    const rebuildsBefore = visual.getStats().rebuilds
    const cleanReplacement = input({}, { aircraftId: 'B3889' })
    expect(visual.update(cleanReplacement)).toBe(true)
    expect(visual.getStats().rebuilds).toBeGreaterThan(rebuildsBefore)
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getState().engine).toEqual(INTACT)
    expect(visual.getState().fuel).toEqual(INTACT)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })
    visual.dispose()
    camel.dispose()
  })

  test('is driven by live snapshots, preserves after partial repair and clears after service repair', () => {
    const damage = new AircraftDamage('camel-1', 4242)
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)
    const origin = { x: 0, y: 300, z: 0 }
    const identity = new THREE.Quaternion()
    let eventId = 0
    const hit = (component: 'leftWing' | 'structure' | 'engine' | 'fuel' | 'guns', hits = 1) => {
      for (let i = 0; i < hits; i++) {
        damage.applyDamageEvent(damageEvent(++eventId), origin, identity, component)
      }
    }

    hit('leftWing', 2)
    expect(visual.update(damage.getSnapshot())).toBe(true)
    expect(visual.getState().leftWing.tier).toBe('damaged')
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getState().tail).toEqual(INTACT)
    expect(visual.getState().structure).toEqual(INTACT)
    expect(visual.getState().engine).toEqual(INTACT)
    expect(visual.getState().fuel).toEqual(INTACT)
    expect(visual.getState().guns).toEqual(INTACT)
    const damagedHoles = visual.getStats().holes

    // In-flight stepping never heals, so the visual snapshot remains persistent.
    for (let i = 0; i < 30; i++) damage.step(STEP_SECONDS)
    expect(visual.update(damage.getSnapshot())).toBe(false)
    expect(visual.getStats().holes).toBe(damagedHoles)

    hit('structure', 3)
    hit('engine', 2)
    hit('fuel', 2)
    hit('guns', 2)
    const combined = damage.getSnapshot()
    expect(combined.leakingFuel).toBe(true)
    expect(combined.onFire).toBe(false)
    expect(visual.update(combined)).toBe(true)
    expect(visual.getState().structure.tier).toBe('critical')
    expect(visual.getState().engine.tier).toBe('damaged')
    expect(visual.getState().fuel.tier).toBe('damaged')
    expect(visual.getState().fuel.stains).toBeGreaterThan(0)
    expect(visual.getState().guns.tier).toBe('damaged')
    expect(visual.getStats().drawCalls).toBe(4)

    // Partial repair: wings/structure/engine/guns restored while fuel still leaks.
    const partial = {
      ...combined,
      condition: {
        ...combined.condition,
        leftWing: 1, structure: 1, engine: 1, guns: 1, tail: 1,
      },
      leakingFuel: true,
    }
    expect(visual.update(partial)).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(visual.getState().structure).toEqual(INTACT)
    expect(visual.getState().engine).toEqual(INTACT)
    expect(visual.getState().guns).toEqual(INTACT)
    expect(visual.getState().fuel.tier).toBe('damaged')
    expect(visual.getState().fuel.stains).toBeGreaterThan(0)
    expect(visual.getStats().activeSections).toBe(1)
    expect(visual.getStats().drawCalls).toBe(2)

    expect(visual.update(combined)).toBe(true)
    expect(damage.serviceRepair(false)).toBe(false)
    expect(visual.update(damage.getSnapshot())).toBe(false)
    expect(damage.serviceRepair(true)).toBe(true)
    expect(visual.update(damage.getSnapshot())).toBe(true)
    expect(visual.getState().fuel).toEqual(INTACT)
    expect(visual.getStats()).toMatchObject({ groupVisible: false, drawCalls: 0 })

    visual.dispose()
    camel.dispose()
  })

  test('reuses the same system on the Fokker Dr.I triplane without stale marks', () => {
    const fokker = createFokkerDrI({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(fokker)
    expect(visual.update(input({
      leftWing: 0.5, tail: 0.2, structure: 0.5, engine: 0.5, fuel: 0.5, guns: 0.5,
    }, { aircraftId: 'dr1-1', leakingFuel: true }))).toBe(true)
    expect(visual.getState().leftWing.tier).toBe('damaged')
    expect(visual.getState().rightWing).toEqual(INTACT)
    expect(visual.getState().tail.tier).toBe('critical')
    expect(visual.getState().structure.tier).toBe('damaged')
    expect(visual.getState().engine.tier).toBe('damaged')
    expect(visual.getState().fuel.stains).toBeGreaterThan(0)
    expect(visual.getState().guns.tier).toBe('damaged')
    expect(visual.getStats().activeSections).toBe(6)
    expect(visual.getStats().drawCalls).toBe(4)

    expect(visual.update(input({ engine: 0.4 }, { aircraftId: 'dr1-2', leakingFuel: false }))).toBe(true)
    expect(visual.getState().leftWing).toEqual(INTACT)
    expect(visual.getState().tail).toEqual(INTACT)
    expect(visual.getState().structure).toEqual(INTACT)
    expect(visual.getState().fuel).toEqual(INTACT)
    expect(visual.getState().guns).toEqual(INTACT)
    expect(visual.getState().engine.tier).toBe('damaged')
    expect(visual.getStats().activeSections).toBe(1)
    visual.dispose()
    fokker.dispose()
  })

  test('keeps cockpit sightline clear of new static airframe marks', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const visual = createAircraftVisualDamage(camel)
    visual.update(input({
      leftWing: 0, rightWing: 0, tail: 0, structure: 0, engine: 0, fuel: 0, guns: 0,
    }, { leakingFuel: true, wingDetached: 'left' }))
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const meshes = ['visual_damage_holes', 'visual_damage_tears', 'visual_damage_ribs_and_strips',
      'visual_damage_oil_and_fuel_stains']
    for (const meshName of meshes) {
      const mesh = camel.root.getObjectByName(meshName) as THREE.InstancedMesh
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        position.setFromMatrixPosition(matrix)
        // The Camel cockpit eye is at (0, 0.68, 0.18) looking down -Z.
        const inSightCorridor = position.z < 0.05 && position.z > -1.9 &&
          Math.abs(position.x) < 0.12 && position.y > 0.56 && position.y < 0.78
        expect(inSightCorridor, `${meshName}[${i}] at ${position.toArray().join(',')}`).toBe(false)
      }
    }
    visual.dispose()
    camel.dispose()
  })

  test('keeps unchanged 2v2 visual updates cheap for intact and damaged snapshots', () => {
    const models = [
      createSopwithCamel({ detailLevel: 'high' }),
      createSopwithCamel({ detailLevel: 'low' }),
      createFokkerDrI({ detailLevel: 'high' }),
      createFokkerDrI({ detailLevel: 'low' }),
    ]
    const visuals = models.map(model => createAircraftVisualDamage(model))
    const intact = input({}, { aircraftId: 'plane' })
    const damaged = input({
      leftWing: 0.5, rightWing: 0.3, tail: 0.5, structure: 0.4,
      engine: 0.4, fuel: 0.5, guns: 0.5,
    }, { aircraftId: 'plane', leakingFuel: true })

    for (const visual of visuals) visual.update(intact)
    const iterations = 20000
    const intactStart = performance.now()
    for (let i = 0; i < iterations; i++) {
      for (const visual of visuals) visual.update(intact)
    }
    const intactMs = performance.now() - intactStart

    for (const visual of visuals) visual.update(damaged)
    const rebuildsAfterFirstDamage = visuals.map(visual => visual.getStats().rebuilds)
    const damagedStart = performance.now()
    for (let i = 0; i < iterations; i++) {
      for (const visual of visuals) visual.update(damaged)
    }
    const damagedMs = performance.now() - damagedStart

    expect(visuals.map(visual => visual.getStats().rebuilds)).toEqual(rebuildsAfterFirstDamage)
    for (const visual of visuals) expect(visual.getStats().drawCalls).toBe(4)
    const damagedPerFrameMs = damagedMs / iterations
    console.log(
      `[D03 update cost] 2v2 4 aircraft unchanged snapshot: ` +
      `intact ${(intactMs / iterations).toFixed(4)} ms/frame, ` +
      `damaged ${damagedPerFrameMs.toFixed(4)} ms/frame ` +
      `(${(intactMs * 1000 / (iterations * 4)).toFixed(3)} / ` +
      `${(damagedMs * 1000 / (iterations * 4)).toFixed(3)} us per aircraft update)`,
    )
    expect(damagedPerFrameMs).toBeLessThan(5)

    for (const visual of visuals) visual.dispose()
    for (const model of models) model.dispose()
  })
})
