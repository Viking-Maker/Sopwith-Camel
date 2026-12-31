import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type {
  SquadronNewsHistoryRow,
  SquadronNewsInput,
  SquadronNewsIssue,
  SquadronNewsPilot,
} from '../src/campaign/presentation/squadron-news'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds15'
mkdirSync(SHOT_DIR, { recursive: true })

declare global {
  interface Window {
    squadronNewsApi: {
      buildSquadronNews: (input: SquadronNewsInput) => SquadronNewsIssue
      createSquadronNews: (issue: SquadronNewsIssue) => HTMLElement
    }
    __squadronNewsXss?: boolean
  }
}

const newsCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/squadron-news.css', import.meta.url)),
  'utf8',
)

const fixtureCss = `
  html, body { margin: 0; padding: 0; }
  body {
    box-sizing: border-box;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: radial-gradient(circle at center, #1b2826, #0b1211);
  }
  #squadron-news-stage {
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
    <title>Squadron news fixture</title>
  </head>
  <body>
    <main id="squadron-news-stage"></main>
  </body>
</html>`

const PILOTS: readonly SquadronNewsPilot[] = [
  { id: 'p1', name: 'Arthur William Bigglesworth' },
  { id: 'p2', name: 'René Paul Fonck' },
  { id: 'p3', name: 'Hugh Fraser Campbell' },
  { id: 'p4', name: 'Arjan Singh Chand' },
  { id: 'p5', name: 'Pieter Jacobus Botha' },
]

function row(id: string, overrides: Partial<SquadronNewsHistoryRow> = {}): SquadronNewsHistoryRow {
  return {
    id,
    date: '1918-04-03',
    pilotId: 'p1',
    aircraftId: 'B3889',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    ...overrides,
  }
}

const MIXED_INPUT: SquadronNewsInput = {
  day: '1918-04-03',
  displayDate: '3 April 1918',
  squadronName: 'No. 43 Squadron',
  pilots: PILOTS,
  history: [
    row('o1', { pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 1 }),
    row('o2', { pilotId: 'p2', aircraftId: 'B6289', fate: 'killed', condition: 'lost', victories: 2 }),
    row('o3', { pilotId: 'p3', aircraftId: 'B1111', fate: 'captured', condition: 'damaged', victories: 0 }),
    row('o4', { pilotId: 'p4', aircraftId: 'B2222', fate: 'returned', condition: 'lost', victories: 1 }),
    row('other-day', { date: '1918-04-04', pilotId: 'p5', aircraftId: 'B3333', fate: 'killed', condition: 'lost', victories: 6 }),
  ],
}

const QUIET_INPUT: SquadronNewsInput = {
  day: '1918-04-03',
  displayDate: '3 April 1918',
  squadronName: 'No. 43 Squadron',
  pilots: PILOTS,
  history: [
    row('yesterday', { date: '1918-04-02', pilotId: 'p1', aircraftId: 'B3889', fate: 'killed', condition: 'lost', victories: 2 }),
  ],
}

const OPERATIONS_INPUT: SquadronNewsInput = {
  day: '1918-04-03',
  displayDate: '3 April 1918',
  squadronName: 'No. 43 Squadron',
  pilots: PILOTS,
  history: [
    row('m-patrol-1', {
      pilotId: 'p1', aircraftId: 'B3889', fate: 'returned', condition: 'serviceable', victories: 1,
      missionId: 'm-patrol', mission: 'patrol', objective: 'completed',
    }),
    row('m-patrol-2', {
      pilotId: 'p3', aircraftId: 'B6289', fate: 'killed', condition: 'lost', victories: 0,
      missionId: 'm-patrol', mission: 'patrol', objective: 'completed',
    }),
    // Duplicate row ID and another day must both be ignored.
    row('m-patrol-2', {
      pilotId: 'p2', aircraftId: 'B9999', fate: 'captured', condition: 'serviceable', victories: 50,
      missionId: 'm-dup', mission: 'intercept', objective: 'completed',
    }),
    row('m-intercept-1', {
      pilotId: 'p4', aircraftId: 'B1111', fate: 'returned', condition: 'damaged', victories: 2,
      missionId: 'm-intercept', mission: 'intercept', objective: 'withdrawn',
    }),
    row('m-defence-1', {
      pilotId: 'p5', aircraftId: 'B2222', fate: 'returned', condition: 'serviceable', victories: 0,
      missionId: 'm-defence', mission: 'defence', objective: 'failed',
    }),
    row('other-day', {
      date: '1918-04-04', pilotId: 'p2', aircraftId: 'B3333', fate: 'killed', condition: 'lost', victories: 6,
      missionId: 'm-old', mission: 'patrol', objective: 'failed',
    }),
  ],
}

