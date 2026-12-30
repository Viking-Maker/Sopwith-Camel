import * as THREE from 'three'
import { sampleRaf16Airfoil } from './geometry.ts'
import type { AircraftInstance } from './types.ts'

/**
 * Renderer-side, snapshot-driven visual damage for aircraft.
 *
 * This prototype covers the three most readable chase-view sections independently:
 * left wing, right wing and tail. It consumes the existing damage snapshot values and
 * maps them onto the same thresholds the old HUD silhouette uses (intact >= 0.72,
 * damaged 0.35-<0.72, critical < 0.35, wing lost at detachment).
 *
 * Performance contract:
 * - One shared plane geometry, two shared procedural textures and three shared materials
 *   for every aircraft in the scene.
 * - Three instanced draw calls per damaged aircraft, zero when intact.
 * - No geometry/texture generation and no heap allocation on the per-frame update path.
 *   Instance buffers are rewritten only when a section tier or feature count changes.
 */

export type VisualDamageSectionId = 'leftWing' | 'rightWing' | 'tail'
export type VisualDamageTier = 'intact' | 'damaged' | 'critical' | 'lost'

export interface VisualDamageInput {
  readonly aircraftId?: string
  readonly condition: Readonly<Record<VisualDamageSectionId, number>>
  readonly wingDetached?: 'left' | 'right' | null
}

export interface VisualDamageSectionState {
  readonly tier: VisualDamageTier
  readonly holes: number
  readonly tears: number
  readonly ribs: number
  readonly strips: number
}

export interface VisualDamageState {
  readonly leftWing: VisualDamageSectionState
  readonly rightWing: VisualDamageSectionState
  readonly tail: VisualDamageSectionState
  /** Compact numeric signature used to skip rebuilds while a snapshot is unchanged. */
  readonly key: number
}

export interface VisualDamageStats {
  readonly groupVisible: boolean
  readonly activeSections: number
  readonly holes: number
  readonly tears: number
  readonly ribs: number
  readonly strips: number
  readonly drawCalls: number
  /** Number of times instance buffers were rebuilt (state changes only). */
  readonly rebuilds: number
  readonly sharedTextures: number
}

export interface VisualDamageResourceStats {
  readonly geometries: number
  readonly textures: number
  readonly materials: number
  readonly maxInstances: number
}

/** Existing HUD silhouette thresholds, preserved for the in-world prototype. */
export const VISUAL_DAMAGE_THRESHOLDS = Object.freeze({
  damagedBelow: 0.72,
  criticalBelow: 0.35,
})

const SECTION_IDS: readonly VisualDamageSectionId[] = ['leftWing', 'rightWing', 'tail']
const SECTION_STRIDE = 1 << 17
const WING_LIMITS = { holes: 18, tears: 5, strips: 4 } as const
const TAIL_LIMITS = { holes: 14, tears: 4, strips: 3 } as const
const RIBS_PER_TEAR = 2

const LAYER_CAPACITY = Object.freeze({
  holes: WING_LIMITS.holes * 2 + TAIL_LIMITS.holes,
  tears: WING_LIMITS.tears * 2 + TAIL_LIMITS.tears,
  solids: (WING_LIMITS.tears * 2 + TAIL_LIMITS.tears) * RIBS_PER_TEAR +
    WING_LIMITS.strips * 2 + TAIL_LIMITS.strips,
})

// ---------------------------------------------------------------------------
// Threshold -> deterministic feature state (pure, allocation-free encoding)
// ---------------------------------------------------------------------------

type SectionKind = 'wing' | 'tail'

function sectionKind(section: VisualDamageSectionId): SectionKind {
  return section === 'tail' ? 'tail' : 'wing'
}

export function visualDamageTier(value: number, lost = false): VisualDamageTier {
  if (lost) return 'lost'
  if (!Number.isFinite(value) || value >= VISUAL_DAMAGE_THRESHOLDS.damagedBelow) return 'intact'
  if (value >= VISUAL_DAMAGE_THRESHOLDS.criticalBelow) return 'damaged'
  return 'critical'
}

function encodeSection(section: VisualDamageSectionId, value: number, lost: boolean): number {
  const tier = visualDamageTier(value, lost)
  if (tier === 'intact') return 0
  const kind = sectionKind(section)
  const safe = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
  let holes: number
  let tears: number
  let ribs: number
  let strips: number
  let tierCode: number

  if (tier === 'damaged') {
    tierCode = 1
    const severity = Math.max(0, Math.min(1,
      (VISUAL_DAMAGE_THRESHOLDS.damagedBelow - safe) /
      (VISUAL_DAMAGE_THRESHOLDS.damagedBelow - VISUAL_DAMAGE_THRESHOLDS.criticalBelow)))
    if (kind === 'wing') {
      holes = 7 + Math.round(severity * 4)
      tears = 1 + (severity >= 0.15 ? 1 : 0)
      ribs = tears * RIBS_PER_TEAR
      strips = 1 + (severity >= 0.15 ? 1 : 0)
    } else {
      holes = 4 + Math.round(severity * 3)
      tears = 1 + (severity >= 0.15 ? 1 : 0)
      ribs = tears * RIBS_PER_TEAR
      strips = 1 + (severity >= 0.15 ? 1 : 0)
    }
  } else {
    tierCode = tier === 'lost' ? 3 : 2
    const severity = tier === 'lost'
      ? 1
      : Math.max(0, Math.min(1,
        (VISUAL_DAMAGE_THRESHOLDS.criticalBelow - safe) / VISUAL_DAMAGE_THRESHOLDS.criticalBelow))
    if (kind === 'wing') {
      holes = 12 + Math.round(severity * 6)
      tears = Math.min(WING_LIMITS.tears, 4 + Math.floor(severity * 2))
      ribs = tears * RIBS_PER_TEAR
      strips = Math.min(WING_LIMITS.strips, 3 + Math.floor(severity * 2))
    } else {
      holes = 8 + Math.round(severity * 6)
      tears = Math.min(TAIL_LIMITS.tears, 2 + Math.floor(severity * 2))
      ribs = tears * RIBS_PER_TEAR
      strips = Math.min(TAIL_LIMITS.strips, 2 + Math.floor(severity * 2))
    }
  }

  return (tierCode & 0x3) |
    ((holes & 0x1f) << 2) |
    ((tears & 0x7) << 7) |
    ((ribs & 0xf) << 10) |
    ((strips & 0x7) << 14)
}

