import type * as THREE from 'three'

/** Rendering detail tier for aircraft geometry and texture complexity. */
export type AircraftDetailLevel = 'high' | 'low'

/** Historical faction alignment for markings and roster metadata. */
export type AircraftFaction = 'allied' | 'central'

/** Individual dimension provenance record distinguishing verified measurements from artistic estimates. */
export interface DimensionRecord {
  /** Metric value in meters (or degrees for angles, kg for mass). */
  readonly value: number
  /** SI or geometric unit label (e.g. 'm', 'deg', 'm2', 'kg'). */
  readonly unit: string
  /** Whether the figure comes from historical technical records or modeling approximation. */
  readonly provenance: 'verified' | 'approximated'
  /** Reference source or modeling rationale. */
  readonly note: string
}

/** Configurable livery and squadron identification markings for an aircraft instance. */
export interface AircraftMarkings {
  /** Unique preset identifier (e.g. 'rfc-70-b1'). */
  readonly id: string
  /** Display label shown in hangar selection UI. */
  readonly label: string
  /** Unit or squadron title. */
  readonly squadron: string
  /** Fuselage serial number painted near the tail (e.g. 'B3889'). */
  readonly serialNumber: string
  /** Large fuselage / top-wing identification letter or number (e.g. 'B', '1', 'N'). */
  readonly codeLetter: string
  /** Optional fuselage identification band behind cockpit (null for none). */
  readonly fuselageBandColor?: string | null
  /** Upper surface dope color (PC10 olive-brown or PC12 darker brown). */
  readonly upperColor: string
  /** Undersurface clear-doped linen color. */
  readonly undersideColor: string
  /** Wheel cover finish color. */
  readonly wheelCoverColor: string
  /** Optional cowling accent stripe color (null for natural weathered aluminum). */
  readonly cowlingAccentColor?: string | null
  /** Optional pilot scarf tint (defaults to vintage ivory white). */
  readonly scarfColor?: string
  /** Optional national cross style for Central Powers liveries ('balkenkreuz' | 'iron-cross'). */
  readonly crossStyle?: 'balkenkreuz' | 'iron-cross'
  /** Optional Fokker factory streaked olive-green finish beneath painted accents. */
  readonly streakedFinish?: boolean
  /** Optional rudder background color override (e.g. white rudder on German triplanes). */
  readonly rudderColor?: string
}

/** Control-surface deflection limits in radians. */
export interface ControlSurfaceLimits {
  /** Maximum upward or downward aileron deflection (rad). */
  readonly aileronMaxRad: number
  /** Maximum upward or downward elevator deflection (rad). */
  readonly elevatorMaxRad: number
  /** Maximum left or right rudder deflection (rad). */
  readonly rudderMaxRad: number
}

/** Static, data-driven aircraft specification aligned with docs/AIRCRAFT.md. */
export interface AircraftSpec {
  readonly id: string
  readonly name: string
  readonly variant: string
  readonly faction: AircraftFaction
  readonly serviceWindow: { readonly from: string; readonly to: string }
  readonly role: string
  readonly crew: number
  readonly engineName: string
  readonly weapons: readonly string[]
  readonly audioFamily: string
  /** Verified and approximated geometric metrics (all linear dimensions in meters). */
  readonly dimensions: {
    readonly wingspan: DimensionRecord
    readonly length: DimensionRecord
    readonly height: DimensionRecord
    readonly wingArea: DimensionRecord
    readonly wingChord: DimensionRecord
    readonly wingGapRoot: DimensionRecord
    readonly wingStagger: DimensionRecord
    readonly upperDihedralDeg: DimensionRecord
    readonly lowerDihedralDeg: DimensionRecord
    readonly propellerDiameter: DimensionRecord
    readonly wheelDiameter: DimensionRecord
    readonly wheelTrack: DimensionRecord
    readonly tailplaneSpan: DimensionRecord
    readonly cowlingDiameter: DimensionRecord
  }
  readonly controlLimits: ControlSurfaceLimits
  /** Ground-resting nose-up pitch angle (radians) so wheels and tail skid touch y = 0. */
  readonly groundPitchRad: number
  /** Vertical offset (meters) to raise aircraft origin above y = 0 when parked at groundPitchRad. */
  readonly groundRestHeight: number
  /** Default livery preset. */
  readonly defaultMarkings: AircraftMarkings
  /** Available historical and configurable livery presets. */
  readonly liveryPresets: readonly AircraftMarkings[]
  /** Historical reference sources consulted for this model. */
  readonly references: readonly string[]
}

