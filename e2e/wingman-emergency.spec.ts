import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

const SHOT_DIR = 'docs/screenshots/ds26'

interface EmergencySnapshot {
  reasons: string[]
  reason: string | null
  safe: boolean
  clearance: number
  airspeed: number
  separation: number | null
  blockedBy: string[]
}
interface DepartureSnapshot {
  phase: string
  label: string
  joined: boolean
  grounded: boolean
  held: boolean
  emergency: EmergencySnapshot
}
interface HandoffSnapshot {
  tick: number
  reason: string
}
interface DamageSnapshot {
  destroyed: boolean
  hitCount: number
  condition: Record<string, number>
}
interface TeamPlane {
  id: string
  position: number[]
  status: string
  targetId: string | null
  throttle: number
  stationError: number | null
  stats: { shots: number; hits: number; kills: number; hitsReceived: number }
  order: { kind: string }
  damage: DamageSnapshot
  departure: DepartureSnapshot | null
  departureHandoff: HandoffSnapshot | null
  returningToBase: unknown
}
interface FlightState {
  tick: number
  mode: string
  grounded: boolean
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
  poseTeamAircraft(
    role: 'wingman' | 'enemyLead' | 'enemyWing',
    options: {
      position?: { x: number; y: number; z: number }
      yaw?: number
      pitch?: number
      bank?: number
      speed?: number
    },
  ): boolean
  applyTestDamage(
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
    hits?: number,
  ): DamageSnapshot | null
  setLook(lookX: number, lookY: number, rear?: boolean): unknown
  getState(): FlightState
}

const flightApi = (page: Page) => ({
  state: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState()),
  step: (ticks: number) => page.evaluate(count => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(count)
  }, ticks),
  freeze: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true)),
})

async function step(page: Page, ticks: number) {
  await page.evaluate(count => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(count)
  }, ticks)
  return page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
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

test('live enemies trigger an emergency departure handoff, combat, regroup and keep damage', async ({ page }) => {
  test.setTimeout(300000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const screenshot = (name: string) => page.screenshot({ path: `${SHOT_DIR}/ds26-${name}.jpg` })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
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
  // Keep both real mission Dr.Is alive off-stage until No. 2 is about to finish joining.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseTeamAircraft('enemyLead', { position: { x: 5000, y: 500, z: 5000 }, yaw: Math.PI, speed: 40 })
    api.poseTeamAircraft('enemyWing', { position: { x: 5100, y: 500, z: 5100 }, yaw: Math.PI, speed: 40 })
  })
  await page.keyboard.press('Enter')
  await step(page, 1)
  const initial = await flightApi(page).state()
  expect(initial.team!.planes.enemyLead!.damage.destroyed).toBe(false)
  expect(initial.team!.planes.enemyWing!.damage.destroyed).toBe(false)

  // Real keyboard takeoff, then a straight diagonal cruise while No. 2 departs.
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

  const formation = await stepUntil(page, state =>
    state.team?.planes.wingman?.departure?.phase === 'formation', 240 * 60, 60)
  expect(formation.elapsed).toBeLessThan(240 * 60)
  expect(formation.state.team!.planes.wingman!.departure).toMatchObject({
    phase: 'formation', label: 'Formation', joined: true, grounded: false,
  })
  expect(formation.state.team!.planes.wingman!.departureHandoff).toBeNull()
  await expect(page.locator('#wingStatus')).toContainText('Formation')
  await screenshot('01-formation-before-threat')

  // Preserve a real pre-existing damage mark through the emergency handoff.
  const damaged = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    return api.applyTestDamage('wingman', 'leftWing', 1)
  })
  expect(damaged!.hitCount).toBe(1)
  expect(damaged!.condition.leftWing).toBeLessThan(1)

  const wp = formation.state.team!.planes.wingman!.position
  await page.evaluate(({ x, y, z }) => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseTeamAircraft('enemyLead', {
      position: { x: x + 240, y: y + 12, z: z - 100 }, yaw: 1.1, speed: 40,
    })
    api.stepTicks(0, false, false, true)
  }, { x: wp[0]!, y: wp[1]!, z: wp[2]! })

  const handoff = await stepUntil(page, state => {
    const wing = state.team?.planes.wingman
    return !!wing && wing.departure === null && wing.departureHandoff?.reason === 'visible-threat'
  }, 40, 1)
  expect(handoff.elapsed).toBeLessThanOrEqual(15)
  const handedOff = handoff.state.team!.planes.wingman!
  expect(handedOff.departure).toBeNull()
  expect(handedOff.departureHandoff!.reason).toBe('visible-threat')
  expect(handedOff.order).toEqual({ kind: 'engage-freely' })
  expect(handedOff.id).toBe('camel-2')
  expect(handedOff.damage.destroyed).toBe(false)
  expect(handedOff.damage.hitCount).toBe(1)
  expect(handedOff.damage.condition.leftWing).toBeLessThan(1)
  await expect(page.locator('#wingStatus')).toContainText(/No\. 2 · (engaging|searching)/)
  await screenshot('02-emergency-handoff')

  const fired = await stepUntil(page, state =>
    (state.team?.planes.wingman?.stats.shots ?? 0) > 0, 90 * 60, 30)
  expect(fired.state.team!.planes.wingman!.stats.shots).toBeGreaterThan(0)
  expect(fired.state.team!.planes.wingman!.departure).toBeNull()
  expect(fired.state.team!.planes.wingman!.departureHandoff!.reason).toBe('visible-threat')
  expect(fired.state.team!.planes.wingman!.damage.hitCount).toBeGreaterThanOrEqual(1)
  await expect(page.locator('#wingStatus')).toContainText(/No. 2 · (engaging|searching)/)

  // Frame the live wingman and Dr.I for visual review after the combat facts are verified.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseTeamAircraft('wingman', { position: { x: -10, y: 86, z: -58 }, yaw: 0, speed: 34 })
    api.poseTeamAircraft('enemyLead', { position: { x: 6, y: 88, z: -148 }, yaw: Math.PI, speed: 34 })
    api.poseFlight({ position: { x: 0, y: 88, z: 0 }, yaw: 0, speed: 34, throttle: 0.6 })
    api.stepTicks(1, false, false, true)
  })
  await screenshot('03-wingman-engaging')

  // Danger clears: all live enemies are lost and the default engage-freely order regroups No. 2.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseTeamAircraft('enemyLead', { position: { x: 0, y: -10, z: -1200 }, speed: 0 })
    api.poseTeamAircraft('enemyWing', { position: { x: 100, y: -10, z: -1200 }, speed: 0 })
    api.stepTicks(2, false, false, false)
  })
  const regroup = await stepUntil(page, state => {
    const wing = state.team?.planes.wingman
    return !!wing && wing.departure === null && wing.targetId === null &&
      (wing.status === 'forming' || wing.status === 'holding') &&
      wing.stationError !== null && wing.stationError < 25
  }, 90 * 60, 60)
  expect(regroup.elapsed).toBeLessThan(90 * 60)
  const regrouped = regroup.state.team!.planes.wingman!
  expect(regrouped.departure).toBeNull()
  expect(regrouped.departureHandoff!.reason).toBe('visible-threat')
  expect(regrouped.departureHandoff!.tick).toBe(handedOff.departureHandoff!.tick)
  expect(regrouped.order).toEqual({ kind: 'engage-freely' })
  expect(regrouped.targetId).toBeNull()
  expect(['forming', 'holding']).toContain(regrouped.status)
  expect(regrouped.damage.condition.leftWing).toBeLessThan(1)
  expect(regrouped.damage.hitCount).toBeGreaterThanOrEqual(1)
  // Look back toward the re-forming station for visual evidence.
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setLook(0, 0, true)
  })
  await screenshot('04-regrouped')
  expect(errors).toEqual([])
})

