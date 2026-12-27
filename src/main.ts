import { createPadNavigation } from './diagnostics/gamepad-nav'
import { pollController } from './diagnostics/live/devices'
import { REVISION } from 'three'

declare const __BUILD_ID__: string

const status = document.querySelector('[role="status"]')
if (!status) throw new Error('Missing boot status')
status.textContent = `Ready · Build ${__BUILD_ID__} · Three.js r${REVISION}`


const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.home-actions a'))
if (links.length === 0) throw new Error('Missing home navigation links')

const nav = createPadNavigation()
let request = 0
function focusedIndex(): number {
  const active = document.activeElement
  const idx = links.findIndex(el => el === active)
  return idx >= 0 ? idx : 0
}

function poll() {
  const { controller } = pollController(navigator)
  if (controller.status === 'connected' && document.activeElement === document.body) {
    links[0]?.focus()
  }
  const action = nav.sample(controller, performance.now())
  if (action === 'left' || action === 'up') {
    const next = (focusedIndex() - 1 + links.length) % links.length
    links[next]?.focus()
  } else if (action === 'right' || action === 'down') {
    const next = (focusedIndex() + 1) % links.length
    links[next]?.focus()
  } else if (action === 'confirm') {
    links[focusedIndex()]?.click()
  }
  request = requestAnimationFrame(poll)
}
window.addEventListener('pageshow', () => { request = requestAnimationFrame(poll) })
window.addEventListener('pagehide', () => cancelAnimationFrame(request))
window.addEventListener('blur', nav.reset)