const NEUTRAL_INPUT: SquadronNewsInput = {
  day: '1918-04-03',
  displayDate: '3 April 1918',
  squadronName: 'No. 43 Squadron',
  pilots: PILOTS,
  history: [
    row('unknown-pilot', {
      pilotId: 'ghost', aircraftId: 'B3889', victories: 0,
      missionId: 'm-unknown', mission: 'patrol', objective: 'completed',
    }),
    row('missing-fields', {
      pilotId: 'p1', aircraftId: 'B6289', missionId: 'm-missing',
    }),
    row('partial-fields', {
      pilotId: 'p2', aircraftId: 'B1111', missionId: 'm-partial', mission: 'defence',
    }),
    row('conflict-1', {
      pilotId: 'p1', aircraftId: 'B2222', missionId: 'm-conflict',
      mission: 'patrol', objective: 'completed',
    }),
    row('conflict-2', {
      pilotId: 'p2', aircraftId: 'B3333', missionId: 'm-conflict',
      mission: 'intercept', objective: 'failed',
    }),
    row('legacy-row', {
      pilotId: 'p4', aircraftId: 'B4444', fate: 'returned', condition: 'serviceable', victories: 0,
      mission: 'patrol', objective: 'completed',
    }),
  ],
}

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/squadron-news.ts',
        name: 'squadronNewsApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing squadron news bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing squadron news chunk')
  bundleScript = chunk.code
})

async function openNews(page: Page, input: SquadronNewsInput): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: newsCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(issueInput => {
    const stage = document.getElementById('squadron-news-stage')
    if (!stage) throw new Error('Squadron news fixture stage is missing')
    const issue = window.squadronNewsApi.buildSquadronNews(issueInput)
    stage.replaceChildren(window.squadronNewsApi.createSquadronNews(issue))
  }, input)
  return page.locator('.squadron-news')
}

async function expectReadOnly(article: Locator): Promise<void> {
  await expect(
    article.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

function item(article: Locator, kind: string): Locator {
  return article.locator(`.squadron-news__item[data-kind="${kind}"]`)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const article = document.querySelector<HTMLElement>('.squadron-news')
    if (!article) throw new Error('Squadron news is missing')
    const rect = article.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      articleScrollWidth: article.scrollWidth,
      articleClientWidth: article.clientWidth,
      left: rect.left,
      right: rect.right,
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.articleScrollWidth).toBeLessThanOrEqual(metrics.articleClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

test('mixed-outcome issue renders one headline, ordered items and separate totals', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const article = await openNews(page, MIXED_INPUT)

  await expect(article).toHaveAttribute('data-quiet', 'false')
  await expect(article).toHaveAttribute('data-day', '1918-04-03')
  await expect(article.getByRole('heading', { level: 2 })).toHaveCount(1)
  await expect(article.getByRole('heading', { level: 2, name: 'Losses and captures' })).toBeVisible()
  await expect(article).toHaveAccessibleName('Losses and captures')
  await expect(article.locator('[data-field="squadron"]')).toHaveText('No. 43 Squadron')
  await expect(article.locator('[data-field="display-date"]')).toHaveText('3 April 1918')

  await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('2')
  await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('2')
  await expect(article.locator('[data-total-value="victories"]')).toHaveText('4')
  await expect(article.locator('[data-total-value="returned"]')).toHaveText('2')
  await expect(article.locator('.squadron-news__total')).toHaveCount(4)

  const kinds = await article.locator('.squadron-news__item').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-kind') ?? ''),
  )
  expect(kinds).toEqual(['losses', 'victories', 'returns'])
  await expect(article.locator('.squadron-news__item')).toHaveCount(3)
  await expect(item(article, 'losses').getByRole('heading', { level: 3 })).toHaveText('Losses and captures')
  await expect(item(article, 'victories').getByRole('heading', { level: 3 })).toHaveText('Confirmed victories')
  await expect(item(article, 'returns').getByRole('heading', { level: 3 })).toHaveText('Returns')

  await expect(item(article, 'losses').locator('li')).toHaveText([
    'René Paul Fonck — killed; aircraft B6289 lost.',
    'Hugh Fraser Campbell — captured; aircraft B1111 damaged.',
    'Arjan Singh Chand — returned; aircraft B2222 lost.',
  ])
  await expect(item(article, 'victories').locator('li')).toHaveText([
    'Arthur William Bigglesworth — 1 confirmed victory.',
    'René Paul Fonck — 2 confirmed victories.',
    'Arjan Singh Chand — 1 confirmed victory.',
  ])
  await expect(item(article, 'returns').locator('li')).toHaveText([
    'Arthur William Bigglesworth — returned; aircraft B3889 serviceable.',
    'Arjan Singh Chand — returned; aircraft B2222 lost.',
  ])
  await expect(article).not.toContainText('Pieter Jacobus Botha')
  await expect(article).not.toContainText('B3333')
  await expectReadOnly(article)

  await testInfo.attach('squadron-news-mixed-1280x720.png', {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  })
})

test('quiet day renders the fallback with zero totals and no invented events', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const article = await openNews(page, QUIET_INPUT)

  await expect(article).toHaveAttribute('data-quiet', 'true')
  await expect(article.getByRole('heading', { level: 2, name: 'No sorties recorded' })).toBeVisible()
  await expect(article.locator('[data-field="squadron"]')).toHaveText('No. 43 Squadron')
  await expect(article.locator('[data-field="display-date"]')).toHaveText('3 April 1918')
  for (const total of ['pilotsLostOrCaptured', 'aircraftLost', 'victories', 'returned']) {
    await expect(article.locator(`[data-total-value="${total}"]`)).toHaveText('0')
  }
  await expect(article.locator('.squadron-news__item')).toHaveCount(1)
  await expect(item(article, 'quiet').getByRole('heading', { level: 3 })).toHaveText('Quiet day')
  await expect(item(article, 'quiet').locator('.squadron-news__quiet')).toHaveText(
    'No sorties were recorded for No. 43 Squadron on 3 April 1918.',
  )
  await expect(article.locator('.squadron-news__entries')).toHaveCount(0)
  const body = article.locator('.squadron-news__items')
  await expect(body).not.toContainText('killed')
  await expect(body).not.toContainText('captured')
  await expect(body).not.toContainText('lost')
  await expect(body).not.toContainText('victory')
  await expect(body).not.toContainText('B3889')
  await expect(article).not.toContainText('Arthur')
  await expectReadOnly(article)

  await testInfo.attach('squadron-news-quiet-844x390.png', {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  })
})

