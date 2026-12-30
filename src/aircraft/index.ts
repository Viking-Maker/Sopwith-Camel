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
  AircraftPilotRig,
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

export {
  FOKKER_DRI_SPEC,
  FOKKER_LIVERY_JASTA11_152,
  FOKKER_LIVERY_JASTA19_545,
  FOKKER_LIVERY_RICHTHOFEN_425,
} from './fokker-dri.spec-data.ts'

export { createFokkerDrI, fokkerDrIFactory } from './fokker-dri.ts'

export {
  AIRCRAFT_CATALOG,
  cycleAircraftCatalogId,
  getAircraftCatalogEntry,
  type AircraftCatalogEntry,
  type AircraftCatalogId,
} from './catalog.ts'

export {
  AircraftPilotPosture,
  PILOT_POSTURE_BLEND_SECONDS,
  PILOT_POSTURE_THRESHOLDS,
  createAircraftPilotPosture,
  pilotPostureTier,
  type InjuryEffects,
  type PilotPostureInput,
  type PilotPosturePose,
  type PilotPostureState,
  type PilotPostureTier,
} from './pilot-posture.ts'

export {
  AircraftVisualDamage,
  VISUAL_DAMAGE_THRESHOLDS,
  computeVisualDamageState,
  createAircraftVisualDamage,
  getVisualDamageResourceStats,
  visualDamageSignature,
  visualDamageTier,
  type VisualDamageInput,
  type VisualDamageResourceStats,
  type VisualDamageSectionId,
  type VisualDamageSectionState,
  type VisualDamageState,
  type VisualDamageStats,
  type VisualDamageTier,
} from './visual-damage.ts'
