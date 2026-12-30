import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import {
  createCountrysideWorld,
  createSeededRandom,
  distanceToCountryRoad,
  getAtmospherePalette,
  isPointInServiceZone,
  isPointOnRunway,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  sampleSurfaceType,
  sampleTerrainHeight,
  sampleTerrainNormal,
  WESTERN_FRONT_AIRFIELD,
  WESTERN_FRONT_WORLD_SPEC,
} from './index.ts'

describe('Western Front deterministic terrain and airfield data', () => {
  it('grades the entire runway and friendly service zone completely flat at airfield elevation', () => {
    const af = WESTERN_FRONT_AIRFIELD
    const { runwayBounds: rw, serviceZoneBounds: sz } = af

    // Grid sample across the entire runway and service apron
    for (let x = rw.minX; x <= rw.maxX; x += 15) {
      for (let z = rw.minZ; z <= rw.maxZ; z += 40) {
        expect(isPointOnRunway(x, z)).toBe(true)
        expect(sampleTerrainHeight(x, z)).toBeCloseTo(af.elevation, 5)
        expect(sampleSurfaceType(x, z)).toBe('runway')
      }
    }

    for (let x = sz.minX; x <= sz.maxX; x += 20) {
      for (let z = sz.minZ; z <= sz.maxZ; z += 40) {
        expect(isPointInServiceZone(x, z)).toBe(true)
        expect(sampleTerrainHeight(x, z)).toBeCloseTo(af.elevation, 5)
      }
    }

    // Takeoff spawn sits cleanly on the runway at flat ground
    const [sx, sy, szSpawn] = af.takeoffSpawn
    expect(isPointOnRunway(sx, szSpawn)).toBe(true)
    expect(sampleTerrainHeight(sx, szSpawn)).toBeCloseTo(sy, 5)

    // Runway normal points straight up (+Y)
    const normal = sampleTerrainNormal(0, 0)
    expect(normal[0]).toBeCloseTo(0, 4)
    expect(normal[1]).toBeCloseTo(1, 4)
    expect(normal[2]).toBeCloseTo(0, 4)
  })

  it('carves a meandering river channel below water level and rises into surrounding hills', () => {
    for (const z of [-1200, -520, 0, 600, 1200]) {
      const cx = sampleRiverCenterX(z)
      const hw = sampleRiverHalfWidth(z)
      expect(hw).toBeGreaterThan(25)
      const bedY = sampleTerrainHeight(cx, z)
      expect(bedY).toBeLessThan(WESTERN_FRONT_WORLD_SPEC.riverWaterLevel)
      expect(sampleSurfaceType(cx, z)).toBe('river')
    }

    // Distant ridges rise smoothly above the airfield valley
    const maxSample = Math.max(
      sampleTerrainHeight(-1400, -1400),
      sampleTerrainHeight(1500, 1400),
      sampleTerrainHeight(-1500, 1300),
      sampleTerrainHeight(1400, -1500),
    )
    expect(maxSample).toBeGreaterThan(15)
  })

  it('classifies landmarks, country roads, and deterministic PRNG streams reproducibly', () => {
    expect(distanceToCountryRoad(-540, 560)).toBeLessThan(1)
    expect(sampleSurfaceType(-100, -420)).toBe('road')
    expect(sampleSurfaceType(-780, -420)).toBe('forest')

    const rngA = createSeededRandom(WESTERN_FRONT_WORLD_SPEC.seed)
    const rngB = createSeededRandom(WESTERN_FRONT_WORLD_SPEC.seed)
    for (let i = 0; i < 20; i++) {
      expect(rngA()).toBe(rngB())
    }
  })
})

