import * as THREE from 'three'
import {
  createCountrysideWorld,
  createWorldTextureSet,
  getAtmospherePalette,
  getWesternFrontWorldSpec,
  sampleTerrainHeight,
  type CountrysideWorldInstance,
  type CountrysideWorldSpec,
  type WorldQualityPreset,
  type WorldSectorPreset,
  type WorldStats,
  type WorldTimeOfDay,
} from '../world/index.ts'
import {
  clampWorldOrbit,
  getWorldViewPreset,
  shortestAngleDelta,
  type WorldOrbitState,
  type WorldViewPresetId,
} from './world-preview-state.ts'

export interface WorldPreviewMetrics {
  readonly world: WorldStats
  readonly sectorPreset: WorldSectorPreset
  readonly sizeMeters: number
  readonly sceneTriangles: number
  readonly sceneDrawCalls: number
  readonly cameraAltitude: number
}

export interface WorldPreviewSceneController {
  readonly canvas: HTMLCanvasElement
  getSpec(): CountrysideWorldSpec
  setPreset(id: WorldViewPresetId, immediate?: boolean): void
  orbitBy(deltaAzimuth: number, deltaElevation: number): void
  panBy(forwardMeters: number, rightMeters: number): void
  zoomBy(factorOrDelta: number): void
  setQuality(quality: WorldQualityPreset): void
  setSectorPreset(sectorPreset: WorldSectorPreset): void
  setTimeOfDay(timeOfDay: WorldTimeOfDay): void
  setWind(speedMps: number, directionRad: number): void
  setWireframe(enabled: boolean): void
  setZoneGuidesVisible(visible: boolean): void
  resetCamera(immediate?: boolean): void
  renderFrame(dtSeconds?: number): void
  getMetrics(): WorldPreviewMetrics
  dispose(): void
}

/**
 * Mount the interactive Three.js Western Front countryside & airfield preview scene.
 * Independent of flight physics; supports Orbit/Pan/Zoom, quality presets, sector size comparison,
 * time-of-day lighting, animated windsock & cloud drift, runway/service zone guides, wireframe, and telemetry.
 */
