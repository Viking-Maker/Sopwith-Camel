import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface PostureState {
  tier: string
  targetTier: string
  effects: string
  blend: number
  transitioning: boolean
  marksVisible: boolean
  pose: {
    torso: number[]
    head: number[]
    leftArm: number[]
    rightArm: number[]
  }
}

interface DamageSnapshot {
  aircraftId: string
  condition: Record<string, number>
  destroyed: boolean
  outcome: string
  hitCount: number
}

interface FlightState {
  playerDamage: DamageSnapshot | null
  team: { planes: Record<string, { damage: DamageSnapshot }> } | null
  pilotPosture: { player: PostureState; wingman: PostureState | null }
  cameraMode: string
  pilotVisible: boolean
  planeVisible: boolean
  wingmanVisible: boolean | null
  physicalSight: { active: boolean; rearX: number; rearY: number; frontX: number; frontY: number }
  render: { calls: number; triangles: number; geometries: number; textures: number }
}

interface FlightApi {
  getState(): FlightState
  applyTestDamage(target: 'player' | 'enemy' | 'wingman' | 'enemyWing', component: string, hits?: number): DamageSnapshot | null
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    playerHeading?: number
    focus?: boolean
  }): boolean
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number
    pitch?: number
    bank?: number
    speed?: number
    throttle?: number
    lookX?: number
    lookY?: number
    rear?: boolean
  }): boolean
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): string
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean): unknown
  setFrozen(value: boolean): void
}

const SHOT_DIR = 'docs/screenshots/d05'
const CHASE_POSE = { enemyOffset: { x: 8, y: 2, z: -62 }, enemyYaw: 2.2, enemyBank: 0.16 }

const api = (page: import('@playwright/test').Page) => ({
  state: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState()),
  apply: (target: 'player' | 'enemy' | 'wingman' | 'enemyWing', component: string, hits = 1) =>
    page.evaluate(([t, c, h]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .applyTestDamage(t as 'player', c as string, h as number), [target, component, hits]),
  pose: (options: Parameters<FlightApi['poseEncounter']>[0]) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseEncounter(o), options),
  poseFlight: (options: Parameters<FlightApi['poseFlight']>[0]) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseFlight(o), options),
  camera: (mode: 'chase' | 'cockpit') =>
    page.evaluate(m => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setCameraMode(m), mode),
  step: (ticks: number) =>
    page.evaluate(n => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(n, false, false), ticks),
  freeze: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true)),
})

async function restart(page: import('@playwright/test').Page, flight: ReturnType<typeof api>) {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await flight.freeze()
}

async function setInjuryEffects(page: import('@playwright/test').Page, value: 'Full' | 'Reduced' | 'Off') {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#injuryEffects').selectOption(value)
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(1, false, false))
}

