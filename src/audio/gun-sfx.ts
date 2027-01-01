/**
 * Lightweight, easily replaceable procedural Web Audio sound effects for twin synchronized
 * Vickers .303 machine guns, material-specific ballistic impacts, balloon bursts, and
 * aircraft damage cues.
 *
 * Asset provenance: 100% original procedural Web Audio synthesis (zero external samples,
 * zero runtime AI requests, zero licensing restrictions; generated deterministically in-app).
 * Respects browser audio unlock rules, volume settings, mute, camera mode, voice budgeting,
 * dynamics limiting, and pause/suspend/dispose lifecycle.
 */
import type { DamageComponent } from '../flight/damage.ts'

export type ImpactMaterial = 'canvas' | 'wood' | 'metal' | 'neutral'
export type AudioCameraMode = 'chase' | 'cockpit'

export interface ImpactAudioOptions {
  /** Physical material struck; derive from DamageComponent via classifyImpactMaterial(). */
  material: ImpactMaterial
  /** True when the round struck the player's or currently observed aircraft. */
  onPlayer: boolean
  /** World distance from listener camera in meters (ignored when onPlayer is true). */
  distanceMeters?: number
  /** Stereo pan in [-1, 1] relative to the listener camera. */
  pan?: number
  /** Optional stable hit key (e.g. "projectileId:targetId") to prevent duplicate playback. */
  hitKey?: string
  /** Optional override for camera perspective ('chase' | 'cockpit'). */
  cameraMode?: AudioCameraMode
  /** Optional target identifier for per-target burst spacing. */
  targetId?: string
  /** Optional deterministic seed (e.g. projectileId) for subtle pitch/filter variation. */
  seed?: number
  /** True when this hit destroyed a practice balloon or target. */
  destroyed?: boolean
}

export interface GunAudioStats {
  readonly activeVoices: number
  readonly peakConcurrentVoices: number
  readonly maxConcurrentVoices: number
  readonly totalVoicesPlayed: number
  readonly droppedVoices: number
  readonly dedupedHits: number
  readonly impactsByMaterial: Readonly<Record<ImpactMaterial, number>>
  readonly playerImpacts: number
  readonly distantImpacts: number
  readonly cameraMode: AudioCameraMode
  readonly hasLimiter: boolean
}

export interface GunAudioController {
  unlock(): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  setCameraMode(mode: AudioCameraMode): void
  playShot(gun: 'left' | 'right', tracer: boolean): void
  playEnemyShot(gun: 'left' | 'right', tracer: boolean, distanceMeters: number, pan?: number, id?: string): void
  playImpact(options: ImpactAudioOptions): void
  playTargetHit(destroyed: boolean, distanceMeters?: number, pan?: number, hitKey?: string): void
  playIncomingHit(material?: ImpactMaterial, hitKey?: string): void
  playNearMiss(distanceMeters: number): void
  playWoodFabricDamage(material?: ImpactMaterial, hitKey?: string): void
  playEngineSputter(severity: number): void
  playFireCrackle(): void
  playStructuralFailure(distanceMeters?: number, pan?: number): void
  playGroundImpact(): void
  playOverheat(): void
  updateEnemyEngine(distanceMeters: number, speedMps: number, active: boolean, pan?: number, id?: string): void
  resetEngines(): void
  getStats(): GunAudioStats
  resetStats(): void
  suspend(): void
  resume(): void
  dispose(): void
}

/** Max audible distance (meters) for bullet impacts on other aircraft. */
export const MAX_IMPACT_DISTANCE_METERS = 420
/** Max concurrent one-shot voices before low-priority distant sounds are skipped. */
export const MAX_CONCURRENT_VOICES = 16
const MAX_RECENT_HIT_KEYS = 64
const MIN_TARGET_HIT_GAP_SECONDS = 0.024

/**
 * Map a simulation DamageComponent to its primary physical WWI airframe material.
 * Unknown or missing components safely return the neutral fallback.
 */
export function classifyImpactMaterial(component?: DamageComponent | string | null): ImpactMaterial {
  switch (component) {
    case 'leftWing':
    case 'rightWing':
    case 'tail':
      return 'canvas'
    case 'structure':
    case 'pilot':
      return 'wood'
    case 'engine':
    case 'guns':
    case 'fuel':
      return 'metal'
    default:
      return 'neutral'
  }
}

