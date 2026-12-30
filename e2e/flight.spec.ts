import { readdirSync, readFileSync } from 'node:fs'
import * as ts from 'typescript'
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

test.describe('touch ground start', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } })

  test('throttle, brake, landing aid and ground restart', async ({ page }) => {
    test.setTimeout(90000)
    await page.goto('/flight/?start=ground')
    await page.locator('#launch').tap()
    const readFlight = () => page.evaluate(() => (window as unknown as {
      __FLIGHT__: { getState(): { phase: string, braking: boolean, assist: boolean, grounded: boolean } }
    }).__FLIGHT__.getState())
    await expect(page.locator('#warnings')).toHaveCount(0)
    await expect.poll(async () => (await readFlight()).phase, { timeout: 15000 }).toBe('Parked')
    await page.locator('#toolsBtn').tap()
    await page.locator('#aid').tap()
    await page.locator('#toolsBtn').tap()
    await expect.poll(async () => (await readFlight()).assist).toBe(true)
    const client = await page.context().newCDPSession(page)
    async function hold(key: string) {
      const box = await page.locator('[data-key="' + key + '"]').boundingBox()
      if (!box) throw new Error('Missing touch control ' + key)
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      ] })
    }
    const release = () => client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const throttleSvg = page.locator('#throttleControl svg')
    const throttleBox = (await throttleSvg.boundingBox())!
    await page.touchscreen.tap(throttleBox.x + throttleBox.width / 2, throttleBox.y + 8)
    await expect.poll(async () => (await readFlight()).phase, { timeout: 20000 }).toBe('Taxiing')
    await hold('ShiftLeft')
    await expect.poll(async () => (await readFlight()).braking, { timeout: 15000 }).toBe(true)
    await release()
    await page.touchscreen.tap(throttleBox.x + throttleBox.width / 2, throttleBox.y + throttleBox.height - 4)
    await expect(page.locator('#power')).toHaveText('0', { timeout: 15000 })
    await page.locator('#pause').tap()
    await page.locator('#restart').tap()
    // A restart resets motion while preserving the player's chosen landing aid.
    await expect.poll(async () => {
      const state = await readFlight()
      return `${state.phase}:${state.assist}`
    }, { timeout: 15000 }).toBe('Parked:true')
    await expect(page.locator('#landingAid')).toBeChecked()
    await expect(page.locator('#speed')).toHaveText('0')
  })
})

test('iPadOS 15 can parse class initialization in the production bundles', () => {
  const assets = readdirSync('dist/assets').filter(name => name.endsWith('.js'))
  expect(assets.length).toBeGreaterThan(0)
  for (const name of assets) {
    const source = readFileSync('dist/assets/' + name, 'utf8')
    if (!source.includes('static')) continue
    const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest)
    const hasStaticBlock = (node: ts.Node): boolean =>
      ts.isClassStaticBlockDeclaration(node) || !!ts.forEachChild(node, hasStaticBlock)
    expect(hasStaticBlock(tree), name + ' contains a class static block').toBe(false)
  }
})
