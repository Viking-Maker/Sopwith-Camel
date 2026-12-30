import type { Mission } from '../orders'
import { orders } from '../orders'
import { deriveSectorEnvelope } from '../../physics/sector'
import {
  getAllWorldLandmarks,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  sampleTerrainHeight,
  WESTERN_FRONT_WORLD_SPEC,
} from '../../world/terrain'
import type { CountrysideWorldSpec, WorldBounds2D } from '../../world/types'
import './briefing-map.css'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** World-space bounds (meters, +X east, -Z north) framed by the operational map. */
export const BRIEFING_MAP_BOUNDS: WorldBounds2D = {
  minX: -1500,
  maxX: 1500,
  minZ: -1350,
  maxZ: 1150,
}

/** Fixed SVG canvas geometry with an exact isotropic 0.2 units/meter projection. */
export const BRIEFING_MAP_FRAME = {
  viewWidth: 660,
  viewHeight: 560,
  margin: 30,
  innerX: 30,
  innerY: 30,
  innerWidth: 600,
  innerHeight: 500,
  /** SVG units per world meter (identical on X and Z axes). */
  scale: 0.2,
  /** World meters per grid square. */
  gridStepMeters: 500,
  /** Scale bar total distance in world meters. */
  scaleBarMeters: 1000,
} as const

/** Mission geometry constants matching src/campaign/mission.ts rules. */
export const BRIEFING_MAP_GEOMETRY = {
  patrolRadiusMeters: 300,
  defenceRadiusMeters: 1000,
  captureLineZ: -1000,
} as const

export type MapCoverageMode = 'operational' | 'sector'

export interface MapProjection {
  readonly mode: MapCoverageMode
  readonly bounds: WorldBounds2D
  /** SVG units per world meter (isotropic on X and Z axes). */
  readonly scale: number
  /** World meters per grid square. */
  readonly gridStepMeters: number
  /** Scale bar total distance in world meters. */
  readonly scaleBarMeters: number
}

/** Default 3 km × 2.5 km operational projection centered on Vert Galant and the front line. */
export const OPERATIONAL_MAP_PROJECTION: MapProjection = Object.freeze({
  mode: 'operational',
  bounds: BRIEFING_MAP_BOUNDS,
  scale: BRIEFING_MAP_FRAME.scale,
  gridStepMeters: BRIEFING_MAP_FRAME.gridStepMeters,
  scaleBarMeters: BRIEFING_MAP_FRAME.scaleBarMeters,
})

/**
 * Derive an exact isotropic full-sector projection covering the active terrain bounds
 * (e.g. 8 km × 8 km -> 9.6 km × 8 km viewport at 0.0625 px/m, 1 km grid, 2 km scale bar).
 */
export function deriveSectorMapProjection(
  world: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
): MapProjection {
  const sizeMeters = Math.max(4000, world.sizeMeters)
  const halfZ = sizeMeters * 0.5
  const aspect = BRIEFING_MAP_FRAME.innerWidth / BRIEFING_MAP_FRAME.innerHeight
  const halfX = halfZ * aspect
  const scale = BRIEFING_MAP_FRAME.innerHeight / sizeMeters
  const gridStepMeters = sizeMeters >= 16000 ? 2500 : sizeMeters > 4000 ? 1000 : 500
  const scaleBarMeters = sizeMeters >= 16000 ? 5000 : sizeMeters > 4000 ? 2000 : 1000
  return Object.freeze({
    mode: 'sector',
    bounds: Object.freeze({
      minX: -halfX,
      maxX: halfX,
      minZ: -halfZ,
      maxZ: halfZ,
    }),
    scale,
    gridStepMeters,
    scaleBarMeters,
  })
}

/** True if world (x, z) lies comfortably inside the 3 km × 2.5 km operational window. */
export function isPointInOperationalBounds(worldX: number, worldZ: number, marginMeters = 100): boolean {
  return (
    worldX >= BRIEFING_MAP_BOUNDS.minX + marginMeters &&
    worldX <= BRIEFING_MAP_BOUNDS.maxX - marginMeters &&
    worldZ >= BRIEFING_MAP_BOUNDS.minZ + marginMeters &&
    worldZ <= BRIEFING_MAP_BOUNDS.maxZ - marginMeters
  )
}

export interface MapPoint {
  readonly x: number
  readonly y: number
}

export interface MapRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface BriefingMapData {
  readonly mission: Mission
  readonly world?: CountrysideWorldSpec
  readonly viewMode?: MapCoverageMode
  readonly sectorLabel?: string
  readonly homeAirfieldLabel?: string
  readonly patrolCenterZ?: number
  readonly patrolRadiusMeters?: number
  readonly defenceRadiusMeters?: number
  readonly captureLineZ?: number
}

/** Project world meters (+X east, -Z north) to SVG coordinates (north = up). */
export function projectWorldToMap(
  worldX: number,
  worldZ: number,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): MapPoint {
  const { innerX, innerY } = BRIEFING_MAP_FRAME
  return {
    x: roundCoord(innerX + (worldX - projection.bounds.minX) * projection.scale),
    y: roundCoord(innerY + (worldZ - projection.bounds.minZ) * projection.scale),
  }
}

/** Convert a world distance in meters to SVG units using the isotropic map scale. */
export function projectMetersToMap(
  meters: number,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): number {
  return roundCoord(meters * projection.scale)
}

/** Project a 2D world bounding rectangle to an SVG rectangle. */
export function projectBoundsToMap(
  bounds: WorldBounds2D,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): MapRect {
  const topLeft = projectWorldToMap(bounds.minX, bounds.minZ, projection)
  const bottomRight = projectWorldToMap(bounds.maxX, bounds.maxZ, projection)
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: roundCoord(bottomRight.x - topLeft.x),
    height: roundCoord(bottomRight.y - topLeft.y),
  }
}

export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value))
  }
  if (text !== undefined) el.textContent = text
  return el
}

/** Build the closed polygon path for the meandering river channel within map bounds. */
export function buildRiverPolygonPath(
  stepMeters = 50,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): string {
  const leftBank: MapPoint[] = []
  const rightBank: MapPoint[] = []
  const step = Math.max(stepMeters, (projection.bounds.maxZ - projection.bounds.minZ) / 100)
  for (let z = projection.bounds.minZ; z <= projection.bounds.maxZ + 1e-6; z += step) {
    const cz = Math.min(z, projection.bounds.maxZ)
    const cx = sampleRiverCenterX(cz)
    const hw = sampleRiverHalfWidth(cz)
    leftBank.push(projectWorldToMap(cx - hw, cz, projection))
    rightBank.push(projectWorldToMap(cx + hw, cz, projection))
  }
  const parts: string[] = []
  for (let i = 0; i < leftBank.length; i++) {
    const pt = leftBank[i]!
    parts.push(`${i === 0 ? 'M' : 'L'}${pt.x},${pt.y}`)
  }
  for (let i = rightBank.length - 1; i >= 0; i--) {
    const pt = rightBank[i]!
    parts.push(`L${pt.x},${pt.y}`)
  }
  parts.push('Z')
  return parts.join(' ')
}

