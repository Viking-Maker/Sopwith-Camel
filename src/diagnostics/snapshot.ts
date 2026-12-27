// Plain values only. A snapshot must remain usable after a device disconnects.
type Unavailable =
  | { readonly status: 'pending' }
  | { readonly status: 'unsupported' | 'error'; readonly reason: string }

export type Controller = Unavailable | { readonly status: 'disconnected' } | {
  readonly status: 'connected'
  readonly index: number
  readonly mapping: 'standard' | 'xr-standard' | ''
  readonly axes: readonly number[]
  readonly buttons: readonly Readonly<{
    pressed: boolean
    touched: boolean
    value: number
  }>[]
}

export type FrameTiming = Unavailable | {
  readonly status: 'measured'
  readonly samples: number
  readonly fps: number
  readonly medianMs: number
  readonly p95Ms: number
  readonly stalls: number
}

export interface DiagnosticsSnapshot {
  readonly buildId: string
  readonly controller: Controller
  readonly viewport: {
    readonly width: number
    readonly height: number
    readonly pixelRatio: number
  }
  readonly webgl2: Unavailable | { readonly status: 'available' | 'lost' }
  readonly frameTiming: FrameTiming
  readonly audio: Unavailable | { readonly status: 'locked' | 'running' | 'suspended' }
  readonly fullscreen: Unavailable | { readonly status: 'windowed' | 'active' }
  readonly errors: readonly Readonly<{
    source: 'controller' | 'webgl2' | 'frameTiming' | 'audio' | 'fullscreen' | 'app'
    message: string
  }>[]
}

type Reading = DiagnosticsSnapshot['controller' | 'webgl2' | 'frameTiming' | 'audio' | 'fullscreen']

// A01 can render this as text even when graphics initialization fails.
export function statusText(reading: Reading): string {
  switch (reading.status) {
    case 'unsupported': return `Unsupported — ${reading.reason}`
    case 'error': return `Error — ${reading.reason}`
    case 'pending': return 'Waiting for data'
    case 'lost': return 'Graphics context lost'
    case 'locked': return 'Audio needs activation'
    case 'measured': return `${reading.fps} FPS`
    default: return reading.status.charAt(0).toUpperCase() + reading.status.slice(1)
  }
}
