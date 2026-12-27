import * as THREE from 'three'

/**
 * Normalize and merge an array of BufferGeometries into a single non-indexed BufferGeometry
 * so static components (e.g., bracing wires, engine fins, metal fittings) render in 1 draw call.
 */
export function mergeBufferGeometries(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geometries.length === 0) {
    return new THREE.BufferGeometry()
  }

  const prepared = geometries.map(source => {
    const geom = source.index ? source.toNonIndexed() : source.clone()
    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals()
    }
    if (!geom.getAttribute('uv')) {
      const count = geom.getAttribute('position').count
      geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    return geom
  })

  let totalVertices = 0
  for (const g of prepared) {
    totalVertices += g.getAttribute('position').count
  }

  const positions = new Float32Array(totalVertices * 3)
  const normals = new Float32Array(totalVertices * 3)
  const uvs = new Float32Array(totalVertices * 2)

  let offset = 0
  for (const g of prepared) {
    const pos = g.getAttribute('position')
    const norm = g.getAttribute('normal')
    const uv = g.getAttribute('uv')
    const count = pos.count

    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3
      const i2 = (offset + i) * 2
      positions[i3] = pos.getX(i)
      positions[i3 + 1] = pos.getY(i)
      positions[i3 + 2] = pos.getZ(i)
      normals[i3] = norm.getX(i)
      normals[i3 + 1] = norm.getY(i)
      normals[i3 + 2] = norm.getZ(i)
      uvs[i2] = uv.getX(i)
      uvs[i2 + 1] = uv.getY(i)
    }
    offset += count
    g.dispose()
  }

  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

/**
 * Sample a WWI RAF 16 style thin cambered airfoil section.
 * Returns normalized upper and lower Y coordinates for chord fraction t in [0, 1] (0 = leading edge, 1 = trailing edge).
 */
export function sampleRaf16Airfoil(t: number, thicknessRatio = 0.078): { upper: number; lower: number } {
  const c = THREE.MathUtils.clamp(t, 0, 1)
  // Smooth cambered mean line peaking at ~38% chord (classic thin WWI biplane section)
  const camber = 0.038 * Math.sin(Math.PI * Math.pow(c, 0.82))
  // NACA-like thickness envelope tuned for thin RAF 16 profile
  const halfThick =
    5 *
    thicknessRatio *
    (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1015 * c * c * c * c)
  const upper = camber + halfThick
  // Gently flattened / faintly undercambered underside typical of WWI rib wings
  const lower = camber * 0.42 - halfThick * 0.42
  return { upper, lower }
}

/** Build ordered loop of chord samples from upper trailing edge -> leading edge -> lower trailing edge. */
function buildAirfoilLoop(chordSamples: number, thicknessRatio: number): Array<{ t: number; y: number; v: number }> {
  const loop: Array<{ t: number; y: number; v: number }> = []
  // Upper surface: trailing edge (t=1, v=0) -> leading edge (t=0, v=0.5)
  for (let i = 0; i <= chordSamples; i++) {
    const frac = i / chordSamples
    // Cosine clustering near leading edge for smooth rounded nose
    const t = 0.5 * (1 + Math.cos(frac * Math.PI))
    const { upper } = sampleRaf16Airfoil(t, thicknessRatio)
    loop.push({ t, y: upper, v: (1 - t) * 0.5 })
  }
  // Lower surface: leading edge (t=0, v=0.5) -> trailing edge (t=1, v=1.0)
  for (let i = 1; i <= chordSamples; i++) {
    const frac = i / chordSamples
    const t = 0.5 * (1 - Math.cos(frac * Math.PI))
    const { lower } = sampleRaf16Airfoil(t, thicknessRatio)
    loop.push({ t, y: lower, v: 0.5 + t * 0.5 })
  }
  return loop
}

