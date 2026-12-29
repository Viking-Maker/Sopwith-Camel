import { expect, test, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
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

interface SeedHistory {
  id: string
  date: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: 'serviceable' | 'damaged' | 'lost'
  victories: number
}

interface SeedCampaign {
  version: 1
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

const ORIGINS = [
  'England', 'Scotland', 'Wales', 'Ireland', 'Canada', 'Australia',
  'New Zealand', 'South Africa', 'India', 'Jamaica', 'United States', 'Argentina',
]
const PORTRAITS = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew']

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

function makeCampaign(
  id: string,
  pilots: SeedPilot[],
  history: SeedHistory[] = [],
  date = '1918-04-01',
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
    aircraft: ['B7214', 'B7218', 'B7225', 'B7231'].map(aircraftId => ({
      id: aircraftId,
      model: 'camel' as const,
      status: 'serviceable' as const,
      sorties: 0,
    })),
    history,
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
  }
}

function sameNameCampaign(): SeedCampaign {
  return makeCampaign(
    'same-name-slot',
    [
      makePilot(1, {
        name: 'Arthur William Bigglesworth', role: 'player', rank: 'Second Lieutenant',
        origin: 'England', portrait: 'alder', age: 21, sorties: 9, victories: 4,
        medals: ['Military Cross'],
      }),
      makePilot(2, {
        name: 'Arthur William Bigglesworth', status: 'killed', rank: 'Lieutenant',
        origin: 'Scotland', portrait: 'birch', age: 24, sorties: 12, victories: 7,
        medals: ['Distinguished Flying Cross'],
      }),
      makePilot(3, {
        name: 'Hugh Fraser Campbell', rank: 'Captain', origin: 'Canada', portrait: 'cedar',
        age: 26, sorties: 6, victories: 2,
      }),
      makePilot(4, {
        name: 'Arthur William Bigglesworth', origin: 'Australia', portrait: 'elm',
        age: 19, posted: '1918-04-03',
      }),
      makePilot(5, {
        name: 'Arjan Singh Chand', status: 'captured', rank: 'Lieutenant',
        origin: 'India', portrait: 'oak', age: 23, sorties: 5, victories: 1,
        medals: ['Military Cross'],
      }),
    ],
    [{
      id: 'outcome-1', date: '1918-04-03', pilotId: 'P2', aircraftId: 'B7214',
      fate: 'killed', condition: 'lost', victories: 2,
    }],
    '1918-04-04',
  )
}

function longRollCampaign(): SeedCampaign {
  const pilots: SeedPilot[] = [
    makePilot(1, {
      name: 'Arthur William Bigglesworth', role: 'player', rank: 'Captain',
      victories: 9, sorties: 30, medals: ['Military Cross', 'Distinguished Flying Cross'],
    }),
  ]
  for (let n = 2; n <= 18; n++) {
    pilots.push(makePilot(n, {
      name: n === 8 ? 'Arthur William Bigglesworth' : `Serving Aviator ${n}`,
      victories: n % 5,
      sorties: n + 2,
      medals: n % 4 === 0 ? ['Military Cross'] : [],
    }))
  }
  for (let n = 19; n <= 23; n++) {
    pilots.push(makePilot(n, {
      name: `Fallen Aviator ${n}`,
      status: 'killed',
      victories: n % 4,
      sorties: n,
      medals: n % 3 === 0 ? ['Distinguished Flying Cross'] : [],
    }))
  }
  for (let n = 24; n <= 27; n++) {
    pilots.push(makePilot(n, {
      name: `Captured Aviator ${n}`,
      status: 'captured',
      victories: 1,
      sorties: 4,
    }))
  }
  return makeCampaign('long-roll-slot', pilots)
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

test('touch, keyboard names, separate slots and reload', async ({ page }) => {
  await page.goto('/')
  const campaign = page.getByRole('button', { name: /Campaign/ }).first()
  const start = page.getByRole('button', { name: 'New Campaign', exact: true })
  const resume = page.getByRole('button', { name: 'Continue Campaign', exact: true })
  await campaign.tap()
  await start.tap()
  const name = page.getByLabel('Full name')
  const original = await name.inputValue()
  await page.getByLabel('Randomize name').tap()
  await expect(name).not.toHaveValue(original)
  await name.fill('')
  await page.getByRole('button', { name: 'Accept posting', exact: true }).tap()
  await expect(page.getByRole('alert')).toContainText('Enter a name')
  await name.pressSequentially('Malcolm Marsh')
  const image = page.getByRole('img', { name: /Sepia/ })
  const before = await image.getAttribute('aria-label')
  await page.getByLabel('Randomize portrait').tap()
  await expect(image).not.toHaveAttribute('aria-label', before!)
  const after = await image.getAttribute('aria-label')
  const origin = page.locator('.entry strong')
  const place = await origin.innerText()
  await page.getByLabel('Randomize origin').tap()
  await expect(origin).not.toHaveText(place)
  await expect(name).toHaveValue('Malcolm Marsh')
  await name.press('Enter')
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('sopwith-camel.preferences.v1'))).toBeNull()
  await page.reload()
  await campaign.tap()
  await resume.tap()
  await expect(page.getByText(/Second Lieutenant Malcolm Marsh/)).toBeVisible()
  await expect(image).toHaveAttribute('aria-label', after!)

  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await rollButton.tap()
  await expect(page.locator('.squadron-roll')).toBeVisible()
  await expect(page.locator('.campaign-paper h2')).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 2, name: 'Squadron roll' })).toBeVisible()
  await expect(page.locator('.squadron-roll__record')).toHaveCount(4)
  await expect(page.locator('.squadron-roll__record[data-current="true"]')).toHaveCount(1)
  await expect(page.locator('.squadron-roll__record[data-current="true"] .squadron-roll__name')).toHaveText('Malcolm Marsh')
  await expect(page.locator('.squadron-roll__group[data-group="serving"]')).toContainText('4 pilots')
  await expect(page.locator('.squadron-roll__group[data-group="killed"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(rollButton).toBeFocused()

  await rollButton.tap()
  await expect(page.locator('.squadron-roll')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(rollButton).toBeFocused()
  await expect(page.locator('.squadron-roll')).toHaveCount(0)

  const aircraftButton = page.getByRole('button', { name: 'Aircraft', exact: true })
  await aircraftButton.tap()
  await expect(page.locator('.aircraft-board__record')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(aircraftButton).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Squadron Campaign' })).toBeVisible()

  await start.tap()
  await name.fill('Harry Wood')
  await page.getByRole('button', { name: 'Accept posting', exact: true }).tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await page.keyboard.press('Escape')
  await resume.tap()
  await expect(page.locator('.paper-body button')).toHaveCount(2)
  await page.getByRole('button', { name: /Malcolm Marsh/ }).tap()
  await expect(page.getByText(/Second Lieutenant Malcolm Marsh/)).toBeVisible()
})

test('Xbox D-pad, A and B create, open the roll and revisit a posting', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  await page.goto('/')
  await expect(page.locator('[data-menu-id=quick-dogfight]')).toBeFocused()
  for (let i = 0; i < 5; i++) await pressPad(page, 13)
  await expect(page.locator('[data-menu-id=campaign]')).toBeFocused()
  await pressPad(page, 0)
  await pressPad(page, 0)
  await expect(page.getByLabel('Randomize portrait')).toBeFocused()
  await pressPad(page, 12)
  await pressPad(page, 12)
  await expect(page.getByRole('button', { name: 'Accept posting', exact: true })).toBeFocused()
  await pressPad(page, 0)
  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await expect(rollButton).toBeFocused()
  const orders = page.getByRole('button', { name: 'Mission Orders', exact: true })
  await pressPad(page, 12)
  await pressPad(page, 12)
  await expect(orders).toBeFocused()
  await pressPad(page, 0)
  await expect(page.getByRole('button', { name: 'Combat Patrol' })).toBeFocused()
  await pressPad(page, 13)
  await pressPad(page, 0)
  await expect(page.getByRole('button', { name: 'Launch' })).toBeFocused()
  await expect(page.locator('.patrol-briefing')).toContainText('three minutes')
  await pressPad(page, 1)
  await pressPad(page, 1)
  await expect(orders).toBeFocused()
  await pressPad(page, 13)
  await pressPad(page, 13)
  await expect(rollButton).toBeFocused()
  await pressPad(page, 0)
  await expect(page.locator('.squadron-roll')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Squadron roll' })).toBeVisible()
  await pressPad(page, 1)
  await expect(rollButton).toBeFocused()
  await pressPad(page, 1)
  await pressPad(page, 13)
  await pressPad(page, 0)
  await expect(rollButton).toBeFocused()
  await pressPad(page, 1)
  await pressPad(page, 1)
  await expect(page.locator('[data-menu-id=campaign]')).toBeFocused()
})

test('blocked storage keeps the draft and reports save and load failures', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }))
  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'New Campaign', exact: true }).click()
  await page.getByLabel('Full name').fill('Albert Bell')
  await page.getByRole('button', { name: 'Accept posting', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unsaved')
  await expect(page.getByLabel('Full name')).toHaveValue('Albert Bell')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByText(/Cannot open local records/)).toBeVisible()
})

