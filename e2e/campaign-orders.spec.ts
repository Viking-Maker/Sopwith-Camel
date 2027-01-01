import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

const SHOT_DIR = 'docs/screenshots/ds28'

interface DepartureSnapshot { phase: string; label: string; grounded: boolean; held: boolean }
interface ReturnSnapshot { status: string; label: string; parked: boolean }
interface ServiceSnapshot {
  present: boolean; parked: boolean; inServiceZone: boolean
  job: null | { kind: string; progress: number }
  label: string; lastEvent: null | { result: string; action: { kind: string } }
  rejoinBlocked: string | null; fuel: number | null; stores: number | null
}
interface TeamPlane {
  id: string; position: number[]; status: string; order: { kind: string } | null
  damage: { destroyed: boolean; condition?: Record<string, number> }
  stats: { shots: number; hits: number }
  grounded?: boolean
  returningToBase: ReturnSnapshot | null
  departure: DepartureSnapshot | null
}
interface FlightState {
  tick: number; grounded: boolean; speed: number; objective?: string
  wingmanService: ServiceSnapshot
  wingmanAuto: null | { active: boolean; blocked: string | null }
  team?: { tick: number; target: string | null; planes: Record<string, TeamPlane> }
}
interface FlightApi {
  setFrozen(frozen: boolean): void
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean, render?: boolean): void
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number; pitch?: number; bank?: number; speed?: number; throttle?: number
  }): boolean
  crashEnemies(): boolean
  applyTestDamage(target: 'player' | 'enemy' | 'wingman' | 'enemyWing', component: string, hits?: number): unknown
  getState(): FlightState
}

async function apiState(page: Page) {
  return page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
}
async function step(page: Page, ticks: number) {
  await page.evaluate(count => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(count)
  }, ticks)
  return apiState(page)
}
async function stepUntil(
  page: Page,
  predicate: (state: FlightState) => boolean,
  maxTicks: number,
  chunk = 30,
) {
  return page.evaluate(({ source, maxTicks, chunk }) => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    const check = new Function('state', `return (${source})(state)`) as (state: FlightState) => boolean
    for (let elapsed = 0; elapsed < maxTicks; elapsed += chunk) {
      api.stepTicks(Math.min(chunk, maxTicks - elapsed), false, false, false)
      const state = api.getState()
      if (check(state)) {
        api.stepTicks(0)
        return { state, elapsed: elapsed + chunk }
      }
    }
    api.stepTicks(0)
    return { state: api.getState(), elapsed: maxTicks }
  }, { source: predicate.toString(), maxTicks, chunk })
}
async function startPatrol(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('New Campaign').tap()
  await button('Accept posting').tap()
  await button('Mission Orders').tap()
  await page.keyboard.press('Enter')
  await button('Launch').tap()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
  await page.keyboard.press('Enter')
  await step(page, 1)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.crashEnemies())
  await step(page, 3)
}
async function takeOffAndJoinWingman(page: Page) {
  const held = await stepUntil(page, state => {
    const snapshot = state.team?.planes.wingman?.departure
    return !!snapshot && snapshot.phase === 'hold' && snapshot.grounded
  }, 70 * 60, 30)
  expect(held.elapsed).toBeLessThan(70 * 60)
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({
      position: { x: -1500, y: 115, z: 1500 }, yaw: -Math.PI / 4, speed: 28, throttle: 0.314,
    })
  })
  const joined = await stepUntil(page, state => {
    const wing = state.team?.planes.wingman
    return !!wing && wing.departure === null && wing.returningToBase === null && (wing.position[1] ?? 0) > 50
  }, 180 * 60, 60)
  expect(joined.elapsed).toBeLessThan(180 * 60)
  expect(joined.state.team!.planes.wingman!.damage.destroyed).toBe(false)
}
async function openOrders(page: Page) {
  await page.locator('#orders').tap()
  await expect(page.locator('#signals')).toBeVisible()
}

