/** Clamp an audio gain value safely into [0, 1]. */
function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/** A single lazy, reusable looping track. Caller supplies a user activation. */
export class Music {
  private track?: HTMLAudioElement
  private active = false
  private muted = false
  private volume = 0.35
  private attempt = 0
  private fadeTimer?: ReturnType<typeof setInterval>

  constructor(private url: string, private unavailable: () => void) {}

  private clearFade(): void {
    if (this.fadeTimer !== undefined) {
      clearInterval(this.fadeTimer)
      this.fadeTimer = undefined
    }
  }

  private effectiveVolume(target = this.volume): number {
    return this.muted ? 0 : clampGain(target)
  }

  setVolume(value: number) {
    this.volume = clampGain(value)
    this.clearFade()
    if (this.track) this.track.volume = this.effectiveVolume()
  }

  getVolume(): number {
    return this.volume
  }

  setMuted(muted: boolean) {
    this.muted = muted
    this.clearFade()
    if (this.track) this.track.volume = this.effectiveVolume()
  }

  isMuted(): boolean {
    return this.muted
  }

  isPlaying(): boolean {
    return this.active
  }

  /** Smoothly ramp track gain toward the target volume when timers are available. */
  fadeTo(target: number, durationMs = 450, onComplete?: () => void) {
    const safeTarget = clampGain(target)
    this.clearFade()
    if (!this.track || durationMs <= 0 || this.muted) {
      this.volume = safeTarget
      if (this.track) this.track.volume = this.effectiveVolume(safeTarget)
      onComplete?.()
      return
    }
    const start = this.track.volume
    const end = this.effectiveVolume(safeTarget)
    this.volume = safeTarget
    const steps = Math.max(1, Math.round(durationMs / 30))
    let step = 0
    this.fadeTimer = setInterval(() => {
      step += 1
      const progress = Math.min(1, step / steps)
      if (this.track) {
        this.track.volume = start + (end - start) * progress
      }
      if (progress >= 1) {
        this.clearFade()
        onComplete?.()
      }
    }, Math.max(10, Math.round(durationMs / steps)))
  }

  play(fadeInMs = 0) {
    if (this.active) return
    const id = ++this.attempt
    const fail = () => {
      if (id !== this.attempt || !this.active) return
      this.pause()
      this.unavailable()
    }
    this.active = true
    try {
      const track = this.track ??= new Audio(this.url)
      track.onerror = fail
      track.loop = true
      track.volume = fadeInMs > 0 && !this.muted ? 0 : this.effectiveVolume()
      const promise = track.play()
      if (promise && typeof promise.catch === 'function') {
        void promise.catch(fail)
      }
      if (fadeInMs > 0 && !this.muted) {
        this.fadeTo(this.volume, fadeInMs)
      }
    } catch { fail() }
  }

  pause() {
    this.clearFade()
    this.active = false
    this.track?.pause()
  }

  /** Stop playback and rewind so the next screen entry starts cleanly from the beginning. */
  stop(fadeOutMs = 0) {
    const finish = () => {
      this.pause()
      if (this.track) {
        try {
          this.track.currentTime = 0
        } catch {
          // Ignore seek errors on unloaded media elements.
        }
      }
    }
    if (fadeOutMs > 0 && this.active && this.track && !this.muted) {
      this.clearFade()
      const start = this.track.volume
      const steps = Math.max(1, Math.round(fadeOutMs / 30))
      let step = 0
      this.fadeTimer = setInterval(() => {
        step += 1
        const progress = Math.min(1, step / steps)
        if (this.track) this.track.volume = start * (1 - progress)
        if (progress >= 1) {
          this.clearFade()
          finish()
        }
      }, Math.max(10, Math.round(fadeOutMs / steps)))
      return
    }
    finish()
  }

  /** Release the HTMLAudioElement reference and timers when tearing down a screen. */
  dispose() {
    this.clearFade()
    this.active = false
    if (this.track) {
      this.track.onerror = null
      this.track.pause()
      this.track = undefined
    }
  }
}