test('a future slot is preserved alongside a new posting', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'New Campaign', exact: true }).click()
  await page.getByLabel('Full name').fill('John Ward')
  await page.getByRole('button', { name: 'Accept posting', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mission log', exact: true })).toBeVisible()
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('slots', 'readwrite')
      tx.objectStore('slots').add({ id: 'future', version: 99 })
      tx.oncomplete = () => { open.result.close(); resolve() }
      tx.onabort = () => { open.result.close(); reject(tx.error) }
    }
  }))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByText(/another version/)).toBeVisible()
  await page.getByRole('button', { name: /John Ward/ }).click()
  await expect(page.getByRole('button', { name: 'Mission log', exact: true })).toBeVisible()
  const future = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const read = open.result.transaction('slots', 'readonly').objectStore('slots').get('future')
      read.onsuccess = () => { open.result.close(); resolve(read.result) }
      read.onerror = () => { open.result.close(); reject(read.error) }
    }
  }))
  expect(future).toEqual({ id: 'future', version: 99 })
})

test('manual names are normalized on acceptance, preserve accents and scripts, and survive reload', async ({ page }) => {
  await page.goto('/')
  const campaign = page.getByRole('button', { name: /Campaign/ }).first()
  const newCampaign = page.getByRole('button', { name: 'New Campaign', exact: true })
  const accept = page.getByRole('button', { name: 'Accept posting', exact: true })
  await campaign.click()
  await newCampaign.click()
  const name = page.getByLabel('Full name')
  await name.fill('    ')
  await accept.click()
  await expect(page.getByRole('alert')).toContainText('Enter a name')
  await expect(name).toBeFocused()
  await name.fill('  Renée   A.   Fonck  ')
  await expect(name).toHaveValue('  Renée   A.   Fonck  ')
  await accept.click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Renée A. Fonck')
  const firstSaves = await readCampaigns(page)
  expect(firstSaves).toHaveLength(1)
  expect(firstSaves[0]!.pilots[0]!.name).toBe('Renée A. Fonck')

  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Renée A. Fonck')

  await page.keyboard.press('Escape')
  await newCampaign.click()
  await name.fill('  山本   五十六  ')
  await accept.click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  const saves = await readCampaigns(page)
  expect(saves.map(c => c.pilots[0]!.name).sort()).toEqual(['Renée A. Fonck', '山本 五十六'].sort())

  await page.reload()
  await page.getByRole('button', { name: /Campaign/ }).first().click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('button', { name: /Renée A\. Fonck · 1 April 1918/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /山本 五十六/ })).toBeVisible()
  await page.getByRole('button', { name: /Renée A\. Fonck/ }).click()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Renée A. Fonck')
  await page.getByRole('button', { name: 'Squadron roll', exact: true }).click()
  await expect(page.locator('.squadron-roll__record[data-current="true"] .squadron-roll__name')).toHaveText('Renée A. Fonck')
})