export interface WingPanelParams {
  /** Span start coordinate X in meters (must be < xEnd). */
  xStart: number
  /** Span end coordinate X in meters. */
  xEnd: number
  /** Total aircraft wingspan used to normalize spanwise U coordinates in [0, 1]. */
  fullSpan: number
  /** Base leading edge Z coordinate (more negative = further forward). */
  leadingZ: number
  /** Base chord length in meters. */
  chord: number
  /** Base Y elevation at rootX. */
  baseY: number
  /** Root X coordinate where dihedral starts (0 for continuous upper wing, ~0.42 for lower wing roots). */
  dihedralRootX: number
  /** Upward dihedral angle in radians (0 for upper wing, 5 deg for lower wings). */
  dihedralRad: number
  /** Optional rounded wingtip side ('left', 'right', or 'both'). */
  roundedTips: 'left' | 'right' | 'both' | 'none'
  /** Length of each rounded wingtip rake zone in meters. */
  tipLength?: number
  /** Optional center trailing-edge cockpit cutout width & depth (upper wing). */
  centerCutout?: { halfWidth: number; depth: number }
  /** Optional aileron cutout zones along |x| so articulated ailerons sit flush inside the wing. */
  aileronCutout?: { innerAbsX: number; outerAbsX: number; chordDepth: number }
  /** Airfoil thickness-to-chord ratio. */
  thicknessRatio?: number
  /** Number of spanwise subdivisions. */
  spanSegments: number
  /** Number of chordwise subdivisions per surface. */
  chordSegments: number
  /** Rib relief amplitude in meters (0 for low LOD). */
  ribAmplitude: number
  /** Approximate number of wing ribs across full span. */
  ribCount?: number
}

/**
 * Procedurally generate a cambered RAF 16 airfoil wing with rounded Sopwith tips,
 * optional center cutout, recessed aileron bays, dihedral, and subtle 3D rib scalloping.
 */
