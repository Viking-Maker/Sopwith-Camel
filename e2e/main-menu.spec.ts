import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

test('main menu renders all required navigation, Free Flight submenu, Credits, and lazy-loads music', async ({ page }) => {
  test.setTimeout(60000)
  const audioRequests: string[] = []
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('request', req => {
    if (req.url().includes('.mp3')) audioRequests.push(req.url())
  })

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Sopwith Camel' })).toBeVisible()
  await expect(page.getByText('Knights of the Western Front')).toBeVisible()

  // Primary navigation
  await expect(page.getByRole('link', { name: /Quick Dogfight/i })).toHaveAttribute('href', '/flight/?mode=dogfight')
  await expect(page.getByRole('button', { name: /Free Flight/i })).toBeVisible()
  await expect(page.getByRole('link', { name: /Aircraft Hangar/i })).toHaveAttribute('href', '/hangar/')
  await expect(page.getByRole('link', { name: /Explore Battlefield/i })).toHaveAttribute('href', '/world/')
  await expect(page.getByRole('button', { name: /Settings/i })).toBeVisible()

  // Secondary utilities
  await expect(page.getByRole('link', { name: 'Diagnostics' })).toHaveAttribute('href', '/diagnostics/')
  await expect(page.getByRole('button', { name: 'Credits' })).toBeVisible()

  // No unimplemented dead buttons
  await expect(page.getByRole('button', { name: /Campaign/ })).toBeVisible()
  for (const label of ['Survival', 'Flight School']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0)
  }

  // Living 3D airfield canvas mounts without auto-fetching any MP3
  await expect(page.locator('canvas.menu-airfield-canvas')).toBeVisible()
  expect(audioRequests).toEqual([])

  // Free Flight submenu opens with C07 query parameters
  await page.getByRole('button', { name: /Free Flight/i }).click()
  await expect(page.getByRole('link', { name: /Start Airborne/i })).toHaveAttribute('href', '/flight/?start=air')
  await expect(page.getByRole('link', { name: /Start on Runway/i })).toHaveAttribute('href', '/flight/?start=ground')
  await expect(page.getByRole('link', { name: /Airfield Drill/i })).toHaveAttribute('href', '/flight/?mode=airfield')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('region', { name: 'Free Flight Launch Options' })).toBeHidden()

  // Credits panel opens and closes cleanly
  await page.getByRole('button', { name: 'Credits' }).click()
  await expect(page.getByRole('region', { name: 'Credits' })).toContainText("Officers' Mess")
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('region', { name: 'Credits' })).toBeHidden()

  // Explicit music activation lazily requests only Sopwith Camel menu theme
  await page.locator('#music-toggle-btn').click()
  await expect(page.locator('#music-toggle-label')).toHaveText(/Music On/)
  await expect.poll(() => audioRequests.length).toBeGreaterThanOrEqual(1)
  expect(audioRequests.every(url => decodeURIComponent(url).includes('Sopwith Camel'))).toBe(true)

  expect(errors).toEqual([])
})

