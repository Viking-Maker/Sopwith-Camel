import type { DiagnosticsSnapshot } from '../snapshot'
import { Benchmark } from './benchmark'
import { AudioProbe, fullscreenState, pollController } from './devices'

declare const __BUILD_ID__: string

function createBenchmark() {
  try {
    return new Benchmark(document.createElement('canvas'))
  } catch {
    return undefined
  }
}

/** One session per diagnostics screen. The caller owns presentation and user gestures. */
export function startDiagnostics(publish: (snapshot: DiagnosticsSnapshot) => void) {
  const benchmark = createBenchmark()
  const audio = new AudioProbe()
  let stopped = false
  let request = 0

  function read() {
    const { controller, xbox } = pollController(navigator)
    const readings = {
      controller,
      audio: audio.read(),
      fullscreen: fullscreenState(document),
      webgl2: benchmark?.webgl2 ?? { status: 'error', reason: 'Canvas unavailable.' } as const,
      frameTiming: benchmark?.timing ?? { status: 'unsupported', reason: 'Benchmark needs a canvas.' } as const,
    }
    const errors: DiagnosticsSnapshot['errors'][number][] = []
    for (const source of ['controller', 'audio', 'fullscreen', 'webgl2', 'frameTiming'] as const) {
      const reading = readings[source]
      if (reading.status === 'error') errors.push({ source, message: reading.reason })
      if (reading.status === 'lost') errors.push({ source, message: 'Graphics context lost.' })
    }
    const snapshot: DiagnosticsSnapshot = {
      buildId: __BUILD_ID__,
      viewport: { width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio || 1 },
      ...readings,
      errors,
    }
    return { snapshot, xbox }
  }

  let latest = read()

  function tick(now: number) {
    if (stopped) return
    benchmark?.tick(now, document.hidden)
    request = requestAnimationFrame(tick)
    latest = read()
    publish(latest.snapshot)
  }

  function visibilityChanged() {
    if (document.hidden) benchmark?.pause()
  }

  document.addEventListener('visibilitychange', visibilityChanged)
  request = requestAnimationFrame(tick)

  return {
    canvas: benchmark?.canvas,
    get snapshot() { return latest.snapshot },
    get xboxLike() { return latest.xbox },
    startBenchmark() {
      if (!stopped) benchmark?.start()
    },
    testAudio: () => audio.test(),
    exportReport() {
      // Only serialize known measurements. Exclude arbitrary error text, IDs and input values.
      const { snapshot, xbox } = latest
      const { controller, viewport, frameTiming } = snapshot
      return JSON.stringify({
        buildId: snapshot.buildId,
        viewport,
        resolution: {
          width: Math.round(viewport.width * viewport.pixelRatio),
          height: Math.round(viewport.height * viewport.pixelRatio),
        },
        controller: controller.status === 'connected' ? {
          status: controller.status, mapping: controller.mapping, xboxLike: xbox,
          axes: controller.axes.length, buttons: controller.buttons.length,
        } : { status: controller.status },
        webgl2: snapshot.webgl2.status,
        benchmark: benchmark?.stats,
        frameTiming: frameTiming.status === 'measured' ? frameTiming : { status: frameTiming.status },
        audio: snapshot.audio.status,
        fullscreen: snapshot.fullscreen.status,
        errors: snapshot.errors.map(error => error.source),
      }, null, 2)
    },
    dispose() {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(request)
      document.removeEventListener('visibilitychange', visibilityChanged)
      audio.dispose()
      benchmark?.dispose()
    },
  }
}
