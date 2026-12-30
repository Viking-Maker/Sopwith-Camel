import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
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
  smokeLevel: string
  destroyed: boolean
  outcome: string
  engineFailed: boolean
  wingDetached: string | null
  canFireGuns: boolean
  hitCount: number
}

interface DamageHudState {
  panelVisible: boolean
  status: string
  warnings: string[]
  gunHeat: string
  parts: Record<string, { value: string; state: string; tier: string }>
}

interface FlightState {
  mode: string
  cameraMode: string
  pilotVisible: boolean
  planeVisible: boolean
  overheated: boolean
  heat: number
  playerDamage: DamageSnapshot | null
  pilotPosture: { player: { tier: string; targetTier: string; effects: string; marksVisible: boolean } }
  damageHud: DamageHudState
  airfield: {
    aircraft: Array<{
      id: string
      location: { pilotId?: string; fieldId?: string }
      damage: DamageSnapshot
      availability: string
    }>
  }
  physicalSight: { active: boolean }
  render: { calls: number; triangles: number }
}

interface FlightApi {
  getState(): FlightState
  applyTestDamage(target: string, component: string, hits?: number): DamageSnapshot | null
  restoreTestDamage(
    target: string,
    patch: Partial<DamageSnapshot> & { condition?: Partial<Record<string, number>> },
  ): DamageSnapshot | null
  poseEncounter(options: {
    enemyOffset: { x: number; y: number; z: number }
    enemyYaw?: number
    enemyBank?: number
    playerHeading?: number
    focus?: boolean
  }): boolean
  setCameraMode(mode: 'chase' | 'cockpit', persist?: boolean): string
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean, render?: boolean): unknown
  setFrozen(value: boolean): void
}

const SHOT_DIR = 'docs/screenshots/d06'
const CHASE_POSE = { enemyOffset: { x: 8, y: 2, z: -62 }, enemyYaw: 2.2, enemyBank: 0.16 }
const COCKPIT_POSE = { enemyOffset: { x: 4.5, y: 2.4, z: -22 }, enemyYaw: 2.25, enemyBank: 0.12 }

const ALL_INTACT = {
  structure: 1, engine: 1, leftWing: 1, rightWing: 1, tail: 1, fuel: 1, guns: 1, pilot: 1,
}
const COMBINED = {
  structure: 0.67, engine: 0.66, leftWing: 0.55, rightWing: 0.86,
  tail: 0.5, fuel: 0.62, guns: 0.9, pilot: 0.52,
}
const COCKPIT_COMBINED = { ...COMBINED, tail: 0.22, pilot: 0.28 }

const api = (page: Page) => ({
  state: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState()),
  apply: (target: string, component: string, hits = 1) =>
    page.evaluate(([t, c, h]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .applyTestDamage(t as string, c as string, h as number), [target, component, hits]),
  restore: (patch: Partial<DamageSnapshot> & { condition?: Partial<Record<string, number>> }) =>
    page.evaluate(p => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .restoreTestDamage('player', p), patch),
  pose: (options: Parameters<FlightApi['poseEncounter']>[0]) =>
    page.evaluate(o => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.poseEncounter(o), options),
  camera: (mode: 'chase' | 'cockpit') =>
    page.evaluate(m => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setCameraMode(m, false), mode),
  step: (ticks: number, trigger = false, render = true) =>
    page.evaluate(([n, f, r]) => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
      .stepTicks(n as number, f as boolean, false, r as boolean), [ticks, trigger, render]),
  freeze: () => page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true)),
})

async function launch(page: Page, url = '/flight/?start=air&encounter=1') {
  await page.goto(url)
  await page.keyboard.press('Enter')
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 20000 })
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
}

async function pause(page: Page) {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeVisible()
}

async function resume(page: Page) {
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog')).toBeHidden()
}

async function selectPreset(page: Page, preset: 'Arcade' | 'Standard' | 'Immersive') {
  const open = page.locator('dialog[open]')
  if (!(await open.count())) await pause(page)
  await page.locator('.hud-options').getByRole('button', { name: preset, exact: true }).click()
  await resume(page)
}

async function warningKeys(page: Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#safetyWarnings .safety-warning'))
    .filter(el => !el.hidden).map(el => el.dataset.warning))
}

