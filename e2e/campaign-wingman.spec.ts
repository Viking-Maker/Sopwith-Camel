import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

interface DepartureSnapshot {
  phase: string
  label: string
  grounded: boolean
  runwayBlocked: boolean
  held: boolean
}
interface ReturnSnapshot {
  status: string
  label: string
  controllerPhase: string
  goArounds: number
  runwayBlocked: boolean
  runwayReason: string | null
  onRunway: boolean
  offField: boolean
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

async function layoutCheck(page: Page, label: string) {
  await step(page, 0)
  await expect(page.locator('#wingStatus')).toContainText('No. 2')
  await expect(page.locator('#wingStatus')).toContainText(label)
  const boxes = await page.evaluate(() => {
    const box = (id: string) => {
      const el = document.getElementById(id)
      if (!el || el.hidden) return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }
    }
    return {
      wing: box('wingStatus'), compass: box('compass'), subtitle: box('modeSubtitle'),
      throttle: box('throttleControl'), pause: box('pause'), width: innerWidth, height: innerHeight,
    }
  })
  const wing = boxes.wing!
  const compass = boxes.compass!
  const subtitle = boxes.subtitle!
  expect(wing.width).toBeGreaterThan(0)
  expect(wing.x).toBeGreaterThanOrEqual(0)
  expect(wing.right).toBeLessThanOrEqual(boxes.width)
  const overlaps = (a: typeof wing, b: typeof wing) => {
    return a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y
  }
  expect(overlaps(wing, compass)).toBe(false)
  expect(overlaps(wing, subtitle)).toBe(false)
  if (boxes.throttle) expect(overlaps(wing, boxes.throttle)).toBe(false)
  expect(subtitle.bottom).toBeLessThanOrEqual(compass.y + 1)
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
    return !!snapshot && snapshot.phase === 'hold' && snapshot.runwayBlocked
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
  }, 120 * 60, 60)
  expect(joined.elapsed).toBeLessThan(120 * 60)
  expect(joined.state.team!.planes.wingman!.damage.destroyed).toBe(false)
}

