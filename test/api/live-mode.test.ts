import { describe, expect, it, vi } from 'vitest';
import { createApplication } from '../../server/main.ts';
import type { GitHubPort, SlackPort } from '../../server/sources/ports.ts';
import { ACCESS_CODE, ADMIN_CODE, Browser } from './harness.ts';

const liveChannel = 'CLIVETEST';
const liveRoot = '1700000000.000001';
const digest = 'a'.repeat(64);

function setup(initialMode: 'fixture' | 'live' = 'fixture') {
  const github: GitHubPort = {
    getDefaultBranchHead: vi.fn(), listPullsUpdatedSince: vi.fn(), getPull: vi.fn(), listPullFiles: vi.fn(),
    getFileAtRef: vi.fn(), getTree: vi.fn(), getIssue: vi.fn(),
    listIssuesAssignedTo: vi.fn<GitHubPort['listIssuesAssignedTo']>().mockResolvedValue([
      { number: 17, title: 'Review assigned work', state: 'open', assigneeLogins: ['live-alex'] },
    ]),
  };
  const slack: SlackPort = { readHistory: vi.fn(), readThread: vi.fn(), getChannel: vi.fn() };
  const runtime = createApplication({
    databaseFile: ':memory:', initialMode, latency: false,
    http: { accessCode: ACCESS_CODE, adminCode: ADMIN_CODE, cookieSecret: 'fixture-test-signing-secret' },
    live: {
      source: {
        github: { owner: 'demo-team', repo: 'demo', defaultBranch: 'main', contractPath: 'contract.yaml' },
        slack: { workspaceDomain: 'demo-team.slack.com', channels: [{ id: liveChannel, name: 'api', whitelisted: true }] },
      },
      identities: {
        alex: { slackUserId: 'ULIVEALEX', githubLogin: 'live-alex' },
        priya: { slackUserId: 'ULIVEPRIYA', githubLogin: 'live-priya' },
        sam: { slackUserId: 'ULIVESAM', githubLogin: 'live-sam' },
      },
      github, slack, provider: { name: 'live', complete: vi.fn() }, model: 'test-model', prices: { input: 1, output: 2 },
      baseline: {
        mode: 'live', components: [], taskComponents: [],
        observations: [{ kind: 'slack_thread', channelId: liveChannel, root: liveRoot, key: 'api-decision', fingerprint: digest, messageDigests: [{ message: liveRoot, digest }], observedAtOffsetMinutes: 0 }],
        decisions: [{
          id: 'DEC-1', channelId: liveChannel, root: liveRoot,
          versions: [{ versionNo: 1, summary: 'Document the API change.', aiStatus: 'proposal', evidence: [{ message: liveRoot, role: 'proposal', digest }], observationKey: 'api-decision', promptVersion: 'test', createdBy: 'ai_reread', createdAtOffsetMinutes: 0 }],
          human: { status: 'confirmed', by: 'priya', atOffsetMinutes: 0, versionNo: 1, supersededBy: null },
        }],
      },
    },
  });
  return { runtime, github, slack };
}

describe('live mode with synthetic providers', () => {
  it('routes to the live repo and roster after reset and restores fixture mode on the next reset', async () => {
    const { runtime, github } = setup();
    try {
      const admin = new Browser(runtime.app);
      const participant = new Browser(runtime.app);
      await admin.login('alex');
      const login = await admin.post('/api/admin/session', { adminCode: ADMIN_CODE });
      expect(login.json().availableModes).toEqual(['fixture', 'live']);
      await participant.login('alex');
      expect((await participant.get('/api/tasks')).json().repo.owner).toBe('caac-fixture');
      expect(github.listIssuesAssignedTo).not.toHaveBeenCalled();
      const invalid = await admin.post('/api/admin/reset', { mode: 'live', variant: '5a', studyPersonaId: 'alex' });
      expect(invalid.statusCode).toBe(400);
      expect(runtime.queries.getSettings().mode).toBe('fixture');

      const live = await admin.post('/api/admin/reset', { mode: 'live', variant: 'none', studyPersonaId: 'alex' });
      expect(live.statusCode).toBe(200);
      expect((await participant.get('/api/tasks')).statusCode).toBe(409);
      const tasks = await admin.get('/api/tasks');
      expect(tasks.statusCode).toBe(200);
      expect(tasks.json()).toMatchObject({
        repo: { owner: 'demo-team', name: 'demo' },
        tasks: [{ id: 17, url: 'https://github.com/demo-team/demo/issues/17' }],
      });
      expect(github.listIssuesAssignedTo).toHaveBeenCalledWith('live-alex');
      expect(runtime.queries.getKnownDecisionThreads()).toMatchObject([{ channelId: liveChannel, rootTs: liveRoot }]);

      const restored = await admin.post('/api/admin/reset', { mode: 'fixture', variant: '5a', studyPersonaId: 'alex' });
      expect(restored.statusCode).toBe(200);
      expect(restored.json()).toMatchObject({ mode: 'fixture', variant: '5a' });
      expect((await admin.get('/api/tasks')).json().repo.owner).toBe('caac-fixture');
      expect(runtime.queries.getKnownDecisionThreads()).not.toEqual(expect.arrayContaining([expect.objectContaining({ rootTs: liveRoot })]));
      expect(github.listIssuesAssignedTo).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.app.close();
    }
  });

  it('starts with the live baseline and retains original Slack IDs through multiple resets', async () => {
    const { runtime, slack } = setup('live');
    try {
      for (let index = 0; index < 2; index += 1) {
        expect(runtime.queries.getKnownDecisionThreads()).toMatchObject([{ channelId: liveChannel, rootTs: liveRoot }]);
        expect(runtime.admin.reset({ mode: 'live', variant: 'none', studyPersonaId: null }).ok).toBe(true);
      }
      expect(slack.readThread).not.toHaveBeenCalled();
    } finally {
      await runtime.app.close();
    }
  });
});
