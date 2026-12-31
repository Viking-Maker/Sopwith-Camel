import * as THREE from 'three'
import type { AircraftDetailLevel, AircraftMarkings, CockpitInstrumentsState } from './types.ts'

/** Roundel & rudder national colors tuned to vintage WWI aviation paintings. */
export const RAF_COLORS = {
  red: '#9f2c24',
  white: '#ede4cc',
  blue: '#1e355b',
  linenShadow: '#b9aa82',
  woodMahogany: '#5c2c15',
  woodWalnut: '#3b1c0e',
  woodSpruce: '#9b6832',
  brass: '#c7a24b',
  leather: '#452819',
  aluminum: '#b9bcc0',
  gunmetal: '#2c3035',
  rubber: '#28292b',
} as const

export interface ProceduralTextureSet {
  readonly upperWingMap: THREE.Texture
  readonly lowerWingMap: THREE.Texture
  readonly fuselageMap: THREE.Texture
  readonly fuselageMetalnessMap: THREE.Texture
  readonly tailplaneMap: THREE.Texture
  readonly rudderMap: THREE.Texture
  readonly cowlingMap: THREE.Texture
  readonly propellerMap: THREE.Texture
  readonly propellerBlurMap: THREE.Texture
  readonly spruceMap: THREE.Texture
  readonly wheelCoverMap: THREE.Texture
  readonly instrumentPanelMap: THREE.Texture
  readonly leatherMap: THREE.Texture
  readonly allTextures: readonly THREE.Texture[]
  readonly estimatedBytes: number
  updateInstrumentPanel(state: CockpitInstrumentsState): void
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
  const bytes = Math.round(width * height * 4 * 1.33) // RGBA + mipmap chain estimate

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

  // Headless Node / Vitest fallback: lightweight 2x2 DataTexture preserving nominal byte metadata
  const data = new Uint8Array([140, 130, 100, options?.alpha ? 180 : 255, 140, 130, 100, 255, 140, 130, 100, 255, 140, 130, 100, 255])
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.needsUpdate = true
  return { texture: tex, bytes: 16 }
}

/** Draw an authentic WWI RFC/RAF Type A roundel (1:3:5 red:white:blue ratio, optional thin white rim). */
function drawRafRoundel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  whiteOutline: boolean,
): void {
  ctx.save()
  if (whiteOutline) {
    ctx.beginPath()
    ctx.arc(cx, cy, radius * 1.07, 0, Math.PI * 2)
    ctx.fillStyle = RAF_COLORS.white
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = RAF_COLORS.blue
  ctx.fill()

  ctx.beginPath()
  ctx.arc(cx, cy, radius * 0.62, 0, Math.PI * 2)
  ctx.fillStyle = RAF_COLORS.white
  ctx.fill()

  ctx.beginPath()
  ctx.arc(cx, cy, radius * 0.28, 0, Math.PI * 2)
  ctx.fillStyle = RAF_COLORS.red
  ctx.fill()
  ctx.restore()
}

/** Paint subtle woven linen and rib-tape shading across a wing surface rectangle. */
function paintWingSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  ribCount: number,
  isUpperSurface: boolean,
): void {
  ctx.save()
  ctx.fillStyle = baseColor
  ctx.fillRect(x, y, w, h)

  // Chordwise subtle camber lighting gradient (brighter at leading crest, softer toward trailing edge)
  const chordGrad = ctx.createLinearGradient(x, y, x, y + h)
  if (isUpperSurface) {
    chordGrad.addColorStop(0.0, 'rgba(255, 248, 224, 0.12)')
    chordGrad.addColorStop(0.22, 'rgba(255, 248, 224, 0.08)')
    chordGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.04)')
    chordGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.16)')
  } else {
    chordGrad.addColorStop(0.0, 'rgba(90, 74, 48, 0.12)')
    chordGrad.addColorStop(0.3, 'rgba(255, 250, 232, 0.06)')
    chordGrad.addColorStop(0.8, 'rgba(85, 70, 44, 0.08)')
    chordGrad.addColorStop(1.0, 'rgba(55, 44, 28, 0.18)')
  }
  ctx.fillStyle = chordGrad
  ctx.fillRect(x, y, w, h)

  // Rib tapes and slight scalloped fabric shadows between ribs
  const step = w / ribCount
  for (let i = 0; i <= ribCount; i++) {
    const rx = x + i * step
    // Soft shadow flanking rib tape
    const ribGrad = ctx.createLinearGradient(rx - step * 0.25, 0, rx + step * 0.25, 0)
    ribGrad.addColorStop(0, 'rgba(0, 0, 0, 0)')
    ribGrad.addColorStop(0.35, isUpperSurface ? 'rgba(0, 0, 0, 0.14)' : 'rgba(72, 58, 34, 0.18)')
    ribGrad.addColorStop(0.5, isUpperSurface ? 'rgba(255, 245, 215, 0.14)' : 'rgba(255, 250, 232, 0.20)')
    ribGrad.addColorStop(0.65, isUpperSurface ? 'rgba(0, 0, 0, 0.14)' : 'rgba(72, 58, 34, 0.18)')
    ribGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = ribGrad
    ctx.fillRect(rx - step * 0.25, y, step * 0.5, h)

    // Subtle linen rib-stitching highlights visible overhead from the cockpit
    if (!isUpperSurface && i < ribCount) {
      ctx.fillStyle = 'rgba(248, 240, 214, 0.22)'
      for (let s = 1; s < 10; s++) {
        ctx.fillRect(rx - 0.8, y + (s / 10) * h, 1.6, 2.2)
      }
    }
  }

  // Faint main spar lines (front spar ~18% chord, rear spar ~68% chord)
  ctx.fillStyle = isUpperSurface ? 'rgba(255, 246, 220, 0.06)' : 'rgba(80, 62, 34, 0.10)'
  ctx.fillRect(x, y + h * 0.17, w, h * 0.035)
  ctx.fillRect(x, y + h * 0.67, w, h * 0.03)

  // Subtle fabric weave speckles (deterministic pseudo-random)
  ctx.fillStyle = isUpperSurface ? 'rgba(20, 18, 12, 0.05)' : 'rgba(110, 92, 60, 0.05)'
  for (let i = 0; i < 420; i++) {
    const px = x + ((i * 73 + 19) % 997) / 997 * w
    const py = y + ((i * 151 + 43) % 991) / 991 * h
    ctx.fillRect(px, py, 2, 1.5)
  }

  // Center castor-oil exhaust weathering streak on underside
  if (!isUpperSurface) {
    const oilGrad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.15, h * 0.05, x + w * 0.5, y + h * 0.45, w * 0.12)
    oilGrad.addColorStop(0, 'rgba(62, 46, 28, 0.24)')
    oilGrad.addColorStop(1, 'rgba(62, 46, 28, 0)')
    ctx.fillStyle = oilGrad
    ctx.fillRect(x + w * 0.35, y, w * 0.3, h)
  }
  ctx.restore()
}

