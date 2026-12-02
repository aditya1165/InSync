// The runbook stays the source of truth (plan §13.1, §13.4; runbook "One source of truth"): every
// quoted Slack line, the files the runbook spells out, the issue and PR tables and the Part E baseline
// are parsed from docs/runbooks/scenario-runbook.md and compared with the fixtures exactly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixturePersonas, loadScenario, permalinkToken, permalinkTokens, prByKey, REPO_ROOT } from '../../../scripts/fixture-tools.ts';

const s = loadScenario();
const lines = readFileSync(join(REPO_ROOT, 'docs/runbooks/scenario-runbook.md'), 'utf8').split('\n');
const personaByName = (name: string) => {
  const p = fixturePersonas().find((x) => x.displayName === name);
  if (!p) throw new Error(`runbook names unknown persona ${name}`);
  return p;
};
const channelName = (id: string) => s.channels.channels.find((c) => c.id === id)?.name;
const EMOJI: Record<string, string> = { '✅': 'white_check_mark', '👍': '+1' };

/** The lines of a section from its heading up to the next heading of the same or a higher level. */
function section(heading: RegExp): string[] {
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) throw new Error(`runbook section ${heading} not found`);
  const level = /^#+/.exec(lines[start]!)![0].length;
  const end = lines.findIndex((l, i) => i > start && /^#+ /.test(l) && /^#+/.exec(l)![0].length <= level);
  return lines.slice(start, end < 0 ? undefined : end);
}

interface RunbookThread {
  channel: string;
  messages: Array<{ author: string; text: string }>;
  rootReactions: Array<{ name: string; users: string[] }>;
}

/** Part C threads for one scenario key: roots start threads, replies join the last root in their channel. */
function partCThreads(key: string, body = section(new RegExp(`^### ${key}, `))): RunbookThread[] {
  const headingChannel = /\(`#([a-z0-9-]+)`/.exec(body[0]!)?.[1];
  const threads: RunbookThread[] = [];
  let speaker: { author: string; reply: boolean; channel: string } | null = null;
  let quotedMessage: RunbookThread['messages'][number] | null = null;
  for (const line of body.slice(1)) {
    const quote = /^\s*>(?: (.*))?$/.exec(line);
    if (quote && quotedMessage) {
      quotedMessage.text += '\n' + (quote[1] ?? '');
      continue;
    }
    quotedMessage = null;
    const reaction = /\*\*(\w+)\*\* adds a (\S+) reaction to the root/.exec(line);
    if (reaction) {
      const name = EMOJI[reaction[2]!] ?? reaction[2]!;
      threads.at(-1)!.rootReactions.push({ name, users: [personaByName(reaction[1]!).slackUserId] });
      continue;
    }
    const item = /^\s*(?:\d+\.|-) (?:`#([a-z0-9-]+)`, )?\*\*(\w+)\*\*(?: \(([^)]*)\))?:\s*$/.exec(line);
    if (item) {
      speaker = { channel: item[1] ?? headingChannel!, author: personaByName(item[2]!).slackUserId, reply: (item[3] ?? '').startsWith('reply') };
      continue;
    }
    if (quote && speaker) {
      const message = { author: speaker.author, text: quote[1] ?? '' };
      const open = [...threads].reverse().find((t) => t.channel === speaker!.channel);
      if (speaker.reply && open) open.messages.push(message);
      else threads.push({ channel: speaker.channel, messages: [message], rootReactions: [] });
      speaker = null;
      quotedMessage = message;
    }
  }
  return threads;
}

describe('Part C: every quoted Slack message equals its fixture (text, author, channel, structure)', () => {
  it('keeps every line of a quoted message, including a blank quoted line', () => {
    const [thread] = partCThreads('T1', ['### T1, example (`#backend-api`)', '1. **Priya** (root):', '   > First', '   >', '   > Third']);
    expect(thread?.messages[0]?.text).toBe('First\n\nThird');
  });
  it.each(['T1', 'T2', 'T3', 'T4', 'T5'])('%s', (key) => {
    const expected = partCThreads(key);
    const fixtures = s.threads.filter((t) => new RegExp(`^${key}[a-z]?$`).test(t.key)).sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(expected.length).toBeGreaterThan(0);
    expect(
      fixtures.map((t) => ({
        channel: channelName(t.channelId),
        messages: t.messages.map((m) => ({ author: m.user, text: m.text })),
        rootReactions: t.messages[0]!.reactions,
      })),
    ).toEqual(expected);
  });

  it('only T1\'s root carries a reaction; replies carry none', () => {
    for (const t of s.threads) {
      for (const m of t.messages.slice(1)) expect(m.reactions, t.key).toEqual([]);
    }
  });

});

