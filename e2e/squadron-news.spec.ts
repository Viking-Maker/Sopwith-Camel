import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type {
  SquadronNewsHistoryRow,
  SquadronNewsInput,
  SquadronNewsIssue,
  SquadronNewsPilot,
} from '../src/campaign/presentation/squadron-news'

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
