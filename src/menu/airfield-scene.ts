import * as THREE from 'three'
import { createSopwithCamel, type AircraftInstance } from '../aircraft/index.ts'
import type { GraphicsQuality } from '../settings/preferences.ts'
import {
  createCountrysideWorld,
  getAtmospherePalette,
  type CountrysideWorldInstance,
} from '../world/index.ts'

export interface MenuAirfieldOptions {
  quality: GraphicsQuality
  reducedMotion: boolean
}

export interface MenuAirfieldMetrics {
  readonly quality: GraphicsQuality
  readonly reducedMotion: boolean
  readonly paused: boolean
  readonly drawCalls: number
  readonly triangles: number
  readonly flyoverActive: boolean
  readonly wheelContactMinY: number
  readonly tailSkidWorldY: number
}

export interface MenuAirfieldController {
  setPanelOpen(open: boolean): void
  setQuality(quality: GraphicsQuality): void
  setReducedMotion(reducedMotion: boolean): void
  renderFrame(dtSeconds: number): void
  getMetrics(): MenuAirfieldMetrics
  dispose(): void
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48)
  gradient.addColorStop(0, 'rgba(20, 22, 14, 0.56)')
  gradient.addColorStop(0.45, 'rgba(24, 26, 16, 0.28)')
  gradient.addColorStop(0.8, 'rgba(28, 30, 18, 0.08)')
  gradient.addColorStop(1, 'rgba(28, 30, 18, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createSkyDome(zenithColor: string, horizonColor: string, sunGlowColor: string): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(2600, 32, 18)
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(zenithColor) },
      horizonColor: { value: new THREE.Color(horizonColor) },
      sunColor: { value: new THREE.Color(sunGlowColor) },
      sunDir: { value: new THREE.Vector3(-420, 260, -680).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y * 1.45, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.72));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += sunColor * pow(sunAmt, 14.0) * 0.28;
        col += sunColor * pow(sunAmt, 180.0) * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const dome = new THREE.Mesh(geometry, material)
  dome.name = 'menu-sky-dome'
  return dome
}

function positionAircraftOnGround(
  aircraft: AircraftInstance,
  x: number,
  z: number,
  yawRad: number,
): { wheelContactMinY: number; tailSkidWorldY: number } {
  const { groundPitchRad, groundRestHeight } = aircraft.spec
  aircraft.root.rotation.order = 'YXZ'
  aircraft.root.rotation.set(groundPitchRad, yawRad, 0)
  aircraft.root.position.set(x, groundRestHeight, z)
  aircraft.root.updateMatrixWorld(true)

  const leftWheel = new THREE.Vector3()
  const rightWheel = new THREE.Vector3()
  const tailSkid = new THREE.Vector3()
  aircraft.attachments.groundContacts.leftWheel.getWorldPosition(leftWheel)
  aircraft.attachments.groundContacts.rightWheel.getWorldPosition(rightWheel)
  aircraft.attachments.groundContacts.tailSkid.getWorldPosition(tailSkid)

  // Nudge vertically using the lowest actual contact marker so tires sit flush on y = 0.
  const minContactY = Math.min(leftWheel.y, rightWheel.y, tailSkid.y)
  aircraft.root.position.y -= minContactY
  aircraft.root.updateMatrixWorld(true)

  aircraft.attachments.groundContacts.leftWheel.getWorldPosition(leftWheel)
  aircraft.attachments.groundContacts.rightWheel.getWorldPosition(rightWheel)
  aircraft.attachments.groundContacts.tailSkid.getWorldPosition(tailSkid)
  return {
    wheelContactMinY: Math.min(leftWheel.y, rightWheel.y),
    tailSkidWorldY: tailSkid.y,
  }
}

/**
 * Create the living 3D Vert Galant airfield backdrop for the main menu.
 * Reuses the existing Sopwith Camel and Western Front countryside modules.
 */