/**
 * Create the upper or lower wing UV atlas texture.
 * UV layout:
 * - u in [0, 1]: span from left wingtip (-X) to right wingtip (+X)
 * - v in [0, 0.5]: upper surface (v=0 leading edge, v=0.5 trailing edge -> canvas y in [0.5*H, H] because flipY=true)
 * - v in [0.5, 1.0]: lower surface (v=0.5 leading edge, v=1.0 trailing edge -> canvas y in [0, 0.5*H])
 */
function buildWingTexture(
  width: number,
  height: number,
  markings: AircraftMarkings,
  isUpperWing: boolean,
): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    const halfH = h / 2
    // Remember CanvasTexture has flipY = true:
    // canvas top half [0 .. halfH] maps to v in [0.5 .. 1.0] (LOWER surface)
    // canvas bottom half [halfH .. h] maps to v in [0.0 .. 0.5] (UPPER surface)
    paintWingSurface(ctx, 0, 0, w, halfH, markings.undersideColor, 26, false)
    paintWingSurface(ctx, 0, halfH, w, halfH, markings.upperColor, 26, true)

    // Aspect ratio of one wing half in world space: span 8.53 m, chord 1.37 m.
    // A 1.24 m diameter roundel spans 1.24/8.53 = 0.145 of u, and 1.24/1.37 = 0.905 of chord (v-half).
    const rx = (1.20 / 8.53) * 0.5 * w
    const ry = (1.20 / 1.37) * 0.5 * halfH
    const leftU = 0.145
    const rightU = 1 - leftU

    const drawEllipticalRoundel = (cx: number, cy: number, whiteBorder: boolean) => {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(rx / ry, 1)
      drawRafRoundel(ctx, 0, 0, ry, whiteBorder)
      ctx.restore()
    }

    if (isUpperWing) {
      // Upper wing carries roundels on TOP surface (canvas bottom half)
      const topCy = halfH + halfH * 0.52
      drawEllipticalRoundel(w * leftU, topCy, true)
      drawEllipticalRoundel(w * rightU, topCy, true)
    } else {
      // Lower wing carries roundels on UNDERSIDE (canvas top half)
      const botCy = halfH * 0.48
      drawEllipticalRoundel(w * leftU, botCy, false)
      drawEllipticalRoundel(w * rightU, botCy, false)
    }

    // Crisp dark line marking the aileron hinge seams (outboard trailing ~26% chord)
    ctx.strokeStyle = 'rgba(20, 18, 12, 0.35)'
    ctx.lineWidth = Math.max(1, h / 256)
    const aileronInnerU = 0.25
    // Upper surface hinge (v ≈ 0.37 -> canvas y = halfH + 0.26*halfH from trailing edge = halfH + 0.74*halfH? Wait: v=0.5 is leading or trailing!)
    // Let's keep geometry UV consistent: v=0 -> trailing edge of upper surface, v=0.5 -> leading edge; v=0.5 -> leading edge of lower, v=1 -> trailing edge of lower.
    // In canvas (flipY=true): y=h is v=0 (upper trailing), y=halfH is v=0.5 (leading), y=0 is v=1 (lower trailing).
    const upperHingeY = h - halfH * 0.26
    const lowerHingeY = halfH * 0.26
    ctx.beginPath()
    ctx.moveTo(w * 0.02, upperHingeY)
    ctx.lineTo(w * aileronInnerU, upperHingeY)
    ctx.moveTo(w * (1 - aileronInnerU), upperHingeY)
    ctx.lineTo(w * 0.98, upperHingeY)
    ctx.moveTo(w * 0.02, lowerHingeY)
    ctx.lineTo(w * aileronInnerU, lowerHingeY)
    ctx.moveTo(w * (1 - aileronInnerU), lowerHingeY)
    ctx.lineTo(w * 0.98, lowerHingeY)
    ctx.stroke()
  })
}

/**
 * Create the fuselage wrap texture.
 * UV layout:
 * - u in [0, 1]: z station from firewall/nose (u=0) to tail sternpost (u=1)
 * - v in [0, 1]: circumference around fuselage:
 *   v=0.0 & 1.0 = belly centerline (canvas y=H and y=0)
 *   v=0.25 = starboard (+X) side center (canvas y=0.75*H)
 *   v=0.50 = dorsal spine top (canvas y=0.50*H)
 *   v=0.75 = port (-X) side center (canvas y=0.25*H)
 */
