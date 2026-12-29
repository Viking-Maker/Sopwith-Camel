import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { AircraftDamageSnapshot } from '../src/flight/damage'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds13'
mkdirSync(SHOT_DIR, { recursive: true })

interface SeedPilot {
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
}

interface SeedAircraft {
  id: string
  model: 'camel'
  status: 'serviceable' | 'damaged' | 'lost'
  sorties: number
  fuel?: number
  stores?: number
  damage?: AircraftDamageSnapshot
}

interface SeedOutcome {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
  missionId?: string
  mission?: 'patrol' | 'intercept' | 'defence'
  objective?: 'completed' | 'failed' | 'withdrawn'
  health?: number
  replacementPilotId?: string
}

interface SeedCampaign {
  version: 1 | 2
  chapter: 1918
  id: string
  revision: number
  parentRevision: number | null
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: SeedPilot[]
  aircraft: SeedAircraft[]
  history: SeedOutcome[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
]
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew']

function makePilot(number: number, overrides: Partial<SeedPilot> = {}): SeedPilot {
  return {
    id: `P${number}`,
    name: `Pilot ${number}`,
    role: 'wingman',
    status: 'active',
    age: 20,
    rank: 'Second Lieutenant',
    victories: 0,
    sorties: 0,
    medals: [],
    posted: '1918-04-01',
    origin: ORIGINS[(number - 1) % ORIGINS.length]!,
    portrait: PORTRAITS[(number - 1) % PORTRAITS.length]!,
    ...overrides,
  }
}

function camel(
  id: string,
  status: SeedAircraft['status'] = 'serviceable',
  sorties = 0,
): SeedAircraft {
  return { id, model: 'camel', status, sorties }
}

function makeCampaign(id: string, aircraft: SeedAircraft[]): SeedCampaign {
  return {
    version: 1,
    chapter: 1918,
    id,
    revision: 1,
    parentRevision: null,
    seed: 12345,
    date: '1918-04-01',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      makePilot(1, { name: 'Arthur William Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
      makePilot(3, { name: 'Hugh Fraser Campbell' }),
      makePilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft,
    history: [],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function freshCampaign(): SeedCampaign {
  return makeCampaign('fresh-aircraft-slot', [
    camel('B7214'),
    camel('B7218'),
    camel('B7225'),
    camel('B7231'),
  ])
}

function mixedCampaign(): SeedCampaign {
  return makeCampaign('mixed-aircraft-slot', [
    camel('B7231', 'lost', 7),
    camel('B7218', 'damaged', 2),
    camel('B7214', 'serviceable', 5),
    camel('B7225', 'lost', 1),
    camel('B7221', 'damaged', 4),
    camel('B7219', 'serviceable', 0),
  ])
}

function unavailableCampaign(): SeedCampaign {
  return makeCampaign('unavailable-aircraft-slot', [
    camel('B7231', 'lost', 6),
    camel('B7218', 'damaged', 2),
    camel('B7214', 'damaged', 0),
    camel('B7225', 'lost', 3),
  ])
}

function duplicateModelCampaign(): SeedCampaign {
  return makeCampaign('duplicate-model-slot', [
    camel('B3889', 'serviceable', 2),
    camel('B6289', 'serviceable', 2),
    camel('B7214', 'damaged', 4),
    camel('B7225', 'lost', 2),
  ])
}

function longInventoryCampaign(): SeedCampaign {
  const aircraft: SeedAircraft[] = []
  for (let n = 0; n < 20; n++) {
    const status: SeedAircraft['status'] = n < 10 ? 'serviceable' : n < 16 ? 'damaged' : 'lost'
    aircraft.push(camel(`B${7100 + n}`, status, n))
  }
  return makeCampaign('long-aircraft-slot', aircraft)
}

function damageSnapshot(
  aircraftId: string,
  condition: Partial<AircraftDamageSnapshot['condition']> = {},
  overrides: Partial<AircraftDamageSnapshot> = {},
): AircraftDamageSnapshot {
  return {
    aircraftId,
    condition: {
      structure: 1,
      engine: 1,
      leftWing: 1,
      rightWing: 1,
      tail: 1,
      fuel: 1,
      guns: 1,
      pilot: 1,
      ...condition,
    },
    leakingFuel: false,
    onFire: false,
    fireIntensity: 0,
    smokeLevel: 'none',
    destroyed: false,
    outcome: 'none',
    engineFailed: false,
    wingDetached: null,
    propellerFactor: 1,
    canFireGuns: true,
    hitCount: 0,
    detachedPartsCount: 0,
    lastComponentHit: null,
    recentHitFlash: 0,
    repairAvailable: false,
    ...overrides,
  }
}

function astra18Campaign(): SeedCampaign {
  return {
    ...makeCampaign('astra18-aircraft-slot', [
      {
        ...camel('B7214', 'serviceable', 0),
        fuel: 0,
        stores: 0,
        damage: damageSnapshot('B7214'),
      },
      {
        ...camel('B7218', 'damaged', 2),
        fuel: 0.42,
        stores: 0.67,
        damage: damageSnapshot('B7218', { leftWing: 0.45 }, { hitCount: 2 }),
      },
      {
        ...camel('B7221', 'damaged', 3),
        fuel: 0.3,
        stores: 0.5,
        damage: damageSnapshot(
          'B7221',
          { structure: 0.5, engine: 0.8, rightWing: 0.2, pilot: 0.6 },
          { hitCount: 3 },
        ),
      },
      {
        ...camel('B7225', 'lost', 5),
        fuel: 0,
        stores: 0.25,
        damage: damageSnapshot(
          'B7225',
          { structure: 0, engine: 0, leftWing: 0, rightWing: 0.1, tail: 0.3, fuel: 0, guns: 0, pilot: 0 },
          {
            destroyed: true,
            outcome: 'structural-failure',
            wingDetached: 'left',
            leakingFuel: true,
            onFire: true,
            engineFailed: true,
            canFireGuns: false,
            hitCount: 9,
            detachedPartsCount: 1,
          },
        ),
      },
      {
        ...camel('B7231', 'serviceable', 4),
        fuel: 0.85,
        stores: 1,
        damage: damageSnapshot('B7231'),
      },
      // An untouched pre-Astra18 aircraft stays in a migrated v2 campaign.
      camel('B7240', 'serviceable', 1),
    ]),
    version: 2,
    revision: 2,
    parentRevision: 1,
    date: '1918-04-02',
    history: [
      {
        id: 'h1',
        date: '1918-04-01',
        missionId: 'm1',
        mission: 'patrol',
        objective: 'completed',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'serviceable',
        victories: 1,
        health: 1,
      },
    ],
  }
}

async function seedCampaigns(page: Page, records: SeedCampaign[]): Promise<void> {
  await page.evaluate(async entries => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sopwith-camel.campaigns', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('slots', 'readwrite')
        for (const entry of entries) tx.objectStore('slots').put(entry)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        tx.onabort = () => { db.close(); reject(tx.error) }
      }
    })
  }, records)
}

async function readCampaigns(page: Page): Promise<SeedCampaign[]> {
  return page.evaluate(() => new Promise<SeedCampaign[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => { db.close(); resolve(request.result as SeedCampaign[]) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

async function openSeededCampaign(page: Page, record: SeedCampaign): Promise<void> {
  await page.goto('/')
  await seedCampaigns(page, [record])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
}

async function installXboxPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{
      id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: sessionStorage.pad === String(i), value: Number(sessionStorage.pad === String(i)),
      })),
    }] })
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

