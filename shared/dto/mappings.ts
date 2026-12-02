// Dependency mappings (F2; SM-5; FR-DM-01…08; UD-13, UD-21; V1-B, K-2).
import { z } from 'zod';
import { httpMethodSchema, mappingSmStateSchema } from '../enums.ts';
import { componentIdSchema, pathTemplateSchema, repoPathSchema, taskIdSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';
import { attributionSchema, createEnvelopeSchema, epochSchema, itemEnvelopeShape, mutationEnvelopeShape, versionSchema } from './common.ts';

export const endpointMappingSchema = z.object({
  method: httpMethodSchema,
  pathTemplate: pathTemplateSchema,
  /** Variable/hook names a response is read through (UD-13, D20). */
  responseIdentifiers: z.array(z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/)).min(1),
});

export const mappingItemSchema = z.object({
  id: componentIdSchema,
  name: z.string(),
  status: mappingSmStateSchema,
  statusLabel: labelRefSchema,
  outdatedReason: z.string().nullable(),
  verified: attributionSchema.nullable(),
  paths: z.array(repoPathSchema),
  endpoints: z.array(endpointMappingSchema),
  taskIds: z.array(taskIdSchema),
  /** Bumped only by a material edit (path, endpoint, response identifier); in the fact key (V1-B). */
  mappingVersion: z.number().int().nonnegative(),
  version: versionSchema,
  ...itemEnvelopeShape,
});
export type MappingItem = z.infer<typeof mappingItemSchema>;

export const mappingsResponseSchema = z.object({ mappings: z.array(mappingItemSchema), epoch: epochSchema });

const mappingFieldsShape = {
  name: z.string().min(1).max(120),
  paths: z.array(repoPathSchema).min(1),
  endpoints: z.array(endpointMappingSchema).min(1),
  taskIds: z.array(taskIdSchema),
};

export const createMappingRequestSchema = z.object({ ...mappingFieldsShape, ...createEnvelopeSchema.shape });
export const updateMappingRequestSchema = z.object({ ...mappingFieldsShape, ...mutationEnvelopeShape });
export const verifyMappingRequestSchema = z.object({ action: z.enum(['verify', 'unverify']), ...mutationEnvelopeShape });
export const removeMappingRequestSchema = z.object({ ...mutationEnvelopeShape });
export const mappingParamsSchema = z.object({ id: componentIdSchema });
