import * as T from 'three'
import type { WorldQualityPreset } from '../world/index.ts'
import type { AircraftDamageSnapshot, DamageAppliedEvent } from './damage.ts'

const MAX_SMOKE = 160
const MAX_FLAMES = 48
const MAX_PARTS = 36

interface SmokeSlot {
  active: boolean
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
  readonly activeFlames: number
  readonly activeParts: number
  readonly drawCalls: number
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
 * 1. Light/heavy engine & fire smoke trails
 * 2. Fuel fire flames licking behind the aircraft cowling
 * 3. Detached canvas/wood/fabric parts on structural failure or component hits
 * Zero per-frame heap allocations.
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

  private smokeCursor = 0
  private flameCursor = 0
  private partCursor = 0
  private smokeAccumPlayer = 0
  private smokeAccumEnemy = 0
  private flameAccumPlayer = 0
  private flameAccumEnemy = 0
  private qualityScale = 1
  private rngState = 0x3f81a249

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
        active: false, age: 0, lifetime: 1.5,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        sizeStart: 0.6, sizeEnd: 3.2, roll: 0, rollSpeed: 0,
        color: new T.Color('#d9d4c8'),
      })
      this.smokeMesh.setMatrixAt(i, this.zeroMat)
      this.smokeMesh.setColorAt(i, this.colorLightSmoke)
    }
    for (let i = 0; i < MAX_FLAMES; i++) {
      this.flamePool.push({
        active: false, age: 0, lifetime: 0.28,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        sizeStart: 0.7, sizeEnd: 1.5, color: new T.Color('#ff8422'),
      })
      this.flameMesh.setMatrixAt(i, this.zeroMat)
      this.flameMesh.setColorAt(i, this.colorFlameCore)
    }
    for (let i = 0; i < MAX_PARTS; i++) {
      this.partPool.push({
        active: false, age: 0, lifetime: 1.8,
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
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, sizeStart: number, sizeEnd: number,
    color: T.Color,
  ): void {
    const slot = this.smokePool[this.smokeCursor]!
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE
    slot.active = true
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
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, sizeStart: number, sizeEnd: number,
    color: T.Color,
  ): void {
    const slot = this.flamePool[this.flameCursor]!
    this.flameCursor = (this.flameCursor + 1) % MAX_FLAMES
    slot.active = true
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
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    scaleX: number, scaleY: number, lifetime: number,
    color: T.Color,
  ): void {
    const slot = this.partPool[this.partCursor]!
    this.partCursor = (this.partCursor + 1) % MAX_PARTS
    slot.active = true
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

  /** Spawn crisp one-shot canvas/wood debris when a component hit or structural failure occurs. */
  breakup({ x, y, z }: T.Vector3) {
    for (let i = 0; i < 9; i++) {
      const vx = this.rand() * 10 - 5, vz = this.rand() * 10 - 5
      this.emitSmoke(x, y, z, vx, this.rand() * 4, vz, 2.4, 1.2, 6, this.colorHeavySmoke)
      this.emitPart(x, y, z, vx * 2, this.rand() * 6, vz * 2, 2.2, 1, 2.5, this.colorWood)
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
        event.worldHit.x, event.worldHit.y, event.worldHit.z,
        Math.cos(ang) * spd, 1.5 + this.rand() * 5, Math.sin(ang) * spd,
        event.newlyDestroyed ? 1.8 : 0.45,
        event.newlyDestroyed ? 1.2 : 0.35,
        event.newlyDestroyed ? 2.4 : 0.9,
        i % 3 === 0 ? this.colorWood : (event.newlyDestroyed ? this.colorChar : baseColor),
      )
    }

    if (event.startedFire) {
      for (let i = 0; i < 6; i++) {
        this.emitFlame(
          event.worldHit.x + (this.rand() - 0.5) * 0.6,
          event.worldHit.y + (this.rand() - 0.5) * 0.4,
          event.worldHit.z + (this.rand() - 0.5) * 0.6,
          (this.rand() - 0.5) * 2,
          1.2 + this.rand() * 2,
          (this.rand() - 0.5) * 2,
          0.32 + this.rand() * 0.18,
          0.9, 1.8,
          i % 2 === 0 ? this.colorFlameHot : this.colorFlameCore,
        )
      }
    }
  }

  private emitContinuous(
    snap: AircraftDamageSnapshot,
    exhaustObj: T.Object3D,
    planeQuat: T.Quaternion,
    dt: number,
    isPlayer: boolean,
  ): void {
    if (snap.smokeLevel === 'none' && !snap.onFire && !snap.leakingFuel) return
    exhaustObj.getWorldPosition(this.exhaustWorld)
    this.exhaustBack.set(0, 0, 1).applyQuaternion(planeQuat)

    const smokeInterval = (snap.onFire ? 0.045 : snap.smokeLevel === 'heavy' ? 0.065 : 0.11) / this.qualityScale
    if (isPlayer) {
      this.smokeAccumPlayer += dt
      if (this.smokeAccumPlayer >= smokeInterval) {
        this.smokeAccumPlayer = 0
        const color = snap.onFire
          ? this.colorHeavySmoke
          : snap.smokeLevel === 'heavy'
            ? this.colorOilSmoke
            : snap.leakingFuel && snap.smokeLevel === 'none'
              ? this.colorFuelLeak
              : this.colorLightSmoke
        this.emitSmoke(
          this.exhaustWorld.x + (this.rand() - 0.5) * 0.35,
          this.exhaustWorld.y + 0.15 + (this.rand() - 0.5) * 0.2,
          this.exhaustWorld.z + (this.rand() - 0.5) * 0.35,
          this.exhaustBack.x * 2.5 + (this.rand() - 0.5) * 1.1,
          0.6 + this.rand() * 1.2,
          this.exhaustBack.z * 2.5 + (this.rand() - 0.5) * 1.1,
          snap.onFire ? 2.2 : 1.7,
          snap.onFire ? 0.75 : 0.48,
          snap.onFire ? 4.4 : 2.8,
          color,
        )
      }
    } else {
      this.smokeAccumEnemy += dt
      if (this.smokeAccumEnemy >= smokeInterval) {
        this.smokeAccumEnemy = 0
        const color = snap.onFire
          ? this.colorHeavySmoke
          : snap.smokeLevel === 'heavy'
            ? this.colorOilSmoke
            : this.colorLightSmoke
        this.emitSmoke(
          this.exhaustWorld.x + (this.rand() - 0.5) * 0.35,
          this.exhaustWorld.y + 0.15 + (this.rand() - 0.5) * 0.2,
          this.exhaustWorld.z + (this.rand() - 0.5) * 0.35,
          this.exhaustBack.x * 2.5 + (this.rand() - 0.5) * 1.1,
          0.6 + this.rand() * 1.2,
          this.exhaustBack.z * 2.5 + (this.rand() - 0.5) * 1.1,
          snap.onFire ? 2.3 : 1.8,
          snap.onFire ? 0.85 : 0.52,
          snap.onFire ? 4.8 : 3.1,
          color,
        )
      }
    }

    if (snap.onFire) {
      const flameInterval = 0.055 / this.qualityScale
      const accum = isPlayer ? this.flameAccumPlayer + dt : this.flameAccumEnemy + dt
      if (accum >= flameInterval) {
        if (isPlayer) this.flameAccumPlayer = 0
        else this.flameAccumEnemy = 0
        const fColor = this.rand() < 0.35
          ? this.colorFlameHot
          : this.rand() < 0.7
            ? this.colorFlameCore
            : this.colorFlameDark
        this.emitFlame(
          this.exhaustWorld.x + this.exhaustBack.x * (0.2 + this.rand() * 0.9),
          this.exhaustWorld.y + 0.25 + (this.rand() - 0.5) * 0.3,
          this.exhaustWorld.z + this.exhaustBack.z * (0.2 + this.rand() * 0.9),
          this.exhaustBack.x * 3.5 + (this.rand() - 0.5) * 0.9,
          0.9 + this.rand() * 1.4,
          this.exhaustBack.z * 3.5 + (this.rand() - 0.5) * 0.9,
          0.22 + this.rand() * 0.14,
          0.65, 1.55,
          fColor,
        )
      } else if (isPlayer) {
        this.flameAccumPlayer = accum
      } else {
        this.flameAccumEnemy = accum
      }
    }
  }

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
    if (playerSnap && playerExhaust && playerQuat) {
      this.emitContinuous(playerSnap, playerExhaust, playerQuat, dt, true)
    }
    if (enemySnap && enemyExhaust && enemyQuat) {
      this.emitContinuous(enemySnap, enemyExhaust, enemyQuat, dt, false)
    }

    // 1. Smoke trail billboards
    let sCount = 0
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
    }
    this.activeSmoke = sCount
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

  getStats(): DamageEffectsStats {
    return {
      activeSmoke: this.activeSmoke,
      activeFlames: this.activeFlames,
      activeParts: this.activeParts,
      drawCalls: 3,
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
    this.smokeAccumPlayer = 0
    this.smokeAccumEnemy = 0
    this.flameAccumPlayer = 0
    this.flameAccumEnemy = 0
    this.activeSmoke = 0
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