test('supplied strings render as literal text, never as markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const hostile: SquadronNewsInput = {
    day: '1918-04-03',
    displayDate: '<script>window.__squadronNewsXss = true</script>',
    squadronName: '<img src=x onerror="window.__squadronNewsXss = true"> Squadron',
    pilots: [
      {
        id: 'p1',
        name: '<b>Bold</b> &amp; "quoted"',
      },
    ],
    history: [
      row('h1', {
        pilotId: 'p1',
        aircraftId: '<button type="button">Misclick</button> B3889',
        fate: 'killed',
        condition: 'lost',
        victories: 1,
      }),
    ],
  }
  const article = await openNews(page, hostile)

  await expect(article.locator('img, script, button, b, em, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(article)
  await expect(article.locator('[data-field="squadron"]')).toHaveText(hostile.squadronName)
  await expect(article.locator('[data-field="display-date"]')).toHaveText(hostile.displayDate)
  await expect(item(article, 'losses').locator('li')).toHaveText([
    '<b>Bold</b> &amp; "quoted" — killed; aircraft <button type="button">Misclick</button> B3889 lost.',
  ])
  await expect(item(article, 'victories').locator('li')).toHaveText([
    '<b>Bold</b> &amp; "quoted" — 1 confirmed victory.',
  ])
  const rendered = await article.evaluate(element => element.textContent ?? '')
  expect(rendered).toContain(hostile.squadronName)
  expect(rendered).toContain(hostile.displayDate)
  expect(await page.evaluate(() => window.__squadronNewsXss)).toBeUndefined()
})

