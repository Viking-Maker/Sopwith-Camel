import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import {
  createAircraftPilotPosture,
  PILOT_POSTURE_BLEND_SECONDS,
  PILOT_POSTURE_THRESHOLDS,
  pilotPostureTier,
  type PilotPostureInput,
} from './pilot-posture.ts'
import { createFokkerDrI, createSopwithCamel } from './index.ts'
import { AircraftDamage } from '../flight/damage.ts'
import type { DamageEvent } from '../flight/encounter.ts'

function event(projectileId: number, damage = 10): DamageEvent {
  return {
    tick: projectileId,
    timeSeconds: 1 / 60,
    shooterId: 'dr1-1',
    shooterTeam: 'DE',
    targetId: 'camel-1',
    targetTeam: 'RFC',
    projectileId,
    gun: 'left',
    tracer: false,
    position: { x: 0, y: 300, z: 0 },
    shooterPosition: { x: 0, y: 300, z: 100 },
    damage,
    fraction: 0.5,
  }
}

function pilotSnapshot(aircraftId: string, pilot: number, extra: Record<string, unknown> = {}): PilotPostureInput {
  return {
    aircraftId,
    condition: { pilot },
    ...extra,
  } as PilotPostureInput
}

function settle(controller: ReturnType<typeof createAircraftPilotPosture>, snapshot: PilotPostureInput | null) {
  controller.update(snapshot, 0)
  for (let i = 0; i < 30; i++) controller.update(snapshot, 1 / 60)
}

function applyHits(damage: AircraftDamage, component: 'pilot' | 'leftWing' | 'engine' | 'tail', hits: number, start = 1) {
  const origin = { x: 0, y: 300, z: 0 }
  const identity = new THREE.Quaternion()
  for (let i = 0; i < hits; i++) {
    damage.applyDamageEvent(event(start + i), origin, identity, component)
  }
  return damage.getSnapshot()
}

