import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type { AssignmentNoticeData } from '../src/campaign/presentation/assignment-notice'

declare global {
  interface Window {
    assignmentNotice: {
      createAssignmentNotice: (data: AssignmentNoticeData) => HTMLElement
    }
    __assignmentNoticeXss?: boolean
  }
}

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
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: radial-gradient(circle at center, #1b2826, #0b1211);
  }
  #assignment-notice-stage {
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
    <title>Assignment notice fixture</title>
  </head>
  <body>
    <main id="assignment-notice-stage"></main>
  </body>
</html>`

const PLAYER: AssignmentNoticeData = {
  role: 'player',
  name: 'Arthur William Bigglesworth',
  rank: 'Second Lieutenant',
  origin: 'Yorkshire, England',
  squadron: 'No. 70 Squadron',
  date: '3 April 1918',
  age: 21,
}

const WINGMAN: AssignmentNoticeData = {
  role: 'wingman',
  name: 'René Paul Fonck',
  rank: 'Sous-Lieutenant',
  origin: 'Saulcy-sur-Meurthe, France',
  squadron: 'Escadrille SPA.103',
  date: '12 June 1918',
  age: 24,
  serviceName: 'Royal Flying Corps',
}

const LONG_PLAYER: AssignmentNoticeData = {
  ...PLAYER,
  name: `Maximilian-Constantine von-Habsburg-Lothringen-Wittelsbach-Farnese-Bourbon-Orléans-Montmorency-Laval ${'W'.repeat(96)}`,
  rank: 'Second Lieutenant of the Special Reserve',
  origin: 'A small village with an exceptionally long parish name near the Western Front',
  squadron: 'No. 70 Squadron, Royal Flying Corps, 1st Wing, IX Brigade',
}

const LONG_WINGMAN: AssignmentNoticeData = {
  ...WINGMAN,
  name: '山本五十六・アレクサンドル・コンスタンチノヴィッチ・フォン・ホーエンツォレルン＝ジグマリンゲン',
  rank: 'Sous-Lieutenant of the Reserve',
}

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/assignment-notice.ts',
        name: 'assignmentNotice',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing assignment notice bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing assignment notice chunk')
  bundleScript = chunk.code
})

async function openNotice(page: Page, data: AssignmentNoticeData): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: noticeCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(noticeData => {
    const stage = document.getElementById('assignment-notice-stage')
    if (!stage) throw new Error('Assignment notice fixture stage is missing')
    stage.replaceChildren(window.assignmentNotice.createAssignmentNotice(noticeData))
  }, data)
  return page.locator('.assignment-notice')
}

function detail(notice: Locator, field: string): Locator {
  return notice.locator(`.assignment-notice__row[data-field="${field}"] dd`)
}

function letterhead(notice: Locator): Locator {
  return notice.locator('.assignment-notice__kicker')
}

test('letterhead defaults to Royal Air Force and accepts Royal Flying Corps', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 600 })
  const cases: [AssignmentNoticeData, string][] = [
    [PLAYER, 'Royal Air Force · Headquarters'],
    [{ ...PLAYER, serviceName: 'Royal Air Force' }, 'Royal Air Force · Headquarters'],
    [{ ...PLAYER, serviceName: '' }, 'Royal Air Force · Headquarters'],
    [{ ...PLAYER, serviceName: '   ' }, 'Royal Air Force · Headquarters'],
    [{ ...PLAYER, serviceName: '  Royal Flying Corps  ' }, 'Royal Flying Corps · Headquarters'],
    [WINGMAN, 'Royal Flying Corps · Headquarters'],
  ]

  for (const [data, expected] of cases) {
    const notice = await openNotice(page, data)
    await expect(letterhead(notice)).toHaveText(expected)
  }
})

async function expectReadOnly(notice: Locator): Promise<void> {
  await expect(
    notice.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

test('player notice shows "Report for duty" with headquarters identity details', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 844, height: 600 })
  const notice = await openNotice(page, PLAYER)

  await expect(notice).toHaveAttribute('data-role', 'player')
  await expect(notice.getByRole('heading', { level: 2, name: 'Report for duty' })).toBeVisible()
  await expect(notice).toHaveAccessibleName('Report for duty')
  await expect(notice.getByRole('heading', { name: 'Replacement wingman assigned' })).toHaveCount(0)
  await expect(letterhead(notice)).toHaveText('Royal Air Force · Headquarters')

  await expect(detail(notice, 'name')).toHaveText(PLAYER.name)
  await expect(detail(notice, 'rank')).toHaveText(PLAYER.rank)
  await expect(detail(notice, 'age')).toHaveText(String(PLAYER.age))
  await expect(detail(notice, 'origin')).toHaveText(PLAYER.origin)
  await expect(detail(notice, 'squadron')).toHaveText(PLAYER.squadron)
  await expect(detail(notice, 'date')).toHaveText(PLAYER.date)
  await expectReadOnly(notice)

  await testInfo.attach('assignment-notice-player-844.png', {
    body: await notice.screenshot(),
    contentType: 'image/png',
  })
})

test('wingman notice shows "Replacement wingman assigned" for an AI arrival', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 844, height: 600 })
  const notice = await openNotice(page, WINGMAN)

  await expect(notice).toHaveAttribute('data-role', 'wingman')
  await expect(notice.getByRole('heading', { level: 2, name: 'Replacement wingman assigned' })).toBeVisible()
  await expect(notice).toHaveAccessibleName('Replacement wingman assigned')
  await expect(notice.getByRole('heading', { name: 'Report for duty' })).toHaveCount(0)
  await expect(letterhead(notice)).toHaveText('Royal Flying Corps · Headquarters')

  await expect(detail(notice, 'name')).toHaveText(WINGMAN.name)
  await expect(detail(notice, 'rank')).toHaveText(WINGMAN.rank)
  await expect(detail(notice, 'age')).toHaveText(String(WINGMAN.age))
  await expect(detail(notice, 'origin')).toHaveText(WINGMAN.origin)
  await expect(detail(notice, 'squadron')).toHaveText(WINGMAN.squadron)
  await expect(detail(notice, 'date')).toHaveText(WINGMAN.date)
  await expectReadOnly(notice)

  await testInfo.attach('assignment-notice-wingman-844.png', {
    body: await notice.screenshot(),
    contentType: 'image/png',
  })
})

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`long names wrap without horizontal overflow at ${viewport.width} CSS pixels`, async ({ page }) => {
    await page.setViewportSize(viewport)

    for (const data of [LONG_PLAYER, LONG_WINGMAN]) {
      const notice = await openNotice(page, data)
      const expectedHeading = data.role === 'player' ? 'Report for duty' : 'Replacement wingman assigned'
      await expect(notice.getByRole('heading', { level: 2 })).toHaveText(expectedHeading)
      const expectedKicker = data.role === 'player' ? 'Royal Air Force · Headquarters' : 'Royal Flying Corps · Headquarters'
      await expect(letterhead(notice)).toHaveText(expectedKicker)

      const metrics = await page.evaluate(() => {
        const root = document.documentElement
        const element = document.querySelector<HTMLElement>('.assignment-notice')
        if (!element) throw new Error('Assignment notice is missing')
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
          viewportWidth: root.clientWidth,
          documentScrollWidth: root.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          notice: describe(element),
          rows: Array.from(element.querySelectorAll<HTMLElement>('.assignment-notice__row')).map(row => ({
            field: row.dataset.field ?? '',
            label: row.querySelector('dt')?.textContent ?? '',
            value: row.querySelector('dd')?.textContent ?? '',
            ...describe(row),
          })),
          labels: Array.from(element.querySelectorAll<HTMLElement>('.assignment-notice__label')).map(describe),
          values: Array.from(element.querySelectorAll<HTMLElement>('.assignment-notice__value')).map(describe),
          footer: describe(element.querySelector<HTMLElement>('.assignment-notice__footer')!),
        }
      })

      expect(metrics.viewportWidth).toBe(viewport.width)
      expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
      expect(metrics.notice.scrollWidth).toBeLessThanOrEqual(metrics.notice.clientWidth)
      expect(metrics.notice.left).toBeGreaterThanOrEqual(0)
      expect(metrics.notice.right).toBeLessThanOrEqual(viewport.width)

      expect(metrics.rows.map(row => [row.field, row.label, row.value])).toEqual([
        ['name', 'Name', data.name],
        ['rank', 'Rank', data.rank],
        ['age', 'Age', String(data.age)],
        ['origin', 'Origin', data.origin],
        ['squadron', 'Squadron', data.squadron],
        ['date', 'Date', data.date],
      ])

      for (const row of metrics.rows) {
        expect(row.scrollWidth, `${data.role} ${row.field} row`).toBeLessThanOrEqual(row.clientWidth)
        expect(row.left, `${data.role} ${row.field} row`).toBeGreaterThanOrEqual(0)
        expect(row.right, `${data.role} ${row.field} row`).toBeLessThanOrEqual(viewport.width)
      }
      for (const label of metrics.labels) {
        expect(label.left).toBeGreaterThanOrEqual(0)
        expect(label.right).toBeLessThanOrEqual(viewport.width)
      }
      for (const value of metrics.values) {
        expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth)
        expect(value.left).toBeGreaterThanOrEqual(0)
        expect(value.right).toBeLessThanOrEqual(viewport.width)
      }
      expect(metrics.footer.scrollWidth).toBeLessThanOrEqual(metrics.footer.clientWidth)
      expect(metrics.footer.right).toBeLessThanOrEqual(viewport.width)
    }
  })
}

test('supplied strings render as literal text, never as markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 600 })
  const hostile: AssignmentNoticeData = {
    role: 'wingman',
    name: '<img src=x onerror="window.__assignmentNoticeXss = true">',
    rank: '<script>window.__assignmentNoticeXss = true</script>',
    origin: 'A &amp; B <b>bold</b> "quoted"',
    squadron: '<button type="button">Misclick</button>',
    date: '<em>3 April 1918</em>',
    age: 19,
    serviceName: '<img src=x onerror="window.__assignmentNoticeXss = true"> Royal Flying Corps',
  }

  const notice = await openNotice(page, hostile)

  await expect(notice.locator('img, script, b, em, a, button, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(notice)
  await expect(letterhead(notice)).toHaveText(`${hostile.serviceName} · Headquarters`)
  await expect(detail(notice, 'name')).toHaveText(hostile.name)
  await expect(detail(notice, 'rank')).toHaveText(hostile.rank)
  await expect(detail(notice, 'origin')).toHaveText(hostile.origin)
  await expect(detail(notice, 'squadron')).toHaveText(hostile.squadron)
  await expect(detail(notice, 'date')).toHaveText(hostile.date)

  const rendered = await notice.evaluate(element => element.textContent ?? '')
  expect(rendered).toContain(hostile.name)
  expect(rendered).toContain(`${hostile.serviceName} · Headquarters`)
  expect(rendered).toContain('A &amp; B <b>bold</b> "quoted"')
  expect(rendered).toContain('<button type="button">Misclick</button>')
  expect(await page.evaluate(() => window.__assignmentNoticeXss)).toBeUndefined()
})
