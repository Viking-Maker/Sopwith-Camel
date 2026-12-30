import * as THREE from 'three'
import { sampleRaf16Airfoil, type FuselageStation } from './geometry.ts'
import type { AircraftInstance } from './types.ts'

/**
 * Renderer-side, snapshot-driven visual damage for aircraft.
 *
 * D02 covered left wing, right wing and tail. D03 extends the same controller to the
 * fuselage structure, engine cowling, fuel tank area and gun mounts for both the
 * Sopwith Camel and Fokker Dr.I. It consumes the existing damage snapshot values and
 * maps them onto the same thresholds the old HUD silhouette uses (intact >= 0.72,
 * damaged 0.35-<0.72, critical < 0.35, wing lost at detachment).
 *
 * Fuel staining is gated on the snapshot's own `leakingFuel` flag: torn fabric or
 * punctures alone never imply an active leak or fire. Fire and animated smoke are
 * intentionally left to the later smoke/fire slice.
 *
 * Performance contract:
 * - One shared plane geometry, three shared procedural textures and four shared
 *   materials for every aircraft in the scene.
 * - Up to four instanced draw calls per damaged aircraft, zero when intact.
 * - No geometry/texture generation and no heap allocation on the per-frame update path.
 *   Instance buffers are rewritten only when a section tier or feature count changes.
 */

export type VisualDamageSectionId =
  | 'leftWing'
  | 'rightWing'
  | 'tail'
  | 'structure'
  | 'engine'
  | 'fuel'
  | 'guns'
export type VisualDamageTier = 'intact' | 'damaged' | 'critical' | 'lost'

type BaseCondition = Readonly<Record<'leftWing' | 'rightWing' | 'tail', number>>
type ExtendedCondition = Partial<Record<'structure' | 'engine' | 'fuel' | 'guns', number>>

export interface VisualDamageInput {
  readonly aircraftId?: string
  readonly condition: BaseCondition & ExtendedCondition
  readonly wingDetached?: 'left' | 'right' | null
  readonly leakingFuel?: boolean
  readonly onFire?: boolean
}

export interface VisualDamageSectionState {
  readonly tier: VisualDamageTier
  readonly holes: number
  readonly tears: number
  readonly ribs: number
  readonly strips: number
  readonly stains: number
  readonly fragments: number
}

