import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

interface FlightStateDebug {
  mode: string
  phase: string
  landing: string | null
  grounded: boolean
  speed: number
  throttle: number
  clearance: number
  surfaceY: number
  attitude: { pitch: number; yaw: number; bank: number }
  range: number
  returning: boolean
  sectorPreset: string
  envelope: {
    sizeMeters: number
    halfExtent: number
    turningMargin: number
    turnStart: number
    release: number
    groundLimit: number
    aiBoundaryRadius: number
  }
  haze: { near: number; far: number }
  position: { x: number; y: number; z: number }
  cameraMode: 'chase' | 'cockpit'
}

interface FlightDebugApi {
  getState(): FlightStateDebug
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): string
  setFrozen(value: boolean): void
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number
    pitch?: number
    bank?: number
    speed?: number
    throttle?: number
  }): boolean
  stepControls(
    ticks: number,
    controls?: {
      roll?: number
      pitch?: number
      power?: number
      brake?: boolean
      boost?: boolean
      throttle?: number
    },
    render?: boolean,
  ): FlightStateDebug
}

const CAPTURE = process.env.CAPTURE_AG17_5 === '1'
const SHOT_DIR = join(process.cwd(), 'docs/screenshots/ag17-5')

async function getFlightState(page: Page): Promise<FlightStateDebug> {
  return page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.getState())
}

async function poseFlight(
  page: Page,
  options: Parameters<FlightDebugApi['poseFlight']>[0],
) {
  await page.evaluate(
    opts => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.poseFlight(opts),
    options,
  )
}

/**
 * Fly continuously using only real 60 Hz physics ticks (`stepControls`) toward a 3D waypoint.
 * Returns telemetry proving zero teleporting and whether the waypoint was reached.
 */
