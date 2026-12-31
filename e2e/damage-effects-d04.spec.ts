import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface DamageSnapshot {
  aircraftId: string
  condition: Record<string, number>
  leakingFuel: boolean
  onFire: boolean
  fireIntensity: number
  smokeLevel: 'none' | 'light' | 'heavy'
  destroyed: boolean
  outcome: string
  engineFailed: boolean
  hitCount: number
}

interface EffectsState {
  activeSmoke: number
  activeVapour: number
  activeFlames: number
  activeParts: number
  drawCalls: number
  maxSmoke: number
  maxFlames: number
  maxParts: number
  activeSources: number
}

interface VisualState {
  groupVisible: boolean
  activeSections: number
  drawCalls: number
}

interface FlightState {
  playerDamage: DamageSnapshot | null
  enemyDamage: DamageSnapshot | null
  team: { planes: Record<string, { damage: DamageSnapshot }> } | null
  cameraMode: string
  physicalSight: { active: boolean; rearX: number; rearY: number; frontX: number; frontY: number }
  damageEffects: EffectsState
  visualDamage: {
    player: VisualState
    enemy: VisualState | null
    wingman: VisualState | null
    enemyWing: VisualState | null
  }
  render: { calls: number; triangles: number; geometries: number; textures: number }
  damageStatus?: string
}

interface FlightApi {
  getState(): FlightState
  applyTestDamage(
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    component: string,
    hits?: number,
  ): DamageSnapshot | null
  restoreTestDamage(
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    patch: Partial<DamageSnapshot> & { condition?: Partial<Record<string, number>> },
  ): DamageSnapshot | null
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    playerHeading?: number
    focus?: boolean
  }): boolean
  poseFlight(options: Record<string, unknown>): boolean
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): string
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean, render?: boolean): unknown
  setFrozen(value: boolean): void
}

const SHOT_DIR = 'docs/screenshots/d04'
const CHASE_POSE = { enemyOffset: { x: 12, y: 5, z: -70 }, enemyYaw: 2.15, enemyBank: 0.14 }
const COCKPIT_POSE = { enemyOffset: { x: 5, y: 2.3, z: -24 }, enemyYaw: 2.3, enemyBank: 0.12 }

const api = (page: import('@playwright/test').Page) => ({
  state: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState()),
  apply: (target: 'player' | 'enemy' | 'wingman' | 'enemyWing', component: string, hits = 1) =>
    page.evaluate(([t, c, h]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .applyTestDamage(t as 'player', c as string, h as number), [target, component, hits]),
  restore: (
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    patch: Partial<DamageSnapshot> & { condition?: Partial<Record<string, number>> },
  ) => page.evaluate(([t, p]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    .restoreTestDamage(t as 'player', p as Partial<DamageSnapshot> & { condition?: Partial<Record<string, number>> }),
  [target, patch]),
  pose: (options: Parameters<FlightApi['poseEncounter']>[0]) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseEncounter(o), options),
  poseFlight: (options: Record<string, unknown>) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseFlight(o), options),
  camera: (mode: 'chase' | 'cockpit') =>
    page.evaluate(m => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setCameraMode(m), mode),
  step: (ticks: number) =>
    page.evaluate(n => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(n, false), ticks),
  freeze: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true)),
  draws: (count: number) => page.evaluate(n => {
    const flight = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    for (let i = 0; i < n; i++) flight.poseFlight({})
  }, count),
})

async function restartFlight(page: import('@playwright/test').Page, flight: ReturnType<typeof api>) {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await flight.freeze()
}

