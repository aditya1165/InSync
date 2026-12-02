// Mapping verification derived at read time (design §4 `component`, §6; R2-16, V1-B, K-2, V-25). Pure.
// Verifying or unverifying never re-analyzes anything: the label is derived here, so "Dependency not
// verified" clears as soon as the mapping is verified on its current mapping_version.
import type { MappingSmState, MappingStatus } from '#shared/enums.ts';

export interface MappingRow {
  readonly mappingStatus: MappingStatus;
  readonly mappingVersion: number;
  readonly verifiedVersion: number | null;
  readonly outdatedReason: string | null;
  readonly removedAt: string | null;
}

export function mappingState(mapping: MappingRow): MappingSmState {
  if (mapping.removedAt !== null) return 'removed';
  if (mapping.outdatedReason !== null) return 'outdated';
  return mapping.mappingStatus === 'verified' && mapping.verifiedVersion === mapping.mappingVersion ? 'verified' : 'not_verified';
}

/** Verified only while verified_version = mapping_version and the mapping isn't outdated or removed. */
export function isMappingVerified(mapping: MappingRow): boolean {
  return mappingState(mapping) === 'verified';
}
