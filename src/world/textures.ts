import * as THREE from 'three'
import {
  createSeededRandom,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  WESTERN_FRONT_WORLD_SPEC,
} from './terrain.ts'
import type { CountrysideWorldSpec, WorldQualityPreset, WorldTimeOfDay } from './types.ts'

export interface WorldTextureSet {
  readonly terrainMap: THREE.Texture
  readonly canvasHangarMap: THREE.Texture
  readonly windsockMap: THREE.Texture
  readonly stoneMap: THREE.Texture
  readonly roofTileMap: THREE.Texture
  readonly waterMap: THREE.Texture
  readonly skyMorningMap: THREE.Texture
  readonly skyMiddayMap: THREE.Texture
  readonly skyDuskMap: THREE.Texture
  readonly allTextures: readonly THREE.Texture[]
  readonly estimatedBytes: number
  getSkyMap(timeOfDay: WorldTimeOfDay): THREE.Texture
  dispose(): void
}

interface CreatedTexture {
  texture: THREE.Texture
  bytes: number
}

function createProceduralTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  options?: { repeat?: boolean; srgb?: boolean },
): CreatedTexture {
  const srgb = options?.srgb ?? true
  const bytes = Math.round(width * height * 4 * 1.33)

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (ctx) {
      draw(ctx, width, height)
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
      tex.anisotropy = 4
      if (options?.repeat) {
        tex.wrapS = THREE.RepeatWrapping
        tex.wrapT = THREE.RepeatWrapping
      } else {
        tex.wrapS = THREE.ClampToEdgeWrapping
        tex.wrapT = THREE.ClampToEdgeWrapping
      }
      tex.needsUpdate = true
      return { texture: tex, bytes }
    }
  }

  // Headless Node / Vitest fallback
  const data = new Uint8Array([110, 124, 78, 255, 110, 124, 78, 255, 110, 124, 78, 255, 110, 124, 78, 255])
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.needsUpdate = true
  return { texture: tex, bytes: 16 }
}

/**
 * Paint the 4 km x 4 km WWI Picardy/Flanders patchwork farmland, country roads,
 * riverbanks, village clearings, and Vert Galant RFC airfield onto a single macro albedo texture.
 *
 * UV mapping on PlaneGeometry rotated -PI/2 around X:
 * - world x in [-size/2, +size/2] -> u in [0, 1] -> canvas x = u * w
 * - world z in [-size/2, +size/2] -> v in [1, 0] -> canvas y = (1 - v) * h = ((z + size/2) / size) * h
 * So top of canvas (y=0) is North (-Z), bottom (y=h) is South (+Z), left (x=0) is West (-X), right (x=w) is East (+X)!
 */
