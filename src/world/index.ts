export type {
  AirfieldSpec,
  CountrysideWorldInstance,
  CountrysideWorldSpec,
  TerrainSurfaceType,
  WorldBounds2D,
  WorldBuildOptions,
  WorldEnvironmentState,
  WorldLandmark,
  WorldLandmarkKind,
  WorldQualityPreset,
  WorldRoutePolyline,
  WorldSectorPreset,
  WorldStats,
  WorldTimeOfDay,
  WorldTrenchLine,
} from './types.ts'

export {
  createSeededRandom,
  distanceToCountryRoad,
  distanceToSupplyRailway,
  distanceToTrenchBelt,
  getAllWorldLandmarks,
  getWesternFrontWorldSpec,
  isPointInBounds2D,
  isPointOnRunway,
  isPointInServiceZone,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  sampleSurfaceType,
  sampleTerrainHeight,
  sampleTerrainNormal,
  WESTERN_FRONT_AIRFIELD,
  WESTERN_FRONT_SECTOR_SPECS,
  WESTERN_FRONT_WORLD_SPEC,
  WORLD_SECTOR_PRESETS,
} from './terrain.ts'

export { createWorldTextureSet, type WorldTextureSet } from './textures.ts'

export {
  createCountrysideWorld,
  getAtmospherePalette,
  type AtmospherePalette,
} from './countryside-world.ts'