/** Build the centerline path for the river (used for subtle water sheen). */
export function buildRiverCenterPath(
  stepMeters = 50,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): string {
  const parts: string[] = []
  const step = Math.max(stepMeters, (projection.bounds.maxZ - projection.bounds.minZ) / 100)
  let first = true
  for (let z = projection.bounds.minZ; z <= projection.bounds.maxZ + 1e-6; z += step) {
    const cz = Math.min(z, projection.bounds.maxZ)
    const pt = projectWorldToMap(sampleRiverCenterX(cz), cz, projection)
    parts.push(`${first ? 'M' : 'L'}${pt.x},${pt.y}`)
    first = false
  }
  return parts.join(' ')
}

/**
 * Extract lightweight marching-squares contour segments from the deterministic
 * terrain height function so the map shows real Picardy hills and ridges.
 */
export function buildTerrainContourPaths(
  world: CountrysideWorldSpec,
  levels: readonly number[],
  cols = 30,
  rows = 25,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): { level: number; d: string }[] {
  const spanX = projection.bounds.maxX - projection.bounds.minX
  const spanZ = projection.bounds.maxZ - projection.bounds.minZ
  const stepX = spanX / cols
  const stepZ = spanZ / rows

  const heights = new Float32Array((cols + 1) * (rows + 1))
  for (let r = 0; r <= rows; r++) {
    const wz = projection.bounds.minZ + r * stepZ
    for (let c = 0; c <= cols; c++) {
      const wx = projection.bounds.minX + c * stepX
      heights[r * (cols + 1) + c] = sampleTerrainHeight(wx, wz, world)
    }
  }

  const interp = (a: number, b: number, va: number, vb: number, level: number): number => {
    const denom = vb - va
    if (Math.abs(denom) < 1e-6) return (a + b) * 0.5
    return a + ((level - va) / denom) * (b - a)
  }

  return levels.map(level => {
    const segments: string[] = []
    for (let r = 0; r < rows; r++) {
      const z0 = projection.bounds.minZ + r * stepZ
      const z1 = z0 + stepZ
      for (let c = 0; c < cols; c++) {
        const x0 = projection.bounds.minX + c * stepX
        const x1 = x0 + stepX

        const hTL = heights[r * (cols + 1) + c]!
        const hTR = heights[r * (cols + 1) + c + 1]!
        const hBR = heights[(r + 1) * (cols + 1) + c + 1]!
        const hBL = heights[(r + 1) * (cols + 1) + c]!

        const crossings: MapPoint[] = []
        // Top edge (TL -> TR)
        if ((hTL < level) !== (hTR < level)) {
          crossings.push(projectWorldToMap(interp(x0, x1, hTL, hTR, level), z0, projection))
        }
        // Right edge (TR -> BR)
        if ((hTR < level) !== (hBR < level)) {
          crossings.push(projectWorldToMap(x1, interp(z0, z1, hTR, hBR, level), projection))
        }
        // Bottom edge (BL -> BR)
        if ((hBL < level) !== (hBR < level)) {
          crossings.push(projectWorldToMap(interp(x0, x1, hBL, hBR, level), z1, projection))
        }
        // Left edge (TL -> BL)
        if ((hTL < level) !== (hBL < level)) {
          crossings.push(projectWorldToMap(x0, interp(z0, z1, hTL, hBL, level), projection))
        }

        if (crossings.length === 2) {
          const [p0, p1] = crossings
          segments.push(`M${p0!.x},${p0!.y}L${p1!.x},${p1!.y}`)
        } else if (crossings.length === 4) {
          // Saddle cell: pair adjacent crossings consistently
          segments.push(`M${crossings[0]!.x},${crossings[0]!.y}L${crossings[1]!.x},${crossings[1]!.y}`)
          segments.push(`M${crossings[2]!.x},${crossings[2]!.y}L${crossings[3]!.x},${crossings[3]!.y}`)
        }
      }
    }
    return { level, d: segments.join('') }
  })
}

/** Build the decorative double-line Ordnance Survey neatline with alternating ticks & grid letters. */
export function buildNeatlineAndGrid(projection: MapProjection = OPERATIONAL_MAP_PROJECTION): SVGGElement {
  const g = svgEl('g', { class: 'briefing-map__grid-layer' })
  const { innerX, innerY, innerWidth, innerHeight } = BRIEFING_MAP_FRAME
  const gridStepPx = projectMetersToMap(projection.gridStepMeters, projection)

  // Outer neatline frame
  g.append(
    svgEl('rect', {
      x: 4,
      y: 4,
      width: BRIEFING_MAP_FRAME.viewWidth - 8,
      height: BRIEFING_MAP_FRAME.viewHeight - 8,
      class: 'briefing-map__outer-frame',
    }),
  )

  // Military square grid aligned to projection.gridStepMeters
  const cols = Math.max(1, Math.floor(innerWidth / gridStepPx + 1e-6))
  const rows = Math.max(1, Math.floor(innerHeight / gridStepPx + 1e-6))
  const colLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']

  for (let i = 1; i < cols; i++) {
    const x = roundCoord(innerX + i * gridStepPx)
    if (x >= innerX + innerWidth - 1) continue
    g.append(
      svgEl('line', {
        x1: x,
        y1: innerY,
        x2: x,
        y2: innerY + innerHeight,
        class: 'briefing-map__grid-line',
      }),
    )
  }
  for (let j = 1; j < rows; j++) {
    const y = roundCoord(innerY + j * gridStepPx)
    if (y >= innerY + innerHeight - 1) continue
    g.append(
      svgEl('line', {
        x1: innerX,
        y1: y,
        x2: innerX + innerWidth,
        y2: y,
        class: 'briefing-map__grid-line',
      }),
    )
  }

  // Alternating neatline bar segments along top, bottom, left, right
  const barThickness = 5
  const totalCols = Math.ceil(innerWidth / gridStepPx - 1e-6)
  for (let i = 0; i < totalCols; i++) {
    const x = roundCoord(innerX + i * gridStepPx)
    const segW = roundCoord(Math.min(gridStepPx, innerX + innerWidth - x))
    if (segW <= 0.5) continue
    const filled = i % 2 === 0
    const cls = filled ? 'briefing-map__neat-bar--dark' : 'briefing-map__neat-bar--light'
    g.append(
      svgEl('rect', { x, y: innerY - barThickness, width: segW, height: barThickness, class: cls }),
      svgEl('rect', { x, y: innerY + innerHeight, width: segW, height: barThickness, class: cls }),
    )
    if (segW >= 24) {
      g.append(
        svgEl(
          'text',
          { x: roundCoord(x + segW * 0.5), y: innerY - 10, class: 'briefing-map__grid-coord' },
          colLetters[i] ?? String(i + 1),
        ),
        svgEl(
          'text',
          { x: roundCoord(x + segW * 0.5), y: innerY + innerHeight + 19, class: 'briefing-map__grid-coord' },
          colLetters[i] ?? String(i + 1),
        ),
      )
    }
  }

  const totalRows = Math.ceil(innerHeight / gridStepPx - 1e-6)
  for (let j = 0; j < totalRows; j++) {
    const y = roundCoord(innerY + j * gridStepPx)
    const segH = roundCoord(Math.min(gridStepPx, innerY + innerHeight - y))
    if (segH <= 0.5) continue
    const filled = j % 2 === 1
    const cls = filled ? 'briefing-map__neat-bar--dark' : 'briefing-map__neat-bar--light'
    g.append(
      svgEl('rect', { x: innerX - barThickness, y, width: barThickness, height: segH, class: cls }),
      svgEl('rect', { x: innerX + innerWidth, y, width: barThickness, height: segH, class: cls }),
    )
    if (segH >= 24) {
      g.append(
        svgEl(
          'text',
          { x: innerX - 15, y: roundCoord(y + segH * 0.5 + 3.5), class: 'briefing-map__grid-coord' },
          String(j + 1),
        ),
        svgEl(
          'text',
          {
            x: innerX + innerWidth + 15,
            y: roundCoord(y + segH * 0.5 + 3.5),
            class: 'briefing-map__grid-coord',
          },
          String(j + 1),
        ),
      )
    }
  }

  // Inner neatline border
  g.append(
    svgEl('rect', {
      x: innerX,
      y: innerY,
      width: innerWidth,
      height: innerHeight,
      class: 'briefing-map__inner-frame',
    }),
  )

  return g
}

