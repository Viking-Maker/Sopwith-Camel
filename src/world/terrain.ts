import type {
  AirfieldSpec,
  CountrysideWorldSpec,
  TerrainSurfaceType,
  WorldBounds2D,
  WorldLandmark,
  WorldRoutePolyline,
  WorldSectorPreset,
  WorldTrenchLine,
} from './types.ts'

/** Primary friendly RFC forward airfield & surrounding Picardy/Flanders countryside basin. */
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

const BASELINE_LANDMARKS: readonly WorldLandmark[] = [
  { id: 'airfield', name: 'Vert Galant RFC Airfield', kind: 'airfield', faction: 'allied', position: [0, 0, 0] },
  { id: 'river-bridge', name: 'Somme Stone Bridge', kind: 'bridge', faction: 'neutral', position: [707, -1.5, -520] },
  { id: 'north-village', name: 'Saint-Leger Hamlet', kind: 'village', faction: 'neutral', position: [380, 7, -690] },
  { id: 'south-village', name: 'Beauval Church Village', kind: 'village', faction: 'allied', position: [-540, 11, 560] },
  { id: 'east-farm', name: 'La Ferme Rouge', kind: 'village', faction: 'neutral', position: [960, 14, 180] },
  { id: 'west-woods', name: 'Bois de la Cote', kind: 'forest', faction: 'neutral', position: [-780, 18, -420] },
]

const EXPANDED_OPERATIONAL_LANDMARKS: readonly WorldLandmark[] = [
  ...BASELINE_LANDMARKS,
  { id: 'forward-depot', name: 'Vert Galant Depot', kind: 'depot', faction: 'allied', position: [-420, 9, -520] },
  { id: 'front-trenches', name: 'Somme Front Line', kind: 'trench', faction: 'allied', position: [-460, 14, -1040] },
  { id: 'field-battery', name: 'Allied Field Battery', kind: 'artillery', faction: 'allied', position: [-1080, 18, -820] },
]

const EXPANDED_8KM_OUTER_LANDMARKS: readonly WorldLandmark[] = [
  { id: 'german-forward-strip', name: 'Bapaume Forward Strip', kind: 'airfield', faction: 'central', position: [520, 14, -2550] },
  { id: 'albert-railhead', name: 'Albert Railhead', kind: 'village', faction: 'allied', position: [-2150, 16, 1650] },
  { id: 'pozieres-crossroads', name: 'Pozières Crossroads', kind: 'village', faction: 'central', position: [1750, 20, -1950] },
  { id: 'thiepval-ridge', name: 'Thiepval Ridge Trenches', kind: 'trench', faction: 'central', position: [-1650, 24, -2050] },
  { id: 'north-bridge', name: 'Bray Stone Crossing', kind: 'bridge', faction: 'neutral', position: [835, -1.5, -1820] },
  { id: 'corbie-woods', name: "Bois d'Albert", kind: 'forest', faction: 'allied', position: [-2200, 18, -650] },
  { id: 'east-depot', name: 'Péronne Supply Yard', kind: 'depot', faction: 'central', position: [2250, 18, 1100] },
  { id: 'doullens-mill', name: 'Doullens Mill', kind: 'village', faction: 'allied', position: [160, 14, 2250] },
]

const EXPERIMENT_20KM_OUTER_LANDMARKS: readonly WorldLandmark[] = [
  ...EXPANDED_8KM_OUTER_LANDMARKS,
  { id: 'arras-road-village', name: 'Arras Road Village', kind: 'village', faction: 'allied', position: [-4800, 26, -3400] },
  { id: 'cambrai-strip', name: 'Cambrai Jasta Field', kind: 'airfield', faction: 'central', position: [4200, 22, -6200] },
  { id: 'amiens-crossing', name: 'Amiens Canal Crossing', kind: 'village', faction: 'allied', position: [-5400, 20, 4800] },
  { id: 'bapaume-woods', name: 'Bois de Bapaume', kind: 'forest', faction: 'central', position: [5600, 28, -2800] },
  { id: 'st-quentin-depot', name: 'St-Quentin Rail Depot', kind: 'depot', faction: 'central', position: [6200, 24, 3900] },
]

const BASELINE_ROUTES: readonly WorldRoutePolyline[] = [
  {
    id: 'south-west-road',
    name: 'Beauval Country Road',
    kind: 'road',
    points: [[-128, 120], [-240, 260], [-540, 560], [-1200, 1050]],
  },
  {
    id: 'north-east-road',
    name: 'Somme Bridge Road',
    kind: 'road',
    points: [[-125, -135], [-100, -420], [380, -690], [575, -480], [840, -560], [960, 180], [1480, 720]],
  },
]