function buildFuselageTexture(width: number, height: number, markings: AircraftMarkings): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    // Base PC10 olive-brown across whole fuselage
    ctx.fillStyle = markings.upperColor
    ctx.fillRect(0, 0, w, h)

    // Clear-doped linen underside belly (near v=0 [y=h] and v=1 [y=0])
    const bellyBand = h * 0.13
    ctx.fillStyle = markings.undersideColor
    ctx.fillRect(0, 0, w, bellyBand)
    ctx.fillRect(0, h - bellyBand, w, bellyBand)

    // Soft castor-oil staining under forward belly
    const oilGrad = ctx.createLinearGradient(0, 0, w * 0.55, 0)
    oilGrad.addColorStop(0, 'rgba(42, 32, 20, 0.42)')
    oilGrad.addColorStop(0.5, 'rgba(42, 32, 20, 0.14)')
    oilGrad.addColorStop(1, 'rgba(42, 32, 20, 0)')
    ctx.fillStyle = oilGrad
    ctx.fillRect(0, 0, w * 0.55, bellyBand)
    ctx.fillRect(0, h - bellyBand, w * 0.55, bellyBand)

    // Subtle longitudinal stringer & longeron highlights along rear fuselage fabric
    const longeronYs = [h * 0.13, h * 0.36, h * 0.64, h * 0.87]
    for (const ly of longeronYs) {
      const grad = ctx.createLinearGradient(0, ly - 5, 0, ly + 5)
      grad.addColorStop(0, 'rgba(0,0,0,0)')
      grad.addColorStop(0.5, 'rgba(255,244,214,0.12)')
      grad.addColorStop(1, 'rgba(0,0,0,0.14)')
      ctx.fillStyle = grad
      ctx.fillRect(w * 0.26, ly - 5, w * 0.74, 10)
    }

    // Forward weathered brushed-aluminum side & top panels (from firewall u=0 to cockpit front u≈0.255)
    const metalEnd = w * 0.255
    const metalGrad = ctx.createLinearGradient(0, 0, metalEnd, 0)
    metalGrad.addColorStop(0, '#aeb4ba')
    metalGrad.addColorStop(0.55, '#9ca2a8')
    metalGrad.addColorStop(1, '#8c9298')
    ctx.fillStyle = metalGrad
    ctx.fillRect(0, bellyBand * 0.72, metalEnd, h - bellyBand * 1.44)

    // Subtle brushed-metal streaks and engine-bay cooling louvers on both sides
    for (let i = 0; i < 64; i++) {
      const y = bellyBand * 0.75 + (i / 64) * (h - bellyBand * 1.5)
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.075)' : 'rgba(20,24,28,0.075)'
      ctx.fillRect(0, y, metalEnd, 1.3)
    }

    // Subtle dorsal decking seam lines, gun-bay fasteners & faint cordite/oil patina visible from cockpit
    const dorsalMid = h * 0.5
    ctx.strokeStyle = 'rgba(34, 38, 42, 0.34)'
    ctx.lineWidth = Math.max(1, h / 320)
    for (const offset of [-h * 0.085, h * 0.085]) {
      ctx.beginPath()
      ctx.moveTo(0, dorsalMid + offset)
      ctx.lineTo(metalEnd, dorsalMid + offset)
      ctx.stroke()
      ctx.fillStyle = 'rgba(28, 32, 36, 0.42)'
      for (let x = 8; x < metalEnd - 6; x += Math.max(10, metalEnd / 18)) {
        ctx.beginPath()
        ctx.arc(x, dorsalMid + offset + (offset > 0 ? -3 : 3), 1.15, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    const dorsalPatina = ctx.createLinearGradient(0, dorsalMid - h * 0.09, 0, dorsalMid + h * 0.09)
    dorsalPatina.addColorStop(0, 'rgba(38, 30, 20, 0)')
    dorsalPatina.addColorStop(0.5, 'rgba(38, 30, 20, 0.14)')
    dorsalPatina.addColorStop(1, 'rgba(38, 30, 20, 0)')
    ctx.fillStyle = dorsalPatina
    ctx.fillRect(0, dorsalMid - h * 0.09, metalEnd, h * 0.18)

    // Louvered inspection vents on starboard and port forward nose panels
    for (const cy of [h * 0.74, h * 0.26]) {
      for (let slot = 0; slot < 6; slot++) {
        const sx = w * 0.045 + slot * (w * 0.014)
        ctx.fillStyle = 'rgba(28, 30, 34, 0.55)'
        ctx.fillRect(sx, cy - h * 0.045, w * 0.005, h * 0.09)
        ctx.fillStyle = 'rgba(240, 244, 248, 0.28)'
        ctx.fillRect(sx + w * 0.005, cy - h * 0.045, w * 0.003, h * 0.09)
      }
    }

    // Panel seam lines & rivets on forward aluminum decking
    ctx.strokeStyle = 'rgba(30, 34, 38, 0.45)'
    ctx.lineWidth = Math.max(1.2, h / 240)
    ctx.beginPath()
    ctx.moveTo(metalEnd, 0)
    ctx.lineTo(metalEnd, h)
    ctx.moveTo(metalEnd * 0.54, bellyBand * 0.7)
    ctx.lineTo(metalEnd * 0.54, h - bellyBand * 0.7)
    ctx.stroke()

    ctx.fillStyle = 'rgba(28, 32, 36, 0.45)'
    for (let y = bellyBand; y < h - bellyBand; y += h / 28) {
      ctx.beginPath()
      ctx.arc(metalEnd - 4, y, 1.4, 0, Math.PI * 2)
      ctx.fill()
    }

    // Fabric lacing cord pattern right behind the metal panel
    ctx.strokeStyle = 'rgba(225, 212, 180, 0.30)'
    ctx.lineWidth = 1
    for (let y = bellyBand; y < h - bellyBand; y += h / 32) {
      ctx.beginPath()
      ctx.moveTo(metalEnd + 3, y)
      ctx.lineTo(metalEnd + 9, y + h / 64)
      ctx.moveTo(metalEnd + 9, y)
      ctx.lineTo(metalEnd + 3, y + h / 64)
      ctx.stroke()
    }

    // Plywood cockpit side framing (u=0.255..0.41) slightly smoother PC10
    ctx.fillStyle = 'rgba(20, 18, 10, 0.08)'
    ctx.fillRect(metalEnd, bellyBand, w * 0.14, h - bellyBand * 2)

    // Optional squadron identification band behind cockpit (u ≈ 0.445..0.495)
    if (markings.fuselageBandColor) {
      ctx.fillStyle = markings.fuselageBandColor
      ctx.fillRect(w * 0.445, bellyBand * 0.9, w * 0.048, h - bellyBand * 1.8)
    }

    // Fuselage side markings (starboard +X needs horizontal flip because u runs nose-right -> tail-left;
    // port -X needs vertical flip because v runs top -> bottom on canvas y=0.5H -> 0)
    const sideSpecs = [
      { cy: h * 0.75, scaleX: -1, scaleY: 1 }, // starboard (+X)
      { cy: h * 0.25, scaleX: 1, scaleY: -1 }, // port (-X)
    ]

    for (const side of sideSpecs) {
      // Fuselage roundel centered at u ≈ 0.61 (halfway between cockpit and tail)
      const roundelX = w * 0.615
      const rx = w * 0.066
      const ry = h * 0.090
      ctx.save()
      ctx.translate(roundelX, side.cy)
      ctx.scale(rx / ry, 1)
      drawRafRoundel(ctx, 0, 0, ry, true)
      ctx.restore()

      // Squadron code letter ahead of roundel (u ≈ 0.525, cleanly clear of white band)
      ctx.save()
      ctx.translate(w * 0.525, side.cy)
      ctx.scale(side.scaleX, side.scaleY)
      ctx.fillStyle = RAF_COLORS.white
      ctx.font = `bold ${Math.round(h * 0.125)}px Georgia, serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(markings.codeLetter, 0, 0)
      ctx.restore()

      // Serial number stencil aft of roundel (u ≈ 0.77)
      ctx.save()
      ctx.translate(w * 0.77, side.cy)
      ctx.scale(side.scaleX, side.scaleY)
      ctx.fillStyle = RAF_COLORS.white
      ctx.font = `bold ${Math.round(h * 0.052)}px monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(markings.serialNumber, 0, 0)
      ctx.restore()
    }
  })
}

