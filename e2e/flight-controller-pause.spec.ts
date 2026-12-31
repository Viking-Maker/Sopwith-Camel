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

for (const patrol of [false, true]) {
  test('standard pad keeps flying during throttle and fire in ' + (patrol ? '2v2' : 'free flight'), async ({ page }) => {
    test.setTimeout(60000)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => {
          const held: number[] = JSON.parse(sessionStorage.testHeld || '[]')
          return [{
            id: 'Xbox test', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 17 }, (_, i) => ({
              pressed: held.includes(i), value: Number(held.includes(i)),
            })),
          }]
        },
      })
    })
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
