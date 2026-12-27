import { expect, test } from '@playwright/test'
import { build } from 'vite'
import type { diagnosticsFixtures } from '../src/diagnostics/fixtures'
import type { DiagnosticsSnapshot } from '../src/diagnostics/snapshot'
import type { createDiagnosticsDashboard } from '../src/ui/diagnostics/dashboard'
import type { createControllerSvgView, createTimingDialSvgView } from '../src/ui/diagnostics/controller-svg'
import type { FixtureOption } from '../src/ui/diagnostics/format'

interface DashboardHarness {
  createDiagnosticsDashboard: typeof createDiagnosticsDashboard
  createControllerSvgView: typeof createControllerSvgView
  createTimingDialSvgView: typeof createTimingDialSvgView
  diagnosticsFixtures: typeof diagnosticsFixtures
}

declare global {
  interface Window {
    diagOpt: DashboardHarness
  }
}

let bundleScript = ''

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/ui/diagnostics/dashboard.ts',
        name: 'diagDash',
        formats: ['iife'],
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing dashboard bundle')

  const svgResult = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/ui/diagnostics/controller-svg.ts',
        name: 'diagSvg',
        formats: ['iife'],
      },
    },
  })
  const svgBundle = Array.isArray(svgResult) ? svgResult[0] : svgResult
  if (!svgBundle || !('output' in svgBundle)) throw new Error('Missing controller-svg bundle')

  const fxResult = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: 'src/diagnostics/fixtures.ts',
        name: 'diagFx',
        formats: ['iife'],
      },
    },
  })
  const fxBundle = Array.isArray(fxResult) ? fxResult[0] : fxResult
  if (!fxBundle || !('output' in fxBundle)) throw new Error('Missing fixtures bundle')

  bundleScript = [
    bundle.output[0].code,
    svgBundle.output[0].code,
    fxBundle.output[0].code,
    'window.diagOpt = { ...window.diagDash, ...window.diagSvg, ...window.diagFx };',
  ].join('\n')
})

function makeFixtures(base: typeof diagnosticsFixtures): FixtureOption[] {
  return [
    { id: 'connected', label: 'Connected', shortLabel: 'Connected', description: '', tone: 'ok', snapshot: base.connected },
    { id: 'disconnected', label: 'Disconnected', shortLabel: 'Disconnected', description: '', tone: 'warn', snapshot: base.disconnected },
    { id: 'missingWebGL', label: 'Missing WebGL', shortLabel: 'No WebGL', description: '', tone: 'unsupported', snapshot: base.missingWebGL },
    { id: 'unsupported', label: 'Unsupported', shortLabel: 'Unsupported', description: '', tone: 'unsupported', snapshot: base.unsupported },
    { id: 'error', label: 'Error', shortLabel: 'Error', description: '', tone: 'error', snapshot: base.error },
  ]
}

