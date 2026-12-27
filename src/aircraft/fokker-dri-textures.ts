import * as THREE from 'three'
import type { AircraftDetailLevel, AircraftMarkings } from './types.ts'

/** Period-accurate WWI German Luftstreitkräfte paint and material palette (muted aviation-painting values). */
export const GERMAN_COLORS = {
  red: '#8d2620',
  redDark: '#6b1b17',
  oliveStreak: '#4c5736',
  oliveBase: '#727556',
  hellblau: '#90adb0',
  crossBlack: '#1c1e21',
  crossWhite: '#ebe3cf',
  woodWalnut: '#4c2614',
  woodBirch: '#8c5a2c',
  woodLaminate: '#6a391c',
  brass: '#c49d46',
  copper: '#a96238',
  leather: '#472a1a',
  aluminum: '#b4b8bc',
  gunmetal: '#292d31',
  rubber: '#26272a',
} as const

export interface FokkerTextureSet {
  readonly upperWingMap: THREE.Texture
  readonly middleWingMap: THREE.Texture
  readonly lowerWingMap: THREE.Texture
  readonly fuselageMap: THREE.Texture
  readonly fuselageMetalnessMap: THREE.Texture
  readonly tailplaneMap: THREE.Texture
  readonly rudderMap: THREE.Texture
  readonly cowlingMap: THREE.Texture
  readonly propellerMap: THREE.Texture
  readonly propellerBlurMap: THREE.Texture
  readonly wheelCoverMap: THREE.Texture
  readonly instrumentPanelMap: THREE.Texture
  readonly leatherMap: THREE.Texture
  readonly allTextures: readonly THREE.Texture[]
  readonly estimatedBytes: number
  dispose(): void
}

type CanvasDrawFn = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

interface CreatedTexture {
  texture: THREE.Texture
  bytes: number
}

function createProceduralTexture(
  width: number,
  height: number,
  draw: CanvasDrawFn,
  options?: { alpha?: boolean; repeat?: boolean; srgb?: boolean },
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
  const data = new Uint8Array([
    145, 42, 34, options?.alpha ? 180 : 255,
    145, 42, 34, 255,
    145, 42, 34, 255,
    145, 42, 34, 255,
  ])
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.needsUpdate = true
  return { texture: tex, bytes: 16 }
}

/**
 * Draw an authentic WWI Imperial German national cross (either late-war straight Balkenkreuz
 * or 1917 curved-arm Eisernes Kreuz / Cross Pattée) centered at (cx, cy).
 */
function drawGermanCross(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  style: 'balkenkreuz' | 'iron-cross',
  whiteSquareField = false,
): void {
  ctx.save()
  ctx.translate(cx, cy)

  if (style === 'balkenkreuz') {
    const outerArm = size * 0.50
    const outerThick = size * 0.27
    const innerArm = size * 0.45
    const innerThick = size * 0.165

    // Crisp off-white border cross
    ctx.fillStyle = GERMAN_COLORS.crossWhite
    ctx.fillRect(-outerArm, -outerThick * 0.5, outerArm * 2, outerThick)
    ctx.fillRect(-outerThick * 0.5, -outerArm, outerThick, outerArm * 2)

    // Bold matte-black inner cross
    ctx.fillStyle = GERMAN_COLORS.crossBlack
    ctx.fillRect(-innerArm, -innerThick * 0.5, innerArm * 2, innerThick)
    ctx.fillRect(-innerThick * 0.5, -innerArm, innerThick, innerArm * 2)
  } else {
    // 1917 curved Eisernes Kreuz (Cross Pattée)
    const half = size * 0.52
    if (whiteSquareField) {
      ctx.fillStyle = GERMAN_COLORS.crossWhite
      ctx.fillRect(-half, -half, half * 2, half * 2)
    }

    const drawPattee = (scale: number, color: string) => {
      const r = size * 0.46 * scale
      const flare = size * 0.25 * scale
      const waist = size * 0.085 * scale
      ctx.fillStyle = color
      ctx.beginPath()
      // Top arm
      ctx.moveTo(-flare, -r)
      ctx.lineTo(flare, -r)
      ctx.quadraticCurveTo(waist, -waist, r, -flare)
      // Right arm
      ctx.lineTo(r, flare)
      ctx.quadraticCurveTo(waist, waist, flare, r)
      // Bottom arm
      ctx.lineTo(-flare, r)
      ctx.quadraticCurveTo(-waist, waist, -r, flare)
      // Left arm
      ctx.lineTo(-r, -flare)
      ctx.quadraticCurveTo(-waist, -waist, -flare, -r)
      ctx.closePath()
      ctx.fill()
    }

    if (!whiteSquareField) {
      drawPattee(1.13, GERMAN_COLORS.crossWhite)
    }
    drawPattee(0.96, GERMAN_COLORS.crossBlack)
  }

  ctx.restore()
}

