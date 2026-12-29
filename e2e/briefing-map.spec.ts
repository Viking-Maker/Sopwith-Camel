import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const SHOT_DIR = 'docs/screenshots/ag15'
mkdirSync(SHOT_DIR, { recursive: true })

test.use({
  hasTouch: true,
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-webgl'],
  },
})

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
    id: solo ? 'ag15-solo-slot' : 'ag15-paired-slot',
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

async function seedCampaign(page: Page, record: SeedCampaign): Promise<void> {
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
}

async function readCampaigns(page: Page): Promise<SeedCampaign[]> {
  return page.evaluate(() => new Promise<SeedCampaign[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const req = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      req.onsuccess = () => { db.close(); resolve(req.result as SeedCampaign[]) }
      req.onerror = () => { db.close(); reject(req.error) }
    }
  }))
}

async function openMissionOrders(page: Page, record: SeedCampaign): Promise<void> {
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await seedCampaign(page, record)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await page.getByRole('button', { name: 'Mission Orders', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()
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

async function expectNoHorizontalOverflowAndControlsVisible(page: Page): Promise<void> {
  const launch = page.getByRole('button', { name: 'Launch', exact: true })
  const back = page.getByRole('button', { name: 'Back', exact: true })
  await expect(launch).toBeVisible()
  await expect(back).toBeVisible()
  await expect(launch).toBeInViewport({ ratio: 1 })
  await expect(back).toBeInViewport({ ratio: 1 })

  // Map must stay strictly read-only so focus stays on Launch / Back / paging
  await expect(
    page.locator('.briefing-map').locator('button, input, select, textarea, a, [tabindex], [role="button"]'),
  ).toHaveCount(0)

  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')!
    const briefing = document.querySelector<HTMLElement>('.patrol-briefing')!
    const map = document.querySelector<HTMLElement>('.briefing-map')!
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      paperScrollWidth: paper.scrollWidth,
      paperClientWidth: paper.clientWidth,
      briefingScrollWidth: briefing.scrollWidth,
      briefingClientWidth: briefing.clientWidth,
      mapRect: map.getBoundingClientRect(),
    }
  })

  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.paperScrollWidth).toBeLessThanOrEqual(metrics.paperClientWidth)
  expect(metrics.briefingScrollWidth).toBeLessThanOrEqual(metrics.briefingClientWidth)
  expect(metrics.mapRect.width).toBeGreaterThan(240)
  expect(metrics.mapRect.height).toBeGreaterThan(180)
}

