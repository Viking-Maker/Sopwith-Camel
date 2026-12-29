import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type { PatrolBriefingData } from '../src/campaign/presentation/patrol-briefing'

declare global {
  interface Window {
    patrolBriefingApi: {
      createPatrolBriefing: (data: PatrolBriefingData) => HTMLElement
    }
    __patrolBriefingXss?: boolean
  }
}

const SHOT_DIR = 'docs/screenshots/ds10'
mkdirSync(SHOT_DIR, { recursive: true })

const briefingCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/patrol-briefing.css', import.meta.url)),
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
  #patrol-briefing-stage {
    display: flex;
    justify-content: center;
    width: 100%;
    min-width: 0;
  }
`

const hostCss = `
  html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
  body {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: radial-gradient(circle at center, #1b2826, #0b1211);
  }
  .host-paper {
    box-sizing: border-box;
    width: min(100%, 46rem);
    max-height: calc(100vh - 32px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    color: #392819;
    padding: clamp(16px, 4vmin, 30px);
    border: 1px solid #805d32;
    outline: 1px solid #906b41;
    outline-offset: -8px;
    box-shadow: 0 14px 50px #130f09bb, inset 0 0 48px #915f2844;
    background:
      repeating-linear-gradient(1deg, #76572706 0 1px, transparent 1px 4px),
      linear-gradient(118deg, #e2c594, #faf0d4 44%, #f3dfb7 73%, #d9bb86);
    font: clamp(16px, 1.35vw, 24px)/1.4 Georgia, serif;
  }
  .host-paper > header, .host-paper > footer {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5em;
    border-top: 3px double #856642;
    padding-top: 0.6em;
    margin-top: 0.6em;
  }
  .host-paper > header {
    margin: 0;
    padding: 0 0 0.5em;
    border: none;
    border-bottom: 3px double #856642;
    font-size: 0.8em;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }
  .host-paper > .paper-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 2px 2px 8px;
    overscroll-behavior: contain;
  }
  .host-paper button {
    background: #493522;
    border: 1px solid #352313;
    color: #fff3d8;
    font: bold 1em Georgia, serif;
    padding: 0.58em 0.8em;
    min-height: 44px;
    cursor: pointer;
  }
  .host-paper > footer button:last-child {
    background: #fcf1d877;
    color: #493522;
  }
  @media (max-width: 530px) {
    .host-paper > footer button { flex-grow: 1; }
  }
`

const fixtureHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Patrol briefing fixture</title>
  </head>
  <body>
    <main id="patrol-briefing-stage"></main>
  </body>
</html>`

const SOLO: PatrolBriefingData = {
  day: '1918-04-03',
  squadron: 'No. 43 Squadron',
  homeAirfield: 'Vert Galant',
  sector: 'Picardy',
  pilot: 'Arthur William Bigglesworth',
  aircraftSerial: 'B7214',
  objective: 'Patrol the sector and report enemy movement.',
  returnInstructions: 'Return to Vert Galant and report to the flight office.',
}

const PAIRED: PatrolBriefingData = {
  ...SOLO,
  wingman: 'René Paul Fonck',
  knownThreats: [
    'Enemy scouts observed near the lines',
    'Anti-aircraft fire over the sector',
  ],
}

const LONG_NAMES: PatrolBriefingData = {
  day: '1918-11-11',
  squadron: `No. 43 Squadron, Royal Air Force, 1st Wing, IX Brigade ${'S'.repeat(40)}`,
  homeAirfield: `Vert Galant aerodrome near the exceptionally long village name ${'A'.repeat(50)}`,
  sector: `Picardy sector with a long international designation ${'X'.repeat(60)}`,
  pilot: `山本五十六・アレクサンドル・コンスタンチノヴィッチ・フォン・ホーエンツォレルン＝ジグマリンゲン ${'W'.repeat(40)}`,
  aircraftSerial: `B${'7214'.repeat(18)}`,
  wingman: `Maximilian-Constantine von-Habsburg-Lothringen-Wittelsbach-Farnese-Bourbon-Orléans-Montmorency-Laval ${'V'.repeat(40)}`,
  objective: `Patrol the sector and report enemy movement without omitting any of this unusually long international instruction ${'O'.repeat(120)}`,
  returnInstructions: `Return to Vert Galant and report to the flight office, following every supplied detail ${'R'.repeat(120)}`,
  knownThreats: [
    `Enemy scouts reportedly operating in the sector ${'T'.repeat(120)}`,
    `Anti-aircraft fire reported near the lines ${'U'.repeat(120)}`,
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
        entry: 'src/campaign/presentation/patrol-briefing.ts',
        name: 'patrolBriefingApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing patrol briefing bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing patrol briefing chunk')
  bundleScript = chunk.code
})

async function preparePage(page: Page): Promise<void> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: briefingCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
}

async function openBriefing(page: Page, data: PatrolBriefingData): Promise<Locator> {
  await preparePage(page)
  await page.evaluate(briefingData => {
    const stage = document.getElementById('patrol-briefing-stage')
    if (!stage) throw new Error('Patrol briefing fixture stage is missing')
    stage.replaceChildren(window.patrolBriefingApi.createPatrolBriefing(briefingData))
  }, data)
  return page.locator('.patrol-briefing')
}

async function openHostedBriefing(page: Page, data: PatrolBriefingData): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: briefingCss })
  await page.addStyleTag({ content: hostCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(briefingData => {
    const stage = document.getElementById('patrol-briefing-stage')
    if (!stage) throw new Error('Patrol briefing fixture stage is missing')
    const paper = document.createElement('section')
    paper.className = 'host-paper'
    const header = document.createElement('header')
    const service = document.createElement('span')
    service.textContent = 'Royal Air Force · Western Front'
    const date = document.createElement('time')
    date.textContent = '3 April 1918'
    header.append(service, date)
    const body = document.createElement('div')
    body.className = 'paper-body'
    body.append(window.patrolBriefingApi.createPatrolBriefing(briefingData))
    const footer = document.createElement('footer')
    const launch = document.createElement('button')
    launch.type = 'button'
    launch.textContent = 'Launch'
    const back = document.createElement('button')
    back.type = 'button'
    back.textContent = 'Back'
    footer.append(launch, back)
    paper.append(header, body, footer)
    stage.replaceChildren(paper)
  }, data)
  return page.locator('.patrol-briefing')
}

async function expectReadOnly(briefing: Locator): Promise<void> {
  await expect(
    briefing.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const briefing = document.querySelector<HTMLElement>('.patrol-briefing')
    if (!briefing) throw new Error('Patrol briefing is missing')
    const rect = briefing.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      briefingScrollWidth: briefing.scrollWidth,
      briefingClientWidth: briefing.clientWidth,
      left: rect.left,
      right: rect.right,
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.briefingScrollWidth).toBeLessThanOrEqual(metrics.briefingClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth)
}

test('solo briefing puts objective and return first and omits absent wingman and threats', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const briefing = await openBriefing(page, SOLO)

  await expect(briefing).toHaveAttribute('data-patrol-type', 'solo')
  await expect(briefing.getByRole('heading', { level: 2, name: 'Patrol briefing' })).toBeVisible()
  await expect(briefing.locator('[data-field="patrol-type"]')).toHaveText('Solo patrol')
  await expect(briefing.locator('[data-section="objective"]')).toContainText('Objective')
  await expect(briefing.locator('[data-field="objective"]')).toHaveText(SOLO.objective)
  await expect(briefing.locator('[data-field="return-instructions"]')).toHaveText(SOLO.returnInstructions)
  await expect(briefing.locator('[data-field="date"]')).toHaveText('3 April 1918')
  await expect(briefing.locator('[data-field="squadron"]')).toHaveText(SOLO.squadron)
  await expect(briefing.locator('[data-field="home-airfield"]')).toHaveText(SOLO.homeAirfield)
  await expect(briefing.locator('[data-field="sector"]')).toHaveText(SOLO.sector)
  await expect(briefing.locator('[data-field="pilot"]')).toHaveText(SOLO.pilot)
  await expect(briefing.locator('[data-field="aircraft-serial"]')).toHaveText(SOLO.aircraftSerial)
  await expect(briefing.locator('[data-field="wingman"]')).toHaveCount(0)
  await expect(briefing.locator('[data-section="known-threats"]')).toHaveCount(0)

  const order = await briefing.evaluate(element => {
    const objective = element.querySelector('[data-section="objective"]')
    const returning = element.querySelector('[data-section="return"]')
    const particulars = element.querySelector('[data-section="particulars"]')
    if (!objective || !returning || !particulars) throw new Error('Missing briefing sections')
    return {
      objectiveFirst: Boolean(objective.compareDocumentPosition(returning) & Node.DOCUMENT_POSITION_FOLLOWING),
      returnBeforeParticulars: Boolean(
        returning.compareDocumentPosition(particulars) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    }
  })
  expect(order).toEqual({ objectiveFirst: true, returnBeforeParticulars: true })
  await expectReadOnly(briefing)
  await expectNoHorizontalOverflow(page)
})

test('paired briefing clearly identifies the wingman and supplied known threats', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 600 })
  const briefing = await openBriefing(page, PAIRED)

  await expect(briefing).toHaveAttribute('data-patrol-type', 'paired')
  await expect(briefing.locator('[data-field="patrol-type"]')).toHaveText('Patrol with wingman')
  await expect(briefing.locator('[data-field="wingman"]')).toHaveText(PAIRED.wingman!)
  await expect(briefing.locator('[data-field="known-threat"]')).toHaveText(PAIRED.knownThreats!)
  await expect(briefing.locator('[data-section="known-threats"] h3')).toHaveText('Known threats')
  await expectReadOnly(briefing)
  await expectNoHorizontalOverflow(page)
})

