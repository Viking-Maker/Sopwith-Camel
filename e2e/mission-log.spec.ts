import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type { Campaign } from '../src/campaign/campaign'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds12'
const DS17_SHOT_DIR = 'docs/screenshots/ds17'
mkdirSync(DS17_SHOT_DIR, { recursive: true })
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
  history: SeedHistory[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

declare global {
  interface Window {
    __missionLogXss?: boolean
    missionLogApi: {
      createMissionLog: (campaign: Campaign) => HTMLElement
    }
  }
}

const logCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/mission-log.css', import.meta.url)),
  'utf8',
)

const fixtureCss = `
  html, body { margin: 0; padding: 0; }
  body {
    box-sizing: border-box;
    min-height: 100vh;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 16px;
    background: radial-gradient(circle at center, #1b2826, #0b1211);
  }
  #mission-log-stage {
    display: flex;
    justify-content: center;
    width: 100%;
    min-width: 0;
  }
`

const fixtureHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Mission log fixture</title>
  </head>
  <body>
    <main id="mission-log-stage"></main>
  </body>
</html>`

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/mission-log.ts',
        name: 'missionLogApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing mission log bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing mission log chunk')
  bundleScript = chunk.code
})

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
] as const
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew'] as const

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

function camel(id: string, status: SeedAircraft['status'] = 'serviceable', sorties = 0): SeedAircraft {
  return { id, model: 'camel', status, sorties }
}

function makeCampaign(
  id: string,
  pilots: SeedPilot[],
  history: SeedHistory[] = [],
  date = '1918-04-15',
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
    aircraft: [camel('B7214'), camel('B7218'), camel('B7225'), camel('B7231')],
    history,
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function freshCampaign(): SeedCampaign {
  return makeCampaign(
    'fresh-log-slot',
    [
      makePilot(1, { name: 'Arthur William Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
      makePilot(3, { name: 'Hugh Fraser Campbell' }),
      makePilot(4, { name: 'Arjan Singh Chand' }),
    ],
    [],
    '1918-04-01',
  )
}

const LONG_NAME = 'Władysław Krzysztof O’Sullivan-Bhattacharya'

function recordedCampaign(): SeedCampaign {
  return makeCampaign(
    'recorded-log-slot',
    [
      makePilot(1, {
        name: 'Arthur William Bigglesworth',
        role: 'player',
        rank: 'Captain',
        sorties: 9,
        victories: 4,
        medals: ['Military Cross'],
      }),
      makePilot(2, {
        name: 'Arthur William Bigglesworth',
        status: 'killed',
        rank: 'Lieutenant',
        sorties: 12,
        victories: 7,
        medals: ['Distinguished Flying Cross'],
      }),
      makePilot(3, {
        name: LONG_NAME,
        rank: 'Lieutenant',
        origin: 'Australia',
        sorties: 4,
        victories: 1,
      }),
      makePilot(4, {
        name: 'Arthur William Bigglesworth',
        origin: 'Australia',
        posted: '1918-04-03',
        sorties: 1,
      }),
    ],
    [
      {
        id: 'o-01', date: '1918-04-01', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 1,
      },
      {
        id: 'o-02', date: '1918-04-02', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'returned', condition: 'lost', victories: 2,
      },
      {
        id: 'o-03', date: '1918-04-03', pilotId: 'P2', aircraftId: 'B7214',
        fate: 'killed', condition: 'lost', victories: 3,
      },
      {
        id: 'o-04', date: '1918-04-03', pilotId: 'P4', aircraftId: 'B7225',
        fate: 'returned', condition: 'damaged', victories: 0,
      },
      {
        id: 'o-05', date: '1918-04-03', pilotId: 'P3', aircraftId: 'B7231',
        fate: 'captured', condition: 'damaged', victories: 1,
      },
    ],
    '1918-04-04',
  )
}

function missingAndHostileCampaign(): SeedCampaign {
  return makeCampaign(
    'missing-hostile-log-slot',
    [
      makePilot(1, {
        name: '<b>Bold</b> &amp; "quoted"',
        role: 'player',
      }),
      makePilot(5, { name: '   ' }),
    ],
    [
      {
        id: 'o-blank-name', date: '1918-04-03', pilotId: 'P5', aircraftId: 'B7225',
        fate: 'returned', condition: 'serviceable', victories: 0,
      },
      {
        id: 'o-missing-pilot', date: '1918-04-04', pilotId: 'P404', aircraftId: 'B7218',
        fate: 'killed', condition: 'lost', victories: 2,
      },
      {
        id: 'o-hostile-text', date: '1918-04-05', pilotId: 'P1',
        aircraftId: '<button type="button">Misclick</button> B7214',
        fate: 'captured', condition: 'damaged', victories: 4,
      },
    ],
    '1918-04-06',
  )
}

function longHistoryCampaign(): SeedCampaign {
  const history: SeedHistory[] = []
  const fates: SeedHistory['fate'][] = ['returned', 'killed', 'captured']
  const conditions: SeedHistory['condition'][] = ['serviceable', 'damaged', 'lost']
  const aircraftIds = ['B7214', 'B7218', 'B7225', 'B7231']
  for (let n = 0; n < 24; n++) {
    const day = String(n + 1).padStart(2, '0')
    history.push({
      id: `long-${day}`,
      date: `1918-04-${day}`,
      pilotId: `P${(n % 4) + 1}`,
      aircraftId: aircraftIds[n % aircraftIds.length]!,
      fate: fates[n % fates.length]!,
      condition: conditions[n % conditions.length]!,
      victories: n % 4,
    })
  }
  return makeCampaign(
    'long-log-slot',
    [
      makePilot(1, { name: 'Arthur William Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
      makePilot(3, { name: LONG_NAME }),
      makePilot(4, { name: 'Arthur William Bigglesworth', posted: '1918-04-03' }),
    ],
    history,
    '1918-04-25',
  )
}

function withHistory(
  id: string,
  pilots: SeedPilot[],
  history: SeedHistory[],
  date: string,
): SeedCampaign {
  const campaign = makeCampaign(id, pilots, [], date)
  const missions = history.filter(entry => entry.missionId !== undefined)
  const turns = history.length - missions.length + new Set(missions.map(entry => entry.missionId)).size
  campaign.version = missions.length > 0 ? 2 : 1
  campaign.history = history
  campaign.revision = turns + 1
  campaign.parentRevision = turns === 0 ? null : turns
  return campaign
}

function missionRow(
  id: string,
  date: string,
  overrides: Partial<SeedHistory> & Pick<SeedHistory, 'pilotId' | 'missionId' | 'mission' | 'objective'>,
): SeedHistory {
  return {
    id,
    date,
    aircraftId: 'B7214',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    health: 1,
    ...overrides,
  }
}

function groupedMissionCampaign(): SeedCampaign {
  const name = 'Arthur William Bigglesworth'
  return withHistory(
    'grouped-mission-log-slot',
    [
      makePilot(1, { name, role: 'player', posted: '1918-04-01' }),
      makePilot(2, { name, posted: '1918-04-01' }),
      makePilot(3, { name: 'René Paul Fonck', status: 'killed', posted: '1918-04-01' }),
      makePilot(4, {
        name,
        posted: '1918-04-08',
        sorties: 0,
        victories: 0,
      }),
    ],
    [
      {
        id: 'legacy-old', date: '1918-04-01', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 1,
      },
      missionRow('def-1', '1918-04-04', {
        pilotId: 'P1', aircraftId: 'B7214', missionId: 'mission-defence',
        mission: 'defence', objective: 'withdrawn', victories: 0,
      }),
      missionRow('def-2', '1918-04-04', {
        pilotId: 'P2', aircraftId: 'B7218', missionId: 'mission-defence',
        mission: 'defence', objective: 'withdrawn', victories: 1,
      }),
      missionRow('int-1', '1918-04-05', {
        pilotId: 'P1', aircraftId: 'B7225', missionId: 'mission-intercept',
        mission: 'intercept', objective: 'completed', victories: 2,
      }),
      missionRow('same-day-1', '1918-04-06', {
        pilotId: 'P1', aircraftId: 'B7214', missionId: 'mission-same-day',
        mission: 'patrol', objective: 'completed', victories: 0,
      }),
      missionRow('same-day-2', '1918-04-06', {
        pilotId: 'P2', aircraftId: 'B7218', missionId: 'mission-same-day-two',
        mission: 'intercept', objective: 'withdrawn', victories: 0,
      }),
      missionRow('fail-1', '1918-04-07', {
        pilotId: 'P1', aircraftId: 'B7214', missionId: 'mission-failed',
        mission: 'patrol', objective: 'failed', health: 0.7, victories: 2,
      }),
      missionRow('fail-2', '1918-04-07', {
        pilotId: 'P3', aircraftId: 'B7218', fate: 'killed', condition: 'lost',
        missionId: 'mission-failed', mission: 'patrol', objective: 'failed',
        health: 0, victories: 1, replacementPilotId: 'P4',
      }),
      {
        id: 'legacy-new', date: '1918-04-08', pilotId: 'P4', aircraftId: 'B7231',
        fate: 'returned', condition: 'serviceable', victories: 0,
      },
    ],
    '1918-04-09',
  )
}

function longMissionCampaign(): SeedCampaign {
  const history: SeedHistory[] = []
  const missions = ['patrol', 'intercept', 'defence'] as const
  const objectives = ['completed', 'failed', 'withdrawn'] as const
  const aircraftIds = ['B7214', 'B7218', 'B7225', 'B7231']
  for (let day = 1; day <= 10; day++) {
    const dayLabel = String(day).padStart(2, '0')
    const dayText = `1918-04-${dayLabel}`
    const missionId = `page-mission-${dayLabel}`
    history.push(
      missionRow(`page-crew-${dayLabel}-1`, dayText, {
        pilotId: 'P1',
        aircraftId: aircraftIds[(day * 2) % aircraftIds.length]!,
        missionId,
        mission: missions[day % missions.length]!,
        objective: objectives[day % objectives.length]!,
        victories: day % 3,
      }),
      missionRow(`page-crew-${dayLabel}-2`, dayText, {
        pilotId: 'P2',
        aircraftId: aircraftIds[(day * 2 + 1) % aircraftIds.length]!,
        missionId,
        mission: missions[day % missions.length]!,
        objective: objectives[day % objectives.length]!,
        victories: day % 2,
      }),
    )
  }
  return withHistory(
    'long-mission-log-slot',
    [
      makePilot(1, { name: 'Arthur William Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
      makePilot(3, { name: LONG_NAME }),
      makePilot(4, { name: 'Arthur William Bigglesworth', posted: '1918-04-03' }),
    ],
    history,
    '1918-04-11',
  )
}

function conflictCampaign(): SeedCampaign {
  return withHistory(
    'conflicting-mission-log-slot',
    [
      makePilot(1, { name: 'Arthur William Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
    ],
    [
      missionRow('conflict-1', '1918-04-02', {
        pilotId: 'P1', missionId: 'mission-conflict', mission: 'patrol',
        objective: 'failed', victories: 1,
      }),
      missionRow('conflict-2', '1918-04-03', {
        pilotId: 'P2', missionId: 'mission-conflict', mission: 'intercept',
        objective: 'completed', victories: 0,
      }),
      {
        id: 'incomplete-1', date: '1918-04-04', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'returned', condition: 'serviceable', victories: 0,
        missionId: 'mission-incomplete',
      },
      {
        id: 'blank-mission-legacy', date: '1918-04-05', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'returned', condition: 'damaged', victories: 2,
        missionId: '   ',
      },
    ],
    '1918-04-06',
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

function missionLogButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Mission log', exact: true })
}

function entry(page: Page, outcomeId: string): Locator {
  return page.locator(`.mission-log__entry[data-outcome-id="${outcomeId}"]`)
}

async function expectReadOnly(log: Locator): Promise<void> {
  await expect(
    log.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')
    const log = document.querySelector<HTMLElement>('.mission-log')
    if (!log) throw new Error('Mission log is missing')
    const logRect = log.getBoundingClientRect()
    const paperRect = paper?.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      viewportHeight: root.clientHeight,
      documentScrollWidth: root.scrollWidth,
      documentScrollHeight: root.scrollHeight,
      bodyScrollWidth: document.body.scrollWidth,
      paper: paper && paperRect ? {
        scrollWidth: paper.scrollWidth,
        clientWidth: paper.clientWidth,
        left: paperRect.left,
        right: paperRect.right,
        top: paperRect.top,
        bottom: paperRect.bottom,
      } : null,
      log: {
        scrollWidth: log.scrollWidth,
        clientWidth: log.clientWidth,
        left: logRect.left,
        right: logRect.right,
      },
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  if (metrics.paper) {
    expect(metrics.documentScrollHeight).toBeLessThanOrEqual(metrics.viewportHeight + 1)
    expect(metrics.paper.scrollWidth).toBeLessThanOrEqual(metrics.paper.clientWidth)
    expect(metrics.paper.left).toBeGreaterThanOrEqual(-1)
    expect(metrics.paper.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
    expect(metrics.paper.top).toBeGreaterThanOrEqual(-1)
    expect(metrics.paper.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
  }
  expect(metrics.log.scrollWidth).toBeLessThanOrEqual(metrics.log.clientWidth)
  expect(metrics.log.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.log.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

async function openIsolatedLog(page: Page, campaign: Campaign): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: logCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(input => {
    const stage = document.getElementById('mission-log-stage')
    if (!stage) throw new Error('Mission log fixture stage is missing')
    stage.replaceChildren(window.missionLogApi.createMissionLog(input))
  }, campaign)
  return page.locator('.mission-log')
}

async function entryVisible(page: Page, outcomeId: string): Promise<boolean> {
  return entry(page, outcomeId).evaluate(element => {
    const container = element.closest('.paper-body')!
    const entryRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return entryRect.bottom > containerRect.top + 1 &&
      entryRect.top < containerRect.bottom - 1 &&
      entryRect.bottom <= innerHeight + 1 && entryRect.top >= -1
  })
}

async function scrollerAtBottom(page: Page): Promise<boolean> {
  return page.locator('.campaign-paper--mission-log > .paper-body').evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
}

async function expectRecordedEntry(
  page: Page,
  outcomeId: string,
  expected: {
    date: string
    name: string
    pilotId: string
    serial: string
    fate: string
    fateValue: SeedHistory['fate']
    condition: string
    conditionValue: SeedHistory['condition']
    victories: string
  },
): Promise<void> {
  const record = entry(page, outcomeId)
  await expect(record).toHaveAttribute('data-pilot-id', expected.pilotId)
  await expect(record).toHaveAttribute('data-fate', expected.fateValue)
  await expect(record).toHaveAttribute('data-condition', expected.conditionValue)
  await expect(record.locator('[data-field="date"]')).toHaveText(expected.date)
  await expect(record.locator('[data-field="pilot-name"]')).toHaveText(expected.name)
  await expect(record.locator('[data-field="pilot-id"]')).toHaveText(expected.pilotId)
  await expect(record.locator('[data-field="aircraft-serial"]')).toHaveText(expected.serial)
  await expect(record.locator('[data-field="fate"]')).toHaveText(expected.fate)
  await expect(record.locator('[data-field="condition"]')).toHaveText(expected.condition)
  await expect(record.locator('[data-field="victories"]')).toHaveText(expected.victories)
}

async function expectRecordedOrder(page: Page): Promise<void> {
  expect(await page.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual([
    'o-05', 'o-04', 'o-03', 'o-02', 'o-01',
  ])
}

test('fresh campaign shows an empty log and Back/Escape return focus to Mission log', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = freshCampaign()
  await openSeededCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const logButton = missionLogButton(page)
  await expect(rollButton).toBeFocused()
  expect(await page.locator('.campaign-paper > footer > button').allTextContents()).toEqual([
    'Squadron roll', 'Latest newspaper', 'Aircraft', 'Mission log', 'Mission Orders', 'Back',
  ])

  await logButton.click()
  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(page.locator('.campaign-paper')).toHaveClass(/campaign-paper--mission-log/)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('1 April 1918')
  await expect(page.locator('.campaign-paper > h2')).toHaveCount(0)
  await expect(page.locator('.campaign-paper h2')).toHaveCount(1)
  await expect(log.getByRole('heading', { level: 2, name: 'Mission log' })).toBeVisible()
  await expect(log).toHaveAccessibleName('Mission log')
  await expect(log).toHaveAttribute('data-empty', 'true')
  await expect(log).toHaveAttribute('data-entry-count', '0')
  await expect(log.locator('.mission-log__entries')).toHaveCount(0)
  await expect(log.locator('.mission-log__entry')).toHaveCount(0)
  await expect(log.locator('[data-field="scope-note"]')).toHaveCount(0)
  await expect(log.locator('[data-field="empty"]')).toBeVisible()
  await expect(log.locator('.mission-log__empty-title')).toHaveText('No sorties recorded.')
  await expect(log.locator('.mission-log__empty-text')).toHaveText(
    'Recorded sorties will appear here, newest first.',
  )
  await expectReadOnly(log)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/05-empty-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await expect(log).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])

  await logButton.press('Enter')
  await expect(log).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await expect(log).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('recorded log resolves former pilots by ID and preserves deterministic newest-first order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = recordedCampaign()
  await openSeededCampaign(page, seeded)

  const logButton = missionLogButton(page)
  await logButton.click()
  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(page.locator('.campaign-paper')).toHaveClass(/campaign-paper--mission-log/)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('4 April 1918')
  await expect(log).toHaveAttribute('data-empty', 'false')
  await expect(log).toHaveAttribute('data-entry-count', '5')
  await expect(log.locator('[data-field="scope-note"]')).toHaveText('Recorded sorties, newest first.')
  await expect(log.locator('[data-field="empty"]')).toHaveCount(0)
  await expect(log.locator('.mission-log__entry')).toHaveCount(5)
  await expectRecordedOrder(page)

  await expectRecordedEntry(page, 'o-05', {
    date: '3 April 1918',
    name: LONG_NAME,
    pilotId: 'P3',
    serial: 'B7231',
    fate: 'Captured',
    fateValue: 'captured',
    condition: 'Damaged',
    conditionValue: 'damaged',
    victories: '1',
  })
  await expectRecordedEntry(page, 'o-04', {
    date: '3 April 1918',
    name: 'Arthur William Bigglesworth',
    pilotId: 'P4',
    serial: 'B7225',
    fate: 'Returned',
    fateValue: 'returned',
    condition: 'Damaged',
    conditionValue: 'damaged',
    victories: '0',
  })
  await expectRecordedEntry(page, 'o-03', {
    date: '3 April 1918',
    name: 'Arthur William Bigglesworth',
    pilotId: 'P2',
    serial: 'B7214',
    fate: 'Killed in action',
    fateValue: 'killed',
    condition: 'Lost',
    conditionValue: 'lost',
    victories: '3',
  })
  await expectRecordedEntry(page, 'o-02', {
    date: '2 April 1918',
    name: 'Arthur William Bigglesworth',
    pilotId: 'P2',
    serial: 'B7218',
    fate: 'Returned',
    fateValue: 'returned',
    condition: 'Lost',
    conditionValue: 'lost',
    victories: '2',
  })
  await expectRecordedEntry(page, 'o-01', {
    date: '1 April 1918',
    name: 'Arthur William Bigglesworth',
    pilotId: 'P1',
    serial: 'B7214',
    fate: 'Returned',
    fateValue: 'returned',
    condition: 'Serviceable',
    conditionValue: 'serviceable',
    victories: '1',
  })

  const labels = await entry(page, 'o-05').locator('dt').allTextContents()
  expect(labels).toEqual(['Pilot', 'Aircraft', 'Pilot fate', 'Aircraft condition'])
  await expect(log.locator('.mission-log__date')).toHaveText([
    '3 April 1918', '3 April 1918', '3 April 1918', '2 April 1918', '1 April 1918',
  ])
  await expectReadOnly(log)
  await expectNoHorizontalOverflow(page)
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

for (const viewport of [
  { width: 1280, height: 720, shot: '01-recorded-1280x720.png' },
  { width: 390, height: 844, shot: '02-recorded-390x844.png' },
  { width: 844, height: 390, shot: '03-recorded-844x390.png' },
]) {
  test(`recorded log is readable at ${viewport.width}x${viewport.height} with touch Back focus return`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const seeded = recordedCampaign()
    await openSeededCampaign(page, seeded)

    const logButton = missionLogButton(page)
    await logButton.tap()
    const log = page.locator('.mission-log')
    await expect(log).toBeVisible()
    await expect(log.locator('.mission-log__entry')).toHaveCount(5)
    await expectRecordedOrder(page)
    await expectNoHorizontalOverflow(page)

    const metrics = await page.evaluate(() => {
      const article = document.querySelector<HTMLElement>('.mission-log')!
      const size = (selector: string) => parseFloat(
        getComputedStyle(article.querySelector<HTMLElement>(selector)!).fontSize,
      )
      return {
        title: size('.mission-log__title'),
        kicker: size('.mission-log__kicker'),
        note: size('.mission-log__note'),
        date: size('.mission-log__date'),
        victoryLabel: size('.mission-log__victories-label'),
        victoryValue: size('.mission-log__victories-value'),
        label: size('.mission-log__label'),
        pilotName: size('.mission-log__pilot-name'),
        pilotId: size('.mission-log__pilot-id'),
        badge: size('.mission-log__badge'),
        dateTransform: getComputedStyle(article.querySelector('.mission-log__date')!).textTransform,
      }
    })
    expect(metrics.title).toBeGreaterThanOrEqual(22)
    expect(metrics.kicker).toBeGreaterThanOrEqual(11)
    expect(metrics.note).toBeGreaterThanOrEqual(11)
    expect(metrics.date).toBeGreaterThanOrEqual(15)
    expect(metrics.victoryLabel).toBeGreaterThanOrEqual(11)
    expect(metrics.victoryValue).toBeGreaterThanOrEqual(15)
    expect(metrics.label).toBeGreaterThanOrEqual(11)
    expect(metrics.pilotName).toBeGreaterThanOrEqual(15)
    expect(metrics.pilotId).toBeGreaterThanOrEqual(11)
    expect(metrics.badge).toBeGreaterThanOrEqual(11)
    expect(metrics.dateTransform).toBe('none')
    await expectReadOnly(log)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })
    expect(await readCampaigns(page)).toEqual([seeded])

    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
    await expect(logButton).toBeFocused()
    await expect(log).toHaveCount(0)
    expect(await readCampaigns(page)).toEqual([seeded])
  })
}

test('missing pilots use a neutral fallback and supplied strings stay literal text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = missingAndHostileCampaign() as unknown as Campaign
  const snapshot = structuredClone(campaign)
  const log = await openIsolatedLog(page, campaign)
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(3)
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual([
    'o-hostile-text', 'o-missing-pilot', 'o-blank-name',
  ])

  await expect(log.locator('img, script, button, b, em, i, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(log)
  const hostileName = '<b>Bold</b> &amp; "quoted"'
  const hostileSerial = '<button type="button">Misclick</button> B7214'
  await expectRecordedEntry(page, 'o-hostile-text', {
    date: '5 April 1918',
    name: hostileName,
    pilotId: 'P1',
    serial: hostileSerial,
    fate: 'Captured',
    fateValue: 'captured',
    condition: 'Damaged',
    conditionValue: 'damaged',
    victories: '4',
  })
  await expectRecordedEntry(page, 'o-missing-pilot', {
    date: '4 April 1918',
    name: 'Unknown pilot',
    pilotId: 'P404',
    serial: 'B7218',
    fate: 'Killed in action',
    fateValue: 'killed',
    condition: 'Lost',
    conditionValue: 'lost',
    victories: '2',
  })
  await expectRecordedEntry(page, 'o-blank-name', {
    date: '3 April 1918',
    name: 'Unknown pilot',
    pilotId: 'P5',
    serial: 'B7225',
    fate: 'Returned',
    fateValue: 'returned',
    condition: 'Serviceable',
    conditionValue: 'serviceable',
    victories: '0',
  })
  expect(await page.evaluate(() => window.__missionLogXss)).toBeUndefined()
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('a long history is paged by touch and keyboard with Back and Escape returning focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = longHistoryCampaign()
  await openSeededCampaign(page, seeded)

  const logButton = missionLogButton(page)
  await logButton.tap()
  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(24)
  await expect(log).toHaveAttribute('data-entry-count', '24')
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual(
    Array.from({ length: 24 }, (_, index) => `long-${String(24 - index).padStart(2, '0')}`),
  )
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()
  await expect(next).toBeFocused()
  expect(await page.locator('.campaign-paper--mission-log > .paper-body').evaluate(element =>
    element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await entryVisible(page, 'long-24')).toBe(true)
  expect(await entryVisible(page, 'long-01')).toBe(false)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/04-long-390x844.png` })
  expect(await readCampaigns(page)).toEqual([seeded])

  for (let step = 0; step < 80; step++) {
    if (await scrollerAtBottom(page)) break
    await next.tap()
  }
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  await expect(previous).toBeFocused()
  expect(await entryVisible(page, 'long-01')).toBe(true)
  expect(await scrollerAtBottom(page)).toBe(true)
  await expectNoHorizontalOverflow(page)
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await expect(log).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])

  await logButton.press('Enter')
  await expect(log).toBeVisible()
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  for (let step = 0; step < 80; step++) {
    if (await scrollerAtBottom(page)) break
    await page.keyboard.press('Enter')
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  expect(await entryVisible(page, 'long-01')).toBe(true)
  const beforeUp = await page.locator('.campaign-paper--mission-log > .paper-body')
    .evaluate(element => element.scrollTop)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator('.campaign-paper--mission-log > .paper-body')
    .evaluate(element => element.scrollTop)).toBeLessThan(beforeUp)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await expect(log).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('Xbox D-pad opens and pages the long log and B returns focus to Mission log', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const seeded = longHistoryCampaign()
  await openSeededCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  const logButton = missionLogButton(page)
  await expect(rollButton).toBeFocused()
  await pressPad(page, 13)
  await expect(newsButton).toBeFocused()
  await pressPad(page, 13)
  await expect(aircraftButton).toBeFocused()
  await pressPad(page, 13)
  await expect(logButton).toBeFocused()
  await pressPad(page, 0)

  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(24)
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual(
    Array.from({ length: 24 }, (_, index) => `long-${String(24 - index).padStart(2, '0')}`),
  )
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()
  expect(await page.locator('.campaign-paper--mission-log > .paper-body').evaluate(element =>
    element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await entryVisible(page, 'long-24')).toBe(true)
  await expectNoHorizontalOverflow(page)

  for (let step = 0; step < 100; step++) {
    if (await scrollerAtBottom(page)) break
    await pressPad(page, 0)
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  expect(await entryVisible(page, 'long-01')).toBe(true)
  const beforeUp = await page.locator('.campaign-paper--mission-log > .paper-body')
    .evaluate(element => element.scrollTop)
  await pressPad(page, 0)
  await expect.poll(() => page.locator('.campaign-paper--mission-log > .paper-body')
    .evaluate(element => element.scrollTop)).toBeLessThan(beforeUp)
  await pressPad(page, 1)

  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('25 April 1918')
  await expect(log).toHaveCount(0)
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('mission rows group strictly by missionId with one operation header and every crew record kept', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const seeded = groupedMissionCampaign()
  await openSeededCampaign(page, seeded)
  await missionLogButton(page).click()

  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(9)
  await expect(log.locator('.mission-log__entries > *')).toHaveCount(9)
  await expect(log.locator('.mission-log__mission')).toHaveCount(5)
  await expect(log.locator('[data-field="date"]')).toHaveCount(7)
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual([
    'legacy-new',
    'fail-1',
    'fail-2',
    'same-day-2',
    'same-day-1',
    'int-1',
    'def-1',
    'def-2',
    'legacy-old',
  ])

  const legacyNew = entry(page, 'legacy-new')
  await expect(legacyNew.locator('.mission-log__mission')).toHaveCount(0)
  await expect(legacyNew.locator('[data-field="date"]')).toHaveText('8 April 1918')
  await expect(legacyNew.locator('[data-field="pilot-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(legacyNew.locator('[data-field="pilot-id"]')).toHaveText('P4')

  const failedLead = entry(page, 'fail-1')
  const failedHeader = failedLead.locator('.mission-log__mission')
  await expect(failedHeader).toHaveCount(1)
  await expect(failedHeader.locator('[data-field="mission-title"]')).toHaveText('Combat Patrol')
  await expect(failedHeader.locator('[data-field="date"]')).toHaveText('7 April 1918')
  await expect(failedHeader.locator('[data-field="mission-outcome"]')).toHaveText('Failed')
  await expect(failedHeader).toHaveAttribute('data-mission-id', 'mission-failed')
  await expect(failedHeader).toHaveAttribute('data-objective', 'failed')
  await expect(failedHeader).toHaveAttribute('data-record-state', 'recorded')
  await expect(failedLead.locator('[data-field="crew-position"]')).toHaveText('Crew 1 of 2')
  await expect(failedLead.locator('[data-field="pilot-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(failedLead.locator('[data-field="pilot-id"]')).toHaveText('P1')
  await expect(failedLead.locator('[data-field="aircraft-serial"]')).toHaveText('B7214')
  await expect(failedLead.locator('[data-field="fate"]')).toHaveText('Returned')
  await expect(failedLead.locator('[data-field="condition"]')).toHaveText('Serviceable')
  await expect(failedLead.locator('[data-field="victories"]')).toHaveText('2')

  // A failed operation with a personal victory stays failed and keeps both facts clear.
  const failedSecond = entry(page, 'fail-2')
  await expect(failedSecond.locator('.mission-log__mission')).toHaveCount(0)
  await expect(failedSecond.locator('[data-field="crew-position"]')).toHaveText('Crew 2 of 2')
  await expect(failedSecond.locator('[data-field="pilot-name"]')).toHaveText('René Paul Fonck')
  await expect(failedSecond.locator('[data-field="pilot-id"]')).toHaveText('P3')
  await expect(failedSecond.locator('[data-field="aircraft-serial"]')).toHaveText('B7218')
  await expect(failedSecond.locator('[data-field="fate"]')).toHaveText('Killed in action')
  await expect(failedSecond.locator('[data-field="condition"]')).toHaveText('Lost')
  await expect(failedSecond.locator('[data-field="victories"]')).toHaveText('1')
  await expect(failedSecond).toHaveAttribute('data-mission-id', 'mission-failed')

  // Two missions on the same calendar day remain separate groups.
  const sameDayTwo = entry(page, 'same-day-2')
  await expect(sameDayTwo.locator('.mission-log__mission')).toHaveCount(1)
  await expect(sameDayTwo.locator('[data-field="mission-title"]')).toHaveText('Interception')
  await expect(sameDayTwo.locator('[data-field="mission-outcome"]')).toHaveText('Withdrawn')
  await expect(sameDayTwo.locator('[data-field="date"]')).toHaveText('6 April 1918')
  const sameDayOne = entry(page, 'same-day-1')
  await expect(sameDayOne.locator('.mission-log__mission')).toHaveCount(1)
  await expect(sameDayOne.locator('[data-field="mission-title"]')).toHaveText('Combat Patrol')
  await expect(sameDayOne.locator('[data-field="mission-outcome"]')).toHaveText('Completed')
  await expect(sameDayOne.locator('[data-field="date"]')).toHaveText('6 April 1918')
  await expect(sameDayOne).toHaveAttribute('data-mission-id', 'mission-same-day')
  await expect(sameDayTwo).toHaveAttribute('data-mission-id', 'mission-same-day-two')

  await expect(entry(page, 'int-1').locator('[data-field="mission-title"]')).toHaveText('Interception')
  await expect(entry(page, 'int-1').locator('[data-field="mission-outcome"]')).toHaveText('Completed')
  await expect(entry(page, 'def-1').locator('[data-field="mission-title"]')).toHaveText('Airfield Defence')
  await expect(entry(page, 'def-1').locator('[data-field="mission-outcome"]')).toHaveText('Withdrawn')
  const defenceSecond = entry(page, 'def-2')
  await expect(defenceSecond.locator('.mission-log__mission')).toHaveCount(0)
  await expect(defenceSecond.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(defenceSecond.locator('[data-field="fate"]')).toHaveText('Returned')
  await expect(defenceSecond.locator('[data-field="victories"]')).toHaveText('1')

  const legacyOld = entry(page, 'legacy-old')
  await expect(legacyOld.locator('.mission-log__mission')).toHaveCount(0)
  await expect(legacyOld.locator('[data-field="date"]')).toHaveText('1 April 1918')
  await expect(legacyOld.locator('[data-field="pilot-id"]')).toHaveText('P1')
  await expect(legacyOld.locator('[data-field="victories"]')).toHaveText('1')

  await expect(log.locator('.mission-log__mission-title')).toHaveText([
    'Combat Patrol', 'Interception', 'Combat Patrol', 'Interception', 'Airfield Defence',
  ])
  await expect(log.locator('.mission-log__mission-outcome')).toHaveText([
    'Failed', 'Withdrawn', 'Completed', 'Completed', 'Withdrawn',
  ])
  await expectReadOnly(log)
  await expectNoHorizontalOverflow(page)
  expect(await readCampaigns(page)).toEqual([seeded])
})

for (const viewport of [
  { width: 1280, height: 720, shot: '01-grouped-1280x720.png' },
  { width: 390, height: 844, shot: '02-grouped-390x844.png' },
  { width: 844, height: 390, shot: '03-grouped-844x390.png' },
]) {
  test(`grouped mission log is readable at ${viewport.width}x${viewport.height} with touch Back focus return`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const seeded = groupedMissionCampaign()
    await openSeededCampaign(page, seeded)
    const logButton = missionLogButton(page)
    await logButton.tap()
    const log = page.locator('.mission-log')
    await expect(log).toBeVisible()
    await expect(log.locator('.mission-log__entry')).toHaveCount(9)
    await expect(log.locator('.mission-log__mission')).toHaveCount(5)
    await expect(entry(page, 'fail-1').locator('[data-field="mission-outcome"]')).toHaveText('Failed')
    await expect(entry(page, 'fail-1').locator('[data-field="victories"]')).toHaveText('2')
    await expectNoHorizontalOverflow(page)
    await expectReadOnly(log)

    const sizes = await page.evaluate(() => {
      const article = document.querySelector<HTMLElement>('.mission-log')!
      const size = (selector: string) => parseFloat(
        getComputedStyle(article.querySelector<HTMLElement>(selector)!).fontSize,
      )
      return {
        missionTitle: size('.mission-log__mission-title'),
        missionKicker: size('.mission-log__mission-kicker'),
        missionDate: size('.mission-log__mission-date'),
        missionOutcome: size('.mission-log__mission-outcome'),
        crewMark: size('.mission-log__crew-mark'),
        missionLabel: size('.mission-log__mission-label'),
      }
    })
    expect(sizes.missionTitle).toBeGreaterThanOrEqual(16)
    expect(sizes.missionKicker).toBeGreaterThanOrEqual(11)
    expect(sizes.missionDate).toBeGreaterThanOrEqual(15)
    expect(sizes.missionOutcome).toBeGreaterThanOrEqual(11)
    expect(sizes.crewMark).toBeGreaterThanOrEqual(11)
    expect(sizes.missionLabel).toBeGreaterThanOrEqual(11)

    await page.screenshot({ path: `${DS17_SHOT_DIR}/${viewport.shot}` })
    expect(await readCampaigns(page)).toEqual([seeded])
    await page.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
    await expect(logButton).toBeFocused()
    expect(await readCampaigns(page)).toEqual([seeded])
  })
}

test('incomplete and conflicting mission data stays neutral and frozen input is untouched', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = conflictCampaign() as unknown as Campaign
  const snapshot = structuredClone(campaign)
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: logCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  const frozenResult = await page.evaluate(input => {
    const freeze = (value: unknown): void => {
      if (value && typeof value === 'object') {
        for (const child of Object.values(value as Record<string, unknown>)) freeze(child)
        Object.freeze(value)
      }
    }
    freeze(input)
    const before = JSON.stringify(input)
    const stage = document.getElementById('mission-log-stage')
    if (!stage) throw new Error('Mission log fixture stage is missing')
    stage.replaceChildren(window.missionLogApi.createMissionLog(input))
    return { before, after: JSON.stringify(input) }
  }, campaign)
  expect(frozenResult.after).toBe(frozenResult.before)
  expect(campaign).toEqual(snapshot)

  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(4)
  await expect(log.locator('.mission-log__entries > *')).toHaveCount(4)
  await expect(log.locator('.mission-log__mission')).toHaveCount(2)
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual([
    'blank-mission-legacy', 'incomplete-1', 'conflict-1', 'conflict-2',
  ])

  const legacy = entry(page, 'blank-mission-legacy')
  await expect(legacy.locator('.mission-log__mission')).toHaveCount(0)
  await expect(legacy.locator('[data-field="date"]')).toHaveText('5 April 1918')
  await expect(legacy.locator('[data-field="pilot-id"]')).toHaveText('P2')

  const incomplete = entry(page, 'incomplete-1').locator('.mission-log__mission')
  await expect(incomplete.locator('[data-field="mission-title"]')).toHaveText('Operation')
  await expect(incomplete.locator('[data-field="date"]')).toHaveText('4 April 1918')
  await expect(incomplete.locator('[data-field="mission-outcome"]')).toHaveText('Outcome not recorded')
  await expect(incomplete).toHaveAttribute('data-record-state', 'incomplete')
  await expect(incomplete).toHaveAttribute('data-mission', 'unknown')
  await expect(incomplete).toHaveAttribute('data-objective', 'unknown')

  const conflicting = entry(page, 'conflict-1').locator('.mission-log__mission')
  await expect(conflicting).toHaveCount(1)
  await expect(conflicting.locator('[data-field="mission-title"]')).toHaveText('Operation')
  await expect(conflicting.locator('[data-field="date"]')).toHaveText('Multiple dates recorded')
  await expect(conflicting.locator('[data-field="mission-outcome"]')).toHaveText('Outcome unclear')
  await expect(conflicting).toHaveAttribute('data-record-state', 'contradictory')
  await expect(conflicting).toHaveAttribute('data-mission', 'unknown')
  await expect(conflicting).toHaveAttribute('data-objective', 'unknown')
  const conflictSecond = entry(page, 'conflict-2')
  await expect(conflictSecond.locator('.mission-log__mission')).toHaveCount(0)
  await expect(conflictSecond.locator('[data-field="crew-position"]')).toHaveText('Crew 2 of 2')
  await expect(conflictSecond.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(conflictSecond.locator('[data-field="victories"]')).toHaveText('0')
  await expect(entry(page, 'conflict-1').locator('[data-field="victories"]')).toHaveText('1')
  await expectReadOnly(log)
  await expectNoHorizontalOverflow(page)
})

test('a long grouped mission log pages by touch and keyboard with stable crew order and Back focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = longMissionCampaign()
  await openSeededCampaign(page, seeded)
  const logButton = missionLogButton(page)
  await logButton.tap()

  const log = page.locator('.mission-log')
  await expect(log).toBeVisible()
  await expect(log.locator('.mission-log__entry')).toHaveCount(20)
  await expect(log.locator('.mission-log__entries > *')).toHaveCount(20)
  await expect(log.locator('.mission-log__mission')).toHaveCount(10)
  await expect(log).toHaveAttribute('data-entry-count', '20')
  expect(await log.locator('.mission-log__entry').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-outcome-id')))).toEqual(
    Array.from({ length: 10 }, (_, index) => String(10 - index).padStart(2, '0')).flatMap(day => [
      `page-crew-${day}-1`, `page-crew-${day}-2`,
    ]),
  )
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  await expect(previous).toBeDisabled()
  expect(await page.locator('.campaign-paper--mission-log > .paper-body').evaluate(element =>
    element.scrollHeight > element.clientHeight)).toBe(true)
  expect(await entryVisible(page, 'page-crew-10-1')).toBe(true)
  expect(await entryVisible(page, 'page-crew-01-2')).toBe(false)
  await expectNoHorizontalOverflow(page)

  for (let step = 0; step < 80; step++) {
    if (await scrollerAtBottom(page)) break
    await next.tap()
  }
  await expect(next).toBeDisabled()
  await expect(previous).toBeFocused()
  expect(await entryVisible(page, 'page-crew-01-2')).toBe(true)
  await expect(entry(page, 'page-crew-01-2').locator('.mission-log__mission')).toHaveCount(0)
  await expect(entry(page, 'page-crew-01-1').locator('[data-field="mission-title"]')).toHaveText('Interception')
  await expect(entry(page, 'page-crew-01-2').locator('[data-field="crew-position"]')).toHaveText('Crew 2 of 2')
  expect(await readCampaigns(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  await logButton.press('Enter')
  await expect(next).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(logButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})
