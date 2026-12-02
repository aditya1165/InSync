// The baseline format (fixtures/baselines/<mode>.json), loaded by reset (FR-DM-05, FR-EV-04).
// Local event times are offsets from reset. Fixture message refs also move with reset, while live
// message refs use stable Slack timestamps so they still identify the original discussion.
import { z } from 'zod';
import { AI_STATUSES, EVIDENCE_ROLES, HUMAN_STATUSES, PR_STATES, VERSION_CREATORS } from './enums.ts';
import {
  componentIdSchema,
  decisionIdSchema,
  personaIdSchema,
  prNumberSchema,
  repoPathSchema,
  sha256HexSchema,
  slackChannelIdSchema,
  slackTsSchema,
  taskIdSchema,
} from './ids.ts';
import { endpointMappingSchema } from './dto/mappings.ts';
import { fixtureMessageRefSchema } from './fixtures/time.ts';

function observations<R extends z.ZodType>(ref: R) {
  const threadSubjectSchema = z.strictObject({ kind: z.literal('slack_thread'), channelId: slackChannelIdSchema, root: ref });
  return z.discriminatedUnion('kind', [
    threadSubjectSchema.extend({
      key: z.string().min(1),
      fingerprint: sha256HexSchema,
      messageDigests: z.array(z.strictObject({ message: ref, digest: sha256HexSchema })),
      observedAtOffsetMinutes: z.number().int(),
    }),
    z.strictObject({
      kind: z.literal('pr'),
      key: z.string().min(1),
      number: prNumberSchema,
      fingerprint: sha256HexSchema,
      prState: z.enum(PR_STATES),
      baseRef: z.string(),
      referencedThreads: z.array(z.strictObject({ channelId: slackChannelIdSchema, root: ref })),
      observedAtOffsetMinutes: z.number().int(),
    }),
    z.strictObject({
      kind: z.literal('component'),
      key: z.string().min(1),
      componentId: componentIdSchema,
      fingerprint: sha256HexSchema,
      observedAtOffsetMinutes: z.number().int(),
    }),
  ]);
}

export const baselineObservationSchema = observations(fixtureMessageRefSchema);

const baselineStructure = z.strictObject({
  components: z.array(
    z.strictObject({
      id: componentIdSchema,
      name: z.string().min(1),
      paths: z.array(repoPathSchema).min(1),
      endpoints: z.array(endpointMappingSchema).min(1),
      mappingVersion: z.number().int().positive(),
      verified: z.strictObject({ by: personaIdSchema, atOffsetMinutes: z.number().int() }).nullable(),
    }),
  ),
  taskComponents: z.array(z.strictObject({ taskId: taskIdSchema, componentId: componentIdSchema })),
});

function decisions<R extends z.ZodType>(ref: R) {
  return z.array(z.strictObject({
    id: decisionIdSchema,
    channelId: slackChannelIdSchema,
    root: ref,
    versions: z
      .array(z.strictObject({
        versionNo: z.number().int().positive(),
        summary: z.string().min(1),
        aiStatus: z.enum(AI_STATUSES),
        evidence: z.array(z.strictObject({ message: ref, role: z.enum(EVIDENCE_ROLES), digest: sha256HexSchema })).min(1),
        /** The `key` of the thread observation this version was read from (A-7). */
        observationKey: z.string().min(1),
        promptVersion: z.string().min(1),
        createdBy: z.enum(VERSION_CREATORS),
        createdAtOffsetMinutes: z.number().int(),
      }))
      .min(1),
    human: z
      .strictObject({
        status: z.enum(HUMAN_STATUSES),
        by: personaIdSchema,
        atOffsetMinutes: z.number().int(),
        versionNo: z.number().int().positive(),
        supersededBy: decisionIdSchema.nullable(),
      })
      .nullable(),
  }));
}

export const fixtureBaselineSchema = z.strictObject({
  mode: z.literal('fixture'), ...baselineStructure.shape, observations: z.array(baselineObservationSchema), decisions: decisions(fixtureMessageRefSchema),
});
const liveBaselineSchema = z.strictObject({
  mode: z.literal('live'), ...baselineStructure.shape, observations: z.array(observations(slackTsSchema)), decisions: decisions(slackTsSchema),
});
export const baselineSchema = z.discriminatedUnion('mode', [fixtureBaselineSchema, liveBaselineSchema]);
export type FixtureBaseline = z.infer<typeof fixtureBaselineSchema>;
export type Baseline = z.infer<typeof baselineSchema>;
