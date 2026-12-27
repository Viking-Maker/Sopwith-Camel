import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

test('home navigates to hangar, renders Sopwith Camel, toggles controls, and returns home', async ({ page }) => {
  test.setTimeout(60000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('requestfailed', req => errors.push(req.url()))
  page.on('response', res => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`)
  })

  await page.setViewportSize({ width: 854, height: 480 })
  await page.goto('/')
  await page.getByRole('link', { name: 'Open hangar' }).click()
  await expect(page).toHaveURL(/\/hangar\/$/)

  await expect(page.getByRole('heading', { name: /Sopwith Camel/i })).toBeVisible()
  await expect(page.locator('canvas.hangar-canvas')).toBeVisible()

  // Live triangle & draw-call stats render with valid numbers
  const highMetrics = await page.evaluate(() => window.__HANGAR__?.getMetrics())
  expect(highMetrics).toBeDefined()
  expect(highMetrics!.aircraft.triangles).toBeGreaterThan(2000)
  expect(highMetrics!.aircraft.estimatedDrawCalls).toBeGreaterThan(5)
  expect(highMetrics!.aircraft.detailLevel).toBe('high')

  // Switch camera views
  await page.getByRole('button', { name: 'Side', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Side', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Cockpit', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cockpit', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // Start propeller, toggle control surfaces & wireframe
  await page.getByRole('button', { name: 'Start Propeller' }).click()
  await expect(page.getByRole('button', { name: 'Stop Propeller' })).toBeVisible()

  await page.getByRole('button', { name: 'Control Surfaces' }).click()
  await expect(page.getByRole('button', { name: 'Control Surfaces' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Wireframe' }).click()
  await expect(page.getByRole('button', { name: 'Wireframe' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Wireframe' }).click()

  // Switch LOD to Low and confirm triangle count drops significantly
  await page.getByRole('button', { name: 'LOD: Low' }).click()
  await expect(page.locator('[data-stat="lod"]')).toHaveText('LOW')
  const lowMetrics = await page.evaluate(() => window.__HANGAR__?.getMetrics())
  expect(lowMetrics!.aircraft.triangles).toBeLessThan(highMetrics!.aircraft.triangles)

  // Switch back to High and reset camera
  await page.getByRole('button', { name: 'LOD: High' }).click()
  await page.getByRole('button', { name: 'Reset Camera' }).click()
  await expect(page.getByRole('button', { name: 'Front 3/4' })).toHaveAttribute('aria-pressed', 'true')

  // Return home preserves home and diagnostics route
  await page.getByRole('link', { name: 'Return Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Open diagnostics' })).toBeVisible()
  expect(errors).toEqual([])
})

test('hangar handles missing WebGL gracefully without crashing', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.goto('/hangar/')
  await expect(page.getByRole('alert')).toContainText('Hangar Preview Unavailable')
  await expect(page.getByRole('link', { name: 'Return Home' })).toBeVisible()
})
