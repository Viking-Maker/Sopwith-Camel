# Main Menu, Living Airfield & Music (A05)

**Route:** `/` (`index.html`, `src/main.ts`, `src/style.css`, `src/menu/`)  
**Related Modules:** `src/settings/preferences.ts`, `src/audio/music.ts`, `src/audio/tracks.ts`, `src/hangar/entry.ts`  
**Platform Priority:** Xbox Series X Edge, Android Chrome, iPad mini Safari (primary) · Insignia Fire TV Firefox (secondary best-effort, `low` quality tier retained).

---

## Visual Direction & Living 3D Airfield

The main menu evokes a vintage WWI aviation painting brought to life in warm morning sunlight:

- **Palette & materials:** Olive green (`#1e2418`–`#434e35`), antique brass (`#87652c`–`#ebd08c`), parchment cream (`#f4ead2`), weathered leather (`#3a2619`–`#533624`), dark stained wood (`#1c140e`), subtle CSS canvas weave texture, and gold selection highlights (`#f6d57a`).
- **Original branding:** Inline SVG winged RFC/RAF roundel emblem rendered locally with brass gradients, paired with `SOPWITH CAMEL` and `KNIGHTS OF THE WESTERN FRONT` serif typography (no external font CDN dependencies).
- **Reused 3D airfield (`src/menu/airfield-scene.ts`):**
  - Lazily imported via dynamic `import('./menu/airfield-scene.ts')` so the menu UI and fallback illustration are immediately interactive before Three.js, aircraft, or world geometry construct.
  - Reuses `createSopwithCamel()` (`src/aircraft/`) and `createCountrysideWorld()` (`src/world/`) at **Vert Galant Forward Field** (`y = 0` apron).
  - Grounded using `spec.groundPitchRad`, `spec.groundRestHeight`, and exact world-space vertical alignment against `attachments.groundContacts` (`leftWheel`, `rightWheel`, `tailSkid`).
  - Features warm golden morning lighting, subtle atmospheric fog/haze, drifting cumulus deck, animated windsock, Bessonneau canvas hangars, soft radial ground contact shadow decals beneath the wheels and airframe, real `PCFShadowMap` shadows on `medium`/`high`, and an occasional distant low-detail Sopwith Camel flyover when `quality !== 'low'` and reduced motion is off.
  - Non-repetitive slow cinematic camera driven by incommensurate multi-frequency sine curves, framing the aircraft prominently on the **right side** while keeping open breathing room on the left for navigation and panels.
  - Pauses rendering when `document.hidden`, yields briefly after slow frames (> 90 ms) to keep UI responsive on low-power devices, and disposes all GPU resources cleanly on `pagehide`.
- **WebGL fallback:** An original layered SVG/CSS morning airfield painting (`fallback-painting`) renders immediately and stays visible if WebGL is unavailable or fails to initialize.

---

## Navigation & Expandability

`src/menu/menu-data.ts` keeps navigation data-driven and ready for future expansion without exposing unimplemented dead buttons:

- **Primary items:**
  - **Free Flight** → opens submenu with:
    - **Start Airborne** → `/flight/?start=air`
    - **Start on Runway** → `/flight/?start=ground`
    - **Back**
  - **Aircraft Hangar** → `/hangar/`
  - **Explore Battlefield** → `/world/`
  - **Settings** → persistent local preferences panel
- **Secondary utilities:**
  - **Diagnostics** → `/diagnostics/`
  - **Credits** → original music, procedural asset provenance, historical references, build ID
- **Reserved future slots (`FUTURE_MODE_SLOTS`):** `campaign`, `quick-dogfight`, `survival`, `flight-school` (kept in typed data only; not rendered until implemented).

When a submenu, Settings, or Credits panel opens, it renders cleanly in the left column and hides `.menu-column` so the title never bleeds behind the panel and the parked Sopwith Camel remains fully unobstructed on the right.

---

## Reusable Music Lifecycle & Track Assignments

All five original user-provided MP3 files remain intact in the repository root and are cataloged in `src/audio/tracks.ts`:

| Track ID | Filename | Status | Screen |
| --- | --- | --- | --- |
| `menu` | `Sopwith Camel.mp3` | Active | Main Menu (`/`) |
| `hangar` | `Officers' Mess.mp3` | Active | Aircraft Hangar (`/hangar/`) |
| `flight` | `Wings Over France.mp3` | Active | Free Flight (`src/flight/`, untouched) |
| `briefing` | `Morning Briefing.mp3` | Reserved | Future campaign briefings |
| `threat` | `Approaching Threat.mp3` | Reserved | Future combat/interception cues |

- **`Music` (`src/audio/music.ts`)** remains 100% backwards-compatible with `src/flight/entry.ts` while adding `fadeTo()`, `setMuted()`, `isMuted()`, `isPlaying()`, `stop(fadeOutMs)`, and `dispose()`.
- **`createScreenMusicController()` (`src/audio/tracks.ts`)** enforces:
  - Lazy resolution of **only** the active screen's MP3 URL.
  - Explicit user-activated playback (clicking the brass music pill, pressing `M`, or toggling Music Enabled in Settings) so navigating directly to Free Flight or another route never downloads unused MP3s.
  - Looping, smooth volume fades, independent music volume, mute toggle, no duplicate playback, graceful blocked-autoplay handling, and automatic pause/stop on `visibilitychange` / `pagehide`.

---

## Reusable Settings Interface (`GamePreferences`)

`src/settings/preferences.ts` provides a versioned, device-local preferences store backed by `localStorage` (`sopwith-camel.preferences.v1`) with graceful in-memory fallback and JSON sanitization. Codex can import `createPreferencesStore()` later to integrate these preferences directly into flight settings.

```ts
export interface GamePreferences {
  readonly version: 1
  musicEnabled: boolean               // default: true
  musicVolume: number                 // [0, 1], default: 0.35
  graphicsQuality: 'high' | 'medium' | 'low' // default: 'high'
  reducedMenuAnimation: boolean       // default: prefers-reduced-motion
  controllerStickNavigation: boolean  // default: true
}
```

---

## Controls

- **Xbox Controller:** D-pad (and left stick when enabled in Settings) moves focus · **A** selects · **B** returns from submenus/panels · Neutral-arming & repeat protection prevent accidental double-activation.
- **Keyboard:** `ArrowUp`/`ArrowDown` or `Tab` moves focus · `Enter`/`Space` activates · `Escape` returns · `M` toggles music.
- **Mouse / Touch:** All menu controls and settings toggles have generous tap targets with clear focus rings and no hover-only dependencies.

---

## Visual Inspection Captures

| Desktop Main Menu (`1280×720`) | Free Flight Submenu |
| --- | --- |
| ![Desktop Main Menu](screenshots/a05/01-main-menu-desktop.png) | ![Free Flight Submenu](screenshots/a05/02-free-flight-submenu.png) |

| Settings Panel | Television Layout (`1920×1080`) |
| --- | --- |
| ![Settings Panel](screenshots/a05/03-settings-panel.png) | ![TV Layout](screenshots/a05/04-main-menu-tv.png) |

| Landscape Phone (`844×390`) | Aircraft Hangar (with `Officers' Mess` Toggle) |
| --- | --- |
| ![Landscape Phone](screenshots/a05/05-main-menu-phone.png) | ![Aircraft Hangar](screenshots/a05/06-aircraft-hangar.png) |

---

## Verification & Open Limitations

- **Verified automated checks (local VM):**
  - `npm run typecheck` passed.
  - `npm run lint` passed.
  - `npm run test` passed (14 files, 76 tests).
  - `npm run build` passed (`main` chunk ~13.78 kB / 4.41 kB gzip; lazy `airfield-scene` chunk ~7.46 kB / 3.23 kB gzip).
  - Playwright E2E verified `main-menu.spec.ts`, `startup.spec.ts`, `flight.spec.ts`, `hangar.spec.ts`, and `world.spec.ts`.
- **Pre-existing / environment note:** `e2e/live-diagnostics.spec.ts:40` timed out waiting for `frameTiming.status === 'measured'` under headless SwiftShader CPU emulation; `src/diagnostics/` was not modified by A05.
- **Physical device verification pending:** Real GPU frame pacing, audio unlock, and controller feel on Xbox Series X Edge, Android Chrome, iPad mini Safari, and Insignia Fire TV Firefox require physical device testing after merge.
- **Boundary check:** No changes made to `src/flight/`, `src/physics/`, `flight/`, `src/aircraft/`, `src/world/`, or `cloudflare.config.ts`.