test('one operation per missionId shows actual outcomes, separate losses and personal credits', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const article = await openNews(page, OPERATIONS_INPUT)

  await expect(article).toHaveAttribute('data-quiet', 'false')
  await expect(article.locator('.squadron-news__operation')).toHaveCount(3)
  const operations = article.locator('.squadron-news__operation')
  expect(await operations.evaluateAll(elements => elements.map(element => element.getAttribute('data-mission-id')))).toEqual([
    'm-patrol', 'm-intercept', 'm-defence',
  ])
  expect(await operations.evaluateAll(elements => elements.map(element => element.getAttribute('data-objective')))).toEqual([
    'completed', 'withdrawn', 'failed',
  ])
  await expect(article.locator('.squadron-news__operation[data-mission-id="m-dup"]')).toHaveCount(0)
  await expect(article.locator('.squadron-news__operation[data-mission-id="m-old"]')).toHaveCount(0)

  const patrol = operations.nth(0)
  await expect(patrol).toHaveAttribute('data-mission', 'patrol')
  await expect(patrol).toHaveAttribute('data-record-state', 'recorded')
  await expect(patrol.locator('[data-field="operation-title"]')).toHaveText('Combat Patrol')
  await expect(patrol.locator('[data-field="operation-outcome"]')).toHaveText('Completed')
  await expect(patrol.locator('[data-field="operation-outcome"]')).toHaveAttribute('data-state', 'completed')
  await expect(patrol.locator('[data-field="operation-account"]')).toHaveText(
    'Arthur William Bigglesworth and Hugh Fraser Campbell flew a Combat Patrol. ' +
    'The objective was completed. One aircraft was lost. ' +
    'One pilot was killed; no pilots were captured. ' +
    'Arthur William Bigglesworth was credited with 1 confirmed victory. ' +
    'No strategic record was filed for this earlier sortie.',
  )

  // Withdrawal with confirmed victories keeps the personal credit intact but
  // never turns the objective into a mission victory.
  const interception = operations.nth(1)
  await expect(interception).toHaveAttribute('data-mission', 'intercept')
  await expect(interception.locator('[data-field="operation-title"]')).toHaveText('Interception')
  await expect(interception.locator('[data-field="operation-outcome"]')).toHaveText('Withdrawn')
  await expect(interception.locator('[data-field="operation-outcome"]')).toHaveAttribute('data-state', 'withdrawn')
  const interceptionAccount = interception.locator('[data-field="operation-account"]')
  await expect(interceptionAccount).toHaveText(
    'Arjan Singh Chand flew an Interception. The objective was withdrawn. ' +
    'No aircraft were lost. No pilots were killed or captured. ' +
    'Arjan Singh Chand was credited with 2 confirmed victories. ' +
    'No strategic record was filed for this earlier sortie.',
  )
  await expect(interceptionAccount).toContainText('The objective was withdrawn.')
  await expect(interceptionAccount).not.toContainText(/objective was completed|objective failed|objective was failed/i)

  const defence = operations.nth(2)
  await expect(defence).toHaveAttribute('data-mission', 'defence')
  await expect(defence.locator('[data-field="operation-title"]')).toHaveText('Airfield Defence')
  await expect(defence.locator('[data-field="operation-outcome"]')).toHaveText('Failed')
  await expect(defence.locator('[data-field="operation-outcome"]')).toHaveAttribute('data-state', 'failed')
  await expect(defence.locator('[data-field="operation-account"]')).toHaveText(
    'Pieter Jacobus Botha flew an Airfield Defence. The objective failed. ' +
    'No aircraft were lost. No pilots were killed or captured. ' +
    'No strategic record was filed for this earlier sortie.',
  )

  // Aircraft losses and casualties remain separate totals and separate prose.
  await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('1')
  await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('1')
  await expect(article.locator('[data-total-value="victories"]')).toHaveText('3')
  await expect(article.locator('[data-total-value="returned"]')).toHaveText('3')
  await expect(item(article, 'losses').getByRole('heading', { level: 3 })).toHaveText('Losses and captures')
  await expect(item(article, 'victories').locator('li')).toHaveText([
    'Arthur William Bigglesworth — 1 confirmed victory.',
    'Arjan Singh Chand — 2 confirmed victories.',
  ])
  await expect(item(article, 'returns').locator('li')).toHaveCount(3)
  await expectReadOnly(article)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/01-operations-1280x720.png`, fullPage: true })
})

test('unknown pilots and missing or contradictory mission data render neutral operation cards', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const article = await openNews(page, NEUTRAL_INPUT)

  const operations = article.locator('.squadron-news__operation')
  await expect(operations).toHaveCount(4)
  expect(await operations.evaluateAll(elements => elements.map(element => element.getAttribute('data-mission-id')))).toEqual([
    'm-unknown', 'm-missing', 'm-partial', 'm-conflict',
  ])
  await expect(article.locator('.squadron-news__operation[data-mission-id="legacy-row"]')).toHaveCount(0)

  const unknownPilot = operations.nth(0)
  await expect(unknownPilot.locator('[data-field="operation-title"]')).toHaveText('Combat Patrol')
  await expect(unknownPilot.locator('[data-field="operation-outcome"]')).toHaveText('Completed')
  await expect(unknownPilot.locator('[data-field="operation-account"]')).toContainText(
    'Unknown pilot flew a Combat Patrol.',
  )
  await expect(unknownPilot.locator('[data-field="operation-account"]')).toContainText(
    'The objective was completed.',
  )
  await expect(item(article, 'returns').locator('li')).toContainText([
    'Unknown pilot — returned; aircraft B3889 serviceable.',
    'Arjan Singh Chand — returned; aircraft B4444 serviceable.',
  ])

  const missing = operations.nth(1)
  await expect(missing).toHaveAttribute('data-mission', 'unknown')
  await expect(missing).toHaveAttribute('data-objective', 'unknown')
  await expect(missing).toHaveAttribute('data-record-state', 'incomplete')
  await expect(missing.locator('[data-field="operation-title"]')).toHaveText('Operation')
  await expect(missing.locator('[data-field="operation-outcome"]')).toHaveText('Outcome not recorded')
  await expect(missing.locator('[data-field="operation-outcome"]')).toHaveAttribute('data-state', 'unknown')
  await expect(missing.locator('[data-field="operation-account"]')).toContainText(
    'the mission type was not recorded',
  )
  await expect(missing.locator('[data-field="operation-account"]')).toContainText(
    'The objective outcome was not recorded.',
  )
  await expect(missing).not.toContainText(/completed|failed|withdrawn/i)

  const partial = operations.nth(2)
  await expect(partial).toHaveAttribute('data-mission', 'defence')
  await expect(partial).toHaveAttribute('data-objective', 'unknown')
  await expect(partial).toHaveAttribute('data-record-state', 'incomplete')
  await expect(partial.locator('[data-field="operation-title"]')).toHaveText('Airfield Defence')
  await expect(partial.locator('[data-field="operation-outcome"]')).toHaveText('Outcome not recorded')
  await expect(partial.locator('[data-field="operation-account"]')).toContainText(
    'The objective outcome was not recorded.',
  )
  await expect(partial).not.toContainText(/completed|failed|withdrawn/i)

  const conflict = operations.nth(3)
  await expect(conflict).toHaveAttribute('data-mission', 'unknown')
  await expect(conflict).toHaveAttribute('data-objective', 'unknown')
  await expect(conflict).toHaveAttribute('data-record-state', 'contradictory')
  await expect(conflict.locator('[data-field="operation-title"]')).toHaveText('Operation')
  await expect(conflict.locator('[data-field="operation-outcome"]')).toHaveText('Outcome unclear')
  await expect(conflict.locator('[data-field="operation-outcome"]')).toHaveAttribute(
    'data-state',
    'contradictory',
  )
  await expect(conflict.locator('[data-field="operation-account"]')).toContainText(
    'the records disagree on the mission type',
  )
  await expect(conflict.locator('[data-field="operation-account"]')).toContainText(
    'The records disagree on the objective outcome.',
  )
  await expect(conflict).not.toContainText(/completed|failed|withdrawn|Combat Patrol|Interception/i)

  await expectReadOnly(article)
  await expectNoHorizontalOverflow(page)
})

for (const viewport of [
  { width: 390, height: 844, shot: '02-operations-390x844.png' },
  { width: 844, height: 390, shot: '03-operations-844x390.png' },
]) {
  test(`operations edition stays readable without horizontal overflow at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const article = await openNews(page, OPERATIONS_INPUT)

    await expect(article.locator('.squadron-news__operation')).toHaveCount(3)
    await expect(article.locator('[data-field="operation-title"]')).toHaveText([
      'Combat Patrol', 'Interception', 'Airfield Defence',
    ])
    await expect(article.locator('[data-field="operation-outcome"]')).toHaveText([
      'Completed', 'Withdrawn', 'Failed',
    ])
    await expectReadOnly(article)
    await expectNoHorizontalOverflow(page)

    const cards = await article.locator('.squadron-news__operation').evaluateAll(elements =>
      elements.map(element => {
        const rect = element.getBoundingClientRect()
        const title = element.querySelector<HTMLElement>('.squadron-news__operation-title')
        const account = element.querySelector<HTMLElement>('.squadron-news__operation-account')
        return {
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          left: rect.left,
          right: rect.right,
          titleFont: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
          accountFont: account ? parseFloat(getComputedStyle(account).fontSize) : 0,
        }
      }),
    )
    for (const card of cards) {
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth)
      expect(card.left).toBeGreaterThanOrEqual(-1)
      expect(card.right).toBeLessThanOrEqual(viewport.width + 1)
      expect(card.titleFont).toBeGreaterThanOrEqual(16)
      expect(card.accountFont).toBeGreaterThanOrEqual(13)
    }
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}`, fullPage: true })
  })
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test(`mixed issue fits ${viewport.width}x${viewport.height} with readable type and no horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await openNews(page, MIXED_INPUT)

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const element = document.querySelector<HTMLElement>('.squadron-news')
      if (!element) throw new Error('Squadron news is missing')
      const rect = element.getBoundingClientRect()
      const describe = (node: HTMLElement) => {
        const nodeRect = node.getBoundingClientRect()
        return {
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          left: nodeRect.left,
          right: nodeRect.right,
        }
      }
      const headline = element.querySelector<HTMLElement>('.squadron-news__headline')
      const totalLabel = element.querySelector<HTMLElement>('.squadron-news__total dt')
      const totalValue = element.querySelector<HTMLElement>('.squadron-news__total dd')
      const entry = element.querySelector<HTMLElement>('.squadron-news__entries li')
      if (!headline || !totalLabel || !totalValue || !entry) {
        throw new Error('Squadron news content is missing')
      }
      return {
        viewportWidth: root.clientWidth,
        viewportHeight: root.clientHeight,
        documentScrollWidth: root.scrollWidth,
        documentScrollHeight: root.scrollHeight,
        bodyScrollWidth: document.body.scrollWidth,
        panel: {
          ...describe(element),
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
        },
        totals: Array.from(element.querySelectorAll<HTMLElement>('.squadron-news__total')).map(describe),
        items: Array.from(element.querySelectorAll<HTMLElement>('.squadron-news__item')).map(describe),
        entries: Array.from(element.querySelectorAll<HTMLElement>('.squadron-news__entries li')).map(item => ({
          text: item.textContent ?? '',
          ...describe(item),
        })),
        fontSizes: {
          headline: parseFloat(getComputedStyle(headline).fontSize),
          totalLabel: parseFloat(getComputedStyle(totalLabel).fontSize),
          totalValue: parseFloat(getComputedStyle(totalValue).fontSize),
          entry: parseFloat(getComputedStyle(entry).fontSize),
        },
      }
    })

    expect(metrics.viewportWidth).toBe(viewport.width)
    expect(metrics.viewportHeight).toBe(viewport.height)
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.panel.scrollWidth).toBeLessThanOrEqual(metrics.panel.clientWidth)
    expect(metrics.panel.left).toBeGreaterThanOrEqual(0)
    expect(metrics.panel.right).toBeLessThanOrEqual(viewport.width)
    expect(metrics.panel.top).toBeGreaterThanOrEqual(0)
    expect(metrics.panel.bottom).toBeLessThanOrEqual(viewport.height)
    expect(metrics.documentScrollHeight).toBeLessThanOrEqual(viewport.height)
    expect(metrics.entries).toHaveLength(8)

    for (const node of [...metrics.totals, ...metrics.items, ...metrics.entries]) {
      expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth)
      expect(node.left).toBeGreaterThanOrEqual(0)
      expect(node.right).toBeLessThanOrEqual(viewport.width)
    }
    expect(metrics.fontSizes.headline).toBeGreaterThanOrEqual(22)
    expect(metrics.fontSizes.totalLabel).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.totalValue).toBeGreaterThanOrEqual(18)
    expect(metrics.fontSizes.entry).toBeGreaterThanOrEqual(14)
  })
}

