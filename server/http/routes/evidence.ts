import type { z } from 'zod';
import { impactCardSchema } from '#shared/dto/cards.ts';
import { decisionDetailSchema } from '#shared/dto/decisions.ts';
import type { evidenceRetryRequestSchema } from '#shared/dto/evidence.ts';
import { linkItemSchema } from '#shared/dto/links.ts';
import { mappingItemSchema } from '#shared/dto/mappings.ts';
import { decodeEvidenceRef } from '#shared/evidence.ts';
import { HttpError } from '../errors.ts';
import type { Registrar } from '../types.ts';

const itemSchemas = { impact: impactCardSchema, decision: decisionDetailSchema, link: linkItemSchema, mapping: mappingItemSchema };

export function registerEvidenceRoutes({ define, deps }: Registrar): void {
  if (!deps.pipeline) return;
  const assertEpoch = (epoch: number) => {
    if (deps.queries.getSettings().epoch !== epoch) throw new HttpError('RESET', 'This session was reset by the facilitator.');
  };

  define('evidence', async ({ params, session }) => {
    const ref = decodeEvidenceRef((params as { ref: string }).ref);
    if (!ref) throw new HttpError('VALIDATION', 'The evidence reference is not valid.');
    const result = await deps.pipeline!.evidence.get(session!.persona!, ref, session!.epoch);
    assertEpoch(session!.epoch);
    if (!result) throw new HttpError('NOT_FOUND', 'Evidence not found.');
    return result;
  });

  define('retryEvidence', async ({ body, session }) => {
    const { itemRef, epoch } = body as z.infer<typeof evidenceRetryRequestSchema>;
    assertEpoch(epoch);
    if (epoch !== session!.epoch) throw new HttpError('RESET', 'This session was reset by the facilitator.');
    const item = await deps.pipeline!.evidence.retry(session!.persona!, itemRef, epoch);
    assertEpoch(epoch);
    if (!item) throw new HttpError('NOT_FOUND', 'Item not found.');
    return { item: itemSchemas[itemRef.type].parse(item), evidenceState: item.evidenceState, epoch };
  });
}