export interface VisualDamageState {
  readonly leftWing: VisualDamageSectionState
  readonly rightWing: VisualDamageSectionState
  readonly tail: VisualDamageSectionState
  readonly structure: VisualDamageSectionState
  readonly engine: VisualDamageSectionState
  readonly fuel: VisualDamageSectionState
  readonly guns: VisualDamageSectionState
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
  readonly stains: number
  readonly fragments: number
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

/** Existing HUD silhouette thresholds, preserved for the in-world layer. */
export const VISUAL_DAMAGE_THRESHOLDS = Object.freeze({
  damagedBelow: 0.72,
  criticalBelow: 0.35,
})

const SECTION_IDS: readonly VisualDamageSectionId[] = [
  'leftWing', 'rightWing', 'tail', 'structure', 'engine', 'fuel', 'guns',
] as const

const WING_LIMITS = { holes: 18, tears: 5, strips: 4 } as const
const TAIL_LIMITS = { holes: 14, tears: 4, strips: 3 } as const
const STRUCTURE_LIMITS = { holes: 14, tears: 4, strips: 3 } as const
const ENGINE_LIMITS = { holes: 12, tears: 3, stains: 3 } as const
const FUEL_LIMITS = { holes: 8, stains: 5 } as const
const GUNS_LIMITS = { holes: 7, fragments: 3 } as const
const RIBS_PER_TEAR = 2

const LAYER_CAPACITY = Object.freeze({
  holes:
    WING_LIMITS.holes * 2 + TAIL_LIMITS.holes + STRUCTURE_LIMITS.holes +
    ENGINE_LIMITS.holes + FUEL_LIMITS.holes + GUNS_LIMITS.holes,
  tears:
    WING_LIMITS.tears * 2 + TAIL_LIMITS.tears + STRUCTURE_LIMITS.tears + ENGINE_LIMITS.tears,
  solids:
    (WING_LIMITS.tears * 2 + TAIL_LIMITS.tears) * RIBS_PER_TEAR +
    WING_LIMITS.strips * 2 + TAIL_LIMITS.strips +
    STRUCTURE_LIMITS.tears * RIBS_PER_TEAR + STRUCTURE_LIMITS.strips +
    GUNS_LIMITS.fragments,
  stains: ENGINE_LIMITS.stains + FUEL_LIMITS.stains,
})

// ---------------------------------------------------------------------------
// Threshold -> deterministic feature state (pure, allocation-free encoding)
// ---------------------------------------------------------------------------

export function visualDamageTier(value: number, lost = false): VisualDamageTier {
  if (lost) return 'lost'
  if (!Number.isFinite(value) || value >= VISUAL_DAMAGE_THRESHOLDS.damagedBelow) return 'intact'
  if (value >= VISUAL_DAMAGE_THRESHOLDS.criticalBelow) return 'damaged'
  return 'critical'
}

function sectionValue(input: VisualDamageInput, section: VisualDamageSectionId): number {
  const value = input.condition[section]
  return value === undefined ? 1 : value
}

function encodeSection(
  section: VisualDamageSectionId,
  value: number,
  lost: boolean,
  leakingFuel: boolean,
): number {
  const tier = visualDamageTier(value, lost)
  if (tier === 'intact') return 0
  const safe = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
  const damagedSeverity = Math.max(0, Math.min(1,
    (VISUAL_DAMAGE_THRESHOLDS.damagedBelow - safe) /
    (VISUAL_DAMAGE_THRESHOLDS.damagedBelow - VISUAL_DAMAGE_THRESHOLDS.criticalBelow)))
  const criticalSeverity = tier === 'lost'
    ? 1
    : Math.max(0, Math.min(1,
      (VISUAL_DAMAGE_THRESHOLDS.criticalBelow - safe) / VISUAL_DAMAGE_THRESHOLDS.criticalBelow))

  let holes = 0
  let tears = 0
  let ribs = 0
  let strips = 0
  let stains = 0
  let fragments = 0
  let tierCode: number

  if (tier === 'damaged') {
    tierCode = 1
    switch (section) {
      case 'leftWing':
      case 'rightWing':
        holes = 7 + Math.round(damagedSeverity * 4)
        tears = 1 + (damagedSeverity >= 0.15 ? 1 : 0)
        ribs = tears * RIBS_PER_TEAR
        strips = 1 + (damagedSeverity >= 0.15 ? 1 : 0)
        break
      case 'tail':
        holes = 4 + Math.round(damagedSeverity * 3)
        tears = 1 + (damagedSeverity >= 0.15 ? 1 : 0)
        ribs = tears * RIBS_PER_TEAR
        strips = 1 + (damagedSeverity >= 0.15 ? 1 : 0)
        break
      case 'structure':
        holes = 6 + Math.round(damagedSeverity * 3)
        tears = 1 + (damagedSeverity >= 0.15 ? 1 : 0)
        ribs = tears * RIBS_PER_TEAR
        strips = tears
        break
      case 'engine':
        holes = 5 + Math.round(damagedSeverity * 3)
        tears = 1 + (damagedSeverity >= 0.2 ? 1 : 0)
        stains = 2 + (damagedSeverity >= 0.25 ? 1 : 0)
        break
      case 'fuel':
        holes = 3 + Math.round(damagedSeverity * 2)
        stains = leakingFuel ? 2 + Math.round(damagedSeverity * 2) : 0
        break
      case 'guns':
        holes = 3 + Math.round(damagedSeverity * 2)
        fragments = 2 + (damagedSeverity >= 0.35 ? 1 : 0)
        break
    }
  } else {
    tierCode = tier === 'lost' ? 3 : 2
    switch (section) {
      case 'leftWing':
      case 'rightWing':
        holes = 12 + Math.round(criticalSeverity * 6)
        tears = Math.min(WING_LIMITS.tears, 4 + Math.floor(criticalSeverity * 2))
        ribs = tears * RIBS_PER_TEAR
        strips = Math.min(WING_LIMITS.strips, 3 + Math.floor(criticalSeverity * 2))
        break
      case 'tail':
        holes = 8 + Math.round(criticalSeverity * 6)
        tears = Math.min(TAIL_LIMITS.tears, 2 + Math.floor(criticalSeverity * 2))
        ribs = tears * RIBS_PER_TEAR
        strips = Math.min(TAIL_LIMITS.strips, 2 + Math.floor(criticalSeverity * 2))
        break
      case 'structure':
        holes = 10 + Math.round(criticalSeverity * 4)
        tears = Math.min(STRUCTURE_LIMITS.tears, 2 + Math.floor(criticalSeverity * 2))
        ribs = tears * RIBS_PER_TEAR
        strips = Math.min(STRUCTURE_LIMITS.strips, 2 + Math.floor(criticalSeverity * 2))
        break
      case 'engine':
        holes = 8 + Math.round(criticalSeverity * 4)
        tears = Math.min(ENGINE_LIMITS.tears, 2 + Math.floor(criticalSeverity * 2))
        stains = ENGINE_LIMITS.stains
        break
      case 'fuel':
        holes = 5 + Math.round(criticalSeverity * 3)
        stains = leakingFuel
          ? Math.min(FUEL_LIMITS.stains, 4 + Math.floor(criticalSeverity * 2))
          : 0
        break
      case 'guns':
        holes = 5 + Math.round(criticalSeverity * 2)
        fragments = GUNS_LIMITS.fragments
        break
    }
  }

  return (tierCode & 0x3) |
    ((holes & 0x1f) << 2) |
    ((tears & 0x7) << 7) |
    ((ribs & 0xf) << 10) |
    ((strips & 0x7) << 14) |
    ((stains & 0x7) << 17) |
    ((fragments & 0x3) << 20)
}

function decodeSection(code: number): VisualDamageSectionState {
  const tierCodes: readonly VisualDamageTier[] = ['intact', 'damaged', 'critical', 'lost']
  return {
    tier: tierCodes[code & 0x3] ?? 'intact',
    holes: (code >> 2) & 0x1f,
    tears: (code >> 7) & 0x7,
    ribs: (code >> 10) & 0xf,
    strips: (code >> 14) & 0x7,
    stains: (code >> 17) & 0x7,
    fragments: (code >> 20) & 0x3,
  }
}

function mix32(value: number): number {
  let x = value >>> 0
  x ^= x >>> 16
  x = Math.imul(x, 0x7feb352d)
  x ^= x >>> 15
  x = Math.imul(x, 0x846ca68b)
  x ^= x >>> 16
  return x >>> 0
}

function mixStep(hash: number, code: number, index: number, odd: number): number {
  return mix32(hash ^ Math.imul(code + 1, odd) ^ Math.imul(index + 1, 0x9e3779b1))
}

/** 53-bit exact-integer hash of all seven encoded sections; 0 means fully intact. */
function signatureFromCodes(
  left: number,
  right: number,
  tail: number,
  structure: number,
  engine: number,
  fuel: number,
  guns: number,
): number {
  if ((left | right | tail | structure | engine | fuel | guns) === 0) return 0
  let h1 = 0x9e3779b9
  let h2 = 0x243f6a88
  h1 = mixStep(h1, left, 0, 0x85ebca6b)
  h2 = mixStep(h2, left, 0, 0xc2b2ae35)
  h1 = mixStep(h1, right, 1, 0x85ebca6b)
  h2 = mixStep(h2, right, 1, 0xc2b2ae35)
  h1 = mixStep(h1, tail, 2, 0x85ebca6b)
  h2 = mixStep(h2, tail, 2, 0xc2b2ae35)
  h1 = mixStep(h1, structure, 3, 0x85ebca6b)
  h2 = mixStep(h2, structure, 3, 0xc2b2ae35)
  h1 = mixStep(h1, engine, 4, 0x85ebca6b)
  h2 = mixStep(h2, engine, 4, 0xc2b2ae35)
  h1 = mixStep(h1, fuel, 5, 0x85ebca6b)
  h2 = mixStep(h2, fuel, 5, 0xc2b2ae35)
  h1 = mixStep(h1, guns, 6, 0x85ebca6b)
  h2 = mixStep(h2, guns, 6, 0xc2b2ae35)
  return (h1 & 0x1fffff) * 0x100000000 + h2
}

/** Numeric state signature; 0 means fully intact. */
export function visualDamageSignature(input: VisualDamageInput): number {
  const leaking = input.leakingFuel === true
  return signatureFromCodes(
    encodeSection('leftWing', sectionValue(input, 'leftWing'), input.wingDetached === 'left', leaking),
    encodeSection('rightWing', sectionValue(input, 'rightWing'), input.wingDetached === 'right', leaking),
    encodeSection('tail', sectionValue(input, 'tail'), false, leaking),
    encodeSection('structure', sectionValue(input, 'structure'), false, leaking),
    encodeSection('engine', sectionValue(input, 'engine'), false, leaking),
    encodeSection('fuel', sectionValue(input, 'fuel'), false, leaking),
    encodeSection('guns', sectionValue(input, 'guns'), false, leaking),
  )
}

export function computeVisualDamageState(input: VisualDamageInput): VisualDamageState {
  const leaking = input.leakingFuel === true
  const left = encodeSection('leftWing', sectionValue(input, 'leftWing'), input.wingDetached === 'left', leaking)
  const right = encodeSection('rightWing', sectionValue(input, 'rightWing'), input.wingDetached === 'right', leaking)
  const tail = encodeSection('tail', sectionValue(input, 'tail'), false, leaking)
  const structure = encodeSection('structure', sectionValue(input, 'structure'), false, leaking)
  const engine = encodeSection('engine', sectionValue(input, 'engine'), false, leaking)
  const fuel = encodeSection('fuel', sectionValue(input, 'fuel'), false, leaking)
  const guns = encodeSection('guns', sectionValue(input, 'guns'), false, leaking)
  return {
    leftWing: decodeSection(left),
    rightWing: decodeSection(right),
    tail: decodeSection(tail),
    structure: decodeSection(structure),
    engine: decodeSection(engine),
    fuel: decodeSection(fuel),
    guns: decodeSection(guns),
    key: signatureFromCodes(left, right, tail, structure, engine, fuel, guns),
  }
}

function emptyVisualDamageState(): VisualDamageState {
  const empty: VisualDamageSectionState = {
    tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0, stains: 0, fragments: 0,
  }
  return {
    leftWing: empty,
    rightWing: empty,
    tail: empty,
    structure: empty,
    engine: empty,
    fuel: empty,
    guns: empty,
    key: 0,
  }
}

// ---------------------------------------------------------------------------
// Shared GPU resources (created once per page, never per aircraft or per frame)
// ---------------------------------------------------------------------------

interface SharedDamageResources {
  readonly geometry: THREE.PlaneGeometry
  readonly holeTexture: THREE.Texture
  readonly tearTexture: THREE.Texture
  readonly stainTexture: THREE.Texture
  readonly holeMaterial: THREE.MeshBasicMaterial
  readonly tearMaterial: THREE.MeshBasicMaterial
  readonly solidMaterial: THREE.MeshBasicMaterial
  readonly stainMaterial: THREE.MeshBasicMaterial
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

/** Neutral grey/white stain mask; per-instance colour supplies oil or fuel tint. */
function drawStainTexture(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h)
  const cx = w / 2
  const cy = h / 2
  const r = w * 0.45
  const rng = makeRng(0x51a1f00d)