async function hudRects(page: Page) {
  return page.evaluate(() => {
    const ids = ['safetyWarnings', 'pause', 'toolsBtn', 'compass', 'airspeedDial', 'altimeterDial', 'throttleControl', 'gunCell']
    return Object.fromEntries(ids.map(id => {
      const el = document.getElementById(id)
      if (!el || el.hidden) return [id, null]
      const r = el.getBoundingClientRect()
      return [id, r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, right: r.right, bottom: r.bottom } : null]
    }))
  })
}

test('D06 default Standard retires the permanent panel, keeps Arcade optional, warnings and pause summary', async ({ page }) => {
  test.setTimeout(180000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.setViewportSize({ width: 1280, height: 720 })
  await launch(page)
  const flight = api(page)
  await flight.pose(CHASE_POSE)

  // Default Standard and Immersive start without the permanent silhouette/pilot bar.
  await expect(page.locator('#damagePlate')).toBeHidden()
  await expect(page.locator('#pilotHealthBar')).toBeHidden()
  await expect(page.locator('#safetyWarnings')).toBeHidden()
  await expect(page.locator('#warnings')).toHaveCount(0)
  await expect(page.locator('#compass')).toBeVisible()
  await expect(page.locator('footer')).toBeVisible()
  await expect(page.locator('#reticle')).toBeVisible()
  // Directional off-screen arrow remains available after the panel retirement.
  await flight.pose({ enemyOffset: { x: 0, y: 2, z: 240 }, enemyYaw: 0, enemyBank: 0 })
  await expect(page.locator('#enemyOffscreen')).toBeVisible()
  await flight.pose(CHASE_POSE)
  await page.screenshot({ path: `${SHOT_DIR}/01-standard-intact.png` })

  await flight.restore({
    condition: { ...COMBINED }, leakingFuel: true, onFire: false, smokeLevel: 'light',
    destroyed: false, outcome: 'none', wingDetached: null, canFireGuns: true, hitCount: 12,
  })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['pilot-wounded', 'fuel-leak'])
  const damaged = await flight.state()
  expect(damaged.damageHud).toMatchObject({
    panelVisible: false,
    status: 'Damaged',
    warnings: ['pilot-wounded', 'fuel-leak'],
    gunHeat: 'Ready',
  })
  expect(damaged.damageHud.parts.tail).toMatchObject({ value: '50%', state: 'Damaged', tier: 'damaged' })
  expect(damaged.damageHud.parts.pilot).toMatchObject({ value: '52%', state: 'Wounded', tier: 'damaged' })
  await expect(page.locator('#damagePlate')).toBeHidden()
  await expect(page.locator('#safetyWarnings')).toBeVisible()
  await expect(page.locator('#safetyWarnings')).toContainText('Pilot wounded')
  await expect(page.locator('#safetyWarnings')).toContainText('Fuel leak')
  await page.screenshot({ path: `${SHOT_DIR}/02-standard-damaged.png` })

  // Detailed condition summary is available on demand through Pause with keyboard/controller/touch.
  await page.locator('#pause').tap()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('#conditionSummary')).toBeVisible()
  await expect(page.locator('#conditionSummary')).toHaveAttribute('tabindex', '0')
  await expect(page.locator('#conditionStatus')).toHaveText('Damaged')
  await expect(page.locator('#conditionParts [data-part="tail"]')).toContainText('50%')
  await expect(page.locator('#conditionParts [data-part="tail"]')).toContainText('Damaged')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('Wounded')
  await expect(page.locator('#conditionParts [data-part="rightWing"]')).toContainText('86%')
  await expect(page.locator('#conditionParts [data-part="rightWing"]')).toContainText('Intact')
  await expect(page.locator('#conditionGunHeat')).toHaveText('Ready')
  await page.screenshot({ path: `${SHOT_DIR}/03-standard-pause-condition.png` })

  // Optional Arcade panel remains available and does not duplicate matching status text.
  await page.locator('.hud-options').getByRole('button', { name: 'Arcade', exact: true }).click()
  await resume(page)
  await expect(page.locator('#damagePlate')).toBeVisible()
  await expect(page.locator('#damageStatus')).toHaveText('Damaged')
  expect(await warningKeys(page)).toEqual(['pilot-wounded', 'fuel-leak'])
  await page.screenshot({ path: `${SHOT_DIR}/04-arcade-damaged.png` })

  await flight.restore({
    condition: { ...ALL_INTACT, fuel: 0.42, engine: 0.52, structure: 0.58, leftWing: 0.6, rightWing: 0.58, tail: 0.68, guns: 0.85, pilot: 0.58 },
    leakingFuel: true, onFire: true, smokeLevel: 'heavy', destroyed: false, outcome: 'none', wingDetached: null,
    canFireGuns: true, hitCount: 8,
  })
  await flight.pose(CHASE_POSE)
  await expect(page.locator('#damageStatus')).toHaveText('On fire')
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])

  await flight.restore({
    condition: { ...ALL_INTACT, engine: 0 }, leakingFuel: false, onFire: false, smokeLevel: 'heavy',
    destroyed: false, outcome: 'none', wingDetached: null, canFireGuns: true, hitCount: 6,
  })
  await flight.pose(CHASE_POSE)
  await expect(page.locator('#damageStatus')).toHaveText('Engine out')
  expect(await warningKeys(page)).toEqual([])

  // Standard removes the panel again; pause summary still reports the same condition.
  await selectPreset(page, 'Standard')
  await expect(page.locator('#damagePlate')).toBeHidden()
  await expect(page.locator('#damageStatus')).toHaveText('Engine out')
  await pause(page)
  await expect(page.locator('#conditionStatus')).toHaveText('Engine out')
  await resume(page)

  expect(errors).toEqual([])
})