test('long unbroken names and aircraft wrap at compact width without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const longName = `Maximilian-Constantine von-Habsburg-Lothringen-Wittelsbach-${'W'.repeat(80)}`
  const longAircraft = `B${'3889'.repeat(20)}`
  const article = await openNews(page, {
    day: '1918-04-03',
    displayDate: '3 April 1918',
    squadronName: 'No. 43 Squadron, Royal Air Force, 1st Wing, IX Brigade',
    pilots: [{ id: 'p1', name: longName }],
    history: [
      row('long-1', {
        pilotId: 'p1',
        aircraftId: longAircraft,
        fate: 'returned',
        condition: 'lost',
        victories: 1,
      }),
    ],
  })

  await expect(item(article, 'losses').locator('li')).toContainText(longName)
  await expect(item(article, 'losses').locator('li')).toContainText(longAircraft)
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const element = document.querySelector<HTMLElement>('.squadron-news')
    if (!element) throw new Error('Squadron news is missing')
    const rect = element.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      panelScrollWidth: element.scrollWidth,
      panelClientWidth: element.clientWidth,
      left: rect.left,
      right: rect.right,
      entries: Array.from(element.querySelectorAll<HTMLElement>('.squadron-news__entries li')).map(node => {
        const nodeRect = node.getBoundingClientRect()
        return {
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          left: nodeRect.left,
          right: nodeRect.right,
        }
      }),
    }
  })
  expect(metrics.viewportWidth).toBe(390)
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(390)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(390)
  expect(metrics.panelScrollWidth).toBeLessThanOrEqual(metrics.panelClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(390)
  for (const entry of metrics.entries) {
    expect(entry.scrollWidth).toBeLessThanOrEqual(entry.clientWidth)
    expect(entry.left).toBeGreaterThanOrEqual(0)
    expect(entry.right).toBeLessThanOrEqual(390)
  }
})