/** Create linear metalness map for fuselage: metallic forward aluminum panels, matte fabric rear. */
function buildFuselageMetalnessTexture(): CreatedTexture {
  return createProceduralTexture(
    128,
    64,
    (ctx, w, h) => {
      // Rear fabric: matte (very low metalness)
      ctx.fillStyle = '#0c0c0c'
      ctx.fillRect(0, 0, w, h)
      // Forward spun/sheet aluminum side & top panels: brushed metal
      const bellyBand = h * 0.10
      ctx.fillStyle = '#c4c4c4'
      ctx.fillRect(0, bellyBand, w * 0.255, h - bellyBand * 2)
    },
    { srgb: false },
  )
}

/** Create tailplane/elevator texture (PC10 upper half, CDL lower half, subtle ribs). */
function buildTailplaneTexture(width: number, height: number, markings: AircraftMarkings): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    const halfH = h / 2
    paintWingSurface(ctx, 0, 0, w, halfH, markings.undersideColor, 10, false)
    paintWingSurface(ctx, 0, halfH, w, halfH, markings.upperColor, 10, true)
  })
}

/**
 * Create the WWI RFC/RAF rudder stripe texture.
 * Historical 1917–1918 British RFC/RAF order:
 * Blue forward (hinge line, u=0), White middle, Red aft (trailing edge, u=1).
 */
function buildRudderTexture(width: number, height: number): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    const third = w / 3
    ctx.fillStyle = RAF_COLORS.blue
    ctx.fillRect(0, 0, third + 1, h)
    ctx.fillStyle = RAF_COLORS.white
    ctx.fillRect(third, 0, third + 1, h)
    ctx.fillStyle = RAF_COLORS.red
    ctx.fillRect(third * 2, 0, third + 1, h)

    // Subtle horizontal rib tapes across the rudder fabric
    for (let i = 1; i <= 5; i++) {
      const ry = (h * i) / 6
      ctx.fillStyle = 'rgba(0, 0, 0, 0.11)'
      ctx.fillRect(0, ry - 2, w, 4)
      ctx.fillStyle = 'rgba(255, 250, 235, 0.10)'
      ctx.fillRect(0, ry - 1, w, 2)
    }
  })
}

/** Create weathered spun aluminum cowling texture with rivet seams and exhaust grime. */
function buildCowlingTexture(width: number, height: number, markings: AircraftMarkings): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, 0, h)
    base.addColorStop(0, '#cfd3d7')
    base.addColorStop(0.5, '#b4b9be')
    base.addColorStop(1, '#9ca2a8')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    // Optional squadron nose accent band
    if (markings.cowlingAccentColor) {
      ctx.fillStyle = markings.cowlingAccentColor
      ctx.globalAlpha = 0.88
      ctx.fillRect(0, 0, w, h * 0.42)
      ctx.globalAlpha = 1
    }

    // Fine spun-metal brush streaks
    for (let i = 0; i < 90; i++) {
      const y = (i / 90) * h
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(20,24,28,0.06)'
      ctx.fillRect(0, y, w, 1.5)
    }

    // Rivet row along rear lip
    ctx.fillStyle = 'rgba(30, 34, 38, 0.45)'
    for (let i = 0; i < 32; i++) {
      const x = (i + 0.5) * (w / 32)
      ctx.beginPath()
      ctx.arc(x, h * 0.86, Math.max(1.2, w / 220), 0, Math.PI * 2)
      ctx.fill()
    }

    // Oil & exhaust weathering along underside
    const grime = ctx.createLinearGradient(0, h * 0.55, 0, h)
    grime.addColorStop(0, 'rgba(35, 26, 16, 0)')
    grime.addColorStop(1, 'rgba(35, 26, 16, 0.30)')
    ctx.fillStyle = grime
    ctx.fillRect(0, h * 0.55, w, h * 0.45)
  })
}

/** Create laminated polished mahogany propeller blade texture with brass tips. */
function buildPropellerTexture(width: number, height: number): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = RAF_COLORS.woodMahogany
    ctx.fillRect(0, 0, w, h)

    // Laminated dark/light mahogany plies along blade length
    const plies = 9
    for (let i = 0; i < plies; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(42, 18, 8, 0.42)' : 'rgba(176, 108, 52, 0.25)'
      const y = (i / plies) * h
      ctx.fillRect(0, y, w, h / plies * 0.55)
    }

    // Fine wood grain lines
    ctx.strokeStyle = 'rgba(30, 14, 6, 0.22)'
    ctx.lineWidth = 1
    for (let i = 0; i < 36; i++) {
      const y = (i / 36) * h
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(w * 0.3, y + 3, w * 0.7, y - 3, w, y)
      ctx.stroke()
    }

    // Brass protective sheathing near the outer blade tips (u > 0.80)
    const tipGrad = ctx.createLinearGradient(w * 0.78, 0, w, 0)
    tipGrad.addColorStop(0, '#a68238')
    tipGrad.addColorStop(0.5, '#d9b85c')
    tipGrad.addColorStop(1, '#9a742e')
    ctx.fillStyle = tipGrad
    ctx.fillRect(w * 0.80, 0, w * 0.20, h)

    // Rivets along brass tip border
    ctx.fillStyle = 'rgba(40, 28, 12, 0.5)'
    for (let i = 1; i < 7; i++) {
      ctx.beginPath()
      ctx.arc(w * 0.82, (h * i) / 7, 2, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

/** Create translucent radial motion-blur disc texture for spinning propeller visuals. */
function buildPropellerBlurTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      const cx = w / 2
      const cy = h / 2
      const r = w * 0.48

      // Subtle translucent disc sweep
      const radial = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r)
      radial.addColorStop(0.0, 'rgba(48, 28, 16, 0.0)')
      radial.addColorStop(0.18, 'rgba(72, 42, 22, 0.20)')
      radial.addColorStop(0.75, 'rgba(92, 54, 28, 0.14)')
      radial.addColorStop(0.84, 'rgba(218, 184, 92, 0.34)') // brass tip ring!
      radial.addColorStop(0.96, 'rgba(218, 184, 92, 0.22)')
      radial.addColorStop(1.0, 'rgba(218, 184, 92, 0.0)')
      ctx.fillStyle = radial
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()

      // Two opposite denser motion-blur wedges for the two blades
      for (let b = 0; b < 2; b++) {
        const start = b * Math.PI - 0.35
        const end = b * Math.PI + 0.35
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.arc(cx, cy, r * 0.98, start, end)
        ctx.closePath()
        const wedgeGrad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r)
        wedgeGrad.addColorStop(0, 'rgba(65, 36, 18, 0.36)')
        wedgeGrad.addColorStop(0.78, 'rgba(76, 44, 22, 0.24)')
        wedgeGrad.addColorStop(0.85, 'rgba(220, 188, 96, 0.46)')
        wedgeGrad.addColorStop(1, 'rgba(220, 188, 96, 0)')
        ctx.fillStyle = wedgeGrad
        ctx.fill()
        ctx.restore()
      }
    },
    { alpha: true },
  )
}

