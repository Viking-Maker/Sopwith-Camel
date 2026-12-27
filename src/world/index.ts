export type {
  AirfieldSpec,
  CountrysideWorldInstance,
  CountrysideWorldSpec,
  TerrainSurfaceType,
  WorldBounds2D,
  WorldBuildOptions,
  WorldEnvironmentState,
  WorldLandmark,
  WorldQualityPreset,
  WorldStats,
  WorldTimeOfDay,
} from './types.ts'

export {
  createSeededRandom,
  distanceToCountryRoad,
  isPointInBounds2D,
  isPointOnRunway,
  isPointInServiceZone,
  sampleRiverCenterX,
  sampleRiverHalfWidth,
  sampleSurfaceType,
  sampleTerrainHeight,
  sampleTerrainNormal,
  WESTERN_FRONT_AIRFIELD,
  WESTERN_FRONT_WORLD_SPEC,
} from './terrain.ts'

export { createWorldTextureSet, type WorldTextureSet } from './textures.ts'

export {
  createCountrysideWorld,
  getAtmospherePalette,
  type AtmospherePalette,
} from './countryside-world.ts'
