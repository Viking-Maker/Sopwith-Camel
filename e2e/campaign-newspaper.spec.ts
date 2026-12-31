import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds25'
mkdirSync(SHOT_DIR, { recursive: true })

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
]
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew']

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
  health?: number
  posted: string
  origin: string
  portrait: string
}

interface SeedAircraft {
  id: string
  model: 'camel'
  status: 'serviceable' | 'damaged' | 'lost'
  sorties: number
}

interface SeedHistory {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
  health: number
  missionId: string
  mission: 'patrol' | 'intercept' | 'defence'
  objective: 'completed' | 'failed' | 'withdrawn'
  replacementPilotId?: string
}

interface SeedTurn {
  missionId: string
  mission: 'patrol' | 'intercept' | 'defence'
  objective: 'completed' | 'failed' | 'withdrawn'
  failureReason?: string
  startControl: number
  endControl: number
  controlChangeRequested: number
  enemySupply: 'delivered' | 'denied' | 'unchanged'
  startStage: number
  endStage: number
  emergencySerial?: string
}

interface SeedCampaign {
  version: 1 | 3
  chapter: 1918
  id: string
  revision: number
  parentRevision: number | null
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: SeedPilot[]
  aircraft: SeedAircraft[]
  history: SeedHistory[]
  sectorTurns?: SeedTurn[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

function makePilot(number: number, overrides: Partial<SeedPilot> = {}): SeedPilot {
  return {
    id: `P${number}`,
    name: `Pilot ${number}`,
    role: 'wingman',
    status: 'active',
    age: 20,
    rank: 'Second Lieutenant',
    victories: 0,
    sorties: 1,
    medals: [],
    health: 1,
    posted: '1918-04-01',
    origin: ORIGINS[(number - 1) % ORIGINS.length]!,
    portrait: PORTRAITS[(number - 1) % PORTRAITS.length]!,
    ...overrides,
  }
}

function makeAircraft(
  id: string,
  status: SeedAircraft['status'] = 'serviceable',
  sorties = 0,
): SeedAircraft {
  return { id, model: 'camel', status, sorties }
}

function victoryCampaign(): SeedCampaign {
  return {
    version: 3,
    chapter: 1918,
    id: 'ds25-victory-edition',
    revision: 3,
    parentRevision: 2,
    seed: 12345,
    date: '1918-04-05',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      makePilot(1, {
        name: 'Arthur William Bigglesworth', role: 'player', status: 'active',
        health: 0.9, victories: 2, sorties: 2,
      }),
      makePilot(2, { name: 'Hugh Fraser Campbell', health: 1, sorties: 2 }),
      makePilot(3, { name: 'Arjan Singh Chand' }),
      makePilot(4, { name: 'Pieter Jacobus Botha' }),
    ],
    aircraft: [
      makeAircraft('B7214', 'serviceable', 2),
      makeAircraft('B7218', 'serviceable', 2),
      makeAircraft('B7225', 'damaged', 1),
      makeAircraft('B7231', 'serviceable', 1),
    ],
    history: [
      {
        id: 'mission-1-defence-P1', date: '1918-04-03', pilotId: 'P1', aircraftId: 'B7225',
        fate: 'returned', condition: 'damaged', victories: 0, health: 0.9,
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
      },
      {
        id: 'mission-1-defence-P2', date: '1918-04-03', pilotId: 'P2', aircraftId: 'B7231',
        fate: 'returned', condition: 'serviceable', victories: 0, health: 1,
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
      },
      {
        id: 'mission-2-intercept-P1', date: '1918-04-04', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 2, health: 0.9,
        missionId: 'mission-2-intercept', mission: 'intercept', objective: 'completed',
      },
      {
        id: 'mission-2-intercept-P2', date: '1918-04-04', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'returned', condition: 'serviceable', victories: 0, health: 1,
        missionId: 'mission-2-intercept', mission: 'intercept', objective: 'completed',
      },
    ],
    sectorTurns: [
      {
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
        failureReason: 'Left the 1 km defence perimeter',
        startControl: 50, endControl: 35, controlChangeRequested: -15,
        enemySupply: 'delivered', startStage: 0, endStage: 1,
      },
      {
        missionId: 'mission-2-intercept', mission: 'intercept', objective: 'completed',
        startControl: 35, endControl: 40, controlChangeRequested: 5,
        enemySupply: 'denied', startStage: 1, endStage: 0,
      },
    ],
    battlefield: { sector: 'Picardy', control: 40, home: 'Vert Galant', operational: true },
  }
}

function setbackCampaign(): SeedCampaign {
  return {
    version: 3,
    chapter: 1918,
    id: 'ds25-setback-edition',
    revision: 2,
    parentRevision: 1,
    seed: 24680,
    date: '1918-04-04',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      makePilot(1, {
        name: 'Arthur William Bigglesworth', role: 'player', status: 'active',
        health: 0.8, victories: 1, sorties: 1,
      }),
      makePilot(2, {
        name: 'Ren\u00e9 Paul Fonck', status: 'killed', health: 0, sorties: 1,
      }),
      makePilot(3, { name: 'Hugh Fraser Campbell' }),
      makePilot(4, { name: 'Arjan Singh Chand' }),
      makePilot(5, {
        name: 'Edward George Pearce', status: 'active', posted: '1918-04-04',
      }),
    ],
    aircraft: [
      makeAircraft('B7214', 'serviceable', 1),
      makeAircraft('B7218', 'lost', 1),
      makeAircraft('B7225', 'serviceable', 0),
      makeAircraft('B7231', 'serviceable', 0),
    ],
    history: [
      {
        id: 'mission-1-defence-P1', date: '1918-04-03', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 1, health: 0.8,
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
      },
      {
        id: 'mission-1-defence-P2', date: '1918-04-03', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'killed', condition: 'lost', victories: 0, health: 0,
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
        replacementPilotId: 'P5',
      },
    ],
    sectorTurns: [
      {
        missionId: 'mission-1-defence', mission: 'defence', objective: 'failed',
        failureReason: 'Left the 1 km defence perimeter',
        startControl: 50, endControl: 35, controlChangeRequested: -15,
        enemySupply: 'delivered', startStage: 0, endStage: 1,
      },
    ],
    battlefield: { sector: 'Picardy', control: 35, home: 'Vert Galant', operational: true },
  }
}