test('retains DOM nodes and produces zero childList mutations across repeated live updates', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/diagnostics/?fixture=connected')
  await expect(page.locator('.diagnostics-app')).toBeVisible()
  await page.addScriptTag({ content: bundleScript })

  const result = await page.evaluate(async () => {
    const { createDiagnosticsDashboard, diagnosticsFixtures } = window.diagOpt
    const mount = document.createElement('div')
    document.body.replaceChildren(mount)
    const base = diagnosticsFixtures.connected
    const dash = createDiagnosticsDashboard({
      container: mount,
      snapshot: base,
      meta: { simulated: false },
    })

    const controllerSvg = mount.querySelector('.controller-svg')
    const timingDial = mount.querySelector('.timing-dial')
    const stickKnob = mount.querySelector('.pad-stick-knob')
    const axisFill = mount.querySelector('.axis-fill') as HTMLElement | null
    const triggerFill = mount.querySelector('.pad-trigger-fill')
    const reportBtn = Array.from(mount.querySelectorAll('button')).find((b) => b.textContent === 'Report')

    let childMutations = 0
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') childMutations += r.addedNodes.length + r.removedNodes.length
      }
    })
    mo.observe(mount, { childList: true, subtree: true, attributes: true, characterData: true })

    // 1. Same-reference snapshot is a zero-mutation no-op.
    for (let i = 0; i < 30; i++) dash.update(base)
    const sameRefAttrs = mo.takeRecords().length

    // 2. Cloned identical snapshot produces zero DOM mutations.
    for (let i = 0; i < 30; i++) {
      dash.update({
        ...base,
        controller: {
          ...base.controller,
          axes: [...base.controller.axes],
          buttons: base.controller.buttons.map((b) => ({ ...b })),
        },
        viewport: { ...base.viewport },
        webgl2: { ...base.webgl2 },
        frameTiming: { ...base.frameTiming },
        audio: { ...base.audio },
        fullscreen: { ...base.fullscreen },
        errors: [...base.errors],
      })
    }
    const clonedAttrs = mo.takeRecords().length

    // 3. 120 moving stick/trigger/FPS frames keep exact same DOM & SVG nodes.
    for (let i = 0; i < 120; i++) {
      const next: DiagnosticsSnapshot = {
        ...base,
        controller: {
          ...base.controller,
          axes: [Math.sin(i * 0.12), Math.cos(i * 0.12), Math.sin(i * 0.08) * 0.6, Math.cos(i * 0.08) * 0.6],
          buttons: base.controller.buttons.map((btn, idx) =>
            idx === 7
              ? { value: (i % 100) / 100, pressed: (i % 100) > 50, touched: (i % 100) > 0 }
              : btn,
          ),
        },
        frameTiming: {
          status: 'measured',
          samples: 600 + i,
          fps: 45 + (i % 30),
          medianMs: 16.6,
          p95Ms: 18.2,
          stalls: 0,
        },
      }
      dash.update(next)
    }

    await Promise.resolve()
    for (const r of mo.takeRecords()) {
      if (r.type === 'childList') childMutations += r.addedNodes.length + r.removedNodes.length
    }
    mo.disconnect()

    const reportBtnAfter = Array.from(mount.querySelectorAll('button')).find((b) => b.textContent === 'Report')
    const retained = {
      sameRefAttrs,
      clonedAttrs,
      childMutations,
      sameControllerSvg: mount.querySelector('.controller-svg') === controllerSvg,
      sameTimingDial: mount.querySelector('.timing-dial') === timingDial,
      sameStickKnob: mount.querySelector('.pad-stick-knob') === stickKnob,
      sameTriggerFill: mount.querySelector('.pad-trigger-fill') === triggerFill,
      sameReportBtn: reportBtnAfter === reportBtn,
      knobTransform: stickKnob?.getAttribute('transform') ?? '',
      axisTransform: axisFill?.style.transform ?? '',
      destroyed: false,
    }

    dash.destroy()
    retained.destroyed = !rootConnected(mount)
    return retained

    function rootConnected(el: HTMLElement): boolean {
      return el.querySelector('.diagnostics-app') !== null
    }
  })

  expect(result.sameRefAttrs).toBe(0)
  expect(result.clonedAttrs).toBe(0)
  expect(result.childMutations).toBe(0)
  expect(result.sameControllerSvg).toBe(true)
  expect(result.sameTimingDial).toBe(true)
  expect(result.sameStickKnob).toBe(true)
  expect(result.sameTriggerFill).toBe(true)
  expect(result.sameReportBtn).toBe(true)
  expect(result.knobTransform).toContain('translate(')
  expect(result.axisTransform).toContain('scaleX(')
  expect(result.destroyed).toBe(true)
})

