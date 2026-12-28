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
  posted: string
}
export interface Aircraft {
  id: string
  model: 'camel'
  status: 'serviceable' | 'damaged' | 'lost'
  sorties: number
}
export interface Outcome {
  id: string
  pilotId: string
  aircraftId: string
  fate: 'returned' | 'killed' | 'captured'
  condition: Aircraft['status']
  victories: number
}
export interface Campaign {
  version: 1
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
