import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const SHOT_DIR = 'docs/screenshots/ag16'
mkdirSync(SHOT_DIR, { recursive: true })

test.use({
  hasTouch: true,
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  },
})

interface FlightState {
  mode: string
  grounded: boolean
  shotsFired: number
  cameraMode: string
  objective?: string
  position: { x: number; y: number; z: number }
  team?: {
    tick: number
    planes: Record<string, { id: string; position: number[]; damage: { destroyed: boolean } }>
  }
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
  getState(): FlightState
}

interface SeedCampaign {
  version: 1
  chapter: 1918
  id: string
  revision: number
  parentRevision: number | null
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: Array<{
    id: string
    name: string
    role: 'player' | 'wingman'
    status: 'active' | 'killed' | 'captured'
    age: number
    rank: string
    victories: number
    sorties: number
    medals: string[]
    posted: string
    origin: string
    portrait: string
  }>
  aircraft: Array<{
    id: string
    model: 'camel'
    status: 'serviceable' | 'damaged' | 'lost'
    sorties: number
  }>
  history: unknown[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

function makeCampaign(solo: boolean): SeedCampaign {
  return {
    version: 1,
    chapter: 1918,
    id: solo ? 'ag16-solo-slot' : 'ag16-paired-slot',
    revision: 1,
    parentRevision: null,
    seed: 191804,
    date: '1918-04-03',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      {
        id: 'P1',
        name: 'Arthur William Bigglesworth',
        role: 'player',
        status: 'active',
        age: 21,
        rank: 'Second Lieutenant',
        victories: 2,
        sorties: 4,
        medals: [],
        posted: '1918-04-01',
        origin: 'England',
        portrait: 'alder',
      },
      ...(solo
        ? []
        : [
            {
              id: 'P2',
              name: 'Hugh Fraser Campbell',
              role: 'wingman' as const,
              status: 'active' as const,
              age: 23,
              rank: 'Second Lieutenant',
              victories: 1,
              sorties: 3,
              medals: [],
              posted: '1918-04-01',
              origin: 'Canada',
              portrait: 'cedar',
            },
          ]),
    ],
    aircraft: solo
      ? [{ id: 'B7214', model: 'camel', status: 'serviceable', sorties: 2 }]
      : [
          { id: 'B7214', model: 'camel', status: 'serviceable', sorties: 2 },
          { id: 'B7218', model: 'camel', status: 'serviceable', sorties: 1 },
        ],
    history: [],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

async function seedAndLaunchCampaign(
  page: Page,
  record: SeedCampaign,
  missionName: 'Combat Patrol' | 'Interception' | 'Airfield Defence',
): Promise<void> {
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await page.evaluate(async entry => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sopwith-camel.campaigns', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('slots', 'readwrite')
        tx.objectStore('slots').clear()
        tx.objectStore('slots').put(entry)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        tx.onabort = () => { db.close(); reject(tx.error) }
      }
    })
  }, record)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await page.getByRole('button', { name: 'Mission Orders', exact: true }).click()
  await page.getByRole('button', { name: missionName, exact: true }).click()
  await page.getByRole('button', { name: 'Launch', exact: true }).click()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
  // Start engines
  await page.keyboard.press('Enter')
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.stepTicks(2))
}

async function getFlightState(page: Page): Promise<FlightState> {
  return page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
}

async function expectMapLayoutHealthy(page: Page): Promise<void> {
  const closeBtn = page.locator('#closeTacticalMap')
  await expect(closeBtn).toBeVisible()
  await expect(closeBtn).toBeInViewport({ ratio: 1 })
  const metrics = await page.evaluate(() => {
    const sheet = document.getElementById('tacticalMapView')!
    const svg = document.querySelector('#tacticalMapBody svg')!
    const svgRect = svg.getBoundingClientRect()
    return {
      viewportWidth: document.documentElement.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      sheetScrollWidth: sheet.scrollWidth,
      sheetClientWidth: sheet.clientWidth,
      svgWidth: svgRect.width,
      svgHeight: svgRect.height,
    }
  })
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.sheetScrollWidth).toBeLessThanOrEqual(metrics.sheetClientWidth + 1)
  expect(metrics.svgWidth).toBeGreaterThan(200)
  expect(metrics.svgHeight).toBeGreaterThan(160)
}

async function installXboxPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{
        id: 'Xbox',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
          pressed: sessionStorage.pad === String(i),
          value: Number(sessionStorage.pad === String(i)),
        })),
      }],
    })
  })
}

async function pressPad(page: Page, button: number): Promise<void> {
  await page.evaluate(async index => {
    for (const n of [index, -1]) {
      sessionStorage.pad = String(n)
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    }
  }, button)
}