describe('D05 pilot injury posture and animation', () => {
  test('maps existing pilot damage bands to four poses and reserves incapacitation for zero health', () => {
    expect(PILOT_POSTURE_THRESHOLDS).toEqual({ woundedBelow: 0.72, criticalBelow: 0.35 })
    expect(pilotPostureTier(1)).toBe('upright')
    expect(pilotPostureTier(0.72)).toBe('upright')
    expect(pilotPostureTier(0.7199)).toBe('wounded')
    expect(pilotPostureTier(0.35)).toBe('wounded')
    expect(pilotPostureTier(0.3499)).toBe('critical')
    expect(pilotPostureTier(0.001)).toBe('critical')
    expect(pilotPostureTier(0)).toBe('incapacitated')
    expect(pilotPostureTier(-0.1)).toBe('incapacitated')
    expect(pilotPostureTier(Number.NaN)).toBe('upright')

    // Airframe loss fields never collapse a healthy pilot: only pilot health selects the pose.
    const airframeLost = pilotSnapshot('camel-1', 1, {
      destroyed: true,
      outcome: 'structural-failure',
      wingDetached: 'left',
    })
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const posture = createAircraftPilotPosture(camel)
    settle(posture, airframeLost)
    expect(posture.getState()).toMatchObject({
      tier: 'upright',
      targetTier: 'upright',
      marksVisible: false,
      pose: {
        torso: [0, 0, 0],
        head: [0, 0, 0],
        leftArm: [0, 0, 0],
        rightArm: [0, 0, 0],
      },
    })
    posture.dispose()
    camel.dispose()
  })

  test('blends between upright, wounded, critical and incapacitated over roughly 0.4 seconds', () => {
    expect(PILOT_POSTURE_BLEND_SECONDS).toBeGreaterThanOrEqual(0.3)
    expect(PILOT_POSTURE_BLEND_SECONDS).toBeLessThanOrEqual(0.5)
    expect(PILOT_POSTURE_BLEND_SECONDS).toBeCloseTo(0.4, 5)

    const camel = createSopwithCamel({ detailLevel: 'high' })
    const posture = createAircraftPilotPosture(camel)
    const wounded = pilotSnapshot('camel-1', 0.52)

    expect(posture.update(wounded, 0)).toBe(true)
    expect(posture.getState()).toMatchObject({ tier: 'wounded', blend: 0, transitioning: true })
    expect(posture.getState().pose.torso).toEqual([0, 0, 0])

    posture.update(wounded, 0.2)
    const mid = posture.getState()
    expect(mid.transitioning).toBe(true)
    expect(mid.blend).toBeCloseTo(0.5, 3)
    expect(posture.update(wounded, 0.2)).toBe(true)
    const target = posture.getState()
    // Second call completed the remaining 0.2 s.
    expect(target).toMatchObject({ blend: 1, transitioning: false, targetTier: 'wounded' })
    expect(target.pose.torso[2]).toBeCloseTo(0.28, 5)
    expect(target.pose.head[2]).toBeCloseTo(0.52, 5)
    expect(target.pose.leftArm[2]).toBeCloseTo(-0.9, 5)

    // Every tier has a distinct target pose.
    const poses = new Set<string>()
    for (const health of [1, 0.6, 0.2, 0]) {
      settle(posture, pilotSnapshot('camel-1', health))
      poses.add(JSON.stringify(posture.getState().pose))
    }
    expect(poses.size).toBe(4)

    // Rig pivots receive the blended rotations; stable snapshots do no extra work.
    settle(posture, pilotSnapshot('camel-1', 0.2))
    const rig = camel.components.pilotRig!
    expect(rig.torso.rotation.x).toBeCloseTo(-0.28, 5)
    expect(rig.head.rotation.z).toBeCloseTo(0.78, 5)
    expect(rig.leftArm.rotation.x).toBeCloseTo(0.94, 5)
    for (let i = 0; i < 20; i++) expect(posture.update(pilotSnapshot('camel-1', 0.2), 1 / 60)).toBe(false)
    posture.dispose()
    camel.dispose()
  })

  test('keeps injury marks subtle/optional and supports Full, Reduced and Off effects', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const posture = createAircraftPilotPosture(camel)
    const marks = camel.components.pilotRig!.injuryMarks as THREE.Object3D
    const wounded = pilotSnapshot('camel-1', 0.52)

    settle(posture, wounded)
    expect(posture.getState().effects).toBe('Full')
    expect(posture.getState().marksVisible).toBe(true)
    expect(marks.visible).toBe(true)
    const fullPose = posture.getState().pose

    posture.setEffects('Reduced')
    expect(posture.update(wounded, 1 / 60)).toBe(true)
    expect(posture.getState()).toMatchObject({ effects: 'Reduced', marksVisible: false, targetTier: 'wounded' })
    expect(marks.visible).toBe(false)
    expect(posture.getState().pose).toEqual(fullPose)

    posture.setEffects('Off')
    settle(posture, wounded)
    expect(posture.getState()).toMatchObject({ effects: 'Off', targetTier: 'upright', marksVisible: false })
    expect(marks.visible).toBe(false)
    expect(posture.getState().pose).toEqual({
      torso: [0, 0, 0],
      head: [0, 0, 0],
      leftArm: [0, 0, 0],
      rightArm: [0, 0, 0],
    })

    posture.setEffects('Full')
    settle(posture, pilotSnapshot('camel-1', 1))
    expect(posture.getState().marksVisible).toBe(false)
    expect(marks.visible).toBe(false)
    posture.dispose()
    camel.dispose()
  })

  test('keeps pilot posture independent of airframe-only damage and follows pilot-only damage', () => {
    const airframe = new AircraftDamage('camel-1', 4242)
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const posture = createAircraftPilotPosture(camel)

    // Engine and tail hits leave pilot health intact.
    applyHits(airframe, 'engine', 4)
    applyHits(airframe, 'tail', 2, 20)
    expect(airframe.state.pilot).toBe(1)
    settle(posture, airframe.getSnapshot())
    expect(posture.getState()).toMatchObject({ tier: 'upright', marksVisible: false })
    expect(posture.getState().pose.torso).toEqual([0, 0, 0])

    // Structural wing loss destroys the airframe while the healthy pilot stays upright.
    const lostAirframe = new AircraftDamage('camel-1', 77)
    const structural = applyHits(lostAirframe, 'leftWing', 6)
    expect(structural.destroyed).toBe(true)
    expect(structural.outcome).toBe('structural-failure')
    expect(structural.condition.pilot).toBe(1)
    settle(posture, structural)
    expect(posture.getState()).toMatchObject({ tier: 'upright', marksVisible: false })
    expect(posture.getState().pose.torso).toEqual([0, 0, 0])

    // Pilot-only damage progresses wounded -> critical -> incapacitated at zero health.
    const pilotDamage = new AircraftDamage('camel-1', 4242)
    const origin = { x: 0, y: 300, z: 0 }
    const identity = new THREE.Quaternion()
    pilotDamage.applyDamageEvent(event(1), origin, identity, 'pilot')
    pilotDamage.applyDamageEvent(event(2), origin, identity, 'pilot')
    expect(pilotDamage.state.pilot).toBeCloseTo(0.52, 4)
    settle(posture, pilotDamage.getSnapshot())
    expect(posture.getState()).toMatchObject({ tier: 'wounded', marksVisible: true })

    pilotDamage.applyDamageEvent(event(3), origin, identity, 'pilot')
    expect(pilotDamage.state.pilot).toBeCloseTo(0.28, 4)
    settle(posture, pilotDamage.getSnapshot())
    expect(posture.getState().tier).toBe('critical')
    expect(posture.getState().marksVisible).toBe(true)

    pilotDamage.applyDamageEvent(event(4), origin, identity, 'pilot')
    pilotDamage.applyDamageEvent(event(5), origin, identity, 'pilot')
    expect(pilotDamage.state.pilot).toBe(0)
    const incapacitated = pilotDamage.getSnapshot()
    expect(incapacitated.destroyed).toBe(true)
    expect(incapacitated.outcome).toBe('uncontrolled-descent')
    settle(posture, incapacitated)
    expect(posture.getState()).toMatchObject({ tier: 'incapacitated', marksVisible: true })
    expect(posture.getState().pose.torso[2]).toBeCloseTo(0.35, 5)
    expect(posture.getState().pose.torso[0]).toBeCloseTo(-0.9, 5)
    posture.dispose()
    camel.dispose()
  })

  test('returns to upright after treatment, preserves the same pilot condition on transfer and resets on a healthy recruit', () => {
    const source = new AircraftDamage('camel-1', 777)
    const wounded = applyHits(source, 'pilot', 3)
    expect(wounded.condition.pilot).toBeCloseTo(0.28, 4)
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const posture = createAircraftPilotPosture(camel)
    settle(posture, source.getSnapshot())
    const injuredPose = posture.getState().pose
    expect(posture.getState().tier).toBe('critical')

    // Treatment restores pilot health and blends the pose back upright.
    source.treatPilot()
    expect(source.state.pilot).toBe(1)
    settle(posture, source.getSnapshot())
    expect(posture.getState()).toMatchObject({ tier: 'upright', marksVisible: false })
    expect(posture.getState().pose.torso).toEqual([0, 0, 0])

    // Transfer carries the same injured pilot to a replacement airframe.
    const injuredAgain = new AircraftDamage('camel-1', 778)
    applyHits(injuredAgain, 'pilot', 2)
    const replacement = new AircraftDamage('B6289', 778)
    injuredAgain.transferPilotTo(replacement)
    expect(injuredAgain.state.pilot).toBe(1)
    expect(replacement.state.pilot).toBeCloseTo(0.52, 4)
    settle(posture, injuredAgain.getSnapshot())
    expect(posture.getState().tier).toBe('upright')

    // New aircraft identity snaps directly to the transferred pilot's condition.
    const replacementSnapshot = replacement.getSnapshot()
    expect(posture.update(replacementSnapshot, 1 / 60)).toBe(true)
    expect(posture.getState()).toMatchObject({ tier: 'wounded', targetTier: 'wounded', blend: 1 })
    expect(posture.getState().marksVisible).toBe(true)
    expect(posture.getState().pose.torso[2]).toBeCloseTo(0.28, 5)
    expect(posture.getState().pose).not.toEqual(injuredPose)

    // Replacement by a healthy recruit clears stale injury posture and marks immediately.
    const recruit = new AircraftDamage('B7214', 999)
    expect(recruit.state.pilot).toBe(1)
    expect(posture.update(recruit.getSnapshot(), 1 / 60)).toBe(true)
    expect(posture.getState()).toMatchObject({ tier: 'upright', targetTier: 'upright', blend: 1, marksVisible: false })
    expect(posture.getState().pose.torso).toEqual([0, 0, 0])
    expect((camel.components.pilotRig!.injuryMarks as THREE.Object3D).visible).toBe(false)
    posture.dispose()
    camel.dispose()
  })

  test('preserves cockpit visibility/camera anchors and low-detail draw budgets', () => {
    for (const detailLevel of ['high', 'low'] as const) {
      const camel = createSopwithCamel({ detailLevel })
      const posture = createAircraftPilotPosture(camel)
      const stats = camel.getStats()
      const limit = detailLevel === 'low' ? 44 : 50
      expect(stats.estimatedDrawCalls).toBeLessThanOrEqual(limit)
      if (detailLevel === 'low') expect(stats.estimatedDrawCalls).toBeLessThanOrEqual(44)

      const cameraBefore = [
        camel.attachments.cameras.chase.position.toArray(),
        camel.attachments.cameras.cockpit.position.toArray(),
        camel.attachments.cameras.cockpit.quaternion.toArray(),
      ]
      camel.components.pilot.visible = false
      settle(posture, pilotSnapshot('test-camel', 0.2))
      expect(camel.components.pilot.visible).toBe(false)
      expect(camel.components.pilotRig!.torso.rotation.x).toBeCloseTo(-0.28, 5)
      expect(camel.attachments.cameras.cockpit.position.toArray()).toEqual(cameraBefore[1])
      expect(camel.attachments.cameras.cockpit.quaternion.toArray()).toEqual(cameraBefore[2])
      expect(camel.attachments.cameras.chase.position.toArray()).toEqual(cameraBefore[0])

      // Optional marks remain inside the existing draw-call budgets when enabled.
      camel.components.pilot.visible = true
      posture.setEffects('Full')
      settle(posture, pilotSnapshot('test-camel', 0.2))
      expect(camel.components.pilotRig!.injuryMarks!.visible).toBe(true)
      expect(camel.getStats().estimatedDrawCalls).toBeLessThanOrEqual(limit)

      const beforeDisabled = camel.getStats().estimatedDrawCalls
      posture.setEffects('Reduced')
      posture.update(pilotSnapshot('test-camel', 0.2), 1 / 60)
      expect(camel.getStats().estimatedDrawCalls).toBe(beforeDisabled - 1)

      let changed = 0
      for (let i = 0; i < 500; i++) {
        if (posture.update(pilotSnapshot('test-camel', 0.2), 1 / 60)) changed += 1
      }
      expect(changed).toBe(0)
      posture.dispose()
      camel.dispose()
    }

    // Models without an articulated pilot rig (Fokker Dr.I) remain safe no-ops.
    const fokker = createFokkerDrI({ detailLevel: 'low' })
    expect(fokker.components.pilotRig).toBeUndefined()
    const fallback = createAircraftPilotPosture(fokker)
    expect(fallback.update(pilotSnapshot('dr1-1', 0.2), 1 / 60)).toBe(true)
    expect(fallback.getState().marksVisible).toBe(false)
    expect(fallback.getState().tier).toBe('critical')
    fallback.dispose()
    fokker.dispose()
  })
})