export function createAirfoilWingGeometry(params: WingPanelParams): THREE.BufferGeometry {
  const {
    xStart,
    xEnd,
    fullSpan,
    leadingZ,
    chord,
    baseY,
    dihedralRootX,
    dihedralRad,
    roundedTips,
    tipLength = 0.52,
    centerCutout,
    aileronCutout,
    thicknessRatio = 0.082,
    spanSegments,
    chordSegments,
    ribAmplitude,
    ribCount = 26,
  } = params

  const halfSpan = fullSpan * 0.5
  const profile = buildAirfoilLoop(chordSegments, thicknessRatio)
  const ringCount = profile.length

  // Build non-uniform X stations so sharp transitions (cutout edges, aileron boundaries, rounded tips) are crisp
  const xSet = new Set<number>()
  for (let i = 0; i <= spanSegments; i++) {
    const f = i / spanSegments
    xSet.add(THREE.MathUtils.lerp(xStart, xEnd, f))
  }
  const addTipSamples = (tipX: number, sign: 1 | -1) => {
    for (const frac of [0.15, 0.35, 0.55, 0.72, 0.85, 0.93, 0.98]) {
      const x = tipX - sign * tipLength * (1 - frac)
      if (x > xStart && x < xEnd) xSet.add(x)
    }
  }
  if (roundedTips === 'left' || roundedTips === 'both') addTipSamples(xStart, -1)
  if (roundedTips === 'right' || roundedTips === 'both') addTipSamples(xEnd, 1)

  if (centerCutout) {
    for (const dx of [-centerCutout.halfWidth, -centerCutout.halfWidth * 0.5, 0, centerCutout.halfWidth * 0.5, centerCutout.halfWidth]) {
      if (dx > xStart && dx < xEnd) xSet.add(dx)
    }
  }
  if (aileronCutout) {
    const eps = 0.012
    const markers = [
      -aileronCutout.outerAbsX - eps,
      -aileronCutout.outerAbsX,
      -aileronCutout.innerAbsX,
      -aileronCutout.innerAbsX + eps,
      aileronCutout.innerAbsX - eps,
      aileronCutout.innerAbsX,
      aileronCutout.outerAbsX,
      aileronCutout.outerAbsX + eps,
    ]
    for (const m of markers) {
      if (m > xStart && m < xEnd) xSet.add(m)
    }
  }

  const xStations = Array.from(xSet).sort((a, b) => a - b)
  const numStations = xStations.length
  const tanDihedral = Math.tan(dihedralRad)

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const stationPlanform = (x: number) => {
    let lead = leadingZ
    let trail = leadingZ + chord
    let thickScale = 1.0

    // Rounded Sopwith wingtip rake (leading edge sweeps back gently, trailing edge curves gently forward)
    let tipT = 0
    if ((roundedTips === 'left' || roundedTips === 'both') && x < xStart + tipLength) {
      tipT = THREE.MathUtils.clamp((xStart + tipLength - x) / tipLength, 0, 1)
    } else if ((roundedTips === 'right' || roundedTips === 'both') && x > xEnd - tipLength) {
      tipT = THREE.MathUtils.clamp((x - (xEnd - tipLength)) / tipLength, 0, 1)
    }
    if (tipT > 0) {
      // Elliptical tip curve
      const ease = 1 - Math.sqrt(Math.max(0, 1 - tipT * tipT))
      lead += chord * 0.36 * ease
      trail -= chord * 0.16 * ease
      thickScale = Math.max(0.18, Math.sqrt(Math.max(0, 1 - tipT * tipT * 0.92)))
    }

    // Center cockpit visibility cutout on upper wing trailing edge
    if (centerCutout && Math.abs(x) < centerCutout.halfWidth) {
      const k = Math.cos((Math.abs(x) / centerCutout.halfWidth) * Math.PI * 0.5)
      trail -= centerCutout.depth * k * k
    }

    // Recessed trailing-edge bay where the hinged ailerons fit flush
    if (aileronCutout) {
      const ax = Math.abs(x)
      if (ax >= aileronCutout.innerAbsX && ax <= aileronCutout.outerAbsX) {
        trail = Math.min(trail, leadingZ + chord - aileronCutout.chordDepth)
      }
    }

    const localChord = Math.max(0.14, trail - lead)
    const yOffset = baseY + Math.max(0, Math.abs(x) - dihedralRootX) * tanDihedral
    return { lead, trail, localChord, thickScale, yOffset }
  }

  for (let s = 0; s < numStations; s++) {
    const x = xStations[s]!
    const { lead, localChord, thickScale, yOffset } = stationPlanform(x)
    const u = THREE.MathUtils.clamp((x + halfSpan) / fullSpan, 0, 1)

    // Subtle sinusoidal rib relief (tapers off near wingtips and center cutout)
    const ribPhase = u * ribCount * Math.PI * 2
    const ribWave = ribAmplitude > 0 ? Math.pow(Math.max(0, Math.cos(ribPhase)), 4) * ribAmplitude * thickScale : 0

    for (let p = 0; p < ringCount; p++) {
      const pt = profile[p]!
      const z = lead + pt.t * localChord
      // Rib crests are strongest along mid-chord upper/lower fabric, zero at leading/trailing edges
      const ribEnvelope = Math.sin(pt.t * Math.PI)
      const isUpper = pt.v <= 0.5
      const y = yOffset + pt.y * chord * thickScale + (isUpper ? ribWave : -ribWave * 0.55) * ribEnvelope
      positions.push(x, y, z)
      // Map chord coordinate into global wing UV space so roundels stay undistorted across cutouts
      const globalChordT = THREE.MathUtils.clamp((z - leadingZ) / chord, 0, 1)
      const v = isUpper ? (1 - globalChordT) * 0.5 : 0.5 + globalChordT * 0.5
      uvs.push(u, v)
    }
  }

  // Stitch quads between consecutive span stations with outward-facing CCW winding
  for (let s = 0; s < numStations - 1; s++) {
    const rowA = s * ringCount
    const rowB = (s + 1) * ringCount
    for (let p = 0; p < ringCount - 1; p++) {
      const a = rowA + p
      const b = rowB + p
      const c = rowB + p + 1
      const d = rowA + p + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
    }
  }

  // Cap both spanwise ends cleanly
  const addEndCap = (stationIndex: number, reverseWinding: boolean) => {
    const row = stationIndex * ringCount
    let cx = 0
    let cy = 0
    let cz = 0
    for (let p = 0; p < ringCount; p++) {
      const idx = (row + p) * 3
      cx += positions[idx]!
      cy += positions[idx + 1]!
      cz += positions[idx + 2]!
    }
    cx /= ringCount
    cy /= ringCount
    cz /= ringCount
    const centerIndex = positions.length / 3
    positions.push(cx, cy, cz)
    uvs.push(uvs[row * 2]!, 0.5)

    for (let p = 0; p < ringCount - 1; p++) {
      const i0 = row + p
      const i1 = row + p + 1
      if (reverseWinding) {
        indices.push(centerIndex, i1, i0)
      } else {
        indices.push(centerIndex, i0, i1)
      }
    }
  }

  addEndCap(0, false)
  addEndCap(numStations - 1, true)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export interface AileronParams {
  /** Local span length along X (positive). */
  span: number
  /** Local chord from hinge (z=0) to trailing edge (z=chord). */
  chord: number
  /** Thickness at leading hinge line in meters. */
  hingeThickness: number
  /** Global X range [xMin, xMax] on the parent wing for seamless UV roundel mapping. */
  parentXMin: number
  parentXMax: number
  /** Parent wing full span for UV U normalization. */
  parentFullSpan: number
  /** Parent wing chord for UV V mapping. */
  parentChord: number
  /** Slight tip taper on outboard side ('left' | 'right' | 'none'). */
  taperSide: 'left' | 'right' | 'none'
  spanSegments: number
}

/**
 * Create a tapered airfoil-section hinged control surface (aileron or elevator).
 * Origin lies on the hinge line (z = 0), extending aft to z = +chord, centered on X in [-span/2, +span/2].
 */
export function createHingedFlapGeometry(params: AileronParams): THREE.BufferGeometry {
  const {
    span,
    chord,
    hingeThickness,
    parentXMin,
    parentXMax,
    parentFullSpan,
    parentChord,
    taperSide,
    spanSegments,
  } = params

  const chordSteps = 5
  const profile: Array<{ zFrac: number; yFrac: number; isUpper: boolean }> = []
  // Upper surface: trailing (z=1) -> leading hinge nose (z=0)
  for (let i = 0; i <= chordSteps; i++) {
    const f = i / chordSteps
    const zFrac = 1 - f
    const yFrac = Math.sin(Math.pow(1 - zFrac, 0.7) * Math.PI * 0.5) * 0.55 * (1 - zFrac * 0.85) + 0.04 * (1 - zFrac)
    profile.push({ zFrac, yFrac, isUpper: true })
  }
  // Lower surface: leading hinge nose (z=0) -> trailing (z=1)
  for (let i = 1; i <= chordSteps; i++) {
    const f = i / chordSteps
    const zFrac = f
    const yFrac = -(Math.sin(Math.pow(1 - zFrac, 0.7) * Math.PI * 0.5) * 0.45 * (1 - zFrac * 0.85) + 0.03 * (1 - zFrac))
    profile.push({ zFrac, yFrac, isUpper: false })
  }

  const ringCount = profile.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const halfSpan = parentFullSpan * 0.5
  const startFrac = (parentChord - chord) / parentChord

  for (let s = 0; s <= spanSegments; s++) {
    const f = s / spanSegments
    const localX = (f - 0.5) * span
    const worldX = THREE.MathUtils.lerp(parentXMin, parentXMax, f)
    const u = THREE.MathUtils.clamp((worldX + halfSpan) / parentFullSpan, 0, 1)

    let chordScale = 1
    if (taperSide === 'left' && f < 0.25) {
      const k = (0.25 - f) / 0.25
      chordScale = 1 - 0.22 * k * k
    } else if (taperSide === 'right' && f > 0.75) {
      const k = (f - 0.75) / 0.25
      chordScale = 1 - 0.22 * k * k
    }

    const localChord = chord * chordScale
    for (let p = 0; p < ringCount; p++) {
      const pt = profile[p]!
      const z = pt.zFrac * localChord
      const y = pt.yFrac * hingeThickness
      positions.push(localX, y, z)
      const parentT = THREE.MathUtils.clamp(startFrac + (z / parentChord), 0, 1)
      const v = pt.isUpper ? (1 - parentT) * 0.5 : 0.5 + parentT * 0.5
      uvs.push(u, v)
    }
  }

  for (let s = 0; s < spanSegments; s++) {
    const rowA = s * ringCount
    const rowB = (s + 1) * ringCount
    for (let p = 0; p < ringCount - 1; p++) {
      const a = rowA + p
      const b = rowB + p
      const c = rowB + p + 1
      const d = rowA + p + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
    }
  }

  const addCap = (station: number, flip: boolean) => {
    const row = station * ringCount
    let cx = 0
    let cy = 0
    let cz = 0
    for (let p = 0; p < ringCount; p++) {
      cx += positions[(row + p) * 3]!
      cy += positions[(row + p) * 3 + 1]!
      cz += positions[(row + p) * 3 + 2]!
    }
    const ci = positions.length / 3
    positions.push(cx / ringCount, cy / ringCount, cz / ringCount)
    uvs.push(uvs[row * 2]!, 0.5)
    for (let p = 0; p < ringCount - 1; p++) {
      if (flip) indices.push(ci, row + p + 1, row + p)
      else indices.push(ci, row + p, row + p + 1)
    }
  }
  addCap(0, false)
  addCap(spanSegments, true)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Create a symmetric airfoil vertical surface (rudder or dorsal fin) from a 2D (z, y) contour.
 * U maps smoothly front-to-back along Z (0 at leading edge, 1 at trailing edge) for crisp rudder stripes.
 */
export function createVerticalTailSurfaceGeometry(
  contour: ReadonlyArray<{ z: number; y: number }>,
  halfThickness: number,
): THREE.BufferGeometry {
  let minZ = Infinity
  let maxZ = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const pt of contour) {
    if (pt.z < minZ) minZ = pt.z
    if (pt.z > maxZ) maxZ = pt.z
    if (pt.y < minY) minY = pt.y
    if (pt.y > maxY) maxY = pt.y
  }
  const spanZ = Math.max(0.01, maxZ - minZ)
  const spanY = Math.max(0.01, maxY - minY)

  // Center point for fan triangulation on both sides with airfoil pillow thickness
  const cz = (minZ + maxZ) * 0.42
  const cy = (minY + maxY) * 0.5

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const rings = 3 // 0 = center ridge, 1 = mid pillow, 2 = sharp edge
  const n = contour.length

  const buildSide = (sideSign: 1 | -1) => {
    const baseVertex = positions.length / 3
    // Center point
    positions.push(sideSign * halfThickness, cy, cz)
    uvs.push((cz - minZ) / spanZ, (cy - minY) / spanY)

    for (let r = 1; r <= rings; r++) {
      const f = r / rings
      const thick = sideSign * halfThickness * Math.cos(f * Math.PI * 0.5)
      for (let i = 0; i < n; i++) {
        const pt = contour[i]!
        const z = THREE.MathUtils.lerp(cz, pt.z, f)
        const y = THREE.MathUtils.lerp(cy, pt.y, f)
        positions.push(thick, y, z)
        uvs.push((z - minZ) / spanZ, (y - minY) / spanY)
      }
    }

    // Inner fan
    const ring1Start = baseVertex + 1
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n
      if (sideSign > 0) {
        indices.push(baseVertex, ring1Start + i, ring1Start + next)
      } else {
        indices.push(baseVertex, ring1Start + next, ring1Start + i)
      }
    }
    // Outer rings
    for (let r = 1; r < rings; r++) {
      const rA = baseVertex + 1 + (r - 1) * n
      const rB = baseVertex + 1 + r * n
      for (let i = 0; i < n; i++) {
        const next = (i + 1) % n
        if (sideSign > 0) {
          indices.push(rA + i, rB + i, rB + next)
          indices.push(rA + i, rB + next, rA + next)
        } else {
          indices.push(rA + i, rB + next, rB + i)
          indices.push(rA + i, rA + next, rB + next)
        }
      }
    }
  }

  buildSide(1)
  buildSide(-1)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

export interface FuselageStation {
  /** Longitudinal coordinate Z (-Z forward, +Z aft). */
  z: number
  /** Half-width in meters. */
  halfWidth: number
  /** Bottom belly Y in meters. */
  bottomY: number
  /** Upper longeron / shoulder Y in meters. */
  shoulderY: number
  /** Dorsal spine / hump top Y in meters. */
  topY: number
  /** Roundness factor [0 = crisp WWI longeron box with curved deck, 1 = circular cowling join]. */
  roundness: number
  /** Optional open cockpit U-channel cutout width (0 = closed top decking). */
  cockpitHalfOpening?: number
}

/**
 * Sample a fuselage cross-section ring at angle parameter theta in [0, 2*PI].
 * theta = 0 is bottom center (v=0), PI/2 is starboard (+X, v=0.25), PI is top center (v=0.5), 3PI/2 is port (-X, v=0.75).
 */
function sampleFuselageRingPoint(station: FuselageStation, v: number): { x: number; y: number } {
  const theta = v * Math.PI * 2
  const sx = Math.sin(theta)
  const cy = -Math.cos(theta) // -1 at bottom (v=0), 0 at sides, +1 at top (v=0.5)

  const midY = (station.bottomY + station.topY) * 0.5
  const halfH = (station.topY - station.bottomY) * 0.5

  // Circular form (used at engine firewall join)
  const circleX = sx * station.halfWidth
  const circleY = midY + cy * halfH

  // WWI Sopwith box-girder with flat sides, gently curved belly, and arched upper turtledeck/hump
  let boxX: number
  let boxY: number
  const absV = v <= 0.5 ? v : 1 - v // 0 at bottom -> 0.25 at side -> 0.5 at top
  const signX = v <= 0.5 ? 1 : -1

  if (absV < 0.14) {
    // Belly from center (0) to lower longeron (0.14)
    const t = absV / 0.14
    boxX = signX * station.halfWidth * t
    boxY = station.bottomY + 0.025 * (1 - Math.cos(t * Math.PI * 0.5)) * (station.shoulderY - station.bottomY)
  } else if (absV < 0.34) {
    // Flat vertical fabric side panel from lower longeron (0.14) to upper longeron (0.34)
    const t = (absV - 0.14) / 0.2
    boxX = signX * station.halfWidth * (1 + 0.015 * Math.sin(t * Math.PI))
    boxY = THREE.MathUtils.lerp(station.bottomY + 0.025 * (station.shoulderY - station.bottomY), station.shoulderY, t)
  } else {
    // Arched upper turtledeck / Camel gun-hump decking from upper longeron (0.34) to spine (0.50)
    const t = (absV - 0.34) / 0.16 // 0 at shoulder, 1 at top centerline
    const angle = t * Math.PI * 0.5
    boxX = signX * station.halfWidth * Math.cos(angle)
    boxY = station.shoulderY + (station.topY - station.shoulderY) * Math.sin(angle)
  }

  const r = THREE.MathUtils.clamp(station.roundness, 0, 1)
  return {
    x: THREE.MathUtils.lerp(boxX, circleX, r),
    y: THREE.MathUtils.lerp(boxY, circleY, r),
  }
}

/**
 * Build a multi-station lofted fuselage shell with an authentic open cockpit cutout.
 * Faces inside the cockpit opening are skipped so the recessed cockpit interior is genuinely open!
 */
export function createLoftedFuselageGeometry(
  stations: readonly FuselageStation[],
  ringSegments: number,
  cockpitZRange: { zFront: number; zRear: number; maxHalfWidth: number },
): THREE.BufferGeometry {
  const zMin = stations[0]!.z
  const zMax = stations[stations.length - 1]!.z
  const zLen = Math.max(0.01, zMax - zMin)

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cols = ringSegments + 1

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s]!
    const u = (st.z - zMin) / zLen
    for (let r = 0; r <= ringSegments; r++) {
      const v = r / ringSegments
      const pt = sampleFuselageRingPoint(st, v)
      positions.push(pt.x, pt.y, st.z)
      uvs.push(u, v)
    }
  }

  const isInCockpitOpening = (zMid: number, vMid: number): boolean => {
    if (zMid <= cockpitZRange.zFront || zMid >= cockpitZRange.zRear) return false
    // v around 0.5 is top decking; skip quads on the open cockpit oval
    const distFromTop = Math.abs(vMid - 0.5)
    // Oval cockpit shape along Z
    const zNorm = (zMid - (cockpitZRange.zFront + cockpitZRange.zRear) * 0.5) / ((cockpitZRange.zRear - cockpitZRange.zFront) * 0.5)
    const ovalFactor = Math.sqrt(Math.max(0, 1 - zNorm * zNorm * 0.85))
    return distFromTop < 0.135 * ovalFactor
  }

  for (let s = 0; s < stations.length - 1; s++) {
    const zMid = (stations[s]!.z + stations[s + 1]!.z) * 0.5
    const rowA = s * cols
    const rowB = (s + 1) * cols
    for (let r = 0; r < ringSegments; r++) {
      const vMid = (r + 0.5) / ringSegments
      if (isInCockpitOpening(zMid, vMid)) continue
      const a = rowA + r
      const b = rowB + r
      const c = rowB + r + 1
      const d = rowA + r + 1
      indices.push(a, d, b)
      indices.push(b, d, c)
    }
  }

  // Cap front firewall and rear sternpost
  const addCap = (stationIdx: number, reverse: boolean) => {
    const row = stationIdx * cols
    const st = stations[stationIdx]!
    const ci = positions.length / 3
    positions.push(0, (st.bottomY + st.topY) * 0.5, st.z)
    uvs.push((st.z - zMin) / zLen, 0.5)
    for (let r = 0; r < ringSegments; r++) {
      if (reverse) indices.push(ci, row + r + 1, row + r)
      else indices.push(ci, row + r, row + r + 1)
    }
  }
  addCap(0, true)
  addCap(stations.length - 1, false)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Build a streamlined airfoil-section wooden strut connecting two 3D points p0 -> p1.
 * Chord aligns along the aircraft longitudinal axis (-Z forward) for authentic WWI drag reduction.
 */
