// Fictional combinations, not historical rosters. See docs/PILOT_ORIGINS.md.
const names = {
  England: ['Arthur Edwin Harold Walter George Alfred', 'Fletcher Pearce Webb Carter Turner Ward'],
  Scotland: ['Angus Donald Malcolm James Hugh Robert', 'Fraser Kerr McLean Stewart Campbell Reid'],
  Wales: ['Evan David Rhys Owen John Thomas', 'Morgan Price Griffiths Davies Williams Evans'],
  Ireland: ['Patrick Hugh Michael Thomas Francis William', "Byrne Murphy Doyle Kelly O’Brien Ryan"],
  Canada: ['Joseph Henri Louis Albert Charles Ernest', 'Mercier Gagnon Ross Bennett Tremblay Wilson'],
  Australia: ['Frederick Arthur Albert Henry William Edward', 'Walker Brown Taylor Lawson Marshall Harris'],
  'New Zealand': ['Douglas James Frank Herbert Ernest Charles', 'Bell Martin Murray Wilson Scott Miller'],
  'South Africa': ['Pieter Johannes Jacobus Hendrik George William', 'Botha Meyer Smit Jacobs Marais Steyn'],
  India: ['Arjan Karam Kartar Harnam Balwant Gopal', 'Singh Chand Lal'],
  Jamaica: ['Cecil Arthur Cyril George Frederick Samuel', 'Campbell Gordon Grant Hall Brown Bennett'],
  'United States': ['Roy Walter Clarence George Earl Howard', 'Parker Hayes Cooper Mitchell Porter Baker'],
  Argentina: ['Alfred Edward Walter Charles Enrique Guillermo', 'Roberts Davies Hughes Morris Jones Morgan'],
}
export type Origin = keyof typeof names
export const origins = Object.keys(names) as Origin[]
export const portraits = ['alder', 'birch', 'cedar', 'elm', 'oak', 'pine', 'ash', 'yew'] as const
export type Portrait = typeof portraits[number]
export interface Identity {
  origin: Origin
  name: string
  portrait: Portrait
}

export type Random = () => number
function pick<T>(items: readonly T[], random: Random): T {
  return items[Math.floor(random() * items.length)]!
}

function nameFor(origin: Origin, random: Random, previous = '') {
  const [given, family] = names[origin]
  const first = pick(given!.split(' '), random)
  const surnames = family!.split(' ').filter(last => first + ' ' + last !== previous)
  return first + ' ' + pick(surnames, random)
}

export function recruit(random: Random): Identity {
  const origin = pick(origins, random)
  return { origin, name: nameFor(origin, random), portrait: pick(portraits, random) }
}

export function roll(person: Identity, field: keyof Identity, random: Random): Identity {
  switch (field) {
    case 'origin': return { ...person, origin: pick(origins.filter(o => o !== person.origin), random) }
    case 'portrait': return { ...person, portrait: pick(portraits.filter(p => p !== person.portrait), random) }
    case 'name': return { ...person, name: nameFor(person.origin, random, person.name) }
  }
}