test('preserves focus, selected fixture, safe-frame state, and event listeners during continuous updates', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/diagnostics/?fixture=connected')
  await expect(page.locator('.diagnostics-app')).toBeVisible()
  await page.addScriptTag({ content: bundleScript })

  const fixturesSrc = makeFixtures.toString()
  const result = await page.evaluate((makeFixturesStr) => {
    const { createDiagnosticsDashboard, diagnosticsFixtures } = window.diagOpt
    const makeFx = eval(`(${makeFixturesStr})`) as typeof makeFixtures
    const mount = document.createElement('div')
    document.body.replaceChildren(mount)

    let selectedCalls = 0
    const dash = createDiagnosticsDashboard({
      container: mount,
      snapshot: diagnosticsFixtures.connected,
      meta: { simulated: true, fixtureId: 'connected', fixtureLabel: 'Connected' },
      fixtures: makeFx(diagnosticsFixtures),
      initialSafeFrame: true,
      onSelectFixture: () => {
        selectedCalls++
      },
    })

    const safeBtn = Array.from(mount.querySelectorAll('button')).find((b) => b.textContent === 'Safe Frame')!
    const connectedBtn = mount.querySelector<HTMLButtonElement>('[data-fixture-id="connected"]')!
    const overlay = mount.querySelector<HTMLElement>('.safe-frame-overlay')!

    safeBtn.focus()
    expectActive(safeBtn)

    for (let i = 0; i < 60; i++) {
      dash.update({
        ...diagnosticsFixtures.connected,
        controller: {
          ...diagnosticsFixtures.connected.controller,
          axes: [Math.sin(i * 0.2), -Math.cos(i * 0.2), 0, 0],
        },
        frameTiming: {
          status: 'measured',
          samples: 100 + i,
          fps: 50 + (i % 15),
          medianMs: 16.5,
          p95Ms: 19.0,
          stalls: 0,
        },
      })
    }

    const focusKeptOnSafeBtn = document.activeElement === safeBtn
    const safeFrameStillOn = !overlay.hidden && safeBtn.getAttribute('aria-pressed') === 'true'
    const fixtureStillSelected = connectedBtn.getAttribute('aria-pressed') === 'true' && connectedBtn.classList.contains('is-active')

    // Confirm event listener still works without rebinding.
    connectedBtn.click()
    dash.dispatchNav('safeFrame')
    const safeFrameToggledByNav = overlay.hidden

    // Confirm fixture transitions including returning from error clear alert properly.
    dash.update(diagnosticsFixtures.error, { simulated: true, fixtureId: 'error', fixtureLabel: 'Error' })
    const alertVisibleOnError = !mount.querySelector<HTMLElement>('.error-banner')!.hidden
    dash.update(diagnosticsFixtures.disconnected, { simulated: true, fixtureId: 'disconnected', fixtureLabel: 'Disconnected' })
    const alertHiddenAfterClear = mount.querySelector<HTMLElement>('.error-banner')!.hidden
    dash.update(diagnosticsFixtures.connected, { simulated: true, fixtureId: 'connected', fixtureLabel: 'Connected' })

    dash.destroy()
    return {
      focusKeptOnSafeBtn,
      safeFrameStillOn,
      fixtureStillSelected,
      selectedCalls,
      safeFrameToggledByNav,
      alertVisibleOnError,
      alertHiddenAfterClear,
    }

    function expectActive(el: HTMLElement): void {
      if (document.activeElement !== el) throw new Error('Expected focus on target button')
    }
  }, fixturesSrc)

  expect(result.focusKeptOnSafeBtn).toBe(true)
  expect(result.safeFrameStillOn).toBe(true)
  expect(result.fixtureStillSelected).toBe(true)
  expect(result.selectedCalls).toBe(1)
  expect(result.safeFrameToggledByNav).toBe(true)
  expect(result.alertVisibleOnError).toBe(true)
  expect(result.alertHiddenAfterClear).toBe(true)
})

