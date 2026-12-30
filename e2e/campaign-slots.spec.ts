import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

const SHOT_DIR = 'docs/screenshots/ds16'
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
  missionId?: string
  mission?: 'patrol' | 'intercept' | 'defence'
  objective?: 'completed' | 'failed' | 'withdrawn'
  health?: number
  replacementPilotId?: string
}

interface SeedCampaign {
  version: 1 | 2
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
  options: {
    name?: string
    date?: string
    home?: string
    squadron?: string
    history?: SeedHistory[]
    version?: 1 | 2
  } = {},
): SeedCampaign {
  const history = options.history ?? []
  const version = options.version ?? 1
  const missions = history.filter(entry => entry.missionId !== undefined)
  const turns = history.length - missions.length + new Set(missions.map(entry => entry.missionId)).size
  const revision = turns + 1
  return {
    version,
    chapter: 1918,
    id,
    revision,
    parentRevision: revision === 1 ? null : revision - 1,
    seed: 12345,
    date: options.date ?? '1918-04-05',
    squadron: {
      name: options.squadron ?? 'No. 43 Squadron',
      faction: 'allied',
      playerId: 'P1',
      reputation: 0,
    },
    pilots: [
      makePilot(1, { name: options.name ?? 'Arthur Bigglesworth', role: 'player' }),
      makePilot(2, { name: 'René Paul Fonck' }),
      makePilot(3, { name: 'Hugh Fraser Campbell' }),
      makePilot(4, { name: 'Arjan Singh Chand' }),
    ],
    aircraft: ['B7214', 'B7218', 'B7225', 'B7231'].map(aircraftId => ({
      id: aircraftId,
      model: 'camel' as const,
      status: 'serviceable' as const,
      sorties: 0,
    })),
    history,
    battlefield: {
      sector: 'Picardy',
      control: 50,
      home: options.home ?? 'Vert Galant',
      operational: true,
    },
  }
}

function sortie(
  id: string,
  date: string,
  overrides: Partial<SeedHistory> = {},
): SeedHistory {
  return {
    id,
    date,
    pilotId: 'P1',
    aircraftId: 'B7214',
    fate: 'returned',
    condition: 'serviceable',
    victories: 0,
    ...overrides,
  }
}

function missionCampaign(): SeedCampaign {
  return makeCampaign('mission-slot-0001', {
    version: 2,
    name: 'Mission Slot Pilot',
    date: '1918-04-08',
    history: [
      sortie('crew-1', '1918-04-06', {
        pilotId: 'P1',
        missionId: 'mission-bold-01',
        mission: 'patrol',
        objective: 'failed',
        health: 0.75,
        victories: 2,
      }),
      sortie('crew-2', '1918-04-06', {
        pilotId: 'P2',
        aircraftId: 'B7218',
        condition: 'damaged',
        missionId: 'mission-bold-01',
        mission: 'patrol',
        objective: 'failed',
        health: 1,
      }),
    ],
  })
}

function field(campaignSlot: Locator, name: string) {
  return campaignSlot.locator(`[data-value="${name}"]`)
}

async function seedCampaigns(page: Page, records: unknown[]): Promise<void> {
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

async function readCampaigns(page: Page): Promise<unknown[]> {
  return page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onupgradeneeded = () => open.result.createObjectStore('slots', { keyPath: 'id' })
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('slots', 'readonly').objectStore('slots').getAll()
      request.onsuccess = () => { db.close(); resolve(request.result) }
      request.onerror = () => { db.close(); reject(request.error) }
    }
  }))
}