/** Create fine-grained varnished Sitka spruce texture for interplane, cabane and landing-gear struts. */
function buildSpruceTexture(width: number, height: number): CreatedTexture {
  return createProceduralTexture(
    width,
    height,
    (ctx, w, h) => {
      const base = ctx.createLinearGradient(0, 0, w, 0)
      base.addColorStop(0, '#8d5b28')
      base.addColorStop(0.35, '#a87036')
      base.addColorStop(0.7, '#96612d')
      base.addColorStop(1, '#7f5022')
      ctx.fillStyle = base
      ctx.fillRect(0, 0, w, h)
      // Fine straight Sitka spruce grain fibers
      for (let i = 0; i < 64; i++) {
        const x = (i / 64) * w
        const alpha = 0.08 + ((i * 37) % 11) / 100
        ctx.fillStyle = i % 2 === 0 ? `rgba(58, 31, 10, ${alpha})` : `rgba(238, 198, 128, ${alpha * 0.85})`
        ctx.fillRect(x, 0, Math.max(1, w / 80), h)
      }
      // Subtle transverse medullary sheen variation
      const sheen = ctx.createLinearGradient(0, 0, 0, h)
      sheen.addColorStop(0, 'rgba(255, 226, 168, 0.08)')
      sheen.addColorStop(0.5, 'rgba(0, 0, 0, 0.06)')
      sheen.addColorStop(1, 'rgba(255, 226, 168, 0.08)')
      ctx.fillStyle = sheen
      ctx.fillRect(0, 0, w, h)
    },
    { repeat: true },
  )
}

/** Create fabric-covered Palmer wheel disc texture with conical depth and inflation valve slit. */
function buildWheelCoverTexture(size: number, markings: AircraftMarkings): CreatedTexture {
  return createProceduralTexture(size, size, (ctx, w, h) => {
    const cx = w / 2
    const cy = h / 2
    const r = w * 0.49
    ctx.fillStyle = markings.wheelCoverColor
    ctx.fillRect(0, 0, w, h)

    // Conical fabric highlight / shadow
    const cone = ctx.createRadialGradient(cx - r * 0.15, cy - r * 0.15, r * 0.05, cx, cy, r)
    cone.addColorStop(0, 'rgba(255, 248, 226, 0.18)')
    cone.addColorStop(0.65, 'rgba(0, 0, 0, 0.05)')
    cone.addColorStop(1, 'rgba(0, 0, 0, 0.34)')
    ctx.fillStyle = cone
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()

    // Subtle rim ring
    ctx.strokeStyle = 'rgba(24, 22, 18, 0.45)'
    ctx.lineWidth = Math.max(2, w / 48)
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2)
    ctx.stroke()

    // Brass axle hub cap
    ctx.fillStyle = '#303236'
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = RAF_COLORS.brass
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.08, 0, Math.PI * 2)
    ctx.fill()

    // Inflation valve access flap
    ctx.fillStyle = 'rgba(24, 20, 14, 0.55)'
    ctx.fillRect(cx - r * 0.05, cy + r * 0.48, r * 0.1, r * 0.18)
  })
}

const DEFAULT_INSTRUMENTS: CockpitInstrumentsState = {
  airspeedMps: 40,
  altitudeMeters: 300,
  rpm: 1150,
  headingDeg: 0,
  oilPressure: 0.85,
}

interface DynamicInstrumentPanel extends CreatedTexture {
  update(state: CockpitInstrumentsState): void
}

