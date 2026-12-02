import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { runAcceptedSchema } from '#shared/dto/common.ts';
import { runSnapshotSchema } from '#shared/dto/runs.ts';
import { taskIdSchema } from '#shared/ids.ts';
import { createApplication, loadLiveServices } from '../server/main.ts';
import type { LlmLogEvent } from '../server/llm/gateway.ts';
import { createFakeClock } from '../server/sources/clock.ts';

const targets = { firstProgressMs: 1_000, coldP90Ms: 20_000, warmP90Ms: 3_000 };
const pollMs = 400;

function p90(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.9) - 1]!;
}

async function measure(mode: 'fixture' | 'live', taskId: number, pairs: number) {
  const accessCode = randomBytes(24).toString('hex');
  const clock = createFakeClock(new Date().toISOString());
  const attempts = new Map<string, Array<Extract<LlmLogEvent, { event: 'llm.attempt' }>>>();
  const runtime = createApplication({
    initialMode: mode, databaseFile: ':memory:', clock, latency: mode === 'live',
    limits: (limits) => ({ ...limits, spend: { dailyCapUsd: Math.min(limits.spend.dailyCapUsd, 0.05) } }),
    ...(mode === 'live' ? { live: loadLiveServices() } : {}),
    http: { accessCode, adminCode: randomBytes(24).toString('hex'), cookieSecret: randomBytes(32).toString('hex') },
    llmLog(event) {
      if (event.event !== 'llm.attempt' || event.runId === null) return;
      const log = attempts.get(event.runId) ?? [];
      log.push(event);
      attempts.set(event.runId, log);
    },
  });

  let cookie = '';
  async function call(url: string, payload?: object) {
    const result = await runtime.app.inject({
      url, method: payload ? 'POST' : 'GET',
      headers: { host: 'localhost', origin: 'http://localhost', cookie },
      ...(payload ? { payload } : {}),
    });
    if (result.statusCode < 200 || result.statusCode >= 300) throw new Error(`${url} returned HTTP ${result.statusCode}.`);
    cookie = result.headers['set-cookie']?.toString().split(';', 1)[0] ?? cookie;
    return result.json() as unknown;
  }

  async function catchup(since?: string) {
    const start = performance.now();
    const { runId } = runAcceptedSchema.parse(await call('/api/catchups', { taskId, ...(since ? { since } : {}) }));
    const url = `/api/runs/${runId}`;
    let snapshot = runSnapshotSchema.parse(await call(url));
    const firstProgressMs = Math.round(performance.now() - start);
    while (snapshot.status === 'running') {
      if (performance.now() - start > 120_000) throw new Error('Catch-up did not finish within two minutes.');
      await setTimeout(pollMs);
      snapshot = runSnapshotSchema.parse(await call(url));
    }
    const elapsedMs = Math.round(performance.now() - start);
    const accounting = runtime.queries.getAdminMetrics().runs.find((item) => item.runId === runId);
    if (!accounting) throw new Error('Catch-up metrics are missing.');
    const log = attempts.get(runId) ?? [];
    return {
      firstProgressMs, elapsedMs, status: snapshot.status, window: snapshot.window,
      notices: snapshot.notices.map((notice) => notice.kind === 'partial' ? notice.reasons : notice.kind).flat(),
      impactCards: snapshot.cards.filter((card) => card.kind === 'impact').length,
      inputTokens: log.reduce((count, attempt) => count + attempt.inputTokens, 0),
      outputTokens: log.reduce((count, attempt) => count + attempt.outputTokens, 0),
      stageTimingsMs: accounting.stageTimingsMs, llmCalls: accounting.llmCalls, accountedUsd: accounting.costUsd,
    };
  }

  try {
    const samples = [];
    for (let pair = 0; pair < pairs; pair += 1) {
      const reset = runtime.admin.reset({ mode, variant: 'none', studyPersonaId: 'alex' });
      if (!reset.ok) throw new Error(`Could not reset the isolated database (${reset.code}).`);
      await call('/api/session', { accessCode });
      const cold = await catchup();
      const coldReady = cold.status === 'ready' && cold.impactCards > 0 && cold.notices.length === 0;
      const warm = coldReady ? await catchup(cold.window.since) : null;
      samples.push({ cold, warm });
      if (!warm || warm.status !== 'ready' || warm.notices.length > 0 || warm.impactCards !== cold.impactCards) break;
    }
    const coldP90Ms = p90(samples.map(({ cold }) => cold.elapsedMs));
    const warmSamples = samples.flatMap(({ warm }) => warm ? [warm] : []);
    const warmP90Ms = warmSamples.length > 0 ? p90(warmSamples.map(({ elapsedMs }) => elapsedMs)) : null;
    const firstProgressMaxMs = Math.max(...samples.map(({ cold, warm }) => Math.max(cold.firstProgressMs, warm?.firstProgressMs ?? 0)));
    const allSamplesReady = samples.length === pairs && samples.every(({ cold, warm }) =>
      cold.status === 'ready' && cold.notices.length === 0 && warm?.status === 'ready' &&
      warm.notices.length === 0 && cold.impactCards > 0 && warm.impactCards === cold.impactCards);
    return {
      mode, requestedPairs: pairs, samples, firstProgressMaxMs, coldP90Ms, warmP90Ms, targets,
      liveTargetsMet: mode === 'live' && allSamplesReady && firstProgressMaxMs <= targets.firstProgressMs &&
        coldP90Ms <= targets.coldP90Ms && warmP90Ms !== null && warmP90Ms <= targets.warmP90Ms,
      allSamplesReady,
    };
  } finally {
    await runtime.app.close();
  }
}

if (import.meta.main) {
    const [flag, task, pairCount] = process.argv.slice(2);
  try {
    if (flag !== '--fixture' && (flag !== '--live' || task === undefined)) {
      throw new Error('Usage: node scripts/e3-catchup-metrics.ts --fixture or --live TASK_ID [PAIRS]');
    }
    const report = flag === '--fixture' ? await measure('fixture', 1, 1)
      : await measure('live', taskIdSchema.parse(Number(task)), z.coerce.number().int().min(1).max(10).parse(pairCount ?? 10));
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (flag === '--live' ? !report.liveTargetsMet : !report.allSamplesReady) process.exitCode = 1;
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : 'Catch-up metrics check failed.') + '\n');
    process.exitCode = 1;
  }
}
