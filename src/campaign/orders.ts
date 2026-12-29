import { currentPilot, type Campaign } from './campaign'

export const orders = {
  patrol: { title: 'Combat Patrol', objective: 'Fly within 300 m of the north patrol point and clear both Dr.Is.', z: -850 },
  intercept: { title: 'Interception', objective: 'Bring down Dr.I 1 within three minutes of takeoff.', z: -1200 },
  defence: { title: 'Airfield Defence', objective: 'Stay within 1 km of Vert Galant for 90 airborne seconds or clear both raiders. Leaving the perimeter fails the defence.', z: -620 },
}
export type Mission = keyof typeof orders
export type Objective = 'completed' | 'failed' | 'withdrawn'

export function assignment(c: Campaign) {
  if (!c.battlefield.operational) return
  const ready = c.aircraft.filter(a => a.status === 'serviceable' && (a.fuel ?? 1) > 0)
  const [plane, second] = ready
  if (!plane) return
  const wing = c.pilots.find(p => p.role === 'wingman' && p.status === 'active')
  return { pilot: currentPilot(c), plane, wing: wing && second ? { pilot: wing, plane: second } : undefined }
}
export type Assignment = NonNullable<ReturnType<typeof assignment>>