function buildTerrainMacroTexture(size: number, spec: CountrysideWorldSpec): CreatedTexture {
  return createProceduralTexture(size, size, (ctx, w, h) => {
    const half = spec.sizeMeters * 0.5
    const toPxX = (wx: number) => ((wx + half) / spec.sizeMeters) * w
    const toPxY = (wz: number) => ((wz + half) / spec.sizeMeters) * h
    const scalePx = w / spec.sizeMeters

    // Rich meadow base
    ctx.fillStyle = '#5e703f'
    ctx.fillRect(0, 0, w, h)

    // 1. Irregular vintage WWI French patchwork farmland plots (consistent ~220 m world plot size)
    const rng = createSeededRandom(spec.seed + 17)
    const fieldColors = [
      '#617341', // sunlit meadow olive
      '#74834b', // warm sage pasture
      '#516436', // deep clover grass
      '#be9e56', // golden wheat field
      '#aa8c49', // ripe barley ochre
      '#786042', // freshly plowed loam
      '#6b553a', // dark tilled soil
      '#848c50', // sunlit hay meadow
      '#596b3b', // rich turf
    ]

    ctx.save()
    ctx.translate(w * 0.5, h * 0.5)
    ctx.rotate(0.14) // Slight natural diagonal grain to farm plots
    const plotsAcross = Math.min(48, Math.max(20, Math.round(spec.sizeMeters / 200)))
    const cell = w / plotsAcross
    const gridRadius = Math.ceil(plotsAcross * 0.72)
    for (let gx = -gridRadius; gx <= gridRadius; gx++) {
      for (let gy = -gridRadius; gy <= gridRadius; gy++) {
        const fx = gx * cell + (rng() - 0.5) * cell * 0.16
        const fy = gy * cell + (rng() - 0.5) * cell * 0.16
        const fw = cell * (0.94 + rng() * 0.18)
        const fh = cell * (0.94 + rng() * 0.18)
        const color = fieldColors[Math.floor(rng() * fieldColors.length)]!
        ctx.fillStyle = color
        ctx.fillRect(fx, fy, fw, fh)

        // Subtle plow-furrow / harvest stripes inside each agricultural plot
        const horizontal = rng() > 0.5
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 245, 206, 0.07)' : 'rgba(34, 28, 16, 0.08)'
        const stripes = plotsAcross > 32 ? 4 : 6
        for (let s = 0; s < stripes; s++) {
          if (horizontal) {
            ctx.fillRect(fx + 1, fy + (s / stripes) * fh, fw - 2, fh / (stripes * 2.4))
          } else {
            ctx.fillRect(fx + (s / stripes) * fw, fy + 1, fw / (stripes * 2.4), fh - 2)
          }
        }

        // Dark green hedgerow border along plot margins
        ctx.strokeStyle = 'rgba(42, 54, 26, 0.55)'
        ctx.lineWidth = Math.max(0.8, w / 640)
        ctx.strokeRect(fx, fy, fw, fh)
      }
    }
    ctx.restore()

    // 2. Forest floor patches, village clearings, supply depots, and secondary forward strips
    const allLandmarks = spec.extendedLandmarks.length > 0 ? [...spec.landmarks, ...spec.extendedLandmarks] : spec.landmarks
    for (const lm of allLandmarks) {
      const cx = toPxX(lm.position[0])
      const cy = toPxY(lm.position[2])
      if (lm.kind === 'forest') {
        const r = Math.max(6, 240 * scalePx)
        const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r)
        grad.addColorStop(0, 'rgba(40, 52, 27, 0.85)')
        grad.addColorStop(0.7, 'rgba(48, 60, 32, 0.55)')
        grad.addColorStop(1, 'rgba(48, 60, 32, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      } else if (lm.kind === 'village') {
        const r = Math.max(5, 125 * scalePx)
        const grad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r)
        grad.addColorStop(0, 'rgba(148, 132, 98, 0.82)')
        grad.addColorStop(0.65, 'rgba(118, 108, 76, 0.45)')
        grad.addColorStop(1, 'rgba(118, 108, 76, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      } else if (lm.kind === 'depot') {
        const r = Math.max(5, 105 * scalePx)
        const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r)
        grad.addColorStop(0, 'rgba(126, 110, 82, 0.88)')
        grad.addColorStop(0.7, 'rgba(104, 92, 68, 0.5)')
        grad.addColorStop(1, 'rgba(104, 92, 68, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      } else if (lm.kind === 'artillery') {
        const r = Math.max(4, 90 * scalePx)
        const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r)
        grad.addColorStop(0, 'rgba(102, 86, 62, 0.82)')
        grad.addColorStop(1, 'rgba(102, 86, 62, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      } else if (lm.kind === 'airfield' && lm.id !== 'airfield') {
        // Secondary forward airfield strip (e.g., Bapaume Forward Strip)
        const rw = Math.max(6, 72 * scalePx)
        const rl = Math.max(18, 380 * scalePx)
        ctx.fillStyle = '#737d4a'
        ctx.fillRect(cx - rw * 0.65, cy - rl * 0.55, rw * 1.3, rl * 1.1)
        ctx.fillStyle = '#8b8358'
        ctx.fillRect(cx - rw * 0.45, cy - rl * 0.48, rw * 0.9, rl * 0.96)
      }
    }

    // 3. No-Man's-Land mud belt, shell craters, and zig-zag trench lines
    if (spec.trenches.length > 0) {
      // Muted churned-earth No-Man's-Land corridor between opposing front lines
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const trench of spec.trenches) {
        if (trench.points.length < 2) continue
        ctx.beginPath()
        trench.points.forEach(([tx, tz], i) => {
          const px = toPxX(tx)
          const py = toPxY(tz)
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        })
        // Mud-churned shell-pocked verge around trench belt
        ctx.strokeStyle = 'rgba(94, 78, 56, 0.58)'
        ctx.lineWidth = Math.max(5, 76 * scalePx)
        ctx.stroke()

        // Chalk-earth parapet rim
        ctx.strokeStyle = 'rgba(164, 148, 114, 0.72)'
        ctx.lineWidth = Math.max(2.2, 16 * scalePx)
        ctx.stroke()

        // Dark zig-zag excavated trench trace
        ctx.beginPath()
        for (let i = 0; i < trench.points.length - 1; i++) {
          const [ax, az] = trench.points[i]!
          const [bx, bz] = trench.points[i + 1]!
          const segLen = Math.hypot(bx - ax, bz - az)
          const steps = Math.max(4, Math.floor(segLen / 45))
          const nx = -(bz - az) / (segLen || 1)
          const nz = (bx - ax) / (segLen || 1)
          for (let s = 0; s <= steps; s++) {
            const f = s / steps
            const zig = (s % 2 === 0 ? 1 : -1) * 9
            const wx = ax + (bx - ax) * f + nx * zig
            const wz = az + (bz - az) * f + nz * zig
            if (i === 0 && s === 0) ctx.moveTo(toPxX(wx), toPxY(wz))
            else ctx.lineTo(toPxX(wx), toPxY(wz))
          }
        }
        ctx.strokeStyle = '#3b3022'
        ctx.lineWidth = Math.max(1.2, 5.5 * scalePx)
        ctx.stroke()
      }

      // Deterministic shell craters scattered along No-Man's-Land
      const craterRng = createSeededRandom(spec.seed + 701)
      const craterCount = Math.min(420, Math.round((spec.sizeMeters / 4000) * 140))
      for (let c = 0; c < craterCount; c++) {
        const cxWorld = (craterRng() - 0.5) * Math.min(spec.sizeMeters * 0.85, 6800)
        if (Math.abs(cxWorld - sampleRiverCenterX(-1120)) < 120) continue
        const czWorld = -1030 - craterRng() * 190
        const px = toPxX(cxWorld)
        const py = toPxY(czWorld)
        const r = Math.max(1.2, (4 + craterRng() * 9) * scalePx)
        ctx.fillStyle = 'rgba(72, 60, 44, 0.55)'
        ctx.beginPath()
        ctx.arc(px, py, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(156, 140, 108, 0.45)'
        ctx.lineWidth = Math.max(0.6, r * 0.28)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 4. Meandering Somme-inspired riverbanks and dark riverbed beneath water ribbon
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const riverStep = Math.max(40, spec.sizeMeters / 120)
    const drawRiverStroke = (widthMult: number, color: string) => {
      ctx.beginPath()
      for (let wz = -half; wz <= half; wz += riverStep) {
        const px = toPxX(sampleRiverCenterX(wz))
        const py = toPxY(wz)
        if (wz === -half) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(3, sampleRiverHalfWidth(0) * 2 * widthMult * scalePx)
      ctx.stroke()
    }
    drawRiverStroke(1.65, '#6a7448') // lush damp meadow floodbank
    drawRiverStroke(1.18, '#8a7c58') // sandy/muddy bank edge
    drawRiverStroke(0.92, '#2e444a') // deep silt riverbed under translucent water
    ctx.restore()

    // 5. Country roads, supply routes, and Picardy supply railway from deterministic spec.routes
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const route of spec.routes) {
      if (route.points.length < 2) continue
      ctx.beginPath()
      route.points.forEach(([rx, rz], i) => {
        if (i === 0) ctx.moveTo(toPxX(rx), toPxY(rz))
        else ctx.lineTo(toPxX(rx), toPxY(rz))
      })
      if (route.kind === 'railway') {
        // Crushed ballast bed
        ctx.strokeStyle = 'rgba(84, 78, 70, 0.85)'
        ctx.lineWidth = Math.max(2.6, 13 * scalePx)
        ctx.stroke()
        // Dark steel track centerline with cross-tie dash
        ctx.strokeStyle = '#332f2b'
        ctx.lineWidth = Math.max(1.2, 5.5 * scalePx)
        ctx.setLineDash([Math.max(2, 5 * scalePx), Math.max(1.5, 4 * scalePx)])
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        // Dark grassy road verge
        ctx.strokeStyle = 'rgba(68, 62, 42, 0.72)'
        ctx.lineWidth = Math.max(2.8, (route.kind === 'supply-road' ? 20 : 18) * scalePx)
        ctx.stroke()
        // Light packed French chalk-dirt road surface
        ctx.strokeStyle = route.kind === 'supply-road' ? '#c2af89' : '#b9a681'
        ctx.lineWidth = Math.max(1.8, (route.kind === 'supply-road' ? 12.5 : 11) * scalePx)
        ctx.stroke()
      }
    }
    ctx.restore()

    // 6. Vert Galant RFC Airfield graded turf, service apron, wheel tracks, and chalk markings
    const af = spec.airfield
    const platMinX = toPxX(Math.min(af.runwayBounds.minX, af.serviceZoneBounds.minX) - 24)
    const platMaxX = toPxX(Math.max(af.runwayBounds.maxX, af.serviceZoneBounds.maxX) + 32)
    const platMinY = toPxY(af.runwayBounds.minZ - 35)
    const platMaxY = toPxY(af.runwayBounds.maxZ + 35)

    // Graded, closely cropped airfield turf
    ctx.fillStyle = '#637542'
    ctx.fillRect(platMinX, platMinY, platMaxX - platMinX, platMaxY - platMinY)

    // Subtle mowed grass stripes down the runway length
    const rwLeft = toPxX(af.runwayBounds.minX)
    const rwRight = toPxX(af.runwayBounds.maxX)
    const rwTop = toPxY(af.runwayBounds.minZ)
    const rwBot = toPxY(af.runwayBounds.maxZ)
    const rwW = rwRight - rwLeft
    const rwH = rwBot - rwTop
    ctx.fillStyle = '#6c7e47'
    ctx.fillRect(rwLeft, rwTop, rwW, rwH)
    for (let s = 0; s < 8; s += 2) {
      ctx.fillStyle = 'rgba(220, 224, 170, 0.08)'
      ctx.fillRect(rwLeft + (s / 8) * rwW, rwTop, rwW / 8, rwH)
    }

    // Worn takeoff/touchdown wheel tracks along centerline
    const trackGrad = ctx.createLinearGradient(toPxX(-16), 0, toPxX(16), 0)
    trackGrad.addColorStop(0, 'rgba(132, 114, 78, 0)')
    trackGrad.addColorStop(0.35, 'rgba(132, 114, 78, 0.42)')
    trackGrad.addColorStop(0.5, 'rgba(148, 128, 88, 0.48)')
    trackGrad.addColorStop(0.65, 'rgba(132, 114, 78, 0.42)')
    trackGrad.addColorStop(1, 'rgba(132, 114, 78, 0)')
    ctx.fillStyle = trackGrad
    ctx.fillRect(toPxX(-18), rwTop + rwH * 0.08, 36 * scalePx, rwH * 0.84)

    // Packed chalk-earth service apron around the three Bessonneau hangars
    const apLeft = toPxX(af.serviceZoneBounds.minX - 18)
    const apRight = toPxX(af.serviceZoneBounds.maxX + 6)
    const apTop = toPxY(af.serviceZoneBounds.minZ - 14)
    const apBot = toPxY(af.serviceZoneBounds.maxZ + 14)
    const apronGrad = ctx.createLinearGradient(apLeft, 0, apRight, 0)
    apronGrad.addColorStop(0, '#8d7d5c')
    apronGrad.addColorStop(0.7, '#998965')
    apronGrad.addColorStop(1, 'rgba(108, 126, 71, 0.0)')
    ctx.fillStyle = apronGrad
    ctx.fillRect(apLeft, apTop, apRight - apLeft, apBot - apTop)

    // Curved taxi paths from each hangar onto the grass runway
    ctx.strokeStyle = 'rgba(150, 134, 96, 0.65)'
    ctx.lineWidth = Math.max(2, 12 * scalePx)
    for (const hng of af.hangars) {
      ctx.beginPath()
      ctx.moveTo(toPxX(hng.x + 12), toPxY(hng.z))
      ctx.quadraticCurveTo(toPxX(-48), toPxY(hng.z), toPxX(-12), toPxY(hng.z + 24))
      ctx.stroke()
    }

    // Subtle painterly brushwork grain across whole terrain
    for (let i = 0; i < 1800; i++) {
      const px = (((i * 211 + 17) % 1009) / 1009) * w
      const py = (((i * 317 + 53) % 1013) / 1013) * h
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 248, 224, 0.04)' : 'rgba(22, 26, 16, 0.05)'
      ctx.fillRect(px, py, 2.5, 2)
    }
  })
}

