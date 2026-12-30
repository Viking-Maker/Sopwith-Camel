import '../campaign/presentation/briefing-map.css'
import './tactical-map.css'
import { orders } from '../campaign/orders'
import {
  BRIEFING_MAP_FRAME,
  OPERATIONAL_MAP_PROJECTION,
  buildAirfieldLayer,
  buildBattlefieldFeaturesLayer,
  buildCaptureLineLayer,
  buildLandmarksLayer,
  buildNeatlineAndGrid,
  buildNorthArrow,
  buildRiverCenterPath,
  buildRiverPolygonPath,
  buildScaleBar,
  buildSectorBoundsLayer,
  buildTerrainContourPaths,
  deriveSectorMapProjection,
  projectMetersToMap,
  projectWorldToMap,
  roundCoord,
  svgEl,
  type MapCoverageMode,
  type MapProjection,
} from '../campaign/presentation/briefing-map'
import { sampleRiverCenterX, WESTERN_FRONT_WORLD_SPEC } from '../world/terrain'
import type { CountrysideWorldSpec } from '../world/types'
import {
  clampPointToFrame,
  recommendMapCoverage,
  type TacticalHostileSnapshot,
  type TacticalMapSnapshot,
} from './tactical-map-model'

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function buildStatusSummary(snapshot: TacticalMapSnapshot): {
  readonly missionStatus: string
  readonly isReturnAlert: boolean
  readonly ariaDesc: string
  readonly visibilityNote: string
} {
  const homeDist = snapshot.home.distanceMeters
  const homeBrg = String(snapshot.home.bearingDeg).padStart(3, '0')
  const heading = String(snapshot.player.headingDeg).padStart(3, '0')
  const playerDesc = `Player at heading ${snapshot.player.cardinal} ${heading} degrees, altitude ${snapshot.player.altitudeMeters} meters.`
  const wingDesc = !snapshot.wingman.present
    ? 'Solo flight with no wingman assigned.'
    : snapshot.wingman.destroyed
      ? 'No. 2 is down.'
      : snapshot.wingman.spotted
        ? `No. 2 is ${snapshot.wingman.statusLabel} at ${snapshot.wingman.rangeMeters} meters.`
        : `No. 2 is ${snapshot.wingman.statusLabel}.`
  const hostileDesc = snapshot.hostiles.length === 0
    ? 'No hostile aircraft currently spotted.'
    : `${snapshot.hostiles.map(h => `${h.label} at ${h.rangeMeters} meters`).join(', ')}.`

  if (snapshot.mission === 'free-flight') {
    const loc = snapshot.stopped && snapshot.atBase
      ? `Parked at ${snapshot.homeAirfieldLabel}`
      : `Home ${homeBrg}° · ${homeDist} m`
    return {
      missionStatus: loc,
      isReturnAlert: false,
      ariaDesc: `Sector navigation map for Free Flight. ${loc}. ${playerDesc} ${hostileDesc}`,
      visibilityNote: 'Contacts appear only within sight and clear line of sight. Dashed border marks smooth turn-back.',
    }
  }

  if (snapshot.objective) {
    const outcomeLabel = snapshot.objective === 'completed'
      ? 'Objective complete'
      : snapshot.objective === 'withdrawn'
        ? 'Withdrawn'
        : 'Objective failed'
    if (snapshot.stopped && snapshot.atBase) {
      return {
        missionStatus: `${outcomeLabel}\nAt ${snapshot.homeAirfieldLabel} (file in Pause)`,
        isReturnAlert: true,
        ariaDesc: `In-flight tactical map. ${outcomeLabel}. Parked at ${snapshot.homeAirfieldLabel}. ${playerDesc} ${wingDesc} ${hostileDesc}`,
        visibilityNote: 'Snapshot frozen while paused. File your report from Pause once ready.',
      }
    }
    if (snapshot.stopped && !snapshot.atBase) {
      return {
        missionStatus: `${outcomeLabel}\nStopped off field`,
        isReturnAlert: true,
        ariaDesc: `In-flight tactical map. ${outcomeLabel}. Stopped off field, ${homeDist} meters bearing ${homeBrg} degrees from ${snapshot.homeAirfieldLabel}. ${playerDesc} ${wingDesc} ${hostileDesc}`,
        visibilityNote: 'Snapshot frozen while paused. Stopped away from the home strip.',
      }
    }
    return {
      missionStatus: `${outcomeLabel}\nReturn ${homeBrg}° · ${homeDist} m`,
      isReturnAlert: true,
      ariaDesc: `In-flight tactical map. ${outcomeLabel}. Return to ${snapshot.homeAirfieldLabel}, bearing ${homeBrg} degrees, ${homeDist} meters. ${playerDesc} ${wingDesc} ${hostileDesc}`,
      visibilityNote: 'Contacts shown only within sight and clear line of sight. Snapshot frozen while paused.',
    }
  }

  if (snapshot.mission === 'patrol') {
    const stage = snapshot.patrolVisited
      ? 'Clear patrol area'
      : `Fly to patrol circle (${snapshot.patrolRadiusMeters} m)`
    return {
      missionStatus: stage,
      isReturnAlert: false,
      ariaDesc: `In-flight tactical map for Combat Patrol. ${stage}. ${playerDesc} ${wingDesc} ${hostileDesc}`,
      visibilityNote: 'Contacts shown only within sight and clear line of sight. Snapshot frozen while paused.',
    }
  }

  if (snapshot.mission === 'defence') {
    const clock = snapshot.timerSeconds !== null ? ` · ${formatClock(snapshot.timerSeconds)}` : ''
    return {
      missionStatus: `Hold 1 km perimeter${clock}`,
      isReturnAlert: false,
      ariaDesc: `In-flight tactical map for Airfield Defence. Stay within 1 kilometer of ${snapshot.homeAirfieldLabel}${clock}. ${playerDesc} ${wingDesc} ${hostileDesc}`,
      visibilityNote: 'Contacts shown only within sight and clear line of sight. Snapshot frozen while paused.',
    }
  }

  const clock = snapshot.timerSeconds !== null ? ` · ${formatClock(snapshot.timerSeconds)}` : ''
  const targetNote = snapshot.interceptTargetSpotted
    ? `Dr.I 1 spotted${clock}`
    : `Search north for Dr.I 1${clock}`
  return {
    missionStatus: targetNote,
    isReturnAlert: false,
    ariaDesc: `In-flight tactical map for Interception. ${snapshot.interceptTargetSpotted ? 'Dr.I 1 is currently spotted.' : 'Dr.I 1 is not spotted; approximate northern search sector shown schematically.'} ${playerDesc} ${wingDesc} ${hostileDesc}`,
    visibilityNote: snapshot.interceptTargetSpotted
      ? 'Dr.I 1 currently spotted within sight. Other contacts hidden unless in clear line of sight. Snapshot frozen while paused.'
      : 'Northern intercept direction is schematic. Dr.I 1 and hostiles appear only when spotted in clear line of sight. Snapshot frozen while paused.',
  }
}