test('D06 concise safety warnings cover fire, engine, pilot, leaks and disabled guns while overheat stays distinct', async ({ page }) => {
  test.setTimeout(180000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await launch(page)
  const flight = api(page)
  await flight.pose(CHASE_POSE)
  await expect(page.locator('#damagePlate')).toBeHidden()

  const state = (condition: Record<string, number>, flags: Partial<DamageSnapshot> = {}) =>
    flight.restore({
      condition: { ...ALL_INTACT, ...condition }, leakingFuel: false, onFire: false, smokeLevel: 'light',
      destroyed: false, outcome: 'none', wingDetached: null, canFireGuns: true, hitCount: 2, ...flags,
    })

  await state({ fuel: 0.6 }, { leakingFuel: true, hitCount: 2 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['fuel-leak'])
  expect((await flight.state()).damageHud.status).toBe('Damaged')
  await page.screenshot({ path: `${SHOT_DIR}/05-warning-fuel-leak.png` })

  await state({ fuel: 0.42 }, { leakingFuel: true, onFire: true, smokeLevel: 'heavy', hitCount: 5 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['fire'])
  await expect(page.locator('#safetyWarnings')).toContainText('Fire')
  await expect(page.locator('#safetyWarnings')).not.toContainText('Fuel leak')
  await page.screenshot({ path: `${SHOT_DIR}/06-warning-fire.png` })

  await state({ engine: 0 }, { smokeLevel: 'heavy', hitCount: 6 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['engine-failed'])
  await expect(page.locator('#safetyWarnings')).toContainText('Engine failed')
  await page.screenshot({ path: `${SHOT_DIR}/07-warning-engine-failed.png` })

  await state({ pilot: 0.52 }, { hitCount: 2 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])
  await page.screenshot({ path: `${SHOT_DIR}/08-warning-pilot-wounded.png` })

  await state({ pilot: 0.28 }, { hitCount: 3 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['pilot-critical'])
  await page.screenshot({ path: `${SHOT_DIR}/09-warning-pilot-critical.png` })

  await state({ guns: 0 }, { canFireGuns: false, hitCount: 4 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual(['guns-disabled'])
  expect((await flight.state()).damageHud.gunHeat).toBe('Ready')
  await page.screenshot({ path: `${SHOT_DIR}/10-warning-guns-disabled.png` })

  // Damaged guns are not called disabled/overheated; gun heat is a separate live state.
  await state({ guns: 0.6 }, { canFireGuns: true, hitCount: 3 })
  await flight.pose(CHASE_POSE)
  expect(await warningKeys(page)).toEqual([])
  const damagedGuns = await flight.state()
  expect(damagedGuns.damageHud.gunHeat).toBe('Ready')
  expect(damagedGuns.damageHud.parts.guns).toMatchObject({ value: '60%', state: 'Damaged' })
  await pause(page)
  await expect(page.locator('#conditionParts [data-part="guns"]')).toContainText('60%')
  await expect(page.locator('#conditionGunHeat')).toHaveText('Ready')
  await page.screenshot({ path: `${SHOT_DIR}/11-gun-damage-ready-pause.png` })
  await resume(page)
  await flight.pose({ enemyOffset: { x: 0, y: 5, z: -750 }, enemyYaw: 0, enemyBank: 0 })
  await flight.step(315, true)
  await flight.step(1, false)
  await flight.pose({ enemyOffset: { x: 0, y: 5, z: -750 }, enemyYaw: 0, enemyBank: 0 })
  const hot = await flight.state()
  expect(hot.overheated).toBe(true)
  await expect(page.locator('#gunState')).toHaveText(/Overheat|Cooling/)
  expect(hot.damageHud.gunHeat).toMatch(/Overheat|Cooling/)
  expect(await warningKeys(page)).not.toContain('guns-disabled')
  expect(hot.damageHud.parts.guns).toMatchObject({ value: '60%', state: 'Damaged' })
  await pause(page)
  await expect(page.locator('#conditionParts [data-part="guns"]')).toContainText('60%')
  await expect(page.locator('#conditionGunHeat')).toHaveText(/Overheat|Cooling/)
  await page.screenshot({ path: `${SHOT_DIR}/12-gun-damage-overheat-pause.png` })
  await resume(page)

  expect(errors).toEqual([])
})

test('D06 compares both cameras and every preset across phone, iPad and Xbox sizes without layout shifts', async ({ page }) => {
  test.setTimeout(300000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await launch(page)
  const flight = api(page)
  await flight.pose(CHASE_POSE)

  const damaged = {
    condition: { ...COCKPIT_COMBINED }, leakingFuel: true, onFire: false, smokeLevel: 'light',
    destroyed: false, outcome: 'none', wingDetached: null, canFireGuns: true, hitCount: 10,
  } as const

  // Warnings and removal never move the existing HUD layout.
  await flight.restore({ ...damaged, condition: { ...ALL_INTACT }, leakingFuel: false, hitCount: 0 })
  await flight.pose(CHASE_POSE)
  const intactRects = await hudRects(page)
  await flight.restore({ ...damaged })
  await flight.pose(CHASE_POSE)
  const damagedRects = await hudRects(page)
  for (const id of ['compass', 'airspeedDial', 'altimeterDial', 'throttleControl', 'gunCell', 'pause', 'toolsBtn']) {
    expect(damagedRects[id], `${id} did not shift`).toEqual(intactRects[id])
  }
  expect(damagedRects.safetyWarnings).not.toBeNull()
  expect(damagedRects.safetyWarnings!.right).toBeLessThan(damagedRects.pause!.x)

  const sizes = [
    { name: 'phone', width: 844, height: 390 },
    { name: 'ipad', width: 1024, height: 768 },
    { name: 'xbox', width: 1920, height: 1080 },
  ] as const
  const presets = ['Arcade', 'Standard', 'Immersive'] as const

  for (const preset of presets) {
    await selectPreset(page, preset)
    for (const camera of ['chase', 'cockpit'] as const) {
      await flight.camera(camera)
      await flight.pose(camera === 'cockpit' ? COCKPIT_POSE : CHASE_POSE)
      await flight.restore({ ...damaged })
      await flight.pose(camera === 'cockpit' ? COCKPIT_POSE : CHASE_POSE)
      const state = await flight.state()
      expect(state.cameraMode).toBe(camera)
      if (camera === 'cockpit') {
        expect(state.pilotVisible).toBe(false)
        expect(state.planeVisible).toBe(true)
      }
      // Critical pilot and tail information stays accessible in cockpit even though both are hidden.
      expect(state.damageHud.warnings).toEqual(['pilot-critical', 'fuel-leak'])
      expect(state.damageHud.parts.tail).toMatchObject({ value: '22%', state: 'Critical' })
      expect(state.damageHud.parts.pilot).toMatchObject({ value: '28%', state: 'Critical' })
      await expect(page.locator('#damagePlate')).toBeVisible({ visible: preset === 'Arcade' })
      await expect(page.locator('#safetyWarnings')).toBeVisible()
      if (preset !== 'Immersive') {
        await expect(page.locator('#compass')).toBeVisible()
        await expect(page.locator('footer')).toBeVisible()
        if (camera === 'chase') await expect(page.locator('#reticle')).toBeVisible()
      } else {
        await expect(page.locator('#compass')).toBeHidden()
        await expect(page.locator('footer')).toBeHidden()
        await expect(page.locator('#reticle')).toBeHidden()
      }
      if (camera === 'cockpit') expect(state.physicalSight.active).toBe(true)
      for (const size of sizes) {
        await page.setViewportSize({ width: size.width, height: size.height })
        // Let the resize event settle before redrawing a frozen test frame.
        await page.waitForTimeout(160)
        await flight.pose(camera === 'cockpit' ? COCKPIT_POSE : CHASE_POSE)
        await page.waitForTimeout(40)
        await flight.pose(camera === 'cockpit' ? COCKPIT_POSE : CHASE_POSE)
        const boxes = await hudRects(page)
        expect(boxes.safetyWarnings, `${preset} ${camera} ${size.name} warnings`).not.toBeNull()
        expect(boxes.safetyWarnings!.x, `${preset} ${camera} ${size.name} warnings inside phone width`)
          .toBeLessThan(size.width * 0.45)
        expect(boxes.safetyWarnings!.y, `${preset} ${camera} ${size.name} warnings inside height`)
          .toBeLessThan(size.height * 0.3)
        expect(boxes.pause, `${preset} ${camera} ${size.name} pause controls`).not.toBeNull()
        expect(boxes.safetyWarnings!.right, `${preset} ${camera} ${size.name} warning vs controls`)
          .toBeLessThan(boxes.pause!.x)
        await page.screenshot({ path: `${SHOT_DIR}/matrix-${preset.toLowerCase()}-${camera}-${size.name}.png` })
      }
      await page.setViewportSize({ width: 1280, height: 720 })
    }
  }

  // Pause summary remains readable on a phone in cockpit view.
  await selectPreset(page, 'Standard')
  await flight.camera('cockpit')
  await page.setViewportSize({ width: 844, height: 390 })
  await flight.pose(COCKPIT_POSE)
  await flight.restore({ ...damaged })
  await flight.pose(COCKPIT_POSE)
  await page.locator('#pause').tap()
  await expect(page.locator('#conditionSummary')).toBeVisible()
  await expect(page.locator('#conditionParts [data-part="tail"]')).toContainText('Critical')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('28%')
  await page.screenshot({ path: `${SHOT_DIR}/13-cockpit-pause-phone.png` })
  await resume(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(160)
  await flight.pose(COCKPIT_POSE)
  await page.locator('#pause').tap()
  await expect(page.locator('#conditionSummary')).toBeVisible()
  await expect(page.locator('#conditionParts [data-part="tail"]')).toContainText('Critical')
  await page.screenshot({ path: `${SHOT_DIR}/13b-cockpit-pause-phone-portrait.png` })
  await resume(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await flight.camera('chase')

  expect(errors).toEqual([])
})

test('D06 service repair, pilot treatment and aircraft switch preserve clean D06 state', async ({ page }) => {
  test.setTimeout(180000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?mode=airfield')
  const step = (ticks: number) => page.evaluate(n => {
    const flight = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    flight.setFrozen(true)
    flight.stepTicks(n as number)
    return flight.getState()
  }, ticks)
  await step(1120)
  await expect(page.getByRole('button', { name: 'Repair', exact: true })).toBeEnabled({ timeout: 45000 })

  const flight = api(page)
  await flight.apply('player', 'structure', 2)
  await flight.apply('player', 'pilot', 1)
  await step(1)
  await flight.restore({ leakingFuel: false, onFire: false, smokeLevel: 'light' })
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])
  await expect(page.locator('.workshop-actions')).toContainText('Repair')
  await expect(page.locator('.workshop-actions')).toContainText('Treat pilot')
  expect((await flight.state()).damageHud.parts.structure).toMatchObject({ state: 'Damaged' })
  await page.locator('#pause').tap()
  await expect(page.locator('#conditionParts [data-part="structure"]')).toContainText('Damaged')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('Wounded')
  await page.screenshot({ path: `${SHOT_DIR}/14-service-before-repair-pause.png` })
  await resume(page)

  await page.getByRole('button', { name: 'Repair', exact: true }).tap()
  await step(320)
  await expect(page.getByRole('button', { name: 'Treat pilot', exact: true })).toBeEnabled({ timeout: 15000 })
  await step(1)
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])
  expect((await flight.state()).damageHud.parts.structure).toMatchObject({ value: '100%', state: 'Intact' })
  await page.locator('#pause').tap()
  await expect(page.locator('#conditionParts [data-part="structure"]')).toContainText('100%')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('Wounded')
  await page.screenshot({ path: `${SHOT_DIR}/15-service-after-repair-pause.png` })
  await resume(page)

  await page.getByRole('button', { name: 'Treat pilot', exact: true }).tap()
  await step(620)
  await step(1)
  expect(await warningKeys(page)).toEqual([])
  expect((await flight.state()).damageHud.parts.pilot).toMatchObject({ value: '100%', state: 'Uninjured' })
  expect((await flight.state()).damageHud.status).toBe('Intact')

  // Wound the pilot again and transfer the same pilot to the spare airframe.
  await flight.apply('player', 'pilot', 2)
  await step(1)
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])
  await page.getByRole('button', { name: /Switch .*B6289/ }).tap()
  await step(200)
  await step(1)
  const switched = await flight.state()
  expect(switched.playerDamage!.aircraftId).toBe('B6289')
  expect(switched.playerDamage!.condition.pilot).toBeCloseTo(0.52, 2)
  expect(await warningKeys(page)).toEqual(['pilot-wounded'])
  expect(switched.damageHud.parts.pilot).toMatchObject({ value: '52%', state: 'Wounded' })
  await page.locator('#pause').tap()
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('52%')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('Wounded')
  await page.screenshot({ path: `${SHOT_DIR}/16-service-after-transfer-pause.png` })
  await resume(page)

  expect(errors).toEqual([])
})

test('D06 low detail and reduced/off injury effects keep warnings and pause condition readable', async ({ page }) => {
  test.setTimeout(180000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await launch(page)
  const flight = api(page)
  await flight.pose(CHASE_POSE)

  await pause(page)
  await page.locator('#quality').selectOption('low')
  await page.locator('#injuryEffects').selectOption('Reduced')
  await resume(page)
  await flight.restore({
    condition: { ...COMBINED, pilot: 0.52 }, leakingFuel: true, onFire: false, smokeLevel: 'light',
    destroyed: false, outcome: 'none', wingDetached: null, canFireGuns: true, hitCount: 7,
  })
  await flight.step(26, false, true)
  await flight.pose(CHASE_POSE)
  const reduced = await flight.state()
  expect(reduced.pilotPosture.player).toMatchObject({ tier: 'wounded', marksVisible: false })
  expect(reduced.damageHud.warnings).toEqual(['pilot-wounded', 'fuel-leak'])
  await expect(page.locator('#safetyWarnings')).toContainText('Pilot wounded')
  await page.screenshot({ path: `${SHOT_DIR}/17-low-detail-reduced-injury.png` })

  await pause(page)
  await page.locator('#injuryEffects').selectOption('Off')
  await expect(page.locator('#conditionParts [data-part="pilot"]')).toContainText('Wounded')
  await page.screenshot({ path: `${SHOT_DIR}/18-low-detail-injury-off-pause.png` })
  await resume(page)
  await flight.step(26, false, true)
  await flight.pose(CHASE_POSE)
  const off = await flight.state()
  expect(off.pilotPosture.player).toMatchObject({ effects: 'Off', targetTier: 'upright', marksVisible: false })
  expect(off.damageHud.warnings).toEqual(['pilot-wounded', 'fuel-leak'])
  expect(off.damageHud.parts.pilot).toMatchObject({ value: '52%', state: 'Wounded' })
  await page.screenshot({ path: `${SHOT_DIR}/19-low-detail-injury-off-warning-retained.png` })

  expect(errors).toEqual([])
})

test('D06 preserves orders, directional cues, sight and landing-aid controls in 2v2 patrol', async ({ page }) => {
  test.setTimeout(180000)
  mkdirSync(SHOT_DIR, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/flight/?mode=dogfight&difficulty=Regular')
  await expect(page.locator('#preflightLaunch')).toBeFocused({ timeout: 30000 })
  await page.locator('#pair').tap()
  await page.locator('#preflightLaunch').tap()
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(1, false))
  await expect(page.locator('#orders')).toBeVisible()
  await expect(page.locator('#compass')).toBeVisible()
  await expect(page.locator('#reticle')).toBeVisible()
  await expect(page.locator('#damagePlate')).toBeHidden()
  const flight = api(page)
  await flight.restore({ condition: { ...ALL_INTACT }, leakingFuel: false, onFire: false, hitCount: 0 })
  await pause(page)
  await expect(page.locator('#conditionSummary')).toBeVisible()
  await expect(page.locator('#conditionStatus')).toHaveText('Intact')
  await expect(page.locator('#conditionParts .condition-part')).toHaveCount(8)
  await resume(page)
  await page.locator('#toolsBtn').tap()
  await expect(page.locator('#toolsMenu')).toBeVisible()
  await expect(page.locator('#aid')).toBeVisible()
  await page.locator('#aid').tap()
  await expect(page.locator('#aidState')).toHaveText('On')
  await page.screenshot({ path: `${SHOT_DIR}/20-2v2-orders-and-aids-preserved.png` })
  expect(errors).toEqual([])
})
