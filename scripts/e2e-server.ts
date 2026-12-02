import { resolve } from 'node:path';
import { z } from 'zod';
import { fixtureTs } from '#shared/fixtures/time.ts';
import { createApplication } from '../server/main.ts';
import { createFakeClock } from '../server/sources/clock.ts';
import { loadScenario, prByKey, threadByKey } from './fixture-tools.ts';

const clock = createFakeClock('2026-11-30T09:00:00.000Z');
const scenario = loadScenario();
const thread = threadByKey(scenario, 'T1');
const root = thread.messages[0]!.id;
const pr = prByKey(scenario, 'A');
const materialReply = 'The team chooses a different rollout. Keep user_name as a compatibility alias.';
const runtime = createApplication({
  databaseFile: ':memory:',
  latency: false,
  clock,
  http: {
    accessCode: 'browser-fixture-access',
    adminCode: 'browser-fixture-facilitator',
    cookieSecret: 'browser-fixture-cookie-signing-key-123456',
    staticDir: resolve('dist/client'),
  },
  provider: (fixture) => ({
    name: fixture.name,
    complete(request) {
      if (request.task === 'extract_decisions' && JSON.stringify(request.input).includes(materialReply)) {
        return Promise.resolve({
          output: { candidates: [{
            summary: 'Keep user_name as a compatibility alias in the new rollout of GET /users/{id}.',
            status: 'unresolved', proposal_msg_id: 'm1', agreement_msg_ids: [], change_msg_ids: ['m3'], mentioned_identifiers: ['user_name'],
          }] },
          usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0,
        });
      }
      if (request.task === 'judge_link' && JSON.stringify(request.input).includes(materialReply)) {
        return Promise.resolve({
          output: { judgments: [{ decision_id: 'd1', agreement: 'implements', rationale: 'The PR is explicitly connected to this reading.', evidence_ids: ['d1-m1'] }] },
          usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0,
        });
      }
      return fixture.complete(request);
    },
  }),
});
const { app, fixture } = runtime;
const action = z.enum(['material_push', 'delete_thread', 'edit_thread', 'expire', 'hold_thread', 'release_thread', 'fail_thread', 'partial_github']);
let hold: { release(): void } | null = null;
let fault: { clear(): void } | null = null;
let material: { offsetMinutes: number; seq: number; resetAt: string } | null = null;

// This route exists only in the loopback Playwright process.
app.post('/__fixture-test', (request, reply) => {
  if (request.headers['x-caac-playwright'] !== 'fixture-scenario') return reply.code(404).send();
  const mode = action.parse(request.body);
  const rootTs = fixtureTs(fixture.resetAt, root);
  switch (mode) {
    case 'material_push': {
      clock.advance(120_000);
      const offset = Math.floor((Date.parse(clock.now()) - Date.parse(fixture.resetAt)) / 60_000) - 1;
      material = { offsetMinutes: offset, seq: 70, resetAt: fixture.resetAt };
      fixture.timeline.postMessage({ channelId: thread.channelId, id: material, threadRoot: root, user: thread.messages[1]!.user, text: materialReply });
      const headFiles = [...scenario.prFiles.get(pr.number)!].map(([path, content]) => ({
        path, content: path.endsWith('openapi.yaml') ? content : content + '// fixture-only spelling correction',
      }));
      fixture.timeline.pushPr({ number: pr.number, headFiles });
      return {};
    }
    case 'delete_thread':
      for (const message of thread.messages) fixture.timeline.deleteMessage({ channelId: thread.channelId, id: message.id });
      if (material?.resetAt === fixture.resetAt) fixture.timeline.deleteMessage({ channelId: thread.channelId, id: material });
      return {};
    case 'edit_thread':
      fixture.timeline.editMessage({ channelId: thread.channelId, id: root, text: 'A small spelling correction in the existing API decision.' });
      return {};
    case 'expire':
      clock.advance(24 * 60 * 60 * 1000);
      return {};
    case 'hold_thread':
      hold?.release();
      hold = fixture.gate.barriers.pause({ port: 'slack', method: 'readThread', channelId: thread.channelId, rootTs });
      return {};
    case 'release_thread':
      hold?.release();
      hold = null;
      fault?.clear();
      fault = null;
      return {};
    case 'fail_thread':
      fault?.clear();
      fault = fixture.gate.faults.inject({ port: 'slack', method: 'readThread', channelId: thread.channelId, rootTs }, { port: 'slack', kind: 'transient', code: 'fixture_timeout' }, 4);
      return {};
    case 'partial_github':
      fixture.gate.faults.inject({ port: 'github', method: 'listPullsUpdatedSince' }, { port: 'github', kind: 'transient', code: 'fixture_timeout' }, 1);
      return {};
  }
});

await app.listen({ host: '127.0.0.1', port: 4173 });
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    hold?.release();
    void app.close();
  });
}
