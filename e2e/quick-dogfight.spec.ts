import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const SCREENSHOT_DIR = resolve('docs/screenshots/a10')
mkdirSync(SCREENSHOT_DIR, { recursive: true })

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface DogfightState {
  phase: 'preflight' | 'active' | 'observing' | 'report'
  outcome: 'victory' | 'defeat' | 'draw' | null
  difficulty: string
  elapsedSeconds: number
  observationRemaining: number
  report: {
    outcome: string
    difficulty: string
    roundsFired: number
    hitsLanded: number
    hitsReceived: number
    confirmedAerialVictory: boolean
    stampText: string
  } | null
}

interface FlightDebugState {
  mode: string
  grounded: boolean
  encounterActive: boolean
  playerDamage: { destroyed: boolean; engineFailed: boolean; outcome: string } | null
  enemyDamage: { destroyed: boolean; outcome: string } | null
  dogfight: DogfightState | null
}

async function getFlightState(page: Page): Promise<FlightDebugState> {
  return page.evaluate(() => (window as unknown as { __FLIGHT__: { getState(): FlightDebugState } }).__FLIGHT__.getState())
}

async function freezeLoop(page: Page, frozen: boolean) {
  await page.evaluate(val => (window as unknown as { __FLIGHT__: { setFrozen(v: boolean): void } }).__FLIGHT__.setFrozen(val), frozen)
}

async function stepTicks(page: Page, ticks: number, trigger = false) {
  await page.evaluate(([t, f]) => {
    (window as unknown as { __FLIGHT__: { stepTicks(n: number, tr: boolean): void } }).__FLIGHT__.stepTicks(t, f)
  }, [ticks, trigger] as const)
}

async function applyDamage(page: Page, target: 'player' | 'enemy', component: string, hits: number) {
  await page.evaluate(([t, c, h]) => {
    (window as unknown as {
      __FLIGHT__: { applyTestDamage(tg: string, comp: string, n: number): void }
    }).__FLIGHT__.applyTestDamage(t, c, h)
  }, [target, component, hits] as const)
}

test('Quick Dogfight preflight persists difficulty, pauses with abandon confirm, and resets cleanly', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?mode=dogfight')

  const preflight = page.locator('#dogfightPreflight')
  await expect(preflight).toBeVisible()
  await expect(page.locator('#preflightTitle')).toHaveText(/Quick Dogfight/i)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '01-preflight-desktop.png') })

  // Select Veteran and confirm persistence across reload
  await page.locator('[data-df-difficulty="Veteran"]').click()
  await expect(page.locator('[data-df-difficulty="Veteran"]')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.locator('[data-df-difficulty="Veteran"]')).toHaveAttribute('aria-pressed', 'true')

  // Launch sortie airborne against one Fokker Dr.I
  await page.locator('#preflightLaunch').click()
  await expect(preflight).toBeHidden()
  await freezeLoop(page, true)

  const activeState = await getFlightState(page)
  expect(activeState.mode).toBe('flying')
  expect(activeState.grounded).toBe(false)
  expect(activeState.encounterActive).toBe(true)
  expect(activeState.dogfight?.phase).toBe('active')
  expect(activeState.dogfight?.difficulty).toBe('Veteran')

  // Engine failure alone allows gliding without prematurely ending the dogfight
  await applyDamage(page, 'player', 'engine', 6)
  await stepTicks(page, 60)
  const glideState = await getFlightState(page)
  expect(glideState.playerDamage?.engineFailed).toBe(true)
  expect(glideState.playerDamage?.destroyed).toBe(false)
  expect(glideState.dogfight?.phase).toBe('active')

  // Pause & abandon confirmation flow (keep flying cancels cleanly)
  await page.locator('#pause').click()
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#abandonDogfight')).toBeVisible()
  await page.locator('#abandonDogfight').click()
  await expect(page.locator('#abandonConfirm')).toBeVisible()
  await page.locator('#cancelAbandon').click()
  await expect(page.locator('#abandonConfirm')).toBeHidden()
  await page.locator('#resume').click()
  await expect(page.locator('dialog')).toBeHidden()

  // Restart clears damage and returns to full active sortie
  await page.locator('#pause').click()
  await page.locator('#restart').click()
  const resetState = await getFlightState(page)
  expect(resetState.playerDamage?.engineFailed).toBe(false)
  expect(resetState.dogfight?.phase).toBe('active')
  expect(resetState.dogfight?.elapsedSeconds).toBe(0)

  expect(errors).toEqual([])
})

