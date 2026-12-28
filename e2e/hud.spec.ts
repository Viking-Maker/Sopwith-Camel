import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
  hasTouch: true,
})

interface HudFlight {
  setFrozen(value: boolean): void
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw: number
    enemyBank: number
    playerHeading: number
  }): void
  getState(): { physicalSight: { active: boolean } }
}

test('HUD presets carry into flight and pause overrides stay independent', async ({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: /Settings/ }).tap()
  const hud = page.getByRole('group', { name: 'Flight HUD' })
  const option = (name: string) => hud.getByRole('button', { name })
  await expect(option('Standard')).toHaveAttribute('aria-pressed', 'true')
  await option('Arcade').tap()
  await expect(option('Enemy identification')).toContainText('Full')
  expect(await hud.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air&encounter=1')
  await page.locator('#launch').tap()
  await page.evaluate(() => (window as unknown as { __FLIGHT__: HudFlight }).__FLIGHT__.setFrozen(true))
  const pose = (behind = false) => page.evaluate(behind => {
    const flight = (window as unknown as { __FLIGHT__: HudFlight }).__FLIGHT__
    flight.poseEncounter({
      enemyOffset: { x: 29, y: 6, z: behind ? 90 : -96 },
      enemyYaw: 1.1, enemyBank: 0.55, playerHeading: 0,
    })
    return flight.getState().physicalSight.active
  }, behind)
  const pause = async () => {
    await page.keyboard.press('p')
    await expect(hud).toBeVisible()
  }
  for (const preset of ['Arcade', 'Standard', 'Immersive']) {
    await pause()
    if (preset !== 'Arcade') await option(preset).press('Enter')
    await expect(option(preset)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('p')
    await pose()
    await expect(page.locator('#enemyIdentification')).toBeVisible({ visible: preset === 'Arcade' })
    for (const selector of ['#reticle', '#leadPip', '#compass', 'footer']) {
      await expect(page.locator(selector)).toBeVisible({ visible: preset !== 'Immersive' })
    }
    await page.screenshot({ path: `test-results/hud/${preset}.png` })
    await pose(true)
    await expect(page.locator('#enemyOffscreen')).toBeVisible({ visible: preset !== 'Immersive' })
  }

  await pause()
  await option('Directional arrows').tap()
  await option('Lead indicator').tap()
  await expect(hud.locator('[aria-pressed=true]')).toHaveCount(0)
  await page.keyboard.press('p')
  await pose(true)
  await expect(page.locator('#enemyOffscreen')).toBeVisible()
  await pose()
  await expect(page.locator('#leadPip')).toBeVisible()
  await expect(page.locator('#reticle')).toBeHidden()
  await page.keyboard.press('v')
  expect(await pose()).toBe(true)
  await expect(page.locator('#reticle')).toBeHidden()
})
