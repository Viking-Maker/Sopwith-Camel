import * as T from 'three'
import type { WorldQualityPreset } from '../world/index.ts'
import type { AircraftDamageSnapshot, DamageAppliedEvent, SmokeLevel } from './damage.ts'

const MAX_SMOKE = 160
const MAX_FLAMES = 48
const MAX_PARTS = 36
const DETERMINISTIC_SEED = 0x3f81a249

type SmokeKind = 'smoke' | 'vapour'

interface SmokeSlot {
  active: boolean
  owner: string
  kind: SmokeKind
  age: number
  lifetime: number
  px: number
  py: number
  pz: number
  vx: number
  vy: number
  vz: number
  sizeStart: number
  sizeEnd: number
  roll: number
  rollSpeed: number
  color: T.Color
}

interface FlameSlot {
  active: boolean
  owner: string
  age: number
  lifetime: number
  px: number
  py: number
  pz: number
  vx: number
  vy: number
  vz: number
  sizeStart: number
  sizeEnd: number
  color: T.Color
}

interface PartSlot {
  active: boolean
  owner: string
  age: number
  lifetime: number
  px: number
  py: number
  pz: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  vrx: number
  vry: number
  vrz: number
  scaleX: number
  scaleY: number
  color: T.Color
}

export interface DamageEffectsStats {
  readonly activeSmoke: number
  readonly activeVapour: number
  readonly activeFlames: number
  readonly activeParts: number
  readonly drawCalls: number
  readonly maxSmoke: number
  readonly maxFlames: number
  readonly maxParts: number
  readonly activeSources: number
}

/** Mutable per-frame source record reused by the render view to avoid frame allocations. */
export interface DamageEffectSource {
  id: string
  isPlayer: boolean
  snapshot: AircraftDamageSnapshot | null
  orientation: T.Quaternion | null
  exhaust: T.Object3D | null
  cowlLeft?: T.Object3D | null
  cowlRight?: T.Object3D | null
  fuelLeft?: T.Object3D | null
  fuelRight?: T.Object3D | null
  fuelVent?: T.Object3D | null
}

export interface DamageEffectProfile {
  readonly active: boolean
  readonly burning: boolean
  readonly structuralBreakup: boolean
  readonly engineOut: boolean
  readonly vapour: boolean
  readonly smoke: SmokeLevel
  readonly fireIntensity: number
}

const NO_EFFECT_PROFILE: DamageEffectProfile = Object.freeze({
  active: false,
  burning: false,
  structuralBreakup: false,
  engineOut: false,
  vapour: false,
  smoke: 'none',
  fireIntensity: 0,
})

/**
 * Derive visual damage cues from the authoritative damage snapshot only.
 * A damaged engine alone never implies fire; structural-failure losses remain
 * distinct from burning losses. Fuel vapour is separate from exhaust smoke.
 */
export function deriveDamageEffectProfile(
  snapshot: AircraftDamageSnapshot | null | undefined,
): DamageEffectProfile {
  if (!snapshot) return NO_EFFECT_PROFILE
  const burning = snapshot.onFire && (!snapshot.destroyed || snapshot.outcome === 'burning')
  const structuralBreakup = snapshot.destroyed && snapshot.outcome === 'structural-failure'
  const engineOut = snapshot.engineFailed
  const vapour = snapshot.leakingFuel && !burning
  const condition = snapshot.condition
  const lightEngineOrStructure = condition.engine < 0.72 || condition.structure < 0.68
  const heavyEngineOrStructure = condition.engine < 0.38 || condition.structure < 0.35
  let smoke: SmokeLevel = snapshot.smokeLevel
  // The snapshot reports 'light' for a fuel leak. Render that as white vapour instead of
  // grey exhaust smoke when the engine and structure are otherwise healthy.
  if (smoke === 'light' && snapshot.leakingFuel && !lightEngineOrStructure) smoke = 'none'
  if (burning || structuralBreakup || engineOut || heavyEngineOrStructure) smoke = 'heavy'
  else if (lightEngineOrStructure) smoke = 'light'
  const fireIntensity = snapshot.onFire
    ? Math.max(0.35, Math.min(1, Number.isFinite(snapshot.fireIntensity) ? snapshot.fireIntensity : 0.75))
    : 0
  return {
    active: burning || structuralBreakup || smoke !== 'none' || vapour,
    burning,
    structuralBreakup,
    engineOut,
    vapour,
    smoke,
    fireIntensity,
  }
}

interface EmitterRuntime {
  id: string
  aircraftId: string | null
  seenFrame: number
  isPlayer: boolean
  active: boolean
  burning: boolean
  structuralBreakup: boolean
  engineOut: boolean
  vapour: boolean
  smoke: SmokeLevel
  fireIntensity: number
  hadEffects: boolean
  smokeAccum: number
  vapourAccum: number
  flameAccum: number
  fireSide: 1 | -1
  vapourSide: 1 | -1
  smokeSide: 1 | -1
  vapourCycle: number
}