test('settings persist across reloads and control music mute state', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')

  await page.getByRole('button', { name: /Settings/i }).click()
  const panel = page.getByRole('region', { name: 'Settings' })
  await expect(panel).toBeVisible()

  await panel.getByRole('button', { name: 'Low', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Low', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await panel.locator('[data-setting="reduced-motion"]').click()
  await expect(panel.locator('[data-setting="reduced-motion"]')).toHaveAttribute('aria-pressed', 'true')

  await panel.locator('[data-setting="stick-nav"]').click()
  await expect(panel.locator('[data-setting="stick-nav"]')).toHaveAttribute('aria-pressed', 'false')

  await panel.locator('[data-setting="music-enabled"]').click()
  await expect(panel.locator('[data-setting="music-enabled"]')).toHaveAttribute('aria-pressed', 'false')

  await page.reload()
  await page.getByRole('button', { name: /Settings/i }).click()
  const reloadedPanel = page.getByRole('region', { name: 'Settings' })
  await expect(reloadedPanel.getByRole('button', { name: 'Low', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(reloadedPanel.locator('[data-setting="reduced-motion"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(reloadedPanel.locator('[data-setting="stick-nav"]')).toHaveAttribute('aria-pressed', 'false')
  await expect(reloadedPanel.locator('[data-setting="music-enabled"]')).toHaveAttribute('aria-pressed', 'false')
})

test('Xbox controller D-pad moves focus, A opens Free Flight submenu, B returns', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        const key = Number(document.body.dataset.padBtn ?? -1)
        const ly = Number(document.body.dataset.padLy ?? 0)
        // Emit a tap for one poll. A slow frame must not turn it into a held direction.
        if (key !== -1) document.body.dataset.padBtn = '-1'
        return [{
          mapping: 'standard',
          connected: true,
          index: 0,
          id: 'Xbox Wireless Controller',
          axes: [0, ly, 0, 0],
          buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: i === key,
            value: Number(i === key),
          })),
        }]
      },
    })
  })

  const setPad = async (btn: number, ly = 0) => {
    await page.evaluate(([b, y]) => {
      document.body.dataset.padBtn = String(b)
      document.body.dataset.padLy = String(y)
    }, [btn, ly])
    if (btn === -1) {
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    }
  }

  await page.goto('/')
  // Wait for neutral arming
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  await expect(page.getByRole('link', { name: /Quick Dogfight/i })).toBeFocused()

  // D-pad down moves focus to Free Flight
  await setPad(13)
  await expect(page.getByRole('button', { name: /Free Flight/i })).toBeFocused()
  await setPad(-1)

  // D-pad down moves focus to Aircraft Hangar
  await setPad(13)
  await expect(page.getByRole('link', { name: /Aircraft Hangar/i })).toBeFocused()
  await setPad(-1)

  // D-pad up returns focus to Free Flight
  await setPad(12)
  await expect(page.getByRole('button', { name: /Free Flight/i })).toBeFocused()
  await setPad(-1)

  // A opens Free Flight submenu and focuses Start Airborne
  await setPad(0)
  await expect(page.getByRole('link', { name: /Start Airborne/i })).toBeFocused()
  await setPad(-1)

  // B closes submenu and restores focus to Free Flight
  await setPad(1)
  await expect(page.getByRole('region', { name: 'Free Flight Launch Options' })).toBeHidden()
  await expect(page.getByRole('button', { name: /Free Flight/i })).toBeFocused()
  await setPad(-1)

  // Exercise the shared HUD buttons with a standard Xbox mapping.
  await page.getByRole('button', { name: /Settings/i }).click()
  await page.getByRole('button', { name: 'Standard' }).focus()
  await setPad(13)
  const immersive = page.getByRole('button', { name: 'Immersive' })
  await expect(immersive).toBeFocused()
  await setPad(-1)
  await setPad(0)
  await expect(immersive).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /Flight instruments/ })).toContainText('Off')
})

test('main menu falls back cleanly to illustrated painting when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Sopwith Camel' })).toBeVisible()
  await expect(page.locator('#scene-badge')).toHaveText('Illustrated Backdrop')
  await expect(page.locator('.fallback-painting')).toBeVisible()
  await expect(page.getByRole('button', { name: /Free Flight/i })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844)
})

test('hangar exposes Officers Mess music toggle without auto-fetching MP3 on load', async ({ page }) => {
  const audioRequests: string[] = []
  page.on('request', req => {
    if (req.url().includes('.mp3')) audioRequests.push(req.url())
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/hangar/')

  const musicBtn = page.locator('[data-control="hangar-music"]')
  await expect(musicBtn).toBeVisible()
  await expect(musicBtn).toHaveText('Play Music')
  expect(audioRequests).toEqual([])

  await musicBtn.click()
  await expect(musicBtn).toHaveText('Music On')
  await expect.poll(() => audioRequests.length).toBeGreaterThanOrEqual(1)
  expect(decodeURIComponent(audioRequests[0]!)).toContain("Officers' Mess")
})
