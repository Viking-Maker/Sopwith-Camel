import * as THREE from 'three'
import {
  createAirfoilWingGeometry,
  createHingedFlapGeometry,
  createLoftedFuselageGeometry,
  createRiggingWiresGeometry,
  createScarfGeometry,
  createStreamlinedStrutGeometry,
  createVerticalTailSurfaceGeometry,
  createWoodenPropellerGeometry,
  mergeBufferGeometries,
  type FuselageStation,
} from './geometry.ts'
import { SOPWITH_CAMEL_F1_SPEC } from './sopwith-camel.spec-data.ts'
import { createCamelTextureSet, RAF_COLORS } from './textures.ts'
import type {
  AircraftAnimationState,
  AircraftAttachmentPoints,
  AircraftBuildOptions,
  AircraftComponents,
  AircraftDetailLevel,
  AircraftFactory,
  AircraftInstance,
  AircraftMarkings,
  AircraftPilotRig,
  AircraftStats,
  CockpitInstrumentsState,
} from './types.ts'

const DEG = Math.PI / 180

const FUSELAGE_STATIONS: readonly FuselageStation[] = [
  { z: -1.42, halfWidth: 0.442, bottomY: -0.442, shoulderY: 0.25, topY: 0.442, roundness: 0.96 },
  { z: -1.32, halfWidth: 0.432, bottomY: -0.445, shoulderY: 0.285, topY: 0.495, roundness: 0.45 },
  { z: -1.06, halfWidth: 0.422, bottomY: -0.445, shoulderY: 0.295, topY: 0.555, roundness: 0.14 },
  { z: -0.72, halfWidth: 0.418, bottomY: -0.442, shoulderY: 0.295, topY: 0.585, roundness: 0.08 },
  { z: -0.44, halfWidth: 0.414, bottomY: -0.438, shoulderY: 0.292, topY: 0.535, roundness: 0.06 },
  { z: -0.32, halfWidth: 0.410, bottomY: -0.435, shoulderY: 0.288, topY: 0.475, roundness: 0.05 },
  { z: -0.10, halfWidth: 0.405, bottomY: -0.428, shoulderY: 0.282, topY: 0.460, roundness: 0.04 },
  { z: 0.14, halfWidth: 0.398, bottomY: -0.418, shoulderY: 0.278, topY: 0.450, roundness: 0.04 },
  { z: 0.36, halfWidth: 0.388, bottomY: -0.405, shoulderY: 0.272, topY: 0.442, roundness: 0.04 },
  { z: 0.72, halfWidth: 0.352, bottomY: -0.372, shoulderY: 0.264, topY: 0.412, roundness: 0.03 },
  { z: 1.24, halfWidth: 0.290, bottomY: -0.318, shoulderY: 0.252, topY: 0.368, roundness: 0.02 },
  { z: 1.84, halfWidth: 0.214, bottomY: -0.250, shoulderY: 0.236, topY: 0.322, roundness: 0.02 },
  { z: 2.46, halfWidth: 0.128, bottomY: -0.172, shoulderY: 0.218, topY: 0.282, roundness: 0.02 },
  { z: 2.90, halfWidth: 0.062, bottomY: -0.116, shoulderY: 0.205, topY: 0.258, roundness: 0.02 },
  { z: 3.12, halfWidth: 0.028, bottomY: -0.088, shoulderY: 0.198, topY: 0.246, roundness: 0.02 },
]

/** Build the spun aluminum rotary engine cowling with bullnose lip and underside exhaust opening. */
function buildCowlingGeometry(highDetail: boolean): THREE.BufferGeometry {
  // LatheGeometry revolves around Y; we rotate it so its axis lies along Z (-1.87 front -> -1.41 rear)
  const pts = [
    new THREE.Vector2(0.285, 0.00), // Inner front aperture lip
    new THREE.Vector2(0.325, 0.015),
    new THREE.Vector2(0.385, 0.045),
    new THREE.Vector2(0.432, 0.105),
    new THREE.Vector2(0.450, 0.185),
    new THREE.Vector2(0.452, 0.340),
    new THREE.Vector2(0.446, 0.455), // Firewall meet
    new THREE.Vector2(0.425, 0.455), // Inner wall thickness return
    new THREE.Vector2(0.422, 0.185),
    new THREE.Vector2(0.345, 0.055),
    new THREE.Vector2(0.285, 0.015),
  ]
  const radialSegs = highDetail ? 36 : 18
  const lathe = new THREE.LatheGeometry(pts, radialSegs)
  // Rotate so y=0 is front (z = -1.87) and y=0.455 is rear (z = -1.415)
  lathe.rotateX(Math.PI * 0.5)
  lathe.translate(0, 0, -1.87)
  lathe.computeVertexNormals()
  return lathe
}

/** Build the 9-cylinder air-cooled Clerget 9B rotary engine (merged into 1 draw call). */
function buildClergetRotaryGeometry(highDetail: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []

  // Central machined steel crankcase drum
  const crankcase = new THREE.CylinderGeometry(0.148, 0.156, 0.22, highDetail ? 18 : 10)
  crankcase.rotateX(Math.PI * 0.5)
  parts.push(crankcase)

  // Front timing gear cover & nose cone hub
  const noseCover = new THREE.CylinderGeometry(0.088, 0.145, 0.08, highDetail ? 18 : 10)
  noseCover.rotateX(Math.PI * 0.5)
  noseCover.translate(0, 0, -0.145)
  parts.push(noseCover)

  const cylCount = 9
  const finCount = highDetail ? 7 : 2

  for (let i = 0; i < cylCount; i++) {
    const angle = (i / cylCount) * Math.PI * 2
    const rotMat = new THREE.Matrix4().makeRotationZ(angle)

    // Cylinder barrel radiating along +Y before Z-rotation
    const barrel = new THREE.CylinderGeometry(0.044, 0.048, 0.25, highDetail ? 10 : 6)
    barrel.translate(0, 0.255, 0.01)
    barrel.applyMatrix4(rotMat)
    parts.push(barrel)

    // Cooling fins stacked along the cylinder barrel
    for (let f = 0; f < finCount; f++) {
      const fy = 0.175 + (f / Math.max(1, finCount - 1)) * 0.175
      const fin = new THREE.CylinderGeometry(0.062, 0.062, 0.008, highDetail ? 10 : 6)
      fin.translate(0, fy, 0.01)
      fin.applyMatrix4(rotMat)
      parts.push(fin)
    }

    // Overhead valve rocker cap
    const head = new THREE.BoxGeometry(0.058, 0.036, 0.072)
    head.translate(0, 0.392, 0.005)
    head.applyMatrix4(rotMat)
    parts.push(head)

    if (highDetail) {
      // Twin front pushrods
      for (const px of [-0.016, 0.016]) {
        const rod = new THREE.CylinderGeometry(0.005, 0.005, 0.23, 5)
        rod.translate(px, 0.26, -0.052)
        rod.applyMatrix4(rotMat)
        parts.push(rod)
      }
    }
  }

  return mergeBufferGeometries(parts)
}