test('missing optional fields and blank values are omitted without invented text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const briefing = await openBriefing(page, {
    ...SOLO,
    wingman: '   ',
    knownThreats: ['', '   '],
  })

  await expect(briefing).toHaveAttribute('data-patrol-type', 'solo')
  await expect(briefing.locator('[data-field="patrol-type"]')).toHaveText('Solo patrol')
  await expect(briefing.locator('[data-field="wingman"]')).toHaveCount(0)
  await expect(briefing.locator('[data-section="known-threats"]')).toHaveCount(0)
  await expect(briefing.locator('.patrol-briefing__row')).toHaveCount(6)
  await expect(briefing).not.toContainText('None')
  await expect(briefing).not.toContainText('No known threats')
  await expect(briefing).not.toContainText('Unknown')
  await expectReadOnly(briefing)
})

test('long international names and serials wrap without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const briefing = await openBriefing(page, LONG_NAMES)

  await expect(briefing.locator('[data-field="pilot"]')).toHaveText(LONG_NAMES.pilot)
  await expect(briefing.locator('[data-field="wingman"]')).toHaveText(LONG_NAMES.wingman!)
  await expect(briefing.locator('[data-field="aircraft-serial"]')).toHaveText(LONG_NAMES.aircraftSerial)
  await expect(briefing.locator('[data-field="known-threat"]')).toHaveText(LONG_NAMES.knownThreats!)
  await expectNoHorizontalOverflow(page)

  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const briefing = document.querySelector<HTMLElement>('.patrol-briefing')!
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      briefingScrollWidth: briefing.scrollWidth,
      briefingClientWidth: briefing.clientWidth,
      rows: Array.from(briefing.querySelectorAll<HTMLElement>('.patrol-briefing__row')).map(row => {
        const rect = row.getBoundingClientRect()
        return {
          scrollWidth: row.scrollWidth,
          clientWidth: row.clientWidth,
          left: rect.left,
          right: rect.right,
        }
      }),
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.briefingScrollWidth).toBeLessThanOrEqual(metrics.briefingClientWidth)
  for (const row of metrics.rows) {
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    expect(row.left).toBeGreaterThanOrEqual(0)
    expect(row.right).toBeLessThanOrEqual(metrics.viewportWidth)
  }
})