async function openPicker(page: Page, records: unknown[]): Promise<void> {
  await page.goto('/')
  await seedCampaigns(page, records)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Continue Campaign' })).toBeVisible()
  await expect(page.locator('.campaign-slot')).toHaveCount(records.length)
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

test('slots distinguish same-name same-day postings with shared prefixes and recorded sortie dates', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const sharedPrefix = 'shared-prefix-'
  const sameNameSameDay = makeCampaign(`${sharedPrefix}fresh`, {
    name: 'Arthur William Bigglesworth',
    date: '1918-04-10',
    home: 'Vert Galant',
    squadron: 'No. 43 Squadron',
  })
  const veteran = makeCampaign(`${sharedPrefix}veteran`, {
    name: 'Arthur William Bigglesworth',
    date: '1918-04-10',
    home: 'Cachy',
    squadron: 'No. 56 Squadron',
    history: [
      sortie('v-1', '1918-04-03'),
      sortie('v-2', '1918-04-07', { condition: 'damaged', victories: 2 }),
    ],
  })
  const another = makeCampaign(`${sharedPrefix}other`, {
    name: 'Malcolm Marsh',
    date: '1918-04-10',
    squadron: 'No. 43 Squadron',
    history: [sortie('m-1', '1918-04-09')],
  })
  await openPicker(page, [sameNameSameDay, veteran, another])

  const slots = page.locator('.campaign-slot')
  await expect(slots).toHaveCount(3)
  await expect(page.locator('.campaign-slots__list > li')).toHaveCount(3)
  await expect(slots.locator('button')).toHaveCount(0)

  const fresh = page.locator(`.campaign-slot[data-slot-id="${sameNameSameDay.id}"]`)
  await expect(field(fresh, 'pilot-name')).toHaveText('Arthur William Bigglesworth')
  await expect(field(fresh, 'squadron')).toHaveText('No. 43 Squadron')
  await expect(field(fresh, 'campaign-date')).toHaveText('10 April 1918')
  await expect(field(fresh, 'home-field')).toHaveText('Vert Galant')
  await expect(field(fresh, 'last-sortie')).toHaveText('No sorties yet')
  await expect(fresh.locator('[data-field="last-sortie"]')).toHaveAttribute('data-state', 'empty')

  const veteranSlot = page.locator(`.campaign-slot[data-slot-id="${veteran.id}"]`)
  await expect(field(veteranSlot, 'pilot-name')).toHaveText('Arthur William Bigglesworth')
  await expect(field(veteranSlot, 'squadron')).toHaveText('No. 56 Squadron')
  await expect(field(veteranSlot, 'home-field')).toHaveText('Cachy')
  await expect(field(veteranSlot, 'last-sortie')).toHaveText('7 April 1918')
  await expect(veteranSlot.locator('[data-field="last-sortie"]')).toHaveAttribute('data-state', 'recorded')
  await expect(veteranSlot).not.toContainText('3 April 1918')

  const ids = await slots.locator('[data-value="slot-id"]').allTextContents()
  expect(new Set(ids).size).toBe(3)
  expect(ids.every(id => id.length >= 6)).toBe(true)
  expect(ids.some(id => id.length > 6)).toBe(true)
  expect(new Set(ids).size).toBe(new Set([sameNameSameDay.id, veteran.id, another.id]).size)

  await expect(fresh).toHaveAttribute(
    'aria-label',
    /Arthur William Bigglesworth · 10 April 1918 · No\. 43 Squadron · Vert Galant · No sorties yet · Slot /,
  )
  await expect(veteranSlot).toHaveAttribute('aria-label', /Arthur William Bigglesworth · 10 April 1918 · No\. 56 Squadron · Cachy · 7 April 1918 · Slot /)

  await expect(slots.first()).toBeFocused()
  const seeded = await readCampaigns(page)
  expect(seeded).toHaveLength(3)
  await page.screenshot({ path: `${SHOT_DIR}/01-slots-1280x720.png` })

  for (const viewport of [
    { width: 390, height: 844, shot: '02-slots-390x844.png' },
    { width: 844, height: 390, shot: '03-slots-844x390.png' },
  ]) {
    await page.setViewportSize(viewport)
    await openPicker(page, [sameNameSameDay, veteran, another])
    await expect(page.locator('.campaign-slot')).toHaveCount(3)
    await expect(field(page.locator(`.campaign-slot[data-slot-id="${veteran.id}"]`), 'last-sortie')).toHaveText('7 April 1918')
    const overflow = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      paper: document.querySelector<HTMLElement>('.campaign-paper')!.scrollWidth,
      paperClient: document.querySelector<HTMLElement>('.campaign-paper')!.clientWidth,
    }))
    expect(overflow.document).toBeLessThanOrEqual(overflow.viewport)
    expect(overflow.paper).toBeLessThanOrEqual(overflow.paperClient)
    await page.screenshot({ path: `${SHOT_DIR}/${viewport.shot}` })
  }
  expect(await readCampaigns(page)).toEqual(seeded)
})

