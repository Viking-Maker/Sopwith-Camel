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
    await expect(page.locator('#damagePlate')).toBeVisible({ visible: preset === 'Arcade' })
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

test('Brass Aviator HUD avoids overlaps on Android phone, iPad, and TV layouts', async ({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  await page.locator('#pair').tap()
  await page.locator('#preflightLaunch').tap()
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: { setFrozen(v: boolean): void; stepTicks(n: number, fire?: boolean): void } }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(14, true)
  })

  const checkClear = async (label: string, width: number, height: number) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => {
      const api = (window as unknown as { __FLIGHT__: { stepTicks(n: number, fire?: boolean): void } }).__FLIGHT__
      api.stepTicks(1, true)
    })
    const boxes = await page.evaluate(() => {
      const rect = (id: string) => {
        const el = document.getElementById(id)
        if (!el || el.hidden) return null
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height } : null
      }
      const bezel = document.querySelector('.top-bezel')?.getBoundingClientRect()
      const controls = document.querySelector('.top-controls')?.getBoundingClientRect()
      const footerLeft = document.querySelector('.footer-left')?.getBoundingClientRect()
      return {
        bezel: bezel ? { x: bezel.x, y: bezel.y, right: bezel.right, bottom: bezel.bottom } : null,
        controls: controls ? { x: controls.x, y: controls.y, right: controls.right, bottom: controls.bottom } : null,
        footerLeft: footerLeft ? { x: footerLeft.x, y: footerLeft.y, right: footerLeft.right, bottom: footerLeft.bottom } : null,
        throttle: rect('throttleControl'),
        asi: rect('airspeedDial'),
        alt: rect('altimeterDial'),
        damage: rect('damagePlate'),
        fire: rect('fire'),
        focus: rect('focusBtn'),
        orders: rect('orders'),
        brake: rect('brakeBtn'),
        gunCell: rect('gunCell'),
        pause: rect('pause'),
        tools: rect('toolsBtn'),
      }
    })
    // Upper sky is clear: winged compass bezel sits in the bottom footer without overlapping dials or gun badge
    expect(boxes.bezel && boxes.bezel.y > height * 0.6, `${label}: bezel in bottom footer`).toBe(true)
    expect(boxes.bezel && boxes.footerLeft && boxes.footerLeft.right <= boxes.bezel.x + 2, `${label}: footer-left vs bezel`).toBe(true)
    expect(boxes.bezel && boxes.gunCell && boxes.bezel.right <= boxes.gunCell.x + 2, `${label}: bezel vs gunCell`).toBe(true)
    // Pause and Tools stack vertically along the top-right edge
    expect(boxes.pause && boxes.tools && boxes.tools.y >= boxes.pause.bottom - 1, `${label}: tools stacked below pause`).toBe(true)
    expect(boxes.pause && boxes.tools && Math.abs(boxes.tools.x - boxes.pause.x) <= 2, `${label}: pause and tools aligned vertically`).toBe(true)
    expect(boxes.throttle && boxes.asi && boxes.throttle.bottom <= boxes.asi.y + 4, `${label}: throttle vs ASI dial`).toBe(true)
    expect(boxes.controls && boxes.fire && boxes.controls.bottom <= boxes.fire.y, `${label}: controls vs fire`).toBe(true)
    expect(boxes.brake, `${label}: brake hidden at combat altitude`).toBeNull()
    expect(boxes.asi && boxes.fire && boxes.asi.right < boxes.fire.x, `${label}: dials vs fire`).toBe(true)
    await page.screenshot({ path: `test-results/hud/brass-${label}.png` })
  }

  await checkClear('phone-landscape', 844, 390)
  await checkClear('ipad-landscape', 1024, 768)
  await checkClear('tv-1280x720', 1280, 720)

  // Tools popover opens cleanly to the left of the vertical stack, contains View toggle and Landing Aid
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.locator('#cameraBtn')).toBeHidden()
  await page.locator('#toolsBtn').tap()
  await expect(page.locator('#toolsMenu')).toBeVisible()
  await expect(page.locator('#cameraBtn')).toBeVisible()
  await expect(page.locator('#cameraState')).toHaveText('Chase')
  await page.screenshot({ path: 'test-results/hud/brass-phone-tools.png' })
  await page.locator('#aid').tap()
  await expect(page.locator('#aidState')).toHaveText('On')
  await page.keyboard.press('Escape')
  await expect(page.locator('#toolsMenu')).toBeHidden()
})

