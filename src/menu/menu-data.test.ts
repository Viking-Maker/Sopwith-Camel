import { expect, test } from 'vitest'
import {
  FREE_FLIGHT_SUBMENU_ITEMS,
  FUTURE_MODE_SLOTS,
  MAIN_MENU_PRIMARY_ITEMS,
  MAIN_MENU_SECONDARY_ITEMS,
} from './menu-data'

test('main menu exposes required active items and routes without dead buttons', () => {
  expect(MAIN_MENU_PRIMARY_ITEMS.map(item => item.label)).toEqual([
    'Quick Dogfight',
    'Free Flight',
    'Aircraft Hangar',
    'Explore Battlefield',
    'Settings',
  ])
  expect(MAIN_MENU_SECONDARY_ITEMS.map(item => item.label)).toEqual([
    'Diagnostics',
    'Credits',
  ])

  const routeMap = new Map(
    [...MAIN_MENU_PRIMARY_ITEMS, ...MAIN_MENU_SECONDARY_ITEMS]
      .filter(item => item.action.kind === 'route')
      .map(item => [item.id, item.action.kind === 'route' ? item.action.href : '']),
  )
  expect(routeMap.get('quick-dogfight')).toBe('/flight/?mode=dogfight')
  expect(routeMap.get('hangar')).toBe('/hangar/')
  expect(routeMap.get('world')).toBe('/world/')
  expect(routeMap.get('diagnostics')).toBe('/diagnostics/')
})

test('Free Flight submenu routes Start Airborne, Start on Runway, Target Practice, and First Contact', () => {
  const air = FREE_FLIGHT_SUBMENU_ITEMS.find(item => item.id === 'start-airborne')
  const ground = FREE_FLIGHT_SUBMENU_ITEMS.find(item => item.id === 'start-runway')
  const practice = FREE_FLIGHT_SUBMENU_ITEMS.find(item => item.id === 'target-practice')
  const encounter = FREE_FLIGHT_SUBMENU_ITEMS.find(item => item.id === 'first-contact')
  const back = FREE_FLIGHT_SUBMENU_ITEMS.find(item => item.id === 'free-flight-back')

  expect(air?.action).toEqual({ kind: 'route', href: '/flight/?start=air' })
  expect(ground?.action).toEqual({ kind: 'route', href: '/flight/?start=ground' })
  expect(practice?.action).toEqual({ kind: 'route', href: '/flight/?start=air&practice=1' })
  expect(encounter?.action).toEqual({ kind: 'route', href: '/flight/?start=air&encounter=1' })
  expect(back?.action).toEqual({ kind: 'panel', panel: 'root' })
})

test('reserved future mode slots stay documented for expansion', () => {
  expect(FUTURE_MODE_SLOTS.map(slot => slot.id)).toEqual([
    'campaign',
    'survival',
    'flight-school',
  ])
})