interface SavedPilot {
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

interface SavedOutcome {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
  missionId: string
  mission: 'patrol' | 'intercept' | 'defence'
  objective: 'completed' | 'failed' | 'withdrawn'
  health: number
}

interface SavedCampaign {
  version: 2
  chapter: 1918
  id: string
  revision: 2
  parentRevision: 1
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: SavedPilot[]
  aircraft: { id: string; model: 'camel'; status: 'serviceable' | 'damaged' | 'lost'; sorties: number }[]
  history: SavedOutcome[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

function savedCampaign(): SavedCampaign {
  return {
    version: 2,
    chapter: 1918,
    id: 'ds15-saved-edition',
    revision: 2,
    parentRevision: 1,
    seed: 12345,
    date: '1918-04-02',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      {
        id: 'P1',
        name: 'Arthur William Bigglesworth',
        role: 'player',
        status: 'active',
        age: 21,
        rank: 'Second Lieutenant',
        victories: 1,
        sorties: 9,
        medals: ['Military Cross'],
        health: 0.7,
        posted: '1918-04-01',
        origin: 'England',
        portrait: 'alder',
      },
      {
        id: 'P2',
        name: 'Hugh Fraser Campbell',
        role: 'wingman',
        status: 'active',
        age: 22,
        rank: 'Captain',
        victories: 0,
        sorties: 5,
        medals: [],
        health: 1,
        posted: '1918-04-01',
        origin: 'Scotland',
        portrait: 'birch',
      },
    ],
    aircraft: [
      { id: 'B7214', model: 'camel', status: 'serviceable', sorties: 1 },
      { id: 'B7218', model: 'camel', status: 'lost', sorties: 1 },
      { id: 'B7225', model: 'camel', status: 'serviceable', sorties: 0 },
      { id: 'B7231', model: 'camel', status: 'serviceable', sorties: 0 },
    ],
    history: [
      {
        id: 'patrol-1-a',
        date: '1918-04-01',
        pilotId: 'P1',
        aircraftId: 'B7214',
        fate: 'returned',
        condition: 'serviceable',
        victories: 1,
        missionId: 'patrol-1',
        mission: 'patrol',
        objective: 'withdrawn',
        health: 0.7,
      },
      {
        id: 'patrol-1-b',
        date: '1918-04-01',
        pilotId: 'P2',
        aircraftId: 'B7218',
        fate: 'returned',
        condition: 'lost',
        victories: 0,
        missionId: 'patrol-1',
        mission: 'patrol',
        objective: 'withdrawn',
        health: 1,
      },
    ],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

async function seedSavedCampaign(page: Page, record: SavedCampaign): Promise<void> {
  await page.evaluate(async entry => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sopwith-camel.campaigns', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('slots', 'readwrite')
        tx.objectStore('slots').put(entry)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        tx.onabort = () => { db.close(); reject(tx.error) }
      }
    })
  }, record)
}

