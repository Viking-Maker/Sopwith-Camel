import * as THREE from 'three'
import { buildAirfieldGroup, mergeStaticGeometries } from './airfield.ts'
import {
  createSeededRandom,
  distanceToCountryRoad,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  sampleSurfaceType,
  sampleTerrainHeight,
  WESTERN_FRONT_WORLD_SPEC,
} from './terrain.ts'
import { createWorldTextureSet } from './textures.ts'
import type {
  CountrysideWorldInstance,
  CountrysideWorldSpec,
  WorldBuildOptions,
  WorldEnvironmentState,
  WorldQualityPreset,
  WorldStats,
  WorldTimeOfDay,
} from './types.ts'

export interface AtmospherePalette {
  readonly skyColor: string
  readonly fogColor: string
  readonly fogNear: number
  readonly fogFar: number
  readonly sunPosition: readonly [number, number, number]
  readonly sunColor: string
  readonly sunIntensity: number
  readonly hemiSkyColor: string
  readonly hemiGroundColor: string
  readonly hemiIntensity: number
  readonly cloudColor: string
}

/** Curated vintage WWI aviation painting atmosphere presets for morning, midday, and golden-hour dusk. */
export function getAtmospherePalette(timeOfDay: WorldTimeOfDay): AtmospherePalette {
  if (timeOfDay === 'midday') {
    return {
      skyColor: '#9bc0de',
      fogColor: '#c4d8e2',
      fogNear: 680,
      fogFar: 2350,
      sunPosition: [420, 780, -320],
      sunColor: '#fff9ec',
      sunIntensity: 2.35,
      hemiSkyColor: '#d4e9ff',
      hemiGroundColor: '#69724a',
      hemiIntensity: 1.05,
      cloudColor: '#f7f5ee',
    }
  }
  if (timeOfDay === 'dusk') {
    return {
      skyColor: '#b9886e',
      fogColor: '#cc9d7c',
      fogNear: 520,
      fogFar: 2150,
      sunPosition: [-760, 220, -480],
      sunColor: '#ffc182',
      sunIntensity: 2.15,
      hemiSkyColor: '#e2b59d',
      hemiGroundColor: '#524938',
      hemiIntensity: 0.92,
      cloudColor: '#f5d2b0',
    }
  }
  // Golden Western Front morning (default)
  return {
    skyColor: '#b7c8ce',
    fogColor: '#d3d3c2',
    fogNear: 600,
    fogFar: 2280,
    sunPosition: [680, 420, -520],
    sunColor: '#ffebc2',
    sunIntensity: 2.25,
    hemiSkyColor: '#dbe9f7',
    hemiGroundColor: '#6e6d4a',
    hemiIntensity: 1.0,
    cloudColor: '#f6efe0',
  }
}

interface QualityBudgets {
  readonly terrainSegments: number
  readonly treeCount: number
  readonly villageHousesPerHamlet: number
  readonly scatterFarms: number
  readonly cloudClusters: number
  readonly puffsPerCloud: number
}

const QUALITY_BUDGETS: Record<WorldQualityPreset, QualityBudgets> = {
  high: {
    terrainSegments: 128,
    treeCount: 860,
    villageHousesPerHamlet: 14,
    scatterFarms: 16,
    cloudClusters: 30,
    puffsPerCloud: 5,
  },
  medium: {
    terrainSegments: 96,
    treeCount: 480,
    villageHousesPerHamlet: 10,
    scatterFarms: 10,
    cloudClusters: 20,
    puffsPerCloud: 4,
  },
  low: {
    terrainSegments: 64,
    treeCount: 220,
    villageHousesPerHamlet: 6,
    scatterFarms: 6,
    cloudClusters: 12,
    puffsPerCloud: 3,
  },
}

/** Build the heightfield terrain geometry matching sampleTerrainHeight(x, z) verbatim. */
function buildTerrainGeometry(spec: CountrysideWorldSpec, segments: number): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(spec.sizeMeters, spec.sizeMeters, segments, segments)
  geom.rotateX(-Math.PI * 0.5)
  const pos = geom.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    pos.setY(i, sampleTerrainHeight(x, z, spec))
  }
  pos.needsUpdate = true
  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return geom
}