const EXPANDED_8KM_ROUTES: readonly WorldRoutePolyline[] = [
  {
    id: 'south-west-road',
    name: 'Albert–Beauval Supply Road',
    kind: 'supply-road',
    points: [[-128, 120], [-240, 260], [-540, 560], [-1200, 1050], [-2150, 1650], [-3400, 2450]],
  },
  {
    id: 'north-east-road',
    name: 'Somme Bridge Road',
    kind: 'road',
    points: [
      [-125, -135],
      [-100, -420],
      [380, -690],
      [575, -480],
      [840, -560],
      [960, 180],
      [1480, 720],
      [2250, 1100],
      [3400, 1520],
    ],
  },
  {
    id: 'depot-supply-spur',
    name: 'Forward Depot Supply Spur',
    kind: 'supply-road',
    points: [[-125, -135], [-260, -340], [-420, -520], [-760, -690], [-1080, -820], [-1450, -920]],
  },
  {
    id: 'somme-supply-rail',
    name: 'Picardy Supply Railway',
    kind: 'railway',
    points: [
      [-3500, 2150],
      [-2150, 1650],
      [-1150, 1020],
      [-720, 680],
      [-510, 260],
      [-460, -140],
      [-420, -520],
    ],
  },
  {
    id: 'rear-supply-rail',
    name: 'Rear Logistics Railway',
    kind: 'railway',
    points: [
      [-720, 680],
      [-180, 790],
      [420, 860],
      [1240, 960],
      [2250, 1100],
      [3500, 1280],
    ],
  },
  {
    id: 'northern-enemy-supply-road',
    name: 'Bapaume–Pozières Supply Road',
    kind: 'supply-road',
    points: [
      [-2400, -2100],
      [-1650, -2050],
      [-320, -2250],
      [520, -2550],
      [835, -1820],
      [1750, -1950],
      [3200, -1650],
    ],
  },
]

const EXPANDED_8KM_TRENCHES: readonly WorldTrenchLine[] = [
  {
    id: 'allied-front-west',
    name: 'Allied Front Line (West)',
    faction: 'allied',
    points: [
      [-3400, -1160],
      [-2450, -1080],
      [-1480, -1020],
      [-1120, -1045],
      [-780, -1015],
      [-460, -1040],
      [-140, -1020],
      [220, -1055],
      [510, -1025],
    ],
  },
  {
    id: 'allied-front-east',
    name: 'Allied Front Line (East)',
    faction: 'allied',
    points: [
      [840, -1020],
      [1180, -1055],
      [1520, -1035],
      [2280, -1095],
      [3400, -1140],
    ],
  },
  {
    id: 'central-front-west',
    name: 'Central Powers Front Line (West)',
    faction: 'central',
    points: [
      [-3400, -1340],
      [-2450, -1255],
      [-1480, -1195],
      [-1100, -1225],
      [-760, -1190],
      [-440, -1215],
      [-110, -1195],
      [240, -1230],
      [535, -1205],
    ],
  },
  {
    id: 'central-front-east',
    name: 'Central Powers Front Line (East)',
    faction: 'central',
    points: [
      [870, -1205],
      [1210, -1235],
      [1560, -1215],
      [2320, -1275],
      [3400, -1320],
    ],
  },
  {
    id: 'central-reserve-line',
    name: 'Thiepval Reserve Trench',
    faction: 'central',
    points: [
      [-3100, -2120],
      [-2100, -2060],
      [-1650, -2050],
      [-920, -1980],
      [-180, -2020],
      [480, -1960],
    ],
  },
]

export const WORLD_SECTOR_PRESETS: readonly WorldSectorPreset[] = ['4km', '8km', '20km']

export const WESTERN_FRONT_SECTOR_SPECS: Record<WorldSectorPreset, CountrysideWorldSpec> = {
  '4km': {
    id: 'western-front-countryside-v1',
    name: 'Picardy & Flanders Airfield Sector (4 km Baseline)',
    sectorPreset: '4km',
    seed: 191707,
    sizeMeters: 4000,
    riverWaterLevel: -4.2,
    airfield: WESTERN_FRONT_AIRFIELD,
    landmarks: BASELINE_LANDMARKS,
    extendedLandmarks: [],
    routes: BASELINE_ROUTES,
    trenches: [],
  },
  '8km': {
    id: 'western-front-countryside-v2-8km',
    name: 'Picardy & Somme Front Sector',
    sectorPreset: '8km',
    seed: 191707,
    sizeMeters: 8000,
    riverWaterLevel: -4.2,
    airfield: WESTERN_FRONT_AIRFIELD,
    landmarks: EXPANDED_OPERATIONAL_LANDMARKS,
    extendedLandmarks: EXPANDED_8KM_OUTER_LANDMARKS,
    routes: EXPANDED_8KM_ROUTES,
    trenches: EXPANDED_8KM_TRENCHES,
  },
  '20km': {
    id: 'western-front-countryside-exp-20km',
    name: 'Picardy Theater Experiment (20 km)',
    sectorPreset: '20km',
    seed: 191707,
    sizeMeters: 20000,
    riverWaterLevel: -4.2,
    airfield: WESTERN_FRONT_AIRFIELD,
    landmarks: EXPANDED_OPERATIONAL_LANDMARKS,
    extendedLandmarks: EXPERIMENT_20KM_OUTER_LANDMARKS,
    routes: EXPANDED_8KM_ROUTES,
    trenches: EXPANDED_8KM_TRENCHES,
  },
}