/** Draw deterministic country roads, supply routes, railways, and front-line trench belts. */
export function buildBattlefieldFeaturesLayer(
  world: CountrysideWorldSpec,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): SVGGElement {
  const g = svgEl('g', { class: 'briefing-map__battlefield', 'data-layer': 'battlefield-features' })

  const toPolylinePath = (points: ReadonlyArray<readonly [number, number]>): string =>
    points
      .map(([wx, wz], idx) => {
        const pt = projectWorldToMap(wx, wz, projection)
        return `${idx === 0 ? 'M' : 'L'}${pt.x},${pt.y}`
      })
      .join(' ')

  // Roads, supply routes, and Picardy supply railway
  for (const route of world.routes) {
    if (route.points.length < 2) continue
    const d = toPolylinePath(route.points)
    if (route.kind === 'railway') {
      g.append(
        svgEl('path', { d, class: 'briefing-map__railway-base', 'data-route': route.id }),
        svgEl('path', { d, class: 'briefing-map__railway-ties' }),
      )
    } else {
      const cls =
        route.kind === 'supply-road'
          ? 'briefing-map__road briefing-map__road--supply'
          : 'briefing-map__road'
      g.append(svgEl('path', { d, class: cls, 'data-route': route.id }))
    }
  }

  // Allied and Central Powers trench belts (WWI Ordnance Survey blue/red trench ink)
  for (const trench of world.trenches) {
    if (trench.points.length < 2) continue
    const d = toPolylinePath(trench.points)
    const cls =
      trench.faction === 'allied'
        ? 'briefing-map__trench briefing-map__trench--allied'
        : 'briefing-map__trench briefing-map__trench--central'
    g.append(svgEl('path', { d, class: cls, 'data-trench': trench.id }))
  }

  return g
}

