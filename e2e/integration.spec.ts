import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

test('home to live benchmark, audio, JSON, restart and home', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/')
  await page.getByRole('link', { name: 'Open diagnostics' }).click()
  await expect(page).toHaveURL(/\/diagnostics\/$/)
  await expect(page.getByText('Live snapshot feed')).toBeVisible()
  await expect(page.getByText('SIMULATED FIXTURE')).toBeHidden()
  await expect(page.locator('.build-value')).toContainText('v0.')
  await page.getByRole('button', { name: 'Fullscreen', exact: true }).click()
  await page.getByRole('button', { name: 'Exit fullscreen' }).click()
  await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Test audio' }).click()
  await expect(page.getByText('Running', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Start graphics benchmark' }).click()
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByText('Benchmark complete', { exact: false })).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('95th pct')).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export report' }).click()
  const download = await pending
  const result = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(result).toMatchObject({ frameTiming: { samples: 120 }, audio: 'running', webgl2: 'available' })
  await page.getByRole('button', { name: 'Restart diagnostics' }).click()
  await expect(page.getByText('Benchmark Not Yet Run')).toBeVisible()
  await expect(page.locator('canvas')).toHaveCount(1)
  await page.getByRole('button', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Open diagnostics' })).toBeVisible()
})

test('no graphics, controller, fullscreen or audio still allows reports', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: undefined })
    Object.defineProperty(window, 'AudioContext', { value: undefined })
    Object.defineProperty(document, 'fullscreenEnabled', { value: false })
    Object.defineProperty(document, 'webkitFullscreenEnabled', { value: false })
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.setViewportSize({ width: 640, height: 360 })
  await page.goto('/diagnostics/?fixture=unknown')
  for (const name of ['Start graphics benchmark', 'Test audio', 'Fullscreen']) {
    await expect(page.getByRole('button', { name })).toBeDisabled()
  }
  await expect(page.getByText('Benchmark Unavailable')).toBeVisible()
  await expect(page.getByText('640 × 360 CSS px')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(640)
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Gamepad API unavailable')
})

test('live pad drives navigation and a stable report across reconnects', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      const key = Number(document.body.dataset.button ?? -1)
      if (key === -2) return []
      return [{
        mapping: 'standard', connected: true, index: 0, id: 'Xbox', axes: [0.5, 0, 0, key === -3 ? 1 : 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === key, value: Number(i === key) })),
      }]
    } })
  })
  const press = (button: number) => page.evaluate(index => {
    document.body.dataset.button = String(index)
  }, button)
  await page.goto('/diagnostics/')
  await expect(page.getByRole('button', { name: 'Start graphics benchmark' })).toBeFocused()
  await expect(page.locator('.axis-value').first()).toContainText('0.50')
  await press(-3)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
  await press(15)
  await expect(page.getByRole('button', { name: 'Test audio' })).toBeFocused()
  await press(-2)
  await expect(page.getByText(/No analog stick/)).toBeVisible()
  await press(0)
  await expect(page.getByText('A 100% · HELD')).toBeVisible()
  await expect(page.locator('.live-feedback')).toContainText('Live diagnostics')
  await press(-1)
  await expect(page.getByText('No buttons held')).toBeVisible()
  await page.getByRole('button', { name: 'Report', exact: true }).focus()
  await press(0)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.setViewportSize({ width: 900, height: 500 })
  await press(14)
  await expect(page.getByRole('button', { name: 'Copy Text' })).toBeFocused()
  await press(1)
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('900 × 500 CSS px', { exact: true })).toBeVisible()
})

test('live reports update until frozen and resume with the latest reading', async ({ page }) => {
  await page.goto('/diagnostics/?report=1')
  const report = page.getByRole('dialog')
  await page.setViewportSize({ width: 930, height: 510 })
  await expect(report).toContainText('930')
  await report.getByRole('button', { name: 'Freeze' }).click()
  await page.setViewportSize({ width: 820, height: 430 })
  await expect(page.locator('.viewport-primary')).toContainText('820')
  await expect(report).toContainText('930')
  await report.getByRole('button', { name: 'Resume Live' }).click()
  await expect(report).toContainText('820')
})