function decodeSection(section: VisualDamageSectionId, code: number): VisualDamageSectionState {
  const tierCodes: readonly VisualDamageTier[] = ['intact', 'damaged', 'critical', 'lost']
  return {
    tier: tierCodes[(code & 0x3)] ?? 'intact',
    holes: (code >> 2) & 0x1f,
    tears: (code >> 7) & 0x7,
    ribs: (code >> 10) & 0xf,
    strips: (code >> 14) & 0x7,
  }
}

/** Numeric state signature; 0 means fully intact. */
export function visualDamageSignature(input: VisualDamageInput): number {
  const left = encodeSection('leftWing', input.condition.leftWing, input.wingDetached === 'left')
  const right = encodeSection('rightWing', input.condition.rightWing, input.wingDetached === 'right')
  const tail = encodeSection('tail', input.condition.tail, false)
  return left * SECTION_STRIDE * SECTION_STRIDE + right * SECTION_STRIDE + tail
}

export function computeVisualDamageState(input: VisualDamageInput): VisualDamageState {
  const left = encodeSection('leftWing', input.condition.leftWing, input.wingDetached === 'left')
  const right = encodeSection('rightWing', input.condition.rightWing, input.wingDetached === 'right')
  const tail = encodeSection('tail', input.condition.tail, false)
  return {
    leftWing: decodeSection('leftWing', left),
    rightWing: decodeSection('rightWing', right),
    tail: decodeSection('tail', tail),
    key: left * SECTION_STRIDE * SECTION_STRIDE + right * SECTION_STRIDE + tail,
  }
}

function emptyVisualDamageState(): VisualDamageState {
  const empty: VisualDamageSectionState = { tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0 }
  return { leftWing: empty, rightWing: empty, tail: empty, key: 0 }
}

// ---------------------------------------------------------------------------
// Shared GPU resources (created once per page, never per aircraft or per frame)
// ---------------------------------------------------------------------------

interface SharedDamageResources {
  readonly geometry: THREE.PlaneGeometry
  readonly holeTexture: THREE.Texture
  readonly tearTexture: THREE.Texture
  readonly holeMaterial: THREE.MeshBasicMaterial
  readonly tearMaterial: THREE.MeshBasicMaterial
  readonly solidMaterial: THREE.MeshBasicMaterial
}

let sharedResources: SharedDamageResources | undefined

function makeRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function drawRaggedBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  count: number,
  radius: (index: number, angle: number) => number,
): void {
  ctx.beginPath()
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    const r = radius(i, angle)
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

function drawHoleTexture(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h)
  const cx = w / 2
  const cy = h / 2
  const r = w / 2
  const rng = makeRng(0x51f15e)

  const halo = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 0.92)
  halo.addColorStop(0, 'rgba(16,12,9,0.68)')
  halo.addColorStop(0.62, 'rgba(38,30,22,0.34)')
  halo.addColorStop(1, 'rgba(38,30,22,0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2)
  ctx.fill()

  const outerRadii = Array.from({ length: 20 }, () => r * (0.62 + rng() * 0.26))
  drawRaggedBlob(ctx, cx, cy, outerRadii.length, index => outerRadii[index]!)
  ctx.fillStyle = 'rgba(226,210,170,0.96)'
  ctx.fill()

  const holeRadii = Array.from({ length: 18 }, () => r * (0.4 + rng() * 0.16))
  drawRaggedBlob(ctx, cx, cy, holeRadii.length, index => holeRadii[index]!)
  ctx.fillStyle = '#080605'
  ctx.fill()
  ctx.strokeStyle = 'rgba(72,58,40,0.85)'
  ctx.lineWidth = Math.max(1.5, w / 42)
  ctx.stroke()

  ctx.lineCap = 'round'
  for (let i = 0; i < 10; i++) {
    const angle = rng() * Math.PI * 2
    const r0 = r * (0.5 + rng() * 0.08)
    const r1 = r * (0.72 + rng() * 0.18)
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(86,68,46,0.85)' : 'rgba(230,214,174,0.92)'
    ctx.lineWidth = Math.max(1.5, w * (0.012 + rng() * 0.012))
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0)
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1)
    ctx.stroke()
  }
}

