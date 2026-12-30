import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

interface FlightStateDebug {
  mode: string
  phase: string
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
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number
    pitch?: number
    bank?: number
    speed?: number
    throttle?: number
  }): boolean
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

test('AG17.5 Free Flight round trip over Bapaume and Albert with sector map, boundary haze, and 4 km fallback', async ({ page }) => {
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

  // 2. Verify no forced turn at 1,600 m on the expanded 8 km field
  await poseFlight(page, { position: { x: 0, y: 300, z: -1700 }, yaw: 0, speed: 44 })
  await page.waitForTimeout(350)
  const pastOldLimit = await getFlightState(page)
  expect(pastOldLimit.returning).toBe(false)
  expect(pastOldLimit.position.z).toBeLessThan(-1700)

  // 3. Leg 1: Bapaume Forward Strip (x 520, z -2550)
  await poseFlight(page, { position: { x: 520, y: 240, z: -2550 }, yaw: 0, speed: 42 })
  await page.waitForTimeout(250)
  const overBapaume = await getFlightState(page)
  expect(overBapaume.returning).toBe(false)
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

  // Toggle scale to Airfield 3 km and back to Sector 8 km via keyboard/button
  await page.locator('#toggleMapScale').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'operational')
  await expect(page.locator('#tacticalMapBody [data-feature="scale-bar"]')).toHaveAttribute('data-scale-meters', '1000')
  await page.locator('#toggleMapScale').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'sector')
  await page.locator('#closeTacticalMap').click()
  await page.locator('#resume').click()

  // 4. Leg 2: Albert Railhead (x -2150, z 1650)
  await poseFlight(page, { position: { x: -2150, y: 240, z: 1650 }, yaw: Math.PI * 0.72, speed: 42 })
  await page.waitForTimeout(250)
  const overAlbert = await getFlightState(page)
  expect(overAlbert.returning).toBe(false)
  await maybeShot(page, '03-albert-chase.png')

  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-coverage', 'sector')
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toHaveAttribute('data-clamped', 'false')
  await expect(page.locator('#tacticalMapBody [data-field="home-status"]')).toContainText('m')
  await maybeShot(page, '04-albert-sector-map.png')
  await page.locator('#closeTacticalMap').click()
  await page.locator('#resume').click()

  // 5. Boundary haze check in chase & cockpit view at 3,600 m northern edge
  await poseFlight(page, { position: { x: 0, y: 260, z: -3610 }, yaw: 0, speed: 45 })
  await page.waitForTimeout(350)
  const boundaryChase = await getFlightState(page)
  expect(boundaryChase.returning).toBe(true)
  expect(boundaryChase.haze.far).toBeLessThanOrEqual(4000 - boundaryChase.range)
  await maybeShot(page, '05-boundary-chase.png')

  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setCameraMode('cockpit', false))
  await page.waitForTimeout(200)
  const boundaryCockpit = await getFlightState(page)
  expect(boundaryCockpit.cameraMode).toBe('cockpit')
  expect(boundaryCockpit.haze.far).toBeLessThanOrEqual(4000 - boundaryCockpit.range)
  await maybeShot(page, '06-boundary-cockpit.png')

  // 6. Return to Vert Galant & sample 8 km frame times
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightDebugApi }).__FLIGHT__.setCameraMode('chase', false))
  await poseFlight(page, { position: { x: 0, y: 260, z: 210 }, yaw: 0, speed: 40 })
  const timing8km = await measureFrameTimes(page)

  // 7. Verify 4 km fallback (?sector=4km) turns at 1,600 m and sample 4 km frame times
  await page.goto('/flight/?sector=4km')
  await page.waitForFunction(() => Boolean((window as unknown as { __FLIGHT__?: unknown }).__FLIGHT__))
  await page.locator('#launch').click()
  const fallbackInit = await getFlightState(page)
  expect(fallbackInit.sectorPreset).toBe('4km')
  expect(fallbackInit.envelope).toMatchObject({ sizeMeters: 4000, turnStart: 1600, release: 1400 })
  const timing4km = await measureFrameTimes(page)

  await poseFlight(page, { position: { x: 0, y: 300, z: -1605 }, yaw: 0, speed: 42 })
  await page.waitForTimeout(350)
  const fallbackTurn = await getFlightState(page)
  expect(fallbackTurn.returning).toBe(true)

  console.log('[AG17.5 FRAME TIMING]', JSON.stringify({ timing4km, timing8km }))
})