/** Build the mission objective layer (patrol circle, defence ring, or schematic intercept sector). */
function buildObjectiveOverlay(
  snapshot: TacticalMapSnapshot,
  world: CountrysideWorldSpec,
  projection: MapProjection,
): SVGGElement {
  const g = svgEl('g', {
    class: [
      'briefing-map__mission',
      `briefing-map__mission--${snapshot.mission}`,
      snapshot.objective ? 'tactical-map__objective-muted' : '',
    ].filter(Boolean).join(' '),
    'data-mission-overlay': snapshot.mission,
  })

  if (snapshot.mission === 'free-flight') return g

  if (snapshot.mission === 'patrol') {
    const center = projectWorldToMap(0, snapshot.patrolCenterZ, projection)
    const radiusPx = projectMetersToMap(snapshot.patrolRadiusMeters, projection)
    g.append(
      svgEl('circle', {
        cx: center.x,
        cy: center.y,
        r: radiusPx,
        class: 'briefing-map__patrol-circle',
        'data-feature': 'patrol-circle',
      }),
      svgEl('line', {
        x1: roundCoord(center.x - 6),
        y1: center.y,
        x2: roundCoord(center.x + 6),
        y2: center.y,
        class: 'briefing-map__patrol-cross',
      }),
      svgEl('line', {
        x1: center.x,
        y1: roundCoord(center.y - 6),
        x2: center.x,
        y2: roundCoord(center.y + 6),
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
        { x: center.x, y: roundCoord(center.y - radiusPx - 8), class: 'briefing-map__objective-label' },
        snapshot.patrolVisited ? 'PATROL VISITED · 300 m' : `PATROL POINT · ${snapshot.patrolRadiusMeters} m`,
      ),
    )
  } else if (snapshot.mission === 'defence') {
    const center = projectWorldToMap(snapshot.home.x, snapshot.home.z, projection)
    const radiusPx = projectMetersToMap(snapshot.defenceRadiusMeters, projection)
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
        r: roundCoord(Math.max(4, radiusPx - 5)),
        class: 'briefing-map__defence-inner',
      }),
      svgEl(
        'text',
        { x: center.x, y: roundCoord(center.y - radiusPx + 18), class: 'briefing-map__objective-label' },
        'DEFENCE PERIMETER · 1 km',
      ),
    )
  } else if (snapshot.mission === 'intercept' && !snapshot.interceptTargetSpotted && !snapshot.objective) {
    // Only draw the schematic northern search sector when Dr.I 1 is not spotted.
    const startPt = projectWorldToMap(0, world.airfield.runwayBounds.minZ - 35, projection)
    const tipPt = projectWorldToMap(0, -1160, projection)
    const midY = roundCoord((startPt.y + tipPt.y) * 0.5)
    const fanHalfW = roundCoord(projectMetersToMap(475, projection))
    g.append(
      svgEl('path', {
        d: `M${startPt.x},${startPt.y} L${roundCoord(tipPt.x - fanHalfW)},${roundCoord(tipPt.y + 18)} Q${tipPt.x},${roundCoord(tipPt.y - 10)} ${roundCoord(tipPt.x + fanHalfW)},${roundCoord(tipPt.y + 18)} Z`,
        class: 'briefing-map__intercept-fan',
        'data-feature': 'intercept-direction',
        'data-schematic': 'true',
      }),
      svgEl('line', {
        x1: startPt.x,
        y1: startPt.y,
        x2: tipPt.x,
        y2: roundCoord(tipPt.y + 14),
        class: 'briefing-map__intercept-shaft',
        'data-schematic': 'true',
      }),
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
        'SEARCH NORTH (SCHEMATIC)',
      ),
    )
  } else if (snapshot.mission === 'recon' && snapshot.recon) {
    const r = snapshot.recon
    const center = projectWorldToMap(r.x, r.z, projection)
    const radiusPx = Math.max(8, projectMetersToMap(r.radiusMeters, projection))
    g.append(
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
        r.completed ? 'OBSERVED' : `RECON · ${Math.ceil(r.requiredSeconds - r.observedSeconds)} s`,
      ),
    )
  } else if (snapshot.mission === 'escort') {
    const route = orders.escort.escortRoute
    const pts = [route.spawn, ...route.waypoints].map(p => projectWorldToMap(p.x, p.z, projection))
    g.append(
      svgEl('path', {
        d: pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' '),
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
          r: 5.5,
          class: 'briefing-map__patrol-circle',
          'data-feature': `escort-wp-${i + 1}`,
        }),
        svgEl('text', { x: roundCoord(p.x + 9), y: roundCoord(p.y + 4), class: 'briefing-map__bearing-note' }, `WP ${i + 1}`),
      )
    })
    if (snapshot.escort && !snapshot.escort.destroyed) {
      const ep = projectWorldToMap(snapshot.escort.x, snapshot.escort.z, projection)
      g.append(
        svgEl('circle', {
          cx: ep.x,
          cy: ep.y,
          r: 5.5,
          fill: '#235e3e',
          stroke: '#f7f1e1',
          'stroke-width': 1.5,
          'data-feature': 'escort-aircraft',
        }),
        svgEl('text', { x: roundCoord(ep.x + 9), y: roundCoord(ep.y - 6), class: 'briefing-map__objective-label' }, 'ESCORT'),
      )
    }
  }

  return g
}

