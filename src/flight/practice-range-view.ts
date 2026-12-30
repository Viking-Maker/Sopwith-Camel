import * as T from 'three'
import type { PracticeTargetState } from './gunnery.ts'

/** Paint a historically inspired WWI cream/vermilion/charcoal cloth target bullseye texture. */
function createBullseyeTexture(): T.Texture {
  if (typeof document !== 'undefined') {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const cx = size / 2
      const cy = size / 2
      const r = size * 0.48
      ctx.clearRect(0, 0, size, size)

      // Outer weathered cream linen ring
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fillStyle = '#efe3c6'
      ctx.fill()

      // Bold dark charcoal outer band (high readability against midday clouds & green fields)
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2)
      ctx.fillStyle = '#252826'
      ctx.fill()

      // Inner cream ring
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2)
      ctx.fillStyle = '#efe3c6'
      ctx.fill()

      // Vintage WWI crimson bullseye center
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2)
      ctx.fillStyle = '#b43528'
      ctx.fill()

      // Small cream center pip
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2)
      ctx.fillStyle = '#f6ecd2'
      ctx.fill()

      // Subtle painted cloth stitching cross
      ctx.strokeStyle = 'rgba(30, 26, 20, 0.22)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(cx - r, cy)
      ctx.lineTo(cx + r, cy)
      ctx.moveTo(cx, cy - r)
      ctx.lineTo(cx, cy + r)
      ctx.stroke()

      const tex = new T.CanvasTexture(canvas)
      tex.colorSpace = T.SRGBColorSpace
      tex.anisotropy = 4
      tex.needsUpdate = true
      return tex
    }
  }
  const data = new Uint8Array([220, 200, 160, 255, 180, 50, 40, 255, 180, 50, 40, 255, 220, 200, 160, 255])
  const tex = new T.DataTexture(data, 2, 2, T.RGBAFormat)
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** Paint a weathered sand-ochre WWI observation/practice balloon fabric texture with meridian seams. */
function createBalloonEnvelopeTexture(): T.Texture {
  if (typeof document !== 'undefined') {
    const w = 256
    const h = 128
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0.0, '#d7c69d')
      grad.addColorStop(0.5, '#c0aa7c')
      grad.addColorStop(1.0, '#8d7a55')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)

      // Meridian fabric gore seams
      ctx.strokeStyle = 'rgba(54, 44, 28, 0.24)'
      ctx.lineWidth = 2
      for (let x = 0; x < w; x += 24) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      // Red visibility band around balloon waist
      ctx.fillStyle = 'rgba(176, 52, 38, 0.84)'
      ctx.fillRect(0, h * 0.42, w, h * 0.16)

      const tex = new T.CanvasTexture(canvas)
      tex.colorSpace = T.SRGBColorSpace
      tex.needsUpdate = true
      return tex
    }
  }
  const data = new Uint8Array([195, 172, 124, 255, 195, 172, 124, 255, 195, 172, 124, 255, 195, 172, 124, 255])
  const tex = new T.DataTexture(data, 2, 2, T.RGBAFormat)
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

interface TargetVisualEntry {
  readonly id: string
  readonly group: T.Group
  readonly bullseyeMat: T.MeshStandardMaterial
  readonly envelopeMat: T.MeshStandardMaterial
  readonly basePosition: T.Vector3
  readonly phase: number
}

/**
 * Renders the optional 5 floating WWI tethered practice balloon targets with suspended painted bullseyes.
 * Shares geometries & textures cleanly across all 5 targets and disposes all GPU resources on cleanup.
 */
export class PracticeRangeView {
  readonly root = new T.Group()
  private readonly entries: TargetVisualEntry[] = []
  private readonly sharedGeometries: T.BufferGeometry[] = []
  private readonly sharedMaterials: T.Material[] = []
  private readonly sharedTextures: T.Texture[] = []
  private elapsed = 0