/** Build the twin synchronized .303 Vickers Mk.I machine guns and central Aldis sight. */
function buildVickersGunsGeometry(highDetail: boolean): { metal: THREE.BufferGeometry; brass: THREE.BufferGeometry } {
  const metalParts: THREE.BufferGeometry[] = []
  const brassParts: THREE.BufferGeometry[] = []
  const segs = highDetail ? 12 : 7

  for (const side of [-1, 1]) {
    const x = side * 0.125
    const y = 0.515

    // Cooling jacket (fluted cylindrical casing resting along the gun hump)
    const jacket = new THREE.CylinderGeometry(0.040, 0.042, 0.68, segs)
    jacket.rotateX(Math.PI * 0.5)
    jacket.translate(x, y, -1.04)
    metalParts.push(jacket)

    // Barrel muzzle projecting cleanly over the rear cowling lip
    const muzzle = new THREE.CylinderGeometry(0.015, 0.017, 0.16, segs)
    muzzle.rotateX(Math.PI * 0.5)
    muzzle.translate(x, y, -1.43)
    metalParts.push(muzzle)

    // Flash cone / booster cap
    const booster = new THREE.CylinderGeometry(0.024, 0.019, 0.045, segs)
    booster.rotateX(Math.PI * 0.5)
    booster.translate(x, y, -1.39)
    metalParts.push(booster)

    // Receiver / breech box extending into forward cockpit coaming
    const breech = new THREE.BoxGeometry(0.076, 0.095, 0.38)
    breech.translate(x, y - 0.014, -0.52)
    metalParts.push(breech)

    if (highDetail) {
      // Stepped top cover lid & rear hinge boss on Vickers Mk.I receiver
      const topCover = new THREE.BoxGeometry(0.068, 0.014, 0.28)
      topCover.translate(x, y + 0.036, -0.52)
      metalParts.push(topCover)

      const hingeBoss = new THREE.CylinderGeometry(0.011, 0.011, 0.074, 8)
      hingeBoss.rotateZ(Math.PI * 0.5)
      hingeBoss.translate(x, y + 0.036, -0.37)
      brassParts.push(hingeBoss)

      // Rear backplate flange, twin spade grips & central brass thumb trigger bar
      const backplate = new THREE.BoxGeometry(0.088, 0.096, 0.014)
      backplate.translate(x, y - 0.012, -0.326)
      metalParts.push(backplate)

      for (const gx of [-0.022, 0.022]) {
        const grip = new THREE.CylinderGeometry(0.0065, 0.0065, 0.056, 6)
        grip.translate(x + gx, y - 0.012, -0.304)
        brassParts.push(grip)
      }
      const triggerBar = new THREE.BoxGeometry(0.028, 0.012, 0.018)
      triggerBar.translate(x, y + 0.018, -0.312)
      brassParts.push(triggerBar)

      // Outer fusee spring cover housing & rear cooling-jacket brass collar
      const fusee = new THREE.BoxGeometry(0.018, 0.044, 0.16)
      fusee.translate(x + side * 0.044, y - 0.012, -0.58)
      metalParts.push(fusee)

      const jacketCollar = new THREE.CylinderGeometry(0.044, 0.044, 0.020, segs)
      jacketCollar.rotateX(Math.PI * 0.5)
      jacketCollar.translate(x, y, -0.71)
      brassParts.push(jacketCollar)

      // Stepped brass feed block, cartridge chute lip & knurled cocking crank handle
      const feed = new THREE.BoxGeometry(0.092, 0.052, 0.088)
      feed.translate(x, y + 0.012, -0.44)
      brassParts.push(feed)

      const feedPawl = new THREE.BoxGeometry(0.056, 0.016, 0.058)
      feedPawl.translate(x, y + 0.042, -0.44)
      brassParts.push(feedPawl)

      const chuteLip = new THREE.BoxGeometry(0.016, 0.030, 0.072)
      chuteLip.translate(x + side * 0.052, y + 0.010, -0.44)
      brassParts.push(chuteLip)

      const crank = new THREE.CylinderGeometry(0.007, 0.007, 0.058, 6)
      crank.rotateZ(Math.PI * 0.5)
      crank.translate(x + side * 0.054, y - 0.010, -0.368)
      brassParts.push(crank)

      const crankKnob = new THREE.CylinderGeometry(0.012, 0.012, 0.022, 8)
      crankKnob.rotateX(Math.PI * 0.5)
      crankKnob.translate(x + side * 0.084, y - 0.010, -0.368)
      brassParts.push(crankKnob)
    }
  }

  // Central Aldis tubular optical sight & mounting stanchions between the twin Vickers guns
  const sightTube = new THREE.CylinderGeometry(0.016, 0.016, 0.56, highDetail ? 12 : 7)
  sightTube.rotateX(Math.PI * 0.5)
  sightTube.translate(0, 0.615, -0.72)
  brassParts.push(sightTube)

  // Ocular & objective brass collars plus rear eyepiece flange on the Aldis tube
  for (const cz of [-0.44, -1.00]) {
    const collar = new THREE.CylinderGeometry(0.0205, 0.0205, 0.026, highDetail ? 12 : 7)
    collar.rotateX(Math.PI * 0.5)
    collar.translate(0, 0.615, cz)
    brassParts.push(collar)
  }
  if (highDetail) {
    const eyepiece = new THREE.TorusGeometry(0.0185, 0.0042, 6, 14)
    eyepiece.translate(0, 0.615, -0.424)
    metalParts.push(eyepiece)
  }

  for (const sz of [-0.92, -0.54]) {
    const post = new THREE.CylinderGeometry(0.006, 0.008, 0.09, 6)
    post.translate(0, 0.57, sz)
    brassParts.push(post)
    if (highDetail) {
      const clamp = new THREE.CylinderGeometry(0.019, 0.019, 0.018, 10)
      clamp.rotateX(Math.PI * 0.5)
      clamp.translate(0, 0.615, sz)
      brassParts.push(clamp)
    }
  }

  // Period-appropriate RFC physical ring-and-bead auxiliary gunsight aligned from cockpit eye (0, 0.680, 0.18)
  // directly to twin-Vickers 200 m projectile convergence (0, 0.351, -201.5).
  // Rear aperture ring at (0, 0.6789, -0.50)
  const rearRingY = 0.6789
  const rearRingZ = -0.50
  const rearRingRadius = 0.036
  const rearRing = new THREE.TorusGeometry(rearRingRadius, 0.0022, 6, highDetail ? 24 : 14)
  rearRing.translate(0, rearRingY, rearRingZ)
  metalParts.push(rearRing)

  // Four slender stadia ticks inside the rear ring leaving a wide clear center window
  const tickLen = 0.010
  const tickThick = 0.0014
  const tickOffset = rearRingRadius - tickLen * 0.5 - 0.001
  const hTickL = new THREE.BoxGeometry(tickLen, tickThick, tickThick)
  hTickL.translate(-tickOffset, rearRingY, rearRingZ)
  const hTickR = new THREE.BoxGeometry(tickLen, tickThick, tickThick)
  hTickR.translate(tickOffset, rearRingY, rearRingZ)
  const vTickT = new THREE.BoxGeometry(tickThick, tickLen, tickThick)
  vTickT.translate(0, rearRingY + tickOffset, rearRingZ)
  const vTickB = new THREE.BoxGeometry(tickThick, tickLen, tickThick)
  vTickB.translate(0, rearRingY - tickOffset, rearRingZ)
  metalParts.push(hTickL, hTickR, vTickT, vTickB)

  // Rear ring brass mounting stem connecting to the Aldis tube
  const rearStem = new THREE.CylinderGeometry(0.0032, 0.0042, 0.016, 6)
  rearStem.translate(0, 0.635, rearRingZ)
  brassParts.push(rearStem)

  // Front bead post & aiming bead at (0, 0.6781, -1.00)
  const frontBeadY = 0.6781
  const frontBeadZ = -1.00
  const frontStemHeight = frontBeadY - 0.631 - 0.004
  const frontStem = new THREE.CylinderGeometry(0.0020, 0.0032, frontStemHeight, 6)
  frontStem.translate(0, 0.631 + frontStemHeight * 0.5, frontBeadZ)
  metalParts.push(frontStem)

  const frontBead = new THREE.SphereGeometry(0.0046, highDetail ? 10 : 6, highDetail ? 8 : 5)
  frontBead.translate(0, frontBeadY, frontBeadZ)
  brassParts.push(frontBead)

  return {
    metal: mergeBufferGeometries(metalParts),
    brass: mergeBufferGeometries(brassParts),
  }
}

/** Build the padded leather cockpit rim coaming arching around the open cockpit cutout. */
function buildCockpitCoamingGeometry(highDetail: boolean): THREE.BufferGeometry {
  const curvePts: THREE.Vector3[] = []
  const count = highDetail ? 36 : 16
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const x = Math.sin(a) * 0.295
    const z = 0.02 + Math.cos(a) * 0.335
    // Smoothly rounded front arch hugging the gun hump & windscreen without a sharp center apex
    const frontFactor = Math.pow(Math.max(0, -Math.cos(a)), 0.85)
    const y = 0.402 + frontFactor * 0.056 - Math.abs(Math.sin(a)) * 0.042
    curvePts.push(new THREE.Vector3(x, y, z))
  }
  const curve = new THREE.CatmullRomCurve3(curvePts, true)
  return new THREE.TubeGeometry(curve, highDetail ? 44 : 18, 0.042, highDetail ? 12 : 6, true)
}

/** Build the Sopwith Camel cockpit interior tub, floorboards, seat, and control stick. */
function buildCockpitInteriorGeometry(highDetail: boolean): { wood: THREE.BufferGeometry; darkTub: THREE.BufferGeometry } {
  const darkParts: THREE.BufferGeometry[] = []
  const woodParts: THREE.BufferGeometry[] = []

  // Deep recessed interior cockpit lining tucked strictly inside the curved outer fuselage shell
  const floor = new THREE.BoxGeometry(0.60, 0.04, 0.78)
  floor.translate(0, -0.36, 0.02)
  woodParts.push(floor)

  const leftWall = new THREE.BoxGeometry(0.03, 0.62, 0.74)
  leftWall.translate(-0.31, -0.04, 0.02)
  darkParts.push(leftWall)

  const rightWall = new THREE.BoxGeometry(0.03, 0.62, 0.74)
  rightWall.translate(0.31, -0.04, 0.02)
  darkParts.push(rightWall)

  const rearBulkhead = new THREE.BoxGeometry(0.62, 0.62, 0.04)
  rearBulkhead.translate(0, -0.04, 0.36)
  darkParts.push(rearBulkhead)

  const frontBulkhead = new THREE.BoxGeometry(0.58, 0.70, 0.04)
  frontBulkhead.translate(0, 0.02, -0.335)
  darkParts.push(frontBulkhead)

  // Recessed mahogany/spruce instrument panel surround backing
  const panelBacking = new THREE.BoxGeometry(0.51, 0.235, 0.02)
  panelBacking.rotateX(-0.34)
  panelBacking.translate(0, 0.293, -0.296)
  woodParts.push(panelBacking)

  // Wicker / plywood pilot bucket seat
  const seatPan = new THREE.BoxGeometry(0.42, 0.04, 0.36)
  seatPan.translate(0, -0.14, 0.14)
  woodParts.push(seatPan)

  const seatBack = new THREE.BoxGeometry(0.42, 0.44, 0.04)
  seatBack.rotateX(-0.18)
  seatBack.translate(0, 0.08, 0.30)
  woodParts.push(seatBack)

  // Control column ("joystick") with spade grip
  const stick = new THREE.CylinderGeometry(0.015, 0.018, 0.46, highDetail ? 8 : 5)
  stick.rotateX(0.14)
  stick.translate(0, -0.11, -0.14)
  darkParts.push(stick)

  const grip = new THREE.TorusGeometry(0.048, 0.012, 6, highDetail ? 12 : 8)
  grip.translate(0, 0.14, -0.11)
  darkParts.push(grip)

  return {
    wood: mergeBufferGeometries(woodParts),
    darkTub: mergeBufferGeometries(darkParts),
  }
}

