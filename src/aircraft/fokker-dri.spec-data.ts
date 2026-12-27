import type { AircraftMarkings, AircraftSpec } from './types.ts'

/**
 * Default iconic crimson-red Jagdstaffel 11 markings (inspired by Fok. Dr.I 425/17, Spring 1918).
 * Tuned to weathered WWI aviation-painting vermilion-crimson rather than glossy modern red.
 */
export const FOKKER_LIVERY_RICHTHOFEN_425: AircraftMarkings = {
  id: 'jasta-11-425-17',
  label: 'Jasta 11 Red ("425/17" · Spring 1918)',
  squadron: 'Jagdstaffel 11 (JG I)',
  serialNumber: '425/17',
  codeLetter: 'I',
  fuselageBandColor: null,
  upperColor: '#8d2620',
  undersideColor: '#83231e',
  wheelCoverColor: '#8d2620',
  cowlingAccentColor: '#86221c',
  scarfColor: '#f3ebd8',
  crossStyle: 'balkenkreuz',
  streakedFinish: false,
  rudderColor: '#ebe3cf',
}

/**
 * Early-1918 Jasta 11 crimson & Fokker factory streaked-olive scheme (inspired by Fok. Dr.I 152/17).
 * Combines weathered red upper wing/nose/tail accents with streaked olive fuselage and pale blue undersides.
 */
export const FOKKER_LIVERY_JASTA11_152: AircraftMarkings = {
  id: 'jasta-11-152-17',
  label: 'Jasta 11 Streaked & Red ("152/17")',
  squadron: 'Jagdstaffel 11 (JG I)',
  serialNumber: '152/17',
  codeLetter: 'II',
  fuselageBandColor: '#8f2720',
  upperColor: '#8f2720',
  undersideColor: '#90adb0',
  wheelCoverColor: '#8f2720',
  cowlingAccentColor: '#88241e',
  scarfColor: '#f3ebd8',
  crossStyle: 'iron-cross',
  streakedFinish: true,
  rudderColor: '#ebe3cf',
}

/**
 * Factory Fokker streaked olive-green & pale sky-blue scheme with crisp black/white Jasta tail band.
 * Demonstrates multi-livery extensibility for additional German squadrons.
 */
export const FOKKER_LIVERY_JASTA19_545: AircraftMarkings = {
  id: 'jasta-19-545-17',
  label: 'Jasta 19 Streaked Olive ("545/17")',
  squadron: 'Jagdstaffel 19 (JG II)',
  serialNumber: '545/17',
  codeLetter: '19',
  fuselageBandColor: '#242628',
  upperColor: '#4c5736',
  undersideColor: '#91aeb1',
  wheelCoverColor: '#242628',
  cowlingAccentColor: '#e7dfc9',
  scarfColor: '#f3ebd8',
  crossStyle: 'balkenkreuz',
  streakedFinish: true,
  rudderColor: '#ebe3cf',
}

/**
 * Historical specification for the Fokker Dr.I Dreidecker (110 hp Oberursel Ur.II rotary).
 *
 * Verified measurements come from Fokker-Flugzeugwerke technical records and archival references;
 * approximated internal geometric figures are explicitly documented.
 */
