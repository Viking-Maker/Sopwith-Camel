import { expect, test } from '@playwright/test'

test.use({ launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

test('Free Flight starts airborne and waits for deliberate activation after disconnect', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().includes('.mp3')) errors.push('Unexpected audio request')
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      if (!document.body || document.body.dataset.pad === 'off') return []
      return [{ connected: true, index: 0, id: 'Xbox', mapping: 'standard', axes: [0,0,0,0], buttons: [] }]
    } })
  })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Free Flight' }).click()
  await page.getByRole('link', { name: 'Start Airborne' }).click()
  await expect(page).toHaveURL(/\/flight\/\?start=air$/)
  await expect(page.locator('#launch')).toBeVisible()
  await expect(page.locator('#height')).toHaveText('984')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.keyboard.down('e')
  await expect(page.locator('#power')).not.toHaveText('64', { timeout: 15000 })
  await page.keyboard.up('e')
  await page.evaluate(() => { document.body.dataset.pad = 'off' })
  await expect(page.getByRole('dialog')).toContainText('disconnected', { timeout: 15000 })
  await page.evaluate(() => { document.body.dataset.pad = 'on' })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Resume flight' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.locator('#pause').click()
  await page.getByRole('button', { name: 'Restart flight' }).click()
  await expect(page.locator('#power')).toHaveText('64', { timeout: 15000 })
  expect(errors).toEqual([])
})