test('context-sensitive wingman orders, service-rejoin cycle and relaunch through the signals menu', async ({ page }) => {
  test.setTimeout(360000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const screenshot = (name: string) => page.screenshot({ path: `${SHOT_DIR}/ds28-${name}.jpg`, quality: 85 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  await takeOffAndJoinWingman(page)
  await step(page, 5)
  const baseline = await apiState(page)
  expect(baseline.team!.target).toBeNull()
  const wingShots = baseline.team!.planes.wingman!.stats.shots
  const playerShots = baseline.team!.planes.player!.stats.shots

  // Airborne menu: short, context-sensitive and with unavailable attack disabled.
  await openOrders(page)
  await expect(page.getByRole('button', { name: 'Hold position', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Circle airfield', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Defend airfield', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Break off attack', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Return to base', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Return, service and rejoin', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Attack my target', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Take off and rejoin', exact: true })).toHaveCount(0)
  await screenshot('01-airborne-menu')

  // Keyboard back cancels without changing the order; arrows and Enter select Break off attack.
  await page.keyboard.press('Escape')
  await expect(page.locator('#signals')).toBeHidden()
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'engage-freely' })
  await openOrders(page)
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('#signals button:focus')).toHaveText('Break off attack')
  await page.keyboard.press('Enter')
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'disengage' })
  await step(page, 30)
  await expect(page.locator('#wingStatus')).toContainText('Breaking off')
  await screenshot('02-break-off')

  // Hold position: safe non-firing orbit, repeated input stays stable.
  await openOrders(page)
  await button('Hold position').tap()
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'hold-position' })
  await step(page, 180)
  let state = await apiState(page)
  expect(state.team!.planes.wingman!.order).toEqual({ kind: 'hold-position' })
  expect(state.team!.planes.wingman!.stats.shots).toBe(wingShots)
  expect(state.team!.planes.wingman!.damage.destroyed).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Holding')
  await screenshot('03-hold-position')
  await openOrders(page)
  await button('Hold position').tap()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'hold-position' })

  // Circle airfield: orbit near Vert Galant without firing.
  await openOrders(page)
  await button('Circle airfield').tap()
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'circle-airfield' })
  await step(page, 120)
  state = await apiState(page)
  expect(state.team!.planes.wingman!.stats.shots).toBe(wingShots)
  expect(state.team!.planes.wingman!.damage.destroyed).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Circling airfield')
  await screenshot('04-circle-airfield')

  // Defend airfield: stay on station around the airfield.
  await openOrders(page)
  await button('Defend airfield').tap()
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'defend-airfield' })
  await step(page, 90)
  state = await apiState(page)
  expect(state.team!.planes.wingman!.stats.shots).toBe(wingShots)
  expect(state.team!.planes.wingman!.damage.destroyed).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Defending airfield')
  await screenshot('05-defend-airfield')

  // Return to formation cancels the orbit.
  await openOrders(page)
  await button('Form up').tap()
  await step(page, 90)
  expect((await apiState(page)).team!.planes.wingman!.order).toEqual({ kind: 'form-up' })

  // Damage No. 2, then use the complete Return, service and rejoin order.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.applyTestDamage('wingman', 'engine', 1)
    api.applyTestDamage('wingman', 'pilot', 2)
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })
  await step(page, 2)
  await openOrders(page)
  await button('Return, service and rejoin').tap()
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  state = await apiState(page)
  expect(state.team!.planes.wingman!.order).toEqual({ kind: 'return-to-base' })
  expect(state.wingmanAuto).toMatchObject({ active: true, blocked: null })
  await expect(page.locator('#wingStatus')).toContainText('Returning for service')
  await step(page, 150)
  await expect(page.locator('#wingStatus')).toContainText('Landing')
  await screenshot('06-returning-for-service')
  const servicing = await stepUntil(page, current =>
    !!current.wingmanService?.parked && current.wingmanService.job !== null, 340 * 60, 30)
  expect(servicing.elapsed).toBeLessThan(340 * 60)
  expect(servicing.state.wingmanService.inServiceZone).toBe(true)
  await screenshot('07-auto-service')
  const jobs = new Set<string>()
  let relaunch: FlightState | null = null
  for (let i = 0; i < 400; i++) {
    await step(page, 30)
    const current = await apiState(page)
    const service = current.wingmanService
    if (service.job) jobs.add(service.job.kind)
    if (service.lastEvent?.result === 'completed') jobs.add(service.lastEvent.action.kind)
    const wing = current.team?.planes.wingman
    if (wing?.order?.kind === 'form-up' && wing.departure !== null) {
      relaunch = current
      break
    }
  }
  expect([...jobs]).toEqual(expect.arrayContaining(['repair', 'treat']))
  expect(relaunch).not.toBeNull()
  expect(relaunch!.team!.planes.wingman!.departure).not.toBeNull()
  await expect(page.locator('#wingStatus')).toContainText('Taxiing')
  await screenshot('08-auto-relaunch')
  // Give No. 2 a long, clear northbound leader lane inside the sector for the join.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 300, z: 3000 }, yaw: 0, speed: 28, throttle: 0.314 })
  })
  await step(page, 1)
  const rejoined = await stepUntil(page, current => {
    const wing = current.team?.planes.wingman
    return !!wing && wing.order?.kind === 'form-up' && wing.departure === null &&
      wing.returningToBase === null && (wing.position[1] ?? 0) > 50
  }, 300 * 60, 60)
  expect(rejoined.elapsed).toBeLessThan(300 * 60)
  const formed = rejoined.state.team!.planes.wingman!
  expect(formed.damage.condition?.engine).toBe(1)
  expect(formed.damage.condition?.pilot).toBe(1)
  expect(rejoined.state.wingmanAuto).toBeNull()
  await expect(page.locator('#wingStatus')).toContainText(/No\. 2 · (forming|holding)/)
  await screenshot('09-rejoined')

  // Ordinary Return to Base stays parked; then Take off and rejoin is offered and relaunches.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })
  await step(page, 2)
  await openOrders(page)
  await button('Return to base').tap()
  await expect(page.locator('#signals')).toBeHidden()
  const parked = await stepUntil(page, current =>
    !!current.team?.planes.wingman?.returningToBase?.parked, 340 * 60, 60)
  expect(parked.elapsed).toBeLessThan(340 * 60)
  expect(parked.state.team!.planes.wingman!.order).toEqual({ kind: 'return-to-base' })
  expect(parked.state.team!.planes.wingman!.departure).toBeNull()
  expect(parked.state.wingmanService).toMatchObject({ parked: true, inServiceZone: true })
  await step(page, 30)
  await openOrders(page)
  await expect(page.getByRole('button', { name: 'Take off and rejoin', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Return to base', exact: true })).toHaveCount(0)
  await screenshot('10-parked-orders')
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 300, z: 3000 }, yaw: 0, speed: 28, throttle: 0.314 })
  })
  await button('Take off and rejoin').tap()
  await expect(page.locator('#signals')).toBeHidden()
  await step(page, 1)
  expect((await apiState(page)).team!.planes.wingman!.departure).not.toBeNull()
  const takenOff = await stepUntil(page, current => {
    const wing = current.team?.planes.wingman
    return !!wing && wing.order?.kind === 'form-up' && wing.departure === null &&
      wing.returningToBase === null && (wing.position[1] ?? 0) > 50
  }, 300 * 60, 60)
  expect(takenOff.elapsed).toBeLessThan(300 * 60)
  expect(takenOff.state.team!.planes.wingman!.damage.destroyed).toBe(false)
  expect(takenOff.state.team!.planes.wingman!.stats.shots).toBe(wingShots)
  expect(takenOff.state.team!.planes.player!.stats.shots).toBe(playerShots)
  expect(errors).toEqual([])
})