test('D05 four pilot injury poses at normal chase distance with the old panel retained', async ({ page }) => {
  test.setTimeout(240000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.addInitScript(() => {
    let saved: Record<string, unknown> = {}
    try {
      saved = JSON.parse(localStorage.getItem('sopwith-camel.preferences.v1') ?? '{}') as Record<string, unknown>
    } catch { /* fresh test storage */ }
    localStorage.setItem('sopwith-camel.preferences.v1', JSON.stringify({ ...saved, version: 1, damagePanel: true }))
  })
  await page.goto('/flight/?start=air&encounter=1')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await expect(page.locator('#damagePlate')).toBeVisible()

  const flight = api(page)
  await flight.freeze()

  const states = [
    { name: '01-upright', hits: 0, health: 1, tier: 'upright', marks: false },
    { name: '02-wounded', hits: 2, health: 0.52, tier: 'wounded', marks: true },
    { name: '03-critical', hits: 3, health: 0.28, tier: 'critical', marks: true },
    { name: '04-incapacitated', hits: 5, health: 0, tier: 'incapacitated', marks: true },
  ] as const
  const calls: Record<string, number> = {}

  for (let index = 0; index < states.length; index++) {
    const state = states[index]!
    if (index > 0) await restart(page, flight)
    await flight.pose(CHASE_POSE)
    if (state.hits > 0) {
      await flight.apply('player', 'pilot', state.hits)
      await flight.step(26)
    }
    await flight.pose(CHASE_POSE)
    await flight.poseFlight({ yaw: 0, pitch: 0, bank: 0, speed: 40 })
    const result = await flight.state()
    expect(result.playerDamage!.condition.pilot).toBeCloseTo(state.health, 2)
    expect(result.pilotPosture.player.tier).toBe(state.tier)
    expect(result.pilotPosture.player.targetTier).toBe(state.tier)
    expect(result.pilotPosture.player.blend).toBe(1)
    expect(result.pilotPosture.player.marksVisible).toBe(state.marks)
    expect(result.pilotVisible).toBe(true)
    expect(result.planeVisible).toBe(true)
    calls[state.name] = result.render.calls
    if (state.tier === 'incapacitated') {
      expect(result.playerDamage!.destroyed).toBe(true)
      expect(result.playerDamage!.outcome).toBe('uncontrolled-descent')
      // Pose collapsed forward-left with both arms hanging outside the cockpit.
      expect(result.pilotPosture.player.pose.torso[2]).toBeCloseTo(0.35, 2)
      expect(result.pilotPosture.player.pose.torso[0]).toBeCloseTo(-0.9, 2)
      expect(result.pilotPosture.player.pose.head[2]).toBeCloseTo(0.5, 2)
    }
    if (state.tier === 'upright') {
      expect(result.pilotPosture.player.pose).toEqual({
        torso: [0, 0, 0], head: [0, 0, 0], leftArm: [0, 0, 0], rightArm: [0, 0, 0],
      })
    } else {
      expect(Math.abs(result.pilotPosture.player.pose.torso[2]!)).toBeGreaterThan(0.2)
    }
    await expect(page.locator('#damagePlate')).toBeVisible()
    await page.screenshot({ path: `${SHOT_DIR}/${state.name}.png` })

    if (state.tier === 'critical') {
      // First-person visibility and the physical ring-and-bead sight stay intact.
      await flight.camera('cockpit')
      const cockpit = await flight.state()
      expect(cockpit.pilotVisible).toBe(false)
      expect(cockpit.physicalSight.active).toBe(true)
      await page.screenshot({ path: `${SHOT_DIR}/05-critical-cockpit.png` })
      await flight.camera('chase')
    }
  }

  expect(calls['02-wounded']).toBe(calls['01-upright']! + 1)
  expect(calls['03-critical']).toBe(calls['01-upright']! + 1)
  expect(calls['04-incapacitated']).toBe(calls['01-upright']! + 1)
  console.log('[D05 four states draw calls]', JSON.stringify(calls))
  expect(errors).toEqual([])
})

test('D05 timed 0.4s transition, reduced effects, airframe independence and treatment flow', async ({ page }) => {
  test.setTimeout(240000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.addInitScript(() => {
    let saved: Record<string, unknown> = {}
    try {
      saved = JSON.parse(localStorage.getItem('sopwith-camel.preferences.v1') ?? '{}') as Record<string, unknown>
    } catch { /* fresh test storage */ }
    localStorage.setItem('sopwith-camel.preferences.v1', JSON.stringify({ ...saved, version: 1, damagePanel: true }))
  })
  await page.goto('/flight/?start=air&encounter=1')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const flight = api(page)
  await flight.freeze()
  await flight.pose(CHASE_POSE)

  // Timed sequence: upright -> wounded, sampled at ~0s, ~0.2s and >0.4s.
  await flight.poseFlight({ yaw: 0, pitch: 0, bank: 0, speed: 40 })
  await flight.apply('player', 'pilot', 2)
  const start = await flight.state()
  expect(start.pilotPosture.player.transitioning).toBe(true)
  expect(start.pilotPosture.player.blend).toBeLessThan(0.15)
  expect(start.pilotPosture.player.pose.torso[2]).toBeLessThan(0.1)
  await page.screenshot({ path: `${SHOT_DIR}/06-transition-00-start.png` })

  await flight.step(11)
  const mid = await flight.state()
  expect(mid.pilotPosture.player.transitioning).toBe(true)
  expect(mid.pilotPosture.player.blend).toBeGreaterThan(0.2)
  expect(mid.pilotPosture.player.blend).toBeLessThan(0.8)
  expect(mid.pilotPosture.player.pose.torso[2]).toBeGreaterThan(start.pilotPosture.player.pose.torso[2]!)
  expect(mid.pilotPosture.player.pose.torso[2]).toBeLessThan(0.28)
  await page.screenshot({ path: `${SHOT_DIR}/07-transition-01-mid.png` })

  await flight.step(13)
  const end = await flight.state()
  expect(end.pilotPosture.player.transitioning).toBe(false)
  expect(end.pilotPosture.player.blend).toBe(1)
  expect(end.pilotPosture.player.tier).toBe('wounded')
  expect(end.pilotPosture.player.pose.torso[2]).toBeCloseTo(0.28, 2)
  await page.screenshot({ path: `${SHOT_DIR}/08-transition-02-wounded.png` })
  console.log('[D05 transition]', JSON.stringify({
    start: { blend: start.pilotPosture.player.blend, torsoZ: start.pilotPosture.player.pose.torso[2] },
    mid: { blend: mid.pilotPosture.player.blend, torsoZ: mid.pilotPosture.player.pose.torso[2] },
    end: { blend: end.pilotPosture.player.blend, torsoZ: end.pilotPosture.player.pose.torso[2] },
  }))

  // Reduced keeps the wounded posture but hides the optional injury marks.
  const fullCalls = end.render.calls
  await setInjuryEffects(page, 'Reduced')
  const reduced = await flight.state()
  expect(reduced.pilotPosture.player).toMatchObject({
    effects: 'Reduced', tier: 'wounded', targetTier: 'wounded', marksVisible: false, blend: 1,
  })
  expect(reduced.pilotPosture.player.pose.torso[2]).toBeCloseTo(0.28, 2)
  expect(reduced.render.calls).toBe(fullCalls - 1)
  await page.screenshot({ path: `${SHOT_DIR}/09-wounded-reduced.png` })

  // Off calms the posture to upright while health remains wounded.
  await setInjuryEffects(page, 'Off')
  await flight.step(26)
  const off = await flight.state()
  expect(off.pilotPosture.player).toMatchObject({
    effects: 'Off', tier: 'wounded', targetTier: 'upright', marksVisible: false, blend: 1,
  })
  expect(off.pilotPosture.player.pose).toEqual({
    torso: [0, 0, 0], head: [0, 0, 0], leftArm: [0, 0, 0], rightArm: [0, 0, 0],
  })
  await page.screenshot({ path: `${SHOT_DIR}/10-wounded-off.png` })

  await setInjuryEffects(page, 'Full')
  await flight.step(26)
  const restored = await flight.state()
  expect(restored.pilotPosture.player).toMatchObject({
    effects: 'Full', tier: 'wounded', targetTier: 'wounded', marksVisible: true, blend: 1,
  })

  // Airframe-only damage and losing the airframe never collapse a healthy pilot.
  await restart(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'engine', 4)
  await flight.apply('player', 'tail', 2)
  await flight.apply('player', 'leftWing', 2)
  await flight.step(26)
  const airframe = await flight.state()
  expect(airframe.playerDamage!.condition.pilot).toBe(1)
  expect(airframe.pilotPosture.player).toMatchObject({ tier: 'upright', targetTier: 'upright', marksVisible: false })
  expect(airframe.pilotPosture.player.pose).toEqual({
    torso: [0, 0, 0], head: [0, 0, 0], leftArm: [0, 0, 0], rightArm: [0, 0, 0],
  })

  await restart(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'leftWing', 6)
  await flight.step(26)
  const lostAirframe = await flight.state()
  expect(lostAirframe.playerDamage!.condition.pilot).toBe(1)
  expect(lostAirframe.playerDamage!.destroyed).toBe(true)
  expect(lostAirframe.playerDamage!.outcome).toBe('structural-failure')
  expect(lostAirframe.pilotPosture.player).toMatchObject({ tier: 'upright', marksVisible: false })
  expect(lostAirframe.pilotPosture.player.pose.torso).toEqual([0, 0, 0])
  expect(errors).toEqual([])
})

test('D05 wingman incapacitated pose renders while structural loss stays hidden', async ({ page }) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  const launchPatrol = async () => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/flight/?mode=dogfight&difficulty=Regular')
    await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
    await page.locator('#pair').click()
    await page.locator('#preflightLaunch').click()
    await expect(page.locator('#dogfightPreflight')).toBeHidden()
    await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
  }
  const settleTeamDraw = () => page.evaluate(() => {
    const flight = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    for (let i = 0; i < 26; i++) flight.poseFlight({})
  })
  const flight = api(page)

  // Zero pilot health must keep the wingman model visible (same exception as the player Camel).
  await launchPatrol()
  const incapacitated = await flight.apply('wingman', 'pilot', 5)
  expect(incapacitated!.destroyed).toBe(true)
  expect(incapacitated!.outcome).toBe('uncontrolled-descent')
  await settleTeamDraw()
  const wingmanDown = await flight.state()
  expect(wingmanDown.team!.planes.wingman!.damage.destroyed).toBe(true)
  expect(wingmanDown.team!.planes.wingman!.damage.outcome).toBe('uncontrolled-descent')
  expect(wingmanDown.wingmanVisible).toBe(true)
  expect(wingmanDown.pilotPosture.wingman).toMatchObject({
    tier: 'incapacitated', targetTier: 'incapacitated', blend: 1, marksVisible: true,
  })

  // Other wingman destruction outcomes continue to hide the model.
  await launchPatrol()
  const structural = await flight.apply('wingman', 'leftWing', 6)
  expect(structural!.destroyed).toBe(true)
  expect(structural!.outcome).toBe('structural-failure')
  await settleTeamDraw()
  const wingmanLost = await flight.state()
  expect(wingmanLost.team!.planes.wingman!.damage.destroyed).toBe(true)
  expect(wingmanLost.team!.planes.wingman!.damage.outcome).toBe('structural-failure')
  expect(wingmanLost.wingmanVisible).toBe(false)
  expect(wingmanLost.pilotPosture.wingman).toMatchObject({ tier: 'upright', marksVisible: false })
  expect(errors).toEqual([])
})