/** Merge geometries while baking a flat vertex colour per source part. */
function mergeColoredGeometries(
  parts: readonly { readonly geometry: THREE.BufferGeometry; readonly color: THREE.Color }[],
): THREE.BufferGeometry {
  const merged = mergeBufferGeometries(parts.map(part => part.geometry))
  const colors = new Float32Array(merged.getAttribute('position').count * 3)
  let offset = 0
  for (const part of parts) {
    const source = part.geometry
    const count = source.index ? source.index.count : source.getAttribute('position').count
    for (let i = 0; i < count; i++) {
      const index = (offset + i) * 3
      colors[index] = part.color.r
      colors[index + 1] = part.color.g
      colors[index + 2] = part.color.b
    }
    offset += count
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return merged
}

/** Build one articulated arm from shoulder -> elbow -> gloved hand in pilot-local coordinates. */
function createPilotArmGeometry(side: -1 | 1, highDetail: boolean): THREE.BufferGeometry {
  const segments = highDetail ? 8 : 5
  const shoulder = new THREE.Vector3(side * 0.185, 0.34, 0.07)
  const elbow = new THREE.Vector3(side * 0.205, 0.235, -0.035)
  const hand = side > 0
    ? new THREE.Vector3(0.045, 0.17, -0.105)
    : new THREE.Vector3(-0.055, 0.18, -0.095)
  const parts: THREE.BufferGeometry[] = []
  const addLimb = (a: THREE.Vector3, b: THREE.Vector3, radiusStart: number, radiusEnd: number) => {
    const direction = new THREE.Vector3().subVectors(b, a)
    const length = direction.length()
    const limb = new THREE.CylinderGeometry(radiusEnd, radiusStart, length, segments)
    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.normalize(),
    )
    const midpoint = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
    limb.applyMatrix4(new THREE.Matrix4().compose(midpoint, quaternion, new THREE.Vector3(1, 1, 1)))
    return limb
  }
  parts.push(addLimb(shoulder, elbow, 0.062, 0.055))
  parts.push(addLimb(elbow, hand, 0.055, 0.047))
  const elbowJoint = new THREE.SphereGeometry(0.058, segments, highDetail ? 6 : 4)
  elbowJoint.translate(elbow.x, elbow.y, elbow.z)
  parts.push(elbowJoint)
  const glove = new THREE.SphereGeometry(0.048, segments, highDetail ? 6 : 4)
  glove.scale(1.0, 0.82, 1.22)
  glove.translate(hand.x, hand.y, hand.z)
  parts.push(glove)
  return mergeBufferGeometries(parts)
}

