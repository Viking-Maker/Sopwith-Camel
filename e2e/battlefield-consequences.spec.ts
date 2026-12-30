import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 1280, height: 720 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds24'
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
  health?: number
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
  health?: number
  missionId?: string
  mission?: 'patrol' | 'intercept' | 'defence'
  objective?: 'completed' | 'failed' | 'withdrawn'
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
  version: 1 | 2 | 3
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
  sectorTurns?: SeedTurn[]
}

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
] as const
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew'] as const

function pilot(number: number, overrides: Partial<SeedPilot> = {}): SeedPilot {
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

function basePilots(): SeedPilot[] {
  return [
    pilot(1, { role: 'player', name: 'Arthur Bigglesworth' }),
    pilot(2, { name: 'Ren� Paul Fonck' }),
    pilot(3, { name: 'Hugh Fraser Campbell' }),
    pilot(4, { name: 'Arjan Singh Chand' }),
  ]
}

function camel(id: string, status: SeedAircraft['status'] = 'serviceable', sorties = 0): SeedAircraft {
  return { id, model: 'camel', status, sorties }
}

function baseAircraft(): SeedAircraft[] {
  return [camel('B7214'), camel('B7218'), camel('B7225'), camel('B7231')]
}

function baseCampaign(id: string, overrides: Partial<SeedCampaign> = {}): SeedCampaign {
  return {
    version: 1,
    chapter: 1918,
    id,
    revision: 1,
    parentRevision: null,
    seed: 12345,
    date: '1918-04-01',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: basePilots(),
    aircraft: baseAircraft(),
    history: [],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
    ...overrides,
  }
}

function twoPilotFailureCampaign(): SeedCampaign {
  const pilots = [
    pilot(1, { role: 'player', name: 'Arthur Bigglesworth', sorties: 1, victories: 2, health: 0.7 }),
    pilot(2, { status: 'killed', name: 'Ren� Paul Fonck', sorties: 1, victories: 1, health: 0 }),
    pilot(3, { name: 'Hugh Fraser Campbell' }),
    pilot(4, { name: 'Arjan Singh Chand' }),
    pilot(5, { name: 'Edward George Pearce', posted: '1918-04-02' }),
  ]
  const missionId = 'mission-1-defence'
  return baseCampaign('ds24-two-pilot', {
    version: 3,
    revision: 2,
    parentRevision: 1,
    date: '1918-04-02',
    pilots,
    aircraft: [camel('B7214', 'damaged', 1), camel('B7218', 'lost', 1), camel('R2')],
    history: [
      {
        id: missionId + '-P1',
        date: '1918-04-01',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'damaged',
        victories: 2,
        health: 0.7,
        missionId,
        mission: 'defence',
        objective: 'failed',
      },
      {
        id: missionId + '-P2',
        date: '1918-04-01',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'killed',
        condition: 'lost',
        victories: 1,
        health: 0,
        missionId,
        mission: 'defence',
        objective: 'failed',
        replacementPilotId: 'P5',
      },
    ],
    battlefield: { sector: 'Picardy', control: 35, home: 'Vert Galant', operational: true },
    sectorTurns: [{
      missionId,
      mission: 'defence',
      objective: 'failed',
      failureReason: 'Left the 1 km defence perimeter',
      startControl: 50,
      endControl: 35,
      controlChangeRequested: -15,
      enemySupply: 'delivered',
      startStage: 0,
      endStage: 1,
      emergencySerial: 'R2',
    }],
  })
}

function soloClampCampaign(): SeedCampaign {
  const missionId = 'mission-solo-defence'
  return baseCampaign('ds24-solo-clamp', {
    version: 3,
    revision: 2,
    parentRevision: 1,
    date: '1918-04-02',
    pilots: [
      pilot(1, { role: 'player', name: 'Arthur Bigglesworth', sorties: 1, health: 0.9 }),
      pilot(2, { name: 'Ren� Paul Fonck' }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: [camel('B7214', 'serviceable', 1), camel('B7218'), camel('B7225'), camel('B7231')],
    history: [{
      id: missionId + '-P1',
      date: '1918-04-01',
      pilotId: 'P1',
      aircraftId: 'B7214',
      fate: 'returned',
      condition: 'serviceable',
      victories: 0,
      health: 0.9,
      missionId,
      mission: 'defence',
      objective: 'completed',
    }],
    battlefield: { sector: 'Picardy', control: 100, home: 'Vert Galant', operational: true },
    sectorTurns: [{
      missionId,
      mission: 'defence',
      objective: 'completed',
      startControl: 95,
      endControl: 100,
      controlChangeRequested: 15,
      enemySupply: 'denied',
      startStage: 0,
      endStage: 0,
    }],
  })
}

function failureAtCapCampaign(): SeedCampaign {
  const history: SeedHistory[] = []
  const turns: SeedTurn[] = []
  let control = 50
  let stage = 0
  for (let day = 1; day <= 3; day++) {
    const missionId = `mission-${day}-defence`
    const date = `1918-04-0${day}`
    const nextStage = Math.min(2, stage + 1)
    history.push({
      id: missionId + '-P1',
      date,
      pilotId: 'P1',
      aircraftId: 'B7214',
      fate: 'returned',
      condition: 'damaged',
      victories: 0,
      health: 0.8,
      missionId,
      mission: 'defence',
      objective: 'failed',
    })
    turns.push({
      missionId,
      mission: 'defence',
      objective: 'failed',
      ...(day === 3 ? { failureReason: 'Left the 1 km defence perimeter' } : {}),
      startControl: control,
      endControl: Math.max(0, control - 15),
      controlChangeRequested: -15,
      enemySupply: 'delivered',
      startStage: stage,
      endStage: nextStage,
    })
    control -= 15
    stage = nextStage
  }
  return baseCampaign('ds24-cap', {
    version: 3,
    revision: 4,
    parentRevision: 3,
    date: '1918-04-04',
    pilots: [
      pilot(1, { role: 'player', name: 'Arthur Bigglesworth', sorties: 3, health: 0.8 }),
      pilot(2, { name: 'Ren� Paul Fonck' }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: [camel('B7214', 'damaged', 3), camel('B7218'), camel('B7225'), camel('B7231')],
    history,
    battlefield: { sector: 'Picardy', control, home: 'Vert Galant', operational: true },
    sectorTurns: turns,
  })
}

function withdrawalCampaign(): SeedCampaign {
  const firstId = 'mission-1-patrol'
  const secondId = 'mission-2-defence'
  return baseCampaign('ds24-withdrawal', {
    version: 3,
    revision: 3,
    parentRevision: 2,
    date: '1918-04-03',
    pilots: [
      pilot(1, { role: 'player', name: 'Arthur Bigglesworth', sorties: 2, victories: 1 }),
      pilot(2, { name: 'Ren� Paul Fonck' }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: [camel('B7214', 'serviceable', 2), camel('B7218'), camel('B7225'), camel('B7231')],
    history: [
      {
        id: firstId + '-P1',
        date: '1918-04-01',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'serviceable',
        victories: 1,
        health: 0.9,
        missionId: firstId,
        mission: 'patrol',
        objective: 'withdrawn',
      },
      {
        id: secondId + '-P1',
        date: '1918-04-02',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'serviceable',
        victories: 0,
        health: 0.9,
        missionId: secondId,
        mission: 'defence',
        objective: 'completed',
      },
    ],
    battlefield: { sector: 'Picardy', control: 64, home: 'Vert Galant', operational: true },
    sectorTurns: [
      {
        missionId: firstId,
        mission: 'patrol',
        objective: 'withdrawn',
        startControl: 50,
        endControl: 49,
        controlChangeRequested: -1,
        enemySupply: 'unchanged',
        startStage: 0,
        endStage: 0,
      },
      {
        missionId: secondId,
        mission: 'defence',
        objective: 'completed',
        startControl: 49,
        endControl: 64,
        controlChangeRequested: 15,
        enemySupply: 'denied',
        startStage: 0,
        endStage: 0,
      },
    ],
  })
}

function historicalV2Campaign(): SeedCampaign {
  const missionId = 'mission-old-patrol'
  return baseCampaign('ds24-historical', {
    version: 2,
    revision: 2,
    parentRevision: 1,
    date: '1918-04-02',
    pilots: [
      pilot(1, { role: 'player', name: 'Arthur Bigglesworth', sorties: 1, victories: 2 }),
      pilot(2, { name: 'Ren� Paul Fonck', sorties: 1 }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: [camel('B7214', 'serviceable', 1), camel('B7218', 'serviceable', 1), camel('B7225'), camel('B7231')],
    history: [
      {
        id: missionId + '-P1',
        date: '1918-04-01',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'serviceable',
        victories: 2,
        health: 0.8,
        missionId,
        mission: 'patrol',
        objective: 'completed',
      },
      {
        id: missionId + '-P2',
        date: '1918-04-01',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'returned',
        condition: 'serviceable',
        victories: 0,
        health: 0.7,
        missionId,
        mission: 'patrol',
        objective: 'completed',
      },
    ],
    battlefield: { sector: 'Picardy', control: 55, home: 'Vert Galant', operational: true },
  })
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
        tx.objectStore('slots').clear()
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
      request.onsuccess = () => { db.close(); resolve(request.result as SeedCampaign[]); }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

function reportUrl(campaign: SeedCampaign, missionId: string): string {
  return `/?slot=${encodeURIComponent(campaign.id)}&report=${encodeURIComponent(missionId)}`
}

async function openReport(page: Page, campaign: SeedCampaign, missionId: string): Promise<void> {
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await seedCampaigns(page, [campaign])
  await page.goto(reportUrl(campaign, missionId))
  await expect(page.locator('.sector-report')).toBeVisible()
  await expect(page.locator('.sortie-report').first()).toBeVisible()
}

function field(scope: Locator, name: string): Locator {
  return scope.locator(`[data-field="${name}"]`)
}

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')
    const summary = document.querySelector<HTMLElement>('.sector-report')
    if (!paper || !summary) throw new Error('Campaign report is missing')
    const paperRect = paper.getBoundingClientRect()
    const summaryRect = summary.getBoundingClientRect()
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
      summary: {
        scrollWidth: summary.scrollWidth,
        clientWidth: summary.clientWidth,
        left: summaryRect.left,
        right: summaryRect.right,
      },
    }
  })
  expect(metrics.documentScrollWidth, label).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth, label).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.paper.scrollWidth, label).toBeLessThanOrEqual(metrics.paper.clientWidth)
  expect(metrics.paper.left, label).toBeGreaterThanOrEqual(-1)
  expect(metrics.paper.right, label).toBeLessThanOrEqual(metrics.viewportWidth + 1)
  expect(metrics.summary.scrollWidth, label).toBeLessThanOrEqual(metrics.summary.clientWidth)
  expect(metrics.summary.left, label).toBeGreaterThanOrEqual(-1)
  expect(metrics.summary.right, label).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

async function expectReadOnlySummary(summary: Locator): Promise<void> {
  await expect(
    summary.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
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

test('two-pilot failure with kills shows one summary, matched consequences, replacement and emergency', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = twoPilotFailureCampaign()
  const missionId = 'mission-1-defence'
  await openReport(page, campaign, missionId)

  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await expect(page.getByRole('heading', { level: 2, name: 'Airfield Defence' })).toBeVisible()
  await expect(summary.getByRole('heading', { level: 2, name: 'Strategic summary' })).toBeVisible()
  await expect(summary).toHaveAccessibleName('Strategic summary')
  await expect(summary).toHaveAttribute('data-state', 'recorded')
  await expect(summary).toHaveAttribute('data-mission-id', missionId)
  await expect(summary).toHaveAttribute('data-mission', 'defence')
  await expect(summary).toHaveAttribute('data-objective', 'failed')

  await expect(field(summary, 'objective')).toHaveText('Failed')
  await expect(field(summary, 'failure-reason')).toHaveText('Left the 1 km defence perimeter')
  await expect(field(summary, 'start-control')).toHaveText('50%')
  await expect(field(summary, 'end-control')).toHaveText('35%')
  await expect(field(summary, 'control-change')).toHaveText('-15 pp')
  await expect(field(summary, 'enemy-supply')).toHaveText('Delivered')
  await expect(field(summary, 'enemy-supply')).toHaveAttribute('data-supply', 'delivered')
  await expect(field(summary, 'enemy-stage')).toHaveText('0 \u2192 1 of 2')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-start-stage', '0')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-end-stage', '1')
  await expect(field(summary, 'enemy-position-change')).toHaveText('75 m closer to Vert Galant')
  await expect(field(summary, 'enemy-position-change')).toHaveAttribute('data-change-metres', '75')
  await expect(field(summary, 'emergency-serial')).toHaveText('R2')
  await expect(summary.locator('[data-row="emergency-aircraft"]')).toContainText('R2 issued')
  await expect(field(summary, 'control-bound')).toHaveCount(0)
  await expect(field(summary, 'historical-note')).toHaveCount(0)
  await expectReadOnlySummary(summary)
  await expect(summary).not.toContainText(/landing|touchdown/i)
  await expectNoHorizontalOverflow(page, 'two-pilot 1280x720')
  await page.screenshot({ path: `${SHOT_DIR}/01-two-pilot-failure-1280x720.png` })

  const reports = page.locator('.sortie-report')
  const playerReport = reports.nth(0)
  await expect(field(playerReport, 'pilot-id')).toHaveText('P1')
  await expect(field(playerReport, 'aircraft-serial')).toHaveText('B7214')
  await expect(field(playerReport, 'fate')).toHaveText('Returned')
  await expect(field(playerReport, 'aircraft-condition')).toHaveText('Damaged')
  await expect(field(playerReport, 'victories')).toHaveText('2')
  await expect(playerReport.locator('.assignment-notice')).toHaveCount(0)

  const wingmanReport = reports.nth(1)
  await expect(field(wingmanReport, 'pilot-id')).toHaveText('P2')
  await expect(field(wingmanReport, 'aircraft-serial')).toHaveText('B7218')
  await expect(field(wingmanReport, 'fate')).toHaveText('Killed in action')
  await expect(field(wingmanReport, 'aircraft-condition')).toHaveText('Lost')
  await expect(field(wingmanReport, 'victories')).toHaveText('1')
  const notice = wingmanReport.locator('.assignment-notice')
  await expect(notice).toHaveCount(1)
  await expect(notice).toHaveAttribute('data-role', 'wingman')
  await expect(notice.locator('.assignment-notice__row[data-field="name"] dd')).toHaveText('Edward George Pearce')
  expect(await readCampaigns(page)).toEqual([campaign])
})

test('report layouts page and keep Headquarters reachable by controller and touch', async ({ page }) => {
  const campaign = twoPilotFailureCampaign()
  const missionId = 'mission-1-defence'
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  await openReport(page, campaign, missionId)

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 1024, height: 768 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport)
    const label = `${viewport.width}x${viewport.height}`
    await expect(page.locator('.sector-report')).toBeVisible()
    await expectNoHorizontalOverflow(page, label)
    const sizes = await page.evaluate(() => {
      const article = document.querySelector<HTMLElement>('.sector-report')!
      const size = (selector: string) => parseFloat(
        getComputedStyle(article.querySelector<HTMLElement>(selector)!).fontSize,
      )
      return {
        title: size('.sector-report__title'),
        label: size('.sector-report__label'),
        detail: size('.sector-report__detail'),
        footnote: size('.sector-report__footnote'),
      }
    })
    expect(sizes.title, label).toBeGreaterThanOrEqual(20)
    expect(sizes.label, label).toBeGreaterThanOrEqual(11)
    expect(sizes.detail, label).toBeGreaterThanOrEqual(14)
    expect(sizes.footnote, label).toBeGreaterThanOrEqual(11)
  }

  await page.setViewportSize({ width: 844, height: 390 })
  const body = page.locator('.campaign-paper--orders > .paper-body')
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  const headquarters = page.getByRole('button', { name: 'Headquarters', exact: true })
  await expect.poll(() => body.evaluate(element => element.scrollHeight > element.clientHeight + 1)).toBe(true)
  await expect(next).toBeVisible()
  await expect(previous).toBeVisible()
  await expect(previous).toBeDisabled()
  await expect(headquarters).toBeFocused()

  await pressPad(page, 12)
  await expect(next).toBeFocused()
  await pressPad(page, 0)
  await expect.poll(() => body.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect(previous).toBeEnabled()
  await pressPad(page, 13)
  await expect(headquarters).toBeFocused()
  await pressPad(page, 0)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()

  await page.goto(reportUrl(campaign, missionId))
  await expect(page.locator('.sector-report')).toBeVisible()
  await expect(page.locator('.campaign-paper--orders > .paper-body')).toHaveJSProperty('scrollTop', 0)
  await next.tap()
  await expect.poll(() => body.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect(previous).toBeEnabled()
  await headquarters.tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  expect(await readCampaigns(page)).toEqual([campaign])
})

test('solo victory without kills shows clamped actual change and minimum-stage details', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = soloClampCampaign()
  const missionId = 'mission-solo-defence'
  await openReport(page, campaign, missionId)

  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(page.locator('.sortie-report')).toHaveCount(1)
  await expect(field(summary, 'objective')).toHaveText('Completed')
  await expect(field(summary, 'failure-reason')).toHaveCount(0)
  await expect(field(summary, 'start-control')).toHaveText('95%')
  await expect(field(summary, 'end-control')).toHaveText('100%')
  await expect(field(summary, 'control-change')).toHaveText('+5 pp')
  const bound = field(summary, 'control-bound')
  await expect(bound).toContainText('+15 pp')
  await expect(bound).toContainText('100% limit')
  await expect(field(summary, 'enemy-supply')).toHaveText('Denied')
  await expect(field(summary, 'enemy-supply')).toHaveAttribute('data-supply', 'denied')
  await expect(field(summary, 'enemy-stage')).toHaveText('0 \u2192 0 of 2 (at minimum)')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-at-minimum', 'true')
  await expect(field(summary, 'enemy-position-change')).toHaveText(
    'No change \u2014 already at the minimum stage (0 of 2)',
  )
  await expect(field(summary, 'enemy-position-change')).toHaveAttribute('data-change-metres', '0')
  await expect(field(summary, 'emergency-serial')).toHaveCount(0)
  await expect(summary.locator('[data-row="emergency-aircraft"]')).toHaveCount(0)
  await expect(summary).not.toContainText('75 m')
  await expectReadOnlySummary(summary)

  const report = page.locator('.sortie-report')
  await expect(field(report, 'pilot-id')).toHaveText('P1')
  await expect(field(report, 'fate')).toHaveText('Returned')
  await expect(field(report, 'aircraft-condition')).toHaveText('Serviceable')
  await expect(field(report, 'victories')).toHaveText('0')
  await expect(report.locator('.assignment-notice')).toHaveCount(0)
  await expectNoHorizontalOverflow(page, 'solo 1280x720')
  await page.screenshot({ path: `${SHOT_DIR}/02-solo-clamped-victory-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([campaign])
})

test('failure at the forward cap reports delivered supply without inventing movement', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = failureAtCapCampaign()
  const missionId = 'mission-3-defence'
  await openReport(page, campaign, missionId)

  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(field(summary, 'objective')).toHaveText('Failed')
  await expect(field(summary, 'failure-reason')).toHaveText('Left the 1 km defence perimeter')
  await expect(field(summary, 'start-control')).toHaveText('20%')
  await expect(field(summary, 'end-control')).toHaveText('5%')
  await expect(field(summary, 'control-change')).toHaveText('-15 pp')
  await expect(field(summary, 'enemy-supply')).toHaveText('Delivered')
  await expect(field(summary, 'enemy-stage')).toHaveText('2 \u2192 2 of 2 (at cap)')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-start-stage', '2')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-end-stage', '2')
  await expect(field(summary, 'enemy-stage')).toHaveAttribute('data-at-cap', 'true')
  await expect(field(summary, 'enemy-position-change')).toHaveText(
    'No change \u2014 already at the forward cap (2 of 2)',
  )
  await expect(field(summary, 'enemy-position-change')).toHaveAttribute('data-change-metres', '0')
  await expect(field(summary, 'enemy-position-change')).toHaveAttribute('data-at-cap', 'true')
  await expect(summary).not.toContainText('75 m closer')
  await expect(field(summary, 'emergency-serial')).toHaveCount(0)
  await expectReadOnlySummary(summary)
  await expectNoHorizontalOverflow(page, 'cap 1280x720')
  await page.screenshot({ path: `${SHOT_DIR}/03-failure-at-cap-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([campaign])
})

test('withdrawal and later operations stay separate across reopening, reload and storage', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = withdrawalCampaign()
  const firstId = 'mission-1-patrol'
  const secondId = 'mission-2-defence'
  await openReport(page, campaign, firstId)

  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(summary).toHaveAttribute('data-mission-id', firstId)
  await expect(field(summary, 'objective')).toHaveText('Withdrawn')
  await expect(field(summary, 'failure-reason')).toHaveCount(0)
  await expect(field(summary, 'start-control')).toHaveText('50%')
  await expect(field(summary, 'end-control')).toHaveText('49%')
  await expect(field(summary, 'control-change')).toHaveText('-1 pp')
  await expect(field(summary, 'enemy-supply')).toHaveText('Unchanged')
  await expect(field(summary, 'enemy-supply')).toHaveAttribute('data-supply', 'unchanged')
  await expect(field(summary, 'enemy-stage')).toHaveText('0 \u2192 0 of 2 (at minimum)')
  await expect(field(summary, 'enemy-position-change')).toHaveText('No change')
  await expect(field(summary, 'emergency-serial')).toHaveCount(0)
  await expect(summary).not.toContainText('49% \u2192 64%')
  await expect(summary).not.toContainText('+15 pp')
  await expect(page.locator('.sortie-report')).toHaveCount(1)
  await expect(field(page.locator('.sortie-report'), 'victories')).toHaveText('1')
  await page.screenshot({ path: `${SHOT_DIR}/04-withdrawal-1280x720.png` })
  expect(await readCampaigns(page)).toEqual([campaign])

  await page.reload()
  await page.goto(reportUrl(campaign, firstId))
  await expect(page.locator('.sector-report')).toHaveAttribute('data-mission-id', firstId)
  await expect(field(page.locator('.sector-report'), 'objective')).toHaveText('Withdrawn')
  expect(await readCampaigns(page)).toEqual([campaign])

  await page.goto(reportUrl(campaign, secondId))
  const second = page.locator('.sector-report')
  await expect(second).toHaveAttribute('data-mission-id', secondId)
  await expect(second).toHaveAttribute('data-mission', 'defence')
  await expect(field(second, 'objective')).toHaveText('Completed')
  await expect(field(second, 'start-control')).toHaveText('49%')
  await expect(field(second, 'end-control')).toHaveText('64%')
  await expect(field(second, 'control-change')).toHaveText('+15 pp')
  await expect(field(second, 'enemy-supply')).toHaveText('Denied')
  await expect(second).not.toContainText('50% \u2192 49%')
  await expect(second).not.toContainText('-1 pp')
  await expect(page.locator('.sortie-report')).toHaveCount(1)
  expect(await readCampaigns(page)).toEqual([campaign])
})

test('historical v2 save shows only its recorded result while preserving pilot reports', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const campaign = historicalV2Campaign()
  const missionId = 'mission-old-patrol'
  await openReport(page, campaign, missionId)

  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(summary).toHaveAttribute('data-state', 'historical')
  await expect(summary).toHaveAttribute('data-mission-id', missionId)
  await expect(field(summary, 'objective')).toHaveText('Completed')
  for (const unsupported of [
    'failure-reason', 'start-control', 'end-control', 'control-change', 'control-bound',
    'enemy-supply', 'enemy-stage', 'enemy-position-change', 'emergency-serial',
  ]) {
    await expect(field(summary, unsupported)).toHaveCount(0)
  }
  await expect(field(summary, 'historical-note')).toHaveText(
    'No strategic record was filed for this earlier sortie. Battlefield consequences and emergency aircraft are not available.',
  )
  await expectReadOnlySummary(summary)
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  const reports = page.locator('.sortie-report')
  await expect(field(reports.nth(0), 'pilot-id')).toHaveText('P1')
  await expect(field(reports.nth(0), 'victories')).toHaveText('2')
  await expect(field(reports.nth(1), 'pilot-id')).toHaveText('P2')
  await expect(field(reports.nth(1), 'victories')).toHaveText('0')
  await expectNoHorizontalOverflow(page, 'historical 390x844')
  await page.screenshot({ path: `${SHOT_DIR}/05-historical-save-390x844.png` })
  expect(await readCampaigns(page)).toEqual([campaign])
})