function assignRuntimeProfile(runtime: EmitterRuntime, snapshot: AircraftDamageSnapshot): void {
  const burning = snapshot.onFire && (!snapshot.destroyed || snapshot.outcome === 'burning')
  const structuralBreakup = snapshot.destroyed && snapshot.outcome === 'structural-failure'
  const engineOut = snapshot.engineFailed
  const vapour = snapshot.leakingFuel && !burning
  const condition = snapshot.condition
  const lightEngineOrStructure = condition.engine < 0.72 || condition.structure < 0.68
  const heavyEngineOrStructure = condition.engine < 0.38 || condition.structure < 0.35
  let smoke: SmokeLevel = snapshot.smokeLevel
  // The snapshot reports 'light' for a fuel leak. Render that as white vapour instead of
  // grey exhaust smoke when the engine and structure are otherwise healthy.
  if (smoke === 'light' && snapshot.leakingFuel && !lightEngineOrStructure) smoke = 'none'
  if (burning || structuralBreakup || engineOut || heavyEngineOrStructure) smoke = 'heavy'
  else if (lightEngineOrStructure) smoke = 'light'
  runtime.burning = burning
  runtime.structuralBreakup = structuralBreakup
  runtime.engineOut = engineOut
  runtime.vapour = vapour
  runtime.smoke = smoke
  runtime.active = burning || structuralBreakup || smoke !== 'none' || vapour
  runtime.fireIntensity = snapshot.onFire
    ? Math.max(0.35, Math.min(1, Number.isFinite(snapshot.fireIntensity) ? snapshot.fireIntensity : 0.75))
    : 0
}

function createSoftCloudTexture(): T.Texture {
  if (typeof document !== 'undefined') {
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, size, size)
      const blobs = [
        [32, 32, 26, 0.78],
        [23, 29, 18, 0.50],
        [41, 35, 17, 0.45],
        [31, 22, 16, 0.40],
      ] as const
      for (const [cx, cy, r, alpha] of blobs) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
        g.addColorStop(0, `rgba(255,255,255,${alpha})`)
        g.addColorStop(0.55, `rgba(255,255,255,${(alpha * 0.42).toFixed(3)})`)
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, size, size)
      }
      const tex = new T.CanvasTexture(canvas)
      tex.colorSpace = T.SRGBColorSpace
      tex.needsUpdate = true
      return tex
    }
  }
  const data = new Uint8Array([255, 255, 255, 220, 255, 255, 255, 160, 255, 255, 255, 160, 255, 255, 255, 220])
  const tex = new T.DataTexture(data, 2, 2, T.RGBAFormat)
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Pooled, strictly bounded aircraft damage visual effects renderer (3 constant instanced draw calls):
 * 1. Light/heavy engine & fire smoke trails plus pale fuel vapour
 * 2. Short cowl-side fuel fire flames (quiet, bounded player licks)
 * 3. Detached canvas/wood/fabric parts on structural failure or component hits
 * One instance serves all four 2v2 aircraft; particle counts are globally bounded.
 */
export class DamageEffects {
  readonly root = new T.Group()

  private readonly smokeMesh: T.InstancedMesh
  private readonly flameMesh: T.InstancedMesh
  private readonly partMesh: T.InstancedMesh
  private readonly puffTexture: T.Texture

  private readonly smokePool: SmokeSlot[] = []
  private readonly flamePool: FlameSlot[] = []
  private readonly partPool: PartSlot[] = []
  private readonly emitters = new Map<string, EmitterRuntime>()

  private smokeCursor = 0
  private flameCursor = 0
  private partCursor = 0
  private frameCounter = 0
  private qualityScale = 1
  private rngState = DETERMINISTIC_SEED

  // Reusable scratch math objects
  private readonly mat = new T.Matrix4()
  private readonly pos = new T.Vector3()
  private readonly quat = new T.Quaternion()
  private readonly rollQuat = new T.Quaternion()
  private readonly euler = new T.Euler()
  private readonly scaleVec = new T.Vector3()
  private readonly zAxis = new T.Vector3(0, 0, 1)
  private readonly zeroMat = new T.Matrix4().makeScale(0, 0, 0)
  private readonly exhaustWorld = new T.Vector3()
  private readonly exhaustBack = new T.Vector3()
  private readonly sideVec = new T.Vector3()
  private readonly upVec = new T.Vector3()
  private readonly anchorWorld = new T.Vector3()

  private readonly legacyPlayer: DamageEffectSource = {
    id: 'player', isPlayer: true, snapshot: null, orientation: null, exhaust: null,
    cowlLeft: null, cowlRight: null, fuelLeft: null, fuelRight: null, fuelVent: null,
  }
  private readonly legacyEnemy: DamageEffectSource = {
    id: 'enemy', isPlayer: false, snapshot: null, orientation: null, exhaust: null,
    cowlLeft: null, cowlRight: null, fuelLeft: null, fuelRight: null, fuelVent: null,
  }
  private readonly legacySources: DamageEffectSource[] = [this.legacyPlayer, this.legacyEnemy]

