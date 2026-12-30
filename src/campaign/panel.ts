import { createSortieReport } from './presentation/sortie-report'
import { createSectorReport } from './presentation/sector-report'
import { createPatrolBriefing } from './presentation/patrol-briefing'
import { assignment, orders, type Mission } from './orders'
import { ageFor, currentPilot, newCampaign, posting, type Campaign } from './campaign'
import { recruit, roll, type Identity } from './personnel'
import { portrait } from './portrait'
import { loadCampaigns, saveNew } from './storage'
import { formatCampaignDate } from './presentation/campaign-date'
import { formatPilotName } from './presentation/pilot-name'
import { buildSquadronNews, createSquadronNews } from './presentation/squadron-news'
import { createSquadronRoll } from './presentation/squadron-roll'
import { createAircraftBoard } from './presentation/aircraft-board'
import { createMissionLog } from './presentation/mission-log'
import { createCampaignSlots } from './presentation/campaign-slot'
import {
  buildStrategicStakes,
  createMissionOrderSummary,
  createMissionStakes,
  createStrategicOverview,
} from './presentation/strategic-stakes'
import './panel.css'

function button(label: string, action: () => void) {
  const el = document.createElement('button')
  el.textContent = label
  el.type = 'button'
  el.onclick = action
  return el
}