test('D04 engine smoke, cowling fire and fuel leaks: chase and cockpit comparisons and clean transitions', async ({ page }) => {
  test.setTimeout(300000)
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
  await flight.pose(CHASE_POSE)

  // 0. Intact baseline: no trails, constant 3-call pooled effect mesh, old damage panel intact.
  const intact = await flight.state()
  expect(intact.damageEffects).toMatchObject({
    activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0,
    drawCalls: 3, maxSmoke: 160, maxFlames: 48, maxParts: 36, activeSources: 0,
  })
  await expect(page.locator('#damageStatus')).toHaveText('Intact')
  await page.screenshot({ path: `${SHOT_DIR}/00-intact-chase.png` })

  // 1. Fuel leak: white fuel vapour only, no flames, no stale grey smoke.
  await flight.apply('player', 'fuel', 2)
  await flight.draws(44)
  await flight.pose(CHASE_POSE)
  const leak = await flight.state()
  expect(leak.playerDamage!.leakingFuel).toBe(true)
  expect(leak.playerDamage!.onFire).toBe(false)
  expect(leak.playerDamage!.smokeLevel).toBe('light')
  expect(leak.damageEffects.activeVapour).toBeGreaterThan(0)
  expect(leak.damageEffects.activeSmoke).toBe(leak.damageEffects.activeVapour)
  expect(leak.damageEffects.activeFlames).toBe(0)
  await page.screenshot({ path: `${SHOT_DIR}/01-leak-chase.png` })
  await restartFlight(page, flight)
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await flight.apply('player', 'fuel', 2)
  await flight.draws(12)
  await flight.pose(COCKPIT_POSE)
  const leakCockpit = await flight.state()
  expect(leakCockpit.cameraMode).toBe('cockpit')
  expect(leakCockpit.damageEffects.activeVapour).toBeGreaterThan(0)
  expect(leakCockpit.damageEffects.activeFlames).toBe(0)
  await page.screenshot({ path: `${SHOT_DIR}/02-leak-cockpit.png` })
  await flight.camera('chase')

  // 2. Heavy smoke from a critical engine, still not burning.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'engine', 4)
  await flight.draws(44)
  await flight.pose(CHASE_POSE)
  const heavy = await flight.state()
  expect(heavy.playerDamage!.condition.engine).toBeLessThan(0.38)
  expect(heavy.playerDamage!.engineFailed).toBe(false)
  expect(heavy.playerDamage!.onFire).toBe(false)
  expect(heavy.playerDamage!.smokeLevel).toBe('heavy')
  expect(heavy.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(heavy.damageEffects.activeVapour).toBe(0)
  expect(heavy.damageEffects.activeFlames).toBe(0)
  await page.screenshot({ path: `${SHOT_DIR}/03-heavy-smoke-chase.png` })
  await restartFlight(page, flight)
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await flight.apply('player', 'engine', 4)
  await flight.draws(12)
  await flight.pose(COCKPIT_POSE)
  const heavyCockpit = await flight.state()
  expect(heavyCockpit.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(heavyCockpit.damageEffects.activeFlames).toBe(0)
  await page.screenshot({ path: `${SHOT_DIR}/04-heavy-smoke-cockpit.png` })
  await flight.camera('chase')

  // 3. Engine out: failed engine drives heavy oil smoke, never fire.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'engine', 6)
  await flight.draws(44)
  await flight.pose(CHASE_POSE)
  const engineOut = await flight.state()
  expect(engineOut.playerDamage!.engineFailed).toBe(true)
  expect(engineOut.playerDamage!.onFire).toBe(false)
  expect(engineOut.playerDamage!.smokeLevel).toBe('heavy')
  expect(engineOut.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(engineOut.damageEffects.activeFlames).toBe(0)
  await page.screenshot({ path: `${SHOT_DIR}/05-engine-out-chase.png` })
  await restartFlight(page, flight)
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await flight.apply('player', 'engine', 6)
  await flight.draws(12)
  await flight.pose(COCKPIT_POSE)
  const engineOutCockpit = await flight.state()
  expect(engineOutCockpit.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(engineOutCockpit.damageEffects.activeFlames).toBe(0)
  expect(engineOutCockpit.physicalSight.active).toBe(true)
  await page.screenshot({ path: `${SHOT_DIR}/06-engine-out-cockpit.png` })
  await flight.camera('chase')

  // 4. Live on-fire state driven by onFire/fireIntensity: short cowl-side flames in both views.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.restore('player', {
    condition: {
      fuel: 0.42, engine: 0.52, structure: 0.58, leftWing: 0.6, rightWing: 0.58,
      tail: 0.68, guns: 0.85, pilot: 0.58,
    },
    leakingFuel: true, onFire: true, destroyed: false, outcome: 'none',
  })
  await flight.draws(44)
  await flight.pose(CHASE_POSE)
  const fire = await flight.state()
  expect(fire.playerDamage!.onFire).toBe(true)
  expect(fire.playerDamage!.destroyed).toBe(false)
  expect(fire.damageEffects.activeFlames).toBeGreaterThan(0)
  expect(fire.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(fire.damageEffects.activeVapour).toBe(0)
  expect(fire.damageEffects.activeFlames).toBeLessThanOrEqual(fire.damageEffects.maxFlames)
  await page.screenshot({ path: `${SHOT_DIR}/07-fire-chase.png` })
  await restartFlight(page, flight)
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await flight.restore('player', {
    condition: {
      fuel: 0.42, engine: 0.52, structure: 0.58, leftWing: 0.6, rightWing: 0.58,
      tail: 0.68, guns: 0.85, pilot: 0.58,
    },
    leakingFuel: true, onFire: true, destroyed: false, outcome: 'none',
  })
  await flight.draws(12)
  await flight.pose(COCKPIT_POSE)
  const fireCockpit = await flight.state()
  expect(fireCockpit.cameraMode).toBe('cockpit')
  expect(fireCockpit.physicalSight.active).toBe(true)
  expect(Math.abs(fireCockpit.physicalSight.rearX - fireCockpit.physicalSight.frontX)).toBeLessThan(1.5)
  expect(Math.abs(fireCockpit.physicalSight.rearY - fireCockpit.physicalSight.frontY)).toBeLessThan(1.5)
  expect(fireCockpit.damageEffects.activeFlames).toBeGreaterThan(0)
  await page.screenshot({ path: `${SHOT_DIR}/08-fire-cockpit.png` })
  await flight.camera('chase')

  // 5. Extinguishing removes flames immediately and leaves only fresh vapour/smoke.
  await flight.restore('player', {
    leakingFuel: true, onFire: false, destroyed: false, outcome: 'none',
    condition: { fuel: 0.5 },
  })
  const extinguished = await flight.state()
  expect(extinguished.playerDamage!.onFire).toBe(false)
  expect(extinguished.damageEffects.activeFlames).toBe(0)
  await flight.draws(24)
  await flight.pose(CHASE_POSE)
  const afterExtinguish = await flight.state()
  expect(afterExtinguish.damageEffects.activeFlames).toBe(0)
  expect(afterExtinguish.damageEffects.activeVapour).toBeGreaterThan(0)

  // 6. Service repair clears every trail, and it stays clear.
  await flight.restore('player', {
    condition: {
      structure: 1, engine: 1, leftWing: 1, rightWing: 1, tail: 1, fuel: 1, guns: 1, pilot: 1,
    },
    leakingFuel: false, onFire: false, destroyed: false, outcome: 'none',
  })
  const repaired = await flight.state()
  expect(repaired.damageEffects).toMatchObject({
    activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0, activeSources: 0,
  })
  await flight.draws(20)
  await flight.pose(CHASE_POSE)
  expect((await flight.state()).damageEffects).toMatchObject({
    activeSmoke: 0, activeVapour: 0, activeFlames: 0,
  })

  // 7. Structural failure stays distinct from a burning loss.
  await flight.restore('player', {
    condition: { structure: 0.3, engine: 0.3, fuel: 0.55 },
    leakingFuel: true, onFire: true, destroyed: true, outcome: 'structural-failure',
  })
  await flight.draws(18)
  await flight.pose(CHASE_POSE)
  const structural = await flight.state()
  expect(structural.playerDamage!.outcome).toBe('structural-failure')
  expect(structural.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(structural.damageEffects.activeFlames).toBe(0)

  // 8. Restart also clears all trails and resets the HUD damage panel.
  await flight.draws(20)
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  const restarted = await flight.state()
  expect(restarted.playerDamage!.hitCount).toBe(0)
  expect(restarted.damageEffects).toMatchObject({
    activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0, activeSources: 0,
  })
  await expect(page.locator('#damageStatus')).toHaveText('Intact')
  expect(errors).toEqual([])
})

test('D04 2v2 pooled effect bounds and cost against the same intact scenario', async ({ page }) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  const flight = api(page)
  await flight.freeze()
  await page.locator('#pair').click()
  await page.locator('#preflightLaunch').click()
  await flight.step(1)
  await flight.poseFlight({})
  await flight.draws(12)

  const intact = await flight.state()
  expect(intact.damageEffects).toMatchObject({
    activeSmoke: 0, activeVapour: 0, activeFlames: 0, activeParts: 0,
    drawCalls: 3, maxSmoke: 160, maxFlames: 48, maxParts: 36, activeSources: 0,
  })
  for (const visual of [intact.visualDamage.player, intact.visualDamage.wingman!,
    intact.visualDamage.enemy!, intact.visualDamage.enemyWing!]) {
    expect(visual.drawCalls).toBe(0)
  }

  // Same aircraft snapshots with only effect flags active -> isolate D04 render cost.
  for (const target of ['player', 'wingman', 'enemy', 'enemyWing'] as const) {
    await flight.restore(target, {
      leakingFuel: true, onFire: true, destroyed: false, outcome: 'none',
    })
  }
  await flight.draws(30)
  const effectsOnly = await flight.state()
  expect(effectsOnly.damageEffects.activeSources).toBe(4)
  expect(effectsOnly.damageEffects.activeSmoke).toBeGreaterThan(0)
  expect(effectsOnly.damageEffects.activeFlames).toBeGreaterThan(0)
  expect(effectsOnly.damageEffects.activeSmoke).toBeLessThanOrEqual(effectsOnly.damageEffects.maxSmoke)
  expect(effectsOnly.damageEffects.activeFlames).toBeLessThanOrEqual(effectsOnly.damageEffects.maxFlames)
  expect(effectsOnly.damageEffects.activeParts).toBeLessThanOrEqual(effectsOnly.damageEffects.maxParts)
  for (const visual of [effectsOnly.visualDamage.player, effectsOnly.visualDamage.wingman!,
    effectsOnly.visualDamage.enemy!, effectsOnly.visualDamage.enemyWing!]) {
    expect(visual.drawCalls).toBe(0)
  }
  // D04 adds no draws, triangles, geometries or textures over the intact pooled baseline.
  expect(effectsOnly.render.calls).toBe(intact.render.calls)
  expect(effectsOnly.render.triangles).toBe(intact.render.triangles)
  expect(effectsOnly.render.geometries).toBe(intact.render.geometries)
  expect(effectsOnly.render.textures).toBe(intact.render.textures)

  // Combined battle damage adds only the D03 static decal calls (4 layers x 4 aircraft).
  for (const target of ['player', 'wingman', 'enemy', 'enemyWing'] as const) {
    await flight.restore(target, {
      condition: {
        structure: 0.5, engine: 0.4, fuel: 0.4, guns: 0.5,
        leftWing: 0.5, rightWing: 0.8, tail: 0.5,
      },
      leakingFuel: true, onFire: true, destroyed: false, outcome: 'none',
    })
  }
  await flight.draws(20)
  const combined = await flight.state()
  const visualDraws = combined.damageEffects.activeSources === 4
    ? [combined.visualDamage.player, combined.visualDamage.wingman!,
      combined.visualDamage.enemy!, combined.visualDamage.enemyWing!]
      .reduce((total, visual) => total + visual.drawCalls, 0)
    : 0
  expect(combined.render.calls - intact.render.calls).toBe(visualDraws)
  expect(combined.damageEffects.drawCalls).toBe(3)
  expect(combined.damageEffects.activeSmoke).toBeLessThanOrEqual(combined.damageEffects.maxSmoke)
  expect(combined.damageEffects.activeFlames).toBeLessThanOrEqual(combined.damageEffects.maxFlames)
  await page.screenshot({ path: `${SHOT_DIR}/09-team-2v2-burning.png` })

  console.log('[D04 2v2 cost]', JSON.stringify({
    intactCalls: intact.render.calls,
    effectsOnlyCalls: effectsOnly.render.calls,
    combinedCalls: combined.render.calls,
    visualDraws,
    intactTextures: intact.render.textures,
    effectsOnlyTextures: effectsOnly.render.textures,
    intactTriangles: intact.render.triangles,
    effectsOnlyTriangles: effectsOnly.render.triangles,
    effectsOnly: effectsOnly.damageEffects,
  }))
  expect(errors).toEqual([])
})