  // Restrained painterly WWI damage palette
  private readonly colorLightSmoke = new T.Color('#d9d4c8')
  private readonly colorHeavySmoke = new T.Color('#3c3a37')
  private readonly colorOilSmoke = new T.Color('#5a534a')
  private readonly colorFuelLeak = new T.Color('#e6eef2')
  private readonly colorFlameHot = new T.Color('#ffd358')
  private readonly colorFlameCore = new T.Color('#ff6e1f')
  private readonly colorFlameDark = new T.Color('#d6381c')
  private readonly colorCamelCanvas = new T.Color('#54533e')
  private readonly colorFokkerRed = new T.Color('#8d2620')
  private readonly colorWood = new T.Color('#7a5330')
  private readonly colorChar = new T.Color('#2c2a28')

  private activeSmoke = 0
  private activeVapour = 0
  private activeFlames = 0
  private activeParts = 0

  constructor() {
    this.root.name = 'aircraft_damage_effects'
    this.puffTexture = createSoftCloudTexture()

    const smokeGeo = new T.PlaneGeometry(1, 1)
    const smokeMat = new T.MeshBasicMaterial({
      color: '#ffffff',
      map: this.puffTexture,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    })
    this.smokeMesh = new T.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE)
    this.smokeMesh.frustumCulled = false
    this.smokeMesh.name = 'damage_smoke_trails'
    this.root.add(this.smokeMesh)

    const flameGeo = new T.PlaneGeometry(1, 1)
    const flameMat = new T.MeshBasicMaterial({
      color: '#ffffff',
      map: this.puffTexture,
      transparent: true,
      opacity: 0.90,
      toneMapped: false,
      depthWrite: false,
    })
    this.flameMesh = new T.InstancedMesh(flameGeo, flameMat, MAX_FLAMES)
    this.flameMesh.frustumCulled = false
    this.flameMesh.name = 'damage_fire_flames'
    this.root.add(this.flameMesh)