test('same-name pilots and replacement beside archived crew keep IDs, groups, medals and saves', async ({ page }) => {
  const seeded = sameNameCampaign()
  await openSeededCampaign(page, seeded)
  await expect(page.locator('.campaign-paper > header time')).toHaveText('4 April 1918')
  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await rollButton.click()
  const roll = page.locator('.squadron-roll')
  await expect(roll).toBeVisible()
  await expect(page.locator('.campaign-paper > h2')).toHaveCount(0)
  await expect(page.locator('.campaign-paper h2')).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 2, name: 'Squadron roll' })).toBeVisible()

  const groups = await roll.locator('[data-group]').evaluateAll(elements => elements.map(group => ({
    group: group.getAttribute('data-group'),
    ids: Array.from(group.querySelectorAll<HTMLElement>('.squadron-roll__record')).map(record => record.dataset.pilotId),
  })))
  expect(groups).toEqual([
    { group: 'serving', ids: ['P1', 'P3', 'P4'] },
    { group: 'killed', ids: ['P2'] },
    { group: 'captured', ids: ['P5'] },
  ])
  await expect(roll.locator('.squadron-roll__group-title')).toHaveText(['Serving pilots', 'Killed in action', 'Captured'])
  await expect(roll.locator('[data-field="serving-count"]')).toHaveText('3 pilots')
  await expect(roll.locator('[data-field="killed-count"]')).toHaveText('1 pilot')
  await expect(roll.locator('[data-field="captured-count"]')).toHaveText('1 pilot')

  const record = (id: string) => roll.locator(`.squadron-roll__record[data-pilot-id="${id}"]`)
  await expect(record('P1').locator('[data-field="current"]')).toHaveText('Current pilot')
  await expect(record('P2').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record('P4').locator('[data-field="current"]')).toHaveCount(0)
  await expect(record('P1').locator('.squadron-roll__name')).toHaveText('Arthur William Bigglesworth')
  await expect(record('P2').locator('.squadron-roll__name')).toHaveText('Arthur William Bigglesworth')
  await expect(record('P4').locator('.squadron-roll__name')).toHaveText('Arthur William Bigglesworth')
  await expect(record('P2').locator('[data-field="status"]')).toHaveText('Killed in action')
  await expect(record('P5').locator('[data-field="status"]')).toHaveText('Captured')
  await expect(record('P4').locator('[data-field="status"]')).toHaveText('Active')
  await expect(record('P1').locator('[data-field="medals"] li')).toHaveText(['Military Cross'])
  await expect(record('P2').locator('[data-field="medals"] li')).toHaveText(['Distinguished Flying Cross'])
  await expect(record('P4').locator('[data-field="medals"]')).toHaveText('No medals recorded')
  await expect(record('P4').locator('[data-field="victories"]')).toHaveText('0')
  await expect(record('P4').locator('[data-field="sorties"]')).toHaveText('0')
  await expect(record('P3').locator('[data-field="medals"]')).toHaveText('No medals recorded')

  const colors = await page.evaluate(() => {
    const read = (id: string) => getComputedStyle(
      document.querySelector(`.squadron-roll__record[data-pilot-id="${id}"]`)!,
    ).borderLeftColor
    return { active: read('P3'), killed: read('P2'), captured: read('P5') }
  })
  expect(new Set([colors.active, colors.killed, colors.captured]).size).toBe(3)

  const nestedStyles = await page.evaluate(() => {
    const masthead = getComputedStyle(document.querySelector('.squadron-roll__masthead')!)
    const title = getComputedStyle(document.querySelector('.squadron-roll__title')!)
    const paperHeader = getComputedStyle(document.querySelector('.campaign-paper > header')!)
    return {
      mastheadTransform: masthead.textTransform,
      mastheadFontSize: parseFloat(masthead.fontSize),
      paperTransform: paperHeader.textTransform,
      titleWeight: title.fontWeight,
      titleMarginTop: title.marginTop,
    }
  })
  expect(nestedStyles.mastheadTransform).toBe('none')
  expect(nestedStyles.mastheadFontSize).toBeGreaterThanOrEqual(15)
  expect(nestedStyles.paperTransform).toBe('uppercase')
  expect(nestedStyles.titleWeight).toBe('700')
  expect(nestedStyles.titleMarginTop).toBe('0px')

  expect(await readCampaigns(page)).toEqual([seeded])
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(rollButton).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  const missionLogButton = page.getByRole('button', { name: 'Mission log', exact: true })
  await missionLogButton.click()
  await expect(page.getByRole('heading', { name: 'Mission log' })).toBeVisible()
  const missionLog = page.locator('.mission-log')
  await expect(missionLog).toBeVisible()
  await expect(missionLog.locator('.mission-log__entry')).toHaveCount(1)
  await expect(missionLog.locator('[data-field="date"]')).toHaveText('3 April 1918')
  await expect(missionLog.locator('[data-field="pilot-name"]')).toHaveText('Arthur William Bigglesworth')
  await expect(missionLog.locator('[data-field="pilot-id"]')).toHaveText('P2')
  await expect(missionLog.locator('[data-field="aircraft-serial"]')).toHaveText('B7214')
  await expect(missionLog.locator('[data-field="fate"]')).toHaveText('Killed in action')
  await expect(missionLog.locator('[data-field="condition"]')).toHaveText('Lost')
  await expect(missionLog.locator('[data-field="victories"]')).toHaveText('2')
  await page.keyboard.press('Escape')
  await expect(missionLogButton).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('an existing save keeps untrimmed recorded text and is never rewritten', async ({ page }) => {
  const legacy = makeCampaign('legacy-slot', [
    makePilot(1, { name: '  Existing   Save  ', role: 'player', origin: 'Wales', portrait: 'yew' }),
  ])
  await openSeededCampaign(page, legacy)
  expect(await page.locator('.paper-body strong').evaluate(element => element.textContent))
    .toBe('Second Lieutenant   Existing   Save  ')
  await page.getByRole('button', { name: 'Squadron roll', exact: true }).click()
  expect(await page.locator('.squadron-roll__name').evaluate(element => element.textContent))
    .toBe('  Existing   Save  ')
  expect(await readCampaigns(page)).toEqual([legacy])
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  expect(await readCampaigns(page)).toEqual([legacy])
})