/** Paint Fokker factory hand-brushed olive streaks over clear-doped linen when streakedFinish is enabled. */
function paintFokkerStreaks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angleRad: number,
): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()

  ctx.fillStyle = GERMAN_COLORS.oliveBase
  ctx.fillRect(x, y, w, h)

  ctx.translate(x + w * 0.5, y + h * 0.5)
  ctx.rotate(angleRad)
  const diag = Math.hypot(w, h)
  for (let i = -diag * 0.6; i < diag * 0.6; i += 6) {
    const alpha = 0.22 + (((Math.abs(Math.round(i * 13)) % 17) / 17) * 0.44)
    ctx.fillStyle = `rgba(54, 66, 36, ${alpha.toFixed(2)})`
    ctx.fillRect(i, -diag * 0.6, 3.5 + ((Math.abs(Math.round(i)) % 4)), diag * 1.2)
  }
  ctx.restore()
}

/** Paint woven doped fabric, wooden rib-tape shading, and subtle weathering across a wing band. */
function paintWingSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  ribCount: number,
  isUpperSurface: boolean,
  streaked: boolean,
): void {
  ctx.save()
  if (streaked && isUpperSurface) {
    paintFokkerStreaks(ctx, x, y, w, h, -0.18)
  } else {
    ctx.fillStyle = baseColor
    ctx.fillRect(x, y, w, h)
  }

  // Subtle chordwise camber highlight and trailing-edge shadow
  const grad = ctx.createLinearGradient(x, y, x, y + h)
  if (isUpperSurface) {
    grad.addColorStop(0.0, 'rgba(255, 245, 226, 0.10)')
    grad.addColorStop(0.24, 'rgba(255, 245, 226, 0.06)')
    grad.addColorStop(0.68, 'rgba(0, 0, 0, 0.04)')
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.17)')
  } else {
    grad.addColorStop(0.0, 'rgba(28, 22, 18, 0.12)')
    grad.addColorStop(0.42, 'rgba(255, 248, 232, 0.05)')
    grad.addColorStop(1.0, 'rgba(28, 22, 18, 0.16)')
  }
  ctx.fillStyle = grad
  ctx.fillRect(x, y, w, h)

  // Subtle hand-brushed fabric tonal variation (avoids flat plastic look)
  for (let i = 0; i < 42; i++) {
    const px = x + ((i * 97 + 13) % 100) / 100 * w
    const py = y + ((i * 53 + 29) % 100) / 100 * h
    const rw = w * (0.04 + (i % 4) * 0.02)
    const rh = h * (0.14 + (i % 3) * 0.08)
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 244, 224, 0.032)' : 'rgba(20, 14, 12, 0.042)'
    ctx.fillRect(px, py, rw, rh)
  }

  // Subtle woven linen horizontal weave lines
  ctx.fillStyle = isUpperSurface ? 'rgba(255, 244, 222, 0.025)' : 'rgba(30, 26, 20, 0.025)'
  for (let py = y; py < y + h; py += 4) {
    ctx.fillRect(x, py, w, 1)
  }

  // Cantilever plywood box-spar & stitched rib tapes
  const ribSpacing = w / ribCount
  for (let i = 1; i < ribCount; i++) {
    const rx = x + i * ribSpacing
    ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'
    ctx.fillRect(rx - 1.5, y, 1.5, h)
    ctx.fillStyle = isUpperSurface ? 'rgba(255, 244, 224, 0.09)' : 'rgba(255, 250, 236, 0.07)'
    ctx.fillRect(rx, y, 2, h)
  }

  // Subtle leading-edge plywood skin seam (~22% chord on Fokker cantilever wings)
  const sparY = isUpperSurface ? y + h * 0.76 : y + h * 0.24
  ctx.fillStyle = 'rgba(0, 0, 0, 0.11)'
  ctx.fillRect(x, sparY, w, 2)

  ctx.restore()
}