  const outerRadii = Array.from({ length: 34 }, () => r * (0.7 + rng() * 0.28))
  drawRaggedBlob(ctx, cx, cy, outerRadii.length, index => outerRadii[index]!)
  const fill = ctx.createRadialGradient(cx, cy, r * 0.04, cx, cy, r)
  fill.addColorStop(0, 'rgba(255,255,255,0.92)')
  fill.addColorStop(0.42, 'rgba(232,232,232,0.72)')
  fill.addColorStop(0.76, 'rgba(155,155,155,0.4)')
  fill.addColorStop(1, 'rgba(100,100,100,0)')
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = 'rgba(95,95,95,0.5)'
  ctx.lineWidth = Math.max(2, w / 60)
  ctx.stroke()

  const innerRadii = Array.from({ length: 26 }, () => r * (0.34 + rng() * 0.2))
  drawRaggedBlob(ctx, cx, cy, innerRadii.length, index => innerRadii[index]!)
  ctx.fillStyle = 'rgba(195,195,195,0.16)'
  ctx.fill()

  ctx.lineCap = 'round'
  for (let i = 0; i < 12; i++) {
    const angle = rng() * Math.PI * 2
    const r0 = r * (0.18 + rng() * 0.38)
    const r1 = r * (0.48 + rng() * 0.44)
    ctx.strokeStyle = `rgba(132,132,132,${(0.10 + rng() * 0.12).toFixed(3)})`
    ctx.lineWidth = Math.max(1.5, w * (0.008 + rng() * 0.012))
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0)
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1)
    ctx.stroke()
  }
}