/** Draw the varnished WWI mahogany instrument panel with 5 live analog RFC gauges. */
function drawInstrumentPanel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: CockpitInstrumentsState,
): void {
  // Varnished mahogany dashboard base with subtle warm center polish
  const wood = ctx.createLinearGradient(0, 0, 0, h)
  wood.addColorStop(0, '#6a391c')
  wood.addColorStop(0.45, '#4e2813')
  wood.addColorStop(1, '#2f1609')
  ctx.fillStyle = wood
  ctx.fillRect(0, 0, w, h)

  // Fine horizontal mahogany wood grain & subtle figure
  for (let i = 0; i < 40; i++) {
    const gy = (i / 40) * h
    ctx.fillStyle = i % 3 === 0 ? 'rgba(20, 8, 3, 0.24)' : i % 3 === 1 ? 'rgba(148, 86, 40, 0.11)' : 'rgba(60, 28, 12, 0.14)'
    ctx.fillRect(0, gy, w, Math.max(1.2, h / 48))
  }

  // Darkened bevel border, fine gold chamfer line & four slotted brass corner mounting screws
  const borderW = Math.max(2, h * 0.025)
  ctx.strokeStyle = 'rgba(18, 8, 3, 0.72)'
  ctx.lineWidth = borderW
  ctx.strokeRect(borderW * 0.5, borderW * 0.5, w - borderW, h - borderW)

  ctx.strokeStyle = 'rgba(199, 162, 75, 0.28)'
  ctx.lineWidth = Math.max(1, h * 0.008)
  const inset = borderW * 1.15
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)

  const screwInsetX = w * 0.036
  const screwInsetY = h * 0.085
  const screwR = Math.max(2, h * 0.024)
  for (const [sx, sy] of [
    [screwInsetX, screwInsetY],
    [w - screwInsetX, screwInsetY],
    [screwInsetX, h - screwInsetY],
    [w - screwInsetX, h - screwInsetY],
  ] as const) {
    ctx.beginPath()
    ctx.arc(sx, sy, screwR * 1.28, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(14, 7, 3, 0.55)'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(sx, sy, screwR, 0, Math.PI * 2)
    ctx.fillStyle = RAF_COLORS.brass
    ctx.fill()
    ctx.strokeStyle = '#3d2c12'
    ctx.lineWidth = Math.max(1, screwR * 0.32)
    ctx.beginPath()
    ctx.moveTo(sx - screwR * 0.7, sy - screwR * 0.3)
    ctx.lineTo(sx + screwR * 0.7, sy + screwR * 0.3)
    ctx.stroke()
  }

  // Small riveted brass engine/maker placard on lower-right corner
  {
    const pw = w * 0.21
    const ph = h * 0.115
    const px = w * 0.71
    const py = h * 0.805
    const pg = ctx.createLinearGradient(px, py, px, py + ph)
    pg.addColorStop(0, '#d8b768')
    pg.addColorStop(1, '#8c6927')
    ctx.fillStyle = 'rgba(12, 6, 3, 0.5)'
    ctx.fillRect(px + 1, py + 1.5, pw, ph)
    ctx.fillStyle = pg
    ctx.fillRect(px, py, pw, ph)
    ctx.strokeStyle = '#38250e'
    ctx.lineWidth = Math.max(1, h * 0.006)
    ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1)
    ctx.fillStyle = '#241809'
    ctx.font = `700 ${Math.max(6, Math.round(ph * 0.34))}px Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('CLERGET 9B', px + pw * 0.5, py + ph * 0.36)
    ctx.font = `600 ${Math.max(5, Math.round(ph * 0.26))}px Georgia, serif`
    ctx.fillText('130 HP · F.1', px + pw * 0.5, py + ph * 0.71)
  }

  const drawBezelAndFace = (gx: number, gy: number, gr: number, darkFace: boolean) => {
    // Drop shadow recess
    ctx.beginPath()
    ctx.arc(gx, gy + gr * 0.05, gr * 1.05, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(10, 5, 2, 0.62)'
    ctx.fill()

    // Stepped brass bezel
    const bezelGrad = ctx.createLinearGradient(gx - gr, gy - gr, gx + gr, gy + gr)
    bezelGrad.addColorStop(0, '#ecd084')
    bezelGrad.addColorStop(0.45, RAF_COLORS.brass)
    bezelGrad.addColorStop(1, '#6f511c')
    ctx.beginPath()
    ctx.arc(gx, gy, gr, 0, Math.PI * 2)
    ctx.fillStyle = bezelGrad
    ctx.fill()

    // Tiny bezel mounting screws at 60° intervals on high-res panel
    if (gr >= 36) {
      ctx.fillStyle = '#3d2b10'
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.25
        ctx.beginPath()
        ctx.arc(gx + Math.cos(a) * gr * 0.935, gy + Math.sin(a) * gr * 0.935, Math.max(1.1, gr * 0.025), 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Inner bevel ring
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.875, 0, Math.PI * 2)
    ctx.fillStyle = '#241c13'
    ctx.fill()

    // Dial face with soft inner vignette
    const faceGrad = ctx.createRadialGradient(gx, gy - gr * 0.12, gr * 0.1, gx, gy, gr * 0.84)
    if (darkFace) {
      faceGrad.addColorStop(0, '#222628')
      faceGrad.addColorStop(1, '#121517')
    } else {
      faceGrad.addColorStop(0, '#f5ecd7')
      faceGrad.addColorStop(1, '#ddd0b0')
    }
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.83, 0, Math.PI * 2)
    ctx.fillStyle = faceGrad
    ctx.fill()
  }

  const drawGlassSheen = (gx: number, gy: number, gr: number) => {
    ctx.save()
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.82, 0, Math.PI * 2)
    ctx.clip()
    const sheen = ctx.createLinearGradient(gx - gr * 0.7, gy - gr * 0.7, gx + gr * 0.5, gy + gr * 0.5)
    sheen.addColorStop(0, 'rgba(255, 252, 240, 0.14)')
    sheen.addColorStop(0.32, 'rgba(255, 252, 240, 0.03)')
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)')
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.08)')
    ctx.fillStyle = sheen
    ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2)
    ctx.restore()
  }

  const drawNeedle = (gx: number, gy: number, gr: number, angleRad: number, color: string, lengthRatio = 0.68, widthRatio = 0.085) => {
    ctx.save()
    ctx.translate(gx, gy)
    ctx.rotate(angleRad)
    ctx.fillStyle = color
    const tip = gr * lengthRatio
    const tail = gr * 0.22
    const halfW = Math.max(1.1, gr * widthRatio * 0.55)
    ctx.beginPath()
    ctx.moveTo(tip, 0)
    ctx.lineTo(-tail, -halfW)
    ctx.lineTo(-tail, halfW)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  const drawHubCap = (gx: number, gy: number, gr: number) => {
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.13, 0, Math.PI * 2)
    ctx.fillStyle = RAF_COLORS.brass
    ctx.fill()
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.06, 0, Math.PI * 2)
    ctx.fillStyle = '#3a2b12'
    ctx.fill()
  }

  const drawStandardGauge = (
    gx: number,
    gy: number,
    gr: number,
    normValue: number,
    darkFace: boolean,
    label: string,
    majorTicks: number,
    opts?: {
      subLabel?: string
      numerals?: readonly string[]
      redLowZone?: boolean
      amberMidZone?: boolean
      redHighStart?: number
    },
  ) => {
    drawBezelAndFace(gx, gy, gr, darkFace)

    const startA = Math.PI * 0.75 // 7:30 o'clock
    const sweepA = Math.PI * 1.50 // 270 deg clockwise sweep

    if (opts?.redLowZone) {
      ctx.beginPath()
      ctx.arc(gx, gy, gr * 0.72, startA, startA + sweepA * 0.28)
      ctx.strokeStyle = '#c43b2b'
      ctx.lineWidth = Math.max(2, gr * 0.10)
      ctx.stroke()
    }
    if (opts?.amberMidZone) {
      ctx.beginPath()
      ctx.arc(gx, gy, gr * 0.72, startA + sweepA * 0.28, startA + sweepA * 0.42)
      ctx.strokeStyle = '#d49a33'
      ctx.lineWidth = Math.max(2, gr * 0.085)
      ctx.stroke()
    }
    if (opts?.redHighStart !== undefined) {
      ctx.beginPath()
      ctx.arc(gx, gy, gr * 0.72, startA + sweepA * opts.redHighStart, startA + sweepA)
      ctx.strokeStyle = '#c43b2b'
      ctx.lineWidth = Math.max(2, gr * 0.095)
      ctx.stroke()
    }

    const ink = darkFace ? '#efe6cf' : '#1d1a16'
    ctx.strokeStyle = ink
    // Minor ticks between each major interval
    const minorTotal = majorTicks * 2
    for (let m = 0; m <= minorTotal; m++) {
      if (m % 2 === 0) continue
      const a = startA + (m / minorTotal) * sweepA
      ctx.lineWidth = Math.max(0.8, gr * 0.032)
      ctx.beginPath()
      ctx.moveTo(gx + Math.cos(a) * gr * 0.67, gy + Math.sin(a) * gr * 0.67)
      ctx.lineTo(gx + Math.cos(a) * gr * 0.78, gy + Math.sin(a) * gr * 0.78)
      ctx.stroke()
    }
    for (let t = 0; t <= majorTicks; t++) {
      const a = startA + (t / majorTicks) * sweepA
      ctx.lineWidth = Math.max(1.2, gr * 0.062)
      ctx.beginPath()
      ctx.moveTo(gx + Math.cos(a) * gr * 0.59, gy + Math.sin(a) * gr * 0.59)
      ctx.lineTo(gx + Math.cos(a) * gr * 0.79, gy + Math.sin(a) * gr * 0.79)
      ctx.stroke()

      if (opts?.numerals && opts.numerals[t] !== undefined && gr >= 34) {
        ctx.fillStyle = ink
        ctx.font = `700 ${Math.max(7, Math.round(gr * 0.165))}px Georgia, serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(opts.numerals[t]!, gx + Math.cos(a) * gr * 0.44, gy + Math.sin(a) * gr * 0.44)
      }
    }

    // Crisp vintage dial title & optional scale sub-label
    ctx.fillStyle = ink
    ctx.font = `700 ${Math.max(7, Math.round(gr * 0.22))}px Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, gx, gy + gr * (opts?.subLabel ? 0.34 : 0.40))
    if (opts?.subLabel && gr >= 34) {
      ctx.fillStyle = darkFace ? 'rgba(239, 230, 207, 0.72)' : 'rgba(29, 26, 22, 0.68)'
      ctx.font = `600 ${Math.max(6, Math.round(gr * 0.12))}px Georgia, serif`
      ctx.fillText(opts.subLabel, gx, gy + gr * 0.53)
    }

    const clamped = Math.max(0, Math.min(1, normValue))
    const angle = startA + clamped * sweepA
    drawNeedle(gx, gy, gr, angle, darkFace ? '#f7f0db' : '#a8291f')
    drawHubCap(gx, gy, gr)
    drawGlassSheen(gx, gy, gr)
  }

  // 1. Airspeed Indicator (0–140 MPH) — left
  const mph = Math.max(0, state.airspeedMps * 2.23694)
  drawStandardGauge(w * 0.16, h * 0.44, h * 0.28, mph / 140, true, 'MPH', 7, {
    numerals: ['0', '20', '40', '60', '80', '100', '120', '140'],
    redHighStart: 120 / 140,
  })

  // 2. Altimeter (0–10,000 ft; long hand = 1,000 ft/rev, short hand = 10,000 ft/rev) — center-left
  const altFt = Math.max(0, state.altitudeMeters * 3.28084)
  {
    const gx = w * 0.37
    const gy = h * 0.36
    const gr = h * 0.29
    drawBezelAndFace(gx, gy, gr, true)
    ctx.strokeStyle = '#efe6cf'
    for (let m = 0; m < 20; m++) {
      const a = -Math.PI * 0.5 + (m / 20) * Math.PI * 2
      const isMajor = m % 2 === 0
      ctx.lineWidth = Math.max(isMajor ? 1.2 : 0.8, gr * (isMajor ? 0.062 : 0.032))
      ctx.beginPath()
      ctx.moveTo(gx + Math.cos(a) * gr * (isMajor ? 0.60 : 0.68), gy + Math.sin(a) * gr * (isMajor ? 0.60 : 0.68))
      ctx.lineTo(gx + Math.cos(a) * gr * 0.79, gy + Math.sin(a) * gr * 0.79)
      ctx.stroke()
      if (isMajor && gr >= 34) {
        ctx.fillStyle = '#efe6cf'
        ctx.font = `700 ${Math.max(7, Math.round(gr * 0.17))}px Georgia, serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(m / 2), gx + Math.cos(a) * gr * 0.45, gy + Math.sin(a) * gr * 0.45)
      }
    }
    ctx.fillStyle = '#efe6cf'
    ctx.font = `700 ${Math.max(7, Math.round(gr * 0.21))}px Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('ALT', gx, gy + gr * 0.27)
    if (gr >= 34) {
      ctx.fillStyle = 'rgba(239, 230, 207, 0.70)'
      ctx.font = `600 ${Math.max(6, Math.round(gr * 0.105))}px Georgia, serif`
      ctx.fillText('x1000 FT', gx, gy - gr * 0.22)
    }
    const tenKAngle = -Math.PI * 0.5 + ((altFt % 10000) / 10000) * Math.PI * 2
    const oneKAngle = -Math.PI * 0.5 + ((altFt % 1000) / 1000) * Math.PI * 2
    drawNeedle(gx, gy, gr, tenKAngle, '#d4b46a', 0.46, 0.11)
    drawNeedle(gx, gy, gr, oneKAngle, '#f7f0db', 0.70, 0.08)
    drawHubCap(gx, gy, gr)
    drawGlassSheen(gx, gy, gr)
  }

  // 3. Tachometer (0–1,600 RPM) — center-right (ivory dial with crimson needle)
  const rpmNorm = Math.max(0, state.rpm) / 1600
  drawStandardGauge(w * 0.63, h * 0.36, h * 0.29, rpmNorm, false, 'RPM', 8, {
    subLabel: 'x100',
    numerals: ['0', '2', '4', '6', '8', '10', '12', '14', '16'],
    redHighStart: 1350 / 1600,
  })

  // 4. Oil Pressure / Engine Health (0–100%) — right
  drawStandardGauge(w * 0.84, h * 0.44, h * 0.28, state.oilPressure, true, 'OIL', 6, {
    subLabel: 'PRESS',
    redLowZone: true,
    amberMidZone: true,
  })

  // 5. Magnetic Compass — lower center (rotating rose under fixed brass lubber mark)
  {
    const gx = w * 0.50
    const gy = h * 0.76
    const gr = h * 0.21
    drawBezelAndFace(gx, gy, gr, true)

    const headingRad = (((state.headingDeg % 360) + 360) % 360) * (Math.PI / 180)
    ctx.save()
    ctx.translate(gx, gy)
    ctx.rotate(-headingRad)
    // 24 fine compass degree ticks
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const isCard = i % 6 === 0
      const isInter = i % 3 === 0
      ctx.strokeStyle = isCard ? '#efe6cf' : 'rgba(239, 230, 207, 0.5)'
      ctx.lineWidth = Math.max(0.8, gr * (isCard ? 0.05 : isInter ? 0.036 : 0.022))
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * gr * (isCard ? 0.68 : isInter ? 0.72 : 0.76), Math.sin(a) * gr * (isCard ? 0.68 : isInter ? 0.72 : 0.76))
      ctx.lineTo(Math.cos(a) * gr * 0.82, Math.sin(a) * gr * 0.82)
      ctx.stroke()
    }
    const cardinals = [
      ['N', 0, '#e35642'],
      ['E', Math.PI * 0.5, '#efe6cf'],
      ['S', Math.PI, '#efe6cf'],
      ['W', Math.PI * 1.5, '#efe6cf'],
    ] as const
    ctx.font = `700 ${Math.max(7, Math.round(gr * 0.30))}px Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const [letter, angle, color] of cardinals) {
      ctx.save()
      ctx.rotate(angle)
      ctx.fillStyle = color
      ctx.fillText(letter, 0, -gr * 0.52)
      ctx.restore()
    }
    // Fine compass rose cross
    ctx.strokeStyle = 'rgba(239, 230, 207, 0.48)'
    ctx.lineWidth = Math.max(1, gr * 0.048)
    ctx.beginPath()
    ctx.moveTo(0, -gr * 0.30)
    ctx.lineTo(0, gr * 0.30)
    ctx.moveTo(-gr * 0.30, 0)
    ctx.lineTo(gr * 0.30, 0)
    ctx.stroke()
    ctx.restore()

    // Fixed top lubber triangle & hairline
    ctx.fillStyle = RAF_COLORS.brass
    ctx.beginPath()
    ctx.moveTo(gx, gy - gr * 0.74)
    ctx.lineTo(gx - gr * 0.14, gy - gr * 0.94)
    ctx.lineTo(gx + gr * 0.14, gy - gr * 0.94)
    ctx.closePath()
    ctx.fill()
    drawHubCap(gx, gy, gr * 0.75)
    drawGlassSheen(gx, gy, gr)
  }
}

