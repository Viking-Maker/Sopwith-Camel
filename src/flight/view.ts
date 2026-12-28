import { attitude, readGear, surface } from './ground'
import * as T from 'three'
import { createFokkerDrI, createSopwithCamel, FOKKER_LIVERY_RICHTHOFEN_425, type AircraftInstance } from '../aircraft'
import { createCountrysideWorld, createWorldTextureSet, getAtmospherePalette,
  WESTERN_FRONT_WORLD_SPEC, type CountrysideWorldInstance, type WorldQualityPreset } from '../world'
import type { Flight } from './simulation'
import { Chase, type CameraMode } from './camera'
import type { readControls } from './input'
import { GunEffects, type GunEffectsStats } from './gun-effects'
import { DamageEffects, type DamageEffectsStats } from './damage-effects'
import { PracticeRangeView } from './practice-range-view'
import type {
  GunnerySession,
  MuzzleOffsets,
  PracticeTargetState,
  QueuedImpactEvent,
  QueuedShotEvent,
} from './gunnery'
import type { EnemyHudSnapshot, FirstContactEncounter } from './encounter'
import type { AircraftDamageSnapshot, DamageAppliedEvent } from './damage'

export interface GunsightProjection {
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

export interface PhysicalSightProjection {
  readonly active: boolean
  readonly rearX: number
  readonly rearY: number
  readonly frontX: number
  readonly frontY: number
  readonly convergenceX: number
  readonly convergenceY: number
}

export interface ScreenProjection {
  readonly x: number
  readonly y: number
  readonly visible: boolean
  readonly onScreen: boolean
  readonly angleDeg: number
}

export interface CombatHudProjection {
  readonly enemy: ScreenProjection
  readonly lead: ScreenProjection
  readonly incomingAngleDeg: number | null
}

export function createView(canvas: HTMLCanvasElement, initialQuality: WorldQualityPreset = 'medium') {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  const scene = new T.Scene()
  // Soft contact shadow without a second render pass on mobile.
  const shade = document.createElement('canvas')
  shade.width = shade.height = 64
  const ctx = shade.getContext('2d')!
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, '#151915')
  gradient.addColorStop(1, 'transparent')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  const map = new T.CanvasTexture(shade)
  const shadow = new T.Mesh(new T.PlaneGeometry(), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
  shadow.rotation.order = 'YXZ'
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)
  const chase = new Chase()
  const palette = getAtmospherePalette('midday')
  // Match the lower sky dome and shorten visibility near the finite sector edge.
  const haze = new T.Fog('#dbddd9', 480, 1850)
  scene.fog = haze
  const sun = new T.DirectionalLight(palette.sunColor, palette.sunIntensity)
  sun.position.set(...palette.sunPosition)
  scene.add(sun, new T.HemisphereLight(palette.hemiSkyColor, palette.hemiGroundColor, 1.5))
  const textures = createWorldTextureSet('low', WESTERN_FRONT_WORLD_SPEC)
  const sky = new T.Mesh(new T.SphereGeometry(2900, 32, 20), new T.MeshBasicMaterial({
    map: textures.getSkyMap('midday'), side: T.BackSide, fog: false, depthWrite: false,
  }))
  scene.add(sky)
  const gunEffects = new GunEffects()
  const damageEffects = new DamageEffects()
  scene.add(gunEffects.root, damageEffects.root)
  let practiceRangeView: PracticeRangeView | null = null
  let enemyPlane: AircraftInstance | null = null
  let enemyEnabled = false
  let world: CountrysideWorldInstance
  let plane: AircraftInstance
  let cameraMode: CameraMode = 'chase'
  let dirty = true
  let snap = true
  const shadowAngles = new T.Euler()
  const wing = new T.Vector3()
  const aimOffset = new T.Vector3()
  const aimPoint = new T.Vector3()
  const sightRearWorld = new T.Vector3()
  const sightFrontWorld = new T.Vector3()
  const enemyProj = new T.Vector3()
  const leadProj = new T.Vector3()
  const enemyWorldPos = new T.Vector3()
  const enemyLocalScratch = new T.Vector3()
  const camRight = new T.Vector3()
  const camUp = new T.Vector3()
  const camFwd = new T.Vector3()
  const incomingVec = new T.Vector3()
  let lastGunsight: GunsightProjection = { x: 50, y: 50, visible: false }
  let lastPhysicalSight: PhysicalSightProjection = {
    active: false,
    rearX: 50,
    rearY: 50,
    frontX: 50,
    frontY: 50,
    convergenceX: 50,
    convergenceY: 50,
  }
  const hiddenProj: ScreenProjection = { x: 50, y: 50, visible: false, onScreen: false, angleDeg: 0 }
  let lastCombatProjection: CombatHudProjection = {
    enemy: hiddenProj,
    lead: hiddenProj,
    incomingAngleDeg: null,
  }

