import type {
  AirfieldSpec,
  CountrysideWorldSpec,
  TerrainSurfaceType,
  WorldBounds2D,
} from './types.ts'

/** Primary friendly RFC forward airfield & surrounding 4 km x 4 km Picardy/Flanders countryside basin. */
export const WESTERN_FRONT_AIRFIELD: AirfieldSpec = {
  id: 'vert-galant-rfc',
  name: 'Vert Galant Forward Field',
  faction: 'allied',
  center: [0, 0, 0],
  elevation: 0,
  runwayHeadingRad: 0, // -Z north primary takeoff direction
  runwayLength: 600,
  runwayWidth: 90,
  runwayBounds: {
    minX: -45,
    maxX: 45,
    minZ: -340,
    maxZ: 260,
  },
  serviceZoneBounds: {
    minX: -125,
    maxX: -45,
    minZ: -120,
    maxZ: 120,
  },
  takeoffSpawn: [0, 0, 210],
  windsockPosition: [-58, 0, -96],
  hangars: [
    { x: -96, z: -64, rotationY: Math.PI * 0.5 },
    { x: -96, z: 0, rotationY: Math.PI * 0.5 },
    { x: -96, z: 64, rotationY: Math.PI * 0.5 },
  ],
}

export const WESTERN_FRONT_WORLD_SPEC: CountrysideWorldSpec = {
  id: 'western-front-countryside-v1',
  name: 'Picardy & Flanders Airfield Sector',
  seed: 191707,
  sizeMeters: 4000,
  riverWaterLevel: -4.2,
  airfield: WESTERN_FRONT_AIRFIELD,
  landmarks: [
    { id: 'airfield', name: 'Vert Galant RFC Airfield', kind: 'airfield', position: [0, 0, 0] },
    { id: 'river-bridge', name: 'Somme Stone Bridge', kind: 'bridge', position: [707, -1.5, -520] },
    { id: 'north-village', name: 'Saint-Leger Hamlet', kind: 'village', position: [380, 7, -690] },
    { id: 'south-village', name: 'Beauval Church Village', kind: 'village', position: [-540, 11, 560] },
    { id: 'east-farm', name: 'La Ferme Rouge', kind: 'village', position: [960, 14, 180] },
    { id: 'west-woods', name: 'Bois de la Cote', kind: 'forest', position: [-780, 18, -420] },
  ],
}

/** Deterministic PRNG (Mulberry32) for reproducible tree, building, and cloud placement. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Centerline X coordinate of the meandering Somme-inspired river as a function of Z.
 * Passes cleanly through x ≈ 707 at z = -520 (where the stone arch bridge crosses).
 */
export function sampleRiverCenterX(z: number): number {
  return 680 + Math.sin(z * 0.00145 + 0.45) * 210 + Math.cos(z * 0.00062) * 95
}

/** Half-width of the river channel (meters) at longitudinal coordinate z. */
export function sampleRiverHalfWidth(z: number): number {
  return 44 + Math.sin(z * 0.0023 + 1.1) * 10
}

/**
 * Signed distance from the main country road linking the airfield west/north to the village and stone bridge.
 * Returns minimum perpendicular distance in meters.
 */
export function distanceToCountryRoad(x: number, z: number): number {
  // Road 1: Airfield apron exit (-128, 120) -> west-south to Beauval village (-540, 560)
  // Road 2: Airfield north-west (-125, -135) -> Saint-Leger (380, -690) -> Stone Bridge (707, -520) -> East Farm (960, 180)
  const segments: ReadonlyArray<readonly [number, number, number, number]> = [
    [-128, 120, -240, 260],
    [-240, 260, -540, 560],
    [-540, 560, -1200, 1050],
    [-125, -135, -100, -420],
    [-100, -420, 380, -690],
    [380, -690, 575, -480],
    [575, -480, 840, -560],
    [840, -560, 960, 180],
    [960, 180, 1480, 720],
  ]

  let bestSq = Infinity
  for (const [ax, az, bx, bz] of segments) {
    const dx = bx - ax
    const dz = bz - az
    const lenSq = dx * dx + dz * dz
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lenSq)) : 0
    const px = ax + t * dx
    const pz = az + t * dz
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz)
    if (dSq < bestSq) bestSq = dSq
  }
  return Math.sqrt(bestSq)
}

/** True when (x, z) lies inside the given 2D horizontal bounds. */
export function isPointInBounds2D(x: number, z: number, bounds: WorldBounds2D): boolean {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ
}

/** True when (x, z) lies on the graded grass takeoff/landing runway. */
export function isPointOnRunway(x: number, z: number, airfield: AirfieldSpec = WESTERN_FRONT_AIRFIELD): boolean {
  return isPointInBounds2D(x, z, airfield.runwayBounds)
}

