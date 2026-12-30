import * as THREE from 'three'
import {
  createAirfoilWingGeometry,
  createLoftedFuselageGeometry,
  createRiggingWiresGeometry,
  createScarfGeometry,
  createStreamlinedStrutGeometry,
  createVerticalTailSurfaceGeometry,
  createWoodenPropellerGeometry,
  mergeBufferGeometries,
  sampleRaf16Airfoil,
  type FuselageStation,
} from './geometry.ts'
import { FOKKER_DRI_SPEC } from './fokker-dri.spec-data.ts'
import { createFokkerTextureSet, GERMAN_COLORS } from './fokker-dri-textures.ts'
import type {
  AircraftAnimationState,
  AircraftAttachmentPoints,
  AircraftBuildOptions,
  AircraftComponents,
  AircraftDetailLevel,
  AircraftFactory,
  AircraftInstance,
  AircraftMarkings,
  AircraftStats,
} from './types.ts'

/**
 * Short, muscular welded-steel-tube Fokker Dr.I fuselage stations from firewall (z = -1.42)
 * to vertical knife-edge sternpost (z = +3.18).
 * Rounded forward nose fairing blends into flat-sided aft longerons with a gently arched turtledeck.
 */
const FOKKER_FUSELAGE_STATIONS: readonly FuselageStation[] = [
  { z: -1.42, halfWidth: 0.440, bottomY: -0.440, shoulderY: 0.24, topY: 0.440, roundness: 0.96 },
  { z: -1.24, halfWidth: 0.425, bottomY: -0.440, shoulderY: 0.26, topY: 0.468, roundness: 0.62 },
  { z: -0.92, halfWidth: 0.405, bottomY: -0.435, shoulderY: 0.28, topY: 0.478, roundness: 0.24 },
  { z: -0.52, halfWidth: 0.395, bottomY: -0.430, shoulderY: 0.285, topY: 0.472, roundness: 0.12 },
  { z: -0.10, halfWidth: 0.390, bottomY: -0.425, shoulderY: 0.282, topY: 0.462, roundness: 0.08 },
  { z: 0.22, halfWidth: 0.382, bottomY: -0.415, shoulderY: 0.278, topY: 0.448, roundness: 0.06 },
  { z: 0.56, halfWidth: 0.364, bottomY: -0.396, shoulderY: 0.274, topY: 0.432, roundness: 0.05 },
  { z: 0.96, halfWidth: 0.328, bottomY: -0.362, shoulderY: 0.264, topY: 0.404, roundness: 0.04 },
  { z: 1.48, halfWidth: 0.268, bottomY: -0.308, shoulderY: 0.252, topY: 0.366, roundness: 0.03 },
  { z: 2.04, halfWidth: 0.194, bottomY: -0.242, shoulderY: 0.236, topY: 0.324, roundness: 0.02 },
  { z: 2.58, halfWidth: 0.112, bottomY: -0.174, shoulderY: 0.220, topY: 0.286, roundness: 0.02 },
  { z: 2.98, halfWidth: 0.048, bottomY: -0.124, shoulderY: 0.208, topY: 0.260, roundness: 0.02 },
  { z: 3.18, halfWidth: 0.022, bottomY: -0.102, shoulderY: 0.202, topY: 0.248, roundness: 0.02 },
]

/**
 * Build the iconic Fokker Dr.I horseshoe spun-metal cowling with flat-faced bezel and
 * open bottom cooling/exhaust cutout (~100 deg opening at 6 o'clock).
 */
function buildFokkerHorseshoeCowling(highDetail: boolean): THREE.BufferGeometry {
  // LatheGeometry revolves around +Y; after rotateX(+PI/2):
  // phi=0 -> bottom (0,-r), phi=PI/2 -> right (+r,0), phi=PI -> top (0,+r), phi=3PI/2 -> left (-r,0).
  const pts = [
    new THREE.Vector2(0.285, 0.00), // Front inner aperture lip
    new THREE.Vector2(0.355, 0.004), // Flat characteristic Fokker front face
    new THREE.Vector2(0.420, 0.016),
    new THREE.Vector2(0.448, 0.056),
    new THREE.Vector2(0.452, 0.170),
    new THREE.Vector2(0.448, 0.388), // Firewall rear rim
    new THREE.Vector2(0.426, 0.388), // Inner thickness return
    new THREE.Vector2(0.424, 0.068),
    new THREE.Vector2(0.355, 0.022),
    new THREE.Vector2(0.285, 0.016),
  ]
  const radialSegs = highDetail ? 32 : 16
  // Open 100-degree horseshoe cutout at bottom chin (phi from 50 deg to 310 deg)
  const phiStart = (50 * Math.PI) / 180
  const phiLength = (260 * Math.PI) / 180
  const lathe = new THREE.LatheGeometry(pts, radialSegs, phiStart, phiLength)
  lathe.rotateX(Math.PI * 0.5)
  lathe.translate(0, 0, -1.80)
  lathe.computeVertexNormals()
  return lathe
}

/**
 * Build the 9-cylinder Oberursel Ur.II (Le Rhone 9J pattern) rotary engine
 * separated into steel cylinders/crankcase and signature curved copper intake pipes.
 */
function buildOberurselRotaryGeometry(highDetail: boolean): {
  steel: THREE.BufferGeometry
  copper: THREE.BufferGeometry
} {
  const steelParts: THREE.BufferGeometry[] = []
  const copperParts: THREE.BufferGeometry[] = []

  const crankcase = new THREE.CylinderGeometry(0.146, 0.154, 0.21, highDetail ? 18 : 10)
  crankcase.rotateX(Math.PI * 0.5)
  steelParts.push(crankcase)

  const noseCover = new THREE.CylinderGeometry(0.082, 0.142, 0.075, highDetail ? 16 : 10)
  noseCover.rotateX(Math.PI * 0.5)
  noseCover.translate(0, 0, -0.14)
  steelParts.push(noseCover)

  const cylCount = 9
  const finCount = highDetail ? 7 : 2

  for (let i = 0; i < cylCount; i++) {
    const angle = (i / cylCount) * Math.PI * 2
    const rotMat = new THREE.Matrix4().makeRotationZ(angle)

    const barrel = new THREE.CylinderGeometry(0.043, 0.047, 0.245, highDetail ? 10 : 6)
    barrel.translate(0, 0.252, 0.008)
    barrel.applyMatrix4(rotMat)
    steelParts.push(barrel)

    for (let f = 0; f < finCount; f++) {
      const fy = 0.172 + (f / Math.max(1, finCount - 1)) * 0.170
      const fin = new THREE.CylinderGeometry(0.060, 0.060, 0.008, highDetail ? 10 : 6)
      fin.translate(0, fy, 0.008)
      fin.applyMatrix4(rotMat)
      steelParts.push(fin)
    }

    const rockerHead = new THREE.BoxGeometry(0.056, 0.034, 0.068)
    rockerHead.translate(0, 0.386, 0.004)
    rockerHead.applyMatrix4(rotMat)
    steelParts.push(rockerHead)

    // Signature Le Rhone / Oberursel external copper radial induction pipe behind each cylinder
    const intakePipe = new THREE.CylinderGeometry(0.011, 0.012, 0.24, highDetail ? 7 : 5)
    intakePipe.translate(0.022, 0.255, 0.062)
    intakePipe.applyMatrix4(rotMat)
    copperParts.push(intakePipe)

    if (highDetail) {
      const pushrod = new THREE.CylinderGeometry(0.005, 0.005, 0.225, 5)
      pushrod.translate(-0.018, 0.258, -0.048)
      pushrod.applyMatrix4(rotMat)
      steelParts.push(pushrod)
    }
  }

  return {
    steel: mergeBufferGeometries(steelParts),
    copper: mergeBufferGeometries(copperParts),
  }
}

/**
 * Build twin synchronized 7.92 mm LMG 08/15 "Spandau" machine guns atop the forward fuselage decking,
 * recognizable by their perforated cylindrical cooling jackets, ring/bead sights, and twin feed blocks.
 */
