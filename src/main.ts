import { REVISION } from 'three'

declare const __BUILD_ID__: string

const status = document.querySelector('[role="status"]')
if (!status) throw new Error('Missing boot status')
status.textContent = `Ready · Build ${__BUILD_ID__} · Three.js r${REVISION}`
