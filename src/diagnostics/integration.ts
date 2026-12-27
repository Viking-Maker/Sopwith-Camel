import { createDiagnosticsDashboard } from '../ui/diagnostics/dashboard'
import { createPadNavigation } from './gamepad-nav'
import { startDiagnostics } from './live'
import type { DiagnosticsSnapshot } from './snapshot'
import './integration.css'

async function toggleFullscreen() {
  const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }
  const root = doc.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }
  if (doc.fullscreenElement) await doc.exitFullscreen()
  else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.()
  else if (root.requestFullscreen) await root.requestFullscreen()
  else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen()
  else throw new Error('Fullscreen unavailable')
}

function mount() {
  const nav = createPadNavigation()
  const session = startDiagnostics(publish)
  const params = new URLSearchParams(location.search)
  const dashboard = createDiagnosticsDashboard({
    container: document.getElementById('diagnostics-root')!,
    snapshot: session.snapshot,
    initialSafeFrame: params.get('safeframe') === '1',
    onCopyReport: async text => {
      if (!navigator.clipboard) return false
      await navigator.clipboard.writeText(text)
      return true
    },
  })
  const root = dashboard.element
  const toolbar = root.querySelector('nav')!
  const controls = document.createElement('div')
  controls.className = 'live-controls'
  toolbar.prepend(controls)
  const feedback = document.createElement('div')
  feedback.className = 'live-feedback'
  feedback.setAttribute('role', 'status')
  feedback.textContent = 'Live diagnostics · Press a controller button to connect.'
  toolbar.after(feedback)
  const hint = document.createElement('p')
  hint.className = 'live-hint'
  hint.textContent = 'Left stick or D-pad to move · Right stick to scroll · A to select · B to close report'
  feedback.after(hint)
  const canvas = session.canvas
  if (canvas) {
    canvas.hidden = true
    canvas.className = 'live-benchmark'
    canvas.setAttribute('aria-label', 'WebGL 2 benchmark')
    feedback.after(canvas)
  }

  function button(label: string, run: () => void) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'brass-btn'
    item.dataset.navItem = ''
    item.textContent = label
    item.addEventListener('click', run)
    controls.append(item)
    return item
  }

  const benchmark = button('Start graphics benchmark', () => {
    session.startBenchmark()
    if (canvas) canvas.hidden = false
    feedback.textContent = 'Measuring graphics performance…'
  })
  const audio = button('Test audio', () => {
    feedback.textContent = 'Listen for a tone. If silent, tap Test audio to allow playback.'
    void session.testAudio()
  })
  const fullscreen = button('Fullscreen', async () => {
    try {
      await toggleFullscreen()
      feedback.textContent = 'Fullscreen mode changed.'
    } catch {
      feedback.textContent = 'Fullscreen blocked. Try tapping the fullscreen button.'
    }
  })
  let reportUrl: string | undefined
  button('Export report', () => {
    try {
      if (reportUrl) URL.revokeObjectURL(reportUrl)
      reportUrl = URL.createObjectURL(new Blob([session.exportReport()], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = reportUrl
      link.download = 'sopwith-diagnostics.json'
      link.click()
      feedback.textContent = 'JSON download requested. If blocked, open Report to copy the results.'
    } catch {
      feedback.textContent = 'Download unavailable. Open Report to copy the results.'
    }
  })
  button('Restart diagnostics', () => {
    dispose()
    cleanup = mount()
  })
  const home = button('Home', () => location.assign('/'))

  function capabilities(value: DiagnosticsSnapshot) {
    benchmark.disabled = value.webgl2.status !== 'available'
    audio.disabled = value.audio.status === 'unsupported'
    fullscreen.disabled = !['active', 'windowed'].includes(value.fullscreen.status)
    const label = value.fullscreen.status === 'active' ? 'Exit fullscreen' : 'Fullscreen'
    if (fullscreen.textContent !== label) fullscreen.textContent = label
    if (canvas && (benchmark.disabled || value.frameTiming.status !== 'pending')) {
      if (!canvas.hidden) {
        feedback.textContent = value.frameTiming.status === 'measured'
          ? `Benchmark complete · ${value.frameTiming.fps} FPS`
          : 'Benchmark interrupted. Retry when WebGL 2 is available.'
      }
      canvas.hidden = true
    }
  }
  capabilities(session.snapshot)
  const firstEnabled = () => toolbar.querySelector<HTMLButtonElement>('button:enabled') ?? home
  firstEnabled().focus({ preventScroll: true })

  // The dashboard rebuilds its dialog on update. Freeze the report for reading
  // and keep spatial navigation inside it until the existing toolbar is active.
  const observer = new MutationObserver(() => {
    for (const item of toolbar.querySelectorAll('button')) {
      item.toggleAttribute('data-nav-item', !toolbar.hasAttribute('inert'))
    }
  })
  observer.observe(toolbar, { attributes: true, attributeFilter: ['inert'] })
  if (params.get('report') === '1') dashboard.setReportOpen(true)

  let lastPoll = 0
  let lastRender = 0
  let previous = ''
  let disposed = false
  function publish(snapshot: DiagnosticsSnapshot) {
    const now = performance.now()
    if (document.hidden) return
    const pad = snapshot.controller
    const elapsed = Math.min(now - lastPoll, 50)
    lastPoll = now
    if (pad.status === 'connected' && pad.mapping === 'standard') {
      const scroll = pad.axes[3] ?? 0
      if (Math.abs(scroll) > 0.3) {
        const surface = root.querySelector('.report-sheet') ?? window
        surface.scrollBy(0, scroll * elapsed * 0.8)
      }
    }
    const action = nav.sample(pad, now)
    if (action) {
      if (!root.contains(document.activeElement) && !toolbar.hasAttribute('inert')) firstEnabled().focus()
      if (action === 'confirm') document.activeElement?.scrollIntoView({ block: 'nearest' })
      dashboard.dispatchNav(action)
    }
    if (disposed || toolbar.hasAttribute('inert') || now - lastRender < 100) return
    lastRender = now
    const key = JSON.stringify(snapshot)
    if (previous === key) return
    previous = key
    capabilities(snapshot)
    dashboard.update(snapshot)
  }

  window.addEventListener('blur', nav.reset)
  window.addEventListener('gamepaddisconnected', nav.reset)
  document.addEventListener('visibilitychange', nav.reset)
  function dispose() {
    disposed = true
    observer.disconnect()
    window.removeEventListener('blur', nav.reset)
    window.removeEventListener('gamepaddisconnected', nav.reset)
    document.removeEventListener('visibilitychange', nav.reset)
    if (reportUrl) URL.revokeObjectURL(reportUrl)
    session.dispose()
    dashboard.destroy()
  }
  return dispose
}

let cleanup = mount()
window.addEventListener('pagehide', () => cleanup())
window.addEventListener('pageshow', event => {
  if (event.persisted) cleanup = mount()
})
