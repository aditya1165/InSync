import type { z } from 'zod';
import type { retryAssessmentRequestSchema } from '#shared/dto/runs.ts';
import { HttpError, unwrap } from '../errors.ts';
import type { RouteContext, Registrar } from '../types.ts';

export function registerRunRoutes({ define, deps }: Registrar): void {
  if (!deps.pipeline) return;
  const pipeline = () => deps.pipeline!;
  const persona = (ctx: RouteContext) => ctx.session!.persona!;
  const current = (ctx: RouteContext) => {
    if (ctx.session!.epoch !== deps.queries.getSettings().epoch) throw new HttpError('RESET', 'This session was reset by the facilitator.');
  };
  const assigned = async (ctx: RouteContext, taskId: number) => {
    const tasks = await pipeline().tasks(persona(ctx));
    current(ctx);
    if (!tasks.some((task) => task.number === taskId)) throw new HttpError('NOT_FOUND', 'Task not found.');
  };
  const validateWindow = (since: string | undefined, until = deps.clock.now()) => {
    if (since && Date.parse(since) > Date.parse(until)) throw new HttpError('VALIDATION', 'The start must be before the end of the window.');
  };
  define('tasks', async (ctx) => {
    const result = await pipeline().taskList(persona(ctx));
    current(ctx);
    return result;
  });
  define('startCatchup', async (ctx) => {
    const { taskId, since } = ctx.body as { taskId: number; since?: string };
    validateWindow(since);
    await assigned(ctx, taskId);
    return unwrap(pipeline().startCatchup(persona(ctx), taskId, since));
  });
  define('run', (ctx) => {
    const { id } = ctx.params as { id: string };
    const snapshot = pipeline().snapshot(persona(ctx), id);
    if (!snapshot) throw new HttpError('NOT_FOUND', 'Run not found.');
    return snapshot;
  });
  define('latestCatchup', async (ctx) => {
    const { taskId } = ctx.query as { taskId: number };
    await assigned(ctx, taskId);
    return deps.queries.getCatchupView(persona(ctx), taskId, deps.clock.now());
  });
  define('retryAssessment', async (ctx) => {
    const input = ctx.body as z.infer<typeof retryAssessmentRequestSchema>;
    await assigned(ctx, input.taskId);
    return unwrap(pipeline().retryAssessment(persona(ctx), input));
  });
  define('startScan', (ctx) => {
    const { since } = ctx.body as { since?: string };
    validateWindow(since);
    return unwrap(pipeline().startScan(persona(ctx), since));
  });
  define('updates', async (ctx) => {
    const { since, until } = ctx.query as { since: string; until?: string };
    validateWindow(since, until);
    const result = await pipeline().updates(since, until);
    current(ctx);
    return result;
  });
}