/** Draw landmarks from WESTERN_FRONT_WORLD_SPEC using their exact world coordinates. */
export function buildLandmarksLayer(
  world: CountrysideWorldSpec,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): SVGGElement {
  const g = svgEl('g', { class: 'briefing-map__landmarks', 'data-layer': 'landmarks' })
  const isSector = projection.mode === 'sector'
  const landmarks = isSector ? getAllWorldLandmarks(world) : world.landmarks

  for (const lm of landmarks) {
    if (lm.id === 'airfield' || (!isSector && lm.kind === 'airfield')) continue
    const pt = projectWorldToMap(lm.position[0], lm.position[2], projection)

    if (lm.kind === 'airfield') {
      const stripGroup = svgEl('g', { 'data-landmark': lm.id })
      stripGroup.append(
        svgEl('rect', {
          x: roundCoord(pt.x - 10),
          y: roundCoord(pt.y - 4),
          width: 20,
          height: 8,
          rx: 1.5,
          class: 'briefing-map__outer-strip',
        }),
        svgEl('line', {
          x1: roundCoord(pt.x - 7),
          y1: pt.y,
          x2: roundCoord(pt.x + 7),
          y2: pt.y,
          class: 'briefing-map__outer-strip-axis',
        }),
        svgEl(
          'text',
          { x: pt.x, y: roundCoord(pt.y - 8), class: 'briefing-map__place-label briefing-map__place-label--tactical' },
          lm.name,
        ),
      )
      g.append(stripGroup)
    } else if (lm.kind === 'forest') {
      const forestGroup = svgEl('g', { 'data-landmark': lm.id })
      // Organic woodlot silhouette (~220 m radius scaled)
      const r = Math.max(isSector ? 12 : 16, projectMetersToMap(200, projection))
      const d = [
        `M${roundCoord(pt.x - r * 0.85)},${roundCoord(pt.y + r * 0.15)}`,
        `Q${roundCoord(pt.x - r * 1.05)},${roundCoord(pt.y - r * 0.55)} ${roundCoord(pt.x - r * 0.35)},${roundCoord(pt.y - r * 0.88)}`,
        `Q${roundCoord(pt.x + r * 0.25)},${roundCoord(pt.y - r * 1.05)} ${roundCoord(pt.x + r * 0.78)},${roundCoord(pt.y - r * 0.52)}`,
        `Q${roundCoord(pt.x + r * 1.08)},${roundCoord(pt.y + r * 0.1)} ${roundCoord(pt.x + r * 0.58)},${roundCoord(pt.y + r * 0.78)}`,
        `Q${roundCoord(pt.x - r * 0.1)},${roundCoord(pt.y + r * 1.02)} ${roundCoord(pt.x - r * 0.85)},${roundCoord(pt.y + r * 0.15)}Z`,
      ].join(' ')
      forestGroup.append(svgEl('path', { d, class: 'briefing-map__forest-fill' }))

      if (!isSector) {
        // Vintage tree-crown stipple arcs inside woodlot
        const crownOffsets: ReadonlyArray<readonly [number, number]> = [
          [-16, -12],
          [4, -18],
          [18, -6],
          [-20, 8],
          [0, 4],
          [14, 14],
          [-6, 19],
        ]
        for (const [ox, oy] of crownOffsets) {
          const cx = roundCoord(pt.x + ox)
          const cy = roundCoord(pt.y + oy)
          forestGroup.append(
            svgEl('path', {
              d: `M${cx - 5},${cy} A5,4.5 0 0,1 ${cx + 5},${cy}`,
              class: 'briefing-map__forest-crown',
            }),
          )
        }
      }

      forestGroup.append(
        svgEl(
          'text',
          { x: pt.x, y: roundCoord(pt.y + r + (isSector ? 12 : 14)), class: 'briefing-map__place-label briefing-map__place-label--nature' },
          lm.name,
        ),
      )
      g.append(forestGroup)
    } else if (lm.kind === 'bridge') {
      const bridgeGroup = svgEl('g', { 'data-landmark': lm.id })
      const hw = isSector ? 8 : 13
      // Cartographic stone bridge bracket straddling the Somme
      bridgeGroup.append(
        svgEl('line', {
          x1: roundCoord(pt.x - hw),
          y1: roundCoord(pt.y - 4),
          x2: roundCoord(pt.x + hw),
          y2: roundCoord(pt.y - 4),
          class: 'briefing-map__bridge-line',
        }),
        svgEl('line', {
          x1: roundCoord(pt.x - hw),
          y1: roundCoord(pt.y + 4),
          x2: roundCoord(pt.x + hw),
          y2: roundCoord(pt.y + 4),
          class: 'briefing-map__bridge-line',
        }),
        svgEl('path', {
          d: `M${roundCoord(pt.x - hw - 3)},${roundCoord(pt.y - 7)} L${roundCoord(pt.x - hw + 1)},${roundCoord(pt.y - 4)} M${roundCoord(pt.x - hw - 3)},${roundCoord(pt.y + 7)} L${roundCoord(pt.x - hw + 1)},${roundCoord(pt.y + 4)} M${roundCoord(pt.x + hw + 3)},${roundCoord(pt.y - 7)} L${roundCoord(pt.x + hw - 1)},${roundCoord(pt.y - 4)} M${roundCoord(pt.x + hw + 3)},${roundCoord(pt.y + 7)} L${roundCoord(pt.x + hw - 1)},${roundCoord(pt.y + 4)}`,
          class: 'briefing-map__bridge-wing',
        }),
        svgEl(
          'text',
          {
            x: roundCoord(pt.x + hw + 6),
            y: roundCoord(pt.y + 4),
            class: 'briefing-map__place-label briefing-map__place-label--start',
          },
          isSector && lm.id === 'north-bridge' ? 'Bray Crossing' : isSector && lm.id !== 'river-bridge' ? lm.name : 'Stone Bridge',
        ),
      )
      g.append(bridgeGroup)
    } else if (lm.kind === 'village') {
      const villageGroup = svgEl('g', { 'data-landmark': lm.id })
      // Cluster of tiny period building footprints
      const buildings: ReadonlyArray<readonly [number, number, number, number]> = isSector
        ? [
            [-4.5, -3, 3.8, 2.8],
            [1, -3.5, 3.5, 2.8],
            [-2, 1.5, 4, 2.8],
          ]
        : [
            [-6, -4, 5, 3.5],
            [1, -5, 4.5, 3.5],
            [-4, 2, 5.5, 3.5],
            [3, 1, 4, 4],
          ]
      for (const [bx, by, bw, bh] of buildings) {
        villageGroup.append(
          svgEl('rect', {
            x: roundCoord(pt.x + bx),
            y: roundCoord(pt.y + by),
            width: bw,
            height: bh,
            class: 'briefing-map__village-house',
          }),
        )
      }
      const shortName = lm.name
        .replace(' Hamlet', '')
        .replace(' Church Village', '')
      const showLabel = !isSector || Math.hypot(lm.position[0], lm.position[2]) >= 1200
      if (showLabel) {
        if (lm.id === 'north-village') {
          villageGroup.append(
            svgEl(
              'text',
              {
                x: roundCoord(pt.x + 11),
                y: roundCoord(pt.y + 4),
                class: 'briefing-map__place-label briefing-map__place-label--start',
              },
              shortName,
            ),
          )
        } else {
          villageGroup.append(
            svgEl('text', { x: pt.x, y: roundCoord(pt.y + (isSector ? 15 : 18)), class: 'briefing-map__place-label' }, shortName),
          )
        }
      }
      g.append(villageGroup)
    } else if (lm.kind === 'depot') {
      const depotGroup = svgEl('g', { 'data-landmark': lm.id })
      depotGroup.append(
        svgEl('rect', {
          x: roundCoord(pt.x - 6),
          y: roundCoord(pt.y - 4.5),
          width: 12,
          height: 9,
          class: 'briefing-map__depot-box',
        }),
        svgEl('line', {
          x1: roundCoord(pt.x - 6),
          y1: roundCoord(pt.y - 4.5),
          x2: roundCoord(pt.x + 6),
          y2: roundCoord(pt.y + 4.5),
          class: 'briefing-map__depot-cross',
        }),
        svgEl('line', {
          x1: roundCoord(pt.x + 6),
          y1: roundCoord(pt.y - 4.5),
          x2: roundCoord(pt.x - 6),
          y2: roundCoord(pt.y + 4.5),
          class: 'briefing-map__depot-cross',
        }),
        svgEl(
          'text',
          { x: pt.x, y: roundCoord(pt.y + 15), class: 'briefing-map__place-label briefing-map__place-label--tactical' },
          isSector && lm.id !== 'forward-depot' ? lm.name : 'Supply Depot',
        ),
      )
      g.append(depotGroup)
    } else if (lm.kind === 'artillery') {
      const batteryGroup = svgEl('g', { 'data-landmark': lm.id })
      batteryGroup.append(
        svgEl('path', {
          d: `M${roundCoord(pt.x - 7)},${roundCoord(pt.y + 4)} Q${pt.x},${roundCoord(pt.y - 7)} ${roundCoord(pt.x + 7)},${roundCoord(pt.y + 4)}`,
          class: 'briefing-map__battery-arc',
        }),
        svgEl('line', {
          x1: pt.x,
          y1: roundCoord(pt.y + 2),
          x2: pt.x,
          y2: roundCoord(pt.y - 8),
          class: 'briefing-map__battery-arc',
        }),
        ...(!isSector
          ? [
              svgEl(
                'text',
                { x: pt.x, y: roundCoord(pt.y + 16), class: 'briefing-map__place-label briefing-map__place-label--tactical' },
                'Field Battery',
              ),
            ]
          : []),
      )
      g.append(batteryGroup)
    } else if (lm.kind === 'trench') {
      const trenchGroup = svgEl('g', { 'data-landmark': lm.id })
      trenchGroup.append(
        svgEl(
          'text',
          { x: pt.x, y: roundCoord(pt.y + (isSector ? -8 : 16)), class: 'briefing-map__place-label briefing-map__place-label--trench' },
          isSector ? lm.name : 'Front Trenches',
        ),
      )
      g.append(trenchGroup)
    }
  }

  return g
}

