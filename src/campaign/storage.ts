import { AircraftDamage } from '../flight/damage'
import { enemyRecovery } from './sector'
import { orders } from './orders'
import { resolveMission, type MissionResult, currentPilot, resolveSortie, type Campaign, type Outcome, type Pilot, type Aircraft } from './campaign'
import { origins, portraits } from './personnel'

const database = 'sopwith-camel.campaigns'
const slots = 'slots'
const label = (value: unknown) => typeof value === 'string' && !!value.trim()
const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const date = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && new Date(s).toISOString().startsWith(s)
const unique = (items: { id: string }[]) => Array.isArray(items) && items.length === new Set(items.map(i => i.id)).size

const fraction = (n?: number) => n === undefined || Number.isFinite(n) && n >= 0 && n <= 1

function validPilot(p: Pilot, i: number) {
  return fraction(p.health) && !(p.status === 'active' && p.health === 0) &&
    p.id === 'P' + (i + 1) && label(p.name) && p.name.length <= 48 &&
    label(p.rank) && date(p.posted) && count(p.age) && p.age >= 18 &&
    origins.includes(p.origin) && portraits.includes(p.portrait) &&
    count(p.sorties) && count(p.victories) && Array.isArray(p.medals) && p.medals.every(label) &&
    ['player', 'wingman'].includes(p.role) && ['active', 'killed', 'captured'].includes(p.status)
}

const conditions = ['serviceable', 'lost', 'damaged']
function validAircraft(a: Aircraft) {
  if (a.damage !== undefined) {
    const model = new AircraftDamage(a.id)
    model.restoreCondition(a.damage)
    if (a.status === 'serviceable' && (model.isDestroyed || model.engineFailed || model.isOnFire)) return false
  }
  return fraction(a.fuel) && fraction(a.stores) && label(a.id) && a.model === 'camel' && count(a.sorties) && conditions.includes(a.status)
}

function validHistory(c: Campaign) {
  const pilots = new Set(c.pilots.map(p => p.id))
  const aircraft = new Set(c.aircraft.map(a => a.id))
  const missions = c.history.filter(h => h.missionId !== undefined)
  if ((c.version >= 2) !== !!missions.length) return false
  const turns = c.history.length - missions.length + new Set(missions.map(h => h.missionId)).size
  if (c.revision !== turns + 1 || missions.some(h => !label(h.missionId) || h.health === undefined || !fraction(h.health) ||
    (h.replacementPilotId !== undefined && !pilots.has(h.replacementPilotId)) ||
    !Object.keys(orders).includes(h.mission!) || !['completed', 'failed', 'withdrawn'].includes(h.objective!))) return false
  return unique(c.history) && c.history.every(h => label(h.id) && date(h.date) && count(h.victories) &&
    ['returned', 'killed', 'captured'].includes(h.fate) && conditions.includes(h.condition) &&
    pilots.has(h.pilotId) && aircraft.has(h.aircraftId))
}

// Only the suffix filed by v3 has strategic records. Check saved arithmetic
// against the recorded change, so later balance tuning cannot rewrite history.
function validSector(c: Campaign) {
  const turns = c.sectorTurns
  if (c.version !== 3) return turns === undefined
  if (!Array.isArray(turns) || !turns.length) return false
  const groups = new Map<string, Campaign['history']>()
  for (const h of c.history) {
    if (!h.missionId) continue
    const group = groups.get(h.missionId) ?? []
    group.push(h)
    groups.set(h.missionId, group)
  }
  const missions = [...groups.values()].slice(-turns.length)
  let stage = 0
  let control = turns[0]!.startControl
  if (!count(control) || control > 100) return false
  for (const [i, t] of turns.entries()) {
    const crew = missions[i]
    if (!crew || crew.length > 2 || crew.some(h => h.missionId !== t.missionId ||
        h.mission !== t.mission || h.objective !== t.objective || h.date !== crew[0]!.date)) return false
    if (t.failureReason !== undefined && (t.objective !== 'failed' || !label(t.failureReason))) return false
    if (t.startControl !== control || t.startStage !== stage || !Number.isSafeInteger(t.controlChangeRequested) ||
        (t.emergencySerial !== undefined && !c.aircraft.some(a => a.id === t.emergencySerial))) return false
    control = Math.max(0, Math.min(100, control + t.controlChangeRequested))
    const recovery = enemyRecovery(stage, t.objective)
    if (t.endControl !== control || t.enemySupply !== recovery.enemySupply || t.endStage !== recovery.endStage) return false
    stage = recovery.endStage
  }
  return control === c.battlefield.control
}

