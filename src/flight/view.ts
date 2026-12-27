import { readGear, surface } from './ground'
import * as T from 'three'
import { createSopwithCamel, type AircraftInstance } from '../aircraft'
import { createCountrysideWorld, createWorldTextureSet, getAtmospherePalette,
  WESTERN_FRONT_WORLD_SPEC, type CountrysideWorldInstance, type WorldQualityPreset } from '../world'
import type { Flight } from './simulation'
import { Chase } from './camera'
import type { readControls } from './input'

export function createView(canvas: HTMLCanvasElement) {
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
  let world: CountrysideWorldInstance
  let plane: AircraftInstance
  let dirty = true
  let snap = true
  const shadowAngles = new T.Euler()
  const wing = new T.Vector3()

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
    scene.add(world.root, plane.root)
    resize()
  }
  quality('medium')

  function draw(game: Flight, input: ReturnType<typeof readControls>, dt: number) {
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
    const bank = -wing.set(1, 0, 0).applyQuaternion(root.quaternion).y
    plane.setAnimationState({
      propellerRadPerSec: game.boosting ? 155 : 35 + 100 * game.throttle,
      aileron: state.rollRate / 2.7, elevator: state.pitchRate / 1.45,
      rudder: bank * 0.6, airspeedMps: state.speed,
    })
    plane.update(dt)
    plane.components.wheelLeft.rotation.x = plane.components.wheelRight.rotation.x = game.wheelAngle
    world.update(dt)
    chase.update(root.position, root.quaternion, state.speed, input.lookX, input.lookY, input.rear, dt, snap)
    haze.far = Math.min(1850, Math.max(260, 2000 - game.range))
    haze.near = Math.min(480, haze.far * 0.35)
    sky.position.copy(chase.camera.position)
    renderer.render(scene, chase.camera)
    dirty = snap = false
  }
  return {
    draw, quality, resize, chase, gear: readGear(plane!),
    reset() { snap = dirty = true },
    dispose() {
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
