import { test, expect } from '@playwright/test'
import type { AircraftView, TeamReport } from '../src/simulation/combat-session'

interface Api {
  setFrozen(value: boolean): void
  setLook(x: number, y: number): void
  stepTicks(ticks: number, trigger?: boolean): void
  getState(): {
    cameraMode: string
    render: { calls: number, triangles: number, geometries: number, textures: number }
    team: { tick: number, target: string, spectating: boolean, report: TeamReport | null,
      planes: { wingman: AircraftView, player: AircraftView } }
  }
}

test.use({ hasTouch: true, viewport: { width: 1024, height: 768 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] } })

test('patrol signals, loss, spectator, ledger and clean replay', async ({ page }) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const shot = (name: string) => page.screenshot({ path: 'docs/screenshots/a14/' + name + '.jpg', quality: 87 })
  const step = (ticks: number) => page.evaluate(n => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.stepTicks(n), ticks)
  const state = () => page.evaluate(() => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.getState())
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.setFrozen(true))
  await page.locator('#pair').tap()
  await shot('briefing')
  await page.locator('#preflightLaunch').tap()
  await step(2)
  const initial = await state()
  expect(Object.keys(initial.team.planes)).toHaveLength(4)
  await page.keyboard.press('x')
  await step(1)
  const selected = (await state()).team.target
  expect(selected).not.toBe(initial.team.target)
  await page.locator('#orders').tap()
  await shot('orders')
  await page.getByText('Attack my target', { exact: true }).tap()
  await step(1)
  expect((await state()).team.planes.wingman.order).toEqual({ kind: 'attack-my-target', targetId: selected })
  await page.locator('#cycle').tap()
  await step(2)
  expect((await state()).team.target).toBe(initial.team.target)
  await page.locator('#orders').tap()
  await page.getByText('Echelon right', { exact: true }).tap()
  await step(15)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.setLook(-1, -0.1))
  await expect(page.locator('#wingCue')).toBeVisible()
  await expect(page.locator('#wingCue i')).toBeHidden()
  const clearance = await page.evaluate(() => {
    const arrow = document.getElementById('enemyOffscreen')!.getBoundingClientRect()
    return document.getElementById('touch')!.getBoundingClientRect().left - arrow.right
  })
  expect(clearance).toBeGreaterThan(0)
  await shot('wingman')
  await page.evaluate(() => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.setLook(0, 0))
  await step(75)
  expect((await state()).team.planes.wingman.order?.kind).toBe('form-up')
  await shot('patrol')
  await page.keyboard.press('v')
  await step(20)
  expect((await state()).cameraMode).toBe('cockpit')
  await shot('cockpit')
  await page.keyboard.press('v')
  await page.keyboard.press('Escape')
  await page.locator('#restart').tap()
  await page.keyboard.down('ArrowDown')
  await step(340)
  await page.keyboard.up('ArrowDown')
  await step(1700)
  await expect(page.locator('#signalTitle')).toHaveText('Your Camel is down')
  await page.getByText('Spectate No. 2', { exact: true }).tap()
  await step(100)
  expect((await state()).team.spectating).toBe(true)
  await shot('spectator')
  await step(4000)
  await expect(page.locator('#teamLedger section')).toHaveCount(4)
  const end = await state()
  expect(end.team.report?.outcome).toBe('defeat')
  await shot('report')
  await page.locator('#reportFlyAgain').tap()
  await step(2)
  const replay = await state()
  expect(replay.team).toEqual(initial.team)
  expect(replay.render.geometries).toBe(end.render.geometries)
  expect(replay.render.textures).toBe(end.render.textures)
  console.log('Opening, end and replay', initial.render, end.render, replay.render)
  await page.keyboard.press('Escape')
  await page.locator('#restart').tap()
  await step(2)
  expect((await state()).team).toEqual(initial.team)
  expect(errors).toEqual([])
})

test('standard pad X tap, X hold and Y are distinct during patrol', async ({ page }) => {
  test.setTimeout(150000)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{
      id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => {
        const pressed = sessionStorage.button === String(i)
        return { pressed, value: Number(pressed) }
      }),
    }] })
  })
  const frame = (button = -1) => page.evaluate(i => new Promise<void>(resolve => {
    sessionStorage.button = String(i)
    requestAnimationFrame(() => resolve())
  }), button)
  const state = () => page.evaluate(() => (window as unknown as { __FLIGHT__: Api }).__FLIGHT__.getState())
  await page.goto('/flight/?mode=dogfight')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  await page.locator('#pair').click()
  await page.locator('#preflightLaunch').click()
  await frame()
  const first = (await state()).team.target
  await frame(2)
  await frame()
  const second = (await state()).team.target
  expect(second).not.toBe(first)
  await frame(3)
  await frame()
  expect((await state()).cameraMode).toBe('cockpit')
  await frame(2)
  await expect(page.locator('#signals')).toBeVisible({ timeout: 15000 })
  await frame()
  await frame(0)
  await frame()
  await expect(page.locator('#signals')).toBeHidden()
  const after = await state()
  expect(after.team.target).toBe(second)
  expect(after.team.planes.wingman.order?.kind).toBe('cover-me')
  expect(after.cameraMode).toBe('cockpit')
})

if (process.env.A14_BENCH) test('profile patrol on a repeatable crossing pass', async ({ page }) => {
  test.setTimeout(240000)
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  const result = await page.evaluate(async () => {
    const api = (window as unknown as { __FLIGHT__: Api }).__FLIGHT__
    api.setFrozen(true)
    document.getElementById('pair')!.click()
    document.getElementById('preflightLaunch')!.click()
    const canvas = document.querySelector('canvas')!
    const runs = []
    for (let pass = 0; pass < 2; pass++) {
      if (pass) document.getElementById('restart')!.click()
      const intervals = []
      let previous = 0, calls = 0, triangles = 0
      for (let frame = 0; frame < 50; frame++) {
        const now = await new Promise<number>(resolve => requestAnimationFrame(resolve))
        if (frame >= 10) intervals.push(now - previous)
        previous = now
        api.stepTicks(8, frame % 12 < 4)
        const info = api.getState().render
        calls = Math.max(calls, info.calls)
        triangles = Math.max(triangles, info.triangles)
      }
      intervals.sort((a, b) => a - b)
      const { geometries, textures } = api.getState().render
      runs.push({ median: intervals[19], p95: intervals[37], max: intervals[39], calls, triangles, geometries, textures })
    }
    return { width: canvas.width, height: canvas.height, runs }
  })
  console.log(JSON.stringify(result))
})