async function flyContinuouslyTo(
  page: Page,
  target: { x: number; y: number; z: number; radius: number; throttle?: number; maxTicks?: number },
): Promise<{
  reached: boolean
  ticks: number
  maxStepMeters: number
  anyReturning: boolean
  minZ: number
  state: FlightStateDebug
}> {
  return page.evaluate(cfg => {
    const api = (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__
    api.setFrozen(true)
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

    let state = api.getState()
    let maxStepMeters = 0
    let anyReturning = state.returning
    let minZ = state.position.z
    let reached = false
    const maxTicks = cfg.maxTicks ?? 12000
    const throttle = cfg.throttle ?? 0.72
    let ticks = 0

    for (let i = 0; i < maxTicks; i++) {
      const dx = cfg.x - state.position.x
      const dz = cfg.z - state.position.z
      const dist = Math.hypot(dx, dz)
      if (dist <= cfg.radius) {
        reached = true
        break
      }

      const course = Math.atan2(dx, -dz)
      const heading = -state.attitude.yaw
      const bank = -state.attitude.bank
      const headingErr = wrap(course - heading)
      const desiredBank = clamp(headingErr * 1.35, -0.58, 0.58)
      const roll = clamp((desiredBank - bank) * 2.6, -1, 1)

      const altErr = cfg.y - state.position.y
      const desiredPitch = clamp(altErr * 0.0045, -0.18, 0.22)
      const pitch = clamp((desiredPitch - state.attitude.pitch) * 3.2, -1, 1)

      const prevX = state.position.x
      const prevY = state.position.y
      const prevZ = state.position.z
      state = api.stepControls(1, { roll, pitch, throttle }, false)
      ticks += 1
      const stepDist = Math.hypot(
        state.position.x - prevX,
        state.position.y - prevY,
        state.position.z - prevZ,
      )
      if (stepDist > maxStepMeters) maxStepMeters = stepDist
      if (state.returning) anyReturning = true
      if (state.position.z < minZ) minZ = state.position.z
      if (state.mode !== 'flying' || state.phase === 'Crashed') break
    }

    state = api.stepControls(1, {}, true)
    return { reached, ticks, maxStepMeters, anyReturning, minZ, state }
  }, target)
}

/**
 * Execute a continuous instrument final approach, flare, touchdown, and full-stop braking rollout
 * onto Vert Galant runway (x = 0, z in [-340, 260], heading North / yaw = 0) with zero teleporting.
 */
async function flyContinuousLandingOnVertGalant(page: Page): Promise<{
  ticks: number
  maxStepMeters: number
  touchdownState: FlightStateDebug | null
  finalState: FlightStateDebug
}> {
  return page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__
    api.setFrozen(true)
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

    let state = api.getState()
    let maxStepMeters = 0
    let touchdownState: FlightStateDebug | null = null
    let ticks = 0

    for (let i = 0; i < 12000; i++) {
      const prevX = state.position.x
      const prevY = state.position.y
      const prevZ = state.position.z

      if (state.grounded) {
        // Hold centerline and brake cleanly to a full stop on Vert Galant runway
        const heading = -state.attitude.yaw
        const targetCourse = Math.atan2(-state.position.x * 0.4, 140)
        const steer = clamp(wrap(targetCourse - heading) * 1.4, -0.5, 0.5)
        state = api.stepControls(1, { roll: steer, pitch: 0, throttle: 0, brake: true }, false)
        ticks += 1
        const stepDist = Math.hypot(
          state.position.x - prevX,
          state.position.y - prevY,
          state.position.z - prevZ,
        )
        if (stepDist > maxStepMeters) maxStepMeters = stepDist
        if (state.phase === 'Parked' && state.speed === 0) break
        continue
      }

      // Continuous glideslope toward north-facing southern threshold (x = 0, z = 210)
      const zFromAim = Math.max(0, state.position.z - 210)
      const interceptX = clamp(-state.position.x * 2.2, -260, 260)
      const lookAheadZ = Math.min(state.position.z - 220, -240)
      const dx = (state.position.z > 240 ? -state.position.x : interceptX * 0.15)
      const dz = Math.min(-180, lookAheadZ - state.position.z)
      const course = Math.atan2(dx, -dz)
      const heading = -state.attitude.yaw
      const bank = -state.attitude.bank
      const headingErr = wrap(course - heading)
      const bankLimit = state.clearance < 25 ? 0.16 : 0.42
      const desiredBank = clamp(headingErr * 1.4, -bankLimit, bankLimit)
      const roll = clamp((desiredBank - bank) * 2.8, -1, 1)

      // Gentle glidepath transitioning into a level flare below 6 m AGL
      const glideAlt = clamp(zFromAim * 0.085, 0, 130)
      let desiredPitch: number
      let throttle: number
      if (state.clearance < 6 && state.position.z <= 280) {
        // Flare: hold gently level/slightly nose-up with idle throttle for smooth touchdown
        desiredPitch = 0.02
        throttle = 0
      } else {
        const altErr = glideAlt - state.clearance
        desiredPitch = clamp(altErr * 0.008 - 0.055, -0.15, 0.08)
        const targetSpeed = state.clearance < 40 ? 22 : 25
        throttle = clamp(0.24 - (state.speed - targetSpeed) * 0.04, 0, 0.5)
      }
      const pitch = clamp((desiredPitch - state.attitude.pitch) * 3.4, -1, 1)

      state = api.stepControls(1, { roll, pitch, throttle, brake: false }, false)
      ticks += 1
      const stepDist = Math.hypot(
        state.position.x - prevX,
        state.position.y - prevY,
        state.position.z - prevZ,
      )
      if (stepDist > maxStepMeters) maxStepMeters = stepDist
      if (state.grounded && !touchdownState) {
        touchdownState = { ...state, position: { ...state.position }, attitude: { ...state.attitude } }
      }
      if (state.mode !== 'flying' || state.phase === 'Crashed') break
    }

    const finalState = api.stepControls(1, { throttle: 0, brake: true }, true)
    return { ticks, maxStepMeters, touchdownState, finalState }
  })
}

async function measureFrameTimes(page: Page, sampleFrames = 24): Promise<{ medianMs: number; p95Ms: number }> {
  return page.evaluate(
    count =>
      new Promise<{ medianMs: number; p95Ms: number }>(resolve => {
        const deltas: number[] = []
        let last = performance.now()
        let warmup = 6
        const step = (now: number) => {
          if (warmup > 0) {
            warmup -= 1
            last = now
            requestAnimationFrame(step)
            return
          }
          deltas.push(now - last)
          last = now
          if (deltas.length < count) {
            requestAnimationFrame(step)
          } else {
            deltas.sort((a, b) => a - b)
            const medianMs = deltas[Math.floor(deltas.length * 0.5)]!
            const p95Ms = deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * 0.95))]!
            resolve({
              medianMs: Math.round(medianMs * 10) / 10,
              p95Ms: Math.round(p95Ms * 10) / 10,
            })
          }
        }
        requestAnimationFrame(step)
      }),
    sampleFrames,
  )
}

