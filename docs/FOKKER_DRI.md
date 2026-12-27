# Fokker Dr.I Triplane & Hangar Integration (A06)

**Aircraft:** Fokker Dr.I Dreidecker (`Oberursel Ur.II`, 110 hp)  
**Faction / Nationality:** Central Powers — Germany (`Luftstreitkräfte`, 1917–1918)  
**Inspection Route:** `/hangar/` (Inspection only; Sopwith Camel F.1 remains the player's flight aircraft)  
**Modules:** `src/aircraft/fokker-dri.ts`, `src/aircraft/fokker-dri.spec-data.ts`, `src/aircraft/fokker-dri-textures.ts`, `src/aircraft/catalog.ts`, `src/hangar/`

## Historical Proportions & Provenance

All coordinates follow the shared project conventions (`1 unit = 1 meter`, `+Y` up, `-Z` forward, `+X` right, origin near center of mass, quaternions for orientation, seconds for time):

| Dimension | Value | Provenance | Notes |
| --- | ---: | --- | --- |
| Upper wingspan (incl. horn-balanced ailerons) | `7.19 m` | Verified | 23 ft 7 in (Leaman; Rimell; Grosz) |
| Middle wingspan | `6.23 m` | Verified | 20 ft 5 in cantilever box-spar wing with cockpit trailing cutout |
| Lower wingspan | `5.73 m` | Verified | 18 ft 9.5 in flush under lower longerons with curved wingtip skids |
| Overall length | `5.77 m` | Verified | 18 ft 11 in Axial hub to balanced comma rudder trailing edge |
| Overall height (tail-down) | `2.95 m` | Verified | 9 ft 8 in standing on 710 mm wheels and tail skid |
| Wing chord & area | `1.00 m` / `18.66 m²` | Verified | Thick cantilever Fokker airfoil (~13.2% thickness ratio, 0° dihedral) |
| Wing stagger & vertical gap | `0.34 m` / `0.78 m` per tier | Approximated | Positive forward stagger (~0.68 m total), single streamlined interplane strut per side |
| Propeller diameter | `2.62 m` | Verified | Laminated walnut/birch Axial two-bladed wooden propeller |
| Wheel diameter & track | `0.71 m` / `1.54 m` | Verified / Approximated | 710 × 85 mm fabric-covered wheels flanking the miniature Fokker axle wing |
| Tailplane span | `2.80 m` | Verified | Swept triangular horizontal stabilizer, horn-balanced elevators, no fixed vertical fin |
| Ground rest pitch / height | `13.26°` / `1.314 m` | Derived | Grounds left/right main wheels and ash tail skid simultaneously at `y = 0` |

### Key Structural & Visual Signatures
- **Three staggered cantilever wings** with thick Fokker box-spar profile, subtle 3D rib relief, single streamlined interplane strut per side (no interplane cross-bracing wires), inverted-V cabane struts, and horn-balanced upper-wing ailerons.
- **Short welded-steel-tube fuselage** tapering to a vertical sternpost, paired with the iconic **horseshoe open-chin metal cowling** revealing the 9-cylinder **Oberursel Ur.II rotary engine** (finned steel barrels + curved copper induction pipes).
- **Twin synchronized 7.92 mm LMG 08/15 "Spandau" machine guns** atop the forward decking with slotted cooling jackets, brass feed blocks, and iron ring sight.
- **Iconic empennage:** Delta-swept triangular horizontal stabilizer, split horn-balanced elevators, no fixed vertical fin, and white balanced comma-shaped all-moving rudder.
- **Fixed undercarriage with miniature Fokker axle wing**, fabric-covered wheels, curved wingtip skids, and ash tail skid.
- **Multi-livery German texture pipeline (`src/aircraft/fokker-dri-textures.ts`):**
  1. **Jasta 11 Red (`425/17` · Spring 1918)** — Weathered crimson-red finish with crisp late-war `Balkenkreuz` markings, white rudder, and upright `Fok. Dr.I 425/17` side stencils.
  2. **Jasta 11 Streaked & Red (`152/17`)** — Crimson nose/upper wing/tail over hand-brushed Fokker streaked olive fuselage & mid/lower wings, pale `Hellblau` undersides, and 1917 curved `Eisernes Kreuz` (Iron Cross) markings.
  3. **Jasta 19 Streaked Olive (`545/17`)** — Factory Fokker streaked olive upper surfaces, pale blue undersides, cream cowling, and black-and-white squadron fuselage/tail bands.

## Architecture & Attachment Compatibility

`createFokkerDrI(options?)` and `fokkerDrIFactory` implement the shared `AircraftFactory` and `AircraftInstance` contracts in `src/aircraft/types.ts` completely independently of `src/aircraft/sopwith-camel.ts`:
- Exposes `attachments.gunMuzzles.{left,right}`, `attachments.engineExhaust`, `attachments.cameras.{chase,cockpit,frontQuarter}`, and `attachments.groundContacts.{leftWheel,rightWheel,tailSkid}`.
- Exposes all standard `components` (including `middleWing`, `axleWing`, `propeller`, `rotaryEngine`, `aileronUpperLeft/Right`, `elevatorLeft/Right`, `rudder`, `cockpit`, `pilot`, `scarf`, and `breakaway` damage groups).
- Supports multiple independent instances with zero shared mutable animation state, zero per-frame heap allocations in `update(dt)`, wireframe toggling, and idempotent GPU `dispose()`.

## Measured Performance (`1280×720`, Chromium SwiftShader WebGL 2)

| Aircraft & Detail Level | Triangles | Vertices | Est. Draw Calls | Actual Scene Draw Calls | Unique Textures | Est. GPU Memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Fokker Dr.I — High** | `21,362` | `31,286` | `48` | `51` | `13` | `12.84 MB` |
| **Fokker Dr.I — Low** | `7,864` | `11,566` | `44` | `47` | `13` | `3.33 MB` |
| *Sopwith Camel — High (ref)* | *21,730* | *30,568* | *48* | *52* | *13* | *10.86 MB* |
| *Sopwith Camel — Low (ref)* | *8,332* | *11,498* | *42* | *46* | *13* | *2.88 MB* |

## Hangar Inspection Controls (`/hangar/`)

- **Aircraft Selector:** Click/tap **Sopwith Camel** or **Fokker Dr.I** in the top dock row, press `[` / `]` on keyboard, or use Xbox **D-Pad + A** (or **View** button) to switch aircraft cleanly.
- **Dossier Card:** Displays aircraft name, nationality (`Germany · Luftstreitkräfte` vs `Britain · RFC / RNAS / RAF`), status badge (`Inspection Only` vs `Player Flight Aircraft`), role, active livery, and historical specifications (auto-collapses cleanly on landscape phone viewports).
- **Camera & Systems:** 8 curated views (with aircraft-aware close-cockpit framing), orbit/zoom (mouse, touch pinch, keyboard, Xbox sticks/triggers), propeller start/stop, animated control-surface demo, wireframe, High/Low LOD, livery cycling, and Hangar music toggle.

## Visual Inspection Captures

| Hangar Presentation (High + HUD) | Sopwith Camel Comparison |
| --- | --- |
| ![Hangar Presentation](screenshots/a06/01-hangar-presentation.png) | ![Camel Comparison](screenshots/a06/12-camel-comparison.png) |

| Front Three-Quarter | Rear Three-Quarter |
| --- | --- |
| ![Front 3/4](screenshots/a06/02-front-three-quarter.png) | ![Rear 3/4](screenshots/a06/03-rear-three-quarter.png) |

| Front | Rear |
| --- | --- |
| ![Front](screenshots/a06/04-front.png) | ![Rear](screenshots/a06/05-rear.png) |

| Starboard Side (+X) | Port Side (-X) |
| --- | --- |
| ![Starboard Side](screenshots/a06/06-side-starboard.png) | ![Port Side](screenshots/a06/07-side-port.png) |

| Above (Top) | Below (Underside) |
| --- | --- |
| ![Above](screenshots/a06/08-above-top.png) | ![Below](screenshots/a06/09-below-underside.png) |

| Close Cockpit View | Low LOD + Streaked Livery (`152/17`) |
| --- | --- |
| ![Cockpit Closeup](screenshots/a06/10-cockpit-closeup.png) | ![Low LOD Streaked](screenshots/a06/11-low-lod-streaked.png) |

| Landscape Phone Layout (`844×390`) |
| --- |
| ![Landscape Phone](screenshots/a06/13-phone-landscape.png) |

## Asset Provenance & Known Limitations

- **Asset provenance:** 100% original procedural Three.js geometry and Canvas 2D textures generated locally in `src/aircraft/`. Zero external models, licensed textures, or paid runtime AI services.
- **Physical device testing pending:** All automated checks and screenshots ran in headless Chromium with SwiftShader software WebGL. Real GPU performance and touch/controller feel on Xbox Series X Edge, Android Chrome, iPad mini Safari, and Fire TV Firefox remain pending physical hardware verification.
- **Multi-aircraft instancing note:** Individual `createFokkerDrI` instances currently own their own material/texture bundle for full per-instance livery & wireframe independence; when spawning large enemy formations in Phase 2/3, sharing immutable per-livery textures across Low-LOD AI aircraft can further reduce GPU memory.
