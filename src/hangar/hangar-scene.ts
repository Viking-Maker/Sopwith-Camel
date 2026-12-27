import * as THREE from 'three'
import {
  getAircraftCatalogEntry,
  type AircraftCatalogId,
  type AircraftDetailLevel,
  type AircraftInstance,
  type AircraftStats,
} from '../aircraft/index.ts'
import {
  clampOrbitState,
  computeControlDemoDeflections,
  getCameraPreset,
  getCameraPresetForAircraft,
  shortestAngleDelta,
  type CameraPresetId,
  type OrbitCameraState,
} from './hangar-state.ts'

export interface HangarSceneMetrics {
  readonly aircraftId: AircraftCatalogId
  readonly aircraft: AircraftStats
  readonly sceneTriangles: number
  readonly sceneDrawCalls: number
  readonly fps: number
}

export interface HangarSceneController {
  readonly canvas: HTMLCanvasElement
  setAircraft(id: AircraftCatalogId): void
  getAircraftId(): AircraftCatalogId
  setPreset(id: CameraPresetId, immediate?: boolean): void
  setOrbit(orbit: Partial<OrbitCameraState>, immediate?: boolean): void
  orbitBy(deltaAzimuth: number, deltaElevation: number): void
  zoomBy(deltaDistance: number): void
  setDetailLevel(level: AircraftDetailLevel): void
  setLiveryIndex(index: number): void
  setPropellerRunning(running: boolean): void
  setControlDemo(enabled: boolean): void
  setWireframe(enabled: boolean): void
  resetCamera(immediate?: boolean): void
  renderFrame(dtSeconds?: number): void
  getMetrics(): HangarSceneMetrics
  dispose(): void
}

/** Paint a painterly WWI airfield grass & packed-earth apron texture. */
function createAirfieldGroundTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const cx = size / 2
  const cy = size / 2

  // Warm sunlit Western Front meadow grass fading out from central packed-earth tarmac apron
  const baseGrad = ctx.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.5)
  baseGrad.addColorStop(0.0, '#7c7457') // compacted dirt/chalk apron directly beneath aircraft
  baseGrad.addColorStop(0.24, '#736d4f')
  baseGrad.addColorStop(0.42, '#5c6642') // worn airfield turf
  baseGrad.addColorStop(0.75, '#4b5738')
  baseGrad.addColorStop(1.0, '#3e4a31')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, size, size)

  // Subtle wheel track arcs and patchy earth/turf brushwork
  for (let i = 0; i < 650; i++) {
    const a = ((i * 137.5) % 360) * (Math.PI / 180)
    const r = Math.sqrt((i % 197) / 197) * size * 0.48
    const px = cx + Math.cos(a) * r
    const py = cy + Math.sin(a) * r
    ctx.fillStyle = i % 3 === 0 ? 'rgba(132, 120, 88, 0.10)' : 'rgba(54, 66, 38, 0.12)'
    ctx.beginPath()
    ctx.ellipse(px, py, 6 + (i % 10), 3 + (i % 5), a, 0, Math.PI * 2)
    ctx.fill()
  }

  // Subtle chalk compass/apron reference ring around parked aircraft (5 m radius)
  ctx.strokeStyle = 'rgba(232, 222, 194, 0.18)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, size * 0.16, 0, Math.PI * 2)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** Paint a subtle vintage aviation-painting sky gradient with warm horizon clouds. */
function createSkyDomeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const width = 512
  const height = 256
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const grad = ctx.createLinearGradient(0, 0, 0, height)
  grad.addColorStop(0.0, '#466c92') // zenith cerulean
  grad.addColorStop(0.28, '#7297b8')
  grad.addColorStop(0.47, '#ced5cc') // misty horizon
  grad.addColorStop(0.53, '#e5d6b6') // golden dawn glow
  grad.addColorStop(0.65, '#686e55') // distant earth horizon blend
  grad.addColorStop(1.0, '#3e4733')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  // Soft painterly cumulus puffs along upper horizon band (wrapped seamlessly across 360 deg seam)
  for (let i = 0; i < 18; i++) {
    const cx = (i * 89 + 23) % width
    const cy = height * (0.35 + ((i * 37) % 100) / 100 * 0.13)
    const rx = 28 + (i % 5) * 14
    const ry = 10 + (i % 4) * 5
    for (const offset of [-width, 0, width]) {
      const px = cx + offset
      if (px + rx < 0 || px - rx > width) continue
      const cloudGrad = ctx.createRadialGradient(px, cy - ry * 0.2, 2, px, cy, rx)
      cloudGrad.addColorStop(0, 'rgba(255, 248, 232, 0.42)')
      cloudGrad.addColorStop(0.6, 'rgba(242, 234, 214, 0.18)')
      cloudGrad.addColorStop(1, 'rgba(242, 234, 214, 0)')
      ctx.fillStyle = cloudGrad
      ctx.beginPath()
      ctx.ellipse(px, cy, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** Create a soft radial contact shadow decal painted beneath the parked aircraft's wheels and wings. */
function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.clearRect(0, 0, 256, 256)

  // Soft wide wing/fuselage ambient occlusion shadow
  const soft = ctx.createRadialGradient(128, 128, 18, 128, 128, 118)
  soft.addColorStop(0, 'rgba(20, 22, 16, 0.34)')
  soft.addColorStop(0.55, 'rgba(20, 22, 16, 0.14)')
  soft.addColorStop(1, 'rgba(20, 22, 16, 0)')
  ctx.fillStyle = soft
  ctx.fillRect(0, 0, 256, 256)

  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

/** Build a subtle distant WWI Bessonneau canvas hangar silhouette for airfield atmosphere. */
function buildDistantHangarBackdrop(): {
  group: THREE.Group
  geometries: THREE.BufferGeometry[]
  materials: THREE.Material[]
} {
  const group = new THREE.Group()
  group.name = 'airfield_backdrop'
  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []

  const canvasMat = new THREE.MeshStandardMaterial({ color: '#8d876f', roughness: 0.96, metalness: 0.0 })
  const roofMat = new THREE.MeshStandardMaterial({ color: '#61604d', roughness: 0.94, metalness: 0.0 })
  const darkOpeningMat = new THREE.MeshStandardMaterial({ color: '#2b2b24', roughness: 0.96 })
  const woodMat = new THREE.MeshStandardMaterial({ color: '#644a30', roughness: 0.85 })
  const sockMat = new THREE.MeshStandardMaterial({ color: '#dfd5be', roughness: 0.8 })
  materials.push(canvasMat, roofMat, darkOpeningMat, woodMat, sockMat)

  // Distant Bessonneau canvas airfield tent placed gracefully into the misty horizon
  const tent = new THREE.Group()
  tent.position.set(-20, 0, -34)
  tent.rotation.y = 0.52

  const bodyGeo = new THREE.BoxGeometry(15, 4.0, 10)
  bodyGeo.translate(0, 2.0, 0)
  geometries.push(bodyGeo)
  tent.add(new THREE.Mesh(bodyGeo, canvasMat))

  const roofGeo = new THREE.CylinderGeometry(0.15, 8.2, 2.2, 4)
  roofGeo.rotateY(Math.PI * 0.25)
  roofGeo.scale(1.38, 1, 1.0)
  roofGeo.translate(0, 5.1, 0)
  geometries.push(roofGeo)
  tent.add(new THREE.Mesh(roofGeo, roofMat))

  const doorGeo = new THREE.PlaneGeometry(9.6, 3.3)
  doorGeo.translate(0, 1.65, 5.04)
  geometries.push(doorGeo)
  tent.add(new THREE.Mesh(doorGeo, darkOpeningMat))
  group.add(tent)

  // Airfield windsock pole in mid-distance
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.07, 5.6, 6)
  poleGeo.translate(15, 2.8, -24)
  geometries.push(poleGeo)
  group.add(new THREE.Mesh(poleGeo, woodMat))

  const sockGeo = new THREE.ConeGeometry(0.32, 1.7, 8, 1, true)
  sockGeo.rotateZ(-Math.PI * 0.46)
  sockGeo.translate(15.9, 5.45, -24)
  geometries.push(sockGeo)
  group.add(new THREE.Mesh(sockGeo, sockMat))

  return { group, geometries, materials }
}

/**
 * Mount the interactive Three.js aircraft hangar inspection scene onto the given container element.
 * Independent of flight physics; supports Orbit/Zoom, LOD switching, livery presets, wireframe,
 * propeller spin, control-surface demo and live triangle/draw-call telemetry.
 */
export function createHangarScene(container: HTMLElement): HangarSceneController {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.domElement.className = 'hangar-canvas'
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D Sopwith Camel aircraft viewer')
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#bcc6c4')
  scene.fog = new THREE.Fog('#ced1be', 26, 76)

  const camera = new THREE.PerspectiveCamera(
    38,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.1,
    140,
  )

  // Warm vintage aviation-painting lighting rig: sunlit golden key, soft sky/grass hemisphere, cool rim fill
  const hemiLight = new THREE.HemisphereLight('#deebfa', '#766e50', 1.05)
  scene.add(hemiLight)

  const sunLight = new THREE.DirectionalLight('#fff2d6', 2.25)
  sunLight.position.set(11, 14, -9)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(1024, 1024)
  sunLight.shadow.camera.near = 2
  sunLight.shadow.camera.far = 36
  const shadowSpan = 7.2
  sunLight.shadow.camera.left = -shadowSpan
  sunLight.shadow.camera.right = shadowSpan
  sunLight.shadow.camera.top = shadowSpan
  sunLight.shadow.camera.bottom = -shadowSpan
  sunLight.shadow.bias = -0.0005
  scene.add(sunLight)

  const rimLight = new THREE.DirectionalLight('#b9d0ea', 0.72)
  rimLight.position.set(-10, 6, 12)
  scene.add(rimLight)

  // Underside warm bounce light (boosted automatically when viewing from beneath the aircraft)
  const bounceLight = new THREE.DirectionalLight('#f2e6c8', 0.52)
  bounceLight.position.set(2, -10, 3)
  scene.add(bounceLight)

  const envGeometries: THREE.BufferGeometry[] = []
  const envMaterials: THREE.Material[] = []
  const envTextures: THREE.Texture[] = []

  // Painterly sky dome
  const skyTex = createSkyDomeTexture()
  if (skyTex) envTextures.push(skyTex)
  const skyGeo = new THREE.SphereGeometry(68, 24, 16)
  envGeometries.push(skyGeo)
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex ?? undefined,
    color: skyTex ? '#ffffff' : '#9eb4c8',
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  })
  envMaterials.push(skyMat)
  scene.add(new THREE.Mesh(skyGeo, skyMat))

  // Airfield ground apron disc (FrontSide only + hides cleanly during underside inspection)
  const groundGroup = new THREE.Group()
  groundGroup.name = 'airfield_ground_group'
  scene.add(groundGroup)

  const groundTex = createAirfieldGroundTexture()
  if (groundTex) envTextures.push(groundTex)
  const groundGeo = new THREE.CircleGeometry(46, 48)
  groundGeo.rotateX(-Math.PI * 0.5)
  envGeometries.push(groundGeo)
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex ?? undefined,
    color: groundTex ? '#ffffff' : '#656c4c',
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.FrontSide,
  })
  envMaterials.push(groundMat)
  const groundMesh = new THREE.Mesh(groundGeo, groundMat)
  groundMesh.receiveShadow = true
  groundGroup.add(groundMesh)

  // Soft ground contact shadow under the aircraft
  const contactTex = createContactShadowTexture()
  if (contactTex) envTextures.push(contactTex)
  const contactGeo = new THREE.PlaneGeometry(9.6, 7.0)
  contactGeo.rotateX(-Math.PI * 0.5)
  envGeometries.push(contactGeo)
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex ?? undefined,
    color: '#1b1d15',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.FrontSide,
  })
  envMaterials.push(contactMat)
  const contactMesh = new THREE.Mesh(contactGeo, contactMat)
  contactMesh.position.set(0, 0.008, 0.15)
  groundGroup.add(contactMesh)

  // Distant canvas hangar & windsock backdrop
  const backdrop = buildDistantHangarBackdrop()
  envGeometries.push(...backdrop.geometries)
  envMaterials.push(...backdrop.materials)
  groundGroup.add(backdrop.group)

  // Aircraft mounting pivot (positions the aircraft naturally parked on its wheels & tail skid)
  const aircraftMount = new THREE.Group()
  aircraftMount.name = 'aircraft_mount'
  scene.add(aircraftMount)

  let aircraftId: AircraftCatalogId = 'sopwith-camel-f1'
  let detailLevel: AircraftDetailLevel = 'high'
  let liveryIndex = 0
  let wireframe = false
  let propellerRunning = false
  let currentPropSpeed = 0
  let controlDemo = false
  let demoTime = 0
  let aircraft: AircraftInstance | null = null

  function mountAircraft(): void {
    if (aircraft) {
      aircraftMount.remove(aircraft.root)
      aircraft.dispose()
      aircraft = null
    }
    const entry = getAircraftCatalogEntry(aircraftId)
    const presetMarkings =
      entry.spec.liveryPresets[liveryIndex] ?? entry.spec.defaultMarkings
    aircraft = entry.factory.create({
      detailLevel,
      markings: presetMarkings,
    })
    // Orient parked aircraft with quaternion (+X pitch nose-up so main wheels and tail skid touch y = 0)
    aircraft.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), aircraft.spec.groundPitchRad)
    aircraft.root.position.set(0, aircraft.spec.groundRestHeight, 0)
    aircraft.setWireframe(wireframe)
    aircraft.setAnimationState({
      propellerRadPerSec: currentPropSpeed,
      airspeedMps: propellerRunning ? 26 : 3.5,
    })
    aircraftMount.add(aircraft.root)
    renderer.domElement.setAttribute('aria-label', `Interactive 3D ${entry.spec.name} aircraft viewer`)
    renderer.shadowMap.needsUpdate = true
  }

  mountAircraft()

  // Camera orbit state (current smoothly damped toward target)
  const initialPreset = getCameraPresetForAircraft('front-quarter', aircraftId)
  let activePresetId: CameraPresetId = initialPreset.id
  let currentOrbit: OrbitCameraState = {
    azimuth: initialPreset.azimuth,
    elevation: initialPreset.elevation,
    distance: initialPreset.distance,
    target: [...initialPreset.target],
  }
  let targetOrbit: OrbitCameraState = {
    azimuth: initialPreset.azimuth,
    elevation: initialPreset.elevation,
    distance: initialPreset.distance,
    target: [...initialPreset.target],
  }

  const lookTarget = new THREE.Vector3()
  function syncCameraTransform(): void {
    const { azimuth, elevation, distance, target } = currentOrbit
    const cosElev = Math.cos(elevation)
    const x = target[0] + distance * cosElev * Math.sin(azimuth)
    const y = target[1] + distance * Math.sin(elevation)
    const z = target[2] + distance * cosElev * Math.cos(azimuth)
    camera.position.set(x, y, z)
    lookTarget.set(target[0], target[1], target[2])
    camera.lookAt(lookTarget)

    // Automatically hide ground apron and boost warm fill light when inspecting the underside
    const presetHide = getCameraPreset(activePresetId).hideGround === true
    const viewingUnderside = presetHide || y <= 0.18
    groundGroup.visible = !viewingUnderside
    bounceLight.intensity = viewingUnderside ? 1.55 : 0.52
  }

  syncCameraTransform()

  // Resize observer to keep viewport crisp on phone, tablet, TV and desktop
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

  let smoothedFps = 60
  let disposed = false

  function renderFrame(dtSeconds = 1 / 60): void {
    if (disposed || !aircraft) return
    const dt = Math.min(Math.max(dtSeconds, 0.001), 0.1)
    smoothedFps = smoothedFps * 0.9 + (1 / dt) * 0.1

    // Smoothly damp orbit camera toward target
    const damp = 1 - Math.exp(-dt * 11)
    currentOrbit.azimuth += shortestAngleDelta(currentOrbit.azimuth, targetOrbit.azimuth) * damp
    currentOrbit.elevation += (targetOrbit.elevation - currentOrbit.elevation) * damp
    currentOrbit.distance += (targetOrbit.distance - currentOrbit.distance) * damp
    currentOrbit.target[0] += (targetOrbit.target[0] - currentOrbit.target[0]) * damp
    currentOrbit.target[1] += (targetOrbit.target[1] - currentOrbit.target[1]) * damp
    currentOrbit.target[2] += (targetOrbit.target[2] - currentOrbit.target[2]) * damp
    syncCameraTransform()

    // Smooth propeller spin-up / spin-down ramp (128 rad/s ≈ 1220 RPM)
    const targetProp = propellerRunning ? 128 : 0
    const rampRate = propellerRunning ? 3.2 : 2.1
    currentPropSpeed += (targetProp - currentPropSpeed) * (1 - Math.exp(-dt * rampRate))
    if (!propellerRunning && currentPropSpeed < 0.25) currentPropSpeed = 0

    if (controlDemo) {
      demoTime += dt
      const demo = computeControlDemoDeflections(demoTime)
      aircraft.setAnimationState({
        propellerRadPerSec: currentPropSpeed,
        airspeedMps: propellerRunning ? 32 : 4,
        aileron: demo.aileron,
        elevator: demo.elevator,
        rudder: demo.rudder,
      })
    } else {
      aircraft.setAnimationState({
        propellerRadPerSec: currentPropSpeed,
        airspeedMps: propellerRunning ? 32 : 4,
        aileron: 0,
        elevator: 0,
        rudder: 0,
      })
    }

    aircraft.update(dt)
    renderer.render(scene, camera)
  }

  return {
    canvas: renderer.domElement,
    setAircraft(id: AircraftCatalogId) {
      if (aircraftId === id) return
      aircraftId = id
      liveryIndex = 0
      mountAircraft()
      if (activePresetId === 'cockpit') {
        this.setPreset('cockpit', false)
      }
    },
    getAircraftId() {
      return aircraftId
    },
    setPreset(id: CameraPresetId, immediate = false) {
      activePresetId = id
      const preset = getCameraPresetForAircraft(id, aircraftId)
      targetOrbit = clampOrbitState({
        azimuth: preset.azimuth,
        elevation: preset.elevation,
        distance: preset.distance,
        target: [...preset.target],
      })
      if (immediate) {
        currentOrbit = {
          azimuth: targetOrbit.azimuth,
          elevation: targetOrbit.elevation,
          distance: targetOrbit.distance,
          target: [...targetOrbit.target],
        }
        syncCameraTransform()
      }
    },
    setOrbit(orbit: Partial<OrbitCameraState>, immediate = false) {
      targetOrbit = clampOrbitState({
        azimuth: orbit.azimuth ?? targetOrbit.azimuth,
        elevation: orbit.elevation ?? targetOrbit.elevation,
        distance: orbit.distance ?? targetOrbit.distance,
        target: orbit.target ? [...orbit.target] : [...targetOrbit.target],
      })
      if (immediate) {
        currentOrbit = {
          azimuth: targetOrbit.azimuth,
          elevation: targetOrbit.elevation,
          distance: targetOrbit.distance,
          target: [...targetOrbit.target],
        }
        syncCameraTransform()
      }
    },
    orbitBy(deltaAzimuth: number, deltaElevation: number) {
      targetOrbit = clampOrbitState({
        ...targetOrbit,
        azimuth: targetOrbit.azimuth + deltaAzimuth,
        elevation: targetOrbit.elevation + deltaElevation,
      })
    },
    zoomBy(deltaDistance: number) {
      targetOrbit = clampOrbitState({
        ...targetOrbit,
        distance: targetOrbit.distance + deltaDistance,
      })
    },
    setDetailLevel(level: AircraftDetailLevel) {
      if (detailLevel === level) return
      detailLevel = level
      mountAircraft()
    },
    setLiveryIndex(index: number) {
      const entry = getAircraftCatalogEntry(aircraftId)
      const count = entry.spec.liveryPresets.length
      const normalized = ((index % count) + count) % count
      if (liveryIndex === normalized) return
      liveryIndex = normalized
      mountAircraft()
    },
    setPropellerRunning(running: boolean) {
      propellerRunning = running
    },
    setControlDemo(enabled: boolean) {
      controlDemo = enabled
      if (!enabled) demoTime = 0
    },
    setWireframe(enabled: boolean) {
      wireframe = enabled
      aircraft?.setWireframe(enabled)
    },
    resetCamera(immediate = false) {
      this.setPreset('front-quarter', immediate)
    },
    renderFrame,
    getMetrics(): HangarSceneMetrics {
      const aircraftStats = aircraft!.getStats()
      return {
        aircraftId,
        aircraft: aircraftStats,
        sceneTriangles: renderer.info.render.triangles,
        sceneDrawCalls: renderer.info.render.calls,
        fps: Math.round(smoothedFps),
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      resizeObserver?.disconnect()
      window.removeEventListener('resize', handleResize)
      aircraft?.dispose()
      for (const g of envGeometries) g.dispose()
      for (const m of envMaterials) m.dispose()
      for (const t of envTextures) t.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
