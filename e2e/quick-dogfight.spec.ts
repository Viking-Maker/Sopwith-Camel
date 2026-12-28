import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { AircraftDamageSnapshot } from '../src/flight/damage'
import type { DogfightReport } from '../src/flight/dogfight'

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
  report: DogfightReport | null
}

interface FlightDebugState {
  mode: string
  grounded: boolean
  encounterActive: boolean
  playerDamage: AircraftDamageSnapshot | null
  enemyDamage: AircraftDamageSnapshot | null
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

interface EncounterPose {
  enemyOffset: { x: number; y: number; z: number }
  enemyYaw?: number
  enemyBank?: number
  playerHeading?: number
}

async function poseEncounter(page: Page, pose: EncounterPose) {
  await page.evaluate(options => {
    (window as unknown as { __FLIGHT__: { poseEncounter(pose: EncounterPose): void } }).__FLIGHT__.poseEncounter(options)
  }, pose)
}

async function expectFinalDamageReport(page: Page, state: FlightDebugState) {
  const report = state.dogfight?.report
  expect(report).toBeTruthy()
  for (const [side, snapshot, aircraft] of [
    ['Player', state.playerDamage!, report!.playerAircraft],
    ['Enemy', state.enemyDamage!, report!.enemyAircraft],
  ] as const) {
    const card = page.locator(`#report${side}Aircraft`)
    expect(aircraft.condition).toEqual(snapshot.condition)
    expect(aircraft.outcome).toBe(snapshot.outcome)
    await expect(card.locator('.part-cell')).toHaveCount(8)
    await expect(card.locator('.aircraft-status')).toHaveText(
      aircraft.lossCause ? `Loss cause · ${aircraft.lossCause}` : aircraft.status,
    )
    for (const [part, condition] of Object.entries(snapshot.condition)) {
      const cell = card.locator(`[data-part="${part}"]`)
      const rounded = Math.round(condition * 100)
      const percent = condition < 1 && rounded === 100 ? '<100%' : `${rounded}%`
      await expect(cell).toHaveAttribute('data-condition', condition < 1 ? 'damaged' : 'intact')
      await expect(cell.locator('dd')).toHaveText(part === 'pilot' ? `${aircraft.pilotStatus} (${percent})` : percent)
    }
  }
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
  await poseEncounter(page, {
    enemyOffset: { x: 0, y: 0.4, z: -65 },
    enemyYaw: 0,
    enemyBank: 0.12,
    playerHeading: 0,
  })
  await stepTicks(page, 24, true)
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
  expect(state.dogfight?.report?.hitsLanded).toBeGreaterThan(0)
  expect(state.dogfight?.report?.hitsReceived).toBe(0)
  expect(Object.values(state.playerDamage!.condition)).toEqual(Array(8).fill(1))
  expect(state.enemyDamage!.condition.leftWing).toBeLessThan(state.enemyDamage!.condition.rightWing)
  await expectFinalDamageReport(page, state)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '03-report-victory-desktop.png') })

  // --- DEFEAT ---
  await page.locator('#reportFlyAgain').click()
  await expect(page.locator('#combatReport')).toBeHidden()
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('active')
  expect(state.dogfight?.elapsedSeconds).toBe(0)
  expect(state.dogfight?.report).toBeNull()
  expect(Object.values(state.playerDamage!.condition)).toEqual(Array(8).fill(1))
  expect(Object.values(state.enemyDamage!.condition)).toEqual(Array(8).fill(1))

  await stepTicks(page, 60)
  await applyDamage(page, 'player', 'pilot', 6)
  await stepTicks(page, 245)
  state = await getFlightState(page)
  expect(state.dogfight?.phase).toBe('report')
  expect(state.dogfight?.report?.outcome).toBe('defeat')
  expect(state.dogfight?.report?.confirmedAerialVictory).toBe(false)
  await expect(page.locator('#reportStamp')).toHaveText(/Sortie Lost/i)
  await expectFinalDamageReport(page, state)
  await expect(page.locator('#reportPlayerAircraft [data-part="pilot"] dd')).toHaveText('Incapacitated (0%)')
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
  await expectFinalDamageReport(page, state)
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, '05-report-draw-desktop.png') })

  // An independent terrain collision ends the sortie without an aerial claim.
  await page.locator('#reportFlyAgain').click()
  await poseEncounter(page, { enemyOffset: { x: 0, y: -500, z: -100 } })
  await stepTicks(page, 245)
  state = await getFlightState(page)
  expect(state.dogfight?.report?.outcome).toBe('victory')
  expect(state.dogfight?.report?.hitsLanded).toBe(0)
  expect(state.dogfight?.report?.confirmedAerialVictory).toBe(false)
  await expectFinalDamageReport(page, state)
  await expect(page.locator('#reportEnemyAircraft .aircraft-status')).toHaveText('Loss cause · Terrain impact')
  await expect(page.locator('#reportVictoryText')).toHaveText('None')
  await expect(page.locator('#reportStamp')).toHaveText('SORTIE WON')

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
  await stepTicks(page, 120)
  const observation = await getFlightState(page)
  expect(observation.dogfight?.phase).toBe('observing')
  expect(observation.playerDamage?.condition.rightWing).toBe(1)
  await applyDamage(page, 'player', 'rightWing', 2)
  await applyDamage(page, 'player', 'pilot', 1)
  await stepTicks(page, 130)
  const reportState = await getFlightState(page)
  expect(reportState.dogfight?.report?.outcome).toBe('victory')
  expect(reportState.playerDamage!.condition.rightWing).toBeLessThan(observation.playerDamage!.condition.rightWing)
  await expectFinalDamageReport(page, reportState)

  for (const [width, height, screenshot] of [
    [844, 390, '07-report-phone.png'],
    [390, 844, null],
    [640, 360, null],
    [1024, 768, '08-report-tablet.png'],
    [768, 1024, null],
    [1280, 720, null],
    [1920, 1080, '09-report-tv.png'],
  ] as const) {
    await page.setViewportSize({ width, height })
    const sheet = page.locator('#combatReport .rfc-sheet')
    await expect(sheet).toBeInViewport()
    const layout = await sheet.evaluate(node => {
      const sheetBox = node.getBoundingClientRect()
      const player = node.querySelector('#reportPlayerAircraft')!.getBoundingClientRect()
      const enemy = node.querySelector('#reportEnemyAircraft')!.getBoundingClientRect()
      const actions = node.querySelector('.rfc-actions')!.getBoundingClientRect()
      return {
        noHorizontalOverflow: node.scrollWidth <= node.clientWidth
          && sheetBox.left >= 0 && sheetBox.right <= innerWidth
          && [...node.querySelectorAll('.part-cell')].every(cell => cell.scrollWidth <= cell.clientWidth),
        cardsDoNotOverlap: player.right <= enemy.left || player.bottom <= enemy.top,
        actionsClearCards: actions.top >= Math.max(player.bottom, enemy.bottom),
      }
    })
    expect(layout, `${width}×${height}`).toEqual({
      noHorizontalOverflow: true,
      cardsDoNotOverlap: true,
      actionsClearCards: true,
    })
    if (width === 844) {
      await expect(page.locator('#reportFlyAgain')).toBeInViewport({ ratio: 1 })
    }
    await page.getByRole('heading', { name: 'Your aircraft' }).scrollIntoViewIfNeeded()
    await expect(page.getByRole('heading', { name: 'Your aircraft' })).toBeInViewport()
    await page.locator('#reportFlyAgain').scrollIntoViewIfNeeded()
    await expect(page.locator('#reportFlyAgain')).toBeInViewport()
    await sheet.evaluate(node => { node.scrollTop = 0 })
    if (screenshot) await page.screenshot({ path: resolve(SCREENSHOT_DIR, screenshot) })
  }
})
