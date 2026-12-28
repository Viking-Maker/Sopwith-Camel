import { expect, it } from 'vitest'
import { surface } from '../flight/ground'
import { createFlightState, stepFlight } from '../physics/flight'
import { aircraftIds as ids, CombatSession, roles } from './combat-session'

const flat = () => 0
const level = { flight: { roll: 0, pitch: 0, throttle: 0.64 }, trigger: false }
const fire = { ...level, trigger: true }

function pose(x: number, z: number, y = 300) {
  const state = createFlightState(40)
  state.position.set(x, y, z)
  return state
}

function lineup() {
  return {
    player: pose(0, 0), wingman: pose(-100, 0),
    enemyLead: pose(0, -120), enemyWing: pose(100, -200),
  }
}

it('advances one human tick, keeps assignments separate and cycles only visible opponents', () => {
  let ridge = false
  const poses = lineup()
  const s = new CombatSession((x, z) => ridge && x < 5 && z < -40 && z > -80 ? 400 : 0, { poses })
  expect(s.contacts.map(c => c.friendly)).toEqual([true, false, false])
  expect(s.targetId).toBe(ids.enemyLead)
  expect(s.selectTarget(ids.wingman)).toBe(false)
  expect(s.selectTarget('missing')).toBe(false)
  expect(s.cycleTarget(-1)).toBe(true)
  expect(s.targetId).toBe(ids.enemyWing)
  expect(s.command('attack-my-target')).toBe(true)
  s.cycleTarget()
  const input = { flight: { throttle: 1, pitch: 0.1, roll: -0.15 }, trigger: false }
  s.step(input)
  expect(s.aircraft('player').state).toEqual(stepFlight(poses.player, input.flight))
  expect(s.aircraft('wingman').targetId).toBe(ids.enemyWing)
  expect(s.targetId).toBe(ids.enemyLead)
  ridge = true
  s.step(level)
  expect(s.targetId).toBe(ids.enemyWing)
  expect(s.selectTarget(ids.enemyLead)).toBe(false)
  ridge = false
  s.step(level)
  expect(s.contacts.find(c => c.id === ids.enemyLead)?.sinceTick).toBe(3)
  expect(s.targetId).toBe(ids.enemyWing)
})

it('rejects attack without a contact and sends typed formation and defensive orders', () => {
  const s = new CombatSession(flat, { poses: { ...lineup(), enemyLead: pose(0, -1800), enemyWing: pose(80, -1800) } })
  expect(s.targetId).toBeNull()
  expect(s.command('attack-my-target')).toBe(false)
  expect(s.cycleTarget()).toBe(false)
  expect(s.formation({ shape: 'line-abreast', spacing: 100 })).toBe(true)
  s.command('form-up')
  s.step(level)
  expect(s.aircraft('wingman').status).toBe('holding')
  for (const kind of ['protect', 'help-me', 'cover-me'] as const) {
    expect(s.command(kind)).toBe(true)
    s.step(level)
    expect(s.aircraft('wingman').order).toEqual({ kind, allyId: ids.player })
  }
  for (const kind of ['disengage', 'return-to-base', 'engage-freely'] as const) {
    s.command(kind)
    s.step(level)
    expect(s.aircraft('wingman').order).toEqual({ kind })
  }
})

it('credits the actual victim of crossfire, retains events, and restarts from copied poses', () => {
  const poses = { ...lineup(), wingman: pose(0, -55) }
  const s = new CombatSession(flat, { poses })
  poses.player.position.y = 0
  function play() {
    s.command('form-up')
    const first = s.step(fire)!
    expect(first.shots).toHaveLength(2)
    expect(s.aircraft('player').projectiles).toHaveLength(2)
    s.paused = true
    expect(s.step(fire)).toBeNull()
    expect(s.command('disengage')).toBe(false)
    expect(s.cycleTarget()).toBe(false)
    expect(s.tick).toBe(1)
    s.paused = false
    const hits = Array.from({ length: 8 }, () => s.step(level)!.hits).flat()
    expect(hits).toHaveLength(2)
    expect(first.shots).toHaveLength(2)
    expect(s.aircraft('player').stats).toMatchObject({ shots: 2, hits: 2, friendlyHits: 2, damageDealt: 20, kills: 0 })
    expect(s.aircraft('wingman').stats).toMatchObject({ hitsReceived: 2, damageReceived: 20 })
    expect(s.aircraft('enemyLead').stats.hitsReceived).toBe(0)
    return hits
  }
  const first = play()
  s.step(fire)
  s.paused = true
  s.restart()
  expect(s.tick).toBe(0)
  expect(s.paused).toBe(false)
  expect(s.aircraft('player').state.position.y).toBe(300)
  expect(s.aircraft('player').projectiles).toEqual([])
  expect(s.aircraft('player').heat).toBe(0)
  expect(s.aircraft('wingman').order?.kind).toBe('engage-freely')
  expect(s.aircraft('wingman').damage.hitCount).toBe(0)
  expect(play()).toEqual(first)
})

