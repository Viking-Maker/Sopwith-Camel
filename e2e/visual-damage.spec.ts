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
  condition: Record<string, number>
  smokeLevel: string
  destroyed: boolean
  hitCount: number
}

interface FlightState {
  playerDamage: DamageSnapshot | null
  enemyDamage: DamageSnapshot | null
  damageEffects: { drawCalls: number }
  visualDamage: {
    player: VisualState
    enemy: VisualState | null
    resources: { geometries: number; textures: number; materials: number; maxInstances: number }
  }
  render: { calls: number; triangles: number; geometries: number; textures: number }
}

interface FlightApi {
  getState(): FlightState
  applyTestDamage(target: 'player' | 'enemy', component: string, hits?: number): DamageSnapshot | null
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    focus?: boolean
  }): boolean
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean): unknown
  setFrozen?(value: boolean): void
}

const getApi = (page: import('@playwright/test').Page) => ({
  state: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState()),
  apply: (target: 'player' | 'enemy', component: string, hits = 1) =>
    page.evaluate(([t, c, h]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .applyTestDamage(t as 'player' | 'enemy', c as string, h as number), [target, component, hits]),
  pose: (options: Parameters<FlightApi['poseEncounter']>[0]) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseEncounter(o), options),
  step: (ticks: number) =>
    page.evaluate(n => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(n, false), ticks),
})

const SHOT_DIR = 'docs/screenshots/d02'
const INTACT_SECTION = { tier: 'intact', holes: 0, tears: 0, ribs: 0, strips: 0, stains: 0, fragments: 0 }
const ENEMY_POSE = { enemyOffset: { x: 8, y: 2, z: -62 }, enemyYaw: 2.2, enemyBank: 0.16 }