  function syncPilotVisibility() {
    if (!plane) return
    plane.components.pilot.visible = cameraMode !== 'cockpit'
  }

  function setCameraMode(mode: CameraMode) {
    if (cameraMode === mode) return
    cameraMode = mode
    syncPilotVisibility()
    snap = true
    dirty = true
  }

  function readRootLocalMuzzles(aircraft: AircraftInstance): MuzzleOffsets {
    aircraft.root.updateMatrixWorld(true)
    const toLocal = (anchor: T.Object3D) => {
      anchor.getWorldPosition(enemyLocalScratch)
      aircraft.root.worldToLocal(enemyLocalScratch)
      return { x: enemyLocalScratch.x, y: enemyLocalScratch.y, z: enemyLocalScratch.z }
    }
    return {
      left: toLocal(aircraft.attachments.gunMuzzles.left),
      right: toLocal(aircraft.attachments.gunMuzzles.right),
    }
  }

  function readMuzzles(): MuzzleOffsets {
    return readRootLocalMuzzles(plane)
  }

  function readEnemyMuzzles(): MuzzleOffsets | null {
    if (!enemyPlane) return null
    return readRootLocalMuzzles(enemyPlane)
  }

  function ensureEnemyPlane() {
    if (enemyPlane) {
      scene.remove(enemyPlane.root)
      enemyPlane.dispose()
      enemyPlane = null
    }
    if (!enemyEnabled) return
    enemyPlane = createFokkerDrI({
      detailLevel: world.quality === 'low' ? 'low' : 'high',
      markings: FOKKER_LIVERY_RICHTHOFEN_425,
    })
    scene.add(enemyPlane.root)
  }

  function setEnemyEnabled(enabled: boolean) {
    if (enemyEnabled === enabled && (!!enemyPlane === enabled)) return
    enemyEnabled = enabled
    ensureEnemyPlane()
    dirty = true
  }

  function resize() {
    const height = { low: 540, medium: 720, high: 1080 }[world.quality]
    renderer.setPixelRatio(Math.min(devicePixelRatio, height / innerHeight))
    renderer.setSize(innerWidth, innerHeight, false)
    chase.camera.aspect = innerWidth / innerHeight
    dirty = true
  }

  function quality(preset: WorldQualityPreset) {
    if (world) {
      scene.remove(world.root, plane.root)
      world.dispose()
      plane.dispose()
    }
    world = createCountrysideWorld({ quality: preset, timeOfDay: 'midday', castShadows: false })
    world.setEnvironment({ windSpeedMps: 6 })
    plane = createSopwithCamel({ detailLevel: preset === 'low' ? 'low' : 'high' })
    syncPilotVisibility()
    damageEffects.setQuality(preset)
    scene.add(world.root, plane.root)
    if (enemyEnabled) ensureEnemyPlane()
    resize()
  }
  quality(initialQuality)

  function attachPracticeRange(targets: readonly PracticeTargetState[]) {
    if (practiceRangeView) {
      scene.remove(practiceRangeView.root)
      practiceRangeView.dispose()
    }
    practiceRangeView = new PracticeRangeView(targets)
    scene.add(practiceRangeView.root)
    dirty = true
  }

  function ingestGunEvents(shots: readonly QueuedShotEvent[], impacts: readonly QueuedImpactEvent[]) {
    gunEffects.ingest(shots, impacts)
    if (shots.length > 0 || impacts.length > 0) dirty = true
  }

  function ingestDamageEvents(events: readonly DamageAppliedEvent[]) {
    for (const ev of events) {
      damageEffects.ingestDamageEvent(ev)
    }
    if (events.length > 0) dirty = true
  }