/** Highlight home airfield and draw a bearing line back to base once the objective resolves. */
function buildReturnOverlay(snapshot: TacticalMapSnapshot, projection: MapProjection): SVGGElement | null {
  if (!snapshot.home.highlightReturn) return null
  const g = svgEl('g', {
    class: 'tactical-map__return-layer',
    'data-feature': 'return-guidance',
  })

  const homePt = projectWorldToMap(snapshot.home.x, snapshot.home.z, projection)
  const playerClamped = clampPointToFrame(projectWorldToMap(snapshot.player.x, snapshot.player.z, projection), 18)

  // Highlight ring around Vert Galant home field
  const ringR = projection.mode === 'sector' ? 20 : 34
  g.append(
    svgEl('circle', {
      cx: homePt.x,
      cy: homePt.y,
      r: ringR,
      class: 'tactical-map__home-ring',
    }),
    svgEl(
      'text',
      {
        x: homePt.x,
        y: roundCoord(homePt.y + ringR + 16),
        'text-anchor': 'middle',
        class: 'tactical-map__home-badge',
      },
      `HOME · ${snapshot.homeAirfieldLabel.toUpperCase()}`,
    ),
  )

  const dx = homePt.x - playerClamped.point.x
  const dy = homePt.y - playerClamped.point.y
  const len = Math.hypot(dx, dy)
  if (!snapshot.atBase && len > 24) {
    const ux = dx / len
    const uy = dy / len
    const startX = roundCoord(playerClamped.point.x + ux * 14)
    const startY = roundCoord(playerClamped.point.y + uy * 14)
    const endX = roundCoord(homePt.x - ux * 16)
    const endY = roundCoord(homePt.y - uy * 16)
    const angleDeg = roundCoord(Math.atan2(dy, dx) * 180 / Math.PI)
    g.append(
      svgEl('line', {
        x1: startX,
        y1: startY,
        x2: endX,
        y2: endY,
        class: 'tactical-map__return-line',
        'data-feature': 'return-line',
      }),
      svgEl('polygon', {
        points: '6,0 -5,-4.5 -5,4.5',
        transform: `translate(${endX}, ${endY}) rotate(${angleDeg})`,
        class: 'tactical-map__return-arrow',
      }),
    )
  }

  return g
}

