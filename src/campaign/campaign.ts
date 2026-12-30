import type { AircraftDamageSnapshot } from '../flight/damage'
import type { Mission, Objective } from './orders'
import { sectorTurn, type SectorTurn } from './sector'
import { recruit, type Identity, type Random } from './personnel'

export const posting = { squadron: 'No. 43 Squadron', rank: 'Second Lieutenant', date: '1918-04-01' }
export const ageFor = (random: Random) => 18 + Math.floor(random() * 8)

export interface Pilot extends Identity {
  id: string
  role: 'player' | 'wingman'
  status: 'active' | 'killed' | 'captured'
  age: number
  rank: string
  victories: number
  sorties: number
  medals: string[]
  health?: number
  posted: string
}
export interface Aircraft {
  id: string
  damage?: AircraftDamageSnapshot
  fuel?: number
  stores?: number
  model: 'camel'
  status: 'serviceable' | 'damaged' | 'lost'
  sorties: number
}
export interface Outcome {
  mission?: Mission
  objective?: Objective
  missionId?: string
  replacementPilotId?: string
  health?: number
  id: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: Aircraft['status']
  victories: number
}
export interface Campaign {
  version: 1 | 2 | 3
  sectorTurns?: readonly SectorTurn[]
  chapter: 1918
  id: string
  revision: number
  parentRevision: number | null
  seed: number
  date: string
  squadron: { name: string; faction: 'allied'; playerId: string; reputation: number }
  pilots: Pilot[]
  aircraft: Aircraft[]
  history: (Outcome & { date: string })[]
  battlefield: { sector: string; control: number; home: string; operational: boolean }
}

function pilot(identity: Identity, age: number, role: Pilot['role'], number: number, posted: string): Pilot {
  return {
    ...identity, name: identity.name.trim(), age, role, posted, id: 'P' + number,
    rank: posting.rank, status: 'active', victories: 0, sorties: 0, medals: [],
  }
}

// Store the next draw state so reloading a checkpoint cannot reroll a posting.
function assign(c: Campaign, role: Pilot['role']) {
  const random = () => {
    c.seed = (Math.imul(1664525, c.seed) + 1013904223) >>> 0
    return c.seed / 4294967296
  }
  const next = pilot(recruit(random), ageFor(random), role, c.pilots.length + 1, c.date)
  c.pilots.push(next)
  if (role === 'player') c.squadron.playerId = next.id
  return next.id
}

export function newCampaign(id: string, seed: number, identity: Identity, age: number): Campaign {
  const c: Campaign = {
    version: 1, chapter: 1918, id, revision: 1, parentRevision: null, seed, date: posting.date,
    squadron: { name: posting.squadron, faction: 'allied', playerId: 'P1', reputation: 0 },
    battlefield: { sector: 'Picardy', control: 50, home: 'Vert Galant', operational: true },
    pilots: [pilot(identity, age, 'player', 1, posting.date)],
    aircraft: ['B7214', 'B7218', 'B7225', 'B7231'].map(id =>
      ({ id, model: 'camel', status: 'serviceable', sorties: 0 })),
    history: [],
  }
  for (let i = 0; i < 3; i++) assign(c, 'wingman')
  return c
}

export function currentPilot(c: Campaign) {
  return c.pilots.find(p => p.id === c.squadron.playerId)!
}

// One resolved sortie per day for the foundation. Standalone modes never call this.
export function resolveSortie(c: Campaign, result: Outcome): Campaign {
  if (c.history.some(entry => entry.id === result.id)) return c
  const pilot = c.pilots.find(p => p.id === result.pilotId)
  const plane = c.aircraft.find(a => a.id === result.aircraftId)
  if (pilot?.status !== 'active' || plane?.status !== 'serviceable' ||
      !result.id.trim() || !Number.isSafeInteger(result.victories) || result.victories < 0) {
    throw new Error('Invalid sortie or unavailable crew or aircraft')
  }
  const next: Campaign = {
    ...c, revision: c.revision + 1, parentRevision: c.revision,
    date: new Date(Date.parse(c.date) + 86400000).toISOString().slice(0, 10),
    squadron: { ...c.squadron },
    pilots: c.pilots.map(p => p !== pilot ? p : {
      ...p, status: result.fate === 'returned' ? 'active' : result.fate,
      sorties: p.sorties + 1, victories: p.victories + result.victories,
    }),
    aircraft: c.aircraft.map(a => a !== plane ? a : {
      ...a, status: result.condition, sorties: a.sorties + 1,
    }),
    history: [...c.history, { ...result, date: c.date }],
  }
  if (result.fate !== 'returned') assign(next, pilot.role)
  return next
}

export interface MissionResult {
  id: string
  mission: Mission
  objective: Objective
  failureReason?: string
  crew: (Outcome & { health: number })[]
  frames: Aircraft[]
}

// Commit the whole flight (including aircraft left behind after switches) as one turn.
export function resolveMission(c: Campaign, result: MissionResult): Campaign {
  if (c.history.some(h => h.missionId === result.id)) return c
  const used = new Set(result.frames.map(a => a.id))
  const crew = new Set(result.crew.map(o => o.pilotId))
  const assigned = new Set(result.crew.map(o => o.aircraftId))
  if (assigned.size !== result.crew.length || !result.id || used.size !== result.frames.length || crew.size !== result.crew.length ||
      !crew.has(c.squadron.playerId) || crew.size > 2 ||
      result.frames.some(a => !c.aircraft.some(old => old.id === a.id && old.status === 'serviceable'))) {
    throw new Error('Invalid flight')
  }
  const next: Campaign = {
    ...c, version: 3, revision: c.revision + 1, parentRevision: c.revision,
    date: new Date(Date.parse(c.date) + 86400000).toISOString().slice(0, 10),
    squadron: { ...c.squadron }, pilots: c.pilots.map(p => ({ ...p })),
    history: [...c.history],
    aircraft: c.aircraft.map(a => {
      const update = result.frames.find(f => f.id === a.id)
      return update ? { ...update, sorties: a.sorties + 1 } : a
    }),
  }
  for (const outcome of result.crew) {
    const pilot = next.pilots.find(p => p.id === outcome.pilotId)
    if (!c.pilots.some(p => p.id === outcome.pilotId)) throw new Error('Unknown pilot')
    const frame = result.frames.find(a => a.id === outcome.aircraftId)
    if (!pilot || pilot.status !== 'active' || !frame || frame.status !== outcome.condition) {
      throw new Error('Invalid pilot or aircraft')
    }
    pilot.health = outcome.health
    pilot.sorties++
    pilot.victories += outcome.victories
    const entry = { ...outcome, missionId: result.id, date: c.date,
      mission: result.mission, objective: result.objective }
    if (outcome.fate !== 'returned') {
      pilot.status = outcome.fate
      entry.replacementPilotId = assign(next, pilot.role)
    }
    next.history.push(entry)
  }
  // Keep the campaign playable without erasing a damaged or lost serial.
  let emergencySerial: string | undefined
  if (!next.aircraft.some(a => a.status === 'serviceable' && (a.fuel ?? 1) > 0)) {
    let number = next.aircraft.length
    while (next.aircraft.some(a => a.id === 'R' + number)) number++
    emergencySerial = 'R' + number
    next.aircraft.push({ id: emergencySerial, model: 'camel', status: 'serviceable', sorties: 0 })
  }
  const turn = sectorTurn(c, result, emergencySerial)
  next.sectorTurns = [...(c.sectorTurns ?? []), turn]
  next.battlefield = { ...c.battlefield, control: turn.endControl }
  return next
}
