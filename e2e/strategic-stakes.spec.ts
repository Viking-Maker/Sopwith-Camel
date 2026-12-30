import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const SHOT_DIR = 'docs/screenshots/ds23'
mkdirSync(SHOT_DIR, { recursive: true })

test.use({
  hasTouch: true,
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-webgl'],
  },
})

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
  history: unknown[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
  sectorTurns?: unknown[]
}

const PILOTS: SeedPilot[] = [
  {
    id: 'P1',
    name: 'Arthur William Bigglesworth',
    role: 'player',
    status: 'active',
    age: 21,
    rank: 'Second Lieutenant',
    victories: 0,
    sorties: 0,
    medals: [],
    posted: '1918-04-01',
    origin: 'England',
    portrait: 'alder',
  },
  {
    id: 'P2',
    name: 'Hugh Fraser Campbell',
    role: 'wingman',
    status: 'active',
    age: 23,
    rank: 'Second Lieutenant',
    victories: 0,
    sorties: 0,
    medals: [],
    posted: '1918-04-01',
    origin: 'Canada',
    portrait: 'cedar',
  },
]

const AIRCRAFT: SeedAircraft[] = [
  { id: 'B7214', model: 'camel', status: 'serviceable', sorties: 0 },
  { id: 'B7218', model: 'camel', status: 'serviceable', sorties: 0 },
]

function makeLegacy(id: string, control: number): SeedCampaign {
  return {
    version: 1,
    chapter: 1918,
    id,
    revision: 1,
    parentRevision: null,
    seed: 12345,
    date: '1918-04-01',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: PILOTS,
    aircraft: AIRCRAFT,
    history: [],
    battlefield: { sector: 'Picardy', control, home: 'Vert Galant', operational: true },
  }
}

function makeFresh(id: string): SeedCampaign {
  return makeLegacy(id, 50)
}

function makeStageTwo(id: string): SeedCampaign {
  const outcome = (missionId: string, date: string, index: number) => ({
    id: `${missionId}-${index}`,
    date,
    pilotId: index === 0 ? 'P1' : 'P2',
    aircraftId: index === 0 ? 'B7214' : 'B7218',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    health: 0.7,
    missionId,
    mission: 'defence',
    objective: 'failed',
  })
  return {
    version: 3,
    chapter: 1918,
    id,
    revision: 3,
    parentRevision: 2,
    seed: 12345,
    date: '1918-04-03',
    squadron: { name: 'No. 43 Squadron', faction: 'allied', playerId: 'P1', reputation: 0 },
    pilots: PILOTS,
    aircraft: AIRCRAFT.map(aircraft => ({ ...aircraft, sorties: 2 })),
    history: [
      outcome('mission-1', '1918-04-01', 0),
      outcome('mission-1', '1918-04-01', 1),
      outcome('mission-2', '1918-04-02', 0),
      outcome('mission-2', '1918-04-02', 1),
    ],
    battlefield: { sector: 'Picardy', control: 20, home: 'Vert Galant', operational: true },
    sectorTurns: [
      {
        missionId: 'mission-1',
        mission: 'defence',
        objective: 'failed',
        startControl: 50,
        endControl: 35,
        controlChangeRequested: -15,
        enemySupply: 'delivered',
        startStage: 0,
        endStage: 1,
      },
      {
        missionId: 'mission-2',
        mission: 'defence',
        objective: 'failed',
        startControl: 35,
        endControl: 20,
        controlChangeRequested: -15,
        enemySupply: 'delivered',
        startStage: 1,
        endStage: 2,
      },
    ],
  }
}

async function seedCampaign(page: Page, record: SeedCampaign): Promise<void> {
  await page.evaluate(async entry => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sopwith-camel.campaigns', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('slots', 'readwrite')
        tx.objectStore('slots').clear()
        tx.objectStore('slots').put(entry)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
        tx.onabort = () => { db.close(); reject(tx.error) }
      }
    })
  }, record)
}

async function readCampaigns(page: Page): Promise<SeedCampaign[]> {
  return page.evaluate(() => new Promise<SeedCampaign[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const req = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      req.onsuccess = () => { db.close(); resolve(req.result as SeedCampaign[]) }
      req.onerror = () => { db.close(); reject(req.error) }
    }
  }))
}