test('D02 independent in-world wing and tail damage at normal chase distance', async ({ page }) => {
  test.setTimeout(120000)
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

  const api = getApi(page)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen?.(true))
  await api.pose(ENEMY_POSE)

  // 1. Intact: shared resources, no damage draw calls, old damage panel retained.
  const intact = await api.state()
  expect(intact.visualDamage.player.groupVisible).toBe(false)
  expect(intact.visualDamage.player.activeSections).toBe(0)
  expect(intact.visualDamage.player.drawCalls).toBe(0)
  expect(intact.visualDamage.resources).toEqual({
    geometries: 1, textures: 3, materials: 4, maxInstances: 173,
  })
  expect(await page.locator('#damageStatus').textContent()).toBe('Intact')
  const intactTextureCount = intact.render.textures
  await page.screenshot({ path: `${SHOT_DIR}/01-intact.png` })

  // 2. Damaged: independent port wing and tail damage, starboard wing stays clean.
  await api.apply('player', 'leftWing', 2)
  await api.apply('player', 'tail', 2)
  await api.apply('player', 'rightWing', 1)
  await api.pose(ENEMY_POSE)
  const damaged = await api.state()
  const damagedVisual = damaged.visualDamage.player
  expect(damaged.playerDamage!.condition.rightWing).toBeGreaterThanOrEqual(0.72)
  expect(damagedVisual.state.leftWing.tier).toBe('damaged')
  expect(damagedVisual.state.rightWing).toEqual(INTACT_SECTION)
  expect(damagedVisual.state.tail.tier).toBe('damaged')
  expect(damagedVisual.activeSections).toBe(2)
  expect(damagedVisual.holes).toBe(damagedVisual.state.leftWing.holes + damagedVisual.state.tail.holes)
  expect(damagedVisual.tears).toBe(damagedVisual.state.leftWing.tears + damagedVisual.state.tail.tears)
  expect(damagedVisual.ribs).toBe(damagedVisual.state.leftWing.ribs + damagedVisual.state.tail.ribs)
  expect(damagedVisual.strips).toBe(damagedVisual.state.leftWing.strips + damagedVisual.state.tail.strips)
  expect(damagedVisual.drawCalls).toBe(3)
  expect(damagedVisual.sharedTextures).toBe(3)
  const damagedTextureCount = damaged.render.textures
  expect(damagedTextureCount).toBeLessThanOrEqual(intactTextureCount + 2)
  expect(await page.locator('#damageStatus').textContent()).toBe('Damaged')
  await page.screenshot({ path: `${SHOT_DIR}/02-damaged.png` })

  // 3. Critical: port wing reaches critical, starboard wing/tail stay damaged.
  await api.apply('player', 'leftWing', 2)
  await api.apply('player', 'rightWing', 1)
  await api.apply('player', 'tail', 1)
  await api.apply('player', 'engine', 4)
  await api.pose({ enemyOffset: { x: 20, y: 5, z: -360 }, enemyYaw: 2.2, enemyBank: 0.16 })
  await api.step(20)
  await api.pose(ENEMY_POSE)
  const critical = await api.state()
  const criticalVisual = critical.visualDamage.player
  expect(critical.playerDamage!.condition.leftWing).toBeLessThan(0.35)
  expect(critical.playerDamage!.condition.rightWing).toBeGreaterThanOrEqual(0.35)
  expect(critical.playerDamage!.condition.rightWing).toBeLessThan(0.72)
  expect(criticalVisual.state.leftWing.tier).toBe('critical')
  expect(criticalVisual.state.rightWing.tier).toBe('damaged')
  expect(criticalVisual.state.tail.tier).toBe('damaged')
  expect(criticalVisual.state.engine.tier).toBe('critical')
  expect(criticalVisual.state.structure.tier).toBe('damaged')
  expect(criticalVisual.activeSections).toBe(5)
  expect(criticalVisual.holes).toBeGreaterThan(damagedVisual.holes)
  expect(criticalVisual.tears).toBeGreaterThan(damagedVisual.tears)
  expect(criticalVisual.ribs).toBeGreaterThan(damagedVisual.ribs)
  expect(criticalVisual.strips).toBeGreaterThan(damagedVisual.strips)
  expect(criticalVisual.drawCalls).toBe(4)
  expect(criticalVisual.rebuilds).toBeGreaterThan(damagedVisual.rebuilds)
  expect(critical.playerDamage!.smokeLevel).toBe('heavy')
  const criticalTextureCount = critical.render.textures
  expect(criticalTextureCount).toBeLessThanOrEqual(damagedTextureCount + 1)
  expect(await page.locator('#damageStatus').textContent()).toBe('Critical')
  await page.screenshot({ path: `${SHOT_DIR}/03-critical.png` })

  // 4. Restart clears all visual damage, then apply isolated tail-only damage.
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#restart').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen?.(true))
  await api.pose(ENEMY_POSE)
  const restarted = await api.state()
  expect(restarted.playerDamage!.hitCount).toBe(0)
  expect(restarted.visualDamage.player).toMatchObject({
    groupVisible: false, activeSections: 0, holes: 0, tears: 0, ribs: 0, strips: 0,
    stains: 0, fragments: 0, drawCalls: 0,
  })

  await api.apply('player', 'tail', 3)
  await api.pose(ENEMY_POSE)
  const tailOnly = await api.state()
  const tailVisual = tailOnly.visualDamage.player
  expect(tailVisual.state.leftWing).toEqual(INTACT_SECTION)
  expect(tailVisual.state.rightWing).toEqual(INTACT_SECTION)
  expect(tailVisual.state.tail.tier).toBe('damaged')
  expect(tailVisual.activeSections).toBe(1)
  expect(tailVisual.holes).toBe(tailVisual.state.tail.holes)
  expect(tailVisual.tears).toBe(tailVisual.state.tail.tears)
  expect(tailVisual.ribs).toBe(tailVisual.state.tail.ribs)
  expect(tailVisual.strips).toBe(tailVisual.state.tail.strips)
  expect(tailVisual.drawCalls).toBe(3)
  expect(tailOnly.render.textures).toBe(criticalTextureCount)
  expect(tailOnly.playerDamage!.condition.leftWing).toBe(1)
  expect(tailOnly.playerDamage!.condition.rightWing).toBe(1)
  expect(tailOnly.playerDamage!.condition.tail).toBeLessThan(0.72)
  expect(await page.locator('#damageStatus').textContent()).toBe('Damaged')
  await page.screenshot({ path: `${SHOT_DIR}/04-tail-only-damaged.png` })

  // 5. The same controller also drives the Fokker Dr.I opponent independently.
  await api.apply('enemy', 'leftWing', 2)
  const enemyDamaged = await api.state()
  const enemyVisual = enemyDamaged.visualDamage.enemy!
  expect(enemyVisual.state.leftWing.tier).toBe('damaged')
  expect(enemyVisual.state.rightWing).toEqual(INTACT_SECTION)
  expect(enemyVisual.state.tail).toEqual(INTACT_SECTION)
  expect(enemyVisual.activeSections).toBe(1)
  expect(enemyVisual.drawCalls).toBe(3)

  expect(errors).toEqual([])
})
