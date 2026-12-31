import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface VisualSectionState {
  tier: string
  holes: number
  tears: number
  ribs: number
  strips: number
  stains: number
  fragments: number
}

interface VisualState {
  groupVisible: boolean
  activeSections: number
  holes: number
  tears: number
  ribs: number
  strips: number
  stains: number
  fragments: number
  drawCalls: number
  rebuilds: number
  sharedTextures: number
  state: {
    leftWing: VisualSectionState
    rightWing: VisualSectionState
    tail: VisualSectionState
    structure: VisualSectionState
    engine: VisualSectionState
    fuel: VisualSectionState
    guns: VisualSectionState
  }
}

interface DamageSnapshot {
  aircraftId: string
  condition: Record<string, number>
  leakingFuel: boolean
  onFire: boolean
  destroyed: boolean
  hitCount: number
}

interface FlightState {
  playerDamage: DamageSnapshot | null
  enemyDamage: DamageSnapshot | null
  team: { planes: Record<string, { damage: DamageSnapshot }> } | null
  cameraMode: string
  physicalSight: { active: boolean; rearX: number; rearY: number; frontX: number; frontY: number }
  damageEffects: { drawCalls: number }
  visualDamage: {
    player: VisualState
    enemy: VisualState | null
    wingman: VisualState | null
    enemyWing: VisualState | null
    resources: { geometries: number; textures: number; materials: number; maxInstances: number }
  }
  render: { calls: number; triangles: number; geometries: number; textures: number }
}

interface FlightApi {
  getState(): FlightState
  applyTestDamage(
    target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    component: string,
    hits?: number,
  ): DamageSnapshot | null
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

const SHOT_DIR = 'docs/screenshots/d03'
const INTACT_SECTION = {
  tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0, stains: 0, fragments: 0,
}
const CHASE_POSE = { enemyOffset: { x: 7, y: 1.2, z: -16 }, enemyYaw: 2.35, enemyBank: 0.18 }
const FOKKER_POSE = { enemyOffset: { x: 4, y: 2.2, z: -10 }, enemyYaw: 1.05, enemyBank: 0.2 }
const COCKPIT_POSE = { enemyOffset: { x: 4.5, y: 2.4, z: -22 }, enemyYaw: 2.25, enemyBank: 0.12 }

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
    page.evaluate(n => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(n, false), ticks),
  freeze: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true)),
})

async function restartFlight(page: import('@playwright/test').Page, flight: ReturnType<typeof api>) {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await flight.freeze()
}