function drawTearTexture(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h)
  const cx = w / 2
  const cy = h / 2
  const r = w * 0.46
  const rng = makeRng(0x7ea4c0)

  const halo = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, r * 1.06)
  halo.addColorStop(0, 'rgba(14,11,8,0.52)')
  halo.addColorStop(0.7, 'rgba(34,27,19,0.28)')
  halo.addColorStop(1, 'rgba(34,27,19,0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(cx, cy, r * 1.06, 0, Math.PI * 2)
  ctx.fill()

  const outerRadii = Array.from({ length: 38 }, () => r * (0.78 + rng() * 0.24))
  drawRaggedBlob(ctx, cx, cy, outerRadii.length, index => outerRadii[index]!)
  ctx.fillStyle = 'rgba(230,214,174,0.98)'
  ctx.fill()

  const innerRadii = Array.from({ length: 34 }, () => r * (0.57 + rng() * 0.24))
  drawRaggedBlob(ctx, cx, cy, innerRadii.length, index => innerRadii[index]!)
  const holeGrad = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, r * 0.86)
  holeGrad.addColorStop(0, '#040302')
  holeGrad.addColorStop(0.72, '#0d0a07')
  holeGrad.addColorStop(1, '#1c1610')
  ctx.fillStyle = holeGrad
  ctx.fill()
  ctx.strokeStyle = 'rgba(8,6,4,0.9)'
  ctx.lineWidth = Math.max(3, w / 70)
  ctx.stroke()

  ctx.lineCap = 'round'
  for (let i = 0; i < 30; i++) {
    const angle = rng() * Math.PI * 2
    const r0 = r * (0.6 + rng() * 0.12)
    const r1 = r * (0.82 + rng() * 0.16)
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(104,84,58,0.9)' : 'rgba(238,222,184,0.96)'
    ctx.lineWidth = Math.max(1.5, w * (0.01 + rng() * 0.012))
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0)
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1)
    ctx.stroke()
  }
}

function createDamageTexture(size: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      draw(ctx, size, size)
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      texture.needsUpdate = true
      return texture
    }
  }
  // Headless Vitest / Node fallback: tiny texture with the same sampling contract.
  const data = new Uint8Array([
    210, 195, 158, 255, 11, 9, 7, 255,
    11, 9, 7, 255, 210, 195, 158, 255,
  ])
  const texture = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function getSharedResources(): SharedDamageResources {
  if (sharedResources) return sharedResources
  const geometry = new THREE.PlaneGeometry(1, 1)
  geometry.name = 'visual_damage_quad'
  const holeTexture = createDamageTexture(128, drawHoleTexture)
  holeTexture.name = 'visual_damage_hole'
  const tearTexture = createDamageTexture(256, drawTearTexture)
  tearTexture.name = 'visual_damage_tear'
  const decalOptions = {
    transparent: true,
    alphaTest: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  } as const
  sharedResources = {
    geometry,
    holeTexture,
    tearTexture,
    holeMaterial: new THREE.MeshBasicMaterial({ ...decalOptions, map: holeTexture }),
    tearMaterial: new THREE.MeshBasicMaterial({ ...decalOptions, map: tearTexture }),
    solidMaterial: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  }
  return sharedResources
}

/** Shared resource footprint used by every visual-damage controller. */
export function getVisualDamageResourceStats(): VisualDamageResourceStats {
  getSharedResources()
  return {
    geometries: 1,
    textures: 2,
    materials: 3,
    maxInstances: LAYER_CAPACITY.holes + LAYER_CAPACITY.tears + LAYER_CAPACITY.solids,
  }
}

// ---------------------------------------------------------------------------
// Deterministic surface layouts (local-space matrices, cached per aircraft type)
// ---------------------------------------------------------------------------

interface SurfacePoint {
  readonly position: THREE.Vector3
  readonly normal: THREE.Vector3
  readonly quaternion: THREE.Quaternion
}

interface AirfoilTopSurface {
  readonly kind: 'airfoil'
  readonly side: -1 | 1 | 0
  readonly baseY: number
  readonly leadingZ: number
  readonly chord: number
  readonly dihedralRootX: number
  readonly dihedralRad: number
  readonly thicknessRatio: number
  readonly xMinAbs: number
  readonly xMaxAbs: number
  readonly tMin: number
  readonly tMax: number
  readonly centerGap?: number
}

interface FokkerTailSurface {
  readonly kind: 'fokker-tail'
  readonly apexZ: number
  readonly rearZ: number
  readonly halfSpan: number
  readonly baseY: number
  readonly thicknessRatio: number
  readonly xMaxAbs: number
  readonly tMin: number
  readonly tMax: number
  readonly centerGap?: number
}

type TopSurface = AirfoilTopSurface | FokkerTailSurface

interface SolidFeature {
  readonly matrix: THREE.Matrix4
  readonly color: THREE.Color
}

interface SectionLayout {
  readonly holes: readonly THREE.Matrix4[]
  readonly tears: readonly THREE.Matrix4[]
  readonly tearRibs: readonly (readonly SolidFeature[])[]
  readonly strips: readonly SolidFeature[]
}

interface AircraftDamageLayout {
  readonly leftWing: SectionLayout
  readonly rightWing: SectionLayout
  readonly tail: SectionLayout
}

