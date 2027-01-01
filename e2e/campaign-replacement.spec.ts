import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 1280, height: 720 }, launchOptions: {
  executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'],
} })

const SHOT_DIR = 'docs/screenshots/ds30'
mkdirSync(SHOT_DIR, { recursive: true })

interface PilotRecord {
  id: string
  name: string
  role: 'player' | 'wingman'
  status: 'active' | 'killed' | 'captured'
  rank: string
  age: number
  victories: number
  sorties: number
  medals: string[]
  health?: number
  posted: string
  origin: string
  portrait: string
}

interface AircraftRecord {
  id: string
  model: 'camel'
  status: 'serviceable' | 'damaged' | 'lost'
  sorties: number
}

interface HistoryRecord {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
  health?: number
  missionId?: string
  mission?: string
  objective?: string
  replacementPilotId?: string
}

interface SectorTurnRecord {
  missionId: string
  mission: string
  objective: string
  failureReason?: string
  startControl: number
  endControl: number
  controlChangeRequested: number
  enemySupply: 'delivered' | 'denied' | 'unchanged'
  startStage: number
  endStage: number
}

interface CampaignRecord {
  version: number
  id: string
  revision: number
  parentRevision: number | null
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: PilotRecord[]
  aircraft: AircraftRecord[]
  history: HistoryRecord[]
  sectorTurns?: SectorTurnRecord[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

interface FlightApi {
  setFrozen(frozen: boolean): void
  stepTicks(ticks: number, trigger?: boolean, focus?: boolean, render?: boolean): void
  poseFlight(options: {
    position?: { x: number; y: number; z: number }
    yaw?: number
    pitch?: number
    bank?: number
    speed?: number
    throttle?: number
  }): boolean
  applyTestDamage(target: 'player' | 'enemy' | 'wingman' | 'enemyWing',
    component: 'structure' | 'engine' | 'leftWing' | 'rightWing' | 'tail' | 'fuel' | 'guns' | 'pilot',
    hits?: number): unknown
  getState(): {
    grounded: boolean
    speed: number
    surfaceY: number
    position: { x: number; y: number; z: number }
    landing: string | null
    phase: string
  }
}

async function readCampaigns(page: Page): Promise<CampaignRecord[]> {
  return page.evaluate(() => new Promise<CampaignRecord[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns', 1)
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => { db.close(); resolve(request.result as CampaignRecord[]) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

async function step(page: Page, ticks: number) {
  await page.evaluate(count => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(count, false, false, false)
  }, ticks)
}

async function startCampaign(page: Page, name: string) {
  await page.route('**/airfield-scene-*.js', route => route.abort())
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await page.goto('/')
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('New Campaign').tap()
  await page.getByLabel('Full name').fill(name)
  await button('Accept posting').tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.locator('.paper-body strong')).toContainText(name)
}

async function launchPatrol(page: Page) {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await button('Mission Orders').tap()
  await button('Combat Patrol').tap()
  await button('Launch').tap()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
  })
  await page.keyboard.press('Enter')
  await step(page, 1)
}

async function landAtBase(page: Page) {
  await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: -63, y: 2.65, z: 136 }, yaw: 0, pitch: -0.08, speed: 25, throttle: 0 })
  })
  await page.keyboard.down('Shift')
  await step(page, 95)
  await step(page, 160)
  await page.keyboard.up('Shift')
  const landed = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
  expect(landed).toMatchObject({ grounded: true, speed: 0 })
}

async function landOffFieldNorth(page: Page) {
  const surfaceY = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y: 200, z: -1300 }, yaw: 0, speed: 25, throttle: 0 })
    return api.getState().surfaceY
  })
  await page.evaluate(y => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.poseFlight({ position: { x: 0, y, z: -1300 }, yaw: 0, pitch: -0.08, speed: 25, throttle: 0 })
  }, surfaceY + 3)
  await page.keyboard.down('Shift')
  await step(page, 95)
  await step(page, 160)
  await page.keyboard.up('Shift')
  const landed = await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__.getState())
  expect(landed).toMatchObject({ grounded: true, speed: 0 })
  expect(landed.phase).toBe('Parked')
}

async function reopenCampaign(page: Page) {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
}

async function openNextBriefing(page: Page) {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await button('Mission Orders').tap()
  await button('Combat Patrol').tap()
  await expect(button('Launch')).toBeFocused()
}

