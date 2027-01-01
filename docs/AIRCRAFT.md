# Aircraft roster

Begin with **Sopwith Camel vs Fokker Dr.I**. Tune the Camel for responsive turns and make the triplane a dangerous close opponent. Use the same physics rules for both. The player flies Allied aircraft only. Central Powers entries below are AI opponents. Test AI behavior and balance without requiring a player cockpit or player controls for German aircraft.

## Candidate roster

| Side | Aircraft | Gameplay role |
| --- | --- | --- |
| Allied | SE5a, SPAD XIII | Speed and diving attacks |
| Allied | Nieuport 17, Airco DH.2 | Agile earlier fighters |
| Allied | Bristol F.2 Fighter | Two-seat combat |
| Allied | Handley Page O/400 | Heavy bombing |
| Allied | Sopwith Dolphin, Snipe | Late-war options |
| Central Powers | Fokker Eindecker | Early fighter |
| Central Powers | Albatros D.I, D.II, D.Va | Progressive fighter variants |
| Central Powers | Pfalz D.III | Diving attacks |
| Central Powers | Fokker D.VII, D.VIII | Late-war fighters |
| Central Powers | Gotha G.V | Heavy bombing |

Validate service dates, theaters, markings, units, weapon fit and specifications before scheduling historical missions. Earlier chapters also need suitable reconnaissance types. Keep historical references separate from arcade tuning.

## Data contract

Give each type a stable ID, faction, service window, role, crew, model, liveries, attachment points, weapons, audio family, component limits and tuning values. Store speed in m/s, distance in meters and time in seconds internally. Keep individual airframe ID, location, damage, wear, availability and service history separate.

A model must expose propeller, wings, control surfaces, engine, gun mounts and landing gear for motion and damage. Provide simpler distant geometry. Check scale, silhouette, gun direction, wheel contact, camera clearance and component hit regions before enabling a new type.

## Implemented foundation: Sopwith Camel F.1 (`sopwith-camel-f1`)

Task **A03** establishes the reusable procedural aircraft architecture in `src/aircraft/` and an independent airfield inspection screen at `/hangar/` (`hangar/index.html`, `src/hangar/`). All geometry and textures are original procedural Three.js and HTML5 Canvas implementations with zero external paid or licensed assets.

### Technical conventions

- **Scale & axes:** 1 world unit = 1 meter, `+Y` up, `-Z` aircraft forward, `+X` aircraft right (starboard), origin near center of mass.
- **Orientation & time:** Root orientation via `THREE.Quaternion` (`instance.quaternion`), animation delta time in seconds.
- **Reusable factory contract:** `AircraftFactory` and `AircraftInstance` (`src/aircraft/types.ts`) expose `spec`, `components` (including `propeller`, `rotaryEngine`, upper/lower `aileron*`, `elevatorLeft`/`elevatorRight`, `rudder`, `wings`, `landingGear`, `pilot`, `scarf`, `guns`, `cockpit`, `fuselage`, `tail`, and `breakaway` sub-assemblies), `attachments` (`gunMuzzles`, `cameras`, `groundContacts`, `engineExhaust`), clamped `setAnimationState()`, `update(dt)`, `setWireframe()`, `getStats()`, and `dispose()`.
- **Configurable markings:** Built-in presets (`No. 70 Sqn RFC "B" · B3889`, `No. 10 (N) Sqn RNAS "N" · B6289`, `No. 209 Sqn RAF "2" · B7270`) and custom `AircraftMarkings` overrides for upper PC10/PC12 finish, clear-doped linen underside, squadron band, code letter, serial number, wheel cover color, and cowling accent.

### Sopwith Camel F.1 (Clerget 9B) dimensions & provenance

