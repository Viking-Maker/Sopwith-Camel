import type { Portrait } from './personnel'

// Original cut-paper studies. Only these local drawing parameters enter SVG markup.
interface Study {
  tone: string
  hair: string
  width: number
  style: 'part' | 'wave' | 'cap' | 'crop'
  moustache?: boolean
}
const studies: Record<Portrait, Study> = {
  alder: { tone: '#d4aa78', hair: '#483422', width: 1, style: 'part' },
  birch: { tone: '#986846', hair: '#271f18', width: 1.06, style: 'crop' },
  cedar: { tone: '#c29362', hair: '#35281c', width: .93, style: 'wave', moustache: true },
  elm: { tone: '#e3bb88', hair: '#765333', width: .94, style: 'cap' },
  oak: { tone: '#a47750', hair: '#32241b', width: 1.09, style: 'cap', moustache: true },
  pine: { tone: '#dbb687', hair: '#845c3b', width: 1.06, style: 'wave' },
  ash: { tone: '#845a40', hair: '#241911', width: .98, style: 'part', moustache: true },
  yew: { tone: '#d8aa72', hair: '#51321e', width: .9, style: 'crop' },
}

const styles = {
  cap: `<path fill="#594634" d="M28 39Q2 20 51 12Q112 0 94 34L88 41Z"/>
    <path d="M30 33L93 26L92 37L31 45Z"/><path fill="#473321" d="M30 45L92 35Q90 50 30 45"/>
    <path fill="#d1b37c" d="M50 24l10 2 3-7 3 6 11-4-12 10Z"/>`,
  part: '<path d="M28 53Q19 24 42 20Q61 5 80 22Q100 21 89 52L78 29Q68 44 39 38L33 56Z"/>',
  wave: '<path d="M31 56Q12 31 36 29Q25 20 43 16Q49 23 70 13Q85 11 84 23Q100 20 89 55L83 37Q59 46 46 31Q32 33 31 56"/>',
  crop: '<path d="M30 57Q15 21 50 18Q87 9 91 37L88 54L81 33Q66 39 39 34Z"/>',
}

export function portrait(id: Portrait) {
  const { tone, hair, width, style, moustache } = studies[id]
  return `<svg class="portrait" role="img" aria-label="Sepia service portrait · ${id}" viewBox="0 0 120 148">
    <defs><radialGradient id="studio"><stop stop-color="#e7d6af"/><stop offset="1" stop-color="#897359"/></radialGradient></defs>
    <rect width="120" height="148" fill="url(#studio)"/>
    <path fill="#30251c" d="M-5 148L4 122L42 102H78L114 120L125 148"/>
    <path fill="#614d36" d="M1 148L6 123L39 108L28 126L43 126L36 132L55 148M119 148L112 122L81 108L92 126H79L85 132L68 148"/>
    <path fill="#e8d7b2" d="M39 104L60 141L81 104L74 97H46Z"/>
    <path fill="#3b2a1c" d="M51 112H69L63 121L66 133L60 143L54 132L57 121Z"/>
    <path fill="${tone}" d="M44 83V102L60 113L76 102V81"/>
    <g transform="translate(60 0) scale(${width} 1) translate(-60 0)">
      <path fill="${tone}" d="M33 55Q22 47 28 68L34 74L39 87L53 100Q63 104 71 98L84 83L87 71Q99 50 88 54Q89 19 60 21Q29 21 33 55"/>
      <path fill="#392616" opacity=".35" d="M33 54L39 45L58 53L51 63L38 60L42 77L53 84L55 95L70 95L60 107L43 99L44 91L34 74Z"/>
      <g fill="${hair}">${styles[style]}
      <path d="M36 53Q43 45 56 53L55 56L46 52ZM65 53Q78 45 85 51L74 51L66 56Z"/>
      ${moustache ? '<path d="M61 76Q50 74 44 85L61 80L78 84Q70 73 61 76"/>' : ''}</g>
      <path fill="#f4ddba" d="M40 59Q47 54 54 59Q48 62 40 59M68 58Q76 53 82 58Q76 61 68 58"/>
      <g fill="#392517"><circle cx="48" cy="58" r="2.6"/><circle cx="75" cy="57" r="2.6"/>
      <path d="M59 55L56 72L63 74L67 71L60 71ZM51 82L61 80L72 81L62 83Z"/></g>
      <path fill="#fff1d5" opacity=".38" d="M65 64L81 61L77 70ZM56 87H67L63 90Z"/>
    </g>
    <path fill="#c6aa74" d="M75 132L87 133L90 128L93 133L105 132L95 136L90 139L85 136Z"/>
  </svg>`
}