test('shows Tactical map button in Free Flight and hides it in Quick Dogfight', async ({ page }) => {
  await page.goto('/flight/')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))
  await page.keyboard.press('Enter')
  await page.keyboard.press('KeyP')
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#tacticalMapBtn')).toBeVisible()

  await page.goto('/flight/?mode=dogfight')
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.locator('#preflightLaunch').click()
  await page.keyboard.press('KeyP')
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#tacticalMapBtn')).toBeHidden()
})

test('Combat Patrol tactical map shows live player, No. 2, patrol circle, freezes timers, and captures all 4 viewports', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await seedAndLaunchCampaign(page, makeCampaign(false), 'Combat Patrol')

  // Clear-sky HUD check while flying: tactical map dialog is closed and absent
  await expect(page.locator('#tacticalMapView')).not.toBeVisible()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveCount(0)

  // Pause via P key and open Tactical map
  await page.keyboard.press('KeyP')
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#tacticalMapBtn')).toBeVisible()

  const stateBefore = await getFlightState(page)
  await page.locator('#tacticalMapBtn').tap()
  await expect(page.locator('#tacticalMapView')).toBeVisible()
  await expect(page.locator('#closeTacticalMap')).toBeFocused()
  await expect(page.locator('.tactical-map-kicker')).toHaveText('Royal Air Force · Flight Paused')
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-mission', 'patrol')
  await expect(page.locator('#tacticalMapBody [data-feature="north-arrow"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="scale-bar"]')).toHaveAttribute('data-scale-meters', '1000')
  await expect(page.locator('#tacticalMapBody [data-feature="runway"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="service-apron"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="patrol-circle"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="wingman-marker"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-field="wingman-status"]')).toContainText('Taxiing')

  // Unfreeze rAF briefly while map is open and verify tick/position stay completely frozen
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(false))
  await page.waitForTimeout(800)
  const stateDuring = await getFlightState(page)
  expect(stateDuring.mode).toBe('paused')
  expect(stateDuring.team!.tick).toBe(stateBefore.team!.tick)
  expect(stateDuring.position.z).toBeCloseTo(stateBefore.position.z, 3)

  // Screenshots and layout checks across all 4 required viewports
  for (const [width, height, filename] of [
    [1280, 720, '01-patrol-1280x720.png'],
    [1024, 768, '02-patrol-1024x768.png'],
    [844, 390, '03-patrol-844x390.png'],
    [390, 844, '04-patrol-390x844.png'],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expectMapLayoutHealthy(page)
    await page.screenshot({ path: `${SHOT_DIR}/${filename}` })
  }

  // Close with Escape back to Pause with focus restored to #tacticalMapBtn
  await page.keyboard.press('Escape')
  await expect(page.locator('#tacticalMapView')).not.toBeVisible()
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#tacticalMapBtn')).toBeFocused()
  expect(errors).toEqual([])
})

test('Interception hides unspotted Dr.I 1 at takeoff and identifies it once spotted', async ({ page }) => {
  await seedAndLaunchCampaign(page, makeCampaign(false), 'Interception')

  // At takeoff (z=210 vs Dr.I 1 at z=-1200, distance ~1432m > 1250m sight), Dr.I 1 must NOT be shown
  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveAttribute('data-mission', 'intercept')
  await expect(page.locator('#tacticalMapBody [data-feature="intercept-direction"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-contact="dr1-1"]')).toHaveCount(0)
  await expect(page.locator('#tacticalMapBody [data-field="hostiles-status"]')).toHaveText('None in sight')
  await page.screenshot({ path: `${SHOT_DIR}/05-intercept-unspotted-1280x720.png` })

  // Return to Pause, resume, fly north within sight range, step 1 tick so refreshContacts() spots Dr.I 1
  await page.locator('#closeTacticalMap').click()
  await expect(page.locator('#tacticalMapBtn')).toBeFocused()
  await page.locator('#resume').click()
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 0, y: 220, z: -420 }, yaw: 0, speed: 40 })
    api.stepTicks(1)
  })

  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody [data-contact="dr1-1"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-contact="dr1-1"]')).toHaveAttribute('data-intercept-target', 'true')
  await expect(page.locator('#tacticalMapBody [data-feature="intercept-direction"]')).toHaveCount(0)
  await expect(page.locator('#tacticalMapBody [data-field="hostiles-status"]')).toContainText('Dr.I 1')
  await expect(page.locator('#tacticalMapBody [data-field="mission-status"]')).toContainText('Dr.I 1 spotted')
  await page.screenshot({ path: `${SHOT_DIR}/06-intercept-spotted-1280x720.png` })
})