/** Paint weathered khaki-olive canvas panels for WWI Bessonneau hangars and bell tents. */
function buildCanvasHangarTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = '#8b8368'
      ctx.fillRect(0, 0, w, h)

      // Vertical sewn canvas panels & wooden ridge poles
      const panels = 10
      for (let i = 0; i < panels; i++) {
        const x = (i / panels) * w
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 248, 225, 0.06)' : 'rgba(35, 32, 22, 0.06)'
        ctx.fillRect(x, 0, w / panels, h)
        ctx.fillStyle = 'rgba(42, 38, 26, 0.35)'
        ctx.fillRect(x, 0, 2, h)
      }

      // Mud splash & rain weathering along lower canvas hem
      const mud = ctx.createLinearGradient(0, h * 0.72, 0, h)
      mud.addColorStop(0, 'rgba(64, 52, 34, 0)')
      mud.addColorStop(1, 'rgba(64, 52, 34, 0.42)')
      ctx.fillStyle = mud
      ctx.fillRect(0, h * 0.72, w, h * 0.28)
    },
    { repeat: true },
  )
}

/** Paint high-visibility WWI red-and-cream striped windsock fabric. */
function buildWindsockTexture(): CreatedTexture {
  return createProceduralTexture(128, 64, (ctx, w, h) => {
    const bands = 5
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#b8422b' : '#f1e6cc'
      ctx.fillRect((i / bands) * w, 0, w / bands + 1, h)
    }
    ctx.fillStyle = 'rgba(25, 20, 15, 0.14)'
    ctx.fillRect(0, 0, w, 4)
    ctx.fillRect(0, h - 4, w, 4)
  })
}

