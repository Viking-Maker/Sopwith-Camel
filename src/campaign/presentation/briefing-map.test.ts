import { expect, test } from 'vitest'
import { orders } from '../orders'
import {
  getAllWorldLandmarks,
  getWesternFrontWorldSpec,
  sampleRiverCenterX,
  WESTERN_FRONT_AIRFIELD,
  WESTERN_FRONT_WORLD_SPEC,
} from '../../world/terrain'
import {
  BRIEFING_MAP_BOUNDS,
  BRIEFING_MAP_FRAME,
  BRIEFING_MAP_GEOMETRY,
  buildRiverPolygonPath,
  deriveSectorMapProjection,
  projectBoundsToMap,
  projectMetersToMap,
  projectWorldToMap,
} from './briefing-map'

test('orientation places north (-Z) up, south (+Z) down, east (+X) right and west (-X) left', () => {
  const origin = projectWorldToMap(0, 0)
  const north = projectWorldToMap(0, -500)
  const south = projectWorldToMap(0, 500)
  const east = projectWorldToMap(500, 0)
  const west = projectWorldToMap(-500, 0)

  expect(north.x).toBe(origin.x)
  expect(north.y).toBeLessThan(origin.y)
  expect(south.x).toBe(origin.x)
  expect(south.y).toBeGreaterThan(origin.y)
  expect(east.y).toBe(origin.y)
  expect(east.x).toBeGreaterThan(origin.x)
  expect(west.y).toBe(origin.y)
  expect(west.x).toBeLessThan(origin.x)
})

test('projection uses an exact isotropic scale matching the 1 km scale bar', () => {
  const spanX = BRIEFING_MAP_BOUNDS.maxX - BRIEFING_MAP_BOUNDS.minX
  const spanZ = BRIEFING_MAP_BOUNDS.maxZ - BRIEFING_MAP_BOUNDS.minZ
  expect(BRIEFING_MAP_FRAME.innerWidth / spanX).toBeCloseTo(BRIEFING_MAP_FRAME.scale, 6)
  expect(BRIEFING_MAP_FRAME.innerHeight / spanZ).toBeCloseTo(BRIEFING_MAP_FRAME.scale, 6)

  const a = projectWorldToMap(0, 0)
  const b = projectWorldToMap(1000, 0)
  const c = projectWorldToMap(0, -1000)
  const kmPx = projectMetersToMap(BRIEFING_MAP_FRAME.scaleBarMeters)

  expect(b.x - a.x).toBeCloseTo(kmPx, 6)
  expect(a.y - c.y).toBeCloseTo(kmPx, 6)
  expect(kmPx).toBe(200)
})

test('runway and green service apron project from exact airfield bounds with apron flush west', () => {
  const runway = projectBoundsToMap(WESTERN_FRONT_AIRFIELD.runwayBounds)
  const apron = projectBoundsToMap(WESTERN_FRONT_AIRFIELD.serviceZoneBounds)

  expect(runway.width).toBeCloseTo(projectMetersToMap(WESTERN_FRONT_AIRFIELD.runwayWidth), 6)
  expect(runway.height).toBeCloseTo(projectMetersToMap(WESTERN_FRONT_AIRFIELD.runwayLength), 6)
  expect(runway.height).toBeGreaterThan(runway.width)
  expect(apron.x + apron.width).toBeCloseTo(runway.x, 6)
  expect(apron.y).toBeGreaterThan(runway.y)
  expect(apron.y + apron.height).toBeLessThan(runway.y + runway.height)
})

