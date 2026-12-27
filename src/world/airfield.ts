import * as THREE from 'three'
import type { WorldTextureSet } from './textures.ts'
import type { AirfieldSpec, WorldQualityPreset } from './types.ts'

/** Merge static non-indexed BufferGeometries into a single draw call. */
export function mergeStaticGeometries(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geometries.length === 0) return new THREE.BufferGeometry()

  const prepared = geometries.map(src => {
    const geom = src.index ? src.toNonIndexed() : src.clone()
    if (!geom.getAttribute('normal')) geom.computeVertexNormals()
    if (!geom.getAttribute('uv')) {
      const count = geom.getAttribute('position').count
      geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    }
    return geom
  })

  let totalVerts = 0
  for (const g of prepared) totalVerts += g.getAttribute('position').count

  const positions = new Float32Array(totalVerts * 3)
  const normals = new Float32Array(totalVerts * 3)
  const uvs = new Float32Array(totalVerts * 2)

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

/** Build a flexible tapered cylindrical tube for the animated airfield windsock. */
function createWindsockConeGeometry(length = 4.6, rStart = 0.62, rEnd = 0.24, rings = 10): THREE.BufferGeometry {
  const radSegs = 10
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cols = radSegs + 1

  for (let s = 0; s <= rings; s++) {
    const t = s / rings
    const z = t * length // extends along local +Z from swivel ring
    const r = THREE.MathUtils.lerp(rStart, rEnd, t)
    for (let i = 0; i <= radSegs; i++) {
      const a = (i / radSegs) * Math.PI * 2
      positions.push(Math.cos(a) * r, Math.sin(a) * r, z)
      uvs.push(t, i / radSegs)
    }
  }

  for (let s = 0; s < rings; s++) {
    const rowA = s * cols
    const rowB = (s + 1) * cols
    for (let i = 0; i < radSegs; i++) {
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

export interface BuiltAirfield {
  readonly group: THREE.Group
  readonly geometries: THREE.BufferGeometry[]
  readonly materials: THREE.Material[]
  updateWindsock(timeSec: number, windSpeedMps: number, windDirectionRad: number): void
}

/**
 * Construct the Vert Galant WWI RFC forward airfield:
 * - Three Bessonneau canvas hangars (timber frames, pitched canvas roofs, open aprons)
 * - Squadron operations hut with brick chimney & canvas mechanic bell tents
 * - Fuel drums, supply crates, sandbagged AA pit, and white runway threshold/edge markers
 * - Live animated striped windsock responding to wind speed and direction
 */
export function buildAirfieldGroup(
  airfield: AirfieldSpec,
  textures: WorldTextureSet,
  quality: WorldQualityPreset,
  castShadows: boolean,
): BuiltAirfield {
  const group = new THREE.Group()
  group.name = 'airfield'

  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []

  const canvasMat = new THREE.MeshStandardMaterial({
    map: textures.canvasHangarMap,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  const roofDarkMat = new THREE.MeshStandardMaterial({
    color: '#5c5b46',
    roughness: 0.94,
    metalness: 0.04,
  })
  const timberMat = new THREE.MeshStandardMaterial({
    color: '#6b4c2e',
    roughness: 0.86,
    metalness: 0.03,
  })
  const darkInteriorMat = new THREE.MeshStandardMaterial({
    color: '#22211b',
    roughness: 0.96,
    metalness: 0.0,
  })
  const chalkWhiteMat = new THREE.MeshStandardMaterial({
    color: '#f1ead5',
    roughness: 0.92,
    metalness: 0.0,
  })
  const crateAndSandMat = new THREE.MeshStandardMaterial({
    color: '#9e885d',
    roughness: 0.90,
    metalness: 0.02,
  })
  const drumMat = new THREE.MeshStandardMaterial({
    color: '#504b3b',
    roughness: 0.52,
    metalness: 0.45,
  })
  const windsockMat = new THREE.MeshStandardMaterial({
    map: textures.windsockMap,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  materials.push(
    canvasMat,
    roofDarkMat,
    timberMat,
    darkInteriorMat,
    chalkWhiteMat,
    crateAndSandMat,
    drumMat,
    windsockMat,
  )

  const canvasParts: THREE.BufferGeometry[] = []
  const roofParts: THREE.BufferGeometry[] = []
  const timberParts: THREE.BufferGeometry[] = []
  const darkParts: THREE.BufferGeometry[] = []
  const chalkParts: THREE.BufferGeometry[] = []
  const propParts: THREE.BufferGeometry[] = []
  const drumParts: THREE.BufferGeometry[] = []

  const placeOn = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0) => {
    if (rotY !== 0) geo.rotateY(rotY)
    geo.translate(x, y, z)
    return geo
  }

  // 1. Three Bessonneau WWI canvas hangars facing east (+X) onto the service apron & grass runway
  // Each hangar: ~22 m wide opening (along local X), 20 m deep (local Z), 5.6 m eaves, 8.8 m gable peak
  for (const h of airfield.hangars) {
    const mat4 = new THREE.Matrix4().compose(
      new THREE.Vector3(h.x, airfield.elevation, h.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.rotationY),
      new THREE.Vector3(1, 1, 1),
    )

    const addTo = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry) => {
      g.applyMatrix4(mat4)
      list.push(g)
    }

    // Back wall & side canvas walls (leaving local +Z front face open toward the runway!)
    const backWall = new THREE.BoxGeometry(22, 5.6, 0.35)
    backWall.translate(0, 2.8, -9.8)
    addTo(canvasParts, backWall)

    for (const sx of [-10.85, 10.85]) {
      const sideWall = new THREE.BoxGeometry(0.35, 5.6, 20)
      sideWall.translate(sx, 2.8, 0)
      addTo(canvasParts, sideWall)
    }

    // Rolled-back front canvas curtains flanking the wide hangar entrance
    for (const sx of [-9.4, 9.4]) {
      const curtain = new THREE.BoxGeometry(2.8, 5.5, 0.55)
      curtain.translate(sx, 2.75, 9.8)
      addTo(canvasParts, curtain)
    }

    // Dark recessed interior shadow box so hangar opening has realistic depth
    const interior = new THREE.BoxGeometry(21.2, 5.3, 18.6)
    interior.translate(0, 2.65, -0.4)
    addTo(darkParts, interior)

    // Pitched Bessonneau canvas gable roof (two sloped roof planes meeting at ridge y=8.8 m)
    const roofSlopeLen = Math.hypot(11.6, 3.4)
    const roofAngle = Math.atan2(3.4, 11.6)
    for (const side of [-1, 1]) {
      const slope = new THREE.BoxGeometry(roofSlopeLen, 0.24, 21.4)
      slope.rotateZ(-side * roofAngle)
      slope.translate(side * 5.75, 7.15, 0)
      addTo(roofParts, slope)
    }

    // Triangular front and rear canvas gable end plates
    const gableShape = new THREE.Shape()
    gableShape.moveTo(-11.2, 0)
    gableShape.lineTo(11.2, 0)
    gableShape.lineTo(0, 3.4)
    gableShape.closePath()
    const frontGable = new THREE.ExtrudeGeometry(gableShape, { depth: 0.3, bevelEnabled: false })
    frontGable.translate(0, 5.5, 9.75)
    addTo(canvasParts, frontGable)

    const rearGable = new THREE.ExtrudeGeometry(gableShape, { depth: 0.3, bevelEnabled: false })
    rearGable.translate(0, 5.5, -10.05)
    addTo(canvasParts, rearGable)

    // Timber entrance header beam & perimeter support posts
    const beam = new THREE.BoxGeometry(22.2, 0.45, 0.45)
    beam.translate(0, 5.55, 9.85)
    addTo(timberParts, beam)

    if (quality !== 'low') {
      for (const sx of [-11.1, 11.1]) {
        for (const sz of [-9.6, -3.2, 3.2, 9.6]) {
          const post = new THREE.CylinderGeometry(0.14, 0.16, 5.6, 6)
          post.translate(sx, 2.8, sz)
          addTo(timberParts, post)
        }
      }
    }
  }

  // 2. Squadron operations hut (wooden barrack office north of hangars with pitched gable roof & chimney)
  const opsX = -98
  const opsZ = -104
  const opsBody = placeOn(new THREE.BoxGeometry(12, 3.6, 7.2), opsX, 1.8, opsZ)
  timberParts.push(opsBody)
  const opsGableShape = new THREE.Shape()
  opsGableShape.moveTo(-3.6, 0)
  opsGableShape.lineTo(3.6, 0)
  opsGableShape.lineTo(0, 1.45)
  opsGableShape.closePath()
  const opsGable = new THREE.ExtrudeGeometry(opsGableShape, { depth: 12.0, bevelEnabled: false })
  opsGable.rotateY(Math.PI * 0.5)
  opsGable.translate(opsX - 6.0, 3.55, opsZ)
  timberParts.push(opsGable)
  const opsRoofSlope = Math.hypot(4.0, 1.55)
  const opsRoofAngle = Math.atan2(1.55, 4.0)
  const opsRoofN = new THREE.BoxGeometry(12.8, 0.22, opsRoofSlope)
  opsRoofN.rotateX(-opsRoofAngle)
  opsRoofN.translate(opsX, 4.3, opsZ - 1.95)
  const opsRoofS = new THREE.BoxGeometry(12.8, 0.22, opsRoofSlope)
  opsRoofS.rotateX(opsRoofAngle)
  opsRoofS.translate(opsX, 4.3, opsZ + 1.95)
  roofParts.push(opsRoofN, opsRoofS)
  // Brick/metal chimney stack
  const chimney = placeOn(new THREE.BoxGeometry(0.7, 2.2, 0.7), opsX + 3.4, 5.2, opsZ - 1.2)
  darkParts.push(chimney)

  // 3. Canvas mechanics' bell tents south of hangar line
  const tentCoords: ReadonlyArray<readonly [number, number]> = [
    [-112, 98],
    [-102, 108],
    [-116, 114],
  ]
  for (const [tx, tz] of tentCoords) {
    const wall = placeOn(new THREE.CylinderGeometry(3.2, 3.4, 1.1, quality === 'low' ? 8 : 12), tx, 0.55, tz)
    const cone = placeOn(new THREE.ConeGeometry(3.35, 3.1, quality === 'low' ? 8 : 12), tx, 2.6, tz)
    canvasParts.push(wall, cone)
  }

  // 4. Service apron props: fuel drums, wooden supply crates, sandbagged AA gun pit
  if (quality !== 'low') {
    const crateClusters: ReadonlyArray<readonly [number, number, number]> = [
      [-74, -44, 0.2],
      [-73, 18, -0.35],
      [-76, 48, 0.15],
      [-82, -88, 0.4],
    ]
    for (const [cx, cz, rot] of crateClusters) {
      propParts.push(placeOn(new THREE.BoxGeometry(2.1, 1.3, 1.5), cx, 0.65, cz, rot))
      propParts.push(placeOn(new THREE.BoxGeometry(1.4, 1.0, 1.2), cx + 1.6, 0.5, cz + 0.6, rot + 0.5))
      drumParts.push(placeOn(new THREE.CylinderGeometry(0.38, 0.38, 1.05, 8), cx - 1.5, 0.525, cz + 0.7))
      drumParts.push(placeOn(new THREE.CylinderGeometry(0.38, 0.38, 1.05, 8), cx - 2.3, 0.525, cz + 0.3))
    }

    // Sandbagged perimeter Lewis AA pit north-east of runway threshold
    const pitX = 62
    const pitZ = -180
    const pitWall = new THREE.TorusGeometry(3.6, 0.72, 6, 14)
    pitWall.rotateX(Math.PI * 0.5)
    pitWall.translate(pitX, 0.45, pitZ)
    propParts.push(pitWall)
    timberParts.push(placeOn(new THREE.CylinderGeometry(0.14, 0.16, 1.8, 6), pitX, 0.9, pitZ))
  }

  // 5. Crisp 3D white chalk perimeter runway markers, threshold bars, RFC airfield circle & landing T
  // Makes takeoff/landing runway alignment unmistakable from final approach altitude at every LOD!
  const rw = airfield.runwayBounds
  for (let z = rw.minZ; z <= rw.maxZ; z += 100) {
    for (const x of [rw.minX - 2.5, rw.maxX + 2.5]) {
      const marker = placeOn(new THREE.BoxGeometry(2.6, 0.18, 6.0), x, 0.09, z)
      chalkParts.push(marker)
    }
  }
  // Runway end threshold white bars (north & south ends)
  for (const z of [rw.minZ, rw.maxZ]) {
    for (const x of [-28, -14, 0, 14, 28]) {
      const bar = placeOn(new THREE.BoxGeometry(6.5, 0.16, 2.2), x, 0.08, z)
      chalkParts.push(bar)
    }
  }
  // Iconic WWI RFC white chalk airfield circle (3D mesh stays razor-sharp even on Low quality)
  const chalkRing = new THREE.RingGeometry(11.2, 14.2, quality === 'low' ? 18 : 32)
  chalkRing.rotateX(-Math.PI * 0.5)
  chalkRing.translate(22, 0.09, 28)
  chalkParts.push(chalkRing)
  // Crisp white chalk landing T near south-west threshold indicating -Z takeoff direction
  chalkParts.push(placeOn(new THREE.BoxGeometry(12.5, 0.12, 2.4), -26, 0.06, 148))
  chalkParts.push(placeOn(new THREE.BoxGeometry(2.4, 0.12, 14.5), -26, 0.06, 155))

  // 6. Windsock mast & live animated fabric sock
  const [wx, wy, wz] = airfield.windsockPosition
  const mastHeight = 10.5
  timberParts.push(placeOn(new THREE.CylinderGeometry(0.11, 0.18, mastHeight, 8), wx, wy + mastHeight * 0.5, wz))

  const windsockPivot = new THREE.Group()
  windsockPivot.name = 'airfield_windsock'
  windsockPivot.position.set(wx, wy + mastHeight - 0.25, wz)
  group.add(windsockPivot)

  const sockGeom = createWindsockConeGeometry(4.6, 0.62, 0.24, quality === 'low' ? 6 : 11)
  geometries.push(sockGeom)
  const sockMesh = new THREE.Mesh(sockGeom, windsockMat)
  sockMesh.name = 'windsock_cloth'
  sockMesh.castShadow = castShadows
  windsockPivot.add(sockMesh)

  // Cache resting windsock vertices for live wave deformation
  const sockPosAttr = sockGeom.getAttribute('position') as THREE.BufferAttribute
  const sockBase = new Float32Array(sockPosAttr.array.length)
  sockBase.set(sockPosAttr.array as Float32Array)

  // Add merged static airfield meshes (only 6-7 draw calls for the ENTIRE living RFC airfield!)
  const addMerged = (name: string, parts: THREE.BufferGeometry[], mat: THREE.Material, cast = castShadows) => {
    if (parts.length === 0) return
    const merged = mergeStaticGeometries(parts)
    geometries.push(merged)
    const mesh = new THREE.Mesh(merged, mat)
    mesh.name = name
    mesh.castShadow = cast
    mesh.receiveShadow = true
    group.add(mesh)
  }

  addMerged('airfield_hangar_canvas', canvasParts, canvasMat)
  addMerged('airfield_hangar_roofs', roofParts, roofDarkMat)
  addMerged('airfield_timber_structures', timberParts, timberMat)
  addMerged('airfield_interiors', darkParts, darkInteriorMat, false)
  addMerged('airfield_runway_markers', chalkParts, chalkWhiteMat, false)
  addMerged('airfield_crates_and_sandbags', propParts, crateAndSandMat)
  addMerged('airfield_fuel_drums', drumParts, drumMat)

  function updateWindsock(timeSec: number, windSpeedMps: number, windDirectionRad: number): void {
    // Orient sock downwind (local +Z trails in windDirectionRad)
    windsockPivot.rotation.y = windDirectionRad

    const speed = Math.max(0, windSpeedMps)
    const extend = THREE.MathUtils.clamp(speed / 10, 0.12, 1.0)
    const droopMax = THREE.MathUtils.lerp(2.6, 0.18, extend)
    const flutterAmp = 0.08 + extend * 0.26
    const freq = 3.2 + extend * 8.5

    const arr = sockPosAttr.array as Float32Array
    const count = sockPosAttr.count
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      const bx = sockBase[i3]!
      const by = sockBase[i3 + 1]!
      const bz = sockBase[i3 + 2]!
      const t = THREE.MathUtils.clamp(bz / 4.6, 0, 1)
      const env = t * t
      const waveX = Math.sin(t * 6.5 - timeSec * freq) * flutterAmp * env
      const waveY = Math.cos(t * 8.2 - timeSec * (freq * 1.15)) * flutterAmp * 0.65 * env
      // Droop downward gracefully when wind is calm; extend horizontally in a breeze
      const droopY = -droopMax * env
      const zScale = THREE.MathUtils.lerp(0.58, 1.0, extend)
      arr[i3] = bx + waveX
      arr[i3 + 1] = by + droopY + waveY
      arr[i3 + 2] = bz * zScale
    }
    sockPosAttr.needsUpdate = true
  }

  // Initialize windsock at calm breeze
  updateWindsock(0, 6, 0.35)

  return { group, geometries, materials, updateWindsock }
}
