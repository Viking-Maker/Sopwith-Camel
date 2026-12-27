import { describe, expect, test } from 'vitest'
import { Quaternion } from 'three'
import { sopwithCamel, STEP_SECONDS } from '../physics/flight.ts'
import { AircraftDamage, classifyLocalHit } from './damage.ts'
import type { DamageEvent } from './encounter.ts'
import { FirstContactEncounter } from './encounter.ts'

function makeEvent(
  targetId: string,
  projectileId: number,
  position: { x: number; y: number; z: number },
  damage = 10,
  shooterId = 'dr1-1',
): DamageEvent {
  return {
    tick: 1,
    timeSeconds: STEP_SECONDS,
    shooterId,
    shooterTeam: shooterId === 'dr1-1' ? 'DE' : 'RFC',
    targetId,
    targetTeam: targetId === 'camel-1' ? 'RFC' : 'DE',
    projectileId,
    gun: 'left',
    tracer: false,
    position,
    shooterPosition: { x: 0, y: 300, z: 100 },
    damage,
    fraction: 0.5,
  }
}

describe('AircraftDamage core model (A09)', () => {
  const origin = { x: 0, y: 300, z: 0 }
  const identity = new Quaternion()

  test('classifies aircraft-local hit positions accurately across components', () => {
    expect(classifyLocalHit({ x: 0, y: 0, z: -1.4 }, 0.9)).toBe('engine')
    expect(classifyLocalHit({ x: 0, y: 0.5, z: -1.2 }, 0.9)).toBe('guns')
    expect(classifyLocalHit({ x: -2.0, y: 0, z: 0 }, 0.9)).toBe('leftWing')
    expect(classifyLocalHit({ x: 2.0, y: 0, z: 0 }, 0.9)).toBe('rightWing')
    expect(classifyLocalHit({ x: 0, y: 0, z: 2.2 }, 0.9)).toBe('tail')
    expect(classifyLocalHit({ x: 0, y: 0.25, z: 0.1 }, 0.1)).toBe('pilot')
    expect(classifyLocalHit({ x: 0, y: -0.1, z: -0.2 }, 0.9)).toBe('fuel')
  })

  test('prevents duplicate projectile impacts and duplicate destruction events', () => {
    const dmg = new AircraftDamage('camel-1', 1234)
    const ev = makeEvent('camel-1', 77, { x: 0, y: 0, z: -1.4 })
    const first = dmg.applyDamageEvent(ev, origin, identity, 'engine')
    const duplicate = dmg.applyDamageEvent(ev, origin, identity, 'engine')

    expect(first).not.toBeNull()
    expect(duplicate).toBeNull()
    expect(dmg.getSnapshot().hitCount).toBe(1)

    let newlyDestroyedCount = 0
    for (let i = 1; i <= 15; i++) {
      const res = dmg.applyDamageEvent(
        makeEvent('camel-1', 100 + i, { x: -2.2, y: 0, z: 0 }),
        origin,
        identity,
        'leftWing',
      )
      if (res?.newlyDestroyed) newlyDestroyedCount += 1
    }
    expect(dmg.isDestroyed).toBe(true)
    expect(newlyDestroyedCount).toBe(1)
  })

  test('damage limits, handling modifiers, and asymmetric wing roll bias stay bounded', () => {
    const dmg = new AircraftDamage('camel-1', 42)
    // Damage engine
    for (let i = 1; i <= 4; i++) {
      dmg.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: -1.4 }), origin, identity, 'engine')
    }
    const engConfig = dmg.applyToConfig(sopwithCamel)
    expect(engConfig.maxThrustAcceleration).toBeLessThan(sopwithCamel.maxThrustAcceleration)
    expect(engConfig.maxThrustAcceleration).toBeGreaterThanOrEqual(0)

    // Damage right wing -> mild positive roll bias & reduced rollRate
    for (let i = 10; i <= 13; i++) {
      dmg.applyDamageEvent(makeEvent('camel-1', i, { x: 2.0, y: 300, z: 0 }), origin, identity, 'rightWing')
    }
    const wingConfig = dmg.applyToConfig(sopwithCamel)
    const mod = dmg.getControlModifiers()
    expect(wingConfig.rollRate).toBeLessThan(sopwithCamel.rollRate)
    expect(mod.rollBias).toBeGreaterThan(0)
    expect(mod.rollBias).toBeLessThanOrEqual(dmg.tuning.maxAsymmetricRollBias)

    // Damage tail -> reduced turnAssist and pitchRate
    for (let i = 20; i <= 22; i++) {
      dmg.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: 2.2 }), origin, identity, 'tail')
    }
    const tailConfig = dmg.applyToConfig(sopwithCamel)
    expect(tailConfig.turnAssist).toBeLessThan(wingConfig.turnAssist)
    expect(tailConfig.pitchRate).toBeLessThan(wingConfig.pitchRate)
  })

  test('fuel leaks and fire progress deterministically without any in-flight healing', () => {
    const a = new AircraftDamage('camel-1', 999, { fuelFireChancePerHit: 1 })
    const b = new AircraftDamage('camel-1', 999, { fuelFireChancePerHit: 1 })

    for (let i = 1; i <= 4; i++) {
      a.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: -0.2 }), origin, identity, 'fuel')
      b.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: -0.2 }), origin, identity, 'fuel')
    }
    expect(a.isLeakingFuel).toBe(true)
    expect(a.isOnFire).toBe(true)
    expect(a.state).toEqual(b.state)

    const structBefore = a.state.structure
    const fuelBefore = a.state.fuel
    for (let i = 0; i < 60 * 5; i++) {
      a.step(STEP_SECONDS)
    }
    expect(a.state.structure).toBeLessThan(structBefore)
    expect(a.state.fuel).toBeLessThan(fuelBefore)
    expect(a.state.pilot).toBeLessThan(1)
  })

  test('destroyed aircraft stops firing and engine failure permits gliding before forced landing', () => {
    const dmg = new AircraftDamage('camel-1', 55)
    for (let i = 1; i <= 6; i++) {
      dmg.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: -1.4 }), origin, identity, 'engine')
    }
    expect(dmg.engineFailed).toBe(true)
    expect(dmg.getControlModifiers().powerFactor).toBe(0)
    // Engine out does not instantly destroy the aircraft — player can glide!
    expect(dmg.isDestroyed).toBe(false)

    // Safe forced landing sets forced-landing outcome without repairing
    dmg.recordGroundImpact(true)
    expect(dmg.destructionOutcome).toBe('forced-landing')
    expect(dmg.shouldAllowFire(true)).toBe(false)

    // In-flight repair is rejected; repair is only eligible when serviceEligible is true
    expect(dmg.serviceRepair(false)).toBe(false)
    expect(dmg.isDestroyed).toBe(true)
    expect(dmg.serviceRepair(true)).toBe(true)
    expect(dmg.isDestroyed).toBe(false)
    expect(dmg.state.engine).toBe(1)
  })

  test('no healing occurs in flight and both player and enemy share AircraftDamage in encounter', () => {
    const encounter = new FirstContactEncounter({ enabled: true })
    encounter.playerDamage.applyDamageEvent(
      makeEvent('camel-1', 1, { x: 0, y: 300, z: -1.4 }),
      origin,
      identity,
      'engine',
    )
    encounter.enemyDamage.applyDamageEvent(
      makeEvent('dr1-1', 2, { x: 0, y: 300, z: 2.2 }, 10, 'camel-1'),
      origin,
      identity,
      'tail',
    )

    const pEngineBefore = encounter.playerDamage.state.engine
    const eTailBefore = encounter.enemyDamage.state.tail
    for (let i = 0; i < 60 * 10; i++) {
      encounter.playerDamage.step(STEP_SECONDS)
      encounter.enemyDamage.step(STEP_SECONDS)
    }
    expect(encounter.playerDamage.state.engine).toBe(pEngineBefore)
    expect(encounter.enemyDamage.state.tail).toBe(eTailBefore)

    // Reset restores both aircraft cleanly
    encounter.reset()
    expect(encounter.playerDamage.isDamaged).toBe(false)
    expect(encounter.enemyDamage.isDamaged).toBe(false)
  })

  test('pilot incapacitation triggers uncontrolled-descent independently of aircraft structure', () => {
    const dmg = new AircraftDamage('camel-1', 7)
    for (let i = 1; i <= 5; i++) {
      dmg.applyDamageEvent(makeEvent('camel-1', i, { x: 0, y: 300, z: 0.1 }), origin, identity, 'pilot')
    }
    expect(dmg.state.pilot).toBe(0)
    expect(dmg.state.structure).toBeGreaterThan(0.5)
    expect(dmg.isDestroyed).toBe(true)
    expect(dmg.destructionOutcome).toBe('uncontrolled-descent')
    expect(dmg.shouldAllowFire(true)).toBe(false)
  })

  test('the crashed Fokker stops on the ground and cannot fire', () => {
    const encounter = new FirstContactEncounter({ enabled: true })
    const player = encounter.enemyState
    const terrain = () => 500
    encounter.stepTick(player, player, terrain)
    expect(encounter.enemyCrashed).toBe(true)
    const wreck = encounter.enemyState.position.clone()
    for (let i = 0; i < 60; i++) encounter.stepTick(player, player, terrain)
    expect(encounter.enemyState.position).toEqual(wreck)
    expect(encounter.enemyState.speed).toBe(0)
    expect(encounter.triggering).toBe(false)
  })

  test('ground impact triggers ground-impact destruction outcome without duplication', () => {
    const dmg = new AircraftDamage('dr1-1', 9)
    expect(dmg.recordGroundImpact(false)).toBe(true)
    expect(dmg.recordGroundImpact(false)).toBe(false)
    expect(dmg.isDestroyed).toBe(true)
    expect(dmg.destructionOutcome).toBe('ground-impact')
    expect(dmg.getSnapshot().detachedPartsCount).toBeGreaterThan(0)
  })
})
