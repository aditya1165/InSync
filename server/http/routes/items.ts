import type { z } from 'zod';
import { impactCardSchema } from '#shared/dto/cards.ts';
import { decisionDetailSchema, type DecisionStatusRequest } from '#shared/dto/decisions.ts';
import type { historyQuerySchema, undoParamsSchema, undoRequestSchema } from '#shared/dto/history.ts';
import { linkItemSchema, type createLinkRequestSchema, type LinkReviewRequest } from '#shared/dto/links.ts';
import { mappingItemSchema, type createMappingRequestSchema, type removeMappingRequestSchema, type updateMappingRequestSchema, type verifyMappingRequestSchema } from '#shared/dto/mappings.ts';
import type { ReviewItemActionRequest, reviewQueueQuerySchema } from '#shared/dto/queue.ts';
import type { studyEventRequestSchema } from '#shared/dto/study.ts';
import type { CommandResult } from '../../commands/result.ts';
import type { RouteContext, Registrar } from '../types.ts';
import { HttpError, unwrap } from '../errors.ts';

const undoItemSchemas = { review_item: impactCardSchema, decision: decisionDetailSchema, pr_link: linkItemSchema, component: mappingItemSchema };

function found<T>(value: T | null): T {
  if (value === null) throw new HttpError('NOT_FOUND', 'Item not found.');
  return value;
}

function saved<T>(result: CommandResult<T>, current: () => unknown): T {
  if (!result.ok && result.current && (result.code === 'CHANGED' || result.code === 'CONFLICT')) {
    throw new HttpError(result.code, result.message, { ...result.current, item: current() });
  }
  return unwrap(result);
}