/** Crisp top-down biplane/triplane glyph pointing north (0 deg). */
function aircraftPath(kind: 'player' | 'wingman' | 'hostile'): string {
  if (kind === 'hostile') {
    // Recognizable Fokker Dr.I triplane silhouette with flat broad upper wing
    return 'M0,-10 L2.2,-4 L10.5,-3.5 L10.5,-0.5 L2.2,0.5 L1.8,6.5 L5.5,8 L5.5,9.6 L0,8.6 L-5.5,9.6 L-5.5,8 L-1.8,6.5 L-2.2,0.5 L-10.5,-0.5 L-10.5,-3.5 L-2.2,-4 Z'
  }
  // Sopwith Camel silhouette
  return 'M0,-11 L2.1,-4.5 L11,-3.5 L11,-0.3 L2.1,0.7 L1.5,6.5 L5.5,8.2 L5.5,9.8 L0,8.8 L-5.5,9.8 L-5.5,8.2 L-1.5,6.5 L-2.1,0.7 L-11,-0.3 L-11,-3.5 L-2.1,-4.5 Z'
}

function buildHostileMarker(
  hostile: TacticalHostileSnapshot,
  labelSide: 'above' | 'below' | 'left' | 'right',
  projection: MapProjection,
): SVGGElement {
  const clamped = clampPointToFrame(projectWorldToMap(hostile.x, hostile.z, projection), 18)
  const pt = clamped.point
  const g = svgEl('g', {
    class: 'tactical-map__unit tactical-map__unit--hostile',
    'data-contact': hostile.id,
    'data-role': hostile.role,
    'data-heading': String(hostile.headingDeg),
    'data-clamped': String(clamped.clamped),
    ...(hostile.isInterceptTarget ? { 'data-intercept-target': 'true' } : {}),
  })

  if (hostile.isInterceptTarget) {
    g.append(
      svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: 17,
        class: 'tactical-map__marker-ring--intercept',
      }),
    )
  } else if (hostile.isSelectedTarget) {
    g.append(
      svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: 14.5,
        class: 'tactical-map__marker-ring--selected',
      }),
    )
  }

  const labelText = hostile.isInterceptTarget ? `${hostile.label} · TARGET` : hostile.label
  let labelX = pt.x
  let labelY = roundCoord(pt.y - 16)
  let anchor: 'middle' | 'start' | 'end' = 'middle'
  if (labelSide === 'below') {
    labelY = roundCoord(pt.y + 24)
  } else if (labelSide === 'left') {
    labelX = roundCoord(pt.x - (hostile.isInterceptTarget ? 21 : 15))
    labelY = roundCoord(pt.y + 4)
    anchor = 'end'
  } else if (labelSide === 'right') {
    labelX = roundCoord(pt.x + (hostile.isInterceptTarget ? 21 : 15))
    labelY = roundCoord(pt.y + 4)
    anchor = 'start'
  }

  g.append(
    svgEl('circle', {
      cx: pt.x,
      cy: pt.y,
      r: 11.5,
      class: 'tactical-map__marker-ring tactical-map__marker-ring--hostile',
    }),
    svgEl('path', {
      d: aircraftPath('hostile'),
      transform: `translate(${pt.x}, ${pt.y}) rotate(${hostile.headingDeg})`,
      class: 'tactical-map__aircraft--hostile',
    }),
    svgEl(
      'text',
      {
        x: labelX,
        y: labelY,
        ...(anchor !== 'middle' ? { 'text-anchor': anchor, style: `text-anchor: ${anchor}` } : {}),
        class: 'tactical-map__unit-label tactical-map__unit-label--hostile',
      },
      labelText,
    ),
  )

  if (clamped.clamped) {
    const offY = labelSide === 'below' ? roundCoord(pt.y + 37) : roundCoord(pt.y + 21)
    g.append(
      svgEl('text', { x: pt.x, y: offY, class: 'tactical-map__clamp-badge' }, 'OFF MAP'),
    )
  }
  return g
}