  constructor(targets: readonly PracticeTargetState[]) {
    this.root.name = 'practice_range_targets'
    this.root.visible = false

    const bullseyeTex = createBullseyeTexture()
    const balloonTex = createBalloonEnvelopeTexture()
    this.sharedTextures.push(bullseyeTex, balloonTex)

    // Shared geometries across all 5 tethered practice balloons
    const envelopeGeo = new T.SphereGeometry(4.2, 14, 10)
    envelopeGeo.scale(1.0, 1.0, 1.55)
    envelopeGeo.translate(0, 7.6, 0)

    const finTopGeo = new T.BoxGeometry(0.45, 2.8, 3.6)
    finTopGeo.translate(0, 9.6, 4.6)

    const finSideGeo = new T.BoxGeometry(5.6, 0.45, 3.2)
    finSideGeo.translate(0, 7.6, 4.6)

    const harnessGeo = new T.CylinderGeometry(0.08, 0.08, 6.2, 5)
    harnessGeo.translate(0, 3.4, 0)

    const frameRingGeo = new T.TorusGeometry(5.35, 0.24, 6, 20)
    const bullseyeGeo = new T.CircleGeometry(5.25, 20)

    // Short decorative hanging weighted pennant beneath the bullseye (stays well clear of runway/ground!)
    const drogueGeo = new T.ConeGeometry(0.75, 4.8, 6)
    drogueGeo.rotateX(Math.PI)
    drogueGeo.translate(0, -7.8, 0)

    this.sharedGeometries.push(
      envelopeGeo, finTopGeo, finSideGeo, harnessGeo, frameRingGeo, bullseyeGeo, drogueGeo,
    )

    const ropeMat = new T.MeshStandardMaterial({ color: '#4d412d', roughness: 0.92 })
    const finMat = new T.MeshStandardMaterial({ color: '#9c3629', roughness: 0.85 })
    const frameMat = new T.MeshStandardMaterial({ color: '#6b4c2c', roughness: 0.85 })
    this.sharedMaterials.push(ropeMat, finMat, frameMat)

    targets.forEach((state, idx) => {
      const group = new T.Group()
      group.name = `practice_target_${state.spec.id}`
      group.position.set(state.spec.position.x, state.spec.position.y, state.spec.position.z)

      // Per-target lightweight material clone only for independent hit-flash tinting (shares textures!)
      const envelopeMat = new T.MeshStandardMaterial({
        map: balloonTex,
        roughness: 0.86,
        metalness: 0.02,
      })
      const bullseyeMat = new T.MeshStandardMaterial({
        map: bullseyeTex,
        roughness: 0.82,
        metalness: 0.02,
        side: T.DoubleSide,
      })
      this.sharedMaterials.push(envelopeMat, bullseyeMat)

      group.add(
        new T.Mesh(envelopeGeo, envelopeMat),
        new T.Mesh(finTopGeo, finMat),
        new T.Mesh(finSideGeo, finMat),
        new T.Mesh(harnessGeo, ropeMat),
        new T.Mesh(frameRingGeo, frameMat),
        new T.Mesh(bullseyeGeo, bullseyeMat),
        new T.Mesh(drogueGeo, finMat),
      )

      // Face the opening target squarely toward approaching aircraft from the south (+Z)
      // and angle outer range targets slightly toward the airfield center for crisp visibility
      const faceYaw = idx === 0 ? 0 : Math.atan2(-state.spec.position.x, -state.spec.position.z)
      group.rotation.y = faceYaw

      this.root.add(group)
      this.entries.push({
        id: state.spec.id,
        group,
        bullseyeMat,
        envelopeMat,
        basePosition: new T.Vector3(state.spec.position.x, state.spec.position.y, state.spec.position.z),
        phase: idx * 1.37,
      })
    })
  }

  /** Synchronize target visibility, gentle wind bobbing, and hit recoil/flash reactions. */
  sync(targets: readonly PracticeTargetState[], enabled: boolean, dt: number): void {
    this.root.visible = enabled
    if (!enabled) return
    this.elapsed += dt

    for (let i = 0; i < this.entries.length; i++) {
      const visual = this.entries[i]!
      const state = targets[i]
      if (!state || state.destroyed) {
        visual.group.visible = false
        continue
      }
      visual.group.visible = true

      // Gentle buoyant wind bobbing well within the 7.5 m arcade collision volume
      const bobY = Math.sin(this.elapsed * 1.15 + visual.phase) * 0.85
      const swayZ = Math.sin(this.elapsed * 0.72 + visual.phase) * 0.06
      const hitWobble = state.hitFlash * Math.sin(this.elapsed * 42) * 0.24
      visual.group.position.set(visual.basePosition.x, visual.basePosition.y + bobY, visual.basePosition.z)
      visual.group.rotation.z = swayZ + hitWobble
      visual.group.rotation.x = state.hitFlash * 0.18

      // Brief warm emissive hit flash reaction so player immediately sees bullets strike the bullseye
      const flash = state.hitFlash
      visual.bullseyeMat.emissive.setRGB(flash * 0.75, flash * 0.42, flash * 0.12)
      visual.envelopeMat.emissive.setRGB(flash * 0.45, flash * 0.22, flash * 0.06)
    }
  }

  dispose(): void {
    for (const g of this.sharedGeometries) g.dispose()
    for (const m of this.sharedMaterials) m.dispose()
    for (const t of this.sharedTextures) t.dispose()
  }
}