const Z_AXIS = new THREE.Vector3(0, 0, 1)

function makeSurfacePoint(x: number, y: number, z: number, slopeX: number): SurfacePoint {
  const normal = new THREE.Vector3(-slopeX, 1, 0).normalize()
  const tangentX = new THREE.Vector3(1, slopeX, 0).normalize()
  const tangentY = new THREE.Vector3(0, 0, -1)
  const basis = new THREE.Matrix4().makeBasis(tangentX, tangentY, normal)
  return {
    position: new THREE.Vector3(x, y, z),
    normal,
    quaternion: new THREE.Quaternion().setFromRotationMatrix(basis),
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function frac(value: number): number {
  return value - Math.floor(value)
}

function centerSpanX(u: number, xMaxAbs: number, gap: number): number {
  const clamped = clamp01(u)
  const safeGap = Math.min(Math.max(0, gap), xMaxAbs * 0.8)
  if (safeGap <= 0) return THREE.MathUtils.lerp(-xMaxAbs, xMaxAbs, clamped)
  const half = clamped * 2
  return half < 1
    ? -THREE.MathUtils.lerp(xMaxAbs, safeGap, half)
    : THREE.MathUtils.lerp(safeGap, xMaxAbs, half - 1)
}

function sampleTopSurface(surface: TopSurface, u: number, t: number): SurfacePoint {
  const uu = clamp01(u)
  const tt = clamp01(t)
  if (surface.kind === 'airfoil') {
    const tChord = THREE.MathUtils.lerp(surface.tMin, surface.tMax, tt)
    const x = surface.side === 0
      ? centerSpanX(uu, surface.xMaxAbs, surface.centerGap ?? 0)
      : surface.side * THREE.MathUtils.lerp(surface.xMinAbs, surface.xMaxAbs, uu)
    const absX = Math.abs(x)
    const tanDihedral = Math.tan(surface.dihedralRad)
    const dihedralRise = Math.max(0, absX - surface.dihedralRootX) * tanDihedral
    const upper = sampleRaf16Airfoil(tChord, surface.thicknessRatio).upper
    const y = surface.baseY + dihedralRise + upper * surface.chord
    const z = surface.leadingZ + tChord * surface.chord
    const slope = surface.side === 0 ? 0 : (surface.side < 0 ? -tanDihedral : tanDihedral)
    return makeSurfacePoint(x, y, z, slope)
  }

  const x = centerSpanX(uu, surface.xMaxAbs, surface.centerGap ?? 0)
  const absX = Math.abs(x)
  const leadZ = THREE.MathUtils.lerp(
    surface.apexZ,
    surface.rearZ - 0.16,
    Math.pow(absX / surface.halfSpan, 0.94),
  )
  const chord = Math.max(0.14, surface.rearZ - leadZ)
  const thickScale = 1 - (absX / surface.halfSpan) * 0.48
  const tChord = THREE.MathUtils.lerp(surface.tMin, surface.tMax, tt)
  const z = leadZ + tChord * chord
  const upper = sampleRaf16Airfoil(tChord, surface.thicknessRatio).upper * 0.72
  const y = surface.baseY + upper * chord * thickScale
  return makeSurfacePoint(x, y, z, 0)
}

function surfaceWithRange(
  surface: TopSurface,
  xMinAbs: number,
  xMaxAbs: number,
  tMin: number,
  tMax: number,
): TopSurface {
  if (surface.kind === 'airfoil') {
    return { ...surface, xMinAbs, xMaxAbs, tMin, tMax }
  }
  return { ...surface, xMaxAbs, tMin, tMax }
}

interface SectionBuildSpec {
  readonly kind: SectionKind
  readonly surfaces: readonly TopSurface[]
  readonly stripSurfaces: readonly TopSurface[]
  readonly holePattern: readonly number[]
  readonly tearPattern: readonly number[]
  readonly stripPattern: readonly number[]
  readonly limits: { readonly holes: number; readonly tears: number; readonly strips: number }
  readonly seed: number
  readonly holeSize: readonly [number, number]
  readonly tearSize: readonly [number, number, number, number] // widthMin,max,heightMin,max
  readonly ribWidth: number
  readonly stripSize: readonly [number, number, number, number] // widthMin,max,lengthMin,max
}

const WOOD_COLORS = ['#cfa66a', '#b98b52', '#d8b47a', '#a97b44', '#c49a5e'] as const
const STRIP_COLORS = ['#b8a47a', '#a8936b', '#c4b28a', '#97845f'] as const

function buildSectionLayout(spec: SectionBuildSpec): SectionLayout {
  const holes: THREE.Matrix4[] = []
  const tears: THREE.Matrix4[] = []
  const tearRibs: SolidFeature[][] = []
  const strips: SolidFeature[] = []
  const quatSpin = new THREE.Quaternion()

  const patterns: Record<'hole' | 'tear' | 'strip', { pattern: readonly number[]; surfaces: readonly TopSurface[] }> = {
    hole: { pattern: spec.holePattern, surfaces: spec.surfaces },
    tear: { pattern: spec.tearPattern, surfaces: spec.surfaces },
    strip: { pattern: spec.stripPattern, surfaces: spec.stripSurfaces },
  }

  const nextPoint = (
    kind: 'hole' | 'tear' | 'strip',
    index: number,
    seedOffset: number,
    counters: Map<string, number>,
  ): { point: SurfacePoint; rng: () => number } => {
    const entry = patterns[kind]
    const surfaceIndex = entry.pattern[index % entry.pattern.length] ?? 0
    const surface = entry.surfaces[surfaceIndex] ?? entry.surfaces[0]!
    const counterKey = `${kind}:${surfaceIndex}`
    const localIndex = counters.get(counterKey) ?? 0
    counters.set(counterKey, localIndex + 1)
    const kindOffset = kind === 'hole' ? 0 : kind === 'tear' ? 0.37 : 0.71
    const u = frac(0.13 + surfaceIndex * 0.173 + localIndex * 0.6180339887498949 + kindOffset)
    const t = frac(0.41 + surfaceIndex * 0.137 + localIndex * 0.7548776662466927 + kindOffset * 0.61)
    return {
      point: sampleTopSurface(surface, u, t),
      rng: makeRng((spec.seed ^ Math.imul(index + 1, 0x9e3779b1) ^ seedOffset) >>> 0),
    }
  }

  const counters = new Map<string, number>()
  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const spin = new THREE.Quaternion()
  const basisX = new THREE.Vector3()
  const basisY = new THREE.Vector3()
  const basisZ = new THREE.Vector3()
  const basis = new THREE.Matrix4()

  for (let i = 0; i < spec.limits.holes; i++) {
    const { point, rng } = nextPoint('hole', i, 0x1f123bb5, counters)
    const base = THREE.MathUtils.lerp(spec.holeSize[0], spec.holeSize[1], rng())
    const width = base * (0.86 + rng() * 0.28)
    const length = base * (0.86 + rng() * 0.28)
    const angle = rng() * Math.PI * 2
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, 0.03)
    scale.set(width, length, 1)
    matrix.compose(position, quatSpin.copy(point.quaternion).multiply(spin), scale)
    holes.push(matrix.clone())
  }

  for (let i = 0; i < spec.limits.tears; i++) {
    const { point, rng } = nextPoint('tear', i, 0x6d2b79f5, counters)
    const width = THREE.MathUtils.lerp(spec.tearSize[0], spec.tearSize[1], rng())
    const length = THREE.MathUtils.lerp(spec.tearSize[2], spec.tearSize[3], rng())
    const angle = (rng() - 0.5) * 1.1
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, 0.026)
    scale.set(width, length, 1)
    matrix.compose(position, quatSpin.copy(point.quaternion).multiply(spin), scale)
    tears.push(matrix.clone())

    const ribs: SolidFeature[] = []
    const offsets = [-0.2, 0.19]
    for (let r = 0; r < RIBS_PER_TEAR; r++) {
      const ribOffset = (offsets[r] ?? 0) * width + (r === 1 ? (rng() - 0.5) * 0.06 : 0)
      basisX.set(1, 0, 0).applyQuaternion(point.quaternion)
      basisY.set(0, 1, 0).applyQuaternion(point.quaternion)
      basisZ.set(0, 0, 1).applyQuaternion(point.quaternion)
      basis.makeBasis(basisX, basisY, basisZ)
      const ribQuat = new THREE.Quaternion().setFromRotationMatrix(basis)
      const ribLength = length * (1.22 + r * 0.26)
      const ribWidth = spec.ribWidth * (0.85 + rng() * 0.35)
      position.copy(point.position)
        .addScaledVector(point.normal, 0.058)
        .addScaledVector(basisX, ribOffset)
      scale.set(ribWidth, ribLength, 1)
      const ribMatrix = new THREE.Matrix4().compose(position, ribQuat, scale)
      const color = new THREE.Color(WOOD_COLORS[(i + r) % WOOD_COLORS.length]!)
      ribs.push({ matrix: ribMatrix, color })
    }
    tearRibs.push(ribs)
  }

  for (let i = 0; i < spec.limits.strips; i++) {
    const { point, rng } = nextPoint('strip', i, 0x3c6ef372, counters)
    const width = THREE.MathUtils.lerp(spec.stripSize[0], spec.stripSize[1], rng())
    const length = THREE.MathUtils.lerp(spec.stripSize[2], spec.stripSize[3], rng())
    const direction = new THREE.Vector3(
      (rng() - 0.5) * 0.5,
      -(0.16 + rng() * 0.2),
      0.88 + rng() * 0.14,
    ).normalize()
    const widthAxis = new THREE.Vector3(1, 0, 0)
    widthAxis.addScaledVector(direction, -widthAxis.dot(direction)).normalize()
    const normalAxis = new THREE.Vector3().crossVectors(widthAxis, direction).normalize()
    const basisMatrix = new THREE.Matrix4().makeBasis(widthAxis, direction, normalAxis)
    const stripQuat = new THREE.Quaternion().setFromRotationMatrix(basisMatrix)
    position.copy(point.position)
      .addScaledVector(point.normal, 0.026)
      .addScaledVector(direction, length * 0.5)
    scale.set(width, length, 1)
    const stripMatrix = new THREE.Matrix4().compose(position, stripQuat, scale)
    strips.push({
      matrix: stripMatrix,
      color: new THREE.Color(STRIP_COLORS[(i + spec.seed) % STRIP_COLORS.length]!),
    })
  }

  return { holes, tears, tearRibs, strips }
}