function buildContactsLayer(snapshot: TacticalMapSnapshot, projection: MapProjection): SVGGElement {
  const g = svgEl('g', { class: 'tactical-map__contacts', 'data-layer': 'contacts' })

  // Resolve hostile label sides so close V-formation pairs never overlap or clip the top border
  const projectedHostiles = snapshot.hostiles.map(hostile => ({
    hostile,
    pt: clampPointToFrame(projectWorldToMap(hostile.x, hostile.z, projection), 18).point,
  }))
  const hostilesClose =
    projectedHostiles.length >= 2 &&
    Math.hypot(
      projectedHostiles[0]!.pt.x - projectedHostiles[1]!.pt.x,
      projectedHostiles[0]!.pt.y - projectedHostiles[1]!.pt.y,
    ) < 52

  for (let i = 0; i < projectedHostiles.length; i++) {
    const { hostile, pt } = projectedHostiles[i]!
    let side: 'above' | 'below' | 'left' | 'right' =
      pt.y < BRIEFING_MAP_FRAME.innerY + 34 ? 'below' : 'above'
    if (hostilesClose) {
      const other = projectedHostiles[i === 0 ? 1 : 0]!.pt
      side = pt.x <= other.x ? 'left' : 'right'
    }
    g.append(buildHostileMarker(hostile, side, projection))
  }

  if (snapshot.wingman.present && !snapshot.wingman.destroyed && snapshot.wingman.spotted &&
      snapshot.wingman.x !== null && snapshot.wingman.z !== null && snapshot.wingman.headingDeg !== null) {
    const clamped = clampPointToFrame(projectWorldToMap(snapshot.wingman.x, snapshot.wingman.z, projection), 18)
    const pt = clamped.point
    const wingGroup = svgEl('g', {
      class: 'tactical-map__unit tactical-map__unit--wingman',
      'data-feature': 'wingman-marker',
      'data-heading': String(snapshot.wingman.headingDeg),
      'data-clamped': String(clamped.clamped),
    })
    wingGroup.append(
      svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: 11.5,
        class: 'tactical-map__marker-ring tactical-map__marker-ring--wingman',
      }),
      svgEl('path', {
        d: aircraftPath('wingman'),
        transform: `translate(${pt.x}, ${pt.y}) rotate(${snapshot.wingman.headingDeg})`,
        class: 'tactical-map__aircraft--wingman',
      }),
      svgEl(
        'text',
        {
          x: pt.x,
          y: roundCoord(pt.y + 23),
          class: 'tactical-map__unit-label tactical-map__unit-label--wingman',
        },
        'No. 2',
      ),
    )
    g.append(wingGroup)
  }

  // Player marker (always present)
  const playerClamped = clampPointToFrame(projectWorldToMap(snapshot.player.x, snapshot.player.z, projection), 18)
  const p = playerClamped.point
  const headingRad = snapshot.player.headingDeg * Math.PI / 180
  const noseEndX = roundCoord(p.x + Math.sin(headingRad) * 28)
  const noseEndY = roundCoord(p.y - Math.cos(headingRad) * 28)

  const playerGroup = svgEl('g', {
    class: 'tactical-map__unit tactical-map__unit--player',
    'data-feature': 'player-marker',
    'data-heading': String(snapshot.player.headingDeg),
    'data-clamped': String(playerClamped.clamped),
  })
  playerGroup.append(
    svgEl('line', {
      x1: p.x,
      y1: p.y,
      x2: noseEndX,
      y2: noseEndY,
      class: 'tactical-map__heading-tick',
    }),
    svgEl('circle', {
      cx: p.x,
      cy: p.y,
      r: 13,
      class: 'tactical-map__marker-ring tactical-map__marker-ring--player',
    }),
    svgEl('path', {
      d: aircraftPath('player'),
      transform: `translate(${p.x}, ${p.y}) rotate(${snapshot.player.headingDeg})`,
      class: 'tactical-map__aircraft--player',
    }),
    svgEl(
      'text',
      {
        x: p.x,
        y: roundCoord(p.y - 17),
        class: 'tactical-map__unit-label tactical-map__unit-label--player',
      },
      playerClamped.clamped ? 'YOU · OFF MAP' : 'YOU',
    ),
  )
  g.append(playerGroup)

  return g
}