function buildSpandauGunsGeometry(highDetail: boolean): {
  metal: THREE.BufferGeometry
  brass: THREE.BufferGeometry
} {
  const metalParts: THREE.BufferGeometry[] = []
  const brassParts: THREE.BufferGeometry[] = []
  const segs = highDetail ? 12 : 7

  for (const side of [-1, 1]) {
    const x = side * 0.132
    const y = 0.510

    // Main slotted air-cooled cylindrical barrel jacket
    const jacket = new THREE.CylinderGeometry(0.036, 0.038, 0.72, segs)
    jacket.rotateX(Math.PI * 0.5)
    jacket.translate(x, y, -0.96)
    metalParts.push(jacket)

    // Subtle cooling jacket barrel rings to break up silhouette under close inspection
    if (highDetail) {
      for (const rz of [-1.24, -1.06, -0.88, -0.70]) {
        const ring = new THREE.CylinderGeometry(0.040, 0.040, 0.022, segs)
        ring.rotateX(Math.PI * 0.5)
        ring.translate(x, y, rz)
        metalParts.push(ring)
      }
    }

    // Protruding barrel & flash cone muzzle
    const muzzle = new THREE.CylinderGeometry(0.014, 0.016, 0.14, segs)
    muzzle.rotateX(Math.PI * 0.5)
    muzzle.translate(x, y, -1.36)
    metalParts.push(muzzle)

    const booster = new THREE.CylinderGeometry(0.024, 0.018, 0.042, segs)
    booster.rotateX(Math.PI * 0.5)
    booster.translate(x, y, -1.33)
    metalParts.push(booster)

    // Rectangular Maxim/Spandau receiver box ahead of cockpit coaming
    const receiver = new THREE.BoxGeometry(0.068, 0.098, 0.36)
    receiver.translate(x, y - 0.014, -0.44)
    metalParts.push(receiver)

    // Mounting stanchions down into fuselage decking
    const frontPost = new THREE.BoxGeometry(0.028, 0.085, 0.035)
    frontPost.translate(x, y - 0.056, -1.04)
    metalParts.push(frontPost)
    const rearPost = new THREE.BoxGeometry(0.032, 0.080, 0.045)
    rearPost.translate(x, y - 0.058, -0.44)
    metalParts.push(rearPost)

    if (highDetail) {
      // Brass feed chute & charging handle facing pilot
      const feed = new THREE.BoxGeometry(0.082, 0.046, 0.085)
      feed.translate(x, y + 0.008, -0.38)
      brassParts.push(feed)

      const handle = new THREE.CylinderGeometry(0.008, 0.008, 0.055, 6)
      handle.rotateZ(Math.PI * 0.5)
      handle.translate(x + side * 0.048, y + 0.004, -0.30)
      brassParts.push(handle)
    }
  }

  // Twin brass German iron ring-and-post anti-aircraft sight mounted between guns
  const sightStalk = new THREE.CylinderGeometry(0.006, 0.007, 0.11, 6)
  sightStalk.translate(0, 0.545, -0.68)
  brassParts.push(sightStalk)
  const sightRing = new THREE.TorusGeometry(0.028, 0.004, 6, highDetail ? 14 : 8)
  sightRing.translate(0, 0.615, -0.68)
  brassParts.push(sightRing)

  return {
    metal: mergeBufferGeometries(metalParts),
    brass: mergeBufferGeometries(brassParts),
  }
}

/**
 * Build a Fokker horn-balanced upper-wing aileron extending outward past the main upper wingtip
 * (overall span reaches exact 7.19 m when mounted at hinge line).
 * Local origin sits on the hinge line at the center of the main aileron bay; +Z extends aft.
 */
