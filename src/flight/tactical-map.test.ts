import { Quaternion } from 'three'
import { expect, test } from 'vitest'
import {
  BRIEFING_MAP_BOUNDS,
  BRIEFING_MAP_FRAME,
  BRIEFING_MAP_GEOMETRY,
  deriveSectorMapProjection,
  projectBoundsToMap,
  projectMetersToMap,
  projectWorldToMap,
} from '../campaign/presentation/briefing-map'
import { getWesternFrontWorldSpec, WESTERN_FRONT_AIRFIELD } from '../world/terrain'
import {
  bearingAndDistance,
  buildTacticalMapSnapshot,
  cardinalDirection,
  clampPointToFrame,
  headingDegreesFromOrientation,
  parseMissionPhaseFromGuidance,
  recommendMapCoverage,
  type TacticalAircraftInput,
  type TacticalMapInput,
} from './tactical-map-model'

function quatFromYaw(yawRad: number) {
  const q = new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 }, yawRad)
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}

function makeAircraft(
  overrides: Partial<TacticalAircraftInput> & Pick<TacticalAircraftInput, 'role' | 'id'>,
): TacticalAircraftInput {
  return {
    present: true,
    position: { x: 0, y: 150, z: 0 },
    orientation: quatFromYaw(0),
    speed: 40,
    destroyed: false,
    status: 'Airborne',
    returningLabel: null,
    ...overrides,
  }
}

function makeBaseInput(overrides: Partial<TacticalMapInput> = {}): TacticalMapInput {
  return {
    mission: 'intercept',
    sectorLabel: 'Picardy',
    homeAirfieldLabel: 'Vert Galant',
    homePosition: { x: 0, z: 0 },
    patrolCenterZ: -850,
    patrolRadiusMeters: BRIEFING_MAP_GEOMETRY.patrolRadiusMeters,
    defenceRadiusMeters: BRIEFING_MAP_GEOMETRY.defenceRadiusMeters,
    captureLineZ: BRIEFING_MAP_GEOMETRY.captureLineZ,
    stopped: false,
    atBase: false,
    grounded: false,
    patrolVisited: false,
    guidanceText: 'Intercept · 175 s · Dr.I 1 · 003° · 1412 m',
    tick: 300,
    targetId: null,
    contacts: [],
    aircraft: {
      player: makeAircraft({ role: 'player', id: 'camel-1', position: { x: 0, y: 120, z: 210 } }),
      wingman: makeAircraft({
        role: 'wingman',
        id: 'camel-2',
        position: { x: -150, y: 170, z: 350 },
        status: 'Forming up',
      }),
      enemyLead: makeAircraft({
        role: 'enemyLead',
        id: 'dr1-1',
        position: { x: 80, y: 240, z: -1200 },
        orientation: quatFromYaw(Math.PI),
      }),
      enemyWing: makeAircraft({
        role: 'enemyWing',
        id: 'dr1-2',
        position: { x: 140, y: 240, z: -1250 },
        orientation: quatFromYaw(Math.PI),
      }),
    },
    ...overrides,
  }
}

test('reuses exact briefing map isotropic projection for Vert Galant strip and apron', () => {
  const runway = projectBoundsToMap(WESTERN_FRONT_AIRFIELD.runwayBounds)
  const apron = projectBoundsToMap(WESTERN_FRONT_AIRFIELD.serviceZoneBounds)
  const origin = projectWorldToMap(0, 0)
  const north = projectWorldToMap(0, -1000)
  const kmPx = projectMetersToMap(BRIEFING_MAP_FRAME.scaleBarMeters)

  expect(origin.y - north.y).toBeCloseTo(kmPx, 6)
  expect(apron.x + apron.width).toBeCloseTo(runway.x, 6)
  expect(kmPx).toBe(200)
})

test('headingDegreesFromOrientation and cardinalDirection match world axes (-Z north, +X east)', () => {
  expect(headingDegreesFromOrientation(quatFromYaw(0))).toBe(0)
  expect(cardinalDirection(0)).toBe('N')

  expect(headingDegreesFromOrientation(quatFromYaw(-Math.PI / 2))).toBe(90)
  expect(cardinalDirection(90)).toBe('E')

  expect(headingDegreesFromOrientation(quatFromYaw(Math.PI))).toBe(180)
  expect(cardinalDirection(180)).toBe('S')

  expect(headingDegreesFromOrientation(quatFromYaw(Math.PI / 2))).toBe(270)
  expect(cardinalDirection(270)).toBe('W')

  // Banked slightly while flying north keeps north heading
  const banked = new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 }, 0)
  banked.multiply(new Quaternion().setFromAxisAngle({ x: 0, y: 0, z: 1 }, 0.45))
  expect(headingDegreesFromOrientation({ x: banked.x, y: banked.y, z: banked.z, w: banked.w })).toBe(0)
})

