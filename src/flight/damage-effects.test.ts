import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import { createFokkerDrI, createSopwithCamel } from '../aircraft'
import type { AircraftCondition, AircraftDamageSnapshot, DamageAppliedEvent } from './damage'
import { DamageEffects, deriveDamageEffectProfile, type DamageEffectSource } from './damage-effects'

const CONDITION: AircraftCondition = {
  structure: 1, engine: 1, leftWing: 1, rightWing: 1, tail: 1, fuel: 1, guns: 1, pilot: 1,
}

function snapshot(
  overrides: Partial<Omit<AircraftDamageSnapshot, 'condition'>> & { condition?: Partial<AircraftCondition> } = {},
): AircraftDamageSnapshot {
  const { condition, ...rest } = overrides
  return {
    aircraftId: 'camel-1',
    leakingFuel: false,
    onFire: false,
    fireIntensity: 0,
    smokeLevel: 'none',
    destroyed: false,
    outcome: 'none',
    engineFailed: false,
    wingDetached: null,
    propellerFactor: 1,
    canFireGuns: true,
    hitCount: 0,
    detachedPartsCount: 0,
    lastComponentHit: null,
    recentHitFlash: 0,
    repairAvailable: false,
    ...rest,
    condition: { ...CONDITION, ...condition },
  }
}

function makeSource(id = 'player', isPlayer = true): {
  source: DamageEffectSource
  root: THREE.Group
} {
  const root = new THREE.Group()
  const exhaust = new THREE.Object3D()
  exhaust.position.set(0, -0.45, -1.58)
  const cowlLeft = new THREE.Object3D()
  cowlLeft.position.set(-0.455, -0.04, -1.54)
  const cowlRight = new THREE.Object3D()
  cowlRight.position.set(0.455, -0.04, -1.54)
  const fuelLeft = new THREE.Object3D()
  fuelLeft.position.set(-0.432, 0.08, -0.35)
  const fuelRight = new THREE.Object3D()
  fuelRight.position.set(0.432, 0.08, -0.35)
  const fuelVent = new THREE.Object3D()
  fuelVent.position.set(0, 0.43, 0.72)
  root.add(exhaust, cowlLeft, cowlRight, fuelLeft, fuelRight, fuelVent)
  root.updateMatrixWorld(true)
  return {
    root,
    source: {
      id,
      isPlayer,
      snapshot: null,
      orientation: root.quaternion,
      exhaust,
      cowlLeft,
      cowlRight,
      fuelLeft,
      fuelRight,
      fuelVent,
    },
  }
}

function event(overrides: Partial<DamageAppliedEvent> = {}): DamageAppliedEvent {
  return {
    aircraftId: 'camel-1',
    component: 'structure',
    localHit: { x: 0, y: 0, z: 0 },
    worldHit: { x: 0, y: 300, z: 0 },
    damageAmount: 0.18,
    startedLeak: false,
    startedFire: false,
    pilotInjured: false,
    outcome: 'structural-failure',
    newlyDestroyed: true,
    ...overrides,
  }
}