it('switches on target destruction and continues after the player is lost', () => {
  const s = new CombatSession(flat, { poses: { ...lineup(), enemyLead: pose(0, -30, 0) } })
  expect(s.selectTarget(ids.enemyLead)).toBe(true)
  s.step(level)
  expect(s.targetId).toBe(ids.enemyWing)
  expect(s.phase).toBe('active')
  const playerLost = new CombatSession(flat, { poses: { player: pose(0, 0, 0), wingman: pose(70, 0) } })
  playerLost.command('cover-me')
  playerLost.step(level)
  expect(playerLost.report).toBeNull()
  expect(playerLost.contacts).toEqual([])
  expect(playerLost.command('form-up')).toBe(false)
  playerLost.step(fire)
  expect(playerLost.aircraft('player').stats.shots).toBe(0)
  expect(playerLost.aircraft('wingman').leaderId).toBe(ids.wingman)
  expect(playerLost.aircraft('wingman').order?.kind).toBe('engage-freely')
})

it.each(['victory', 'defeat', 'draw'] as const)('freezes one %s after all same-tick ground losses', outcome => {
  const poses = lineup()
  for (const role of roles) {
    const friendly = role === 'player' || role === 'wingman'
    if (outcome === 'draw' || (friendly ? outcome === 'defeat' : outcome === 'victory')) poses[role].position.y = 0
  }
  const s = new CombatSession(flat, { poses })
  const tick = s.step(level)!
  expect(tick.losses).toHaveLength(outcome === 'draw' ? 4 : 2)
  expect(tick.losses.every(l => l.shooterId === null && l.cause === 'ground-impact')).toBe(true)
  expect(tick.report?.outcome).toBe(outcome)
  expect(s.step(fire)).toBeNull()
  expect(s.command('form-up')).toBe(false)
  expect(s.report).toBe(tick.report)
  expect(Object.isFrozen(s.report!.aircraft[0]!.damage.condition)).toBe(true)
  s.restart()
  expect(s.phase).toBe('active')
  expect(s.report).toBeNull()
  expect(s.step(level)!.report).toEqual(tick.report)
})

it('keeps the final player volley after defeat and accounts for late impacts exactly once', () => {
  const poses = lineup()
  poses.player = pose(0, 0, 1)
  poses.wingman = pose(-80, 0, 1)
  poses.enemyLead = pose(0, -90, 3)
  const s = new CombatSession(flat, { poses })
  expect(s.step(fire)!.report).toBeNull()
  expect(s.phase).toBe('resolving')
  for (let i = 0; i < 120 && !s.report; i++) s.step(fire)
  expect(s.report?.outcome).toBe('defeat')
  expect(s.aircraft('player').stats).toMatchObject({ shots: 2, hits: 2 })
  expect(s.aircraft('enemyLead').stats.hitsReceived).toBe(2)
})

it('credits a lethal burst only once, independent of selected opponent', () => {
  const s = new CombatSession(flat, { poses: lineup() })
  s.command('form-up')
  s.selectTarget(ids.enemyWing)
  for (let i = 0; i < 100 && !s.aircraft('enemyLead').damage.destroyed; i++) s.step(fire)
  expect(s.aircraft('enemyLead').stats.loss?.shooterId).toBe(ids.player)
  expect(s.aircraft('player').stats.kills).toBe(1)
  expect(s.aircraft('wingman').stats.kills).toBe(0)
  expect(s.report).toBeNull()
})