/** Clamped runtime animation inputs for an aircraft visual instance. */
export interface AircraftAnimationState {
  /** Propeller angular speed in radians per second (0 = stopped, ~135 rad/s ≈ 1300 RPM). */
  propellerRadPerSec: number
  /** Normalized roll control input in [-1, 1] (+1 rolls right: right aileron up, left down). */
  aileron: number
  /** Normalized pitch control input in [-1, 1] (+1 pitches nose up: elevators trailing edge up). */
  elevator: number
  /** Normalized yaw control input in [-1, 1] (+1 yaws right: rudder trailing edge right). */
  rudder: number
  /** Simulated slipstream speed in m/s driving scarf flutter (0 = gentle breeze, 50 = cruise). */
  airspeedMps: number
}

/** Live analog cockpit gauge readings for first-person instrument rendering. */
export interface CockpitInstrumentsState {
  /** Airspeed in meters per second. */
  readonly airspeedMps: number
  /** Altitude above ground/sea reference in meters. */
  readonly altitudeMeters: number
  /** Engine speed in revolutions per minute (RPM). */
  readonly rpm: number
  /** Magnetic heading in degrees [0, 360). */
  readonly headingDeg: number
  /** Engine oil pressure / health indicator in [0, 1]. */
  readonly oilPressure: number
}

/** Named local-space attachment points for weapons, cameras, ground contact and effects. */
export interface AircraftAttachmentPoints {
  readonly gunMuzzles: {
    readonly left: THREE.Object3D
    readonly right: THREE.Object3D
  }
  readonly cameras: {
    readonly chase: THREE.Object3D
    readonly cockpit: THREE.Object3D
    readonly frontQuarter: THREE.Object3D
  }
  readonly groundContacts: {
    readonly leftWheel: THREE.Object3D
    readonly rightWheel: THREE.Object3D
    readonly tailSkid: THREE.Object3D
  }
  readonly engineExhaust: THREE.Object3D
  /** D04 cowl-side fire anchors aligned with the D03 cowl side surfaces. */
  readonly engineCowl: {
    readonly left: THREE.Object3D
    readonly right: THREE.Object3D
  }
  /** D04 fuel vapour anchors aligned with the D03 fuel tank side and rear-deck surfaces. */
  readonly fuelTank: {
    readonly left: THREE.Object3D
    readonly right: THREE.Object3D
    readonly vent: THREE.Object3D
  }
  /** Optional physical gunsight alignment anchors (rear ring center and front bead). */
  readonly gunsight?: {
    readonly rear: THREE.Object3D
    readonly front: THREE.Object3D
  }
}

/** Optional articulated pilot pivots used by the D05 injury posture controller. */
export interface AircraftPilotRig {
  readonly torso: THREE.Object3D
  readonly head: THREE.Object3D
  readonly leftArm: THREE.Object3D
  readonly rightArm: THREE.Object3D
  readonly injuryMarks: THREE.Object3D | null
}