| Parameter | Model value | Provenance | Historical source / modeling note |
| --- | ---: | --- | --- |
| Wingspan (upper & lower) | 8.53 m | Verified | 28 ft 0 in equal span (J. M. Bruce, *Profile No. 31*; NASM) |
| Overall length (Clerget 9B) | 5.72 m | Verified | 18 ft 9 in (Bruce, *British Aeroplanes 1914–1918*) |
| Overall height (parked) | 2.59 m | Verified | 8 ft 6 in (Bruce; RAF Museum London) |
| Wing area | 21.46 m² | Verified | 231 sq ft combined upper & lower area, RAF 16 airfoil |
| Wing chord | 1.37 m | Verified | 4 ft 6 in standard F.1 chord |
| Positive wing stagger | 0.46 m | Verified | 18 in forward stagger of upper wing |
| Upper / lower dihedral | 0° / 5° | Verified | Flat upper plane + 5° lower dihedral creating tapered gap |
| Propeller diameter | 2.59 m | Verified | 8 ft 6 in Air Board AB644 two-bladed mahogany propeller |
| Wheel diameter | 0.70 m | Verified | Palmer Aero 700 × 75 mm covered wheels |
| Tailplane span | 2.44 m | Verified | 8 ft 0 in horizontal stabilizer and divided elevators |
| Wing gap at root | 1.48 m | Approximated | Narrows to ~1.14 m at tips due to 5° lower dihedral |
| Undercarriage track | 1.42 m | Approximated | Scaled from F.1 three-view drawings (~4 ft 8 in) |
| Cowling diameter | 0.90 m | Approximated | Sized to enclose 9-cylinder Clerget 9B rotary with cooling aperture |

### Markings & historical details

- Upper surfaces finished in WWI **PC10** olive-brown dope with subtle linen weave and 3D rib-tape relief; undersides in warm **clear-doped linen (CDL)** with light nose castor-oil weathering.
- **RFC/RAF Type A roundels** (1:3:5 red:white:blue, thin white border on PC10) on upper-wing tops, lower-wing undersides, and fuselage sides.
- **WWI RFC rudder stripes** in historically accurate 1917–1918 order: **Blue forward (hinge), White center, Red aft (trailing edge)**.
- **Open cockpit** with stitched leather surround, varnished mahogany 5-gauge instrument board, framed windscreen, twin synchronized Vickers Mk.I machine guns under the signature hump, Aldis optical sight, and seated pilot with leather helmet, brass goggles, and airflow-animated white silk scarf.

### Measured performance & LOD budgets

Measured via `/hangar/` (`getStats()` and `THREE.WebGLRenderer.info.render`, on-demand `PCFShadowMap` updates):

| Detail level | Aircraft triangles | Aircraft draw calls | Total hangar draw calls | Est. geometry memory | Est. texture memory | Est. total asset memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| High (`high`) | 21,730 | 48 | 52 | 1.01 MB | 9.85 MB | 10.86 MB |
| Low (`low`) | 8,332 | 42 | 46 | 0.38 MB | 2.49 MB | 2.88 MB |

### Historical references

1. J. M. Bruce, *Profile Publications No. 31: The Sopwith Camel F.1* (1965).
2. J. M. Bruce, *British Aeroplanes 1914–1918* (Putnam, 1957/1969).
3. J. M. Bruce, *Windsock Datafile 26: Sopwith Camel* (Albatros Publications, 1990).
4. National Air and Space Museum (F.1 B6291) and Royal Air Force Museum London (F.1 F6314) archival specifications.
5. Air Board Drawing AB644 (2.59 m Clerget 9B propeller) and Palmer Aero 700 × 75 mm tire specifications.

## AG21 · August 1914 opening candidate (Owner review)

> **Status:** Research recommendation only. **No fleet, 3D model, cockpit, or art assets are commissioned yet.** Await owner approval before starting Astra25 / AG25.