test('supplied strings render as literal text and never create markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const hostile: PatrolBriefingData = {
    day: 'not-a-day',
    squadron: '<img src=x onerror="window.__patrolBriefingXss = true"> Squadron',
    homeAirfield: '<script>window.__patrolBriefingXss = true</script>',
    sector: '<b>Bold</b> &amp; "quoted"',
    pilot: '<button type="button">Misclick</button> Pilot',
    aircraftSerial: '<i>B3889</i>',
    wingman: '<a href="#launch">Wingman</a>',
    objective: '<em>Objective</em> with <input value="x">',
    returnInstructions: '<script>window.__patrolBriefingXss = true</script> Return',
    knownThreats: ['<img src=x onerror="window.__patrolBriefingXss = true"> threat'],
  }
  const briefing = await openBriefing(page, hostile)

  await expect(briefing.locator('img, script, button, b, em, i, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(briefing)
  await expect(briefing.locator('[data-field="squadron"]')).toHaveText(hostile.squadron)
  await expect(briefing.locator('[data-field="home-airfield"]')).toHaveText(hostile.homeAirfield)
  await expect(briefing.locator('[data-field="sector"]')).toHaveText(hostile.sector)
  await expect(briefing.locator('[data-field="pilot"]')).toHaveText(hostile.pilot)
  await expect(briefing.locator('[data-field="aircraft-serial"]')).toHaveText(hostile.aircraftSerial)
  await expect(briefing.locator('[data-field="wingman"]')).toHaveText(hostile.wingman!)
  await expect(briefing.locator('[data-field="objective"]')).toHaveText(hostile.objective)
  await expect(briefing.locator('[data-field="return-instructions"]')).toHaveText(hostile.returnInstructions)
  await expect(briefing.locator('[data-field="known-threat"]')).toHaveText(hostile.knownThreats!)
  await expect(briefing.locator('[data-field="date"]')).toHaveText('Unknown date')
  expect(await page.evaluate(() => window.__patrolBriefingXss)).toBeUndefined()
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test(`briefing is readable at ${viewport.width}x${viewport.height} with no horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const briefing = await openBriefing(page, PAIRED)

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const article = document.querySelector<HTMLElement>('.patrol-briefing')!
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
          bottom: rect.bottom,
        },
        fontSizes: {
          title: size('.patrol-briefing__title'),
          kicker: size('.patrol-briefing__kicker'),
          type: size('.patrol-briefing__patrol-type'),
          section: size('.patrol-briefing__section-title'),
          order: size('.patrol-briefing__order-text'),
          value: size('.patrol-briefing__value'),
          threat: size('.patrol-briefing__threat'),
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
    expect(metrics.fontSizes.type).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.section).toBeGreaterThanOrEqual(11)
    expect(metrics.fontSizes.order).toBeGreaterThanOrEqual(14)
    expect(metrics.fontSizes.value).toBeGreaterThanOrEqual(13)
    expect(metrics.fontSizes.threat).toBeGreaterThanOrEqual(14)
    await expectReadOnly(briefing)
  })
}

for (const viewport of [
  { width: 390, height: 844, shot: '02-paired-390x844.png' },
  { width: 844, height: 390, shot: '03-paired-844x390.png' },
  { width: 1280, height: 720, shot: '01-paired-1280x720.png' },
]) {
  test(`campaign sheet host keeps Launch and Back visible at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const briefing = await openHostedBriefing(page, PAIRED)
    const launch = page.getByRole('button', { name: 'Launch', exact: true })
    const back = page.getByRole('button', { name: 'Back', exact: true })

    await expect(briefing).toBeVisible()
    await expect(launch).toBeVisible()
    await expect(back).toBeVisible()
    await expectReadOnly(briefing)

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const paper = document.querySelector<HTMLElement>('.host-paper')!
      const body = document.querySelector<HTMLElement>('.host-paper > .paper-body')!
      const article = document.querySelector<HTMLElement>('.patrol-briefing')!
      const footer = document.querySelector<HTMLElement>('.host-paper > footer')!
      const paperRect = paper.getBoundingClientRect()
      const footerRect = footer.getBoundingClientRect()
      const articleRect = article.getBoundingClientRect()
      return {
        viewportWidth: root.clientWidth,
        viewportHeight: root.clientHeight,
        documentScrollWidth: root.scrollWidth,
        documentScrollHeight: root.scrollHeight,
        paper: {
          scrollWidth: paper.scrollWidth,
          clientWidth: paper.clientWidth,
          top: paperRect.top,
          bottom: paperRect.bottom,
          left: paperRect.left,
          right: paperRect.right,
        },
        body: {
          scrollWidth: body.scrollWidth,
          clientWidth: body.clientWidth,
          top: body.getBoundingClientRect().top,
          bottom: body.getBoundingClientRect().bottom,
        },
        article: {
          scrollWidth: article.scrollWidth,
          clientWidth: article.clientWidth,
          left: articleRect.left,
          right: articleRect.right,
          top: articleRect.top,
        },
        footer: {
          top: footerRect.top,
          bottom: footerRect.bottom,
          left: footerRect.left,
          right: footerRect.right,
        },
      }
    })

    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
    expect(metrics.documentScrollHeight).toBeLessThanOrEqual(metrics.viewportHeight)
    expect(metrics.paper.scrollWidth).toBeLessThanOrEqual(metrics.paper.clientWidth)
    expect(metrics.paper.top).toBeGreaterThanOrEqual(-1)
    expect(metrics.paper.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
    expect(metrics.paper.left).toBeGreaterThanOrEqual(-1)
    expect(metrics.paper.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
    expect(metrics.body.scrollWidth).toBeLessThanOrEqual(metrics.body.clientWidth)
    expect(metrics.body.bottom).toBeLessThanOrEqual(metrics.footer.top + 1)
    expect(metrics.article.scrollWidth).toBeLessThanOrEqual(metrics.article.clientWidth)
    expect(metrics.article.left).toBeGreaterThanOrEqual(metrics.paper.left)
    expect(metrics.article.right).toBeLessThanOrEqual(metrics.paper.right)
    expect(metrics.footer.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
    expect(metrics.footer.left).toBeGreaterThanOrEqual(-1)
    expect(metrics.footer.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)

    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })
  })
}

test('solo briefing screenshot at 1280x720', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await openHostedBriefing(page, SOLO)
  await page.screenshot({ path: `${SHOT_DIR}/04-solo-1280x720.png` })
})