function buildHornBalancedAileronGeometry(
  side: 'left' | 'right',
  highDetail: boolean,
): THREE.BufferGeometry {
  // Right aileron spans local X from -0.555 (inner root at world +2.25) to +0.790 (horn tip at world +3.595)
  // Main recessed bay ends at world ±3.36 (local ±0.555), and the balance horn protrudes 0.235 m further outboard
  // AND wraps 0.22 m forward of the hinge line!
  const isRight = side === 'right'
  const bayHalf = 0.555 // 1.11 m bay span (|x| = 2.25 -> 3.36)
  const hornWidth = 0.235 // extends to |x| = 3.595 (exact 7.19 m total upper span!)
  const chordRear = 0.265
  const hornLead = -0.22 // forward balance horn ahead of hinge
  const thick = 0.046

  // Build ordered span stations from left to right in local X
  const rawX = isRight
    ? [-bayHalf, -0.32, 0, 0.32, bayHalf - 0.015, bayHalf + 0.008, bayHalf + 0.11, bayHalf + 0.20, bayHalf + hornWidth]
    : [-bayHalf - hornWidth, -bayHalf - 0.20, -bayHalf - 0.11, -bayHalf - 0.008, -bayHalf + 0.015, -0.32, 0, 0.32, bayHalf]

  const xStations = highDetail ? rawX : [rawX[0]!, rawX[2]!, rawX[4]!, rawX[6]!, rawX[rawX.length - 1]!]
  const chordSegs = highDetail ? 6 : 4
  const ringProfile: Array<{ t: number; y: number; v: number }> = []

  // Upper: trailing (t=1, v=0) -> hinge leading (t=0, v=0.5 * 0.265)
  // Matches trailing 26.5% of upperWingMap so upper-wing Balkenkreuz never repeats on the aileron
  const chordUvSpan = 0.5 * 0.265
  for (let i = 0; i <= chordSegs; i++) {
    const t = 1 - i / chordSegs
    const y = Math.sin(Math.PI * Math.pow(t, 0.65)) * thick * 0.58 + (1 - t) * thick * 0.25
    ringProfile.push({ t, y, v: (1 - t) * chordUvSpan })
  }
  // Lower: hinge leading (t=0, v=1 - chordUvSpan) -> trailing (t=1, v=1.0)
  for (let i = 1; i <= chordSegs; i++) {
    const t = i / chordSegs
    const y = -Math.sin(Math.PI * Math.pow(t, 0.65)) * thick * 0.34 - (1 - t) * thick * 0.18
    ringProfile.push({ t, y, v: 1 - chordUvSpan + t * chordUvSpan })
  }

  const ringCount = ringProfile.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const centerWorldX = isRight ? 2.805 : -2.805
  const fullSpan = 7.19

  for (let s = 0; s < xStations.length; s++) {
    const lx = xStations[s]!
    const outDist = isRight ? lx - bayHalf : -bayHalf - lx
    const inHorn = outDist > 0
    const hornFrac = inHorn ? THREE.MathUtils.clamp(outDist / hornWidth, 0, 1) : 0
    const tipRound = inHorn ? Math.sqrt(Math.max(0.08, 1 - hornFrac * hornFrac * 0.85)) : 1.0

    const zFront = inHorn ? hornLead * tipRound : 0
    const zRear = chordRear * (inHorn ? 0.82 + 0.18 * tipRound : 1.0)
    const localChord = Math.max(0.08, zRear - zFront)
    const u = THREE.MathUtils.clamp((centerWorldX + lx + fullSpan * 0.5) / fullSpan, 0, 1)

    for (let r = 0; r < ringCount; r++) {
      const p = ringProfile[r]!
      const z = zFront + p.t * localChord
      const y = p.y * (inHorn ? 0.65 + 0.35 * tipRound : 1.0)
      positions.push(lx, y, z)
      uvs.push(u, p.v)
    }
  }

  // Standard outward-facing winding matching createAirfoilWingGeometry
  for (let s = 0; s < xStations.length - 1; s++) {
    const rowA = s * ringCount
    const rowB = (s + 1) * ringCount
    for (let r = 0; r < ringCount - 1; r++) {
      const a = rowA + r
      const b = rowB + r
      const c = rowB + r + 1
      const d = rowA + r + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
    }
  }

  // End caps at inner & outer stations
  const addCap = (stationIdx: number, reverse: boolean) => {
    const base = stationIdx * ringCount
    let cx = 0
    let cy = 0
    let cz = 0
    for (let r = 0; r < ringCount; r++) {
      const i3 = (base + r) * 3
      cx += positions[i3]!
      cy += positions[i3 + 1]!
      cz += positions[i3 + 2]!
    }
    const centerIdx = positions.length / 3
    positions.push(cx / ringCount, cy / ringCount, cz / ringCount)
    uvs.push(uvs[base * 2]!, 0.5)
    for (let r = 0; r < ringCount - 1; r++) {
      const i0 = base + r
      const i1 = base + r + 1
      if (reverse) indices.push(centerIdx, i0, i1)
      else indices.push(centerIdx, i1, i0)
    }
  }
  addCap(0, false)
  addCap(xStations.length - 1, true)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Build the Fokker Dr.I's distinctive swept triangular (delta-planform) horizontal stabilizer.
 * Narrow apex at z = 2.08 m widens linearly out to ±1.40 m (2.80 m span) at hinge line z = 3.16 m.
 */
function buildTriangularTailplaneGeometry(highDetail: boolean): THREE.BufferGeometry {
  const halfSpan = 1.40
  const apexZ = 2.06
  const rearZ = 3.16
  const baseY = 0.21
  const spanSteps = highDetail ? 26 : 12
  const chordSegs = highDetail ? 6 : 4
  const thicknessRatio = 0.068

  const ringProfile: Array<{ t: number; y: number; v: number }> = []
  for (let i = 0; i <= chordSegs; i++) {
    const frac = i / chordSegs
    const t = 0.5 * (1 + Math.cos(frac * Math.PI))
    const { upper } = sampleRaf16Airfoil(t, thicknessRatio)
    ringProfile.push({ t, y: upper * 0.72, v: (1 - t) * 0.5 })
  }
  for (let i = 1; i <= chordSegs; i++) {
    const frac = i / chordSegs
    const t = 0.5 * (1 - Math.cos(frac * Math.PI))
    const { lower } = sampleRaf16Airfoil(t, thicknessRatio)
    ringProfile.push({ t, y: lower * 0.72, v: 0.5 + t * 0.5 })
  }

  const ringCount = ringProfile.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let s = 0; s <= spanSteps; s++) {
    const f = s / spanSteps
    const x = THREE.MathUtils.lerp(-halfSpan, halfSpan, f)
    const absFrac = Math.abs(x) / halfSpan
    // Swept straight triangular leading edge from apexZ at centerline back to near rearZ at tip
    const leadZ = THREE.MathUtils.lerp(apexZ, rearZ - 0.16, Math.pow(absFrac, 0.94))
    const chord = Math.max(0.14, rearZ - leadZ)
    const thickScale = 1 - absFrac * 0.48

    for (let r = 0; r < ringCount; r++) {
      const p = ringProfile[r]!
      const z = leadZ + p.t * chord
      const y = baseY + p.y * chord * thickScale
      positions.push(x, y, z)
      uvs.push(f, p.v)
    }
  }

  for (let s = 0; s < spanSteps; s++) {
    const rowA = s * ringCount
    const rowB = (s + 1) * ringCount
    for (let r = 0; r < ringCount - 1; r++) {
      const a = rowA + r
      const b = rowB + r
      const c = rowB + r + 1
      const d = rowA + r + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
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
 * Build a Fokker horn-balanced elevator half (notched at centerline for rudder clearance,
 * with aerodynamic horn balance tabs at the outer tips).
 */
function buildFokkerElevatorGeometry(side: 'left' | 'right', highDetail: boolean): THREE.BufferGeometry {
  const isRight = side === 'right'
  // Local origin sits at hinge line (x = ±0.76, y = 0.215, z = 3.16)
  // Covers world |x| from 0.12 (rudder cutout) to 1.40 (outer horn tip) -> span = 1.28 m
  const halfSpan = 0.64
  const chordRear = 0.44
  const hornLead = -0.14
  const thick = 0.044

  const stations = isRight
    ? [-halfSpan, -0.30, 0.0, 0.30, 0.44, 0.46, 0.56, halfSpan]
    : [-halfSpan, -0.56, -0.46, -0.44, -0.30, 0.0, 0.30, halfSpan]

  const xStations = highDetail ? stations : [stations[0]!, stations[2]!, stations[5]!, stations[stations.length - 1]!]
  const chordSegs = highDetail ? 5 : 3
  const ring: Array<{ t: number; y: number; v: number }> = []
  for (let i = 0; i <= chordSegs; i++) {
    const t = 1 - i / chordSegs
    const y = Math.sin(Math.PI * Math.pow(t, 0.7)) * thick * 0.55 + (1 - t) * thick * 0.2
    ring.push({ t, y, v: (1 - t) * 0.5 })
  }
  for (let i = 1; i <= chordSegs; i++) {
    const t = i / chordSegs
    const y = -Math.sin(Math.PI * Math.pow(t, 0.7)) * thick * 0.35 - (1 - t) * thick * 0.15
    ring.push({ t, y, v: 0.5 + t * 0.5 })
  }

  const ringCount = ring.length
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const centerWorldX = isRight ? 0.76 : -0.76

  for (let s = 0; s < xStations.length; s++) {
    const lx = xStations[s]!
    const outDist = isRight ? lx - 0.45 : -0.45 - lx
    const inHorn = outDist > 0
    const hornFrac = inHorn ? THREE.MathUtils.clamp(outDist / 0.19, 0, 1) : 0
    const tipRound = inHorn ? Math.sqrt(Math.max(0.12, 1 - hornFrac * hornFrac * 0.85)) : 1.0
    const innerTaper = Math.abs(lx - (isRight ? -halfSpan : halfSpan)) < 0.08 ? 0.86 : 1.0

    const zFront = inHorn ? hornLead * tipRound : 0
    const zRear = chordRear * tipRound * innerTaper
    const localChord = Math.max(0.08, zRear - zFront)
    const u = THREE.MathUtils.clamp((centerWorldX + lx + 1.40) / 2.80, 0, 1)

    for (let r = 0; r < ringCount; r++) {
      const p = ring[r]!
      positions.push(lx, p.y * tipRound, zFront + p.t * localChord)
      uvs.push(u, p.v)
    }
  }

  for (let s = 0; s < xStations.length - 1; s++) {
    const rowA = s * ringCount
    const rowB = (s + 1) * ringCount
    for (let r = 0; r < ringCount - 1; r++) {
      const a = rowA + r
      const b = rowB + r
      const c = rowB + r + 1
      const d = rowA + r + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/** Build a 710 × 85 mm fabric-covered main wheel with rubber tire and hub cap. */
function buildFokkerWheelGroup(
  name: string,
  highDetail: boolean,
  rubberMat: THREE.Material,
  coverMat: THREE.Material,
  metalMat: THREE.Material,
  ownedGeometries: THREE.BufferGeometry[],
): THREE.Group {
  const wheel = new THREE.Group()
  wheel.name = name

  const tireRadius = 0.355 // 0.71 m outer diameter
  const tubeRadius = 0.044
  const tireGeom = new THREE.TorusGeometry(
    tireRadius - tubeRadius,
    tubeRadius,
    highDetail ? 14 : 8,
    highDetail ? 26 : 14,
  )
  tireGeom.rotateY(Math.PI * 0.5)
  ownedGeometries.push(tireGeom)
  wheel.add(new THREE.Mesh(tireGeom, rubberMat))

  // Slightly conical fabric wheel cover discs on both faces
  const discParts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const cone = new THREE.ConeGeometry(tireRadius - tubeRadius * 0.75, 0.056, highDetail ? 20 : 12)
    cone.rotateZ(side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5)
    cone.translate(side * 0.028, 0, 0)
    discParts.push(cone)
  }
  const discGeom = mergeBufferGeometries(discParts)
  ownedGeometries.push(discGeom)
  wheel.add(new THREE.Mesh(discGeom, coverMat))

  const hubGeom = new THREE.CylinderGeometry(0.036, 0.036, 0.135, highDetail ? 12 : 8)
  hubGeom.rotateZ(Math.PI * 0.5)
  ownedGeometries.push(hubGeom)
  wheel.add(new THREE.Mesh(hubGeom, metalMat))

  return wheel
}

/** Build an authentic German WWI pilot figure (fur-collared coat, leather helmet, goggles, brass rims). */
function buildGermanPilotGroup(
  highDetail: boolean,
  coatMat: THREE.Material,
  helmetMat: THREE.Material,
  skinMat: THREE.Material,
  goggleFrameMat: THREE.Material,
  goggleLensMat: THREE.Material,
  collarMat: THREE.Material,
  ownedGeometries: THREE.BufferGeometry[],
): THREE.Group {
  const pilot = new THREE.Group()
  pilot.name = 'pilot'
  pilot.position.set(0, 0.18, 0.34)

  const torsoParts: THREE.BufferGeometry[] = []
  const chest = new THREE.CylinderGeometry(0.155, 0.18, 0.34, highDetail ? 12 : 8)
  chest.scale(1.18, 1.0, 0.80)
  chest.translate(0, 0.12, 0)
  torsoParts.push(chest)

  for (const side of [-1, 1]) {
    const shoulder = new THREE.SphereGeometry(0.095, highDetail ? 10 : 6, highDetail ? 8 : 5)
    shoulder.translate(side * 0.17, 0.24, -0.01)
    torsoParts.push(shoulder)
    const arm = new THREE.CylinderGeometry(0.052, 0.044, 0.27, highDetail ? 8 : 5)
    arm.rotateX(0.75)
    arm.rotateZ(side * -0.18)
    arm.translate(side * 0.16, 0.14, -0.13)
    torsoParts.push(arm)
  }
  const torsoGeom = mergeBufferGeometries(torsoParts)
  ownedGeometries.push(torsoGeom)
  pilot.add(new THREE.Mesh(torsoGeom, coatMat))

  // Warm shearling fur flight collar
  const collarGeom = new THREE.TorusGeometry(0.128, 0.036, highDetail ? 8 : 5, highDetail ? 16 : 10)
  collarGeom.rotateX(Math.PI * 0.5)
  collarGeom.scale(1.12, 1.0, 0.96)
  collarGeom.translate(0, 0.295, -0.005)
  ownedGeometries.push(collarGeom)
  pilot.add(new THREE.Mesh(collarGeom, collarMat))

  // Head & leather flying helmet
  const headGeom = new THREE.SphereGeometry(0.098, highDetail ? 14 : 8, highDetail ? 12 : 7)
  headGeom.scale(0.92, 1.04, 0.98)
  headGeom.translate(0, 0.425, -0.012)
  ownedGeometries.push(headGeom)
  pilot.add(new THREE.Mesh(headGeom, skinMat))

  const helmetParts: THREE.BufferGeometry[] = []
  const cap = new THREE.SphereGeometry(
    0.106,
    highDetail ? 14 : 8,
    highDetail ? 10 : 6,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.64,
  )
  cap.rotateX(0.14)
  cap.translate(0, 0.434, -0.004)
  helmetParts.push(cap)

  for (const side of [-1, 1]) {
    const flap = new THREE.BoxGeometry(0.024, 0.105, 0.072)
    flap.rotateZ(side * 0.12)
    flap.translate(side * 0.094, 0.395, 0.002)
    helmetParts.push(flap)
  }
  const helmetGeom = mergeBufferGeometries(helmetParts)
  ownedGeometries.push(helmetGeom)
  pilot.add(new THREE.Mesh(helmetGeom, helmetMat))

  // Goggles resting across forehead/brow
  const frameParts: THREE.BufferGeometry[] = []
  const lensParts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const frame = new THREE.TorusGeometry(0.025, 0.006, 6, highDetail ? 12 : 8)
    frame.translate(side * 0.034, 0.448, -0.100)
    frameParts.push(frame)
    const lens = new THREE.CircleGeometry(0.022, highDetail ? 12 : 8)
    lens.rotateY(Math.PI)
    lens.translate(side * 0.034, 0.448, -0.102)
    lensParts.push(lens)
  }
  const frameGeom = mergeBufferGeometries(frameParts)
  const lensGeom = mergeBufferGeometries(lensParts)
  ownedGeometries.push(frameGeom, lensGeom)
  pilot.add(new THREE.Mesh(frameGeom, goggleFrameMat))
  pilot.add(new THREE.Mesh(lensGeom, goggleLensMat))

  return pilot
}

function estimateGeometryBytes(geom: THREE.BufferGeometry): number {
  let bytes = 0
  for (const name of Object.keys(geom.attributes)) {
    const attr = geom.attributes[name]
    if (attr) bytes += attr.array.byteLength
  }
  if (geom.index) bytes += geom.index.array.byteLength
  return bytes
}

function countGeometryTriangles(geom: THREE.BufferGeometry): number {
  if (geom.index) return Math.floor(geom.index.count / 3)
  const pos = geom.getAttribute('position')
  return pos ? Math.floor(pos.count / 3) : 0
}

/**
 * Construct a detailed, historically inspired procedural Fokker Dr.I Dreidecker Three.js model.
 * Conventions: 1 unit = 1 m, +Y up, -Z forward, +X right, origin near aircraft center of mass.
 * Independent instances own their resources and dispose cleanly via `dispose()`.
 */
export function createFokkerDrI(options: AircraftBuildOptions = {}): AircraftInstance {
  const detailLevel: AircraftDetailLevel = options.detailLevel ?? 'high'
  const high = detailLevel === 'high'
  const includePilot = options.includePilot ?? true
  const castShadow = options.castShadow ?? true
  const receiveShadow = options.receiveShadow ?? true

  const markings: AircraftMarkings = {
    ...FOKKER_DRI_SPEC.defaultMarkings,
    ...options.markings,
  }

  const textures = createFokkerTextureSet(markings, detailLevel)
  const ownedGeometries: THREE.BufferGeometry[] = []
  const ownedMaterials: THREE.Material[] = []

  const registerGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g)
    return g
  }
  const registerMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m)
    return m
  }

  // Materials tuned for vintage WWI matte/satin aviation painting look (low gloss, natural contrast)
  const upperWingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.upperWingMap,
      roughness: 0.78,
      metalness: 0.04,
    }),
  )
  const middleWingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.middleWingMap,
      roughness: 0.79,
      metalness: 0.04,
    }),
  )
  const lowerWingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.lowerWingMap,
      roughness: 0.80,
      metalness: 0.04,
    }),
  )
  const fuselageMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.fuselageMap,
      metalnessMap: textures.fuselageMetalnessMap,
      roughness: 0.74,
      metalness: 0.55,
    }),
  )
  const tailplaneMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.tailplaneMap,
      roughness: 0.80,
      metalness: 0.04,
    }),
  )
  const rudderMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.rudderMap,
      roughness: 0.82,
      metalness: 0.02,
    }),
  )
  const cowlingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.cowlingMap,
      roughness: markings.cowlingAccentColor ? 0.56 : 0.38,
      metalness: markings.cowlingAccentColor ? 0.28 : 0.76,
    }),
  )
  const paintedStrutMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: markings.streakedFinish ? '#424934' : markings.upperColor,
      roughness: 0.68,
      metalness: 0.16,
    }),
  )
  const propellerMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.propellerMap,
      roughness: 0.40,
      metalness: 0.08,
    }),
  )
  const propellerBlurMat = registerMat(
    new THREE.MeshBasicMaterial({
      map: textures.propellerBlurMap,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const rotarySteelMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#464a4f',
      roughness: 0.44,
      metalness: 0.78,
    }),
  )
  const copperMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: GERMAN_COLORS.copper,
      roughness: 0.36,
      metalness: 0.78,
    }),
  )
  const gunmetalMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: GERMAN_COLORS.gunmetal,
      roughness: 0.42,
      metalness: 0.72,
    }),
  )
  const brassMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: GERMAN_COLORS.brass,
      roughness: 0.36,
      metalness: 0.80,
    }),
  )
  const leatherMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.leatherMap,
      roughness: 0.72,
      metalness: 0.04,
    }),
  )
  const woodSkidMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: GERMAN_COLORS.woodBirch,
      roughness: 0.66,
      metalness: 0.04,
    }),
  )
  const wheelCoverMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.wheelCoverMap,
      roughness: 0.80,
      metalness: 0.04,
    }),
  )
  const rubberMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: GERMAN_COLORS.rubber,
      roughness: 0.90,
      metalness: 0.02,
    }),
  )
  const wireMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#32363b',
      roughness: 0.44,
      metalness: 0.65,
    }),
  )
  const cockpitInteriorMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#201914',
      roughness: 0.92,
      metalness: 0.05,
    }),
  )
  const instrumentPanelMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.instrumentPanelMap,
      roughness: 0.56,
      metalness: 0.12,
    }),
  )
  const pilotCoatMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#34251a',
      roughness: 0.78,
      metalness: 0.04,
    }),
  )
  const pilotCollarMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#b4a386',
      roughness: 0.92,
      metalness: 0.0,
    }),
  )
  const pilotSkinMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#cfa382',
      roughness: 0.78,
      metalness: 0.0,
    }),
  )
  const goggleLensMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#2b3e4f',
      roughness: 0.22,
      metalness: 0.35,
    }),
  )
  const scarfMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: markings.scarfColor ?? '#f3ebd8',
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  )

  const root = new THREE.Group()
  root.name = 'fokker_dri'

  // =========================================================================
  // 1. FUSELAGE & OPEN COCKPIT
  // =========================================================================
  const fuselage = new THREE.Group()
  fuselage.name = 'fuselage'
  root.add(fuselage)

  const fuselageGeom = registerGeo(
    createLoftedFuselageGeometry(FOKKER_FUSELAGE_STATIONS, high ? 28 : 16, {
      zFront: 0.06,
      zRear: 0.64,
      maxHalfWidth: 0.265,
    }),
  )
  const fuselageMesh = new THREE.Mesh(fuselageGeom, fuselageMat)
  fuselageMesh.name = 'fuselage_body'
  fuselage.add(fuselageMesh)

  // Rear metal firewall bulkhead inside cowling opening
  const firewallGeom = registerGeo(new THREE.CylinderGeometry(0.415, 0.415, 0.03, high ? 20 : 12))
  firewallGeom.rotateX(Math.PI * 0.5)
  firewallGeom.translate(0, 0, -1.43)
  fuselage.add(new THREE.Mesh(firewallGeom, gunmetalMat))

  // Cockpit interior, leather surround coaming, instrument panel, stick & pilot
  const cockpit = new THREE.Group()
  cockpit.name = 'cockpit'
  fuselage.add(cockpit)

  const wellGeom = registerGeo(new THREE.BoxGeometry(0.38, 0.24, 0.42))
  wellGeom.translate(0, 0.14, 0.35)
  cockpit.add(new THREE.Mesh(wellGeom, cockpitInteriorMat))

  // Elliptical padded brown leather cockpit coaming ring seated flush around fuselage cutout
  const coamingGeom = registerGeo(new THREE.TorusGeometry(0.302, 0.038, high ? 10 : 6, high ? 24 : 14))
  coamingGeom.rotateX(Math.PI * 0.5)
  coamingGeom.scale(1.04, 1.0, 1.12)
  coamingGeom.translate(0, 0.445, 0.35)
  cockpit.add(new THREE.Mesh(coamingGeom, leatherMat))

  // Varnished plywood German instrument board tucked beneath forward coaming
  const panelGeom = registerGeo(new THREE.PlaneGeometry(0.40, 0.19))
  panelGeom.rotateX(-0.24)
  panelGeom.translate(0, 0.365, 0.11)
  cockpit.add(new THREE.Mesh(panelGeom, instrumentPanelMat))

  // Fokker control column with twin-grip bar & rudder bar
  if (high) {
    const stickParts: THREE.BufferGeometry[] = []
    const shaft = new THREE.CylinderGeometry(0.011, 0.014, 0.36, 7)
    shaft.rotateX(0.14)
    shaft.translate(0, 0.20, 0.20)
    stickParts.push(shaft)
    const crossGrip = new THREE.CylinderGeometry(0.010, 0.010, 0.14, 7)
    crossGrip.rotateZ(Math.PI * 0.5)
    crossGrip.translate(0, 0.37, 0.225)
    stickParts.push(crossGrip)
    cockpit.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(stickParts)), gunmetalMat))
  }

  // Small minimalist framed windscreen mounted just ahead of cockpit opening (high LOD)
  if (high) {
    const screenParts: THREE.BufferGeometry[] = []
    const screenL = new THREE.BoxGeometry(0.012, 0.095, 0.012)
    screenL.rotateX(-0.45)
    screenL.translate(-0.075, 0.495, 0.05)
    const screenR = screenL.clone()
    screenR.translate(0.15, 0, 0)
    const screenTop = new THREE.BoxGeometry(0.16, 0.012, 0.012)
    screenTop.translate(0, 0.535, 0.07)
    screenParts.push(screenL, screenR, screenTop)
    cockpit.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(screenParts)), brassMat))
  }

  const pilot = buildGermanPilotGroup(
    high,
    pilotCoatMat,
    leatherMat,
    pilotSkinMat,
    brassMat,
    goggleLensMat,
    pilotCollarMat,
    ownedGeometries,
  )
  pilot.visible = includePilot
  cockpit.add(pilot)

  // Flowing ivory pilot scarf draping cleanly over rear leather coaming into slipstream
  const scarf = new THREE.Group()
  scarf.name = 'scarf'
  scarf.position.set(0.04, 0.515, 0.38)
  const scarfGeom = registerGeo(createScarfGeometry(0.70, 0.105, high ? 12 : 6))
  const scarfMesh = new THREE.Mesh(scarfGeom, scarfMat)
  scarfMesh.name = 'pilot_scarf_cloth'
  scarf.add(scarfMesh)
  scarf.visible = includePilot
  cockpit.add(scarf)

  const scarfPosAttr = scarfGeom.getAttribute('position') as THREE.BufferAttribute
  const scarfBasePos = new Float32Array(scarfPosAttr.array.length)
  scarfBasePos.set(scarfPosAttr.array as Float32Array)

  // =========================================================================
  // 2. HORSESHOE COWLING, OBERURSEL Ur.II ROTARY ENGINE & AXIAL PROPELLER
  // =========================================================================
  const propellerAssembly = new THREE.Group()
  propellerAssembly.name = 'breakaway_propeller_assembly'
  root.add(propellerAssembly)

  const engineCowling = new THREE.Group()
  engineCowling.name = 'engine_cowling'
  fuselage.add(engineCowling)

  const cowlingGeom = registerGeo(buildFokkerHorseshoeCowling(high))
  engineCowling.add(new THREE.Mesh(cowlingGeom, cowlingMat))

  const rotaryEngine = new THREE.Group()
  rotaryEngine.name = 'rotary_engine'
  rotaryEngine.position.set(0, 0, -1.61)
  propellerAssembly.add(rotaryEngine)

  const oberursel = buildOberurselRotaryGeometry(high)
  rotaryEngine.add(new THREE.Mesh(registerGeo(oberursel.steel), rotarySteelMat))
  rotaryEngine.add(new THREE.Mesh(registerGeo(oberursel.copper), copperMat))

  const propeller = new THREE.Group()
  propeller.name = 'propeller'
  propeller.position.set(0, 0, -1.825)
  propellerAssembly.add(propeller)

  const propellerBlades = new THREE.Group()
  propellerBlades.name = 'propeller_blades'
  propeller.add(propellerBlades)

  const propGeom = registerGeo(createWoodenPropellerGeometry(2.62, high))
  propellerBlades.add(new THREE.Mesh(propGeom, propellerMat))

  // Steel 8-bolt Axial propeller boss plate
  const hubPlateGeom = registerGeo(new THREE.CylinderGeometry(0.082, 0.088, 0.072, high ? 16 : 8))
  hubPlateGeom.rotateX(Math.PI * 0.5)
  hubPlateGeom.translate(0, 0, -0.022)
  propellerBlades.add(new THREE.Mesh(hubPlateGeom, gunmetalMat))

  const blurDiscGeom = registerGeo(new THREE.CircleGeometry(1.31, high ? 32 : 16))
  const propellerBlurDisc = new THREE.Mesh(blurDiscGeom, propellerBlurMat)
  propellerBlurDisc.name = 'propeller_blur_disc'
  propellerBlurDisc.position.set(0, 0, -0.008)
  propellerBlurDisc.visible = false
  propeller.add(propellerBlurDisc)

  // =========================================================================
  // 3. TWIN SYNCHRONIZED 7.92 mm LMG 08/15 SPANDAU MACHINE GUNS
  // =========================================================================
  const guns = new THREE.Group()
  guns.name = 'guns'
  fuselage.add(guns)

  const spandau = buildSpandauGunsGeometry(high)
  guns.add(new THREE.Mesh(registerGeo(spandau.metal), gunmetalMat))
  guns.add(new THREE.Mesh(registerGeo(spandau.brass), brassMat))

  // =========================================================================
  // 4. THREE CANTILEVER WINGS, HORN-BALANCED AILERONS, SINGLE INTERPLANE STRUTS
  // =========================================================================
  const wings = new THREE.Group()
  wings.name = 'wings'
  root.add(wings)

  const leftWingBay = new THREE.Group()
  leftWingBay.name = 'breakaway_left_wing_bay'
  wings.add(leftWingBay)

  const rightWingBay = new THREE.Group()
  rightWingBay.name = 'breakaway_right_wing_bay'
  wings.add(rightWingBay)

  const wingChord = 1.00
  const fokkerThickness = 0.132 // Thick cantilever Fokker box-spar airfoil!

  // 4a. Upper Wing (main span 6.72 m + horn-balanced ailerons reaching exact 7.19 m!)
  const upperY = 1.16
  const upperLeadZ = -1.26
  const upperWing = new THREE.Group()
  upperWing.name = 'upper_wing'
  wings.add(upperWing)

  const upperWingGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -3.36,
      xEnd: 3.36,
      fullSpan: 7.19,
      leadingZ: upperLeadZ,
      chord: wingChord,
      baseY: upperY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'both',
      tipLength: 0.24,
      centerCutout: { halfWidth: 0.36, depth: 0.16 },
      aileronCutout: { innerAbsX: 2.25, outerAbsX: 3.36, chordDepth: 0.265 },
      thicknessRatio: fokkerThickness,
      spanSegments: high ? 48 : 22,
      chordSegments: high ? 10 : 5,
      ribAmplitude: high ? 0.0042 : 0,
      ribCount: 24,
    }),
  )
  upperWing.add(new THREE.Mesh(upperWingGeom, upperWingMat))

  // Horn-balanced upper-wing ailerons (iconic Dr.I signature!)
  const aileronHingeZ = upperLeadZ + wingChord - 0.265
  const aileronUpperLeft = new THREE.Group()
  aileronUpperLeft.name = 'aileron_upper_left'
  aileronUpperLeft.position.set(-2.805, upperY + 0.025, aileronHingeZ)
  leftWingBay.add(aileronUpperLeft)
  aileronUpperLeft.add(new THREE.Mesh(registerGeo(buildHornBalancedAileronGeometry('left', high)), upperWingMat))

  const aileronUpperRight = new THREE.Group()
  aileronUpperRight.name = 'aileron_upper_right'
  aileronUpperRight.position.set(2.805, upperY + 0.025, aileronHingeZ)
  rightWingBay.add(aileronUpperRight)
  aileronUpperRight.add(new THREE.Mesh(registerGeo(buildHornBalancedAileronGeometry('right', high)), upperWingMat))

  // Empty compatible lower-aileron placeholder groups (real Dr.I had upper-wing ailerons only)
  const aileronLowerLeft = new THREE.Group()
  aileronLowerLeft.name = 'aileron_lower_left'
  leftWingBay.add(aileronLowerLeft)
  const aileronLowerRight = new THREE.Group()
  aileronLowerRight.name = 'aileron_lower_right'
  rightWingBay.add(aileronLowerRight)

  // 4b. Middle Wing (6.23 m span, staggered +0.34 m aft, semicircular cockpit notch at trailing edge)
  const middleY = 0.36
  const middleLeadZ = -0.92
  const middleWing = new THREE.Group()
  middleWing.name = 'middle_wing'
  wings.add(middleWing)

  const middleWingGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -3.115,
      xEnd: 3.115,
      fullSpan: 6.23,
      leadingZ: middleLeadZ,
      chord: wingChord,
      baseY: middleY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'both',
      tipLength: 0.34,
      centerCutout: { halfWidth: 0.39, depth: 0.28 },
      thicknessRatio: fokkerThickness,
      spanSegments: high ? 42 : 20,
      chordSegments: high ? 9 : 5,
      ribAmplitude: high ? 0.0038 : 0,
      ribCount: 20,
    }),
  )
  middleWing.add(new THREE.Mesh(middleWingGeom, middleWingMat))

  // 4c. Lower Wing (5.73 m total span, staggered +0.34 m aft of middle wing, flush beneath lower longerons)
  const lowerY = -0.42
  const lowerLeadZ = -0.58

  const lowerWingLeft = new THREE.Group()
  lowerWingLeft.name = 'lower_wing_left'
  leftWingBay.add(lowerWingLeft)

  const lowerLeftGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -2.865,
      xEnd: 0,
      fullSpan: 5.73,
      leadingZ: lowerLeadZ,
      chord: wingChord,
      baseY: lowerY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'left',
      tipLength: 0.34,
      thicknessRatio: fokkerThickness,
      spanSegments: high ? 22 : 10,
      chordSegments: high ? 9 : 5,
      ribAmplitude: high ? 0.0036 : 0,
      ribCount: 18,
    }),
  )
  lowerWingLeft.add(new THREE.Mesh(lowerLeftGeom, lowerWingMat))

  const lowerWingRight = new THREE.Group()
  lowerWingRight.name = 'lower_wing_right'
  rightWingBay.add(lowerWingRight)

  const lowerRightGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: 0,
      xEnd: 2.865,
      fullSpan: 5.73,
      leadingZ: lowerLeadZ,
      chord: wingChord,
      baseY: lowerY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'right',
      tipLength: 0.34,
      thicknessRatio: fokkerThickness,
      spanSegments: high ? 22 : 10,
      chordSegments: high ? 9 : 5,
      ribAmplitude: high ? 0.0036 : 0,
      ribCount: 18,
    }),
  )
  lowerWingRight.add(new THREE.Mesh(lowerRightGeom, lowerWingMat))

  // 4d. Iconic SINGLE streamlined interplane strut per side + inverted-V cabane struts + wingtip skids
  const strutsAndWires = new THREE.Group()
  strutsAndWires.name = 'struts_and_wires'
  wings.add(strutsAndWires)

  const strutParts: THREE.BufferGeometry[] = []
  const fittingParts: THREE.BufferGeometry[] = []
  const skidParts: THREE.BufferGeometry[] = []
  const wireSegments: Array<readonly [THREE.Vector3, THREE.Vector3]> = []

  const interplaneX = 2.46
  const strutSegs = high ? 10 : 6

  for (const side of [-1, 1]) {
    const sx = side * interplaneX
    // Single continuous streamlined Fokker interplane strut passing cleanly through all 3 wings along the stagger angle
    const pLow = new THREE.Vector3(sx, lowerY + 0.03, lowerLeadZ + 0.36)
    const pMid = new THREE.Vector3(sx, middleY + 0.03, middleLeadZ + 0.36)
    const pUp = new THREE.Vector3(sx, upperY + 0.02, upperLeadZ + 0.36)

    strutParts.push(
      createStreamlinedStrutGeometry(pLow, pMid, 0.115, 0.034, strutSegs),
      createStreamlinedStrutGeometry(pMid, pUp, 0.115, 0.034, strutSegs),
    )

    // Metal strut collars where the interplane strut meets each wing box-spar (high LOD)
    if (high) {
      for (const pt of [pLow, pMid, pUp]) {
        const collar = new THREE.CylinderGeometry(0.032, 0.032, 0.045, 7)
        collar.translate(pt.x, pt.y, pt.z)
        fittingParts.push(collar)
      }
    }

    // Inverted-V forward cabane struts rising from forward fuselage longerons up to upper wing center bay
    const pFuseFront = new THREE.Vector3(side * 0.38, 0.28, -1.26)
    const pFuseRear = new THREE.Vector3(side * 0.37, 0.28, -0.46)
    const pCabUpFront = new THREE.Vector3(side * 0.44, upperY + 0.01, upperLeadZ + 0.22)
    const pCabUpRear = new THREE.Vector3(side * 0.44, upperY + 0.01, upperLeadZ + 0.72)

    strutParts.push(
      createStreamlinedStrutGeometry(pFuseFront, pCabUpFront, 0.068, 0.024, strutSegs),
      createStreamlinedStrutGeometry(pFuseRear, pCabUpRear, 0.068, 0.024, strutSegs),
      createStreamlinedStrutGeometry(pFuseFront, pCabUpRear, 0.056, 0.020, strutSegs),
    )

    // Minimal authentic cabane cross-bracing wires (NO interplane wires on cantilever Dr.I!)
    wireSegments.push(
      [pFuseFront, new THREE.Vector3(-side * 0.44, upperY + 0.01, upperLeadZ + 0.22)],
    )

    // Authentic curved ash wingtip ground skids under outer tips of lower wing (high LOD)
    if (high) {
      const skidArc = new THREE.TorusGeometry(0.16, 0.014, 6, 12, Math.PI * 0.82)
      skidArc.rotateY(Math.PI * 0.5)
      skidArc.rotateX(Math.PI * 1.1)
      skidArc.translate(side * 2.52, lowerY - 0.06, lowerLeadZ + 0.42)
      skidParts.push(skidArc)
    }
  }

  strutsAndWires.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(strutParts)), paintedStrutMat))
  if (fittingParts.length > 0) {
    strutsAndWires.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(fittingParts)), gunmetalMat))
  }
  if (skidParts.length > 0) {
    strutsAndWires.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(skidParts)), woodSkidMat))
  }
  strutsAndWires.add(
    new THREE.Mesh(registerGeo(createRiggingWiresGeometry(wireSegments, high ? 0.0044 : 0.0052)), wireMat),
  )

  // =========================================================================
  // 5. TAIL UNIT (SWEPT TRIANGULAR TAILPLANE, BALANCED ELEVATORS, COMMA RUDDER)
  // =========================================================================
  const tailSection = new THREE.Group()
  tailSection.name = 'breakaway_tail_section'
  root.add(tailSection)

  const tail = new THREE.Group()
  tail.name = 'tail'
  tailSection.add(tail)

  const horizontalStabilizer = new THREE.Group()
  horizontalStabilizer.name = 'horizontal_stabilizer'
  tail.add(horizontalStabilizer)
  horizontalStabilizer.add(new THREE.Mesh(registerGeo(buildTriangularTailplaneGeometry(high)), tailplaneMat))

  // Two small underside tailplane struts supporting the swept stabilizer
  const tailStruts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    tailStruts.push(
      createStreamlinedStrutGeometry(
        new THREE.Vector3(side * 0.06, -0.14, 2.94),
        new THREE.Vector3(side * 0.68, 0.20, 2.96),
        0.044,
        0.016,
        6,
      ),
    )
  }
  horizontalStabilizer.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(tailStruts)), paintedStrutMat))

  // Horn-balanced split elevators hinged at z = 3.16
  const elevatorLeft = new THREE.Group()
  elevatorLeft.name = 'elevator_left'
  elevatorLeft.position.set(-0.76, 0.215, 3.16)
  tail.add(elevatorLeft)
  elevatorLeft.add(new THREE.Mesh(registerGeo(buildFokkerElevatorGeometry('left', high)), tailplaneMat))

  const elevatorRight = new THREE.Group()
  elevatorRight.name = 'elevator_right'
  elevatorRight.position.set(0.76, 0.215, 3.16)
  tail.add(elevatorRight)
  elevatorRight.add(new THREE.Mesh(registerGeo(buildFokkerElevatorGeometry('right', high)), tailplaneMat))

  // Authentic Fokker Dr.I has NO fixed vertical fin (empty named group preserves typed interface)
  const verticalFin = new THREE.Group()
  verticalFin.name = 'vertical_fin'
  tail.add(verticalFin)

  // Iconic Fokker balanced comma-shaped all-moving rudder (hinge at world z = 3.18)
  const rudder = new THREE.Group()
  rudder.name = 'rudder'
  rudder.position.set(0, 0, 3.18)
  tail.add(rudder)

  // Forward aerodynamic balance lobe extends to local z = -0.34 above the tailplane;
  // curved trailing edge reaches local z = +0.73 -> world z = +3.91 m (exact 5.77 m overall length!)
  const rudderContour = [
    { z: -0.30, y: 0.78 },
    { z: -0.22, y: 0.96 },
    { z: -0.04, y: 1.08 },
    { z: 0.20, y: 1.12 },
    { z: 0.44, y: 1.04 },
    { z: 0.62, y: 0.84 },
    { z: 0.72, y: 0.54 },
    { z: 0.73, y: 0.24 },
    { z: 0.64, y: -0.02 },
    { z: 0.46, y: -0.18 },
    { z: 0.22, y: -0.22 },
    { z: 0.00, y: -0.16 },
    { z: 0.00, y: 0.26 },
    { z: -0.22, y: 0.36 },
    { z: -0.32, y: 0.56 },
  ]
  const rudderGeom = registerGeo(createVerticalTailSurfaceGeometry(rudderContour, 0.030))
  rudder.add(new THREE.Mesh(rudderGeom, rudderMat))

  // =========================================================================
  // 6. LANDING GEAR WITH ICONIC FOKKER AXLE WING & TAIL SKID
  // =========================================================================
  const undercarriage = new THREE.Group()
  undercarriage.name = 'breakaway_undercarriage'
  root.add(undercarriage)

  const landingGear = new THREE.Group()
  landingGear.name = 'landing_gear'
  undercarriage.add(landingGear)

  const axleY = -1.24
  const axleZ = -1.04
  const halfTrack = 0.77 // 1.54 m wheel track
  const gearStrutParts: THREE.BufferGeometry[] = []
  const gearMetalParts: THREE.BufferGeometry[] = []
  const gearWireSegs: Array<readonly [THREE.Vector3, THREE.Vector3]> = []

  for (const side of [-1, 1]) {
    const pFrontTop = new THREE.Vector3(side * 0.38, -0.40, -1.28)
    const pRearTop = new THREE.Vector3(side * 0.37, -0.40, -0.58)
    const pApex = new THREE.Vector3(side * 0.63, axleY + 0.02, axleZ)

    gearStrutParts.push(
      createStreamlinedStrutGeometry(pFrontTop, pApex, 0.076, 0.028, strutSegs),
      createStreamlinedStrutGeometry(pRearTop, pApex, 0.076, 0.028, strutSegs),
    )

    // Bungee shock-cord box & axle sleeve at strut apex
    const bungee = new THREE.BoxGeometry(0.08, 0.11, 0.13)
    bungee.translate(pApex.x, axleY, axleZ)
    gearMetalParts.push(bungee)
  }

  // Front undercarriage V-strut cross-bracing X-wires
  gearWireSegs.push(
    [new THREE.Vector3(-0.38, -0.40, -1.28), new THREE.Vector3(0.63, axleY + 0.02, axleZ)],
    [new THREE.Vector3(0.38, -0.40, -1.28), new THREE.Vector3(-0.63, axleY + 0.02, axleZ)],
  )

  // Steel axle shaft passing through the axle wing to wheel hubs
  const axleBar = new THREE.CylinderGeometry(0.024, 0.024, halfTrack * 2 + 0.05, high ? 10 : 6)
  axleBar.rotateZ(Math.PI * 0.5)
  axleBar.translate(0, axleY, axleZ)
  gearMetalParts.push(axleBar)

  landingGear.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(gearStrutParts)), paintedStrutMat))
  landingGear.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(gearMetalParts)), gunmetalMat))
  landingGear.add(new THREE.Mesh(registerGeo(createRiggingWiresGeometry(gearWireSegs, 0.005)), wireMat))

  // Iconic miniature 4th airfoil: Fokker axle sub-wing enclosing the main axle between wheels!
  const axleWing = new THREE.Group()
  axleWing.name = 'axle_wing'
  landingGear.add(axleWing)

  const axleWingGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -0.68,
      xEnd: 0.68,
      fullSpan: 1.36,
      leadingZ: axleZ - 0.15,
      chord: 0.36,
      baseY: axleY - 0.015,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'both',
      tipLength: 0.08,
      thicknessRatio: 0.145,
      spanSegments: high ? 14 : 8,
      chordSegments: high ? 6 : 4,
      ribAmplitude: 0,
      ribCount: 6,
    }),
  )
  axleWing.add(new THREE.Mesh(axleWingGeom, middleWingMat))

  const wheelLeft = buildFokkerWheelGroup('wheel_left', high, rubberMat, wheelCoverMat, gunmetalMat, ownedGeometries)
  wheelLeft.position.set(-halfTrack, axleY, axleZ)
  landingGear.add(wheelLeft)

  const wheelRight = buildFokkerWheelGroup('wheel_right', high, rubberMat, wheelCoverMat, gunmetalMat, ownedGeometries)
  wheelRight.position.set(halfTrack, axleY, axleZ)
  landingGear.add(wheelRight)

  // Tail skid & steel V-pylon touching ground contact (0, -0.60, +3.18)
  const tailSkid = new THREE.Group()
  tailSkid.name = 'tail_skid'
  tailSection.add(tailSkid)

  const skidBeam = createStreamlinedStrutGeometry(
    new THREE.Vector3(0, -0.17, 2.74),
    new THREE.Vector3(0, -0.59, 3.18),
    0.045,
    0.030,
    6,
  )
  const skidPylon = createStreamlinedStrutGeometry(
    new THREE.Vector3(0, -0.15, 2.94),
    new THREE.Vector3(0, -0.39, 2.96),
    0.032,
    0.022,
    6,
  )
  tailSkid.add(new THREE.Mesh(registerGeo(mergeBufferGeometries([skidBeam, skidPylon])), woodSkidMat))

  const skidShoeGeom = registerGeo(new THREE.BoxGeometry(0.052, 0.022, 0.11))
  skidShoeGeom.rotateX(0.32)
  skidShoeGeom.translate(0, -0.592, 3.18)
  tailSkid.add(new THREE.Mesh(skidShoeGeom, gunmetalMat))

  // Apply shadow flags cleanly across all solid meshes (skip transparent blur disc)
  root.traverse(obj => {
    if (obj instanceof THREE.Mesh && obj !== propellerBlurDisc) {
      obj.castShadow = castShadow
      obj.receiveShadow = receiveShadow
    }
  })

  // =========================================================================
  // 7. NAMED ATTACHMENT POINTS (WEAPONS, CAMERAS, GROUND CONTACTS, EXHAUST)
  // =========================================================================
  const makeAnchor = (name: string, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.set(x, y, z)
    parent.add(anchor)
    return anchor
  }

  const attachments: AircraftAttachmentPoints = {
    gunMuzzles: {
      left: makeAnchor('muzzle_left', -0.132, 0.510, -1.43, guns),
      right: makeAnchor('muzzle_right', 0.132, 0.510, -1.43, guns),
    },
    cameras: {
      chase: makeAnchor('camera_chase', 0, 1.55, 7.2),
      cockpit: makeAnchor('camera_cockpit', 0, 0.66, 0.34),
      frontQuarter: makeAnchor('camera_front_quarter', 4.6, 1.85, -5.6),
    },
    groundContacts: {
      leftWheel: makeAnchor('contact_wheel_left', -halfTrack, axleY - 0.355, axleZ, landingGear),
      rightWheel: makeAnchor('contact_wheel_right', halfTrack, axleY - 0.355, axleZ, landingGear),
      tailSkid: makeAnchor('contact_tail_skid', 0, -0.60, 3.18, tailSkid),
    },
    engineExhaust: makeAnchor('engine_exhaust', 0, -0.45, -1.62, fuselage),
    // D04 anchors sit on the D03 cowl side / fuel tank side surfaces, clear of the sightline.
    engineCowl: {
      left: makeAnchor('engine_cowl_left', -0.45, -0.04, -1.55, fuselage),
      right: makeAnchor('engine_cowl_right', 0.45, -0.04, -1.55, fuselage),
    },
    fuelTank: {
      left: makeAnchor('fuel_tank_left', -0.405, 0.08, -0.35, fuselage),
      right: makeAnchor('fuel_tank_right', 0.405, 0.08, -0.35, fuselage),
      vent: makeAnchor('fuel_tank_vent', 0, 0.43, 0.80, fuselage),
    },
  }

  const components: AircraftComponents = {
    fuselage,
    engineCowling,
    rotaryEngine,
    propeller,
    propellerBlades,
    propellerBlurDisc,
    wings,
    upperWing,
    middleWing,
    lowerWingLeft,
    lowerWingRight,
    aileronUpperLeft,
    aileronUpperRight,
    aileronLowerLeft,
    aileronLowerRight,
    strutsAndWires,
    tail,
    horizontalStabilizer,
    elevatorLeft,
    elevatorRight,
    verticalFin,
    rudder,
    landingGear,
    axleWing,
    wheelLeft,
    wheelRight,
    tailSkid,
    guns,
    cockpit,
    pilot,
    scarf,
    breakaway: {
      leftWingBay,
      rightWingBay,
      tailSection,
      undercarriage,
      propellerAssembly,
    },
  }

  // =========================================================================
  // 8. ANIMATION STATE, ZERO-ALLOCATION UPDATE, STATS & IDEMPOTENT DISPOSAL
  // =========================================================================
  const animationState: AircraftAnimationState = {
    propellerRadPerSec: 0,
    aileron: 0,
    elevator: 0,
    rudder: 0,
    airspeedMps: 0,
  }

  let scarfPhase = 0
  let disposed = false

  function applyControlSurfaces(): void {
    const { aileronMaxRad, elevatorMaxRad, rudderMaxRad } = FOKKER_DRI_SPEC.controlLimits
    // Right roll (+1): right aileron trailing edge up (-X), left down (+X)
    aileronUpperRight.rotation.x = -animationState.aileron * aileronMaxRad
    aileronUpperLeft.rotation.x = animationState.aileron * aileronMaxRad
    // Nose-up pitch (+1): elevator trailing edge up (-X)
    const elevAngle = -animationState.elevator * elevatorMaxRad
    elevatorLeft.rotation.x = elevAngle
    elevatorRight.rotation.x = elevAngle
    // Right yaw (+1): rudder trailing edge swings right (+Y)
    rudder.rotation.y = animationState.rudder * rudderMaxRad

    // Blend stationary blades -> translucent blur disc smoothly at high RPM
    const speedAbs = Math.abs(animationState.propellerRadPerSec)
    const blurBlend = THREE.MathUtils.clamp((speedAbs - 14) / 52, 0, 1)
    propellerBlurDisc.visible = blurBlend > 0.02
    propellerBlurMat.opacity = blurBlend * 0.88
    propellerBlades.visible = blurBlend < 0.92
  }

  function setAnimationState(partial: Partial<AircraftAnimationState>): void {
    if (partial.propellerRadPerSec !== undefined) {
      animationState.propellerRadPerSec = THREE.MathUtils.clamp(partial.propellerRadPerSec, -260, 260)
    }
    if (partial.aileron !== undefined) {
      animationState.aileron = THREE.MathUtils.clamp(partial.aileron, -1, 1)
    }
    if (partial.elevator !== undefined) {
      animationState.elevator = THREE.MathUtils.clamp(partial.elevator, -1, 1)
    }
    if (partial.rudder !== undefined) {
      animationState.rudder = THREE.MathUtils.clamp(partial.rudder, -1, 1)
    }
    if (partial.airspeedMps !== undefined) {
      animationState.airspeedMps = THREE.MathUtils.clamp(partial.airspeedMps, 0, 120)
    }
    applyControlSurfaces()
  }

  function update(deltaSeconds: number): void {
    if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return
    const dt = Math.min(deltaSeconds, 0.25)

    if (animationState.propellerRadPerSec !== 0) {
      const dTheta = animationState.propellerRadPerSec * dt
      propellerBlades.rotation.z = (propellerBlades.rotation.z + dTheta) % (Math.PI * 2)
      rotaryEngine.rotation.z = (rotaryEngine.rotation.z + dTheta) % (Math.PI * 2)
      if (propellerBlurDisc.visible) {
        propellerBlurDisc.rotation.z = (propellerBlurDisc.rotation.z + dTheta * 0.35) % (Math.PI * 2)
      }
    }

    if (scarf.visible) {
      const flowSpeed = Math.max(2.5, animationState.airspeedMps + Math.abs(animationState.propellerRadPerSec) * 0.14)
      scarfPhase += dt * (4.2 + flowSpeed * 0.28)
      const amp = THREE.MathUtils.clamp(0.012 + flowSpeed * 0.0014, 0.012, 0.075)
      const lift = THREE.MathUtils.clamp(flowSpeed * 0.0022, 0.0, 0.085)

      const count = scarfPosAttr.count
      for (let i = 0; i < count; i++) {
        const i3 = i * 3
        const bx = scarfBasePos[i3]!
        const by = scarfBasePos[i3 + 1]!
        const bz = scarfBasePos[i3 + 2]!
        const frac = THREE.MathUtils.clamp(bz / 0.70, 0, 1)
        const waveX = Math.sin(scarfPhase - frac * 6.0) * amp * frac
        const waveY = Math.cos(scarfPhase * 1.3 - frac * 5.1) * amp * 0.55 * frac + lift * frac
        scarfPosAttr.setXYZ(i, bx + waveX, by + waveY, bz)
      }
      scarfPosAttr.needsUpdate = true
    }
  }

  function setWireframe(enabled: boolean): void {
    for (const mat of ownedMaterials) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.wireframe = enabled
      }
    }
  }

  function getStats(): AircraftStats {
    let triangles = 0
    let vertices = 0
    let meshCount = 0
    let estimatedDrawCalls = 0
    const uniqueGeos = new Set<THREE.BufferGeometry>()
    const uniqueMats = new Set<THREE.Material>()

    root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        meshCount += 1
        if (obj.visible) estimatedDrawCalls += 1
        const g = obj.geometry as THREE.BufferGeometry
        uniqueGeos.add(g)
        triangles += countGeometryTriangles(g)
        const pos = g.getAttribute('position')
        if (pos) vertices += pos.count
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) uniqueMats.add(m)
        } else {
          uniqueMats.add(obj.material)
        }
      }
    })

    let estimatedGeometryBytes = 0
    for (const g of uniqueGeos) estimatedGeometryBytes += estimateGeometryBytes(g)
    const estimatedTextureBytes = textures.estimatedBytes

    return {
      detailLevel,
      triangles,
      vertices,
      meshCount,
      estimatedDrawCalls,
      uniqueGeometries: uniqueGeos.size,
      uniqueMaterials: uniqueMats.size,
      uniqueTextures: textures.allTextures.length,
      estimatedGeometryBytes,
      estimatedTextureBytes,
      estimatedTotalBytes: estimatedGeometryBytes + estimatedTextureBytes,
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    for (const g of ownedGeometries) g.dispose()
    for (const m of ownedMaterials) m.dispose()
    textures.dispose()
  }

  applyControlSurfaces()

  return {
    spec: FOKKER_DRI_SPEC,
    detailLevel,
    markings,
    root,
    quaternion: root.quaternion,
    components,
    attachments,
    animationState,
    setAnimationState,
    update,
    setWireframe,
    getStats,
    dispose,
  }
}

export const fokkerDrIFactory: AircraftFactory = {
  spec: FOKKER_DRI_SPEC,
  create: createFokkerDrI,
}
