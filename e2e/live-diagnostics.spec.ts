import { expect, test } from '@playwright/test'
import { build } from 'vite'
import type { startDiagnostics } from '../src/diagnostics/live'
import type { DiagnosticsSnapshot } from '../src/diagnostics/snapshot'

declare global {
  interface Window {
    probes: { startDiagnostics: typeof startDiagnostics }
    session: ReturnType<typeof startDiagnostics>
    latest: DiagnosticsSnapshot
    loss: WEBGL_lose_context
  }
}

// Bundle the isolated C03 entry without adding a dashboard or test hooks to the site.
let script: string
test.beforeAll(async () => {
  const result = await build({
    // Keep this single-entry test bundle independent of the site's multi-page inputs.
    configFile: false,
    define: { __BUILD_ID__: JSON.stringify('diagnostics-e2e') },
    logLevel: 'error',
    build: { write: false, lib: { entry: 'src/diagnostics/live/index.ts', name: 'probes', formats: ['iife'] } },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('Missing diagnostics bundle')
  script = bundle.output[0].code
})

test.use({ launchOptions: {
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--enable-unsafe-swiftshader'],
} })

test.beforeEach(async ({ page }) => {
  // Keep the isolated benchmark independent of the home screen's WebGL renderer.
  await page.route('**/probe-host', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><body></body>',
  }))
  await page.goto('/probe-host')
  await page.addScriptTag({ content: script })
})

test('renders the benchmark, activates audio, resizes and releases the session', async ({ page }) => {
  await page.evaluate(() => {
    window.session = window.probes.startDiagnostics(value => { window.latest = value })
    document.body.append(window.session.canvas!)
    document.addEventListener('click', () => void window.session.testAudio(), { once: true })
    window.session.startBenchmark()
  })
  await page.mouse.click(20, 20)
  await page.setViewportSize({ width: 800, height: 400 })
  await expect.poll(() => page.evaluate(() => window.latest?.audio.status)).toBe('running')
  await expect.poll(() => page.evaluate(() => window.latest.frameTiming.status), { timeout: 20000 }).toBe('measured')
  const report = await page.evaluate(() => JSON.parse(window.session.exportReport()))
  expect(report).toMatchObject({
    viewport: { width: 800, height: 400 },
    webgl2: 'available', benchmark: { width: 640, height: 360, triangles: 768, calls: 1 },
    frameTiming: { samples: 120 }, errors: [],
  })
  expect(report.frameTiming.fps).toBeGreaterThan(0)
  expect(await page.evaluate(async () => {
    const before = window.latest
    window.session.dispose()
    await new Promise(requestAnimationFrame)
    return before === window.latest
  })).toBe(true)
})

test('polls triggers through disconnect and reconnect without exporting identifiers', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      id: 'Xbox private-id', index: 0, mapping: 'standard', connected: true, axes: [-0.5, 0, 0, 1],
      buttons: Array.from({ length: 17 }, (_, i) => ({ value: i === 7 ? 0.725 : 0 })),
    }] })
    window.session = window.probes.startDiagnostics(value => { window.latest = value })
  })
  await expect.poll(() => page.evaluate(() => window.latest?.controller)).toMatchObject({
    status: 'connected', axes: [-0.5, 0, 0, 1],
  })
  const report = await page.evaluate(() => {
    const { controller } = window.latest
    if (controller.status !== 'connected' || controller.buttons[7]?.value !== 0.725) throw Error('Missing RT')
    const json = window.session.exportReport()
    Object.defineProperty(navigator, 'getGamepads', { value: () => [] })
    return json
  })
  expect(report).not.toMatch(/private-id|0\.725|https?:/)
  expect(JSON.parse(report).controller.xboxLike).toBe(true)
  await expect.poll(() => page.evaluate(() => window.latest.controller)).toEqual({ status: 'disconnected' })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{
      index: 1, connected: true, id: 'Generic', mapping: '', axes: [], buttons: [],
    }] })
  })
  await expect.poll(() => page.evaluate(() => window.latest.controller)).toMatchObject({ status: 'connected', index: 1 })
})

test('canvas failure and blocked APIs leave a readable safe report', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'getGamepads', { value: () => { throw Error('private-data') } })
    Object.defineProperty(window, 'AudioContext', { value: undefined })
    HTMLCanvasElement.prototype.getContext = () => { throw Error('private-data') }
    window.session = window.probes.startDiagnostics(value => { window.latest = value })
    window.session.startBenchmark()
    void window.session.testAudio()
  })
  await expect.poll(() => page.evaluate(() => window.latest)).toMatchObject({
    webgl2: { status: 'error' }, controller: { status: 'error' }, audio: { status: 'unsupported' },
  })
  const report = await page.evaluate(() => window.session.exportReport())
  expect(report).not.toContain('private-data')
  expect(JSON.parse(report).errors).toContain('webgl2')
})

test('context loss interrupts timing and restoration allows a fresh run', async ({ page }) => {
  await page.evaluate(() => {
    window.session = window.probes.startDiagnostics(value => { window.latest = value })
    window.session.startBenchmark()
    const gl = window.session.canvas!.getContext('webgl2')!
    window.loss = gl.getExtension('WEBGL_lose_context')!
    window.loss.loseContext()
  })
  await expect.poll(() => page.evaluate(() => window.latest)).toMatchObject({
    webgl2: { status: 'lost' }, frameTiming: { status: 'error' },
  })
  await page.evaluate(() => {
    window.loss.restoreContext()
  })
  await expect.poll(() => page.evaluate(() => window.latest.webgl2.status)).toBe('available')
  await page.evaluate(() => window.session.startBenchmark())
  await expect.poll(() => page.evaluate(() => window.latest.frameTiming.status)).toBe('pending')
})