test('bearingAndDistance resolves compass bearing and horizontal distance accurately', () => {
  expect(bearingAndDistance(0, 200, 0, 0)).toEqual({ bearingDeg: 0, distanceMeters: 200 })
  expect(bearingAndDistance(0, 0, 300, 400)).toEqual({ bearingDeg: 143, distanceMeters: 500 })
  expect(bearingAndDistance(100, 0, 0, 0)).toEqual({ bearingDeg: 270, distanceMeters: 100 })
})

test('clampPointToFrame keeps out-of-bounds positions pinned inside neatline border', () => {
  const inside = clampPointToFrame(projectWorldToMap(0, 0), 18)
  expect(inside.clamped).toBe(false)

  const farNorth = clampPointToFrame(projectWorldToMap(0, BRIEFING_MAP_BOUNDS.minZ - 900), 18)
  expect(farNorth.clamped).toBe(true)
  expect(farNorth.point.y).toBe(BRIEFING_MAP_FRAME.innerY + 18)

  const farEast = clampPointToFrame(projectWorldToMap(BRIEFING_MAP_BOUNDS.maxX + 600, 0), 18)
  expect(farEast.clamped).toBe(true)
  expect(farEast.point.x).toBe(BRIEFING_MAP_FRAME.innerX + BRIEFING_MAP_FRAME.innerWidth - 18)
})

test('parseMissionPhaseFromGuidance keeps timers and visited state without leaking enemy info', () => {
  expect(
    parseMissionPhaseFromGuidance('intercept', undefined, 'Intercept · 172 s · Dr.I 1 · 004° · 1400 m'),
  ).toEqual({ timerSeconds: 172, patrolVisited: false })

  expect(
    parseMissionPhaseFromGuidance('defence', undefined, 'Defend · 84 s · Base 180° · 210 m'),
  ).toEqual({ timerSeconds: 84, patrolVisited: false })

  expect(
    parseMissionPhaseFromGuidance('patrol', undefined, 'Patrol point 000° · 1060 m'),
  ).toEqual({ timerSeconds: null, patrolVisited: false })

  expect(
    parseMissionPhaseFromGuidance('patrol', undefined, 'Clear patrol · Dr.I 1 · 010° · 400 m'),
  ).toEqual({ timerSeconds: null, patrolVisited: true })

  expect(
    parseMissionPhaseFromGuidance('patrol', 'completed', 'completed · Vert Galant 180° · 600 m'),
  ).toEqual({ timerSeconds: null, patrolVisited: true })
})

test('unspotted hostiles are excluded from snapshot including Dr.I 1 during Interception', () => {
  const snapshot = buildTacticalMapSnapshot(makeBaseInput({ contacts: [] }))
  expect(snapshot.hostiles).toEqual([])
  expect(snapshot.interceptTargetSpotted).toBe(false)
  expect(JSON.stringify(snapshot)).not.toContain('dr1-1')
  expect(JSON.stringify(snapshot)).not.toContain('-1200')
})

test('spotted Dr.I 1 is identified as intercept target while unspotted Dr.I 2 stays hidden', () => {
  const snapshot = buildTacticalMapSnapshot(
    makeBaseInput({
      targetId: 'dr1-1',
      contacts: [{ role: 'enemyLead', id: 'dr1-1', friendly: false, range: 620 }],
    }),
  )
  expect(snapshot.interceptTargetSpotted).toBe(true)
  expect(snapshot.hostiles).toHaveLength(1)
  expect(snapshot.hostiles[0]).toMatchObject({
    role: 'enemyLead',
    id: 'dr1-1',
    label: 'Dr.I 1',
    x: 80,
    z: -1200,
    rangeMeters: 620,
    isInterceptTarget: true,
    isSelectedTarget: true,
  })
})

test('destroyed or unspotted hostiles are never exposed even if accidentally listed in contacts', () => {
  const base = makeBaseInput({
    mission: 'defence',
    contacts: [{ role: 'enemyLead', id: 'dr1-1', friendly: false, range: 400 }],
  })
  const destroyedInput: TacticalMapInput = {
    ...base,
    aircraft: {
      ...base.aircraft,
      enemyLead: { ...base.aircraft.enemyLead, destroyed: true },
    },
  }
  const snapshot = buildTacticalMapSnapshot(destroyedInput)
  expect(snapshot.hostiles).toEqual([])
  expect(snapshot.interceptTargetSpotted).toBe(false)
})

