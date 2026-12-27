import { groundTime, sphereTime, type Target, type Terrain, type Vec3 } from './collision'
export type { Target, Terrain, Vec3 } from './collision'

const hz = 60
export const arcade = Object.freeze({
  volleysPerSecond: 10, speed: 740, drop: 5, dispersionRadians: 0.004,
  lifetime: 2, range: 1100, damage: 10, capacity: 64, terrainSpacing: 2,
  heatPerSecond: 0.2, coolingPerSecond: 0.35, recovery: 0.4,
})
export type Tuning = { [K in keyof typeof arcade]: number }
export type Gun = 'left' | 'right'
export interface FireInput {
  position: Vec3
  orientation: Vec3 & { w: number }
  velocity: Vec3
  muzzles: Record<Gun, Vec3>
  direction?: Vec3
  trigger: boolean
}
interface Round {
  projectileId: number
  shooterId: string
  team: string
  tracer: boolean
  gun: Gun
  position: Vec3
}
export interface Shot extends Round { velocity: Vec3 }
export interface Projectile extends Shot { age: number, distance: number }
export interface Impact extends Round {
  targetId: string | null
  targetTeam: string | null
  damage: number
  fraction: number
}

const forward = { x: 0, y: 0, z: -1 }

function rotate({ x, y, z }: Vec3, q: FireInput['orientation']) {
  const u = 2 * (q.y*z - q.z*y)
  const v = 2 * (q.z*x - q.x*z)
  const w = 2 * (q.x*y - q.y*x)
  return {
    x: x + q.w*u + q.y*w - q.z*v,
    y: y + q.w*v + q.z*u - q.x*w,
    z: z + q.w*w + q.x*v - q.y*u,
  }
}

export class Combat {
  private readonly config: Tuning
  private readonly active: Projectile[] = []
  private readonly fired: Shot[] = []
  private readonly hits: Impact[] = []
  private readonly delta = { x: 0, y: 0, z: 0 }
  private sequence = 0
  private randomState: number
  private cooldown = 0
  private temperature = 0
  private locked = false

  constructor(readonly shooterId: string, readonly team: string,
    tuning: Partial<Tuning> = {}, private readonly seed = 1) {
    const c = this.config = { ...arcade, ...tuning }
    if (Object.values(c).some(n => !Number.isFinite(n) || n < 0) ||
      !Number.isInteger(c.capacity) || c.capacity < 2 || !c.terrainSpacing ||
      !c.volleysPerSecond || c.volleysPerSecond > hz || c.recovery >= 1 ||
      !c.speed || !c.lifetime || !c.range || !c.coolingPerSecond ||
      c.dispersionRadians >= Math.PI / 2) throw new RangeError('Invalid gunnery tuning')
    this.randomState = seed
  }

  get projectiles(): readonly Projectile[] { return this.active }
  get shots(): readonly Shot[] { return this.fired }
  get impacts(): readonly Impact[] { return this.hits }
  get heat() { return this.temperature }
  get overheated() { return this.locked }
  get canFire() {
    return !this.locked && this.cooldown <= 1e-9 && this.active.length + 2 <= this.config.capacity
  }

  reset() {
    this.active.length = this.fired.length = this.hits.length = 0
    this.sequence = this.cooldown = this.temperature = 0
    this.locked = false
    this.randomState = this.seed
  }

  private random() {
    this.randomState = (Math.imul(1664525, this.randomState) + 1013904223) >>> 0
    return this.randomState / 4294967296
  }

  private fire(input: FireInput, gun: Gun) {
    const position = rotate(input.muzzles[gun], input.orientation)
    position.x += input.position.x
    position.y += input.position.y
    position.z += input.position.z

    // Uniform disk perpendicular to the local unit aim vector.
    const { x, y, z } = input.direction ?? forward
    const angle = this.random() * 2 * Math.PI
    const radius = Math.sqrt(this.random()) * Math.tan(this.config.dispersionRadians)
    const a = radius * Math.cos(angle), b = radius * Math.sin(angle)
    const horizontal = Math.hypot(x, z)
    const ux = horizontal ? -z / horizontal : 1
    const uz = horizontal ? x / horizontal : 0
    const velocity = rotate({
      x: x + a*ux + b*y*uz,
      y: y - b*horizontal,
      z: z + a*uz - b*y*ux,
    }, input.orientation)
    const speed = this.config.speed / Math.sqrt(1 + radius*radius)
    velocity.x = velocity.x * speed + input.velocity.x
    velocity.y = velocity.y * speed + input.velocity.y
    velocity.z = velocity.z * speed + input.velocity.z

    const projectileId = ++this.sequence
    const shot = { projectileId, shooterId: this.shooterId, team: this.team,
      gun, tracer: projectileId % 5 === 0, position, velocity }
    this.fired.push(shot)
    this.active.push({ ...shot, position: { ...position }, velocity: { ...velocity }, age: 0, distance: 0 })
  }

  step(input: FireInput, targets: readonly Target[], terrain?: Terrain) {
    this.fired.length = this.hits.length = 0
    const c = this.config
    const emit = input.trigger && this.canFire
    const cycling = emit || (input.trigger && !this.locked && this.cooldown > 1e-9)
    if (emit) {
      this.fire(input, 'left')
      this.fire(input, 'right')
      this.cooldown += hz / c.volleysPerSecond
    }
    // Carry fractional ticks between volleys, but never bank missed shots.
    this.cooldown -= 1
    if (!cycling) this.cooldown = Math.max(0, this.cooldown)
    if (cycling) {
      this.temperature += c.heatPerSecond / hz
      if (this.temperature >= 1 - 1e-12) {
        this.temperature = 1
        this.locked = true
      }
    } else {
      this.temperature = Math.max(0, this.temperature - c.coolingPerSecond / hz)
      if (this.temperature <= c.recovery + 1e-12) this.locked = false
    }

    let count = 0
    for (const round of this.active) {
      if (this.advance(round, targets, terrain)) this.active[count++] = round
    }
    this.active.length = count
  }

  private advance(round: Projectile, targets: readonly Target[], terrain?: Terrain) {
    const c = this.config
    const { position: p, velocity: v } = round
    const d = this.delta
    d.x = v.x / hz
    d.y = (v.y - 0.5 * c.drop / hz) / hz
    d.z = v.z / hz
    const length = Math.hypot(d.x, d.y, d.z)
    let time = Math.min(1, (c.lifetime - round.age) * hz,
      length ? (c.range - round.distance) / length : 1)
    let hit: Target | undefined
    for (const target of targets) {
      if (target.id === this.shooterId) continue
      const entry = sphereTime(p, d, target)
      if (entry < time || (!hit && entry === time)) {
        hit = target
        time = entry
      }
    }
    const ground = terrain ? groundTime(p, d, time, terrain, c.terrainSpacing) : Infinity
    time = Math.min(time, ground)
    p.x += d.x * time
    p.y += d.y * time
    p.z += d.z * time
    if (hit || ground !== Infinity) {
      if (ground !== Infinity) hit = undefined
      this.hits.push({ projectileId: round.projectileId, shooterId: this.shooterId,
        team: this.team, gun: round.gun, tracer: round.tracer, position: p,
        targetId: hit?.id ?? null, targetTeam: hit?.team ?? null,
        damage: hit ? c.damage : 0, fraction: time })
      return false
    }
    v.y -= c.drop / hz
    round.age += time / hz
    round.distance += length * time
    return time === 1 && round.age + 1e-12 < c.lifetime && round.distance + 1e-9 < c.range
  }
}
