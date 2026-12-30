import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

interface DepartureSnapshot {
  phase: string
  label: string
  departureDirection: string | null
  joined: boolean
  runwayBlocked: boolean
  runwayReason: string | null
  stationError: number | null
  grounded: boolean
  held: boolean
}
interface ReturnSnapshot {
  status: string
  label: string
  controllerPhase: string
  runwayBlocked: boolean
  parked: boolean
  touchdown: null | { onRunway: boolean; runwayBlocked: boolean; grade: string; seconds: number }
}
interface TeamPlane {
  id: string
  position: number[]
  status: string
  order: { kind: string }
  damage: { destroyed: boolean; condition?: Record<string, number> }
  returningToBase: ReturnSnapshot | null
  departure: DepartureSnapshot | null
}
interface FlightState {
  tick: number
  mode: string
  grounded: boolean
  speed: number
  clearance: number
  position: { x: number; y: number; z: number }
  objective?: string
  team?: { tick: number; planes: Record<string, TeamPlane> }
}
interface FlightApi {
  setFrozen(frozen: boolean): void
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean, render?: boolean): void
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number
    pitch?: number
    bank?: number
    speed?: number
    throttle?: number
  }): boolean
  crashEnemies(): boolean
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

test('campaign wingman starts grounded, holds for the player, departs, joins and hands off', async ({ page }) => {
  test.setTimeout(240000)
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/ds22-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  const initial = await apiState(page)
  const wing = initial.team!.planes.wingman!
  expect(wing.departure).toMatchObject({
    phase: 'taxi', label: 'Taxiing', grounded: true, departureDirection: 'south',
  })
  expect(wing.position[1]).toBeLessThan(3)
  expect(initial.grounded).toBe(true)
  await expect(page.locator('#wingStatus')).toContainText('Taxiing')
  await screenshot('01-taxiing')

  // Keep the player on the runway; the wingman taxis to hold-short and waits safely.
  const holding = await stepUntil(page, state => {
    const snapshot = state.team?.planes.wingman?.departure
    return !!snapshot && snapshot.phase === 'hold' && snapshot.runwayBlocked &&
      snapshot.runwayReason === 'runway:camel-1'
  }, 70 * 60, 30)
  expect(holding.elapsed).toBeLessThan(70 * 60)
  expect(holding.state.team!.planes.wingman!.departure!.grounded).toBe(true)
  expect(holding.state.team!.planes.wingman!.position[1]).toBeLessThan(3)
  expect(holding.state.team!.planes.wingman!.returningToBase).toBeNull()
  await expect(page.locator('#wingStatus')).toContainText('Holding')
  await screenshot('02-holding')

  // Clear the runway with real takeoff controls, then fly a straight diagonal lead.
  await page.keyboard.down('e')
  await step(page, 360)
  await page.keyboard.up('e')
  await page.keyboard.down('ArrowDown')
  expect((await step(page, 3)).grounded).toBe(false)
  await page.keyboard.up('ArrowDown')
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({
      position: { x: -1500, y: 115, z: 1500 }, yaw: -Math.PI / 4, speed: 28, throttle: 0.314,
    })
  })

  const takeoff = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'takeoff', 90 * 60, 30)
  expect(takeoff.state.team!.planes.wingman!.departure?.phase).toBe('takeoff')
  await expect(page.locator('#wingStatus')).toContainText('Takeoff')
  await screenshot('03-takeoff')

  const climb = await stepUntil(page, state => {
    const snapshot = state.team?.planes.wingman?.departure
    return !!snapshot && snapshot.phase === 'climb' && !snapshot.grounded
  }, 60 * 60, 30)
  expect(climb.state.team!.planes.wingman!.departure?.grounded).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Climbing')
  await screenshot('04-climb')

  const join = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'join', 90 * 60, 30)
  expect(join.state.team!.planes.wingman!.departure?.phase).toBe('join')
  expect(join.state.team!.planes.wingman!.departure?.stationError).not.toBeNull()
  await expect(page.locator('#wingStatus')).toContainText('Joining')
  await screenshot('05-join')

  const formation = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'formation', 90 * 60, 15)
  expect(formation.state.team!.planes.wingman!.departure).toMatchObject({
    phase: 'formation', joined: true, grounded: false,
  })
  await expect(page.locator('#wingStatus')).toContainText('Formation')
  await screenshot('06-formation')

  const handoff = await stepUntil(page, state => {
    const plane = state.team?.planes.wingman
    return !!plane && plane.departure === null && plane.returningToBase === null
  }, 15 * 60, 15)
  expect(handoff.state.team!.planes.wingman!.departure).toBeNull()
  expect(handoff.state.team!.planes.wingman!.order).toEqual({ kind: 'engage-freely' })
  expect(handoff.state.team!.planes.wingman!.damage.destroyed).toBe(false)
  await screenshot('07-handoff')
  expect(errors).toEqual([])
})

test('early filing while the wingman is still on the ground saves once without inventing landing', async ({ page }) => {
  test.setTimeout(120000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/ds22-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  await step(page, 5 * 60)
  const taxiing = await apiState(page)
  const wing = taxiing.team!.planes.wingman!
  expect(wing.departure).toMatchObject({ phase: 'taxi', grounded: true })
  expect(wing.position[1]).toBeLessThan(3)
  await expect(page.locator('#wingStatus')).toContainText('Taxiing')
  await screenshot('08-early-ground')

  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: -63, y: 2.65, z: 136 }, yaw: 0, pitch: -0.08, speed: 25, throttle: 0 })
  })
  await page.keyboard.down('Shift')
  await step(page, 95)
  await step(page, 160)
  await page.keyboard.up('Shift')
  const landed = await apiState(page)
  expect(landed).toMatchObject({ grounded: true, speed: 0 })
  const onGround = landed.team!.planes.wingman!
  expect(onGround.departure?.grounded).toBe(true)
  expect(onGround.returningToBase).toBeNull()
  await screenshot('09-early-landed')

  await page.keyboard.press('p')
  await page.getByRole('button', { name: /^(File mission report|Withdraw and file report)$/ }).tap()
  await expect(button('Headquarters')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await expect(page.locator('.sortie-report [data-field="fate"]').nth(1)).toHaveText('Returned')
  await screenshot('10-early-report')
  await button('Headquarters').tap()
  await expect(page.locator('.campaign-paper time')).toHaveText('2 April 1918')
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await button('Mission log').tap()
  await expect(page.locator('.mission-log__entries > *')).toHaveCount(2)
  await screenshot('11-early-log')
  const slot = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sopwith-camel.campaigns', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const records = await new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return records[0] as {
      history: { missionId?: string; pilotId: string; fate: string; condition: string; landing?: unknown; landed?: unknown }[]
      aircraft: { id: string; status: string; sorties: number }[]
    }
  })
  expect(slot.history).toHaveLength(2)
  expect(new Set(slot.history.map(row => row.missionId)).size).toBe(1)
  const wingRow = slot.history.find(row => row.pilotId === 'P2')!
  expect(wingRow).toMatchObject({ fate: 'returned' })
  expect('landing' in wingRow).toBe(false)
  expect('landed' in wingRow).toBe(false)
  expect(errors).toEqual([])
})