function buildFokkerWingTexture(
  markings: AircraftMarkings,
  wingTier: 'upper' | 'middle' | 'lower',
  highDetail: boolean,
): CreatedTexture {
  // Middle wing has no national crosses, so 512x256 (high) keeps memory lean (~10.5 MB total matching Camel)
  const width = wingTier === 'middle' ? (highDetail ? 512 : 256) : highDetail ? 1024 : 512
  const height = wingTier === 'middle' ? (highDetail ? 256 : 128) : highDetail ? 512 : 256
  const crossStyle = markings.crossStyle ?? 'balkenkreuz'
  const isStreaked = markings.streakedFinish === true

  // On Jasta 11 152/17, upper wing is crimson red while middle/lower wings show Fokker streaked olive
  const upperSurfaceStreaked =
    isStreaked && (wingTier !== 'upper' || markings.upperColor !== '#8f2720')

  return createProceduralTexture(width, height, (ctx, w, h) => {
    const halfH = h * 0.5
    const ribCount = wingTier === 'upper' ? 24 : wingTier === 'middle' ? 20 : 18

    // Three.js CanvasTexture uses flipY = true:
    // - Canvas y in [0, halfH] -> UV v in [0.5, 1.0] = LOWER wing surface
    // - Canvas y in [halfH, h] -> UV v in [0.0, 0.5] = UPPER wing surface
    paintWingSurface(ctx, 0, 0, w, halfH, markings.undersideColor, ribCount, false, false)
    paintWingSurface(ctx, 0, halfH, w, halfH, markings.upperColor, ribCount, true, upperSurfaceStreaked)

    // Subtle castor-oil & exhaust trail near center root
    const oilGrad = ctx.createRadialGradient(w * 0.5, halfH, 4, w * 0.5, halfH, w * 0.12)
    oilGrad.addColorStop(0, 'rgba(24, 18, 12, 0.18)')
    oilGrad.addColorStop(1, 'rgba(24, 18, 12, 0)')
    ctx.fillStyle = oilGrad
    ctx.fillRect(w * 0.34, 0, w * 0.32, h)

    // Authentic German crosses:
    // - Upper wing: bold black/white crosses on TOP surface near wingtips (canvas bottom half y in [halfH, h])
    // - Lower wing: crosses on UNDERSIDE near wingtips (canvas top half y in [0, halfH])
    // - Middle wing: clean fabric without crosses (historically accurate for Fokker Dr.I)
    if (wingTier === 'upper') {
      const crossSize = halfH * 0.62
      const cy = halfH + halfH * 0.38
      const whiteField = crossStyle === 'iron-cross'
      drawGermanCross(ctx, w * 0.145, cy, crossSize, crossStyle, whiteField)
      drawGermanCross(ctx, w * 0.855, cy, crossSize, crossStyle, whiteField)
    } else if (wingTier === 'lower') {
      const crossSize = halfH * 0.70
      const cy = halfH * 0.50
      const whiteField = crossStyle === 'iron-cross'
      drawGermanCross(ctx, w * 0.165, cy, crossSize, crossStyle, whiteField)
      drawGermanCross(ctx, w * 0.835, cy, crossSize, crossStyle, whiteField)
    }
  })
}