describe('Countryside and airfield 3D world factory', () => {
  it('constructs named structural groups and scales triangles/instances cleanly across quality presets', () => {
    const high = createCountrysideWorld({ quality: 'high' })
    const medium = createCountrysideWorld({ quality: 'medium' })
    const low = createCountrysideWorld({ quality: 'low' })

    const highStats = high.getStats()
    const medStats = medium.getStats()
    const lowStats = low.getStats()

    expect(high.root.name).toBe('western_front_world')
    expect(high.groups.terrain.name).toBe('terrain')
    expect(high.groups.airfield.name).toBe('airfield')
    expect(high.groups.countryside.name).toBe('countryside')
    expect(high.groups.water.name).toBe('water')
    expect(high.groups.clouds.name).toBe('clouds')
    expect(high.groups.zoneGuides.name).toBe('zone_guides')

    expect(highStats.triangles).toBeGreaterThan(medStats.triangles)
    expect(medStats.triangles).toBeGreaterThan(lowStats.triangles)
    expect(highStats.instancedObjectCount).toBeGreaterThan(medStats.instancedObjectCount)
    expect(medStats.instancedObjectCount).toBeGreaterThan(lowStats.instancedObjectCount)

    // Keep draw calls tightly budgeted for mobile & lower-powered TVs
    expect(highStats.estimatedDrawCalls).toBeLessThanOrEqual(45)
    expect(lowStats.estimatedDrawCalls).toBeLessThanOrEqual(40)
    expect(highStats.estimatedTotalBytes).toBeGreaterThan(0)

    high.dispose()
    medium.dispose()
    low.dispose()
  })

  it('keeps instanced trees clear of the runway, service apron, and takeoff/approach corridors', () => {
    const world = createCountrysideWorld({ quality: 'high' })
    const af = WESTERN_FRONT_AIRFIELD
    const dummy = new THREE.Matrix4()
    const pos = new THREE.Vector3()

    let checkedTreeInstances = 0
    world.groups.countryside.traverse(obj => {
      if (obj instanceof THREE.InstancedMesh && obj.name === 'countryside_tree_trunks') {
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, dummy)
          pos.setFromMatrixPosition(dummy)
          checkedTreeInstances += 1
          // Runway and service apron must never have trees
          expect(isPointOnRunway(pos.x, pos.z, af)).toBe(false)
          expect(isPointInServiceZone(pos.x, pos.z, af)).toBe(false)
          // Clear approach/departure corridor beyond both ends
          const inCorridor =
            Math.abs(pos.x) < 62 &&
            pos.z > af.runwayBounds.minZ - 340 &&
            pos.z < af.runwayBounds.maxZ + 340
          expect(inCorridor).toBe(false)
        }
      }
    })

    expect(checkedTreeInstances).toBeGreaterThan(200)
    world.dispose()
  })

  it('animates windsock & cloud drift, updates atmosphere, toggles guides/wireframe, and disposes resources', () => {
    const world = createCountrysideWorld({ quality: 'medium', showZoneGuides: false })
    expect(world.groups.zoneGuides.visible).toBe(false)

    world.setZoneGuidesVisible(true)
    expect(world.groups.zoneGuides.visible).toBe(true)

    world.setEnvironment({ timeOfDay: 'dusk', windSpeedMps: 14, windDirectionRad: 0.9 })
    expect(world.environment.timeOfDay).toBe('dusk')
    expect(world.environment.windSpeedMps).toBe(14)

    const dawn = getAtmospherePalette('morning')
    const dusk = getAtmospherePalette('dusk')
    expect(dawn.fogColor).not.toBe(dusk.fogColor)

    const windsockMesh = world.groups.airfield.getObjectByName('windsock_cloth') as THREE.Mesh
    expect(windsockMesh).toBeDefined()
    const posAttr = windsockMesh.geometry.getAttribute('position') as THREE.BufferAttribute
    const beforeTipX = posAttr.getX(posAttr.count - 1)
    const beforeTipY = posAttr.getY(posAttr.count - 1)

    world.update(0.75)
    world.update(0.75)
    const afterTipX = posAttr.getX(posAttr.count - 1)
    const afterTipY = posAttr.getY(posAttr.count - 1)
    expect(Math.hypot(afterTipX - beforeTipX, afterTipY - beforeTipY)).toBeGreaterThan(0.01)

    // Wireframe toggle applies to terrain mesh
    world.setWireframe(true)
    const terrainMesh = world.groups.terrain.getObjectByName('countryside_terrain') as THREE.Mesh
    expect((terrainMesh.material as THREE.MeshStandardMaterial).wireframe).toBe(true)
    world.setWireframe(false)
    expect((terrainMesh.material as THREE.MeshStandardMaterial).wireframe).toBe(false)

    // Disposal invokes dispose on owned geometries and is safely idempotent
    const geoDisposeSpy = vi.spyOn(terrainMesh.geometry, 'dispose')
    world.dispose()
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1)
    world.dispose()
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1)
  })

  it('supports 4 km baseline, 8 km expanded, and 20 km experimental sectors with watertight terrain and battlefield landmarks', () => {
    for (const preset of ['4km', '8km', '20km'] as const) {
      const world = createCountrysideWorld({ quality: 'low', sectorPreset: preset })
      const terrainMesh = world.groups.terrain.getObjectByName('countryside_terrain') as THREE.Mesh
      expect(terrainMesh).toBeDefined()

      // Every terrain vertex must match sampleTerrainHeight verbatim (watertight single grid, zero seams)
      const pos = terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute
      const step = Math.max(1, Math.floor(pos.count / 120))
      for (let i = 0; i < pos.count; i += step) {
        const vx = pos.getX(i)
        const vy = pos.getY(i)
        const vz = pos.getZ(i)
        expect(Number.isFinite(vy)).toBe(true)
        expect(vy).toBeCloseTo(sampleTerrainHeight(vx, vz, world.spec), 4)
      }

      // Vert Galant runway & service apron remain flat at 0 m on every sector preset
      expect(sampleTerrainHeight(0, 0, world.spec)).toBeCloseTo(0, 5)
      expect(sampleTerrainHeight(-96, 0, world.spec)).toBeCloseTo(0, 5)

      const hasTrenches = Boolean(world.groups.countryside.getObjectByName('trench_earthworks'))
      const hasStructures = Boolean(world.groups.countryside.getObjectByName('battlefield_structures_canvas'))
      if (preset === '4km') {
        expect(world.spec.sizeMeters).toBe(4000)
        expect(hasTrenches).toBe(false)
        expect(hasStructures).toBe(false)
      } else {
        expect(world.spec.sizeMeters).toBe(preset === '8km' ? 8000 : 20000)
        expect(hasTrenches).toBe(true)
        expect(hasStructures).toBe(true)
        expect(sampleSurfaceType(-395, -520, world.spec)).toBe('depot')
        expect(sampleSurfaceType(-460, -1040, world.spec)).toBe('trench')
        expect(sampleSurfaceType(-510, 260, world.spec)).toBe('railway')
      }

      const stats = world.getStats()
      expect(stats.estimatedDrawCalls).toBeLessThanOrEqual(40)
      world.dispose()
    }
  })
})