async function openMissionOrders(page: Page, record: SeedCampaign): Promise<void> {
  await page.route('**/airfield-scene-*.js', route => route.abort())
  await page.goto('/')
  await seedCampaign(page, record)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await page.getByRole('button', { name: 'Mission Orders', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()
}

async function expectNoInteractiveStakes(page: Page): Promise<void> {
  await expect(
    page.locator('.strategic-stakes').locator('button, input, select, textarea, a, [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

async function expectStakesFitWithoutOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement
    const paper = document.querySelector<HTMLElement>('.campaign-paper')!
    const stakes = Array.from(document.querySelectorAll<HTMLElement>('.strategic-stakes'))
    return {
      viewportWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      paperScrollWidth: paper.scrollWidth,
      paperClientWidth: paper.clientWidth,
      stakes: stakes.map(stake => ({
        mission: stake.dataset.mission ?? 'overview',
        scrollWidth: stake.scrollWidth,
        clientWidth: stake.clientWidth,
      })),
    }
  })
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.paperScrollWidth).toBeLessThanOrEqual(metrics.paperClientWidth)
  for (const stake of metrics.stakes) {
    expect(stake.scrollWidth, `${stake.mission} stakes overflow`).toBeLessThanOrEqual(stake.clientWidth)
  }
}

async function expectOutcome(
  page: Page,
  objective: 'completed' | 'failed' | 'withdrawn',
  expected: {
    change: string
    projection: string
    supply: string
    stage: string
    advance: string
  },
): Promise<void> {
  const card = page.locator(`.strategic-stakes--mission [data-outcome="${objective}"]`)
  await expect(card.locator('[data-field="control-change"]')).toHaveText(expected.change)
  await expect(card.locator('[data-field="control-projection"]')).toHaveText(expected.projection)
  await expect(card.locator('[data-field="resupply-effect"]')).toHaveText(expected.supply)
  await expect(card.locator('[data-field="resupply-stage"]')).toHaveText(expected.stage)
  await expect(card.locator('[data-field="resupply-advance"]')).toHaveText(expected.advance)
}

test('fresh Mission Orders shows control, priorities, projections and resupply without changing the save', async ({ page }) => {
  const seeded = makeFresh('ds23-fresh')
  await openMissionOrders(page, seeded)

  const overview = page.locator('.strategic-stakes--overview')
  await expect(overview).toBeVisible()
  await expect(overview.locator('[data-field="allied-control"]')).toHaveText('50%')
  await expect(overview.locator('[data-field="balance"]')).toHaveText('Contested')
  await expect(overview.locator('[data-field="enemy-supply-stage"]')).toHaveText('Stage 0 of 2')
  await expect(overview.locator('[data-field="enemy-supply-advance"]')).toHaveText('0 m advanced')
  await expect(overview.locator('[data-field="enemy-supply-report"]')).toHaveText('No prior sector reports')
  await expect(overview.locator('[data-field="priority-order"]')).toHaveText(
    'Airfield Defence (High) \u00b7 Escort (Moderate) \u00b7 Interception (Moderate) \u00b7 Reconnaissance (Moderate) \u00b7 Combat Patrol (Low)',
  )
  await expectNoInteractiveStakes(page)

  const options = [
    { mission: 'recon', title: 'Reconnaissance', priority: 'Moderate priority', stake: '3-point maximum swing', changes: ['+3 pp', '-2 pp', '-1 pp'] },
    { mission: 'escort', title: 'Escort', priority: 'Moderate priority', stake: '8-point maximum swing', changes: ['+8 pp', '-6 pp', '-1 pp'] },
    { mission: 'patrol', title: 'Combat Patrol', priority: 'Low priority', stake: '1-point maximum swing', changes: ['+1 pp', '-1 pp', '-1 pp'] },
    { mission: 'intercept', title: 'Interception', priority: 'Moderate priority', stake: '5-point maximum swing', changes: ['+5 pp', '-4 pp', '-1 pp'] },
    { mission: 'defence', title: 'Airfield Defence', priority: 'High priority', stake: '15-point maximum swing', changes: ['+15 pp', '-15 pp', '-1 pp'] },
  ]
  for (const option of options) {
    const summary = page.locator(`.mission-orders__option[data-mission="${option.mission}"] .mission-orders__stakes`)
    await expect(summary.locator('[data-field="mission-priority"]')).toHaveText(option.priority)
    await expect(summary.locator('[data-field="mission-stake"]')).toHaveText(option.stake)
    await expect(summary.locator('[data-field="success-change"]')).toHaveText(option.changes[0]!)
    await expect(summary.locator('[data-field="failure-change"]')).toHaveText(option.changes[1]!)
    await expect(summary.locator('[data-field="withdrawal-change"]')).toHaveText(option.changes[2]!)
  }
  await expect(page.getByRole('button', { name: 'Combat Patrol', exact: true })).toBeFocused()
  await expectStakesFitWithoutOverflow(page)
  await expect(await readCampaigns(page)).toEqual([seeded])
  await page.screenshot({ path: `${SHOT_DIR}/01-orders-1280x720.jpg` })

  const briefings = [
    {
      mission: 'patrol',
      title: 'Combat Patrol',
      objective: 'Fly within 300 m of the north patrol point and clear both Dr.Is.',
      priority: 'Low priority',
      rank: '5 of 5 by control swing',
      success: { change: '+1 pp', projection: '50% \u2192 51%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m' },
      failure: { change: '-1 pp', projection: '50% \u2192 49%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m' },
      withdrawal: { change: '-1 pp', projection: '50% \u2192 49%', supply: 'Enemy supply unchanged', stage: 'stage 0 of 2', advance: '0 m' },
    },
    {
      mission: 'intercept',
      title: 'Interception',
      objective: 'Bring down Dr.I 1 within three minutes of takeoff.',
      priority: 'Moderate priority',
      rank: '3 of 5 by control swing',
      success: { change: '+5 pp', projection: '50% \u2192 55%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m' },
      failure: { change: '-4 pp', projection: '50% \u2192 46%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m' },
      withdrawal: { change: '-1 pp', projection: '50% \u2192 49%', supply: 'Enemy supply unchanged', stage: 'stage 0 of 2', advance: '0 m' },
    },
    {
      mission: 'defence',
      title: 'Airfield Defence',
      objective: 'Stay within 1 km of Vert Galant for 90 airborne seconds or clear both raiders. Leaving the perimeter fails the defence.',
      priority: 'High priority',
      rank: '1 of 5 by control swing',
      success: { change: '+15 pp', projection: '50% \u2192 65%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m' },
      failure: { change: '-15 pp', projection: '50% \u2192 35%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m' },
      withdrawal: { change: '-1 pp', projection: '50% \u2192 49%', supply: 'Enemy supply unchanged', stage: 'stage 0 of 2', advance: '0 m' },
    },
  ]

  for (const [index, briefing] of briefings.entries()) {
    await page.getByRole('button', { name: briefing.title, exact: true }).click()
    await expect(page.getByRole('heading', { level: 2, name: briefing.title })).toBeVisible()
    await expect(page.locator('.patrol-briefing [data-field="objective"]')).toHaveText(briefing.objective)
    await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', briefing.mission)
    const launch = page.getByRole('button', { name: 'Launch', exact: true })
    const back = page.getByRole('button', { name: 'Back', exact: true })
    await expect(launch).toBeFocused()
    await expect(launch).toBeInViewport({ ratio: 1 })
    await expect(back).toBeInViewport({ ratio: 1 })

    const stakes = page.locator(`.strategic-stakes--mission[data-mission="${briefing.mission}"]`)
    await expect(stakes).toBeVisible()
    await expect(stakes.locator('[data-field="allied-control"]')).toHaveText('50%')
    await expect(stakes.locator('[data-field="enemy-supply-stage"]')).toHaveText('Stage 0 of 2')
    await expect(stakes.locator('[data-field="mission-priority"]')).toHaveText(briefing.priority)
    await expect(stakes.locator('[data-field="priority-rank"]')).toHaveText(briefing.rank)
    await expectOutcome(page, 'completed', briefing.success)
    await expectOutcome(page, 'failed', briefing.failure)
    await expectOutcome(page, 'withdrawn', briefing.withdrawal)
    await expectNoInteractiveStakes(page)
    await expectStakesFitWithoutOverflow(page)
    await expect(await readCampaigns(page)).toEqual([seeded])
    await page.locator('.campaign-paper--orders > .paper-body').evaluate(element => { element.scrollTop = element.scrollHeight })
    await page.screenshot({ path: `${SHOT_DIR}/0${index + 2}-${briefing.mission}-briefing-1280x720.jpg` })

    await back.click()
    await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()
  }

  // Cancelling orders and returning to headquarters preserves the date and save.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.locator('.campaign-paper time')).toHaveText('1 April 1918')
  await expect(await readCampaigns(page)).toEqual([seeded])
})

test('extreme control values and both resupply stage limits show bounded effects', async ({ page }) => {
  const low = makeLegacy('ds23-low', 0)
  await openMissionOrders(page, low)
  await expect(page.locator('.strategic-stakes--overview [data-field="allied-control"]')).toHaveText('0%')
  await expect(page.locator('.strategic-stakes--overview [data-field="balance"]')).toHaveText('Central Powers favour')
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).click()
  await expectOutcome(page, 'completed', {
    change: '+15 pp', projection: '0% \u2192 15%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m',
  })
  await expectOutcome(page, 'failed', {
    change: '0 pp', projection: '0% \u2192 0%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m',
  })
  await expectOutcome(page, 'withdrawn', {
    change: '0 pp', projection: '0% \u2192 0%', supply: 'Enemy supply unchanged', stage: 'stage 0 of 2', advance: '0 m',
  })
  await page.locator('.campaign-paper--orders > .paper-body').evaluate(element => { element.scrollTop = element.scrollHeight })
  await page.screenshot({ path: `${SHOT_DIR}/05-control-0-defence-1280x720.jpg` })
  await expect(await readCampaigns(page)).toEqual([low])

  const high = makeLegacy('ds23-high', 100)
  await openMissionOrders(page, high)
  await expect(page.locator('.strategic-stakes--overview [data-field="allied-control"]')).toHaveText('100%')
  await expect(page.locator('.strategic-stakes--overview [data-field="balance"]')).toHaveText('Allied favour')
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).click()
  await expectOutcome(page, 'completed', {
    change: '0 pp', projection: '100% \u2192 100%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m',
  })
  await expectOutcome(page, 'failed', {
    change: '-15 pp', projection: '100% \u2192 85%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m',
  })
  await expectOutcome(page, 'withdrawn', {
    change: '-1 pp', projection: '100% \u2192 99%', supply: 'Enemy supply unchanged', stage: 'stage 0 of 2', advance: '0 m',
  })
  await page.locator('.campaign-paper--orders > .paper-body').evaluate(element => { element.scrollTop = element.scrollHeight })
  await page.screenshot({ path: `${SHOT_DIR}/06-control-100-defence-1280x720.jpg` })
  await expect(await readCampaigns(page)).toEqual([high])

  const stageTwo = makeStageTwo('ds23-stage-two')
  await openMissionOrders(page, stageTwo)
  const overview = page.locator('.strategic-stakes--overview')
  await expect(overview.locator('[data-field="enemy-supply-stage"]')).toHaveText('Stage 2 of 2')
  await expect(overview.locator('[data-field="enemy-supply-advance"]')).toHaveText('150 m advanced')
  await expect(overview.locator('[data-field="enemy-supply-report"]')).toHaveText('Last report: delivered')
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).click()
  await expectOutcome(page, 'completed', {
    change: '+15 pp', projection: '20% \u2192 35%', supply: 'Enemy supply denied', stage: 'stage 1 of 2', advance: '75 m',
  })
  await expectOutcome(page, 'failed', {
    change: '-15 pp', projection: '20% \u2192 5%', supply: 'Enemy supply delivered', stage: 'stage 2 of 2', advance: '150 m',
  })
  await expectOutcome(page, 'withdrawn', {
    change: '-1 pp', projection: '20% \u2192 19%', supply: 'Enemy supply unchanged', stage: 'stage 2 of 2', advance: '150 m',
  })
  await page.locator('.campaign-paper--orders > .paper-body').evaluate(element => { element.scrollTop = element.scrollHeight })
  await page.screenshot({ path: `${SHOT_DIR}/07-stage-2-defence-1280x720.jpg` })
  await expect(await readCampaigns(page)).toEqual([stageTwo])
})