test('D03 fuselage, cowling, fuel and gun damage: isolated, combined, repair, quality and cockpit', async ({ page }) => {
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

  const intact = await flight.state()
  expect(intact.visualDamage.resources).toEqual({
    geometries: 1, textures: 3, materials: 4, maxInstances: 173,
  })
  expect(intact.visualDamage.player).toMatchObject({
    groupVisible: false, activeSections: 0, drawCalls: 0,
  })
  expect(intact.visualDamage.player.sharedTextures).toBe(3)

  // 1. Isolated structure damage: punctures and torn fuselage fabric only.
  await flight.apply('player', 'structure', 3)
  await flight.pose(CHASE_POSE)
  const structure = (await flight.state()).visualDamage.player
  expect(structure.state.structure.tier).toBe('damaged')
  expect(structure.state.structure.holes).toBeGreaterThan(0)
  expect(structure.state.structure.tears).toBeGreaterThan(0)
  expect(structure.state.structure.stains).toBe(0)
  expect(structure.state.engine).toEqual(INTACT_SECTION)
  expect(structure.state.fuel).toEqual(INTACT_SECTION)
  expect(structure.state.guns).toEqual(INTACT_SECTION)
  expect(structure.state.leftWing).toEqual(INTACT_SECTION)
  expect(structure.state.rightWing).toEqual(INTACT_SECTION)
  expect(structure.state.tail).toEqual(INTACT_SECTION)
  expect(structure.activeSections).toBe(1)
  expect(structure.drawCalls).toBe(3)
  await page.screenshot({ path: `${SHOT_DIR}/01-camel-structure-only.png` })

  // 2. Isolated engine damage: damaged cowling plus restrained oil marks.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  expect((await flight.state()).playerDamage!.hitCount).toBe(0)
  await flight.apply('player', 'engine', 3)
  await flight.pose(CHASE_POSE)
  const engine = (await flight.state()).visualDamage.player
  expect(engine.state.engine.tier).toBe('damaged')
  expect(engine.state.engine.holes).toBeGreaterThan(0)
  expect(engine.state.engine.tears).toBeGreaterThan(0)
  expect(engine.state.engine.stains).toBeGreaterThan(0)
  expect(engine.state.fuel).toEqual(INTACT_SECTION)
  expect(engine.state.structure).toEqual(INTACT_SECTION)
  expect(engine.state.guns).toEqual(INTACT_SECTION)
  expect(engine.activeSections).toBe(1)
  expect(engine.drawCalls).toBe(3)
  await page.screenshot({ path: `${SHOT_DIR}/02-camel-engine-only.png` })
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/02b-camel-engine-only-cockpit.png` })
  await flight.camera('chase')

  // 3. Isolated fuel leak: localized staining around the tank; no leak flag means no stain.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'fuel', 2)
  await flight.pose(CHASE_POSE)
  const fuelState = await flight.state()
  expect(fuelState.playerDamage!.leakingFuel).toBe(true)
  expect(fuelState.playerDamage!.onFire).toBe(false)
  const fuel = fuelState.visualDamage.player
  expect(fuel.state.fuel.tier).toBe('damaged')
  expect(fuel.state.fuel.stains).toBeGreaterThan(0)
  expect(fuel.state.structure).toEqual(INTACT_SECTION)
  expect(fuel.state.engine).toEqual(INTACT_SECTION)
  expect(fuel.state.guns).toEqual(INTACT_SECTION)
  expect(fuel.activeSections).toBe(1)
  expect(fuel.drawCalls).toBe(2)
  await page.screenshot({ path: `${SHOT_DIR}/03-camel-fuel-leak.png` })
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/03b-camel-fuel-leak-cockpit.png` })
  await flight.camera('chase')

  // 4. Isolated gun damage: visible mount damage only.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'guns', 2)
  await flight.pose(CHASE_POSE)
  const guns = (await flight.state()).visualDamage.player
  expect(guns.state.guns.tier).toBe('damaged')
  expect(guns.state.guns.holes).toBeGreaterThan(0)
  expect(guns.state.guns.fragments).toBeGreaterThan(0)
  expect(guns.state.guns.tears).toBe(0)
  expect(guns.state.guns.stains).toBe(0)
  expect(guns.state.structure).toEqual(INTACT_SECTION)
  expect(guns.state.engine).toEqual(INTACT_SECTION)
  expect(guns.state.fuel).toEqual(INTACT_SECTION)
  expect(guns.activeSections).toBe(1)
  expect(guns.drawCalls).toBe(2)
  await page.screenshot({ path: `${SHOT_DIR}/04-camel-guns-only.png` })
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/04b-camel-guns-only-cockpit.png` })
  await flight.camera('chase')

  // 5. Combined damage across all sections with a healthy adjacent right wing.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  await flight.apply('player', 'leftWing', 2)
  await flight.apply('player', 'tail', 2)
  await flight.apply('player', 'engine', 3)
  await flight.apply('player', 'fuel', 2)
  await flight.apply('player', 'guns', 2)
  await flight.apply('player', 'rightWing', 1)
  await flight.pose(CHASE_POSE)
  const combinedState = await flight.state()
  const combined = combinedState.visualDamage.player
  expect(combinedState.playerDamage!.condition.rightWing).toBeGreaterThanOrEqual(0.72)
  expect(combinedState.playerDamage!.leakingFuel).toBe(true)
  expect(combinedState.playerDamage!.onFire).toBe(false)
  expect(combined.state.rightWing).toEqual(INTACT_SECTION)
  for (const section of ['leftWing', 'tail', 'structure', 'engine', 'fuel', 'guns'] as const) {
    expect(combined.state[section]!.tier).toBe('damaged')
  }
  expect(combined.state.structure.stains).toBe(0)
  expect(combined.state.engine.stains).toBeGreaterThan(0)
  expect(combined.state.fuel.stains).toBeGreaterThan(0)
  expect(combined.activeSections).toBe(6)
  expect(combined.drawCalls).toBe(4)
  await page.screenshot({ path: `${SHOT_DIR}/05-camel-chase-combined.png` })

  // 6. Cockpit view: marks stay local and the physical ring-and-bead sightline stays clear.
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  const cockpitState = await flight.state()
  expect(cockpitState.cameraMode).toBe('cockpit')
  expect(cockpitState.physicalSight.active).toBe(true)
  expect(Math.abs(cockpitState.physicalSight.rearX - cockpitState.physicalSight.frontX)).toBeLessThan(1.5)
  expect(Math.abs(cockpitState.physicalSight.rearY - cockpitState.physicalSight.frontY)).toBeLessThan(1.5)
  await page.screenshot({ path: `${SHOT_DIR}/06-camel-cockpit-combined.png` })
  await flight.camera('chase')

  // 7. Quality changes rebuild the model and controller without losing the current snapshot.
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.selectOption('#quality', 'low')
  await page.locator('#resume').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await flight.freeze()
  await flight.pose(CHASE_POSE)
  const lowQuality = (await flight.state()).visualDamage.player
  expect(lowQuality.activeSections).toBe(6)
  expect(lowQuality.drawCalls).toBe(4)
  expect(lowQuality.state.fuel.stains).toBeGreaterThan(0)
  expect(lowQuality.state.rightWing).toEqual(INTACT_SECTION)
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.selectOption('#quality', 'high')
  await page.locator('#resume').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await flight.freeze()
  await flight.pose(CHASE_POSE)
  const highQuality = (await flight.state()).visualDamage.player
  expect(highQuality.activeSections).toBe(6)
  expect(highQuality.drawCalls).toBe(4)
  expect(highQuality.state.structure.tier).toBe('damaged')

  // 8. Restart clears every mark, then apply combined damage to the Fokker Dr.I.
  await restartFlight(page, flight)
  await flight.pose(CHASE_POSE)
  const restarted = await flight.state()
  expect(restarted.playerDamage!.hitCount).toBe(0)
  expect(restarted.visualDamage.player).toMatchObject({
    groupVisible: false, activeSections: 0, holes: 0, tears: 0, ribs: 0,
    strips: 0, stains: 0, fragments: 0, drawCalls: 0,
  })

  await flight.apply('enemy', 'leftWing', 2)
  await flight.apply('enemy', 'tail', 2)
  await flight.apply('enemy', 'engine', 3)
  await flight.apply('enemy', 'fuel', 2)
  await flight.apply('enemy', 'guns', 2)
  await flight.apply('enemy', 'rightWing', 1)
  await flight.pose(FOKKER_POSE)
  const fokkerState = await flight.state()
  const fokker = fokkerState.visualDamage.enemy!
  expect(fokkerState.enemyDamage!.leakingFuel).toBe(true)
  expect(fokkerState.enemyDamage!.condition.rightWing).toBeGreaterThanOrEqual(0.72)
  expect(fokker.state.rightWing).toEqual(INTACT_SECTION)
  for (const section of ['leftWing', 'tail', 'structure', 'engine', 'fuel', 'guns'] as const) {
    expect(fokker.state[section]!.tier).toBe('damaged')
  }
  expect(fokker.activeSections).toBe(6)
  expect(fokker.drawCalls).toBe(4)
  await page.screenshot({ path: `${SHOT_DIR}/07-fokker-chase-combined.png` })

  // 9. Same models/views at phone and Xbox viewport sizes with both fighters damaged.
  await flight.apply('player', 'leftWing', 2)
  await flight.apply('player', 'tail', 2)
  await flight.apply('player', 'engine', 3)
  await flight.apply('player', 'fuel', 2)
  await flight.apply('player', 'guns', 2)
  await page.setViewportSize({ width: 844, height: 390 })
  await flight.pose(FOKKER_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/08-phone-camel-chase-combined.png` })
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/09-phone-camel-cockpit-combined.png` })
  await flight.camera('chase')

  await page.setViewportSize({ width: 1920, height: 1080 })
  await flight.pose(FOKKER_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/10-xbox-camel-chase-combined.png` })
  await flight.camera('cockpit')
  await flight.pose(COCKPIT_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/11-xbox-camel-cockpit-combined.png` })
  await flight.camera('chase')

  const finalState = await flight.state()
  expect(finalState.visualDamage.player.activeSections).toBe(6)
  expect(finalState.visualDamage.enemy!.activeSections).toBe(6)
  expect(errors).toEqual([])
})

test('D03 2v2 intact vs damaged draw calls and steady update cost', async ({ page }) => {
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

  const intact = await flight.state()
  const intactVisuals = [intact.visualDamage.player, intact.visualDamage.wingman!,
    intact.visualDamage.enemy!, intact.visualDamage.enemyWing!]
  for (const visual of intactVisuals) {
    expect(visual.groupVisible).toBe(false)
    expect(visual.activeSections).toBe(0)
    expect(visual.drawCalls).toBe(0)
  }
  expect(intact.visualDamage.resources).toEqual({
    geometries: 1, textures: 3, materials: 4, maxInstances: 173,
  })
  expect(intact.damageEffects.drawCalls).toBe(3)

  for (const role of ['player', 'wingman', 'enemyLead', 'enemyWing'] as const) {
    const target = role === 'enemyLead' ? 'enemy' : role
    await flight.apply(target, 'leftWing', 2)
    await flight.apply(target, 'tail', 2)
    await flight.apply(target, 'engine', 2)
    await flight.apply(target, 'fuel', 2)
    await flight.apply(target, 'guns', 2)
    await flight.apply(target, 'rightWing', 1)
  }
  await flight.poseFlight({})

  const damaged = await flight.state()
  const damagedVisuals = [damaged.visualDamage.player, damaged.visualDamage.wingman!,
    damaged.visualDamage.enemy!, damaged.visualDamage.enemyWing!]
  let totalVisualDrawCalls = 0
  for (const visual of damagedVisuals) {
    expect(visual.activeSections).toBe(6)
    expect(visual.drawCalls).toBe(4)
    expect(visual.state.rightWing).toEqual(INTACT_SECTION)
    totalVisualDrawCalls += visual.drawCalls
  }
  expect(totalVisualDrawCalls).toBe(16)
  const renderDelta = damaged.render.calls - intact.render.calls
  expect(renderDelta).toBe(totalVisualDrawCalls)
  expect(damaged.render.calls).toBeGreaterThan(intact.render.calls)
  expect(damaged.render.textures - intact.render.textures).toBeLessThanOrEqual(3)

  // Stepping further with unchanged damage snapshots must not rebuild instance buffers.
  const rebuilds = damagedVisuals.map(visual => visual.rebuilds)
  await flight.step(5)
  const steady = await flight.state()
  const steadyVisuals = [steady.visualDamage.player, steady.visualDamage.wingman!,
    steady.visualDamage.enemy!, steady.visualDamage.enemyWing!]
  expect(steadyVisuals.map(visual => visual.rebuilds)).toEqual(rebuilds)
  expect(steadyVisuals.every(visual => visual.drawCalls === 4)).toBe(true)

  console.log('[D03 2v2 draw cost]', JSON.stringify({
    intactCalls: intact.render.calls,
    damagedCalls: damaged.render.calls,
    delta: renderDelta,
    perPlaneVisualDrawCalls: damagedVisuals.map(visual => visual.drawCalls),
    intactTextures: intact.render.textures,
    damagedTextures: damaged.render.textures,
    rebuilds,
  }))
  await page.screenshot({ path: `${SHOT_DIR}/12-team-2v2-combined.png` })
  expect(errors).toEqual([])
})