interface AircraftLayoutProfile {
  readonly wingSurfaces: readonly TopSurface[]
  readonly wingStripSurfaces: readonly TopSurface[]
  readonly tailSurface: TopSurface
  readonly tailStripSurface: TopSurface
  readonly holePattern: readonly number[]
  readonly tearPattern: readonly number[]
  readonly stripPattern: readonly number[]
}

function createCamelLayoutProfile(side: -1 | 1): AircraftLayoutProfile {
  const upperBase: Omit<AirfoilTopSurface, 'side' | 'xMinAbs' | 'xMaxAbs' | 'tMin' | 'tMax'> = {
    kind: 'airfoil',
    baseY: 1.05,
    leadingZ: -1.52,
    chord: 1.37,
    dihedralRootX: 0,
    dihedralRad: 0,
    thicknessRatio: 0.082,
  }
  const lowerBase: Omit<AirfoilTopSurface, 'side' | 'xMinAbs' | 'xMaxAbs' | 'tMin' | 'tMax'> = {
    kind: 'airfoil',
    baseY: -0.39,
    leadingZ: -1.06,
    chord: 1.37,
    dihedralRootX: 0.4,
    dihedralRad: 5 * Math.PI / 180,
    thicknessRatio: 0.082,
  }
  const upper: AirfoilTopSurface = { ...upperBase, side, xMinAbs: 0.9, xMaxAbs: 3.5, tMin: 0.15, tMax: 0.64 }
  const lower: AirfoilTopSurface = { ...lowerBase, side, xMinAbs: 0.9, xMaxAbs: 3.5, tMin: 0.16, tMax: 0.6 }
  const upperStrip: AirfoilTopSurface = { ...upperBase, side, xMinAbs: 0.95, xMaxAbs: 2.1, tMin: 0.92, tMax: 0.92 }
  const lowerStrip: AirfoilTopSurface = { ...lowerBase, side, xMinAbs: 0.95, xMaxAbs: 2.1, tMin: 0.92, tMax: 0.92 }
  const tailBase = { ...upperBase, baseY: 0.2, leadingZ: 2.38, chord: 0.6, thicknessRatio: 0.068 }
  return {
    wingSurfaces: [upper, lower],
    wingStripSurfaces: [upperStrip, lowerStrip],
    tailSurface: {
      ...tailBase, side: 0, xMinAbs: 0, xMaxAbs: 0.66, tMin: 0.18, tMax: 0.72, centerGap: 0.26,
    },
    tailStripSurface: {
      ...tailBase, side: 0, xMinAbs: 0, xMaxAbs: 0.62, tMin: 0.9, tMax: 0.9, centerGap: 0.3,
    },
    holePattern: [0, 0, 0, 1],
    tearPattern: [0, 0, 1],
    stripPattern: [0, 1, 0],
  }
}