/** Draw the exact Vert Galant runway, green service apron, hangars and takeoff north indicator. */
export function buildAirfieldLayer(
  world: CountrysideWorldSpec,
  homeLabel: string,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): SVGGElement {
  const { airfield } = world
  const isSector = projection.mode === 'sector'
  const g = svgEl('g', { class: 'briefing-map__airfield', 'data-layer': 'airfield' })

  const runway = projectBoundsToMap(airfield.runwayBounds, projection)
  const apron = projectBoundsToMap(airfield.serviceZoneBounds, projection)
  const center = projectWorldToMap(airfield.center[0], airfield.center[2], projection)

  const pad = isSector ? 4 : 10
  // Subtle airfield plateau clearing
  g.append(
    svgEl('rect', {
      x: roundCoord(apron.x - pad),
      y: roundCoord(runway.y - pad),
      width: roundCoord(runway.x + runway.width - apron.x + pad * 2),
      height: roundCoord(runway.height + pad * 2),
      rx: isSector ? 3 : 6,
      class: 'briefing-map__airfield-clearing',
    }),
  )

  // Green service apron (exact serviceZoneBounds)
  g.append(
    svgEl('rect', {
      x: apron.x,
      y: apron.y,
      width: Math.max(isSector ? 3 : 1, apron.width),
      height: Math.max(isSector ? 8 : 1, apron.height),
      class: 'briefing-map__apron',
      'data-feature': 'service-apron',
    }),
  )

  // Graded grass runway (exact runwayBounds)
  g.append(
    svgEl('rect', {
      x: runway.x,
      y: runway.y,
      width: Math.max(isSector ? 4 : 1, runway.width),
      height: Math.max(isSector ? 16 : 1, runway.height),
      class: 'briefing-map__runway',
      'data-feature': 'runway',
    }),
  )

  if (!isSector) {
    // Runway centerline & north/south threshold marks
    const runwayCenterX = roundCoord(runway.x + runway.width * 0.5)
    g.append(
      svgEl('line', {
        x1: runwayCenterX,
        y1: roundCoord(runway.y + 8),
        x2: runwayCenterX,
        y2: roundCoord(runway.y + runway.height - 8),
        class: 'briefing-map__runway-center',
      }),
      svgEl('line', {
        x1: roundCoord(runway.x + 3),
        y1: roundCoord(runway.y + 4),
        x2: roundCoord(runway.x + runway.width - 3),
        y2: roundCoord(runway.y + 4),
        class: 'briefing-map__runway-threshold',
      }),
      svgEl('line', {
        x1: roundCoord(runway.x + 3),
        y1: roundCoord(runway.y + runway.height - 4),
        x2: roundCoord(runway.x + runway.width - 3),
        y2: roundCoord(runway.y + runway.height - 4),
        class: 'briefing-map__runway-threshold',
      }),
    )

    // Three Bessonneau canvas hangars along the west edge of the service apron
    for (const hangar of airfield.hangars) {
      const hp = projectWorldToMap(hangar.x, hangar.z, projection)
      g.append(
        svgEl('rect', {
          x: roundCoord(hp.x - 2.5),
          y: roundCoord(hp.y - 2.5),
          width: 5,
          height: 5,
          class: 'briefing-map__hangar',
        }),
      )
    }

    // RFC white airfield circle marker
    g.append(
      svgEl('circle', {
        cx: roundCoord(center.x + 4),
        cy: roundCoord(center.y + 5),
        r: 3.2,
        class: 'briefing-map__rfc-circle',
      }),
    )
  }

  // Airfield title & return callout cleanly to the right of the runway
  const labelX = roundCoord(runway.x + Math.max(isSector ? 4 : 1, runway.width) + (isSector ? 7 : 10))
  const labelY = roundCoord(center.y - (isSector ? 1 : 4))
  g.append(
    svgEl(
      'text',
      { x: labelX, y: labelY, class: 'briefing-map__airfield-title' },
      homeLabel.toUpperCase(),
    ),
    ...(!isSector
      ? [
          svgEl(
            'text',
            { x: labelX, y: roundCoord(labelY + 13), class: 'briefing-map__airfield-sub' },
            'Runway & green apron',
          ),
        ]
      : []),
  )

  return g
}

/** Draw the 1 km capture line (z = -1000) clearly marked as schematic reference. */
export function buildCaptureLineLayer(
  captureLineZ: number,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): SVGGElement {
  const g = svgEl('g', { class: 'briefing-map__capture-layer', 'data-feature': 'capture-line' })
  const y = projectWorldToMap(0, captureLineZ, projection).y
  const { innerX, innerWidth } = BRIEFING_MAP_FRAME

  g.append(
    svgEl('line', {
      x1: innerX + 2,
      y1: y,
      x2: innerX + innerWidth - 2,
      y2: y,
      class: 'briefing-map__capture-line',
    }),
    svgEl(
      'text',
      {
        x: roundCoord(innerX + innerWidth - 10),
        y: roundCoord(y - 6),
        class: 'briefing-map__capture-label',
      },
      '1 km capture line (schematic)',
    ),
  )

  return g
}

/** Draw the usable flyable sector limit and terrain edge outline in sector view. */
export function buildSectorBoundsLayer(
  world: CountrysideWorldSpec,
  projection: MapProjection,
): SVGGElement {
  const g = svgEl('g', { class: 'briefing-map__sector-bounds', 'data-feature': 'sector-bounds' })
  const envelope = deriveSectorEnvelope(world.sizeMeters)
  const flyRect = projectBoundsToMap(
    {
      minX: -envelope.turnStart,
      maxX: envelope.turnStart,
      minZ: -envelope.turnStart,
      maxZ: envelope.turnStart,
    },
    projection,
  )
  const terrainRect = projectBoundsToMap(
    {
      minX: -envelope.halfExtent,
      maxX: envelope.halfExtent,
      minZ: -envelope.halfExtent,
      maxZ: envelope.halfExtent,
    },
    projection,
  )
  const limitKm = (envelope.turnStart / 1000).toFixed(1)
  g.append(
    svgEl('rect', {
      x: terrainRect.x,
      y: terrainRect.y,
      width: terrainRect.width,
      height: terrainRect.height,
      class: 'briefing-map__terrain-edge',
    }),
    svgEl('rect', {
      x: flyRect.x,
      y: flyRect.y,
      width: flyRect.width,
      height: flyRect.height,
      class: 'briefing-map__flyable-limit',
      'data-turn-start': String(envelope.turnStart),
    }),
    svgEl(
      'text',
      {
        x: roundCoord(flyRect.x + 6),
        y: roundCoord(flyRect.y + 12),
        class: 'briefing-map__flyable-label',
      },
      `FLYABLE LIMIT · ±${limitKm} km`,
    ),
  )
  return g
}