export function createMenuAirfieldScene(
  container: HTMLElement,
  initialOptions: MenuAirfieldOptions,
): MenuAirfieldController {
  let quality: GraphicsQuality = initialOptions.quality
  let reducedMotion = initialOptions.reducedMotion
  let disposed = false
  let panelOpen = false
  let paused = document.hidden

  const renderer = new THREE.WebGLRenderer({
    antialias: quality !== 'low',
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06
  renderer.shadowMap.enabled = quality !== 'low'
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.domElement.className = 'menu-airfield-canvas'
  renderer.domElement.setAttribute('aria-hidden', 'true')
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const palette = getAtmospherePalette('morning')
  scene.background = new THREE.Color('#dbe0d4')
  scene.fog = new THREE.Fog('#e6dec9', 260, 2200)

  const skyDome = createSkyDome('#6f9bc0', '#f0dec0', '#fff2cf')
  scene.add(skyDome)

  // Warm Western Front morning lighting matching a vintage aviation painting.
  const hemiLight = new THREE.HemisphereLight('#e9f2fa', '#7b784e', 1.25)
  scene.add(hemiLight)

  const sunLight = new THREE.DirectionalLight('#ffebbd', 2.7)
  sunLight.position.set(160, 95, -110)
  sunLight.castShadow = quality !== 'low'
  sunLight.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024)
  sunLight.shadow.camera.near = 20
  sunLight.shadow.camera.far = 380
  const d = 38
  sunLight.shadow.camera.left = -d
  sunLight.shadow.camera.right = d
  sunLight.shadow.camera.top = d
  sunLight.shadow.camera.bottom = -d
  sunLight.shadow.bias = -0.0005
  sunLight.target.position.set(-66, 0, -28)
  scene.add(sunLight)
  scene.add(sunLight.target)

  // Subtle warm fill bounce from the grass apron so shadow-side PC10 fabric stays readable.
  const fillLight = new THREE.DirectionalLight('#c4d3dd', 0.55)
  fillLight.position.set(-40, 26, 65)
  scene.add(fillLight)

  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.25, 3200)

  // Hero aircraft coordinates on the flat apron outside the Bessonneau canvas hangars.
  const heroX = -67
  const heroZ = -26
  const heroYaw = -Math.PI * 0.34 // Nose turned roughly east-northeast to catch golden morning sun

  let world: CountrysideWorldInstance | undefined
  let heroCamel: AircraftInstance | undefined
  let flyoverCamel: AircraftInstance | undefined
  let contactMetrics = { wheelContactMinY: 0, tailSkidWorldY: 0 }

  // Soft ground contact shadow decals beneath the parked aircraft (visible on all quality tiers).
  const shadowTex = createContactShadowTexture()
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  })
  const contactShadowGroup = new THREE.Group()
  contactShadowGroup.name = 'menu-contact-shadows'
  const mainShadow = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 7.6), shadowMat)
  mainShadow.rotation.x = -Math.PI / 2
  mainShadow.rotation.z = heroYaw
  mainShadow.position.set(heroX + 0.15, 0.025, heroZ + 0.15)
  contactShadowGroup.add(mainShadow)

  // Secondary tight contact blot directly under wheels
  const wheelShadowMat = shadowMat.clone()
  wheelShadowMat.opacity = 0.55
  const wheelShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), wheelShadowMat)
  wheelShadow.rotation.x = -Math.PI / 2
  wheelShadow.rotation.z = heroYaw
  wheelShadow.position.set(heroX + 0.8, 0.03, heroZ - 0.35)
  contactShadowGroup.add(wheelShadow)
  scene.add(contactShadowGroup)

  function buildWorldAndAircraft(nextQuality: GraphicsQuality): void {
    if (world) {
      scene.remove(world.root)
      world.dispose()
    }
    if (heroCamel) {
      scene.remove(heroCamel.root)
      heroCamel.dispose()
    }
    if (flyoverCamel) {
      scene.remove(flyoverCamel.root)
      flyoverCamel.dispose()
      flyoverCamel = undefined
    }

    world = createCountrysideWorld({
      quality: nextQuality,
      timeOfDay: 'morning',
      showZoneGuides: false,
      castShadows: nextQuality !== 'low',
    })
    world.setEnvironment({
      windSpeedMps: 6.8,
      windDirectionRad: 0.45,
      timeOfDay: 'morning',
    })
    scene.add(world.root)

    heroCamel = createSopwithCamel({
      detailLevel: nextQuality === 'low' ? 'low' : 'high',
      includePilot: true,
      castShadow: nextQuality !== 'low',
      receiveShadow: nextQuality !== 'low',
    })
    heroCamel.setAnimationState({
      propellerRadPerSec: 0,
      airspeedMps: 6.8,
      aileron: 0.05,
      elevator: -0.06,
      rudder: 0.08,
    })
    contactMetrics = positionAircraftOnGround(heroCamel, heroX, heroZ, heroYaw)
    scene.add(heroCamel.root)

    // Distant low-detail flyover Camel on medium/high tiers for living airfield atmosphere.
    if (nextQuality !== 'low') {
      flyoverCamel = createSopwithCamel({
        detailLevel: 'low',
        includePilot: false,
        castShadow: false,
        receiveShadow: false,
      })
      flyoverCamel.setAnimationState({
        propellerRadPerSec: 125,
        airspeedMps: 42,
      })
      flyoverCamel.root.visible = false
      scene.add(flyoverCamel.root)
    }

    // Re-sync directional shadow settings cleanly.
    const shadowsEnabled = nextQuality !== 'low'
    renderer.shadowMap.enabled = shadowsEnabled
    sunLight.castShadow = shadowsEnabled
    sunLight.shadow.mapSize.set(nextQuality === 'high' ? 2048 : 1024, nextQuality === 'high' ? 2048 : 1024)
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose()
      sunLight.shadow.map = null
    }
    renderer.shadowMap.needsUpdate = shadowsEnabled
    updatePixelRatio(nextQuality)
  }

  function updatePixelRatio(tier: GraphicsQuality): void {
    const rawDpr = window.devicePixelRatio || 1
    const cap = tier === 'high' ? 2 : tier === 'medium' ? 1.5 : 1
    renderer.setPixelRatio(Math.min(rawDpr, cap))
    const width = Math.max(1, container.clientWidth || window.innerWidth)
    const height = Math.max(1, container.clientHeight || window.innerHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  buildWorldAndAircraft(quality)

  // Non-repetitive slow cinematic camera using incommensurate frequencies.
  let elapsed = 0
  let flyoverTimer = 9 // First distant flyover arrives gently after ~9s on capable devices.
  let flyoverProgress = -1
  let flyoverActive = false

  const camPos = new THREE.Vector3()
  const camTarget = new THREE.Vector3()

  function updateCamera(t: number): void {
    const aspect = camera.aspect || 16 / 9
    // On narrow/compact screens pull back slightly and reduce left shift so the Camel stays visible.
    const wideFactor = Math.min(1.2, Math.max(0.55, (aspect - 1.1) / 0.7))
    const driftScale = reducedMotion ? 0.1 : 1.0

    // Incommensurate frequencies avoid noticeable repetitive loops.
    const orbit = Math.sin(t * 0.083) * 0.24 * driftScale + Math.sin(t * 0.031 + 1.3) * 0.12 * driftScale
    const heightDrift = Math.sin(t * 0.067 + 0.7) * 0.36 * driftScale + Math.cos(t * 0.029) * 0.18 * driftScale
    const distDrift = Math.sin(t * 0.047 + 2.1) * 0.9 * driftScale

    const baseAngle = 0.56 + orbit
    const radius = 12.6 + distDrift
    const height = 2.02 + heightDrift

    camPos.set(
      heroX + Math.cos(baseAngle) * radius,
      height,
      heroZ + Math.sin(baseAngle) * radius,
    )

    // Offset lookAt slightly left in camera space so the parked Camel sits prominently on the RIGHT.
    const forward = new THREE.Vector3(heroX - camPos.x, 0, heroZ - camPos.z).normalize()
    const right = new THREE.Vector3(-forward.z, 0, forward.x)
    const leftOffset = 2.15 + 1.25 * wideFactor

    camTarget.set(
      heroX - right.x * leftOffset,
      1.78 + Math.sin(t * 0.053) * 0.12 * driftScale,
      heroZ - right.z * leftOffset,
    )

    camera.position.copy(camPos)
    camera.lookAt(camTarget)
  }

  function updateFlyover(dt: number): void {
    if (!flyoverCamel || reducedMotion || quality === 'low') {
      if (flyoverCamel) flyoverCamel.root.visible = false
      flyoverActive = false
      return
    }
    if (flyoverProgress < 0) {
      flyoverTimer -= dt
      if (flyoverTimer <= 0) {
        flyoverProgress = 0
        flyoverActive = true
        flyoverCamel.root.visible = true
      } else {
        return
      }
    }

    flyoverProgress += dt / 18
    if (flyoverProgress >= 1) {
      flyoverProgress = -1
      flyoverActive = false
      flyoverTimer = 24 + (Math.sin(elapsed * 0.37) * 0.5 + 0.5) * 14
      flyoverCamel.root.visible = false
      return
    }

    const p = flyoverProgress
    const fx = -280 + p * 460
    const fz = -240 - Math.sin(p * Math.PI) * 55
    const fy = 46 + Math.sin(p * Math.PI * 1.4) * 5
    const dx = 460
    const dz = -Math.cos(p * Math.PI) * Math.PI * 55
    const heading = Math.atan2(-dx, -dz)

    flyoverCamel.root.position.set(fx, fy, fz)
    flyoverCamel.root.rotation.order = 'YXZ'
    flyoverCamel.root.rotation.set(-0.02, heading, Math.sin(p * Math.PI * 2) * 0.16)
    flyoverCamel.update(dt)
  }

  let rafId = 0
  let yieldTimer = 0
  let lastNow = performance.now()
  let needsInitialShadow = true
  let frameCount = 0

  function renderFrame(dtSeconds: number): void {
    if (disposed) return
    const dt = Math.min(Math.max(dtSeconds, 0), 0.1)
    elapsed += dt
    world?.update(reducedMotion ? dt * 0.25 : dt)
    heroCamel?.update(dt)
    updateFlyover(dt)
    updateCamera(elapsed)

    if (needsInitialShadow && renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true
      needsInitialShadow = false
    }
    renderer.render(scene, camera)
  }

  function loop(now: number): void {
    if (disposed || paused) return
    const rawDeltaMs = now - lastNow
    const dt = rawDeltaMs / 1000
    lastNow = now
    frameCount += 1
    renderFrame(dt)
    if (frameCount > 2 && rawDeltaMs > 90) {
      yieldTimer = window.setTimeout(() => {
        yieldTimer = 0
        lastNow = performance.now()
        if (!disposed && !paused) rafId = requestAnimationFrame(loop)
      }, 32)
    } else {
      rafId = requestAnimationFrame(loop)
    }
  }

  const handleResize = () => {
    if (disposed) return
    updatePixelRatio(quality)
    renderFrame(0)
  }

  const handleVisibility = () => {
    if (disposed) return
    const shouldPause = document.hidden || panelOpen
    if (paused === shouldPause) return
    paused = shouldPause
    if (paused) {
      window.clearTimeout(yieldTimer)
      yieldTimer = 0
      cancelAnimationFrame(rafId)
      rafId = 0
    } else {
      lastNow = performance.now()
      rafId = requestAnimationFrame(loop)
    }
  }

  window.addEventListener('resize', handleResize)
  document.addEventListener('visibilitychange', handleVisibility)

  // Initial synchronous frame so the first reveal matches the camera composition immediately.
  renderFrame(1 / 60)
  if (!paused) {
    lastNow = performance.now()
    rafId = requestAnimationFrame(loop)
  }

  return {
    setPanelOpen(open) {
      panelOpen = open
      handleVisibility()
    },
    setQuality(nextQuality) {
      if (disposed || quality === nextQuality) return
      quality = nextQuality
      buildWorldAndAircraft(nextQuality)
      needsInitialShadow = nextQuality !== 'low'
      renderFrame(0)
    },
    setReducedMotion(nextReduced) {
      if (disposed) return
      reducedMotion = nextReduced
      if (reducedMotion && flyoverCamel) {
        flyoverCamel.root.visible = false
        flyoverActive = false
        flyoverProgress = -1
      }
      renderFrame(0)
    },
    renderFrame,
    getMetrics() {
      const worldStats = world?.getStats()
      const camelStats = heroCamel?.getStats()
      return {
        quality,
        reducedMotion,
        paused,
        drawCalls: renderer.info.render.calls,
        triangles: (worldStats?.triangles ?? 0) + (camelStats?.triangles ?? 0),
        flyoverActive,
        wheelContactMinY: contactMetrics.wheelContactMinY,
        tailSkidWorldY: contactMetrics.tailSkidWorldY,
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(rafId)
      if (yieldTimer) {
        window.clearTimeout(yieldTimer)
        yieldTimer = 0
      }
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('visibilitychange', handleVisibility)
      world?.dispose()
      heroCamel?.dispose()
      flyoverCamel?.dispose()
      skyDome.geometry.dispose()
      ;(skyDome.material as THREE.Material).dispose()
      mainShadow.geometry.dispose()
      wheelShadow.geometry.dispose()
      shadowMat.dispose()
      wheelShadowMat.dispose()
      shadowTex.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      void palette
    },
  }
}