test('campaign Return to Base holds, goes around, lands, taxis clear and files once', async ({ page }) => {
  test.setTimeout(240000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/ds20-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  await takeOffAndJoinWingman(page)

  // Keep the patrol objective valid by visiting the patrol point before landing later.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 300, z: -850 }, yaw: 0, speed: 28, throttle: 0.3 })
  })
  expect((await step(page, 1)).objective).toBe('completed')

  // Fly low over the runway so the player blocks the strip for Return to Base.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 12, z: 250 }, yaw: 0, speed: 25, throttle: 0.5 })
  })
  await step(page, 1)
  await page.locator('#orders').tap()
  await expect(page.locator('#signals')).toBeVisible()
  await button('Return to base').tap()
  await step(page, 15 * 60)
  const held = await apiState(page)
  expect(held.team!.planes.wingman!.returningToBase).toMatchObject({
    status: 'holding', label: 'Holding', runwayBlocked: true, runwayReason: 'runway:camel-1',
  })
  expect(held.team!.planes.wingman!.returningToBase!.touchdown).toBeNull()
  expect(held.team!.planes.wingman!.returningToBase!.parked).toBe(false)
  await expect(page.locator('#wingStatus')).toContainText('Holding')
  await screenshot('holding')

  // Clear the strip with a safe airborne player while the wingman approaches.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })
  const landing = await stepUntil(page, state => {
    const snap = state.team?.planes.wingman?.returningToBase
    return !!snap && snap.status !== 'holding' && snap.status !== 'parked'
  }, 2400, 30)
  expect(landing.elapsed).toBeLessThan(2400)
  expect(landing.state.team!.planes.wingman!.returningToBase!.status).toBe('landing')
  await expect(page.locator('#wingStatus')).toContainText('Landing')
  await screenshot('landing')

  // Relocate the player onto final so the wingman must go around.
  const final = await stepUntil(page, state => {
    const snap = state.team?.planes.wingman?.returningToBase
    const wing = state.team?.planes.wingman
    return !!snap && snap.controllerPhase === 'final' && !!wing && (wing.position[1] ?? Infinity) <= 30
  }, 6000, 15)
  expect(final.state.team!.planes.wingman!.returningToBase?.controllerPhase).toBe('final')
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 60, z: 500 }, yaw: 0, speed: 25, throttle: 0.65 })
  })
  const goingAround = await stepUntil(page, state => {
    return state.team?.planes.wingman?.returningToBase?.status === 'going-around'
  }, 120, 1)
  expect(goingAround.state.team!.planes.wingman!.returningToBase).toMatchObject({
    status: 'going-around', label: 'Going around', goArounds: 1, runwayBlocked: true,
  })
  await expect(page.locator('#wingStatus')).toContainText('Going around')
  await screenshot('going-around')
  for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 720]] as const) {
    await page.setViewportSize({ width, height })
    await layoutCheck(page, 'Going around')
  }
  await page.setViewportSize({ width: 1280, height: 720 })

  // Clear the final approach and let the wingman land, taxi off the strip and park.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 500, y: 300, z: 500 }, yaw: 0, speed: 40, throttle: 0.64 })
  })
  const taxiing = await stepUntil(page, state => {
    return state.team?.planes.wingman?.returningToBase?.status === 'taxiing'
  }, 14000, 60)
  expect(taxiing.elapsed).toBeLessThan(14000)
  expect(taxiing.state.team!.planes.wingman!.returningToBase).toMatchObject({
    status: 'taxiing', label: 'Taxiing', parked: false, onRunway: true,
  })
  await expect(page.locator('#wingStatus')).toContainText('Taxiing')
  await screenshot('taxiing')
  const parked = await stepUntil(page, state => {
    return !!state.team?.planes.wingman?.returningToBase?.parked
  }, 3000, 30)
  expect(parked.elapsed).toBeLessThan(3000)
  expect(parked.state.team!.planes.wingman!.returningToBase).toMatchObject({
    status: 'parked', label: 'Parked', parked: true, onRunway: false, offField: false,
  })
  expect(parked.state.team!.planes.wingman!.returningToBase!.touchdown).toMatchObject({
    onRunway: true, runwayBlocked: false,
  })
  await expect(page.locator('#wingStatus')).toContainText('Parked')
  await screenshot('parked')

  // Ordinary Return to Base never auto-relaunches; verify signals menu offers Take off and rejoin
  // and cancelling with Escape restores focus cleanly without changing orders.
  await step(page, 60)
  const stillParked = await apiState(page)
  expect(stillParked.team!.planes.wingman!.departure).toBeNull()
  expect(stillParked.team!.planes.wingman!.order).toEqual({ kind: 'return-to-base' })
  await page.locator('#orders').tap()
  await expect(page.locator('#signals')).toBeVisible()
  await expect(button('Take off and rejoin')).toBeEnabled()
  await expect(button('Return to base')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('#signals')).toBeHidden()
  expect((await apiState(page)).team!.planes.wingman!.departure).toBeNull()

  // The player can now land and stop in the service area while the wingman stays clear.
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
  expect(landed.position.x).toBeCloseTo(-63, 0)
  expect(landed.team!.planes.wingman!.returningToBase!.parked).toBe(true)
  await expect(page.locator('.workshop')).toBeVisible()
  await expect(button('Refuel')).toBeEnabled()
  await screenshot('player-landed')

  // Pause and file once; the report has one row per crew member.
  await page.keyboard.press('p')
  await page.getByRole('button', { name: /^(File mission report|Withdraw and file report)$/ }).tap()
  await expect(button('Headquarters')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await screenshot('report')
  await button('Headquarters').tap()
  await expect(page.locator('.campaign-paper time')).toHaveText('2 April 1918')
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await button('Mission log').tap()
  await expect(page.locator('.mission-log__entries > *')).toHaveCount(2)
  await screenshot('log')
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
      history: { missionId?: string; pilotId: string; fate: string; condition: string }[]
      aircraft: { id: string; status: string; sorties: number }[]
    }
  })
  expect(slot.history).toHaveLength(2)
  expect(new Set(slot.history.map(row => row.missionId)).size).toBe(1)
  expect(slot.history.every(row => row.fate === 'returned')).toBe(true)
  expect(slot.aircraft.filter(plane => plane.sorties === 1)).toHaveLength(2)
  expect(errors).toEqual([])
})

test('early filing with the wingman still airborne saves once and reloads the observed record', async ({ page }) => {
  test.setTimeout(180000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const screenshot = (name: string) => page.screenshot({ path: 'test-results/ds20-' + name + '.jpg' })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startPatrol(page)
  await takeOffAndJoinWingman(page)

  // Land the player on the apron while the wingman is still airborne.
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
  const wing = landed.team!.planes.wingman!
  expect(wing.departure).toBeNull()
  expect(wing.returningToBase).toBeNull()
  expect(wing.position[1]).toBeGreaterThan(10)
  expect(wing.damage.destroyed).toBe(false)
  await screenshot('early-airborne')
  await page.keyboard.press('p')
  await page.getByRole('button', { name: /^(File mission report|Withdraw and file report)$/ }).tap()
  await expect(button('Headquarters')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await expect(page.locator('.sortie-report [data-field="fate"]').nth(1)).toHaveText('Returned')
  await screenshot('early-report')
  await button('Headquarters').tap()
  await expect(page.locator('.campaign-paper time')).toHaveText('2 April 1918')
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await button('Mission log').tap()
  await expect(page.locator('.mission-log__entries > *')).toHaveCount(2)
  await screenshot('early-log')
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
      history: { missionId?: string; pilotId: string; fate: string; condition: string; landing?: unknown }[]
    }
  })
  expect(slot.history).toHaveLength(2)
  expect(new Set(slot.history.map(row => row.missionId)).size).toBe(1)
  const wingRow = slot.history.find(row => row.pilotId === 'P2')!
  expect(wingRow).toMatchObject({ fate: 'returned', condition: 'serviceable' })
  expect('landing' in wingRow).toBe(false)
  expect('landed' in wingRow).toBe(false)
  expect(errors).toEqual([])
})