/** Draw mission-specific operational markings without exposing unseen enemy positions. */
function buildMissionOverlayLayer(
  mission: Mission,
  world: CountrysideWorldSpec,
  patrolCenterZ: number,
  patrolRadiusMeters: number,
  defenceRadiusMeters: number,
  projection: MapProjection = OPERATIONAL_MAP_PROJECTION,
): SVGGElement {
  const g = svgEl('g', {
    class: `briefing-map__mission briefing-map__mission--${mission}`,
    'data-mission-overlay': mission,
  })

  if (mission === 'patrol') {
    const center = projectWorldToMap(0, patrolCenterZ)
    const radiusPx = projectMetersToMap(patrolRadiusMeters)
    const runwayNorth = projectWorldToMap(0, world.airfield.runwayBounds.minZ)

    // Schematic outbound bearing line from runway north threshold to patrol circle edge
    const lineEndY = roundCoord(center.y + radiusPx + 4)
    g.append(
      svgEl('line', {
        x1: runwayNorth.x,
        y1: roundCoord(runwayNorth.y - 6),
        x2: center.x,
        y2: lineEndY,
        class: 'briefing-map__schematic-track',
        'data-schematic': 'true',
      }),
      // Small north arrowhead on the schematic bearing line
      svgEl('polygon', {
        points: `${center.x},${lineEndY - 3} ${center.x - 4.5},${lineEndY + 6} ${center.x + 4.5},${lineEndY + 6}`,
        class: 'briefing-map__schematic-arrowhead',
        'data-schematic': 'true',
      }),
    )

    // True-to-scale patrol circle at (0, orders.patrol.z), r = 300 m
    g.append(
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: radiusPx,
        class: 'briefing-map__patrol-circle',
        'data-feature': 'patrol-circle',
      }),
      // Center crosshair at exact patrol point
      svgEl('line', {
        x1: roundCoord(center.x - 7),
        y1: center.y,
        x2: roundCoord(center.x + 7),
        y2: center.y,
        class: 'briefing-map__patrol-cross',
      }),
      svgEl('line', {
        x1: center.x,
        y1: roundCoord(center.y - 7),
        x2: center.x,
        y2: roundCoord(center.y + 7),
        class: 'briefing-map__patrol-cross',
      }),
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: 2.5,
        class: 'briefing-map__patrol-dot',
      }),
      svgEl(
        'text',
        { x: center.x, y: roundCoord(center.y - radiusPx - 9), class: 'briefing-map__objective-label' },
        `PATROL POINT · ${patrolRadiusMeters} m`,
      ),
      svgEl(
        'text',
        { x: roundCoord(center.x + 8), y: roundCoord((runwayNorth.y + lineEndY) * 0.5 + 3), class: 'briefing-map__bearing-note' },
        `${Math.abs(patrolCenterZ)} m N (schematic track)`,
      ),
    )
  } else if (mission === 'intercept') {
    // Approximate northern intercept direction ONLY — never expose enemy coordinates!
    const startPt = projectWorldToMap(0, world.airfield.runwayBounds.minZ - 35)
    const tipPt = projectWorldToMap(0, -1160)
    const midY = roundCoord((startPt.y + tipPt.y) * 0.5)

    // Soft broad directional fan (schematic northern sector)
    g.append(
      svgEl('path', {
        d: `M${startPt.x},${startPt.y} L${roundCoord(tipPt.x - 95)},${roundCoord(tipPt.y + 18)} Q${tipPt.x},${roundCoord(tipPt.y - 10)} ${roundCoord(tipPt.x + 95)},${roundCoord(tipPt.y + 18)} Z`,
        class: 'briefing-map__intercept-fan',
        'data-feature': 'intercept-direction',
        'data-schematic': 'true',
      }),
      // Bold dashed central bearing shaft pointing due north
      svgEl('line', {
        x1: startPt.x,
        y1: startPt.y,
        x2: tipPt.x,
        y2: roundCoord(tipPt.y + 14),
        class: 'briefing-map__intercept-shaft',
        'data-schematic': 'true',
      }),
      // Open chevron arrowhead pointing north
      svgEl('polyline', {
        points: `${roundCoord(tipPt.x - 14)},${roundCoord(tipPt.y + 24)} ${tipPt.x},${tipPt.y + 6} ${roundCoord(tipPt.x + 14)},${roundCoord(tipPt.y + 24)}`,
        class: 'briefing-map__intercept-chevron',
        'data-schematic': 'true',
      }),
      svgEl('polyline', {
        points: `${roundCoord(tipPt.x - 10)},${roundCoord(midY + 8)} ${tipPt.x},${roundCoord(midY - 6)} ${roundCoord(tipPt.x + 10)},${roundCoord(midY + 8)}`,
        class: 'briefing-map__intercept-chevron briefing-map__intercept-chevron--mid',
        'data-schematic': 'true',
      }),
      svgEl(
        'text',
        { x: tipPt.x, y: roundCoord(tipPt.y - 8), class: 'briefing-map__objective-label' },
        'NORTHERN INTERCEPT DIRECTION (SCHEMATIC)',
      ),
      svgEl(
        'text',
        { x: tipPt.x, y: roundCoord(midY + 26), class: 'briefing-map__bearing-note briefing-map__bearing-note--center' },
        'Approx. north · 3 min limit',
      ),
    )
  } else if (mission === 'defence') {
    const center = projectWorldToMap(world.airfield.center[0], world.airfield.center[2])
    const radiusPx = projectMetersToMap(defenceRadiusMeters)

    // True-to-scale 1 km airfield defence perimeter centered at Vert Galant (0, 0)
    g.append(
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: radiusPx,
        class: 'briefing-map__defence-ring',
        'data-feature': 'defence-perimeter',
      }),
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: roundCoord(radiusPx - 5),
        class: 'briefing-map__defence-inner',
      }),
      svgEl(
        'text',
        { x: center.x, y: roundCoord(center.y - radiusPx + 18), class: 'briefing-map__objective-label' },
        'DEFENCE PERIMETER · 1 km',
      ),
      svgEl(
        'text',
        { x: center.x, y: roundCoord(center.y + radiusPx - 10), class: 'briefing-map__bearing-note briefing-map__bearing-note--center' },
        'Stay inside perimeter · 90 s airborne',
      ),
    )
  } else if (mission === 'recon') {
    const target = orders.recon.reconTarget
    const center = projectWorldToMap(target.x, target.z, projection)
    const radiusPx = Math.max(8, projectMetersToMap(target.radiusMeters, projection))
    const runwayNorth = projectWorldToMap(0, world.airfield.runwayBounds.minZ - 30, projection)
    g.append(
      svgEl('line', {
        x1: runwayNorth.x,
        y1: runwayNorth.y,
        x2: center.x,
        y2: center.y,
        class: 'briefing-map__schematic-track',
        'data-schematic': 'true',
      }),
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: radiusPx,
        class: 'briefing-map__patrol-circle',
        'data-feature': 'recon-target',
      }),
      svgEl('circle', { cx: center.x, cy: center.y, r: 3, class: 'briefing-map__patrol-dot' }),
      svgEl(
        'text',
        { x: center.x, y: roundCoord(center.y - radiusPx - 8), class: 'briefing-map__objective-label' },
        `RECON · ${target.radiusMeters} m · ${target.observeSeconds} s`,
      ),
    )
  } else if (mission === 'escort') {
    const route = orders.escort.escortRoute
    const pts = [route.spawn, ...route.waypoints].map(p => projectWorldToMap(p.x, p.z, projection))
    const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')
    g.append(
      svgEl('path', {
        d: pathD,
        class: 'briefing-map__schematic-track',
        fill: 'none',
        'data-feature': 'escort-route',
      }),
    )
    route.waypoints.forEach((wp, i) => {
      const p = projectWorldToMap(wp.x, wp.z, projection)
      g.append(
        svgEl('circle', {
          cx: p.x,
          cy: p.y,
          r: 6,
          class: 'briefing-map__patrol-circle',
          'data-feature': `escort-wp-${i + 1}`,
        }),
        svgEl(
          'text',
          { x: roundCoord(p.x + 10), y: roundCoord(p.y + 4), class: 'briefing-map__bearing-note' },
          `WP ${i + 1}`,
        ),
      )
    })
  }

  return g
}

