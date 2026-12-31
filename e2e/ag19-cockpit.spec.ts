import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface PhysicalSightState {
  active: boolean
  rearX: number
  rearY: number
  frontX: number
  frontY: number
  convergenceX: number
  convergenceY: number
}

interface FlightState {
  cameraMode: 'chase' | 'cockpit'
  pilotVisible: boolean
  gunsight: { x: number; y: number; visible: boolean }
  physicalSight: PhysicalSightState
  shotsFired: number
  hitsLanded: number
  gunEffects: { activeFlashes: number; activeTracers: number; drawCalls: number }
  damageEffects: { activeSmoke: number; activeFlames: number; drawCalls: number }
  render: { calls: number; triangles: number }
}

interface FlightTestApi {
  getState(): FlightState
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): 'chase' | 'cockpit'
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
  aimAtTarget(targetId: string, distanceMeters?: number): boolean
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    playerHeading?: number
    focus?: boolean
  }): boolean
  applyTestDamage(
    target: 'player' | 'enemy',
    component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
    hits?: number,
  ): unknown
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean): unknown
  setFrozen(value: boolean): void
}

const PHASE = process.env.AG19_PHASE === 'before' ? 'before' : 'after'
const SHOT_DIR = 'docs/screenshots/ag19'

test(`AG19 · Cockpit ${PHASE} views, firing alignment and normal/low frame cost`, async ({ page }) => {
  test.setTimeout(150000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  // --- 1. Xbox TV 1280x720: level flight, instruments, chase comparison, normal vs low cost ---
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  const normalCockpit = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
    return api.getState()
  })

  expect(normalCockpit.cameraMode).toBe('cockpit')
  expect(normalCockpit.pilotVisible).toBe(false)
  expect(normalCockpit.gunsight.visible).toBe(false)
  expect(normalCockpit.physicalSight.active).toBe(true)
  await expect(page.locator('#reticle')).toBeHidden()

  const rearFrontDx = Math.abs(normalCockpit.physicalSight.rearX - normalCockpit.physicalSight.frontX)
  const rearFrontDy = Math.abs(normalCockpit.physicalSight.rearY - normalCockpit.physicalSight.frontY)
  const convDx = Math.abs(normalCockpit.physicalSight.frontX - normalCockpit.physicalSight.convergenceX)
  const convDy = Math.abs(normalCockpit.physicalSight.frontY - normalCockpit.physicalSight.convergenceY)
  expect(rearFrontDx).toBeLessThan(1.2)
  expect(rearFrontDy).toBeLessThan(1.2)
  expect(convDx).toBeLessThan(1.5)
  expect(convDy).toBeLessThan(1.5)

  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-level-xbox-1280x720.png` })

  // Instruments downward glance
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 310, z: 180 }, yaw: 0.78, pitch: 0.04, bank: 0, speed: 46, throttle: 0.85, lookX: 0, lookY: 0.44 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-instruments-xbox-1280x720.png` })

  // Measure low-detail render cost via pause Quality selector
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#quality').selectOption('low')
  await page.locator('#resume').click()
  const lowCockpit = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
    return api.getState()
  })
  console.log(
    `[AG19 ${PHASE}] Normal cockpit: calls=${normalCockpit.render.calls} tris=${normalCockpit.render.triangles} | Low cockpit: calls=${lowCockpit.render.calls} tris=${lowCockpit.render.triangles} | Sight delta rear-front=(${rearFrontDx.toFixed(3)},${rearFrontDy.toFixed(3)}) conv=(${convDx.toFixed(3)},${convDy.toFixed(3)})`,
  )

  // Restore normal quality (medium) for remaining shots
  await page.keyboard.press('KeyP')
  await page.locator('#quality').selectOption('medium')
  await page.locator('#resume').click()

  // Chase view remains unchanged (pilot visible, floating reticle visible)
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.setCameraMode('chase', false)
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
  })
  const chaseState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(chaseState.cameraMode).toBe('chase')
  expect(chaseState.pilotVisible).toBe(true)
  expect(chaseState.gunsight.visible).toBe(true)
  await expect(page.locator('#reticle')).toBeVisible()
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-chase-verify-xbox-1280x720.png` })

  // --- 2. iPad 1024x768: level flight + instruments ---
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/flight/?start=air&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-level-ipad-1024x768.png` })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 310, z: 180 }, yaw: 0.78, pitch: 0.04, bank: 0, speed: 46, throttle: 0.85, lookX: 0, lookY: 0.44 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-instruments-ipad-1024x768.png` })

  // --- 3. Phone 844x390: level flight ---
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/flight/?start=air&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-level-phone-844x390.png` })

  // --- 4. Target Practice firing alignment (muzzle flash & real hits) ---
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air&practice=1&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const firingState = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.aimAtTarget('practice-1', 125)
    api.stepTicks(14, true)
    return api.getState()
  })
  expect(firingState.shotsFired).toBeGreaterThan(0)
  expect(firingState.hitsLanded).toBeGreaterThan(0)
  await expect(page.locator('#reticle')).toBeHidden()
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-firing-xbox-1280x720.png` })

  // --- 5. Damaged cowling, smoke & no target square in cockpit view ---
  await page.goto('/flight/?start=air&encounter=1&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const damagedState = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseEncounter({
      enemyOffset: { x: 14, y: 5, z: -72 },
      enemyYaw: -0.9,
      enemyBank: 0.35,
      focus: false,
    })
    api.applyTestDamage('player', 'engine', 5)
    api.stepTicks(24, false, false)
    return api.getState()
  })
  expect(damagedState.pilotVisible).toBe(false)
  await expect(page.locator('#enemyMarker, .diamond')).toHaveCount(0)
  await expect(page.locator('#reticle')).toBeHidden()
  await page.screenshot({ path: `${SHOT_DIR}/${PHASE}-damaged-smoke-xbox-1280x720.png` })

  expect(errors).toEqual([])
})