async function launchNextAndReadSerial(page: Page, expectedRevision: number) {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await button('Launch').tap()
  await page.waitForFunction(() => '__FLIGHT__' in window)
  const url = new URL(page.url())
  expect(url.searchParams.get('mode')).toBe('campaign')
  expect(url.searchParams.get('revision')).toBe(String(expectedRevision))
  expect(url.searchParams.get('mission')).toBe('patrol')
  const serial = await page.evaluate(() => {
    const api = (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    api.setFrozen(true)
    api.stepTicks(0)
    return document.getElementById('toolsSerial')?.textContent ?? ''
  })
  expect(serial).toBe('B7218')
}

function expectReplacementRecord(record: CampaignRecord, oldName: string, fate: 'killed' | 'captured') {
  expect(record.version).toBe(3)
  expect(record.revision).toBe(2)
  expect(record.date).toBe('1918-04-02')
  expect(record.pilots).toHaveLength(5)
  expect(record.pilots.map(p => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5'])
  const old = record.pilots.find(p => p.id === 'P1')!
  const successor = record.pilots.find(p => p.id === record.squadron.playerId)!
  expect(old).toMatchObject({
    name: oldName, role: 'player', status: fate, sorties: 1, victories: 0, medals: [],
  })
  expect(successor).toMatchObject({
    id: 'P5', role: 'player', status: 'active', rank: 'Second Lieutenant',
    sorties: 0, victories: 0, medals: [], posted: '1918-04-02',
  })
  expect(successor.name).not.toBe('')
  expect(successor.id).not.toBe(old.id)
  expect(record.pilots.find(p => p.id === 'P2')).toMatchObject({ role: 'wingman', status: 'active' })
  expect(record.history).toHaveLength(2)
  expect(record.history.find(h => h.pilotId === 'P1')).toMatchObject({
    fate, condition: 'lost', replacementPilotId: 'P5', missionId: 'mission-1-patrol',
  })
  expect(record.history.find(h => h.pilotId === 'P2')?.replacementPilotId).toBeUndefined()
  expect(record.aircraft.find(a => a.id === 'B7214')).toMatchObject({ status: 'lost', sorties: 1 })
  expect(record.aircraft.find(a => a.id === 'B7218')).toMatchObject({ status: 'serviceable', sorties: 1 })
  expect(record.sectorTurns).toHaveLength(1)
  const turn = record.sectorTurns![0]!
  expect(turn).toMatchObject({
    missionId: 'mission-1-patrol', mission: 'patrol',
    startControl: 50, endControl: 49, controlChangeRequested: -1, startStage: 0,
  })
  expect(record.battlefield).toMatchObject({ sector: 'Picardy', control: 49, home: 'Vert Galant' })
  return { old, successor, wingman: record.pilots.find(p => p.id === 'P2')! }
}

async function expectReplacementFlow(
  page: Page,
  options: {
    name: string
    fate: 'killed' | 'captured'
    expectedTurn: Partial<SectorTurnRecord>
    shots: { report: string; posting: string; crew: string; roll: string; briefing: string }
  },
) {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await expect(button('Headquarters')).toBeVisible({ timeout: 30000 })
  const reports = page.locator('.sortie-report')
  await expect(reports).toHaveCount(2)
  const playerReport = reports.nth(0)
  const wingReport = reports.nth(1)
  await expect(playerReport.locator('[data-field="pilot-id"]')).toHaveText('P1')
  await expect(playerReport.locator('[data-field="pilot-name"]')).toHaveText(options.name)
  await expect(playerReport.locator('[data-field="fate"]')).toHaveAttribute('data-fate', options.fate)
  await expect(playerReport.locator('[data-field="aircraft-serial"]')).toHaveText('B7214')
  await expect(playerReport.locator('[data-field="aircraft-condition"]')).toHaveText('Lost')
  await expect(wingReport.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(wingReport.locator('[data-field="fate"]')).toHaveAttribute('data-fate', 'returned')
  await expect(wingReport.locator('[data-field="aircraft-serial"]')).toHaveText('B7218')
  await expect(wingReport.locator('.assignment-notice')).toHaveCount(0)
  const summary = page.locator('.sector-report')
  await expect(summary).toHaveCount(1)
  await expect(summary.locator('[data-field="objective"]')).toHaveText(
    options.fate === 'killed' ? 'Failed' : 'Withdrawn',
  )
  await expect(summary.locator('[data-field="end-control"]')).toHaveText('49%')
  const notice = playerReport.locator('.assignment-notice')
  await expect(notice).toHaveCount(1)
  await expect(notice).toHaveAttribute('data-role', 'player')
  await expect(notice.getByRole('heading', { level: 2, name: 'Report for duty' })).toBeVisible()
  await page.screenshot({ path: `${SHOT_DIR}/${options.shots.report}` })

  const [record] = await readCampaigns(page)
  if (!record) throw new Error('Campaign was not saved')
  const { successor, old, wingman } = expectReplacementRecord(record, options.name, options.fate)
  expect(record.sectorTurns![0]).toMatchObject(options.expectedTurn)
  if (options.fate === 'captured') expect(old.health).toBeGreaterThan(0)
  else expect(old.health).toBe(0)
  await expect(notice.locator('.assignment-notice__row[data-field="name"] dd')).toHaveText(successor.name)
  await expect(notice.locator('.assignment-notice__row[data-field="rank"] dd')).toHaveText('Second Lieutenant')
  await expect(notice.locator('.assignment-notice__row[data-field="date"] dd')).toHaveText('2 April 1918')
  await notice.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${SHOT_DIR}/${options.shots.posting}` })

  await button('Headquarters').tap()
  await expect(page.locator('.campaign-paper > header time')).toHaveText('2 April 1918')
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant ' + successor.name)
  await expect(page.getByText(/Allied control 49%/)).toBeVisible()
  await page.screenshot({ path: `${SHOT_DIR}/${options.shots.crew}` })

  await button('Squadron roll').tap()
  const roll = page.locator('.squadron-roll')
  await expect(roll).toBeVisible()
  const archived = roll.locator('.squadron-roll__record[data-pilot-id="P1"]')
  await expect(archived).toHaveAttribute('data-status', options.fate)
  await expect(archived.locator('.squadron-roll__name')).toHaveText(options.name)
  await expect(archived.locator('[data-field="final-recorded"]')).toHaveText('1 April 1918')
  await expect(archived.locator('[data-field="replaced-by-id"]')).toHaveText('P5')
  await expect(archived.locator('[data-field="replaced-by-name"]')).toHaveText(successor.name)
  const current = roll.locator('.squadron-roll__record[data-current="true"]')
  await expect(current).toHaveAttribute('data-pilot-id', 'P5')
  await expect(current.locator('.squadron-roll__name')).toHaveText(successor.name)
  await expect(current.locator('[data-field="replaced-id"]')).toHaveText('P1')
  await expect(current.locator('[data-field="replaced-name"]')).toHaveText(options.name)
  await expect(current.locator('[data-field="posted"]')).toHaveText('2 April 1918')
  await expect(current.locator('[data-field="sorties"]')).toHaveText('0')
  await expect(current.locator('[data-field="victories"]')).toHaveText('0')
  await expect(current.locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expect(roll.locator('[data-field="serving-count"]')).toHaveText('4 pilots')
  await expect(roll.locator(`[data-group="${options.fate}"] [data-field="${options.fate}-count"]`))
    .toHaveText('1 pilot')
  await page.screenshot({ path: `${SHOT_DIR}/${options.shots.roll}` })

  await reopenCampaign(page)
  const [reloaded] = await readCampaigns(page)
  expect(reloaded).toEqual(record)
  await openNextBriefing(page)
  await expect(page.locator('.patrol-briefing__value[data-field="pilot"]')).toHaveText(successor.name)
  await expect(page.locator('.patrol-briefing__value[data-field="aircraft-serial"]')).toHaveText('B7218')
  await expect(page.locator('.patrol-briefing__value[data-field="wingman"]'))
    .toHaveText(`${wingman.name} · B7225`)
  await page.screenshot({ path: `${SHOT_DIR}/${options.shots.briefing}` })
  await launchNextAndReadSerial(page, 2)
  const [afterLaunch] = await readCampaigns(page)
  if (!afterLaunch) throw new Error('Campaign disappeared after the next launch')
  expect(afterLaunch).toEqual(record)
  expect(afterLaunch.pilots).toHaveLength(5)
}

test('killed player files once, archives the record and next launch uses the replacement crew', async ({ page }) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await startCampaign(page, 'Malcolm Marsh')
  await launchPatrol(page)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    .applyTestDamage('player', 'pilot', 6))
  await step(page, 2)
  await expectReplacementFlow(page, {
    name: 'Malcolm Marsh',
    fate: 'killed',
    expectedTurn: {
      objective: 'failed', failureReason: 'Aircraft lost',
      enemySupply: 'delivered', endStage: 1,
    },
    shots: {
      report: '01-killed-report.png',
      posting: '02-killed-posting.png',
      crew: '03-killed-next-crew.png',
      roll: '04-killed-roll.png',
      briefing: '05-killed-next-briefing.png',
    },
  })
  // Confirm the next launch assignment, then reload once more without adding a recruit.
  await page.goto('/')
  await page.getByRole('button', { name: /Campaign/ }).first().tap()
  await button('Continue Campaign').tap()
  await expect(page.locator('.paper-body strong')).toContainText('Second Lieutenant')
  await expect(page.locator('.campaign-paper > header time')).toHaveText('2 April 1918')
  const [reloaded] = await readCampaigns(page)
  expect(reloaded!.pilots).toHaveLength(5)
  expect(reloaded!.revision).toBe(2)
  expect(errors).toEqual([])
})

test('captured player follows the same replacement route with captured archive and intact sector stage', async ({ page }) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await startCampaign(page, 'Edith Price')
  await launchPatrol(page)
  await landOffFieldNorth(page)
  await page.keyboard.press('p')
  await expect(page.getByRole('button', { name: 'Abandon aircraft', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Abandon aircraft', exact: true }).tap()
  await expectReplacementFlow(page, {
    name: 'Edith Price',
    fate: 'captured',
    expectedTurn: {
      objective: 'withdrawn', enemySupply: 'unchanged', endStage: 0,
    },
    shots: {
      report: '06-captured-report.png',
      posting: '07-captured-posting.png',
      crew: '08-captured-next-crew.png',
      roll: '09-captured-roll.png',
      briefing: '10-captured-next-briefing.png',
    },
  })
  expect(errors).toEqual([])
})

test('injured survivor continues with the same identity, injury and no replacement recruit', async ({ page }) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await startCampaign(page, 'Margaret Grey')
  await launchPatrol(page)
  await page.evaluate(() => (window as unknown as { __FLIGHT__: FlightApi }).__FLIGHT__
    .applyTestDamage('player', 'pilot', 1))
  await step(page, 1)
  await landAtBase(page)
  await page.keyboard.press('p')
  await button('Withdraw and file report').tap()
  await expect(button('Headquarters')).toBeVisible({ timeout: 30000 })
  const reports = page.locator('.sortie-report')
  await expect(reports).toHaveCount(2)
  await expect(reports.nth(0).locator('[data-field="pilot-id"]')).toHaveText('P1')
  await expect(reports.nth(0).locator('[data-field="fate"]')).toHaveAttribute('data-fate', 'returned')
  await expect(reports.nth(0).locator('[data-field="aircraft-condition"]')).toHaveText('Damaged')
  await expect(page.locator('.assignment-notice')).toHaveCount(0)
  await page.screenshot({ path: `${SHOT_DIR}/11-injured-report.png` })

  const [record] = await readCampaigns(page)
  expect(record!.revision).toBe(2)
  expect(record!.pilots).toHaveLength(4)
  expect(record!.squadron.playerId).toBe('P1')
  expect(record!.pilots[0]).toMatchObject({
    id: 'P1', name: 'Margaret Grey', role: 'player', status: 'active', sorties: 1,
  })
  expect(record!.pilots[0]!.health).toBeCloseTo(0.76)
  expect(record!.history.every(row => row.fate === 'returned')).toBe(true)
  expect(record!.history.every(row => row.replacementPilotId === undefined)).toBe(true)
  expect(record!.history.find(row => row.pilotId === 'P1')?.health).toBeCloseTo(0.76)
  expect(record!.aircraft.find(a => a.id === 'B7214')).toMatchObject({ status: 'damaged', sorties: 1 })

  await button('Headquarters').tap()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Margaret Grey')
  await button('Squadron roll').tap()
  const roll = page.locator('.squadron-roll')
  await expect(roll.locator('.squadron-roll__record')).toHaveCount(4)
  const current = roll.locator('.squadron-roll__record[data-current="true"]')
  await expect(current).toHaveAttribute('data-pilot-id', 'P1')
  await expect(current.locator('.squadron-roll__name')).toHaveText('Margaret Grey')
  await expect(current.locator('[data-field="health"]')).toHaveText('Injured (76%)')
  await expect(roll.locator('[data-group="killed"]')).toHaveCount(0)
  await expect(roll.locator('[data-group="captured"]')).toHaveCount(0)
  await page.screenshot({ path: `${SHOT_DIR}/12-injured-roll.png` })

  await reopenCampaign(page)
  const [reloaded] = await readCampaigns(page)
  expect(reloaded).toEqual(record)
  await openNextBriefing(page)
  await expect(page.locator('.patrol-briefing__value[data-field="pilot"]')).toHaveText('Margaret Grey')
  await expect(page.locator('.patrol-briefing__value[data-field="aircraft-serial"]')).toHaveText('B7218')
  await expect(page.locator('.patrol-briefing__value[data-field="wingman"]'))
    .toContainText(' · B7225')
  await page.screenshot({ path: `${SHOT_DIR}/13-injured-next-briefing.png` })
  await launchNextAndReadSerial(page, 2)
  expect((await readCampaigns(page))[0]).toEqual(record)
  expect(errors).toEqual([])
})