function addReadoutRow(dl: HTMLDListElement, label: string, value: string, field: string, modifier?: string) {
  const row = document.createElement('div')
  row.className = modifier ? `tactical-map__readout-row ${modifier}` : 'tactical-map__readout-row'
  const dt = document.createElement('dt')
  dt.textContent = label
  const dd = document.createElement('dd')
  dd.dataset.field = field
  dd.textContent = value
  row.append(dt, dd)
  dl.append(row)
}

function addLegendItem(list: HTMLUListElement, swatchKind: string, label: string) {
  const li = document.createElement('li')
  li.className = 'briefing-map__legend-item'
  const swatch = document.createElement('span')
  swatch.className = `briefing-map__swatch briefing-map__swatch--${swatchKind}`
  swatch.setAttribute('aria-hidden', 'true')
  const text = document.createElement('span')
  text.textContent = label
  li.append(swatch, text)
  list.append(li)
}

let tacticalMapSeq = 0

/** Render a read-only in-flight tactical map from a frozen snapshot, reusing AG15 base cartography. */
export function renderTacticalMap(
  snapshot: TacticalMapSnapshot,
  world: CountrysideWorldSpec = WESTERN_FRONT_WORLD_SPEC,
  coverageMode?: MapCoverageMode,
): HTMLElement {
  tacticalMapSeq += 1
  const baseId = `tactical-map-${tacticalMapSeq}`
  const titleId = `${baseId}-title`
  const descId = `${baseId}-desc`
  const clipId = `${baseId}-clip`

  const resolvedMode = coverageMode ?? recommendMapCoverage(snapshot, world)
  const projection = resolvedMode === 'sector'
    ? deriveSectorMapProjection(world)
    : OPERATIONAL_MAP_PROJECTION
  const gridLabel = projection.gridStepMeters >= 1000
    ? `${projection.gridStepMeters / 1000} km`
    : `${projection.gridStepMeters} m`

  const summary = buildStatusSummary(snapshot)

  const figure = document.createElement('figure')
  figure.className = 'briefing-map tactical-map'
  figure.dataset.mission = snapshot.mission
  figure.dataset.tick = String(snapshot.tick)
  figure.dataset.coverage = projection.mode
  if (snapshot.objective) figure.dataset.objective = snapshot.objective

  // Header
  const header = document.createElement('div')
  header.className = 'briefing-map__header'
  const heading = document.createElement('span')
  heading.className = 'briefing-map__title'
  heading.textContent = `${snapshot.missionTitle} · ${snapshot.sectorLabel}`
  const meta = document.createElement('span')
  meta.className = 'briefing-map__meta'
  meta.textContent = `North up · Grid ${gridLabel}`
  header.append(heading, meta)

  // Inline SVG reusing AG15 base cartography
  const svg = svgEl('svg', {
    class: 'briefing-map__svg',
    viewBox: `0 0 ${BRIEFING_MAP_FRAME.viewWidth} ${BRIEFING_MAP_FRAME.viewHeight}`,
    role: 'img',
    'aria-labelledby': `${titleId} ${descId}`,
  })
  svg.append(
    svgEl('title', { id: titleId }, `${snapshot.missionTitle} tactical map — ${snapshot.sectorLabel}`),
    svgEl('desc', { id: descId }, summary.ariaDesc),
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

  svg.append(
    svgEl('rect', {
      x: 0,
      y: 0,
      width: BRIEFING_MAP_FRAME.viewWidth,
      height: BRIEFING_MAP_FRAME.viewHeight,
      class: 'briefing-map__paper',
    }),
  )

  const interior = svgEl('g', { 'clip-path': `url(#${clipId})` })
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

  interior.append(buildBattlefieldFeaturesLayer(world, projection))
  if (projection.mode === 'sector') {
    interior.append(buildSectorBoundsLayer(world, projection))
  }
  interior.append(
    buildLandmarksLayer(world, projection),
    buildCaptureLineLayer(snapshot.captureLineZ, projection),
    buildAirfieldLayer(world, snapshot.homeAirfieldLabel, projection),
    buildObjectiveOverlay(snapshot, world, projection),
  )

  const returnOverlay = buildReturnOverlay(snapshot, projection)
  if (returnOverlay) interior.append(returnOverlay)

  interior.append(
    buildContactsLayer(snapshot, projection),
    buildNorthArrow(),
    buildScaleBar(projection),
  )

  svg.append(interior, buildNeatlineAndGrid(projection))

  // Sidebar caption: status ledger, legend & visibility disclosure
  const caption = document.createElement('figcaption')
  caption.className = 'briefing-map__caption'

  const dl = document.createElement('dl')
  dl.className = 'tactical-map__readout'
  addReadoutRow(
    dl,
    snapshot.mission === 'free-flight' ? 'Sector' : summary.isReturnAlert ? 'Return' : 'Orders',
    summary.missionStatus,
    'mission-status',
    summary.isReturnAlert ? 'tactical-map__readout-row--return' : undefined,
  )
  addReadoutRow(
    dl,
    'You',
    `${snapshot.player.cardinal} ${String(snapshot.player.headingDeg).padStart(3, '0')}° · ${Math.round(snapshot.player.altitudeMeters * 3.28084)} ft`,
    'player-status',
  )
  addReadoutRow(
    dl,
    'Home',
    snapshot.stopped && snapshot.atBase
      ? `${snapshot.homeAirfieldLabel} (on field)`
      : `${String(snapshot.home.bearingDeg).padStart(3, '0')}° · ${snapshot.home.distanceMeters} m`,
    'home-status',
  )
  addReadoutRow(
    dl,
    'No. 2',
    snapshot.wingman.present
      ? (snapshot.wingman.spotted && snapshot.wingman.rangeMeters !== null
          ? `${snapshot.wingman.statusLabel} · ${snapshot.wingman.rangeMeters} m`
          : snapshot.wingman.statusLabel)
      : 'Solo flight',
    'wingman-status',
  )
  addReadoutRow(
    dl,
    'Spotted',
    snapshot.hostiles.length === 0
      ? 'None in sight'
      : snapshot.hostiles.map(h => `${h.label} · ${h.rangeMeters} m`).join('\n'),
    'hostiles-status',
    snapshot.hostiles.length > 0 ? 'tactical-map__readout-row--alert' : undefined,
  )

  const legend = document.createElement('ul')
  legend.className = 'briefing-map__legend'
  addLegendItem(legend, 'player', 'You (heading)')
  if (snapshot.wingman.present && !snapshot.wingman.destroyed) {
    addLegendItem(legend, 'wingman', 'No. 2 (when spotted)')
  }
  addLegendItem(legend, 'hostile', 'Spotted Dr.I')
  addLegendItem(legend, 'runway', `${snapshot.homeAirfieldLabel} strip`)
  addLegendItem(legend, 'apron', 'Service apron')
  if (snapshot.mission === 'patrol') addLegendItem(legend, 'patrol', 'Patrol circle (300 m)')
  else if (snapshot.mission === 'defence') addLegendItem(legend, 'defence', 'Defence ring (1 km)')
  else if (snapshot.mission === 'recon') addLegendItem(legend, 'patrol', 'Recon target (450 m)')
  else if (snapshot.mission === 'escort') addLegendItem(legend, 'patrol', 'Escort route (3 WPs)')
  else if (snapshot.mission === 'intercept' && !snapshot.interceptTargetSpotted && !snapshot.objective) {
    addLegendItem(legend, 'intercept', 'Search sector (schematic)')
  }
  if (snapshot.home.highlightReturn) {
    addLegendItem(legend, 'rtb', 'Return to base')
  }

  const note = document.createElement('p')
  note.className = 'briefing-map__schematic-note'
  note.dataset.field = 'tactical-map-note'
  note.textContent = summary.visibilityNote

  caption.append(dl, legend, note)
  figure.append(header, svg, caption)
  return figure
}
