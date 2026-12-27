export type {
  AircraftAnimationState,
  AircraftAttachmentPoints,
  AircraftBuildOptions,
  AircraftComponents,
  AircraftDetailLevel,
  AircraftFaction,
  AircraftFactory,
  AircraftInstance,
  AircraftMarkings,
  AircraftSpec,
  AircraftStats,
  ControlSurfaceLimits,
  DimensionRecord,
} from './types.ts'

export {
  CAMEL_LIVERY_RAF_209,
  CAMEL_LIVERY_RFC_70,
  CAMEL_LIVERY_RNAS_10,
  SOPWITH_CAMEL_F1_SPEC,
} from './sopwith-camel.spec-data.ts'

export { createSopwithCamel, sopwithCamelFactory } from './sopwith-camel.ts'
