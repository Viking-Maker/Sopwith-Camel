import { createPadNavigation } from './diagnostics/gamepad-nav'
import { pollController } from './diagnostics/live/devices'
import { REVISION } from 'three'

declare const __BUILD_ID__: string

const status = document.querySelector('[role="status"]')
if (!status) throw new Error('Missing boot status')
status.textContent = `Ready · Build ${__BUILD_ID__} · Three.js r${REVISION}`


const link = document.querySelector<HTMLAnchorElement>('a[href="/diagnostics/"]')!
const nav = createPadNavigation()
let request = 0
function poll() {
  const { controller } = pollController(navigator)
  if (controller.status === 'connected' && document.activeElement === document.body) link.focus()
  if (nav.sample(controller, performance.now()) === 'confirm') link.click()
  request = requestAnimationFrame(poll)
}
window.addEventListener('pageshow', () => { request = requestAnimationFrame(poll) })
window.addEventListener('pagehide', () => cancelAnimationFrame(request))
window.addEventListener('blur', nav.reset)