test('handles solo, destroyed, out-of-sight and spotted wingman states cleanly', () => {
  // Solo (missing wingman)
  const base = makeBaseInput()
  const solo = buildTacticalMapSnapshot({
    ...base,
    aircraft: { ...base.aircraft, wingman: { ...base.aircraft.wingman, present: false } },
  })
  expect(solo.wingman).toMatchObject({ present: false, spotted: false, statusLabel: 'Solo flight', x: null, z: null })

  // Destroyed wingman
  const down = buildTacticalMapSnapshot({
    ...base,
    aircraft: { ...base.aircraft, wingman: { ...base.aircraft.wingman, destroyed: true } },
    contacts: [{ role: 'wingman', id: 'camel-2', friendly: true, range: 200 }],
  })
  expect(down.wingman).toMatchObject({ present: true, destroyed: true, spotted: false, statusLabel: 'No. 2 down', x: null })

  // Present but out of sight (no coordinates leaked)
  const outOfSight = buildTacticalMapSnapshot({
    ...base,
    aircraft: { ...base.aircraft, wingman: { ...base.aircraft.wingman, returningLabel: 'Returning' } },
    contacts: [],
  })
  expect(outOfSight.wingman).toMatchObject({
    present: true,
    destroyed: false,
    spotted: false,
    statusLabel: 'Returning · Out of sight',
    x: null,
    z: null,
  })

  // Present and spotted
  const spotted = buildTacticalMapSnapshot({
    ...base,
    aircraft: { ...base.aircraft, wingman: { ...base.aircraft.wingman, returningLabel: 'Holding' } },
    contacts: [{ role: 'wingman', id: 'camel-2', friendly: true, range: 266 }],
  })
  expect(spotted.wingman).toMatchObject({
    present: true,
    destroyed: false,
    spotted: true,
    statusLabel: 'Holding',
    x: -150,
    z: 350,
    rangeMeters: 266,
  })
})

test('return guidance activates when objective resolves and snapshot stays frozen/immutable', () => {
  const input = makeBaseInput({
    mission: 'patrol',
    patrolVisited: true,
    objective: 'completed',
    aircraft: {
      ...makeBaseInput().aircraft,
      player: makeAircraft({ role: 'player', id: 'camel-1', position: { x: 0, y: 180, z: -850 } }),
    },
  })
  const snapshot = buildTacticalMapSnapshot(input)
  expect(snapshot.home.highlightReturn).toBe(true)
  expect(snapshot.home.bearingDeg).toBe(180)
  expect(snapshot.home.distanceMeters).toBe(850)
  expect(Object.isFrozen(snapshot)).toBe(true)
  expect(Object.isFrozen(snapshot.player)).toBe(true)
  expect(Object.isFrozen(snapshot.wingman)).toBe(true)
  expect(Object.isFrozen(snapshot.hostiles)).toBe(true)
  expect(Object.isFrozen(snapshot.home)).toBe(true)

  // Mutating input after capture does not alter snapshot
  ;(input.aircraft.player.position as { z: number }).z = 500
  expect(snapshot.player.z).toBe(-850)
})

test('withdrawing preserves whether the patrol point was actually visited', () => {
  for (const patrolVisited of [false, true]) {
    const snapshot = buildTacticalMapSnapshot(makeBaseInput({
      mission: 'patrol', objective: 'withdrawn', patrolVisited,
      guidanceText: 'withdrawn · Vert Galant 180° · 600 m',
    }))
    expect(snapshot.patrolVisited).toBe(patrolVisited)
    expect(snapshot.home.highlightReturn).toBe(true)
  }
})

test('recommendMapCoverage keeps operational zoom near Vert Galant and expands to sector view over Bapaume or Albert', () => {
  const world8 = getWesternFrontWorldSpec('8km')
  const world4 = getWesternFrontWorldSpec('4km')
  const nearHome = buildTacticalMapSnapshot(makeBaseInput())
  expect(recommendMapCoverage(nearHome, world8)).toBe('operational')

  const overBapaume = buildTacticalMapSnapshot(makeBaseInput({
    aircraft: {
      ...makeBaseInput().aircraft,
      player: makeAircraft({ role: 'player', id: 'camel-1', position: { x: 520, y: 300, z: -2550 } }),
    },
  }))
  expect(recommendMapCoverage(overBapaume, world8)).toBe('sector')
  expect(recommendMapCoverage(overBapaume, world4)).toBe('operational')
  expect(overBapaume.home.distanceMeters).toBe(Math.round(Math.hypot(520, -2550)))

  const overAlbert = buildTacticalMapSnapshot(makeBaseInput({
    mission: 'free-flight',
    aircraft: {
      ...makeBaseInput().aircraft,
      player: makeAircraft({ role: 'player', id: 'camel-1', position: { x: -2150, y: 280, z: 1650 } }),
    },
  }))
  expect(recommendMapCoverage(overAlbert, world8)).toBe('sector')
  const sectorProj = deriveSectorMapProjection(world8)
  expect(clampPointToFrame(projectWorldToMap(520, -2550, sectorProj), 18).clamped).toBe(false)
  expect(clampPointToFrame(projectWorldToMap(-2150, 1650, sectorProj), 18).clamped).toBe(false)
})