async function readSavedCampaigns(page: Page): Promise<SavedCampaign[]> {
  return page.evaluate(() => new Promise<SavedCampaign[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns', 1)
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => { db.close(); resolve(request.result as SavedCampaign[]) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

test('saved v2 edition uses the mission date after filing, groups the crew and leaves IndexedDB unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = savedCampaign()
  await page.goto('/')
  await seedSavedCampaign(page, seeded)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()

  const newsButton = page.getByRole('button', { name: 'Latest newspaper', exact: true })
  await expect(newsButton).toBeVisible()
  expect(await readSavedCampaigns(page)).toEqual([seeded])

  await newsButton.tap()
  const article = page.locator('.squadron-news')
  await expect(article).toBeVisible()
  await expect(article).toHaveAttribute('data-day', '1918-04-01')
  await expect(article.locator('[data-field="display-date"]')).toHaveText('1 April 1918')
  await expect(page.locator('.campaign-paper > header time')).toHaveText('2 April 1918')

  const operations = article.locator('.squadron-news__operation')
  await expect(operations).toHaveCount(1)
  const operation = operations.first()
  await expect(operation).toHaveAttribute('data-mission-id', 'patrol-1')
  await expect(operation.locator('[data-field="operation-title"]')).toHaveText('Combat Patrol')
  await expect(operation.locator('[data-field="operation-outcome"]')).toHaveText('Withdrawn')
  await expect(operation.locator('[data-field="operation-account"]')).toHaveText(
    'Arthur William Bigglesworth and Hugh Fraser Campbell flew a Combat Patrol. ' +
    'The objective was withdrawn. One aircraft was lost. ' +
    'No pilots were killed or captured. ' +
    'Arthur William Bigglesworth was credited with 1 confirmed victory. ' +
    'No strategic record was filed for this earlier sortie.',
  )
  await expect(article.locator('[data-total-value="pilotsLostOrCaptured"]')).toHaveText('0')
  await expect(article.locator('[data-total-value="aircraftLost"]')).toHaveText('1')
  await expect(article.locator('[data-total-value="victories"]')).toHaveText('1')
  await expect(article.locator('[data-total-value="returned"]')).toHaveText('2')
  await expect(item(article, 'victories').locator('li')).toHaveText([
    'Arthur William Bigglesworth — 1 confirmed victory.',
  ])
  await expect(item(article, 'returns').locator('li')).toHaveText([
    'Arthur William Bigglesworth — returned; aircraft B7214 serviceable.',
    'Hugh Fraser Campbell — returned; aircraft B7218 lost.',
  ])
  await expect(item(article, 'losses').getByRole('heading', { level: 3 })).toHaveText('Aircraft losses')
  await expect(item(article, 'losses').locator('li')).toHaveText([
    'Hugh Fraser Campbell — returned; aircraft B7218 lost.',
  ])
  await expectReadOnly(article)
  expect(await readSavedCampaigns(page)).toEqual([seeded])
  await page.screenshot({ path: `${SHOT_DIR}/04-hq-edition-390x844.png` })

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(newsButton).toBeFocused()
  expect(await readSavedCampaigns(page)).toEqual([seeded])

  await newsButton.press('Enter')
  await expect(article).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(newsButton).toBeFocused()
  expect(await readSavedCampaigns(page)).toEqual([seeded])
})

test('DS25 operation crew, replacement and consequences render long names and markup-like text literally', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const longName = `Maximilian-Constantine von-Habsburg-Lothringen-Wittelsbach-${'W'.repeat(80)}`
  const longAircraft = `B${'3889'.repeat(20)}`
  const hostile = '<img src=x onerror="window.__squadronNewsXss = true"> & "quoted"'
  const input: SquadronNewsInput = {
    day: '1918-04-03',
    displayDate: '3 April 1918',
    squadronName: hostile,
    pilots: [
      { id: 'p1', name: longName },
      { id: 'p2', name: `<b>${hostile}</b>` },
    ],
    history: [
      row('operation-row', {
        pilotId: 'p1',
        aircraftId: longAircraft,
        fate: 'killed',
        condition: 'lost',
        victories: 1,
        missionId: hostile,
        mission: 'intercept',
        objective: 'failed',
        replacementPilotId: 'p2',
      }),
    ],
    sectorTurns: [{
      missionId: hostile,
      mission: 'intercept',
      objective: 'failed',
      failureReason: hostile,
      startControl: 50,
      endControl: 46,
      controlChangeRequested: -4,
      enemySupply: 'delivered',
      startStage: 0,
      endStage: 1,
      emergencySerial: hostile,
    }],
  }
  const article = await openNews(page, input)
  await expect(article.locator('img, script, button, b, em, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(article)
  const operation = article.locator('.squadron-news__operation').first()
  await expect(operation).toHaveAttribute('data-mission-id', hostile)
  await expect(operation).toHaveAttribute('data-strategic-state', 'recorded')
  await expect(operation.locator('[data-field="operation-crew-entry"]').first()).toContainText(longName)
  await expect(operation.locator('[data-field="operation-crew-entry"]').first()).toContainText(longAircraft)
  await expect(operation.locator('[data-field="operation-crew-entry"]').first()).toContainText(hostile)
  await expect(operation.locator('[data-field="operation-account"]')).toContainText(hostile)
  await expect(operation.locator('[data-field="operation-account"]')).toContainText(longName)
  await expect(article).toContainText(hostile)
  expect(await page.evaluate(() => window.__squadronNewsXss)).toBeUndefined()
  await expectNoHorizontalOverflow(page)
  const metrics = await page.evaluate(() => {
    const operationElement = document.querySelector<HTMLElement>('.squadron-news__operation')
    const crew = Array.from(document.querySelectorAll<HTMLElement>('.squadron-news__operation-crew li'))
    if (!operationElement || !crew.length) throw new Error('DS25 operation is missing')
    const describe = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect()
      return {
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
        left: rect.left,
        right: rect.right,
      }
    }
    return {
      operation: describe(operationElement),
      crew: crew.map(describe),
    }
  })
  expect(metrics.operation.scrollWidth).toBeLessThanOrEqual(metrics.operation.clientWidth)
  for (const line of metrics.crew) {
    expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth)
    expect(line.left).toBeGreaterThanOrEqual(-1)
    expect(line.right).toBeLessThanOrEqual(391)
  }
})
