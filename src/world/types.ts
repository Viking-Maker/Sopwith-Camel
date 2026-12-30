import type * as THREE from 'three'

/** Scalable scenery quality preset aligned with docs/PERFORMANCE.md. */
export type WorldQualityPreset = 'low' | 'medium' | 'high'

/** Selectable Western Front sector extent for baseline, production expanded, and 20 km experiment comparisons. */
export type WorldSectorPreset = '4km' | '8km' | '20km'

/** Lighting and atmospheric time-of-day mood. */
export type WorldTimeOfDay = 'morning' | 'midday' | 'dusk'

/** Deterministic ground surface classification for rendering and future ground-physics checks. */
export type TerrainSurfaceType =
  | 'runway'
  | 'apron'
  | 'road'
  | 'railway'
  | 'river'
  | 'village'
  | 'forest'
  | 'trench'
  | 'depot'
  | 'farmland'

/** Axis-aligned horizontal bounding rectangle in world meters (X east, Z south). */
export interface WorldBounds2D {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

/** Data-driven operational airfield metadata ready for Phase 1 takeoff/landing and Phase 4 service rules. */
export interface AirfieldSpec {
  readonly id: string
  readonly name: string
  readonly faction: 'allied' | 'central'
  /** World-space center of the graded airfield plateau (meters). */
  readonly center: readonly [number, number, number]
  /** Graded flat ground elevation in meters. */
  readonly elevation: number
  /** Primary takeoff heading in radians (0 = -Z north). */
  readonly runwayHeadingRad: number
  /** Usable graded grass runway length in meters. */
  readonly runwayLength: number
  /** Usable graded grass runway width in meters. */
  readonly runwayWidth: number
  /** Runway landing/takeoff bounds in world X/Z meters. */
  readonly runwayBounds: WorldBounds2D
  /** Friendly service apron bounds (stop here to repair/resupply/switch in Phase 4). */
  readonly serviceZoneBounds: WorldBounds2D
  /** Default takeoff spawn position (meters) facing -Z along the runway. */
  readonly takeoffSpawn: readonly [number, number, number]
  /** Windsock mast position (meters). */
  readonly windsockPosition: readonly [number, number, number]
  /** Hangar center placements along the apron. */
  readonly hangars: ReadonlyArray<{
    readonly x: number
    readonly z: number
    readonly rotationY: number
  }>
}

/** Named countryside landmark category for VFR navigation, operational maps, and future mission targets. */
export type WorldLandmarkKind =
  | 'airfield'
  | 'village'
  | 'bridge'
  | 'forest'
  | 'river'
  | 'trench'
  | 'depot'
  | 'artillery'

/** Named countryside landmark for VFR navigation, camera framing, and future mission targets. */
export interface WorldLandmark {
  readonly id: string
  readonly name: string
  readonly kind: WorldLandmarkKind
  readonly faction?: 'allied' | 'central' | 'neutral'
  readonly position: readonly [number, number, number]
}

/** Deterministic road, supply route, or railway polyline in world (x, z) meters. */
export interface WorldRoutePolyline {
  readonly id: string
  readonly name: string
  readonly kind: 'road' | 'supply-road' | 'railway'
  readonly points: ReadonlyArray<readonly [number, number]>
}

/** Deterministic front-line or reserve trench belt polyline in world (x, z) meters. */
export interface WorldTrenchLine {
  readonly id: string
  readonly name: string
  readonly faction: 'allied' | 'central'
  readonly points: ReadonlyArray<readonly [number, number]>
}

/** Static, seeded world configuration shared between deterministic terrain math and Three.js rendering. */
export interface CountrysideWorldSpec {
  readonly id: string
  readonly name: string
  readonly sectorPreset: WorldSectorPreset
  readonly seed: number
  /** Total square terrain extent in meters (centered at world origin). */
  readonly sizeMeters: number
  /** Water surface elevation for the meandering river valley in meters. */
  readonly riverWaterLevel: number
  readonly airfield: AirfieldSpec
  /** Core operational-zone landmarks inside the 3 km x 2.5 km briefing/tactical map window. */
  readonly landmarks: readonly WorldLandmark[]
  /** Outer-sector landmarks beyond the operational briefing map frame for expanded battlefield navigation. */
  readonly extendedLandmarks: readonly WorldLandmark[]
  /** Deterministic country roads, supply routes, and narrow-gauge/standard supply railways. */
  readonly routes: readonly WorldRoutePolyline[]
  /** Deterministic Allied and Central Powers trench networks. */
  readonly trenches: readonly WorldTrenchLine[]
}

/** Runtime environmental parameters driving windsock flutter and cloud drift. */
export interface WorldEnvironmentState {
  /** Wind speed in meters per second (0 = calm, 6 = breezy, 14 = gusty). */
  windSpeedMps: number
  /** Wind travel direction in radians around +Y (0 = blowing toward -Z north, PI/2 = blowing east). */
  windDirectionRad: number
  /** Active time-of-day atmosphere preset. */
  timeOfDay: WorldTimeOfDay
}

/** Construction options for creating the procedural 3D countryside and airfield world. */
export interface WorldBuildOptions {
  readonly quality?: WorldQualityPreset
  readonly sectorPreset?: WorldSectorPreset
  readonly timeOfDay?: WorldTimeOfDay
  readonly showZoneGuides?: boolean
  readonly castShadows?: boolean
}

/** Measurable geometry, instance, draw-call, and GPU memory telemetry for the world scene. */
export interface WorldStats {
  readonly quality: WorldQualityPreset
  readonly triangles: number
  readonly vertices: number
  readonly meshCount: number
  readonly instancedObjectCount: number
  readonly estimatedDrawCalls: number
  readonly uniqueGeometries: number
  readonly uniqueMaterials: number
  readonly uniqueTextures: number
  readonly estimatedGeometryBytes: number
  readonly estimatedTextureBytes: number
  readonly estimatedTotalBytes: number
}

/** Live procedural Three.js countryside & airfield world instance. */
export interface CountrysideWorldInstance {
  readonly spec: CountrysideWorldSpec
  readonly quality: WorldQualityPreset
  /** Root Three.js group containing terrain, airfield, countryside, water, and clouds. */
  readonly root: THREE.Group
  /** Named structural sub-groups for toggling visibility, inspection, or culling. */
  readonly groups: {
    readonly terrain: THREE.Group
    readonly airfield: THREE.Group
    readonly countryside: THREE.Group
    readonly water: THREE.Group
    readonly clouds: THREE.Group
    readonly zoneGuides: THREE.Group
  }
  readonly environment: Readonly<WorldEnvironmentState>
  /** Deterministic ground height query at world (x, z) in meters. */
  getTerrainHeight(x: number, z: number): number
  /** Deterministic ground surface type at world (x, z). */
  getSurfaceType(x: number, z: number): TerrainSurfaceType
  /** Update wind speed/direction or time-of-day atmospheric palette. */
  setEnvironment(partial: Partial<WorldEnvironmentState>): void
  /** Advance time-dependent animations (windsock flutter, cloud drift) in seconds. */
  update(deltaSeconds: number): void
  /** Toggle wireframe rendering across terrain and opaque world geometry. */
  setWireframe(enabled: boolean): void
  /** Show or hide runway and friendly service-zone boundary guides. */
  setZoneGuidesVisible(visible: boolean): void
  /** Return triangle count, instance counts, draw calls, and estimated memory bytes. */
  getStats(): WorldStats
  /** Release all owned GPU geometries, materials, and procedural textures. */
  dispose(): void
}