/** True when (x, z) lies inside the friendly hangar service apron. */
export function isPointInServiceZone(x: number, z: number, airfield: AirfieldSpec = WESTERN_FRONT_AIRFIELD): boolean {
  return isPointInBounds2D(x, z, airfield.serviceZoneBounds)
}

/**
 * Compute smooth, continuous distance outside the graded airfield plateau rectangle.
 * Returns 0 everywhere inside the runway + hangar service apron + safety margins.
 */
function airfieldPlateauDistance(x: number, z: number, airfield: AirfieldSpec): number {
  const minX = Math.min(airfield.runwayBounds.minX, airfield.serviceZoneBounds.minX) - 35
  const maxX = Math.max(airfield.runwayBounds.maxX, airfield.serviceZoneBounds.maxX) + 45
  const minZ = airfield.runwayBounds.minZ - 55
  const maxZ = airfield.runwayBounds.maxZ + 55

  const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0
  const dz = z < minZ ? minZ - z : z > maxZ ? z - maxZ : 0
  return Math.hypot(dx, dz)
}

/**
 * Deterministic procedural terrain elevation at world (x, z) in meters.
 *
 * Pure mathematical function with zero browser or Three.js scene dependencies so flight physics,
 * collision, takeoff/landing, AI, and rendering share identical ground heights.
 */
export function sampleTerrainHeight(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): number {
  const airfieldDist = airfieldPlateauDistance(x, z, spec.airfield)
  // Exact flat elevation across the entire runway, service apron, and safety threshold margins
  if (airfieldDist <= 0) {
    return spec.airfield.elevation
  }

  // Smooth fade-in from flat airfield into rolling Western Front hills
  const hillMask = smoothstep(0, 260, airfieldDist)

  // Multi-harmonic rolling Picardy/Flanders hills (smooth, approachable gradients for low-level flying)
  const h1 = Math.sin(x * 0.0016 + 0.4) * Math.cos(z * 0.0014 - 0.3) * 18.0
  const h2 = Math.sin((x * 0.0029 + z * 0.0021) + 1.2) * 9.5
  const h3 = Math.cos((x * 0.0048 - z * 0.0039) + 0.7) * 4.2
  const h4 = Math.sin(x * 0.0082 + z * 0.0067) * 1.6

  // Gentle perimeter framing ridges beyond 1,250 m so horizon looks rich and enclosed from altitude
  const radial = Math.hypot(x, z)
  const rimLift = smoothstep(1150, 1950, radial) * 42.0

  // Base countryside elevation biased slightly above river valley
  let elevation = spec.airfield.elevation + (8.5 + h1 + h2 + h3 + h4 + rimLift) * hillMask

  // Carve the meandering river valley smoothly below water level (-4.2 m)
  const riverX = sampleRiverCenterX(z)
  const riverDist = Math.abs(x - riverX)
  const halfW = sampleRiverHalfWidth(z)
  const valleyBlend = 1 - smoothstep(halfW * 0.65, halfW * 3.4, riverDist)
  const riverbedBlend = 1 - smoothstep(halfW * 0.55, halfW * 1.25, riverDist)
  const riverTargetY = spec.riverWaterLevel - 2.6 * riverbedBlend + 1.8 * (1 - riverbedBlend)
  elevation = elevation * (1 - valleyBlend) + riverTargetY * valleyBlend

  // Ensure the airfield blend dominates near the plateau edge
  elevation = spec.airfield.elevation + (elevation - spec.airfield.elevation) * hillMask
  return elevation
}

/** Deterministic terrain surface normal at world (x, z) via finite difference. */
export function sampleTerrainNormal(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): [number, number, number] {
  const eps = 2.0
  const hL = sampleTerrainHeight(x - eps, z, spec)
  const hR = sampleTerrainHeight(x + eps, z, spec)
  const hD = sampleTerrainHeight(x, z - eps, spec)
  const hU = sampleTerrainHeight(x, z + eps, spec)
  const nx = hL - hR
  const ny = 2 * eps
  const nz = hD - hU
  const len = Math.hypot(nx, ny, nz) || 1
  return [nx / len, ny / len, nz / len]
}

/** Classify surface type at world (x, z) for gameplay rules, wheel dust, and texture painting. */
export function sampleSurfaceType(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): TerrainSurfaceType {
  if (isPointOnRunway(x, z, spec.airfield)) return 'runway'
  if (isPointInServiceZone(x, z, spec.airfield)) return 'apron'

  const riverDist = Math.abs(x - sampleRiverCenterX(z))
  if (riverDist < sampleRiverHalfWidth(z) * 0.92) return 'river'

  if (distanceToCountryRoad(x, z) < 9.5) return 'road'

  for (const lm of spec.landmarks) {
    if (lm.kind === 'village' && Math.hypot(x - lm.position[0], z - lm.position[2]) < 145) {
      return 'village'
    }
    if (lm.kind === 'forest' && Math.hypot(x - lm.position[0], z - lm.position[2]) < 240) {
      return 'forest'
    }
  }

  return 'farmland'
}