async function expectReadOnly(board: Locator): Promise<void> {
  await expect(
    board.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')
    const board = document.querySelector<HTMLElement>('.aircraft-board')
    if (!paper || !board) throw new Error('Aircraft board is missing')
    const paperRect = paper.getBoundingClientRect()
    const boardRect = board.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      viewportHeight: root.clientHeight,
      documentScrollWidth: root.scrollWidth,
      documentScrollHeight: root.scrollHeight,
      bodyScrollWidth: document.body.scrollWidth,
      paper: {
        scrollWidth: paper.scrollWidth,
        clientWidth: paper.clientWidth,
        left: paperRect.left,
        right: paperRect.right,
        top: paperRect.top,
        bottom: paperRect.bottom,
      },
      board: {
        scrollWidth: board.scrollWidth,
        clientWidth: board.clientWidth,
        left: boardRect.left,
        right: boardRect.right,
      },
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.documentScrollHeight).toBeLessThanOrEqual(metrics.viewportHeight + 1)
  expect(metrics.paper.scrollWidth).toBeLessThanOrEqual(metrics.paper.clientWidth)
  expect(metrics.paper.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.paper.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
  expect(metrics.paper.top).toBeGreaterThanOrEqual(-1)
  expect(metrics.paper.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
  expect(metrics.board.scrollWidth).toBeLessThanOrEqual(metrics.board.clientWidth)
  expect(metrics.board.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.board.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

function record(page: Page, id: string): Locator {
  return page.locator(`.aircraft-board__record[data-aircraft-id="${id}"]`)
}

async function recordVisible(page: Page, id: string): Promise<boolean> {
  return record(page, id).evaluate(element => {
    const container = element.closest('.paper-body')!
    const entryRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const visibleTop = Math.max(entryRect.top, containerRect.top, 0)
    const visibleBottom = Math.min(entryRect.bottom, containerRect.bottom, innerHeight)
    // Detail-rich cards can be taller than the landscape viewport; reaching
    // the last record means a readable strip of that record is on screen.
    return visibleBottom - visibleTop >= Math.min(24, entryRect.height)
  })
}

async function scrollerAtBottom(page: Page): Promise<boolean> {
  return page.locator('.campaign-paper--aircraft > .paper-body').evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
}

test('fresh four-Camel stock shows totals, records and returns focus to Aircraft unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = freshCampaign()
  await openSeededCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await expect(rollButton).toBeFocused()
  expect(await page.locator('.campaign-paper > footer > button').allTextContents()).toEqual([
    'Squadron roll', 'Latest newspaper', 'Aircraft', 'Mission log', 'Mission Orders', 'Back',
  ])

  await aircraftButton.click()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(page.locator('.campaign-paper')).toHaveClass(/campaign-paper--aircraft/)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')
  await expect(page.locator('.campaign-paper > h2')).toHaveCount(0)
  await expect(board.getByRole('heading', { level: 2, name: 'Aircraft readiness' })).toBeVisible()
  await expect(board).toHaveAccessibleName('Aircraft readiness')
  await expect(board).toHaveAttribute('data-zero-ready', 'false')

  await expect(board.locator('.aircraft-board__total')).toHaveCount(3)
  await expect(board.locator('[data-total-value]')).toHaveText(['4', '0', '0'])
  await expect(board.locator('.aircraft-board__total-label')).toHaveText([
    'Serviceable', 'Damaged', 'Lost',
  ])
  expect(await board.locator('.aircraft-board__total .aircraft-board__shape').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-shape')))).toEqual([
    'circle', 'triangle', 'diamond',
  ])

  await expect(board.locator('.aircraft-board__group')).toHaveCount(1)
  await expect(board.locator('.aircraft-board__group')).toHaveAttribute('data-condition', 'serviceable')
  await expect(board.locator('.aircraft-board__group-title')).toHaveText(['Serviceable aircraft'])
  await expect(board.locator('[data-field="serviceable-count"]')).toHaveText('4 aircraft')

  await expect(board.locator('.aircraft-board__record')).toHaveCount(4)
  await expect(board.locator('[data-field="serial"]')).toHaveText([
    'B7214', 'B7218', 'B7225', 'B7231',
  ])
  await expect(board.locator('[data-field="model"]')).toHaveText([
    'Sopwith Camel F.1', 'Sopwith Camel F.1', 'Sopwith Camel F.1', 'Sopwith Camel F.1',
  ])
  await expect(board.locator('[data-field="condition"]')).toHaveText([
    'Serviceable', 'Serviceable', 'Serviceable', 'Serviceable',
  ])
  await expect(board.locator('[data-field="sorties"]')).toHaveText([
    '0 sorties', '0 sorties', '0 sorties', '0 sorties',
  ])
  for (const id of ['B7214', 'B7218', 'B7225', 'B7231']) {
    const item = record(page, id)
    await expect(item).toHaveAttribute('data-condition', 'serviceable')
    await expect(item.locator('.aircraft-board__shape')).toHaveAttribute('data-shape', 'circle')
    await expect(item.locator('.aircraft-board__shape')).toHaveAttribute('aria-hidden', 'true')
  }
  await expect(board.locator('[data-field="zero-ready"]')).toHaveCount(0)
  await expect(board.locator('[data-field="readiness-note"]')).toHaveText(
    'Recorded condition only. This board does not reserve aircraft or clear them for takeoff.',
  )
  // Legacy records must say the values are missing, never invent full health.
  await expect(board.locator('[data-field="fuel"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="stores"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="tank"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="guns"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="pilot"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="leftWing"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="rightWing"]')).toHaveText([
    'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded',
  ])
  await expect(board.locator('[data-field="summary-fuel"]').first()).toHaveText('Fuel Not recorded')
  await expect(board.locator('[data-field="summary-ammunition"]').first()).toHaveText('Ammunition Not recorded')
  await expect(board.locator('[data-field="summary-damage"]').first()).toHaveText('Damage not recorded')
  await expect(board.locator('[data-field="summary-pilot"]').first()).toHaveText('Pilot health Not recorded')
  await expect(board).not.toContainText('100%')
  await expectReadOnly(board)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/01-fresh-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  await expect(board).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])

  await aircraftButton.press('Enter')
  await expect(board).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('mixed inventory shows counts, condition-first order and readable fields without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = mixedCampaign()
  await openSeededCampaign(page, seeded)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.click()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board).toHaveAttribute('data-zero-ready', 'false')
  await expect(board.locator('[data-total-value]')).toHaveText(['2', '2', '2'])

  const expectedIds = ['B7214', 'B7219', 'B7218', 'B7221', 'B7231', 'B7225']
  await expect(board.locator('.aircraft-board__record')).toHaveCount(6)
  expect(await board.locator('.aircraft-board__record').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-aircraft-id')))).toEqual(expectedIds)
  await expect(board.locator('.aircraft-board__group-title')).toHaveText([
    'Serviceable aircraft', 'Damaged aircraft', 'Lost aircraft',
  ])
  await expect(board.locator('[data-field="serviceable-count"]')).toHaveText('2 aircraft')
  await expect(board.locator('[data-field="damaged-count"]')).toHaveText('2 aircraft')
  await expect(board.locator('[data-field="lost-count"]')).toHaveText('2 aircraft')

  const expected = [
    { id: 'B7214', condition: 'serviceable', label: 'Serviceable', shape: 'circle', sorties: '5 sorties' },
    { id: 'B7219', condition: 'serviceable', label: 'Serviceable', shape: 'circle', sorties: '0 sorties' },
    { id: 'B7218', condition: 'damaged', label: 'Damaged', shape: 'triangle', sorties: '2 sorties' },
    { id: 'B7221', condition: 'damaged', label: 'Damaged', shape: 'triangle', sorties: '4 sorties' },
    { id: 'B7231', condition: 'lost', label: 'Lost', shape: 'diamond', sorties: '7 sorties' },
    { id: 'B7225', condition: 'lost', label: 'Lost', shape: 'diamond', sorties: '1 sortie' },
  ]
  for (const item of expected) {
    const card = record(page, item.id)
    await expect(card).toHaveAttribute('data-condition', item.condition)
    await expect(card.locator('[data-field="serial"]')).toHaveText(item.id)
    await expect(card.locator('[data-field="model"]')).toHaveText('Sopwith Camel F.1')
    await expect(card.locator('[data-field="condition"]')).toHaveText(item.label)
    await expect(card.locator('.aircraft-board__shape')).toHaveAttribute('data-shape', item.shape)
    await expect(card.locator('[data-field="sorties"]')).toHaveText(item.sorties)
  }
  await expect(board.locator('[data-field="zero-ready"]')).toHaveCount(0)
  const colors = await page.evaluate(() => {
    const read = (id: string) => getComputedStyle(
      document.querySelector(`.aircraft-board__record[data-aircraft-id="${id}"]`)!,
    ).borderLeftColor
    return { serviceable: read('B7214'), damaged: read('B7218'), lost: read('B7231') }
  })
  expect(new Set(Object.values(colors)).size).toBe(3)
  await expectReadOnly(board)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/02-mixed-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])

  for (const viewport of [
    { width: 390, height: 844, shot: '03-mixed-390x844.png' },
    { width: 844, height: 390, shot: '04-mixed-844x390.png' },
  ]) {
    await page.setViewportSize(viewport)
    await openSeededCampaign(page, seeded)
    const touchAircraft = page.getByRole('button', { name: 'Aircraft', exact: true })
    await touchAircraft.tap()
    const touchBoard = page.locator('.aircraft-board')
    await expect(touchBoard).toBeVisible()
    await expect(touchBoard.locator('.aircraft-board__record')).toHaveCount(6)
    await expect(touchBoard.locator('[data-total-value]')).toHaveText(['2', '2', '2'])
    await expectReadOnly(touchBoard)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })

    const next = page.getByRole('button', { name: 'Next', exact: true })
    const previous = page.getByRole('button', { name: 'Previous', exact: true })
    if (await next.count() > 0) {
      await expect(previous).toBeDisabled()
      await expect(next).toBeEnabled()
      for (let step = 0; step < 40; step++) {
        if (await scrollerAtBottom(page)) break
        await next.tap()
      }
      await expect(next).toBeDisabled()
      await expect(previous).toBeEnabled()
      await expect(previous).toBeFocused()
    }
    expect(await recordVisible(page, 'B7225')).toBe(true)

    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
    await expect(touchAircraft).toBeFocused()
    expect(await readCampaigns(page)).toEqual([seeded])
  }
})

