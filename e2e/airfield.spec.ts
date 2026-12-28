import { expect, test, type Page } from '@playwright/test'
import type { AirfieldSnapshot } from '../src/simulation/airfield'

test.use({ hasTouch: true, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

async function step(page: Page, ticks: number) {
  return page.evaluate(n => {
    const api = (window as unknown as { __FLIGHT__: {
      setFrozen(value: boolean): void
      stepTicks(count: number): void
      getState(): { airfield: AirfieldSnapshot, enemy: { distanceMeters: number } }
    } }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(n)
    return api.getState()
  }, ticks)
}

test('Airfield Drill lands under physics, works under fire and saves the switched roster', async ({ page }) => {
  test.setTimeout(90000)
  await page.goto('/flight/?mode=airfield')
  const approach = await step(page, 1)
  const repair = page.getByRole('button', { name: 'Repair', exact: true })
  await expect(repair).toBeHidden()
  await page.screenshot({ path: 'test-results/approach.jpg' })
  const stopped = await step(page, 1120)
  expect(stopped.enemy.distanceMeters).not.toBe(approach.enemy.distanceMeters)
  await expect(repair).toBeEnabled()
  await page.keyboard.press('Enter')
  const working = await step(page, 80)
  expect(working.enemy.distanceMeters).not.toBe(stopped.enemy.distanceMeters)
  await expect(page.getByRole('progressbar', { name: /Repair/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/repair.jpg' })
  await page.getByRole('button', { name: 'Cancel repair' }).tap()
  await expect(page.locator('.service-panel')).toContainText('interrupted')
  await page.getByRole('button', { name: /Switch · B6289/ }).tap()
  const switched = await step(page, 180)
  expect(switched.airfield.aircraft[1]?.location).toEqual({ pilotId: 'lead' })
  await expect(page.getByRole('button', { name: /Switch · B3889/ })).toBeDisabled()
  await page.screenshot({ path: 'test-results/switch.jpg' })
  await page.reload()
  const restored = await step(page, 1)
  expect(restored.airfield.aircraft).toEqual(switched.airfield.aircraft)
})

test('controller brakes, selects refuel and interrupts with throttle', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{
      connected: true, index: 0, id: 'Xbox', mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => {
        const pressed = String(i) === document.body?.dataset.button
        return { pressed, touched: pressed, value: Number(pressed) }
      }),
    }] })
  })
  await page.goto('/flight/?mode=airfield')
  async function hold(index: number) {
    await page.evaluate(async i => {
      document.body.dataset.button = String(i)
      await new Promise(requestAnimationFrame)
      // A single direction pulse avoids OS-style repeat on slow software WebGL.
      if (i === 15) document.body.dataset.button = '-1'
      await new Promise(requestAnimationFrame)
    }, index)
  }
  await hold(-1)
  await hold(0)
  await hold(-1)
  await hold(6)
  await expect(page.locator('.workshop-actions')).toContainText('Refuel', { timeout: 45000 })
  await hold(-1)
  await hold(15)
  await hold(-1)
  await expect(page.locator('.workshop [aria-pressed=true]')).toHaveText('Refuel')
  await hold(2)
  await expect(page.locator('.service-panel')).toContainText('in progress')
  await hold(5)
  await expect(page.locator('.service-panel')).toContainText('interrupted')
  await page.screenshot({ path: 'test-results/interruption.jpg' })
})