test('D05 low-detail rendering cost and shared preference row', async ({ page }) => {
  test.setTimeout(240000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    if (!localStorage.getItem('sopwith-camel.preferences.v1')) {
      localStorage.setItem('sopwith-camel.preferences.v1', JSON.stringify({ version: 1, graphicsQuality: 'low' }))
    }
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.addInitScript(() => {
    let saved: Record<string, unknown> = {}
    try {
      saved = JSON.parse(localStorage.getItem('sopwith-camel.preferences.v1') ?? '{}') as Record<string, unknown>
    } catch { /* fresh test storage */ }
    localStorage.setItem('sopwith-camel.preferences.v1', JSON.stringify({ ...saved, version: 1, damagePanel: true }))
  })
  await page.goto('/flight/?start=air&encounter=1')
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const flight = api(page)
  await flight.freeze()
  await flight.pose(CHASE_POSE)
  await flight.poseFlight({ yaw: 0, pitch: 0, bank: 0, speed: 40 })
  const intact = await flight.state()

  await flight.apply('player', 'pilot', 2)
  await flight.step(26)
  await flight.pose(CHASE_POSE)
  await flight.poseFlight({ yaw: 0, pitch: 0, bank: 0, speed: 40 })
  const wounded = await flight.state()
  expect(wounded.pilotPosture.player).toMatchObject({ tier: 'wounded', marksVisible: true, blend: 1 })
  expect(wounded.render.calls).toBe(intact.render.calls + 1)
  expect(wounded.render.triangles - intact.render.triangles).toBeLessThan(300)
  expect(wounded.render.textures).toBe(intact.render.textures)
  await page.screenshot({ path: `${SHOT_DIR}/11-low-detail-wounded.png` })

  await setInjuryEffects(page, 'Reduced')
  const reduced = await flight.state()
  expect(reduced.pilotPosture.player).toMatchObject({ effects: 'Reduced', tier: 'wounded', marksVisible: false })
  expect(reduced.render.calls).toBe(intact.render.calls)
  expect(reduced.render.triangles).toBe(intact.render.triangles)
  await page.screenshot({ path: `${SHOT_DIR}/12-low-detail-reduced.png` })

  console.log('[D05 low-detail cost]', JSON.stringify({
    intact: intact.render,
    wounded: wounded.render,
    reduced: reduced.render,
    posture: wounded.pilotPosture.player,
  }))

  // The same injury-effects preference is available on the main Settings screen.
  await page.goto('/')
  await page.getByRole('button', { name: /Settings/i }).click()
  const row = page.locator('[data-setting="injuryEffects"]')
  await expect(row).toHaveText('Reduced')
  await row.click()
  await expect(row).toHaveText('Off')
  await row.click()
  await expect(row).toHaveText('Full')
  await page.reload()
  await page.getByRole('button', { name: /Settings/i }).click()
  await expect(page.locator('[data-setting="injuryEffects"]')).toHaveText('Full')
  expect(errors).toEqual([])
})
