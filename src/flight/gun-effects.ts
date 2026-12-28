import * as T from 'three'
import type { Projectile } from '../combat/index.ts'
import type { QueuedImpactEvent, QueuedShotEvent } from './gunnery.ts'

const MAX_TRACERS = 128
const MAX_FLASHES = 10
const MAX_PUFFS = 128
const MAX_DEBRIS = 64

interface FlashSlot {
  active: boolean
  age: number
  lifetime: number
  gun: 'left' | 'right'
  shooterId: string
  scale: number
  roll: number
}

interface PuffSlot {
  active: boolean
  age: number
  lifetime: number
  px: number
  py: number
  pz: number
  vx: number
  vy: number
  vz: number
  gravity: number
  drag: number
  sizeStart: number
  sizeEnd: number
  roll: number
  rollSpeed: number
  color: T.Color
}

interface DebrisSlot {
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
  scale: number
  color: T.Color
}

interface BriefStreakSlot {
  active: boolean
  age: number
  lifetime: number
  x0: number
  y0: number
  z0: number
  thickness: number
  color: T.Color
}

export interface GunEffectsStats {
  readonly activeTracers: number
  readonly activeParticles: number
  readonly activeFlashes: number
  readonly drawCalls: number
}

/** Generate a soft wispy radial cloud puff texture for smoke, dust, and warm impact flashes. */
function createSoftPuffTexture(): T.Texture {
  if (typeof document !== 'undefined') {
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, size, size)
      // Layered slightly offset radial gradients create an organic painterly puff instead of a hard circle
      const blobs = [
        [32, 32, 28, 0.72],
        [24, 28, 18, 0.45],
        [40, 34, 17, 0.42],
        [31, 23, 16, 0.38],
      ] as const
      for (const [cx, cy, r, alpha] of blobs) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
        g.addColorStop(0, `rgba(255,255,255,${alpha})`)
        g.addColorStop(0.5, `rgba(255,255,255,${(alpha * 0.48).toFixed(3)})`)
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
 * Pooled, strictly bounded WWI machine gun visual effects renderer.
 * Uses only 4 instanced draw calls total (muzzle flashes, tracer streaks, soft billboard puffs,
 * and tumbling canvas/wood debris) with zero per-frame heap allocations.
 */
export class GunEffects {
  readonly root = new T.Group()

  private readonly flashMesh: T.InstancedMesh
  private readonly tracerMesh: T.InstancedMesh
  private readonly puffMesh: T.InstancedMesh
  private readonly debrisMesh: T.InstancedMesh
  private readonly puffTexture: T.Texture

  private readonly flashes: FlashSlot[] = []
  private readonly puffs: PuffSlot[] = []
  private readonly debris: DebrisSlot[] = []
  private readonly briefStreaks: BriefStreakSlot[] = []
  private puffCursor = 0
  private debrisCursor = 0
  private flashCursor = 0
  private briefStreakCursor = 0
  private rngState = 0x51a7f319

  // Reusable scratch math objects (zero per-frame heap allocations)
  private readonly mat = new T.Matrix4()
  private readonly pos = new T.Vector3()
  private readonly dir = new T.Vector3()
  private readonly quat = new T.Quaternion()
  private readonly euler = new T.Euler()
  private readonly scaleVec = new T.Vector3()
  private readonly upAxis = new T.Vector3(0, 1, 0)
  private readonly muzzleWorld = new T.Vector3()
  private readonly rollQuat = new T.Quaternion()
  private readonly zAxis = new T.Vector3(0, 0, 1)
  private readonly zeroMat = new T.Matrix4().makeScale(0, 0, 0)
  private readonly defaultCamQuat = new T.Quaternion()

  // Rich daytime-readable WWI palette (NormalBlending so golden tracers pop against bright clouds)
  private readonly colorTracer = new T.Color('#ff8e1c')
  private readonly colorRegular = new T.Color('#e6b65c')
  private readonly colorEnemyTracer = new T.Color('#ff4a2e')
  private readonly colorEnemyRegular = new T.Color('#f0c8a8')
  private readonly colorFlashHot = new T.Color('#ffcf54')
  private readonly colorFlashWarm = new T.Color('#ff9624')
  private readonly colorSmoke = new T.Color('#e3ddd0')
  private readonly colorCharcoalSmoke = new T.Color('#8e8980')
  private readonly colorDust = new T.Color('#b89f74')
  private readonly colorSpark = new T.Color('#ff9a24')
  private readonly colorFireBurst = new T.Color('#ff7b1c')
  private readonly colorCanvasRed = new T.Color('#b83828')
  private readonly colorCanvasCream = new T.Color('#f0e4c8')
  private readonly colorCanvasDark = new T.Color('#343734')

  private activeTracerCount = 0
  private activeParticleCount = 0
  private activeFlashCount = 0

  constructor() {
    this.root.name = 'gun_effects'

    // 1. Muzzle flash: tapered warm golden flame extending forward from Vickers muzzles (NormalBlending for midday readability)
    const flashGeo = new T.ConeGeometry(0.15, 0.88, 6)
    flashGeo.rotateX(-Math.PI * 0.5)
    flashGeo.translate(0, 0, -0.44)
    const flashMat = new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.94,
      toneMapped: false,
      depthWrite: false,
    })
    this.flashMesh = new T.InstancedMesh(flashGeo, flashMat, MAX_FLASHES)
    this.flashMesh.frustumCulled = false
    this.flashMesh.name = 'gun_muzzle_flashes'
    this.root.add(this.flashMesh)

    // 2. Tracer streak: sleek tapered cylinder oriented along authoritative projectile velocity (NormalBlending pops on bright sky)
    const tracerGeo = new T.CylinderGeometry(0.036, 0.011, 1, 5, 1, false)
    const tracerMat = new T.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
      depthWrite: false,
    })
    this.tracerMesh = new T.InstancedMesh(tracerGeo, tracerMat, MAX_TRACERS + 12)
    this.tracerMesh.frustumCulled = false
    this.tracerMesh.name = 'gun_tracer_streaks'
    this.root.add(this.tracerMesh)

    // 3. Soft camera-facing radial cloud puff billboards (muzzle smoke, terrain dust, sparks, balloon gas burst)
    this.puffTexture = createSoftPuffTexture()
    const puffGeo = new T.PlaneGeometry(1, 1)
    const puffMat = new T.MeshBasicMaterial({
      color: '#ffffff',
      map: this.puffTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
    this.puffMesh = new T.InstancedMesh(puffGeo, puffMat, MAX_PUFFS)
    this.puffMesh.frustumCulled = false
    this.puffMesh.name = 'gun_smoke_and_sparks'
    this.root.add(this.puffMesh)

    // 4. Tumbling painted canvas tatters & wood splinters for target hits and balloon destruction
    const debrisGeo = new T.PlaneGeometry(0.75, 0.42)
    const debrisMat = new T.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.04,
      side: T.DoubleSide,
    })
    this.debrisMesh = new T.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS)
    this.debrisMesh.frustumCulled = false
    this.debrisMesh.name = 'gun_target_debris'
    this.root.add(this.debrisMesh)

    for (let i = 0; i < MAX_FLASHES; i++) {
      this.flashes.push({ active: false, age: 0, lifetime: 0.055, gun: 'left', shooterId: 'camel-1', scale: 1, roll: 0 })
      this.flashMesh.setMatrixAt(i, this.zeroMat)
      this.flashMesh.setColorAt(i, this.colorFlashHot)
    }
    for (let i = 0; i < MAX_TRACERS + 12; i++) {
      this.tracerMesh.setMatrixAt(i, this.zeroMat)
      this.tracerMesh.setColorAt(i, this.colorTracer)
    }
    for (let i = 0; i < 12; i++) {
      this.briefStreaks.push({
        active: false, age: 0, lifetime: 0.055,
        x0: 0, y0: 0, z0: 0, thickness: 1, color: new T.Color('#ff9a24'),
      })
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffs.push({
        active: false, age: 0, lifetime: 0.5,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        gravity: 0, drag: 2, sizeStart: 0.3, sizeEnd: 1.2,
        roll: 0, rollSpeed: 0, color: new T.Color('#e3ddd0'),
      })
      this.puffMesh.setMatrixAt(i, this.zeroMat)
      this.puffMesh.setColorAt(i, this.colorSmoke)
    }
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris.push({
        active: false, age: 0, lifetime: 0.9,
        px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
        scale: 1, color: new T.Color('#b83828'),
      })
      this.debrisMesh.setMatrixAt(i, this.zeroMat)
      this.debrisMesh.setColorAt(i, this.colorCanvasRed)
    }

    this.flashMesh.instanceMatrix.needsUpdate = true
    this.tracerMesh.instanceMatrix.needsUpdate = true
    this.puffMesh.instanceMatrix.needsUpdate = true
    this.debrisMesh.instanceMatrix.needsUpdate = true
    if (this.flashMesh.instanceColor) this.flashMesh.instanceColor.needsUpdate = true
    if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true
  }

  private nextRandom(): number {
    this.rngState = (Math.imul(1664525, this.rngState) + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  private spawnPuff(
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, sizeStart: number, sizeEnd: number,
    gravity: number, drag: number, color: T.Color,
  ): void {
    const slot = this.puffs[this.puffCursor]!
    this.puffCursor = (this.puffCursor + 1) % MAX_PUFFS
    slot.active = true
    slot.age = 0
    slot.lifetime = lifetime
    slot.px = px
    slot.py = py
    slot.pz = pz
    slot.vx = vx
    slot.vy = vy
    slot.vz = vz
    slot.gravity = gravity
    slot.drag = drag
    slot.sizeStart = sizeStart
    slot.sizeEnd = sizeEnd
    slot.roll = this.nextRandom() * Math.PI * 2
    slot.rollSpeed = (this.nextRandom() - 0.5) * 1.8
    slot.color.copy(color)
  }

  private spawnDebris(
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    lifetime: number, scale: number, color: T.Color,
  ): void {
    const slot = this.debris[this.debrisCursor]!
    this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS
    slot.active = true
    slot.age = 0
    slot.lifetime = lifetime
    slot.px = px
    slot.py = py
    slot.pz = pz
    slot.vx = vx
    slot.vy = vy
    slot.vz = vz
    slot.rx = this.nextRandom() * Math.PI * 2
    slot.ry = this.nextRandom() * Math.PI * 2
    slot.rz = this.nextRandom() * Math.PI * 2
    slot.vrx = (this.nextRandom() - 0.5) * 14
    slot.vry = (this.nextRandom() - 0.5) * 14
    slot.vrz = (this.nextRandom() - 0.5) * 14
    slot.scale = scale
    slot.color.copy(color)
  }

  /** Consume new shot and impact events from the simulation. */
  ingest(shots: readonly QueuedShotEvent[], impacts: readonly QueuedImpactEvent[]): void {
    for (const shot of shots) {
      const slot = this.flashes[this.flashCursor]!
      this.flashCursor = (this.flashCursor + 1) % MAX_FLASHES
      slot.active = true
      slot.age = 0
      slot.lifetime = shot.tracer ? 0.068 : 0.052
      slot.gun = shot.gun
      slot.shooterId = shot.shooterId ?? 'camel-1'
      slot.scale = (shot.tracer ? 1.32 : 1.0) * (0.88 + this.nextRandom() * 0.25)
      slot.roll = this.nextRandom() * Math.PI * 2

      // Subtle warm-cream muzzle smoke wisp every other round
      if (shot.projectileId % 2 === 0) {
        const jx = (this.nextRandom() - 0.5) * 1.4
        const jy = 0.5 + this.nextRandom() * 1.0
        const jz = (this.nextRandom() - 0.5) * 1.4
        this.spawnPuff(
          shot.position.x, shot.position.y, shot.position.z,
          jx, jy, jz,
          0.28 + this.nextRandom() * 0.14,
          0.28, 1.15,
          0.8, 3.0, this.colorSmoke,
        )
      }
    }

    for (const impact of impacts) {
      // Brief bright spark core at impact point
      const streak = this.briefStreaks[this.briefStreakCursor]!
      this.briefStreakCursor = (this.briefStreakCursor + 1) % this.briefStreaks.length
      streak.active = true
      streak.age = 0
      streak.lifetime = 0.06
      streak.x0 = impact.position.x
      streak.y0 = impact.position.y
      streak.z0 = impact.position.z
      streak.thickness = impact.targetId ? 3.2 : 1.8
      streak.color.copy(impact.targetId ? this.colorSpark : this.colorDust)

      if (impact.targetId === null) {
        // Terrain dust puffs
        for (let i = 0; i < 4; i++) {
          const ang = this.nextRandom() * Math.PI * 2
          const spd = 2.0 + this.nextRandom() * 4.5
          this.spawnPuff(
            impact.position.x, impact.position.y + 0.35, impact.position.z,
            Math.cos(ang) * spd, 3.5 + this.nextRandom() * 4.5, Math.sin(ang) * spd,
            0.55 + this.nextRandom() * 0.35,
            0.9, 3.4,
            -6.5, 1.8, this.colorDust,
          )
        }
      } else if (impact.destroyedTarget) {
        // WWI balloon destruction: soft billowing gas/smoke cloud + fiery flash + fluttering canvas tatters
        for (let i = 0; i < 16; i++) {
          const theta = this.nextRandom() * Math.PI * 2
          const elev = (this.nextRandom() - 0.35) * Math.PI
          const isFire = i < 5
          const spd = isFire ? 4 + this.nextRandom() * 10 : 6 + this.nextRandom() * 16
          const color = isFire
            ? (i % 2 === 0 ? this.colorFireBurst : this.colorFlashHot)
            : (i % 2 === 0 ? this.colorSmoke : this.colorCharcoalSmoke)
          this.spawnPuff(
            impact.position.x + (this.nextRandom() - 0.5) * 4.0,
            impact.position.y + (this.nextRandom() - 0.5) * 4.5,
            impact.position.z + (this.nextRandom() - 0.5) * 4.0,
            Math.cos(theta) * Math.cos(elev) * spd,
            Math.sin(elev) * spd + (isFire ? 2.5 : 4.2),
            Math.sin(theta) * Math.cos(elev) * spd,
            isFire ? 0.38 + this.nextRandom() * 0.2 : 1.05 + this.nextRandom() * 0.65,
            isFire ? 2.8 : 2.6,
            isFire ? 7.8 : 9.5,
            isFire ? 2.0 : 1.6,
            isFire ? 2.4 : 1.6,
            color,
          )
        }
        // Fluttering painted bullseye cloth & balloon fabric strips
        for (let i = 0; i < 18; i++) {
          const theta = this.nextRandom() * Math.PI * 2
          const elev = (this.nextRandom() - 0.25) * Math.PI
          const spd = 8 + this.nextRandom() * 20
          const color = i % 3 === 0 ? this.colorCanvasRed : i % 3 === 1 ? this.colorCanvasCream : this.colorCanvasDark
          this.spawnDebris(
            impact.position.x + (this.nextRandom() - 0.5) * 3.2,
            impact.position.y + (this.nextRandom() - 0.5) * 3.2,
            impact.position.z + (this.nextRandom() - 0.5) * 3.2,
            Math.cos(theta) * Math.cos(elev) * spd,
            Math.sin(elev) * spd + 3.0,
            Math.sin(theta) * Math.cos(elev) * spd,
            0.95 + this.nextRandom() * 0.65,
            0.9 + this.nextRandom() * 1.1,
            color,
          )
        }
      } else {
        // Target hit confirmation: bright amber spark flash + restrained splinters scaled for aircraft vs balloons
        const isAircraftHit = impact.targetId.startsWith('camel-') || impact.targetId.startsWith('dr1-')
        const puffCount = isAircraftHit ? 3 : 4
        for (let i = 0; i < puffCount; i++) {
          const theta = this.nextRandom() * Math.PI * 2
          const elev = (this.nextRandom() - 0.4) * Math.PI
          const spd = isAircraftHit ? 2.5 + this.nextRandom() * 6 : 4 + this.nextRandom() * 11
          this.spawnPuff(
            impact.position.x, impact.position.y, impact.position.z,
            Math.cos(theta) * Math.cos(elev) * spd,
            Math.sin(elev) * spd,
            Math.sin(theta) * Math.cos(elev) * spd,
            isAircraftHit ? 0.18 + this.nextRandom() * 0.12 : 0.24 + this.nextRandom() * 0.16,
            isAircraftHit ? 0.55 : 1.4,
            isAircraftHit ? 1.55 : 3.6,
            -2.0, 2.5, i < 2 ? this.colorSpark : this.colorSmoke,
          )
        }
        const debrisCount = impact.targetId.startsWith('camel-') ? 0 : (isAircraftHit ? 3 : 5)
        for (let i = 0; i < debrisCount; i++) {
          const theta = this.nextRandom() * Math.PI * 2
          const elev = (this.nextRandom() - 0.35) * Math.PI
          const spd = isAircraftHit ? 4 + this.nextRandom() * 8 : 6 + this.nextRandom() * 14
          const color = i % 2 === 0 ? this.colorCanvasCream : this.colorCanvasRed
          this.spawnDebris(
            impact.position.x, impact.position.y, impact.position.z,
            Math.cos(theta) * Math.cos(elev) * spd,
            Math.sin(elev) * spd,
            Math.sin(theta) * Math.cos(elev) * spd,
            isAircraftHit ? 0.35 + this.nextRandom() * 0.2 : 0.45 + this.nextRandom() * 0.3,
            isAircraftHit ? 0.22 + this.nextRandom() * 0.18 : 0.75 + this.nextRandom() * 0.6,
            color,
          )
        }
      }
    }
  }

  /**
   * Update pooled muzzle flashes, live projectile tracer streaks, billboard puffs, and tumbling debris.
   * Zero allocations per frame.
   */
  update(
    dt: number,
    projectiles: readonly Projectile[],
    leftMuzzle: T.Object3D,
    rightMuzzle: T.Object3D,
    planeQuat: T.Quaternion,
    cameraQuat?: T.Quaternion,
    enemyProjectiles?: readonly Projectile[],
    enemyLeftMuzzle?: T.Object3D | null,
    enemyRightMuzzle?: T.Object3D | null,
    enemyQuat?: T.Quaternion | null,
  ): void {
    const camQ = cameraQuat ?? this.defaultCamQuat

    // 1. Muzzle flashes glued smoothly to rendered player and enemy muzzles
    let flashCount = 0
    for (let i = 0; i < MAX_FLASHES; i++) {
      const slot = this.flashes[i]!
      if (!slot.active) {
        this.flashMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      slot.age += dt
      if (slot.age >= slot.lifetime) {
        slot.active = false
        this.flashMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      const isEnemy = slot.shooterId.startsWith('dr1-')
      const lMuz = isEnemy ? enemyLeftMuzzle : leftMuzzle
      const rMuz = isEnemy ? enemyRightMuzzle : rightMuzzle
      const qBase = isEnemy ? enemyQuat : planeQuat
      if (!lMuz || !rMuz || !qBase) {
        this.flashMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      const fade = 1 - slot.age / slot.lifetime
      const muzzleObj = slot.gun === 'left' ? lMuz : rMuz
      muzzleObj.getWorldPosition(this.muzzleWorld)
      this.rollQuat.setFromAxisAngle(this.zAxis, slot.roll)
      this.quat.copy(qBase).multiply(this.rollQuat)
      const s = slot.scale * (0.65 + fade * 0.7)
      this.scaleVec.set(s, s, s * (0.9 + fade * 0.55))
      this.mat.compose(this.muzzleWorld, this.quat, this.scaleVec)
      this.flashMesh.setMatrixAt(i, this.mat)
      this.flashMesh.setColorAt(i, isEnemy ? this.colorEnemyTracer : (fade > 0.45 ? this.colorFlashHot : this.colorFlashWarm))
      flashCount += 1
    }
    this.activeFlashCount = flashCount
    this.flashMesh.instanceMatrix.needsUpdate = true
    if (this.flashMesh.instanceColor) this.flashMesh.instanceColor.needsUpdate = true

    // 2. Live projectile streaks from C08 simulation positions (both shooters) + brief impact flashes
    let tracerIdx = 0
    const appendProjectile = (p: Projectile, isEnemy: boolean) => {
      if (tracerIdx >= MAX_TRACERS) return
      const vx = p.velocity.x
      const vy = p.velocity.y
      const vz = p.velocity.z
      const speed = Math.hypot(vx, vy, vz)
      if (speed < 1e-3) return

      const desiredLen = p.tracer ? 13.5 : 4.4
      const len = Math.min(desiredLen, Math.max(1.0, p.distance))
      this.dir.set(vx / speed, vy / speed, vz / speed)
      this.pos.set(
        p.position.x - this.dir.x * len * 0.5,
        p.position.y - this.dir.y * len * 0.5,
        p.position.z - this.dir.z * len * 0.5,
      )
      this.quat.setFromUnitVectors(this.upAxis, this.dir)
      const thick = p.tracer ? (isEnemy ? 2.1 : 1.85) : 0.85
      this.scaleVec.set(thick, len, thick)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.tracerMesh.setMatrixAt(tracerIdx, this.mat)
      this.tracerMesh.setColorAt(
        tracerIdx,
        isEnemy
          ? (p.tracer ? this.colorEnemyTracer : this.colorEnemyRegular)
          : (p.tracer ? this.colorTracer : this.colorRegular),
      )
      tracerIdx += 1
    }

    for (let i = 0; i < projectiles.length; i++) {
      appendProjectile(projectiles[i]!, false)
    }
    if (enemyProjectiles) {
      for (let i = 0; i < enemyProjectiles.length; i++) {
        appendProjectile(enemyProjectiles[i]!, true)
      }
    }

    for (const s of this.briefStreaks) {
      if (!s.active) continue
      s.age += dt
      if (s.age >= s.lifetime) {
        s.active = false
        continue
      }
      if (tracerIdx >= MAX_TRACERS + 12) continue
      const fade = 1 - s.age / s.lifetime
      this.pos.set(s.x0, s.y0, s.z0)
      this.quat.identity()
      this.scaleVec.set(s.thickness * fade, 1.1 * fade, s.thickness * fade)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.tracerMesh.setMatrixAt(tracerIdx, this.mat)
      this.tracerMesh.setColorAt(tracerIdx, s.color)
      tracerIdx += 1
    }

    for (let i = tracerIdx; i < MAX_TRACERS + 12; i++) {
      this.tracerMesh.setMatrixAt(i, this.zeroMat)
    }
    this.activeTracerCount = tracerIdx
    this.tracerMesh.instanceMatrix.needsUpdate = true
    if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true

    // 3. Soft camera-facing smoke/dust/spark puffs
    let pCount = 0
    for (let i = 0; i < MAX_PUFFS; i++) {
      const slot = this.puffs[i]!
      if (!slot.active) {
        this.puffMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      slot.age += dt
      if (slot.age >= slot.lifetime) {
        slot.active = false
        this.puffMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      const damp = Math.exp(-slot.drag * dt)
      slot.vx *= damp
      slot.vy = slot.vy * damp + slot.gravity * dt
      slot.vz *= damp
      slot.px += slot.vx * dt
      slot.py += slot.vy * dt
      slot.pz += slot.vz * dt
      slot.roll += slot.rollSpeed * dt

      const t = slot.age / slot.lifetime
      const fadeScale = t > 0.65 ? Math.max(0.01, (1 - t) / 0.35) : 1
      const size = T.MathUtils.lerp(slot.sizeStart, slot.sizeEnd, t) * fadeScale
      this.pos.set(slot.px, slot.py, slot.pz)
      this.rollQuat.setFromAxisAngle(this.zAxis, slot.roll)
      this.quat.copy(camQ).multiply(this.rollQuat)
      this.scaleVec.set(size, size, size)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.puffMesh.setMatrixAt(i, this.mat)
      this.puffMesh.setColorAt(i, slot.color)
      pCount += 1
    }
    this.puffMesh.instanceMatrix.needsUpdate = true
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true

    // 4. Tumbling painted canvas tatters & wood splinters
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const slot = this.debris[i]!
      if (!slot.active) {
        this.debrisMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      slot.age += dt
      if (slot.age >= slot.lifetime) {
        slot.active = false
        this.debrisMesh.setMatrixAt(i, this.zeroMat)
        continue
      }
      const damp = Math.exp(-0.9 * dt)
      slot.vx *= damp
      slot.vy = slot.vy * damp - 11.5 * dt
      slot.vz *= damp
      slot.px += slot.vx * dt
      slot.py += slot.vy * dt
      slot.pz += slot.vz * dt
      slot.rx += slot.vrx * dt
      slot.ry += slot.vry * dt
      slot.rz += slot.vrz * dt

      const t = slot.age / slot.lifetime
      const s = slot.scale * (1 - t * 0.65)
      this.pos.set(slot.px, slot.py, slot.pz)
      this.euler.set(slot.rx, slot.ry, slot.rz)
      this.quat.setFromEuler(this.euler)
      this.scaleVec.set(s, s, s)
      this.mat.compose(this.pos, this.quat, this.scaleVec)
      this.debrisMesh.setMatrixAt(i, this.mat)
      this.debrisMesh.setColorAt(i, slot.color)
      pCount += 1
    }
    this.activeParticleCount = pCount
    this.debrisMesh.instanceMatrix.needsUpdate = true
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true
  }

  /** Clear all live flashes, streaks, puffs, and debris (e.g. on sortie restart). */
  reset(): void {
    for (let i = 0; i < MAX_FLASHES; i++) {
      this.flashes[i]!.active = false
      this.flashMesh.setMatrixAt(i, this.zeroMat)
    }
    for (let i = 0; i < this.briefStreaks.length; i++) {
      this.briefStreaks[i]!.active = false
    }
    for (let i = 0; i < MAX_TRACERS + 12; i++) {
      this.tracerMesh.setMatrixAt(i, this.zeroMat)
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffs[i]!.active = false
      this.puffMesh.setMatrixAt(i, this.zeroMat)
    }
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris[i]!.active = false
      this.debrisMesh.setMatrixAt(i, this.zeroMat)
    }
    this.activeFlashCount = 0
    this.activeTracerCount = 0
    this.activeParticleCount = 0
    this.flashMesh.instanceMatrix.needsUpdate = true
    this.tracerMesh.instanceMatrix.needsUpdate = true
    this.puffMesh.instanceMatrix.needsUpdate = true
    this.debrisMesh.instanceMatrix.needsUpdate = true
  }

  getStats(): GunEffectsStats {
    return {
      activeTracers: this.activeTracerCount,
      activeParticles: this.activeParticleCount,
      activeFlashes: this.activeFlashCount,
      drawCalls: 4,
    }
  }

  dispose(): void {
    this.puffTexture.dispose()
    this.flashMesh.geometry.dispose()
    ;(this.flashMesh.material as T.Material).dispose()
    this.tracerMesh.geometry.dispose()
    ;(this.tracerMesh.material as T.Material).dispose()
    this.puffMesh.geometry.dispose()
    ;(this.puffMesh.material as T.Material).dispose()
    this.debrisMesh.geometry.dispose()
    ;(this.debrisMesh.material as T.Material).dispose()
  }
}
