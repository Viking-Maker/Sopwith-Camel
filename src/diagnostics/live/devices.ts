import type { Controller, DiagnosticsSnapshot } from '../snapshot'

function clamp(value: number, min: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(1, value)) : 0
}

type Pad = Pick<Gamepad, 'id' | 'index' | 'connected' | 'mapping' | 'axes' | 'buttons'>

export function pollController(source: { getGamepads?: () => (Pad | null)[] }): {
  controller: Controller
  xbox: boolean
} {
  try {
    if (!source.getGamepads) {
      return { controller: { status: 'unsupported', reason: 'Gamepad API unavailable.' }, xbox: false }
    }
    const pads = Array.from(source.getGamepads()).filter((pad): pad is Pad => !!pad?.connected)
    // IDs are browser-dependent. Never infer a brand from standard mapping alone.
    const xbox = pads.find(pad => /xbox|xinput/i.test(pad.id))
    const pad = xbox ?? pads.find(pad => pad.mapping === 'standard') ?? pads[0]
    if (!pad) return { controller: { status: 'disconnected' }, xbox: false }
    return {
      xbox: !!xbox,
      controller: {
        status: 'connected',
        index: pad.index,
        mapping: pad.mapping === 'standard' || pad.mapping === 'xr-standard' ? pad.mapping : '',
        axes: Array.from(pad.axes, axis => clamp(axis, -1)),
        buttons: Array.from(pad.buttons, button => ({
          value: clamp(button.value, 0),
          pressed: !!button.pressed,
          touched: !!button.touched,
        })),
      },
    }
  } catch {
    return { controller: { status: 'error', reason: 'Controller access blocked.' }, xbox: false }
  }
}

export function fullscreenState(doc: Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
}): DiagnosticsSnapshot['fullscreen'] {
  try {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return { status: 'active' }
    if (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) return { status: 'windowed' }
    return { status: 'unsupported', reason: 'Fullscreen unavailable.' }
  } catch {
    return { status: 'error', reason: 'Cannot read fullscreen state.' }
  }
}

export class AudioProbe {
  private context?: AudioContext
  private failed = false
  private disposed = false
  private readonly Context = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext

  read(): DiagnosticsSnapshot['audio'] {
    if (!this.Context) return { status: 'unsupported', reason: 'Web Audio unavailable.' }
    if (this.failed) return { status: 'error', reason: 'Audio test failed. Tap to retry.' }
    if (!this.context) return { status: 'locked' }
    return { status: this.context.state === 'running' ? 'running' : 'suspended' }
  }

  // Call directly inside a user gesture. A blocked resume can remain pending.
  async test() {
    if (!this.Context || this.disposed) return
    this.failed = false
    try {
      const ctx = this.context ??= new this.Context()
      if (ctx.state !== 'running') await ctx.resume()
      if (this.disposed || ctx.state !== 'running') return
      const tone = ctx.createOscillator()
      const gain = ctx.createGain()
      const now = ctx.currentTime
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(0.06, now + 0.02)
      gain.gain.linearRampToValueAtTime(0, now + 0.3)
      tone.connect(gain).connect(ctx.destination)
      tone.onended = () => {
        tone.disconnect()
        gain.disconnect()
      }
      tone.start(now)
      tone.stop(now + 0.31)
    } catch {
      this.failed = true
    }
  }

  dispose() {
    this.disposed = true
    void this.context?.close().catch(() => {})
  }
}
