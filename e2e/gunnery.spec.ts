import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface FlightDebugState {
  mode: string
  heat: number
  overheated: boolean
  canFire: boolean
  firing: boolean
  shotsFired: number
  hitsLanded: number
  activeProjectiles: number
  practiceEnabled: boolean
  targetsDestroyed: number
  targetsTotal: number
  practiceComplete: boolean
  rollRate: number
  pitchRate: number
  targets: Array<{ id: string; health: number; destroyed: boolean }>
  gunEffects: { activeTracers: number; activeParticles: number; activeFlashes: number; drawCalls: number }
  render: { calls: number; triangles: number }
  gunsight: { x: number; y: number; visible: boolean }
}

declare global {
  interface Window {
    __FLIGHT__?: {
      getState(): FlightDebugState
      aimAtTarget(targetId: string, distanceMeters?: number): boolean
      stepTicks(ticks: number, trigger?: boolean): unknown
    }
  }
}

test('ordinary Free Flight has no practice targets, fires with F, overheats & recovers, and resets cleanly', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air')
  await expect(page.locator('#launch')).toBeVisible()
  await expect(page.locator('#practiceHud')).toBeHidden()

  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  // Verify ordinary Free Flight starts with zero targets & visible projected gunsight
  const initial = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(initial.practiceEnabled).toBe(false)
  expect(initial.targetsTotal).toBe(0)
  expect(initial.gunsight.visible).toBe(true)

  // Hold F to fire, verify shots + heat + constant GunEffects draw calls
  await page.keyboard.down('f')
  await expect
    .poll(async () => page.evaluate(() => window.__FLIGHT__!.getState().shotsFired), { timeout: 15000 })
    .toBeGreaterThanOrEqual(4)

  const firingState = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(firingState.heat).toBeGreaterThan(0)
  expect(firingState.gunEffects.drawCalls).toBe(4)
  const callsDuringEarlyFire = firingState.render.calls

  // Release F and confirm firing stops cleanly
  await page.keyboard.up('f')
  const shotsAfterRelease = await page.evaluate(() => window.__FLIGHT__!.getState().shotsFired)
  await page.waitForTimeout(250)
  const shotsLater = await page.evaluate(() => window.__FLIGHT__!.getState().shotsFired)
  expect(shotsLater).toBe(shotsAfterRelease)

  // Drive sustained burst to overheat and confirm HUD warning + lockout + cooling recovery
  await page.evaluate(() => window.__FLIGHT__!.stepTicks(315, true))
  const hotState = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(hotState.overheated).toBe(true)
  expect(hotState.canFire).toBe(false)
  expect(hotState.gunEffects.drawCalls).toBe(4)
  expect(hotState.render.calls).toBeLessThanOrEqual(callsDuringEarlyFire + 6)
  await expect(page.locator('#warnings')).toContainText('GUNS OVERHEATED')
  await expect(page.locator('#gunState')).toHaveText(/Overheat|Cooling/)

  // Cool down and verify recovery
  await page.evaluate(() => window.__FLIGHT__!.stepTicks(135, false))
  const recoveredState = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(recoveredState.overheated).toBe(false)
  expect(recoveredState.canFire).toBe(true)

  // Pause while holding F, resume and confirm trigger is not stuck; restart clears heat & projectiles
  await page.keyboard.down('f')
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.up('f')
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()

  const afterRestart = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(afterRestart.heat).toBe(0)
  expect(afterRestart.overheated).toBe(false)
  expect(afterRestart.shotsFired).toBe(0)
  expect(afterRestart.activeProjectiles).toBe(0)
  expect(errors).toEqual([])
})

test('simulated Xbox RT fires simultaneously with maneuvering and clears on disconnect', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.addInitScript(() => {
    const win = window as unknown as {
      __PAD__: { connected: boolean; rt: number; roll: number }
    }
    win.__PAD__ = { connected: true, rt: 0, roll: 0 }
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        if (!win.__PAD__.connected) return []
        const buttons = Array.from({ length: 16 }, (_, idx) => ({
          pressed: idx === 7 ? win.__PAD__.rt > 0.5 : false,
          touched: idx === 7 ? win.__PAD__.rt > 0 : false,
          value: idx === 7 ? win.__PAD__.rt : 0,
        }))
        return [{
          connected: true,
          index: 0,
          id: 'Xbox Wireless Controller',
          mapping: 'standard',
          axes: [win.__PAD__.roll, 0, 0, 0],
          buttons,
        }]
      },
    })
  })

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  // Pull Xbox RT + roll right simultaneously
  await page.evaluate(() => {
    const win = window as unknown as { __PAD__: { connected: boolean; rt: number; roll: number } }
    win.__PAD__.rt = 1
    win.__PAD__.roll = 0.6
  })

  await expect
    .poll(async () => page.evaluate(() => window.__FLIGHT__!.getState().shotsFired), { timeout: 15000 })
    .toBeGreaterThanOrEqual(4)
  const midFlight = await page.evaluate(() => window.__FLIGHT__!.getState())
  expect(Math.abs(midFlight.rollRate)).toBeGreaterThan(0.05)

  // Disconnect controller: pauses flight and prevents stuck firing
  await page.evaluate(() => {
    const win = window as unknown as { __PAD__: { connected: boolean; rt: number; roll: number } }
    win.__PAD__.connected = false
  })
  await expect(page.getByRole('dialog')).toContainText('disconnected', { timeout: 15000 })
  expect(errors).toEqual([])
})