/** Paint weathered French limestone masonry for stone arch bridge and village church. */
function buildStoneTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = '#aba28f'
      ctx.fillRect(0, 0, w, h)
      const rows = 8
      const cols = 6
      const rowH = h / rows
      const colW = w / cols
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (colW * 0.5)
        for (let c = -1; c <= cols; c++) {
          const shade = ((r * 13 + c * 7) % 5) - 2
          ctx.fillStyle = `rgb(${168 + shade * 6}, ${158 + shade * 6}, ${138 + shade * 5})`
          ctx.fillRect(c * colW + offset + 1, r * rowH + 1, colW - 2, rowH - 2)
        }
      }
    },
    { repeat: true },
  )
}

/** Paint warm French terracotta clay roof tiles for village cottages. */
function buildRoofTileTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = '#995338'
      ctx.fillRect(0, 0, w, h)
      const rows = 10
      const rowH = h / rows
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = r % 2 === 0 ? 'rgba(255, 220, 185, 0.08)' : 'rgba(42, 18, 10, 0.12)'
        ctx.fillRect(0, r * rowH, w, rowH * 0.6)
        ctx.fillStyle = 'rgba(32, 16, 10, 0.35)'
        ctx.fillRect(0, (r + 1) * rowH - 1.5, w, 1.5)
      }
    },
    { repeat: true },
  )
}