test('patrol circle and 1 km defence perimeter fit cleanly inside the map neatline', () => {
  const { innerX, innerY, innerWidth, innerHeight } = BRIEFING_MAP_FRAME
  const patrolCenter = projectWorldToMap(0, orders.patrol.z)
  const patrolRadius = projectMetersToMap(BRIEFING_MAP_GEOMETRY.patrolRadiusMeters)
  const airfieldCenter = projectWorldToMap(0, 0)

  expect(patrolCenter.x).toBe(airfieldCenter.x)
  expect(patrolCenter.y).toBeLessThan(airfieldCenter.y)
  expect(patrolCenter.y - patrolRadius).toBeGreaterThan(innerY)
  expect(patrolCenter.y + patrolRadius).toBeLessThan(innerY + innerHeight)

  const defenceRadius = projectMetersToMap(BRIEFING_MAP_GEOMETRY.defenceRadiusMeters)
  expect(airfieldCenter.x - defenceRadius).toBeGreaterThan(innerX)
  expect(airfieldCenter.x + defenceRadius).toBeLessThan(innerX + innerWidth)
  expect(airfieldCenter.y - defenceRadius).toBeGreaterThan(innerY)
  expect(airfieldCenter.y + defenceRadius).toBeLessThan(innerY + innerHeight)

  // Northernmost point of the 1 km defence perimeter aligns with the 1 km capture line (z = -1000)
  const captureY = projectWorldToMap(0, BRIEFING_MAP_GEOMETRY.captureLineZ).y
  expect(airfieldCenter.y - defenceRadius).toBeCloseTo(captureY, 6)
})

test('world landmarks and Somme river project inside the map frame', () => {
  const { innerX, innerY, innerWidth, innerHeight } = BRIEFING_MAP_FRAME
  for (const landmark of WESTERN_FRONT_WORLD_SPEC.landmarks) {
    const pt = projectWorldToMap(landmark.position[0], landmark.position[2])
    expect(pt.x).toBeGreaterThan(innerX)
    expect(pt.x).toBeLessThan(innerX + innerWidth)
    expect(pt.y).toBeGreaterThan(innerY)
    expect(pt.y).toBeLessThan(innerY + innerHeight)
  }

  const riverPath = buildRiverPolygonPath()
  expect(riverPath.startsWith('M')).toBe(true)
  expect(riverPath.endsWith('Z')).toBe(true)

  const bridge = WESTERN_FRONT_WORLD_SPEC.landmarks.find(lm => lm.id === 'river-bridge')!
  const riverAtBridge = sampleRiverCenterX(bridge.position[2])
  expect(Math.abs(riverAtBridge - bridge.position[0])).toBeLessThan(15)
})

test('sector projection is isotropic and frames Bapaume, Albert, and ±3,600 m flyable bounds inside the neatline', () => {
  const { innerX, innerY, innerWidth, innerHeight } = BRIEFING_MAP_FRAME
  const proj8 = deriveSectorMapProjection(getWesternFrontWorldSpec('8km'))
  expect(proj8.mode).toBe('sector')
  expect(innerWidth / (proj8.bounds.maxX - proj8.bounds.minX)).toBeCloseTo(proj8.scale, 6)
  expect(innerHeight / (proj8.bounds.maxZ - proj8.bounds.minZ)).toBeCloseTo(proj8.scale, 6)
  expect(proj8.scaleBarMeters).toBe(2000)

  for (const lm of getAllWorldLandmarks(getWesternFrontWorldSpec('8km'))) {
    const pt = projectWorldToMap(lm.position[0], lm.position[2], proj8)
    expect(pt.x).toBeGreaterThan(innerX)
    expect(pt.x).toBeLessThan(innerX + innerWidth)
    expect(pt.y).toBeGreaterThan(innerY)
    expect(pt.y).toBeLessThan(innerY + innerHeight)
  }

  for (const [x, z] of [[-3600, -3600], [3600, -3600], [3600, 3600], [-3600, 3600]] as const) {
    const pt = projectWorldToMap(x, z, proj8)
    expect(pt.x).toBeGreaterThan(innerX)
    expect(pt.x).toBeLessThan(innerX + innerWidth)
    expect(pt.y).toBeGreaterThan(innerY)
    expect(pt.y).toBeLessThan(innerY + innerHeight)
  }
})