test('a long roll exposes every pilot through paged scrolling and readable controls', async ({ page }) => {
  const seeded = longRollCampaign()
  await openSeededCampaign(page, seeded)
  await page.getByRole('button', { name: 'Squadron roll', exact: true }).click()
  const roll = page.locator('.squadron-roll')
  await expect(roll.locator('.squadron-roll__record')).toHaveCount(27)
  await expect(roll.locator('[data-field="serving-count"]')).toHaveText('18 pilots')
  await expect(roll.locator('[data-field="killed-count"]')).toHaveText('5 pilots')
  await expect(roll.locator('[data-field="captured-count"]')).toHaveText('4 pilots')
  await expect(roll.locator('[data-field="current"]')).toHaveCount(1)
  await expect(roll.locator('.squadron-roll__record[data-pilot-id="P1"] [data-field="current"]')).toHaveText('Current pilot')

  const scroller = page.locator('.campaign-paper--roll > .paper-body')
  const metrics = await scroller.evaluate(element => ({
    scrollTop: element.scrollTop,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }))
  expect(metrics.scrollTop).toBe(0)
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  const next = page.getByRole('button', { name: 'Next', exact: true })
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()
  await expect(next).toBeFocused()

  const recordVisible = (id: string) => page.locator(`.squadron-roll__record[data-pilot-id="${id}"]`).evaluate(element => {
    const container = element.closest('.paper-body')!
    const recordRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return recordRect.bottom > containerRect.top + 1 &&
      recordRect.top < containerRect.bottom - 1 &&
      recordRect.bottom > 0 && recordRect.top < innerHeight
  })
  expect(await recordVisible('P1')).toBe(true)
  expect(await recordVisible('P27')).toBe(false)

  for (let step = 0; step < 40; step++) {
    const atBottom = await scroller.evaluate(element =>
      element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
    if (atBottom) break
    await next.click()
  }
  await expect(previous).toBeEnabled()
  await expect(next).toBeDisabled()
  await expect(previous).toBeFocused()
  expect(await scroller.evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 2)).toBe(true)
  expect(await recordVisible('P27')).toBe(true)

  const overflows = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    paper: (() => {
      const paper = document.querySelector<HTMLElement>('.campaign-paper')!
      return { scrollWidth: paper.scrollWidth, clientWidth: paper.clientWidth }
    })(),
    roll: (() => {
      const element = document.querySelector<HTMLElement>('.squadron-roll')!
      return { scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }
    })(),
  }))
  expect(overflows.document).toBeLessThanOrEqual(overflows.viewport)
  expect(overflows.paper.scrollWidth).toBeLessThanOrEqual(overflows.paper.clientWidth)
  expect(overflows.roll.scrollWidth).toBeLessThanOrEqual(overflows.roll.clientWidth)

  await previous.click()
  await expect(previous).toBeEnabled()
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeLessThan(
    metrics.scrollHeight - metrics.clientHeight,
  )
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Squadron roll', exact: true })).toBeFocused()
  expect(await readCampaigns(page)).toEqual([seeded])
})

