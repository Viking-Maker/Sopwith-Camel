export interface Vec3 { x: number, y: number, z: number }
export interface Target {
  id: string
  team: string
  start: Vec3
  end: Vec3
  radius: number
}
export type Terrain = (x: number, z: number) => number

// Time is a fraction of a full tick, even for rounds expiring mid-step.
export function sphereTime(p: Vec3, d: Vec3, target: Target) {
  const { start, end, radius } = target
  const x = p.x - start.x, y = p.y - start.y, z = p.z - start.z
  const c = x*x + y*y + z*z - radius*radius
  if (c <= 0) return 0
  const u = d.x - (end.x - start.x)
  const v = d.y - (end.y - start.y)
  const w = d.z - (end.z - start.z)
  const b = x*u + y*v + z*w
  if (b >= 0) return Infinity
  const discriminant = b*b - (u*u + v*v + w*w)*c
  // Rationalized entry root avoids cancellation near the surface.
  return discriminant < 0 ? Infinity : c / (Math.sqrt(discriminant) - b)
}

function above(p: Vec3, d: Vec3, t: number, terrain: Terrain) {
  return p.y + d.y*t > terrain(p.x + d.x*t, p.z + d.z*t)
}

export function groundTime(p: Vec3, d: Vec3, limit: number, terrain: Terrain, spacing: number) {
  if (!above(p, d, 0, terrain)) return 0
  const count = Math.max(1, Math.ceil(Math.hypot(d.x, d.z)*limit / spacing))
  let lo = 0
  for (let i = 1; i <= count; i++) {
    let hi = limit*i/count
    if (!above(p, d, hi, terrain)) {
      for (let j = 0; j < 16; j++) {
        const mid = (lo + hi)/2
        if (above(p, d, mid, terrain)) lo = mid
        else hi = mid
      }
      return hi
    }
    lo = hi
  }
  return Infinity
}