/**
 * Compute smooth inverse distance attenuation for distant impacts so they remain
 * legible near dogfight range (50–150 m) without competing with the player's own guns.
 */
export function impactDistanceAttenuation(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 1
  if (distanceMeters >= MAX_IMPACT_DISTANCE_METERS) return 0
  const linear = Math.max(0, 1 - distanceMeters / MAX_IMPACT_DISTANCE_METERS)
  return Math.pow(linear, 1.65)
}

/** Deterministic pseudo-random unit float in [0, 1) from an integer seed. */
function hashUnit(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
  x = (x ^ (x >>> 16)) >>> 0
  return x / 4294967296
}

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0
  return Math.max(-1, Math.min(1, pan))
}

export function createGunAudio(initialVolume = 0.5): GunAudioController {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let sfxBus: GainNode | null = null
  let limiter: DynamicsCompressorNode | null = null
  let noiseBuffer: AudioBuffer | null = null
  const engines = new Map<string, ReturnType<typeof createEngine>>()
  let volume = Math.max(0, Math.min(1, initialVolume))
  let muted = false
  let disposed = false
  let cameraMode: AudioCameraMode = 'chase'

  let lastShotAudioTime = -1
  const lastEnemyShot = new Map<string, number>()
  const lastTargetHit = new Map<string, number>()
  let lastNearMissTime = -1

  // Bounded dedupe window to prevent repeated playback of a single hit event
  const recentHitKeys = new Set<string>()
  const hitKeyQueue: string[] = []
  let hitCounter = 0

  // Voice tracking for clipping prevention and repeatable comparisons
  let activeVoices = 0
  let peakConcurrentVoices = 0
  let totalVoicesPlayed = 0
  let droppedVoices = 0
  let dedupedHits = 0
  let playerImpacts = 0
  let distantImpacts = 0
  const impactsByMaterial: Record<ImpactMaterial, number> = {
    canvas: 0,
    wood: 0,
    metal: 0,
    neutral: 0,
  }

  function trackVoice(audio: AudioContext, durationSeconds: number, highPriority: boolean): boolean {
    if (activeVoices >= MAX_CONCURRENT_VOICES && !highPriority) {
      droppedVoices++
      return false
    }
    activeVoices++
    totalVoicesPlayed++
    if (activeVoices > peakConcurrentVoices) peakConcurrentVoices = activeVoices
    const releaseMs = Math.max(20, Math.ceil((durationSeconds + 0.025) * 1000))
    const timer = setTimeout(() => {
      activeVoices = Math.max(0, activeVoices - 1)
    }, releaseMs)
    // Never keep Node test runners alive waiting for voice release timers
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref?: () => void }).unref?.()
    }
    // Reference audio.currentTime to keep signature clear
    void audio.currentTime
    return true
  }

  function rememberHitKey(hitKey?: string): boolean {
    if (!hitKey) return false
    if (recentHitKeys.has(hitKey)) {
      dedupedHits++
      return true
    }
    recentHitKeys.add(hitKey)
    hitKeyQueue.push(hitKey)
    if (hitKeyQueue.length > MAX_RECENT_HIT_KEYS) {
      const oldest = hitKeyQueue.shift()
      if (oldest !== undefined) recentHitKeys.delete(oldest)
    }
    return false
  }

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

        sfxBus = ctx.createGain()
        sfxBus.gain.value = 1
        // Soft dynamics limiter prevents digital clipping during sustained bursts and 2v2 crossfire
        if (typeof ctx.createDynamicsCompressor === 'function') {
          limiter = ctx.createDynamicsCompressor()
          limiter.threshold.value = -6
          limiter.knee.value = 10
          limiter.ratio.value = 6
          limiter.attack.value = 0.003
          limiter.release.value = 0.09
          sfxBus.connect(limiter)
          limiter.connect(masterGain)
        } else {
          limiter = null
          sfxBus.connect(masterGain)
        }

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
        sfxBus = null
        limiter = null
        noiseBuffer = null
        return null
      }
    }
    return ctx
  }

  function getOutputNode(): GainNode | null {
    return sfxBus ?? masterGain
  }

  function createEngine(audio: AudioContext, destination: AudioNode) {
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

  function connectSpatial(
    audio: AudioContext,
    source: AudioNode,
    destination: AudioNode,
    pan: number,
  ): void {
    const safePan = clampPan(pan)
    if (Math.abs(safePan) > 0.01 && typeof audio.createStereoPanner === 'function') {
      const stereo = audio.createStereoPanner()
      stereo.pan.value = safePan
      source.connect(stereo)
      stereo.connect(destination)
    } else {
      source.connect(destination)
    }
  }

  function syncGain(): void {
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.015)
    }
  }

  function playNoiseBurst(
    audio: AudioContext,
    dest: AudioNode,
    buffer: AudioBuffer,
    opts: {
      start: number
      offset: number
      duration: number
      filterType: BiquadFilterType
      freqStart: number
      freqEnd?: number
      q: number
      peakGain: number
      attack?: number
      distanceLpFreq?: number
      pan?: number
    },
  ): void {
    const src = audio.createBufferSource()
    src.buffer = buffer
    const filter = audio.createBiquadFilter()
    filter.type = opts.filterType
    filter.frequency.setValueAtTime(Math.max(80, opts.freqStart), opts.start)
    if (opts.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, opts.freqEnd), opts.start + opts.duration)
    }
    filter.Q.value = opts.q

    const env = audio.createGain()
    const attack = opts.attack ?? 0.004
    env.gain.setValueAtTime(0.0001, opts.start)
    env.gain.linearRampToValueAtTime(Math.max(0.001, opts.peakGain), opts.start + attack)
    env.gain.exponentialRampToValueAtTime(0.0008, opts.start + opts.duration)

    src.connect(filter)
    let tail: AudioNode = filter
    if (opts.distanceLpFreq !== undefined) {
      const lp = audio.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = Math.max(250, opts.distanceLpFreq)
      tail.connect(lp)
      tail = lp
    }
    tail.connect(env)
    connectSpatial(audio, env, dest, opts.pan ?? 0)
    src.start(opts.start, opts.offset, opts.duration + 0.012)
  }

  function playToneBurst(
    audio: AudioContext,
    dest: AudioNode,
    opts: {
      start: number
      duration: number
      type: OscillatorType
      freqStart: number
      freqEnd: number
      peakGain: number
      pan?: number
    },
  ): void {
    const osc = audio.createOscillator()
    osc.type = opts.type
    osc.frequency.setValueAtTime(Math.max(30, opts.freqStart), opts.start)
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, opts.freqEnd), opts.start + opts.duration)

    const env = audio.createGain()
    env.gain.setValueAtTime(Math.max(0.001, opts.peakGain), opts.start)
    env.gain.exponentialRampToValueAtTime(0.0008, opts.start + opts.duration)

    osc.connect(env)
    connectSpatial(audio, env, dest, opts.pan ?? 0)
    osc.start(opts.start)
    osc.stop(opts.start + opts.duration + 0.008)
  }

  function playImpactInternal(options: ImpactAudioOptions): void {
    if (muted || volume <= 0.001) return

    const onPlayer = options.onPlayer
    const dist = onPlayer ? 0 : Math.max(0, options.distanceMeters ?? 120)
    if (!onPlayer && dist >= MAX_IMPACT_DISTANCE_METERS) return

    const audio = ensureContext()
    const out = getOutputNode()
    if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
    if (rememberHitKey(options.hitKey)) return

    const targetKey = options.targetId ?? (onPlayer ? 'player' : 'enemy')
    const now = audio.currentTime
    const prevTime = lastTargetHit.get(targetKey) ?? -1
    if (now - prevTime < MIN_TARGET_HIT_GAP_SECONDS && !options.destroyed) {
      dedupedHits++
      return
    }
    lastTargetHit.set(targetKey, now)

    const effectiveCamera = options.cameraMode ?? cameraMode
    const atten = onPlayer ? 1 : impactDistanceAttenuation(dist)
    // Cockpit encloses the listener: slightly firmer own-airframe thump, softer exterior distant hits
    const cameraScale = onPlayer
      ? effectiveCamera === 'cockpit' ? 1.12 : 1.0
      : effectiveCamera === 'cockpit' ? 0.85 : 1.0
    const gainScale = atten * cameraScale
    if (!onPlayer && gainScale < 0.008) return

    const durEstimate = options.destroyed ? 0.38 : options.material === 'metal' ? 0.095 : 0.08
    if (!trackVoice(audio, durEstimate, onPlayer)) return

    hitCounter++
    const seed = options.seed ?? hitCounter
    const r1 = hashUnit(seed * 31 + hitCounter * 7)
    const r2 = hashUnit(seed * 53 + 17)
    const r3 = hashUnit(seed * 97 + 41)
    const pitchVar = 0.92 + r1 * 0.16 // ±8%
    const gainVar = 0.88 + r2 * 0.24 // ±12%
    const noiseOffset = 0.02 + r3 * 0.44

    // Atmospheric high-frequency darkening with distance (and slightly darker inside cockpit)
    const distanceLpFreq = onPlayer
      ? undefined
      : Math.max(950, (effectiveCamera === 'cockpit' ? 3800 : 4800) - dist * 8.5)
    const pan = onPlayer ? 0 : clampPan(options.pan ?? 0)
    const mat = options.material

    impactsByMaterial[mat] += 1
    if (onPlayer) playerImpacts += 1
    else distantImpacts += 1

    // Special case: popped observation balloon (warm low fabric tear + burst, no arcade beep)
    if (options.destroyed && mat === 'canvas') {
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: noiseOffset,
        duration: 0.34,
        filterType: 'lowpass',
        freqStart: 920 * pitchVar,
        freqEnd: 140,
        q: 1.0,
        peakGain: Math.min(0.42, 0.38 * gainScale * gainVar),
        attack: 0.006,
        distanceLpFreq,
        pan,
      })
      return
    }

    if (mat === 'canvas') {
      // Crisp doped-linen puncture / tear + light drum-skin pop
      const baseGain = (onPlayer ? 0.24 : 0.18) * gainScale * gainVar
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: noiseOffset,
        duration: (onPlayer ? 0.068 : 0.052) * (0.9 + r2 * 0.2),
        filterType: 'bandpass',
        freqStart: (onPlayer ? 1750 : 1950) * pitchVar,
        freqEnd: (onPlayer ? 680 : 860) * pitchVar,
        q: 1.85,
        peakGain: baseGain,
        attack: 0.003,
        distanceLpFreq,
        pan,
      })
      if (onPlayer || atten > 0.22) {
        playToneBurst(audio, out, {
          start: now,
          duration: 0.032,
          type: 'triangle',
          freqStart: (onPlayer ? 148 : 168) * pitchVar,
          freqEnd: 58,
          peakGain: (onPlayer ? 0.16 : 0.05) * gainScale * gainVar,
          pan,
        })
      }
      return
    }

    if (mat === 'wood') {
      // Hollow spruce longeron crack + dry woody body thump
      const baseGain = (onPlayer ? 0.26 : 0.2) * gainScale * gainVar
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: noiseOffset,
        duration: (onPlayer ? 0.075 : 0.058) * (0.9 + r2 * 0.2),
        filterType: 'bandpass',
        freqStart: (onPlayer ? 880 : 1020) * pitchVar,
        freqEnd: (onPlayer ? 420 : 540) * pitchVar,
        q: 2.6,
        peakGain: baseGain,
        attack: 0.0025,
        distanceLpFreq,
        pan,
      })
      playToneBurst(audio, out, {
        start: now,
        duration: onPlayer ? 0.068 : 0.044,
        type: 'triangle',
        freqStart: (onPlayer ? 185 : 230) * pitchVar,
        freqEnd: onPlayer ? 68 : 105,
        peakGain: (onPlayer ? 0.3 : 0.11) * gainScale * gainVar,
        pan,
      })
      return
    }

    if (mat === 'metal') {
      // Rotary cowling / steel breech strike: sharp clang + subtle inharmonic metallic ring
      const baseGain = (onPlayer ? 0.25 : 0.19) * gainScale * gainVar
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: noiseOffset,
        duration: 0.048,
        filterType: 'bandpass',
        freqStart: (onPlayer ? 3100 : 3500) * pitchVar,
        freqEnd: 1800 * pitchVar,
        q: 2.8,
        peakGain: baseGain,
        attack: 0.0018,
        distanceLpFreq,
        pan,
      })
      // Subtle inharmonic partial pair (metallic ping, NOT an arcade confirmation tone)
      playToneBurst(audio, out, {
        start: now,
        duration: onPlayer ? 0.095 : 0.072,
        type: 'triangle',
        freqStart: 1290 * pitchVar,
        freqEnd: 1120 * pitchVar,
        peakGain: (onPlayer ? 0.11 : 0.075) * gainScale * gainVar,
        pan,
      })
      if (onPlayer || atten > 0.18) {
        playToneBurst(audio, out, {
          start: now,
          duration: onPlayer ? 0.078 : 0.056,
          type: 'square',
          freqStart: 2140 * pitchVar,
          freqEnd: 1860 * pitchVar,
          peakGain: (onPlayer ? 0.042 : 0.025) * gainScale * gainVar,
          pan,
        })
      }
      if (onPlayer) {
        playToneBurst(audio, out, {
          start: now,
          duration: 0.06,
          type: 'triangle',
          freqStart: 142 * pitchVar,
          freqEnd: 52,
          peakGain: 0.22 * gainScale * gainVar,
          pan: 0,
        })
      }
      return
    }

    // Neutral fallback: restrained damped thud + soft filtered puff
    playNoiseBurst(audio, out, noiseBuffer, {
      start: now,
      offset: noiseOffset,
      duration: 0.055,
      filterType: 'bandpass',
      freqStart: 1100 * pitchVar,
      freqEnd: 580 * pitchVar,
      q: 1.3,
      peakGain: (onPlayer ? 0.18 : 0.12) * gainScale * gainVar,
      attack: 0.004,
      distanceLpFreq,
      pan,
    })
    if (onPlayer) {
      playToneBurst(audio, out, {
        start: now,
        duration: 0.06,
        type: 'triangle',
        freqStart: 138 * pitchVar,
        freqEnd: 56,
        peakGain: 0.2 * gainScale * gainVar,
        pan: 0,
      })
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
    setCameraMode(mode: AudioCameraMode) {
      cameraMode = mode
    },
    playShot(gun: 'left' | 'right', tracer: boolean) {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
      if (!trackVoice(audio, 0.065, true)) return

      const now = audio.currentTime
      // Prevent simultaneous left+right pair from double-clipping on the exact same sample
      const start = Math.max(now, lastShotAudioTime + 0.012)
      lastShotAudioTime = start

      // 1. Crisp bandpass propellant crack (preserved approved Xbox mix level)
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
      env.connect(out)
      src.start(start, gun === 'left' ? 0.02 : 0.14, 0.065)

      // 2. Short mechanical breech thump
      const osc = audio.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(gun === 'left' ? 165 : 178, start)
      osc.frequency.exponentialRampToValueAtTime(64, start + 0.042)

      const thumpEnv = audio.createGain()
      thumpEnv.gain.setValueAtTime(0.33, start)
      thumpEnv.gain.exponentialRampToValueAtTime(0.001, start + 0.045)

      osc.connect(thumpEnv)
      thumpEnv.connect(out)
      osc.start(start)
      osc.stop(start + 0.05)
    },
    playEnemyShot(gun: 'left' | 'right', tracer: boolean, distanceMeters: number, pan = 0, id = 'dr1-1') {
      if (muted || volume <= 0.001) return
      if (distanceMeters > 700) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return

      const atten = Math.max(0.04, 1 - distanceMeters / 700)
      const gainScale = atten * atten * 0.24
      if (gainScale < 0.008) return
      if (!trackVoice(audio, 0.08, false)) return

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
      connectSpatial(audio, env, out, pan)
      src.start(start, gun === 'left' ? 0.22 : 0.34, 0.08)
    },
    playImpact(options: ImpactAudioOptions) {
      playImpactInternal(options)
    },
    playTargetHit(destroyed: boolean, distanceMeters = 90, pan = 0, hitKey?: string) {
      // Realistic doped-canvas balloon puncture/burst instead of arcade sine confirmation tick
      playImpactInternal({
        material: 'canvas',
        onPlayer: false,
        distanceMeters,
        pan,
        hitKey,
        targetId: 'balloon',
        destroyed,
      })
    },
    playIncomingHit(material: ImpactMaterial = 'neutral', hitKey?: string) {
      playImpactInternal({ material, onPlayer: true, hitKey, targetId: 'player' })
    },
    playWoodFabricDamage(material: ImpactMaterial = 'wood', hitKey?: string) {
      playImpactInternal({ material, onPlayer: true, hitKey, targetId: 'player' })
    },
    playNearMiss(distanceMeters: number) {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return

      const now = audio.currentTime
      if (now - lastNearMissTime < 0.09) return
      if (!trackVoice(audio, 0.1, false)) return
      lastNearMissTime = now
      const prox = Math.max(0.1, 1 - distanceMeters / 16)
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: 0.18,
        duration: 0.095,
        filterType: 'bandpass',
        freqStart: 2400,
        freqEnd: 920,
        q: 3.2,
        peakGain: 0.14 * prox,
        attack: 0.015,
      })
    },
    playEngineSputter(severity: number) {
      if (muted || volume <= 0.001 || severity <= 0.05) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || audio.state !== 'running') return
      if (!trackVoice(audio, 0.1, false)) return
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
      env.connect(out)
      osc.start(now)
      osc.stop(now + 0.11)
    },
    playFireCrackle() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
      if (!trackVoice(audio, 0.24, false)) return
      const now = audio.currentTime
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: 0.22,
        duration: 0.24,
        filterType: 'bandpass',
        freqStart: 620,
        q: 0.7,
        peakGain: 0.14,
        attack: 0.04,
      })
    },
    playStructuralFailure(distanceMeters = 0, pan = 0) {
      if (muted || volume <= 0.001) return
      const atten = distanceMeters <= 0 ? 1 : impactDistanceAttenuation(distanceMeters)
      if (atten < 0.015) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
      if (!trackVoice(audio, 0.42, distanceMeters <= 0)) return
      const now = audio.currentTime
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: 0,
        duration: 0.42,
        filterType: 'lowpass',
        freqStart: 1200,
        freqEnd: 180,
        q: 1.0,
        peakGain: 0.38 * atten,
        attack: 0.005,
        distanceLpFreq: distanceMeters > 0 ? Math.max(800, 3200 - distanceMeters * 5) : undefined,
        pan,
      })
    },
    playGroundImpact() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
      if (!trackVoice(audio, 0.36, true)) return
      const now = audio.currentTime
      playToneBurst(audio, out, {
        start: now,
        duration: 0.28,
        type: 'triangle',
        freqStart: 110,
        freqEnd: 28,
        peakGain: 0.45,
      })
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: 0.02,
        duration: 0.36,
        filterType: 'lowpass',
        freqStart: 520,
        freqEnd: 95,
        q: 1.0,
        peakGain: 0.36,
        attack: 0.005,
      })
    },
    playOverheat() {
      if (muted || volume <= 0.001) return
      const audio = ensureContext()
      const out = getOutputNode()
      if (!audio || !out || !noiseBuffer || audio.state !== 'running') return
      if (!trackVoice(audio, 0.36, true)) return
      const now = audio.currentTime
      // Brief metallic steam/cooling hiss
      playNoiseBurst(audio, out, noiseBuffer, {
        start: now,
        offset: 0.1,
        duration: 0.36,
        filterType: 'highpass',
        freqStart: 2400,
        q: 0.8,
        peakGain: 0.18,
        attack: 0.04,
      })
    },
    updateEnemyEngine(distanceMeters: number, speedMps: number, active: boolean, pan = 0, id = 'dr1-1') {
      const out = getOutputNode()
      if (!ctx || !out || ctx.state !== 'running') return
      let engine = engines.get(id)
      if (!active || muted || volume <= 0.001 || distanceMeters > 450) {
        engine?.engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
        return
      }
      if (!engine) {
        engine = createEngine(ctx, out)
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
      lastTargetHit.clear()
      recentHitKeys.clear()
      hitKeyQueue.length = 0
      lastShotAudioTime = -1
      lastNearMissTime = -1
      activeVoices = 0
    },
    getStats(): GunAudioStats {
      return {
        activeVoices,
        peakConcurrentVoices,
        maxConcurrentVoices: MAX_CONCURRENT_VOICES,
        totalVoicesPlayed,
        droppedVoices,
        dedupedHits,
        impactsByMaterial: { ...impactsByMaterial },
        playerImpacts,
        distantImpacts,
        cameraMode,
        hasLimiter: limiter !== null,
      }
    },
    resetStats() {
      peakConcurrentVoices = activeVoices
      totalVoicesPlayed = 0
      droppedVoices = 0
      dedupedHits = 0
      playerImpacts = 0
      distantImpacts = 0
      impactsByMaterial.canvas = 0
      impactsByMaterial.wood = 0
      impactsByMaterial.metal = 0
      impactsByMaterial.neutral = 0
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
      if (limiter) {
        limiter.disconnect()
        limiter = null
      }
      if (sfxBus) {
        sfxBus.disconnect()
        sfxBus = null
      }
      if (masterGain) {
        masterGain.disconnect()
        masterGain = null
      }
      if (ctx) {
        void ctx.close().catch(() => {})
        ctx = null
      }
      noiseBuffer = null
    },
  }
}
