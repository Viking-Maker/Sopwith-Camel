import {
  BoxGeometry, InstancedMesh, Matrix4, MeshNormalMaterial, PerspectiveCamera, Scene, WebGLRenderer,
} from 'three'
import type { DiagnosticsSnapshot, FrameTiming } from '../snapshot'

export function summarize(times: readonly number[]): FrameTiming {
  if (!times.length) return { status: 'pending' }
  const sorted = [...times].sort((a, b) => a - b)
  const n = sorted.length
  const total = times.reduce((sum, ms) => sum + ms, 0)
  return {
    status: 'measured',
    samples: n,
    fps: Math.round(10000 * n / total) / 10,
    medianMs: (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.floor(n / 2)]!) / 2,
    p95Ms: sorted[Math.ceil(0.95 * n) - 1]!,
    stalls: times.filter(ms => ms >= 50).length,
  }
}

function workload(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context })
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, canvas.width / canvas.height, 0.1, 50)
  camera.position.z = 12
  const boxes = new InstancedMesh(new BoxGeometry(), new MeshNormalMaterial(), 64)
  for (let i = 0; i < boxes.count; i++) {
    boxes.setMatrixAt(i, new Matrix4().makeTranslation((i % 8 - 3.5) * 1.3, (Math.floor(i / 8) - 3.5) * 1.3, Math.sin(i)))
  }
  scene.add(boxes)
  return {
    render(frame: number) {
      boxes.rotation.set(frame * 0.01, frame * 0.02, 0)
      renderer.render(scene, camera)
      return renderer.info.render
    },
    dispose() {
      boxes.geometry.dispose()
      boxes.material.dispose()
      boxes.dispose()
      renderer.dispose()
    },
  }
}

export class Benchmark {
  webgl2: DiagnosticsSnapshot['webgl2'] = { status: 'pending' }
  timing: FrameTiming = { status: 'pending' }
  stats?: { width: number; height: number; calls: number; triangles: number }
  private gl?: WebGL2RenderingContext
  private scene?: ReturnType<typeof workload>
  private previous = 0
  private frame = 0
  private times: number[] = []
  private running = false

  constructor(readonly canvas: HTMLCanvasElement) {
    try {
      canvas.width = 640
      canvas.height = 360
      const gl = canvas.getContext('webgl2')
      if (!gl) {
        this.webgl2 = { status: 'unsupported', reason: 'WebGL 2 unavailable.' }
        this.timing = { status: 'unsupported', reason: 'Benchmark requires WebGL 2.' }
        return
      }
      this.gl = gl
      this.webgl2 = { status: 'available' }
      canvas.addEventListener('webglcontextlost', this.lost)
      canvas.addEventListener('webglcontextrestored', this.restored)
    } catch {
      this.webgl2 = { status: 'error', reason: 'Cannot initialize WebGL 2.' }
      this.interrupt()
    }
  }

  private lost = (event: Event) => {
    event.preventDefault()
    this.webgl2 = { status: 'lost' }
    this.interrupt()
    this.scene?.dispose()
    this.scene = undefined
  }

  private restored = () => {
    this.webgl2 = { status: 'available' }
  }

  private interrupt() {
    this.running = false
    this.stats = undefined
    this.timing = { status: 'error', reason: 'Benchmark interrupted. Start again.' }
  }

  pause() {
    if (this.running) this.interrupt()
  }

  start() {
    if (!this.gl || this.webgl2.status !== 'available') return
    try {
      this.scene ??= workload(this.canvas, this.gl)
      this.times = []
      this.frame = 0
      this.stats = undefined
      this.timing = { status: 'pending' }
      this.running = true
    } catch {
      this.interrupt()
    }
  }

  tick(now: number, hidden: boolean) {
    if (!this.running || !this.scene || !this.gl) return
    if (hidden || this.gl.isContextLost()) return this.interrupt()
    try {
      const { calls, triangles } = this.scene.render(this.frame++)
      if (!calls || !triangles) return this.interrupt()
      // Exclude shader compilation and warm-up. Measure animation callback cadence.
      if (this.frame > 20 && now > this.previous) this.times.push(now - this.previous)
      this.previous = now
      if (this.times.length === 120) {
        this.running = false
        this.timing = summarize(this.times)
        this.stats = { width: this.gl.drawingBufferWidth, height: this.gl.drawingBufferHeight, calls, triangles }
      }
    } catch {
      this.interrupt()
    }
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.scene?.dispose()
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