describe('D04 damage effects', () => {
  test('derives smoke, burning, engine failure and vapour from the snapshot only', () => {
    const engineOnly = deriveDamageEffectProfile(snapshot({
      condition: { engine: 0.2 }, smokeLevel: 'heavy',
    }))
    expect(engineOnly).toMatchObject({
      active: true, burning: false, engineOut: false, structuralBreakup: false, vapour: false, smoke: 'heavy',
    })

    const leakOnly = deriveDamageEffectProfile(snapshot({
      condition: { fuel: 0.6 }, leakingFuel: true, smokeLevel: 'light',
    }))
    expect(leakOnly).toMatchObject({
      active: true, burning: false, vapour: true, smoke: 'none',
    })

    const engineOut = deriveDamageEffectProfile(snapshot({
      condition: { engine: 0 }, engineFailed: true, smokeLevel: 'heavy',
    }))
    expect(engineOut).toMatchObject({
      active: true, burning: false, engineOut: true, vapour: false, smoke: 'heavy',
    })

    const fire = deriveDamageEffectProfile(snapshot({
      condition: { fuel: 0.4 }, leakingFuel: true, onFire: true, fireIntensity: 0.9, smokeLevel: 'heavy',
    }))
    expect(fire).toMatchObject({ burning: true, vapour: false, smoke: 'heavy' })
    expect(fire.fireIntensity).toBeCloseTo(0.9)

    const structural = deriveDamageEffectProfile(snapshot({
      destroyed: true, outcome: 'structural-failure', onFire: true, smokeLevel: 'heavy',
    }))
    expect(structural).toMatchObject({
      active: true, burning: false, structuralBreakup: true, smoke: 'heavy',
    })

    const burningLoss = deriveDamageEffectProfile(snapshot({
      destroyed: true, outcome: 'burning', onFire: true, smokeLevel: 'heavy',
    }))
    expect(burningLoss).toMatchObject({
      active: true, burning: true, structuralBreakup: false, smoke: 'heavy',
    })

    const intact = deriveDamageEffectProfile(snapshot())
    expect(intact.active).toBe(false)
    expect(deriveDamageEffectProfile(null).active).toBe(false)
  })

  test('damaged engine alone never emits fire; leak emits vapour; fire emits cowl-side flames', () => {
    const effects = new DamageEffects()
    const camera = new THREE.Quaternion()
    const { source } = makeSource()
    const sources = [source]

    source.snapshot = snapshot({ condition: { engine: 0.2 }, smokeLevel: 'heavy' })
    for (let i = 0; i < 40; i++) effects.updateAll(1 / 60, camera, sources)
    let stats = effects.getStats()
    expect(stats.drawCalls).toBe(3)
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeFlames).toBe(0)
    expect(stats.activeVapour).toBe(0)

    effects.reset()
    source.snapshot = snapshot({
      condition: { fuel: 0.6 }, leakingFuel: true, smokeLevel: 'light',
    })
    for (let i = 0; i < 40; i++) effects.updateAll(1 / 60, camera, sources)
    stats = effects.getStats()
    expect(stats.activeVapour).toBeGreaterThan(0)
    expect(stats.activeSmoke).toBe(stats.activeVapour)
    expect(stats.activeFlames).toBe(0)

    effects.reset()
    source.snapshot = snapshot({
      condition: { fuel: 0.4, engine: 0.7 },
      leakingFuel: true,
      onFire: true,
      fireIntensity: 1,
      smokeLevel: 'heavy',
    })
    for (let i = 0; i < 40; i++) effects.updateAll(1 / 60, camera, sources)
    stats = effects.getStats()
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeFlames).toBeGreaterThan(0)
    expect(stats.activeVapour).toBe(0)

    effects.dispose()
  })

  test('player flames stay short, on both cowl sides, below the cockpit sightline', () => {
    const effects = new DamageEffects()
    const camera = new THREE.Quaternion()
    const camel = createSopwithCamel({ detailLevel: 'low' })
    camel.root.updateMatrixWorld(true)
    const source: DamageEffectSource = {
      id: 'player',
      isPlayer: true,
      snapshot: snapshot({
        condition: { fuel: 0.4 }, leakingFuel: true, onFire: true, fireIntensity: 1, smokeLevel: 'heavy',
      }),
      orientation: camel.root.quaternion,
      exhaust: camel.attachments.engineExhaust,
      cowlLeft: camel.attachments.engineCowl.left,
      cowlRight: camel.attachments.engineCowl.right,
      fuelLeft: camel.attachments.fuelTank.left,
      fuelRight: camel.attachments.fuelTank.right,
      fuelVent: camel.attachments.fuelTank.vent,
    }
    const sources = [source]
    for (let i = 0; i < 45; i++) effects.updateAll(1 / 60, camera, sources)

    const flameMesh = (effects as unknown as { flameMesh: THREE.InstancedMesh }).flameMesh
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    let active = 0
    let leftSide = 0
    let rightSide = 0
    for (let i = 0; i < flameMesh.count; i++) {
      flameMesh.getMatrixAt(i, matrix)
      position.setFromMatrixPosition(matrix)
      scale.setFromMatrixScale(matrix)
      if (scale.lengthSq() < 1e-8) continue
      active += 1
      if (position.x < -0.3) leftSide += 1
      if (position.x > 0.3) rightSide += 1
      // Short licks sit beside the cowl, well below the cockpit eye (y=0.68) and upper wing.
      expect(position.z).toBeLessThan(-1.25)
      expect(position.z).toBeGreaterThan(-1.7)
      expect(position.y).toBeLessThan(0.35)
      expect(Math.abs(position.x)).toBeGreaterThan(0.3)
      expect(scale.x).toBeLessThan(1.05)
    }
    expect(active).toBeGreaterThan(0)
    expect(leftSide).toBeGreaterThan(0)
    expect(rightSide).toBeGreaterThan(0)
    expect(effects.getStats().activeFlames).toBe(active)

    effects.dispose()
    camel.dispose()
  })

  test('model anchors are symmetric and aligned with the D03 cowl and fuel zones', () => {
    const camel = createSopwithCamel({ detailLevel: 'low' })
    const fokker = createFokkerDrI({ detailLevel: 'low' })
    for (const model of [camel, fokker]) {
      const { engineCowl, fuelTank, engineExhaust } = model.attachments
      expect(engineCowl.left.position.x).toBeCloseTo(-engineCowl.right.position.x, 5)
      expect(engineCowl.left.position.z).toBeLessThan(-1.4)
      expect(engineCowl.left.position.z).toBeGreaterThan(-1.7)
      expect(Math.abs(engineCowl.left.position.y)).toBeLessThan(0.15)
      expect(fuelTank.left.position.x).toBeCloseTo(-fuelTank.right.position.x, 5)
      expect(fuelTank.left.position.z).toBeGreaterThan(-0.9)
      expect(fuelTank.left.position.z).toBeLessThan(0.5)
      expect(fuelTank.vent.position.z).toBeGreaterThan(0.6)
      expect(fuelTank.vent.position.z).toBeLessThan(1.1)
      expect(engineExhaust.position.y).toBeLessThan(-0.3)
    }
    camel.dispose()
    fokker.dispose()
  })

  test('distinguishes structural breakup from a burning loss', () => {
    const effects = new DamageEffects()
    effects.ingestDamageEvent(event({ outcome: 'structural-failure', newlyDestroyed: true, startedFire: false }))
    effects.updateAll(1 / 60, new THREE.Quaternion(), [])
    let stats = effects.getStats()
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeParts).toBeGreaterThan(0)
    expect(stats.activeFlames).toBe(0)

    effects.reset()
    effects.ingestDamageEvent(event({
      aircraftId: 'dr1-1', outcome: 'burning', newlyDestroyed: true, startedFire: true,
    }))
    effects.updateAll(1 / 60, new THREE.Quaternion(), [])
    stats = effects.getStats()
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeFlames).toBeGreaterThan(0)

    effects.reset()
    effects.breakup(new THREE.Vector3(0, 300, 0), false)
    effects.updateAll(1 / 60, new THREE.Quaternion(), [])
    stats = effects.getStats()
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeFlames).toBe(0)
    effects.reset()
    effects.breakup(new THREE.Vector3(0, 300, 0), true)
    effects.updateAll(1 / 60, new THREE.Quaternion(), [])
    expect(effects.getStats().activeFlames).toBeGreaterThan(0)
    effects.dispose()
  })

  test('clears stale trails on repair, extinguishing, swapping aircraft, hidden views and restart', () => {
    const effects = new DamageEffects()
    const camera = new THREE.Quaternion()
    const { source } = makeSource()
    const sources = [source]

    const burning = () => snapshot({
      condition: { fuel: 0.4, engine: 0.6 },
      leakingFuel: true,
      onFire: true,
      fireIntensity: 0.9,
      smokeLevel: 'heavy',
    })
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) effects.updateAll(1 / 60, camera, sources)
    }

    // Extinguishing stops flames immediately while fuel vapour remains.
    source.snapshot = burning()
    run(40)
    expect(effects.getStats().activeFlames).toBeGreaterThan(0)
    expect(effects.getStats().activeSmoke).toBeGreaterThan(0)
    source.snapshot = snapshot({
      condition: { fuel: 0.5 }, leakingFuel: true, onFire: false, smokeLevel: 'light',
    })
    effects.updateAll(1 / 60, camera, sources)
    expect(effects.getStats().activeFlames).toBe(0)
    run(30)
    expect(effects.getStats().activeVapour).toBeGreaterThan(0)
    expect(effects.getStats().activeFlames).toBe(0)

    // Repair clears every trail from that aircraft.
    source.snapshot = snapshot()
    effects.updateAll(1 / 60, camera, sources)
    expect(effects.getStats()).toMatchObject({
      activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0,
    })

    // Swapping aircraft clears old trails even if the replacement is also damaged.
    source.snapshot = burning()
    run(40)
    expect(effects.getStats().activeSmoke).toBeGreaterThan(0)
    source.snapshot = snapshot({
      aircraftId: 'camel-2', condition: { engine: 0.5 }, smokeLevel: 'light',
    })
    effects.updateAll(1 / 60, camera, sources)
    expect(effects.getStats().activeVapour).toBe(0)
    expect(effects.getStats().activeFlames).toBe(0)
    expect(effects.getStats().activeSmoke).toBe(0)

    // Changing view / hiding the source passes null and clears stale world trails.
    source.snapshot = burning()
    run(40)
    expect(effects.getStats().activeSmoke).toBeGreaterThan(0)
    source.snapshot = null
    effects.updateAll(1 / 60, camera, sources)
    expect(effects.getStats()).toMatchObject({
      activeSmoke: 0, activeVapour: 0, activeFlames: 0,
    })

    // Restart clears every source and particle immediately.
    source.snapshot = burning()
    run(40)
    expect(effects.getStats().activeFlames).toBeGreaterThan(0)
    effects.reset()
    expect(effects.getStats()).toMatchObject({
      activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0, activeSources: 0, drawCalls: 3,
    })

    effects.dispose()
  })

  test('pools 2v2 effects within global bounds across sustained burning and vapour', () => {
    const effects = new DamageEffects()
    const camera = new THREE.Quaternion()
    const roots: THREE.Group[] = []
    const sources = ['player', 'wingman', 'enemyLead', 'enemyWing'].map((id, index) => {
      const { source, root } = makeSource(id, index < 2)
      roots.push(root)
      source.snapshot = snapshot({
        aircraftId: id,
        condition: { fuel: 0.3, engine: 0.1, structure: 0.3 },
        leakingFuel: true,
        onFire: true,
        fireIntensity: 1,
        smokeLevel: 'heavy',
      })
      return source
    })
    for (let i = 0; i < 1200; i++) effects.updateAll(1 / 60, camera, sources)
    const stats = effects.getStats()
    expect(stats.activeSources).toBe(4)
    expect(stats.drawCalls).toBe(3)
    expect(stats.maxSmoke).toBe(160)
    expect(stats.maxFlames).toBe(48)
    expect(stats.maxParts).toBe(36)
    expect(stats.activeSmoke).toBeGreaterThan(0)
    expect(stats.activeSmoke).toBeLessThanOrEqual(stats.maxSmoke)
    expect(stats.activeFlames).toBeGreaterThan(0)
    expect(stats.activeFlames).toBeLessThanOrEqual(stats.maxFlames)
    expect(stats.activeParts).toBeLessThanOrEqual(stats.maxParts)

    // A structural breakup burst remains bounded alongside four burning aircraft.
    for (let i = 0; i < 8; i++) effects.breakup(new THREE.Vector3(i * 10, 300, 0), i % 2 === 0)
    for (let i = 0; i < 120; i++) effects.updateAll(1 / 60, camera, sources)
    const burst = effects.getStats()
    expect(burst.activeParts).toBeLessThanOrEqual(burst.maxParts)
    expect(burst.activeFlames).toBeLessThanOrEqual(burst.maxFlames)
    expect(burst.activeSmoke).toBeLessThanOrEqual(burst.maxSmoke)

    effects.dispose()
    for (const root of roots) root.clear()
  })

  test('keeps 2v2 effect update cost bounded against the intact scenario', () => {
    const effects = new DamageEffects()
    const camera = new THREE.Quaternion()
    const roots: THREE.Group[] = []
    const intactSources = ['player', 'wingman', 'enemyLead', 'enemyWing'].map((id, index) => {
      const { source, root } = makeSource(id, index < 2)
      roots.push(root)
      source.snapshot = snapshot({ aircraftId: id })
      return source
    })
    const burningSources = intactSources.map(source => ({
      ...source,
      snapshot: snapshot({
        aircraftId: source.id,
        condition: { fuel: 0.3, engine: 0.1, structure: 0.3 },
        leakingFuel: true,
        onFire: true,
        fireIntensity: 1,
        smokeLevel: 'heavy',
      }),
    }))

    for (let i = 0; i < 60; i++) effects.updateAll(1 / 60, camera, intactSources)
    const iterations = 10000
    const intactStart = performance.now()
    for (let i = 0; i < iterations; i++) {
      effects.updateAll(1 / 60, camera, intactSources)
    }
    const intactMs = performance.now() - intactStart

    for (let i = 0; i < 120; i++) effects.updateAll(1 / 60, camera, burningSources)
    const damagedStart = performance.now()
    for (let i = 0; i < iterations; i++) {
      effects.updateAll(1 / 60, camera, burningSources)
    }
    const damagedMs = performance.now() - damagedStart
    const intactPerFrame = intactMs / iterations
    const damagedPerFrame = damagedMs / iterations
    console.log(
      `[D04 update cost] 2v2 4 aircraft: intact ${intactPerFrame.toFixed(4)} ms/frame, ` +
      `burning+leaking+engine-out ${damagedPerFrame.toFixed(4)} ms/frame ` +
      `(delta ${(damagedPerFrame - intactPerFrame).toFixed(4)} ms/frame)`,
    )
    expect(damagedPerFrame).toBeLessThan(5)

    effects.dispose()
    for (const root of roots) root.clear()
  })
})