  function projectToScreen(worldPos: T.Vector3, out: T.Vector3): ScreenProjection {
    out.copy(worldPos).project(chase.camera)
    const inFront = out.z >= -1 && out.z <= 1
    let ndcX = out.x
    let ndcY = out.y
    if (!inFront) {
      ndcX = -ndcX
      ndcY = -ndcY
    }
    const onScreen = inFront && Math.abs(ndcX) <= 0.94 && Math.abs(ndcY) <= 0.90
    if (onScreen) {
      return {
        x: (ndcX * 0.5 + 0.5) * 100,
        y: (-ndcY * 0.5 + 0.5) * 100,
        visible: true,
        onScreen: true,
        angleDeg: 0,
      }
    }
    // Clamp off-screen directional indicator inside safe screen margins
    const angleRad = Math.atan2(ndcX, ndcY)
    const scale = Math.max(Math.abs(ndcX) / 0.86, Math.abs(ndcY) / 0.78, 1e-4)
    const clampedX = ndcX / scale
    const clampedY = ndcY / scale
    return {
      x: (clampedX * 0.5 + 0.5) * 100,
      y: (-clampedY * 0.5 + 0.5) * 100,
      visible: true,
      onScreen: false,
      angleDeg: (angleRad * 180) / Math.PI,
    }
  }

