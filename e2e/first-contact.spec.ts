import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface EnemyDebugState {
  active: boolean
  difficulty: string
  behavior: string
  distanceMeters: number
  shotsFired: number
  hitsOnPlayer: number
  playerHitsOnEnemy: number
  incomingHitFlash: number
}

interface EncounterFlightState {
  mode: string
  encounterActive: boolean
  practiceEnabled: boolean
  targetsTotal: number
  shotsFired: number
  hitsLanded: number
  activeProjectiles: number
  enemy: EnemyDebugState | null
  combatProjection: {
    enemy: { x: number; y: number; visible: boolean; onScreen: boolean; angleDeg: number }
    lead: { x: number; y: number; visible: boolean; onScreen: boolean; angleDeg: number }
    incomingAngleDeg: number | null
  }
  gunEffects: { activeTracers: number; activeParticles: number; activeFlashes: number; drawCalls: number }
  render: { calls: number; triangles: number }
}

interface FlightTestApi {
  getState(): EncounterFlightState
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    playerHeading?: number
    focus?: boolean
  }): boolean
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean): unknown
  setFrozen?(value: boolean): void
}

const getFlight = (w: Window) => (w as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__

const SHOT_DIR = 'docs/screenshots/a08'

test('First Contact loads from menu, runs two-way combat, focus camera, pause/restart, and captures screenshots', async ({ page }) => {
  test.setTimeout(120000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  void getFlight

  // 1. Verify menu route to First Contact
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.getByRole('button', { name: /Free Flight/i }).click()
  const firstContactLink = page.getByRole('link', { name: /First Contact/i })
  await expect(firstContactLink).toBeVisible()
  await expect(firstContactLink).toHaveAttribute('href', '/flight/?start=air&encounter=1')

  // 2. Navigate directly to First Contact URL
  await page.goto('/flight/?start=air&encounter=1')
  await expect(page.locator('#launch')).toBeVisible()
  await expect(page.locator('#modeSubtitle')).toHaveText('First Contact')
  await expect(page.locator('#practiceHud')).toBeHidden()
  await expect(page.locator('#encounterHud')).toBeVisible()

  // Launch flight and freeze rAF for deterministic screenshot stepping
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.setFrozen?.(true))

  const initial = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(initial.encounterActive).toBe(true)
  expect(initial.practiceEnabled).toBe(false)
  expect(initial.targetsTotal).toBe(0)
  expect(initial.enemy?.difficulty).toBe('Recruit')
  expect(initial.enemy?.distanceMeters).toBeGreaterThanOrEqual(400)
  expect(initial.enemy?.distanceMeters).toBeLessThanOrEqual(600)
  expect(initial.gunEffects.drawCalls).toBe(4)

  // Screenshot 1: Initial opponent encounter
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.stepTicks(6, false))
  await page.screenshot({ path: `${SHOT_DIR}/01-initial-encounter.png` })

  // Screenshot 2: Fokker ahead clearly visible
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 0, y: 1.5, z: -48 },
    enemyYaw: 2.35,
    enemyBank: 0.14,
  }))
  await page.screenshot({ path: `${SHOT_DIR}/02-fokker-ahead.png` })

  // Screenshot 3: Fokker banking across front
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 10, y: 2.2, z: -44 },
    enemyYaw: -1.2,
    enemyBank: -0.62,
  }))
  await page.screenshot({ path: `${SHOT_DIR}/03-fokker-banking.png` })

  // Screenshot 4: Enemy tracers incoming (switch AI to Veteran via pause menu!)
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#difficulty').selectOption('Veteran')
  await page.locator('#resume').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen?.(true)
    api.poseEncounter({
      enemyOffset: { x: 0, y: 0.4, z: -135 },
      enemyYaw: Math.PI,
      enemyBank: 0,
    })
  })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.stepTicks(42, false))
  const afterEnemyFire = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(afterEnemyFire.enemy!.shotsFired).toBeGreaterThan(0)
  await page.screenshot({ path: `${SHOT_DIR}/04-enemy-tracers.png` })

  // Screenshot 5: Player landing hits on the Fokker
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 0, y: 0.4, z: -65 },
    enemyYaw: 0,
    enemyBank: 0.12,
  }))
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.stepTicks(24, true))
  const afterPlayerHits = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(afterPlayerHits.enemy!.playerHitsOnEnemy).toBeGreaterThan(0)
  expect(afterPlayerHits.gunEffects.drawCalls).toBe(4)
  await page.screenshot({ path: `${SHOT_DIR}/05-player-landing-hits.png` })

  // Screenshot 6: Incoming hit feedback (enemy behind firing straight at Camel)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 0, y: 0, z: 120 },
    enemyYaw: 0,
    enemyBank: 0,
  }))
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.stepTicks(90, false))
  await page.screenshot({ path: `${SHOT_DIR}/06-incoming-hit-feedback.png` })

  const identification = page.locator('#enemyIdentification')
  const poseEnemyAhead = (distance: number) => page.evaluate(z => {
    (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
      enemyOffset: { x: 0, y: 0, z },
      playerHeading: 0,
    })
  }, -distance)
  await poseEnemyAhead(400)
  await expect(identification).toBeVisible()
  await expect(identification).toHaveCSS('opacity', '1')
  await expect(page.locator('#enemyMarker, .diamond')).toHaveCount(0)
  await expect(page.locator('#enemyOffscreen')).toBeHidden()

  await poseEnemyAhead(220)
  const midOpacity = Number(await identification.evaluate(node => getComputedStyle(node).opacity))
  expect(midOpacity).toBeGreaterThan(0)
  expect(midOpacity).toBeLessThan(1)

  await poseEnemyAhead(75)
  await expect(identification).toBeHidden()
  await expect(page.locator('#enemyOffscreen')).toBeHidden()
  // Screenshot 7: Off-screen enemy directional indicator
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 340, y: 40, z: 120 },
    enemyYaw: -0.6,
    enemyBank: 0.25,
  }))
  const offscreenState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(offscreenState.combatProjection.enemy.onScreen).toBe(false)
  await expect(page.locator('#enemyOffscreen .arrow')).toBeVisible()
  await expect(identification).toBeHidden()
  await page.screenshot({ path: `${SHOT_DIR}/07-offscreen-indicator.png` })

  // Screenshot 8: Enemy focus camera smoothly tracking enemy off-axis
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.poseEncounter({
    enemyOffset: { x: 75, y: 12, z: -42 },
    enemyYaw: 1.9,
    enemyBank: -0.35,
    focus: true,
  }))
  await page.screenshot({ path: `${SHOT_DIR}/08-enemy-focus-camera.png` })

  // Verify pause & restart cleanup
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const afterRestart = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(afterRestart.shotsFired).toBe(0)
  expect(afterRestart.enemy!.shotsFired).toBe(0)
  expect(afterRestart.enemy!.hitsOnPlayer).toBe(0)
  expect(afterRestart.enemy!.playerHitsOnEnemy).toBe(0)

  // Screenshot 9: Landscape phone layout (844x390)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen?.(true)
    api.poseEncounter({
      enemyOffset: { x: 14, y: 4, z: -55 },
      enemyYaw: 2.4,
      enemyBank: 0.2,
    })
  })
  await page.screenshot({ path: `${SHOT_DIR}/09-phone-landscape.png` })

  // Screenshot 10: Television layout (1920x1080)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen?.(true)
    api.poseEncounter({
      enemyOffset: { x: 12, y: 3, z: -60 },
      enemyYaw: 2.2,
      enemyBank: -0.22,
    })
  })
  await page.screenshot({ path: `${SHOT_DIR}/10-television-layout.png` })

  expect(errors).toEqual([])
})