function createDamageTexture(
  size: number,
  name: string,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      draw(ctx, size, size)
      const texture = new THREE.CanvasTexture(canvas)
      texture.name = name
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
  texture.name = name
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function getSharedResources(): SharedDamageResources {
  if (sharedResources) return sharedResources
  const geometry = new THREE.PlaneGeometry(1, 1)
  geometry.name = 'visual_damage_quad'
  const holeTexture = createDamageTexture(128, 'visual_damage_hole', drawHoleTexture)
  const tearTexture = createDamageTexture(256, 'visual_damage_tear', drawTearTexture)
  const stainTexture = createDamageTexture(256, 'visual_damage_stain', drawStainTexture)
  const decalOptions = {
    transparent: true,
    alphaTest: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  } as const
  sharedResources = {
    geometry,
    holeTexture,
    tearTexture,
    stainTexture,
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
    stainMaterial: new THREE.MeshBasicMaterial({
      ...decalOptions,
      alphaTest: 0.015,
      map: stainTexture,
    }),
  }
  return sharedResources
}

/** Shared resource footprint used by every visual-damage controller. */
export function getVisualDamageResourceStats(): VisualDamageResourceStats {
  getSharedResources()
  return {
    geometries: 1,
    textures: 3,
    materials: 4,
    maxInstances:
      LAYER_CAPACITY.holes + LAYER_CAPACITY.tears +
      LAYER_CAPACITY.solids + LAYER_CAPACITY.stains,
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

interface ParametricSurface {
  readonly kind: 'parametric'
  readonly sample: (u: number, t: number) => SurfacePoint
}

type TopSurface = AirfoilTopSurface | FokkerTailSurface | ParametricSurface
type DamageSurface = TopSurface

interface SolidFeature {
  readonly matrix: THREE.Matrix4
  readonly color: THREE.Color
}

interface SectionLayout {
  readonly holes: readonly SolidFeature[]
  readonly tears: readonly SolidFeature[]
  readonly tearRibs: readonly (readonly SolidFeature[])[]
  readonly strips: readonly SolidFeature[]
  readonly stains: readonly SolidFeature[]
  readonly fragments: readonly SolidFeature[]
}

interface AircraftDamageLayout {
  readonly leftWing: SectionLayout
  readonly rightWing: SectionLayout
  readonly tail: SectionLayout
  readonly structure: SectionLayout
  readonly engine: SectionLayout
  readonly fuel: SectionLayout
  readonly guns: SectionLayout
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

function sampleTopSurface(surface: DamageSurface, u: number, t: number): SurfacePoint {
  const uu = clamp01(u)
  const tt = clamp01(t)
  if (surface.kind === 'parametric') return surface.sample(uu, tt)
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
  if (surface.kind === 'parametric') return surface
  if (surface.kind === 'airfoil') {
    return { ...surface, xMinAbs, xMaxAbs, tMin, tMax }
  }
  return { ...surface, xMaxAbs, tMin, tMax }
}

// --- Airframe fuselage / cowling profiles (mirror the model geometry stations) ---

const CAMEL_FUSELAGE_STATIONS: readonly FuselageStation[] = [
  { z: -1.42, halfWidth: 0.442, bottomY: -0.442, shoulderY: 0.25, topY: 0.442, roundness: 0.96 },
  { z: -1.32, halfWidth: 0.432, bottomY: -0.445, shoulderY: 0.285, topY: 0.495, roundness: 0.45 },
  { z: -1.06, halfWidth: 0.422, bottomY: -0.445, shoulderY: 0.295, topY: 0.555, roundness: 0.14 },
  { z: -0.72, halfWidth: 0.418, bottomY: -0.442, shoulderY: 0.295, topY: 0.585, roundness: 0.08 },
  { z: -0.44, halfWidth: 0.414, bottomY: -0.438, shoulderY: 0.292, topY: 0.535, roundness: 0.06 },
  { z: -0.32, halfWidth: 0.41, bottomY: -0.435, shoulderY: 0.288, topY: 0.475, roundness: 0.05 },
  { z: -0.1, halfWidth: 0.405, bottomY: -0.428, shoulderY: 0.282, topY: 0.46, roundness: 0.04 },
  { z: 0.14, halfWidth: 0.398, bottomY: -0.418, shoulderY: 0.278, topY: 0.45, roundness: 0.04 },
  { z: 0.36, halfWidth: 0.388, bottomY: -0.405, shoulderY: 0.272, topY: 0.442, roundness: 0.04 },
  { z: 0.72, halfWidth: 0.352, bottomY: -0.372, shoulderY: 0.264, topY: 0.412, roundness: 0.03 },
  { z: 1.24, halfWidth: 0.29, bottomY: -0.318, shoulderY: 0.252, topY: 0.368, roundness: 0.02 },
  { z: 1.84, halfWidth: 0.214, bottomY: -0.25, shoulderY: 0.236, topY: 0.322, roundness: 0.02 },
  { z: 2.46, halfWidth: 0.128, bottomY: -0.172, shoulderY: 0.218, topY: 0.282, roundness: 0.02 },
  { z: 2.9, halfWidth: 0.062, bottomY: -0.116, shoulderY: 0.205, topY: 0.258, roundness: 0.02 },
  { z: 3.12, halfWidth: 0.028, bottomY: -0.088, shoulderY: 0.198, topY: 0.246, roundness: 0.02 },
]

const FOKKER_FUSELAGE_STATIONS: readonly FuselageStation[] = [
  { z: -1.42, halfWidth: 0.44, bottomY: -0.44, shoulderY: 0.24, topY: 0.44, roundness: 0.96 },
  { z: -1.24, halfWidth: 0.425, bottomY: -0.44, shoulderY: 0.26, topY: 0.468, roundness: 0.62 },
  { z: -0.92, halfWidth: 0.405, bottomY: -0.435, shoulderY: 0.28, topY: 0.478, roundness: 0.24 },
  { z: -0.52, halfWidth: 0.395, bottomY: -0.43, shoulderY: 0.285, topY: 0.472, roundness: 0.12 },
  { z: -0.1, halfWidth: 0.39, bottomY: -0.425, shoulderY: 0.282, topY: 0.462, roundness: 0.08 },
  { z: 0.22, halfWidth: 0.382, bottomY: -0.415, shoulderY: 0.278, topY: 0.448, roundness: 0.06 },
  { z: 0.56, halfWidth: 0.364, bottomY: -0.396, shoulderY: 0.274, topY: 0.432, roundness: 0.05 },
  { z: 0.96, halfWidth: 0.328, bottomY: -0.362, shoulderY: 0.264, topY: 0.404, roundness: 0.04 },
  { z: 1.48, halfWidth: 0.268, bottomY: -0.308, shoulderY: 0.252, topY: 0.366, roundness: 0.03 },
  { z: 2.04, halfWidth: 0.194, bottomY: -0.242, shoulderY: 0.236, topY: 0.324, roundness: 0.02 },
  { z: 2.58, halfWidth: 0.112, bottomY: -0.174, shoulderY: 0.22, topY: 0.286, roundness: 0.02 },
  { z: 2.98, halfWidth: 0.048, bottomY: -0.124, shoulderY: 0.208, topY: 0.26, roundness: 0.02 },
  { z: 3.18, halfWidth: 0.022, bottomY: -0.102, shoulderY: 0.202, topY: 0.248, roundness: 0.02 },
]

interface CowlProfile {
  readonly zFront: number
  readonly radii: readonly (readonly [number, number])[]
}

const CAMEL_COWL_PROFILE: CowlProfile = {
  zFront: -1.87,
  radii: [
    [0, 0.285], [0.015, 0.325], [0.045, 0.385], [0.105, 0.432],
    [0.185, 0.45], [0.34, 0.452], [0.455, 0.446],
  ],
}

const FOKKER_COWL_PROFILE: CowlProfile = {
  zFront: -1.8,
  radii: [
    [0, 0.285], [0.004, 0.355], [0.016, 0.42], [0.056, 0.448],
    [0.17, 0.452], [0.388, 0.448],
  ],
}

function interpolateFuselageStation(stations: readonly FuselageStation[], z: number): FuselageStation {
  const first = stations[0]!
  const last = stations[stations.length - 1]!
  const zc = Math.max(first.z, Math.min(last.z, z))
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i]!
    const b = stations[i + 1]!
    if (zc <= b.z) {
      const t = (zc - a.z) / Math.max(1e-6, b.z - a.z)
      return {
        z: zc,
        halfWidth: THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, t),
        bottomY: THREE.MathUtils.lerp(a.bottomY, b.bottomY, t),
        shoulderY: THREE.MathUtils.lerp(a.shoulderY, b.shoulderY, t),
        topY: THREE.MathUtils.lerp(a.topY, b.topY, t),
        roundness: THREE.MathUtils.lerp(a.roundness, b.roundness, t),
      }
    }
  }
  return { ...last, z: zc }
}

function sampleFuselageRing(station: FuselageStation, v: number): { x: number; y: number } {
  const theta = v * Math.PI * 2
  const sx = Math.sin(theta)
  const cy = -Math.cos(theta)
  const midY = (station.bottomY + station.topY) * 0.5
  const halfH = (station.topY - station.bottomY) * 0.5
  const circleX = sx * station.halfWidth
  const circleY = midY + cy * halfH

  let boxX: number
  let boxY: number
  const absV = v <= 0.5 ? v : 1 - v
  const signX = v <= 0.5 ? 1 : -1
  if (absV < 0.14) {
    const t = absV / 0.14
    boxX = signX * station.halfWidth * t
    boxY = station.bottomY + 0.025 * (1 - Math.cos(t * Math.PI * 0.5)) *
      (station.shoulderY - station.bottomY)
  } else if (absV < 0.34) {
    const t = (absV - 0.14) / 0.2
    boxX = signX * station.halfWidth * (1 + 0.015 * Math.sin(t * Math.PI))
    boxY = THREE.MathUtils.lerp(
      station.bottomY + 0.025 * (station.shoulderY - station.bottomY),
      station.shoulderY,
      t,
    )
  } else {
    const t = (absV - 0.34) / 0.16
    const angle = t * Math.PI * 0.5
    boxX = signX * station.halfWidth * Math.cos(angle)
    boxY = station.shoulderY + (station.topY - station.shoulderY) * Math.sin(angle)
  }
  const r = Math.max(0, Math.min(1, station.roundness))
  return {
    x: THREE.MathUtils.lerp(boxX, circleX, r),
    y: THREE.MathUtils.lerp(boxY, circleY, r),
  }
}

function sampleFuselagePosition(
  stations: readonly FuselageStation[],
  v: number,
  z: number,
): THREE.Vector3 {
  const station = interpolateFuselageStation(stations, z)
  const ring = sampleFuselageRing(station, clamp01(v))
  return new THREE.Vector3(ring.x, ring.y, station.z)
}

function computeFuselageSurfacePoint(
  stations: readonly FuselageStation[],
  v: number,
  z: number,
): SurfacePoint {
  const vc = clamp01(v)
  const station = interpolateFuselageStation(stations, z)
  const zc = station.z
  const position = sampleFuselagePosition(stations, vc, zc)
  const epsV = 0.004
  const epsZ = 0.008
  const dV = sampleFuselagePosition(stations, Math.min(1, vc + epsV), zc)
    .sub(sampleFuselagePosition(stations, Math.max(0, vc - epsV), zc))
  const dZ = sampleFuselagePosition(stations, vc, zc + epsZ)
    .sub(sampleFuselagePosition(stations, vc, zc - epsZ))
  const normal = new THREE.Vector3().crossVectors(dV, dZ)
  if (normal.lengthSq() < 1e-12) {
    normal.set(0, 1, 0)
  } else {
    normal.normalize()
  }
  const midY = (station.bottomY + station.topY) * 0.5
  if (normal.x * position.x + normal.y * (position.y - midY) < 0) normal.negate()
  const tangentX = dV.clone().addScaledVector(normal, -dV.dot(normal))
  if (tangentX.lengthSq() < 1e-12) tangentX.set(0, 0, -1)
  else tangentX.normalize()
  const tangentY = new THREE.Vector3().crossVectors(normal, tangentX).normalize()
  const basis = new THREE.Matrix4().makeBasis(tangentX, tangentY, normal)
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(basis)
  return { position, normal, quaternion }
}

function makeFuselageSurface(
  stations: readonly FuselageStation[],
  vMin: number,
  vMax: number,
  zMin: number,
  zMax: number,
): ParametricSurface {
  return {
    kind: 'parametric',
    sample: (u, t) => computeFuselageSurfacePoint(
      stations,
      THREE.MathUtils.lerp(vMin, vMax, u),
      THREE.MathUtils.lerp(zMin, zMax, t),
    ),
  }
}

function cowlRadiusAt(profile: CowlProfile, z: number): number {
  const last = profile.radii[profile.radii.length - 1]!
  const t = Math.max(0, Math.min(last[0], z - profile.zFront))
  for (let i = 0; i < profile.radii.length - 1; i++) {
    const a = profile.radii[i]!
    const b = profile.radii[i + 1]!
    if (t <= b[0]) {
      const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0])
      return THREE.MathUtils.lerp(a[1], b[1], k)
    }
  }
  return last[1]
}