    const partGeo = new T.BoxGeometry(0.45, 0.06, 0.35)
    const partMat = new T.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.06,
    })
    this.partMesh = new T.InstancedMesh(partGeo, partMat, MAX_PARTS)
    this.partMesh.frustumCulled = false
    this.partMesh.name = 'damage_detached_parts'
    this.root.add(this.partMesh)

    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePool.push({
        active: false, owner: '', kind: 'smoke', age: 0, lifetime: 1.5,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        sizeStart: 0.6, sizeEnd: 3.2, roll: 0, rollSpeed: 0,
        color: new T.Color('#d9d4c8'),
      })
      this.smokeMesh.setMatrixAt(i, this.zeroMat)
      this.smokeMesh.setColorAt(i, this.colorLightSmoke)
    }
    for (let i = 0; i < MAX_FLAMES; i++) {
      this.flamePool.push({
        active: false, owner: '', age: 0, lifetime: 0.28,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        sizeStart: 0.7, sizeEnd: 1.5, color: new T.Color('#ff8422'),
      })
      this.flameMesh.setMatrixAt(i, this.zeroMat)
      this.flameMesh.setColorAt(i, this.colorFlameCore)
    }
    for (let i = 0; i < MAX_PARTS; i++) {
      this.partPool.push({
        active: false, owner: '', age: 0, lifetime: 1.8,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
        scaleX: 1, scaleY: 1, color: new T.Color('#7a5330'),
      })
      this.partMesh.setMatrixAt(i, this.zeroMat)
      this.partMesh.setColorAt(i, this.colorWood)
    }
  }

  setQuality(preset: WorldQualityPreset): void {
    this.qualityScale = preset === 'low' ? 0.5 : preset === 'medium' ? 0.8 : 1
  }

  private rand(): number {
    this.rngState = (Math.imul(1664525, this.rngState) + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  private emitSmoke(
    owner: string,
    kind: SmokeKind,
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, sizeStart: number, sizeEnd: number,
    color: T.Color,
  ): void {
    const slot = this.smokePool[this.smokeCursor]!
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE
    slot.active = true
    slot.owner = owner
    slot.kind = kind
    slot.age = 0
    slot.lifetime = lifetime
    slot.px = px
    slot.py = py
    slot.pz = pz
    slot.vx = vx
    slot.vy = vy
    slot.vz = vz
    slot.sizeStart = sizeStart
    slot.sizeEnd = sizeEnd
    slot.roll = this.rand() * Math.PI * 2
    slot.rollSpeed = (this.rand() - 0.5) * 1.1
    slot.color.copy(color)
  }

  private emitFlame(
    owner: string,
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, sizeStart: number, sizeEnd: number,
    color: T.Color,
  ): void {
    const slot = this.flamePool[this.flameCursor]!
    this.flameCursor = (this.flameCursor + 1) % MAX_FLAMES
    slot.active = true
    slot.owner = owner
    slot.age = 0
    slot.lifetime = lifetime
    slot.px = px
    slot.py = py
    slot.pz = pz
    slot.vx = vx
    slot.vy = vy
    slot.vz = vz
    slot.sizeStart = sizeStart
    slot.sizeEnd = sizeEnd
    slot.color.copy(color)
  }

  private emitPart(
    owner: string,
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    scaleX: number, scaleY: number, lifetime: number,
    color: T.Color,
  ): void {
    const slot = this.partPool[this.partCursor]!
    this.partCursor = (this.partCursor + 1) % MAX_PARTS
    slot.active = true
    slot.owner = owner
    slot.age = 0
    slot.lifetime = lifetime
    slot.px = px
    slot.py = py
    slot.pz = pz
    slot.vx = vx
    slot.vy = vy
    slot.vz = vz
    slot.rx = this.rand() * Math.PI * 2
    slot.ry = this.rand() * Math.PI * 2
    slot.rz = this.rand() * Math.PI * 2
    slot.vrx = (this.rand() - 0.5) * 9
    slot.vry = (this.rand() - 0.5) * 9
    slot.vrz = (this.rand() - 0.5) * 9
    slot.scaleX = scaleX
    slot.scaleY = scaleY
    slot.color.copy(color)
  }

  /** Spawn crisp one-shot canvas/wood debris; burning losses also carry a small fire burst. */
  breakup({ x, y, z }: T.Vector3, burning = false): void {
    const owner = 'event'
    for (let i = 0; i < 9; i++) {
      const vx = this.rand() * 10 - 5, vz = this.rand() * 10 - 5
      this.emitSmoke(owner, 'smoke', x, y, z, vx, this.rand() * 4, vz, 2.4, 1.2, 6, this.colorHeavySmoke)
      this.emitPart(owner, x, y, z, vx * 2, this.rand() * 6, vz * 2, 2.2, 1, 2.5, this.colorWood)
    }
    if (burning) {
      for (let i = 0; i < 5; i++) {
        this.emitFlame(
          owner,
          x + (this.rand() - 0.5) * 1.1,
          y + (this.rand() - 0.5) * 0.5,
          z + (this.rand() - 0.5) * 1.1,
          (this.rand() - 0.5) * 1.2,
          0.4 + this.rand() * 1.4,
          (this.rand() - 0.5) * 1.2,
          0.2 + this.rand() * 0.1,
          0.28, 0.6,
          i % 2 === 0 ? this.colorFlameHot : this.colorFlameCore,
        )
      }
    }
  }

  ingestDamageEvent(event: DamageAppliedEvent): void {
    const isEnemy = event.aircraftId.startsWith('dr1-')
    const baseColor = isEnemy ? this.colorFokkerRed : this.colorCamelCanvas
    // Small wood/fabric splinters (skip oversized parts on player camera)
    const count = event.newlyDestroyed && isEnemy ? 6 : (isEnemy ? 2 : 1)
    for (let i = 0; i < count; i++) {
      const ang = this.rand() * Math.PI * 2
      const spd = 2.5 + this.rand() * (event.newlyDestroyed ? 11 : 5.5)
      this.emitPart(
        'event',
        event.worldHit.x, event.worldHit.y, event.worldHit.z,
        Math.cos(ang) * spd, 1.5 + this.rand() * 5, Math.sin(ang) * spd,
        event.newlyDestroyed ? 1.8 : 0.45,
        event.newlyDestroyed ? 1.2 : 0.35,
        event.newlyDestroyed ? 2.4 : 0.9,
        i % 3 === 0 ? this.colorWood : (event.newlyDestroyed ? this.colorChar : baseColor),
      )
    }

    if (event.newlyDestroyed && event.outcome === 'structural-failure') {
      for (let i = 0; i < 6; i++) {
        this.emitSmoke(
          'event', 'smoke',
          event.worldHit.x + (this.rand() - 0.5) * 1.2,
          event.worldHit.y + (this.rand() - 0.5) * 0.8,
          event.worldHit.z + (this.rand() - 0.5) * 1.2,
          (this.rand() - 0.5) * 3, 0.8 + this.rand() * 2.5, (this.rand() - 0.5) * 3,
          2.2, 0.8, 4.2, this.colorHeavySmoke,
        )
      }
    } else if (event.newlyDestroyed && event.outcome === 'burning') {
      for (let i = 0; i < 4; i++) {
        this.emitSmoke(
          'event', 'smoke',
          event.worldHit.x + (this.rand() - 0.5) * 0.8,
          event.worldHit.y + (this.rand() - 0.5) * 0.5,
          event.worldHit.z + (this.rand() - 0.5) * 0.8,
          (this.rand() - 0.5) * 2, 1 + this.rand() * 2, (this.rand() - 0.5) * 2,
          2.2, 0.8, 4.4, this.colorHeavySmoke,
        )
      }
    }

    // Enemy fire gets a small hit burst. Player fire stays on the cowl-side emitters below,
    // keeping the chase and cockpit sightlines clear.
    if (event.startedFire && isEnemy && event.outcome !== 'structural-failure') {
      for (let i = 0; i < 4; i++) {
        this.emitFlame(
          'event',
          event.worldHit.x + (this.rand() - 0.5) * 0.5,
          event.worldHit.y + (this.rand() - 0.5) * 0.35,
          event.worldHit.z + (this.rand() - 0.5) * 0.5,
          (this.rand() - 0.5) * 1.4,
          0.8 + this.rand() * 1.4,
          (this.rand() - 0.5) * 1.4,
          0.24 + this.rand() * 0.12,
          0.5, 1.1,
          i % 2 === 0 ? this.colorFlameHot : this.colorFlameCore,
        )
      }
    }
  }

  private emitSmokeTrail(runtime: EmitterRuntime, source: DamageEffectSource, dt: number): void {
    if (runtime.smoke === 'none') return
    const baseInterval = runtime.burning ? 0.045
      : runtime.structuralBreakup ? 0.06
        : runtime.smoke === 'heavy' ? 0.065 : 0.11
    const interval = baseInterval * (runtime.isPlayer ? 1.05 : 1) / this.qualityScale
    runtime.smokeAccum += dt
    let emitted = 0
    while (runtime.smokeAccum >= interval && emitted < 3) {
      runtime.smokeAccum -= interval
      emitted += 1
      const color = runtime.burning || runtime.structuralBreakup
        ? this.colorHeavySmoke
        : runtime.smoke === 'heavy'
          ? this.colorOilSmoke
          : this.colorLightSmoke
      const scale = runtime.isPlayer ? 0.88 : 1
      const heavy = runtime.burning || runtime.structuralBreakup || runtime.smoke === 'heavy'
      runtime.smokeSide = runtime.smokeSide === 1 ? -1 : 1
      const side = runtime.smokeSide
      const anchor = side < 0 ? source.cowlLeft ?? null : source.cowlRight ?? null
      if (anchor) {
        anchor.getWorldPosition(this.anchorWorld)
      } else {
        this.anchorWorld.copy(this.exhaustWorld)
          .addScaledVector(this.upVec, 0.41)
          .addScaledVector(this.sideVec, side * 0.42)
      }
      const aftSpeed = heavy ? 2.2 + this.rand() * 0.9 : 2.0 + this.rand() * 0.9
      this.emitSmoke(
        runtime.id, 'smoke',
        this.anchorWorld.x + this.sideVec.x * side * 0.08 + (this.rand() - 0.5) * 0.16,
        this.anchorWorld.y + (this.rand() - 0.5) * 0.12,
        this.anchorWorld.z + this.sideVec.z * side * 0.08 + (this.rand() - 0.5) * 0.16,
        this.exhaustBack.x * aftSpeed + this.sideVec.x * side * 0.2 + (this.rand() - 0.5) * 0.8,
        heavy ? 2.2 + this.rand() * 1.4 : 0.9 + this.rand() * 0.8,
        this.exhaustBack.z * aftSpeed + this.sideVec.z * side * 0.2 + (this.rand() - 0.5) * 0.8,
        heavy ? 2.0 + this.rand() * 0.25 : 1.7 + this.rand() * 0.1,
        (heavy ? 0.66 : 0.44) * scale,
        (heavy ? 3.7 : 2.5) * scale,
        color,
      )
    }
    if (runtime.smokeAccum > interval) runtime.smokeAccum = interval
  }

  private emitFuelVapour(runtime: EmitterRuntime, source: DamageEffectSource, dt: number): void {
    if (!runtime.vapour) return
    const interval = 0.095 * (runtime.isPlayer ? 1.08 : 1) / this.qualityScale
    runtime.vapourAccum += dt
    let emitted = 0
    while (runtime.vapourAccum >= interval && emitted < 2) {
      runtime.vapourAccum -= interval
      emitted += 1
      runtime.vapourSide = runtime.vapourSide === 1 ? -1 : 1
      const side = runtime.vapourSide
      const cycle = runtime.vapourCycle % 3
      runtime.vapourCycle = (runtime.vapourCycle + 1) % 3
      const anchor = cycle === 0 ? source.fuelLeft ?? null
        : cycle === 1 ? source.fuelRight ?? null
          : source.fuelVent ?? null
      if (anchor) {
        anchor.getWorldPosition(this.anchorWorld)
      } else {
        this.anchorWorld.copy(this.exhaustWorld)
          .addScaledVector(this.upVec, 0.35)
          .addScaledVector(this.sideVec, side * 0.38)
      }
      const scale = runtime.isPlayer ? 0.9 : 1
      this.emitSmoke(
        runtime.id, 'vapour',
        this.anchorWorld.x + (this.rand() - 0.5) * 0.08,
        this.anchorWorld.y + (this.rand() - 0.5) * 0.08,
        this.anchorWorld.z + (this.rand() - 0.5) * 0.08,
        this.exhaustBack.x * 1.15 + this.sideVec.x * side * 0.16 + (this.rand() - 0.5) * 0.35,
        1.3 + this.rand() * 1.05,
        this.exhaustBack.z * 1.15 + this.sideVec.z * side * 0.16 + (this.rand() - 0.5) * 0.35,
        0.95 + this.rand() * 0.35,
        (0.26 + this.rand() * 0.11) * scale,
        (1.3 + this.rand() * 0.4) * scale,
        this.colorFuelLeak,
      )
    }
    if (runtime.vapourAccum > interval) runtime.vapourAccum = interval
  }

  private emitCowlFlames(runtime: EmitterRuntime, source: DamageEffectSource, dt: number): void {
    if (!runtime.burning) return
    const intensity = Math.max(0.35, Math.min(1, runtime.fireIntensity))
    const baseInterval = (runtime.isPlayer ? 0.058 : 0.055) / intensity
    const interval = baseInterval / this.qualityScale
    runtime.flameAccum += dt
    let emitted = 0
    while (runtime.flameAccum >= interval && emitted < 3) {
      runtime.flameAccum -= interval
      emitted += 1
      runtime.fireSide = runtime.fireSide === 1 ? -1 : 1
      const side = runtime.fireSide
      const anchor = side < 0 ? source.cowlLeft ?? null : source.cowlRight ?? null
      if (anchor) {
        anchor.getWorldPosition(this.anchorWorld)
      } else {
        this.anchorWorld.copy(this.exhaustWorld)
          .addScaledVector(this.upVec, 0.41)
          .addScaledVector(this.sideVec, side * 0.42)
      }
      const sizeFactor = 0.78 + intensity * 0.22
      const flameScale = runtime.isPlayer ? 1 : 1.45
      const lifetime = runtime.isPlayer ? 0.16 + this.rand() * 0.06 : 0.24 + this.rand() * 0.1
      const sizeStart = (runtime.isPlayer ? 0.32 + this.rand() * 0.12 : 0.28 + this.rand() * 0.1) * sizeFactor
      const sizeEnd = (runtime.isPlayer ? 0.68 + this.rand() * 0.24 : 0.72 + this.rand() * 0.32) * sizeFactor * flameScale
      const speed = runtime.isPlayer ? 0.55 + this.rand() * 0.45 : 1.55 + this.rand() * 0.9
      const upward = runtime.isPlayer ? 0.16 + this.rand() * 0.22 : 0.45 + this.rand() * 0.5
      const roll = this.rand()
      const color = roll < 0.35 ? this.colorFlameHot
        : roll < 0.72 ? this.colorFlameCore : this.colorFlameDark
      this.emitFlame(
        runtime.id,
        this.anchorWorld.x + (this.rand() - 0.5) * 0.06,
        this.anchorWorld.y + (this.rand() - 0.5) * 0.05,
        this.anchorWorld.z + (this.rand() - 0.5) * 0.06,
        this.exhaustBack.x * speed + this.sideVec.x * side * 0.18 + (this.rand() - 0.5) * 0.12,
        upward,
        this.exhaustBack.z * speed + this.sideVec.z * side * 0.18 + (this.rand() - 0.5) * 0.12,
        lifetime,
        sizeStart,
        sizeEnd,
        color,
      )
    }
    if (runtime.flameAccum > interval) runtime.flameAccum = interval
  }

  private emitContinuous(runtime: EmitterRuntime, source: DamageEffectSource, dt: number): void {
    const orientation = source.orientation
    const exhaust = source.exhaust
    if (!orientation || !exhaust) return
    exhaust.getWorldPosition(this.exhaustWorld)
    this.exhaustBack.set(0, 0, 1).applyQuaternion(orientation)
    this.sideVec.set(1, 0, 0).applyQuaternion(orientation)
    this.upVec.set(0, 1, 0).applyQuaternion(orientation)
    this.emitSmokeTrail(runtime, source, dt)
    this.emitFuelVapour(runtime, source, dt)
    this.emitCowlFlames(runtime, source, dt)
  }

  /**
   * Unified multi-aircraft update used by the flight view (2v2 has four sources).
   * No heap allocation occurs here while sources and their snapshots are unchanged.
   */
  updateAll(dt: number, cameraQuat: T.Quaternion, sources: readonly DamageEffectSource[]): void {
    this.frameCounter += 1
    const frame = this.frameCounter
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i]!
      if (!source.id) continue
      let runtime = this.emitters.get(source.id)
      if (!runtime) {
        runtime = {
          id: source.id,
          aircraftId: null,
          seenFrame: frame,
          isPlayer: source.isPlayer,
          active: false,
          burning: false,
          structuralBreakup: false,
          engineOut: false,
          vapour: false,
          smoke: 'none',
          fireIntensity: 0,
          hadEffects: false,
          smokeAccum: 0,
          vapourAccum: 0,
          flameAccum: 0,
          fireSide: -1,
          vapourSide: -1,
          smokeSide: -1,
          vapourCycle: 0,
        }
        this.emitters.set(source.id, runtime)
      }
      runtime.seenFrame = frame
      runtime.isPlayer = source.isPlayer
      const snapshot = source.snapshot
      if (!snapshot || !source.orientation || !source.exhaust) {
        if (runtime.hadEffects) this.clearSourceParticles(runtime.id, 'all')
        runtime.hadEffects = false
        runtime.active = false
        runtime.burning = false
        runtime.smoke = 'none'
        runtime.vapour = false
        runtime.smokeAccum = 0
        runtime.vapourAccum = 0
        runtime.flameAccum = 0
        continue
      }

      const aircraftId = snapshot.aircraftId
      if (runtime.aircraftId !== null && runtime.aircraftId !== aircraftId) {
        this.clearSourceParticles(runtime.id, 'all')
        runtime.smokeAccum = 0
        runtime.vapourAccum = 0
        runtime.flameAccum = 0
        runtime.hadEffects = false
      }
      runtime.aircraftId = aircraftId

      const wasBurning = runtime.burning
      const wasVapour = runtime.vapour
      assignRuntimeProfile(runtime, snapshot)
      if (!runtime.active) {
        if (runtime.hadEffects) this.clearSourceParticles(runtime.id, 'all')
        runtime.hadEffects = false
        runtime.structuralBreakup = false
        runtime.engineOut = false
        runtime.smokeAccum = 0
        runtime.vapourAccum = 0
        runtime.flameAccum = 0
        continue
      }

      if (wasBurning && !runtime.burning) {
        // Extinguishing clears stale flames and dark fire smoke immediately.
        this.clearSourceParticles(runtime.id, 'flames')
        this.clearSourceParticles(runtime.id, 'smoke')
        this.clearSourceParticles(runtime.id, 'vapour')
        runtime.smokeAccum = 0
        runtime.vapourAccum = 0
        runtime.flameAccum = 0
      } else if (wasVapour && !runtime.vapour) {
        this.clearSourceParticles(runtime.id, 'vapour')
        runtime.vapourAccum = 0
      }

      this.emitContinuous(runtime, source, dt)
      runtime.hadEffects = true
    }

    // Drop emitters that were not supplied this frame and clear their world trails.
    for (const [id, runtime] of this.emitters) {
      if (runtime.seenFrame === frame) continue
      if (runtime.hadEffects) this.clearSourceParticles(id, 'all')
      this.emitters.delete(id)
    }

    this.updatePools(dt, cameraQuat)
  }

  /** Backwards-compatible two-aircraft update (used by unit tests and legacy callers). */
  update(
    dt: number,
    cameraQuat: T.Quaternion,
    playerSnap?: AircraftDamageSnapshot | null,
    playerExhaust?: T.Object3D | null,
    playerQuat?: T.Quaternion | null,
    enemySnap?: AircraftDamageSnapshot | null,
    enemyExhaust?: T.Object3D | null,
    enemyQuat?: T.Quaternion | null,
  ): void {
    this.legacyPlayer.snapshot = playerSnap ?? null
    this.legacyPlayer.exhaust = playerExhaust ?? null
    this.legacyPlayer.orientation = playerQuat ?? null
    this.legacyEnemy.snapshot = enemySnap ?? null
    this.legacyEnemy.exhaust = enemyExhaust ?? null
    this.legacyEnemy.orientation = enemyQuat ?? null
    this.updateAll(dt, cameraQuat, this.legacySources)
  }

  private updatePools(dt: number, cameraQuat: T.Quaternion): void {
    // 1. Smoke and fuel vapour billboards
    let sCount = 0
    let vCount = 0
    for (let i = 0; i < MAX_SMOKE; i++) {
      const s = this.smokePool[i]!
      if (!s.active) {
        this.smokeMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      s.age += dt
      if (s.age >= s.lifetime) {
        s.active = false
        this.smokeMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      const damp = Math.exp(-0.65 * dt)
      s.vx *= damp
      s.vz *= damp
      s.px += s.vx * dt
      s.py += s.vy * dt
      s.pz += s.vz * dt
      s.roll += s.rollSpeed * dt
      const t = s.age / s.lifetime
      const fade = t > 0.65 ? Math.max(0.02, (1 - t) / 0.35) : 1
      const size = T.MathUtils.lerp(s.sizeStart, s.sizeEnd, t) * fade
      this.pos.set(s.px, s.py, s.pz)
      this.rollQuat.setFromAxisAngle(this.zAxis, s.roll)
      this.quat.copy(cameraQuat).multiply(this.rollQuat)
      this.scaleVec.set(size, size, size)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.smokeMesh.setMatrixAt(i, this.mat)
      this.smokeMesh.setColorAt(i, s.color)
      sCount += 1
      if (s.kind === 'vapour') vCount += 1
    }
    this.activeSmoke = sCount
    this.activeVapour = vCount
    this.smokeMesh.instanceMatrix.needsUpdate = true
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true

    // 2. Fuel fire flames
    let fCount = 0
    for (let i = 0; i < MAX_FLAMES; i++) {
      const f = this.flamePool[i]!
      if (!f.active) {
        this.flameMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      f.age += dt
      if (f.age >= f.lifetime) {
        f.active = false
        this.flameMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      f.px += f.vx * dt
      f.py += f.vy * dt
      f.pz += f.vz * dt
      const t = f.age / f.lifetime
      const size = T.MathUtils.lerp(f.sizeStart, f.sizeEnd, t) * (1 - t * 0.65)
      this.pos.set(f.px, f.py, f.pz)
      this.quat.copy(cameraQuat)
      this.scaleVec.set(size, size * 1.15, size)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.flameMesh.setMatrixAt(i, this.mat)
      this.flameMesh.setColorAt(i, f.color)
      fCount += 1
    }
    this.activeFlames = fCount
    this.flameMesh.instanceMatrix.needsUpdate = true
    if (this.flameMesh.instanceColor) this.flameMesh.instanceColor.needsUpdate = true

    // 3. Tumbling detached parts
    let pCount = 0
    for (let i = 0; i < MAX_PARTS; i++) {
      const p = this.partPool[i]!
      if (!p.active) {
        this.partMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      p.age += dt
      if (p.age >= p.lifetime) {
        p.active = false
        this.partMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      p.vy -= 9.81 * dt
      p.px += p.vx * dt
      p.py += p.vy * dt
      p.pz += p.vz * dt
      p.rx += p.vrx * dt
      p.ry += p.vry * dt
      p.rz += p.vrz * dt
      const t = p.age / p.lifetime
      const shrink = t > 0.7 ? Math.max(0.05, (1 - t) / 0.3) : 1
      this.pos.set(p.px, p.py, p.pz)
      this.euler.set(p.rx, p.ry, p.rz)
      this.quat.setFromEuler(this.euler)
      this.scaleVec.set(p.scaleX * shrink, shrink, p.scaleY * shrink)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.partMesh.setMatrixAt(i, this.mat)
      this.partMesh.setColorAt(i, p.color)
      pCount += 1
    }
    this.activeParts = pCount
    this.partMesh.instanceMatrix.needsUpdate = true
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true
  }

  private clearSourceParticles(
    owner: string,
    kind: 'all' | 'smoke' | 'vapour' | 'flames',
  ): void {
    if (kind === 'all' || kind === 'smoke' || kind === 'vapour') {
      let touched = false
      for (let i = 0; i < MAX_SMOKE; i++) {
        const s = this.smokePool[i]!
        if (!s.active || s.owner !== owner) continue
        if (kind === 'smoke' && s.kind !== 'smoke') continue
        if (kind === 'vapour' && s.kind !== 'vapour') continue
        s.active = false
        this.smokeMesh.setMatrixAt(i, this.zeroMat)
        touched = true
      }
      if (touched) this.smokeMesh.instanceMatrix.needsUpdate = true
    }
    if (kind === 'all' || kind === 'flames') {
      let touched = false
      for (let i = 0; i < MAX_FLAMES; i++) {
        const f = this.flamePool[i]!
        if (!f.active || f.owner !== owner) continue
        f.active = false
        this.flameMesh.setMatrixAt(i, this.zeroMat)
        touched = true
      }
      if (touched) this.flameMesh.instanceMatrix.needsUpdate = true
    }
    if (kind === 'all') {
      let touched = false
      for (let i = 0; i < MAX_PARTS; i++) {
        const p = this.partPool[i]!
        if (!p.active || p.owner !== owner) continue
        p.active = false
        this.partMesh.setMatrixAt(i, this.zeroMat)
        touched = true
      }
      if (touched) this.partMesh.instanceMatrix.needsUpdate = true
    }
    this.recountActive()
  }

  private recountActive(): void {
    let smoke = 0, vapour = 0, flames = 0, parts = 0
    for (let i = 0; i < MAX_SMOKE; i++) {
      const s = this.smokePool[i]!
      if (!s.active) continue
      if (s.kind === 'vapour') vapour += 1
      else smoke += 1
    }
    for (let i = 0; i < MAX_FLAMES; i++) if (this.flamePool[i]!.active) flames += 1
    for (let i = 0; i < MAX_PARTS; i++) if (this.partPool[i]!.active) parts += 1
    this.activeSmoke = smoke + vapour
    this.activeVapour = vapour
    this.activeFlames = flames
    this.activeParts = parts
  }

  /** Clear a single aircraft's live trails (repair, extinguish, swap or hidden view). */
  clearSource(owner: string): void {
    this.clearSourceParticles(owner, 'all')
    const runtime = this.emitters.get(owner)
    if (runtime) {
      runtime.smokeAccum = 0
      runtime.vapourAccum = 0
      runtime.flameAccum = 0
      runtime.hadEffects = false
      runtime.active = false
    }
  }

  getStats(): DamageEffectsStats {
    let activeSources = 0
    for (const runtime of this.emitters.values()) if (runtime.hadEffects) activeSources += 1
    return {
      activeSmoke: this.activeSmoke,
      activeVapour: this.activeVapour,
      activeFlames: this.activeFlames,
      activeParts: this.activeParts,
      drawCalls: 3,
      maxSmoke: MAX_SMOKE,
      maxFlames: MAX_FLAMES,
      maxParts: MAX_PARTS,
      activeSources,
    }
  }

  reset(): void {
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePool[i]!.active = false
      this.smokeMesh.setMatrixAt(i, this.zeroMat)
    }
    for (let i = 0; i < MAX_FLAMES; i++) {
      this.flamePool[i]!.active = false
      this.flameMesh.setMatrixAt(i, this.zeroMat)
    }
    for (let i = 0; i < MAX_PARTS; i++) {
      this.partPool[i]!.active = false
      this.partMesh.setMatrixAt(i, this.zeroMat)
    }
    this.emitters.clear()
    this.frameCounter = 0
    this.rngState = DETERMINISTIC_SEED
    this.activeSmoke = 0
    this.activeVapour = 0
    this.activeFlames = 0
    this.activeParts = 0
    this.smokeMesh.instanceMatrix.needsUpdate = true
    this.flameMesh.instanceMatrix.needsUpdate = true
    this.partMesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.puffTexture.dispose()
    this.smokeMesh.geometry.dispose()
    ;(this.smokeMesh.material as T.Material).dispose()
    this.flameMesh.geometry.dispose()
    ;(this.flameMesh.material as T.Material).dispose()
    this.partMesh.geometry.dispose()
    ;(this.partMesh.material as T.Material).dispose()
  }
}