To open [Chapter 1 — The Dawn of Air Warfare](ROADMAP.md#chapter-1--the-dawn-of-air-warfare) in August 1914 without depending on a late-war fighter, this comparison evaluates two documented Royal Flying Corps (RFC) reconnaissance aircraft that both participated in the RFC's opening operational reconnaissance on **19 August 1914** ([RAF Museum](https://www.rafmuseum.org.uk/blog/a-few-of-the-first-the-rfc-august-1914/)).

### Side-by-side comparison: B.E.2a vs Blériot XI / XI-2

| Criterion | Royal Aircraft Factory B.E.2a | Blériot XI / XI-2 (Militaire) |
| --- | --- | --- |
| **Date in service** | August 1914 (crossed Channel 13 Aug 1914; active ops 19 Aug 1914) | August 1914 (pre-war monoplane; active ops 19 Aug 1914 alongside B.E.2a) |
| **Unit** | **No. 2 Squadron, RFC** (also No. 4 Sqn; both standardized on B.E.2a) | **No. 3 Squadron, RFC** (mixed unit of Blériot XI and Henri Farman) |
| **Actual field (Aug 1914)** | **Maubeuge, France** (forward concentration hub; pre-war French military landing ground at Pont-Allant) | **Maubeuge, France** (shared BEF/RFC forward concentration area before the Great Retreat) |
| **Configuration & crew** | Two-seat tractor biplane; **observer in front cockpit**, pilot in rear cockpit | Monoplane (XI single-seat / XI-2 tandem two-seat military tractor) |
| **Reconnaissance role** | Standard tactical & strategic reconnaissance; stable observation platform | Early tactical scouting; mixed fleet supplemented by impressed civil aircraft |
| **Lateral control** | **Wing warping** (pre-aileron; hinged ailerons arrived on late B.E.2b/B.E.2c) | **Wing warping** |
| **Engine** | 1 × 70 hp Renault air-cooled V-8 | 1 × 50–70 hp Gnome 7-cylinder rotary (sub-variant dependent) |
| **Approx. wingspan / length** | ~11.77 m (38 ft 7.5 in) / ~9.08 m (29 ft 6.5 in) | ~8.89–10.3 m (29 ft 2 in–33 ft 11 in) / ~7.62–8.5 m |
| **Approx. max speed** | ~112 km/h (70 mph) at sea level | ~90–95 km/h (56–59 mph) |
| **Approx. ceiling / endurance** | ~3,050 m (10,000 ft) / ~3 hours | Lower altitude & shorter endurance; sub-variant dependent |
| **Armament (Aug 1914)** | **None fitted** (unarmed by design; observers occasionally carried personal firearms or light hand-dropped bombs) | **None fitted** (unarmed by design; personal firearms only if carried) |
| **Plausible opposition** | Unarmed German **Etrich / Rumpler Taube** monoplanes (German *Feldflieger-Abteilungen* supporting 1st Army at Mons); German infantry rifle fire from the ground (e.g., 22 Aug 1914) | Same: unarmed German **Taube** reconnaissance monoplanes and ground infantry rifle fire |

### Recommendation for owner review

- **Recommend: Royal Aircraft Factory B.E.2a** (No. 2 Squadron, RFC) as the sole player aircraft for the Chapter 1 opening (*First Orders*).
- **Why B.E.2a over Blériot XI:**
  1. **Unit standardization & historical focus:** No. 2 Squadron was wholly equipped with the B.E.2a (rather than No. 3 Squadron's mixed Blériot/Farman fleet), matching the candidate already highlighted in [ROADMAP.md](ROADMAP.md#chapter-1--the-dawn-of-air-warfare).
  2. **Clear visual contrast with the Camel:** A larger, slower (~70 mph), wing-warping, unarmed two-seat reconnaissance biplane makes the later progression to armed fighters and the Sopwith Camel feel dramatic.
  3. **Gameplay fit:** The slightly higher speed (~31 m/s vs ~25–26 m/s) and stable two-seat layout support a crisp 3–4 minute out-and-back reconnaissance loop with automatic observer confirmation and no camera minigame.
  4. **Historical encounter path:** No. 2 Squadron's B.E.2a crews actually participated in the 25 August 1914 forced landing of a German *Taube* (Lts. Harvey-Kelly and Mansfield), which neatly grounds the later *First Contact* scenario without inventing early dogfights.
- **Opposition rule:** Keep German aircraft (starting with an AI-only *Taube* for *First Contact*) strictly non-playable per [Decision 07](DECISIONS.md#revisions).

### Cited sources

1. Royal Air Force Museum, [*A Few of the First: The RFC, August 1914*](https://www.rafmuseum.org.uk/blog/a-few-of-the-first-the-rfc-august-1914/) — No. 2 Squadron B.E.2a deployment (13 Aug 1914), 19 Aug 1914 opening reconnaissance alongside a Blériot XI, and the Retreat to the Marne.
2. Royal Air Force Museum, Renault 70 hp / B.E.2 series archival replica references ([rafmuseum.org.uk](https://www.rafmuseum.org.uk/)).
3. *Anciens Aérodromes*, Maubeuge — Pont-Allant (1914 French military landing ground) vs. interwar Maubeuge-Élesmes / La Salmagne ([anciens-aerodromes.com](https://www.anciens-aerodromes.com/)).
4. Secondary specification cross-checks (for provisional dimensions/performance prior to modeling): B.E.2a wing warping, tandem crew layout, and 70 hp Renault V-8; Blériot XI / XI-2 military rotary dimensions; Etrich/Rumpler Taube role in German *Feldflieger-Abteilungen* supporting 1st Army near Mons. **Re-verify exact airframe serials and manufacturing sub-variant drawings before building the 3D model in AG25.**