/** Build the seated WWI pilot with articulated torso/head/arms for the D05 injury pose rig. */
function buildPilotMeshGroup(
  highDetail: boolean,
  leatherMat: THREE.MeshStandardMaterial,
  metalMat: THREE.MeshStandardMaterial,
  brassMat: THREE.MeshStandardMaterial,
  scarfColor: string,
): {
  pilotGroup: THREE.Group
  scarfGroup: THREE.Group
  scarfGeom: THREE.BufferGeometry
  pilotRig: AircraftPilotRig
  extraMaterials: THREE.Material[]
  extraGeometries: THREE.BufferGeometry[]
} {
  const pilotGroup = new THREE.Group()
  pilotGroup.name = 'pilot'

  const extraMaterials: THREE.Material[] = []
  const extraGeometries: THREE.BufferGeometry[] = []

  const headMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
  })
  const collarMat = new THREE.MeshStandardMaterial({ color: '#d8ccb2', roughness: 0.92, metalness: 0.0 })
  const lensMat = new THREE.MeshStandardMaterial({ color: '#2b3842', roughness: 0.18, metalness: 0.65 })
  const scarfMat = new THREE.MeshStandardMaterial({
    color: scarfColor,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  })
  const injuryMarkMat = new THREE.MeshStandardMaterial({
    color: '#7a2b24',
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  extraMaterials.push(headMat, collarMat, lensMat, scarfMat, injuryMarkMat)

  // Pivots in pilot-local space. Children keep their original pilot-local geometry
  // coordinates and are offset by the inverted pivot so rest looks identical.
  const hip = new THREE.Vector3(0, -0.02, 0.14)
  const neck = new THREE.Vector3(0, 0.43, 0.07)
  const leftShoulder = new THREE.Vector3(-0.185, 0.34, 0.07)
  const rightShoulder = new THREE.Vector3(0.185, 0.34, 0.07)

  const torsoPivot = new THREE.Group()
  torsoPivot.name = 'pilot_torso_pivot'
  torsoPivot.position.copy(hip)
  pilotGroup.add(torsoPivot)

  // Torso & shoulders (leather coat); arms are now separate pivoting meshes.
  const torsoParts: THREE.BufferGeometry[] = []
  const chest = new THREE.CylinderGeometry(0.165, 0.185, 0.44, highDetail ? 12 : 8)
  chest.scale(1.18, 1, 0.78)
  chest.translate(0, 0.18, 0.09)
  torsoParts.push(chest)
  for (const sx of [-1, 1]) {
    const shoulder = new THREE.SphereGeometry(0.105, highDetail ? 10 : 6, highDetail ? 8 : 5)
    shoulder.scale(1.0, 0.9, 0.95)
    shoulder.translate(sx * 0.185, 0.34, 0.07)
    torsoParts.push(shoulder)
  }
  const torsoGeom = mergeBufferGeometries(torsoParts)
  extraGeometries.push(torsoGeom)
  const torsoMesh = new THREE.Mesh(torsoGeom, leatherMat)
  torsoMesh.name = 'pilot_torso'
  torsoMesh.position.copy(hip).negate()
  torsoPivot.add(torsoMesh)

  // Warm sheepskin fleece collar stays with the torso/neck base.
  const collarGeom = new THREE.TorusGeometry(0.125, 0.042, highDetail ? 8 : 5, highDetail ? 16 : 10)
  collarGeom.rotateX(Math.PI * 0.5 + 0.12)
  collarGeom.translate(0, 0.415, 0.07)
  extraGeometries.push(collarGeom)
  const collarMesh = new THREE.Mesh(collarGeom, collarMat)
  collarMesh.name = 'pilot_collar'
  collarMesh.position.copy(hip).negate()
  torsoPivot.add(collarMesh)

  // Head + leather flying helmet share one vertex-coloured mesh under the neck pivot.
  const headPivot = new THREE.Group()
  headPivot.name = 'pilot_head_pivot'
  headPivot.position.copy(neck).sub(hip)
  torsoPivot.add(headPivot)

  const skinColor = new THREE.Color('#d7a584')
  const helmetColor = new THREE.Color('#4c2e1c')
  const headParts: THREE.BufferGeometry[] = []
  const headGeom = new THREE.SphereGeometry(0.108, highDetail ? 14 : 8, highDetail ? 10 : 7)
  headGeom.scale(0.92, 1.06, 0.98)
  headGeom.translate(0, 0.555, 0.048)
  headParts.push(headGeom)
  const helmet = new THREE.SphereGeometry(0.118, highDetail ? 14 : 8, highDetail ? 12 : 7, 0, Math.PI * 2, 0, Math.PI * 0.72)
  helmet.rotateX(-0.22)
  helmet.translate(0, 0.565, 0.055)
  const helmetBack = new THREE.CylinderGeometry(0.112, 0.104, 0.11, highDetail ? 12 : 8, 1, false, -Math.PI * 0.62, Math.PI * 1.24)
  helmetBack.translate(0, 0.515, 0.065)
  const headMergedGeom = mergeColoredGeometries([
    { geometry: headGeom, color: skinColor },
    { geometry: helmet, color: helmetColor },
    { geometry: helmetBack, color: helmetColor },
  ])
  extraGeometries.push(headMergedGeom)
  const headMesh = new THREE.Mesh(headMergedGeom, headMat)
  headMesh.name = 'pilot_head_and_helmet'
  headMesh.position.copy(neck).negate()
  headPivot.add(headMesh)

  // Brass-rimmed aviator goggles & lenses (full detail on High LOD; compact band on Low LOD)
  if (highDetail) {
    const goggleBrassParts: THREE.BufferGeometry[] = []
    const goggleLensParts: THREE.BufferGeometry[] = []
    for (const gx of [-0.042, 0.042]) {
      const rim = new THREE.TorusGeometry(0.032, 0.007, 6, 12)
      rim.rotateY(gx > 0 ? 0.22 : -0.22)
      rim.translate(gx, 0.578, -0.055)
      goggleBrassParts.push(rim)

      const lens = new THREE.CircleGeometry(0.028, 10)
      lens.rotateY(Math.PI + (gx > 0 ? 0.22 : -0.22))
      lens.translate(gx, 0.578, -0.058)
      goggleLensParts.push(lens)
    }
    const strap = new THREE.TorusGeometry(0.116, 0.008, 5, 18)
    strap.rotateX(Math.PI * 0.5)
    strap.translate(0, 0.58, 0.052)
    extraGeometries.push(strap)
    const strapMesh = new THREE.Mesh(strap, metalMat)
    strapMesh.position.copy(neck).negate()
    headPivot.add(strapMesh)

    const goggleRimsGeom = mergeBufferGeometries(goggleBrassParts)
    const goggleLensGeom = mergeBufferGeometries(goggleLensParts)
    extraGeometries.push(goggleRimsGeom, goggleLensGeom)
    const rimsMesh = new THREE.Mesh(goggleRimsGeom, brassMat)
    rimsMesh.position.copy(neck).negate()
    headPivot.add(rimsMesh)
    const lensMesh = new THREE.Mesh(goggleLensGeom, lensMat)
    lensMesh.position.copy(neck).negate()
    headPivot.add(lensMesh)
  }

  const buildArm = (side: -1 | 1, pivot: THREE.Vector3): THREE.Group => {
    const armPivot = new THREE.Group()
    armPivot.name = side < 0 ? 'pilot_left_arm_pivot' : 'pilot_right_arm_pivot'
    armPivot.position.copy(pivot).sub(hip)
    torsoPivot.add(armPivot)
    const armGeom = createPilotArmGeometry(side, highDetail)
    extraGeometries.push(armGeom)
    const armMesh = new THREE.Mesh(armGeom, leatherMat)
    armMesh.name = side < 0 ? 'pilot_left_arm' : 'pilot_right_arm'
    armMesh.position.copy(pivot).negate()
    armPivot.add(armMesh)
    return armPivot
  }
  const leftArmPivot = buildArm(-1, leftShoulder)
  const rightArmPivot = buildArm(1, rightShoulder)

  // Flowing white silk scarf attached to pilot's neck base and trailing aft.
  // The static neck wrap is merged into the same ribbon geometry (its local Z is
  // below the wave envelope, so updateScarf leaves it anchored).
  const scarfGroup = new THREE.Group()
  scarfGroup.name = 'scarf'
  const scarfRestPosition = new THREE.Vector3(0.06, 0.455, 0.14)
  scarfGroup.position.copy(scarfRestPosition).sub(hip)
  torsoPivot.add(scarfGroup)

  const ribbonGeom = createScarfGeometry(0.76, 0.115, highDetail ? 14 : 7)
  const neckWrapGeom = new THREE.TorusGeometry(0.098, 0.028, 6, highDetail ? 14 : 8)
  neckWrapGeom.rotateX(Math.PI * 0.5)
  neckWrapGeom.translate(-0.06, -0.01, -0.075)
  const scarfGeom = mergeBufferGeometries([ribbonGeom, neckWrapGeom])
  extraGeometries.push(scarfGeom)
  const scarfMesh = new THREE.Mesh(scarfGeom, scarfMat)
  scarfMesh.name = 'pilot_scarf_ribbon'
  scarfGroup.add(scarfMesh)

  // Optional subtle injury marks: small matte oxblood stains on the left
  // shoulder / scarf near the neck, readable from the default chase camera.
  const markParts: THREE.BufferGeometry[] = []
  const markA = new THREE.SphereGeometry(0.052, highDetail ? 8 : 6, highDetail ? 6 : 4)
  markA.scale(1.0, 0.25, 1.15)
  markA.translate(-0.155, 0.428, 0.095)
  markParts.push(markA)
  const markB = new THREE.SphereGeometry(0.034, highDetail ? 8 : 6, highDetail ? 6 : 4)
  markB.scale(1.0, 0.24, 1.35)
  markB.translate(-0.030, 0.470, 0.170)
  markParts.push(markB)
  const marksGeom = mergeBufferGeometries(markParts)
  extraGeometries.push(marksGeom)
  const marksMesh = new THREE.Mesh(marksGeom, injuryMarkMat)
  marksMesh.name = 'pilot_injury_marks'
  marksMesh.position.copy(hip).negate()
  marksMesh.visible = false
  torsoPivot.add(marksMesh)

  return {
    pilotGroup,
    scarfGroup,
    scarfGeom,
    pilotRig: {
      torso: torsoPivot,
      head: headPivot,
      leftArm: leftArmPivot,
      rightArm: rightArmPivot,
      injuryMarks: marksMesh,
    },
    extraMaterials,
    extraGeometries,
  }
}

/** Build a Palmer Aero 700 x 75 mm covered wheel assembly (radius 0.35 m, width ~0.076 m). */
function buildCoveredWheelGroup(
  name: string,
  highDetail: boolean,
  rubberMat: THREE.MeshStandardMaterial,
  coverMat: THREE.MeshStandardMaterial,
  metalMat: THREE.MeshStandardMaterial,
  ownedGeometries: THREE.BufferGeometry[],
): THREE.Group {
  const group = new THREE.Group()
  group.name = name

  // Rubber tire (outer radius 0.312 + 0.038 = 0.350 m -> exact 700 mm diameter)
  const tireGeom = new THREE.TorusGeometry(0.312, 0.038, highDetail ? 12 : 8, highDetail ? 26 : 14)
  tireGeom.rotateY(Math.PI * 0.5)
  ownedGeometries.push(tireGeom)
  group.add(new THREE.Mesh(tireGeom, rubberMat))

  // Slightly conical fabric-covered wheel discs on both faces
  const discSegs = highDetail ? 24 : 12
  const outerCone = new THREE.ConeGeometry(0.304, 0.056, discSegs)
  outerCone.rotateZ(-Math.PI * 0.5)
  outerCone.translate(0.022, 0, 0)

  const innerCone = new THREE.ConeGeometry(0.304, 0.056, discSegs)
  innerCone.rotateZ(Math.PI * 0.5)
  innerCone.translate(-0.022, 0, 0)

  const coverGeom = mergeBufferGeometries([outerCone, innerCone])
  ownedGeometries.push(coverGeom)
  group.add(new THREE.Mesh(coverGeom, coverMat))

  if (highDetail) {
    // Axle hub sleeve
    const hubGeom = new THREE.CylinderGeometry(0.036, 0.036, 0.11, 12)
    hubGeom.rotateZ(Math.PI * 0.5)
    ownedGeometries.push(hubGeom)
    group.add(new THREE.Mesh(hubGeom, metalMat))
  }

  return group
}

/** Compute exact geometry byte usage across a set of unique BufferGeometries. */
function estimateGeometryBytes(geometries: ReadonlySet<THREE.BufferGeometry>): number {
  let bytes = 0
  for (const geom of geometries) {
    for (const attr of Object.values(geom.attributes)) {
      if (attr && 'array' in attr && attr.array) {
        bytes += (attr.array as ArrayBufferView).byteLength
      }
    }
    if (geom.index && geom.index.array) {
      bytes += (geom.index.array as ArrayBufferView).byteLength
    }
  }
  return bytes
}

/**
 * Create a historically proportioned procedural Sopwith Camel F.1 (Clerget 9B) aircraft instance.
 * Coordinate convention: 1 unit = 1 m, +Y up, -Z forward, +X right, origin near center of mass.
 */
export function createSopwithCamel(options: AircraftBuildOptions = {}): AircraftInstance {
  const detailLevel: AircraftDetailLevel = options.detailLevel ?? 'high'
  const high = detailLevel === 'high'
  const includePilot = options.includePilot ?? true
  const castShadow = options.castShadow ?? true
  const receiveShadow = options.receiveShadow ?? true

  const markings: AircraftMarkings = {
    ...SOPWITH_CAMEL_F1_SPEC.defaultMarkings,
    ...options.markings,
  }

  const textures = createCamelTextureSet(markings, detailLevel)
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

  // Shared PBR materials (reused across sub-components to minimize shader switches and draw calls)
  const upperWingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.upperWingMap,
      roughness: 0.78,
      metalness: 0.04,
    }),
  )
  const lowerWingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.lowerWingMap,
      roughness: 0.78,
      metalness: 0.04,
    }),
  )
  const fuselageMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.fuselageMap,
      metalnessMap: textures.fuselageMetalnessMap,
      roughness: 0.62,
      metalness: 0.85,
    }),
  )
  const tailplaneMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.tailplaneMap,
      roughness: 0.78,
      metalness: 0.04,
    }),
  )
  const finMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: markings.upperColor,
      roughness: 0.80,
      metalness: 0.03,
    }),
  )
  const rudderMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.rudderMap,
      roughness: 0.76,
      metalness: 0.03,
    }),
  )
  const cowlingMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.cowlingMap,
      roughness: 0.34,
      metalness: 0.78,
    }),
  )
  const engineSteelMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#5a6068',
      roughness: 0.42,
      metalness: 0.84,
    }),
  )
  const gunmetalMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: RAF_COLORS.gunmetal,
      roughness: 0.46,
      metalness: 0.76,
    }),
  )
  const brassMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: RAF_COLORS.brass,
      roughness: 0.32,
      metalness: 0.86,
    }),
  )
  const propellerMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.propellerMap,
      roughness: 0.28,
      metalness: 0.14,
      transparent: true,
      opacity: 1,
    }),
  )
  const propellerBlurMat = registerMat(
    new THREE.MeshBasicMaterial({
      map: textures.propellerBlurMap,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const spruceMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.spruceMap,
      roughness: 0.44,
      metalness: 0.05,
    }),
  )
  const wireMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#2c3138',
      roughness: 0.38,
      metalness: 0.85,
    }),
  )
  const leatherMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.leatherMap,
      roughness: 0.74,
      metalness: 0.05,
    }),
  )
  const cockpitDarkMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#241e18',
      roughness: 0.92,
      metalness: 0.02,
    }),
  )
  const instrumentPanelMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: textures.instrumentPanelMap,
      roughness: 0.42,
      metalness: 0.16,
    }),
  )
  const glassMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: '#dceae8',
      roughness: 0.10,
      metalness: 0.16,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const rubberMat = registerMat(
    new THREE.MeshStandardMaterial({
      color: RAF_COLORS.rubber,
      roughness: 0.90,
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

  // Root container (local frame: +Y up, -Z forward, +X right, origin near CG)
  const root = new THREE.Group()
  root.name = 'sopwith_camel_f1'

  // =========================================================================
  // 1. FUSELAGE & ENGINE COWLING
  // =========================================================================
  const fuselage = new THREE.Group()
  fuselage.name = 'fuselage'
  root.add(fuselage)

  const fuselageGeom = registerGeo(
    createLoftedFuselageGeometry(FUSELAGE_STATIONS, high ? 28 : 16, {
      zFront: -0.34,
      zRear: 0.38,
      maxHalfWidth: 0.34,
    }),
  )
  const fuselageMesh = new THREE.Mesh(fuselageGeom, fuselageMat)
  fuselageMesh.name = 'fuselage_skin'
  fuselage.add(fuselageMesh)

  const engineCowling = new THREE.Group()
  engineCowling.name = 'engine_cowling'
  fuselage.add(engineCowling)

  const cowlingGeom = registerGeo(buildCowlingGeometry(high))
  const cowlingMesh = new THREE.Mesh(cowlingGeom, cowlingMat)
  cowlingMesh.name = 'cowling_shell'
  engineCowling.add(cowlingMesh)

  // Dark inner firewall bulkhead + lower exhaust vent chute merged into one draw call
  const firewallGeom = new THREE.CircleGeometry(0.42, high ? 20 : 12)
  firewallGeom.rotateY(Math.PI)
  firewallGeom.translate(0, 0, -1.43)
  const ventGeom = new THREE.BoxGeometry(0.28, 0.06, 0.22)
  ventGeom.translate(0, -0.435, -1.56)
  engineCowling.add(new THREE.Mesh(registerGeo(mergeBufferGeometries([firewallGeom, ventGeom])), cockpitDarkMat))

  // =========================================================================
  // 2. ROTARY ENGINE & PROPELLER ASSEMBLY (BREAKAWAY)
  // =========================================================================
  const propellerAssembly = new THREE.Group()
  propellerAssembly.name = 'breakaway_propeller_assembly'
  root.add(propellerAssembly)

  const rotaryEngine = new THREE.Group()
  rotaryEngine.name = 'rotary_engine'
  rotaryEngine.position.set(0, 0, -1.68)
  propellerAssembly.add(rotaryEngine)

  const rotaryGeom = registerGeo(buildClergetRotaryGeometry(high))
  const rotaryMesh = new THREE.Mesh(rotaryGeom, engineSteelMat)
  rotaryMesh.name = 'clerget_9b_cylinders'
  rotaryEngine.add(rotaryMesh)

  const propeller = new THREE.Group()
  propeller.name = 'propeller'
  propeller.position.set(0, 0, -1.96)
  propellerAssembly.add(propeller)

  const propellerBlades = new THREE.Group()
  propellerBlades.name = 'propeller_blades'
  // Rest blades slightly angled (~28 deg off horizontal) for dynamic parked silhouette
  propellerBlades.rotation.z = 0.48
  propeller.add(propellerBlades)

  const propWoodGeom = registerGeo(createWoodenPropellerGeometry(2.59, high))
  const propWoodMesh = new THREE.Mesh(propWoodGeom, propellerMat)
  propWoodMesh.name = 'propeller_wood_blades'
  propellerBlades.add(propWoodMesh)

  // Steel bolted hub flange plate & nose shaft nut
  const hubPlate = new THREE.CylinderGeometry(0.088, 0.092, 0.026, high ? 16 : 10)
  hubPlate.rotateX(Math.PI * 0.5)
  hubPlate.translate(0, 0, -0.064)
  const hubNut = new THREE.CylinderGeometry(0.032, 0.044, 0.045, 8)
  hubNut.rotateX(Math.PI * 0.5)
  hubNut.translate(0, 0, -0.086)
  const propHubGeom = registerGeo(mergeBufferGeometries([hubPlate, hubNut]))
  propellerBlades.add(new THREE.Mesh(propHubGeom, gunmetalMat))

  // Translucent spinning propeller blur disc
  const blurDiscGeom = registerGeo(new THREE.CircleGeometry(1.295, high ? 32 : 18))
  const propellerBlurDisc = new THREE.Mesh(blurDiscGeom, propellerBlurMat)
  propellerBlurDisc.name = 'propeller_blur_disc'
  propellerBlurDisc.visible = false
  propeller.add(propellerBlurDisc)

  // =========================================================================
  // 3. TWIN VICKERS GUNS, COCKPIT, INSTRUMENT PANEL & PILOT
  // =========================================================================
  const guns = new THREE.Group()
  guns.name = 'guns'
  fuselage.add(guns)

  const vickers = buildVickersGunsGeometry(high)
  guns.add(new THREE.Mesh(registerGeo(vickers.metal), gunmetalMat))
  guns.add(new THREE.Mesh(registerGeo(vickers.brass), brassMat))

  const cockpit = new THREE.Group()
  cockpit.name = 'cockpit'
  fuselage.add(cockpit)

  const coamingMesh = new THREE.Mesh(registerGeo(buildCockpitCoamingGeometry(high)), leatherMat)
  coamingMesh.name = 'leather_cockpit_coaming'
  cockpit.add(coamingMesh)

  const interior = buildCockpitInteriorGeometry(high)
  cockpit.add(new THREE.Mesh(registerGeo(interior.wood), spruceMat))
  cockpit.add(new THREE.Mesh(registerGeo(interior.darkTub), cockpitDarkMat))

  // WWI mahogany instrument panel mounted beneath front coaming and angled toward pilot
  const panelGeom = registerGeo(new THREE.PlaneGeometry(0.48, 0.21))
  const panelMesh = new THREE.Mesh(panelGeom, instrumentPanelMat)
  panelMesh.name = 'instrument_panel'
  panelMesh.position.set(0, 0.295, -0.285)
  panelMesh.rotation.x = -0.34
  cockpit.add(panelMesh)

  // Vintage framed Triplex windscreen seated cleanly ahead of cockpit coaming
  const screenGlassGeom = registerGeo(new THREE.PlaneGeometry(0.275, 0.140))
  const screenGlass = new THREE.Mesh(screenGlassGeom, glassMat)
  screenGlass.name = 'windscreen_glass'
  screenGlass.position.set(0, 0.540, -0.352)
  screenGlass.rotation.x = -0.52
  cockpit.add(screenGlass)

  const frameBars: THREE.BufferGeometry[] = []
  const topBar = new THREE.BoxGeometry(0.288, 0.010, 0.010)
  topBar.translate(0, 0.072, 0)
  const botBar = new THREE.BoxGeometry(0.304, 0.018, 0.016)
  botBar.translate(0, -0.074, 0)
  const lBar = new THREE.BoxGeometry(0.010, 0.152, 0.010)
  lBar.translate(-0.140, 0, 0)
  const rBar = new THREE.BoxGeometry(0.010, 0.152, 0.010)
  rBar.translate(0.140, 0, 0)
  frameBars.push(topBar, botBar, lBar, rBar)
  if (high) {
    // Upper corner gusset brackets & lower angled side braces seating the frame onto the gun hump
    for (const sx of [-1, 1]) {
      const corner = new THREE.BoxGeometry(0.024, 0.020, 0.012)
      corner.translate(sx * 0.130, 0.064, 0)
      frameBars.push(corner)

      const brace = new THREE.CylinderGeometry(0.004, 0.004, 0.115, 6)
      brace.rotateX(0.68)
      brace.translate(sx * 0.140, -0.025, 0.038)
      frameBars.push(brace)
    }
  }
  const screenFrameGeom = registerGeo(mergeBufferGeometries(frameBars))
  const screenFrame = new THREE.Mesh(screenFrameGeom, brassMat)
  screenFrame.position.copy(screenGlass.position)
  screenFrame.rotation.copy(screenGlass.rotation)
  cockpit.add(screenFrame)

  // Pilot figure + animated white silk scarf
  const pilotBuild = buildPilotMeshGroup(
    high,
    leatherMat,
    gunmetalMat,
    brassMat,
    markings.scarfColor ?? '#f5efe0',
  )
  for (const m of pilotBuild.extraMaterials) registerMat(m)
  for (const g of pilotBuild.extraGeometries) registerGeo(g)
  const pilot = pilotBuild.pilotGroup
  const scarf = pilotBuild.scarfGroup
  const scarfGeom = pilotBuild.scarfGeom
  const pilotRig = pilotBuild.pilotRig
  pilot.visible = includePilot
  cockpit.add(pilot)

  // =========================================================================
  // 4. WINGS, AILERONS, STRUTS & BRACING WIRES
  // =========================================================================
  const wings = new THREE.Group()
  wings.name = 'wings'
  root.add(wings)

  const fullSpan = 8.53
  const wingChord = 1.37
  const upperLeadZ = -1.52
  const lowerLeadZ = upperLeadZ + 0.46 // 0.46 m positive stagger -> -1.06 m
  const upperBaseY = 1.05
  const lowerRootX = 0.40
  const lowerBaseY = -0.39
  const lowerDihedralRad = 5 * DEG
  const tanLowerDihedral = Math.tan(lowerDihedralRad)

  const aileronInnerX = 2.22
  const aileronOuterX = 4.02
  const aileronSpan = aileronOuterX - aileronInnerX
  const aileronMidX = (aileronInnerX + aileronOuterX) * 0.5
  const aileronChord = 0.35

  const upperWing = new THREE.Group()
  upperWing.name = 'upper_wing'
  wings.add(upperWing)

  const upperWingGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -fullSpan * 0.5,
      xEnd: fullSpan * 0.5,
      fullSpan,
      leadingZ: upperLeadZ,
      chord: wingChord,
      baseY: upperBaseY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'both',
      centerCutout: { halfWidth: 0.48, depth: 0.32 },
      aileronCutout: { innerAbsX: aileronInnerX, outerAbsX: aileronOuterX, chordDepth: aileronChord },
      spanSegments: high ? 64 : 26,
      chordSegments: high ? 10 : 6,
      ribAmplitude: high ? 0.0055 : 0,
      ribCount: 26,
    }),
  )
  const upperWingMesh = new THREE.Mesh(upperWingGeom, upperWingMat)
  upperWingMesh.name = 'upper_wing_surface'
  upperWing.add(upperWingMesh)

  // Upper articulated ailerons
  const aileronUpperLeft = new THREE.Group()
  aileronUpperLeft.name = 'aileron_upper_left'
  aileronUpperLeft.position.set(-aileronMidX, upperBaseY + 0.015, upperLeadZ + wingChord - aileronChord)
  upperWing.add(aileronUpperLeft)

  const upperLeftAileronGeom = registerGeo(
    createHingedFlapGeometry({
      span: aileronSpan - 0.025,
      chord: aileronChord,
      hingeThickness: 0.068,
      parentXMin: -aileronOuterX,
      parentXMax: -aileronInnerX,
      parentFullSpan: fullSpan,
      parentChord: wingChord,
      taperSide: 'left',
      spanSegments: high ? 10 : 4,
    }),
  )
  aileronUpperLeft.add(new THREE.Mesh(upperLeftAileronGeom, upperWingMat))

  const aileronUpperRight = new THREE.Group()
  aileronUpperRight.name = 'aileron_upper_right'
  aileronUpperRight.position.set(aileronMidX, upperBaseY + 0.015, upperLeadZ + wingChord - aileronChord)
  upperWing.add(aileronUpperRight)

  const upperRightAileronGeom = registerGeo(
    createHingedFlapGeometry({
      span: aileronSpan - 0.025,
      chord: aileronChord,
      hingeThickness: 0.068,
      parentXMin: aileronInnerX,
      parentXMax: aileronOuterX,
      parentFullSpan: fullSpan,
      parentChord: wingChord,
      taperSide: 'right',
      spanSegments: high ? 10 : 4,
    }),
  )
  aileronUpperRight.add(new THREE.Mesh(upperRightAileronGeom, upperWingMat))

  // Breakaway wing bay logical groups (left & right lower wing + outboard structure)
  const leftWingBay = new THREE.Group()
  leftWingBay.name = 'breakaway_left_wing_bay'
  wings.add(leftWingBay)

  const rightWingBay = new THREE.Group()
  rightWingBay.name = 'breakaway_right_wing_bay'
  wings.add(rightWingBay)

  const lowerWingLeft = new THREE.Group()
  lowerWingLeft.name = 'lower_wing_left'
  leftWingBay.add(lowerWingLeft)

  const lowerLeftGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -fullSpan * 0.5,
      xEnd: -lowerRootX,
      fullSpan,
      leadingZ: lowerLeadZ,
      chord: wingChord,
      baseY: lowerBaseY,
      dihedralRootX: lowerRootX,
      dihedralRad: lowerDihedralRad,
      roundedTips: 'left',
      aileronCutout: { innerAbsX: aileronInnerX, outerAbsX: aileronOuterX, chordDepth: aileronChord },
      spanSegments: high ? 32 : 14,
      chordSegments: high ? 10 : 6,
      ribAmplitude: high ? 0.0055 : 0,
      ribCount: 26,
    }),
  )
  lowerWingLeft.add(new THREE.Mesh(lowerLeftGeom, lowerWingMat))

  const lowerWingRight = new THREE.Group()
  lowerWingRight.name = 'lower_wing_right'
  rightWingBay.add(lowerWingRight)

  const lowerRightGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: lowerRootX,
      xEnd: fullSpan * 0.5,
      fullSpan,
      leadingZ: lowerLeadZ,
      chord: wingChord,
      baseY: lowerBaseY,
      dihedralRootX: lowerRootX,
      dihedralRad: lowerDihedralRad,
      roundedTips: 'right',
      aileronCutout: { innerAbsX: aileronInnerX, outerAbsX: aileronOuterX, chordDepth: aileronChord },
      spanSegments: high ? 32 : 14,
      chordSegments: high ? 10 : 6,
      ribAmplitude: high ? 0.0055 : 0,
      ribCount: 26,
    }),
  )
  lowerWingRight.add(new THREE.Mesh(lowerRightGeom, lowerWingMat))

  // Lower articulated ailerons aligned with the 5° lower-wing dihedral
  const lowerAileronY = lowerBaseY + (aileronMidX - lowerRootX) * tanLowerDihedral + 0.015

  const lowerLeftAileronHolder = new THREE.Group()
  lowerLeftAileronHolder.position.set(-aileronMidX, lowerAileronY, lowerLeadZ + wingChord - aileronChord)
  lowerLeftAileronHolder.rotation.z = -lowerDihedralRad
  lowerWingLeft.add(lowerLeftAileronHolder)

  const aileronLowerLeft = new THREE.Group()
  aileronLowerLeft.name = 'aileron_lower_left'
  lowerLeftAileronHolder.add(aileronLowerLeft)
  const lowerLeftAileronGeom = registerGeo(
    createHingedFlapGeometry({
      span: aileronSpan - 0.025,
      chord: aileronChord,
      hingeThickness: 0.068,
      parentXMin: -aileronOuterX,
      parentXMax: -aileronInnerX,
      parentFullSpan: fullSpan,
      parentChord: wingChord,
      taperSide: 'left',
      spanSegments: high ? 10 : 4,
    }),
  )
  aileronLowerLeft.add(new THREE.Mesh(lowerLeftAileronGeom, lowerWingMat))

  const lowerRightAileronHolder = new THREE.Group()
  lowerRightAileronHolder.position.set(aileronMidX, lowerAileronY, lowerLeadZ + wingChord - aileronChord)
  lowerRightAileronHolder.rotation.z = lowerDihedralRad
  lowerWingRight.add(lowerRightAileronHolder)

  const aileronLowerRight = new THREE.Group()
  aileronLowerRight.name = 'aileron_lower_right'
  lowerRightAileronHolder.add(aileronLowerRight)
  const lowerRightAileronGeom = registerGeo(
    createHingedFlapGeometry({
      span: aileronSpan - 0.025,
      chord: aileronChord,
      hingeThickness: 0.068,
      parentXMin: aileronInnerX,
      parentXMax: aileronOuterX,
      parentFullSpan: fullSpan,
      parentChord: wingChord,
      taperSide: 'right',
      spanSegments: high ? 10 : 4,
    }),
  )
  aileronLowerRight.add(new THREE.Mesh(lowerRightAileronGeom, lowerWingMat))

  // Interplane struts, cabane struts, steel end sockets, and structural bracing wires
  const strutsAndWires = new THREE.Group()
  strutsAndWires.name = 'struts_and_wires'
  wings.add(strutsAndWires)

  const strutParts: THREE.BufferGeometry[] = []
  const socketParts: THREE.BufferGeometry[] = []
  const wireSegments: Array<readonly [THREE.Vector3, THREE.Vector3]> = []

  const strutX = 2.52
  const lowerStrutY = lowerBaseY + (strutX - lowerRootX) * tanLowerDihedral + 0.03
  const upperStrutY = upperBaseY - 0.005
  const frontUpperZ = upperLeadZ + 0.27 // front spar ~20% chord (-1.25)
  const rearUpperZ = upperLeadZ + 0.94  // rear spar ~68% chord (-0.58)
  const frontLowerZ = lowerLeadZ + 0.27 // (-0.79)
  const rearLowerZ = lowerLeadZ + 0.94  // (-0.12)

  const addSocket = (pos: THREE.Vector3, yOffset: number) => {
    if (!high) return
    const sock = new THREE.BoxGeometry(0.040, 0.022, 0.076)
    sock.translate(pos.x, pos.y + yOffset, pos.z)
    socketParts.push(sock)
  }

  for (const side of [-1, 1]) {
    const sx = side * strutX
    const pLowFront = new THREE.Vector3(sx, lowerStrutY, frontLowerZ)
    const pUpFront = new THREE.Vector3(sx, upperStrutY, frontUpperZ)
    const pLowRear = new THREE.Vector3(sx, lowerStrutY, rearLowerZ)
    const pUpRear = new THREE.Vector3(sx, upperStrutY, rearUpperZ)

    // Interplane struts (varnished spruce airfoil section)
    strutParts.push(
      createStreamlinedStrutGeometry(pLowFront, pUpFront, 0.088, 0.032, high ? 10 : 6),
      createStreamlinedStrutGeometry(pLowRear, pUpRear, 0.088, 0.032, high ? 10 : 6),
    )
    addSocket(pLowFront, 0.014)
    addSocket(pUpFront, -0.018)
    addSocket(pLowRear, 0.014)
    addSocket(pUpRear, -0.018)

    // Cabane struts connecting fuselage upper longerons to upper wing center section
    const pCabLowFront = new THREE.Vector3(side * 0.405, 0.255, frontUpperZ - 0.01)
    const pCabUpFront = new THREE.Vector3(side * 0.50, upperStrutY, frontUpperZ)
    const pCabLowRear = new THREE.Vector3(side * 0.40, 0.255, rearUpperZ + 0.02)
    const pCabUpRear = new THREE.Vector3(side * 0.50, upperStrutY, rearUpperZ)

    strutParts.push(
      createStreamlinedStrutGeometry(pCabLowFront, pCabUpFront, 0.068, 0.026, high ? 8 : 5),
      createStreamlinedStrutGeometry(pCabLowRear, pCabUpRear, 0.068, 0.026, high ? 8 : 5),
    )
    addSocket(pCabUpFront, -0.018)
    addSocket(pCabUpRear, -0.018)

    // Lower wing root anchor points for flying wires
    const pRootLowFront = new THREE.Vector3(side * 0.42, lowerBaseY + 0.02, frontLowerZ)
    const pRootLowRear = new THREE.Vector3(side * 0.42, lowerBaseY + 0.02, rearLowerZ)

    // Flying wires (lower fuselage root -> upper interplane strut sockets)
    wireSegments.push([pRootLowFront, pUpFront], [pRootLowRear, pUpRear])
    // Landing wires (upper cabane sockets -> lower interplane strut sockets)
    wireSegments.push([pCabUpFront, pLowFront], [pCabUpRear, pLowRear])

    if (high) {
      // Double-flying front wires (authentic Camel paired Rafwires!) & incidence X-bracing
      const offset = new THREE.Vector3(0, 0, 0.035)
      wireSegments.push(
        [pRootLowFront.clone().add(offset), pUpFront.clone().add(offset)],
        // Incidence X-wires between front and rear interplane struts
        [pLowFront, pUpRear],
        [pLowRear, pUpFront],
        // Cabane side X-bracing
        [pCabLowFront, pCabUpRear],
        [pCabLowRear, pCabUpFront],
      )
    }
  }

  // Front cabane cross-bracing X-wires
  if (high) {
    wireSegments.push(
      [new THREE.Vector3(-0.405, 0.255, frontUpperZ - 0.01), new THREE.Vector3(0.50, upperStrutY, frontUpperZ)],
      [new THREE.Vector3(0.405, 0.255, frontUpperZ - 0.01), new THREE.Vector3(-0.50, upperStrutY, frontUpperZ)],
    )
  }

  // Tailplane bracing wires (fin tip -> tailplane spars, lower stern -> tailplane)
  wireSegments.push(
    [new THREE.Vector3(0, 0.90, 2.98), new THREE.Vector3(-0.88, 0.21, 2.84)],
    [new THREE.Vector3(0, 0.90, 2.98), new THREE.Vector3(0.88, 0.21, 2.84)],
    [new THREE.Vector3(0, -0.08, 2.92), new THREE.Vector3(-0.82, 0.19, 2.82)],
    [new THREE.Vector3(0, -0.08, 2.92), new THREE.Vector3(0.82, 0.19, 2.82)],
  )

  const strutsGeom = registerGeo(mergeBufferGeometries(strutParts))
  const strutsMesh = new THREE.Mesh(strutsGeom, spruceMat)
  strutsMesh.name = 'wing_and_cabane_struts'
  strutsAndWires.add(strutsMesh)

  if (socketParts.length > 0) {
    const socketsGeom = registerGeo(mergeBufferGeometries(socketParts))
    strutsAndWires.add(new THREE.Mesh(socketsGeom, gunmetalMat))
  }

  const wiresGeom = registerGeo(createRiggingWiresGeometry(wireSegments, high ? 0.0044 : 0.0052))
  const wiresMesh = new THREE.Mesh(wiresGeom, wireMat)
  wiresMesh.name = 'structural_bracing_wires'
  strutsAndWires.add(wiresMesh)

  // =========================================================================
  // 5. TAIL UNIT (HORIZONTAL STABILIZER, ELEVATORS, VERTICAL FIN, RUDDER)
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

  const tailSpan = 2.44
  const tailLeadZ = 2.38
  const tailChord = 0.60
  const tailY = 0.20

  const tailplaneGeom = registerGeo(
    createAirfoilWingGeometry({
      xStart: -tailSpan * 0.5,
      xEnd: tailSpan * 0.5,
      fullSpan: tailSpan,
      leadingZ: tailLeadZ,
      chord: tailChord,
      baseY: tailY,
      dihedralRootX: 0,
      dihedralRad: 0,
      roundedTips: 'both',
      tipLength: 0.42,
      thicknessRatio: 0.068,
      spanSegments: high ? 24 : 12,
      chordSegments: high ? 6 : 4,
      ribAmplitude: high ? 0.003 : 0,
      ribCount: 10,
    }),
  )
  horizontalStabilizer.add(new THREE.Mesh(tailplaneGeom, tailplaneMat))

  // Divided left & right elevators (notched around rudder hinge post)
  const elevatorChord = 0.46
  const elevatorSpan = 1.12
  const elevatorMidX = 0.66

  const elevatorLeft = new THREE.Group()
  elevatorLeft.name = 'elevator_left'
  elevatorLeft.position.set(-elevatorMidX, tailY + 0.008, tailLeadZ + tailChord)
  tail.add(elevatorLeft)

  const elevLeftGeom = registerGeo(
    createHingedFlapGeometry({
      span: elevatorSpan,
      chord: elevatorChord,
      hingeThickness: 0.048,
      parentXMin: -1.22,
      parentXMax: -0.10,
      parentFullSpan: tailSpan,
      parentChord: tailChord + elevatorChord,
      taperSide: 'left',
      spanSegments: high ? 10 : 5,
    }),
  )
  elevatorLeft.add(new THREE.Mesh(elevLeftGeom, tailplaneMat))

  const elevatorRight = new THREE.Group()
  elevatorRight.name = 'elevator_right'
  elevatorRight.position.set(elevatorMidX, tailY + 0.008, tailLeadZ + tailChord)
  tail.add(elevatorRight)

  const elevRightGeom = registerGeo(
    createHingedFlapGeometry({
      span: elevatorSpan,
      chord: elevatorChord,
      hingeThickness: 0.048,
      parentXMin: 0.10,
      parentXMax: 1.22,
      parentFullSpan: tailSpan,
      parentChord: tailChord + elevatorChord,
      taperSide: 'right',
      spanSegments: high ? 10 : 5,
    }),
  )
  elevatorRight.add(new THREE.Mesh(elevRightGeom, tailplaneMat))

  // Triangular swept Sopwith dorsal vertical fin
  const verticalFin = new THREE.Group()
  verticalFin.name = 'vertical_fin'
  tail.add(verticalFin)

  const finContour = [
    { z: 2.16, y: 0.27 },
    { z: 2.52, y: 0.56 },
    { z: 2.82, y: 0.84 },
    { z: 3.04, y: 0.96 },
    { z: 3.04, y: 0.22 },
  ]
  const finGeom = registerGeo(createVerticalTailSurfaceGeometry(finContour, 0.026))
  verticalFin.add(new THREE.Mesh(finGeom, finMat))

  // Iconic rounded Sopwith comma/teardrop rudder (local Z=0 is sternpost hinge at world z=3.04)
  const rudder = new THREE.Group()
  rudder.name = 'rudder'
  rudder.position.set(0, 0, 3.04)
  tail.add(rudder)

  const rudderContour = [
    { z: 0.00, y: 0.96 },
    { z: 0.08, y: 1.09 },
    { z: 0.24, y: 1.15 },
    { z: 0.42, y: 1.10 },
    { z: 0.56, y: 0.92 },
    { z: 0.63, y: 0.62 }, // Trailing edge reaches world z = 3.04 + 0.63 = 3.67 m (exact 5.72 m overall length)
    { z: 0.61, y: 0.30 },
    { z: 0.52, y: 0.05 },
    { z: 0.34, y: -0.07 },
    { z: 0.12, y: -0.09 },
    { z: 0.00, y: -0.08 },
  ]
  const rudderGeom = registerGeo(createVerticalTailSurfaceGeometry(rudderContour, 0.028))
  rudder.add(new THREE.Mesh(rudderGeom, rudderMat))

  // =========================================================================
  // 6. LANDING GEAR (V-STRUTS, AXLE, PALMER 700x75 WHEELS) & TAIL SKID
  // =========================================================================
  const undercarriage = new THREE.Group()
  undercarriage.name = 'breakaway_undercarriage'
  root.add(undercarriage)

  const landingGear = new THREE.Group()
  landingGear.name = 'landing_gear'
  undercarriage.add(landingGear)

  const axleY = -1.04
  const axleZ = -1.20
  const halfTrack = 0.71
  const gearStrutParts: THREE.BufferGeometry[] = []
  const gearMetalParts: THREE.BufferGeometry[] = []
  const gearWireSegs: Array<readonly [THREE.Vector3, THREE.Vector3]> = []

  for (const side of [-1, 1]) {
    const pFrontTop = new THREE.Vector3(side * 0.39, -0.40, -1.32)
    const pRearTop = new THREE.Vector3(side * 0.38, -0.40, -0.66)
    const pApex = new THREE.Vector3(side * 0.58, axleY, axleZ)

    gearStrutParts.push(
      createStreamlinedStrutGeometry(pFrontTop, pApex, 0.086, 0.034, high ? 10 : 6),
      createStreamlinedStrutGeometry(pRearTop, pApex, 0.086, 0.034, high ? 10 : 6),
    )

    // Bungee shock-cord wrap & axle joint boot at V-apex
    const bungee = new THREE.CylinderGeometry(0.052, 0.052, 0.11, high ? 10 : 6)
    bungee.rotateX(Math.PI * 0.5)
    bungee.translate(pApex.x, pApex.y, pApex.z)
    gearMetalParts.push(bungee)
  }

  // Front V-strut cross-bracing wires
  gearWireSegs.push(
    [new THREE.Vector3(-0.39, -0.40, -1.32), new THREE.Vector3(0.58, axleY, axleZ)],
    [new THREE.Vector3(0.39, -0.40, -1.32), new THREE.Vector3(-0.58, axleY, axleZ)],
  )

  // Main streamlined axle fairing + twin steel spreader bars
  const axleBar = new THREE.CylinderGeometry(0.026, 0.026, halfTrack * 2 + 0.04, high ? 10 : 6)
  axleBar.rotateZ(Math.PI * 0.5)
  axleBar.translate(0, axleY, axleZ)
  gearMetalParts.push(axleBar)

  const spreaderFront = new THREE.CylinderGeometry(0.018, 0.018, 1.16, 8)
  spreaderFront.rotateZ(Math.PI * 0.5)
  spreaderFront.translate(0, axleY - 0.01, axleZ - 0.06)
  gearMetalParts.push(spreaderFront)

  const spreaderRear = new THREE.CylinderGeometry(0.018, 0.018, 1.16, 8)
  spreaderRear.rotateZ(Math.PI * 0.5)
  spreaderRear.translate(0, axleY - 0.01, axleZ + 0.06)
  gearMetalParts.push(spreaderRear)

  landingGear.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(gearStrutParts)), spruceMat))
  landingGear.add(new THREE.Mesh(registerGeo(mergeBufferGeometries(gearMetalParts)), gunmetalMat))
  landingGear.add(new THREE.Mesh(registerGeo(createRiggingWiresGeometry(gearWireSegs, 0.005)), wireMat))

  const wheelLeft = buildCoveredWheelGroup('wheel_left', high, rubberMat, wheelCoverMat, gunmetalMat, ownedGeometries)
  wheelLeft.position.set(-halfTrack, axleY, axleZ)
  landingGear.add(wheelLeft)

  const wheelRight = buildCoveredWheelGroup('wheel_right', high, rubberMat, wheelCoverMat, gunmetalMat, ownedGeometries)
  wheelRight.position.set(halfTrack, axleY, axleZ)
  landingGear.add(wheelRight)

  // Ash-wood tail skid with steel ground shoe
  const tailSkid = new THREE.Group()
  tailSkid.name = 'tail_skid'
  tailSection.add(tailSkid)

  const skidBeam = createStreamlinedStrutGeometry(
    new THREE.Vector3(0, -0.14, 2.52),
    new THREE.Vector3(0, -0.58, 3.00),
    0.056,
    0.032,
    high ? 8 : 5,
  )
  const skidPylon = createStreamlinedStrutGeometry(
    new THREE.Vector3(0, -0.13, 2.74),
    new THREE.Vector3(0, -0.34, 2.74),
    0.044,
    0.026,
    6,
  )
  tailSkid.add(new THREE.Mesh(registerGeo(mergeBufferGeometries([skidBeam, skidPylon])), spruceMat))

  const skidShoe = registerGeo(new THREE.BoxGeometry(0.045, 0.035, 0.11))
  skidShoe.rotateX(-0.35)
  skidShoe.translate(0, -0.585, 3.01)
  tailSkid.add(new THREE.Mesh(skidShoe, gunmetalMat))

  // Apply shadow flags cleanly across all opaque meshes (skip blur disc)
  root.traverse(obj => {
    if (obj instanceof THREE.Mesh && obj !== propellerBlurDisc) {
      obj.castShadow = castShadow
      obj.receiveShadow = receiveShadow
    }
  })

  // =========================================================================
  // 7. NAMED ATTACHMENT POINTS (GUNS, CAMERAS, GROUND CONTACTS, EXHAUST)
  // =========================================================================
  const makeAnchor = (name: string, x: number, y: number, z: number): THREE.Object3D => {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.set(x, y, z)
    root.add(anchor)
    return anchor
  }

  const attachments: AircraftAttachmentPoints = {
    gunMuzzles: {
      left: makeAnchor('attach_gun_muzzle_left', -0.125, 0.515, -1.51),
      right: makeAnchor('attach_gun_muzzle_right', 0.125, 0.515, -1.51),
    },
    cameras: {
      chase: makeAnchor('attach_camera_chase', 0, 1.55, 6.2),
      cockpit: makeAnchor('attach_camera_cockpit', 0, 0.68, 0.18),
      frontQuarter: makeAnchor('attach_camera_front_quarter', 4.6, 1.4, -4.8),
    },
    groundContacts: {
      leftWheel: makeAnchor('attach_contact_wheel_left', -halfTrack, -1.39, axleZ),
      rightWheel: makeAnchor('attach_contact_wheel_right', halfTrack, -1.39, axleZ),
      tailSkid: makeAnchor('attach_contact_tail_skid', 0, -0.60, 3.02),
    },
    engineExhaust: makeAnchor('attach_engine_exhaust', 0, -0.45, -1.58),
    // D04 anchors sit on the D03 cowl side / fuel tank side surfaces, clear of the sightline.
    engineCowl: {
      left: makeAnchor('attach_engine_cowl_left', -0.455, -0.04, -1.54),
      right: makeAnchor('attach_engine_cowl_right', 0.455, -0.04, -1.54),
    },
    fuelTank: {
      left: makeAnchor('attach_fuel_tank_left', -0.432, 0.08, -0.35),
      right: makeAnchor('attach_fuel_tank_right', 0.432, 0.08, -0.35),
      vent: makeAnchor('attach_fuel_tank_vent', 0, 0.43, 0.72),
    },
    gunsight: {
      rear: makeAnchor('attach_gunsight_rear', 0, 0.6789, -0.50),
      front: makeAnchor('attach_gunsight_front', 0, 0.6781, -1.00),
    },
  }

  // =========================================================================
  // 8. ANIMATION STATE, CONTROL DEFLECTION LIMITS & RUNTIME UPDATE
  // =========================================================================
  const animationState: AircraftAnimationState = {
    propellerRadPerSec: 0,
    aileron: 0,
    elevator: 0,
    rudder: 0,
    airspeedMps: 4,
  }

  const limits = SOPWITH_CAMEL_F1_SPEC.controlLimits
  let elapsedSeconds = 0
  let disposed = false

  // Cache resting scarf vertex positions for deterministic wave deformation
  const scarfPosAttr = scarfGeom.getAttribute('position') as THREE.BufferAttribute
  const scarfBasePositions = new Float32Array(scarfPosAttr.array.length)
  scarfBasePositions.set(scarfPosAttr.array as Float32Array)

  function applyControlSurfaces(): void {
    const aileronAngle = animationState.aileron * limits.aileronMaxRad
    // +1 rolls right: right aileron trailing edge goes UP (+X rotation lifts +Z trailing edge? Check right-hand rule around +X:
    // +X thumb right -> fingers curl +Y toward +Z -> rotating +Z by +angle moves +Z DOWN (-Y)!
    // So NEGATIVE X rotation lifts the +Z trailing edge UP, POSITIVE X rotation lowers +Z trailing edge DOWN!)
    aileronUpperRight.rotation.x = -aileronAngle
    aileronLowerRight.rotation.x = -aileronAngle
    aileronUpperLeft.rotation.x = aileronAngle
    aileronLowerLeft.rotation.x = aileronAngle

    // +1 elevator pitches nose UP -> elevator trailing edge (+Z) moves UP -> negative X rotation
    const elevatorAngle = -animationState.elevator * limits.elevatorMaxRad
    elevatorLeft.rotation.x = elevatorAngle
    elevatorRight.rotation.x = elevatorAngle

    // +1 rudder yaws RIGHT -> rudder trailing edge (+Z) swings RIGHT (+X) -> positive Y rotation
    // Check right-hand rule around +Y: thumb up -> fingers curl +Z toward +X! So +Y rotation moves +Z to +X (right)!
    rudder.rotation.y = animationState.rudder * limits.rudderMaxRad
  }

  function applyPropellerVisualBlend(): void {
    const speed = Math.abs(animationState.propellerRadPerSec)
    // Smooth crossfade from stationary mahogany blades to spinning translucent blur disc
    const blurAlpha = THREE.MathUtils.clamp((speed - 14) / 48, 0, 1)
    propellerBlurDisc.visible = blurAlpha > 0.01
    propellerBlurMat.opacity = blurAlpha * 0.92
    propellerMat.opacity = THREE.MathUtils.lerp(1, 0.24, blurAlpha)
  }

  function updateScarf(timeSec: number): void {
    const wind = Math.max(0, animationState.airspeedMps) + Math.abs(animationState.propellerRadPerSec) * 0.22
    const intensity = THREE.MathUtils.clamp(wind / 38, 0.14, 1.35)
    const freq = 5.5 + intensity * 14.0
    const ampY = 0.016 + intensity * 0.042
    const ampX = 0.012 + intensity * 0.036

    const arr = scarfPosAttr.array as Float32Array
    const count = scarfPosAttr.count
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      const bx = scarfBasePositions[i3]!
      const by = scarfBasePositions[i3 + 1]!
      const bz = scarfBasePositions[i3 + 2]!
      const t = THREE.MathUtils.clamp(bz / 0.76, 0, 1)
      const env = t * t // pinned firmly at neck (t=0), flutters toward trailing tip (t=1)
      const wave1 = Math.sin(t * 7.5 - timeSec * freq)
      const wave2 = Math.cos(t * 11.2 - timeSec * (freq * 1.35))
      // Droop slightly when airflow is calm, lift into crisp horizontal stream when engine runs
      const droop = THREE.MathUtils.lerp(-0.14, 0.03, THREE.MathUtils.clamp(wind / 25, 0, 1)) * env
      arr[i3] = bx + (wave1 * 0.7 + wave2 * 0.3) * ampX * env + 0.04 * env
      arr[i3 + 1] = by + droop + wave2 * ampY * env
      arr[i3 + 2] = bz
    }
    scarfPosAttr.needsUpdate = true
    scarfGeom.computeVertexNormals()
  }

  function setAnimationState(partial: Partial<AircraftAnimationState>): void {
    if (partial.propellerRadPerSec !== undefined && Number.isFinite(partial.propellerRadPerSec)) {
      animationState.propellerRadPerSec = THREE.MathUtils.clamp(partial.propellerRadPerSec, -220, 220)
    }
    if (partial.aileron !== undefined && Number.isFinite(partial.aileron)) {
      animationState.aileron = THREE.MathUtils.clamp(partial.aileron, -1, 1)
    }
    if (partial.elevator !== undefined && Number.isFinite(partial.elevator)) {
      animationState.elevator = THREE.MathUtils.clamp(partial.elevator, -1, 1)
    }
    if (partial.rudder !== undefined && Number.isFinite(partial.rudder)) {
      animationState.rudder = THREE.MathUtils.clamp(partial.rudder, -1, 1)
    }
    if (partial.airspeedMps !== undefined && Number.isFinite(partial.airspeedMps)) {
      animationState.airspeedMps = THREE.MathUtils.clamp(partial.airspeedMps, 0, 120)
    }
    applyControlSurfaces()
    applyPropellerVisualBlend()
  }

  function update(deltaSeconds: number): void {
    if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return
    const dt = Math.min(deltaSeconds, 0.1)
    elapsedSeconds += dt

    if (animationState.propellerRadPerSec !== 0) {
      // Clerget 9B rotary engine spins clockwise viewed from the cockpit (negative Z right-hand rotation)
      const deltaAngle = animationState.propellerRadPerSec * dt
      propellerBlades.rotation.z += deltaAngle
      rotaryEngine.rotation.z += deltaAngle
      propellerBlurDisc.rotation.z += deltaAngle * 0.43
    }

    if (includePilot) {
      updateScarf(elapsedSeconds)
    }
  }

  function setWireframe(enabled: boolean): void {
    for (const mat of ownedMaterials) {
      if ('wireframe' in mat && mat !== propellerBlurMat) {
        ;(mat as THREE.MeshStandardMaterial).wireframe = enabled
      }
    }
  }

  function getStats(): AircraftStats {
    const uniqueGeoms = new Set<THREE.BufferGeometry>()
    const uniqueMats = new Set<THREE.Material>()
    let triangles = 0
    let vertices = 0
    let meshCount = 0
    let visibleMeshes = 0

    root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        meshCount += 1
        if (obj.visible) visibleMeshes += 1
        const g = obj.geometry as THREE.BufferGeometry
        uniqueGeoms.add(g)
        const pos = g.getAttribute('position')
        if (pos) {
          vertices += pos.count
          triangles += g.index ? g.index.count / 3 : pos.count / 3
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
      detailLevel,
      triangles: Math.round(triangles),
      vertices,
      meshCount,
      estimatedDrawCalls: visibleMeshes,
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
    for (const g of ownedGeometries) {
      g.dispose()
    }
    for (const m of ownedMaterials) {
      m.dispose()
    }
    textures.dispose()
  }

  // Initialize resting scarf and control surfaces
  applyControlSurfaces()
  applyPropellerVisualBlend()
  if (includePilot) {
    updateScarf(0)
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
    wheelLeft,
    wheelRight,
    tailSkid,
    guns,
    cockpit,
    pilot,
    scarf,
    pilotRig,
    breakaway: {
      leftWingBay,
      rightWingBay,
      tailSection,
      undercarriage,
      propellerAssembly,
    },
  }

  function setCockpitInstruments(state: CockpitInstrumentsState): void {
    if (disposed) return
    textures.updateInstrumentPanel(state)
  }

  return {
    spec: SOPWITH_CAMEL_F1_SPEC,
    detailLevel,
    markings,
    root,
    quaternion: root.quaternion,
    components,
    attachments,
    animationState,
    setAnimationState,
    setCockpitInstruments,
    update,
    setWireframe,
    getStats,
    dispose,
  }
}

/** Reusable AircraftFactory implementation for the Sopwith Camel F.1. */
export const sopwithCamelFactory: AircraftFactory = {
  spec: SOPWITH_CAMEL_F1_SPEC,
  create: createSopwithCamel,
}
