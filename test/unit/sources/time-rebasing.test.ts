// Time rebasing (E-9 unit half): the same fixtures reset 30 days later read the same once normalized,
// with the same fingerprints and per-message digests (A-7: the baseline's precomputed values still hold).
import { describe, expect, it } from 'vitest';
import { createPageBudget, historySlices, historyStart, scanHistory, selectWindowThreads } from '../../../server/sources/discovery.ts';
import { normalizeThread, prFingerprint, threadFingerprint } from '../../../server/sources/fingerprints.ts';
import { messageDigests } from '../../../server/sources/digests.ts';
import { compareSlackTs } from '../../../server/sources/slackTime.ts';
import { CH, DAY_MS, START, syntheticThreads } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

const LATER = new Date(Date.parse(START) + 30 * DAY_MS).toISOString();
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** A ts relative to the reset time, as "<seconds>.<suffix>". */
const relative = (ts: string, resetAt: string) => {
  const [s, micro] = ts.split('.');
  return `${Number(s) - seconds(resetAt)}.${micro}`;
};

async function snapshot(resetAt: string) {
  const bed = makeTestbed({ startAt: resetAt });
  const threads = [];
  for (const thread of syntheticThreads().filter((t) => t.channelId !== CH.closed)) {
    const root = (await bed.slack.readHistory(thread.channelId, { oldest: '0000000000.000000', latest: '9999999999.000000' }, null)).messages;
    const rootTs = root.map((m) => m.ts).find((t) => relative(t, resetAt) === `${thread.messages[0]!.id.offsetMinutes * 60}.${String(thread.messages[0]!.id.seq).padStart(6, '0')}`);
    if (!rootTs) throw new Error(`root of ${thread.key} not found`);
    const messages = (await bed.slack.readThread(thread.channelId, rootTs, null)).messages;
    threads.push({
      key: thread.key,
      relativeTs: messages.map((m) => relative(m.ts, resetAt)),
      normalized: normalizeThread(messages),
      fingerprint: threadFingerprint(messages),
      digests: Object.values(messageDigests(messages)),
    });
  }
  const pulls = [];
  for (const summary of await bed.github.listPullsUpdatedSince(new Date(Date.parse(resetAt) - 60 * DAY_MS).toISOString())) {
    const pull = await bed.github.getPull(summary.number);
    pulls.push({
      number: pull.number,
      updatedAgoMs: Date.parse(resetAt) - Date.parse(pull.updatedAt),
      fingerprint: prFingerprint(pull, await bed.github.listPullFiles(pull.number)),
    });
  }
  const since = new Date(Date.parse(resetAt) - 14 * DAY_MS).toISOString();
  const scan = await scanHistory(bed.slack, CH.alpha, historySlices(historyStart(since, 30), resetAt, 24), createPageBudget(100));
  const discovered = selectWindowThreads(CH.alpha, scan.messages, since)
    .map((t) => relative(t.rootTs, resetAt))
    .sort();
  return { threads, pulls, discovered };
}

describe('time rebasing (E-9 unit half)', () => {
  it('reads the same normalized output, fingerprints and digests with the clock 30 days later', async () => {
    const day0 = await snapshot(START);
    const day30 = await snapshot(LATER);
    expect(day30).toEqual(day0);
    expect(day0.threads.length).toBeGreaterThan(0);
    expect(day0.pulls.length).toBe(4);
    expect(day0.discovered.length).toBe(4);
  });

  it('the absolute timestamps do move with the reset time', async () => {
    const a = (await makeTestbed({ startAt: START }).slack.readHistory(CH.alpha, { oldest: '0000000000.000000', latest: '9999999999.000000' }, null)).messages[0];
    const b = (await makeTestbed({ startAt: LATER }).slack.readHistory(CH.alpha, { oldest: '0000000000.000000', latest: '9999999999.000000' }, null)).messages[0];
    expect(compareSlackTs(b?.ts ?? '', a?.ts ?? '')).toBeGreaterThan(0);
  });
});