function createFokkerLayoutProfile(side: -1 | 1): AircraftLayoutProfile {
  const upper: AirfoilTopSurface = {
    kind: 'airfoil', side, baseY: 1.16, leadingZ: -1.26, chord: 1.0,
    dihedralRootX: 0, dihedralRad: 0, thicknessRatio: 0.132,
    xMinAbs: 0.8, xMaxAbs: 2.05, tMin: 0.15, tMax: 0.72,
  }
  const middle: AirfoilTopSurface = {
    kind: 'airfoil', side, baseY: 0.36, leadingZ: -0.92, chord: 1.0,
    dihedralRootX: 0, dihedralRad: 0, thicknessRatio: 0.132,
    xMinAbs: 0.8, xMaxAbs: 2.6, tMin: 0.16, tMax: 0.72,
  }
  const lower: AirfoilTopSurface = {
    kind: 'airfoil', side, baseY: -0.42, leadingZ: -0.58, chord: 1.0,
    dihedralRootX: 0, dihedralRad: 0, thicknessRatio: 0.132,
    xMinAbs: 0.65, xMaxAbs: 2.38, tMin: 0.16, tMax: 0.72,
  }
  const upperStrip = surfaceWithRange(upper, 0.8, 2.1, 0.92, 0.92) as AirfoilTopSurface
  const middleStrip = surfaceWithRange(middle, 0.8, 2.6, 0.92, 0.92) as AirfoilTopSurface
  const lowerStrip = surfaceWithRange(lower, 0.65, 2.38, 0.92, 0.92) as AirfoilTopSurface
  const tailSurface: FokkerTailSurface = {
    kind: 'fokker-tail', apexZ: 2.06, rearZ: 3.16, halfSpan: 1.4, baseY: 0.21,
    thicknessRatio: 0.068, xMaxAbs: 1.02, tMin: 0.22, tMax: 0.72, centerGap: 0.28,
  }
  const tailStripSurface: FokkerTailSurface = {
    ...tailSurface, xMaxAbs: 0.95, tMin: 0.9, tMax: 0.9, centerGap: 0.35,
  }
  return {
    wingSurfaces: [upper, middle, lower],
    wingStripSurfaces: [upperStrip, middleStrip, lowerStrip],
    tailSurface,
    tailStripSurface,
    holePattern: [0, 0, 1, 2],
    tearPattern: [0, 1, 2],
    stripPattern: [0, 1, 2],
  }
}