/** Build an authentic vintage compass rose / north arrow in the top-left corner. */
export function buildNorthArrow(): SVGGElement {
  const cx = 74
  const cy = 84
  const g = svgEl('g', {
    class: 'briefing-map__compass',
    'data-feature': 'north-arrow',
    transform: `translate(${cx}, ${cy})`,
  })

  g.append(
    svgEl('circle', { cx: 0, cy: 0, r: 22, class: 'briefing-map__compass-ring' }),
    svgEl('circle', { cx: 0, cy: 0, r: 19, class: 'briefing-map__compass-ring-inner' }),
    // E-W hairline
    svgEl('line', { x1: -16, y1: 0, x2: 16, y2: 0, class: 'briefing-map__compass-axis' }),
    // Split north star needle (west half dark ink, east half parchment)
    svgEl('polygon', { points: '0,-20 -5.5,0 0,-3', class: 'briefing-map__compass-north-dark' }),
    svgEl('polygon', { points: '0,-20 5.5,0 0,-3', class: 'briefing-map__compass-north-light' }),
    // South tail
    svgEl('polygon', { points: '0,16 -4,0 0,3 4,0', class: 'briefing-map__compass-south' }),
    svgEl('text', { x: 0, y: -25, class: 'briefing-map__compass-n' }, 'N'),
  )

  return g
}

function formatScaleDistance(meters: number): string {
  if (meters >= 1000) {
    const km = meters / 1000
    return Number.isInteger(km) ? `${km} km` : `${km.toFixed(1)} km`
  }
  return `${meters} m`
}

/** Build a true-to-scale graphic scale bar in the bottom-left corner. */
export function buildScaleBar(projection: MapProjection = OPERATIONAL_MAP_PROJECTION): SVGGElement {
  const x = 46
  const y = 498
  const fullMeters = projection.scaleBarMeters
  const halfMeters = fullMeters / 2
  const fullPx = projectMetersToMap(fullMeters, projection)
  const halfPx = projectMetersToMap(halfMeters, projection)
  const quarterPx = roundCoord(halfPx / 2)

  const g = svgEl('g', {
    class: 'briefing-map__scale-bar',
    'data-feature': 'scale-bar',
    'data-scale-meters': String(fullMeters),
  })

  // Backing parchment pill for crisp readability over terrain contours
  g.append(
    svgEl('rect', {
      x: x - 8,
      y: y - 16,
      width: fullPx + 28,
      height: 33,
      rx: 2,
      class: 'briefing-map__scale-plate',
    }),
    // Alternating bar segments
    svgEl('rect', { x, y, width: quarterPx, height: 6, class: 'briefing-map__scale-seg--dark' }),
    svgEl('rect', { x: x + quarterPx, y, width: quarterPx, height: 6, class: 'briefing-map__scale-seg--light' }),
    svgEl('rect', { x: x + halfPx, y, width: halfPx, height: 6, class: 'briefing-map__scale-seg--dark' }),
    svgEl('rect', { x, y, width: fullPx, height: 6, class: 'briefing-map__scale-outline' }),
    // Tick labels
    svgEl('text', { x, y: y - 4, class: 'briefing-map__scale-tick' }, '0'),
    svgEl('text', { x: x + halfPx, y: y - 4, class: 'briefing-map__scale-tick' }, formatScaleDistance(halfMeters)),
    svgEl('text', { x: x + fullPx, y: y - 4, class: 'briefing-map__scale-tick' }, formatScaleDistance(fullMeters)),
  )

  return g
}

interface LegendItem {
  readonly kind: string
  readonly label: string
  readonly schematic?: boolean
}

function getMissionSummary(mission: Mission, patrolCenterZ: number, patrolRadiusMeters: number, defenceRadiusMeters: number): {
  readonly ariaSummary: string
  readonly legendObjective: LegendItem
  readonly schematicNote: string
} {
  if (mission === 'patrol') {
    return {
      ariaSummary: `Operational map of Vert Galant airfield and Picardy sector. North is up. Combat Patrol circle is ${Math.abs(patrolCenterZ)} meters north with a ${patrolRadiusMeters} meter radius. Return south to Vert Galant runway or green service apron.`,
      legendObjective: { kind: 'patrol', label: `Patrol circle (${patrolRadiusMeters} m)` },
      schematicNote: 'Schematic: outbound north track & 1 km capture line.',
    }
  }
  if (mission === 'intercept') {
    return {
      ariaSummary: 'Operational map of Vert Galant airfield and Picardy sector. North is up. Approximate northern intercept direction shown schematically; exact enemy positions are not plotted. Return south to Vert Galant runway or green service apron.',
      legendObjective: { kind: 'intercept', label: 'Northern intercept (schematic)', schematic: true },
      schematicNote: 'Schematic: approximate northern intercept arrow & 1 km capture line. Enemy positions unseen.',
    }
  }
  return {
    ariaSummary: `Operational map of Vert Galant airfield and Picardy sector. North is up. Airfield defence perimeter circle is centered on Vert Galant with a ${defenceRadiusMeters} meter radius. Land on the runway or green service apron to report.`,
    legendObjective: { kind: 'defence', label: `Defence perimeter (${defenceRadiusMeters / 1000} km)` },
    schematicNote: 'Schematic: 1 km capture line. Enemy raiders unseen.',
  }
}

let mapSequence = 0

/**
 * Create a lightweight, read-only WWI operational paper map for campaign briefings.
 * Reads world geometry from WESTERN_FRONT_WORLD_SPEC and mission definitions from orders.
 */
