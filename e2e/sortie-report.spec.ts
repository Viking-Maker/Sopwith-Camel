import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type { Aircraft, Campaign, Outcome, Pilot } from '../src/campaign/campaign'
import type { SortieReportInput } from '../src/campaign/presentation/sortie-report'

declare global {
  interface Window {
    sortieReportApi: {
      createSortieReport: (input: SortieReportInput) => HTMLElement
    }
    __sortieReportXss?: boolean
  }
}

const SHOT_DIR = 'docs/screenshots/ds11'
mkdirSync(SHOT_DIR, { recursive: true })

const reportCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/sortie-report.css', import.meta.url)),
  'utf8',
)
const noticeCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/assignment-notice.css', import.meta.url)),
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
  #sortie-report-stage {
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
    <title>Sortie report fixture</title>
  </head>
  <body>
    <main id="sortie-report-stage"></main>
  </body>
</html>`

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
] as const
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew'] as const

type HistoryEntry = Outcome & { date: string }

function pilot(number: number, overrides: Partial<Pilot> = {}): Pilot {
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

function camel(id: string, status: Aircraft['status'] = 'serviceable', sorties = 0): Aircraft {
  return { id, model: 'camel', status, sorties }
}

function entry(id: string, overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id,
    date: '1918-04-03',
    pilotId: 'P2',
    aircraftId: 'B7214',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    ...overrides,
  }
}

function makeCampaign(options: {
  id?: string
  pilots: Pilot[]
  history?: HistoryEntry[]
  date?: string
  playerId?: string
  aircraft?: Aircraft[]
  squadron?: string
}): Campaign {
  const history = options.history ?? []
  const revision = history.length + 1
  return {
    version: 1,
    chapter: 1918,
    id: options.id ?? 'report-slot',
    revision,
    parentRevision: revision === 1 ? null : revision - 1,
    seed: 12345,
    date: options.date ?? '1918-04-08',
    squadron: {
      name: options.squadron ?? 'No. 43 Squadron',
      faction: 'allied',
      playerId: options.playerId ?? 'P1',
      reputation: 0,
    },
    pilots: options.pilots,
    aircraft: options.aircraft ?? [camel('B7214'), camel('B7218'), camel('B7225')],
    history,
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function standardPilots(): Pilot[] {
  return [
    pilot(1, { role: 'player', name: 'Arthur William Bigglesworth' }),
    pilot(2, { name: 'René Paul Fonck' }),
    pilot(3, { name: 'Hugh Fraser Campbell' }),
  ]
}

function returnedLostCampaign(): Campaign {
  return makeCampaign({
    id: 'returned-lost',
    pilots: standardPilots(),
    aircraft: [camel('B7214', 'lost', 1), camel('B7218', 'damaged', 1), camel('B7225')],
    history: [
      entry('o-returned-lost', {
        date: '1918-04-03',
        pilotId: 'P2',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'lost',
        victories: 2,
      }),
      entry('o-later', {
        date: '1918-04-04',
        pilotId: 'P1',
        aircraftId: 'B7218',
        fate: 'returned',
        condition: 'damaged',
        victories: 0,
      }),
    ],
    date: '1918-04-05',
  })
}

function damagedCampaign(): Campaign {
  return makeCampaign({
    id: 'damaged',
    pilots: [
      ...standardPilots(),
      pilot(4, { name: 'Arjan Singh Chand', posted: '1918-04-07' }),
    ],
    aircraft: [camel('B7214'), camel('B7218', 'damaged', 2)],
    history: [
      entry('o-damaged', {
        date: '1918-04-04',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'returned',
        condition: 'damaged',
        victories: 0,
      }),
    ],
    date: '1918-04-05',
  })
}

function sameNameKilledCampaign(): Campaign {
  return makeCampaign({
    id: 'same-name-killed',
    pilots: [
      pilot(1, {
        role: 'player',
        name: 'Arthur William Bigglesworth',
        rank: 'Captain',
        origin: 'England',
        age: 25,
        victories: 7,
        medals: ['Distinguished Flying Cross'],
      }),
      pilot(2, {
        status: 'killed',
        name: 'Arthur William Bigglesworth',
        rank: 'Lieutenant',
        origin: 'Scotland',
        age: 24,
        posted: '1918-04-01',
        victories: 4,
        sorties: 8,
        medals: ['Military Cross'],
      }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, {
        status: 'active',
        name: 'Arthur William Bigglesworth',
        rank: 'Second Lieutenant',
        origin: 'Australia',
        age: 19,
        posted: '1918-04-07',
      }),
    ],
    aircraft: [camel('B7214'), camel('B7218', 'lost', 1)],
    history: [
      entry('o-killed', {
        date: '1918-04-06',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'killed',
        condition: 'lost',
        victories: 3,
      }),
    ],
    date: '1918-04-08',
  })
}

function capturedPlayerCampaign(): Campaign {
  return makeCampaign({
    id: 'captured-player',
    pilots: [
      pilot(1, {
        role: 'player',
        status: 'captured',
        name: 'Malcolm Marsh',
        rank: 'Captain',
        origin: 'England',
        age: 21,
        victories: 5,
        medals: ['Military Cross'],
      }),
      pilot(2, { name: 'René Paul Fonck' }),
      pilot(3, { name: 'Hugh Fraser Campbell' }),
      pilot(4, {
        role: 'player',
        status: 'active',
        name: 'John Ward',
        rank: 'Second Lieutenant',
        origin: 'Wales',
        age: 20,
        posted: '1918-04-09',
      }),
    ],
    playerId: 'P4',
    aircraft: [camel('B7214', 'damaged', 2), camel('B7218')],
    history: [
      entry('o-captured', {
        date: '1918-04-06',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'captured',
        condition: 'damaged',
        victories: 1,
      }),
    ],
    date: '1918-04-09',
  })
}

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/sortie-report.ts',
        name: 'sortieReportApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing sortie report bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing sortie report chunk')
  bundleScript = chunk.code
})

async function openReport(page: Page, input: SortieReportInput): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: reportCss })
  await page.addStyleTag({ content: noticeCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(reportInput => {
    const stage = document.getElementById('sortie-report-stage')
    if (!stage) throw new Error('Sortie report fixture stage is missing')
    stage.replaceChildren(window.sortieReportApi.createSortieReport(reportInput))
  }, input)
  return page.locator('.sortie-report')
}

async function expectReadOnly(report: Locator): Promise<void> {
  await expect(
    report.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const report = document.querySelector<HTMLElement>('.sortie-report')
    if (!report) throw new Error('Sortie report is missing')
    const rect = report.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      reportScrollWidth: report.scrollWidth,
      reportClientWidth: report.clientWidth,
      left: rect.left,
      right: rect.right,
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.reportScrollWidth).toBeLessThanOrEqual(metrics.reportClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth)
}

test('returned pilot without the aircraft keeps fate, condition, victories and objective separate', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = returnedLostCampaign()
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'o-returned-lost',
    objectiveResult: 'Patrol completed; enemy movement reported.',
  })

  await expect(report).toHaveAttribute('data-state', 'found')
  await expect(report).toHaveAttribute('data-outcome-id', 'o-returned-lost')
  await expect(report).toHaveAttribute('data-fate', 'returned')
  await expect(report).toHaveAttribute('data-condition', 'lost')
  await expect(report.getByRole('heading', { level: 2, name: 'Sortie report' })).toBeVisible()
  await expect(report.locator('[data-field="date"]')).toHaveText('3 April 1918')
  await expect(report.locator('[data-field="squadron"]')).toHaveText('No. 43 Squadron')
  await expect(report.locator('[data-field="pilot-name"]')).toHaveText('René Paul Fonck')
  await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(report.locator('[data-field="aircraft-serial"]')).toHaveText('B7214')
  await expect(report.locator('[data-field="fate"]')).toHaveText('Returned')
  await expect(report.locator('[data-field="aircraft-condition"]')).toHaveText('Lost')
  await expect(report.locator('[data-field="victories"]')).toHaveText('2')
  await expect(report.locator('[data-section="objective-result"]')).toHaveCount(1)
  await expect(report.locator('[data-section="objective-result"] h3')).toHaveText('Objective result')
  await expect(report.locator('[data-field="objective-result"]')).toHaveText(
    'Patrol completed; enemy movement reported.',
  )
  await expect(report.locator('[data-section="objective-result"] [data-field]')).toHaveCount(1)
  await expect(report.locator('.assignment-notice')).toHaveCount(0)
  await expectReadOnly(report)
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('damaged aircraft returns without an inferred objective or replacement notice', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const campaign = damagedCampaign()
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'o-damaged',
    objectiveResult: '   ',
    replacementPilotId: 'P4',
  })

  await expect(report.locator('[data-field="fate"]')).toHaveText('Returned')
  await expect(report.locator('[data-field="aircraft-condition"]')).toHaveText('Damaged')
  await expect(report.locator('[data-field="victories"]')).toHaveText('0')
  await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(report.locator('[data-field="aircraft-serial"]')).toHaveText('B7218')
  await expect(report.locator('[data-section="objective-result"]')).toHaveCount(0)
  await expect(report.locator('[data-field="objective-result"]')).toHaveCount(0)
  await expect(report.locator('.assignment-notice')).toHaveCount(0)
  await expectReadOnly(report)
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('killed pilot resolves original by ID and appends same-name wingman replacement posting', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = sameNameKilledCampaign()
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'o-killed',
    objectiveResult: 'Escort failed to reach the objective.',
    replacementPilotId: 'P4',
  })

  await expect(report.locator('[data-field="pilot-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(report.locator('[data-field="fate"]')).toHaveText('Killed in action')
  await expect(report.locator('[data-field="aircraft-condition"]')).toHaveText('Lost')
  await expect(report.locator('[data-field="victories"]')).toHaveText('3')

  const notice = report.locator('.assignment-notice')
  await expect(notice).toHaveCount(1)
  await expect(notice).toHaveAttribute('data-role', 'wingman')
  await expect(notice.getByRole('heading', { level: 2, name: 'Replacement wingman assigned' })).toBeVisible()
  await expect(notice.locator('.assignment-notice__row[data-field="name"] dd')).toHaveText(
    'Arthur William Bigglesworth',
  )
  await expect(notice.locator('.assignment-notice__row[data-field="rank"] dd')).toHaveText(
    'Second Lieutenant',
  )
  await expect(notice.locator('.assignment-notice__row[data-field="age"] dd')).toHaveText('19')
  await expect(notice.locator('.assignment-notice__row[data-field="origin"] dd')).toHaveText('Australia')
  await expect(notice.locator('.assignment-notice__row[data-field="squadron"] dd')).toHaveText('No. 43 Squadron')
  await expect(notice.locator('.assignment-notice__row[data-field="date"] dd')).toHaveText('7 April 1918')
  await expect(notice).not.toContainText('Military Cross')
  await expect(notice).not.toContainText('Distinguished Flying Cross')
  await expect(notice).not.toContainText('4 victories')
  await expect(notice).not.toContainText('Captain')
  await expectReadOnly(report)
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('captured player resolves former pilot and appends active player replacement with posting date', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const campaign = capturedPlayerCampaign()
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'o-captured',
    objectiveResult: 'Pilot captured; aircraft damaged.',
    replacementPilotId: 'P4',
  })

  await expect(report.locator('[data-field="pilot-name"]')).toHaveText('Malcolm Marsh')
  await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P1')
  await expect(report.locator('[data-field="fate"]')).toHaveText('Captured')
  await expect(report.locator('[data-field="aircraft-condition"]')).toHaveText('Damaged')
  await expect(report.locator('[data-field="victories"]')).toHaveText('1')

  const notice = report.locator('.assignment-notice')
  await expect(notice).toHaveCount(1)
  await expect(notice).toHaveAttribute('data-role', 'player')
  await expect(notice.getByRole('heading', { level: 2, name: 'Report for duty' })).toBeVisible()
  await expect(notice.locator('.assignment-notice__row[data-field="name"] dd')).toHaveText('John Ward')
  await expect(notice.locator('.assignment-notice__row[data-field="rank"] dd')).toHaveText('Second Lieutenant')
  await expect(notice.locator('.assignment-notice__row[data-field="age"] dd')).toHaveText('20')
  await expect(notice.locator('.assignment-notice__row[data-field="origin"] dd')).toHaveText('Wales')
  await expect(notice.locator('.assignment-notice__row[data-field="date"] dd')).toHaveText('9 April 1918')
  await expect(notice).not.toContainText('Malcolm Marsh')
  await expect(notice).not.toContainText('Military Cross')
  await expect(notice).not.toContainText('Captain')
  await expectReadOnly(report)
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('missing outcome stays neutral and does not substitute the latest pilot, outcome or replacement', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = returnedLostCampaign()
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'missing-outcome',
    objectiveResult: 'Should not be displayed.',
    replacementPilotId: 'P2',
  })

  await expect(report).toHaveAttribute('data-state', 'missing')
  await expect(report.locator('[data-field="missing-outcome"]')).toHaveText(
    'Sortie record not found in the committed campaign.',
  )
  await expect(report.locator('[data-field="pilot-name"]')).toHaveCount(0)
  await expect(report.locator('[data-field="pilot-id"]')).toHaveCount(0)
  await expect(report.locator('[data-field="aircraft-serial"]')).toHaveCount(0)
  await expect(report.locator('[data-field="fate"]')).toHaveCount(0)
  await expect(report.locator('[data-field="aircraft-condition"]')).toHaveCount(0)
  await expect(report.locator('[data-field="victories"]')).toHaveCount(0)
  await expect(report.locator('[data-field="objective-result"]')).toHaveCount(0)
  await expect(report.locator('.assignment-notice')).toHaveCount(0)
  await expect(report).not.toContainText('René Paul Fonck')
  await expect(report).not.toContainText('B7214')
  await expect(report).not.toContainText('3 April 1918')
  await expect(report).not.toContainText('4 April 1918')
  await expect(report).not.toContainText('Should not be displayed.')
  await expectReadOnly(report)
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

test('no replacement is appended without a valid distinct active same-role replacement', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const campaign = makeCampaign({
    id: 'no-valid-replacement',
    pilots: [
      pilot(1, { role: 'player', name: 'Player One' }),
      pilot(2, { status: 'killed', name: 'Fallen Wingman' }),
      pilot(3, { status: 'active', name: 'Valid Wingman' }),
      pilot(4, { status: 'captured', name: 'Captured Wingman' }),
    ],
    aircraft: [camel('B7214'), camel('B7218', 'lost', 1)],
    history: [
      entry('o-killed', {
        date: '1918-04-05',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'killed',
        condition: 'lost',
        victories: 2,
      }),
    ],
    date: '1918-04-06',
  })
  const snapshot = structuredClone(campaign)

  const cases: (string | undefined)[] = [undefined, '', '   ', 'P2', 'P1', 'P4', 'P999']
  for (const replacementPilotId of cases) {
    const report = await openReport(page, { campaign, outcomeId: 'o-killed', replacementPilotId })
    await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P2')
    await expect(report.locator('[data-field="pilot-name"]')).toHaveText('Fallen Wingman')
    await expect(report.locator('[data-field="fate"]')).toHaveText('Killed in action')
    await expect(report.locator('.assignment-notice')).toHaveCount(0)
    await expectReadOnly(report)
  }

  const missingPilotCampaign = makeCampaign({
    id: 'missing-original',
    pilots: [
      pilot(1, { role: 'player' }),
      pilot(3, { status: 'active', name: 'Valid Wingman' }),
    ],
    history: [
      entry('o-missing-pilot', {
        pilotId: 'P9',
        fate: 'killed',
        condition: 'lost',
      }),
    ],
  })
  const missingPilotSnapshot = structuredClone(missingPilotCampaign)
  const report = await openReport(page, {
    campaign: missingPilotCampaign,
    outcomeId: 'o-missing-pilot',
    replacementPilotId: 'P3',
  })
  await expect(report.locator('[data-field="pilot-id"]')).toHaveText('P9')
  await expect(report.locator('[data-field="pilot-name"]')).toHaveText('Unknown pilot')
  await expect(report.locator('.assignment-notice')).toHaveCount(0)
  expect(missingPilotCampaign).toEqual(missingPilotSnapshot)
  expect(campaign).toEqual(snapshot)
})

test('supplied strings render as literal text and never create markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const campaign = makeCampaign({
    id: 'hostile',
    squadron: '<img src=x onerror="window.__sortieReportXss = true"> Squadron',
    pilots: [
      pilot(1, { role: 'player' }),
      pilot(2, {
        status: 'killed',
        name: '<b>Bold</b> &amp; "quoted"',
        rank: '<script>window.__sortieReportXss = true</script>',
        origin: '<em>Origin</em>' as Pilot['origin'],
        age: 23,
        posted: '1918-04-01',
      }),
      pilot(4, {
        status: 'active',
        name: '<a href="#x">Replacement</a>',
        rank: '<i>Rank</i>',
        origin: '<img src=x onerror="window.__sortieReportXss = true">' as Pilot['origin'],
        age: 19,
        posted: 'not-a-day',
      }),
    ],
    aircraft: [camel('<button type="button">Misclick</button> B7218', 'lost', 1)],
    history: [
      entry('hostile-outcome', {
        date: 'not-a-day',
        pilotId: 'P2',
        aircraftId: '<button type="button">Misclick</button> B7218',
        fate: 'killed',
        condition: 'lost',
        victories: 1,
      }),
    ],
  })
  const snapshot = structuredClone(campaign)
  const report = await openReport(page, {
    campaign,
    outcomeId: 'hostile-outcome',
    objectiveResult: '<em>Objective</em> with <input value="x">',
    replacementPilotId: 'P4',
  })

  await expect(report.locator('img, script, button, b, em, i, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(report)
  await expect(report.locator('.sortie-report__letterhead [data-field="date"]')).toHaveText('Unknown date')
  await expect(report.locator('.sortie-report__letterhead [data-field="squadron"]')).toHaveText(
    campaign.squadron.name,
  )
  await expect(report.locator('[data-field="pilot-name"]')).toHaveText('<b>Bold</b> &amp; "quoted"')
  await expect(report.locator('[data-field="aircraft-serial"]')).toHaveText(
    '<button type="button">Misclick</button> B7218',
  )
  await expect(report.locator('[data-field="objective-result"]')).toHaveText(
    '<em>Objective</em> with <input value="x">',
  )
  const notice = report.locator('.assignment-notice')
  await expect(notice.locator('.assignment-notice__row[data-field="name"] dd')).toHaveText(
    '<a href="#x">Replacement</a>',
  )
  await expect(notice.locator('.assignment-notice__row[data-field="rank"] dd')).toHaveText('<i>Rank</i>')
  await expect(notice.locator('.assignment-notice__row[data-field="date"] dd')).toHaveText('Unknown date')
  expect(await page.evaluate(() => window.__sortieReportXss)).toBeUndefined()
  await expectNoHorizontalOverflow(page)
  expect(campaign).toEqual(snapshot)
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test(`report is readable at ${viewport.width}x${viewport.height} with no horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const campaign = returnedLostCampaign()
    await openReport(page, {
      campaign,
      outcomeId: 'o-returned-lost',
      objectiveResult: 'Patrol completed; enemy movement reported.',
    })

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const article = document.querySelector<HTMLElement>('.sortie-report')!
      const rect = article.getBoundingClientRect()
      const size = (selector: string) => parseFloat(
        getComputedStyle(article.querySelector<HTMLElement>(selector)!).fontSize,
      )
      return {
        viewportWidth: root.clientWidth,
        documentScrollWidth: root.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        panel: {
          scrollWidth: article.scrollWidth,
          clientWidth: article.clientWidth,
          left: rect.left,
          right: rect.right,
          top: rect.top,
        },
        fontSizes: {
          title: size('.sortie-report__title'),
          kicker: size('.sortie-report__kicker'),
          blockTitle: size('.sortie-report__block-title'),
          name: size('.sortie-report__name'),
          badge: size('.sortie-report__badge'),
          statLabel: size('.sortie-report__stat-label'),
          statValue: size('.sortie-report__stat-value'),
          objective: size('.sortie-report__objective-text'),
        },
      }
    })

    expect(metrics.viewportWidth).toBe(viewport.width)
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.panel.scrollWidth).toBeLessThanOrEqual(metrics.panel.clientWidth)
    expect(metrics.panel.left).toBeGreaterThanOrEqual(0)
    expect(metrics.panel.right).toBeLessThanOrEqual(viewport.width)
    expect(metrics.panel.top).toBeGreaterThanOrEqual(0)
    expect(metrics.fontSizes.title).toBeGreaterThanOrEqual(22)
    expect(metrics.fontSizes.kicker).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.blockTitle).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.name).toBeGreaterThanOrEqual(16)
    expect(metrics.fontSizes.badge).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.statLabel).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.statValue).toBeGreaterThanOrEqual(16)
    expect(metrics.fontSizes.objective).toBeGreaterThanOrEqual(14)
  })
}