test('keeps open report dialog stable, scrollable, focused, and freezable under live updates', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 })
  await page.goto('/diagnostics/?fixture=connected')
  await expect(page.locator('.diagnostics-app')).toBeVisible()
  await page.addScriptTag({ content: bundleScript })

  const result = await page.evaluate(async () => {
    const { createDiagnosticsDashboard, diagnosticsFixtures } = window.diagOpt
    const mount = document.createElement('div')
    document.body.replaceChildren(mount)
    const base = diagnosticsFixtures.connected

    const copiedTexts: string[] = []
    const dash = createDiagnosticsDashboard({
      container: mount,
      snapshot: base,
      meta: { simulated: false },
      onCopyReport: (text) => {
        copiedTexts.push(text)
        return true
      },
    })

    const reportBtn = Array.from(mount.querySelectorAll('button')).find((b) => b.textContent === 'Report')!
    reportBtn.focus()
    dash.setReportOpen(true)

    const overlay = mount.querySelector<HTMLElement>('.report-overlay')!
    const sheet = mount.querySelector<HTMLElement>('.report-sheet')!
    const copyBtn = Array.from(sheet.querySelectorAll('button')).find((b) => b.textContent === 'Copy Text')!
    const freezeBtn = Array.from(sheet.querySelectorAll('button')).find((b) => b.textContent === 'Freeze')!
    const pre = sheet.querySelector<HTMLElement>('.report-pre')!
    const feedback = sheet.querySelector<HTMLElement>('.copy-feedback')!
    const subtitle = sheet.querySelector<HTMLElement>('.report-subtitle')!

    // Focus Copy Text, trigger copy, scroll sheet down.
    copyBtn.focus()
    copyBtn.click()
    await Promise.resolve()
    const scrollTarget = 80
    sheet.scrollTop = scrollTarget
    const savedScroll = sheet.scrollTop

    // Send 40 live updates while unfrozen.
    for (let i = 1; i <= 40; i++) {
      dash.update({
        ...base,
        frameTiming: {
          status: 'measured',
          samples: 600 + i,
          fps: 50 + (i % 10),
          medianMs: 16.6,
          p95Ms: 18.0,
          stalls: 0,
        },
      })
    }

    const sameOverlay = mount.querySelector('.report-overlay') === overlay
    const sameSheet = mount.querySelector('.report-sheet') === sheet
    const focusKeptOnCopy = document.activeElement === copyBtn
    const scrollPreserved = sheet.scrollTop === savedScroll
    const feedbackPreserved = feedback.textContent === 'Copied to clipboard.'
    const liveTextUpdated = pre.textContent?.includes('640 samples') ?? false

    // Freeze for photography; further updates must not alter displayed report text.
    freezeBtn.click()
    const frozenText = pre.textContent ?? ''
    const frozenSubtitle = subtitle.textContent ?? ''
    dash.update({
      ...base,
      frameTiming: {
        status: 'measured',
        samples: 999,
        fps: 32,
        medianMs: 31.2,
        p95Ms: 40.0,
        stalls: 5,
      },
    })
    const textStayedFrozen = pre.textContent === frozenText

    // Resume live must catch up immediately to latest snapshot.
    freezeBtn.click()
    const resumedToLatest = pre.textContent?.includes('999 samples') ?? false

    // Close via Escape/back action restores focus to original trigger button.
    dash.dispatchNav('back')
    const restoredFocusToReportBtn = document.activeElement === reportBtn
    const dialogHidden = overlay.hidden

    // Reopening resets freeze to live mode.
    dash.setReportOpen(true)
    const freezeResetOnReopen = freezeBtn.getAttribute('aria-pressed') === 'false'

    dash.destroy()
    return {
      sameOverlay,
      sameSheet,
      focusKeptOnCopy,
      scrollPreserved,
      feedbackPreserved,
      liveTextUpdated,
      frozenSubtitleHasNote: frozenSubtitle.includes('Snapshot frozen for capture'),
      textStayedFrozen,
      resumedToLatest,
      restoredFocusToReportBtn,
      dialogHidden,
      freezeResetOnReopen,
      copiedCount: copiedTexts.length,
    }
  })

  expect(result.sameOverlay).toBe(true)
  expect(result.sameSheet).toBe(true)
  expect(result.focusKeptOnCopy).toBe(true)
  expect(result.scrollPreserved).toBe(true)
  expect(result.feedbackPreserved).toBe(true)
  expect(result.liveTextUpdated).toBe(true)
  expect(result.frozenSubtitleHasNote).toBe(true)
  expect(result.textStayedFrozen).toBe(true)
  expect(result.resumedToLatest).toBe(true)
  expect(result.restoredFocusToReportBtn).toBe(true)
  expect(result.dialogHidden).toBe(true)
  expect(result.freezeResetOnReopen).toBe(true)
  expect(result.copiedCount).toBe(1)
})