/** Paint gentle sunlit river water ripples. */
function buildWaterTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0)
      grad.addColorStop(0, '#3a5763')
      grad.addColorStop(0.5, '#4c7180')
      grad.addColorStop(1, '#3a5763')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 90; i++) {
        const rx = ((i * 53 + 11) % 97) / 97 * w
        const ry = ((i * 89 + 23) % 101) / 101 * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 236, 240, 0.14)' : 'rgba(24, 42, 50, 0.16)'
        ctx.fillRect(rx, ry, 18 + (i % 16), 2)
      }
    },
    { repeat: true },
  )
}

/** Paint painterly WWI sky dome gradient with sunlit horizon clouds for morning, midday, or dusk. */
function buildSkyTexture(mood: WorldTimeOfDay): CreatedTexture {
  return createProceduralTexture(512, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    if (mood === 'morning') {
      grad.addColorStop(0.0, '#3e648d')
      grad.addColorStop(0.28, '#6e94b8')
      grad.addColorStop(0.46, '#cdd6cf')
      grad.addColorStop(0.52, '#ead6ae')
      grad.addColorStop(0.62, '#7d8165')
      grad.addColorStop(1.0, '#465137')
    } else if (mood === 'midday') {
      grad.addColorStop(0.0, '#2f5f99')
      grad.addColorStop(0.30, '#6898c8')
      grad.addColorStop(0.48, '#c6dae6')
      grad.addColorStop(0.54, '#dbe5e0')
      grad.addColorStop(0.64, '#6d7b59')
      grad.addColorStop(1.0, '#445336')
    } else {
      // dusk / golden hour
      grad.addColorStop(0.0, '#2a3d63')
      grad.addColorStop(0.24, '#5a6889')
      grad.addColorStop(0.42, '#c09076')
      grad.addColorStop(0.51, '#e8a86b')
      grad.addColorStop(0.60, '#6e5c4a')
      grad.addColorStop(1.0, '#33362a')
    }
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // Soft painted distant horizon cloud bands
    const cloudTint =
      mood === 'dusk'
        ? ['rgba(255, 206, 152, 0.45)', 'rgba(220, 148, 110, 0.16)']
        : ['rgba(255, 250, 238, 0.45)', 'rgba(235, 232, 218, 0.16)']

    for (let i = 0; i < 20; i++) {
      const cx = (i * 83 + 19) % w
      const cy = h * (0.34 + ((i * 29) % 100) / 100 * 0.13)
      const rx = 28 + (i % 5) * 16
      const ry = 9 + (i % 4) * 5
      for (const offset of [-w, 0, w]) {
        const px = cx + offset
        if (px + rx < 0 || px - rx > w) continue
        const cg = ctx.createRadialGradient(px, cy - ry * 0.2, 2, px, cy, rx)
        cg.addColorStop(0, cloudTint[0]!)
        cg.addColorStop(0.6, cloudTint[1]!)
        cg.addColorStop(1, 'rgba(255, 255, 255, 0)')
        ctx.fillStyle = cg
        ctx.beginPath()
        ctx.ellipse(px, cy, rx, ry, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  })
}

export function createWorldTextureSet(
  quality: WorldQualityPreset,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): WorldTextureSet {
  const expanded = spec.sizeMeters > 4000
  const terrainRes = expanded
    ? quality === 'high'
      ? 2048
      : quality === 'medium'
        ? 1024
        : 512
    : quality === 'high'
      ? 1024
      : 512
  const detailRes = quality === 'low' ? 128 : 256

  const terrain = buildTerrainMacroTexture(terrainRes, spec)
  const canvasHangar = buildCanvasHangarTexture(detailRes)
  const windsock = buildWindsockTexture()
  const stone = buildStoneTexture(detailRes)
  const roofTile = buildRoofTileTexture(detailRes)
  const water = buildWaterTexture(detailRes)
  const skyMorning = buildSkyTexture('morning')
  const skyMidday = buildSkyTexture('midday')
  const skyDusk = buildSkyTexture('dusk')

  const created = [
    terrain,
    canvasHangar,
    windsock,
    stone,
    roofTile,
    water,
    skyMorning,
    skyMidday,
    skyDusk,
  ]
  const allTextures = created.map(c => c.texture)
  const estimatedBytes = created.reduce((sum, c) => sum + c.bytes, 0)

  return {
    terrainMap: terrain.texture,
    canvasHangarMap: canvasHangar.texture,
    windsockMap: windsock.texture,
    stoneMap: stone.texture,
    roofTileMap: roofTile.texture,
    waterMap: water.texture,
    skyMorningMap: skyMorning.texture,
    skyMiddayMap: skyMidday.texture,
    skyDuskMap: skyDusk.texture,
    allTextures,
    estimatedBytes,
    getSkyMap(timeOfDay: WorldTimeOfDay) {
      if (timeOfDay === 'midday') return skyMidday.texture
      if (timeOfDay === 'dusk') return skyDusk.texture
      return skyMorning.texture
    },
    dispose() {
      for (const tex of allTextures) tex.dispose()
    },
  }
}