/** Build a continuous water ribbon tracing the meandering Somme river channel. */
function buildRiverRibbonGeometry(spec: CountrysideWorldSpec, lengthSteps: number): THREE.BufferGeometry {
  const half = spec.sizeMeters * 0.5
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let i = 0; i <= lengthSteps; i++) {
    const f = i / lengthSteps
    const z = -half + f * spec.sizeMeters
    const cx = sampleRiverCenterX(z)
    const hw = sampleRiverHalfWidth(z) * 1.12
    positions.push(cx - hw, spec.riverWaterLevel, z)
    positions.push(cx + hw, spec.riverWaterLevel, z)
    uvs.push(0, f * 24)
    uvs.push(1, f * 24)
  }

  for (let i = 0; i < lengthSteps; i++) {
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

/** Build the iconic French stone arch bridge crossing the meandering river along the main country road. */
function buildStoneBridgeGeometry(spec: CountrysideWorldSpec): {
  stone: THREE.BufferGeometry
  roadDeck: THREE.BufferGeometry
} {
  // Bridge crosses river perpendicularly at z = -520 along road segment (575, -480) -> (840, -560)
  const bz = -520
  const bx = sampleRiverCenterX(bz)
  const bridgeLen = 128
  const bridgeW = 12.5
  const deckY = spec.riverWaterLevel + 6.4
  const roadHeading = Math.atan2(840 - 575, -560 - -480) // perpendicular bank-to-bank crossing

  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(bx, 0, bz),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roadHeading),
    new THREE.Vector3(1, 1, 1),
  )

  const stoneParts: THREE.BufferGeometry[] = []
  const addStone = (g: THREE.BufferGeometry) => {
    g.applyMatrix4(mat)
    stoneParts.push(g)
  }

  // Five stout stone bridge piers rising from riverbed
  for (const pz of [-46, -23, 0, 23, 46]) {
    const pier = new THREE.BoxGeometry(bridgeW + 1.4, 11.5, 4.6)
    pier.translate(0, spec.riverWaterLevel + 1.1, pz)
    addStone(pier)
  }

  // Bridge stone span underside & parapets
  const spanBody = new THREE.BoxGeometry(bridgeW, 1.9, bridgeLen)
  spanBody.translate(0, deckY - 0.95, 0)
  addStone(spanBody)

  for (const px of [-bridgeW * 0.5 + 0.5, bridgeW * 0.5 - 0.5]) {
    const parapet = new THREE.BoxGeometry(1.0, 1.45, bridgeLen)
    parapet.translate(px, deckY + 0.7, 0)
    addStone(parapet)
  }

  // Approach stone ramps gently dipping into riverbanks
  for (const endSign of [-1, 1]) {
    const ramp = new THREE.BoxGeometry(bridgeW - 0.4, 1.6, 28)
    ramp.rotateX(endSign * 0.14)
    ramp.translate(0, deckY - 2.3, endSign * (bridgeLen * 0.5 + 12))
    addStone(ramp)
  }

  const roadDeck = new THREE.BoxGeometry(bridgeW - 2.1, 0.24, bridgeLen + 4)
  roadDeck.translate(0, deckY + 0.1, 0)
  roadDeck.applyMatrix4(mat)

  return {
    stone: mergeStaticGeometries(stoneParts),
    roadDeck,
  }
}

/** Build Beauval's landmark stone village church with tall nave & slate spire for VFR orientation. */
function buildVillageChurchGeometry(spec: CountrysideWorldSpec): {
  stone: THREE.BufferGeometry
  roof: THREE.BufferGeometry
} {
  const cx = -540
  const cz = 560
  const baseY = sampleTerrainHeight(cx, cz, spec) - 0.8

  const stoneParts: THREE.BufferGeometry[] = []
  const roofParts: THREE.BufferGeometry[] = []

  // Stone nave
  const nave = new THREE.BoxGeometry(11.5, 8.8, 22)
  nave.translate(cx, baseY + 4.4, cz)
  stoneParts.push(nave)

  // Square bell tower at north end
  const tower = new THREE.BoxGeometry(6.8, 17.5, 6.8)
  tower.translate(cx, baseY + 8.75, cz - 12.2)
  stoneParts.push(tower)

  // Symmetrical pitched slate nave gable roof
  const naveRoofShape = new THREE.Shape()
  naveRoofShape.moveTo(-6.2, 0)
  naveRoofShape.lineTo(6.2, 0)
  naveRoofShape.lineTo(0, 4.7)
  naveRoofShape.closePath()
  const naveRoof = new THREE.ExtrudeGeometry(naveRoofShape, { depth: 22.8, bevelEnabled: false })
  naveRoof.translate(cx, baseY + 8.75, cz - 11.4)
  naveRoof.computeVertexNormals()
  roofParts.push(naveRoof)

  // Tall slate octagonal spire rising ~30 m above village ground (visible miles away!)
  const spire = new THREE.ConeGeometry(4.3, 14.5, 6)
  spire.translate(cx, baseY + 24.5, cz - 12.2)
  roofParts.push(spire)

  return {
    stone: mergeStaticGeometries(stoneParts),
    roof: mergeStaticGeometries(roofParts),
  }
}

