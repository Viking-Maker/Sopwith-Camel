import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds08'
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
}

interface SeedHistory {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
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
  pilots: SeedPilot[]
  aircraft: SeedAircraft[]
  history: SeedHistory[]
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

function makeCampaign(
  id: string,
  pilots: SeedPilot[],
  history: SeedHistory[] = [],
  date = '1918-04-01',
  aircraft?: SeedAircraft[],
): SeedCampaign {
  const revision = history.length + 1
  return {
    version: 1,
    chapter: 1918,
    id,
    revision,
    parentRevision: revision === 1 ? null : revision - 1,
    seed: 12345,
    date,
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots,
    aircraft: aircraft ?? ['B7214', 'B7218', 'B7225', 'B7231'].map(aircraftId => ({
      id: aircraftId,
      model: 'camel' as const,
      status: 'serviceable' as const,
      sorties: 0,
    })),
    history,
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function emptyCampaign(): SeedCampaign {
  return makeCampaign('empty-news-slot', [
    makePilot(1, {
      name: 'Arthur William Bigglesworth', role: 'player', posted: '1918-04-01',
    }),
    makePilot(2, { name: 'René Paul Fonck' }),
    makePilot(3, { name: 'Hugh Fraser Campbell' }),
    makePilot(4, { name: 'Arjan Singh Chand' }),
  ])
}

function mixedCampaign(): SeedCampaign {
  return makeCampaign(
    'mixed-news-slot',
    [
      makePilot(1, {
        name: 'Arthur William Bigglesworth', role: 'player', sorties: 4, victories: 2,
      }),
      makePilot(2, {
        name: 'René Paul Fonck', status: 'killed', sorties: 6, victories: 5,
      }),
      makePilot(3, {
        name: 'Hugh Fraser Campbell', sorties: 5, victories: 1,
      }),
      makePilot(4, {
        name: 'Arjan Singh Chand', status: 'captured', sorties: 4, victories: 0,
      }),
      makePilot(5, {
        name: 'Edward George Pearce', posted: '1918-04-04',
      }),
      makePilot(6, {
        name: 'James Albert Stewart', posted: '1918-04-04',
      }),
    ],
    [
      {
        id: 'older-day-1', date: '1918-04-02', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 9,
      },
      {
        id: 'older-day-2', date: '1918-04-03', pilotId: 'P6', aircraftId: 'B7214',
        fate: 'returned', condition: 'damaged', victories: 4,
      },
      {
        id: 'latest-killed', date: '1918-04-04', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'killed', condition: 'lost', victories: 2,
      },
      {
        id: 'latest-returned-lost', date: '1918-04-04', pilotId: 'P3', aircraftId: 'B7225',
        fate: 'returned', condition: 'lost', victories: 1,
      },
      {
        id: 'latest-captured', date: '1918-04-04', pilotId: 'P4', aircraftId: 'B7231',
        fate: 'captured', condition: 'damaged', victories: 0,
      },
    ],
    '1918-04-05',
    [
      { id: 'B7214', model: 'camel', status: 'serviceable', sorties: 3 },
      { id: 'B7218', model: 'camel', status: 'lost', sorties: 4 },
      { id: 'B7225', model: 'camel', status: 'lost', sorties: 2 },
      { id: 'B7231', model: 'camel', status: 'damaged', sorties: 1 },
    ],
  )
}

function longEditionCampaign(): SeedCampaign {
  const pilots: SeedPilot[] = [
    makePilot(1, {
      name: 'Arthur William Bigglesworth', role: 'player', sorties: 18, victories: 9,
    }),
  ]
  for (let n = 2; n <= 16; n++) {
    pilots.push(makePilot(n, {
      name: n === 8 ? 'Maximilian von Habsburg Lothringen' : `Returning Aviator ${n}`,
      sorties: n + 1,
      victories: 1,
    }))
  }
  const latest: SeedHistory[] = pilots.slice(1).map((pilot, index) => ({
    id: `long-${index + 1}`,
    date: '1918-04-04',
    pilotId: pilot.id,
    aircraftId: index % 2 === 0 ? 'B7218' : 'B7225',
    fate: 'returned',
    condition: 'lost',
    victories: 1,
  }))
  return makeCampaign(
    'long-news-slot',
    pilots,
    [
      {
        id: 'long-old', date: '1918-04-02', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 12,
      },
      ...latest,
    ],
    '1918-04-05',
  )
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

async function expectReadOnly(article: ReturnType<Page['locator']>): Promise<void> {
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

test('first-day empty campaign opens the quiet edition read-only and returns focus to Latest newspaper', async ({ page }) => {
  const seeded = emptyCampaign()
  await openSeededCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  await expect(rollButton).toBeFocused()
  await expect(newsButton).toHaveCount(1)
  expect(await page.locator('.campaign-paper > footer > button').allTextContents()).toEqual([
    'Squadron roll', 'Latest newspaper', 'Aircraft', 'Mission log', 'Mission Orders', 'Back',
  ])
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')

  await newsButton.tap()
  const article = page.locator('.squadron-news')
  await expect(article).toBeVisible()
  await expect(page.locator('.campaign-paper')).toHaveClass(/campaign-paper--news/)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')
  await expect(page.locator('.campaign-paper > h2')).toHaveCount(0)
  await expect(article.getByRole('heading', { level: 2, name: 'No sorties recorded' })).toBeVisible()
  await expect(article).toHaveAttribute('data-day', '1918-04-01')
  await expect(article).toHaveAttribute('data-quiet', 'true')
  await expect(article.locator('[data-field="display-date"]')).toHaveText('1 April 1918')
  await expect(article.locator('[data-field="squadron"]')).toHaveText('No. 43 Squadron')
  for (const total of ['pilotsLostOrCaptured', 'aircraftLost', 'victories', 'returned']) {
    await expect(article.locator(`[data-total-value="${total}"]`)).toHaveText('0')
  }
  await expect(article.locator('.squadron-news__quiet')).toHaveText(
    'No sorties were recorded for No. 43 Squadron on 1 April 1918.',
  )
  await expect(article.locator('.squadron-news__entries')).toHaveCount(0)
  const items = article.locator('.squadron-news__items')
  await expect(items).not.toContainText('killed')
  await expect(items).not.toContainText('captured')
  await expect(items).not.toContainText('lost')
  await expect(items).not.toContainText('victory')
  await expectReadOnly(article)
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.setViewportSize({ width: 1280, height: 720 })
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/01-empty-1280x720.png` })

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(newsButton).toBeFocused()
  await expect(page.locator('.squadron-news')).toHaveCount(0)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')
  expect(await readCampaigns(page)).toEqual([seeded])

  await newsButton.press('Enter')
  await expect(page.locator('.squadron-news')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(newsButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('populated campaign shows only latest day, former pilots, returned lost aircraft and unchanged saves after reopening', async ({ page }) => {
  const seeded = mixedCampaign()
  await page.setViewportSize({ width: 1280, height: 720 })
  await openSeededCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  await expect(rollButton).toBeFocused()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('5 April 1918')

  await newsButton.click()
  const article = page.locator('.squadron-news')
  await expect(article).toBeVisible()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('5 April 1918')
  await expect(article).toHaveAttribute('data-day', '1918-04-04')
  await expect(article).toHaveAttribute('data-quiet', 'false')
  await expect(article.locator('[data-field="display-date"]')).toHaveText('4 April 1918')
  await expect(article.getByRole('heading', { level: 2, name: 'Losses and captures' })).toBeVisible()

  await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('2')
  await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('2')
  await expect(article.locator('[data-total-value="victories"]')).toHaveText('3')
  await expect(article.locator('[data-total-value="returned"]')).toHaveText('1')

  const losses = article.locator('.squadron-news__item[data-kind="losses"]')
  const victories = article.locator('.squadron-news__item[data-kind="victories"]')
  const returns = article.locator('.squadron-news__item[data-kind="returns"]')
  await expect(losses.locator('li')).toHaveText([
    'René Paul Fonck — killed; aircraft B7218 lost.',
    'Hugh Fraser Campbell — returned; aircraft B7225 lost.',
    'Arjan Singh Chand — captured; aircraft B7231 damaged.',
  ])
  await expect(victories.locator('li')).toHaveText([
    'René Paul Fonck — 2 confirmed victories.',
    'Hugh Fraser Campbell — 1 confirmed victory.',
  ])
  await expect(returns.locator('li')).toHaveText([
    'Hugh Fraser Campbell — returned; aircraft B7225 lost.',
  ])
  await expect(losses).toContainText('René Paul Fonck')
  await expect(losses).toContainText('Arjan Singh Chand')
  await expect(losses).toContainText('Hugh Fraser Campbell — returned; aircraft B7225 lost.')
  await expect(article).not.toContainText('Arthur William Bigglesworth')
  await expect(article).not.toContainText('Edward George Pearce')
  await expect(article).not.toContainText('James Albert Stewart')
  await expect(article).not.toContainText('B7214')
  await expect(article).not.toContainText('2 April 1918')
  await expect(article).not.toContainText('3 April 1918')
  await expect(article).not.toContainText('9 confirmed')
  await expect(article).not.toContainText('4 confirmed')
  await expectReadOnly(article)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/02-mixed-1280x720.png` })

  expect(await readCampaigns(page)).toEqual([seeded])
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(newsButton).toBeFocused()
  await expect(page.locator('.squadron-news')).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(rollButton).toBeFocused()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('5 April 1918')
  await newsButton.click()
  await expect(page.locator('.squadron-news')).toBeVisible()
  await expect(page.locator('.squadron-news')).toHaveAttribute('data-day', '1918-04-04')
  await expect(page.locator('.squadron-news [data-total-value="victories"]')).toHaveText('3')
  await expect(page.locator('.squadron-news')).toContainText(
    'Hugh Fraser Campbell — returned; aircraft B7225 lost.',
  )
  await expectReadOnly(page.locator('.squadron-news'))
  expect(await readCampaigns(page)).toEqual([seeded])
})

for (const viewport of [
  { width: 390, height: 844, shot: '03-mixed-390x844.png' },
  { width: 844, height: 390, shot: '04-mixed-844x390.png' },
]) {
  test(`mixed edition keeps all content reachable by touch at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const seeded = mixedCampaign()
    await openSeededCampaign(page, seeded)
    const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
    await expect(newsButton).toHaveCount(1)
    await newsButton.tap()

    const article = page.locator('.squadron-news')
    await expect(article).toBeVisible()
    await expect(article.locator('.squadron-news__item')).toHaveCount(3)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })
    await expectReadOnly(article)

    const scroller = page.locator('.campaign-paper--news > .paper-body')
    const lastEntry = article.locator('.squadron-news__item[data-kind="returns"] li').last()
    const visible = () => lastEntry.evaluate(element => {
      const container = element.closest('.paper-body')!
      const entryRect = element.getBoundingClientRect()
      const containerRect = container.getBoundingClientRect()
      return entryRect.bottom > containerRect.top + 1 &&
        entryRect.top < containerRect.bottom - 1 &&
        entryRect.bottom <= innerHeight + 1 && entryRect.top >= -1
    })
    const next = page.getByRole('button', { name: 'Next', exact: true })
    const previous = page.getByRole('button', { name: 'Previous', exact: true })
    if (await next.count() > 0) {
      await expect(previous).toBeDisabled()
      await expect(next).toBeEnabled()
      for (let step = 0; step < 40; step++) {
        const atBottom = await scroller.evaluate(element =>
          element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
        if (atBottom) break
        await next.tap()
      }
      await expect(next).toBeDisabled()
      await expect(previous).toBeEnabled()
      await expect(previous).toBeFocused()
    }
    expect(await visible()).toBe(true)
    const metrics = await page.evaluate(() => {
      const paper = document.querySelector<HTMLElement>('.campaign-paper')!
      const rect = paper.getBoundingClientRect()
      return {
        top: rect.top,
        bottom: rect.bottom,
        viewportHeight: innerHeight,
        documentScrollHeight: document.documentElement.scrollHeight,
      }
    })
    expect(metrics.top).toBeGreaterThanOrEqual(-1)
    expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
    expect(metrics.documentScrollHeight).toBeLessThanOrEqual(metrics.viewportHeight + 1)

    const back = page.getByRole('button', { name: 'Back', exact: true })
    await expect(back).toBeVisible()
    await back.tap()
    await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
    await expect(newsButton).toBeFocused()
    expect(await readCampaigns(page)).toEqual([seeded])
  })
}

test('Xbox D-pad opens the newspaper, pages through it and B returns focus to Latest newspaper', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const seeded = longEditionCampaign()
  await page.goto('/')
  await seedCampaigns(page, [seeded])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  await expect(rollButton).toBeFocused()
  await pressPad(page, 13)
  await expect(newsButton).toBeFocused()
  await pressPad(page, 0)

  const article = page.locator('.squadron-news')
  await expect(article).toBeVisible()
  await expect(article).toHaveAttribute('data-day', '1918-04-04')
  await expect(article.locator('.squadron-news__item[data-kind="losses"] li')).toHaveCount(15)
  await expect(article.locator('[data-total-value="victories"]')).toHaveText('15')
  await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('0')
  await expect(article.locator('.squadron-news__item[data-kind="losses"] .squadron-news__item-title'))
    .toHaveText('Aircraft losses')
  await expect(article).not.toContainText('Arthur William Bigglesworth')

  const scroller = page.locator('.campaign-paper--news > .paper-body')
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  expect(await scroller.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)

  for (let step = 0; step < 60; step++) {
    const atBottom = await scroller.evaluate(element =>
      element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
    if (atBottom) break
    await pressPad(page, 0)
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  expect(await scroller.evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 2)).toBe(true)

  const lastVisible = await page.locator('.squadron-news__item[data-kind="returns"] li').last().evaluate(element => {
    const container = element.closest('.paper-body')!
    const entryRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return entryRect.bottom > containerRect.top + 1 &&
      entryRect.top < containerRect.bottom - 1 &&
      entryRect.bottom <= innerHeight + 1 && entryRect.top >= -1
  })
  expect(lastVisible).toBe(true)

  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(newsButton).toBeFocused()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('5 April 1918')
  expect(await readCampaigns(page)).toEqual([seeded])
})