function computeCowlSurfacePoint(profile: CowlProfile, angle: number, z: number): SurfacePoint {
  const radius = cowlRadiusAt(profile, z)
  const eps = 0.004
  const slope = (cowlRadiusAt(profile, z + eps) - cowlRadiusAt(profile, z - eps)) / (2 * eps)
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const position = new THREE.Vector3(sin * radius, cos * radius, z)
  const normal = new THREE.Vector3(sin, cos, -slope).normalize()
  const tangentX = new THREE.Vector3(cos, -sin, 0).normalize()
  const tangentY = new THREE.Vector3().crossVectors(normal, tangentX).normalize()
  const basis = new THREE.Matrix4().makeBasis(tangentX, tangentY, normal)
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(basis)
  return { position, normal, quaternion }
}

function makeCowlSurface(
  profile: CowlProfile,
  angleMinDeg: number,
  angleMaxDeg: number,
  zMin: number,
  zMax: number,
): ParametricSurface {
  const a0 = THREE.MathUtils.degToRad(angleMinDeg)
  const a1 = THREE.MathUtils.degToRad(angleMaxDeg)
  return {
    kind: 'parametric',
    sample: (u, t) => computeCowlSurfacePoint(
      profile,
      THREE.MathUtils.lerp(a0, a1, u),
      THREE.MathUtils.lerp(zMin, zMax, t),
    ),
  }
}

// --- Section layout builder ---

type FeatureKind = 'hole' | 'tear' | 'strip' | 'stain' | 'fragment'

interface SectionBuildSpec {
  readonly surfaces: readonly DamageSurface[]
  readonly stripSurfaces: readonly DamageSurface[]
  readonly stainSurfaces?: readonly DamageSurface[]
  readonly fragmentSurfaces?: readonly DamageSurface[]
  readonly holePattern: readonly number[]
  readonly tearPattern: readonly number[]
  readonly stripPattern: readonly number[]
  readonly stainPattern?: readonly number[]
  readonly fragmentPattern?: readonly number[]
  readonly limits: {
    readonly holes: number
    readonly tears?: number
    readonly strips?: number
    readonly stains?: number
    readonly fragments?: number
  }
  readonly seed: number
  readonly holeSize: readonly [number, number]
  readonly tearSize: readonly [number, number, number, number]
  readonly ribWidth: number
  readonly ribsPerTear?: number
  readonly stripSize: readonly [number, number, number, number]
  readonly stainSize?: readonly [number, number, number, number]
  readonly fragmentSize?: readonly [number, number, number, number]
  readonly holeColor?: string
  readonly tearColor?: string
  readonly stripColors?: readonly string[]
  readonly stainColor?: string
  readonly fragmentColors?: readonly string[]
  readonly holeOffset?: number
  readonly tearOffset?: number
  readonly ribOffset?: number
  readonly stripOffset?: number
  readonly stainOffset?: number
  readonly fragmentOffset?: number
}

const WOOD_COLORS = ['#cfa66a', '#b98b52', '#d8b47a', '#a97b44', '#c49a5e'] as const
const STRIP_COLORS = ['#b8a47a', '#a8936b', '#c4b28a', '#97845f'] as const
const GUN_FRAGMENT_COLORS = ['#34383c', '#484d51', '#25282b'] as const
const COWL_HOLE_COLOR = '#969b9e'
const COWL_TEAR_COLOR = '#7f8487'
const GUN_HOLE_COLOR = '#6f7477'
const OIL_STAIN_COLOR = '#1c130b'
const FUEL_STAIN_COLOR = '#c9771c'

