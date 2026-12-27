import * as THREE from 'three'
import type { AircraftDetailLevel, AircraftMarkings } from './types.ts'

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
    ribGrad.addColorStop(0.35, isUpperSurface ? 'rgba(0, 0, 0, 0.14)' : 'rgba(92, 74, 42, 0.16)')
    ribGrad.addColorStop(0.5, isUpperSurface ? 'rgba(255, 245, 215, 0.14)' : 'rgba(255, 252, 240, 0.15)')
    ribGrad.addColorStop(0.65, isUpperSurface ? 'rgba(0, 0, 0, 0.14)' : 'rgba(92, 74, 42, 0.16)')
    ribGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = ribGrad
    ctx.fillRect(rx - step * 0.25, y, step * 0.5, h)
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
    for (let i = 0; i < 42; i++) {
      const y = bellyBand * 0.75 + (i / 42) * (h - bellyBand * 1.5)
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(20,24,28,0.06)'
      ctx.fillRect(0, y, metalEnd, 1.5)
    }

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

/** Create varnished spruce grain texture for interplane, cabane and landing-gear struts. */
function buildSpruceTexture(width: number, height: number): CreatedTexture {
  return createProceduralTexture(
    width,
    height,
    (ctx, w, h) => {
      ctx.fillStyle = RAF_COLORS.woodSpruce
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 28; i++) {
        const x = (i / 28) * w
        ctx.fillStyle = i % 2 === 0 ? 'rgba(75, 42, 14, 0.16)' : 'rgba(235, 192, 120, 0.14)'
        ctx.fillRect(x, 0, w / 42, h)
      }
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

/** Create simplified WWI cockpit mahogany instrument board with brass-bezel gauges. */
function buildInstrumentPanelTexture(width: number, height: number): CreatedTexture {
  return createProceduralTexture(width, height, (ctx, w, h) => {
    // Varnished mahogany dashboard
    const wood = ctx.createLinearGradient(0, 0, 0, h)
    wood.addColorStop(0, '#5a3118')
    wood.addColorStop(0.5, '#472512')
    wood.addColorStop(1, '#361a0c')
    ctx.fillStyle = wood
    ctx.fillRect(0, 0, w, h)

    // Wood grain
    ctx.fillStyle = 'rgba(22, 10, 4, 0.18)'
    for (let i = 0; i < 16; i++) {
      ctx.fillRect(0, (i / 16) * h, w, 2)
    }

    const drawGauge = (gx: number, gy: number, gr: number, angleRad: number, darkFace: boolean) => {
      // Brass bezel
      ctx.beginPath()
      ctx.arc(gx, gy, gr, 0, Math.PI * 2)
      ctx.fillStyle = RAF_COLORS.brass
      ctx.fill()

      // Dial face
      ctx.beginPath()
      ctx.arc(gx, gy, gr * 0.84, 0, Math.PI * 2)
      ctx.fillStyle = darkFace ? '#1d2022' : '#efe7d2'
      ctx.fill()

      // Tick marks
      ctx.strokeStyle = darkFace ? '#ece4ce' : '#1e1d1a'
      ctx.lineWidth = Math.max(1, gr * 0.08)
      for (let t = 0; t < 10; t++) {
        const a = -Math.PI * 1.2 + (t / 9) * Math.PI * 1.4
        ctx.beginPath()
        ctx.moveTo(gx + Math.cos(a) * gr * 0.62, gy + Math.sin(a) * gr * 0.62)
        ctx.lineTo(gx + Math.cos(a) * gr * 0.78, gy + Math.sin(a) * gr * 0.78)
        ctx.stroke()
      }

      // Pointer needle
      ctx.strokeStyle = darkFace ? '#f5efe0' : '#9f2c24'
      ctx.lineWidth = Math.max(1.2, gr * 0.1)
      ctx.beginPath()
      ctx.moveTo(gx, gy)
      ctx.lineTo(gx + Math.cos(angleRad) * gr * 0.68, gy + Math.sin(angleRad) * gr * 0.68)
      ctx.stroke()

      // Center pin
      ctx.fillStyle = RAF_COLORS.brass
      ctx.beginPath()
      ctx.arc(gx, gy, gr * 0.14, 0, Math.PI * 2)
      ctx.fill()
    }

    // Five classic Sopwith Camel F.1 instruments (ASI, Altimeter, Tachometer, Compass, Oil pressure)
    drawGauge(w * 0.18, h * 0.42, h * 0.24, -0.7, true)
    drawGauge(w * 0.38, h * 0.34, h * 0.26, -2.2, true)
    drawGauge(w * 0.62, h * 0.34, h * 0.26, -0.4, false)
    drawGauge(w * 0.82, h * 0.42, h * 0.23, -1.5, true)
    drawGauge(w * 0.50, h * 0.72, h * 0.21, -1.9, false)
  })
}

/** Create stitched dark saddle-leather texture for cockpit coaming and pilot helmet. */
function buildLeatherTexture(size: number): CreatedTexture {
  return createProceduralTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = RAF_COLORS.leather
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 300; i++) {
        const px = ((i * 53 + 11) % 997) / 997 * w
        const py = ((i * 97 + 29) % 991) / 991 * h
        ctx.fillStyle = i % 2 === 0 ? 'rgba(98, 62, 38, 0.25)' : 'rgba(24, 12, 6, 0.25)'
        ctx.fillRect(px, py, 3, 2)
      }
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
  const instrumentPanel = buildInstrumentPanelTexture(hi ? 256 : 128, hi ? 128 : 64)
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
    dispose() {
      for (const tex of allTextures) {
        tex.dispose()
      }
    },
  }
}