test('Xbox D-pad, confirm and back operate the context-sensitive signals menu', async ({ page }) => {
  test.setTimeout(120000)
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
  const state = () => page.evaluate(() => (window as unknown as {
    __FLIGHT__: { getState(): { team?: { planes: Record<string, { order: { kind: string } | null }> } } }
  }).__FLIGHT__.getState())
  await page.goto('/flight/?mode=dogfight')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  await page.locator('#pair').click()
  await page.locator('#preflightLaunch').click()
  await frame(-1)
  await frame(-1)
  await frame(2)
  await expect(page.locator('#signals')).toBeVisible({ timeout: 15000 })
  let focused = ''
  for (let i = 0; i < 8 && focused !== 'Hold position'; i++) {
    await frame(13)
    await frame(-1)
    await frame(-1)
    focused = await page.evaluate(() => document.activeElement?.textContent ?? '')
  }
  expect(focused).toBe('Hold position')
  await frame(0)
  await frame(-1)
  await frame(-1)
  await expect(page.locator('#signals')).toBeHidden()
  await expect.poll(async () => (await state()).team?.planes.wingman?.order?.kind).toBe('hold-position')

  // Reopen and back out without changing the current order.
  await frame(2)
  await expect(page.locator('#signals')).toBeVisible({ timeout: 15000 })
  await frame(-1)
  await frame(-1)
  await frame(1)
  await frame(-1)
  await frame(-1)
  await expect(page.locator('#signals')).toBeHidden()
  expect((await state()).team?.planes.wingman?.order?.kind).toBe('hold-position')
})
