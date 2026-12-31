export interface MissionWingDisplay {
  readonly label: string
  readonly bearingDeg: number | null
  readonly distanceMeters: number | null
}

export interface CompassPipState {
  readonly visible: boolean
  readonly percent: number
}

export interface ClampedCue {
  readonly x: number
  readonly y: number
}

const MAX_DIAL_MPH = 140
const ASI_START_DEG = -130
const ASI_SWEEP_DEG = 260

/** Clamp a numeric value cleanly into [min, max]. */
export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/** Map airspeed in mph onto the vintage brass ASI needle sweep (-130 deg to +130 deg). */
export function airspeedNeedleAngle(mph: number): number {
  const ratio = clampUnit(mph / MAX_DIAL_MPH)
  return ASI_START_DEG + ratio * ASI_SWEEP_DEG
}

/** Map altitude in feet onto a classic 0-1000 ft altimeter dial rotation (0 deg at 12 o'clock). */
export function altimeterNeedleAngle(feet: number): number {
  if (!Number.isFinite(feet) || feet <= 0) return 0
  return ((feet % 1000) / 1000) * 360
}

/** Compute SVG stroke-dashoffset for a circular or curved progress arc. */
export function arcStrokeOffset(fraction: number, arcLength: number): number {
  return arcLength * (1 - clampUnit(fraction))
}

/** Compute shortest signed angular difference in degrees in (-180, 180]. */
export function shortestBearingDelta(targetDeg: number, headingDeg: number): number {
  let delta = ((targetDeg - headingDeg) % 360 + 540) % 360 - 180
  if (delta <= -180) delta += 360
  return delta
}

/** Map a target bearing onto the compass ribbon's horizontal percentage (50% = dead ahead). */
export function compassPipState(targetBearingDeg: number | null, headingDeg: number, halfSpanDeg = 68): CompassPipState {
  if (targetBearingDeg === null || !Number.isFinite(targetBearingDeg)) {
    return { visible: false, percent: 50 }
  }
  const delta = shortestBearingDelta(targetBearingDeg, headingDeg)
  const clamped = Math.max(-halfSpanDeg, Math.min(halfSpanDeg, delta))
  return {
    visible: true,
    percent: 50 + (clamped / halfSpanDeg) * 44,
  }
}

/** Format seconds as M:SS for the compact top-left brass mission wing. */
export function formatCompactClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

/**
 * Condense verbose campaign/airfield guidance strings into a compact compass readout
 * and extract any compass bearing (e.g. Base 224 deg · 263 m) for the compass pip.
 */
export function parseMissionWing(guidanceText: string | undefined, fallbackSubtitle: string): MissionWingDisplay {
  if (!guidanceText) {
    return { label: fallbackSubtitle, bearingDeg: null, distanceMeters: null }
  }
  const bearingMatch = /(\d{1,3})°\s*·\s*(\d+)\s*m/.exec(guidanceText)
  const bearingDeg = bearingMatch ? Number(bearingMatch[1]) % 360 : null
  const distanceMeters = bearingMatch ? Number(bearingMatch[2]) : null

  const defendMatch = /^Defend\s*·\s*(\d+)\s*s/i.exec(guidanceText)
  if (defendMatch) {
    const clock = formatCompactClock(Number(defendMatch[1]))
    const radius = distanceMeters === null ? '' : ` · ${distanceMeters}/1000 m`
    return { label: `Defend ${clock}${radius}`, bearingDeg, distanceMeters }
  }

  const interceptMatch = /^Intercept\s*·\s*(\d+)\s*s/i.exec(guidanceText)
  if (interceptMatch) {
    return { label: `Intercept Dr.I 1 · ${formatCompactClock(Number(interceptMatch[1]))}`, bearingDeg, distanceMeters }
  }

  if (/^Patrol point/i.test(guidanceText)) {
    const task = guidanceText.endsWith('Both down') ? 'Both down · Fly to point' : 'Fly to patrol point'
    const label = distanceMeters !== null ? `${task} · ${distanceMeters} m` : task
    return { label, bearingDeg, distanceMeters }
  }

  if (/^Clear patrol/i.test(guidanceText)) {
    return { label: 'Clear patrol', bearingDeg, distanceMeters }
  }

  const observeMatch = /^Observe\s*·\s*(\d+)\s*s/i.exec(guidanceText)
  if (observeMatch) {
    const task = guidanceText.endsWith('Both down')
      ? `Both down · Observe ${observeMatch[1]} s`
      : `Observe · ${observeMatch[1]} s`
    const label = distanceMeters !== null ? `${task} · ${distanceMeters} m` : task
    return { label, bearingDeg, distanceMeters }
  }

  const escortMatch = /^Escort\s*·\s*WP\s*(\d+\/\d+)/i.exec(guidanceText)
  if (escortMatch) {
    const task = guidanceText.endsWith('Both down')
      ? `Both down · Escort WP ${escortMatch[1]}`
      : `Escort · WP ${escortMatch[1]}`
    const label = distanceMeters !== null ? `${task} · ${distanceMeters} m` : task
    return { label, bearingDeg, distanceMeters }
  }

  if (/^(completed|failed|withdrawn)/i.test(guidanceText)) {
    const outcome = /^(completed|failed|withdrawn)/i.exec(guidanceText)![1]!.toLowerCase()
    const tag = outcome === 'completed' ? 'Success' : outcome === 'withdrawn' ? 'Withdrawn' : 'Failed'
    const next = distanceMeters !== null ? `Return · ${distanceMeters} m`
      : /Off field/i.test(guidanceText) ? 'Off field · Pause' : 'Pause to file'
    const label = `${tag} · ${next}`
    return { label, bearingDeg, distanceMeters }
  }

  if (/On station/i.test(guidanceText)) {
    return { label: 'On station', bearingDeg, distanceMeters }
  }

  if (/Off field/i.test(guidanceText)) {
    return { label: 'Off field', bearingDeg, distanceMeters }
  }

  return { label: fallbackSubtitle, bearingDeg, distanceMeters }
}

/**
 * Compute coordinates along the curved left-edge brass throttle arc (0 = bottom, 1 = top)
 * in the SVG viewBox (0 0 46 196).
 */
export function throttleArcPoint(fraction: number): { x: number; y: number } {
  const t = clampUnit(fraction)
  // Quadratic Bezier from bottom (26, 178) through outer-left curve (8, 98) to top (26, 18)
  const p0x = 26, p0y = 178
  const p1x = 8, p1y = 98
  const p2x = 26, p2y = 18
  const inv = 1 - t
  return {
    x: inv * inv * p0x + 2 * inv * t * p1x + t * t * p2x,
    y: inv * inv * p0y + 2 * inv * t * p1y + t * t * p2y,
  }
}

/** Clamp off-screen directional cues inside HUD-safe margins so they never overlap dials or touch clusters. */
export function clampOffscreenCue(xPct: number, yPct: number, touchMode: boolean): ClampedCue {
  const minX = touchMode ? 15 : 9
  const maxX = touchMode ? 76 : 91
  const minY = 8
  const maxY = 80
  return {
    x: Math.max(minX, Math.min(maxX, xPct)),
    y: Math.max(minY, Math.min(maxY, yPct)),
  }
}