/** Default playable expanded Western Front sector (8 km x 8 km production recommendation). */
export const WESTERN_FRONT_WORLD_SPEC: CountrysideWorldSpec = WESTERN_FRONT_SECTOR_SPECS['8km']

/** Retrieve a deterministic Western Front world specification by sector size preset. */
export function getWesternFrontWorldSpec(preset: WorldSectorPreset = '8km'): CountrysideWorldSpec {
  return WESTERN_FRONT_SECTOR_SPECS[preset]
}

/** Return both operational-zone and outer-sector landmarks for a world spec. */
export function getAllWorldLandmarks(spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC): readonly WorldLandmark[] {
  return spec.extendedLandmarks.length > 0 ? [...spec.landmarks, ...spec.extendedLandmarks] : spec.landmarks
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

function distanceToPolyline(x: number, z: number, points: ReadonlyArray<readonly [number, number]>): number {
  let bestSq = Infinity
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!
    const [bx, bz] = points[i + 1]!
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
 * Signed distance from the main country and supply roads linking the airfield, villages, depot, and bridges.
 * Returns minimum perpendicular distance in meters.
 */
export function distanceToCountryRoad(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): number {
  let best = Infinity
  for (const route of spec.routes) {
    if (route.kind === 'railway') continue
    const d = distanceToPolyline(x, z, route.points)
    if (d < best) best = d
  }
  return best
}

/** Minimum perpendicular distance in meters to the Picardy supply railway network. */
export function distanceToSupplyRailway(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): number {
  let best = Infinity
  for (const route of spec.routes) {
    if (route.kind !== 'railway') continue
    const d = distanceToPolyline(x, z, route.points)
    if (d < best) best = d
  }
  return best
}

/** Minimum perpendicular distance in meters to any front-line or reserve trench belt. */
export function distanceToTrenchBelt(
  x: number,
  z: number,
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): number {
  let best = Infinity
  for (const trench of spec.trenches) {
    const d = distanceToPolyline(x, z, trench.points)
    if (d < best) best = d
  }
  return best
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

  // Framing ridges: preserve exact 4 km baseline rim when sizeMeters <= 4000,
  // and scale smoothly to the outer horizon on expanded 8 km / 20 km sectors.
  const radial = Math.hypot(x, z)
  const halfSize = spec.sizeMeters * 0.5
  const rimLift =
    spec.sizeMeters <= 4000
      ? smoothstep(1150, 1950, radial) * 42.0
      : smoothstep(1150, 2250, radial) * 16.0 +
        smoothstep(halfSize * 0.58, halfSize * 0.96, radial) * 46.0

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

  // Gently grade secondary outer forward strips (e.g. Bapaume Forward Strip) so structures sit level
  for (const lm of spec.extendedLandmarks) {
    if (lm.kind !== 'airfield') continue
    const stripDist = Math.hypot(x - lm.position[0], z - lm.position[2])
    if (stripDist < 340) {
      const stripBlend = 1 - smoothstep(170, 340, stripDist)
      elevation = elevation * (1 - stripBlend) + lm.position[1] * stripBlend
    }
  }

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

  if (distanceToCountryRoad(x, z, spec) < 9.5) return 'road'
  if (distanceToSupplyRailway(x, z, spec) < 7.5) return 'railway'
  if (distanceToTrenchBelt(x, z, spec) < 18) return 'trench'

  const allLandmarks = getAllWorldLandmarks(spec)
  for (const lm of allLandmarks) {
    if (lm.kind === 'village' && Math.hypot(x - lm.position[0], z - lm.position[2]) < 145) {
      return 'village'
    }
    if (lm.kind === 'depot' && Math.hypot(x - lm.position[0], z - lm.position[2]) < 110) {
      return 'depot'
    }
    if (lm.kind === 'forest' && Math.hypot(x - lm.position[0], z - lm.position[2]) < 240) {
      return 'forest'
    }
  }

  return 'farmland'
}
