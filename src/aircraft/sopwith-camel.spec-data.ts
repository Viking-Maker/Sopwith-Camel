import type { AircraftMarkings, AircraftSpec } from './types.ts'

/** Default RFC No. 70 Squadron markings (Western Front, late 1917). */
export const CAMEL_LIVERY_RFC_70: AircraftMarkings = {
  id: 'rfc-70-b1',
  label: 'No. 70 Sqn RFC ("B" · B3889)',
  squadron: 'No. 70 Squadron RFC',
  serialNumber: 'B3889',
  codeLetter: 'B',
  fuselageBandColor: '#efe6cf',
  upperColor: '#4c4932',
  undersideColor: '#d9cda9',
  wheelCoverColor: '#4c4932',
  cowlingAccentColor: null,
  scarfColor: '#f5efe0',
}

/** No. 10 (Naval) Squadron RNAS ("Black Flight" style accent, PC12 darker brown). */
export const CAMEL_LIVERY_RNAS_10: AircraftMarkings = {
  id: 'rnas-10-n',
  label: 'No. 10 (N) Sqn RNAS ("N" · B6289)',
  squadron: 'No. 10 (Naval) Squadron RNAS',
  serialNumber: 'B6289',
  codeLetter: 'N',
  fuselageBandColor: '#b73225',
  upperColor: '#4a3d2b',
  undersideColor: '#d6c9a4',
  wheelCoverColor: '#b73225',
  cowlingAccentColor: '#222428',
  scarfColor: '#f7f1e3',
}

/** No. 209 Squadron RAF (Spring 1918, B7270 inspired). */
export const CAMEL_LIVERY_RAF_209: AircraftMarkings = {
  id: 'raf-209-2',
  label: 'No. 209 Sqn RAF ("2" · B7270)',
  squadron: 'No. 209 Squadron RAF',
  serialNumber: 'B7270',
  codeLetter: '2',
  fuselageBandColor: '#efe6cf',
  upperColor: '#504c34',
  undersideColor: '#dad0ae',
  wheelCoverColor: '#1f365c',
  cowlingAccentColor: '#1f365c',
  scarfColor: '#f5efe0',
}

/**
 * Historical specification for the Sopwith Camel F.1 (130 hp Clerget 9B).
 *
 * Verified measurements come from Sopwith factory data and standard historical references.
 * Approximated internal proportions are explicitly marked so future tuning or drawing updates
 * can refine individual figures without ambiguity.
 */
export const SOPWITH_CAMEL_F1_SPEC: AircraftSpec = {
  id: 'sopwith-camel-f1',
  name: 'Sopwith Camel',
  variant: 'F.1 (Clerget 9B)',
  faction: 'allied',
  serviceWindow: { from: '1917-06', to: '1918-11' },
  role: 'Single-seat biplane fighter',
  crew: 1,
  engineName: 'Clerget 9B 9-cylinder rotary (130 hp)',
  weapons: ['2 × 0.303 in (7.7 mm) synchronized Vickers Mk.I machine guns'],
  audioFamily: 'rotary-9cyl-clerget',
  dimensions: {
    wingspan: {
      value: 8.53,
      unit: 'm',
      provenance: 'verified',
      note: '28 ft 0 in equal upper and lower span (Bruce, Profile No. 31; NASM).',
    },
    length: {
      value: 5.72,
      unit: 'm',
      provenance: 'verified',
      note: '18 ft 9 in overall length for Clerget-engined F.1 (Bruce, British Aeroplanes 1914–1918).',
    },
    height: {
      value: 2.59,
      unit: 'm',
      provenance: 'verified',
      note: '8 ft 6 in overall height (Bruce; RAF Museum London).',
    },
    wingArea: {
      value: 21.46,
      unit: 'm2',
      provenance: 'verified',
      note: '231 sq ft combined upper and lower lifting surface (RAF 16 airfoil).',
    },
    wingChord: {
      value: 1.37,
      unit: 'm',
      provenance: 'verified',
      note: '4 ft 6 in standard F.1 wing chord.',
    },
    wingGapRoot: {
      value: 1.48,
      unit: 'm',
      provenance: 'approximated',
      note: 'Tapered gap: ~1.48 m at center section narrowing to ~1.14 m at tips due to 5° lower dihedral and 0° upper wing.',
    },
    wingStagger: {
      value: 0.46,
      unit: 'm',
      provenance: 'verified',
      note: '18 in positive forward stagger of upper mainplane relative to lower mainplane.',
    },
    upperDihedralDeg: {
      value: 0,
      unit: 'deg',
      provenance: 'verified',
      note: 'Flat 0° upper wing introduced by Fred Sigrist for simplified construction.',
    },
    lowerDihedralDeg: {
      value: 5,
      unit: 'deg',
      provenance: 'verified',
      note: '5° upward dihedral on lower wings creating the signature tapered Camel gap.',
    },
    propellerDiameter: {
      value: 2.59,
      unit: 'm',
      provenance: 'verified',
      note: '8 ft 6 in Air Board AB644 two-bladed mahogany tractor propeller for Clerget 9B.',
    },
    wheelDiameter: {
      value: 0.70,
      unit: 'm',
      provenance: 'verified',
      note: 'Palmer Aero 700 × 75 mm wire-spoked wheels with fabric covers.',
    },
    wheelTrack: {
      value: 1.42,
      unit: 'm',
      provenance: 'approximated',
      note: 'Scaled from F.1 three-view drawings (~4 ft 8 in track between main tire centers).',
    },
    tailplaneSpan: {
      value: 2.44,
      unit: 'm',
      provenance: 'verified',
      note: '8 ft 0 in horizontal stabilizer and elevator span.',
    },
    cowlingDiameter: {
      value: 0.90,
      unit: 'm',
      provenance: 'approximated',
      note: 'Spun aluminum rotary cowling sized to enclose the Clerget 9B cylinder ring with lower cooling aperture.',
    },
  },
  controlLimits: {
    aileronMaxRad: (22 * Math.PI) / 180,
    elevatorMaxRad: (25 * Math.PI) / 180,
    rudderMaxRad: (28 * Math.PI) / 180,
  },
  groundPitchRad: (10.6 * Math.PI) / 180,
  groundRestHeight: 1.146,
  defaultMarkings: CAMEL_LIVERY_RFC_70,
  liveryPresets: [CAMEL_LIVERY_RFC_70, CAMEL_LIVERY_RNAS_10, CAMEL_LIVERY_RAF_209],
  references: [
    'J. M. Bruce, Profile Publications No. 31: The Sopwith Camel F.1 (1965)',
    'J. M. Bruce, British Aeroplanes 1914–1918 (Putnam, 1957/1969)',
    'J. M. Bruce, Windsock Datafile 26: Sopwith Camel (Albatros Publications, 1990)',
    'National Air and Space Museum (F.1 B6291) & Royal Air Force Museum London (F.1 F6314) archival specifications',
    'Air Board Drawing AB644 (2.59 m Clerget 9B propeller) & Palmer Aero 700 × 75 mm tire specifications',
  ],
}
