import { test, expect, type Page } from '@playwright/test'

interface State {
  mode: string
  shotsFired: number
  throttle: number
  team?: { target: string | null }
}

async function sample(page: Page, ...buttons: number[]) {
  return page.evaluate(async held => {
    const host = window as unknown as { __FLIGHT__: { getState(): State } }
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    sessionStorage.testHeld = JSON.stringify(held)
    if (held.some(i => i === 4 || i === 5 || i === 7)) {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    }
    const start = performance.now()
    for (let i = 0; i < 4 || (held.includes(7) && performance.now() - start < 250); i++) await frame()
    sessionStorage.testHeld = '[]'
    await frame()
    const { mode, throttle, shotsFired, team } = host.__FLIGHT__.getState()
    return { mode, throttle, shotsFired, target: team?.target, paused: !!document.querySelector('dialog[open]') }
  }, buttons)
}

function installPad() {
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => {
      const held: number[] = JSON.parse(sessionStorage.testHeld || '[]')
      return [{
        id: 'Xbox test', index: 0, connected: true, mapping: 'standard', axes: [Number(sessionStorage.stickX || 0), Number(sessionStorage.stickY || 0), 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
          pressed: held.includes(i), value: Number(held.includes(i)),
        })),
      }]
    },
  })
}

for (const patrol of [false, true]) {
  test('standard pad keeps flying during throttle and fire in ' + (patrol ? '2v2' : 'free flight'), async ({ page }) => {
    test.setTimeout(60000)
    await page.addInitScript(installPad)
    await page.goto(patrol ? '/flight/?mode=dogfight&tracePause=1' : '/flight/')
    await page.waitForFunction(() => '__FLIGHT__' in window)
    if (patrol) {
      await page.locator('#pair').click()
      await page.locator('#preflightLaunch').click()
    } else {
      await page.keyboard.press('Enter')
    }
    const before = await sample(page)
    expect(before.mode).toBe('flying')
    if (patrol) expect(before.target).toBeTruthy()
    const lower = await sample(page, 4)
    expect(lower.throttle).toBeLessThan(before.throttle)
    const raise = await sample(page, 5)
    expect(raise.throttle).toBeGreaterThan(lower.throttle)
    const fire = await sample(page, 7)
    expect(fire.shotsFired).toBeGreaterThan(raise.shotsFired)
    const focused = await sample(page, 6, 7)
    expect(focused.shotsFired).toBeGreaterThan(fire.shotsFired)
    for (const state of [lower, raise, fire, focused]) {
      expect(state).toMatchObject({ mode: 'flying', paused: false })
    }
    expect(await sample(page, 9)).toMatchObject({ mode: 'paused', paused: true })
    if (patrol) {
      await expect(page.locator('#reason')).toContainText('Input · Gamepad 9 · buttons 9')
    } else {
      await expect(page.locator('#reason')).not.toContainText('Input ·')
      await page.locator('#resume').click()
      await sample(page)
      await page.evaluate(() => {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false })
        window.dispatchEvent(new Event('blur'))
      })
      await expect(page.locator('#reason')).toContainText('Window inactive')
      await expect(page.locator('dialog[open]')).toBeVisible()
    }
  })
}

test('visible iPad flight survives repeated sustained blur with held flight buttons', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(installPad)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
    Object.defineProperty(document, 'hasFocus', { value: () => sessionStorage.blurred !== 'yes' })
  })
  await page.goto('/flight/?mode=dogfight')
  await page.locator('#pair').click()
  await page.locator('#preflightLaunch').click()
  let before = await sample(page)
  expect(before.target).toBeTruthy()
  for (const button of [4, 5, 7]) {
    await page.evaluate(i => {
      sessionStorage.testHeld = JSON.stringify([i])
      sessionStorage.blurred = 'yes'
      window.dispatchEvent(new Event('blur'))
    }, button)
    await page.waitForTimeout(300)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForTimeout(250)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await page.evaluate(() => {
      sessionStorage.blurred = 'no'
      window.dispatchEvent(new Event('focus'))
    })
    await expect(page.locator('.controller-recovery')).toBeHidden()
    const after = await sample(page)
    expect(after.mode).toBe('flying')
    if (button === 4) expect(after.throttle).toBeLessThan(before.throttle)
    if (button === 5) expect(after.throttle).toBeGreaterThan(before.throttle)
    if (button === 7) expect(after.shotsFired).toBeGreaterThan(before.shotsFired)
    before = after
  }
  // An idle blur still pauses. The diagnostic survives even without tracePause.
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    sessionStorage.blurred = 'yes'
    window.dispatchEvent(new Event('blur'))
  })
  await expect(page.locator('#reason')).toContainText('Window inactive · Input · Window blur')
})