  function draw(
    game: Flight,
    input: ReturnType<typeof readControls>,
    dt: number,
    gunnery?: GunnerySession,
    render = true,
    encounter?: FirstContactEncounter,
    enemyHud?: EnemyHudSnapshot | null,
  ) {
    if (!dirty && game.mode !== 'flying') return
    const { previous, state, alpha } = game
    const root = plane.root
    root.position.lerpVectors(previous.position, state.position, alpha)
    root.quaternion.slerpQuaternions(previous.orientation, state.orientation, alpha)
    const { x, z } = root.position
    shadow.position.set(x, surface(x, z) + 0.08, z)
    shadow.rotation.y = shadowAngles.setFromQuaternion(root.quaternion, 'YXZ').y
    shadow.scale.set(plane.spec.dimensions.wingspan.value * 1.3, plane.spec.dimensions.length.value, 1)
    shadow.material.opacity = 0.58 * (1 - T.MathUtils.smoothstep(game.clearance, 1, 9))
    shadow.visible = shadow.material.opacity > 0
    const playerDmg = game.damage ? game.damage.getSnapshot(game.serviceEligible) : null
    const enemyDmg: AircraftDamageSnapshot | null = (encounter && encounter.active)
      ? encounter.getEnemyDamageSnapshot()
      : null

    const bank = -wing.set(1, 0, 0).applyQuaternion(root.quaternion).y
    const pPropFactor = playerDmg ? playerDmg.propellerFactor : 1
    const propRadPerSec = (game.boosting ? 155 : 35 + 100 * game.throttle) * pPropFactor
    plane.setAnimationState({
      propellerRadPerSec: propRadPerSec,
      aileron: state.rollRate / 2.7, elevator: state.pitchRate / 1.45,
      rudder: bank * 0.6, airspeedMps: state.speed,
    })
    if (cameraMode === 'cockpit' && plane.setCockpitInstruments) {
      const headingDeg = ((-attitude(state).y * 180) / Math.PI + 360) % 360
      const engineHealth = playerDmg ? playerDmg.condition.engine : 1
      const oilPressure = playerDmg?.engineFailed
        ? 0.05
        : (0.28 + 0.72 * Math.max(0.15, game.throttle)) * engineHealth
      plane.setCockpitInstruments({
        airspeedMps: state.speed,
        altitudeMeters: Math.max(0, game.grounded ? 0 : game.clearance),
        rpm: (propRadPerSec * 60) / (Math.PI * 2),
        headingDeg,
        oilPressure,
      })
    }
    plane.update(dt)
    plane.components.wheelLeft.rotation.x = plane.components.wheelRight.rotation.x = game.wheelAngle
    root.updateMatrixWorld(true)

    let focusTarget: T.Vector3 | null = null
    const showEnemy = !!encounter && encounter.active && !!enemyPlane
    if (showEnemy && enemyPlane) {
      enemyPlane.root.visible = true
      enemyPlane.root.position.lerpVectors(encounter.enemyPrevious.position, encounter.enemyState.position, alpha)
      enemyPlane.root.quaternion.slerpQuaternions(encounter.enemyPrevious.orientation, encounter.enemyState.orientation, alpha)
      const eBank = -wing.set(1, 0, 0).applyQuaternion(enemyPlane.root.quaternion).y
      const ePropFactor = enemyDmg ? enemyDmg.propellerFactor : 1
      enemyPlane.setAnimationState({
        propellerRadPerSec: (38 + 108 * encounter.enemyThrottle) * ePropFactor,
        aileron: encounter.enemyState.rollRate / 2.9,
        elevator: encounter.enemyState.pitchRate / 1.5,
        rudder: eBank * 0.6,
        airspeedMps: encounter.enemyState.speed,
      })
      enemyPlane.update(dt)
      enemyPlane.root.updateMatrixWorld(true)
      enemyWorldPos.copy(enemyPlane.root.position)
      if (!game.grounded && input.focus && game.mode !== 'crashed') {
        focusTarget = enemyWorldPos
      }
    } else if (enemyPlane) {
      enemyPlane.root.visible = false
    }

    world.update(dt)
    const isCockpit = cameraMode === 'cockpit'
    if (isCockpit) {
      const playerFiring = !!gunnery && input.fire && !gunnery.overheated && game.mode === 'flying'
      const engineSputter = game.damage ? game.damage.getControlModifiers().engineSputter : 0
      chase.updateCockpit({
        position: root.position,
        attitude: root.quaternion,
        eyeLocal: plane.attachments.cameras.cockpit.position,
        speed: state.speed,
        throttle: game.boosting ? 1 : game.throttle,
        rollRate: state.rollRate,
        pitchRate: state.pitchRate,
        firing: playerFiring,
        engineSputter,
        lookX: input.lookX,
        lookY: input.lookY,
        rear: input.rear,
        dt,
        snap,
        focusTarget,
      })
    } else {
      chase.update(root.position, root.quaternion, state.speed, input.lookX, input.lookY, input.rear, dt, snap, focusTarget)
    }
    chase.camera.updateMatrixWorld()

    damageEffects.update(
      dt,
      chase.camera.quaternion,
      playerDmg,
      plane.attachments.engineExhaust,
      root.quaternion,
      showEnemy ? enemyDmg : null,
      showEnemy && enemyPlane ? enemyPlane.attachments.engineExhaust : null,
      showEnemy && enemyPlane ? enemyPlane.root.quaternion : null,
    )

    if (gunnery) {
      gunEffects.update(
        dt,
        gunnery.projectiles,
        plane.attachments.gunMuzzles.left,
        plane.attachments.gunMuzzles.right,
        root.quaternion,
        chase.camera.quaternion,
        showEnemy ? encounter.projectiles : undefined,
        showEnemy && enemyPlane ? enemyPlane.attachments.gunMuzzles.left : null,
        showEnemy && enemyPlane ? enemyPlane.attachments.gunMuzzles.right : null,
        showEnemy && enemyPlane ? enemyPlane.root.quaternion : null,
      )
      practiceRangeView?.sync(gunnery.practiceTargets, gunnery.practiceEnabled, dt)
    }

    if (isCockpit) {
      // Physical 3D ring-and-bead sight is active in cockpit view; suppress the floating 2D ring.
      lastGunsight = { x: 50, y: 50, visible: false }
      const sightAnchors = plane.attachments.gunsight
      if (sightAnchors) {
        sightAnchors.rear.getWorldPosition(sightRearWorld).project(chase.camera)
        sightAnchors.front.getWorldPosition(sightFrontWorld).project(chase.camera)
        aimOffset.set(0, 0.351, -201.5).applyQuaternion(root.quaternion)
        aimPoint.copy(root.position).add(aimOffset).project(chase.camera)
        lastPhysicalSight = {
          active: !input.rear && game.mode !== 'crashed',
          rearX: (sightRearWorld.x * 0.5 + 0.5) * 100,
          rearY: (-sightRearWorld.y * 0.5 + 0.5) * 100,
          frontX: (sightFrontWorld.x * 0.5 + 0.5) * 100,
          frontY: (-sightFrontWorld.y * 0.5 + 0.5) * 100,
          convergenceX: (aimPoint.x * 0.5 + 0.5) * 100,
          convergenceY: (-aimPoint.y * 0.5 + 0.5) * 100,
        }
      } else {
        lastPhysicalSight = { active: false, rearX: 50, rearY: 50, frontX: 50, frontY: 50, convergenceX: 50, convergenceY: 50 }
      }
    } else {
      lastPhysicalSight = { active: false, rearX: 50, rearY: 50, frontX: 50, frontY: 50, convergenceX: 50, convergenceY: 50 }
      // Project twin-Vickers forward aim convergence (~280 m ahead) for chase view reticle
      aimOffset.set(0, 0.25, -280).applyQuaternion(root.quaternion)
      aimPoint.copy(root.position).add(aimOffset).project(chase.camera)
      const sightVisible =
        !input.rear &&
        game.mode !== 'crashed' &&
        aimPoint.z >= -1 &&
        aimPoint.z <= 1 &&
        Math.abs(aimPoint.x) <= 1.05 &&
        Math.abs(aimPoint.y) <= 1.05
      lastGunsight = {
        x: (aimPoint.x * 0.5 + 0.5) * 100,
        y: (-aimPoint.y * 0.5 + 0.5) * 100,
        visible: sightVisible,
      }
    }

    if (showEnemy && game.mode !== 'crashed') {
      const eProj = projectToScreen(enemyWorldPos, enemyProj)
      let lProj: ScreenProjection = hiddenProj
      if (enemyHud?.leadPoint && !input.rear && eProj.onScreen && enemyHud.distanceMeters < 950) {
        leadProj.set(enemyHud.leadPoint.x, enemyHud.leadPoint.y, enemyHud.leadPoint.z)
        const projected = projectToScreen(leadProj, aimOffset)
        lProj = projected.onScreen ? projected : hiddenProj
      }
      let incomingAngleDeg: number | null = null
      if (enemyHud && enemyHud.incomingHitFlash > 0.04 && enemyHud.incomingHitFrom) {
        incomingVec.set(
          enemyHud.incomingHitFrom.x - root.position.x,
          enemyHud.incomingHitFrom.y - root.position.y,
          enemyHud.incomingHitFrom.z - root.position.z,
        )
        camRight.set(1, 0, 0).applyQuaternion(chase.camera.quaternion)
        camUp.set(0, 1, 0).applyQuaternion(chase.camera.quaternion)
        camFwd.set(0, 0, -1).applyQuaternion(chase.camera.quaternion)
        const sx = incomingVec.dot(camRight)
        const sy = incomingVec.dot(camFwd) + incomingVec.dot(camUp) * 0.35
        incomingAngleDeg = (Math.atan2(sx, sy) * 180) / Math.PI
      }
      lastCombatProjection = {
        enemy: eProj,
        lead: lProj,
        incomingAngleDeg,
      }
    } else {
      lastCombatProjection = {
        enemy: hiddenProj,
        lead: hiddenProj,
        incomingAngleDeg: null,
      }
    }

    haze.far = Math.min(1850, Math.max(260, 2000 - game.range))
    haze.near = Math.min(480, haze.far * 0.35)
    sky.position.copy(chase.camera.position)
    if (render) {
      renderer.render(scene, chase.camera)
      dirty = false
    }
    snap = false
  }
  return {
    draw,
    quality,
    resize,
    chase,
    get cameraMode(): CameraMode { return cameraMode },
    setCameraMode,
    get pilotVisible(): boolean { return plane ? plane.components.pilot.visible : true },
    gear: readGear(plane!),
    get muzzles(): MuzzleOffsets { return readMuzzles() },
    get enemyMuzzles(): MuzzleOffsets | null { return readEnemyMuzzles() },
    get gunsight(): GunsightProjection { return lastGunsight },
    get physicalSight(): PhysicalSightProjection { return lastPhysicalSight },
    get combatProjection(): CombatHudProjection { return lastCombatProjection },
    setEnemyEnabled,
    attachPracticeRange,
    ingestGunEvents,
    ingestDamageEvents,
    gunEffectsStats(): GunEffectsStats { return gunEffects.getStats() },
    damageEffectsStats(): DamageEffectsStats { return damageEffects.getStats() },
    renderInfo() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      }
    },
    markDirty() { dirty = true },
    snapCamera() { snap = dirty = true },
    reset() {
      gunEffects.reset()
      damageEffects.reset()
      snap = dirty = true
    },
    dispose() {
      gunEffects.dispose()
      damageEffects.dispose()
      practiceRangeView?.dispose()
      enemyPlane?.dispose()
      world.dispose()
      plane.dispose()
      textures.dispose()
      map.dispose()
      shadow.geometry.dispose()
      shadow.material.dispose()
      sky.geometry.dispose()
      sky.material.dispose()
      renderer.dispose()
    },
  }
}
