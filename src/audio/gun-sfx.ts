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
  playEnemyShot(gun: 'left' | 'right', tracer: boolean, distanceMeters: number, pan?: number, id?: string): void
  playTargetHit(destroyed: boolean): void
  playIncomingHit(): void
  playNearMiss(distanceMeters: number): void
  playWoodFabricDamage(): void
  playEngineSputter(severity: number): void
  playFireCrackle(): void
  playStructuralFailure(): void
  playGroundImpact(): void
  playOverheat(): void
  updateEnemyEngine(distanceMeters: number, speedMps: number, active: boolean, pan?: number, id?: string): void
  resetEngines(): void
  suspend(): void
  resume(): void
  dispose(): void
}

export function createGunAudio(initialVolume = 0.5): GunAudioController {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let noiseBuffer: AudioBuffer | null = null
  const engines = new Map<string, ReturnType<typeof createEngine>>()
  let volume = Math.max(0, Math.min(1, initialVolume))
  let muted = false
  let disposed = false
  let lastShotAudioTime = -1
  const lastEnemyShot = new Map<string, number>()
  let lastNearMissTime = -1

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

  function createEngine(audio: AudioContext, destination: GainNode) {
    const engineOsc = audio.createOscillator()
    engineOsc.type = 'sawtooth'
    engineOsc.frequency.value = 82
    const engineFilter = audio.createBiquadFilter()
    engineFilter.type = 'lowpass'
    engineFilter.frequency.value = 260
    engineFilter.Q.value = 2.2
    const engineGain = audio.createGain()
    engineGain.gain.value = 0
    engineOsc.connect(engineFilter)
    engineFilter.connect(engineGain)
    const stereo = audio.createStereoPanner?.()
    engineGain.connect(stereo ?? destination)
    stereo?.connect(destination)
    engineOsc.start()
    return { engineOsc, engineGain, engineFilter, stereo }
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
      env.gain.linearRampToValueAtTime(0.42, start + 0.004)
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
      thumpEnv.gain.setValueAtTime(0.33, start)
      thumpEnv.gain.exponentialRampToValueAtTime(0.001, start + 0.045)

      osc.connect(thumpEnv)
      thumpEnv.connect(masterGain)
      osc.start(start)
      osc.stop(start + 0.05)
    },
    playEnemyShot(gun: 'left' | 'right', tracer: boolean, distanceMeters: number, pan = 0, id = 'dr1-1') {
      if (muted || volume <= 0.001) return
      if (distanceMeters > 700) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const atten = Math.max(0.04, 1 - distanceMeters / 700)
      const gainScale = atten * atten * 0.24
      if (gainScale < 0.008) return

      const now = audio.currentTime
      const start = Math.max(now, (lastEnemyShot.get(id) ?? -1) + 0.018)
      lastEnemyShot.set(id, start)

      // Distinct deeper/harsher LMG 08/15 "Spandau" report attenuated by distance
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = (gun === 'left' ? 760 : 840) + (tracer ? 120 : 0) - Math.min(280, distanceMeters * 0.4)
      filter.Q.value = 1.9

      const env = audio.createGain()
      env.gain.setValueAtTime(0.0001, start)
      env.gain.linearRampToValueAtTime(gainScale, start + 0.005)
      env.gain.exponentialRampToValueAtTime(0.0008, start + 0.072)

      src.connect(filter)
      filter.connect(env)
      const stereo = audio.createStereoPanner?.()
      if (stereo) {
        stereo.pan.value = pan
        stereo.connect(masterGain)
      }
      env.connect(stereo ?? masterGain)
      src.start(start, gun === 'left' ? 0.22 : 0.34, 0.08)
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
    playIncomingHit() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      // Heavy wood/canvas thump + brief snap for incoming round striking the Camel
      const osc = audio.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(155, now)
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.11)
      const oscEnv = audio.createGain()
      oscEnv.gain.setValueAtTime(0.32, now)
      oscEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
      osc.connect(oscEnv)
      oscEnv.connect(masterGain)
      osc.start(now)
      osc.stop(now + 0.125)

      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const bp = audio.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1800
      bp.Q.value = 1.4
      const nEnv = audio.createGain()
      nEnv.gain.setValueAtTime(0.18, now)
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.06)
      src.connect(bp)
      bp.connect(nEnv)
      nEnv.connect(masterGain)
      src.start(now, 0.05, 0.07)
    },
    playNearMiss(distanceMeters: number) {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      if (now - lastNearMissTime < 0.09) return
      lastNearMissTime = now
      const prox = Math.max(0.1, 1 - distanceMeters / 16)
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const bp = audio.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(2400, now)
      bp.frequency.exponentialRampToValueAtTime(920, now + 0.09)
      bp.Q.value = 3.2
      const env = audio.createGain()
      env.gain.setValueAtTime(0.0001, now)
      env.gain.linearRampToValueAtTime(0.14 * prox, now + 0.015)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.095)
      src.connect(bp)
      bp.connect(env)
      env.connect(masterGain)
      src.start(now, 0.18, 0.1)
    },
    playWoodFabricDamage() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return
      const now = audio.currentTime
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const bp = audio.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(1450, now)
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.085)
      bp.Q.value = 1.1
      const env = audio.createGain()
      env.gain.setValueAtTime(0.0001, now)
      env.gain.linearRampToValueAtTime(0.24, now + 0.008)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
      src.connect(bp)
      bp.connect(env)
      env.connect(masterGain)
      src.start(now, 0.08, 0.12)
    },
    playEngineSputter(severity: number) {
      if (muted || volume <= 0.001 || severity <= 0.05) return
      const audio = ensureContext()
      if (!audio || !masterGain || audio.state !== 'running') return
      const now = audio.currentTime
      const osc = audio.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(72 - severity * 18, now)
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.09)
      const lp = audio.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 240
      const env = audio.createGain()
      env.gain.setValueAtTime(0.16 * Math.min(1, severity), now)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.1)
      osc.connect(lp)
      lp.connect(env)
      env.connect(masterGain)
      osc.start(now)
      osc.stop(now + 0.11)
    },
    playFireCrackle() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return
      const now = audio.currentTime
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const bp = audio.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 620
      bp.Q.value = 0.7
      const env = audio.createGain()
      env.gain.setValueAtTime(0.001, now)
      env.gain.linearRampToValueAtTime(0.14, now + 0.04)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
      src.connect(bp)
      bp.connect(env)
      env.connect(masterGain)
      src.start(now, 0.22, 0.25)
    },
    playStructuralFailure() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return
      const now = audio.currentTime
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const lp = audio.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(1200, now)
      lp.frequency.exponentialRampToValueAtTime(180, now + 0.36)
      const env = audio.createGain()
      env.gain.setValueAtTime(0.38, now)
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.42)
      src.connect(lp)
      lp.connect(env)
      env.connect(masterGain)
      src.start(now, 0, 0.44)
    },
    playGroundImpact() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      if (!audio || !masterGain || !noiseBuffer || audio.state !== 'running') return
      const now = audio.currentTime
      const osc = audio.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(110, now)
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.26)
      const oEnv = audio.createGain()
      oEnv.gain.setValueAtTime(0.45, now)
      oEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
      osc.connect(oEnv)
      oEnv.connect(masterGain)
      osc.start(now)
      osc.stop(now + 0.3)

      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const lp = audio.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(520, now)
      lp.frequency.exponentialRampToValueAtTime(95, now + 0.32)
      const nEnv = audio.createGain()
      nEnv.gain.setValueAtTime(0.36, now)
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.36)
      src.connect(lp)
      lp.connect(nEnv)
      nEnv.connect(masterGain)
      src.start(now, 0.02, 0.38)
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
    updateEnemyEngine(distanceMeters: number, speedMps: number, active: boolean, pan = 0, id = 'dr1-1') {
      if (!ctx || !masterGain || ctx.state !== 'running') return
      let engine = engines.get(id)
      if (!active || muted || volume <= 0.001 || distanceMeters > 450) {
        engine?.engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
        return
      }
      if (!engine) {
        engine = createEngine(ctx, masterGain)
        engines.set(id, engine)
      }
      const { engineGain, engineOsc, engineFilter, stereo } = engine
      stereo?.pan.setTargetAtTime(pan, ctx.currentTime, 0.04)
      const prox = Math.max(0, 1 - distanceMeters / 450)
      const level = prox * prox * 0.085
      engineGain.gain.setTargetAtTime(level, ctx.currentTime, 0.06)
      engineOsc.frequency.setTargetAtTime(68 + Math.min(52, speedMps * 0.9), ctx.currentTime, 0.08)
      engineFilter.frequency.setTargetAtTime(180 + prox * 280, ctx.currentTime, 0.08)
    },
    resetEngines() {
      for (const { engineOsc, stereo, engineGain } of engines.values()) {
        engineOsc.stop()
        engineOsc.disconnect()
        stereo?.disconnect()
        engineGain.disconnect()
      }
      engines.clear()
      lastEnemyShot.clear()
      lastShotAudioTime = -1
    },
    suspend() {
      if (ctx) for (const { engineGain } of engines.values()) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03)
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
      this.resetEngines()
      if (ctx) {
        void ctx.close().catch(() => {})
        ctx = null
      }
      masterGain = null
      noiseBuffer = null
    },
  }
}
