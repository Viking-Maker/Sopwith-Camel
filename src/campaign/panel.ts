import { ageFor, currentPilot, newCampaign, posting, type Campaign } from './campaign'
import { recruit, roll, type Identity } from './personnel'
import { portrait } from './portrait'
import { loadCampaigns, saveNew } from './storage'
import './panel.css'

function button(label: string, action: () => void) {
  const el = document.createElement('button')
  el.textContent = label
  el.type = 'button'
  el.onclick = action
  return el
}

function displayDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
}

export function campaignPanel(exit: () => void) {
  const panel = document.createElement('section')
  panel.className = 'campaign-paper'
  panel.setAttribute('aria-label', 'Squadron campaign')
  let back = exit
  let busy = false

  function sheet(title: string, date: string, previous: () => void) {
    back = previous
    panel.innerHTML = `<header><span>Royal Air Force &nbsp; · &nbsp; Western Front</span><time></time></header>
      <h2></h2><div class="paper-body"></div><footer></footer>`
    panel.querySelector('time')!.textContent = displayDate(date)
    panel.querySelector('h2')!.textContent = title
    panel.scrollTop = 0
    return { body: panel.querySelector<HTMLElement>('.paper-body')!, footer: panel.querySelector('footer')! }
  }

  function focusFirst() {
    panel.querySelector('button')?.focus({ preventScroll: true })
  }

  function desk() {
    const { body, footer } = sheet('Squadron Campaign', posting.date, exit)
    body.innerHTML = '<p>The Final Offensive · Picardy</p><p>Your squadron keeps its aircraft and history when a new pilot takes your place.</p>'
    const start = button('New Campaign', enlist)
    const resume = button('Continue Campaign', select)
    footer.append(start, resume, button('Back', exit))
    focusFirst()
  }

  async function select() {
    const { body, footer } = sheet('Continue Campaign', posting.date, desk)
    body.textContent = 'Opening local records…'
    const returnButton = button('Back', desk)
    footer.append(returnButton)
    returnButton.focus()
    try {
      const { campaigns, unreadable } = await loadCampaigns()
      if (!body.isConnected) return
      body.textContent = unreadable ? 'Some records are damaged or from another version. They have been preserved.' : ''
      if (!campaigns.length && !unreadable) body.textContent = 'No local campaigns yet.'
      if (campaigns.length === 1 && !unreadable) return headquarters(campaigns[0]!)
      for (const c of campaigns) {
        body.append(button(`${currentPilot(c).name} · ${displayDate(c.date)} · ${c.id.slice(0, 6)}`, () => headquarters(c)))
      }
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
      if (!identity.name.trim()) {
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
        const saved = await saveNew(newCampaign(id, words[0]!, identity, age))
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

  function headquarters(c: Campaign) {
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
    function ledger(title: string, entries: string[], offset = 0) {
      const page = sheet(title, c.date, () => headquarters(c))
      const limit = 4
      for (const entry of entries.slice(offset, offset + limit)) {
        const line = document.createElement('p')
        line.textContent = entry
        page.body.append(line)
      }
      if (!entries.length) page.body.textContent = 'No sorties recorded.'
      if (offset > 0) page.footer.append(button('Previous', () => ledger(title, entries, offset - limit)))
      if (offset + limit < entries.length) page.footer.append(button('Next', () => ledger(title, entries, offset + limit)))
      page.footer.append(button('Back', back))
      focusFirst()
    }
    footer.append(
      button('Squadron roll', () => ledger('Squadron roll', c.pilots.map(member =>
        `${member.id} · ${member.rank} ${member.name} · ${member.id === p.id ? 'You' : member.role} · ${member.status} · ${member.victories} victories`))),
      button('Aircraft', () => ledger('Aircraft', c.aircraft.map(a =>
        `${a.id} · Sopwith Camel F.1 · ${a.status} · ${a.sorties} sorties`))),
      button('Mission log', () => ledger('Mission log', c.history.slice().reverse().map(h =>
        `${displayDate(h.date)} · ${h.pilotId} ${h.fate} · ${h.aircraftId} ${h.condition} · ${h.victories} victories`))),
      button('Back', desk),
    )
    focusFirst()
  }

  desk()
  return { panel, goBack: () => { if (!busy) back() } }
}
