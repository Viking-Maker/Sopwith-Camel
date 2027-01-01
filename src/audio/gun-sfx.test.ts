import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  classifyImpactMaterial,
  createGunAudio,
  impactDistanceAttenuation,
  MAX_CONCURRENT_VOICES,
  MAX_IMPACT_DISTANCE_METERS,
} from './gun-sfx'

interface RecordedParamCall {
  op: 'set' | 'linear' | 'exp' | 'target'
  value: number
  time: number
}

interface RecordedNode {
  kind: 'gain' | 'filter' | 'osc' | 'bufferSource' | 'panner' | 'compressor'
  type?: string
  frequencyCalls: RecordedParamCall[]
  gainCalls: RecordedParamCall[]
  frequencyValue: number
  gainValue: number
  qValue: number
  panValue: number
  started: boolean
  stopped: boolean
  disconnected: boolean
  connectedTo: RecordedNode[]
  bufferOffset?: number
  bufferDuration?: number
}

class MockAudioParam {
  private _value = 0
  constructor(public calls: RecordedParamCall[]) {}
  get value() { return this._value }
  set value(v: number) { this._value = v }
  setValueAtTime(value: number, time: number) {
    this._value = value
    this.calls.push({ op: 'set', value, time })
  }
  linearRampToValueAtTime(value: number, time: number) {
    this._value = value
    this.calls.push({ op: 'linear', value, time })
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this._value = value
    this.calls.push({ op: 'exp', value, time })
  }
  setTargetAtTime(value: number, time: number) {
    this._value = value
    this.calls.push({ op: 'target', value, time })
  }
}

class MockAudioNode {
  record: RecordedNode
  constructor(kind: RecordedNode['kind']) {
    this.record = {
      kind,
      frequencyCalls: [],
      gainCalls: [],
      frequencyValue: 0,
      gainValue: 0,
      qValue: 0,
      panValue: 0,
      started: false,
      stopped: false,
      disconnected: false,
      connectedTo: [],
    }
  }
  connect(target: unknown) {
    if (target instanceof MockAudioNode) {
      this.record.connectedTo.push(target.record)
    }
    return target
  }
  disconnect() {
    this.record.disconnected = true
  }
}

class MockAudioContext {
  state: AudioContextState = 'running'
  currentTime = 1
  sampleRate = 44100
  destination = new MockAudioNode('gain')
  nodes: RecordedNode[] = []
  suspendedCount = 0
  resumedCount = 0
  closed = false

  createGain() {
    const n = new MockAudioNode('gain')
    const gain = new MockAudioParam(n.record.gainCalls)
    Object.defineProperty(n, 'gain', { value: gain })
    this.nodes.push(n.record)
    return n
  }
  createBiquadFilter() {
    const n = new MockAudioNode('filter')
    const frequency = new MockAudioParam(n.record.frequencyCalls)
    const Q = {
      get value() { return n.record.qValue },
      set value(v: number) { n.record.qValue = v },
    }
    Object.defineProperties(n, {
      frequency: { value: frequency },
      Q: { value: Q },
      type: {
        get() { return n.record.type },
        set(v: string) { n.record.type = v },
      },
    })
    this.nodes.push(n.record)
    return n
  }
  createOscillator() {
    const n = new MockAudioNode('osc')
    const frequency = new MockAudioParam(n.record.frequencyCalls)
    Object.defineProperties(n, {
      frequency: { value: frequency },
      type: {
        get() { return n.record.type },
        set(v: string) { n.record.type = v },
      },
      start: {
        value: () => { n.record.started = true },
      },
      stop: {
        value: () => { n.record.stopped = true },
      },
    })
    this.nodes.push(n.record)
    return n
  }
  createBufferSource() {
    const n = new MockAudioNode('bufferSource')
    Object.defineProperties(n, {
      buffer: { value: null, writable: true },
      start: {
        value: (_when?: number, offset?: number, duration?: number) => {
          n.record.started = true
          n.record.bufferOffset = offset
          n.record.bufferDuration = duration
        },
      },
    })
    this.nodes.push(n.record)
    return n
  }
  createStereoPanner() {
    const n = new MockAudioNode('panner')
    const pan = new MockAudioParam([])
    Object.defineProperty(pan, 'value', {
      get: () => n.record.panValue,
      set: (v: number) => { n.record.panValue = v },
    })
    Object.defineProperty(n, 'pan', { value: pan })
    this.nodes.push(n.record)
    return n
  }
  createDynamicsCompressor() {
    const n = new MockAudioNode('compressor')
    const makeParam = () => ({ value: 0 })
    Object.defineProperties(n, {
      threshold: { value: makeParam() },
      knee: { value: makeParam() },
      ratio: { value: makeParam() },
      attack: { value: makeParam() },
      release: { value: makeParam() },
    })
    this.nodes.push(n.record)
    return n
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length)
    return { getChannelData: () => data }
  }
  suspend() {
    this.suspendedCount++
    this.state = 'suspended'
    return Promise.resolve()
  }
  resume() {
    this.resumedCount++
    this.state = 'running'
    return Promise.resolve()
  }
  close() {
    this.closed = true
    this.state = 'closed'
    return Promise.resolve()
  }
}