test('a single valid save keeps the shortcut while an unreadable record restores the picker warning', async ({ page }) => {
  const only = makeCampaign('single-valid-save', { name: 'Single Pilot' })
  await page.goto('/')
  await seedCampaigns(page, [only])
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.locator('.campaign-slots')).toHaveCount(0)

  const future = { id: 'future-record', version: 99 }
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sopwith-camel.campaigns')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('slots', 'readwrite')
        tx.objectStore('slots').put({ id: 'future-record', version: 99 })
        tx.oncomplete = () => { open.result.close(); resolve() }
        tx.onerror = () => { open.result.close(); reject(tx.error) }
      }
    })
  })
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Continue Campaign' })).toBeVisible()
  await expect(page.getByText(/Some records are damaged or from another version/)).toBeVisible()
  await expect(page.locator('.campaign-slot')).toHaveCount(1)
  await expect(field(page.locator('.campaign-slot'), 'pilot-name')).toHaveText('Single Pilot')
  expect(await readCampaigns(page)).toEqual(expect.arrayContaining([only, future]))
})

test('unavailable storage reports recovery text and Back returns to the campaign desk', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }))
  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.getByText(/Cannot open local records/)).toBeVisible()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Campaign' })).toBeVisible()
})

test('a long slot list keeps focused entries visible and selects the exact slot after reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const records = Array.from({ length: 12 }, (_, index) => makeCampaign(
    `long-list-slot-${String(index + 1).padStart(2, '0')}`,
    {
      name: index === 11 ? 'Last Slot Pilot' : `Pilot ${index + 1}`,
      date: '1918-04-10',
      history: index % 2 === 0 ? [] : [sortie(`long-${index}`, '1918-04-0' + ((index % 8) + 1))],
    },
  ))
  await openPicker(page, records)
  await expect(page.locator('.campaign-slot').first()).toBeFocused()

  const visible = async (index: number) => page.locator('.campaign-slot').nth(index).evaluate(element => {
    const rect = element.getBoundingClientRect()
    const panel = element.closest<HTMLElement>('.campaign-paper')!
    const panelRect = panel.getBoundingClientRect()
    return rect.top >= Math.max(0, panelRect.top) && rect.bottom <= Math.min(innerHeight, panelRect.bottom) + 1
  })
  for (let i = 0; i < 11; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('.campaign-slot').nth(11)).toBeFocused()
  expect(await visible(11)).toBe(true)
  await expect(field(page.locator('.campaign-slot').nth(11), 'pilot-name')).toHaveText('Last Slot Pilot')

  await page.locator('.campaign-slot').nth(11).press('Enter')
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Last Slot Pilot')
  await expect(page.locator('.campaign-paper > header time')).toHaveText('10 April 1918')

  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.locator('.campaign-slot')).toHaveCount(12)
  await page.locator('.campaign-slot').nth(3).click()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Pilot 4')
  expect(await readCampaigns(page)).toEqual(records)
})

test('return-from-flight routing opens the exact slot and mission report while the picker remains the default', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const mission = missionCampaign()
  const other = makeCampaign('other-slot', { name: 'Other Pilot' })
  await page.goto('/')
  await seedCampaigns(page, [mission, other])
  await page.goto(`/?slot=${encodeURIComponent(mission.id)}&report=mission-bold-01`)
  await expect(page.locator('.sortie-report')).toHaveCount(2)
  await expect(page.getByRole('heading', { name: 'Combat Patrol' })).toBeVisible()
  await expect(page.locator('.campaign-slot')).toHaveCount(0)
  await expect(page).not.toHaveURL(/report=/)
  await page.getByRole('button', { name: 'Headquarters', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Mission Slot Pilot')

  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.locator('.campaign-slot')).toHaveCount(2)
  await page.locator('.campaign-slot[data-slot-id="other-slot"]').click()
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Other Pilot')
})

test('Xbox D-pad moves focus through the slot picker and A opens the focused posting', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await installXboxPad(page)
  const records = [
    makeCampaign('pad-slot-a', { name: 'Pad Pilot A' }),
    makeCampaign('pad-slot-b', { name: 'Pad Pilot B' }),
    makeCampaign('pad-slot-c', { name: 'Pad Pilot C' }),
  ]
  await page.goto('/')
  await seedCampaigns(page, records)
  await page.reload()
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByRole('button', { name: 'Continue Campaign', exact: true }).click()
  await expect(page.locator('.campaign-slot')).toHaveCount(3)
  await expect(page.locator('.campaign-slot').nth(0)).toBeFocused()
  await pressPad(page, 13)
  await expect(page.locator('.campaign-slot').nth(1)).toBeFocused()
  await pressPad(page, 13)
  await expect(page.locator('.campaign-slot').nth(2)).toBeFocused()
  await pressPad(page, 0)
  await expect(page.locator('.paper-body strong')).toHaveText('Second Lieutenant Pad Pilot C')
})