test('screenshots at 390x844, 844x390 and 1280x720', async ({ page }, testInfo) => {
  const shots = [
    {
      viewport: { width: 1280, height: 720 },
      file: '01-returned-lost-1280x720.png',
      campaign: returnedLostCampaign(),
      input: {
        outcomeId: 'o-returned-lost',
        objectiveResult: 'Patrol completed; enemy movement reported.',
      },
    },
    {
      viewport: { width: 390, height: 844 },
      file: '02-damaged-390x844.png',
      campaign: damagedCampaign(),
      input: { outcomeId: 'o-damaged' },
    },
    {
      viewport: { width: 844, height: 390 },
      file: '03-damaged-844x390.png',
      campaign: damagedCampaign(),
      input: { outcomeId: 'o-damaged' },
    },
    {
      viewport: { width: 1280, height: 720 },
      file: '04-killed-replacement-1280x720.png',
      campaign: sameNameKilledCampaign(),
      input: {
        outcomeId: 'o-killed',
        objectiveResult: 'Escort failed to reach the objective.',
        replacementPilotId: 'P4',
      },
    },
    {
      viewport: { width: 390, height: 844 },
      file: '05-captured-replacement-390x844.png',
      campaign: capturedPlayerCampaign(),
      input: {
        outcomeId: 'o-captured',
        objectiveResult: 'Pilot captured; aircraft damaged.',
        replacementPilotId: 'P4',
      },
    },
  ]

  for (const shot of shots) {
    await page.setViewportSize(shot.viewport)
    const report = await openReport(page, {
      campaign: shot.campaign,
      ...shot.input,
    })
    await expect(report).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${SHOT_DIR}/${shot.file}` })
    await testInfo.attach(shot.file, {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
  }
})
