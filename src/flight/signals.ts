import type { CampaignMission } from '../campaign/mission'
import type { Layout, TeamReport, WingmanCommand } from '../simulation/combat-session'
import type { TeamFlight } from './team-flight'
import {
  WINGMAN_ORDER_ACKS,
  buildWingmanMenu,
  wingmanActionReason,
  type WingmanMenuInput,
  type WingmanMenuOption,
} from './wingman-orders'

const element = (id: string) => document.getElementById(id)!

function context(team: TeamFlight, mission?: CampaignMission): WingmanMenuInput {
  const wing = team.planes.wingman
  return {
    playerDown: team.planes.player.damage.destroyed,
    present: wing.present,
    destroyed: wing.damage.destroyed,
    grounded: wing.grounded ?? false,
    order: wing.order ?? null,
    status: wing.status,
    departure: wing.departure,
    returning: wing.returningToBase,
    service: mission?.wingmanService ?? null,
    targetAvailable: !!team.session.targetId,
    hasAirfield: !!mission,
    autoActive: !!mission?.wingmanAutoOrder?.active,
  }
}

export function signalMenu(team: TeamFlight, resume: () => void, restart: () => void, mission?: CampaignMission) {
  const sim = team.session
  const down = team.planes.player.damage.destroyed
  const list = element('signalOrders')
  list.replaceChildren()
  element('shapes').replaceChildren()
  element('signalLayout').hidden = true
  element('signalTitle').textContent = down ? 'Your Camel is down' : 'Wingman signals'
  const add = (label: string, click: () => void, parent = list, option?: WingmanMenuOption) => {
    const button = document.createElement('button')
    button.className = 'rfc-chip'
    button.type = 'button'
    button.textContent = label
    if (option) {
      button.dataset.action = option.id
      if (option.disabled) {
        button.disabled = true
        button.title = option.reason ?? 'Unavailable'
      }
    }
    button.onclick = click
    parent.append(button)
    return button
  }
  const close = element('closeSignals')
  close.textContent = down ? 'Main menu' : 'Cancel'
  close.onclick = down ? () => { location.href = '/' } : resume
  if (down) {
    element('signalBrief').textContent = 'No. 2 fights on. Follow his chase camera or start a fresh sortie.'
    add('Spectate No. 2', () => { team.spectating = true; resume() })
    add('Restart patrol', restart)
  } else {
    const model = buildWingmanMenu(context(team, mission))
    element('signalBrief').textContent = model.brief
    function finish(label: string, accepted: boolean, ack = label) {
      if (accepted) {
        team.signalUntil = sim.tick + 120
        team.signal = ack
      }
      resume()
    }
    function send(label: string, command: WingmanCommand, shape?: Layout['shape'], ack = label) {
      sim.paused = false
      if (shape) sim.formation({ shape, spacing: 60 })
      const accepted = sim.command(command)
      if (accepted && mission) mission.clearWingmanAutoOrder()
      finish(label, accepted, ack)
    }
    for (const option of model.orders) {
      add(option.label, () => {
        if (option.disabled) return
        const action = option.action
        if (action.kind === 'command') {
          const ack = WINGMAN_ORDER_ACKS[action.command as keyof typeof WINGMAN_ORDER_ACKS] ?? option.label
          send(option.label, action.command, undefined, ack)
          return
        }
        if (action.kind === 'shape') {
          send(option.label, 'form-up', action.shape)
          return
        }
        if (!mission) return
        sim.paused = false
        if (action.kind === 'return-service-rejoin') {
          const reason = mission.returnServiceRejoin()
          finish(option.label, reason === null, WINGMAN_ORDER_ACKS['return-service-rejoin'])
          return
        }
        if (action.kind === 'take-off-rejoin') {
          const reason = mission.rejoinWingman()
          finish(option.label, reason === null, WINGMAN_ORDER_ACKS['take-off-rejoin'])
          return
        }
        if (action.kind === 'cancel-service') {
          const cancelled = mission.cancelWingmanService()
          finish(option.label, cancelled, WINGMAN_ORDER_ACKS['cancel-service'])
          return
        }
      }, list, option)
    }
    if (model.shapes.length) {
      element('signalLayout').hidden = false
      for (const option of model.shapes) {
        add(option.label, () => {
          if (option.disabled) return
          if (option.action.kind === 'shape') send(option.label, 'form-up', option.action.shape, option.label)
        }, element('shapes'), option)
      }
    }
    const reasons = [...model.orders, ...model.shapes]
      .map(option => option.disabled ? option.reason : null)
      .filter((reason): reason is string => !!reason)
      .map(reason => wingmanActionReason(reason) ?? reason)
    if (reasons.length) {
      const unique = [...new Set(reasons)].filter(reason => !model.brief.includes(reason))
      if (unique.length) element('signalBrief').textContent = `${model.brief} · ${unique.join(' · ')}`
    }
  }
  element('signals').hidden = false
  const enabled = Array.from(element('signals').querySelectorAll<HTMLButtonElement>('button:enabled'))
    .filter(button => !button.closest('[hidden]'))
  ;(enabled.find(button => button.closest('#signalOrders')) ?? enabled[0] ?? close).focus()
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