function buildSectionLayout(spec: SectionBuildSpec): SectionLayout {
  const holes: SolidFeature[] = []
  const tears: SolidFeature[] = []
  const tearRibs: SolidFeature[][] = []
  const strips: SolidFeature[] = []
  const stains: SolidFeature[] = []
  const fragments: SolidFeature[] = []

  const entries: Record<FeatureKind, { pattern: readonly number[]; surfaces: readonly DamageSurface[] }> = {
    hole: { pattern: spec.holePattern, surfaces: spec.surfaces },
    tear: { pattern: spec.tearPattern, surfaces: spec.surfaces },
    strip: { pattern: spec.stripPattern, surfaces: spec.stripSurfaces },
    stain: { pattern: spec.stainPattern ?? [0], surfaces: spec.stainSurfaces ?? [] },
    fragment: {
      pattern: spec.fragmentPattern ?? [0],
      surfaces: spec.fragmentSurfaces ?? spec.surfaces,
    },
  }

  const nextPoint = (
    kind: FeatureKind,
    index: number,
    seedOffset: number,
    counters: Map<string, number>,
  ): { point: SurfacePoint; rng: () => number } => {
    const entry = entries[kind]
    const surfaceIndex = entry.pattern[index % entry.pattern.length] ?? 0
    const surface = entry.surfaces[surfaceIndex] ?? entry.surfaces[0]
    if (!surface) throw new Error(`visual damage ${kind} surface missing`)
    const counterKey = `${kind}:${surfaceIndex}`
    const localIndex = counters.get(counterKey) ?? 0
    counters.set(counterKey, localIndex + 1)
    const kindOffset = kind === 'hole' ? 0 : kind === 'tear' ? 0.37 :
      kind === 'strip' ? 0.71 : kind === 'stain' ? 0.19 : 0.53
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

  const holeColor = new THREE.Color(spec.holeColor ?? '#ffffff')
  const holeOffset = spec.holeOffset ?? 0.03
  for (let i = 0; i < spec.limits.holes; i++) {
    const { point, rng } = nextPoint('hole', i, 0x1f123bb5, counters)
    const base = THREE.MathUtils.lerp(spec.holeSize[0], spec.holeSize[1], rng())
    const width = base * (0.86 + rng() * 0.28)
    const length = base * (0.86 + rng() * 0.28)
    const angle = rng() * Math.PI * 2
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, holeOffset)
    scale.set(width, length, 1)
    matrix.compose(position, spin.copy(point.quaternion).multiply(spin), scale)
    holes.push({ matrix: matrix.clone(), color: holeColor })
  }

  const tearColor = new THREE.Color(spec.tearColor ?? '#ffffff')
  const tearOffset = spec.tearOffset ?? 0.026
  const ribOffset = spec.ribOffset ?? 0.058
  const ribsPerTear = spec.ribsPerTear ?? RIBS_PER_TEAR
  for (let i = 0; i < (spec.limits.tears ?? 0); i++) {
    const { point, rng } = nextPoint('tear', i, 0x6d2b79f5, counters)
    const width = THREE.MathUtils.lerp(spec.tearSize[0], spec.tearSize[1], rng())
    const length = THREE.MathUtils.lerp(spec.tearSize[2], spec.tearSize[3], rng())
    const angle = (rng() - 0.5) * 1.1
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, tearOffset)
    scale.set(width, length, 1)
    matrix.compose(position, point.quaternion.clone().multiply(spin), scale)
    tears.push({ matrix: matrix.clone(), color: tearColor })

    const ribs: SolidFeature[] = []
    for (let r = 0; r < ribsPerTear; r++) {
      const baseOffset = r === 0 ? -0.2 : r === 1 ? 0.19 : (r - 1) * 0.19
      const ribOffsetX = baseOffset * width + (r === 1 ? (rng() - 0.5) * 0.06 : 0)
      basisX.set(1, 0, 0).applyQuaternion(point.quaternion)
      basisY.set(0, 1, 0).applyQuaternion(point.quaternion)
      basisZ.set(0, 0, 1).applyQuaternion(point.quaternion)
      basis.makeBasis(basisX, basisY, basisZ)
      const ribQuat = new THREE.Quaternion().setFromRotationMatrix(basis)
      const ribLength = length * (1.22 + r * 0.26)
      const ribWidth = spec.ribWidth * (0.85 + rng() * 0.35)
      position.copy(point.position)
        .addScaledVector(point.normal, ribOffset)
        .addScaledVector(basisX, ribOffsetX)
      scale.set(ribWidth, ribLength, 1)
      const ribMatrix = new THREE.Matrix4().compose(position, ribQuat, scale)
      const color = new THREE.Color(WOOD_COLORS[(i + r) % WOOD_COLORS.length]!)
      ribs.push({ matrix: ribMatrix, color })
    }
    tearRibs.push(ribs)
  }

  const stripColors = spec.stripColors ?? STRIP_COLORS
  const stripOffset = spec.stripOffset ?? 0.026
  for (let i = 0; i < (spec.limits.strips ?? 0); i++) {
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
      .addScaledVector(point.normal, stripOffset)
      .addScaledVector(direction, length * 0.5)
    scale.set(width, length, 1)
    const stripMatrix = new THREE.Matrix4().compose(position, stripQuat, scale)
    strips.push({
      matrix: stripMatrix,
      color: new THREE.Color(stripColors[(i + spec.seed) % stripColors.length]!),
    })
  }

  const stainSize = spec.stainSize ?? [0.14, 0.24, 0.22, 0.38]
  const stainOffset = spec.stainOffset ?? 0.014
  const stainColor = new THREE.Color(spec.stainColor ?? OIL_STAIN_COLOR)
  for (let i = 0; i < (spec.limits.stains ?? 0); i++) {
    const { point, rng } = nextPoint('stain', i, 0x2f6e8a11, counters)
    const width = THREE.MathUtils.lerp(stainSize[0], stainSize[1], rng())
    const length = THREE.MathUtils.lerp(stainSize[2], stainSize[3], rng())
    const angle = (rng() - 0.5) * 0.65
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, stainOffset)
    scale.set(width, length, 1)
    matrix.compose(position, point.quaternion.clone().multiply(spin), scale)
    stains.push({ matrix: matrix.clone(), color: stainColor })
  }

  const fragmentSize = spec.fragmentSize ?? [0.022, 0.045, 0.07, 0.13]
  const fragmentOffset = spec.fragmentOffset ?? 0.022
  const fragmentColors = spec.fragmentColors ?? GUN_FRAGMENT_COLORS
  for (let i = 0; i < (spec.limits.fragments ?? 0); i++) {
    const { point, rng } = nextPoint('fragment', i, 0x5c1f9b43, counters)
    const width = THREE.MathUtils.lerp(fragmentSize[0], fragmentSize[1], rng())
    const length = THREE.MathUtils.lerp(fragmentSize[2], fragmentSize[3], rng())
    const angle = rng() * Math.PI * 2
    spin.setFromAxisAngle(Z_AXIS, angle)
    position.copy(point.position).addScaledVector(point.normal, fragmentOffset)
    scale.set(width, length, 1)
    matrix.compose(position, point.quaternion.clone().multiply(spin), scale)
    fragments.push({
      matrix: matrix.clone(),
      color: new THREE.Color(fragmentColors[(i + spec.seed) % fragmentColors.length]!),
    })
  }

  return { holes, tears, tearRibs, strips, stains, fragments }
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

