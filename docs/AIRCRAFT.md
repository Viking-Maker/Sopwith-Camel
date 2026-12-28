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