async function maybeShot(page: Page, filename: string) {
  if (!CAPTURE) return
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: join(SHOT_DIR, filename) })
}

test('AG17.5 Continuous Free Flight round trip over Bapaume and Albert returning to land on Vert Galant', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 720 })

  // 1. Boot default 8 km Free Flight and verify envelope + #104 clean HUD
  await page.goto('/flight/')
  await page.waitForFunction(() => Boolean((window as unknown as { __FLIGHT__?: unknown }).__FLIGHT__))
  await page.locator('#launch').click()
  await expect(page.locator('#warnings')).toHaveCount(0)

  const initial = await getFlightState(page)
  expect(initial.sectorPreset).toBe('8km')
  expect(initial.envelope).toMatchObject({
    sizeMeters: 8000,
    halfExtent: 4000,
    turningMargin: 400,
    turnStart: 3600,
    release: 3400,
    groundLimit: 3990,
  })

  // 2. Leg 1: Fly continuously (zero teleporting) past 1,600 m to Bapaume Forward Strip (520, -2550)
  const legBapaume = await flyContinuouslyTo(page, {
    x: 520,
    y: 260,
    z: -2550,
    radius: 160,
    throttle: 0.78,
  })
  expect(legBapaume.reached).toBe(true)
  expect(legBapaume.anyReturning).toBe(false)
  expect(legBapaume.minZ).toBeLessThan(-2390)
  expect(legBapaume.maxStepMeters).toBeLessThan(2.0)
  await maybeShot(page, '01-bapaume-chase.png')

  // Open Free Flight sector map over Bapaume
  await page.keyboard.press('KeyP')
  await expect(page.locator('#tacticalMapBtn')).toBeVisible()
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapView')).toBeVisible()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'sector')
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toHaveAttribute('data-clamped', 'false')
  await expect(page.locator('#tacticalMapBody [data-landmark="german-forward-strip"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-landmark="albert-railhead"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="sector-bounds"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="scale-bar"]')).toHaveAttribute('data-scale-meters', '2000')
  await maybeShot(page, '02-bapaume-sector-map.png')

  // Toggle scale to Airfield 3 km and back to Sector 8 km
  await page.locator('#toggleMapScale').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'operational')
  await expect(page.locator('#tacticalMapBody [data-feature="scale-bar"]')).toHaveAttribute('data-scale-meters', '1000')
  await page.locator('#toggleMapScale').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'sector')
  await page.locator('#closeTacticalMap').click()
  await page.locator('#resume').click()

  // 3. Leg 2: Fly continuously from Bapaume to Albert Railhead (-2150, 1650)
  const legAlbert = await flyContinuouslyTo(page, {
    x: -2150,
    y: 260,
    z: 1650,
    radius: 180,
    throttle: 0.78,
  })
  expect(legAlbert.reached).toBe(true)
  expect(legAlbert.anyReturning).toBe(false)
  expect(legAlbert.maxStepMeters).toBeLessThan(2.0)
  await maybeShot(page, '03-albert-chase.png')

  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'sector')
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toHaveAttribute('data-clamped', 'false')
  await expect(page.locator('#tacticalMapBody [data-field="home-status"]')).toContainText('m')
  await maybeShot(page, '04-albert-sector-map.png')
  await page.locator('#closeTacticalMap').click()
  await page.locator('#resume').click()

  // 4. Leg 3: Fly continuously from Albert to Vert Galant south approach gate, then land & stop on runway
  const approachGate = await flyContinuouslyTo(page, {
    x: 0,
    y: 120,
    z: 1500,
    radius: 140,
    throttle: 0.65,
  })
  expect(approachGate.reached).toBe(true)
  expect(approachGate.anyReturning).toBe(false)
  expect(approachGate.maxStepMeters).toBeLessThan(2.0)

  const landing = await flyContinuousLandingOnVertGalant(page)
  expect(landing.maxStepMeters).toBeLessThan(2.0)
  expect(landing.touchdownState).not.toBeNull()
  expect(landing.finalState.grounded).toBe(true)
  expect(landing.finalState.phase).toBe('Parked')
  expect(landing.finalState.speed).toBe(0)
  expect(['Smooth', 'Acceptable', 'Hard']).toContain(landing.finalState.landing)
  expect(Math.abs(landing.finalState.position.x)).toBeLessThanOrEqual(50)
  expect(landing.finalState.position.z).toBeGreaterThanOrEqual(-350)
  expect(landing.finalState.position.z).toBeLessThanOrEqual(270)
})