function buildFokkerFuselageTextures(
  markings: AircraftMarkings,
  highDetail: boolean,
): { color: CreatedTexture; metalness: CreatedTexture } {
  const width = highDetail ? 1024 : 512
  const height = highDetail ? 512 : 256
  const crossStyle = markings.crossStyle ?? 'balkenkreuz'
  const isStreaked = markings.streakedFinish === true

  // Exact createLoftedFuselageGeometry UV layout (with CanvasTexture flipY = true):
  // - u in [0, 1]: nose (0) -> tail sternpost (1)
  // - canvas y = 0 & y = h (v = 1 & 0): belly centerline
  // - canvas y = 0.25*h (v = 0.75): port (-X) side center
  // - canvas y = 0.50*h (v = 0.50): dorsal spine top
  // - canvas y = 0.75*h (v = 0.25): starboard (+X) side center
  const color = createProceduralTexture(width, height, (ctx, w, h) => {
    const bellyBand = h * 0.135

    if (isStreaked) {
      paintFokkerStreaks(ctx, 0, 0, w, h, 0.22)
    } else {
      ctx.fillStyle = markings.upperColor
      ctx.fillRect(0, 0, w, h)
    }

    // Belly band along v=0 (y=h) and v=1 (y=0)
    ctx.fillStyle = markings.undersideColor
    ctx.fillRect(0, 0, w, bellyBand)
    ctx.fillRect(0, h - bellyBand, w, bellyBand)

    // Forward aluminum nose panels behind cowling (u = 0..0.22)
    const noseEnd = w * 0.22
    ctx.fillStyle = markings.cowlingAccentColor ?? GERMAN_COLORS.aluminum
    ctx.fillRect(0, bellyBand * 0.65, noseEnd, h - bellyBand * 1.3)

    // Rear tail accent on Jasta 11 152/17 (crimson aft fuselage)
    if (markings.id === 'jasta-11-152-17') {
      ctx.fillStyle = markings.upperColor
      ctx.fillRect(w * 0.70, 0, w * 0.30, h)
    }

    // Subtle brushed weathering & fabric tonal variation
    for (let i = 0; i < 65; i++) {
      const px = ((i * 113 + 19) % 100) / 100 * w
      const py = ((i * 61 + 11) % 100) / 100 * h
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 244, 224, 0.03)' : 'rgba(18, 12, 10, 0.045)'
      ctx.fillRect(px, py, w * 0.055, h * 0.05)
    }

    // Aluminum inspection hatch & panel seams on forward fuselage nose
    ctx.strokeStyle = 'rgba(24, 18, 16, 0.46)'
    ctx.lineWidth = Math.max(1.5, w * 0.0022)
    ctx.beginPath()
    ctx.moveTo(noseEnd, 0)
    ctx.lineTo(noseEnd, h)
    ctx.moveTo(w * 0.11, bellyBand * 0.65)
    ctx.lineTo(w * 0.11, h - bellyBand * 0.65)
    ctx.stroke()

    // Fine ventilation louver slits on both forward nose sides (port y=0.26*h, starboard y=0.74*h)
    ctx.fillStyle = 'rgba(16, 14, 14, 0.56)'
    for (const cy of [h * 0.26, h * 0.74]) {
      for (let slot = 0; slot < 5; slot++) {
        ctx.fillRect(w * (0.045 + slot * 0.013), cy - h * 0.036, w * 0.005, h * 0.072)
      }
    }

    // Subtle castor-oil exhaust streaking aft of open rotary chin along belly edges
    const exhaustGrad = ctx.createLinearGradient(0, 0, w * 0.48, 0)
    exhaustGrad.addColorStop(0.0, 'rgba(24, 18, 12, 0.40)')
    exhaustGrad.addColorStop(0.45, 'rgba(30, 22, 14, 0.16)')
    exhaustGrad.addColorStop(1.0, 'rgba(30, 22, 14, 0)')
    ctx.fillStyle = exhaustGrad
    ctx.fillRect(0, 0, w * 0.48, bellyBand * 1.15)
    ctx.fillRect(0, h - bellyBand * 1.15, w * 0.48, bellyBand * 1.15)

    // Optional squadron fuselage band aft of cockpit
    if (markings.fuselageBandColor) {
      ctx.fillStyle = markings.fuselageBandColor
      ctx.fillRect(w * 0.50, bellyBand * 0.75, w * 0.09, h - bellyBand * 1.5)
      if (markings.fuselageBandColor === '#242628') {
        ctx.fillStyle = GERMAN_COLORS.crossWhite
        ctx.fillRect(w * 0.492, bellyBand * 0.75, w * 0.008, h - bellyBand * 1.5)
        ctx.fillRect(w * 0.59, bellyBand * 0.75, w * 0.008, h - bellyBand * 1.5)
      }
    }

    // Subtle longitudinal longeron fabric highlight lines along aft fuselage
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)'
    ctx.lineWidth = Math.max(1, h * 0.004)
    for (const seamY of [h * 0.135, h * 0.37, h * 0.63, h * 0.865]) {
      ctx.beginPath()
      ctx.moveTo(noseEnd, seamY)
      ctx.lineTo(w, seamY)
      ctx.stroke()
    }

    // National crosses & authentic Fok. Dr.I serial stencil on BOTH sides (upright & left-to-right!)
    const sideSpecs = [
      { cy: h * 0.75, scaleX: -1, scaleY: 1 }, // starboard (+X): nose-right -> tail-left
      { cy: h * 0.25, scaleX: 1, scaleY: -1 }, // port (-X): v runs top -> bottom on canvas
    ]
    for (const side of sideSpecs) {
      const crossSize = h * 0.155
      drawGermanCross(ctx, w * 0.66, side.cy, crossSize, crossStyle, crossStyle === 'iron-cross')

      ctx.save()
      ctx.translate(w * 0.45, side.cy + side.scaleY * (h * 0.032))
      ctx.scale(side.scaleX, side.scaleY)
      ctx.fillStyle = 'rgba(236, 228, 208, 0.88)'
      ctx.font = `bold ${Math.round(h * 0.025)}px monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('Fok. Dr.I', 0, -h * 0.015)
      ctx.fillText(markings.serialNumber, 0, h * 0.016)
      ctx.restore()
    }
  })

  const metalness = createProceduralTexture(
    highDetail ? 256 : 128,
    highDetail ? 128 : 64,
    (ctx, w, h) => {
      ctx.fillStyle = '#080808' // Matte doped linen
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = markings.cowlingAccentColor ? '#383838' : '#b8b8b8'
      ctx.fillRect(0, 0, w * 0.22, h)
    },
    { srgb: false },
  )

  return { color, metalness }
}

function buildFokkerTailplaneTexture(markings: AircraftMarkings, highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  const isStreaked = markings.streakedFinish === true && markings.id === 'jasta-19-545-17'
  return createProceduralTexture(size, size, (ctx, w, h) => {
    const halfH = h * 0.5
    // flipY = true: [0, halfH] = underside, [halfH, h] = upper surface
    paintWingSurface(ctx, 0, 0, w, halfH, markings.undersideColor, 14, false, false)
    paintWingSurface(ctx, 0, halfH, w, halfH, markings.upperColor, 14, true, isStreaked)

    if (markings.id === 'jasta-19-545-17') {
      ctx.fillStyle = GERMAN_COLORS.crossWhite
      ctx.fillRect(0, halfH + halfH * 0.36, w, halfH * 0.24)
    }
  })
}

function buildFokkerRudderTexture(markings: AircraftMarkings, highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  const crossStyle = markings.crossStyle ?? 'balkenkreuz'
  const rudderBg = markings.rudderColor ?? GERMAN_COLORS.crossWhite

  return createProceduralTexture(size, size, (ctx, w, h) => {
    ctx.fillStyle = rudderBg
    ctx.fillRect(0, 0, w, h)

    // Subtle rudder fabric rib shading
    ctx.strokeStyle = 'rgba(40, 34, 24, 0.14)'
    ctx.lineWidth = Math.max(1.5, h * 0.012)
    for (let i = 1; i <= 5; i++) {
      const y = (i / 6) * h
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    // Subtle warm linen edge weathering
    const edgeGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.2, w * 0.5, h * 0.5, w * 0.65)
    edgeGrad.addColorStop(0, 'rgba(255, 252, 240, 0)')
    edgeGrad.addColorStop(1, 'rgba(70, 56, 38, 0.16)')
    ctx.fillStyle = edgeGrad
    ctx.fillRect(0, 0, w, h)

    // Iconic black cross on the white Fokker balanced rudder
    drawGermanCross(ctx, w * 0.46, h * 0.48, w * 0.64, crossStyle, false)
  })
}

function buildFokkerCowlingTexture(markings: AircraftMarkings, highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  return createProceduralTexture(size, size, (ctx, w, h) => {
    const base = markings.cowlingAccentColor ?? GERMAN_COLORS.aluminum
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    // Subtle spun-metal circular grain & weathering streaks
    for (let y = 0; y < h; y += 3) {
      const shade = y % 6 === 0 ? 'rgba(255, 250, 240, 0.04)' : 'rgba(18, 14, 12, 0.05)'
      ctx.fillStyle = shade
      ctx.fillRect(0, y, w, 1.5)
    }

    // Subtle panel rivets along aft firewall edge
    ctx.fillStyle = 'rgba(24, 18, 16, 0.42)'
    for (let x = 8; x < w; x += 18) {
      ctx.beginPath()
      ctx.arc(x, h * 0.84, Math.max(1.2, w * 0.006), 0, Math.PI * 2)
      ctx.fill()
    }

    // Heat darkening & castor-oil mist near front opening and bottom vent
    const oilGrad = ctx.createLinearGradient(0, 0, 0, h)
    oilGrad.addColorStop(0.0, 'rgba(18, 14, 12, 0.24)')
    oilGrad.addColorStop(0.35, 'rgba(18, 14, 12, 0.04)')
    oilGrad.addColorStop(0.82, 'rgba(18, 14, 12, 0.14)')
    oilGrad.addColorStop(1.0, 'rgba(18, 14, 12, 0.30)')
    ctx.fillStyle = oilGrad
    ctx.fillRect(0, 0, w, h)
  })
}

function buildAxialPropellerTexture(highDetail: boolean): CreatedTexture {
  const width = highDetail ? 512 : 256
  const height = highDetail ? 128 : 64
  return createProceduralTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = GERMAN_COLORS.woodWalnut
    ctx.fillRect(0, 0, w, h)

    // Distinctive laminated walnut/mahogany/birch Axial propeller plies
    const stripes = [
      { y: 0.0, h: 0.16, col: '#5a2d16' },
      { y: 0.16, h: 0.16, col: '#844b24' },
      { y: 0.32, h: 0.18, col: '#482210' },
      { y: 0.50, h: 0.18, col: '#7c4420' },
      { y: 0.68, h: 0.16, col: '#4a2412' },
      { y: 0.84, h: 0.16, col: '#6e3a1b' },
    ]
    for (const s of stripes) {
      ctx.fillStyle = s.col
      ctx.fillRect(0, s.y * h, w, s.h * h)
    }

    // Subtle wood grain & brass tip sheathing near outer 12%
    ctx.fillStyle = 'rgba(204, 166, 78, 0.65)'
    ctx.fillRect(0, 0, w * 0.09, h)
    ctx.fillRect(w * 0.91, 0, w * 0.09, h)

    // Small gold-and-black Axial maker decal at mid-blade
    ctx.fillStyle = 'rgba(220, 184, 96, 0.8)'
    ctx.fillRect(w * 0.28, h * 0.36, w * 0.06, h * 0.28)
    ctx.fillRect(w * 0.66, h * 0.36, w * 0.06, h * 0.28)
  })
}

function buildPropellerBlurTexture(highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      const cx = w * 0.5
      const cy = h * 0.5
      const r = w * 0.48
      ctx.clearRect(0, 0, w, h)

      const ring = ctx.createRadialGradient(cx, cy, r * 0.10, cx, cy, r)
      ring.addColorStop(0.0, 'rgba(65, 38, 22, 0.45)')
      ring.addColorStop(0.45, 'rgba(85, 52, 28, 0.26)')
      ring.addColorStop(0.84, 'rgba(182, 146, 76, 0.22)')
      ring.addColorStop(0.96, 'rgba(205, 174, 96, 0.14)')
      ring.addColorStop(1.0, 'rgba(205, 174, 96, 0.0)')
      ctx.fillStyle = ring
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()

      // Soft twin swept motion arcs
      for (const a0 of [0, Math.PI]) {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(a0)
        ctx.fillStyle = 'rgba(54, 30, 16, 0.18)'
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.arc(0, 0, r * 0.96, -0.26, 0.26)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    },
    { alpha: true },
  )
}

function buildWheelCoverTexture(markings: AircraftMarkings, highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  return createProceduralTexture(size, size, (ctx, w, h) => {
    const cx = w * 0.5
    const cy = h * 0.5
    ctx.fillStyle = markings.wheelCoverColor
    ctx.fillRect(0, 0, w, h)

    // Subtle conical canvas shading + mud dusting near outer rim
    const grad = ctx.createRadialGradient(cx, cy, w * 0.05, cx, cy, w * 0.52)
    grad.addColorStop(0.0, 'rgba(255, 245, 225, 0.14)')
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.02)')
    grad.addColorStop(0.86, 'rgba(58, 46, 30, 0.28)')
    grad.addColorStop(1.0, 'rgba(30, 24, 18, 0.42)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // Hub access valve cutout slit
    ctx.fillStyle = 'rgba(22, 18, 16, 0.65)'
    ctx.beginPath()
    ctx.arc(cx + w * 0.19, cy + h * 0.06, w * 0.032, 0, Math.PI * 2)
    ctx.fill()
  })
}

function buildInstrumentPanelTexture(highDetail: boolean): CreatedTexture {
  const width = highDetail ? 512 : 256
  const height = highDetail ? 256 : 128
  return createProceduralTexture(width, height, (ctx, w, h) => {
    // Varnished birch plywood German cockpit dash
    ctx.fillStyle = '#5c3419'
    ctx.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(255, 224, 172, 0.06)' : 'rgba(24, 12, 6, 0.08)'
      ctx.fillRect(0, y, w, 2)
    }

    // Four German WWI cockpit dials (Tachometer, Altimeter, Compass, Oil Pulsator)
    const dials = [
      { x: 0.20, y: 0.50, r: 0.15, needle: -0.7 },
      { x: 0.44, y: 0.46, r: 0.17, needle: 0.55 },
      { x: 0.66, y: 0.50, r: 0.14, needle: -1.3 },
      { x: 0.84, y: 0.54, r: 0.11, needle: 0.2 },
    ]
    for (const d of dials) {
      const cx = w * d.x
      const cy = h * d.y
      const rad = h * d.r * 1.45
      // Brass/dark bezel
      ctx.beginPath()
      ctx.arc(cx, cy, rad * 1.12, 0, Math.PI * 2)
      ctx.fillStyle = '#2b251c'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(cx, cy, rad * 1.03, 0, Math.PI * 2)
      ctx.strokeStyle = GERMAN_COLORS.brass
      ctx.lineWidth = Math.max(1.5, h * 0.015)
      ctx.stroke()

      // Aged ivory dial face
      ctx.beginPath()
      ctx.arc(cx, cy, rad * 0.94, 0, Math.PI * 2)
      ctx.fillStyle = '#e7ddc2'
      ctx.fill()

      // Tick marks
      ctx.strokeStyle = '#23201b'
      ctx.lineWidth = Math.max(1, h * 0.008)
      for (let t = 0; t < 10; t++) {
        const a = -Math.PI * 0.8 + (t / 9) * Math.PI * 1.6
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * rad * 0.68, cy + Math.sin(a) * rad * 0.68)
        ctx.lineTo(cx + Math.cos(a) * rad * 0.88, cy + Math.sin(a) * rad * 0.88)
        ctx.stroke()
      }

      // Indicator needle
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + Math.cos(d.needle) * rad * 0.72, cy + Math.sin(d.needle) * rad * 0.72)
      ctx.strokeStyle = '#92221a'
      ctx.lineWidth = Math.max(1.5, h * 0.014)
      ctx.stroke()
    }
  })
}

function buildLeatherTexture(highDetail: boolean): CreatedTexture {
  const size = highDetail ? 256 : 128
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = GERMAN_COLORS.leather
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 420; i++) {
        const px = ((i * 89 + 11) % 251) / 251 * w
        const py = ((i * 151 + 29) % 257) / 257 * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 220, 180, 0.06)' : 'rgba(18, 10, 6, 0.14)'
        ctx.fillRect(px, py, 3, 3)
      }
    },
    { repeat: true },
  )
}

/** Generate the full procedural texture bundle for a Fokker Dr.I instance (disposable per instance). */
export function createFokkerTextureSet(
  markings: AircraftMarkings,
  detailLevel: AircraftDetailLevel,
): FokkerTextureSet {
  const high = detailLevel === 'high'
  const upperWing = buildFokkerWingTexture(markings, 'upper', high)
  const middleWing = buildFokkerWingTexture(markings, 'middle', high)
  const lowerWing = buildFokkerWingTexture(markings, 'lower', high)
  const fuselage = buildFokkerFuselageTextures(markings, high)
  const tailplane = buildFokkerTailplaneTexture(markings, high)
  const rudder = buildFokkerRudderTexture(markings, high)
  const cowling = buildFokkerCowlingTexture(markings, high)
  const propeller = buildAxialPropellerTexture(high)
  const propellerBlur = buildPropellerBlurTexture(high)
  const wheelCover = buildWheelCoverTexture(markings, high)
  const instrumentPanel = buildInstrumentPanelTexture(high)
  const leather = buildLeatherTexture(high)

  const created = [
    upperWing,
    middleWing,
    lowerWing,
    fuselage.color,
    fuselage.metalness,
    tailplane,
    rudder,
    cowling,
    propeller,
    propellerBlur,
    wheelCover,
    instrumentPanel,
    leather,
  ]
  const allTextures = created.map(c => c.texture)
  const estimatedBytes = created.reduce((sum, c) => sum + c.bytes, 0)

  return {
    upperWingMap: upperWing.texture,
    middleWingMap: middleWing.texture,
    lowerWingMap: lowerWing.texture,
    fuselageMap: fuselage.color.texture,
    fuselageMetalnessMap: fuselage.metalness.texture,
    tailplaneMap: tailplane.texture,
    rudderMap: rudder.texture,
    cowlingMap: cowling.texture,
    propellerMap: propeller.texture,
    propellerBlurMap: propellerBlur.texture,
    wheelCoverMap: wheelCover.texture,
    instrumentPanelMap: instrumentPanel.texture,
    leatherMap: leather.texture,
    allTextures,
    estimatedBytes,
    dispose() {
      for (const tex of allTextures) tex.dispose()
    },
  }
}