/** Create live-updatable WWI cockpit mahogany instrument board with brass-bezel analog gauges. */
function buildInstrumentPanelTexture(width: number, height: number): DynamicInstrumentPanel {
  const bytes = Math.round(width * height * 4 * 1.33)
  let lastKey = ''

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (ctx) {
      drawInstrumentPanel(ctx, width, height, DEFAULT_INSTRUMENTS)
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      tex.wrapS = THREE.ClampToEdgeWrapping
      tex.wrapT = THREE.ClampToEdgeWrapping
      tex.needsUpdate = true

      return {
        texture: tex,
        bytes,
        update(state: CockpitInstrumentsState) {
          // Quantize gently so idle/unchanged frames skip canvas redraw & GPU upload
          const key = `${Math.round(state.airspeedMps * 2)}|${Math.round(state.altitudeMeters)}|${Math.round(state.rpm / 15)}|${Math.round(state.headingDeg)}|${Math.round(state.oilPressure * 40)}`
          if (key === lastKey) return
          lastKey = key
          drawInstrumentPanel(ctx, width, height, state)
          tex.needsUpdate = true
        },
      }
    }
  }

  const data = new Uint8Array([140, 130, 100, 255, 140, 130, 100, 255, 140, 130, 100, 255, 140, 130, 100, 255])
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return {
    texture: tex,
    bytes: 16,
    update() { /* Headless Node/Vitest fallback */ },
  }
}