test('Target Practice launches from Main Menu, destroys targets, completes range, and restarts', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Free Flight' }).click()
  await page.getByRole('link', { name: 'Target Practice' }).click()
  await expect(page).toHaveURL(/\/flight\/\?start=air&practice=1$/)

  await expect(page.locator('#practiceHud')).toBeVisible()
  await expect(page.locator('#targetsCount')).toHaveText('0 / 5')

  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  // Destroy Target 1 straight ahead from airborne start with keyboard F
  await page.evaluate(() => window.__FLIGHT__!.stepTicks(90, true))
  await expect(page.locator('#targetsCount')).toHaveText('1 / 5')

  // Destroy remaining 4 balloons to verify completion feedback
  await page.evaluate(() => {
    const api = window.__FLIGHT__!
    for (const id of ['practice-2', 'practice-3', 'practice-4', 'practice-5']) {
      api.aimAtTarget(id, 110)
      api.stepTicks(35, true)
    }
  })

  await expect(page.locator('#targetsCount')).toHaveText('5 / 5')
  await expect(page.locator('#reticle .pip')).toBeVisible()
  await expect(page.locator('#reticle .hit-ticks, #reticle[data-hit]')).toHaveCount(0)
  await expect(page.locator('#practiceComplete')).toBeVisible()
  await expect(page.locator('#practiceComplete')).toContainText('Target Practice Complete')

  // Restart Practice resets counter and hides completion banner
  await page.locator('#restartPractice').click()
  await expect(page.locator('#practiceComplete')).toBeHidden()
  await expect(page.locator('#targetsCount')).toHaveText('0 / 5')
  expect(errors).toEqual([])
})

test.describe('touch firing while steering', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } })

  test('landscape phone supports simultaneous multi-touch steering and hold-to-fire without layout overlap', async ({ page }) => {
    test.setTimeout(90000)
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))

    await page.goto('/flight/?start=air&practice=1')
    await page.locator('#launch').tap()
    await expect(page.locator('#fire')).toBeVisible({ timeout: 15000 })

    // Verify FIRE button sits cleanly clear of left throttle arc, top-right Pause, and bottom gun badge
    const fireBox = await page.locator('#fire').boundingBox()
    const throttleBox = await page.locator('#throttleControl').boundingBox()
    const pauseBox = await page.locator('#pause').boundingBox()
    const gunBadgeBox = await page.locator('#gunCell').boundingBox()
    expect(fireBox).not.toBeNull()
    expect(throttleBox).not.toBeNull()
    expect(pauseBox).not.toBeNull()
    expect(gunBadgeBox).not.toBeNull()
    expect(throttleBox!.x + throttleBox!.width).toBeLessThan(fireBox!.x)
    expect(pauseBox!.y + pauseBox!.height).toBeLessThanOrEqual(fireBox!.y)
    expect(fireBox!.y + fireBox!.height).toBeLessThanOrEqual(gunBadgeBox!.y + 4)

    // Multi-touch: finger 1 holds FIRE while finger 2 drags on left side of canvas to roll
    const client = await page.context().newCDPSession(page)
    const fireX = fireBox!.x + fireBox!.width / 2
    const fireY = fireBox!.y + fireBox!.height / 2

    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: fireX, y: fireY, id: 1 }],
    })
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: fireX, y: fireY, id: 1 },
        { x: 200, y: 190, id: 2 },
      ],
    })
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: fireX, y: fireY, id: 1 },
        { x: 270, y: 175, id: 2 },
      ],
    })

    await expect
      .poll(async () => page.evaluate(() => window.__FLIGHT__!.getState().shotsFired), { timeout: 15000 })
      .toBeGreaterThanOrEqual(4)
    const multiState = await page.evaluate(() => window.__FLIGHT__!.getState())
    expect(Math.abs(multiState.rollRate)).toBeGreaterThan(0.05)

    // Release both fingers and confirm firing stops
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const countAfterRelease = await page.evaluate(() => window.__FLIGHT__!.getState().shotsFired)
    await page.waitForTimeout(250)
    const countLater = await page.evaluate(() => window.__FLIGHT__!.getState().shotsFired)
    expect(countLater).toBe(countAfterRelease)
    expect(errors).toEqual([])
  })
})
