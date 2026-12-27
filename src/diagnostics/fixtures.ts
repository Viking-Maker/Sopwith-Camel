import type { DiagnosticsSnapshot } from './snapshot'

const connected = {
  buildId: 'v0.0.1 · fixture',
  controller: {
    status: 'connected',
    index: 0,
    mapping: 'standard',
    axes: [0.25, -0.5, 0, 0.1],
    buttons: Array.from({ length: 17 }, (_, index) => {
      // Standard A and a partially squeezed right trigger.
      const value = index === 0 ? 1 : index === 7 ? 0.75 : 0
      return { value, pressed: value > 0.5, touched: value > 0 }
    }),
  },
  viewport: { width: 1280, height: 720, pixelRatio: 1 },
  webgl2: { status: 'available' },
  frameTiming: { status: 'measured', samples: 600, fps: 60, medianMs: 16.6, p95Ms: 18, stalls: 0 },
  audio: { status: 'running' },
  fullscreen: { status: 'active' },
  errors: [],
} as const satisfies DiagnosticsSnapshot

const missingWebGL = {
  ...connected,
  webgl2: { status: 'unsupported', reason: 'WebGL 2 is unavailable.' },
  frameTiming: { status: 'unsupported', reason: 'The benchmark requires WebGL 2.' },
} as const satisfies DiagnosticsSnapshot

export const diagnosticsFixtures = {
  connected,
  disconnected: {
    ...connected,
    controller: { status: 'disconnected' },
    viewport: { width: 844, height: 390, pixelRatio: 3 },
    frameTiming: { status: 'pending' },
    audio: { status: 'locked' },
    fullscreen: { status: 'windowed' },
  },
  missingWebGL,
  unsupported: {
    ...missingWebGL,
    controller: { status: 'unsupported', reason: 'Gamepad API unavailable.' },
    audio: { status: 'unsupported', reason: 'Web Audio unavailable.' },
    fullscreen: { status: 'unsupported', reason: 'Fullscreen API unavailable.' },
  },
  error: {
    ...connected,
    webgl2: { status: 'lost' },
    frameTiming: { status: 'error', reason: 'Benchmark interrupted.' },
    errors: [{ source: 'webgl2', message: 'Graphics context lost. Restart the benchmark.' }],
  },
} as const satisfies Record<string, DiagnosticsSnapshot>