/** Named structural, animated and breakaway component groups exposed for simulation and damage. */
export interface AircraftComponents {
  readonly fuselage: THREE.Group
  readonly engineCowling: THREE.Group
  readonly rotaryEngine: THREE.Group
  readonly propeller: THREE.Group
  readonly propellerBlades: THREE.Group
  readonly propellerBlurDisc: THREE.Object3D
  readonly wings: THREE.Group
  readonly upperWing: THREE.Group
  readonly middleWing?: THREE.Group
  readonly lowerWingLeft: THREE.Group
  readonly lowerWingRight: THREE.Group
  readonly aileronUpperLeft: THREE.Group
  readonly aileronUpperRight: THREE.Group
  readonly aileronLowerLeft: THREE.Group
  readonly aileronLowerRight: THREE.Group
  readonly strutsAndWires: THREE.Group
  readonly tail: THREE.Group
  readonly horizontalStabilizer: THREE.Group
  readonly elevatorLeft: THREE.Group
  readonly elevatorRight: THREE.Group
  readonly verticalFin: THREE.Group
  readonly rudder: THREE.Group
  readonly landingGear: THREE.Group
  readonly axleWing?: THREE.Group
  readonly wheelLeft: THREE.Group
  readonly wheelRight: THREE.Group
  readonly tailSkid: THREE.Group
  readonly guns: THREE.Group
  readonly cockpit: THREE.Group
  readonly pilot: THREE.Group
  readonly scarf: THREE.Group
  /** Articulated torso/head/arm pivots when the model supports pilot posture. */
  readonly pilotRig?: AircraftPilotRig
  /** Logical sub-assemblies intended for future combat damage and detachment states. */
  readonly breakaway: {
    readonly leftWingBay: THREE.Group
    readonly rightWingBay: THREE.Group
    readonly tailSection: THREE.Group
    readonly undercarriage: THREE.Group
    readonly propellerAssembly: THREE.Group
  }
}

/** Measurable geometry, draw-call and approximate GPU memory metrics for an aircraft instance. */
export interface AircraftStats {
  readonly detailLevel: AircraftDetailLevel
  readonly triangles: number
  readonly vertices: number
  readonly meshCount: number
  readonly estimatedDrawCalls: number
  readonly uniqueGeometries: number
  readonly uniqueMaterials: number
  readonly uniqueTextures: number
  readonly estimatedGeometryBytes: number
  readonly estimatedTextureBytes: number
  readonly estimatedTotalBytes: number
}

/** Construction options accepted by an aircraft factory. */
export interface AircraftBuildOptions {
  /** Detail level ('high' for close inspection/player plane, 'low' for distant/budget rendering). */
  readonly detailLevel?: AircraftDetailLevel
  /** Optional custom or preset identification markings. */
  readonly markings?: Partial<AircraftMarkings>
  /** Whether to render pilot figure in the cockpit (defaults to true). */
  readonly includePilot?: boolean
  /** Whether meshes cast shadows (defaults to true). */
  readonly castShadow?: boolean
  /** Whether meshes receive shadows (defaults to true). */
  readonly receiveShadow?: boolean
}

/** Live Three.js aircraft instance created by an AircraftFactory. */
export interface AircraftInstance {
  readonly spec: AircraftSpec
  readonly detailLevel: AircraftDetailLevel
  readonly markings: AircraftMarkings
  /** Root object oriented with +Y up, -Z forward, +X right, origin near center of mass. */
  readonly root: THREE.Group
  /** Orientation quaternion alias (same reference as root.quaternion). */
  readonly quaternion: THREE.Quaternion
  readonly components: AircraftComponents
  readonly attachments: AircraftAttachmentPoints
  /** Current clamped animation parameters. */
  readonly animationState: Readonly<AircraftAnimationState>
  /** Apply partial animation targets (clamped to physical limits). */
  setAnimationState(partial: Partial<AircraftAnimationState>): void
  /** Update live analog cockpit instrument dials when supported by the aircraft. */
  setCockpitInstruments?(state: CockpitInstrumentsState): void
  /** Advance time-dependent animations (propeller rotation, rotary cylinders, scarf wave). */
  update(deltaSeconds: number): void
  /** Toggle wireframe across all solid aircraft materials. */
  setWireframe(enabled: boolean): void
  /** Return triangle count, draw-call estimate and approximate asset memory. */
  getStats(): AircraftStats
  /** Release all owned GPU geometries, materials and procedural textures. */
  dispose(): void
}

/** Reusable factory contract for constructing historical aircraft types. */
export interface AircraftFactory {
  readonly spec: AircraftSpec
  create(options?: AircraftBuildOptions): AircraftInstance
}