test('all-unavailable inventory shows a clear zero-ready message with text and shapes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = unavailableCampaign()
  await openSeededCampaign(page, seeded)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.click()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board).toHaveAttribute('data-zero-ready', 'true')
  await expect(board.locator('[data-total-value]')).toHaveText(['0', '2', '2'])
  await expect(board.locator('[data-field="zero-ready"]')).toBeVisible()
  await expect(board.locator('[data-field="zero-ready"]')).toHaveText(
    'No serviceable aircraft available.',
  )
  await expect(board.locator('.aircraft-board__group[data-condition="serviceable"]')).toHaveCount(0)
  await expect(board.locator('.aircraft-board__group-title')).toHaveText([
    'Damaged aircraft', 'Lost aircraft',
  ])
  await expect(board.locator('.aircraft-board__record')).toHaveCount(4)
  expect(await board.locator('.aircraft-board__record').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-aircraft-id')))).toEqual([
    'B7218', 'B7214', 'B7231', 'B7225',
  ])
  await expect(board.locator('[data-field="condition"]')).toHaveText([
    'Damaged', 'Damaged', 'Lost', 'Lost',
  ])
  await expect(record(page, 'B7218').locator('.aircraft-board__shape')).toHaveAttribute('data-shape', 'triangle')
  await expect(record(page, 'B7225').locator('.aircraft-board__shape')).toHaveAttribute('data-shape', 'diamond')
  await expect(board.locator('[data-field="readiness-note"]')).toContainText('does not reserve aircraft')
  await expectReadOnly(board)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/05-all-unavailable-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.setViewportSize({ width: 390, height: 844 })
  await openSeededCampaign(page, seeded)
  await page.getByRole('button', { name: 'Aircraft', exact: true }).tap()
  await expect(page.locator('.aircraft-board [data-field="zero-ready"]')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/06-all-unavailable-390x844.png` })
})

test('duplicate Camel models with distinct serials stay separate records with unchanged state', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = duplicateModelCampaign()
  await openSeededCampaign(page, seeded)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.click()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board.locator('[data-total-value]')).toHaveText(['2', '1', '1'])
  await expect(board.locator('.aircraft-board__record')).toHaveCount(4)
  await expect(board.locator('[data-field="serial"]')).toHaveText([
    'B3889', 'B6289', 'B7214', 'B7225',
  ])
  await expect(board.locator('[data-field="model"]')).toHaveText([
    'Sopwith Camel F.1', 'Sopwith Camel F.1', 'Sopwith Camel F.1', 'Sopwith Camel F.1',
  ])
  await expect(board.locator('[data-field="sorties"]')).toHaveText([
    '2 sorties', '2 sorties', '4 sorties', '2 sorties',
  ])
  const ids = await board.locator('.aircraft-board__record').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-aircraft-id')))
  expect(new Set(ids).size).toBe(4)
  expect(ids).toEqual(['B3889', 'B6289', 'B7214', 'B7225'])
  await expect(record(page, 'B3889')).toHaveAttribute('data-model', 'camel')
  await expect(record(page, 'B6289')).toHaveAttribute('data-model', 'camel')
  await expect(record(page, 'B3889').locator('[data-field="serial"]')).toHaveText('B3889')
  await expect(record(page, 'B6289').locator('[data-field="serial"]')).toHaveText('B6289')
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('a long inventory is paged by touch and keyboard with focus returning to Aircraft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = longInventoryCampaign()
  await openSeededCampaign(page, seeded)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.tap()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board.locator('.aircraft-board__record')).toHaveCount(20)
  await expect(board.locator('[data-total-value]')).toHaveText(['10', '6', '4'])
  await expect(board.locator('[data-field="serviceable-count"]')).toHaveText('10 aircraft')
  await expect(board.locator('[data-field="damaged-count"]')).toHaveText('6 aircraft')
  await expect(board.locator('[data-field="lost-count"]')).toHaveText('4 aircraft')

  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()
  expect(await scrollerAtBottom(page)).toBe(false)
  expect(await page.locator('.campaign-paper--aircraft > .paper-body').evaluate(element =>
    element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await recordVisible(page, 'B7119')).toBe(false)

  for (let step = 0; step < 60; step++) {
    if (await scrollerAtBottom(page)) break
    await next.tap()
  }
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  await expect(previous).toBeFocused()
  expect(await recordVisible(page, 'B7119')).toBe(true)
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])

  await aircraftButton.press('Enter')
  await expect(board).toBeVisible()
  await expect(next).toBeFocused()
  for (let step = 0; step < 60; step++) {
    if (await scrollerAtBottom(page)) break
    await page.keyboard.press('Enter')
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  const beforeUp = await page.locator('.campaign-paper--aircraft > .paper-body')
    .evaluate(element => element.scrollTop)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator('.campaign-paper--aircraft > .paper-body')
    .evaluate(element => element.scrollTop)).toBeLessThan(beforeUp)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('Xbox D-pad opens and pages the long board and B returns focus to Aircraft', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const seeded = longInventoryCampaign()
  await page.goto('/')
  await seedCampaigns(page, [seeded])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await expect(rollButton).toBeFocused()
  await pressPad(page, 13)
  await expect(newsButton).toBeFocused()
  await pressPad(page, 13)
  await expect(aircraftButton).toBeFocused()
  await pressPad(page, 0)

  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board.locator('.aircraft-board__record')).toHaveCount(20)
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()
  expect(await page.locator('.campaign-paper--aircraft > .paper-body').evaluate(element =>
    element.scrollHeight > element.clientHeight)).toBe(true)

  for (let step = 0; step < 80; step++) {
    if (await scrollerAtBottom(page)) break
    await pressPad(page, 0)
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  expect(await recordVisible(page, 'B7119')).toBe(true)

  const beforeUp = await page.locator('.campaign-paper--aircraft > .paper-body')
    .evaluate(element => element.scrollTop)
  await pressPad(page, 0)
  await expect.poll(() => page.locator('.campaign-paper--aircraft > .paper-body')
    .evaluate(element => element.scrollTop)).toBeLessThan(beforeUp)
  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('Astra18 supplies, wing damage and pilot health stay separate while legacy values remain unrecorded', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = astra18Campaign()
  await openSeededCampaign(page, seeded)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.click()
  const board = page.locator('.aircraft-board')
  await expect(board).toBeVisible()
  await expect(board.locator('[data-total-value]')).toHaveText(['3', '2', '1'])
  expect(await board.locator('.aircraft-board__record').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-aircraft-id')))).toEqual([
    'B7214', 'B7231', 'B7240', 'B7218', 'B7221', 'B7225',
  ])

  // Zero fuel and empty stores are recorded values, not missing data. Empty
  // guns stores do not mark intact guns as damaged.
  const zero = record(page, 'B7214')
  await expect(zero).toHaveAttribute('data-condition', 'serviceable')
  await expect(zero.locator('[data-field="fuel"]')).toHaveText('0%')
  await expect(zero.locator('[data-field="stores"]')).toHaveText('0%')
  await expect(zero.locator('[data-field="tank"]')).toHaveText('Intact (100%)')
  await expect(zero.locator('[data-field="guns"]')).toHaveText('Intact (100%)')
  await expect(zero.locator('[data-field="pilot"]')).toHaveText('Uninjured (100%)')
  await expect(zero.locator('[data-field="summary-fuel"]')).toHaveText('Fuel 0%')
  await expect(zero.locator('[data-field="summary-ammunition"]')).toHaveText('Ammunition 0%')
  await expect(zero.locator('[data-field="summary-damage"]')).toHaveText('No recorded damage')
  await expect(zero.locator('[data-field="summary-pilot"]')).toHaveText('Pilot health Uninjured (100%)')

  // Different wings are reported independently.
  const leftWing = record(page, 'B7218')
  await expect(leftWing).toHaveAttribute('data-condition', 'damaged')
  await expect(leftWing.locator('[data-field="fuel"]')).toHaveText('42%')
  await expect(leftWing.locator('[data-field="stores"]')).toHaveText('67%')
  await expect(leftWing.locator('[data-field="leftWing"]')).toHaveText('Damaged (45%)')
  await expect(leftWing.locator('[data-field="leftWing"]')).toHaveAttribute('data-state', 'damaged')
  await expect(leftWing.locator('[data-field="rightWing"]')).toHaveText('Intact (100%)')
  await expect(leftWing.locator('[data-field="rightWing"]')).toHaveAttribute('data-state', 'intact')
  await expect(leftWing.locator('[data-field="summary-damage"]')).toHaveText(
    'Damage: Left wing damaged (45%)',
  )

  const rightWing = record(page, 'B7221')
  await expect(rightWing).toHaveAttribute('data-condition', 'damaged')
  await expect(rightWing.locator('[data-field="structure"]')).toHaveText('Damaged (50%)')
  await expect(rightWing.locator('[data-field="engine"]')).toHaveText('Damaged (80%)')
  await expect(rightWing.locator('[data-field="leftWing"]')).toHaveText('Intact (100%)')
  await expect(rightWing.locator('[data-field="rightWing"]')).toHaveText('Critical (20%)')
  await expect(rightWing.locator('[data-field="rightWing"]')).toHaveAttribute('data-state', 'critical')
  await expect(rightWing.locator('[data-field="summary-damage"]')).toContainText(
    'Right wing critical (20%)',
  )
  await expect(rightWing.locator('[data-field="summary-damage"]')).not.toContainText('Left wing')
  await expect(rightWing.locator('[data-field="summary-damage"]')).not.toContainText('Pilot')
  await expect(rightWing.locator('[data-field="pilot"]')).toHaveText('Injured (60%)')
  await expect(rightWing.locator('[data-field="pilot"]')).toHaveAttribute('data-state', 'damaged')
  await expect(rightWing.locator('[data-field="summary-pilot"]')).toHaveText('Pilot health Injured (60%)')

  // A lost serial remains in the lost group even when its damage snapshot also
  // records destroyed components and a detached wing.
  const lost = record(page, 'B7225')
  await expect(lost).toHaveAttribute('data-condition', 'lost')
  await expect(board.locator('.aircraft-board__group[data-condition="lost"]')).toContainText('B7225')
  await expect(board.locator('.aircraft-board__group[data-condition="serviceable"]')).not.toContainText('B7225')
  await expect(lost.locator('[data-field="fuel"]')).toHaveText('0%')
  await expect(lost.locator('[data-field="stores"]')).toHaveText('25%')
  await expect(lost.locator('[data-field="leftWing"]')).toHaveText('Detached')
  await expect(lost.locator('[data-field="rightWing"]')).toHaveText('Critical (10%)')
  await expect(lost.locator('[data-field="pilot"]')).toHaveText('Injured (0%)')
  await expect(lost.locator('[data-field="summary-damage"]')).toContainText('Airframe lost;')
  await expect(lost.locator('[data-field="summary-damage"]')).toContainText('Left wing detached')
  await expect(lost.locator('[data-field="summary-damage"]')).toHaveAttribute('data-state', 'lost')
  await expect(lost.locator('[data-field="summary-pilot"]')).toHaveText('Pilot health Injured (0%)')

  // An untouched aircraft in the migrated campaign has no Astra18 values and
  // must not display invented full-health or full-ammunition measurements.
  const missing = record(page, 'B7240')
  await expect(missing).toHaveAttribute('data-condition', 'serviceable')
  await expect(missing.locator('[data-field="fuel"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="stores"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="tank"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="guns"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="pilot"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="summary-damage"]')).toHaveText('Damage not recorded')
  await expect(missing.locator('[data-field="summary-pilot"]')).toHaveText('Pilot health Not recorded')
  await expect(missing).not.toContainText('100%')
  await expect(missing).not.toContainText('0%')

  const full = record(page, 'B7231')
  await expect(full.locator('[data-field="fuel"]')).toHaveText('85%')
  await expect(full.locator('[data-field="stores"]')).toHaveText('100%')
  await expect(full.locator('[data-field="summary-damage"]')).toHaveText('No recorded damage')

  await expectReadOnly(board)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/07-supplies-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(aircraftButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])

  for (const viewport of [
    { width: 390, height: 844, shot: '08-supplies-390x844.png' },
    { width: 844, height: 390, shot: '09-supplies-844x390.png' },
  ]) {
    await page.setViewportSize(viewport)
    await openSeededCampaign(page, seeded)
    const touchAircraft = page.getByRole('button', { name: 'Aircraft', exact: true })
    await touchAircraft.tap()
    const touchBoard = page.locator('.aircraft-board')
    await expect(touchBoard).toBeVisible()
    await expect(touchBoard.locator('[data-total-value]')).toHaveText(['3', '2', '1'])
    await expect(record(page, 'B7214').locator('[data-field="summary-ammunition"]')).toHaveText(
      'Ammunition 0%',
    )
    await expect(record(page, 'B7221').locator('[data-field="rightWing"]')).toHaveText('Critical (20%)')
    await expect(record(page, 'B7240').locator('[data-field="summary-fuel"]')).toHaveText(
      'Fuel Not recorded',
    )
    await expectReadOnly(touchBoard)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })
    expect(await readCampaigns(page)).toEqual([seeded])

    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
    await expect(touchAircraft).toBeFocused()
    expect(await readCampaigns(page)).toEqual([seeded])
  }
})