export function createStreamlinedStrutGeometry(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  chord: number,
  thickness: number,
  radialSegments = 10,
): THREE.BufferGeometry {
  const axis = new THREE.Vector3().subVectors(p1, p0)
  const length = axis.length()
  const upDir = axis.clone().normalize()

  // Construct an orthonormal basis where forward is closest to -Z (streamlined into airflow)
  const forwardRef = new THREE.Vector3(0, 0, -1)
  if (Math.abs(upDir.dot(forwardRef)) > 0.92) {
    forwardRef.set(0, 1, 0)
  }
  const rightDir = new THREE.Vector3().crossVectors(forwardRef, upDir).normalize()
  const chordDir = new THREE.Vector3().crossVectors(upDir, rightDir).normalize()

  // Teardrop streamline section around strut axis
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const lengthSteps = 2

  const ringPts: Array<{ c: number; r: number }> = []
  for (let i = 0; i <= radialSegments; i++) {
    const a = (i / radialSegments) * Math.PI * 2
    // Streamlined teardrop: blunt leading (+chordDir), gently tapered trailing (-chordDir)
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    const cPos = cosA * chord * 0.5
    const taper = cosA < 0 ? 1 + 0.35 * cosA : 1
    const rPos = sinA * thickness * 0.5 * taper
    ringPts.push({ c: cPos, r: rPos })
  }

  const cols = radialSegments + 1
  const vTmp = new THREE.Vector3()
  for (let s = 0; s <= lengthSteps; s++) {
    const t = s / lengthSteps
    // Slight taper near strut end sockets (real WWI spruce struts taper slightly toward steel fittings)
    const endTaper = s === 0 || s === lengthSteps ? 0.84 : 1.0
    for (let i = 0; i < cols; i++) {
      const rp = ringPts[i]!
      vTmp
        .copy(p0)
        .addScaledVector(upDir, t * length)
        .addScaledVector(chordDir, rp.c * endTaper)
        .addScaledVector(rightDir, rp.r * endTaper)
      positions.push(vTmp.x, vTmp.y, vTmp.z)
      uvs.push(i / radialSegments, t * 2)
    }
  }

  for (let s = 0; s < lengthSteps; s++) {
    const rowA = s * cols
    const rowB = (s + 1) * cols
    for (let i = 0; i < radialSegments; i++) {
      const a = rowA + i
      const b = rowB + i
      const c = rowB + i + 1
      const d = rowA + i + 1
      indices.push(a, d, b)
      indices.push(b, d, c)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Create a single merged BufferGeometry for a list of taut structural bracing wire segments.
 * Uses crisp thin 4-sided prisms instead of GL_LINES so rigging remains sharp across WebGL drivers.
 */
export function createRiggingWiresGeometry(
  segments: ReadonlyArray<readonly [THREE.Vector3, THREE.Vector3]>,
  radius = 0.0042,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const dir = new THREE.Vector3()
  const mid = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const mat = new THREE.Matrix4()

  for (const [p0, p1] of segments) {
    dir.subVectors(p1, p0)
    const len = dir.length()
    if (len < 0.005) continue
    dir.divideScalar(len)
    mid.addVectors(p0, p1).multiplyScalar(0.5)
    quat.setFromUnitVectors(up, dir)
    mat.compose(mid, quat, new THREE.Vector3(1, 1, 1))

    const wire = new THREE.CylinderGeometry(radius, radius, len, 4, 1, true)
    wire.applyMatrix4(mat)
    parts.push(wire)
  }

  return mergeBufferGeometries(parts)
}

/**
 * Create a carved, twisted wooden two-bladed WWI propeller (Air Board AB644 style for Clerget 9B).
 * Blades extend along ±X (vertical when rotated by 90 deg), spinning around Z axis.
 */
export function createWoodenPropellerGeometry(diameter: number, highDetail: boolean): THREE.BufferGeometry {
  const radius = diameter * 0.5
  const radialSteps = highDetail ? 16 : 9
  const sectionPts = highDetail ? 12 : 8
  const parts: THREE.BufferGeometry[] = []

  const buildBlade = (dirSign: 1 | -1) => {
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const cols = sectionPts + 1

    for (let s = 0; s <= radialSteps; s++) {
      const f = s / radialSteps // 0 at hub root -> 1 at tip
      const r = THREE.MathUtils.lerp(0.08, radius, f)
      // Authentic Sopwith paddle-blade chord envelope: narrow neck near hub, widest around 62% radius, rounded tip
      const chordEnvelope =
        f < 0.14
          ? THREE.MathUtils.lerp(0.085, 0.125, f / 0.14)
          : Math.sin(Math.pow((f - 0.04) / 0.96, 0.78) * Math.PI) * 0.215 + 0.025 * (1 - f)
      const chord = Math.max(0.025, chordEnvelope)
      // Thickness tapers from stout mahogany root to thin brass-sheathed tip
      const thick = THREE.MathUtils.lerp(0.056, 0.008, Math.pow(f, 0.75))
      // Aerodynamic blade pitch twist: steeper near hub (~32 deg), flatter toward tip (~12 deg)
      const pitchAngle = THREE.MathUtils.lerp(0.56, 0.21, f) * dirSign
      const cosP = Math.cos(pitchAngle)
      const sinP = Math.sin(pitchAngle)

      for (let i = 0; i <= sectionPts; i++) {
        const a = (i / sectionPts) * Math.PI * 2
        // Cambered propeller airfoil section
        const localU = Math.cos(a) * chord * 0.5
        const localV = Math.sin(a) * thick * 0.5 + (Math.sin(a) > 0 ? 0.006 * (1 - f * 0.5) : 0)

        // Twist around radial X axis
        const y = localU * cosP - localV * sinP
        const z = localU * sinP + localV * cosP
        positions.push(dirSign * r, y, z)
        uvs.push(f, i / sectionPts)
      }
    }

    for (let s = 0; s < radialSteps; s++) {
      const rowA = s * cols
      const rowB = (s + 1) * cols
      for (let i = 0; i < sectionPts; i++) {
        const a = rowA + i
        const b = rowB + i
        const c = rowB + i + 1
        const d = rowA + i + 1
        if (dirSign > 0) {
          indices.push(a, d, b)
          indices.push(b, d, c)
        } else {
          indices.push(a, b, d)
          indices.push(b, c, d)
        }
      }
    }

    // Rounded blade tip cap
    const tipRow = radialSteps * cols
    const tipCenter = positions.length / 3
    positions.push(dirSign * (radius + 0.008), 0, 0)
    uvs.push(1, 0.5)
    for (let i = 0; i < sectionPts; i++) {
      if (dirSign > 0) indices.push(tipCenter, tipRow + i, tipRow + i + 1)
      else indices.push(tipCenter, tipRow + i + 1, tipRow + i)
    }

    const blade = new THREE.BufferGeometry()
    blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    blade.setIndex(indices)
    blade.computeVertexNormals()
    return blade
  }

  parts.push(buildBlade(1), buildBlade(-1))

  // Central laminated mahogany boss block joining the two blades
  const hub = new THREE.CylinderGeometry(0.095, 0.105, 0.125, highDetail ? 16 : 10)
  hub.rotateX(Math.PI * 0.5)
  parts.push(hub)

  return mergeBufferGeometries(parts)
}

/**
 * Create a flexible ribbon mesh for the pilot's white silk scarf.
 * Vertices lie along local +Z from neck (z=0) to trailing tip (z=length) for wave deformation.
 */
export function createScarfGeometry(length = 0.72, width = 0.11, segments = 12): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const z = t * length
    // Gentle widening flare toward fringed tail end
    const halfW = width * 0.5 * (0.78 + 0.34 * t)
    const y = -0.05 * t * t
    positions.push(-halfW, y, z)
    positions.push(halfW, y, z)
    uvs.push(0, t)
    uvs.push(1, t)
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2
    const b = a + 1
    const c = a + 2
    const d = a + 3
    indices.push(a, c, b)
    indices.push(b, c, d)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}