test('Airfield Defence perimeter, return-to-base guidance after withdraw, and multiple opens with updated pose', async ({ page }) => {
  await seedAndLaunchCampaign(page, makeCampaign(false), 'Airfield Defence')

  // Pose airborne heading east so we verify heading + updated pose across multiple opens
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.poseFlight({ position: { x: 250, y: 180, z: 120 }, yaw: -Math.PI / 2, speed: 42 })
    api.stepTicks(2)
  })

  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody [data-feature="defence-perimeter"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toHaveAttribute('data-heading', '90')
  await expect(page.locator('#tacticalMapBody [data-feature="return-guidance"]')).toHaveCount(0)
  const initialStatus = await page.locator('#tacticalMapBody [data-field="mission-status"]').textContent()
  await expect(page.locator('#tacticalMapBody [data-field="mission-status"]')).toContainText('Hold 1 km perimeter')

  // Verify timer stays frozen while open
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(false))
  await page.waitForTimeout(700)
  expect(await page.locator('#tacticalMapBody [data-field="mission-status"]').textContent()).toBe(initialStatus)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(true))

  // Close, withdraw via Pause button (resolves objective), reposition north and reopen
  await page.keyboard.press('Escape')
  await expect(page.locator('#tacticalMapBtn')).toBeFocused()
  await page.locator('#restart').click() // Withdraw to Vert Galant
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: -180, y: 200, z: -550 }, yaw: Math.PI, speed: 40 })
    api.stepTicks(2)
  })
  expect((await getFlightState(page)).objective).toBe('withdrawn')

  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody .tactical-map')).toHaveCount(1)
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toHaveAttribute('data-heading', '180')
  await expect(page.locator('#tacticalMapBody [data-feature="return-guidance"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-feature="return-line"]')).toBeVisible()
  await expect(page.locator('#tacticalMapBody [data-field="mission-status"]')).toContainText('Withdrawn')
  await expect(page.locator('#tacticalMapBody [data-field="mission-status"]')).toContainText('Return')
  await page.screenshot({ path: `${SHOT_DIR}/07-defence-return-1280x720.png` })
})

test('solo campaign handles missing wingman cleanly without ghost marker', async ({ page }) => {
  await seedAndLaunchCampaign(page, makeCampaign(true), 'Combat Patrol')
  await page.keyboard.press('KeyP')
  await page.locator('#tacticalMapBtn').click()
  await expect(page.locator('#tacticalMapBody [data-feature="wingman-marker"]')).toHaveCount(0)
  await expect(page.locator('#tacticalMapBody [data-field="wingman-status"]')).toHaveText('Solo flight')
  await expect(page.locator('#tacticalMapBody [data-feature="player-marker"]')).toBeVisible()
})

test('controller A/B and D-pad navigate Pause -> Tactical map -> Pause -> Resume without stray shot or losing cockpit preset', async ({ page }) => {
  await installXboxPad(page)
  await seedAndLaunchCampaign(page, makeCampaign(false), 'Combat Patrol')

  // Switch to cockpit view before opening the map to verify preset preservation
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi & { setCameraMode(m: string, persist?: boolean): string } }).__FLIGHT__
    api.setCameraMode('cockpit', true)
  })
  expect((await getFlightState(page)).cameraMode).toBe('cockpit')

  // Unfreeze so the real rAF loop processes our simulated Xbox gamepad presses
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.setFrozen(false))
  await page.keyboard.press('KeyP')
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#resume')).toBeFocused()

  // Wait for controller session arming (neutral frame)
  await page.evaluate(async () => {
    sessionStorage.pad = '-1'
    await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  })

  // D-pad down twice: Resume -> Withdraw -> Tactical map
  await pressPad(page, 13)
  await pressPad(page, 13)
  await expect(page.locator('#tacticalMapBtn')).toBeFocused()

  // Press A to open Tactical map
  await pressPad(page, 0)
  await expect(page.locator('#tacticalMapView')).toBeVisible()
  await expect(page.locator('#closeTacticalMap')).toBeFocused()

  // D-pad down inside map keeps it open and never moves flight
  const tickOpen = (await getFlightState(page)).team!.tick
  await pressPad(page, 13)
  await expect(page.locator('#tacticalMapView')).toBeVisible()
  expect((await getFlightState(page)).team!.tick).toBe(tickOpen)

  // Press B to close Tactical map back to Pause (must stay paused!)
  await pressPad(page, 1)
  await expect(page.locator('#tacticalMapView')).not.toBeVisible()
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#tacticalMapBtn')).toBeFocused()

  // Resume with held F key to confirm no stray shot or wingman order fires on resume
  const shotsBefore = (await getFlightState(page)).shotsFired
  await page.keyboard.down('KeyF')
  await page.locator('#resume').click()
  await expect(page.locator('dialog')).not.toBeVisible()
  await page.waitForTimeout(200)
  await page.keyboard.up('KeyF')

  const after = await getFlightState(page)
  expect(after.shotsFired).toBe(shotsBefore)
  expect(after.cameraMode).toBe('cockpit')
  await expect(page.locator('#signals')).toBeHidden()
})
