import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  AIRCRAFT_CATALOG,
  createFokkerDrI,
  cycleAircraftCatalogId,
  FOKKER_DRI_SPEC,
  FOKKER_LIVERY_JASTA11_152,
  FOKKER_LIVERY_JASTA19_545,
  fokkerDrIFactory,
  getAircraftCatalogEntry,
} from './index.ts'

describe('Fokker Dr.I Triplane procedural aircraft factory', () => {
  it('constructs a historically proportioned triplane matching technical conventions', () => {
    const fokker = fokkerDrIFactory.create({ detailLevel: 'high' })
    expect(fokker.spec.id).toBe('fokker-dri')
    expect(fokker.spec.faction).toBe('central')
    expect(fokker.detailLevel).toBe('high')
    expect(fokker.quaternion).toBe(fokker.root.quaternion)

    // Measure bounding box in local aircraft coordinates (+Y up, -Z forward, +X right)
    fokker.root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(fokker.root)
    const size = new THREE.Vector3()
    box.getSize(size)

    // Upper wingspan including horn-balanced ailerons: 7.19 m (±0.08 m tolerance)
    expect(size.x).toBeGreaterThan(7.11)
    expect(size.x).toBeLessThan(7.27)

    // Overall length: 5.77 m (±0.12 m tolerance)
    expect(size.z).toBeGreaterThan(5.65)
    expect(size.z).toBeLessThan(5.89)

    // Overall height (taller than Camel due to 3 stacked wings): ~2.90–2.95 m
    expect(size.y).toBeGreaterThan(2.78)
    expect(size.y).toBeLessThan(3.04)

    // Verify progressive triplane spans: upper (7.19 m) > middle (6.23 m) > lower (5.73 m)
    const upperBox = new THREE.Box3().setFromObject(fokker.components.upperWing)
    const middleBox = new THREE.Box3().setFromObject(fokker.components.middleWing!)
    const lowerLeftBox = new THREE.Box3().setFromObject(fokker.components.lowerWingLeft)
    const lowerRightBox = new THREE.Box3().setFromObject(fokker.components.lowerWingRight)
    const middleSpan = middleBox.max.x - middleBox.min.x
    const lowerSpan = lowerRightBox.max.x - lowerLeftBox.min.x
    expect(size.x).toBeGreaterThan(middleSpan)
    expect(middleSpan).toBeGreaterThan(lowerSpan)
    expect(middleSpan).toBeCloseTo(6.23, 1)
    expect(lowerSpan).toBeCloseTo(5.73, 1)

    // Verify positive forward stagger (upper leading Z < middle leading Z < lower leading Z)
    expect(upperBox.min.z).toBeLessThan(middleBox.min.z - 0.25)
    expect(middleBox.min.z).toBeLessThan(lowerLeftBox.min.z - 0.25)

    // Verify parked tail-down attitude grounds main wheels and tail skid on y = 0 simultaneously
    fokker.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), FOKKER_DRI_SPEC.groundPitchRad)
    fokker.root.position.set(0, FOKKER_DRI_SPEC.groundRestHeight, 0)
    fokker.root.updateMatrixWorld(true)
    const leftWheelWorld = new THREE.Vector3()
    const rightWheelWorld = new THREE.Vector3()
    const tailSkidWorld = new THREE.Vector3()
    fokker.attachments.groundContacts.leftWheel.getWorldPosition(leftWheelWorld)
    fokker.attachments.groundContacts.rightWheel.getWorldPosition(rightWheelWorld)
    fokker.attachments.groundContacts.tailSkid.getWorldPosition(tailSkidWorld)
    expect(leftWheelWorld.y).toBeCloseTo(0, 2)
    expect(rightWheelWorld.y).toBeCloseTo(0, 2)
    expect(tailSkidWorld.y).toBeCloseTo(0, 2)

    fokker.dispose()
  })

  it('exposes all required named components, triplane groups, breakaway groups, and attachment points', () => {
    const fokker = createFokkerDrI({ detailLevel: 'high' })

    const requiredGroups = [
      fokker.components.fuselage,
      fokker.components.engineCowling,
      fokker.components.rotaryEngine,
      fokker.components.propeller,
      fokker.components.propellerBlades,
      fokker.components.wings,
      fokker.components.upperWing,
      fokker.components.middleWing!,
      fokker.components.lowerWingLeft,
      fokker.components.lowerWingRight,
      fokker.components.aileronUpperLeft,
      fokker.components.aileronUpperRight,
      fokker.components.aileronLowerLeft,
      fokker.components.aileronLowerRight,
      fokker.components.strutsAndWires,
      fokker.components.tail,
      fokker.components.horizontalStabilizer,
      fokker.components.elevatorLeft,
      fokker.components.elevatorRight,
      fokker.components.verticalFin,
      fokker.components.rudder,
      fokker.components.landingGear,
      fokker.components.axleWing!,
      fokker.components.wheelLeft,
      fokker.components.wheelRight,
      fokker.components.tailSkid,
      fokker.components.guns,
      fokker.components.cockpit,
      fokker.components.pilot,
      fokker.components.scarf,
      fokker.components.breakaway.leftWingBay,
      fokker.components.breakaway.rightWingBay,
      fokker.components.breakaway.tailSection,
      fokker.components.breakaway.undercarriage,
      fokker.components.breakaway.propellerAssembly,
    ]

    for (const group of requiredGroups) {
      expect(group).toBeInstanceOf(THREE.Object3D)
      expect(group.name.length).toBeGreaterThan(0)
    }

    // Gun muzzles sit forward of origin (-Z) and symmetric in X
    expect(fokker.attachments.gunMuzzles.left.position.z).toBeLessThan(-1.2)
    expect(fokker.attachments.gunMuzzles.right.position.z).toBeLessThan(-1.2)
    expect(fokker.attachments.gunMuzzles.left.position.x).toBeCloseTo(
      -fokker.attachments.gunMuzzles.right.position.x,
      4,
    )
    expect(fokker.attachments.engineExhaust.position.z).toBeLessThan(-1.4)
    expect(fokker.attachments.cameras.chase.position.z).toBeGreaterThan(4)
    expect(fokker.attachments.cameras.cockpit.position.y).toBeGreaterThan(0.5)

    fokker.dispose()
  })

  it('clamps control surfaces, spins rotary & propeller, animates scarf, and supports independent instances', () => {
    const a = createFokkerDrI({ detailLevel: 'high' })
    const b = createFokkerDrI({ detailLevel: 'high', markings: FOKKER_LIVERY_JASTA11_152 })
    const limits = FOKKER_DRI_SPEC.controlLimits

    a.setAnimationState({
      aileron: 4.5,
      elevator: -3.2,
      rudder: 7.0,
      propellerRadPerSec: 130,
      airspeedMps: 42,
    })

    // Instance B stays completely unaffected by instance A's state
    expect(b.animationState.aileron).toBe(0)
    expect(b.animationState.propellerRadPerSec).toBe(0)
    expect(b.components.propellerBlurDisc.visible).toBe(false)

    expect(a.animationState.aileron).toBe(1)
    expect(a.animationState.elevator).toBe(-1)
    expect(a.animationState.rudder).toBe(1)
    expect(a.components.aileronUpperRight.rotation.x).toBeCloseTo(-limits.aileronMaxRad, 5)
    expect(a.components.aileronUpperLeft.rotation.x).toBeCloseTo(limits.aileronMaxRad, 5)
    expect(a.components.elevatorLeft.rotation.x).toBeCloseTo(limits.elevatorMaxRad, 5)
    expect(a.components.elevatorRight.rotation.x).toBeCloseTo(limits.elevatorMaxRad, 5)
    expect(a.components.rudder.rotation.y).toBeCloseTo(limits.rudderMaxRad, 5)
    expect(a.components.propellerBlurDisc.visible).toBe(true)

    const propBefore = a.components.propellerBlades.rotation.z
    const engineBefore = a.components.rotaryEngine.rotation.z
    const scarfMesh = a.components.scarf.children[0] as THREE.Mesh
    const scarfBefore = Array.from(scarfMesh.geometry.getAttribute('position').array)

    a.update(0.05)

    expect(a.components.propellerBlades.rotation.z).toBeCloseTo((propBefore + 130 * 0.05) % (Math.PI * 2), 4)
    expect(a.components.rotaryEngine.rotation.z).toBeCloseTo((engineBefore + 130 * 0.05) % (Math.PI * 2), 4)
    expect(Array.from(scarfMesh.geometry.getAttribute('position').array)).not.toEqual(scarfBefore)
    expect(b.components.propellerBlades.rotation.z).toBe(0)

    a.setAnimationState({ propellerRadPerSec: 0 })
    expect(a.components.propellerBlurDisc.visible).toBe(false)

    a.dispose()
    b.dispose()
  })

  it('scales cleanly between high and low LOD, supports multiple German liveries, and disposes idempotently', () => {
    const high = createFokkerDrI({ detailLevel: 'high' })
    const low = createFokkerDrI({ detailLevel: 'low', markings: FOKKER_LIVERY_JASTA19_545 })

    const highStats = high.getStats()
    const lowStats = low.getStats()

    expect(highStats.triangles).toBeGreaterThan(lowStats.triangles * 2)
    expect(lowStats.triangles).toBeGreaterThan(800)
    expect(highStats.estimatedDrawCalls).toBeLessThanOrEqual(50)
    expect(lowStats.estimatedDrawCalls).toBeLessThan(highStats.estimatedDrawCalls)
    expect(lowStats.estimatedDrawCalls).toBeLessThanOrEqual(45)
    expect(highStats.estimatedTotalBytes).toBeGreaterThan(0)
    expect(low.markings.serialNumber).toBe('545/17')

    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    high.root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry as THREE.BufferGeometry)
        if (Array.isArray(obj.material)) obj.material.forEach(m => materials.add(m))
        else materials.add(obj.material)
      }
    })
    const geoSpies = Array.from(geometries).map(g => vi.spyOn(g, 'dispose'))
    const matSpies = Array.from(materials).map(m => vi.spyOn(m, 'dispose'))

    high.dispose()
    high.dispose()
    low.dispose()

    for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1)
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1)
  })

  it('exposes Sopwith Camel and Fokker Dr.I in the shared inspection catalog with Fokker marked inspection-only', () => {
    expect(AIRCRAFT_CATALOG.map(e => e.id)).toEqual(['sopwith-camel-f1', 'fokker-dri'])
    const camelEntry = getAircraftCatalogEntry('sopwith-camel-f1')
    const fokkerEntry = getAircraftCatalogEntry('fokker-dri')
    expect(camelEntry.inspectionOnly).toBe(false)
    expect(fokkerEntry.inspectionOnly).toBe(true)
    expect(fokkerEntry.nationality).toContain('Germany')
    expect(cycleAircraftCatalogId('sopwith-camel-f1', 1)).toBe('fokker-dri')
    expect(cycleAircraftCatalogId('fokker-dri', 1)).toBe('sopwith-camel-f1')
  })
})