/** Build a merged 2-tier stylized painterly European tree canopy + tapered trunk for InstancedMesh. */
function buildTreePrototypeGeometries(lowDetail: boolean): {
  trunk: THREE.BufferGeometry
  canopy: THREE.BufferGeometry
} {
  const trunk = new THREE.CylinderGeometry(0.26, 0.44, 4.6, lowDetail ? 5 : 6)
  trunk.translate(0, 2.3, 0)

  const segs = lowDetail ? 5 : 7
  const lowerCrown = new THREE.DodecahedronGeometry(3.2, 0)
  lowerCrown.scale(1.0, 0.92, 1.0)
  lowerCrown.translate(0, 6.2, 0)

  const upperCrown = new THREE.ConeGeometry(2.6, 4.8, segs)
  upperCrown.translate(0.15, 9.2, -0.1)

  const canopy = mergeStaticGeometries([lowerCrown, upperCrown])
  return { trunk, canopy }
}

/** Build reusable farmhouse wall + pitched terracotta roof prototypes for InstancedMesh village clusters. */
function buildHousePrototypeGeometries(): {
  wall: THREE.BufferGeometry
  roof: THREE.BufferGeometry
} {
  const wall = new THREE.BoxGeometry(9.2, 4.8, 6.8)
  wall.translate(0, 2.4, 0)

  // Triangular prism pitched roof
  const roofShape = new THREE.Shape()
  roofShape.moveTo(-4.95, 0)
  roofShape.lineTo(4.95, 0)
  roofShape.lineTo(0, 3.1)
  roofShape.closePath()
  const roof = new THREE.ExtrudeGeometry(roofShape, { depth: 7.4, bevelEnabled: false })
  roof.translate(0, 4.75, -3.7)
  roof.computeVertexNormals()
  return { wall, roof }
}

/** Build subtle elevated ribbon outlines marking runway & friendly service apron zones. */
function buildZoneGuideGroup(spec: CountrysideWorldSpec): {
  group: THREE.Group
  geometries: THREE.BufferGeometry[]
  materials: THREE.Material[]
} {
  const group = new THREE.Group()
  group.name = 'zone_guides'
  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []

  const makeRectGuide = (
    name: string,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    color: string,
  ) => {
    const w = bounds.maxX - bounds.minX
    const d = bounds.maxZ - bounds.minZ
    const cx = (bounds.minX + bounds.maxX) * 0.5
    const cz = (bounds.minZ + bounds.maxZ) * 0.5
    const t = 1.6
    const h = 0.55
    const parts = [
      new THREE.BoxGeometry(w, h, t).translate(cx, h * 0.5, bounds.minZ),
      new THREE.BoxGeometry(w, h, t).translate(cx, h * 0.5, bounds.maxZ),
      new THREE.BoxGeometry(t, h, d).translate(bounds.minX, h * 0.5, cz),
      new THREE.BoxGeometry(t, h, d).translate(bounds.maxX, h * 0.5, cz),
    ]
    const merged = mergeStaticGeometries(parts)
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78 })
    geometries.push(merged)
    materials.push(mat)
    const mesh = new THREE.Mesh(merged, mat)
    mesh.name = name
    group.add(mesh)
  }

  makeRectGuide('guide_runway_bounds', spec.airfield.runwayBounds, '#f2d07b')
  makeRectGuide('guide_service_zone_bounds', spec.airfield.serviceZoneBounds, '#62d98b')

  return { group, geometries, materials }
}

function estimateGeometryBytes(geometries: ReadonlySet<THREE.BufferGeometry>): number {
  let bytes = 0
  for (const g of geometries) {
    for (const attr of Object.values(g.attributes)) {
      if (attr && 'array' in attr && attr.array) {
        bytes += (attr.array as ArrayBufferView).byteLength
      }
    }
    if (g.index && g.index.array) {
      bytes += (g.index.array as ArrayBufferView).byteLength
    }
  }
  return bytes
}

/**
 * Create a complete, scalable procedural WWI Western Front countryside & airfield 3D world.
 * Uses instanced trees, cottages, and cumulus clouds so the 4 km x 4 km sector renders within
 * mobile and TV draw-call budgets (~22-26 draw calls total).
 */
