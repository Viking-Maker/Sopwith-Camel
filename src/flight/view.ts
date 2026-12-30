import type { TeamFlight } from './team-flight'
import type { AircraftView, CombatTick } from '../simulation/combat-session'
import { attitude, readGear, surface } from './ground'
import * as T from 'three'
import { createFokkerDrI, createSopwithCamel, FOKKER_LIVERY_RICHTHOFEN_425, FOKKER_LIVERY_JASTA11_152,
  type AircraftInstance, type AircraftPilotPosture, type AircraftVisualDamage, type InjuryEffects,
  createAircraftPilotPosture, createAircraftVisualDamage, getVisualDamageResourceStats } from '../aircraft'
import { createCountrysideWorld, createWorldTextureSet, getAtmospherePalette,
  WESTERN_FRONT_WORLD_SPEC, type CountrysideWorldInstance, type WorldQualityPreset,
  type WorldSectorPreset } from '../world'
import type { Flight } from './simulation'
import { Chase, type CameraMode } from './camera'
import type { readControls } from './input'
import { GunEffects, type GunEffectsStats } from './gun-effects'
import { DamageEffects, type DamageEffectSource, type DamageEffectsStats } from './damage-effects'
import { aircraftModelVisible } from './aircraft-visibility'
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

export function createView(
  canvas: HTMLCanvasElement,
  initialQuality: WorldQualityPreset = 'medium',
  drill = false,
  sectorPreset: WorldSectorPreset = '8km',
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  const scene = new T.Scene()
  const spare = drill ? createSopwithCamel({ detailLevel: 'low' }) : undefined
  if (spare) {
    spare.components.pilot.visible = false
    scene.add(spare.root)
  }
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
  const haze = new T.Fog('#dbddd9', 560, 2600)
  scene.fog = haze
  const sun = new T.DirectionalLight(palette.sunColor, palette.sunIntensity)
  sun.position.set(...palette.sunPosition)
  scene.add(sun, new T.HemisphereLight(palette.hemiSkyColor, palette.hemiGroundColor, 1.5))
  const textures = createWorldTextureSet('low', WESTERN_FRONT_WORLD_SPEC)
  const sky = new T.Mesh(new T.SphereGeometry(4600, 32, 20), new T.MeshBasicMaterial({
    map: textures.getSkyMap('midday'), side: T.BackSide, fog: false, depthWrite: false,
  }))
  scene.add(sky)
  const gunEffects = new GunEffects()
  const damageEffects = new DamageEffects()
  scene.add(gunEffects.root, damageEffects.root)
  const effectSources: DamageEffectSource[] = Array.from({ length: 4 }, (_, index) => ({
    id: '',
    isPlayer: index === 0,
    snapshot: null,
    orientation: null,
    exhaust: null,
    cowlLeft: null,
    cowlRight: null,
    fuelLeft: null,
    fuelRight: null,
    fuelVent: null,
  }))
  const soloEffectSources = effectSources.slice(0, 2)

  function setEffectSource(
    index: number,
    id: string,
    isPlayer: boolean,
    snapshot: AircraftDamageSnapshot | null,
    aircraft: AircraftInstance | null,
  ) {
    const source = effectSources[index]!
    source.id = id
    source.isPlayer = isPlayer
    source.snapshot = snapshot
    source.orientation = aircraft ? aircraft.root.quaternion : null
    source.exhaust = aircraft ? aircraft.attachments.engineExhaust : null
    source.cowlLeft = aircraft ? aircraft.attachments.engineCowl.left : null
    source.cowlRight = aircraft ? aircraft.attachments.engineCowl.right : null
    source.fuelLeft = aircraft ? aircraft.attachments.fuelTank.left : null
    source.fuelRight = aircraft ? aircraft.attachments.fuelTank.right : null
    source.fuelVent = aircraft ? aircraft.attachments.fuelTank.vent : null
  }
  let practiceRangeView: PracticeRangeView | null = null
  let enemyPlane: AircraftInstance | null = null
  let enemyVisual: AircraftVisualDamage | null = null
  let enemyEnabled = false
  let world: CountrysideWorldInstance
  let plane: AircraftInstance
  let planeVisual: AircraftVisualDamage
  let planePosture: AircraftPilotPosture
  let injuryEffects: InjuryEffects = 'Full'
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
      enemyVisual?.dispose()
      enemyVisual = null
      scene.remove(enemyPlane.root)
      enemyPlane.dispose()
      enemyPlane = null
    }
    if (!enemyEnabled) return
    enemyPlane = createFokkerDrI({
      detailLevel: world.quality === 'low' ? 'low' : 'high',
      markings: FOKKER_LIVERY_RICHTHOFEN_425,
    })
    enemyVisual = createAircraftVisualDamage(enemyPlane)
    scene.add(enemyPlane.root)
  }

  function setEnemyEnabled(enabled: boolean) {
    if (enemyEnabled === enabled && (!!enemyPlane === enabled)) return
    enemyEnabled = enabled
    ensureEnemyPlane()
    dirty = true
  }

  function createWings() {
    const camel = createSopwithCamel({ detailLevel: 'low' })
    const dr1 = createFokkerDrI({ detailLevel: 'low', markings: FOKKER_LIVERY_JASTA11_152 })
    const guns = new GunEffects()
    const camelVisual = createAircraftVisualDamage(camel)
    const dr1Visual = createAircraftVisualDamage(dr1)
    const camelPosture = createAircraftPilotPosture(camel)
    camelPosture.setEffects(injuryEffects)
    scene.add(camel.root, dr1.root, guns.root)
    return { camel, dr1, guns, camelVisual, dr1Visual, camelPosture }
  }
  let wings: ReturnType<typeof createWings> | undefined
  let escortCamel: ReturnType<typeof createSopwithCamel> | undefined

  function enableTeam(active: boolean) {
    if (active && !wings) wings = createWings()
    if (!active && escortCamel) {
      scene.remove(escortCamel.root)
      escortCamel.dispose()
      escortCamel = undefined
    }
    if (!active && wings) {
      const { camel, dr1, guns, camelVisual, dr1Visual, camelPosture } = wings
      scene.remove(camel.root, dr1.root, guns.root)
      camelVisual.dispose()
      dr1Visual.dispose()
      camelPosture.dispose()
      camel.dispose()
      dr1.dispose()
      guns.dispose()
      wings = undefined
    }
    plane.root.visible = true
    dirty = true
  }

  function teamEvents(tick: CombatTick) {
    if (!wings) return
    for (const shot of tick.shots) {
      const guns = shot.shooterId.endsWith('-2') ? wings.guns : gunEffects
      guns.ingest([shot], [])
    }
    for (const impact of tick.impacts) {
      const guns = impact.shooterId.endsWith('-2') ? wings.guns : gunEffects
      guns.ingest([], [{ ...impact, destroyedTarget: tick.losses.some(l => l.aircraftId === impact.targetId) }])
    }
    for (const { applied } of tick.hits) damageEffects.ingestDamageEvent(applied)
    dirty = true
  }

  function companion(model: AircraftInstance, a: AircraftView, team: TeamFlight, dt: number) {
    const root = model.root
    root.visible = aircraftModelVisible(a.damage, a.present)
    root.position.lerpVectors(a.previous.position, a.state.position, team.alpha)
    root.quaternion.slerpQuaternions(a.previous.orientation, a.state.orientation, team.alpha)
    if (!root.visible) return
    if (a.role === 'wingman' && team.signalUntil > team.session.tick) {
      root.rotateZ(0.28 * Math.sin((team.signalUntil - team.session.tick) * Math.PI / 30))
    }
    model.setAnimationState({
      propellerRadPerSec: (38 + a.throttle * 108) * a.damage.propellerFactor,
      aileron: a.state.rollRate / 2.9, elevator: a.state.pitchRate / 1.5,
      rudder: -wing.set(1, 0, 0).applyQuaternion(root.quaternion).y * 0.6,
      airspeedMps: a.state.speed,
    })
    model.update(dt)
    root.updateMatrixWorld(true)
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
      planeVisual.dispose()
      planePosture.dispose()
      world.dispose()
      plane.dispose()
    }
    world = createCountrysideWorld({ quality: preset, sectorPreset, timeOfDay: 'midday', castShadows: false })
    chase.setTerrain((x, z) => surface(x, z, world.spec))
    if (drill) {
      world.setZoneGuidesVisible(true)
      world.groups.zoneGuides.scale.y = 0.08
    }
    world.setEnvironment({ windSpeedMps: 6 })
    plane = createSopwithCamel({ detailLevel: preset === 'low' ? 'low' : 'high' })
    planeVisual = createAircraftVisualDamage(plane)
    planePosture = createAircraftPilotPosture(plane)
    planePosture.setEffects(injuryEffects)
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
    enemyHud?: Pick<EnemyHudSnapshot, 'leadPoint' | 'distanceMeters' | 'incomingHitFlash' | 'incomingHitFrom'> | null,
    team?: TeamFlight,
  ) {
    if (!dirty && game.mode !== 'flying') return
    const { previous, state } = team?.planes.player ?? game
    const alpha = team?.alpha ?? game.alpha
    const playerDmg = team?.planes.player.damage ?? game.damage?.getSnapshot(game.serviceEligible) ?? null
    // D05: keep player and companion models visible during incapacitated (zero
    // pilot health) uncontrolled descent so the limp pilot pose is readable.
    plane.root.visible = aircraftModelVisible(playerDmg)
    const root = plane.root
    root.position.lerpVectors(previous.position, state.position, alpha)
    root.quaternion.slerpQuaternions(previous.orientation, state.orientation, alpha)
    const { x, z } = root.position
    shadow.position.set(x, surface(x, z, world.spec) + 0.08, z)
    shadow.rotation.y = shadowAngles.setFromQuaternion(root.quaternion, 'YXZ').y
    shadow.scale.set(plane.spec.dimensions.wingspan.value * 1.3, plane.spec.dimensions.length.value, 1)
    shadow.material.opacity = 0.58 * (1 - T.MathUtils.smoothstep(game.clearance, 1, 9))
    shadow.visible = root.visible && shadow.material.opacity > 0
    planeVisual.update(playerDmg)
    planePosture.setEffects(injuryEffects)
    planePosture.update(playerDmg, dt)
    const enemyDmg: AircraftDamageSnapshot | null = (!team && encounter && encounter.active)
      ? encounter.getEnemyDamageSnapshot()
      : null

    const bank = -wing.set(1, 0, 0).applyQuaternion(root.quaternion).y
    const pPropFactor = game.outOfFuel ? 0 : playerDmg?.propellerFactor ?? 1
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
    const showEnemy = !team && !!encounter && encounter.active && !!enemyPlane
    if (team && wings && enemyPlane) {
      enemyVisual?.update(team.planes.enemyLead.damage)
      wings.camelVisual.update(team.planes.wingman.damage)
      wings.dr1Visual.update(team.planes.enemyWing.damage)
      wings.camelPosture.setEffects(injuryEffects)
      wings.camelPosture.update(team.planes.wingman.damage, dt)
      companion(enemyPlane, team.planes.enemyLead, team, dt)
      companion(wings.camel, team.planes.wingman, team, dt)
      companion(wings.dr1, team.planes.enemyWing, team, dt)
      const escortLive = team.session.escort
      if (escortLive) {
        if (!escortCamel) {
          escortCamel = createSopwithCamel({ detailLevel: world.quality === 'low' ? 'low' : 'high' })
          escortCamel.root.name = 'escort-camel'
          scene.add(escortCamel.root)
        }
        escortCamel.root.visible = !escortLive.destroyed
        if (!escortLive.destroyed) {
          escortCamel.root.position.lerpVectors(escortLive.previous.position, escortLive.state.position, alpha)
          escortCamel.root.quaternion.slerpQuaternions(escortLive.previous.orientation, escortLive.state.orientation, alpha)
          escortCamel.setAnimationState({
            propellerRadPerSec: 112 * (1 - Number(escortLive.damage.engineFailed)),
            aileron: 0,
            elevator: 0,
            rudder: 0,
          })
          escortCamel.update(dt)
        }
      } else if (escortCamel) {
        escortCamel.root.visible = false
      }
      if (team.target) {
        enemyWorldPos.copy(team.target.role === 'enemyLead' ? enemyPlane.root.position : wings.dr1.root.position)
        if (input.focus) focusTarget = enemyWorldPos
      }
    } else if (showEnemy && enemyPlane) {
      enemyVisual?.update(enemyDmg)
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
      enemyVisual?.update(null)
      enemyPlane.root.visible = false
    }

    world.update(dt)
    const isCockpit = cameraMode === 'cockpit' && !team?.spectating
    if (team?.spectating && wings) {
      const follow = wings.camel.root
      chase.update(follow.position, follow.quaternion, team.observer.state.speed, input.lookX, input.lookY, input.rear, dt, snap, focusTarget)
    } else if (isCockpit) {
      const playerFiring = input.fire && !(team?.observer.overheated ?? gunnery?.overheated) && game.mode === 'flying'
      const engineSputter = team?.observer.sputter ?? game.damage?.getControlModifiers().engineSputter ?? 0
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

    if (team && wings && enemyPlane) {
      const planes = team.planes
      setEffectSource(0, 'player', true, plane.root.visible ? planes.player.damage : null, plane)
      setEffectSource(1, 'wingman', false, wings.camel.root.visible ? planes.wingman.damage : null, wings.camel)
      setEffectSource(2, 'enemyLead', false, enemyPlane.root.visible ? planes.enemyLead.damage : null, enemyPlane)
      setEffectSource(3, 'enemyWing', false, wings.dr1.root.visible ? planes.enemyWing.damage : null, wings.dr1)
      damageEffects.updateAll(dt, chase.camera.quaternion, effectSources)
      const updateGuns = (a: AircraftView, b: AircraftView, left: AircraftInstance, right: AircraftInstance,
        guns: GunEffects) => {
        const l = left.attachments, r = right.attachments
        guns.update(dt, a.projectiles, l.gunMuzzles.left, l.gunMuzzles.right, left.root.quaternion,
          chase.camera.quaternion, b.projectiles, r.gunMuzzles.left, r.gunMuzzles.right, right.root.quaternion)
      }
      updateGuns(planes.player, planes.enemyLead, plane, enemyPlane, gunEffects)
      updateGuns(planes.wingman, planes.enemyWing, wings.camel, wings.dr1, wings.guns)
    } else {
      setEffectSource(0, 'player', true, playerDmg, plane)
      setEffectSource(1, 'enemy', false, showEnemy ? enemyDmg : null, showEnemy ? enemyPlane : null)
      damageEffects.updateAll(dt, chase.camera.quaternion, soloEffectSources)
    }

    if (!team && gunnery) {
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

    if ((showEnemy || team?.target) && game.mode !== 'crashed') {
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

    const halfSector = world.spec.sizeMeters * 0.5
    const cameraRange = Math.max(Math.abs(chase.camera.position.x), Math.abs(chase.camera.position.z))
    const edgeDistance = Math.max(0, halfSector - Math.max(game.range, cameraRange))
    haze.far = Math.min(2600, Math.max(220, edgeDistance))
    haze.near = Math.min(560, haze.far * 0.35)
    sky.position.copy(chase.camera.position)
    if (render) {
      renderer.render(scene, chase.camera)
      dirty = false
    }
    snap = false
  }
  return {
    draw,
    spare: spare?.root,
    enableTeam,
    teamEvents,
    breakup(position: T.Vector3, burning = false) { damageEffects.breakup(position, burning) },
    project(position: T.Vector3) { return projectToScreen(position, enemyProj) },
    quality,
    resize,
    chase,
    get worldSpec() { return world.spec },
    get haze() { return { near: haze.near, far: haze.far } },
    get cameraMode(): CameraMode { return cameraMode },
    setCameraMode,
    get practiceRangeVisible(): boolean { return practiceRangeView?.root.visible ?? false },
    get pilotVisible(): boolean { return plane ? plane.components.pilot.visible : true },
    get planeVisible(): boolean { return plane ? plane.root.visible : true },
    get wingmanVisible(): boolean | null { return wings ? wings.camel.root.visible : null },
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
    visualDamageStats() {
      const snapshot = (controller: AircraftVisualDamage | null | undefined) =>
        controller ? { ...controller.getStats(), state: controller.getState() } : null
      return {
        player: { ...planeVisual.getStats(), state: planeVisual.getState() },
        enemy: snapshot(enemyVisual),
        wingman: snapshot(wings?.camelVisual),
        enemyWing: snapshot(wings?.dr1Visual),
        resources: getVisualDamageResourceStats(),
      }
    },
    setInjuryEffects(mode: InjuryEffects) {
      injuryEffects = mode
      planePosture?.setEffects(mode)
      wings?.camelPosture.setEffects(mode)
      dirty = true
    },
    pilotPostureStats() {
      return {
        player: planePosture.getState(),
        wingman: wings ? wings.camelPosture.getState() : null,
      }
    },
    renderInfo() {
      return {
        calls: renderer.info.render.calls,
        ...renderer.info.memory,
        triangles: renderer.info.render.triangles,
      }
    },
    markDirty() { dirty = true },
    snapCamera() { snap = dirty = true },
    reset() {
      wings?.guns.reset()
      wings?.camelVisual.clear()
      wings?.dr1Visual.clear()
      wings?.camelPosture.reset()
      gunEffects.reset()
      damageEffects.reset()
      planeVisual.clear()
      enemyVisual?.clear()
      planePosture.reset()
      snap = dirty = true
    },
    dispose() {
      enableTeam(false)
      gunEffects.dispose()
      damageEffects.dispose()
      practiceRangeView?.dispose()
      spare?.dispose()
      enemyVisual?.dispose()
      enemyVisual = null
      enemyPlane?.dispose()
      world.dispose()
      planeVisual.dispose()
      planePosture.dispose()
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