export function createWorldPreviewScene(
  container: HTMLElement,
  initialSectorPreset: WorldSectorPreset = '8km',
): WorldPreviewSceneController {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.domElement.className = 'world-canvas'
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D WWI countryside and airfield viewer')
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(
    46,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    1.0,
    9200,
  )

  const hemiLight = new THREE.HemisphereLight('#dbe9f7', '#6e6d4a', 1.0)
  scene.add(hemiLight)

  const sunLight = new THREE.DirectionalLight('#ffebc2', 2.25)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(1024, 1024)
  sunLight.shadow.camera.near = 150
  sunLight.shadow.camera.far = 1900
  const shadowSpan = 420
  sunLight.shadow.camera.left = -shadowSpan
  sunLight.shadow.camera.right = shadowSpan
  sunLight.shadow.camera.top = shadowSpan
  sunLight.shadow.camera.bottom = -shadowSpan
  sunLight.shadow.bias = -0.0006
  scene.add(sunLight)

  // Sky dome (switches painted morning/midday/dusk gradient textures cleanly)
  const skyTextures = createWorldTextureSet('low', getWesternFrontWorldSpec('4km'))
  const skyGeo = new THREE.SphereGeometry(6200, 24, 16)
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTextures.getSkyMap('morning'),
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  })
  const skyMesh = new THREE.Mesh(skyGeo, skyMat)
  skyMesh.name = 'sky_dome'
  scene.add(skyMesh)

  let quality: WorldQualityPreset = 'high'
  let sectorPreset: WorldSectorPreset = initialSectorPreset
  let currentSpec: CountrysideWorldSpec = getWesternFrontWorldSpec(sectorPreset)
  let timeOfDay: WorldTimeOfDay = 'morning'
  let windSpeedMps = 6.5
  let windDirectionRad = 0.32
  let wireframe = false
  let showZoneGuides = false
  let world: CountrysideWorldInstance | null = null

  function getMaxTargetRadius(): number {
    return Math.max(1550, Math.round(currentSpec.sizeMeters * 0.44))
  }

  function applyAtmosphere(mood: WorldTimeOfDay): void {
    const pal = getAtmospherePalette(mood)
    const fogScale = sectorPreset === '20km' ? 1.55 : sectorPreset === '8km' ? 1.18 : 0.85
    scene.background = new THREE.Color(pal.skyColor)
    scene.fog = new THREE.Fog(pal.fogColor, pal.fogNear, Math.round(pal.fogFar * fogScale))
    sunLight.position.set(pal.sunPosition[0], pal.sunPosition[1], pal.sunPosition[2])
    sunLight.color.set(pal.sunColor)
    sunLight.intensity = pal.sunIntensity
    hemiLight.color.set(pal.hemiSkyColor)
    hemiLight.groundColor.set(pal.hemiGroundColor)
    hemiLight.intensity = pal.hemiIntensity
    skyMat.map = skyTextures.getSkyMap(mood)
    skyMat.needsUpdate = true
    world?.setEnvironment({ timeOfDay: mood })
    renderer.shadowMap.needsUpdate = true
  }

  function mountWorld(): void {
    if (world) {
      scene.remove(world.root)
      world.dispose()
      world = null
    }
    currentSpec = getWesternFrontWorldSpec(sectorPreset)
    world = createCountrysideWorld(
      {
        quality,
        sectorPreset,
        timeOfDay,
        showZoneGuides,
        castShadows: quality !== 'low',
      },
      currentSpec,
    )
    world.setEnvironment({ windSpeedMps, windDirectionRad, timeOfDay })
    world.setWireframe(wireframe)
    scene.add(world.root)
    renderer.shadowMap.enabled = quality !== 'low'
    renderer.shadowMap.needsUpdate = true
  }

  mountWorld()
  applyAtmosphere(timeOfDay)

  const initialPreset = getWorldViewPreset('airfield-overview')
  let currentOrbit: WorldOrbitState = {
    azimuth: initialPreset.azimuth,
    elevation: initialPreset.elevation,
    distance: initialPreset.distance,
    target: [...initialPreset.target],
  }
  let targetOrbit: WorldOrbitState = {
    azimuth: initialPreset.azimuth,
    elevation: initialPreset.elevation,
    distance: initialPreset.distance,
    target: [...initialPreset.target],
  }

  const lookTarget = new THREE.Vector3()
  function syncCamera(): void {
    const { azimuth, elevation, distance, target } = currentOrbit
    const cosEl = Math.cos(elevation)
    const cx = target[0] + distance * cosEl * Math.sin(azimuth)
    const cz = target[2] + distance * cosEl * Math.cos(azimuth)
    const groundAtCam = sampleTerrainHeight(cx, cz, currentSpec)
    const cy = Math.max(groundAtCam + 4.0, target[1] + distance * Math.sin(elevation))

    camera.position.set(cx, cy, cz)
    lookTarget.set(target[0], target[1], target[2])
    camera.lookAt(lookTarget)

    // Keep sky dome centered on camera so horizon never clips
    skyMesh.position.set(cx, 0, cz)
  }

  syncCamera()

  const handleResize = () => {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  }
  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null
  resizeObserver?.observe(container)
  window.addEventListener('resize', handleResize)

  let disposed = false

  function renderFrame(dtSeconds = 1 / 60): void {
    if (disposed || !world) return
    const dt = Math.min(Math.max(dtSeconds, 0.001), 0.1)

    const damp = 1 - Math.exp(-dt * 9.5)
    currentOrbit.azimuth += shortestAngleDelta(currentOrbit.azimuth, targetOrbit.azimuth) * damp
    currentOrbit.elevation += (targetOrbit.elevation - currentOrbit.elevation) * damp
    currentOrbit.distance += (targetOrbit.distance - currentOrbit.distance) * damp
    currentOrbit.target[0] += (targetOrbit.target[0] - currentOrbit.target[0]) * damp
    currentOrbit.target[1] += (targetOrbit.target[1] - currentOrbit.target[1]) * damp
    currentOrbit.target[2] += (targetOrbit.target[2] - currentOrbit.target[2]) * damp
    syncCamera()

    world.update(dt)
    renderer.render(scene, camera)
  }

  return {
    canvas: renderer.domElement,
    getSpec() {
      return currentSpec
    },
    setPreset(id: WorldViewPresetId, immediate = false) {
      const preset = getWorldViewPreset(id)
      targetOrbit = clampWorldOrbit(
        {
          azimuth: preset.azimuth,
          elevation: preset.elevation,
          distance: preset.distance,
          target: [...preset.target],
        },
        getMaxTargetRadius(),
      )
      if (immediate) {
        currentOrbit = {
          azimuth: targetOrbit.azimuth,
          elevation: targetOrbit.elevation,
          distance: targetOrbit.distance,
          target: [...targetOrbit.target],
        }
        syncCamera()
      }
    },
    orbitBy(deltaAzimuth: number, deltaElevation: number) {
      targetOrbit = clampWorldOrbit(
        {
          ...targetOrbit,
          azimuth: targetOrbit.azimuth + deltaAzimuth,
          elevation: targetOrbit.elevation + deltaElevation,
        },
        getMaxTargetRadius(),
      )
    },
    panBy(forwardMeters: number, rightMeters: number) {
      // Forward is looking from camera toward target (-sin(az), -cos(az)); right is (+cos(az), -sin(az))
      const az = targetOrbit.azimuth
      const dx = -Math.sin(az) * forwardMeters + Math.cos(az) * rightMeters
      const dz = -Math.cos(az) * forwardMeters - Math.sin(az) * rightMeters
      const nx = targetOrbit.target[0] + dx
      const nz = targetOrbit.target[2] + dz
      const ny = Math.max(0, sampleTerrainHeight(nx, nz, currentSpec)) + 6
      targetOrbit = clampWorldOrbit(
        {
          ...targetOrbit,
          target: [nx, ny, nz],
        },
        getMaxTargetRadius(),
      )
    },
    zoomBy(deltaMeters: number) {
      targetOrbit = clampWorldOrbit(
        {
          ...targetOrbit,
          distance: targetOrbit.distance + deltaMeters,
        },
        getMaxTargetRadius(),
      )
    },
    setQuality(nextQuality: WorldQualityPreset) {
      if (quality === nextQuality) return
      quality = nextQuality
      mountWorld()
    },
    setSectorPreset(nextSector: WorldSectorPreset) {
      if (sectorPreset === nextSector) return
      sectorPreset = nextSector
      mountWorld()
      applyAtmosphere(timeOfDay)
      targetOrbit = clampWorldOrbit(targetOrbit, getMaxTargetRadius())
      currentOrbit = clampWorldOrbit(currentOrbit, getMaxTargetRadius())
      syncCamera()
    },
    setTimeOfDay(nextTime: WorldTimeOfDay) {
      if (timeOfDay === nextTime) return
      timeOfDay = nextTime
      applyAtmosphere(nextTime)
    },
    setWind(speedMps: number, directionRad: number) {
      windSpeedMps = speedMps
      windDirectionRad = directionRad
      world?.setEnvironment({ windSpeedMps, windDirectionRad })
    },
    setWireframe(enabled: boolean) {
      wireframe = enabled
      world?.setWireframe(enabled)
    },
    setZoneGuidesVisible(visible: boolean) {
      showZoneGuides = visible
      world?.setZoneGuidesVisible(visible)
    },
    resetCamera(immediate = false) {
      this.setPreset('airfield-overview', immediate)
    },
    renderFrame,
    getMetrics(): WorldPreviewMetrics {
      return {
        world: world!.getStats(),
        sectorPreset,
        sizeMeters: currentSpec.sizeMeters,
        sceneTriangles: renderer.info.render.triangles,
        sceneDrawCalls: renderer.info.render.calls,
        cameraAltitude: Math.round(camera.position.y),
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      resizeObserver?.disconnect()
      window.removeEventListener('resize', handleResize)
      world?.dispose()
      skyGeo.dispose()
      skyMat.dispose()
      skyTextures.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