/** Create stitched dark saddle-leather texture for cockpit coaming and pilot helmet. */
function buildLeatherTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, '#4f2f1e')
      grad.addColorStop(0.5, RAF_COLORS.leather)
      grad.addColorStop(1, '#311a0e')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 650; i++) {
        const px = ((i * 53 + 11) % 997) / 997 * w
        const py = ((i * 97 + 29) % 991) / 991 * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(112, 70, 42, 0.24)' : 'rgba(20, 10, 4, 0.28)'
        ctx.fillRect(px, py, 2.5, 1.8)
      }
      // Subtle leather upholstery seam stitching along the coaming repeat
      ctx.strokeStyle = 'rgba(196, 168, 126, 0.26)'
      ctx.lineWidth = Math.max(1, h / 96)
      ctx.setLineDash([Math.max(3, w / 28), Math.max(3, w / 28)])
      ctx.beginPath()
      ctx.moveTo(0, h * 0.5)
      ctx.lineTo(w, h * 0.5)
      ctx.stroke()
      ctx.setLineDash([])
    },
    { repeat: true },
  )
}

/** Build the complete procedural texture pack scaled appropriately for the requested LOD. */
export function createCamelTextureSet(
  markings: AircraftMarkings,
  detailLevel: AircraftDetailLevel,
): ProceduralTextureSet {
  const hi = detailLevel === 'high'
  const upperWing = buildWingTexture(hi ? 1024 : 512, hi ? 512 : 256, markings, true)
  const lowerWing = buildWingTexture(hi ? 1024 : 512, hi ? 512 : 256, markings, false)
  const fuselage = buildFuselageTexture(hi ? 1024 : 512, hi ? 512 : 256, markings)
  const fuselageMetalness = buildFuselageMetalnessTexture()
  const tailplane = buildTailplaneTexture(hi ? 256 : 128, hi ? 128 : 64, markings)
  const rudder = buildRudderTexture(hi ? 256 : 128, hi ? 256 : 128)
  const cowling = buildCowlingTexture(hi ? 256 : 128, hi ? 128 : 64, markings)
  const propeller = buildPropellerTexture(hi ? 256 : 128, hi ? 128 : 64)
  const propellerBlur = buildPropellerBlurTexture(hi ? 256 : 128)
  const spruce = buildSpruceTexture(hi ? 128 : 64, hi ? 128 : 64)
  const wheelCover = buildWheelCoverTexture(hi ? 256 : 128, markings)
  const instrumentPanel = buildInstrumentPanelTexture(hi ? 512 : 256, hi ? 256 : 128)
  const leather = buildLeatherTexture(hi ? 128 : 64)

  const created = [
    upperWing,
    lowerWing,
    fuselage,
    fuselageMetalness,
    tailplane,
    rudder,
    cowling,
    propeller,
    propellerBlur,
    spruce,
    wheelCover,
    instrumentPanel,
    leather,
  ]
  const allTextures = created.map(item => item.texture)
  const estimatedBytes = created.reduce((sum, item) => sum + item.bytes, 0)

  return {
    upperWingMap: upperWing.texture,
    lowerWingMap: lowerWing.texture,
    fuselageMap: fuselage.texture,
    fuselageMetalnessMap: fuselageMetalness.texture,
    tailplaneMap: tailplane.texture,
    rudderMap: rudder.texture,
    cowlingMap: cowling.texture,
    propellerMap: propeller.texture,
    propellerBlurMap: propellerBlur.texture,
    spruceMap: spruce.texture,
    wheelCoverMap: wheelCover.texture,
    instrumentPanelMap: instrumentPanel.texture,
    leatherMap: leather.texture,
    allTextures,
    estimatedBytes,
    updateInstrumentPanel(state: CockpitInstrumentsState) {
      instrumentPanel.update(state)
    },
    dispose() {
      for (const tex of allTextures) {
        tex.dispose()
      }
    },
  }
}