test('touch navigation fits compact phone and iPad layouts', async ({ page }) => {
  const seeded = makeFresh('ds23-touch')
  await openMissionOrders(page, seeded)
  const body = page.locator('.campaign-paper--orders > .paper-body')

  await page.setViewportSize({ width: 390, height: 844 })
  await expectStakesFitWithoutOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/08-orders-phone-390x844.jpg` })
  await page.getByRole('button', { name: 'Combat Patrol', exact: true }).tap()
  await expect(page.locator('.strategic-stakes--mission')).toBeVisible()
  await body.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expectOutcome(page, 'completed', {
    change: '+1 pp', projection: '50% \u2192 51%', supply: 'Enemy supply denied', stage: 'stage 0 of 2', advance: '0 m',
  })
  const launch = page.getByRole('button', { name: 'Launch', exact: true })
  await expect(launch).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeInViewport({ ratio: 1 })
  await expectStakesFitWithoutOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/09-briefing-phone-390x844.jpg` })
  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()

  await page.setViewportSize({ width: 1024, height: 768 })
  await expectStakesFitWithoutOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/10-orders-ipad-1024x768.jpg` })
  await page.getByRole('button', { name: 'Airfield Defence', exact: true }).tap()
  await expect(page.locator('.strategic-stakes--mission[data-mission="defence"]')).toBeVisible()
  await page.locator('.campaign-paper--orders > .paper-body').evaluate(element => { element.scrollTop = element.scrollHeight })
  await expectOutcome(page, 'failed', {
    change: '-15 pp', projection: '50% \u2192 35%', supply: 'Enemy supply delivered', stage: 'stage 1 of 2', advance: '75 m',
  })
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeInViewport({ ratio: 1 })
  await expectStakesFitWithoutOverflow(page)
  await page.screenshot({ path: `${SHOT_DIR}/11-briefing-ipad-1024x768.jpg` })
  await expect(await readCampaigns(page)).toEqual([seeded])
})

async function installXboxPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{
        id: 'Xbox',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
          pressed: sessionStorage.pad === String(i),
          value: Number(sessionStorage.pad === String(i)),
        })),
      }],
    })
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

test('controller browses all five orders on Xbox layout with Launch focused', async ({ page }) => {
  const seeded = makeFresh('ds23-xbox')
  await installXboxPad(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await openMissionOrders(page, seeded)
  await expectStakesFitWithoutOverflow(page)

  const patrol = page.getByRole('button', { name: 'Combat Patrol', exact: true })
  const intercept = page.getByRole('button', { name: 'Interception', exact: true })
  const defence = page.getByRole('button', { name: 'Airfield Defence', exact: true })
  await expect(patrol).toBeFocused()

  await pressPad(page, 13)
  await expect(intercept).toBeFocused()
  await pressPad(page, 13)
  await expect(defence).toBeFocused()
  await pressPad(page, 13)
  await expect(page.getByRole('button', { name: 'Reconnaissance', exact: true })).toBeFocused()
  await pressPad(page, 13)
  await expect(page.getByRole('button', { name: 'Escort', exact: true })).toBeFocused()
  await pressPad(page, 12)
  await pressPad(page, 12)
  await expect(defence).toBeFocused()
  await pressPad(page, 12)
  await expect(intercept).toBeFocused()
  await pressPad(page, 0)
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeFocused()
  await expect(page.locator('.strategic-stakes--mission[data-mission="intercept"]')).toBeVisible()
  await expect(page.locator('.briefing-map')).toHaveAttribute('data-mission', 'intercept')
  await expectStakesFitWithoutOverflow(page)

  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Mission Orders' })).toBeVisible()
  await expect(patrol).toBeFocused()
  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mission Orders', exact: true })).toBeFocused()
  await expect(page.locator('.campaign-paper time')).toHaveText('1 April 1918')
  await expect(await readCampaigns(page)).toEqual([seeded])
})
