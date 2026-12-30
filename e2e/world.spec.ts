import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

test('home opens countryside world preview and interactive controls work cleanly', async ({ page }) => {
  test.setTimeout(60000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('requestfailed', req => errors.push(req.url()))
  page.on('response', res => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`)
  })

  await page.setViewportSize({ width: 854, height: 480 })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Explore Battlefield' })).toBeVisible()
  await page.getByRole('link', { name: 'Explore Battlefield' }).click()
  await expect(page).toHaveURL(/\/world\/$/)

  await expect(page.getByRole('heading', { name: 'Vert Galant Forward Field' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()

  // Live telemetry renders valid triangle, draw-call, and instance counts
  const qualityStat = page.locator('[data-stat="quality"]')
  const trisStat = page.locator('[data-stat="tris"]')
  await expect(qualityStat).toHaveText('HIGH')
  const highTrisText = await trisStat.textContent()
  const highTris = Number((highTrisText ?? '0').replace(/,/g, ''))
  expect(highTris).toBeGreaterThan(20000)

  // Switch camera viewpoints
  await page.getByRole('button', { name: 'Takeoff View' }).click()
  await expect(page.getByRole('button', { name: 'Takeoff View' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'High Altitude' }).click()
  await expect(page.getByRole('button', { name: 'High Altitude' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'River & Bridge' }).click()
  await expect(page.getByRole('button', { name: 'River & Bridge' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Front Trenches' }).click()
  await expect(page.getByRole('button', { name: 'Front Trenches' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Supply Depot' }).click()
  await expect(page.getByRole('button', { name: 'Supply Depot' })).toHaveAttribute('aria-pressed', 'true')

  // Cycle sector preset (8 km expanded -> 4 km baseline -> 20 km experiment -> 8 km)
  await expect(page.getByRole('button', { name: 'Sector: 8 km' })).toBeVisible()
  await page.getByRole('button', { name: 'Sector: 8 km' }).click()
  await expect(page.getByRole('button', { name: 'Sector: 4 km' })).toBeVisible()
  await page.getByRole('button', { name: 'Sector: 4 km' }).click()
  await expect(page.getByRole('button', { name: 'Sector: 20 km (Exp)' })).toBeVisible()
  await page.getByRole('button', { name: 'Sector: 20 km (Exp)' }).click()
  await expect(page.getByRole('button', { name: 'Sector: 8 km' })).toBeVisible()

  // Switch quality preset to Low and confirm triangle count drops measurably
  await page.getByRole('button', { name: 'Low', exact: true }).click()
  await expect(qualityStat).toHaveText('LOW')
  const lowTrisText = await trisStat.textContent()
  const lowTris = Number((lowTrisText ?? '0').replace(/,/g, ''))
  expect(lowTris).toBeGreaterThan(2000)
  expect(lowTris).toBeLessThan(highTris)

  // Cycle sky time-of-day, wind, zone guides, wireframe, and reset camera
  await page.getByRole('button', { name: 'Sky: Morning' }).click()
  await expect(page.getByRole('button', { name: 'Sky: Midday' })).toBeVisible()
  await page.getByRole('button', { name: 'Sky: Midday' }).click()
  await expect(page.getByRole('button', { name: 'Sky: Dusk' })).toBeVisible()

  await page.getByRole('button', { name: 'Zone Guides' }).click()
  await expect(page.getByRole('button', { name: 'Zone Guides' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Wireframe' }).click()
  await expect(page.getByRole('button', { name: 'Wireframe' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Wireframe' }).click()
  await expect(page.getByRole('button', { name: 'Wireframe' })).toHaveAttribute('aria-pressed', 'false')

  await page.getByRole('button', { name: 'Reset Camera' }).click()
  await expect(page.getByRole('button', { name: 'Airfield', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // Return home cleanly
  await page.getByRole('link', { name: 'Return Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Diagnostics' })).toBeVisible()
  expect(errors).toEqual([])
})

test('world route renders a graceful fallback when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.setViewportSize({ width: 640, height: 360 })
  await page.goto('/world/')
  await expect(page.getByRole('alert')).toContainText('Countryside Preview Unavailable')
  await expect(page.getByRole('link', { name: 'Return Home' })).toBeVisible()
})
