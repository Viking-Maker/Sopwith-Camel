export type MenuPanelId = 'root' | 'campaign' | 'free-flight' | 'settings' | 'credits'

export type MenuItemAction =
  | { readonly kind: 'route'; readonly href: string }
  | { readonly kind: 'panel'; readonly panel: MenuPanelId }

export interface MenuItemSpec {
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  readonly tier: 'primary' | 'secondary'
  readonly action: MenuItemAction
}

export interface FutureModeSlot {
  readonly id: 'survival' | 'flight-school'
  readonly label: string
  readonly targetPhase: string
}

/**
 * Active main menu navigation items.
 * Only implemented routes and working panels are rendered in the live UI.
 */
export const MAIN_MENU_PRIMARY_ITEMS: readonly MenuItemSpec[] = [
  {
    id: 'quick-dogfight',
    label: 'Quick Dogfight',
    subtitle: '1v1 duel or 2v2 patrol vs. Fokker Dr.Is',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?mode=dogfight' },
  },
  {
    id: 'free-flight',
    label: 'Free Flight',
    subtitle: 'Airborne or runway start over Vert Galant',
    tier: 'primary',
    action: { kind: 'panel', panel: 'free-flight' },
  },
  {
    id: 'hangar',
    label: 'Aircraft Hangar',
    subtitle: 'Inspect the Sopwith Camel F.1',
    tier: 'primary',
    action: { kind: 'route', href: '/hangar/' },
  },
  {
    id: 'world',
    label: 'Explore Battlefield',
    subtitle: 'Picardy & Flanders sector preview',
    tier: 'primary',
    action: { kind: 'route', href: '/world/' },
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'HUD, music, graphics & controls',
    tier: 'primary',
    action: { kind: 'panel', panel: 'settings' },
  },
  {
    id: 'campaign',
    label: 'Campaign',
    subtitle: 'Allied squadron headquarters · 1918',
    tier: 'primary',
    action: { kind: 'panel', panel: 'campaign' },
  },
]

export const MAIN_MENU_SECONDARY_ITEMS: readonly MenuItemSpec[] = [
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    tier: 'secondary',
    action: { kind: 'route', href: '/diagnostics/' },
  },
  {
    id: 'credits',
    label: 'Credits',
    tier: 'secondary',
    action: { kind: 'panel', panel: 'credits' },
  },
]

export const FREE_FLIGHT_SUBMENU_ITEMS: readonly MenuItemSpec[] = [
  {
    id: 'start-airborne',
    label: 'Start Airborne',
    subtitle: 'Launch directly into morning skies',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?start=air' },
  },
  {
    id: 'start-runway',
    label: 'Start on Runway',
    subtitle: 'Begin on the Vert Galant grass strip',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?start=ground' },
  },
  {
    id: 'target-practice',
    label: 'Target Practice',
    subtitle: 'Airborne gunnery range with 5 tethered balloons',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?start=air&practice=1' },
  },
  {
    id: 'first-contact',
    label: 'First Contact',
    subtitle: 'One-on-one duel against a Fokker Dr.I',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?start=air&encounter=1' },
  },
  {
    id: 'airfield',
    label: 'Airfield Drill',
    subtitle: 'Land at Vert Galant, service your Camel and scramble again',
    tier: 'primary',
    action: { kind: 'route', href: '/flight/?mode=airfield' },
  },
  {
    id: 'free-flight-back',
    label: 'Back',
    tier: 'secondary',
    action: { kind: 'panel', panel: 'root' },
  },
]

/**
 * Reserved mode slots kept in data for clean future expansion without displaying
 * nonfunctional gameplay buttons on the live menu.
 */
export const FUTURE_MODE_SLOTS: readonly FutureModeSlot[] = [
  { id: 'survival', label: 'Survival', targetPhase: 'Phase 3' },
  { id: 'flight-school', label: 'Flight School', targetPhase: 'Phase 3' },
]
