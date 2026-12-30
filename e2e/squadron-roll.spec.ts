import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type {
  SquadronRollHistoryEntry,
  SquadronRollPilot,
} from '../src/campaign/presentation/squadron-roll'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds14'
const DS18_SHOT_DIR = 'docs/screenshots/ds18'
mkdirSync(SHOT_DIR, { recursive: true })
mkdirSync(DS18_SHOT_DIR, { recursive: true })

declare global {
  interface Window {
    squadronRollApi: {
      createSquadronRoll: (
        pilots: readonly SquadronRollPilot[],
        playerId: string,
        history?: readonly SquadronRollHistoryEntry[],
      ) => HTMLElement
    }
    __squadronRollXss?: boolean
  }
}

const rollCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/squadron-roll.css', import.meta.url)),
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
  #squadron-roll-stage {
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
    <title>Squadron roll fixture</title>
  </head>
  <body>
    <main id="squadron-roll-stage"></main>
  </body>
</html>`

function pilot(overrides: Partial<SquadronRollPilot> & Pick<SquadronRollPilot, 'id' | 'name'>): SquadronRollPilot {
  return {
    role: 'wingman',
    rank: 'Second Lieutenant',
    origin: 'Yorkshire, England',
    status: 'active',
    victories: 0,
    sorties: 0,
    medals: [],
    ...overrides,
  }
}

const PLAYER = pilot({
  id: 'p1',
  name: 'Arthur William Bigglesworth',
  role: 'player',
  origin: 'Yorkshire, England',
  victories: 4,
  sorties: 9,
  medals: ['Military Cross'],
})

const SAME_NAME_WINGMAN = pilot({
  id: 'p2',
  name: 'Arthur William Bigglesworth',
  rank: 'Lieutenant',
  origin: 'Edinburgh, Scotland',
  victories: 1,
  sorties: 3,
  medals: ['Distinguished Flying Cross'],
})

const FRENCH_WINGMAN = pilot({
  id: 'p3',
  name: 'René Paul Fonck',
  rank: 'Sous-Lieutenant',
  origin: 'Saulcy-sur-Meurthe, France',
  victories: 2,
  sorties: 5,
  medals: ['Croix de Guerre'],
})

const REPLACEMENT = pilot({
  id: 'p4',
  name: 'Edward George Pearce',
  rank: 'Second Lieutenant',
  origin: 'Melbourne, Australia',
  victories: 0,
  sorties: 0,
  medals: [],
})

const KILLED_ONE = pilot({
  id: 'k1',
  name: 'James Albert Stewart',
  role: 'wingman',
  rank: 'Lieutenant',
  origin: 'Toronto, Canada',
  status: 'killed',
  victories: 7,
  sorties: 14,
  medals: ['Military Cross', 'Distinguished Flying Cross'],
})

const KILLED_TWO = pilot({
  id: 'k2',
  name: 'Pieter Jacobus Botha',
  rank: 'Second Lieutenant',
  origin: 'Bloemfontein, South Africa',
  status: 'killed',
  victories: 1,
  sorties: 4,
  medals: [],
})

const CAPTURED_ONE = pilot({
  id: 'c1',
  name: 'Hugh Fraser Campbell',
  rank: 'Captain',
  origin: 'Glasgow, Scotland',
  status: 'captured',
  victories: 5,
  sorties: 11,
  medals: ['Military Cross'],
})

const CAPTURED_TWO = pilot({
  id: 'c2',
  name: 'Arjan Singh Chand',
  rank: 'Lieutenant',
  origin: 'Amritsar, India',
  status: 'captured',
  victories: 2,
  sorties: 6,
  medals: [],
})

const INJURED_PLAYER = pilot({
  id: 'p1',
  name: 'Arthur William Bigglesworth',
  role: 'player',
  posted: '1918-04-01',
  health: 0.6,
  victories: 4,
  sorties: 9,
  medals: ['Military Cross'],
})

const WOUNDED_VETERAN = pilot({
  id: 'p2',
  name: 'Arthur William Bigglesworth',
  rank: 'Lieutenant',
  origin: 'Edinburgh, Scotland',
  posted: '1918-03-15',
  health: 0.4,
  victories: 7,
  sorties: 16,
  medals: ['Distinguished Flying Cross'],
})

const FRESH_REPLACEMENT = pilot({
  id: 'p5',
  name: 'Edward George Pearce',
  rank: 'Second Lieutenant',
  origin: 'Melbourne, Australia',
  posted: '1918-04-05',
  victories: 0,
  sorties: 0,
  medals: [],
})

const ZERO_HEALTH = pilot({
  id: 'p6',
  name: 'Zero Health Pilot',
  posted: '1918-04-02',
  health: 0,
  victories: 1,
  sorties: 2,
  medals: [],
})

const MISSING_HEALTH_AND_DATE = pilot({
  id: 'p7',
  name: 'Legacy Record',
})

const HEALTHY_WINGMAN = pilot({
  id: 'p8',
  name: 'Fit Wingman',
  posted: '1918-04-01',
  health: 1,
  victories: 0,
  sorties: 1,
  medals: [],
})

const KILLED_WITH_HEALTH = pilot({
  id: 'k1',
  name: 'Arthur William Bigglesworth',
  status: 'killed',
  posted: '1918-03-20',
  health: 1,
  victories: 9,
  sorties: 20,
  medals: ['Distinguished Flying Cross', 'Military Medal'],
})

const CAPTURED_WITH_HEALTH = pilot({
  id: 'c1',
  name: 'Hugh Fraser Campbell',
  rank: 'Captain',
  origin: 'Glasgow, Scotland',
  status: 'captured',
  posted: '1918-04-03',
  health: 0.8,
  victories: 2,
  sorties: 6,
  medals: ['Croix de Guerre'],
})

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/squadron-roll.ts',
        name: 'squadronRollApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing squadron roll bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing squadron roll chunk')
  bundleScript = chunk.code
})

async function openRoll(
  page: Page,
  pilots: readonly SquadronRollPilot[],
  playerId: string,
  history: readonly SquadronRollHistoryEntry[] = [],
): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: rollCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(
    ({ entries, currentId, historyEntries }) => {
      const stage = document.getElementById('squadron-roll-stage')
      if (!stage) throw new Error('Squadron roll fixture stage is missing')
      stage.replaceChildren(window.squadronRollApi.createSquadronRoll(entries, currentId, historyEntries))
    },
    { entries: pilots, currentId: playerId, historyEntries: history },
  )
  return page.locator('.squadron-roll')
}

function record(roll: Locator, id: string): Locator {
  return roll.locator(`.squadron-roll__record[data-pilot-id="${id}"]`)
}

async function expectReadOnly(roll: Locator): Promise<void> {
  await expect(
    roll.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function groupIds(roll: Locator, group: string): Promise<string[]> {
  return roll.locator(`[data-group="${group}"] .squadron-roll__record`).evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-pilot-id') ?? ''),
  )
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const roll = document.querySelector<HTMLElement>('.squadron-roll')
    if (!roll) throw new Error('Squadron roll is missing')
    const rect = roll.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      rollScrollWidth: roll.scrollWidth,
      rollClientWidth: roll.clientWidth,
      left: rect.left,
      right: rect.right,
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.rollScrollWidth).toBeLessThanOrEqual(metrics.rollClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

test('active player is first by ID, wingmen keep input order, and only the matching ID is labelled current', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const input = [FRENCH_WINGMAN, KILLED_ONE, SAME_NAME_WINGMAN, CAPTURED_ONE, PLAYER, REPLACEMENT, CAPTURED_TWO, KILLED_TWO]
  const roll = await openRoll(page, input, PLAYER.id)

  await expect(roll.getByRole('heading', { level: 2, name: 'Squadron roll' })).toBeVisible()
  await expect(roll.getByRole('heading', { level: 3, name: 'Serving pilots' })).toBeVisible()
  await expect(roll.getByRole('heading', { level: 3, name: 'Killed in action' })).toBeVisible()
  await expect(roll.getByRole('heading', { level: 3, name: 'Captured' })).toBeVisible()

  expect(await groupIds(roll, 'serving')).toEqual(['p1', 'p3', 'p2', 'p4'])
  expect(await groupIds(roll, 'killed')).toEqual(['k1', 'k2'])
  expect(await groupIds(roll, 'captured')).toEqual(['c1', 'c2'])

  await expect(roll.locator('[data-field="current"]')).toHaveCount(1)
  await expect(record(roll, 'p1').locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(record(roll, 'p2').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record(roll, 'p3').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record(roll, 'p1').getByRole('heading', { level: 4 })).toHaveText(PLAYER.name)
  await expect(record(roll, 'p2').getByRole('heading', { level: 4 })).toHaveText(SAME_NAME_WINGMAN.name)

  await expect(record(roll, 'p1').locator('[data-field="role"]')).toHaveText('Player')
  await expect(record(roll, 'p1').locator('[data-field="status"]')).toHaveText('Active')
  await expect(record(roll, 'p2').locator('[data-field="role"]')).toHaveText('Wingman')
  await expect(record(roll, 'p2').locator('[data-field="origin"]')).toHaveText(SAME_NAME_WINGMAN.origin)
  await expect(record(roll, 'p1').locator('[data-field="sorties"]')).toHaveText('9')
  await expect(record(roll, 'p1').locator('[data-field="victories"]')).toHaveText('4')
  await expect(roll.locator('[data-field="serving-count"]')).toHaveText('4 pilots')
  await expect(roll.locator('[data-field="killed-count"]')).toHaveText('2 pilots')
  await expect(roll.locator('[data-field="captured-count"]')).toHaveText('2 pilots')
  await expectReadOnly(roll)
})

test('killed and captured members have separate sections, order and text status labels', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const roll = await openRoll(page, [CAPTURED_TWO, KILLED_TWO, PLAYER, CAPTURED_ONE, KILLED_ONE], 'p1')

  expect(await groupIds(roll, 'serving')).toEqual(['p1'])
  expect(await groupIds(roll, 'killed')).toEqual(['k2', 'k1'])
  expect(await groupIds(roll, 'captured')).toEqual(['c2', 'c1'])

  await expect(record(roll, 'k1').locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(record(roll, 'k2').locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(record(roll, 'c1').locator('[data-field="status"]')).toHaveText('Captured')
  await expect(record(roll, 'c2').locator('[data-field="status"]')).toHaveText('Captured')
  await expect(record(roll, 'k1')).toContainText('Killed in action')
  await expect(record(roll, 'c1')).toContainText('Captured')
  await expect(roll.locator('[data-group="killed"] .squadron-roll__record')).toHaveCount(2)
  await expect(roll.locator('[data-group="captured"] .squadron-roll__record')).toHaveCount(2)
  await expect(roll.locator('[data-group="serving"] .squadron-roll__record')).toHaveCount(1)
})

test('a replacement with zero victories beside the previous pilot inherits no medals or victories', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const roll = await openRoll(page, [PLAYER, REPLACEMENT], PLAYER.id)

  const previous = record(roll, 'p1')
  const replacement = record(roll, 'p4')

  await expect(previous.locator('[data-field="victories"]')).toHaveText('4')
  await expect(previous.locator('[data-field="medals"] li')).toHaveText(['Military Cross'])
  await expect(replacement.locator('[data-field="victories"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="sorties"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expect(replacement).not.toContainText('Military Cross')
  await expect(replacement.locator('[data-field="medals"] li')).toHaveCount(0)

  await expect(previous.locator('[data-field="victories"]')).not.toHaveText('0')
  await expect(previous.locator('[data-field="medals"]')).toContainText('Military Cross')
})

test('empty data shows a clear empty state and no groups or controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const roll = await openRoll(page, [], 'missing-player')

  await expect(roll.getByRole('heading', { level: 2, name: 'Squadron roll' })).toBeVisible()
  await expect(roll.locator('.squadron-roll__empty')).toHaveText('No pilots on the squadron roll.')
  await expect(roll.locator('.squadron-roll__group')).toHaveCount(0)
  await expect(roll.locator('.squadron-roll__record')).toHaveCount(0)
  await expectReadOnly(roll)

  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }))
  expect(metrics.document).toBeLessThanOrEqual(metrics.viewport)
  expect(metrics.body).toBeLessThanOrEqual(metrics.viewport)
})

test('rendering does not mutate a deeply frozen input array and preserves source order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: rollCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })

  const result = await page.evaluate(
    ({ entries, currentId }) => {
      const freeze = (value: unknown): void => {
        if (value && typeof value === 'object') {
          for (const child of Object.values(value as Record<string, unknown>)) freeze(child)
          Object.freeze(value)
        }
      }
      freeze(entries)
      const before = JSON.stringify(entries)
      const stage = document.getElementById('squadron-roll-stage')
      if (!stage) throw new Error('Squadron roll fixture stage is missing')
      stage.replaceChildren(window.squadronRollApi.createSquadronRoll(entries, currentId))
      const records = Array.from(stage.querySelectorAll<HTMLElement>('.squadron-roll__record'))
      return {
        before,
        after: JSON.stringify(entries),
        order: records.map(item => item.dataset.pilotId ?? ''),
      }
    },
    { entries: [FRENCH_WINGMAN, KILLED_ONE, PLAYER, CAPTURED_ONE], currentId: 'p1' },
  )

  expect(result.after).toBe(result.before)
  expect(result.order).toEqual(['p1', 'p3', 'k1', 'c1'])
})

test('saved health and posting dates show for serving pilots while archived statuses stay authoritative', async ({ page }) => {
  const roster = [
    KILLED_WITH_HEALTH,
    CAPTURED_WITH_HEALTH,
    INJURED_PLAYER,
    WOUNDED_VETERAN,
    FRESH_REPLACEMENT,
    ZERO_HEALTH,
    MISSING_HEALTH_AND_DATE,
    HEALTHY_WINGMAN,
  ]

  await page.setViewportSize({ width: 1280, height: 720 })
  const roll = await openRoll(page, roster, INJURED_PLAYER.id)

  expect(await groupIds(roll, 'serving')).toEqual(['p1', 'p2', 'p5', 'p6', 'p7', 'p8'])
  expect(await groupIds(roll, 'killed')).toEqual(['k1'])
  expect(await groupIds(roll, 'captured')).toEqual(['c1'])
  await expect(roll.locator('[data-field="current"]')).toHaveCount(1)
  await expect(record(roll, 'p1').locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(record(roll, 'p2').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record(roll, 'k1').locator('[data-field="current"]')).toHaveCount(0)

  const player = record(roll, 'p1')
  await expect(player.locator('[data-field="status"]')).toHaveText('Active')
  await expect(player.locator('[data-field="health"]')).toHaveText('Injured (60%)')
  await expect(player.locator('[data-field="health"]')).toHaveAttribute('data-state', 'injured')
  await expect(player.locator('[data-field="posted"]')).toHaveText('1 April 1918')

  const veteran = record(roll, 'p2')
  await expect(veteran.getByRole('heading', { level: 4 })).toHaveText(INJURED_PLAYER.name)
  await expect(veteran.locator('[data-field="health"]')).toHaveText('Injured (40%)')
  await expect(veteran.locator('[data-field="health"]')).toHaveAttribute('data-state', 'critical')
  await expect(veteran.locator('[data-field="posted"]')).toHaveText('15 March 1918')
  await expect(veteran.locator('[data-field="victories"]')).toHaveText('7')
  await expect(veteran.locator('[data-field="sorties"]')).toHaveText('16')
  await expect(veteran.locator('[data-field="medals"] li')).toHaveText(['Distinguished Flying Cross'])

  // A fresh replacement has no health yet: unknown stays unknown, not 100%.
  const replacement = record(roll, 'p5')
  await expect(replacement.locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(replacement.locator('[data-field="health"]')).toHaveAttribute('data-state', 'unknown')
  await expect(replacement.locator('[data-field="posted"]')).toHaveText('5 April 1918')
  await expect(replacement.locator('[data-field="victories"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="sorties"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expect(replacement.locator('[data-field="medals"] li')).toHaveCount(0)

  // Zero health is explicit injury for a serving pilot, never inferred death.
  const zero = record(roll, 'p6')
  await expect(zero.locator('[data-field="status"]')).toHaveText('Active')
  await expect(zero.locator('[data-field="health"]')).toHaveText('Injured (0%)')
  await expect(zero.locator('[data-field="health"]')).toHaveAttribute('data-state', 'critical')
  await expect(zero.locator('[data-field="posted"]')).toHaveText('2 April 1918')
  await expect(zero).not.toContainText('Killed in action')
  await expect(zero).not.toContainText('Captured')

  // Legacy pilots without health or posted date show unambiguous missing text.
  const missing = record(roll, 'p7')
  await expect(missing.locator('[data-field="status"]')).toHaveText('Active')
  await expect(missing.locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(missing.locator('[data-field="health"]')).toHaveAttribute('data-state', 'unknown')
  await expect(missing.locator('[data-field="posted"]')).toHaveText('Unknown date')
  await expect(missing).not.toContainText('100%')

  const healthy = record(roll, 'p8')
  await expect(healthy.locator('[data-field="health"]')).toHaveText('Uninjured (100%)')
  await expect(healthy.locator('[data-field="health"]')).toHaveAttribute('data-state', 'uninjured')
  await expect(healthy.locator('[data-field="posted"]')).toHaveText('1 April 1918')

  // Archived status stays authoritative even when health is recorded as full or partial.
  const killed = record(roll, 'k1')
  await expect(killed).toHaveAttribute('data-status', 'killed')
  await expect(killed.locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(killed.locator('[data-field="posted"]')).toHaveText('20 March 1918')
  await expect(killed.locator('[data-field="health"]')).toHaveCount(0)
  await expect(killed.locator('[data-field="medals"] li')).toHaveText([
    'Distinguished Flying Cross',
    'Military Medal',
  ])
  await expect(killed).not.toContainText('Uninjured')
  await expect(killed).not.toContainText('Injured')

  const captured = record(roll, 'c1')
  await expect(captured).toHaveAttribute('data-status', 'captured')
  await expect(captured.locator('[data-field="status"]')).toHaveText('Captured')
  await expect(captured.locator('[data-field="posted"]')).toHaveText('3 April 1918')
  await expect(captured.locator('[data-field="health"]')).toHaveCount(0)
  await expect(captured.locator('[data-field="medals"] li')).toHaveText(['Croix de Guerre'])
  await expect(captured).not.toContainText('Uninjured')
  await expect(captured).not.toContainText('Injured')

  await expectReadOnly(roll)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/01-health-1280x720.png`, fullPage: true })

  for (const viewport of [
    { width: 390, height: 844, shot: '02-health-390x844.png' },
    { width: 844, height: 390, shot: '03-health-844x390.png' },
  ]) {
    await page.setViewportSize(viewport)
    const viewportRoll = await openRoll(page, roster, INJURED_PLAYER.id)
    await expect(viewportRoll.locator('.squadron-roll__record')).toHaveCount(8)
    await expect(record(viewportRoll, 'p1').locator('[data-field="health"]')).toHaveText('Injured (60%)')
    await expect(record(viewportRoll, 'p5').locator('[data-field="health"]')).toHaveText('Not recorded')
    await expect(record(viewportRoll, 'k1').locator('[data-field="status"]')).toHaveText('Killed in action')
    await expect(record(viewportRoll, 'k1').locator('[data-field="health"]')).toHaveCount(0)
    await expectReadOnly(viewportRoll)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}`, fullPage: true })
  }
})

test('same-name veterans and a fresh replacement keep distinct careers by ID and medal ownership', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const sameNameReplacement = pilot({
    id: 'p9',
    name: 'Arthur William Bigglesworth',
    posted: '1918-04-06',
    victories: 0,
    sorties: 0,
    medals: [],
  })
  const roll = await openRoll(
    page,
    [sameNameReplacement, WOUNDED_VETERAN, INJURED_PLAYER],
    INJURED_PLAYER.id,
  )

  expect(await groupIds(roll, 'serving')).toEqual(['p1', 'p9', 'p2'])
  await expect(roll.locator('.squadron-roll__name')).toHaveText([
    INJURED_PLAYER.name,
    INJURED_PLAYER.name,
    INJURED_PLAYER.name,
  ])
  await expect(roll.locator('[data-field="current"]')).toHaveCount(1)
  await expect(record(roll, 'p1').locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(record(roll, 'p9').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record(roll, 'p2').locator('[data-field="current"]')).toHaveCount(0)

  const veteranPlayer = record(roll, 'p1')
  await expect(veteranPlayer.locator('[data-field="posted"]')).toHaveText('1 April 1918')
  await expect(veteranPlayer.locator('[data-field="health"]')).toHaveText('Injured (60%)')
  await expect(veteranPlayer.locator('[data-field="victories"]')).toHaveText('4')
  await expect(veteranPlayer.locator('[data-field="sorties"]')).toHaveText('9')
  await expect(veteranPlayer.locator('[data-field="medals"] li')).toHaveText(['Military Cross'])
  await expect(veteranPlayer).not.toContainText('Distinguished Flying Cross')

  const veteranWingman = record(roll, 'p2')
  await expect(veteranWingman.locator('[data-field="posted"]')).toHaveText('15 March 1918')
  await expect(veteranWingman.locator('[data-field="health"]')).toHaveText('Injured (40%)')
  await expect(veteranWingman.locator('[data-field="victories"]')).toHaveText('7')
  await expect(veteranWingman.locator('[data-field="sorties"]')).toHaveText('16')
  await expect(veteranWingman.locator('[data-field="medals"] li')).toHaveText(['Distinguished Flying Cross'])
  await expect(veteranWingman).not.toContainText('Military Cross')

  const replacement = record(roll, 'p9')
  await expect(replacement.locator('[data-field="posted"]')).toHaveText('6 April 1918')
  await expect(replacement.locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(replacement.locator('[data-field="victories"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="sorties"]')).toHaveText('0')
  await expect(replacement.locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expect(replacement.locator('[data-field="medals"] li')).toHaveCount(0)
  await expect(replacement).not.toContainText('Military Cross')
  await expect(replacement).not.toContainText('Distinguished Flying Cross')
  await expect(replacement).not.toContainText('Injured')
  await expect(replacement).not.toContainText('Uninjured')
  await expectReadOnly(roll)
})

const LONG_PLAYER = pilot({
  ...PLAYER,
  id: 'p-long',
  name: `Maximilian-Constantine von-Habsburg-Lothringen-Wittelsbach-Farnese-Bourbon-Orléans-Montmorency-Laval ${'W'.repeat(96)}`,
  rank: 'Second Lieutenant of the Special Reserve',
  origin: 'A small village with an exceptionally long parish name near the Western Front',
  medals: ['Distinguished Flying Cross with Bar and a very long official citation clasp'],
})

const LONG_WINGMAN = pilot({
  ...FRENCH_WINGMAN,
  name: '山本五十六・アレクサンドル・コンスタンチノヴィッチ・フォン・ホーエンツォレルン＝ジグマリンゲン',
  origin: 'サン＝マルタン＝デュ＝ヴィヴィエ＝シュル＝ラ＝メール＝エ＝ド＝ボーモン＝レ＝ゾルム',
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test(`long international names wrap without horizontal overflow and stay readable at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    const roll = await openRoll(page, [PLAYER, LONG_PLAYER, LONG_WINGMAN, KILLED_ONE, CAPTURED_ONE], PLAYER.id)

    await expect(record(roll, 'p1').locator('[data-field="origin"]')).toHaveText(PLAYER.origin)
    await expect(record(roll, 'p3').getByRole('heading', { level: 4 })).toHaveText(LONG_WINGMAN.name)
    await expect(record(roll, 'k1').getByRole('heading', { level: 4 })).toHaveText(KILLED_ONE.name)

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const element = document.querySelector<HTMLElement>('.squadron-roll')
      if (!element) throw new Error('Squadron roll is missing')
      const describe = (node: HTMLElement) => {
        const nodeRect = node.getBoundingClientRect()
        return {
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          left: nodeRect.left,
          right: nodeRect.right,
        }
      }
      const title = element.querySelector<HTMLElement>('.squadron-roll__title')
      const name = element.querySelector<HTMLElement>('.squadron-roll__name')
      const value = element.querySelector<HTMLElement>('.squadron-roll__value')
      const label = element.querySelector<HTMLElement>('.squadron-roll__rank')
      if (!title || !name || !value || !label) throw new Error('Squadron roll text is missing')
      return {
        viewportWidth: root.clientWidth,
        documentScrollWidth: root.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        panel: describe(element),
        records: Array.from(element.querySelectorAll<HTMLElement>('.squadron-roll__record')).map(describe),
        names: Array.from(element.querySelectorAll<HTMLElement>('.squadron-roll__name')).map(item => ({
          text: item.textContent ?? '',
          ...describe(item),
        })),
        values: Array.from(element.querySelectorAll<HTMLElement>('.squadron-roll__value')).map(item => ({
          text: item.textContent ?? '',
          ...describe(item),
        })),
        fontSizes: {
          title: parseFloat(getComputedStyle(title).fontSize),
          name: parseFloat(getComputedStyle(name).fontSize),
          value: parseFloat(getComputedStyle(value).fontSize),
          label: parseFloat(getComputedStyle(label).fontSize),
        },
      }
    })

    expect(metrics.viewportWidth).toBe(viewport.width)
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.panel.scrollWidth).toBeLessThanOrEqual(metrics.panel.clientWidth)
    expect(metrics.panel.left).toBeGreaterThanOrEqual(0)
    expect(metrics.panel.right).toBeLessThanOrEqual(viewport.width)

    for (const item of metrics.records) {
      expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth)
      expect(item.left).toBeGreaterThanOrEqual(0)
      expect(item.right).toBeLessThanOrEqual(viewport.width)
    }
    for (const item of metrics.names) {
      expect(item.scrollWidth, item.text.slice(0, 24)).toBeLessThanOrEqual(item.clientWidth)
      expect(item.left).toBeGreaterThanOrEqual(0)
      expect(item.right).toBeLessThanOrEqual(viewport.width)
    }
    for (const item of metrics.values) {
      expect(item.scrollWidth, item.text.slice(0, 24)).toBeLessThanOrEqual(item.clientWidth)
      expect(item.left).toBeGreaterThanOrEqual(0)
      expect(item.right).toBeLessThanOrEqual(viewport.width)
    }
    expect(metrics.names.some(item => item.text === LONG_PLAYER.name)).toBe(true)
    expect(metrics.names.some(item => item.text === LONG_WINGMAN.name)).toBe(true)
    expect(metrics.fontSizes.title).toBeGreaterThanOrEqual(22)
    expect(metrics.fontSizes.name).toBeGreaterThanOrEqual(18)
    expect(metrics.fontSizes.value).toBeGreaterThanOrEqual(14)
    expect(metrics.fontSizes.label).toBeGreaterThanOrEqual(12)

    await testInfo.attach(`squadron-roll-${viewport.width}x${viewport.height}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    })
  })
}

test('a large mixed roster keeps every pilot, order, headers and no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })

  const wingmen: SquadronRollPilot[] = Array.from({ length: 17 }, (_, index) =>
    pilot({
      id: `w${String(index + 1).padStart(2, '0')}`,
      name: index % 4 === 0 ? 'Arthur William Bigglesworth' : `Pilot Replacement ${index + 1}`,
      rank: index % 3 === 0 ? 'Lieutenant' : 'Second Lieutenant',
      origin: index % 2 === 0 ? 'Yorkshire, England' : 'Otago, New Zealand',
      victories: index % 5,
      sorties: index + 1,
      medals: index % 4 === 0 ? ['Military Cross'] : [],
      posted: index % 2 === 0 ? '1918-04-01' : '1918-04-08',
      health: [1, 0.6, 0.25, undefined][index % 4],
    }),
  )
  const killed: SquadronRollPilot[] = Array.from({ length: 10 }, (_, index) =>
    pilot({
      id: `k${String(index + 1).padStart(2, '0')}`,
      name: `Fallen Aviator ${index + 1}`,
      status: 'killed',
      posted: '1918-03-20',
      health: 0,
      victories: index,
      sorties: index + 2,
      medals: index % 3 === 0 ? ['Distinguished Flying Cross'] : [],
    }),
  )
  const captured: SquadronRollPilot[] = Array.from({ length: 8 }, (_, index) =>
    pilot({
      id: `c${String(index + 1).padStart(2, '0')}`,
      name: `Captured Aviator ${index + 1}`,
      status: 'captured',
      posted: '1918-04-03',
      health: 0.7,
      victories: index + 1,
      sorties: index + 3,
      medals: [],
    }),
  )
  const roster = [wingmen[3]!, killed[0]!, PLAYER, ...wingmen.filter((_, index) => index !== 3), ...captured, ...killed.slice(1)]

  const roll = await openRoll(page, roster, PLAYER.id)

  await expect(roll.locator('.squadron-roll__record')).toHaveCount(36)
  await expect(roll.locator('[data-field="serving-count"]')).toHaveText('18 pilots')
  await expect(roll.locator('[data-field="killed-count"]')).toHaveText('10 pilots')
  await expect(roll.locator('[data-field="captured-count"]')).toHaveText('8 pilots')
  await expect(roll.locator('[data-field="current"]')).toHaveCount(1)
  await expect(roll.locator('[data-field="posted"]')).toHaveCount(36)
  await expect(roll.locator('[data-field="health"]')).toHaveCount(18)
  await expect(record(roll, 'w01').locator('[data-field="health"]')).toHaveText('Uninjured (100%)')
  await expect(record(roll, 'w01').locator('[data-field="posted"]')).toHaveText('1 April 1918')
  await expect(record(roll, 'w02').locator('[data-field="health"]')).toHaveText('Injured (60%)')
  await expect(record(roll, 'w03').locator('[data-field="health"]')).toHaveText('Injured (25%)')
  await expect(record(roll, 'w04').locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(record(roll, 'p1').locator('[data-field="posted"]')).toHaveText('Unknown date')
  await expect(record(roll, 'p1').locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(record(roll, 'k01').locator('[data-field="health"]')).toHaveCount(0)
  await expect(record(roll, 'c01').locator('[data-field="health"]')).toHaveCount(0)
  await expectReadOnly(roll)

  expect(await groupIds(roll, 'serving')).toEqual([
    'p1',
    wingmen[3]!.id,
    ...wingmen.filter((_, index) => index !== 3).map(item => item.id),
  ])
  expect(await groupIds(roll, 'killed')).toEqual(killed.map(item => item.id))
  expect(await groupIds(roll, 'captured')).toEqual(captured.map(item => item.id))

  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const element = document.querySelector<HTMLElement>('.squadron-roll')
    if (!element) throw new Error('Squadron roll is missing')
    const rect = element.getBoundingClientRect()
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      panelScrollWidth: element.scrollWidth,
      panelClientWidth: element.clientWidth,
      left: rect.left,
      right: rect.right,
    }
  })
  expect(metrics.viewportWidth).toBe(390)
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(390)
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(390)
  expect(metrics.panelScrollWidth).toBeLessThanOrEqual(metrics.panelClientWidth)
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(390)
})

test('supplied strings render as literal text, never as markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const hostileId = '"><img src=x onerror="window.__squadronRollXss = true">'
  const hostile: SquadronRollPilot = {
    id: hostileId,
    name: '<img src=x onerror="window.__squadronRollXss = true"> Arthur',
    role: 'player',
    rank: '<script>window.__squadronRollXss = true</script>',
    origin: 'A &amp; B <b>bold</b> "quoted"',
    status: 'active',
    victories: 2,
    sorties: 5,
    medals: ['<button type="button">Misclick</button>', '<em>Cross</em>'],
  }
  const roll = await openRoll(page, [hostile, KILLED_ONE], hostileId)

  await expect(roll.locator('img, script, button, b, em, a, input, select, textarea')).toHaveCount(0)
  await expectReadOnly(roll)
  const card = roll.locator('.squadron-roll__record[data-role="player"]')
  await expect(card.getByRole('heading', { level: 4 })).toHaveText(hostile.name)
  await expect(card.locator('[data-field="origin"]')).toHaveText(hostile.origin)
  await expect(card.locator('[data-field="medals"] li')).toHaveText([
    '<button type="button">Misclick</button>',
    '<em>Cross</em>',
  ])
  await expect(card.locator('[data-field="current"]')).toHaveText('Current pilot')
  const text = await roll.evaluate(element => element.textContent ?? '')
  expect(text).toContain(hostile.name)
  expect(text).toContain(hostile.origin)
  expect(text).toContain('<button type="button">Misclick</button>')
  expect(await page.evaluate(() => window.__squadronRollXss)).toBeUndefined()
})

interface AppPilot {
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

interface AppHistory {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
  replacementPilotId?: string
}

interface AppCampaign {
  version: 1 | 2
  chapter: 1918
  id: string
  revision: number
  parentRevision: number | null
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: AppPilot[]
  aircraft: { id: string; model: 'camel'; status: 'serviceable' | 'damaged' | 'lost'; sorties: number }[]
  history: AppHistory[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

const APP_PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak'] as const

function appPilot(number: number, overrides: Partial<AppPilot> = {}): AppPilot {
  return {
    id: `P${number}`,
    name: `Pilot ${number}`,
    role: 'wingman',
    status: 'active',
    age: 21,
    rank: 'Second Lieutenant',
    victories: 0,
    sorties: 0,
    medals: [],
    posted: '1918-04-01',
    origin: 'England',
    portrait: APP_PORTRAITS[(number - 1) % APP_PORTRAITS.length]!,
    ...overrides,
  }
}

function appCampaign(): AppCampaign {
  return {
    version: 1,
    chapter: 1918,
    id: 'ds14-save-slot',
    revision: 1,
    parentRevision: null,
    seed: 12345,
    date: '1918-04-01',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: [
      appPilot(1, {
        name: 'Arthur William Bigglesworth',
        role: 'player',
        posted: '1918-04-01',
        health: 0.6,
        victories: 4,
        sorties: 9,
        medals: ['Military Cross'],
      }),
      appPilot(2, {
        name: 'Arthur William Bigglesworth',
        origin: 'Scotland',
        posted: '1918-03-15',
        victories: 5,
        sorties: 11,
        medals: ['Distinguished Flying Cross'],
      }),
      appPilot(3, {
        name: 'Edward George Pearce',
        origin: 'Australia',
        posted: '1918-04-04',
      }),
      appPilot(4, {
        name: 'James Albert Stewart',
        origin: 'Canada',
        status: 'killed',
        posted: '1918-03-20',
        health: 0,
        victories: 7,
        sorties: 14,
        medals: ['Distinguished Flying Cross'],
      }),
      appPilot(5, {
        name: 'Hugh Fraser Campbell',
        origin: 'Scotland',
        status: 'captured',
        posted: '1918-04-02',
        health: 0.8,
        victories: 2,
        sorties: 6,
        medals: ['Croix de Guerre'],
      }),
    ],
    aircraft: ['B7214', 'B7218', 'B7225', 'B7231'].map(id => ({
      id,
      model: 'camel' as const,
      status: 'serviceable' as const,
      sorties: 0,
    })),
    history: [],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function successionAppCampaign(): AppCampaign {
  return {
    version: 1,
    chapter: 1918,
    id: 'ds18-succession-slot',
    revision: 3,
    parentRevision: 2,
    seed: 12345,
    date: '1918-04-02',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P4', reputation: 0 },
    pilots: [
      appPilot(1, {
        name: 'Arthur William Bigglesworth',
        role: 'player',
        status: 'killed',
        posted: '1918-04-01',
        victories: 4,
        sorties: 9,
        medals: ['Military Cross'],
      }),
      appPilot(2, {
        name: 'Hugh Fraser Campbell',
        status: 'captured',
        posted: '1918-04-01',
        victories: 2,
        sorties: 5,
        medals: ['Croix de Guerre'],
      }),
      appPilot(3, {
        name: 'James Albert Stewart',
        posted: '1918-04-01',
        victories: 1,
        sorties: 3,
      }),
      appPilot(4, {
        name: 'Arthur William Bigglesworth',
        role: 'player',
        posted: '1918-04-02',
      }),
      appPilot(5, {
        name: 'Hugh Fraser Campbell',
        posted: '1918-04-02',
      }),
    ],
    aircraft: ['B7214', 'B7218', 'B7225', 'B7231'].map(id => ({
      id,
      model: 'camel' as const,
      status: 'serviceable' as const,
      sorties: 0,
    })),
    history: [
      {
        id: 'h-1', date: '1918-04-01', pilotId: 'P1', aircraftId: 'B7214',
        fate: 'killed', condition: 'lost', victories: 2, replacementPilotId: 'P4',
      },
      {
        id: 'h-2', date: '1918-04-01', pilotId: 'P2', aircraftId: 'B7218',
        fate: 'captured', condition: 'lost', victories: 0, replacementPilotId: 'P5',
      },
    ],
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

async function seedSave(page: Page, record: AppCampaign): Promise<void> {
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

async function readSave(page: Page): Promise<AppCampaign[]> {
  return page.evaluate(() => new Promise<AppCampaign[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns', 1)
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => { db.close(); resolve(request.result as AppCampaign[]) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

async function openAppCampaign(page: Page, record: AppCampaign): Promise<void> {
  await page.goto('/')
  await seedSave(page, record)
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

test('headquarters roll shows saved health and dates, navigates by touch and keyboard, and leaves IndexedDB unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = appCampaign()
  await openAppCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])

  await rollButton.tap()
  const roll = page.locator('.squadron-roll')
  await expect(roll).toBeVisible()
  await expect(roll.locator('.squadron-roll__record')).toHaveCount(5)

  const p1 = record(roll, 'P1')
  await expect(p1.locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(p1.locator('[data-field="health"]')).toHaveText('Injured (60%)')
  await expect(p1.locator('[data-field="posted"]')).toHaveText('1 April 1918')
  const p2 = record(roll, 'P2')
  await expect(p2.locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(p2.locator('[data-field="posted"]')).toHaveText('15 March 1918')
  await expect(p2.locator('[data-field="current"]')).toHaveCount(0)
  await expect(record(roll, 'P3').locator('[data-field="health"]')).toHaveText('Not recorded')
  await expect(record(roll, 'P3').locator('[data-field="posted"]')).toHaveText('4 April 1918')
  const p4 = record(roll, 'P4')
  await expect(p4.locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(p4.locator('[data-field="health"]')).toHaveCount(0)
  const p5 = record(roll, 'P5')
  await expect(p5.locator('[data-field="status"]')).toHaveText('Captured')
  await expect(p5.locator('[data-field="health"]')).toHaveCount(0)
  await expect(p5).not.toContainText('Injured')
  await expectReadOnly(roll)
  expect(await readSave(page)).toEqual([seeded])

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])

  await rollButton.press('Enter')
  await expect(roll).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])
})

test('mocked Xbox controller opens the roll with A and returns focus with B without changing the save', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const seeded = appCampaign()
  await openAppCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])

  await pressPad(page, 0)
  const roll = page.locator('.squadron-roll')
  await expect(roll).toBeVisible()
  await expect(record(roll, 'P1').locator('[data-field="health"]')).toHaveText('Injured (60%)')
  await expect(record(roll, 'P4').locator('[data-field="status"]')).toHaveText('Killed in action')
  expect(await readSave(page)).toEqual([seeded])

  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])
})

const PLAYER_OUT = pilot({
  id: 'p1',
  name: 'Hugh Fraser Campbell',
  role: 'player',
  status: 'captured',
  posted: '1918-04-01',
  victories: 5,
  sorties: 11,
  medals: ['Military Cross'],
})

const PLAYER_IN = pilot({
  id: 'p4',
  name: 'Hugh Fraser Campbell',
  role: 'player',
  posted: '1918-04-02',
  victories: 0,
  sorties: 0,
  medals: [],
})

const CHAIN_A = pilot({
  id: 'a1',
  name: 'Arthur William Bigglesworth',
  status: 'killed',
  posted: '1918-04-01',
  victories: 7,
  sorties: 14,
  medals: ['Distinguished Flying Cross'],
})

const CHAIN_B = pilot({
  id: 'b2',
  name: 'Arthur William Bigglesworth',
  status: 'captured',
  posted: '1918-04-03',
  victories: 2,
  sorties: 3,
  medals: [],
})

const CHAIN_C = pilot({
  id: 'c3',
  name: 'Arthur William Bigglesworth',
  posted: '1918-04-09',
  victories: 0,
  sorties: 0,
  medals: [],
})

const LEGACY_KILLED = pilot({
  id: 'k1',
  name: 'Legacy Fallen',
  status: 'killed',
  posted: '1918-03-20',
  victories: 3,
  sorties: 5,
  medals: [],
})

const MISSING_LINK_KILLED = pilot({
  id: 'k2',
  name: 'Missing Replacement',
  status: 'killed',
  posted: '1918-03-21',
  victories: 1,
  sorties: 2,
  medals: [],
})

const RETURNED_LOSS = pilot({
  id: 'r1',
  name: 'Returned Loss',
  posted: '1918-04-01',
  victories: 1,
  sorties: 2,
  medals: [],
})

const SUCCESSION_HISTORY: readonly SquadronRollHistoryEntry[] = [
  { pilotId: 'p1', date: '1918-04-04', fate: 'captured', replacementPilotId: 'p4' },
  { pilotId: 'a1', date: '1918-04-03', fate: 'killed', replacementPilotId: 'b2' },
  { pilotId: 'b2', date: '1918-04-08', fate: 'captured', replacementPilotId: 'c3' },
  { pilotId: 'k1', date: '1918-04-02', fate: 'killed' },
  { pilotId: 'k2', date: '1918-04-02', fate: 'killed', replacementPilotId: 'P404' },
  { pilotId: 'r1', date: '1918-04-06', fate: 'returned', replacementPilotId: 'c3' },
]

test('succession shows final dates and replacement IDs on both records without merging careers', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const roster = [
    PLAYER_OUT, PLAYER_IN, CHAIN_A, CHAIN_B, CHAIN_C,
    LEGACY_KILLED, MISSING_LINK_KILLED, RETURNED_LOSS,
  ]
  const roll = await openRoll(page, roster, PLAYER_IN.id, SUCCESSION_HISTORY)

  const playerOut = record(roll, 'p1')
  await expect(playerOut.locator('[data-field="final-recorded"]')).toHaveText('4 April 1918')
  await expect(playerOut.locator('[data-field="replaced-by-name"]')).toHaveText('Hugh Fraser Campbell')
  await expect(playerOut.locator('[data-field="replaced-by-id"]')).toHaveText('p4')
  await expect(playerOut.locator('[data-field="replaced"]')).toHaveCount(0)
  await expect(playerOut.locator('[data-field="victories"]')).toHaveText('5')
  await expect(playerOut.locator('[data-field="sorties"]')).toHaveText('11')
  await expect(playerOut.locator('[data-field="medals"] li')).toHaveText(['Military Cross'])

  const playerIn = record(roll, 'p4')
  await expect(playerIn.locator('[data-field="final-recorded"]')).toHaveCount(0)
  await expect(playerIn.locator('[data-field="replaced-by"]')).toHaveCount(0)
  await expect(playerIn.locator('[data-field="replaced-name"]')).toHaveText('Hugh Fraser Campbell')
  await expect(playerIn.locator('[data-field="replaced-id"]')).toHaveText('p1')
  await expect(playerIn.locator('[data-field="victories"]')).toHaveText('0')
  await expect(playerIn.locator('[data-field="sorties"]')).toHaveText('0')
  await expect(playerIn.locator('[data-field="medals"]')).toHaveText('No medals recorded')

  const chainA = record(roll, 'a1')
  await expect(chainA.locator('[data-field="final-recorded"]')).toHaveText('3 April 1918')
  await expect(chainA.locator('[data-field="replaced-by-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(chainA.locator('[data-field="replaced-by-id"]')).toHaveText('b2')
  await expect(chainA.locator('[data-field="replaced"]')).toHaveCount(0)
  await expect(chainA.locator('[data-field="victories"]')).toHaveText('7')
  await expect(chainA.locator('[data-field="medals"] li')).toHaveText(['Distinguished Flying Cross'])

  const chainB = record(roll, 'b2')
  await expect(chainB.locator('[data-field="final-recorded"]')).toHaveText('8 April 1918')
  await expect(chainB.locator('[data-field="replaced-by-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(chainB.locator('[data-field="replaced-by-id"]')).toHaveText('c3')
  await expect(chainB.locator('[data-field="replaced-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(chainB.locator('[data-field="replaced-id"]')).toHaveText('a1')
  await expect(chainB.locator('[data-field="victories"]')).toHaveText('2')
  await expect(chainB.locator('[data-field="sorties"]')).toHaveText('3')
  await expect(chainB.locator('[data-field="medals"]')).toHaveText('No medals recorded')

  const chainC = record(roll, 'c3')
  await expect(chainC.locator('[data-field="final-recorded"]')).toHaveCount(0)
  await expect(chainC.locator('[data-field="replaced-by"]')).toHaveCount(0)
  await expect(chainC.locator('[data-field="replaced-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(chainC.locator('[data-field="replaced-id"]')).toHaveText('b2')
  await expect(chainC.locator('[data-field="victories"]')).toHaveText('0')
  await expect(chainC.locator('[data-field="medals"]')).toHaveText('No medals recorded')

  for (const id of ['k1', 'k2', 'r1']) {
    const item = record(roll, id)
    await expect(item.locator('[data-field="final-recorded"]')).toHaveCount(0)
    await expect(item.locator('[data-field="replaced-by"]')).toHaveCount(0)
    await expect(item.locator('[data-field="replaced"]')).toHaveCount(0)
  }
  await expect(record(roll, 'k1').locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(record(roll, 'k2').locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(record(roll, 'r1').locator('[data-field="status"]')).toHaveText('Active')
  await expectReadOnly(roll)
  await expectNoHorizontalOverflow(page)
})

test('legacy two-argument callers still render without succession rows', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const roll = await openRoll(page, [PLAYER_IN, CHAIN_A], PLAYER_IN.id)
  await expect(record(roll, 'p4').locator('[data-field="replaced"]')).toHaveCount(0)
  await expect(record(roll, 'a1').locator('[data-field="replaced-by"]')).toHaveCount(0)
  await expect(record(roll, 'a1').locator('[data-field="final-recorded"]')).toHaveCount(0)
  await expect(record(roll, 'a1').locator('[data-field="status"]')).toHaveText('Killed in action')
})

const LONG_SUCCESSION_OUT = pilot({
  ...LONG_PLAYER,
  id: 'long-out',
  role: 'player',
  status: 'killed',
  posted: '1918-03-20',
  victories: 9,
  sorties: 20,
  medals: ['Distinguished Flying Cross'],
})

const LONG_SUCCESSION_IN = pilot({
  ...LONG_WINGMAN,
  id: 'long-in',
  role: 'player',
  posted: '1918-04-02',
  victories: 0,
  sorties: 0,
  medals: [],
})

const LONG_SUCCESSION_HISTORY: readonly SquadronRollHistoryEntry[] = [
  { pilotId: 'long-out', date: '1918-04-02', fate: 'killed', replacementPilotId: 'long-in' },
]

for (const viewport of [
  { width: 1280, height: 720, shot: '01-succession-1280x720.png' },
  { width: 390, height: 844, shot: '02-succession-390x844.png' },
  { width: 844, height: 390, shot: '03-succession-844x390.png' },
]) {
  test(`long succession names wrap without overflow at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const roll = await openRoll(
      page,
      [LONG_SUCCESSION_OUT, LONG_SUCCESSION_IN],
      LONG_SUCCESSION_IN.id,
      LONG_SUCCESSION_HISTORY,
    )
    await expect(record(roll, 'long-in').locator('[data-field="replaced-name"]')).toHaveText(LONG_SUCCESSION_OUT.name)
    await expect(record(roll, 'long-in').locator('[data-field="replaced-id"]')).toHaveText('long-out')
    await expect(record(roll, 'long-out').locator('[data-field="replaced-by-name"]')).toHaveText(LONG_SUCCESSION_IN.name)
    await expect(record(roll, 'long-out').locator('[data-field="replaced-by-id"]')).toHaveText('long-in')
    await expect(record(roll, 'long-out').locator('[data-field="final-recorded"]')).toHaveText('2 April 1918')
    await expectReadOnly(roll)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${DS18_SHOT_DIR}/${viewport.shot}` })
  })
}

test('headquarters roll reads succession from the saved campaign history and leaves the save unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seeded = successionAppCampaign()
  await openAppCampaign(page, seeded)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])
  await rollButton.tap()

  const roll = page.locator('.squadron-roll')
  await expect(roll).toBeVisible()
  const killed = record(roll, 'P1')
  await expect(killed.locator('[data-field="final-recorded"]')).toHaveText('1 April 1918')
  await expect(killed.locator('[data-field="replaced-by-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(killed.locator('[data-field="replaced-by-id"]')).toHaveText('P4')
  await expect(killed.locator('[data-field="victories"]')).toHaveText('4')
  await expect(killed.locator('[data-field="medals"] li')).toHaveText(['Military Cross'])

  const replacementPlayer = record(roll, 'P4')
  await expect(replacementPlayer.locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(replacementPlayer.locator('[data-field="replaced-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(replacementPlayer.locator('[data-field="replaced-id"]')).toHaveText('P1')
  await expect(replacementPlayer.locator('[data-field="final-recorded"]')).toHaveCount(0)
  await expect(replacementPlayer.locator('[data-field="victories"]')).toHaveText('0')
  await expect(replacementPlayer.locator('[data-field="medals"]')).toHaveText('No medals recorded')

  const captured = record(roll, 'P2')
  await expect(captured.locator('[data-field="status"]')).toHaveText('Captured')
  await expect(captured.locator('[data-field="final-recorded"]')).toHaveText('1 April 1918')
  await expect(captured.locator('[data-field="replaced-by-id"]')).toHaveText('P5')
  await expect(captured.locator('[data-field="victories"]')).toHaveText('2')
  await expect(captured.locator('[data-field="medals"] li')).toHaveText(['Croix de Guerre'])

  const replacementWingman = record(roll, 'P5')
  await expect(replacementWingman.locator('[data-field="replaced-name"]')).toHaveText('Hugh Fraser Campbell')
  await expect(replacementWingman.locator('[data-field="replaced-id"]')).toHaveText('P2')
  await expect(replacementWingman.locator('[data-field="victories"]')).toHaveText('0')
  await expect(replacementWingman.locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expectReadOnly(roll)
  expect(await readSave(page)).toEqual([seeded])
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(rollButton).toBeFocused()
  expect(await readSave(page)).toEqual([seeded])
})