function quietCampaign(): SeedCampaign {
  return {
    version: 1,
    chapter: 1918,
    id: 'ds25-quiet-edition',
    revision: 1,
    parentRevision: null,
    seed: 13579,
    date: '1918-04-01',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      makePilot(1, {
        name: 'Arthur William Bigglesworth', role: 'player', posted: '1918-04-01',
      }),
      makePilot(2, { name: 'Ren\u00e9 Paul Fonck' }),
      makePilot(3, { name: 'Hugh Fraser Campbell' }),
      makePilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: [
      makeAircraft('B7214'),
      makeAircraft('B7218'),
      makeAircraft('B7225'),
      makeAircraft('B7231'),
    ],
    history: [],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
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

async function openCampaign(page: Page, record: SeedCampaign): Promise<void> {
  await page.goto('/')
  await seedCampaigns(page, [record])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
}

async function openNewspaper(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Latest newspaper', exact: true }).tap()
  const article = page.locator('.squadron-news')
  await expect(article).toBeVisible()
  return article
}

async function expectReadOnly(article: Locator): Promise<void> {
  await expect(
    article.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')
    const article = document.querySelector<HTMLElement>('.squadron-news')
    if (!paper || !article) throw new Error('Newspaper is missing')
    const paperRect = paper.getBoundingClientRect()
    const articleRect = article.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      paper: {
        scrollWidth: paper.scrollWidth,
        clientWidth: paper.clientWidth,
        left: paperRect.left,
        right: paperRect.right,
      },
      article: {
        scrollWidth: article.scrollWidth,
        clientWidth: article.clientWidth,
        left: articleRect.left,
        right: articleRect.right,
      },
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.paper.scrollWidth).toBeLessThanOrEqual(metrics.paper.clientWidth)
  expect(metrics.paper.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.paper.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
  expect(metrics.article.scrollWidth).toBeLessThanOrEqual(metrics.article.clientWidth)
  expect(metrics.article.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.article.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

async function expectReadableTypography(page: Page, article: Locator): Promise<void> {
  const sizes = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.squadron-news')
    if (!root) throw new Error('Newspaper is missing')
    const size = (selector: string) => {
      const element = root.querySelector<HTMLElement>(selector)
      return element ? parseFloat(getComputedStyle(element).fontSize) : 0
    }
    return {
      headline: size('.squadron-news__headline'),
      totalLabel: size('.squadron-news__total dt'),
      totalValue: size('.squadron-news__total dd'),
      account: size('.squadron-news__operation-account'),
      crew: size('.squadron-news__operation-crew li'),
      entry: size('.squadron-news__entries li'),
      quiet: size('.squadron-news__quiet'),
    }
  })
  expect(sizes.headline).toBeGreaterThanOrEqual(22)
  expect(sizes.totalLabel).toBeGreaterThanOrEqual(11)
  expect(sizes.totalValue).toBeGreaterThanOrEqual(18)
  if (await article.locator('.squadron-news__operation-account').count()) {
    expect(sizes.account).toBeGreaterThanOrEqual(13)
    expect(sizes.crew).toBeGreaterThanOrEqual(13)
  }
  if (await article.locator('.squadron-news__entries li').count()) {
    expect(sizes.entry).toBeGreaterThanOrEqual(14)
  }
  if (await article.locator('.squadron-news__quiet').count()) {
    expect(sizes.quiet).toBeGreaterThanOrEqual(14)
  }
}

async function expectLastLineReachableByPaging(page: Page, article: Locator, selector: string): Promise<void> {
  const lastLine = article.locator(selector).last()
  const scroller = page.locator('.campaign-paper--news > .paper-body')
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  const isVisible = () => lastLine.evaluate(element => {
    const container = element.closest('.paper-body')
    if (!container) return false
    const lineRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return lineRect.bottom > containerRect.top + 1 &&
      lineRect.top < containerRect.bottom - 1 &&
      lineRect.bottom <= innerHeight + 1 && lineRect.top >= -1
  })
  if (await next.count() > 0) {
    await expect(previous).toBeDisabled()
    await expect(next).toBeEnabled()
    for (let step = 0; step < 60; step += 1) {
      const atBottom = await scroller.evaluate(element =>
        element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
      if (atBottom) break
      await next.tap()
    }
    await expect(next).toBeDisabled()
    await expect(previous).toBeEnabled()
  }
  expect(await isVisible()).toBe(true)
}

const VIEWPORTS = [
  { width: 390, height: 844, label: 'phone' },
  { width: 1024, height: 768, label: 'tablet' },
  { width: 1280, height: 720, label: 'tv' },
] as const

test('DS25 victory edition uses the saved sortie day, matched turn and individual crew credits', async ({ page }) => {
  const seeded = victoryCampaign()
  for (const [index, viewport] of VIEWPORTS.entries()) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await openCampaign(page, seeded)
    const article = await openNewspaper(page)
    await expect(page.locator('.campaign-paper > header time')).toHaveText('5 April 1918')
    await expect(article).toHaveAttribute('data-day', '1918-04-04')
    await expect(article).toHaveAttribute('data-quiet', 'false')
    await expect(article.locator('[data-field="display-date"]')).toHaveText('4 April 1918')
    expect([
      'Confirmed victories',
      'Victories and success',
      'Squadron triumphs in the air',
    ]).toContain(await article.getByRole('heading', { level: 2 }).textContent())

    await expect(article.locator('.squadron-news__operation')).toHaveCount(1)
    const operation = article.locator('.squadron-news__operation').first()
    await expect(operation).toHaveAttribute('data-mission-id', 'mission-2-intercept')
    await expect(operation).toHaveAttribute('data-objective', 'completed')
    await expect(operation).toHaveAttribute('data-strategic-state', 'recorded')
    await expect(operation).toHaveAttribute('data-control-start', '35')
    await expect(operation).toHaveAttribute('data-control-end', '40')
    await expect(operation).toHaveAttribute('data-control-change', '5')
    await expect(operation).toHaveAttribute('data-enemy-supply', 'denied')
    await expect(operation).toHaveAttribute('data-stage-start', '1')
    await expect(operation).toHaveAttribute('data-stage-end', '0')
    await expect(operation).toHaveAttribute('data-change-metres', '-75')
    await expect(operation.locator('[data-field="operation-title"]')).toHaveText('Interception')
    await expect(operation.locator('[data-field="operation-outcome"]')).toHaveText('Completed')
    const account = operation.locator('[data-field="operation-account"]')
    await expect(account).toContainText('Arthur William Bigglesworth and Hugh Fraser Campbell flew an Interception.')
    await expect(account).toContainText('The objective was completed.')
    await expect(account).toContainText('Arthur William Bigglesworth was credited with 2 confirmed victories.')
    await expect(account).toContainText('Allied control moved from 35% to 40% (+5 pp).')
    await expect(account).toContainText('Enemy supply was denied.')
    await expect(account).toContainText('Enemy forward stage: 1 \u2192 0 of 2; 75 m further from Vert Galant.')
    await expect(account).not.toContainText('No strategic record was filed')

    const crew = operation.locator('.squadron-news__operation-crew li')
    await expect(crew).toHaveCount(2)
    await expect(crew.nth(0)).toHaveAttribute('data-pilot-id', 'P1')
    await expect(crew.nth(0)).toHaveAttribute('data-victories', '2')
    await expect(crew.nth(0)).toContainText('Arthur William Bigglesworth \u2014 returned; 2 confirmed victories; aircraft B7214 serviceable.')
    await expect(crew.nth(1)).toHaveAttribute('data-pilot-id', 'P2')
    await expect(crew.nth(1)).toHaveAttribute('data-victories', '0')
    await expect(crew.nth(1)).toContainText('Hugh Fraser Campbell \u2014 returned; aircraft B7218 serviceable.')

    await expect(article.locator('[data-total-value="victories"]')).toHaveText('2')
    await expect(article.locator('[data-total-value="returned"]')).toHaveText('2')
    await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('0')
    await expect(article).not.toContainText('Left the 1 km defence perimeter')
    await expect(article).not.toContainText('mission-1-defence')
    await expect(article).not.toContainText('Pilot 3')
    await expectReadOnly(article)
    await expectNoHorizontalOverflow(page)
    await expectReadableTypography(page, article)
    await expectLastLineReachableByPaging(page, article, '.squadron-news__item[data-kind="returns"] li')

    expect(await readCampaigns(page)).toEqual([seeded])
    await page.screenshot({ path: `${SHOT_DIR}/0${index + 1}-victory-${viewport.label}.png` })
  }
})

test('DS25 setback edition links victory, loss, replacement and supply consequences without double-counting', async ({ page }) => {
  const seeded = setbackCampaign()
  for (const [index, viewport] of VIEWPORTS.entries()) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await openCampaign(page, seeded)
    const article = await openNewspaper(page)
    await expect(page.locator('.campaign-paper > header time')).toHaveText('4 April 1918')
    await expect(article).toHaveAttribute('data-day', '1918-04-03')
    await expect(article.locator('[data-field="display-date"]')).toHaveText('3 April 1918')
    expect([
      'Losses and captures',
      'Pilots lost and aircraft down',
      'Setback for the Squadron',
    ]).toContain(await article.getByRole('heading', { level: 2 }).textContent())

    const operation = article.locator('.squadron-news__operation').first()
    await expect(article.locator('.squadron-news__operation')).toHaveCount(1)
    await expect(operation).toHaveAttribute('data-mission-id', 'mission-1-defence')
    await expect(operation).toHaveAttribute('data-mission', 'defence')
    await expect(operation).toHaveAttribute('data-objective', 'failed')
    await expect(operation).toHaveAttribute('data-strategic-state', 'recorded')
    await expect(operation).toHaveAttribute('data-control-start', '50')
    await expect(operation).toHaveAttribute('data-control-end', '35')
    await expect(operation).toHaveAttribute('data-control-change', '-15')
    await expect(operation).toHaveAttribute('data-enemy-supply', 'delivered')
    await expect(operation).toHaveAttribute('data-stage-start', '0')
    await expect(operation).toHaveAttribute('data-stage-end', '1')
    await expect(operation).toHaveAttribute('data-change-metres', '75')
    await expect(operation.locator('[data-field="operation-title"]')).toHaveText('Airfield Defence')
    await expect(operation.locator('[data-field="operation-outcome"]')).toHaveText('Failed')

    const account = operation.locator('[data-field="operation-account"]')
    await expect(account).toContainText('Arthur William Bigglesworth and Ren\u00e9 Paul Fonck flew an Airfield Defence.')
    await expect(account).toContainText('The objective failed.')
    await expect(account).toContainText('One aircraft was lost.')
    await expect(account).toContainText('One pilot was killed; no pilots were captured.')
    await expect(account).toContainText('Arthur William Bigglesworth was credited with 1 confirmed victory.')
    await expect(account).toContainText('Edward George Pearce was posted as replacement for Ren\u00e9 Paul Fonck.')
    await expect(account).toContainText('Failure reason: Left the 1 km defence perimeter.')
    await expect(account).toContainText('Allied control moved from 50% to 35% (-15 pp).')
    await expect(account).toContainText('Enemy supply was delivered.')
    await expect(account).toContainText('Enemy forward stage: 0 \u2192 1 of 2; 75 m closer to Vert Galant.')
    await expect(account).not.toContainText('No strategic record was filed')

    const crew = operation.locator('.squadron-news__operation-crew li')
    await expect(crew).toHaveCount(2)
    await expect(crew.nth(0)).toHaveAttribute('data-pilot-id', 'P1')
    await expect(crew.nth(0)).toHaveAttribute('data-fate', 'returned')
    await expect(crew.nth(0)).toHaveAttribute('data-victories', '1')
    await expect(crew.nth(1)).toHaveAttribute('data-pilot-id', 'P2')
    await expect(crew.nth(1)).toHaveAttribute('data-fate', 'killed')
    await expect(crew.nth(1)).toHaveAttribute('data-replacement-pilot-id', 'P5')
    await expect(crew.nth(1)).toContainText(
      'Ren\u00e9 Paul Fonck \u2014 killed; aircraft B7218 lost. Replacement: Edward George Pearce.',
    )
    // The replacement is named but is never counted as a third crew member.
    await expect(article.locator('.squadron-news__operation-crew li[data-pilot-id="P5"]')).toHaveCount(0)

    await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('1')
    await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('1')
    await expect(article.locator('[data-total-value="victories"]')).toHaveText('1')
    await expect(article.locator('[data-total-value="returned"]')).toHaveText('1')
    await expectReadOnly(article)
    await expectNoHorizontalOverflow(page)
    await expectReadableTypography(page, article)
    await expectLastLineReachableByPaging(page, article, '.squadron-news__item[data-kind="victories"] li')
    expect(await readCampaigns(page)).toEqual([seeded])
    await page.screenshot({ path: `${SHOT_DIR}/${String(index + 4).padStart(2, '0')}-setback-${viewport.label}.png` })
  }

  // Reopen and reload from storage: the same issue is rebuilt read-only.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  await expect(newsButton).toBeFocused()
  await newsButton.tap()
  const reopened = page.locator('.squadron-news')
  await expect(reopened).toHaveAttribute('data-day', '1918-04-03')
  await expect(reopened.locator('.squadron-news__operation')).toHaveCount(1)
  await expect(reopened).toContainText('Enemy supply was delivered.')
  await expect(reopened).toContainText('Edward George Pearce was posted as replacement for Ren\u00e9 Paul Fonck.')
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  const reloaded = await openNewspaper(page)
  await expect(reloaded).toHaveAttribute('data-day', '1918-04-03')
  await expect(reloaded.locator('.squadron-news__operation')).toHaveCount(1)
  await expect(reloaded.locator('[data-total-value="victories"]')).toHaveText('1')
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('DS25 quiet edition keeps zero totals and readable pagination on phone, tablet and TV', async ({ page }) => {
  const seeded = quietCampaign()
  for (const [index, viewport] of VIEWPORTS.entries()) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await openCampaign(page, seeded)
    const article = await openNewspaper(page)
    await expect(article).toHaveAttribute('data-day', '1918-04-01')
    await expect(article).toHaveAttribute('data-quiet', 'true')
    await expect(article.getByRole('heading', { level: 2 })).toHaveText('No sorties recorded')
    await expect(article.locator('[data-field="display-date"]')).toHaveText('1 April 1918')
    await expect(article.locator('.squadron-news__operation')).toHaveCount(0)
    await expect(article.locator('.squadron-news__quiet')).toHaveText(
      'No sorties were recorded for No. 43 Squadron on 1 April 1918.',
    )
    for (const total of ['pilotsLostOrCaptured', 'aircraftLost', 'victories', 'returned']) {
      await expect(article.locator(`[data-total-value="${total}"]`)).toHaveText('0')
    }
    await expectReadOnly(article)
    await expectNoHorizontalOverflow(page)
    await expectReadableTypography(page, article)
    await expectLastLineReachableByPaging(page, article, '.squadron-news__quiet')
    expect(await readCampaigns(page)).toEqual([seeded])
    await page.screenshot({ path: `${SHOT_DIR}/${String(index + 7).padStart(2, '0')}-quiet-${viewport.label}.png` })
  }
})