describe('Part D: repository files', () => {
  const partD = section(/^## Part D\./);

  it('main holds exactly the files of the runbook\'s layout', () => {
    const start = partD.findIndex((l) => l.includes('with this layout:'));
    const fence = partD.findIndex((l, i) => i > start && /^\s*```\s*$/.test(l));
    const close = partD.findIndex((l, i) => i > fence && /^\s*```\s*$/.test(l));
    const layout = partD.slice(fence + 1, close).map((l) => l.trim().split(/\s+/)[0]!).filter(Boolean);
    expect([...s.mainFiles.keys()].sort()).toEqual([...layout].sort());
  });

  it('the files the runbook spells out (openapi.yaml, ProfileSettings.tsx, NotificationPreferences.tsx) are verbatim', () => {
    const blocks = new Map<string, string>();
    let pending: string | null = null;
    for (let i = 0; i < partD.length; i++) {
      const named = /^\s*`([^`]+\.(?:yaml|ts|tsx))`/.exec(partD[i]!);
      if (named) pending = named[1]!;
      const open = /^(\s*)```[a-z]+\s*$/.exec(partD[i]!);
      if (!open || !pending) continue;
      const indent = open[1]!.length;
      const end = partD.findIndex((l, j) => j > i && /^\s*```\s*$/.test(l));
      blocks.set(pending, partD.slice(i + 1, end).map((l) => l.slice(indent)).join('\n') + '\n');
      pending = null;
      i = end;
    }
    expect([...blocks.keys()].sort()).toEqual([
      'backend/openapi.yaml',
      'frontend/src/components/NotificationPreferences.tsx',
      'frontend/src/components/OrderHistory.tsx',
      'frontend/src/components/ProfileSettings.tsx',
      'frontend/src/hooks/useOrders.ts',
    ]);
    for (const [path, content] of blocks) expect(s.mainFiles.get(path), path).toBe(content);
  });

  it('the issues table matches issues.json (number, title, assignee)', () => {
    const rows = partD.map((l) => /^\s*\| #(\d+) \| ([^|]+?) \| (\w+) \|\s*$/.exec(l)).filter((m) => m !== null);
    expect(rows.length).toBe(4);
    expect(s.issues.issues.map((i) => ({ number: i.number, title: i.title, assignees: i.assignees, state: i.state }))).toEqual(
      rows.map((m) => ({ number: Number(m[1]), title: m[2], assignees: [personaByName(m[3]!).githubLogin], state: 'open' })),
    );
  });

  describe('the pull request table matches prs/*.json (title, author, state, body)', () => {
    const rows = partD
      .map((l) => /^\s*\| ([A-G]) \| `[^`]+` \| (\w+) \| ([^|]+?) \| [^|]+ \| ([^|]+?) \| (\w+) \| [^|]+ \|\s*$/.exec(l))
      .filter((m) => m !== null)
      .map((m) => ({ key: m[1]!, author: m[2]!, title: m[3]!, body: m[4]!, state: m[5]! }));

    it('lists PRs A–G', () => {
      expect(rows.map((r) => r.key)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    });

    it.each(['A', 'B', 'C', 'D', 'E', 'F', 'G'])('PR-%s', (key) => {
      const row = rows.find((r) => r.key === key)!;
      const pr = prByKey(s, key);
      expect({ title: pr.title, author: pr.author, state: pr.state }).toEqual({ title: row.title, author: personaByName(row.author).githubLogin, state: row.state });
      const quoted = /^`([^`]+)`/.exec(row.body)?.[1];
      if (quoted) {
        const expectedBody = quoted.replace(/<(T\d+) permalink>/g, (_, threadKey: string) => {
          const t = s.threads.find((x) => x.key === threadKey)!;
          return permalinkToken(t.channelId, t.messages[0]!.id);
        });
        expect(pr.body).toBe(expectedBody);
      } else {
        expect(row.body).toBe('short');
        expect(pr.body.length).toBeGreaterThan(0);
        expect(pr.body.length).toBeLessThanOrEqual(80);
        expect(permalinkTokens(pr.body)).toEqual([]);
      }
    });

  });
});

describe('Part E: the baseline seed', () => {
  const partE = section(/^## Part E\./);

  it('each mapping has the runbook\'s component, path, endpoint, response identifiers and verification', () => {
    const mappings = partE
      .map((l) => /Mapping (\w+) \(`([^`]+)`\) → `(\w+) ([^`]+)`, response identifiers ((?:`\w+`(?:, )?)+), \*\*(verified|not verified)\*\*(?: by (\w+))?/.exec(l))
      .filter((m) => m !== null);
    expect(mappings.length).toBe(3);
    expect(
      s.baseline.components.map((c) => ({
        name: c.name,
        paths: c.paths,
        endpoints: c.endpoints.map((e) => ({ method: e.method, pathTemplate: e.pathTemplate, responseIdentifiers: e.responseIdentifiers })),
        verifiedBy: c.verified?.by ?? null,
      })),
    ).toEqual(
      mappings.map((m) => ({
        name: m[1],
        paths: [m[2]],
        endpoints: [{ method: m[3], pathTemplate: m[4], responseIdentifiers: [...m[5]!.matchAll(/`(\w+)`/g)].map((x) => x[1]) }],
        verifiedBy: m[6] === 'verified' ? personaByName(m[7]!).id : null,
      })),
    );
  });

  it('the task links are the runbook\'s', () => {
    const line = partE.find((l) => l.includes('Task links:'))!;
    const expected = [...line.matchAll(/issue #(\d+) → (\w+)/g)].map((m) => ({ taskId: Number(m[1]), component: m[2] }));
    expect(s.baseline.taskComponents.map((tc) => ({ taskId: tc.taskId, component: s.baseline.components.find((c) => c.id === tc.componentId)?.name }))).toEqual(expected);
  });

  it('the T1 decision is Confirmed by Priya', () => {
    const line = partE.find((l) => /The T1 decision, verified as \*\*Confirmed\*\* by (\w+)/.test(l))!;
    const by = /by (\w+)/.exec(line)![1]!;
    const t1 = s.threads.find((t) => t.key === 'T1')!;
    const decision = s.baseline.decisions.find((d) => d.channelId === t1.channelId && d.root.offsetMinutes === t1.messages[0]!.id.offsetMinutes);
    expect(decision?.human).toMatchObject({ status: 'confirmed', by: personaByName(by).id });
  });

  it('the study persona is the runbook\'s (Alex)', () => {
    const line = partE.find((l) => l.includes('The study persona is'))!;
    const name = /The study persona is (\w+)/.exec(line)![1]!;
    const roster = JSON.parse(readFileSync(join(REPO_ROOT, 'config/roster.json'), 'utf8')) as { studyPersonaId: string };
    expect(roster.studyPersonaId).toBe(personaByName(name).id);
  });

});
