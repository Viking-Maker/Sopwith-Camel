import { expect, test, type Page } from '@playwright/test'

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('requestfailed', (request) => errors.push(request.url()))
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
  })
  return errors
}

test('renders all five fixtures with clear labels and zero console/network errors', async ({ page }) => {
  const errors = attachErrorCollector(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/diagnostics/?fixture=connected')

  // Simulated fixture label must be unmistakable on preview screen.
  await expect(page.getByText('SIMULATED FIXTURE', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Sopwith Camel' })).toBeVisible()

  // Connected state
  await expect(page.getByText('All Systems Ready')).toBeVisible()
  await expect(page.getByText('A 100% · HELD')).toBeVisible()
  await expect(page.getByText('RT 75% · HELD')).toBeVisible()
  await expect(page.getByText('60 FPS').first()).toBeVisible()

  // Switch via buttons / controller-equivalent navigation
  await page.getByRole('button', { name: /Disconnected/ }).click()
  await expect(page.getByText('No analog stick or button values are active.')).toBeVisible()
  await expect(page.getByText('844 × 390 CSS px')).toBeVisible()
  await expect(page.getByText('Audio needs activation')).toBeVisible()
  await expect(page.getByText('Waiting for data').first()).toBeVisible()

  await page.getByRole('button', { name: /No WebGL/ }).click()
  await expect(page.getByText('Unsupported — WebGL 2 is unavailable.')).toBeVisible()
  await expect(page.getByText('Unsupported — The benchmark requires WebGL 2.')).toBeVisible()
  await expect(page.getByText('A 100% · HELD')).toBeVisible()

  await page.getByRole('button', { name: /Unsupported/ }).click()
  await expect(page.getByText('Unsupported — Gamepad API unavailable.').first()).toBeVisible()
  await expect(page.getByText('Unsupported — Web Audio unavailable.')).toBeVisible()
  await expect(page.getByText('Unsupported — Fullscreen API unavailable.')).toBeVisible()

  await page.getByRole('button', { name: /Error/ }).click()
  await expect(page.getByRole('alert')).toContainText('Graphics context lost. Restart the benchmark.')
  await expect(page.getByText('Graphics context lost').first()).toBeVisible()
  await expect(page.getByText('Error — Benchmark interrupted.')).toBeVisible()

  expect(errors).toEqual([])
})

test('supports keyboard/controller-equivalent navigation and report dialog', async ({ page }) => {
  const errors = attachErrorCollector(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/diagnostics/?fixture=connected')

  // Initial focus lands on the active fixture button without pointer hover.
  await expect(page.locator('[data-fixture-id="connected"]')).toBeFocused()

  // Move right through fixture tabs and activate Error with Enter.
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-fixture-id="disconnected"]')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-fixture-id="error"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Graphics context lost. Restart the benchmark.')

  // Toggle safe frame overlay with F.
  await page.keyboard.press('f')
  await expect(page.locator('.safe-frame-overlay')).toBeVisible()
  await page.keyboard.press('f')
  await expect(page.locator('.safe-frame-overlay')).toBeHidden()

  // Open screenshot-friendly report with R, verify sanitized content, close with Escape.
  await page.keyboard.press('r')
  const dialog = page.getByRole('dialog', { name: 'Diagnostic Report' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.report-pre')).toContainText('SOPWITH CAMEL — DIAGNOSTICS REPORT')
  await expect(dialog.locator('.report-pre')).toContainText('Simulated fixture')
  await expect(dialog.locator('.report-pre')).toContainText('[WebGL 2] Graphics context lost. Restart the benchmark.')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-fixture-id="error"]')).toBeFocused()

  expect(errors).toEqual([])
})

for (const viewport of [
  { width: 1280, height: 720, label: 'tv-720p' },
  { width: 1920, height: 1080, label: 'tv-1080p' },
  { width: 844, height: 390, label: 'phone-landscape' },
  { width: 640, height: 360, label: 'compact-landscape' },
]) {
  test(`no horizontal overflow at ${viewport.label} (${viewport.width}x${viewport.height})`, async ({ page }) => {
    const errors = attachErrorCollector(page)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    for (const fixture of ['connected', 'disconnected', 'missingWebGL', 'unsupported', 'error']) {
      await page.goto(`/diagnostics/?fixture=${fixture}`)
      await expect(page.locator('.diagnostics-app')).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, `overflow for ${fixture} at ${viewport.label}`).toBeLessThanOrEqual(1)
    }
    expect(errors).toEqual([])
  })
}
