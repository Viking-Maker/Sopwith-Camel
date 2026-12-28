import type { Layout, TeamReport, WingmanCommand } from '../simulation/combat-session'
import type { TeamFlight } from './team-flight'

const orders: Record<WingmanCommand, string> = {
  'cover-me': 'Cover me', 'attack-my-target': 'Attack my target',
  'form-up': 'Form up', 'engage-freely': 'Engage freely',
  'help-me': 'Help me', protect: 'Protect leader',
  disengage: 'Disengage', 'return-to-base': 'Return to base',
}
const shapes: Record<Layout['shape'], string> = {
  v: 'V', 'echelon-left': 'Echelon left', 'echelon-right': 'Echelon right',
  'line-abreast': 'Line abreast', trail: 'Trail',
}

const element = (id: string) => document.getElementById(id)!

export function signalMenu(team: TeamFlight, resume: () => void, restart: () => void) {
  const sim = team.session
  const down = team.planes.player.damage.destroyed
  const list = element('signalOrders')
  list.replaceChildren()
  element('shapes').replaceChildren()
  element('signalLayout').hidden = down
  element('signalTitle').textContent = down ? 'Your Camel is down' : 'Wingman signals'
  element('signalBrief').textContent = down ? 'No. 2 fights on. Follow his chase camera or start a fresh sortie.'
    : (sim.targetId ? 'Selected · Dr.I ' + sim.targetId.slice(-1) : 'No enemy in sight') + '   /   Flight paused'
  const add = (label: string, click: () => void, parent = list) => {
    const button = document.createElement('button')
    button.className = 'rfc-chip'
    button.textContent = label
    button.onclick = click
    parent.append(button)
    return button
  }
  const close = element('closeSignals')
  close.textContent = down ? 'Main menu' : 'Cancel'
  close.onclick = down ? () => { location.href = '/' } : resume
  if (down) {
    add('Spectate No. 2', () => { team.spectating = true; resume() })
    add('Restart patrol', restart)
  } else {
    function send(label: string, command: WingmanCommand, shape?: Layout['shape']) {
      sim.paused = false
      if (shape) sim.formation({ shape, spacing: 60 })
      if (sim.command(command)) {
        team.signalUntil = sim.tick + 120
        team.signal = label
      }
      resume()
    }
    for (const kind of Object.keys(orders) as WingmanCommand[]) {
      add(orders[kind], () => send(orders[kind], kind)).disabled = kind === 'attack-my-target' && !sim.targetId
    }
    for (const shape of Object.keys(shapes) as Layout['shape'][]) {
      add(shapes[shape], () => send(shapes[shape], 'form-up', shape), element('shapes'))
    }
  }
  element('signals').hidden = false
  list.querySelector('button')!.focus()
}

export function teamReport(report: TeamReport, difficulty: string) {
  const ledger = element('teamLedger')
  ledger.hidden = false
  ledger.replaceChildren()
  element('reportSerial').textContent = 'RFC · Two-aircraft patrol'
  const outcome = { victory: 'Victory', defeat: 'Defeat', draw: 'Draw' }[report.outcome]
  element('reportOutcome').textContent = outcome
  element('reportCause').textContent = 'RFC patrol · ' + difficulty + ' · ' + Math.round(report.tick / 60) + ' s'
  element('reportStamp').dataset.outcome = report.outcome
  element('reportStamp').textContent = { victory: 'RFC holds', defeat: 'Patrol lost', draw: 'Both lost' }[report.outcome]
  for (const { id, stats, damage } of report.aircraft) {
    const card = document.createElement('section')
    card.className = 'aircraft-card'
    const title = document.createElement('h2')
    title.textContent = id === 'camel-1' ? 'RFC · You' : id === 'camel-2' ? 'RFC · Wingman' : 'DE · Dr.I ' + id.slice(-1)
    const status = document.createElement('p')
    status.textContent = stats.loss ? 'Lost · ' + stats.loss.cause.replace(/-/g, ' ') : damage.onFire ? 'On fire' : 'Survived'
    const row = document.createElement('p')
    row.textContent = stats.shots + ' rounds · ' + stats.hits + ' hits · ' + stats.kills + ' kills'
    const detail = document.createElement('p')
    detail.textContent = stats.hitsReceived + ' hits taken · ' + Math.round(damage.condition.pilot * 100) + '% pilot health'
    const friendly = document.createElement('p')
    friendly.textContent = 'Friendly fire · ' + stats.friendlyHits + ' hits · ' + stats.friendlyKills + ' kills'
    card.append(title, status, row, detail, friendly)
    ledger.append(card)
  }
  element('combatReport').querySelector('.rfc-sheet')!.scrollTop = 0
}
