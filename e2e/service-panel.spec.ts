import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { build } from 'vite'
import type { ServicePanel, ServicePanelState } from '../src/campaign/presentation/service-panel'
import type { Facility, Job, ServiceEvent } from '../src/simulation/airfield'

declare global {
  interface Window {
    servicePanelApi: {
      createServicePanel: () => ServicePanel
    }
    __servicePanel?: ServicePanel
    __servicePanelMutations?: number
    __servicePanelObserver?: MutationObserver
    __servicePanelXss?: boolean
  }
}

const panelCss = readFileSync(
  fileURLToPath(new URL('../src/campaign/presentation/service-panel.css', import.meta.url)),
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
  #service-panel-stage {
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
    <title>Service panel fixture</title>
  </head>
  <body>
    <main id="service-panel-stage"></main>
  </body>
</html>`

const REFUEL: Job = {
  pilotId: 'lead',
  aircraftId: 'B3889',
  fieldId: 'home',
  action: { kind: 'refuel' },
  work: 30,
  required: 180,
}

function stateWorking(job: Job, facility: Facility): ServicePanelState {
  return { kind: 'working', job, facility }
}

function stateFinished(event: ServiceEvent): ServicePanelState {
  return { kind: 'finished', event }
}

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/campaign/presentation/service-panel.ts',
        name: 'servicePanelApi',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing service panel bundle')
  const chunk = bundle.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing service panel chunk')
  bundleScript = chunk.code
})

async function openPanel(page: Page, initial?: ServicePanelState): Promise<Locator> {
  await page.setContent(fixtureHtml)
  await page.addStyleTag({ content: panelCss })
  await page.addStyleTag({ content: fixtureCss })
  await page.addScriptTag({ content: bundleScript })
  await page.evaluate(initialState => {
    const stage = document.getElementById('service-panel-stage')
    if (!stage) throw new Error('Service panel fixture stage is missing')
    const panel = window.servicePanelApi.createServicePanel()
    window.__servicePanel = panel
    if (initialState) panel.update(initialState)
    stage.replaceChildren(panel.element)
  }, initial ?? null)
  return page.locator('.service-panel')
}

async function updatePanel(page: Page, state: ServicePanelState): Promise<void> {
  await page.evaluate(next => {
    if (!window.__servicePanel) throw new Error('Service panel is missing')
    window.__servicePanel.update(next)
  }, state)
}

async function expectReadOnly(panel: Locator): Promise<void> {
  await expect(
    panel.locator('button, input, select, textarea, a, [contenteditable], [tabindex], [role="button"]'),
  ).toHaveCount(0)
}

function row(panel: Locator, field: string): Locator {
  return panel.locator(`.service-panel__row[data-field="${field}-row"]`)
}

function value(panel: Locator, field: string): Locator {
  return panel.locator(`[data-field="${field}"]`)
}

test('idle panel stands by without progress, details or controls', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const panel = await openPanel(page, { kind: 'idle' })

  await expect(panel).toHaveAttribute('data-state', 'idle')
  await expect(value(panel, 'status')).toHaveText('No service in progress.')
  await expect(value(panel, 'details')).toBeHidden()
  await expect(value(panel, 'progress-group')).toBeHidden()
  await expect(value(panel, 'message')).toBeHidden()
  await expect(panel.getByRole('progressbar')).toHaveCount(0)
  await expectReadOnly(panel)

  await updatePanel(page, { kind: 'idle' })
  await expect(panel).toHaveAttribute('data-state', 'idle')
})

test('working job shows partial progress, accessible remaining time and ignores unchanged snapshots', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const state = stateWorking(REFUEL, 'operational')
  const panel = await openPanel(page, state)

  await expect(panel).toHaveAttribute('data-state', 'working')
  await expect(panel).toHaveAttribute('data-facility', 'operational')
  await expect(value(panel, 'status')).toHaveText('Service in progress.')
  await expect(row(panel, 'action')).toBeVisible()
  await expect(value(panel, 'action')).toHaveText('Refuel')
  await expect(value(panel, 'aircraft')).toHaveText('B3889')
  await expect(row(panel, 'target')).toBeHidden()
  await expect(row(panel, 'target')).not.toBeVisible()
  await expect(value(panel, 'percent')).toHaveText('17%')
  await expect(value(panel, 'remaining')).toHaveText('3 seconds remaining')
  await expect(value(panel, 'slowdown')).toBeHidden()
  await expect(value(panel, 'message')).toBeHidden()
  await expectReadOnly(panel)

  const meter = panel.getByRole('progressbar')
  await expect(meter).toHaveAttribute('aria-label', 'Refuel progress for aircraft B3889')
  await expect(meter).toHaveAttribute('aria-valuemin', '0')
  await expect(meter).toHaveAttribute('aria-valuemax', '100')
  await expect(meter).toHaveAttribute('aria-valuenow', '17')
  await expect(meter).toHaveAttribute('aria-valuetext', '17% complete. 3 seconds remaining.')
  await expect(panel.locator('[aria-live]')).toHaveCount(1)
  await expect(panel.locator('[aria-live="polite"]')).toHaveText('Refuel in progress for aircraft B3889.')

  const baseline = await page.evaluate(next => {
    const element = document.querySelector<HTMLElement>('.service-panel')
    if (!element || !window.__servicePanel) throw new Error('Service panel is missing')
    const count = element.querySelectorAll('*').length
    const status = element.querySelector<HTMLElement>('[data-field="status"]')
    if (!status) throw new Error('Status node is missing')
    status.dataset.identityMarker = 'original'
    window.__servicePanelMutations = 0
    const observer = new MutationObserver(records => {
      window.__servicePanelMutations = (window.__servicePanelMutations ?? 0) + records.length
    })
    observer.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
    window.__servicePanelObserver = observer
    window.__servicePanel.update(next)
    window.__servicePanel.update(next)
    return count
  }, state)

  await page.waitForTimeout(150)
  const after = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.service-panel')
    if (!element) throw new Error('Service panel is missing')
    const status = element.querySelector<HTMLElement>('[data-field="status"]')
    window.__servicePanelObserver?.disconnect()
    return {
      count: element.querySelectorAll('*').length,
      mutations: window.__servicePanelMutations ?? 0,
      marker: status?.dataset.identityMarker ?? '',
      status: status?.textContent ?? '',
    }
  })

  expect(after.count).toBe(baseline)
  expect(after.mutations).toBe(0)
  expect(after.marker).toBe('original')
  expect(after.status).toBe('Service in progress.')
  await expect(value(panel, 'remaining')).toHaveText('3 seconds remaining')
})

test('normal to damaged mid-job to interrupted final tick follows the supplied snapshots', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 844, height: 390 })

  const normal = stateWorking({ ...REFUEL, work: 60, required: 180 }, 'operational')
  const panel = await openPanel(page, normal)

  await expect(value(panel, 'percent')).toHaveText('33%')
  await expect(value(panel, 'remaining')).toHaveText('2 seconds remaining')
  await expect(panel.getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    '33% complete. 2 seconds remaining.',
  )
  await expect(value(panel, 'slowdown')).toBeHidden()
  const firstAnnouncement = await panel.locator('[data-field="announcement"]').textContent()

  const liveText = await panel.locator('[data-field="announcement"]').evaluateHandle(el => el.firstChild)
  await updatePanel(page, stateWorking({ ...REFUEL, work: 179.5, required: 180 }, 'operational'))
  await expect(value(panel, 'percent')).toHaveText('99%')
  await expect(value(panel, 'remaining')).toHaveText('1 second remaining')
  expect(await liveText.evaluate(node => node?.isConnected)).toBe(true)

  const damaged = stateWorking({ ...REFUEL, work: 90, required: 180 }, 'damaged')
  await updatePanel(page, damaged)

  await expect(panel).toHaveAttribute('data-facility', 'damaged')
  await expect(value(panel, 'status')).toHaveText('Service in progress at a damaged airfield.')
  await expect(value(panel, 'percent')).toHaveText('50%')
  await expect(value(panel, 'remaining')).toHaveText('3 seconds remaining')
  await expect(value(panel, 'slowdown')).toBeVisible()
  await expect(value(panel, 'slowdown')).toHaveText('Damaged airfield: work proceeds at half speed.')
  await expect(panel.getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    '50% complete. 3 seconds remaining. Damaged airfield: work proceeds at half speed.',
  )
  await expect(panel.locator('[data-field="announcement"]')).toHaveText(firstAnnouncement ?? '')

  const interrupted: ServiceEvent = {
    ...REFUEL,
    work: 180,
    required: 180,
    result: 'interrupted',
    reason: 'hit',
  }
  await updatePanel(page, stateFinished(interrupted))

  await expect(panel).toHaveAttribute('data-state', 'finished')
  await expect(panel).toHaveAttribute('data-result', 'interrupted')
  await expect(value(panel, 'status')).toHaveText('Service interrupted.')
  await expect(value(panel, 'message')).toBeVisible()
  await expect(value(panel, 'message')).toHaveText('The aircraft was hit during servicing.')
  await expect(value(panel, 'action')).toHaveText('Refuel')
  await expect(value(panel, 'aircraft')).toHaveText('B3889')
  await expect(value(panel, 'percent')).toHaveText('0%')
  await expect(value(panel, 'remaining')).toBeHidden()
  await expect(value(panel, 'progress-group')).toBeHidden()
  await expect(panel.getByRole('progressbar')).toHaveCount(0)
  await expect(panel).not.toContainText('seconds remaining')
  await expect(panel.locator('[data-field="announcement"]')).toHaveText(
    'Service interrupted. The aircraft was hit during servicing.',
  )
  await expectReadOnly(panel)

  await testInfo.attach('service-panel-interrupted-844.png', {
    body: await panel.screenshot(),
    contentType: 'image/png',
  })
})

test('remaining time uses partial work and rounds up at both work rates; progress stays clamped', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const panel = await openPanel(page)

  await updatePanel(page, stateWorking({ ...REFUEL, work: 120, required: 180 }, 'operational'))
  await expect(value(panel, 'percent')).toHaveText('67%')
  await expect(value(panel, 'remaining')).toHaveText('1 second remaining')

  await updatePanel(page, stateWorking({ ...REFUEL, work: 179.5, required: 180 }, 'operational'))
  await expect(value(panel, 'remaining')).toHaveText('1 second remaining')

  await updatePanel(page, stateWorking({ ...REFUEL, work: 0, required: 180 }, 'damaged'))
  await expect(value(panel, 'remaining')).toHaveText('6 seconds remaining')
  await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0% complete. 6 seconds remaining. Damaged airfield: work proceeds at half speed.')

  await updatePanel(page, stateWorking({ ...REFUEL, work: -20, required: 180 }, 'operational'))
  await expect(value(panel, 'percent')).toHaveText('0%')
  await expect(value(panel, 'remaining')).toHaveText('3 seconds remaining')

  await updatePanel(page, stateWorking({ ...REFUEL, work: 500, required: 180 }, 'operational'))
  await expect(value(panel, 'percent')).toHaveText('100%')
  await expect(value(panel, 'remaining')).toHaveText('0 seconds remaining')
  await expect(value(panel, 'status')).toHaveText('Service in progress.')
  await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '100% complete. 0 seconds remaining.')
})

test('completed switch names the replacement aircraft; a different job and idle clear stale fields', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const switching: Job = {
    pilotId: 'lead',
    aircraftId: 'B3889',
    fieldId: 'home',
    action: { kind: 'switch', targetId: 'B6289' },
    work: 180,
    required: 180,
  }
  const completed: ServiceEvent = { ...switching, result: 'completed' }
  const panel = await openPanel(page, stateFinished(completed))

  await expect(panel).toHaveAttribute('data-state', 'finished')
  await expect(panel).toHaveAttribute('data-result', 'completed')
  await expect(value(panel, 'status')).toHaveText('Service complete.')
  await expect(value(panel, 'message')).toHaveText('Pilot switched to aircraft B6289.')
  await expect(value(panel, 'action')).toHaveText('Switch aircraft')
  await expect(value(panel, 'aircraft')).toHaveText('B3889')
  await expect(row(panel, 'target')).toBeVisible()
  await expect(value(panel, 'target')).toHaveText('B6289')
  await expect(value(panel, 'progress-group')).toBeHidden()
  await expect(panel.getByRole('progressbar')).toHaveCount(0)
  expect(await panel.getAttribute('data-facility')).toBeNull()
  await expectReadOnly(panel)

  await testInfo.attach('service-panel-completed-switch-844.png', {
    body: await panel.screenshot(),
    contentType: 'image/png',
  })

  const differentJob: Job = {
    pilotId: 'wingman',
    aircraftId: 'C4444',
    fieldId: 'home',
    action: { kind: 'repair' },
    work: 60,
    required: 900,
  }
  await updatePanel(page, stateWorking(differentJob, 'operational'))

  await expect(panel).toHaveAttribute('data-state', 'working')
  expect(await panel.getAttribute('data-result')).toBeNull()
  await expect(value(panel, 'action')).toHaveText('Repair')
  await expect(value(panel, 'aircraft')).toHaveText('C4444')
  await expect(value(panel, 'target')).toHaveText('')
  await expect(row(panel, 'target')).toBeHidden()
  await expect(value(panel, 'message')).toBeHidden()
  await expect(value(panel, 'message')).toHaveText('')
  await expect(value(panel, 'percent')).toHaveText('7%')
  await expect(value(panel, 'remaining')).toHaveText('14 seconds remaining')
  await expect(panel.locator('[data-field="announcement"]')).toHaveText('Repair in progress for aircraft C4444.')

  await updatePanel(page, { kind: 'idle' })

  await expect(panel).toHaveAttribute('data-state', 'idle')
  await expect(value(panel, 'status')).toHaveText('No service in progress.')
  await expect(value(panel, 'details')).toBeHidden()
  await expect(value(panel, 'action')).toHaveText('')
  await expect(value(panel, 'aircraft')).toHaveText('')
  await expect(value(panel, 'target')).toHaveText('')
  await expect(value(panel, 'message')).toBeHidden()
  await expect(value(panel, 'message')).toHaveText('')
  await expect(value(panel, 'progress-group')).toBeHidden()
  await expect(value(panel, 'remaining')).toHaveText('')
  await expect(value(panel, 'slowdown')).toHaveText('')
  await expect(panel.getByRole('progressbar')).toHaveCount(0)
  await expect(panel.locator('[data-field="announcement"]')).toHaveText('')
})

test('destroyed facility never shows a running countdown and a terminal event is authoritative', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const job: Job = { ...REFUEL, work: 90, required: 180 }
  const panel = await openPanel(page, stateWorking(job, 'destroyed'))

  await expect(panel).toHaveAttribute('data-state', 'working')
  await expect(panel).toHaveAttribute('data-facility', 'destroyed')
  await expect(value(panel, 'status')).toHaveText('Airfield destroyed — service halted.')
  await expect(panel.locator('[data-field="announcement"]')).toHaveText('Airfield destroyed — service halted.')
  await expect(value(panel, 'message')).toBeVisible()
  await expect(value(panel, 'message')).toHaveText('The airfield is destroyed; no further work can proceed.')
  await expect(value(panel, 'percent')).toHaveText('50%')
  await expect(value(panel, 'remaining')).toBeHidden()
  await expect(value(panel, 'remaining')).toHaveText('')
  await expect(value(panel, 'slowdown')).toBeHidden()
  await expect(panel).not.toContainText('seconds remaining')
  await expect(panel.getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    '50% complete. Service halted because the airfield is destroyed.',
  )

  const destroyed: ServiceEvent = {
    ...job,
    result: 'interrupted',
    reason: 'destroyed',
  }
  await updatePanel(page, stateFinished(destroyed))

  await expect(panel).toHaveAttribute('data-result', 'interrupted')
  await expect(value(panel, 'status')).toHaveText('Service interrupted.')
  await expect(value(panel, 'message')).toHaveText('The airfield was destroyed.')
  await expect(value(panel, 'progress-group')).toBeHidden()
  await expect(panel.getByRole('progressbar')).toHaveCount(0)
  await expect(panel).not.toContainText('seconds remaining')

  const completedWithoutWork: ServiceEvent = { ...REFUEL, work: 0, required: 180, result: 'completed' }
  await updatePanel(page, stateFinished(completedWithoutWork))
  await expect(value(panel, 'status')).toHaveText('Service complete.')
  await expect(value(panel, 'message')).toHaveText('Refuelling completed for aircraft B3889.')
  await expect(value(panel, 'progress-group')).toBeHidden()
})

test('updating through many ticks reuses existing nodes without growing the DOM', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const panel = await openPanel(page, stateWorking(REFUEL, 'operational'))

  const before = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.service-panel')
    if (!element) throw new Error('Service panel is missing')
    const meter = element.querySelector<HTMLElement>('[data-field="meter"]')
    const status = element.querySelector<HTMLElement>('[data-field="status"]')
    if (!meter || !status) throw new Error('Service panel nodes are missing')
    meter.dataset.keep = 'meter'
    status.dataset.keep = 'status'
    return element.querySelectorAll('*').length
  })

  for (let tick = 1; tick <= 120; tick += 1) {
    const state = stateWorking(
      { ...REFUEL, work: Math.min(180, tick * 1.5), required: 180 },
      tick > 60 ? 'damaged' : 'operational',
    )
    await updatePanel(page, state)
  }

  const after = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.service-panel')
    if (!element) throw new Error('Service panel is missing')
    const meter = element.querySelector<HTMLElement>('[data-field="meter"]')
    const status = element.querySelector<HTMLElement>('[data-field="status"]')
    return {
      count: element.querySelectorAll('*').length,
      meter: meter?.dataset.keep ?? '',
      status: status?.dataset.keep ?? '',
    }
  })

  expect(after.count).toBe(before)
  expect(after.meter).toBe('meter')
  expect(after.status).toBe('status')
  await expect(value(panel, 'percent')).toHaveText('100%')
})

test('supplied strings render as literal text, never as markup or controls', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const hostile: Job = {
    pilotId: '<script>window.__servicePanelXss = true</script>',
    aircraftId: '<img src=x onerror="window.__servicePanelXss = true"> B3889',
    fieldId: '<input value="field">',
    action: {
      kind: 'switch',
      targetId: '<button type="button">Misclick</button> B6289',
    },
    work: 30,
    required: 180,
  }
  const panel = await openPanel(page, stateWorking(hostile, 'operational'))

  await expect(panel.locator('img, script, button, input, select, textarea, a')).toHaveCount(0)
  await expectReadOnly(panel)
  await expect(value(panel, 'aircraft')).toHaveText(hostile.aircraftId)
  await expect(value(panel, 'target')).toHaveText(hostile.action.kind === 'switch' ? hostile.action.targetId : '')
  await expect(value(panel, 'message')).toBeHidden()
  const text = await panel.evaluate(element => element.textContent ?? '')
  expect(text).toContain(hostile.aircraftId)
  expect(text).toContain(hostile.action.kind === 'switch' ? hostile.action.targetId : '')
  expect(await page.evaluate(() => window.__servicePanelXss)).toBeUndefined()

  const completed: ServiceEvent = { ...hostile, result: 'completed' }
  await updatePanel(page, stateFinished(completed))
  await expect(value(panel, 'message')).toHaveText(
    `Pilot switched to aircraft ${hostile.action.kind === 'switch' ? hostile.action.targetId : ''}.`,
  )
  await expect(panel.locator('img, script, button, input, select, textarea, a')).toHaveCount(0)
  expect(await page.evaluate(() => window.__servicePanelXss)).toBeUndefined()
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test(`working panel fits ${viewport.width}x${viewport.height} and stays readable`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    const panel = await openPanel(page, stateWorking({ ...REFUEL, work: 90, required: 180 }, 'damaged'))

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const element = document.querySelector<HTMLElement>('.service-panel')
      if (!element) throw new Error('Service panel is missing')
      const rect = element.getBoundingClientRect()
      const status = element.querySelector<HTMLElement>('[data-field="status"]')
      const title = element.querySelector<HTMLElement>('.service-panel__title')
      const valueNode = element.querySelector<HTMLElement>('[data-field="action"]')
      const remaining = element.querySelector<HTMLElement>('[data-field="remaining"]')
      const slowdown = element.querySelector<HTMLElement>('[data-field="slowdown"]')
      if (!status || !title || !valueNode || !remaining || !slowdown) {
        throw new Error('Service panel content is missing')
      }
      return {
        viewportWidth: root.clientWidth,
        viewportHeight: root.clientHeight,
        documentScrollWidth: root.scrollWidth,
        documentScrollHeight: root.scrollHeight,
        bodyScrollWidth: document.body.scrollWidth,
        rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height },
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        fontSizes: {
          status: parseFloat(getComputedStyle(status).fontSize),
          title: parseFloat(getComputedStyle(title).fontSize),
          value: parseFloat(getComputedStyle(valueNode).fontSize),
          remaining: parseFloat(getComputedStyle(remaining).fontSize),
          slowdown: parseFloat(getComputedStyle(slowdown).fontSize),
        },
      }
    })

    expect(metrics.viewportWidth).toBe(viewport.width)
    expect(metrics.viewportHeight).toBe(viewport.height)
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth)
    expect(metrics.rect.left).toBeGreaterThanOrEqual(0)
    expect(metrics.rect.right).toBeLessThanOrEqual(viewport.width)
    expect(metrics.rect.top).toBeGreaterThanOrEqual(0)
    expect(metrics.rect.bottom).toBeLessThanOrEqual(viewport.height)
    expect(metrics.documentScrollHeight).toBeLessThanOrEqual(viewport.height)
    expect(metrics.fontSizes.status).toBeGreaterThanOrEqual(15)
    expect(metrics.fontSizes.title).toBeGreaterThanOrEqual(20)
    expect(metrics.fontSizes.value).toBeGreaterThanOrEqual(14)
    expect(metrics.fontSizes.remaining).toBeGreaterThanOrEqual(12)
    expect(metrics.fontSizes.slowdown).toBeGreaterThanOrEqual(12)

    await testInfo.attach(`service-panel-working-${viewport.width}x${viewport.height}.png`, {
      body: await panel.screenshot(),
      contentType: 'image/png',
    })
  })

  test(`long identifiers wrap without horizontal overflow at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const longAircraft = `B${'3889'.repeat(18)}`
    const longTarget = `C${'6289'.repeat(18)}`
    const job: Job = {
      ...REFUEL,
      aircraftId: longAircraft,
      action: { kind: 'switch', targetId: longTarget },
      work: 30,
      required: 180,
    }
    const panel = await openPanel(page, stateWorking(job, 'operational'))

    const metrics = await page.evaluate(() => {
      const root = document.documentElement
      const element = document.querySelector<HTMLElement>('.service-panel')
      if (!element) throw new Error('Service panel is missing')
      const rect = element.getBoundingClientRect()
      const values = Array.from(element.querySelectorAll<HTMLElement>('.service-panel__value')).map(node => {
        const nodeRect = node.getBoundingClientRect()
        return {
          text: node.textContent ?? '',
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          left: nodeRect.left,
          right: nodeRect.right,
        }
      })
      return {
        viewportWidth: root.clientWidth,
        documentScrollWidth: root.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        left: rect.left,
        right: rect.right,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        values,
      }
    })

    expect(metrics.viewportWidth).toBe(viewport.width)
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(viewport.width)
    expect(metrics.left).toBeGreaterThanOrEqual(0)
    expect(metrics.right).toBeLessThanOrEqual(viewport.width)
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth)
    expect(metrics.values.find(item => item.text === longAircraft)).toBeTruthy()
    expect(metrics.values.find(item => item.text === longTarget)).toBeTruthy()
    for (const item of metrics.values) {
      expect(item.scrollWidth, item.text.slice(0, 16)).toBeLessThanOrEqual(item.clientWidth)
      expect(item.left).toBeGreaterThanOrEqual(0)
      expect(item.right).toBeLessThanOrEqual(viewport.width)
    }
    await expect(value(panel, 'aircraft')).toHaveText(longAircraft)
    await expect(value(panel, 'target')).toHaveText(longTarget)
  })
}
