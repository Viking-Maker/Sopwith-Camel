import { expect, test } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

test('orders to Vert Galant, takeoff, withdrawal, landing and next assignment', async ({ page }) => {
  test.setTimeout(240000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/astra18-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  // Exercise the illustrated menu fallback and reserve software WebGL for flight.
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('New Campaign').tap()
  await button('Accept posting').tap()
  await button('Mission Orders').tap()
  await screenshot('orders')
  await page.keyboard.press('Enter')
  await expect(button('Launch')).toBeFocused()
  await screenshot('briefing')
  await page.setViewportSize({ width: 390, height: 844 })
  await screenshot('phone')
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(button('Launch')).toBeInViewport()
  await screenshot('landscape')
  await page.setViewportSize({ width: 1280, height: 720 })
  await button('Launch').tap()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  const url = new URL(page.url())
  url.searchParams.set('practice', '1')
  await page.goto(url.href)
  await page.waitForFunction(() => '__FLIGHT__' in window)
  const step = (ticks: number) => page.evaluate(count => {
    const api = (window as unknown as { __FLIGHT__: {
      setFrozen(frozen: boolean): void
      stepTicks(n: number): void
      getState(): { grounded: boolean, speed: number, objective?: string }
    } }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(count)
    return api.getState()
  }, ticks)
  const operational = { grounded: true, practiceEnabled: false, practiceRangeVisible: false, targets: [] }
  expect(await step(0)).toMatchObject(operational)
  await page.keyboard.press('Enter')
  await step(1)
  await expect(button('Brake')).toBeVisible()
  await screenshot('runway')
  for (const [width, height] of [[390, 844], [844, 390], [1024, 768]] as const) {
    await page.setViewportSize({ width, height })
    await step(1)
    await expect(page.locator('#gunCell')).toBeInViewport({ ratio: 1 })
    await expect(button('Brake')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#throttleControl')).toBeInViewport({ ratio: 1 })
    const pause = (await page.locator('#pause').boundingBox())!
    const throttle = (await page.locator('#throttleControl').boundingBox())!
    const dial = (await page.locator('#airspeedDial').boundingBox())!
    const touchCluster = (await page.locator('#touch').boundingBox())!
    expect(throttle.y).toBeGreaterThanOrEqual(pause.y + pause.height)
    expect(throttle.y + throttle.height).toBeLessThanOrEqual(dial.y + 4)
    expect(touchCluster.y).toBeGreaterThanOrEqual(pause.y + pause.height)
    const label = (await page.locator('#modeSubtitle').boundingBox())!
    const compass = (await page.locator('#compass').boundingBox())!
    expect(label.y + label.height).toBeLessThan(compass.y)
    expect(Math.abs(label.x + label.width / 2 - compass.x - compass.width / 2)).toBeLessThan(2)
    await expect(page.locator('#practiceHud')).toBeHidden()
    await screenshot('flight-' + width)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.keyboard.down('e')
  await step(360)
  await page.keyboard.up('e')
  await page.keyboard.down('ArrowDown')
  expect((await step(3)).grounded).toBe(false)
  await page.keyboard.up('ArrowDown')
  await page.keyboard.press('p')
  await button('Withdraw to Vert Galant').click()
  await page.keyboard.down('q')
  await page.keyboard.down('Shift')
  await step(340)
  await screenshot('return')
  expect(await step(1110)).toMatchObject({ grounded: true, speed: 0, objective: 'withdrawn' })
  expect(await step(0)).toMatchObject(operational)
  await expect(page.locator('#modeSubtitle')).toContainText('Withdrawn')
  await screenshot('landed')
  await page.keyboard.press('p')
  await button('File mission report').click()
  await expect(button('Headquarters')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await screenshot('report')
  await button('Headquarters').tap()
  await expect(page.locator('.campaign-paper time')).toHaveText('2 April 1918')
  await expect(page.getByText(/Allied control 49%/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await expect(page.getByText(/Allied control 49%/)).toBeVisible()
  await button('Mission log').tap()
  await expect(page.locator('.mission-log__entries > *')).toHaveCount(2)
  await screenshot('log')
  await button('Back').tap()
  await button('Mission Orders').tap()
  await button('Interception').tap()
  await button('Launch').tap()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  expect(await step(0)).toMatchObject(operational)
  expect(errors).toEqual([])
})

test('standalone Target Practice still draws and scores balloon hits', async ({ page }) => {
  await page.goto('/flight/?practice=1')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  const result = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: {
      setFrozen(frozen: boolean): void
      aimAtTarget(id: string, distance: number): boolean
      stepTicks(n: number, trigger: boolean): void
      getState(): { practiceRangeVisible: boolean, targetsDestroyed: number }
    } }).__FLIGHT__
    api.setFrozen(true)
    api.aimAtTarget('practice-1', 120)
    api.stepTicks(45, true)
    return api.getState()
  })
  expect(result.practiceRangeVisible).toBe(true)
  expect(result.targetsDestroyed).toBeGreaterThan(0)
  await expect(page.locator('#practiceHud')).toBeVisible()
})