export function createCountrysideWorld(
  options: WorldBuildOptions = {},
  spec: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): CountrysideWorldInstance {
  const quality: WorldQualityPreset = options.quality ?? 'high'
  const budgets = QUALITY_BUDGETS[quality]
  const castShadows = options.castShadows ?? quality !== 'low'

  const environment: WorldEnvironmentState = {
    windSpeedMps: 6.0,
    windDirectionRad: 0.32,
    timeOfDay: options.timeOfDay ?? 'morning',
  }

  const textures = createWorldTextureSet(quality, spec)
  const ownedGeometries: THREE.BufferGeometry[] = []
  const ownedMaterials: THREE.Material[] = []

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g)
    return g
  }
  const regMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m)
    return m
  }

  const root = new THREE.Group()
  root.name = 'western_front_world'

  // =========================================================================
  // 1. TERRAIN HEIGHTFIELD
  // =========================================================================
  const terrainGroup = new THREE.Group()
  terrainGroup.name = 'terrain'
  root.add(terrainGroup)

  const terrainMat = regMat(
    new THREE.MeshStandardMaterial({
      map: textures.terrainMap,
      roughness: 0.94,
      metalness: 0.02,
    }),
  )
  const terrainGeom = regGeo(buildTerrainGeometry(spec, budgets.terrainSegments))
  const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat)
  terrainMesh.name = 'countryside_terrain'
  terrainMesh.receiveShadow = true
  terrainGroup.add(terrainMesh)

  // =========================================================================
  // 2. MEANDERING RIVER WATER RIBBON
  // =========================================================================
  const waterGroup = new THREE.Group()
  waterGroup.name = 'water'
  root.add(waterGroup)

  const waterMat = regMat(
    new THREE.MeshStandardMaterial({
      map: textures.waterMap,
      color: '#5a818f',
      roughness: 0.24,
      metalness: 0.35,
    }),
  )
  const riverGeom = regGeo(buildRiverRibbonGeometry(spec, quality === 'low' ? 40 : 80))
  const riverMesh = new THREE.Mesh(riverGeom, waterMat)
  riverMesh.name = 'somme_river'
  riverMesh.receiveShadow = true
  waterGroup.add(riverMesh)

  // =========================================================================
  // 3. VERT GALANT RFC AIRFIELD (HANGARS, OPS HUT, TENTS, WINDSOCK, MARKERS)
  // =========================================================================
  const builtAirfield = buildAirfieldGroup(spec.airfield, textures, quality, castShadows)
  ownedGeometries.push(...builtAirfield.geometries)
  ownedMaterials.push(...builtAirfield.materials)
  root.add(builtAirfield.group)

  // =========================================================================
  // 4. COUNTRYSIDE LANDMARKS (BRIDGE, CHURCH, INSTANCED VILLAGES & TREES)
  // =========================================================================
  const countrysideGroup = new THREE.Group()
  countrysideGroup.name = 'countryside'
  root.add(countrysideGroup)

  const stoneMat = regMat(
    new THREE.MeshStandardMaterial({
      map: textures.stoneMap,
      roughness: 0.90,
      metalness: 0.04,
    }),
  )
  const roadDeckMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#a89674',
      roughness: 0.94,
      metalness: 0.0,
    }),
  )
  const slateRoofMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#464d56',
      roughness: 0.82,
      metalness: 0.08,
    }),
  )
  const cottageWallMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#ddd2b9',
      roughness: 0.92,
      metalness: 0.02,
    }),
  )
  const cottageRoofMat = regMat(
    new THREE.MeshStandardMaterial({
      map: textures.roofTileMap,
      roughness: 0.86,
      metalness: 0.03,
    }),
  )
  const trunkMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#57412b',
      roughness: 0.92,
      metalness: 0.0,
    }),
  )
  const foliageMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff', // Multiplied by per-instance painterly foliage tints
      roughness: 0.88,
      metalness: 0.0,
    }),
  )

  // Stone Arch Bridge across the Somme river
  const bridge = buildStoneBridgeGeometry(spec)
  const bridgeStoneMesh = new THREE.Mesh(regGeo(bridge.stone), stoneMat)
  bridgeStoneMesh.name = 'somme_stone_bridge'
  bridgeStoneMesh.castShadow = castShadows
  bridgeStoneMesh.receiveShadow = true
  countrysideGroup.add(bridgeStoneMesh)

  const bridgeDeckMesh = new THREE.Mesh(regGeo(bridge.roadDeck), roadDeckMat)
  bridgeDeckMesh.name = 'somme_bridge_deck'
  bridgeDeckMesh.receiveShadow = true
  countrysideGroup.add(bridgeDeckMesh)

  // Beauval Stone Village Church & Spire landmark
  const church = buildVillageChurchGeometry(spec)
  const churchStoneMesh = new THREE.Mesh(regGeo(church.stone), stoneMat)
  churchStoneMesh.name = 'beauval_village_church'
  churchStoneMesh.castShadow = castShadows
  churchStoneMesh.receiveShadow = true
  countrysideGroup.add(churchStoneMesh)

  const churchRoofMesh = new THREE.Mesh(regGeo(church.roof), slateRoofMat)
  churchRoofMesh.name = 'beauval_church_spire'
  churchRoofMesh.castShadow = castShadows
  countrysideGroup.add(churchRoofMesh)

  // Seeded placement of instanced French cottages & farmhouses
  const rng = createSeededRandom(spec.seed + 303)
  const housePlacements: Array<{ x: number; y: number; z: number; rotY: number; sx: number; sy: number; sz: number; wallTint: THREE.Color }> = []
  const wallTints = [
    new THREE.Color('#e4d9bf'),
    new THREE.Color('#d7cbb0'),
    new THREE.Color('#cdbda0'),
    new THREE.Color('#e7dec9'),
  ]

  const villageCenters = spec.landmarks.filter(lm => lm.kind === 'village')
  for (const vc of villageCenters) {
    let placed = 0
    let tries = 0
    while (placed < budgets.villageHousesPerHamlet && tries < 200) {
      tries += 1
      const angle = rng() * Math.PI * 2
      const dist = 24 + rng() * 98
      const hx = vc.position[0] + Math.cos(angle) * dist
      const hz = vc.position[2] + Math.sin(angle) * dist
      const surf = sampleSurfaceType(hx, hz, spec)
      if (surf === 'river' || surf === 'road' || surf === 'runway' || surf === 'apron') continue
      if (distanceToCountryRoad(hx, hz) < 14) continue
      const hy = sampleTerrainHeight(hx, hz, spec) - 0.5
      housePlacements.push({
        x: hx,
        y: hy,
        z: hz,
        rotY: rng() * Math.PI * 2,
        sx: 0.85 + rng() * 0.55,
        sy: 0.85 + rng() * 0.45,
        sz: 0.85 + rng() * 0.5,
        wallTint: wallTints[Math.floor(rng() * wallTints.length)]!,
      })
      placed += 1
    }
  }

  // Scattered countryside farmhouses along farm plots
  let scatterTries = 0
  let scatterPlaced = 0
  while (scatterPlaced < budgets.scatterFarms && scatterTries < 400) {
    scatterTries += 1
    const hx = (rng() - 0.5) * (spec.sizeMeters * 0.72)
    const hz = (rng() - 0.5) * (spec.sizeMeters * 0.72)
    if (Math.abs(hx) < 230 && hz > -460 && hz < 420) continue
    const surf = sampleSurfaceType(hx, hz, spec)
    if (surf !== 'farmland') continue
    if (Math.abs(hx - sampleRiverCenterX(hz)) < sampleRiverHalfWidth(hz) + 45) continue
    housePlacements.push({
      x: hx,
      y: sampleTerrainHeight(hx, hz, spec) - 0.5,
      z: hz,
      rotY: rng() * Math.PI * 2,
      sx: 1.0 + rng() * 0.65,
      sy: 0.9 + rng() * 0.35,
      sz: 0.9 + rng() * 0.5,
      wallTint: wallTints[Math.floor(rng() * wallTints.length)]!,
    })
    scatterPlaced += 1
  }

  const houseProto = buildHousePrototypeGeometries()
  const houseWallsInst = new THREE.InstancedMesh(regGeo(houseProto.wall), cottageWallMat, housePlacements.length)
  const houseRoofsInst = new THREE.InstancedMesh(regGeo(houseProto.roof), cottageRoofMat, housePlacements.length)
  houseWallsInst.name = 'countryside_cottage_walls'
  houseRoofsInst.name = 'countryside_cottage_roofs'
  houseWallsInst.castShadow = castShadows
  houseWallsInst.receiveShadow = true
  houseRoofsInst.castShadow = castShadows

  const dummy = new THREE.Object3D()
  housePlacements.forEach((h, i) => {
    dummy.position.set(h.x, h.y, h.z)
    dummy.rotation.set(0, h.rotY, 0)
    dummy.scale.set(h.sx, h.sy, h.sz)
    dummy.updateMatrix()
    houseWallsInst.setMatrixAt(i, dummy.matrix)
    houseRoofsInst.setMatrixAt(i, dummy.matrix)
    houseWallsInst.setColorAt(i, h.wallTint)
  })
  houseWallsInst.instanceMatrix.needsUpdate = true
  houseRoofsInst.instanceMatrix.needsUpdate = true
  if (houseWallsInst.instanceColor) houseWallsInst.instanceColor.needsUpdate = true
  countrysideGroup.add(houseWallsInst, houseRoofsInst)

  // Seeded placement of instanced European trees & hedgerows (strictly clear of runway & approach cones!)
  const treePalette = [
    new THREE.Color('#4a6131'), // deep European oak green
    new THREE.Color('#5a7038'), // sunlit poplar olive
    new THREE.Color('#3f552b'), // dark woodland pine
    new THREE.Color('#6f793b'), // warm summer sage
    new THREE.Color('#8c7a3e'), // touch of warm golden ochre
  ]

  const treePlacements: Array<{ x: number; y: number; z: number; rotY: number; sx: number; sy: number; color: THREE.Color }> = []
  const isClearOfAirfieldCorridor = (x: number, z: number): boolean => {
    // Keep graded airfield, service apron, and perimeter clear
    if (x > -170 && x < 125 && z > -540 && z < 460) return false
    // Keep extended 360 m takeoff and final-approach glidepath clear of trees
    if (Math.abs(x) < 70 && z > spec.airfield.runwayBounds.minZ - 360 && z < spec.airfield.runwayBounds.maxZ + 360) {
      return false
    }
    return true
  }

  let treeTries = 0
  while (treePlacements.length < budgets.treeCount && treeTries < budgets.treeCount * 6) {
    treeTries += 1
    let tx: number
    let tz: number
    const mode = rng()
    if (mode < 0.34) {
      // Cluster densely in Bois de la Cote woodland & secondary copses
      const copses: ReadonlyArray<readonly [number, number, number]> = [
        [-780, -420, 230],
        [1080, -860, 210],
        [-940, 740, 220],
        [1140, 620, 200],
        [-320, -860, 140],
      ]
      const copse = copses[Math.floor(rng() * copses.length)]!
      const a = rng() * Math.PI * 2
      const r = Math.sqrt(rng()) * copse[2]
      tx = copse[0] + Math.cos(a) * r
      tz = copse[1] + Math.sin(a) * r
    } else if (mode < 0.56) {
      // Riverbank poplar lines flanking the Somme valley
      tz = (rng() - 0.5) * (spec.sizeMeters * 0.82)
      const side = rng() > 0.5 ? 1 : -1
      const offset = sampleRiverHalfWidth(tz) + 22 + rng() * 48
      tx = sampleRiverCenterX(tz) + side * offset
    } else {
      // Farmland hedgerow borders & general countryside scatter
      tx = (rng() - 0.5) * (spec.sizeMeters * 0.84)
      tz = (rng() - 0.5) * (spec.sizeMeters * 0.84)
    }

    if (!isClearOfAirfieldCorridor(tx, tz)) continue
    const surf = sampleSurfaceType(tx, tz, spec)
    if (surf === 'river' || surf === 'road' || surf === 'runway' || surf === 'apron') continue
    if (distanceToCountryRoad(tx, tz) < 16) continue
    if (Math.abs(tx - sampleRiverCenterX(tz)) < sampleRiverHalfWidth(tz) + 12) continue

    const ty = sampleTerrainHeight(tx, tz, spec) - 0.3
    const scaleH = 0.85 + rng() * 0.95
    const scaleW = 0.82 + rng() * 0.65
    treePlacements.push({
      x: tx,
      y: ty,
      z: tz,
      rotY: rng() * Math.PI * 2,
      sx: scaleW,
      sy: scaleH,
      color: treePalette[Math.floor(rng() * treePalette.length)]!,
    })
  }

  const treeProto = buildTreePrototypeGeometries(quality === 'low')
  const trunksInst = new THREE.InstancedMesh(regGeo(treeProto.trunk), trunkMat, treePlacements.length)
  const canopiesInst = new THREE.InstancedMesh(regGeo(treeProto.canopy), foliageMat, treePlacements.length)
  trunksInst.name = 'countryside_tree_trunks'
  canopiesInst.name = 'countryside_tree_canopies'
  canopiesInst.castShadow = castShadows
  canopiesInst.receiveShadow = true

  treePlacements.forEach((tr, i) => {
    dummy.position.set(tr.x, tr.y, tr.z)
    dummy.rotation.set(0, tr.rotY, 0)
    dummy.scale.set(tr.sx, tr.sy, tr.sx)
    dummy.updateMatrix()
    trunksInst.setMatrixAt(i, dummy.matrix)
    canopiesInst.setMatrixAt(i, dummy.matrix)
    canopiesInst.setColorAt(i, tr.color)
  })
  trunksInst.instanceMatrix.needsUpdate = true
  canopiesInst.instanceMatrix.needsUpdate = true
  if (canopiesInst.instanceColor) canopiesInst.instanceColor.needsUpdate = true
  countrysideGroup.add(trunksInst, canopiesInst)

  // =========================================================================
  // 5. LAYERED DRIFTING CUMULUS CLOUD DECK (1 INSTANCED DRAW CALL!)
  // =========================================================================
  const cloudsGroup = new THREE.Group()
  cloudsGroup.name = 'clouds'
  root.add(cloudsGroup)

  const initialPalette = getAtmospherePalette(environment.timeOfDay)
  const cloudMat = regMat(
    new THREE.MeshStandardMaterial({
      color: initialPalette.cloudColor,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
    }),
  )

  const puffGeo = regGeo(new THREE.IcosahedronGeometry(1, quality === 'low' ? 1 : 2))
  const totalPuffs = budgets.cloudClusters * budgets.puffsPerCloud
  const cloudsInst = new THREE.InstancedMesh(puffGeo, cloudMat, totalPuffs)
  cloudsInst.name = 'tactical_cumulus_clouds'

  interface CloudClusterState {
    x: number
    y: number
    z: number
    puffs: ReadonlyArray<{ dx: number; dy: number; dz: number; sx: number; sy: number; sz: number }>
  }

  const cloudClusters: CloudClusterState[] = []
  const cloudRng = createSeededRandom(spec.seed + 909)
  const cloudRange = spec.sizeMeters * 0.92

  for (let c = 0; c < budgets.cloudClusters; c++) {
    let cx = (cloudRng() - 0.5) * cloudRange
    let cz = (cloudRng() - 0.5) * cloudRange
    // Keep initial sky directly above Vert Galant airfield open for crisp VFR orientation
    if (Math.abs(cx - 120) < 380 && Math.abs(cz - 80) < 420) {
      cx += cx >= 120 ? 480 : -480
      cz += cz >= 80 ? 320 : -320
    }
    const cy = 370 + cloudRng() * 220
    const baseScale = 30 + cloudRng() * 38
    const puffs: Array<{ dx: number; dy: number; dz: number; sx: number; sy: number; sz: number }> = []
    for (let p = 0; p < budgets.puffsPerCloud; p++) {
      const a = (p / budgets.puffsPerCloud) * Math.PI * 2 + cloudRng() * 0.5
      const r = p === 0 ? 0 : baseScale * (0.45 + cloudRng() * 0.45)
      const sx = baseScale * (p === 0 ? 1.05 : 0.62 + cloudRng() * 0.35)
      const sy = sx * (0.42 + cloudRng() * 0.16) // flattened cumulus base
      const sz = sx * (0.85 + cloudRng() * 0.3)
      puffs.push({
        dx: Math.cos(a) * r,
        dy: p === 0 ? sy * 0.35 : (cloudRng() - 0.35) * sy * 0.5,
        dz: Math.sin(a) * r,
        sx,
        sy,
        sz,
      })
    }
    cloudClusters.push({ x: cx, y: cy, z: cz, puffs })
  }

  function syncCloudInstances(): void {
    let idx = 0
    for (const cl of cloudClusters) {
      for (const p of cl.puffs) {
        dummy.position.set(cl.x + p.dx, cl.y + p.dy, cl.z + p.dz)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(p.sx, p.sy, p.sz)
        dummy.updateMatrix()
        cloudsInst.setMatrixAt(idx, dummy.matrix)
        idx += 1
      }
    }
    cloudsInst.instanceMatrix.needsUpdate = true
  }
  syncCloudInstances()
  cloudsGroup.add(cloudsInst)

  // =========================================================================
  // 6. OPTIONAL RUNWAY & FRIENDLY SERVICE ZONE GUIDES
  // =========================================================================
  const builtGuides = buildZoneGuideGroup(spec)
  ownedGeometries.push(...builtGuides.geometries)
  ownedMaterials.push(...builtGuides.materials)
  builtGuides.group.visible = options.showZoneGuides ?? false
  root.add(builtGuides.group)

  // =========================================================================
  // 7. RUNTIME UPDATES, ENVIRONMENT, WIREFRAME, STATS & DISPOSAL
  // =========================================================================
  let elapsedSeconds = 0
  let disposed = false

  function setEnvironment(partial: Partial<WorldEnvironmentState>): void {
    if (partial.windSpeedMps !== undefined && Number.isFinite(partial.windSpeedMps)) {
      environment.windSpeedMps = THREE.MathUtils.clamp(partial.windSpeedMps, 0, 28)
    }
    if (partial.windDirectionRad !== undefined && Number.isFinite(partial.windDirectionRad)) {
      environment.windDirectionRad = partial.windDirectionRad
    }
    if (partial.timeOfDay !== undefined) {
      environment.timeOfDay = partial.timeOfDay
      const palette = getAtmospherePalette(environment.timeOfDay)
      cloudMat.color.set(palette.cloudColor)
    }
    builtAirfield.updateWindsock(elapsedSeconds, environment.windSpeedMps, environment.windDirectionRad)
  }

  function update(deltaSeconds: number): void {
    if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return
    const dt = Math.min(deltaSeconds, 0.1)
    elapsedSeconds += dt

    // 1. Animate airfield windsock live
    builtAirfield.updateWindsock(elapsedSeconds, environment.windSpeedMps, environment.windDirectionRad)

    // 2. Drift layered cumulus clouds gently downwind and wrap seamlessly at basin edge
    const driftSpeed = Math.max(1.2, environment.windSpeedMps * 1.45)
    const vx = Math.sin(environment.windDirectionRad) * driftSpeed * dt
    const vz = Math.cos(environment.windDirectionRad) * driftSpeed * dt
    const halfCloud = cloudRange * 0.5
    for (const cl of cloudClusters) {
      cl.x += vx
      cl.z += vz
      if (cl.x > halfCloud) cl.x -= cloudRange
      if (cl.x < -halfCloud) cl.x += cloudRange
      if (cl.z > halfCloud) cl.z -= cloudRange
      if (cl.z < -halfCloud) cl.z += cloudRange
    }
    syncCloudInstances()

    // 3. Subtle river water flow shimmer
    textures.waterMap.offset.y = (textures.waterMap.offset.y + dt * 0.18) % 1
  }

  function setWireframe(enabled: boolean): void {
    for (const mat of ownedMaterials) {
      if ('wireframe' in mat && mat !== cloudMat) {
        ;(mat as THREE.MeshStandardMaterial).wireframe = enabled
      }
    }
  }

  function setZoneGuidesVisible(visible: boolean): void {
    builtGuides.group.visible = visible
  }

  function getStats(): WorldStats {
    const uniqueGeoms = new Set<THREE.BufferGeometry>()
    const uniqueMats = new Set<THREE.Material>()
    let triangles = 0
    let vertices = 0
    let meshCount = 0
    let visibleDrawCalls = 0
    let instancedObjectCount = 0

    root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        meshCount += 1
        // Check ancestor visibility
        let visible = obj.visible
        let parent = obj.parent
        while (visible && parent) {
          visible = parent.visible
          parent = parent.parent
        }
        if (visible) visibleDrawCalls += 1

        const g = obj.geometry as THREE.BufferGeometry
        uniqueGeoms.add(g)
        const pos = g.getAttribute('position')
        const instCount = obj instanceof THREE.InstancedMesh ? obj.count : 1
        if (obj instanceof THREE.InstancedMesh) {
          instancedObjectCount += obj.count
        }
        if (pos) {
          const baseTris = g.index ? g.index.count / 3 : pos.count / 3
          vertices += pos.count * instCount
          triangles += baseTris * instCount
        }
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) uniqueMats.add(m)
        } else if (obj.material) {
          uniqueMats.add(obj.material)
        }
      }
    })

    const estimatedGeometryBytes = estimateGeometryBytes(uniqueGeoms)
    const estimatedTextureBytes = textures.estimatedBytes
    return {
      quality,
      triangles: Math.round(triangles),
      vertices,
      meshCount,
      instancedObjectCount,
      estimatedDrawCalls: visibleDrawCalls,
      uniqueGeometries: uniqueGeoms.size,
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

  return {
    spec,
    quality,
    root,
    groups: {
      terrain: terrainGroup,
      airfield: builtAirfield.group,
      countryside: countrysideGroup,
      water: waterGroup,
      clouds: cloudsGroup,
      zoneGuides: builtGuides.group,
    },
    environment,
    getTerrainHeight: (x, z) => sampleTerrainHeight(x, z, spec),
    getSurfaceType: (x, z) => sampleSurfaceType(x, z, spec),
    setEnvironment,
    update,
    setWireframe,
    setZoneGuidesVisible,
    getStats,
    dispose,
  }
}
