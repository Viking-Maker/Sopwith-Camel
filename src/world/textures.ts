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

    // 1. Irregular vintage WWI French patchwork farmland plots (slightly angled from cardinal axes)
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
    const cell = w / 20
    for (let gx = -14; gx <= 14; gx++) {
      for (let gy = -14; gy <= 14; gy++) {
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
        const stripes = 6
        for (let s = 0; s < stripes; s++) {
          if (horizontal) {
            ctx.fillRect(fx + 1, fy + (s / stripes) * fh, fw - 2, fh / (stripes * 2.4))
          } else {
            ctx.fillRect(fx + (s / stripes) * fw, fy + 1, fw / (stripes * 2.4), fh - 2)
          }
        }

        // Dark green hedgerow border along plot margins
        ctx.strokeStyle = 'rgba(42, 54, 26, 0.55)'
        ctx.lineWidth = Math.max(1, w / 512)
        ctx.strokeRect(fx, fy, fw, fh)
      }
    }
    ctx.restore()

    // 2. Forest floor patches around wooded landmarks
    for (const lm of spec.landmarks) {
      if (lm.kind === 'forest') {
        const cx = toPxX(lm.position[0])
        const cy = toPxY(lm.position[2])
        const r = 240 * scalePx
        const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r)
        grad.addColorStop(0, 'rgba(40, 52, 27, 0.85)')
        grad.addColorStop(0.7, 'rgba(48, 60, 32, 0.55)')
        grad.addColorStop(1, 'rgba(48, 60, 32, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      } else if (lm.kind === 'village') {
        // Warm cobbled/packed-earth village clearing
        const cx = toPxX(lm.position[0])
        const cy = toPxY(lm.position[2])
        const r = 125 * scalePx
        const grad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r)
        grad.addColorStop(0, 'rgba(148, 132, 98, 0.82)')
        grad.addColorStop(0.65, 'rgba(118, 108, 76, 0.45)')
        grad.addColorStop(1, 'rgba(118, 108, 76, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // 3. Meandering Somme-inspired riverbanks and dark riverbed beneath water ribbon
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const drawRiverStroke = (widthMult: number, color: string) => {
      ctx.beginPath()
      for (let wz = -half; wz <= half; wz += 40) {
        const px = toPxX(sampleRiverCenterX(wz))
        const py = toPxY(wz)
        if (wz === -half) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(4, sampleRiverHalfWidth(0) * 2 * widthMult * scalePx)
      ctx.stroke()
    }
    drawRiverStroke(1.65, '#6a7448') // lush damp meadow floodbank
    drawRiverStroke(1.18, '#8a7c58') // sandy/muddy bank edge
    drawRiverStroke(0.92, '#2e444a') // deep silt riverbed under translucent water
    ctx.restore()

    // 4. Country dirt roads linking airfield, villages, and the stone river bridge
    const roadPaths: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
      [[-128, 120], [-240, 260], [-540, 560], [-1200, 1050]],
      [[-125, -135], [-100, -420], [380, -690], [575, -480], [840, -560], [960, 180], [1480, 720]],
    ]
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const path of roadPaths) {
      ctx.beginPath()
      path.forEach(([rx, rz], i) => {
        if (i === 0) ctx.moveTo(toPxX(rx), toPxY(rz))
        else ctx.lineTo(toPxX(rx), toPxY(rz))
      })
      // Dark grassy road verge
      ctx.strokeStyle = 'rgba(68, 62, 42, 0.72)'
      ctx.lineWidth = Math.max(3, 18 * scalePx)
      ctx.stroke()
      // Light packed French chalk-dirt road surface
      ctx.strokeStyle = '#b9a681'
      ctx.lineWidth = Math.max(2, 11 * scalePx)
      ctx.stroke()
    }
    ctx.restore()

    // 5. Vert Galant RFC Airfield graded turf, service apron, wheel tracks, and chalk markings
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

    // Chalk airfield circle & landing T are rendered as crisp 3D ground markings in airfield.ts

    // Subtle painterly brushwork grain across whole terrain
    for (let i = 0; i < 1800; i++) {
      const px = ((i * 211 + 17) % 1009) / 1009 * w
      const py = ((i * 317 + 53) % 1013) / 1013 * h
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
  const terrainRes = quality === 'high' ? 1024 : 512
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
