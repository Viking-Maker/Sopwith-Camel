import { createPadNavigation } from './diagnostics/gamepad-nav'
import { pollController } from './diagnostics/live/devices'
import { REVISION } from 'three'

declare const __BUILD_ID__: string

const status = document.querySelector('[role="status"]')
if (!status) throw new Error('Missing boot status')
status.textContent = `Ready · Build ${__BUILD_ID__} · Three.js r${REVISION}`


const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.home-actions a'))
const nav = createPadNavigation()
let request = 0
function poll() {
  const { controller } = pollController(navigator)
  if (controller.status === 'connected' && document.activeElement === document.body) {
    links[0]?.focus()
  }
  const action = nav.sample(controller, performance.now())
  if (action === 'right' || action === 'down' || action === 'left' || action === 'up') {
    const activeIndex = links.indexOf(document.activeElement as HTMLAnchorElement)
    const delta = action === 'right' || action === 'down' ? 1 : -1
    const nextIndex = activeIndex < 0 ? 0 : (activeIndex + delta + links.length) % links.length
    links[nextIndex]?.focus()
  } else if (action === 'confirm') {
    const focused = links.find(link => link === document.activeElement) ?? links[0]
    focused?.click()
  }
  request = requestAnimationFrame(poll)
}
window.addEventListener('pageshow', () => { request = requestAnimationFrame(poll) })
window.addEventListener('pagehide', () => cancelAnimationFrame(request))
window.addEventListener('blur', nav.reset)