export const FOKKER_DRI_SPEC: AircraftSpec = {
  id: 'fokker-dri',
  name: 'Fokker Dr.I',
  variant: 'Dreidecker (Oberursel Ur.II)',
  faction: 'central',
  serviceWindow: { from: '1917-08', to: '1918-07' },
  role: 'Single-seat triplane fighter',
  crew: 1,
  engineName: 'Oberursel Ur.II 9-cylinder rotary (110 hp)',
  weapons: ['2 × 7.92 mm synchronized LMG 08/15 Spandau machine guns'],
  audioFamily: 'rotary-9cyl-oberursel',
  dimensions: {
    wingspan: {
      value: 7.19,
      unit: 'm',
      provenance: 'verified',
      note: '23 ft 7 in upper wingspan (including horn-balanced ailerons); middle wing 6.23 m, lower wing 5.73 m (Leaman; Rimell).',
    },
    length: {
      value: 5.77,
      unit: 'm',
      provenance: 'verified',
      note: '18 ft 11 in overall length from Axial propeller hub to balanced rudder trailing edge.',
    },
    height: {
      value: 2.95,
      unit: 'm',
      provenance: 'verified',
      note: '9 ft 8 in overall height standing tail-down on undercarriage and tail skid.',
    },
    wingArea: {
      value: 18.66,
      unit: 'm2',
      provenance: 'verified',
      note: '200.9 sq ft combined three-wing cantilever area (thick box-spar Fokker airfoil).',
    },
    wingChord: {
      value: 1.00,
      unit: 'm',
      provenance: 'verified',
      note: '1.00 m (3 ft 3.4 in) uniform chord across upper, middle, and lower cantilever wings.',
    },
    wingGapRoot: {
      value: 0.78,
      unit: 'm',
      provenance: 'approximated',
      note: 'Approx. 0.78 m vertical spacing per inter-wing tier (~1.58 m lower-to-upper total gap).',
    },
    wingStagger: {
      value: 0.34,
      unit: 'm',
      provenance: 'approximated',
      note: 'Positive forward stagger of ~0.34 m per wing tier (~0.68 m total lower-to-upper stagger).',
    },
    upperDihedralDeg: {
      value: 0,
      unit: 'deg',
      provenance: 'verified',
      note: 'Flat 0° cantilever dihedral across all three wings.',
    },
    lowerDihedralDeg: {
      value: 0,
      unit: 'deg',
      provenance: 'verified',
      note: 'Flat 0° lower cantilever wing mounting flush beneath lower longerons.',
    },
    propellerDiameter: {
      value: 2.62,
      unit: 'm',
      provenance: 'verified',
      note: '2.62 m (8 ft 7 in) Axial two-bladed laminated wooden propeller for Oberursel Ur.II.',
    },
    wheelDiameter: {
      value: 0.71,
      unit: 'm',
      provenance: 'verified',
      note: 'Standard 710 × 85 mm fabric-covered main undercarriage wheels.',
    },
    wheelTrack: {
      value: 1.54,
      unit: 'm',
      provenance: 'approximated',
      note: 'Scaled from Fokker factory three-view drawings spanning the ~1.54 m axle fairing wing.',
    },
    tailplaneSpan: {
      value: 2.80,
      unit: 'm',
      provenance: 'verified',
      note: '2.80 m swept triangular horizontal stabilizer and balanced elevator span.',
    },
    cowlingDiameter: {
      value: 0.90,
      unit: 'm',
      provenance: 'approximated',
      note: 'Horseshoe-profile spun sheet-metal cowling with lower cooling cutout enclosing the Ur.II.',
    },
  },
  controlLimits: {
    aileronMaxRad: (24 * Math.PI) / 180,
    elevatorMaxRad: (26 * Math.PI) / 180,
    rudderMaxRad: (30 * Math.PI) / 180,
  },
  // Tail-down attitude: main wheel bottom (-1.595, -1.04) and tail skid (-0.60, +3.18) touch y = 0 simultaneously
  groundPitchRad: (13.26 * Math.PI) / 180,
  groundRestHeight: 1.314,
  defaultMarkings: FOKKER_LIVERY_RICHTHOFEN_425,
  liveryPresets: [
    FOKKER_LIVERY_RICHTHOFEN_425,
    FOKKER_LIVERY_JASTA11_152,
    FOKKER_LIVERY_JASTA19_545,
  ],
  references: [
    'Paul Leaman, Fokker Dr.I Triplane: A World War One Legend (Classic Publications, 2003)',
    'Ray Rimell, Windsock Datafile Special: Fokker Dr.I (Albatros Publications, 1991)',
    'Peter M. Grosz, Profile Publications No. 55: The Fokker Dr.I (1965)',
    'Fokker-Flugzeugwerke Schwerin factory drawing specifications (upper 7.19 m / mid 6.23 m / lower 5.73 m, length 5.77 m, height 2.95 m)',
    'Oberursel Ur.II 9-cylinder rotary engine & LMG 08/15 Spandau historical installation references',
  ],
}