test('Quick Dogfight resolves Victory, Defeat, and Draw with 4s observation and Combat Report screenshots', async ({ page }) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await page.locator('#preflightLaunch').click()
  await freezeLoop(page, true)

  // --- VICTORY ---
  await stepTicks(page, 90, true) // Fire some real rounds & accumulate duration
  await applyDamage(page, 'enemy', 'leftWing', 7)
  await stepTicks(page, 1)

  let state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('observing')
  expect(state.dogfight?.outcome).toBe('victory')
  await expect(page.locator('#dogfightObserve')).toBeVisible()
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '02-observation-banner.png') })

  // Finish 4s observation window (245 ticks at 60 Hz)
  await stepTicks(page, 245)
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('report')
  expect(state.dogfight?.report?.outcome).toBe('victory')
  expect(state.dogfight?.report?.confirmedAerialVictory).toBe(true)
  expect(state.dogfight?.report?.roundsFired).toBeGreaterThan(0)
  await expect(page.locator('#combatReport')).toBeVisible()
  await expect(page.locator('#reportStamp')).toHaveText(/Confirmed Victory/i)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '03-report-victory-desktop.png') })

  // --- DEFEAT ---
  await page.locator('#reportFlyAgain').click()
  await expect(page.locator('#combatReport')).toBeHidden()
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('active')
  expect(state.dogfight?.elapsedSeconds).toBe(0)

  await stepTicks(page, 60)
  await applyDamage(page, 'player', 'pilot', 6)
  await stepTicks(page, 245)
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('report')
  expect(state.dogfight?.report?.outcome).toBe('defeat')
  expect(state.dogfight?.report?.confirmedAerialVictory).toBe(false)
  await expect(page.locator('#reportStamp')).toHaveText(/Sortie Lost/i)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '04-report-defeat-desktop.png') })

  // --- DRAW (simultaneous loss within observation window) ---
  await page.locator('#reportFlyAgain').click()
  await stepTicks(page, 60)
  await applyDamage(page, 'enemy', 'rightWing', 7)
  await stepTicks(page, 30)
  await applyDamage(page, 'player', 'leftWing', 7)
  await stepTicks(page, 230)
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('report')
  expect(state.dogfight?.report?.outcome).toBe('draw')
  expect(state.dogfight?.report?.confirmedAerialVictory).toBe(false)
  await expect(page.locator('#reportStamp')).toHaveText(/Mutual Loss/i)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '05-report-draw-desktop.png') })

  // Change Difficulty returns to preflight cleanly
  await page.locator('#reportChangeDiff').click()
  await expect(page.locator('#dogfightPreflight')).toBeVisible()
  await expect(page.locator('#combatReport')).toBeHidden()

  expect(errors).toEqual([])
})

test('Quick Dogfight preflight and Combat Report fit cleanly on phone, tablet, and TV viewports', async ({ page }) => {
  test.setTimeout(120000)
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')

  // Phone landscape (844x390)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.locator('#dogfightPreflight')).toBeVisible()
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '06-preflight-phone.png') })
  await page.locator('#preflightLaunch').click()
  await freezeLoop(page, true)
  await applyDamage(page, 'enemy', 'leftWing', 7)
  await stepTicks(page, 250)
  await expect(page.locator('#combatReport')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '07-report-phone.png') })

  // Tablet (1024x768)
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.locator('#combatReport')).toBeVisible()
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '08-report-tablet.png') })

  // TV (1920x1080)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(page.locator('#combatReport')).toBeVisible()
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '09-report-tv.png') })
})