let activeCtx: MockAudioContext

beforeEach(() => {
  vi.stubGlobal('window', {
    AudioContext: function () {
      activeCtx = new MockAudioContext()
      return activeCtx
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function peakGainOf(nodes: RecordedNode[]): number {
  let max = 0
  for (const n of nodes) {
    if (n.kind !== 'gain') continue
    for (const c of n.gainCalls) {
      if ((c.op === 'linear' || c.op === 'set') && c.value > max) max = c.value
    }
  }
  return max
}

describe('classifyImpactMaterial', () => {
  it('maps wings and tail to canvas', () => {
    expect(classifyImpactMaterial('leftWing')).toBe('canvas')
    expect(classifyImpactMaterial('rightWing')).toBe('canvas')
    expect(classifyImpactMaterial('tail')).toBe('canvas')
  })

  it('maps fuselage structure and pilot area to wood', () => {
    expect(classifyImpactMaterial('structure')).toBe('wood')
    expect(classifyImpactMaterial('pilot')).toBe('wood')
  })

  it('maps engine, guns, and fuel tank to metal', () => {
    expect(classifyImpactMaterial('engine')).toBe('metal')
    expect(classifyImpactMaterial('guns')).toBe('metal')
    expect(classifyImpactMaterial('fuel')).toBe('metal')
  })

  it('falls back to neutral for unknown or missing components', () => {
    expect(classifyImpactMaterial(undefined)).toBe('neutral')
    expect(classifyImpactMaterial(null)).toBe('neutral')
    expect(classifyImpactMaterial('unknown-section')).toBe('neutral')
  })
})

describe('impactDistanceAttenuation', () => {
  it('is 1 at 0m, decreases monotonically, and reaches 0 at cutoff', () => {
    expect(impactDistanceAttenuation(0)).toBe(1)
    const near = impactDistanceAttenuation(60)
    const mid = impactDistanceAttenuation(160)
    const far = impactDistanceAttenuation(320)
    expect(near).toBeGreaterThan(mid)
    expect(mid).toBeGreaterThan(far)
    expect(far).toBeGreaterThan(0)
    expect(impactDistanceAttenuation(MAX_IMPACT_DISTANCE_METERS)).toBe(0)
    expect(impactDistanceAttenuation(MAX_IMPACT_DISTANCE_METERS + 150)).toBe(0)
  })
})

describe('createGunAudio (AG20 impact audio)', () => {
  it('installs a dynamics compressor limiter on the effects bus to prevent clipping', () => {
    const audio = createGunAudio(0.5)
    audio.unlock()
    expect(audio.getStats().hasLimiter).toBe(true)
    const compressors = activeCtx.nodes.filter(n => n.kind === 'compressor')
    expect(compressors.length).toBe(1)
    audio.dispose()
  })

  it('distinguishes canvas, wood, metal, and neutral impacts with no sine-wave confirmation blip', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()

    const capture = (material: 'canvas' | 'wood' | 'metal' | 'neutral') => {
      const startLen = activeCtx.nodes.length
      activeCtx.currentTime += 0.2
      audio.playImpact({ material, onPlayer: true, seed: 42, targetId: `test-${material}` })
      return activeCtx.nodes.slice(startLen)
    }

    const canvasNodes = capture('canvas')
    const woodNodes = capture('wood')
    const metalNodes = capture('metal')
    const neutralNodes = capture('neutral')

    // No sine oscillators anywhere (no arcade hit-confirmation ding)
    for (const group of [canvasNodes, woodNodes, metalNodes, neutralNodes]) {
      expect(group.filter(n => n.kind === 'osc' && n.type === 'sine')).toHaveLength(0)
    }

    // Primary bandpass filter frequencies clearly separate canvas, wood, and metal
    const bpFreq = (nodes: RecordedNode[]) =>
      nodes.find(n => n.kind === 'filter' && n.type === 'bandpass')?.frequencyCalls[0]?.value ?? 0
    expect(bpFreq(woodNodes)).toBeLessThan(bpFreq(canvasNodes))
    expect(bpFreq(canvasNodes)).toBeLessThan(bpFreq(metalNodes))

    // Metal includes inharmonic metallic ring partials
    expect(metalNodes.filter(n => n.kind === 'osc').length).toBeGreaterThanOrEqual(2)
    expect(neutralNodes.filter(n => n.kind === 'bufferSource').length).toBe(1)

    const stats = audio.getStats()
    expect(stats.impactsByMaterial).toEqual({ canvas: 1, wood: 1, metal: 1, neutral: 1 })
    expect(stats.playerImpacts).toBe(4)
    expect(stats.distantImpacts).toBe(0)
    audio.dispose()
  })

  it('replaces the arcade sine-wave balloon tick with doped-canvas puncture/burst', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()
    const startLen = activeCtx.nodes.length
    audio.playTargetHit(false, 80, 0.25, 'balloon:1:b1')
    activeCtx.currentTime += 0.2
    audio.playTargetHit(true, 80, 0.25, 'balloon:2:b1')
    const created = activeCtx.nodes.slice(startLen)
    expect(created.filter(n => n.kind === 'osc' && n.type === 'sine')).toHaveLength(0)
    expect(created.some(n => n.kind === 'bufferSource')).toBe(true)
    audio.dispose()
  })

  it('attenuates distant enemy hits relative to player hits and player guns, and mutes beyond cutoff', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()

    const shotStart = activeCtx.nodes.length
    audio.playShot('left', true)
    const shotPeak = peakGainOf(activeCtx.nodes.slice(shotStart))

    activeCtx.currentTime += 0.2
    const playerHitStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: true, seed: 7 })
    const playerHitPeak = peakGainOf(activeCtx.nodes.slice(playerHitStart))

    activeCtx.currentTime += 0.2
    const nearStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: false, distanceMeters: 60, pan: -0.5, seed: 7, targetId: 'dr1-near' })
    const nearNodes = activeCtx.nodes.slice(nearStart)
    const nearPeak = peakGainOf(nearNodes)

    activeCtx.currentTime += 0.2
    const farStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: false, distanceMeters: 280, pan: 0.7, seed: 7, targetId: 'dr1-far' })
    const farNodes = activeCtx.nodes.slice(farStart)
    const farPeak = peakGainOf(farNodes)

    activeCtx.currentTime += 0.2
    const tooFarStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: false, distanceMeters: MAX_IMPACT_DISTANCE_METERS + 10, seed: 7, targetId: 'dr1-out' })
    expect(activeCtx.nodes.slice(tooFarStart)).toHaveLength(0)

    // Hierarchy: player gun remains clearly audible; player hit > near enemy hit > far enemy hit
    expect(shotPeak).toBeGreaterThan(nearPeak)
    expect(playerHitPeak).toBeGreaterThan(nearPeak)
    expect(nearPeak).toBeGreaterThan(farPeak)
    expect(farPeak).toBeGreaterThan(0)

    // Atmospheric low-pass darkens distant hits and stereo pan is applied
    expect(nearNodes.some(n => n.kind === 'panner' && n.panValue === -0.5)).toBe(true)
    expect(farNodes.some(n => n.kind === 'panner' && n.panValue === 0.7)).toBe(true)
    const nearLp = nearNodes.find(n => n.kind === 'filter' && n.type === 'lowpass')?.frequencyValue ?? 0
    const farLp = farNodes.find(n => n.kind === 'filter' && n.type === 'lowpass')?.frequencyValue ?? 0
    expect(farLp).toBeLessThanOrEqual(nearLp)
    audio.dispose()
  })

  it('compares cockpit vs chase balance (firmer own airframe, quieter distant exterior in cockpit)', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()

    const measure = (cameraMode: 'chase' | 'cockpit', onPlayer: boolean) => {
      audio.setCameraMode(cameraMode)
      activeCtx.currentTime += 0.2
      const start = activeCtx.nodes.length
      audio.playImpact({
        material: 'canvas',
        onPlayer,
        distanceMeters: onPlayer ? 0 : 90,
        seed: 101,
        targetId: onPlayer ? 'p' : 'e',
      })
      return peakGainOf(activeCtx.nodes.slice(start))
    }

    const chasePlayer = measure('chase', true)
    const cockpitPlayer = measure('cockpit', true)
    const chaseEnemy = measure('chase', false)
    const cockpitEnemy = measure('cockpit', false)

    expect(cockpitPlayer).toBeGreaterThan(chasePlayer)
    expect(cockpitEnemy).toBeLessThan(chaseEnemy)
    audio.dispose()
  })

  it('applies subtle repeatable variation across distinct hit seeds', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()
    const freqs = new Set<number>()
    for (let i = 1; i <= 5; i++) {
      activeCtx.currentTime += 0.2
      const start = activeCtx.nodes.length
      audio.playImpact({ material: 'metal', onPlayer: true, seed: i * 13, targetId: 'v' })
      const bp = activeCtx.nodes.slice(start).find(n => n.kind === 'filter' && n.type === 'bandpass')
      if (bp?.frequencyCalls[0]) freqs.add(Math.round(bp.frequencyCalls[0].value))
    }
    expect(freqs.size).toBeGreaterThanOrEqual(3)
    audio.dispose()
  })

  it('deduplicates repeated playback for the same hitKey and respects burst spacing', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()
    const start = activeCtx.nodes.length
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'hit-42:camel-1' })
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'hit-42:camel-1' })
    // Different key but same frame/target within 24ms burst window
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'hit-43:camel-1' })

    const stats = audio.getStats()
    expect(stats.playerImpacts).toBe(1)
    expect(stats.dedupedHits).toBe(2)
    expect(activeCtx.nodes.slice(start).filter(n => n.kind === 'bufferSource')).toHaveLength(1)
    audio.dispose()
  })

  it('caps concurrent distant voices in heavy sustained fire / 2v2 while protecting player priority', () => {
    const audio = createGunAudio(0.6)
    audio.unlock()
    audio.resetStats()

    // Simulate a dense 2v2 tick: simultaneous shots + crossfire impacts across 4 aircraft
    for (let i = 0; i < 24; i++) {
      audio.playEnemyShot('left', i % 4 === 0, 80 + (i % 5) * 30, i % 2 === 0 ? -0.4 : 0.4, `ai-${i}`)
      audio.playImpact({
        material: i % 3 === 0 ? 'metal' : i % 3 === 1 ? 'wood' : 'canvas',
        onPlayer: false,
        distanceMeters: 70 + (i % 6) * 25,
        pan: ((i % 7) - 3) / 3,
        hitKey: `2v2:${i}`,
        targetId: `target-${i}`,
        seed: i + 1,
      })
    }

    const beforePlayer = audio.getStats()
    expect(beforePlayer.peakConcurrentVoices).toBeGreaterThanOrEqual(MAX_CONCURRENT_VOICES)
    expect(beforePlayer.droppedVoices).toBeGreaterThan(0)

    // Player shot & player impact remain prioritized even at voice cap
    const beforeTotal = beforePlayer.totalVoicesPlayed
    audio.playShot('right', true)
    audio.playImpact({ material: 'metal', onPlayer: true, hitKey: 'player-prio:1' })
    const afterPlayer = audio.getStats()
    expect(afterPlayer.totalVoicesPlayed).toBe(beforeTotal + 2)
    expect(afterPlayer.playerImpacts).toBe(1)
    audio.dispose()
  })

  it('handles mute, volume changes, pause/suspend, resume, restart, and dispose cleanly', () => {
    const audio = createGunAudio(0.4)
    audio.unlock()

    audio.setMuted(true)
    const mutedStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: true, hitKey: 'm1' })
    expect(activeCtx.nodes.slice(mutedStart)).toHaveLength(0)

    audio.setMuted(false)
    audio.setVolume(0)
    const zeroStart = activeCtx.nodes.length
    audio.playImpact({ material: 'wood', onPlayer: true, hitKey: 'm2' })
    expect(activeCtx.nodes.slice(zeroStart)).toHaveLength(0)

    audio.setVolume(0.75)
    audio.suspend()
    expect(activeCtx.suspendedCount).toBe(1)
    const suspendedStart = activeCtx.nodes.length
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'm3' })
    expect(activeCtx.nodes.slice(suspendedStart)).toHaveLength(0)

    audio.resume()
    expect(activeCtx.resumedCount).toBe(1)
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'm3' })
    expect(audio.getStats().playerImpacts).toBe(1)

    // Restart clears hitKey dedupe history and active voices
    audio.resetEngines()
    activeCtx.currentTime += 0.2
    audio.playImpact({ material: 'canvas', onPlayer: true, hitKey: 'm3' })
    expect(audio.getStats().playerImpacts).toBe(2)

    audio.dispose()
    expect(activeCtx.closed).toBe(true)
  })
})
