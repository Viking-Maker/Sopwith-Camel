import { expect, test } from '@playwright/test'

for (const viewport of [{ width: 1280, height: 720 }, { width: 640, height: 360 }]) {
  test(`boots without a controller at ${viewport.width}px`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('requestfailed', request => errors.push(request.url()))
    page.on('response', response => {
      if (response.status() >= 400) errors.push(response.url())
    })
    await page.setViewportSize(viewport)
    await page.goto('/')
    expect(await page.evaluate(() => navigator.getGamepads().some(Boolean))).toBe(false)
    await expect(page.getByRole('heading', { name: 'Sopwith Camel' })).toBeVisible()
    const status = page.getByRole('status')
    await expect(status).toHaveText(/^Ready · Build v\d+\.\d+\.\d+ · ([a-f0-9]{8}|local) · Three.js r\d+$/)
    await expect(status).toBeInViewport({ ratio: 1 })
    expect(errors).toEqual([])
  })
}
