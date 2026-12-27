import { diagnosticsFixtures } from '../../diagnostics/fixtures.ts'
import type { DiagnosticsSnapshot } from '../../diagnostics/snapshot.ts'
import { createDiagnosticsDashboard } from './dashboard.ts'
import type { FixtureOption } from './format.ts'

const fixtureCatalog: readonly FixtureOption[] = [
  {
    id: 'connected',
    label: 'Connected Controller',
    shortLabel: 'Connected',
    description: 'Standard controller with A held, RT at 75% and measured 60 FPS',
    tone: 'ok',
    snapshot: diagnosticsFixtures.connected,
  },
  {
    id: 'disconnected',
    label: 'Disconnected (Phone)',
    shortLabel: 'Disconnected',
    description: 'Landscape phone without controller, pending timing and locked audio',
    tone: 'warn',
    snapshot: diagnosticsFixtures.disconnected,
  },
  {
    id: 'missingWebGL',
    label: 'Missing WebGL 2',
    shortLabel: 'No WebGL',
    description: 'Controller visible while WebGL 2 and benchmark are unavailable',
    tone: 'unsupported',
    snapshot: diagnosticsFixtures.missingWebGL,
  },
  {
    id: 'unsupported',
    label: 'Unsupported Features',
    shortLabel: 'Unsupported',
    description: 'Separate explanations for every unavailable browser capability',
    tone: 'unsupported',
    snapshot: diagnosticsFixtures.unsupported,
  },
  {
    id: 'error',
    label: 'Lost Context Error',
    shortLabel: 'Error',
    description: 'Lost WebGL context, interrupted benchmark and recovery alert',
    tone: 'error',
    snapshot: diagnosticsFixtures.error,
  },
]

function resolveInitialFixture(): FixtureOption {
  const params = new URLSearchParams(window.location.search)
  const requested = params.get('fixture')
  const match = fixtureCatalog.find((item) => item.id === requested)
  return match ?? fixtureCatalog[0]!
}

function updateQueryFixture(id: string): void {
  const url = new URL(window.location.href)
  url.searchParams.set('fixture', id)
  window.history.replaceState({}, '', url)
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    return false
  }
  await navigator.clipboard.writeText(text)
  return true
}

const mount = document.getElementById('diagnostics-root')
if (!mount) throw new Error('Missing #diagnostics-root mount element')

const params = new URLSearchParams(window.location.search)
let activeFixture = resolveInitialFixture()

const dashboard = createDiagnosticsDashboard({
  container: mount,
  snapshot: activeFixture.snapshot as DiagnosticsSnapshot,
  meta: {
    simulated: true,
    fixtureId: activeFixture.id,
    fixtureLabel: activeFixture.label,
  },
  fixtures: fixtureCatalog,
  initialReportOpen: params.get('report') === '1',
  initialSafeFrame: params.get('safeframe') === '1',
  onSelectFixture(fixtureId) {
    const next = fixtureCatalog.find((item) => item.id === fixtureId)
    if (!next) return
    activeFixture = next
    updateQueryFixture(next.id)
    dashboard.update(next.snapshot, {
      simulated: true,
      fixtureId: next.id,
      fixtureLabel: next.label,
    })
  },
  onCopyReport: copyTextSafe,
})