test('explicit Help me order waits for a safe airborne departure then hands off once', async ({ page }) => {
  test.setTimeout(240000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const screenshot = (name: string) => page.screenshot({ path: `${SHOT_DIR}/ds26-${name}.jpg` })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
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
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseTeamAircraft('enemyLead', { position: { x: 5000, y: 500, z: 5000 }, yaw: Math.PI, speed: 40 })
    api.poseTeamAircraft('enemyWing', { position: { x: 5100, y: 500, z: 5100 }, yaw: Math.PI, speed: 40 })
  })
  await page.keyboard.press('Enter')
  await step(page, 1)

  // Issue the explicit assistance order through the real signals menu while No. 2 is grounded.
  await page.locator('#orders').tap()
  await expect(page.locator('#signals')).toBeVisible()
  await button('Help me').tap()
  await step(page, 1)
  const ordered = await flightApi(page).state()
  expect(ordered.team!.planes.wingman!.order).toEqual({ kind: 'help-me', allyId: 'camel-1' })
  expect(ordered.team!.planes.wingman!.departure?.emergency.reasons).toEqual(['assistance-order'])
  expect(ordered.team!.planes.wingman!.departure?.emergency.safe).toBe(false)
  expect(ordered.team!.planes.wingman!.departureHandoff).toBeNull()

  // Repeat the order once excitedly; it must not reset or double-handoff departure.
  await page.locator('#orders').tap()
  await button('Help me').tap()
  await step(page, 1)
  const repeated = await flightApi(page).state()
  expect(repeated.team!.planes.wingman!.order).toEqual({ kind: 'help-me', allyId: 'camel-1' })
  expect(repeated.team!.planes.wingman!.departure?.emergency.reasons).toEqual(['assistance-order'])
  expect(repeated.team!.planes.wingman!.departure?.emergency.safe).toBe(false)
  expect(repeated.team!.planes.wingman!.departureHandoff).toBeNull()
  await screenshot('05-help-order-ground-hold')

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
  const handoff = await stepUntil(page, state => {
    const wing = state.team?.planes.wingman
    return !!wing && wing.departure === null && wing.departureHandoff?.reason === 'assistance-order'
  }, 240 * 60, 60)
  expect(handoff.elapsed).toBeLessThan(240 * 60)
  const handedOff = handoff.state.team!.planes.wingman!
  expect(handedOff.departure).toBeNull()
  expect(handedOff.departureHandoff!.reason).toBe('assistance-order')
  expect(handedOff.order).toEqual({ kind: 'help-me', allyId: 'camel-1' })
  expect(handedOff.id).toBe('camel-2')
  expect(handedOff.damage.destroyed).toBe(false)
  for (let i = 0; i < 30; i++) await step(page, 1)
  const after = await flightApi(page).state()
  expect(after.team!.planes.wingman!.departureHandoff!.tick).toBe(handedOff.departureHandoff!.tick)
  expect(after.team!.planes.wingman!.departureHandoff!.reason).toBe('assistance-order')
  await screenshot('06-help-order-handoff')
  expect(errors).toEqual([])
})
