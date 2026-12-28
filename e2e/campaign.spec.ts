import { expect, test } from '@playwright/test'

test.use({
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] },
})

test('touch, keyboard names, separate slots and reload', async ({ page }) => {
  await page.goto('/')
  const campaign = page.getByRole('button', { name: /Campaign/ }).first()
  const start = page.getByText('New Campaign')
  const resume = page.getByText('Continue Campaign')
  await campaign.tap()
  await start.tap()
  const name = page.getByLabel('Full name')
  const original = await name.inputValue()
  await page.getByLabel('Randomize name').tap()
  await expect(name).not.toHaveValue(original)
  await name.fill('')
  await page.getByText('Accept posting').tap()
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
  await page.getByText('Squadron roll').tap()
  await expect(page.locator('.paper-body p')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await page.getByText('Aircraft', { exact: true }).tap()
  await expect(page.locator('.paper-body p')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await start.tap()
  await name.fill('Harry Wood')
  await page.getByText('Accept posting').tap()
  await expect(page.getByRole('heading', { name: 'Squadron Headquarters' })).toBeVisible()
  await page.keyboard.press('Escape')
  await resume.tap()
  await expect(page.locator('.paper-body button')).toHaveCount(2)
  await page.getByText(/Malcolm Marsh/).tap()
  await expect(page.getByText(/Second Lieutenant Malcolm Marsh/)).toBeVisible()
})

test('Xbox D-pad, A and B create and revisit a posting', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{
      id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: sessionStorage.pad === String(i), value: Number(sessionStorage.pad === String(i)),
      })),
    }] })
  })
  const press = (key: number) => page.evaluate(async button => {
    for (const n of [button, -1]) {
      sessionStorage.pad = String(n)
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    }
  }, key)
  await page.goto('/')
  await expect(page.locator('[data-menu-id=quick-dogfight]')).toBeFocused()
  for (let i = 0; i < 5; i++) await press(13)
  await expect(page.locator('[data-menu-id=campaign]')).toBeFocused()
  await press(0)
  await press(0)
  await expect(page.getByLabel('Randomize portrait')).toBeFocused()
  await press(12)
  await press(12)
  await expect(page.getByText('Accept posting')).toBeFocused()
  await press(0)
  await expect(page.getByText('Squadron roll')).toBeFocused()
  await press(1)
  await press(13)
  await press(0)
  await expect(page.getByText('Squadron roll')).toBeFocused()
  await press(1)
  await press(1)
  await expect(page.locator('[data-menu-id=campaign]')).toBeFocused()
})

test('blocked storage keeps the draft and reports save and load failures', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }))
  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByText('New Campaign').click()
  await page.getByLabel('Full name').fill('Albert Bell')
  await page.getByText('Accept posting').click()
  await expect(page.getByRole('alert')).toContainText('unsaved')
  await expect(page.getByLabel('Full name')).toHaveValue('Albert Bell')
  await page.keyboard.press('Escape')
  await page.getByText('Continue Campaign').click()
  await expect(page.getByText(/Cannot open local records/)).toBeVisible()
})

test('a future slot is preserved alongside a new posting', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-menu-id=campaign]').click()
  await page.getByText('New Campaign').click()
  await page.getByLabel('Full name').fill('John Ward')
  await page.getByText('Accept posting').click()
  await expect(page.getByText('Mission log')).toBeVisible()
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('slots', 'readwrite')
      tx.objectStore('slots').add({ id: 'future', version: 99 })
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      open.result.close()
    }
  }))
  await page.keyboard.press('Escape')
  await page.getByText('Continue Campaign').click()
  await expect(page.getByText(/another version/)).toBeVisible()
  await page.getByRole('button', { name: /John Ward/ }).click()
  await expect(page.getByText('Mission log')).toBeVisible()
  const future = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('sopwith-camel.campaigns')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const read = open.result.transaction('slots').objectStore('slots').get('future')
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
      open.result.close()
    }
  }))
  expect(future).toEqual({ id: 'future', version: 99 })
})