export function campaignPanel(exit: () => void) {
  const panel = document.createElement('section')
  panel.className = 'campaign-paper'
  panel.setAttribute('aria-label', 'Squadron campaign')
  let back = exit
  let busy = false
  let stopPaging: (() => void) | undefined

  function sheet(title: string | null, date: string, previous: () => void) {
    stopPaging?.()
    stopPaging = undefined
    panel.classList.remove(
      'campaign-paper--orders',
      'campaign-paper--roll',
      'campaign-paper--news',
      'campaign-paper--aircraft',
      'campaign-paper--mission-log',
    )
    back = previous
    panel.innerHTML = `<header><span>Royal Air Force &nbsp; · &nbsp; Western Front</span><time></time></header>
      ${title === null ? '' : '<h2></h2>'}<div class="paper-body"></div><footer></footer>`
    panel.querySelector('time')!.textContent = formatCampaignDate(date)
    const heading = panel.querySelector('h2')
    if (heading && title !== null) heading.textContent = title
    panel.scrollTop = 0
    return { body: panel.querySelector<HTMLElement>('.paper-body')!, footer: panel.querySelector('footer')! }
  }

  function focusFirst() {
    panel.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true })
  }

  function attachPaging(body: HTMLElement, footer: HTMLElement, backButton: HTMLButtonElement) {
    let previous: HTMLButtonElement | undefined
    let next: HTMLButtonElement | undefined
    let observer: ResizeObserver | undefined

    const step = () => Math.max(120, Math.round(body.clientHeight * 0.82))
    function update() {
      if (!previous || !next) return
      const atTop = body.scrollTop <= 1
      const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
      const focused = document.activeElement
      previous.disabled = atTop
      next.disabled = atBottom
      if (focused === next && atBottom) (atTop ? backButton : previous).focus({ preventScroll: true })
      else if (focused === previous && atTop) (atBottom ? backButton : next).focus({ preventScroll: true })
    }
    function page(direction: number) {
      body.scrollBy({ top: direction * step() })
      update()
    }
    function syncPaging() {
      const overflows = body.scrollHeight > body.clientHeight + 1
      if (overflows && !previous) {
        previous = button('Previous', () => page(-1))
        next = button('Next', () => page(1))
        footer.prepend(previous, next)
        body.addEventListener('scroll', update, { passive: true })
        update()
      } else if (!overflows && previous) {
        const focused = document.activeElement
        const hadPagingFocus = focused === previous || focused === next
        body.removeEventListener('scroll', update)
        previous.remove()
        next!.remove()
        previous = undefined
        next = undefined
        if (hadPagingFocus) backButton.focus({ preventScroll: true })
      } else if (overflows) {
        update()
      }
    }

    syncPaging()
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(syncPaging)
      observer.observe(body)
    }
    stopPaging = () => {
      body.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }

  function desk() {
    const { body, footer } = sheet('Squadron Campaign', posting.date, exit)
    body.innerHTML = '<p>The Final Offensive · Picardy</p><p>Your squadron keeps its aircraft and history when a new pilot takes your place.</p>'
    const start = button('New Campaign', enlist)
    const resume = button('Continue Campaign', () => select())
    footer.append(start, resume, button('Back', exit))
    focusFirst()
  }

  async function select(slot?: string, missionId?: string) {
    const { body, footer } = sheet('Continue Campaign', posting.date, desk)
    body.textContent = 'Opening local records…'
    const returnButton = button('Back', desk)
    footer.append(returnButton)
    returnButton.focus()
    try {
      const { campaigns, unreadable } = await loadCampaigns()
      if (!body.isConnected) return
      const saved = campaigns.find(c => c.id === slot)
      if (saved) return missionId ? report(saved, missionId) : headquarters(saved, 'orders')
      if (campaigns.length === 1 && !unreadable) return headquarters(campaigns[0]!)
      body.replaceChildren()
      if (unreadable || !campaigns.length) {
        const notice = document.createElement('p')
        notice.className = 'campaign-slots__notice'
        notice.textContent = unreadable
          ? 'Some records are damaged or from another version. They have been preserved.'
          : 'No local campaigns yet.'
        body.append(notice)
      }
      if (campaigns.length) body.append(createCampaignSlots(campaigns, c => headquarters(c)))
      if (!campaigns.length) footer.prepend(button('New Campaign', enlist))
      focusFirst()
    } catch {
      body.textContent = 'Cannot open local records. Check browser storage and try again.'
    }
  }

  function enlist() {
    const { body, footer } = sheet('Pilot Personnel Record', posting.date, desk)
    let identity = recruit(Math.random)
    const age = ageFor(Math.random)
    body.innerHTML = `<div class="dossier">
      <div class="photograph"><div></div></div>
      <div class="particulars">
        <div class="entry"><div>Place of origin<strong></strong></div></div>
        <div class="entry"><label>Full name<input type="text" maxlength="48" autocomplete="off" spellcheck="false"></label></div>
        <div class="posting"><span>Age &nbsp; ${age}<br>${posting.rank}</span>
          <b>Assigned<br>${posting.squadron}</b></div>
      </div></div><div role="alert"></div>`
    const input = body.querySelector('input')!
    const photo = body.querySelector<HTMLElement>('.photograph')!
    const [origin, name] = body.querySelectorAll('.entry')
    const alert = body.querySelector('[role=alert]')!
    function refresh() {
      input.value = identity.name
      origin!.querySelector('strong')!.textContent = identity.origin
      photo.firstElementChild!.innerHTML = portrait(identity.portrait)
    }
    function dice(field: keyof Identity) {
      const el = button('⚄', () => {
        identity = roll(identity, field, Math.random)
        if (identity.name.trim()) alert.textContent = ''
        refresh()
      })
      el.className = 'dice'
      el.setAttribute('aria-label', 'Randomize ' + field)
      return el
    }
    photo.append(dice('portrait'))
    origin!.append(dice('origin'))
    name!.append(dice('name'))
    input.oninput = () => {
      identity.name = input.value
      alert.textContent = ''
    }
    input.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing && !event.repeat) void submit()
    }
    async function submit() {
      if (busy) return
      const formattedName = formatPilotName(identity.name)
      if (!formattedName) {
        alert.textContent = 'Enter a name or roll the name die.'
        input.focus()
        return
      }
      busy = true
      const controls = panel.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button')
      controls.forEach(el => { el.disabled = true })
      alert.textContent = 'Filing assignment…'
      try {
        const words = crypto.getRandomValues(new Uint32Array(5))
        const id = Array.from(words.slice(1), n => n.toString(16).padStart(8, '0')).join('')
        const saved = await saveNew(newCampaign(id, words[0]!, { ...identity, name: formattedName }, age))
        headquarters(saved)
      } catch {
        controls.forEach(el => { el.disabled = false })
        alert.textContent = 'Assignment unsaved. Check local storage and retry.'
        accept.focus()
      } finally {
        busy = false
      }
    }
    const accept = button('Accept posting', submit)
    footer.append(accept, button('Back', desk))
    refresh()
    focusFirst()
  }

  function missionOrders(c: Campaign) {
    const { body, footer } = sheet('Mission Orders', c.date, () => headquarters(c, 'orders'))
    const crew = assignment(c)
    if (!crew) body.textContent = c.battlefield.operational ? 'No serviceable aircraft available.' : 'Airfield closed.'
    else {
      const stakes = buildStrategicStakes(c)
      body.append(createStrategicOverview(c))
      for (const key of Object.keys(orders) as Mission[]) {
        const order = orders[key]
        const option = document.createElement('div')
        option.className = 'mission-orders__option'
        option.dataset.mission = key
        option.append(button(order.title, () => {
          const page = sheet(order.title, c.date, () => missionOrders(c))
          panel.classList.add('campaign-paper--orders')
          page.body.append(createPatrolBriefing({
            day: c.date, squadron: c.squadron.name, sector: c.battlefield.sector,
            homeAirfield: c.battlefield.home, pilot: crew.pilot.name, aircraftSerial: crew.plane.id,
            wingman: crew.wing && crew.wing.pilot.name + ' · ' + crew.wing.plane.id,
            objective: order.objective,
            returnInstructions: 'Stop at idle on the Vert Galant runway or green apron. Pause to file your report. Use the apron for service and relaunch.',
            knownThreats: order.knownThreats,
            mission: key,
            map: { viewMode: order.briefingMapView },
          }))
          page.body.append(createMissionStakes(stakes, key))
          const backButton = button('Back', back)
          const launch = button('Launch', () => {
            const query = new URLSearchParams({ mode: 'campaign', slot: c.id, revision: String(c.revision), mission: key })
            location.href = '/flight/?' + query
          })
          page.footer.append(launch, backButton)
          attachPaging(page.body, page.footer, backButton)
          launch.focus({ preventScroll: true })
        }), createMissionOrderSummary(stakes, key))
        body.append(option)
      }
    }
    footer.append(button('Back', back))
    focusFirst()
  }

  function report(c: Campaign, missionId: string) {
    const outcomes = c.history.filter(h => h.missionId === missionId)
    const first = outcomes[0]
    if (!first?.mission) return headquarters(c)
    const { body, footer } = sheet(orders[first.mission].title, first.date, () => headquarters(c, 'orders'))
    panel.classList.add('campaign-paper--orders')
    body.append(createSectorReport(c, missionId))
    for (const outcome of outcomes) {
      body.append(createSortieReport({
        campaign: c, outcomeId: outcome.id, objectiveResult: outcome.objective,
        replacementPilotId: outcome.replacementPilotId,
      }))
    }
    const acknowledge = button('Headquarters', back)
    footer.append(acknowledge)
    attachPaging(body, footer, acknowledge)
    acknowledge.focus({ preventScroll: true })
  }

  function headquarters(c: Campaign, focus: 'roll' | 'newspaper' | 'aircraft' | 'orders' | 'log' = 'roll') {
    const { body, footer } = sheet('Squadron Headquarters', c.date, desk)
    const p = currentPilot(c)
    const field = c.battlefield
    body.innerHTML = `<div class="dossier"><div>${portrait(p.portrait)}</div>
      <div><strong></strong><p></p><p></p></div></div><p></p>`
    body.querySelector('strong')!.textContent = p.rank + ' ' + p.name
    const lines = body.querySelectorAll('p')
    lines[0]!.textContent = `${p.origin} · Age ${p.age} · ${p.sorties} sorties · ${p.victories} victories`
    lines[1]!.textContent = `${c.squadron.name} · ${field.home} · ${field.operational ? 'Operational' : 'Closed'}`
    lines[2]!.textContent = `${field.sector} · Allied control ${field.control}% · Awaiting orders`
    function rollView() {
      const { body: rollBody, footer: rollFooter } = sheet(null, c.date, () => headquarters(c))
      panel.classList.add('campaign-paper--roll')
      rollBody.append(createSquadronRoll(c.pilots, c.squadron.playerId, c.history))
      const backButton = button('Back', () => headquarters(c))
      rollFooter.append(backButton)
      attachPaging(rollBody, rollFooter, backButton)
      focusFirst()
    }
    function newsView() {
      // The edition belongs to the latest filed sortie day, even after the
      // campaign clock has advanced to the next posting day.
      const latestSortieDay = c.history.reduce(
        (latest, outcome) => outcome.date > latest ? outcome.date : latest,
        '',
      )
      const day = latestSortieDay || c.date
      const issue = buildSquadronNews({
        day,
        displayDate: formatCampaignDate(day),
        squadronName: c.squadron.name,
        pilots: c.pilots.map(p => ({ id: p.id, name: p.name })),
        history: c.history,
        sectorTurns: c.sectorTurns,
      })
      const { body: newsBody, footer: newsFooter } = sheet(null, c.date, () => headquarters(c, 'newspaper'))
      panel.classList.add('campaign-paper--news')
      newsBody.append(createSquadronNews(issue))
      const backButton = button('Back', () => headquarters(c, 'newspaper'))
      newsFooter.append(backButton)
      attachPaging(newsBody, newsFooter, backButton)
      focusFirst()
    }
    function aircraftView() {
      const { body: aircraftBody, footer: aircraftFooter } = sheet(null, c.date, () => headquarters(c, 'aircraft'))
      panel.classList.add('campaign-paper--aircraft')
      aircraftBody.append(createAircraftBoard(c.aircraft))
      const backButton = button('Back', () => headquarters(c, 'aircraft'))
      aircraftFooter.append(backButton)
      attachPaging(aircraftBody, aircraftFooter, backButton)
      focusFirst()
    }
    const ordersButton = button('Mission Orders', () => missionOrders(c))
    function missionLogView() {
      const { body: logBody, footer: logFooter } = sheet(null, c.date, () => headquarters(c, 'log'))
      panel.classList.add('campaign-paper--mission-log')
      logBody.append(createMissionLog(c))
      const backButton = button('Back', () => headquarters(c, 'log'))
      logFooter.append(backButton)
      attachPaging(logBody, logFooter, backButton)
      focusFirst()
    }
    const rollButton = button('Squadron roll', rollView)
    const newsButton = button('Latest newspaper', newsView)
    const aircraftButton = button('Aircraft', aircraftView)
    const missionLogButton = button('Mission log', missionLogView)
    footer.append(
      rollButton,
      newsButton,
      aircraftButton,
      missionLogButton,
      ordersButton,
      button('Back', desk),
    )
    const initialFocus = focus === 'orders' ? ordersButton : focus === 'newspaper' ? newsButton : focus === 'aircraft' ? aircraftButton : focus === 'log' ? missionLogButton : rollButton
    initialFocus.focus({ preventScroll: true })
  }

  const params = new URLSearchParams(location.search)
  const slot = params.get('slot')
  if (slot) {
    history.replaceState(null, '', location.pathname)
    void select(slot, params.get('report') ?? undefined)
  } else desk()
  return { panel, goBack: () => { if (!busy) back() } }
}