test('AG17.5 Boundary haze, 4 km / 20 km active terrain surface alignment, and frame timing', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 720 })

  // 1. 8 km boundary haze in chase & cockpit view at 3,600 m northern edge
  await page.goto('/flight/')
  await page.waitForFunction(() => Boolean((window as unknown as { __FLIGHT__?: unknown }).__FLIGHT__))
  await page.locator('#launch').click()

  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setFrozen(true))
  await poseFlight(page, { position: { x: 0, y: 260, z: -3610 }, yaw: 0, speed: 45 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.stepControls(2, {}, true))
  const boundaryChase = await getFlightState(page)
  expect(boundaryChase.returning).toBe(true)
  expect(boundaryChase.haze.far).toBeLessThanOrEqual(4000 - boundaryChase.range)
  await maybeShot(page, '05-boundary-chase.png')

  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setCameraMode('cockpit', false))
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.stepControls(2, {}, true))
  const boundaryCockpit = await getFlightState(page)
  expect(boundaryCockpit.cameraMode).toBe('cockpit')
  expect(boundaryCockpit.haze.far).toBeLessThanOrEqual(4000 - boundaryCockpit.range)
  await maybeShot(page, '06-boundary-cockpit.png')

  // Sample 8 km terrain surface at outer reference points + frame timing
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setCameraMode('chase', false))
  await poseFlight(page, { position: { x: 0, y: 200, z: -1550 }, yaw: 0, speed: 40 })
  const surface8kmAt1550 = (await getFlightState(page)).surfaceY
  await poseFlight(page, { position: { x: 0, y: 200, z: -3400 }, yaw: 0, speed: 40 })
  const surface8kmAt3400 = (await getFlightState(page)).surfaceY
  await poseFlight(page, { position: { x: 0, y: 260, z: 210 }, yaw: 0, speed: 40 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setFrozen(false))
  const timing8km = await measureFrameTimes(page)

  // 2. 4 km fallback (?sector=4km): verify envelope, active 4 km terrain surface elevation, and turn-back at 1,600 m
  await page.goto('/flight/?sector=4km')
  await page.waitForFunction(() => Boolean((window as unknown as { __FLIGHT__?: unknown }).__FLIGHT__))
  await page.locator('#launch').click()
  const fallbackInit = await getFlightState(page)
  expect(fallbackInit.sectorPreset).toBe('4km')
  expect(fallbackInit.envelope).toMatchObject({ sizeMeters: 4000, turnStart: 1600, release: 1400 })
  const timing4km = await measureFrameTimes(page)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setFrozen(true))

  await poseFlight(page, { position: { x: 0, y: 200, z: -1550 }, yaw: 0, speed: 42 })
  const at1550On4km = await getFlightState(page)
  expect(Math.abs(at1550On4km.surfaceY - surface8kmAt1550)).toBeGreaterThan(12)
  expect(at1550On4km.clearance).toBeCloseTo(at1550On4km.position.y - at1550On4km.surfaceY, 2)

  await poseFlight(page, { position: { x: 0, y: 300, z: -1605 }, yaw: 0, speed: 42 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.stepControls(2, {}, true))
  const fallbackTurn = await getFlightState(page)
  expect(fallbackTurn.returning).toBe(true)

  // 3. 20 km preset (?sector=20km): verify envelope and active 20 km terrain surface elevation
  await page.goto('/flight/?sector=20km')
  await page.waitForFunction(() => Boolean((window as unknown as { __FLIGHT__?: unknown }).__FLIGHT__))
  await page.locator('#launch').click()
  const largeInit = await getFlightState(page)
  expect(largeInit.sectorPreset).toBe('20km')
  expect(largeInit.envelope).toMatchObject({ sizeMeters: 20000, turnStart: 9600, release: 9400 })

  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setFrozen(true))
  await poseFlight(page, { position: { x: 0, y: 200, z: -3400 }, yaw: 0, speed: 42 })
  const at3400On20km = await getFlightState(page)
  expect(Math.abs(at3400On20km.surfaceY - surface8kmAt3400)).toBeGreaterThan(25)
  expect(at3400On20km.clearance).toBeCloseTo(at3400On20km.position.y - at3400On20km.surfaceY, 2)

  console.log('[AG17.5 FRAME TIMING]', JSON.stringify({ timing4km, timing8km }))
})