test('switches among all three mission orders with accurate map geometry, orientation, scale and screenshots', async ({ page }) => {
  const seeded = makeCampaign(false)
  await openMissionOrders(page, seeded)

  // 1. Combat Patrol
  await page.getByRole('button', { name: 'Combat Patrol', exact: true }).click()
  await expect(page.locator('.patrol-briefing')).toHaveAttribute('data-patrol-type', 'paired')
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'patrol')
  await expect(page.locator('.briefing-map [data-feature="north-arrow"]')).toBeVisible()
  await expect(page.locator('.briefing-map [data-feature="scale-bar"]')).toHaveAttribute('data-scale-meters', '1000')
  await expect(page.locator('.briefing-map [data-feature="runway"]')).toBeVisible()
  await expect(page.locator('.briefing-map [data-feature="service-apron"]')).toBeVisible()
  await expect(page.locator('.briefing-map [data-feature="patrol-circle"]')).toBeVisible()
  await expect(page.locator('.briefing-map [data-feature="intercept-direction"]')).toHaveCount(0)
  await expect(page.locator('.briefing-map [data-feature="defence-perimeter"]')).toHaveCount(0)

  const patrolGeom = await page.evaluate(() => {
    const num = (selector: string, attr: string) =>
      Number(document.querySelector(selector)!.getAttribute(attr))
    return {
      runwayX: num('[data-feature="runway"]', 'x'),
      runwayY: num('[data-feature="runway"]', 'y'),
      runwayW: num('[data-feature="runway"]', 'width'),
      runwayH: num('[data-feature="runway"]', 'height'),
      apronX: num('[data-feature="service-apron"]', 'x'),
      apronW: num('[data-feature="service-apron"]', 'width'),
      patrolCx: num('[data-feature="patrol-circle"]', 'cx'),
      patrolCy: num('[data-feature="patrol-circle"]', 'cy'),
      patrolR: num('[data-feature="patrol-circle"]', 'r'),
    }
  })
  // Apron flush west of runway, patrol circle due north (smaller Y) at exact 300 m radius (60 SVG units)
  expect(patrolGeom.apronX + patrolGeom.apronW).toBeCloseTo(patrolGeom.runwayX, 2)
  expect(patrolGeom.patrolCx).toBeCloseTo(patrolGeom.runwayX + patrolGeom.runwayW / 2, 2)
  expect(patrolGeom.patrolCy).toBeLessThan(patrolGeom.runwayY)
  expect(patrolGeom.patrolR).toBe(60)
  await expectNoHorizontalOverflowAndControlsVisible(page)
  await page.screenshot({ path: `${SHOT_DIR}/01-patrol-1280x720.png` })

  // 2. Interception
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Interception', exact: true }).click()
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'intercept')
  await expect(page.locator('.briefing-map [data-feature="intercept-direction"]')).toHaveAttribute('data-schematic', 'true')
  await expect(page.locator('.briefing-map [data-feature="patrol-circle"]')).toHaveCount(0)
  await expect(page.locator('.briefing-map [data-feature="defence-perimeter"]')).toHaveCount(0)
  await expect(page.locator('[data-field="map-schematic-note"]')).toContainText('Schematic')
  await expectNoHorizontalOverflowAndControlsVisible(page)
  await page.screenshot({ path: `${SHOT_DIR}/02-intercept-1280x720.png` })

  // 3. Airfield Defence
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).click()
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'defence')
  await expect(page.locator('.briefing-map [data-feature="defence-perimeter"]')).toBeVisible()
  await expect(page.locator('.briefing-map [data-feature="patrol-circle"]')).toHaveCount(0)
  await expect(page.locator('.briefing-map [data-feature="intercept-direction"]')).toHaveCount(0)

  const defenceGeom = await page.evaluate(() => {
    const circle = document.querySelector('[data-feature="defence-perimeter"]')!
    return {
      cx: Number(circle.getAttribute('cx')),
      cy: Number(circle.getAttribute('cy')),
      r: Number(circle.getAttribute('r')),
    }
  })
  expect(defenceGeom).toEqual({ cx: 330, cy: 300, r: 200 })
  await expectNoHorizontalOverflowAndControlsVisible(page)
  await page.screenshot({ path: `${SHOT_DIR}/03-defence-1280x720.png` })

  // Clean return to HQ and verify save is untouched
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mission Orders', exact: true })).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('preserves solo briefing layout and fits portrait (390x844) and small landscape (844x390)', async ({ page }) => {
  const soloCampaign = makeCampaign(true)
  await openMissionOrders(page, soloCampaign)

  // Portrait phone 390x844 — Combat Patrol (solo)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Combat Patrol', exact: true }).click()
  await expect(page.locator('.patrol-briefing')).toHaveAttribute('data-patrol-type', 'solo')
  await expect(page.locator('[data-field="patrol-type"]')).toHaveText('Solo patrol')
  await expect(page.locator('[data-field="wingman"]')).toHaveCount(0)
  await expect(page.locator('.briefing-map')).toBeVisible()
  await expectNoHorizontalOverflowAndControlsVisible(page)
  await page.screenshot({ path: `${SHOT_DIR}/04-patrol-390x844.png` })

  // Small landscape 844x390 — Airfield Defence
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).click()
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'defence')
  await expectNoHorizontalOverflowAndControlsVisible(page)
  await page.screenshot({ path: `${SHOT_DIR}/05-defence-844x390.png` })
})

test('Xbox controller switches all three briefings with Launch focused and returns cleanly to HQ', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const seeded = makeCampaign(false)
  await openMissionOrders(page, seeded)

  // Focus starts on Combat Patrol
  await expect(page.getByRole('button', { name: 'Combat Patrol', exact: true })).toBeFocused()
  await pressPad(page, 0) // A -> open Combat Patrol
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'patrol')
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeFocused()

  await pressPad(page, 1) // B -> back to Mission Orders
  await expect(page.getByRole('button', { name: 'Combat Patrol', exact: true })).toBeFocused()
  await pressPad(page, 13) // D-pad down -> Interception
  await expect(page.getByRole('button', { name: 'Interception', exact: true })).toBeFocused()
  await pressPad(page, 0) // A -> open Interception
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'intercept')
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeFocused()

  await pressPad(page, 1) // B -> back to Mission Orders
  await pressPad(page, 13) // down -> Interception
  await pressPad(page, 13) // down -> Airfield Defence
  await expect(page.getByRole('button', { name: 'Airfield Defence', exact: true })).toBeFocused()
  await pressPad(page, 0) // A -> open Airfield Defence
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'defence')
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeFocused()

  // B -> Mission Orders -> B -> Squadron Headquarters with Mission Orders focused
  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()
  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mission Orders', exact: true })).toBeFocused()
})
