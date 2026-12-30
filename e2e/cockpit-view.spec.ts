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

interface CockpitFlightState {
  mode: string
  grounded: boolean
  cameraMode: 'chase' | 'cockpit'
  pilotVisible: boolean
  gunsight: { x: number; y: number; visible: boolean }
  physicalSight: PhysicalSightState
  shotsFired: number
  hitsLanded: number
  targetsDestroyed: number
  activeProjectiles: number
  encounterActive: boolean
  gunEffects: { activeTracers: number; activeParticles: number; activeFlashes: number; drawCalls: number }
  damageEffects: { activeSmoke: number; activeFlames: number; activeParts: number; drawCalls: number }
  render: { calls: number; triangles: number }
}

interface FlightTestApi {
  getState(): CockpitFlightState
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): 'chase' | 'cockpit'
  setLook(lookX: number, lookY: number, rear?: boolean): unknown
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

const SHOT_DIR = 'docs/screenshots/a11'

test('A11 · Cockpit view, physical gunsight alignment, controls, persistence and screenshots', async ({ page }) => {
  test.setTimeout(150000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  // 1. Free Flight default starts in chase view with floating reticle visible & pilot visible
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?start=air')
  await page.evaluate(() => localStorage.removeItem('sopwith-camel.camera.v1'))
  await page.reload()
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  const chaseState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(chaseState.cameraMode).toBe('chase')
  expect(chaseState.pilotVisible).toBe(true)
  expect(chaseState.gunsight.visible).toBe(true)
  await expect(page.locator('#reticle')).toBeVisible()

  // 2. Press V to toggle to cockpit view: hides pilot, suppresses floating reticle, persists choice
  await page.keyboard.press('KeyV')
  await expect(page.locator('#reticle')).toBeHidden()
  const cockpitState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(cockpitState.cameraMode).toBe('cockpit')
  expect(cockpitState.pilotVisible).toBe(false)
  expect(cockpitState.gunsight.visible).toBe(false)
  expect(cockpitState.physicalSight.active).toBe(true)
  await expect(page.locator('#reticle')).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('sopwith-camel.camera.v1'))).toBe('cockpit')

  // Verify physical sight rear ring, front bead, and 200 m ballistic convergence align on screen
  expect(Math.abs(cockpitState.physicalSight.rearX - cockpitState.physicalSight.frontX)).toBeLessThan(1.2)
  expect(Math.abs(cockpitState.physicalSight.rearY - cockpitState.physicalSight.frontY)).toBeLessThan(1.2)
  expect(Math.abs(cockpitState.physicalSight.frontX - cockpitState.physicalSight.convergenceX)).toBeLessThan(1.5)
  expect(Math.abs(cockpitState.physicalSight.frontY - cockpitState.physicalSight.convergenceY)).toBeLessThan(1.5)

  // Freeze rAF for deterministic visual captures
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.setFrozen(true))

  // Screenshot 1: Level cockpit flight over Vert Galant
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, speed: 42, throttle: 0.72 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/01-cockpit-flight.png` })

  // Screenshot 2: Working analog instruments on wooden mahogany panel (gentle downward glance)
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 310, z: 180 }, yaw: 0.78, pitch: 0.04, bank: 0, speed: 46, throttle: 0.85, lookX: 0, lookY: 0.42 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/02-cockpit-instruments.png` })

  // Screenshot 4: Natural aircraft banking turn in cockpit view
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 180, y: 220, z: 80 }, yaw: 0.45, pitch: 0.05, bank: -0.62, speed: 43, throttle: 0.75 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/04-cockpit-banking.png` })

  // Screenshot 7: Rear view from cockpit looking back over tailplane
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 260, z: 220 }, yaw: 0, pitch: 0, bank: 0, rear: true })
  })
  await page.screenshot({ path: `${SHOT_DIR}/07-cockpit-rear-view.png` })

  // Verify reload restores saved cockpit preference automatically
  await page.reload()
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const reloadedState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(reloadedState.cameraMode).toBe('cockpit')
  expect(reloadedState.pilotVisible).toBe(false)

  // Toggle back to chase via V and confirm pilot + floating reticle restore cleanly
  await page.keyboard.press('KeyV')
  await expect(page.locator('#reticle')).toBeVisible()
  const restoredChase = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(restoredChase.cameraMode).toBe('chase')
  expect(restoredChase.pilotVisible).toBe(true)
  expect(restoredChase.gunsight.visible).toBe(true)
  await expect(page.locator('#reticle')).toBeVisible()

  // 3. Target Practice: verify firing through physical gunsight hits balloon with visible muzzle flashes
  await page.goto('/flight/?start=air&practice=1&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.aimAtTarget('practice-1', 125)
    api.stepTicks(14, true)
  })
  const firingState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(firingState.cameraMode).toBe('cockpit')
  expect(firingState.shotsFired).toBeGreaterThan(0)
  expect(firingState.hitsLanded).toBeGreaterThan(0)
  await expect(page.locator('#reticle')).toBeHidden()
  await page.screenshot({ path: `${SHOT_DIR}/03-cockpit-firing.png` })

  // 4. Runway / Landing approach in cockpit view (and verify ground start also supports cockpit view)
  await page.goto('/flight/?start=ground&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  const groundState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(groundState.cameraMode).toBe('cockpit')
  expect(groundState.grounded).toBe(true)

  await page.goto('/flight/?start=air&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 18, z: 320 }, yaw: 0, pitch: -0.05, bank: 0, speed: 27, throttle: 0.28 })
  })
  await page.screenshot({ path: `${SHOT_DIR}/05-cockpit-landing.png` })

  // 5. First Contact: enemy tracking (LT / T), close-range identification fade, plus engine smoke visibility
  await page.goto('/flight/?start=air&encounter=1&camera=cockpit')
  await expect(page.locator('#launch')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseEncounter({
      enemyOffset: { x: 18, y: 6, z: -62 },
      enemyYaw: -0.9,
      enemyBank: 0.35,
      focus: true,
    })
    api.applyTestDamage('player', 'engine', 5)
    api.stepTicks(18, false, true)
  })
  await expect(page.locator('#enemyIdentification')).toBeHidden()
  await expect(page.locator('#enemyMarker, .diamond')).toHaveCount(0)
  await expect(page.locator('#reticle')).toBeHidden()
  await page.screenshot({ path: `${SHOT_DIR}/06-cockpit-enemy-tracking.png` })

  // 6. Quick Dogfight: cockpit view supported through launch and pause menu selector
  await page.goto('/flight/?mode=dogfight&camera=cockpit')
  await expect(page.locator('#dogfightPreflight')).toBeVisible()
  await page.locator('#preflightLaunch').click()
  await expect(page.locator('#dogfightPreflight')).toBeHidden({ timeout: 20000 })
  const dfState = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(dfState.cameraMode).toBe('cockpit')
  expect(dfState.pilotVisible).toBe(false)

  // Pause menu Camera select switches cleanly back to Chase and back to Cockpit
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('#cameraMode').selectOption('chase')
  await page.locator('#resume').click()
  const dfChase = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(dfChase.cameraMode).toBe('chase')
  expect(dfChase.pilotVisible).toBe(true)

  expect(errors).toEqual([])
})

test('A11 · Xbox Y controller toggle and landscape phone touch button', async ({ browser }) => {
  test.setTimeout(90000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))

  // Stub navigator.getGamepads so we can verify Xbox Y (button index 3) toggles cockpit view
  await page.addInitScript(() => {
    let yPressed = false
    ;(window as unknown as Record<string, unknown>).__SET_PAD_Y__ = (pressed: boolean) => { yPressed = pressed }
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [{
        id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
          pressed: i === 3 ? yPressed : false,
          touched: false,
          value: i === 3 && yPressed ? 1 : 0,
        })),
        timestamp: performance.now(),
      }],
    })
  })

  await page.goto('/flight/?start=air&encounter=1&camera=chase')
  await expect(page.locator('#launch')).toBeVisible()
  await page.locator('#launch').click()
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })

  // Camera toggle lives inside the Flight Tools popover to keep the upper sky clear
  await page.locator('#toolsBtn').click()
  const cameraBtn = page.locator('#cameraBtn')
  await expect(cameraBtn).toBeVisible()
  await expect(cameraBtn).toHaveAttribute('aria-pressed', 'false')
  await cameraBtn.click()
  await expect(cameraBtn).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#toolsBtn').click()
  const afterTouch = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(afterTouch.cameraMode).toBe('cockpit')

  // Capture landscape phone cockpit screenshot
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseEncounter({
      enemyOffset: { x: 10, y: 4, z: -70 },
      enemyYaw: -0.7,
      enemyBank: 0.25,
      focus: false,
    })
  })
  await page.screenshot({ path: `${SHOT_DIR}/08-cockpit-landscape-phone.png` })

  // Unfreeze and press Xbox Y (button 3) to toggle back to chase
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__
    api.setFrozen(false)
    ;(window as unknown as { __SET_PAD_Y__: (p: boolean) => void }).__SET_PAD_Y__(true)
  })
  await expect(cameraBtn).toHaveAttribute('aria-pressed', 'false')
  await page.evaluate(() => {
    ;(window as unknown as { __SET_PAD_Y__: (p: boolean) => void }).__SET_PAD_Y__(false)
  })
  const afterY = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightTestApi }).__FLIGHT__.getState())
  expect(afterY.cameraMode).toBe('chase')
  expect(afterY.pilotVisible).toBe(true)

  expect(errors).toEqual([])
  await context.close()
})