function run(s: CombatSession) {
  const start = performance.now()
  for (let i = 0; i < 7200 && !s.report; i++) {
    if (i === 60) s.command('attack-my-target')
    if (i === 600) s.command('engage-freely')
    s.step({
      flight: { throttle: 0.68, roll: i % 900 < 450 ? 0.25 : -0.25, pitch: 0 },
      trigger: i % 240 < 30,
    })
  }
  const elapsed = performance.now() - start
  const result = { tick: s.tick, metrics: { ...s.metrics }, outcome: s.report?.outcome,
    aircraft: roles.map(role => {
      const a = s.aircraft(role)
      return { state: a.state, damage: a.damage, stats: a.stats }
    }) }
  if (process.env.C11_BENCH) console.log({ msPerTick: elapsed / s.tick, ticks: s.tick, ...s.metrics })
  return result
}

it('replays a scripted Regular 2v2 on game terrain with matching states and statistics', () => {
  const s = new CombatSession(surface, { difficulty: 'Regular', seed: 91 })
  const first = run(s)
  expect(first.metrics.shots).toBeGreaterThan(0)
  expect(first.aircraft.reduce((n, a) => n + a.stats.shots, 0)).toBe(first.metrics.shots)
  expect(first.aircraft.reduce((n, a) => n + a.stats.hitsReceived, 0)).toBe(first.metrics.hits)
  s.restart()
  expect(run(s)).toEqual(first)
}, 30000)

it('keeps enemy kills separate from friendly losses and rejects orders to a lost wingman', () => {
  const poses = { ...lineup(), wingman: pose(0, -100), enemyLead: pose(-200, -400) }
  const s = new CombatSession(flat, { poses, layout: { shape: 'trail', spacing: 60 } })
  s.command('form-up')
  for (let i = 0; i < 110 && !s.aircraft('wingman').damage.destroyed; i++) s.step(fire)
  expect(s.aircraft('player').stats).toMatchObject({ friendlyKills: 1, kills: 0 })
  expect(s.command('help-me')).toBe(false)
  expect(s.formation({ shape: 'v', spacing: 55 })).toBe(false)
  expect(s.phase).toBe('active')
})

it('stops new fire during resolution and clears pending rounds on restart', () => {
  const poses = { ...lineup(), enemyLead: pose(200, -200, 0), enemyWing: pose(-200, -200, 0) }
  const s = new CombatSession(flat, { poses })
  expect(s.step(fire)!.shots).toHaveLength(2)
  expect(s.phase).toBe('resolving')
  expect(s.command('form-up')).toBe(false)
  for (let i = 0; i < 12; i++) expect(s.step(fire)!.shots).toHaveLength(0)
  s.restart()
  expect(s.aircraft('player').projectiles).toEqual([])
  expect(s.step(level)!.report?.outcome).toBe('victory')
})

it('awards the team victory to a surviving wingman after the player crashes', () => {
  const poses = { ...lineup(), player: pose(0, 0, 0) }
  const s = new CombatSession((_, z) => z < -121 ? 300 : 0, { poses })
  s.step(level)
  expect(s.phase).toBe('active')
  for (let i = 0; i < 5 && !s.report; i++) s.step(level)
  expect(s.report?.outcome).toBe('victory')
  expect(s.aircraft('player').stats.loss?.cause).toBe('ground-impact')
  expect(s.aircraft('wingman').stats.loss).toBeNull()
})

it('ends a fight with a player kill and reconstructs the same frozen combat report on replay', () => {
  const s = new CombatSession(flat, { poses: { ...lineup(), enemyWing: pose(400, -100, 0) } })
  function finish() {
    s.command('form-up')
    for (let i = 0; i < 250 && !s.report; i++) s.step(fire)
    const report = s.report!
    expect(report.outcome).toBe('victory')
    const player = report.aircraft.find(a => a.id === ids.player)!
    const victim = report.aircraft.find(a => a.id === ids.enemyLead)!
    expect(player.stats.kills).toBe(1)
    expect(victim.stats.loss?.shooterId).toBe(ids.player)
    expect(victim.stats.damageByShooter[ids.player]).toBe(player.stats.damageDealt)
    expect(s.step(fire)).toBeNull()
    return report
  }
  const first = finish()
  s.restart()
  expect(finish()).toEqual(first)
})