// Treat on-device records as untrusted, including records written by other builds.
export function isCampaign(raw: unknown): raw is Campaign {
  try {
    const c = raw as Campaign
    const b = c.battlefield
    if ((c.version !== 1 && c.version !== 2 && c.version !== 3) || c.chapter !== 1918 || !label(c.id) || !date(c.date) ||
        !count(c.seed) || c.seed > 0xffffffff || !count(c.revision) ||
        c.parentRevision !== (c.revision === 1 ? null : c.revision - 1)) return false
    if (!label(b.sector) || !label(b.home) || typeof b.operational !== 'boolean' ||
        !count(b.control) || b.control > 100) return false
    if (c.squadron.faction !== 'allied' || !label(c.squadron.name) ||
        !Number.isFinite(c.squadron.reputation)) return false
    if (!unique(c.pilots) || !c.pilots.every(validPilot)) return false
    const active = c.pilots.filter(p => p.role === 'player' && p.status === 'active')
    return active.length === 1 && active[0] === currentPilot(c) &&
      unique(c.aircraft) && c.aircraft.length > 0 && c.aircraft.every(validAircraft) && validHistory(c) && validSector(c)
  } catch {
    return false
  }
}

function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest,
  process: (value: unknown, store: IDBObjectStore) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(slots, { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    let blocked = false
    open.onblocked = () => {
      blocked = true
      reject(new Error('Close other game tabs and retry.'))
    }
    open.onsuccess = () => {
      const db = open.result
      try {
        if (blocked) return
        const tx = db.transaction(slots, mode)
        const store = tx.objectStore(slots)
        let result: T
        tx.oncomplete = () => resolve(result)
        tx.onabort = () => reject(tx.error)
        const request = run(store)
        request.onsuccess = () => {
          try {
            result = process(request.result, store)
          } catch (error) {
            reject(error)
            tx.abort()
          }
        }
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

export function loadCampaigns() {
  return transaction('readonly', store => store.getAll(), value => {
    const records = value as unknown[]
    const campaigns = records.filter(isCampaign)
    return { campaigns, unreadable: records.length - campaigns.length }
  })
}

export async function saveNew(c: Campaign) {
  if (!isCampaign(c) || c.revision !== 1) throw new Error('Invalid initial posting')
  return transaction('readwrite', store => store.add(c), () => c)
}

// Read, check revision, resolve and commit in one serialized transaction across tabs.
function commitTurn(id: string, revision: number, alreadyFiled: (h: Outcome) => boolean,
  resolve: (stored: Campaign) => Campaign) {
  return transaction('readwrite', store => store.get(id), (stored, store) => {
    if (!isCampaign(stored)) throw new Error('Cannot read this campaign')
    if (stored.history.some(alreadyFiled)) return stored
    if (stored.revision !== revision) throw new Error('Campaign changed. Reload headquarters.')
    const next = resolve(stored)
    if (!isCampaign(next)) throw new Error('Invalid outcome')
    store.put(next)
    return next
  })
}

export function saveOutcome(id: string, revision: number, outcome: Outcome) {
  return commitTurn(id, revision, h => h.id === outcome.id, c => resolveSortie(c, outcome))
}

export function saveMission(id: string, revision: number, result: MissionResult) {
  return commitTurn(id, revision, h => h.missionId === result.id, c => resolveMission(c, result))
}