test('iPad keeps flying when the left stick centres during or after a button press', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(installPad)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPad' })
    Object.defineProperty(document, 'hasFocus', { value: () => sessionStorage.blurred !== 'yes' })
  })
  await page.goto('/flight/')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.keyboard.press('Enter')
  let before = await sample(page)
  for (const button of [4, 5, 7]) {
    await page.evaluate(async i => {
      sessionStorage.stickX = i === 5 ? '0' : '0.55'
      sessionStorage.stickY = i === 5 ? '0.55' : '0'
      sessionStorage.testHeld = JSON.stringify([i])
      const start = performance.now()
      for (let frames = 0; frames < 3 || performance.now() - start < 200; frames++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      }
    }, button)
    if (button !== 7) {
      // Keep steering past the button grace period to isolate the centre transition.
      await page.evaluate(() => { sessionStorage.testHeld = '[]' })
      await page.waitForTimeout(500)
    }
    await page.evaluate(() => {
      sessionStorage.stickX = '0.02'
      sessionStorage.stickY = '0'
      sessionStorage.blurred = 'yes'
      window.dispatchEvent(new Event('blur'))
    })
    await page.waitForTimeout(300)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await page.evaluate(() => {
      sessionStorage.blurred = 'no'
      window.dispatchEvent(new Event('focus'))
    })
    const after = await sample(page)
    expect(after.mode).toBe('flying')
    if (button === 4) expect(after.throttle).toBeLessThan(before.throttle)
    if (button === 5) expect(after.throttle).toBeGreaterThan(before.throttle)
    if (button === 7) expect(after.shotsFired).toBeGreaterThan(before.shotsFired)
    before = after
  }
  expect(await sample(page, 9)).toMatchObject({ mode: 'paused', paused: true })
})

test('iPad keeps held inputs on late focus and recovers when hasFocus lags', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(installPad)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPad' })
    Object.defineProperty(document, 'hasFocus', { value: () => sessionStorage.blurred !== 'yes' })
  })
  await page.goto('/flight/?tracePause=1')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.keyboard.press('Enter')
  const before = await sample(page)
  const trace = page.locator('#inputTrace')
  await expect(trace).toContainText('Input · live')
  await page.evaluate(() => {
    sessionStorage.stickX = '0.52'
    sessionStorage.testHeld = '[4]'
    window.dispatchEvent(new Event('blur'))
  })
  // The timer has already found the document focused when focus arrives.
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('focus'))
    sessionStorage.testHeld = '[7]'
    sessionStorage.stickX = '-0.52'
  })
  await expect(trace).toContainText('roll -')
  await expect(trace).toContainText(' · fire')
  await expect(page.locator('.controller-recovery')).toBeHidden()
  const after = await sample(page)
  expect(after.mode).toBe('flying')
  expect(after.shotsFired).toBeGreaterThan(before.shotsFired)
  // A real suspension still pauses. On return, focus arrives before
  // hasFocus is true. Held controls must wait for a neutral sample.
  await page.evaluate(() => {
    sessionStorage.stickX = '0'
    sessionStorage.blurred = 'yes'
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.locator('#resume').click()
  await expect(trace).toContainText('Input · suspended')
  await page.evaluate(() => {
    sessionStorage.testHeld = '[7]'
    sessionStorage.blurred = 'no'
  })
  await expect(trace).toContainText('Input · release guard')
  await page.evaluate(() => { sessionStorage.testHeld = '[]' })
  await expect(trace).toContainText('Input · live')
  const ready = await sample(page)
  expect(ready.shotsFired).toBe(after.shotsFired)
  expect((await sample(page, 7)).shotsFired).toBeGreaterThan(ready.shotsFired)
})

test('iPad can refocus during held input and recover after neutral input loss', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(installPad)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
    Object.defineProperty(document, 'hasFocus', {
      value: () => sessionStorage.blurred !== 'yes' || document.activeElement?.tagName === 'CANVAS',
    })
  })
  await page.goto('/flight/')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.keyboard.press('Enter')
  const before = await sample(page)
  await page.evaluate(() => {
    sessionStorage.testHeld = '[5]'
    sessionStorage.blurred = 'yes'
    window.dispatchEvent(new Event('blur'))
  })
  // Exercise manual recovery with a held control, independently of the
  // neutral timeout tested below. A held button must not bypass the guard.
  await page.locator('#recoverPad').click({ timeout: 10000 })
  await expect(page.locator('canvas').first()).toBeFocused()
  await expect(page.locator('#recoverPad')).toBeHidden()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('.controller-recovery')).toBeVisible()
  await sample(page)
  await expect(page.locator('.controller-recovery')).toBeHidden()
  const recovered = await sample(page, 7)
  expect(recovered.shotsFired).toBeGreaterThan(before.shotsFired)
  expect(recovered.mode).toBe('flying')
  // A second loss with a neutral but connected pad must not run indefinitely.
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!
    canvas.blur()
    sessionStorage.testHeld = '[5]'
    window.dispatchEvent(new Event('blur'))
  })
  await page.waitForTimeout(350)
  await page.evaluate(() => { sessionStorage.testHeld = '[]' })
  await expect(page.locator('#reason')).toContainText('No input while unfocused', { timeout: 10000 })
  await page.locator('#resume').click()
  await expect(page.locator('canvas').first()).toBeFocused()
  await sample(page)
  expect(await sample(page, 9)).toMatchObject({ mode: 'paused', paused: true })
})