const layoutCache = new Map<string, AircraftDamageLayout>()

function buildWingSection(
  profile: AircraftLayoutProfile,
  side: -1 | 1,
  seed: number,
): SectionLayout {
  return buildSectionLayout({
    kind: 'wing',
    surfaces: profile.wingSurfaces,
    stripSurfaces: profile.wingStripSurfaces,
    holePattern: profile.holePattern,
    tearPattern: profile.tearPattern,
    stripPattern: profile.stripPattern,
    limits: WING_LIMITS,
    seed,
    holeSize: [0.14, 0.22],
    tearSize: [0.44, 0.68, 0.3, 0.46],
    ribWidth: 0.062,
    stripSize: [0.045, 0.072, 0.46, 0.72],
  })
}

function getAircraftDamageLayout(aircraft: AircraftInstance): AircraftDamageLayout {
  const key = aircraft.spec.id
  const cached = layoutCache.get(key)
  if (cached) return cached
  const isFokker = key === 'fokker-dri'
  const makeProfile = isFokker ? createFokkerLayoutProfile : createCamelLayoutProfile
  const leftProfile = makeProfile(-1)
  const rightProfile = makeProfile(1)
  const leftWing = buildWingSection(leftProfile, -1, 0x1a2b3c4d)
  const rightWing = buildWingSection(rightProfile, 1, 0x2b3c4d5e)
  const tail = buildSectionLayout({
    kind: 'tail',
    surfaces: [leftProfile.tailSurface],
    stripSurfaces: [leftProfile.tailStripSurface],
    holePattern: [0],
    tearPattern: [0],
    stripPattern: [0],
    limits: TAIL_LIMITS,
    seed: 0x3c4d5e6f,
    holeSize: [0.105, 0.16],
    tearSize: [0.28, 0.4, 0.18, 0.27],
    ribWidth: 0.046,
    stripSize: [0.032, 0.052, 0.26, 0.42],
  })
  const layout: AircraftDamageLayout = { leftWing, rightWing, tail }
  layoutCache.set(key, layout)
  return layout
}

// ---------------------------------------------------------------------------
// Per-aircraft controller
// ---------------------------------------------------------------------------

interface WingVisibilityEntry {
  readonly object: THREE.Object3D
  readonly visible: boolean
}

function uniqueWingObjects(objects: readonly THREE.Object3D[]): WingVisibilityEntry[] {
  const seen = new Set<THREE.Object3D>()
  const entries: WingVisibilityEntry[] = []
  for (const object of objects) {
    if (seen.has(object)) continue
    seen.add(object)
    entries.push({ object, visible: object.visible })
  }
  return entries
}

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0)
const WHITE = new THREE.Color('#ffffff')

export class AircraftVisualDamage {
  readonly group = new THREE.Group()

  private readonly layout: AircraftDamageLayout
  private readonly holesMesh: THREE.InstancedMesh
  private readonly tearsMesh: THREE.InstancedMesh
  private readonly solidsMesh: THREE.InstancedMesh
  private readonly wingVisibility: Record<'left' | 'right', WingVisibilityEntry[]>
  private readonly hiddenWings: Record<'left' | 'right', boolean> = { left: false, right: false }

  private state: VisualDamageState = emptyVisualDamageState()
  private signature = 0
  private lastAircraftId: string | null = null
  private disposed = false
  private rebuilds = 0
  private activeSections = 0
  private activeRibs = 0
  private activeStrips = 0

  constructor(aircraft: AircraftInstance) {
    const resources = getSharedResources()
    this.layout = getAircraftDamageLayout(aircraft)

    this.holesMesh = new THREE.InstancedMesh(resources.geometry, resources.holeMaterial, LAYER_CAPACITY.holes)
    this.holesMesh.name = 'visual_damage_holes'
    this.tearsMesh = new THREE.InstancedMesh(resources.geometry, resources.tearMaterial, LAYER_CAPACITY.tears)
    this.tearsMesh.name = 'visual_damage_tears'
    this.solidsMesh = new THREE.InstancedMesh(resources.geometry, resources.solidMaterial, LAYER_CAPACITY.solids)
    this.solidsMesh.name = 'visual_damage_ribs_and_strips'

    for (const mesh of [this.holesMesh, this.tearsMesh, this.solidsMesh]) {
      mesh.frustumCulled = false
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.visible = false
      mesh.count = 0
      for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setMatrixAt(i, ZERO_MATRIX)
      mesh.instanceMatrix.needsUpdate = true
      this.group.add(mesh)
    }
    // Keep the instance-colour attribute present from construction so the first hit
    // never triggers a shader/program recompile in flight.
    for (let i = 0; i < LAYER_CAPACITY.solids; i++) this.solidsMesh.setColorAt(i, WHITE)
    if (this.solidsMesh.instanceColor) this.solidsMesh.instanceColor.needsUpdate = true

    this.group.name = 'visual_damage'
    this.group.visible = false
    aircraft.root.add(this.group)

    const components = aircraft.components
    this.wingVisibility = {
      left: uniqueWingObjects([
        components.breakaway.leftWingBay,
        components.aileronUpperLeft,
      ]),
      right: uniqueWingObjects([
        components.breakaway.rightWingBay,
        components.aileronUpperRight,
      ]),
    }
  }

