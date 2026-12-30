import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface DamageSnap {
  condition: Record<string, number>
  smokeLevel: string
  onFire: boolean
  leakingFuel: boolean
  destroyed: boolean
  outcome: string
  engineFailed: boolean
  hitCount: number
}

interface DamageFlightApi {
  getState(): {
    playerDamage: DamageSnap | null
    enemyDamage: DamageSnap | null
    damageEffects: { activeSmoke: number; activeFlames: number; activeParts: number; drawCalls: number }
    gunEffects: { drawCalls: number }
  }
  applyTestDamage(target: 'player' | 'enemy', component: string, hits?: number): DamageSnap | null
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    focus?: boolean
  }): boolean
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean): unknown
  setFrozen?(value: boolean): void
}

const SHOT_DIR = 'docs/screenshots/a09'

test('A09 damage stages, smoke/fire trails, silhouette HUD, zero X hit markers, and destruction outcomes', async ({ page }) => {
  test.setTimeout(120000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.addInitScript(() => {
    let saved: Record<string, unknown> = {}
    try {
      saved = JSON.parse(localStorage.getItem('sopwith-camel.preferences.v1') ?? '{}') as Record<string, unknown>
    } catch { /* fresh test storage */ }
    localStorage.setItem('sopwith-camel.preferences.v1', JSON.stringify({ ...saved, version: 1, damagePanel: true }))
  })
  await page.goto('/flight/?start=air&encounter=1')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await expect(page.locator('#damagePlate')).toBeVisible()
  // Confirm PR #21 requirement: zero yellow/red X hit markers
  await expect(page.locator('#reticle .hit-ticks, #reticle[data-hit]')).toHaveCount(0)

  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.setFrozen?.(true)
    api.poseEncounter({ enemyOffset: { x: 8, y: 2, z: -55 }, enemyYaw: 2.2, enemyBank: 0.16 })
  })

  // 1. Light engine smoke & damaged silhouette
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.applyTestDamage('player', 'engine', 2)
    api.applyTestDamage('enemy', 'engine', 2)
    api.stepTicks(30, false)
  })
  const lightState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(lightState.playerDamage!.smokeLevel).toBe('light')
  expect(lightState.damageEffects.drawCalls).toBe(3)
  expect(lightState.gunEffects.drawCalls).toBe(4)
  await page.screenshot({ path: `${SHOT_DIR}/01-light-engine-smoke.png` })

  // 2. Heavy dark smoke + wing & tail damage on silhouette
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.applyTestDamage('player', 'engine', 2)
    api.applyTestDamage('player', 'leftWing', 3)
    api.applyTestDamage('player', 'tail', 2)
    api.applyTestDamage('enemy', 'engine', 2)
    api.poseEncounter({ enemyOffset: { x: 6, y: 2, z: -52 }, enemyYaw: 2.35, enemyBank: -0.25 })
    api.stepTicks(35, false)
  })
  const heavyState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(heavyState.playerDamage!.smokeLevel).toBe('heavy')
  await page.screenshot({ path: `${SHOT_DIR}/02-heavy-smoke-damaged-hud.png` })

  // 4. Player pilot injured + engine failed glide state
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.applyTestDamage('player', 'engine', 4)
    api.applyTestDamage('player', 'pilot', 2)
    api.stepTicks(24, false)
  })
  const glideState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(glideState.playerDamage!.engineFailed).toBe(true)
  await expect(page.locator('#damageStatus')).toHaveText('Engine out')
  await expect(page.locator('#warnings')).toHaveCount(0)
  await page.screenshot({ path: `${SHOT_DIR}/04-engine-failure-pilot-injured.png` })

  // 5. Enemy structural failure outcome with detached parts
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.applyTestDamage('enemy', 'leftWing', 7)
    api.poseEncounter({ enemyOffset: { x: 2, y: 3, z: -46 }, enemyYaw: 2.0, enemyBank: -0.58 })
    api.stepTicks(8, false)
  })
  const downState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(downState.enemyDamage!.destroyed).toBe(true)
  expect(downState.enemyDamage!.outcome).toBe('structural-failure')
  await expect(page.locator('#enemyDown')).toBeVisible()
  await expect(page.locator('#warnings')).toHaveCount(0)
  await page.screenshot({ path: `${SHOT_DIR}/05-enemy-structural-failure.png` })

  // 6. Restart cleanly restores all condition values
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  // Neither pause-menu shortcut may silently repair a damaged player.
  await page.locator('#encounter').click()
  await expect(page.locator('#encounter')).toBeChecked()
  await page.locator('#practice').click()
  await expect(page.locator('#practice')).not.toBeChecked()
  const preserved = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(preserved.playerDamage!.condition).toEqual(downState.playerDamage!.condition)
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const resetState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(resetState.playerDamage!.hitCount).toBe(0)
  expect(resetState.enemyDamage!.hitCount).toBe(0)
  expect(resetState.playerDamage!.destroyed).toBe(false)
  expect(resetState.enemyDamage!.destroyed).toBe(false)

  // 7. Landscape phone layout (844x390) with damaged silhouette readable
  await page.setViewportSize({ width: 844, height: 390 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    api.setFrozen?.(true)
    api.applyTestDamage('player', 'rightWing', 3)
    if (document.getElementById('damageStatus')?.textContent !== 'Damaged') throw new Error('Wing damage missing from HUD')
    api.applyTestDamage('player', 'engine', 2)
    api.poseEncounter({ enemyOffset: { x: 10, y: 3, z: -55 }, enemyYaw: 2.2, enemyBank: 0.2 })
    api.stepTicks(20, false)
  })
  await page.screenshot({ path: `${SHOT_DIR}/06-phone-damage-hud.png` })

  // Exercise ignition after restart so it cannot mask a structural failure.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__
    for (let i = 0; i < 16; i++) {
      if (api.applyTestDamage('enemy', 'fuel', 1)?.onFire) break
    }
    api.poseEncounter({ enemyOffset: { x: 4, y: 2, z: -48 }, enemyYaw: 2.1, enemyBank: -0.35 })
    api.stepTicks(18, false)
  })
  const fireState = await page.evaluate(() => (window as unknown as { __FLIGHT__: DamageFlightApi }).__FLIGHT__.getState())
  expect(fireState.enemyDamage!.onFire).toBe(true)
  expect(fireState.damageEffects.activeFlames).toBeGreaterThan(0)
  await page.screenshot({ path: `${SHOT_DIR}/03-enemy-fuel-fire.png` })

  expect(errors).toEqual([])
})