test('updates controller SVG mapping labels and timing dial needle in place', async ({ page }) => {
  await page.goto('/diagnostics/?fixture=connected')
  await expect(page.locator('.diagnostics-app')).toBeVisible()
  await page.addScriptTag({ content: bundleScript })

  const result = await page.evaluate(() => {
    const { createControllerSvgView, createTimingDialSvgView, diagnosticsFixtures } = window.diagOpt
    const std = diagnosticsFixtures.connected.controller
    const view = createControllerSvgView(std)
    const rootEl = view.element
    const knob = rootEl.querySelector('.pad-stick-knob')!

    const initialTransform = knob.getAttribute('transform') ?? ''
    const initialHasLeftStick = rootEl.textContent?.includes('LEFT STICK') ?? false

    // Switch to non-standard mapping with centered stick and zero trigger.
    view.update({
      status: 'connected',
      index: 1,
      mapping: '',
      axes: [0, 0, 0.5, -0.5],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    })

    const centeredKnobRemovedTransform = !knob.hasAttribute('transform')
    const switchedToRawLabels = (rootEl.textContent?.includes('A0 / A1') ?? false) && (rootEl.textContent?.includes('B12–B15') ?? false)
    const sameElement = view.element === rootEl

    // Timing dial updates needle transform and hides arc at 0 FPS.
    const dial = createTimingDialSvgView(60, true, 'ok')
    const needle = dial.element.querySelector('.dial-needle')!
    const fill = dial.element.querySelector('.dial-fill')!
    const degAt60 = needle.getAttribute('transform') ?? ''

    dial.update(0, true, 'warn')
    const fillHiddenAtZero = fill.getAttribute('display') === 'none'

    dial.update(null, false, 'pending')
    const needleHiddenUnmeasured = needle.getAttribute('display') === 'none'

    return {
      initialTransform,
      initialHasLeftStick,
      centeredKnobRemovedTransform,
      switchedToRawLabels,
      sameElement,
      degAt60,
      fillHiddenAtZero,
      needleHiddenUnmeasured,
    }
  })

  expect(result.initialTransform).toContain('translate(')
  expect(result.initialHasLeftStick).toBe(true)
  expect(result.centeredKnobRemovedTransform).toBe(true)
  expect(result.switchedToRawLabels).toBe(true)
  expect(result.sameElement).toBe(true)
  expect(result.degAt60).toContain('rotate(90 ')
  expect(result.fillHiddenAtZero).toBe(true)
  expect(result.needleHiddenUnmeasured).toBe(true)
})

for (const vp of [
  { width: 640, height: 360, label: 'compact-640x360', tvSafe: false },
  { width: 854, height: 480, label: 'fwvga-854x480', tvSafe: false },
  { width: 844, height: 390, label: 'phone-844x390', tvSafe: false },
  { width: 915, height: 412, label: 'phone-915x412', tvSafe: false },
  { width: 1024, height: 768, label: 'tablet-1024x768', tvSafe: false },
  { width: 1133, height: 744, label: 'ipad-mini-1133x744', tvSafe: false },
  { width: 1280, height: 720, label: 'tv-1280x720', tvSafe: true },
  { width: 1920, height: 1080, label: 'tv-1920x1080', tvSafe: true },
]) {
  test(`readable layout and margins at ${vp.label}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.goto('/diagnostics/?fixture=connected')

    await expect(page.locator('.diag-header')).toBeVisible()
    const metrics = await page.evaluate(() => {
      const app = document.querySelector('.diagnostics-app')!.getBoundingClientRect()
      const header = document.querySelector('.diag-header')!.getBoundingClientRect()
      const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth
      return {
        overflowX,
        vw: window.innerWidth,
        vh: window.innerHeight,
        leftMargin: header.left,
        rightMargin: window.innerWidth - header.right,
        topMargin: header.top,
        appHeight: app.height,
      }
    })

    expect(metrics.overflowX, `horizontal overflow at ${vp.label}`).toBeLessThanOrEqual(1)
    if (vp.tvSafe) {
      expect(metrics.leftMargin).toBeGreaterThanOrEqual(vp.width * 0.044)
      expect(metrics.rightMargin).toBeGreaterThanOrEqual(vp.width * 0.044)
      expect(metrics.topMargin).toBeGreaterThanOrEqual(vp.height * 0.039)
    }

    // Verify open report dialog also stays free of horizontal overflow.
    await page.keyboard.press('r')
    await expect(page.getByRole('dialog', { name: 'Diagnostic Report' })).toBeVisible()
    const reportOverflow = await page.evaluate(() => {
      const sheet = document.querySelector('.report-sheet')!
      return sheet.scrollWidth - sheet.clientWidth
    })
    expect(reportOverflow, `report horizontal overflow at ${vp.label}`).toBeLessThanOrEqual(1)
  })
}