  /**
   * Apply the current aircraft damage snapshot. Passing null clears all visual damage.
   * A changed aircraftId (aircraft replacement) always resets before applying the new
   * snapshot, so stale damage can never survive a swap or repair.
   * Returns true only when instance buffers or visibility changed.
   */
  update(snapshot: VisualDamageInput | null | undefined): boolean {
    if (this.disposed) return false
    let nextSignature = 0
    let identityChanged = false
    if (snapshot) {
      if (snapshot.aircraftId !== undefined) {
        if (this.lastAircraftId !== null && this.lastAircraftId !== snapshot.aircraftId) {
          identityChanged = true
        }
        this.lastAircraftId = snapshot.aircraftId
      }
      nextSignature = visualDamageSignature(snapshot)
    }
    if (!identityChanged && nextSignature === this.signature) return false
    const nextState = snapshot ? computeVisualDamageState(snapshot) : emptyVisualDamageState()
    this.applyState(nextState)
    this.signature = nextSignature
    this.rebuilds += 1
    return true
  }

  clear(): boolean {
    return this.update(null)
  }

  getState(): VisualDamageState {
    return this.state
  }

  getStats(): VisualDamageStats {
    const holes = this.holesMesh.visible ? this.holesMesh.count : 0
    const tears = this.tearsMesh.visible ? this.tearsMesh.count : 0
    const solidsVisible = this.solidsMesh.visible
    const drawCalls = (holes > 0 ? 1 : 0) + (tears > 0 ? 1 : 0) + (solidsVisible ? 1 : 0)
    return {
      groupVisible: this.group.visible,
      activeSections: this.activeSections,
      holes,
      tears,
      ribs: solidsVisible ? this.activeRibs : 0,
      strips: solidsVisible ? this.activeStrips : 0,
      drawCalls,
      rebuilds: this.rebuilds,
      sharedTextures: 2,
    }
  }

  private setWingHidden(side: 'left' | 'right', hidden: boolean): void {
    if (this.hiddenWings[side] === hidden) return
    this.hiddenWings[side] = hidden
    for (const entry of this.wingVisibility[side]) {
      entry.object.visible = hidden ? false : entry.visible
    }
  }

  private applyState(state: VisualDamageState): void {
    this.setWingHidden('left', state.leftWing.tier === 'lost')
    this.setWingHidden('right', state.rightWing.tier === 'lost')

    let holeIndex = 0
    let tearIndex = 0
    let solidIndex = 0
    let ribs = 0
    let strips = 0
    let activeSections = 0

    for (const section of SECTION_IDS) {
      const sectionState = state[section]
      const layout = this.layout[section]
      if (sectionState.tier !== 'intact') activeSections += 1
      for (let i = 0; i < sectionState.holes; i++) {
        const matrix = layout.holes[i]
        if (!matrix) break
        this.holesMesh.setMatrixAt(holeIndex++, matrix)
      }
      for (let i = 0; i < sectionState.tears; i++) {
        const matrix = layout.tears[i]
        if (!matrix) break
        this.tearsMesh.setMatrixAt(tearIndex++, matrix)
      }
      if (sectionState.tears > 0 && sectionState.ribs > 0) {
        const ribsPerTear = Math.floor(sectionState.ribs / sectionState.tears)
        for (let t = 0; t < sectionState.tears; t++) {
          const ribsForTear = layout.tearRibs[t]
          if (!ribsForTear) continue
          for (let r = 0; r < Math.min(ribsPerTear, ribsForTear.length); r++) {
            const feature = ribsForTear[r]
            if (!feature) continue
            this.solidsMesh.setMatrixAt(solidIndex, feature.matrix)
            this.solidsMesh.setColorAt(solidIndex, feature.color)
            solidIndex += 1
            ribs += 1
          }
        }
      }
      for (let i = 0; i < sectionState.strips; i++) {
        const feature = layout.strips[i]
        if (!feature) break
        this.solidsMesh.setMatrixAt(solidIndex, feature.matrix)
        this.solidsMesh.setColorAt(solidIndex, feature.color)
        solidIndex += 1
        strips += 1
      }
    }

    this.holesMesh.count = holeIndex
    this.holesMesh.visible = holeIndex > 0
    this.holesMesh.instanceMatrix.needsUpdate = true
    this.tearsMesh.count = tearIndex
    this.tearsMesh.visible = tearIndex > 0
    this.tearsMesh.instanceMatrix.needsUpdate = true
    this.solidsMesh.count = solidIndex
    this.solidsMesh.visible = solidIndex > 0
    this.solidsMesh.instanceMatrix.needsUpdate = true
    if (this.solidsMesh.instanceColor) this.solidsMesh.instanceColor.needsUpdate = true
    this.group.visible = holeIndex + tearIndex + solidIndex > 0

    this.state = state
    this.activeSections = activeSections
    this.activeRibs = ribs
    this.activeStrips = strips
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.setWingHidden('left', false)
    this.setWingHidden('right', false)
    this.group.removeFromParent()
    this.holesMesh.dispose()
    this.tearsMesh.dispose()
    this.solidsMesh.dispose()
    this.group.clear()
  }
}

export function createAircraftVisualDamage(aircraft: AircraftInstance): AircraftVisualDamage {
  return new AircraftVisualDamage(aircraft)
}
