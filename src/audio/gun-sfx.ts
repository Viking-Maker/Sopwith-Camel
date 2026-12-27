/**
 * Lightweight, easily replaceable procedural Web Audio sound effects for twin synchronized
 * Vickers .303 machine guns, target hits, balloon destruction, and gun overheating.
 * Respects browser audio unlock rules, volume settings, and pause/suspend lifecycle.
 */
export interface GunAudioController {
  unlock(): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  playShot(gun: 'left' | 'right', tracer: boolean): void
  playTargetHit(destroyed: boolean): void
  playOverheat(): void
  suspend(): void
  resume(): void
  dispose(): void
}

export function createGunAudio(initialVolume = 0.5): GunAudioController {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let noiseBuffer: AudioBuffer | null = null
  let volume = Math.max(0, Math.min(1, initialVolume))
  let muted = false
  let disposed = false
  let lastShotAudioTime = -1

  function ensureContext(): AudioContext | null {
    if (disposed || typeof window === 'undefined') return null
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null

    if (!ctx) {
      try {
        ctx = new Ctor()
        masterGain = ctx.createGain()
        masterGain.gain.value = muted ? 0 : volume
        masterGain.connect(ctx.destination)

        // Pre-allocate one reusable 0.6s filtered-white-noise buffer (zero per-shot allocations)
        const sampleRate = ctx.sampleRate
        const length = Math.max(1, Math.floor(sampleRate * 0.6))
        noiseBuffer = ctx.createBuffer(1, length, sampleRate)
        const data = noiseBuffer.getChannelData(0)
        let seed = 0x1234abcd
        for (let i = 0; i < length; i++) {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
          data[i] = (seed / 2147483648) - 1
        }
      } catch {
        ctx = null
        masterGain = null
        noiseBuffer = null
        return null
      }
    }
    return ctx
  }

  function syncGain(): void {
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.015)
    }
  }

  return {
    unlock() {
      const audio = ensureContext()
      if (audio && audio.state === 'suspended') {
        void audio.resume().catch(() => {})
      }
    },
    setVolume(v: number) {
      volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5))
      syncGain()
    },
    setMuted(isMuted: boolean) {
      muted = isMuted
      syncGain()
    },
    playShot(gun: 'left' | 'right', tracer: boolean) {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      // Prevent simultaneous left+right pair from double-clipping on the exact same sample
      const start = Math.max(now, lastShotAudioTime + 0.012)
      lastShotAudioTime = start

      // 1. Crisp bandpass propellant crack
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = (gun === 'left' ? 1120 : 1240) + (tracer ? 180 : 0)
      filter.Q.value = 1.6

      const env = audio.createGain()
      env.gain.setValueAtTime(0.0001, start)
      env.gain.linearRampToValueAtTime(0.28, start + 0.004)
      env.gain.exponentialRampToValueAtTime(0.001, start + 0.055)

      src.connect(filter)
      filter.connect(env)
      env.connect(masterGain)
      src.start(start, (gun === 'left' ? 0.02 : 0.14), 0.065)

      // 2. Short mechanical breech thump
      const osc = audio.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(gun === 'left' ? 165 : 178, start)
      osc.frequency.exponentialRampToValueAtTime(64, start + 0.042)

      const thumpEnv = audio.createGain()
      thumpEnv.gain.setValueAtTime(0.22, start)
      thumpEnv.gain.exponentialRampToValueAtTime(0.001, start + 0.045)

      osc.connect(thumpEnv)
      thumpEnv.connect(masterGain)
      osc.start(start)
      osc.stop(start + 0.05)
    },
    playTargetHit(destroyed: boolean) {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      if (destroyed) {
        // Warm low burst + canvas tear when a practice balloon pops
        const src = audio.createBufferSource()
        src.buffer = noiseBuffer
        const lp = audio.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.setValueAtTime(880, now)
        lp.frequency.exponentialRampToValueAtTime(140, now + 0.34)
        const env = audio.createGain()
        env.gain.setValueAtTime(0.42, now)
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.38)
        src.connect(lp)
        lp.connect(env)
        env.connect(masterGain)
        src.start(now, 0, 0.4)
      } else {
        // Crisp wooden/canvas hit confirmation tick
        const osc = audio.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(680, now)
        osc.frequency.exponentialRampToValueAtTime(320, now + 0.048)
        const env = audio.createGain()
        env.gain.setValueAtTime(0.20, now)
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.052)
        osc.connect(env)
        env.connect(masterGain)
        osc.start(now)
        osc.stop(now + 0.055)
      }
    },
    playOverheat() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      // Brief metallic steam/cooling hiss
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const hp = audio.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 2400
      const env = audio.createGain()
      env.gain.setValueAtTime(0.001, now)
      env.gain.linearRampToValueAtTime(0.18, now + 0.04)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.36)
      src.connect(hp)
      hp.connect(env)
      env.connect(masterGain)
      src.start(now, 0.1, 0.38)
    },
    suspend() {
      if (ctx && ctx.state === 'running') {
        void ctx.suspend().catch(() => {})
      }
    },
    resume() {
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (ctx) {
        void ctx.close().catch(() => {})
        ctx = null
      }
      masterGain = null
      noiseBuffer = null
    },
  }
}