export function registerItemRoutes({ define, deps }: Registrar): void {
  const { human, queries } = deps;
  if (!human) return;
  const persona = (ctx: RouteContext) => ctx.session!.persona!;
  const now = () => deps.clock.now();
  const epoch = () => queries.getSettings().epoch;
  const context = (ctx: RouteContext, input: { epoch: number }) => {
    if (input.epoch !== ctx.session?.epoch) throw new HttpError('RESET', 'This session was reset by the facilitator.');
    return { personaId: persona(ctx), epoch: input.epoch };
  };
  const id = <T extends string | number>(ctx: RouteContext) => (ctx.params as { id: T }).id;
  const decision = (ctx: RouteContext, key: string) => found(queries.getDecisionDetail(persona(ctx), key, now()));
  const link = (ctx: RouteContext, key: number) => found(queries.getLink(persona(ctx), key, now()));
  const impact = (ctx: RouteContext, key: number) => found(queries.getImpactByReviewId(persona(ctx), key, now()));
  const mapping = (ctx: RouteContext, key: string) => found(queries.getMapping(persona(ctx), key, now()));

  define('assessment', (ctx) => {
    const { impact, pr, component, endpoint } = found(queries.getImpactByAssessmentId(persona(ctx), id<number>(ctx), now()));
    return { assessmentId: impact.assessmentId, pr, component, endpoint, impact };
  });

  define('decisions', (ctx) => queries.getDecisionsPage(persona(ctx), now()));
  define('decision', (ctx) => decision(ctx, id<string>(ctx)));
  define('setDecisionStatus', (ctx) => {
    const input = ctx.body as DecisionStatusRequest;
    const decisionId = id<string>(ctx);
    saved(human.setDecisionStatus(context(ctx, input), { ...input, decisionId, supersededBy: input.supersededBy ?? null }), () => decision(ctx, decisionId));
    return decision(ctx, decisionId);
  });

  define('links', (ctx) => ({ links: queries.listLinks(persona(ctx), now()), epoch: epoch() }));
  define('reviewLink', (ctx) => {
    const input = ctx.body as LinkReviewRequest;
    const linkId = id<number>(ctx);
    saved(human.reviewLink(context(ctx, input), { ...input, linkId }), () => queries.getLink(persona(ctx), linkId, now()));
    return link(ctx, linkId);
  });
  define('createLink', (ctx) => {
    const input = ctx.body as z.infer<typeof createLinkRequestSchema>;
    found(queries.getEvidenceTarget(persona(ctx), { kind: 'pr', number: input.prNumber }));
    const result = unwrap(human.createLink(context(ctx, input), input));
    return link(ctx, result.linkId);
  });

  define('reviewQueue', (ctx) => ({ ...queries.getReviewQueue(persona(ctx), ctx.query as z.infer<typeof reviewQueueQuerySchema>, now()), epoch: epoch() }));
  define('reviewItemAction', (ctx) => {
    const input = ctx.body as ReviewItemActionRequest;
    const itemId = id<number>(ctx);
    impact(ctx, itemId);
    const remind = input.remindPreset === undefined ? null : { preset: input.remindPreset, timeZone: input.timeZone ?? null };
    saved(human.reviewItemAction(context(ctx, input), { ...input, itemId, remind }), () => impact(ctx, itemId));
    return impact(ctx, itemId);
  });

  define('history', (ctx) => {
    const { entityType, entityId } = ctx.query as z.infer<typeof historyQuerySchema>;
    if (entityType === 'review_item') impact(ctx, Number(entityId));
    const entity = entityType === undefined || entityId === undefined ? null : { entityType, entityId };
    return { events: queries.getHistory(persona(ctx), entity), epoch: epoch() };
  });
  define('undo', (ctx) => {
    const { type: entityType, id: entityId } = ctx.params as z.infer<typeof undoParamsSchema>;
    const input = ctx.body as z.infer<typeof undoRequestSchema>;
    const current = () => entityType === 'review_item' ? queries.getImpactByReviewId(persona(ctx), Number(entityId), now())
      : entityType === 'decision' ? queries.getDecisionDetail(persona(ctx), entityId, now())
        : entityType === 'pr_link' ? queries.getLink(persona(ctx), Number(entityId), now())
          : queries.getMapping(persona(ctx), entityId, now());
    const { undoneEventId } = saved(human.undo(context(ctx, input), { entityType, entityId, expectedVersion: input.expectedVersion }), current);
    return { undoneEventId, entityType, entityId, item: undoItemSchemas[entityType].nullable().parse(current()) };
  });

  define('mappings', (ctx) => ({ mappings: queries.listMappings(persona(ctx), now()), epoch: epoch() }));
  define('createMapping', (ctx) => {
    const input = ctx.body as z.infer<typeof createMappingRequestSchema>;
    const result = unwrap(human.createMapping(context(ctx, input), input));
    return mapping(ctx, result.componentId);
  });
  define('updateMapping', (ctx) => {
    const input = ctx.body as z.infer<typeof updateMappingRequestSchema>;
    const componentId = id<string>(ctx);
    saved(human.updateMapping(context(ctx, input), { ...input, componentId }), () => mapping(ctx, componentId));
    return mapping(ctx, componentId);
  });
  define('verifyMapping', (ctx) => {
    const input = ctx.body as z.infer<typeof verifyMappingRequestSchema>;
    const componentId = id<string>(ctx);
    saved(human.verifyMapping(context(ctx, input), { ...input, componentId }), () => mapping(ctx, componentId));
    return mapping(ctx, componentId);
  });
  define('removeMapping', (ctx) => {
    const input = ctx.body as z.infer<typeof removeMappingRequestSchema>;
    const componentId = id<string>(ctx);
    saved(human.removeMapping(context(ctx, input), { ...input, componentId }), () => mapping(ctx, componentId));
    return mapping(ctx, componentId);
  });

  define('studyEvent', async (ctx) => {
    const input = ctx.body as z.infer<typeof studyEventRequestSchema>;
    const viewer = persona(ctx);
    const taskEvent = input.event === 'task_started' || input.event === 'task_finished';
    const tasks = taskEvent ? await deps.pipeline?.tasks(viewer) ?? [] : [];
    for (const subjectId of input.subjectIds) {
      const [type, key] = subjectId.split(':');
      if (!key || subjectId !== `${type}:${key}`) throw new HttpError('VALIDATION', 'Send an authorized subject ID.');
      const numericId = /^[1-9]\d*$/.test(key) ? Number(key) : 0;
      const authorized = taskEvent ? type === 'task' && tasks.some(({ number }) => number === numericId)
        : type === 'assessment' ? queries.getImpactByAssessmentId(viewer, numericId, now()) !== null
          : type === 'link' ? queries.getLink(viewer, numericId, now()) !== null
            : type === 'decision' && queries.getDecisionDetail(viewer, key, now()) !== null;
      if (!authorized) throw new HttpError('VALIDATION', 'Send an authorized subject ID.');
    }
    const sessionId = ctx.session!.studySessionId;
    if (!sessionId) throw new HttpError('UNAUTHENTICATED', 'Sign in again to record study events.');
    unwrap(human.recordStudyEvent({ ...context(ctx, input), sessionId }, input));
  });
}
