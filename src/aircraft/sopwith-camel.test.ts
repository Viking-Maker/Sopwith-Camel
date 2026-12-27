import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  CAMEL_LIVERY_RNAS_10,
  createSopwithCamel,
  SOPWITH_CAMEL_F1_SPEC,
  sopwithCamelFactory,
} from './index.ts'

describe('Sopwith Camel F.1 procedural aircraft factory', () => {
  it('constructs a historically proportioned aircraft matching technical conventions', () => {
    const camel = sopwithCamelFactory.create({ detailLevel: 'high' })
    expect(camel.spec.id).toBe('sopwith-camel-f1')
    expect(camel.detailLevel).toBe('high')
    expect(camel.quaternion).toBe(camel.root.quaternion)

    // Measure bounding box in local aircraft coordinates (+Y up, -Z forward, +X right)
    camel.root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(camel.root)
    const size = new THREE.Vector3()
    box.getSize(size)

    // Wingspan: 8.53 m (±0.08 m tolerance)
    expect(size.x).toBeGreaterThan(8.45)
    expect(size.x).toBeLessThan(8.62)

    // Overall length: 5.72 m (±0.10 m tolerance)
    expect(size.z).toBeGreaterThan(5.62)
    expect(size.z).toBeLessThan(5.82)

    // Vertical span including 2.59 m propeller disc arc (+1.295 m) down to main tire bottom (-1.39 m) ≈ 2.685 m
    expect(size.y).toBeGreaterThan(2.45)
    expect(size.y).toBeLessThan(2.74)

    // Origin near CG: nose is negative Z, tail is positive Z
    expect(box.min.z).toBeLessThan(-1.8)
    expect(box.max.z).toBeGreaterThan(3.4)

    camel.dispose()
  })

  it('exposes all required named components, breakaway groups, and attachment points', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })

    const requiredGroups = [
      camel.components.fuselage,
      camel.components.engineCowling,
      camel.components.rotaryEngine,
      camel.components.propeller,
      camel.components.propellerBlades,
      camel.components.wings,
      camel.components.upperWing,
      camel.components.lowerWingLeft,
      camel.components.lowerWingRight,
      camel.components.aileronUpperLeft,
      camel.components.aileronUpperRight,
      camel.components.aileronLowerLeft,
      camel.components.aileronLowerRight,
      camel.components.strutsAndWires,
      camel.components.tail,
      camel.components.horizontalStabilizer,
      camel.components.elevatorLeft,
      camel.components.elevatorRight,
      camel.components.verticalFin,
      camel.components.rudder,
      camel.components.landingGear,
      camel.components.wheelLeft,
      camel.components.wheelRight,
      camel.components.tailSkid,
      camel.components.guns,
      camel.components.cockpit,
      camel.components.pilot,
      camel.components.scarf,
      camel.components.breakaway.leftWingBay,
      camel.components.breakaway.rightWingBay,
      camel.components.breakaway.tailSection,
      camel.components.breakaway.undercarriage,
      camel.components.breakaway.propellerAssembly,
    ]

    for (const group of requiredGroups) {
      expect(group).toBeInstanceOf(THREE.Object3D)
      expect(group.name.length).toBeGreaterThan(0)
    }

    // Gun muzzles sit forward of origin (-Z) and symmetric in X
    expect(camel.attachments.gunMuzzles.left.position.z).toBeLessThan(-1.2)
    expect(camel.attachments.gunMuzzles.right.position.z).toBeLessThan(-1.2)
    expect(camel.attachments.gunMuzzles.left.position.x).toBeCloseTo(
      -camel.attachments.gunMuzzles.right.position.x,
      4,
    )

    // Camera attachment points and ground contacts exist in expected regions
    expect(camel.attachments.cameras.chase.position.z).toBeGreaterThan(3)
    expect(camel.attachments.cameras.cockpit.position.y).toBeGreaterThan(0.4)
    expect(camel.attachments.groundContacts.leftWheel.position.y).toBeLessThan(-1.2)
    expect(camel.attachments.groundContacts.tailSkid.position.z).toBeGreaterThan(2.5)

    camel.dispose()
  })

  it('clamps control-surface deflections, blends propeller visuals, and animates scarf', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const limits = SOPWITH_CAMEL_F1_SPEC.controlLimits

    // Push out-of-range inputs and verify strict clamping
    camel.setAnimationState({
      aileron: 5.0,
      elevator: -4.2,
      rudder: 9.0,
      propellerRadPerSec: 120,
      airspeedMps: 45,
    })

    expect(camel.animationState.aileron).toBe(1)
    expect(camel.animationState.elevator).toBe(-1)
    expect(camel.animationState.rudder).toBe(1)

    // Right roll: right aileron trailing edge up (-X), left down (+X)
    expect(camel.components.aileronUpperRight.rotation.x).toBeCloseTo(-limits.aileronMaxRad, 5)
    expect(camel.components.aileronLowerRight.rotation.x).toBeCloseTo(-limits.aileronMaxRad, 5)
    expect(camel.components.aileronUpperLeft.rotation.x).toBeCloseTo(limits.aileronMaxRad, 5)
    expect(camel.components.aileronLowerLeft.rotation.x).toBeCloseTo(limits.aileronMaxRad, 5)

    // Pitch down (-1): elevator trailing edge down (+X)
    expect(camel.components.elevatorLeft.rotation.x).toBeCloseTo(limits.elevatorMaxRad, 5)
    expect(camel.components.elevatorRight.rotation.x).toBeCloseTo(limits.elevatorMaxRad, 5)

    // Right yaw (+1): rudder trailing edge right (+Y)
    expect(camel.components.rudder.rotation.y).toBeCloseTo(limits.rudderMaxRad, 5)

    // Spinning propeller activates blur disc and rotates both blades and rotary engine
    expect(camel.components.propellerBlurDisc.visible).toBe(true)
    const propBefore = camel.components.propellerBlades.rotation.z
    const engineBefore = camel.components.rotaryEngine.rotation.z
    const scarfMesh = camel.components.scarf.children[0] as THREE.Mesh
    const scarfPosBefore = Array.from(scarfMesh.geometry.getAttribute('position').array)

    camel.update(0.05)

    expect(camel.components.propellerBlades.rotation.z).toBeCloseTo(propBefore + 120 * 0.05, 4)
    expect(camel.components.rotaryEngine.rotation.z).toBeCloseTo(engineBefore + 120 * 0.05, 4)
    const scarfPosAfter = Array.from(scarfMesh.geometry.getAttribute('position').array)
    expect(scarfPosAfter).not.toEqual(scarfPosBefore)

    // Stopped propeller hides blur disc
    camel.setAnimationState({ propellerRadPerSec: 0 })
    expect(camel.components.propellerBlurDisc.visible).toBe(false)

    camel.dispose()
  })

  it('produces distinct high and low LOD meshes with measurable reduction and supports configurable markings', () => {
    const high = createSopwithCamel({ detailLevel: 'high' })
    const low = createSopwithCamel({
      detailLevel: 'low',
      markings: CAMEL_LIVERY_RNAS_10,
    })

    const highStats = high.getStats()
    const lowStats = low.getStats()

    expect(highStats.triangles).toBeGreaterThan(lowStats.triangles * 2)
    expect(lowStats.triangles).toBeGreaterThan(800)
    expect(highStats.estimatedDrawCalls).toBeLessThanOrEqual(50)
    expect(lowStats.estimatedDrawCalls).toBeLessThan(highStats.estimatedDrawCalls)
    expect(lowStats.estimatedDrawCalls).toBeLessThanOrEqual(44)
    expect(highStats.estimatedTotalBytes).toBeGreaterThan(0)
    expect(low.markings.serialNumber).toBe('B6289')

    high.setWireframe(true)
    let wirefound = false
    high.root.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (obj.material.wireframe) wirefound = true
      }
    })
    expect(wirefound).toBe(true)

    high.dispose()
    low.dispose()
  })

  it('disposes all owned geometries, materials, and textures cleanly', () => {
    const camel = createSopwithCamel({ detailLevel: 'high' })
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()

    camel.root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry as THREE.BufferGeometry)
        if (Array.isArray(obj.material)) {
          obj.material.forEach(m => materials.add(m))
        } else {
          materials.add(obj.material)
        }
      }
    })

    const geoSpies = Array.from(geometries).map(g => vi.spyOn(g, 'dispose'))
    const matSpies = Array.from(materials).map(m => vi.spyOn(m, 'dispose'))

    camel.dispose()
    // Calling dispose twice must be safely idempotent
    camel.dispose()

    for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1)
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1)
  })
})
