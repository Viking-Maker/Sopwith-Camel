import { expect, test, type Page } from '@playwright/test'

test.use({
  viewport: { width: 844, height: 390 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] },
})

interface FlightApi {
  getState(): { boosting: boolean; shotsFired: number; mode: string }
  applyTestDamage(target: string, component: string, hits: number): void
  stepTicks(ticks: number): void
}

async function finishSortie(page: Page) {
  await page.evaluate(() => {
    const flight = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    flight.applyTestDamage('enemy', 'leftWing', 7)
    flight.stepTicks(1)
    flight.stepTicks(245)
  })
  await expect(page.locator('#combatReport')).toBeVisible()
}

const frames = (page: Page) => page.evaluate(() => new Promise<void>(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

test('one Xbox pad survives navigation, disconnect, background, replay and return home', async ({ page }) => {
  test.setTimeout(150000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      const buttons: number[] = JSON.parse(sessionStorage.getItem('testPad') ?? '[]')
      if (buttons.includes(-1)) return []
      return [{
        id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i), value: Number(buttons.includes(i)) })),
      }]
    } })
  })
  const hold = (...buttons: number[]) => page.evaluate(value => sessionStorage.setItem('testPad', JSON.stringify(value)), buttons)
  const release = async () => { await hold(); await frames(page) }
  const state = () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Quick Dogfight' })).toBeFocused({ timeout: 15000 })
  await hold(0)
  await page.waitForURL('**/flight/?mode=dogfight')
  await expect(page.locator('#preflightLaunch')).toBeFocused()
  await expect(page.locator('.controller-recovery')).toContainText('Release')
  await release()
  // Wait for the existing briefing/report confirmation delay.
  await page.waitForTimeout(700)
  await hold(0, 7)
  await expect(page.locator('#dogfightPreflight')).toBeHidden({ timeout: 15000 })
  await frames(page)
  expect(await state()).toMatchObject({ mode: 'flying', boosting: false, shotsFired: 0 })
  await release()
  await hold(9)
  await expect(page.locator('#resume')).toBeFocused()
  await release()
  await hold(0)
  await expect(page.locator('dialog')).toBeHidden()
  await release()
  await hold(-1)
  await expect(page.locator('dialog')).toContainText('disconnected')
  await hold(0, 7)
  await frames(page)
  await expect(page.locator('dialog')).toBeVisible()
  await release()
  await hold(0)
  await expect(page.locator('dialog')).toBeHidden()
  await release()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await hold(0, 7)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await frames(page)
  await expect(page.locator('#resume')).toBeFocused()
  await release()
  await hold(0)
  await expect(page.locator('dialog')).toBeHidden()
  await release()
  expect(await state()).toMatchObject({ mode: 'flying', boosting: false, shotsFired: 0 })
  await finishSortie(page)
  await frames(page)
  await page.waitForTimeout(700)
  await hold(0)
  await expect(page.locator('#combatReport')).toBeHidden()
  await release()
  expect(await state()).toMatchObject({ mode: 'flying', boosting: false, shotsFired: 0 })
  await finishSortie(page)
  await frames(page)
  await hold(1)
  await page.waitForURL('/')
  await release()
  await expect(page.getByRole('link', { name: 'Quick Dogfight' })).toBeFocused()
})

test.describe('touch settings', () => {
  test.use({ hasTouch: true })
  test('home, briefing, launch, pause, report, replay, home and reset', async ({ page }) => {
    test.setTimeout(150000)
    await page.goto('/')
    const settings = page.getByRole('button', { name: /Settings/ })
    await settings.tap()
    await page.locator('[data-setting=cameraMode]').tap()
    await page.locator('[data-quality=low]').tap()
    await page.getByRole('button', { name: 'Immersive' }).tap()
    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await page.getByRole('link', { name: 'Quick Dogfight' }).tap()
    await page.locator('[data-df-difficulty=Veteran]').tap()
    await page.locator('#preflightLaunch').tap()
    await page.locator('#pause').tap()
    await expect(page.locator('#quality')).toHaveValue('low')
    await expect(page.locator('#cameraMode')).toHaveValue('cockpit')
    await expect(page.locator('#difficulty')).toHaveValue('Veteran')
    await expect(page.getByRole('button', { name: 'Immersive' })).toHaveAttribute('aria-pressed', 'true')
    await page.locator('#music').tap()
    await page.locator('#leveling').tap()
    await page.locator('#resume').tap()
    await finishSortie(page)
    await page.locator('#reportFlyAgain').tap()
    await finishSortie(page)
    await page.locator('#reportMainMenu').tap()
    await page.waitForURL('/')
    await page.reload()
    await settings.tap()
    await expect(page.locator('[data-setting=leveling]')).toHaveText('Off')
    await expect(page.locator('[data-setting=difficulty]')).toHaveText('Veteran')
    await expect(page.locator('[data-setting=cameraMode]')).toHaveText('cockpit')
    await page.getByRole('button', { name: 'Reset Defaults' }).tap()
    await expect(page.locator('[data-setting=cameraMode]')).toHaveText('chase')
    await expect(page.getByRole('button', { name: 'Standard' })).toHaveAttribute('aria-pressed', 'true')
  })
})

test('blocked storage and autoplay allow retry, in-memory changes and reset', async ({ page }) => {
  test.setTimeout(90000)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('blocked') } })
    let attempts = 0
    HTMLMediaElement.prototype.play = async () => {
      document.body.dataset.attempts = String(++attempts)
      if (attempts === 1) throw new DOMException('activation required', 'NotAllowedError')
    }
  })
  await page.goto('/flight/')
  await page.keyboard.press('Enter')
  await page.keyboard.press('m')
  await expect(page.locator('body')).toHaveAttribute('data-attempts', '1')
  await expect(page.locator('#message')).toBeEmpty()
  await page.keyboard.press('Shift')
  await expect(page.locator('body')).toHaveAttribute('data-attempts', '2')
  await expect(page.locator('#message')).toBeEmpty()
  await page.keyboard.press('v')
  await page.keyboard.press('p')
  await expect(page.locator('#storageWarning')).toBeVisible()
  await expect(page.locator('#cameraMode')).toHaveValue('cockpit')
  await expect(page.locator('#music')).toBeChecked()
  await page.locator('#resetSettings').click()
  await expect(page.locator('#cameraMode')).toHaveValue('chase')
  await expect(page.locator('#music')).not.toBeChecked()
})