function buildAirframeSections(isFokker: boolean): {
  structure: SectionLayout
  engine: SectionLayout
  fuel: SectionLayout
  guns: SectionLayout
} {
  const stations = isFokker ? FOKKER_FUSELAGE_STATIONS : CAMEL_FUSELAGE_STATIONS
  const cowl = isFokker ? FOKKER_COWL_PROFILE : CAMEL_COWL_PROFILE
  const seedShift = isFokker ? 0x11111111 : 0
  const structureZ: readonly [number, number] = isFokker ? [0.72, 2.48] : [0.66, 2.44]
  const fuelSideZ: readonly [number, number] = isFokker ? [-0.84, 0.5] : [-0.86, 0.48]
  const fuelTopZ: readonly [number, number] = isFokker ? [-0.84, -0.42] : [-0.86, -0.44]
  const gunZ: readonly [number, number] = isFokker ? [-1.1, -0.3] : [-1.2, -0.34]
  const cowlZ: readonly [number, number] = isFokker ? [-1.76, -1.43] : [-1.83, -1.44]

  // Fuselage structure: visible top spine/shoulders first, then side fabric.
  const structureTopR = makeFuselageSurface(stations, 0.35, 0.49, structureZ[0], structureZ[1])
  const structureTopL = makeFuselageSurface(stations, 0.51, 0.65, structureZ[0], structureZ[1])
  const structureSideR = makeFuselageSurface(stations, 0.16, 0.33, structureZ[0], structureZ[1])
  const structureSideL = makeFuselageSurface(stations, 0.67, 0.84, structureZ[0], structureZ[1])
  const structureSurfaces = isFokker
    ? [structureSideR, structureSideL, structureTopR, structureTopL]
    : [structureTopR, structureTopL, structureSideR, structureSideL]
  const structure = buildSectionLayout({
    surfaces: structureSurfaces,
    stripSurfaces: structureSurfaces,
    holePattern: [0, 1, 0, 1, 0, 1, 0, 1, 2, 3, 2, 3, 0, 1],
    tearPattern: [0, 1, 0, 1],
    stripPattern: [0, 1, 0, 1, 2, 3],
    limits: STRUCTURE_LIMITS,
    seed: 0x4d5e6f70 + seedShift,
    holeSize: [0.085, 0.14],
    tearSize: [0.28, 0.44, 0.2, 0.32],
    ribWidth: 0.042,
    stripSize: [0.03, 0.05, 0.28, 0.44],
    holeOffset: 0.022,
    tearOffset: 0.02,
    ribOffset: 0.04,
    stripOffset: 0.026,
  })

  // Engine: upper/rear cowling punctures and torn skin, plus restrained visible oil stains.
  const cowlTopR = makeCowlSurface(cowl, 5, 55, cowlZ[0], cowlZ[1])
  const cowlTopL = makeCowlSurface(cowl, -55, -5, cowlZ[0], cowlZ[1])
  const cowlSideR = makeCowlSurface(cowl, 55, isFokker ? 120 : 128, cowlZ[0], cowlZ[1])
  const cowlSideL = makeCowlSurface(cowl, isFokker ? -120 : -128, -55, cowlZ[0], cowlZ[1])
  const cowlSurfaces = isFokker
    ? [cowlSideR, cowlSideL, cowlTopR, cowlTopL]
    : [cowlTopR, cowlTopL, cowlSideR, cowlSideL]
  const engineBayTopR = makeFuselageSurface(stations, 0.34, 0.45, -1.38, -1.02)
  const engineBayTopL = makeFuselageSurface(stations, 0.55, 0.66, -1.38, -1.02)
  const engineBaySideR = makeFuselageSurface(stations, 0.17, 0.32, -1.38, -1.02)
  const engineBaySideL = makeFuselageSurface(stations, 0.68, 0.83, -1.38, -1.02)
  const engineTrailR = makeFuselageSurface(stations, 0.36, 0.46, -1.25, -0.55)
  const engineTrailL = makeFuselageSurface(stations, 0.54, 0.64, -1.25, -0.55)
  const engineAftTrailZ: readonly [number, number] = isFokker ? [0.7, 1.05] : [0.42, 0.95]
  const engineAftTrailR = makeFuselageSurface(stations, 0.3, 0.43, engineAftTrailZ[0], engineAftTrailZ[1])
  const engineAftTrailL = makeFuselageSurface(stations, 0.57, 0.7, engineAftTrailZ[0], engineAftTrailZ[1])
  const engineStainSurfaces = isFokker
    ? [
      engineAftTrailR, engineAftTrailL, cowlSideR, cowlSideL,
      engineBaySideR, engineBaySideL, engineTrailR, engineTrailL,
      engineBayTopR, engineBayTopL, cowlTopR, cowlTopL,
    ]
    : [
      engineAftTrailR, engineAftTrailL, engineTrailR, engineTrailL,
      engineBayTopR, engineBayTopL, cowlTopR, cowlTopL,
      cowlSideR, cowlSideL, engineBaySideR, engineBaySideL,
    ]
  const engine = buildSectionLayout({
    surfaces: cowlSurfaces,
    stripSurfaces: [],
    stainSurfaces: engineStainSurfaces,
    holePattern: [0, 1, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1],
    tearPattern: [0, 1, 0, 1, 2, 3],
    stripPattern: [0],
    stainPattern: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    limits: ENGINE_LIMITS,
    seed: 0x5e6f7081 + seedShift,
    holeSize: [0.065, 0.105],
    tearSize: [0.2, 0.32, 0.16, 0.26],
    ribWidth: 0.02,
    ribsPerTear: 0,
    stripSize: [0.02, 0.03, 0.1, 0.15],
    stainSize: [0.22, 0.34, 0.38, 0.58],
    holeColor: COWL_HOLE_COLOR,
    tearColor: COWL_TEAR_COLOR,
    stainColor: OIL_STAIN_COLOR,
    holeOffset: 0.02,
    tearOffset: 0.018,
    stainOffset: 0.016,
  })

  // Fuel: localized tank-skin punctures and leaking-only staining. Stains alternate
  // between the rear deck (chase view) and forward shoulders (cockpit view).
  const fuelDeckZ: readonly [number, number] = isFokker ? [0.68, 1.0] : [0.62, 0.95]
  const fuelRearDeckR = makeFuselageSurface(stations, 0.36, 0.49, fuelDeckZ[0], fuelDeckZ[1])
  const fuelRearDeckL = makeFuselageSurface(stations, 0.51, 0.64, fuelDeckZ[0], fuelDeckZ[1])
  const fuelRearUpperR = makeFuselageSurface(stations, 0.28, 0.36, -0.15, fuelSideZ[1])
  const fuelRearUpperL = makeFuselageSurface(stations, 0.64, 0.72, -0.15, fuelSideZ[1])
  const fuelForwardTopR = makeFuselageSurface(stations, 0.35, 0.46, fuelTopZ[0], fuelTopZ[1])
  const fuelForwardTopL = makeFuselageSurface(stations, 0.54, 0.65, fuelTopZ[0], fuelTopZ[1])
  const fuelSideR = makeFuselageSurface(stations, 0.14, 0.33, fuelSideZ[0], fuelSideZ[1])
  const fuelSideL = makeFuselageSurface(stations, 0.67, 0.86, fuelSideZ[0], fuelSideZ[1])
  const fuelBellyR = makeFuselageSurface(stations, 0.02, 0.13, fuelSideZ[0], fuelSideZ[1])
  const fuelBellyL = makeFuselageSurface(stations, 0.87, 0.98, fuelSideZ[0], fuelSideZ[1])
  const fuelHoleSurfaces = isFokker
    ? [
      fuelSideR, fuelSideL, fuelRearUpperR, fuelRearUpperL,
      fuelForwardTopR, fuelForwardTopL, fuelRearDeckR, fuelRearDeckL,
    ]
    : [
      fuelForwardTopR, fuelForwardTopL, fuelRearDeckR, fuelRearDeckL, fuelSideR, fuelSideL,
    ]
  const fuelStainSurfaces = isFokker
    ? [
      fuelSideR, fuelSideL, fuelRearUpperR, fuelRearUpperL,
      fuelForwardTopR, fuelForwardTopL, fuelRearDeckR, fuelRearDeckL, fuelBellyR, fuelBellyL,
    ]
    : [
      fuelRearDeckR, fuelForwardTopR, fuelRearDeckL, fuelForwardTopL,
      fuelSideR, fuelSideL, fuelRearUpperR, fuelRearUpperL, fuelBellyR, fuelBellyL,
    ]
  const fuel = buildSectionLayout({
    surfaces: fuelHoleSurfaces,
    stripSurfaces: [],
    stainSurfaces: fuelStainSurfaces,
    holePattern: [0, 1, 2, 3, 0, 1, 2, 3, 4, 5],
    tearPattern: [0],
    stripPattern: [0],
    stainPattern: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    limits: FUEL_LIMITS,
    seed: 0x6f708192 + seedShift,
    holeSize: [0.075, 0.12],
    tearSize: [0.1, 0.15, 0.1, 0.15],
    ribWidth: 0.02,
    ribsPerTear: 0,
    stripSize: [0.02, 0.03, 0.15, 0.25],
    stainSize: [0.26, 0.38, 0.38, 0.58],
    holeColor: '#ffffff',
    stainColor: FUEL_STAIN_COLOR,
    holeOffset: 0.02,
    stainOffset: 0.016,
  })

  // Guns: visible mount damage on the outer shoulders beside the gun breeches, plus
  // lower side scuffs near the receiver mounts, outside the central sightline.
  const gunMountR = makeFuselageSurface(stations, 0.35, 0.43, gunZ[0] + 0.55, gunZ[1])
  const gunMountL = makeFuselageSurface(stations, 0.57, 0.65, gunZ[0] + 0.55, gunZ[1])
  const gunSideR = makeFuselageSurface(stations, 0.27, 0.34, -1.1, -0.45)
  const gunSideL = makeFuselageSurface(stations, 0.66, 0.73, -1.1, -0.45)
  const gunSurfaces = isFokker
    ? [gunSideR, gunSideL, gunMountR, gunMountL]
    : [gunMountR, gunMountL, gunSideR, gunSideL]
  const guns = buildSectionLayout({
    surfaces: gunSurfaces,
    stripSurfaces: [],
    fragmentSurfaces: gunSurfaces,
    holePattern: [0, 1, 0, 1, 2, 3, 2, 3],
    tearPattern: [0],
    stripPattern: [0],
    fragmentPattern: [0, 1, 0, 1],
    limits: GUNS_LIMITS,
    seed: 0x708192a3 + seedShift,
    holeSize: [0.08, 0.14],
    tearSize: [0.1, 0.15, 0.1, 0.15],
    ribWidth: 0.02,
    ribsPerTear: 0,
    stripSize: [0.02, 0.03, 0.1, 0.15],
    fragmentSize: [0.05, 0.09, 0.14, 0.24],
    holeColor: GUN_HOLE_COLOR,
    fragmentColors: GUN_FRAGMENT_COLORS,
    holeOffset: 0.022,
    fragmentOffset: 0.03,
  })

  return { structure, engine, fuel, guns }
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
  const airframe = buildAirframeSections(isFokker)
  const layout: AircraftDamageLayout = { leftWing, rightWing, tail, ...airframe }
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
  private readonly stainsMesh: THREE.InstancedMesh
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
  private activeFragments = 0
  private activeStains = 0

  constructor(aircraft: AircraftInstance) {
    const resources = getSharedResources()
    this.layout = getAircraftDamageLayout(aircraft)

    this.holesMesh = new THREE.InstancedMesh(resources.geometry, resources.holeMaterial, LAYER_CAPACITY.holes)
    this.holesMesh.name = 'visual_damage_holes'
    this.tearsMesh = new THREE.InstancedMesh(resources.geometry, resources.tearMaterial, LAYER_CAPACITY.tears)
    this.tearsMesh.name = 'visual_damage_tears'
    this.solidsMesh = new THREE.InstancedMesh(resources.geometry, resources.solidMaterial, LAYER_CAPACITY.solids)
    this.solidsMesh.name = 'visual_damage_ribs_and_strips'
    this.stainsMesh = new THREE.InstancedMesh(resources.geometry, resources.stainMaterial, LAYER_CAPACITY.stains)
    this.stainsMesh.name = 'visual_damage_oil_and_fuel_stains'

    for (const mesh of [this.holesMesh, this.tearsMesh, this.solidsMesh, this.stainsMesh]) {
      mesh.frustumCulled = false
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.visible = false
      mesh.count = 0
      for (let i = 0; i < mesh.instanceMatrix.count; i++) {
        mesh.setMatrixAt(i, ZERO_MATRIX)
        mesh.setColorAt(i, WHITE)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      this.group.add(mesh)
    }
    this.stainsMesh.renderOrder = 1
    this.holesMesh.renderOrder = 2
    this.tearsMesh.renderOrder = 2
    this.solidsMesh.renderOrder = 3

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
    const stains = this.stainsMesh.visible ? this.stainsMesh.count : 0
    const drawCalls = (holes > 0 ? 1 : 0) + (tears > 0 ? 1 : 0) +
      (solidsVisible ? 1 : 0) + (stains > 0 ? 1 : 0)
    return {
      groupVisible: this.group.visible,
      activeSections: this.activeSections,
      holes,
      tears,
      ribs: solidsVisible ? this.activeRibs : 0,
      strips: solidsVisible ? this.activeStrips : 0,
      stains,
      fragments: solidsVisible ? this.activeFragments : 0,
      drawCalls,
      rebuilds: this.rebuilds,
      sharedTextures: 3,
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
    let stainIndex = 0
    let ribs = 0
    let strips = 0
    let fragments = 0
    let stains = 0
    let activeSections = 0

    for (const section of SECTION_IDS) {
      const sectionState = state[section]
      const layout = this.layout[section]
      if (sectionState.tier !== 'intact') activeSections += 1
      for (let i = 0; i < sectionState.holes; i++) {
        const feature = layout.holes[i]
        if (!feature) break
        this.holesMesh.setMatrixAt(holeIndex, feature.matrix)
        this.holesMesh.setColorAt(holeIndex, feature.color)
        holeIndex += 1
      }
      for (let i = 0; i < sectionState.tears; i++) {
        const feature = layout.tears[i]
        if (!feature) break
        this.tearsMesh.setMatrixAt(tearIndex, feature.matrix)
        this.tearsMesh.setColorAt(tearIndex, feature.color)
        tearIndex += 1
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
      for (let i = 0; i < sectionState.fragments; i++) {
        const feature = layout.fragments[i]
        if (!feature) break
        this.solidsMesh.setMatrixAt(solidIndex, feature.matrix)
        this.solidsMesh.setColorAt(solidIndex, feature.color)
        solidIndex += 1
        fragments += 1
      }
      for (let i = 0; i < sectionState.stains; i++) {
        const feature = layout.stains[i]
        if (!feature) break
        this.stainsMesh.setMatrixAt(stainIndex, feature.matrix)
        this.stainsMesh.setColorAt(stainIndex, feature.color)
        stainIndex += 1
        stains += 1
      }
    }

    this.holesMesh.count = holeIndex
    this.holesMesh.visible = holeIndex > 0
    this.holesMesh.instanceMatrix.needsUpdate = true
    if (this.holesMesh.instanceColor) this.holesMesh.instanceColor.needsUpdate = true
    this.tearsMesh.count = tearIndex
    this.tearsMesh.visible = tearIndex > 0
    this.tearsMesh.instanceMatrix.needsUpdate = true
    if (this.tearsMesh.instanceColor) this.tearsMesh.instanceColor.needsUpdate = true
    this.solidsMesh.count = solidIndex
    this.solidsMesh.visible = solidIndex > 0
    this.solidsMesh.instanceMatrix.needsUpdate = true
    if (this.solidsMesh.instanceColor) this.solidsMesh.instanceColor.needsUpdate = true
    this.stainsMesh.count = stainIndex
    this.stainsMesh.visible = stainIndex > 0
    this.stainsMesh.instanceMatrix.needsUpdate = true
    if (this.stainsMesh.instanceColor) this.stainsMesh.instanceColor.needsUpdate = true
    this.group.visible = holeIndex + tearIndex + solidIndex + stainIndex > 0

    this.state = state
    this.activeSections = activeSections
    this.activeRibs = ribs
    this.activeStrips = strips
    this.activeFragments = fragments
    this.activeStains = stains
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
    this.stainsMesh.dispose()
    this.group.clear()
  }
}

export function createAircraftVisualDamage(aircraft: AircraftInstance): AircraftVisualDamage {
  return new AircraftVisualDamage(aircraft)
}