export function createBriefingMap(data: BriefingMapData): HTMLElement {
  mapSequence += 1
  const baseId = `briefing-map-${mapSequence}`
  const titleId = `${baseId}-title`
  const descId = `${baseId}-desc`
  const clipId = `${baseId}-clip`

  const world = data.world ?? WESTERN_FRONT_WORLD_SPEC
  const projection = data.viewMode === 'sector'
    ? deriveSectorMapProjection(world)
    : OPERATIONAL_MAP_PROJECTION
  const patrolCenterZ = data.patrolCenterZ ?? orders.patrol.z
  const patrolRadiusMeters = data.patrolRadiusMeters ?? BRIEFING_MAP_GEOMETRY.patrolRadiusMeters
  const defenceRadiusMeters = data.defenceRadiusMeters ?? BRIEFING_MAP_GEOMETRY.defenceRadiusMeters
  const captureLineZ = data.captureLineZ ?? BRIEFING_MAP_GEOMETRY.captureLineZ
  const sectorLabel = data.sectorLabel?.trim() || 'Picardy'
  const homeLabel = data.homeAirfieldLabel?.trim() || 'Vert Galant'

  const summary = getMissionSummary(data.mission, patrolCenterZ, patrolRadiusMeters, defenceRadiusMeters)

  const figure = document.createElement('figure')
  figure.className = 'briefing-map'
  figure.dataset.mission = data.mission
  figure.dataset.section = 'operational-map'
  figure.dataset.coverage = projection.mode

  // Compact vintage map header bar
  const header = document.createElement('div')
  header.className = 'briefing-map__header'

  const heading = document.createElement('span')
  heading.className = 'briefing-map__title'
  heading.textContent = `${projection.mode === 'sector' ? 'Sector map' : 'Operational map'} · ${sectorLabel}`

  const meta = document.createElement('span')
  meta.className = 'briefing-map__meta'
  meta.textContent = `North up · Grid ${formatScaleDistance(projection.gridStepMeters)}`

  header.append(heading, meta)
  figure.append(header)

  // Inline SVG map canvas
  const svg = svgEl('svg', {
    class: 'briefing-map__svg',
    viewBox: `0 0 ${BRIEFING_MAP_FRAME.viewWidth} ${BRIEFING_MAP_FRAME.viewHeight}`,
    role: 'img',
    'aria-labelledby': `${titleId} ${descId}`,
  })

  svg.append(
    svgEl('title', { id: titleId }, `${orders[data.mission].title} operational map — ${sectorLabel}`),
    svgEl('desc', { id: descId }, summary.ariaSummary),
  )

  const defs = svgEl('defs')
  const clipPath = svgEl('clipPath', { id: clipId })
  clipPath.append(
    svgEl('rect', {
      x: BRIEFING_MAP_FRAME.innerX,
      y: BRIEFING_MAP_FRAME.innerY,
      width: BRIEFING_MAP_FRAME.innerWidth,
      height: BRIEFING_MAP_FRAME.innerHeight,
    }),
  )
  defs.append(clipPath)
  svg.append(defs)

  // Base parchment background
  svg.append(
    svgEl('rect', {
      x: 0,
      y: 0,
      width: BRIEFING_MAP_FRAME.viewWidth,
      height: BRIEFING_MAP_FRAME.viewHeight,
      class: 'briefing-map__paper',
    }),
  )

  // Clipped map interior: terrain contours, river, landmarks, airfield, capture line, mission overlay
  const interior = svgEl('g', { 'clip-path': `url(#${clipId})` })

  // Subtle folded-paper crease lines
  interior.append(
    svgEl('line', {
      x1: BRIEFING_MAP_FRAME.innerX + BRIEFING_MAP_FRAME.innerWidth * 0.5,
      y1: BRIEFING_MAP_FRAME.innerY,
      x2: BRIEFING_MAP_FRAME.innerX + BRIEFING_MAP_FRAME.innerWidth * 0.5,
      y2: BRIEFING_MAP_FRAME.innerY + BRIEFING_MAP_FRAME.innerHeight,
      class: 'briefing-map__fold',
    }),
    svgEl('line', {
      x1: BRIEFING_MAP_FRAME.innerX,
      y1: BRIEFING_MAP_FRAME.innerY + BRIEFING_MAP_FRAME.innerHeight * 0.5,
      x2: BRIEFING_MAP_FRAME.innerX + BRIEFING_MAP_FRAME.innerWidth,
      y2: BRIEFING_MAP_FRAME.innerY + BRIEFING_MAP_FRAME.innerHeight * 0.5,
      class: 'briefing-map__fold',
    }),
  )

  // Topographic elevation contours sampled from sampleTerrainHeight
  const contoursGroup = svgEl('g', { class: 'briefing-map__contours', 'data-layer': 'contours' })
  for (const contour of buildTerrainContourPaths(world, [12, 22, 34, 48], 30, 25, projection)) {
    if (!contour.d) continue
    contoursGroup.append(
      svgEl('path', {
        d: contour.d,
        class: contour.level >= 34 ? 'briefing-map__contour briefing-map__contour--major' : 'briefing-map__contour',
      }),
    )
  }
  interior.append(contoursGroup)

  // Meandering Somme river from sampleRiverCenterX / sampleRiverHalfWidth
  const riverGroup = svgEl('g', { class: 'briefing-map__river-layer', 'data-layer': 'river' })
  riverGroup.append(
    svgEl('path', { d: buildRiverPolygonPath(50, projection), class: 'briefing-map__river-fill' }),
    svgEl('path', { d: buildRiverCenterPath(50, projection), class: 'briefing-map__river-sheen' }),
  )
  const riverLabelPt = projectWorldToMap(sampleRiverCenterX(-120) + 72, -120, projection)
  riverGroup.append(
    svgEl(
      'text',
      {
        x: riverLabelPt.x,
        y: riverLabelPt.y,
        transform: `rotate(80 ${riverLabelPt.x} ${riverLabelPt.y})`,
        class: 'briefing-map__river-label',
      },
      'Somme',
    ),
  )
  interior.append(riverGroup)

  // Deterministic roads, supply routes, railway, and front-line trench belts
  interior.append(buildBattlefieldFeaturesLayer(world, projection))

  // Flyable limit & terrain perimeter in sector view
  if (projection.mode === 'sector') {
    interior.append(buildSectorBoundsLayer(world, projection))
  }

  // Countryside & operational landmarks (woodlot, villages, stone bridge, depot, battery, front line)
  interior.append(buildLandmarksLayer(world, projection))

  // 1 km capture line (schematic)
  interior.append(buildCaptureLineLayer(captureLineZ, projection))

  // Vert Galant airfield (runway, green apron, hangars)
  interior.append(buildAirfieldLayer(world, homeLabel, projection))

  // Mission-specific tactical overlay
  interior.append(
    buildMissionOverlayLayer(data.mission, world, patrolCenterZ, patrolRadiusMeters, defenceRadiusMeters, projection),
  )

  // Cartographic instruments inside the neatline
  interior.append(buildNorthArrow(), buildScaleBar(projection))

  svg.append(interior)

  // Neatline frame and military grid on top of edges
  svg.append(buildNeatlineAndGrid(projection))

  figure.append(svg)

  // Accessible legend & schematic disclosure in <figcaption>
  const caption = document.createElement('figcaption')
  caption.className = 'briefing-map__caption'

  const legend = document.createElement('ul')
  legend.className = 'briefing-map__legend'

  const items: LegendItem[] = [
    { kind: 'runway', label: `${homeLabel} runway` },
    { kind: 'apron', label: 'Green service apron' },
    summary.legendObjective,
  ]

  for (const item of items) {
    const li = document.createElement('li')
    li.className = 'briefing-map__legend-item'
    const swatch = document.createElement('span')
    swatch.className = `briefing-map__swatch briefing-map__swatch--${item.kind}`
    swatch.setAttribute('aria-hidden', 'true')
    const text = document.createElement('span')
    text.textContent = item.label
    li.append(swatch, text)
    legend.append(li)
  }

  const note = document.createElement('p')
  note.className = 'briefing-map__schematic-note'
  note.dataset.field = 'map-schematic-note'
  note.textContent = summary.schematicNote

  caption.append(legend, note)
  figure.append(caption)

  return figure
}