test('Xbox D-pad pages through a long roll and B returns with the roll button focused', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  await page.goto('/')
  await seedCampaigns(page, [longRollCampaign()])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  const rollButton = page.getByRole('button', { name: 'Squadron roll', exact: true })
  await expect(rollButton).toBeFocused()
  await pressPad(page, 0)
  await expect(page.locator('.squadron-roll')).toBeVisible()
  const scroller = page.locator('.campaign-paper--roll > .paper-body')
  const next = page.getByRole('button', { name: 'Next', exact: true })
  const previous = page.getByRole('button', { name: 'Previous', exact: true })
  await expect(next).toBeFocused()
  expect(await scroller.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)

  for (let step = 0; step < 40; step++) {
    const atBottom = await scroller.evaluate(element =>
      element.scrollTop + element.clientHeight >= element.scrollHeight - 2)
    if (atBottom) break
    await pressPad(page, 0)
  }
  await expect(previous).toBeFocused()
  await expect(next).toBeDisabled()
  await expect(previous).toBeEnabled()
  expect(await scroller.evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 2)).toBe(true)
  const lastVisible = await page.locator('.squadron-roll__record[data-pilot-id="P27"]').evaluate(element => {
    const container = element.closest('.paper-body')!
    const recordRect = element.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return recordRect.bottom > containerRect.top + 1 && recordRect.top < containerRect.bottom - 1 &&
      recordRect.bottom <= innerHeight + 1 && recordRect.top >= -1
  })
  expect(lastVisible).toBe(true)

  const beforeUp = await scroller.evaluate(element => element.scrollTop)
  await pressPad(page, 0)
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeLessThan(beforeUp)
  await pressPad(page, 1)
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(rollButton).toBeFocused()
})
