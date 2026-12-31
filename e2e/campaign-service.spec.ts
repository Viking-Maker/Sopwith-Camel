import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

interface WingmanServiceSnapshot {
  present: boolean
  parked: boolean
  inServiceZone: boolean
  waitingForServiceSpot: boolean
  serviceSpotOccupied: boolean
  job: null | { kind: string; progress: number }
  label: string
  lastEvent: null | { result: string; reason?: string; action: { kind: string } }
  rejoinBlocked: string | null
  fuel: number | null
  stores: number | null
}
interface DepartureSnapshot {
  phase: string
  label: string
  grounded: boolean
}
interface ReturnSnapshot {
  status: string
  label: string
  parked: boolean
  onRunway: boolean
  taxiSpot: null | { x: number; z: number }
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
  grounded: boolean
  speed: number
  position: { x: number; y: number; z: number }
  objective?: string
  wingmanService: WingmanServiceSnapshot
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
  applyTestDamage(
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
    hits?: number,
  ): unknown
  serviceWingman(job: 'repair' | 'treat' | 'refuel' | 'rearm'): string | null
  cancelWingmanService(): boolean
  rejoinWingman(): string | null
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
async function action(page: Page, kind: 'repair' | 'treat' | 'refuel' | 'rearm' | 'rejoin' | 'cancel') {
  return page.evaluate(kind => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    if (kind === 'rejoin') return api.rejoinWingman()
    if (kind === 'cancel') return api.cancelWingmanService()
    return api.serviceWingman(kind)
  }, kind)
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

test('campaign wingman taxis to the service apron, services, relaunches and files once', async ({ page }) => {
  test.setTimeout(300000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/ds27-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  await takeOffAndJoinWingman(page)

  // Keep the player clear of the strip while No. 2 returns to the apron.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })
  await step(page, 1)
  await page.locator('#orders').tap()
  await expect(page.locator('#signals')).toBeVisible()
  await button('Return to base').tap()
  const parked = await stepUntil(page, state =>
    !!state.team?.planes.wingman?.returningToBase?.parked, 320 * 60, 60)
  expect(parked.elapsed).toBeLessThan(320 * 60)
  const apronWing = parked.state.team!.planes.wingman!
  expect(apronWing.returningToBase).toMatchObject({ status: 'parked', onRunway: false })
  expect(apronWing.position[0]).toBeLessThan(-45)
  expect(parked.state.wingmanService).toMatchObject({ parked: true, inServiceZone: true })
  await expect(page.locator('#wingStatus')).toContainText('Parked')
  await screenshot('01-apron-parked')

  // Damage the parked wingman and start an existing C12 repair job.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.applyTestDamage('wingman', 'engine', 1)
    api.applyTestDamage('wingman', 'pilot', 2)
  })
  expect(await action(page, 'repair')).toBeNull()
  await expect.poll(async () => (await apiState(page)).wingmanService.job?.kind).toBe('repair')
  await step(page, 120)
  const repairing = await apiState(page)
  expect(repairing.wingmanService.job?.progress).toBeGreaterThan(0.2)
  expect(repairing.wingmanService.job?.progress).toBeLessThan(1)
  await expect(page.locator('#wingStatus')).toContainText('Repairing')
  expect(await action(page, 'refuel')).toBe('busy')
  expect(await action(page, 'rejoin')).toBe('servicing')
  await screenshot('02-repairing')
  const repaired = await stepUntil(page, state =>
    state.wingmanService.job === null && state.team!.planes.wingman!.damage.condition?.engine === 1,
  400, 30)
  expect(repaired.state.team!.planes.wingman!.damage.condition!.engine).toBe(1)
  expect(repaired.state.wingmanService.lastEvent).toMatchObject({
    result: 'completed', action: { kind: 'repair' },
  })

  // Treat and refuel use the same shared service and HUD status.
  expect(await action(page, 'treat')).toBeNull()
  await step(page, 300)
  expect((await apiState(page)).wingmanService.job).toMatchObject({ kind: 'treat' })
  await expect(page.locator('#wingStatus')).toContainText('Treating')
  await screenshot('03-treating')
  await step(page, 300)
  expect((await apiState(page)).wingmanService.job).toBeNull()
  expect((await apiState(page)).wingmanService.lastEvent).toMatchObject({
    result: 'completed', action: { kind: 'treat' },
  })
  expect(await action(page, 'refuel')).toBeNull()
  await step(page, 180)
  expect((await apiState(page)).wingmanService.lastEvent).toMatchObject({
    result: 'completed', action: { kind: 'refuel' },
  })

  // Ordinary Return to Base stays parked until the requested relaunch.
  await step(page, 60)
  const stillParked = await apiState(page)
  expect(stillParked.team!.planes.wingman!.departure).toBeNull()
  expect(stillParked.team!.planes.wingman!.returningToBase?.parked).toBe(true)
  expect(stillParked.team!.planes.wingman!.order).toEqual({ kind: 'return-to-base' })
  expect(stillParked.wingmanService.rejoinBlocked).toBeNull()
  const startPose = stillParked.team!.planes.wingman!.position.slice()
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({
      position: { x: -1500, y: 115, z: 1500 }, yaw: -Math.PI / 4, speed: 28, throttle: 0.314,
    })
  })
  await step(page, 1)

  expect(await action(page, 'rejoin')).toBeNull()
  await step(page, 1)
  const relaunch = await apiState(page)
  expect(relaunch.team!.planes.wingman!.returningToBase).toBeNull()
  expect(relaunch.team!.planes.wingman!.departure).toMatchObject({ grounded: true })
  expect(Math.hypot(
    relaunch.team!.planes.wingman!.position[0]! - startPose[0]!,
    relaunch.team!.planes.wingman!.position[2]! - startPose[2]!,
  )).toBeLessThan(0.5)
  await step(page, 300)
  const taxiOut = await apiState(page)
  expect(taxiOut.team!.planes.wingman!.departure?.phase).toBe('taxi')
  expect(taxiOut.team!.planes.wingman!.position[0]).toBeLessThan(-45)
  await expect(page.locator('#wingStatus')).toContainText('Taxiing')
  await screenshot('04-apron-taxi-out')

  const takeoff = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'takeoff', 120 * 60, 60)
  expect(takeoff.state.team!.planes.wingman!.departure?.phase).toBe('takeoff')
  await expect(page.locator('#wingStatus')).toContainText('Takeoff')
  await screenshot('05-relaunch-takeoff')
  const climb = await stepUntil(page, state => {
    const departure = state.team?.planes.wingman?.departure
    return !!departure && departure.phase === 'climb' && !departure.grounded
  }, 60 * 60, 30)
  expect(climb.state.team!.planes.wingman!.departure?.grounded).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Climbing')
  await screenshot('06-relaunch-climb')
  const join = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'join', 120 * 60, 30)
  expect(join.state.team!.planes.wingman!.departure?.phase).toBe('join')
  await expect(page.locator('#wingStatus')).toContainText('Joining')
  await screenshot('07-relaunch-join')
  const formation = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'formation', 180 * 60, 15)
  expect(formation.state.team!.planes.wingman!.departure).toMatchObject({ joined: true, grounded: false })
  await expect(page.locator('#wingStatus')).toContainText('Formation')
  await screenshot('08-formation')
  const handoff = await stepUntil(page, state => {
    const plane = state.team?.planes.wingman
    return !!plane && plane.departure === null && plane.returningToBase === null
  }, 60 * 60, 15)
  expect(handoff.state.team!.planes.wingman!.departure).toBeNull()
  expect(handoff.state.team!.planes.wingman!.order).toEqual({ kind: 'form-up' })
  await screenshot('09-relaunch-formed')
  // The flight was re-posed as a slow lead for the relaunch join; file after landing the player.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })

  // Land the player, file one mission and verify the reloaded roster and log.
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
  await page.keyboard.press('p')
  await page.getByRole('button', { name: /^(File mission report|Withdraw and file report)$/ }).tap()
  await expect(button('Headquarters')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await screenshot('10-mission-report')
  await button('Headquarters').tap()
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await button('Mission log').tap()
  await expect(page.locator('.mission-log__entries > *')).toHaveCount(2)
  await screenshot('11-reloaded-log')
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
      history: { missionId?: string; pilotId: string; fate: string; condition: string; health: number }[]
      aircraft: { id: string; status: string; sorties: number; damage?: { condition: Record<string, number> } }[]
    }
  })
  expect(slot.history).toHaveLength(2)
  expect(new Set(slot.history.map(row => row.missionId)).size).toBe(1)
  expect(slot.history.find(row => row.pilotId === 'P2')).toMatchObject({
    fate: 'returned', condition: 'serviceable', health: 1,
  })
  expect(slot.aircraft.find(a => a.id === 'B7218')).toMatchObject({
    status: 'serviceable', sorties: 1,
    damage: { condition: { engine: 1, pilot: 1 } },
  })
  expect(errors).toEqual([])
})

