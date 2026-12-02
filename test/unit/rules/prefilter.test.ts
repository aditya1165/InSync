// The thread prefilter (design §5 C6, V2-B; §14.11 unit half): an S-4 thread is rejected; a thread passes
// through a known relevant PR, DEC-n or a permalink, a PR number, an endpoint path, a changed identifier
// or the component name.
import { describe, expect, it } from 'vitest';
import { prefilterThread, type PrefilterContext, type PrefilterPr, type PrefilterThread } from '../../../server/rules/prefilter.ts';
import { GET_USER } from './helpers/scenario.ts';

const thread = (text: string, over: Partial<PrefilterThread> = {}): PrefilterThread => ({
  channelId: 'C0000001',
  rootTs: '1700000000.000100',
  decisionId: null,
  messages: [{ ts: '1700000000.000100', text }],
  ...over,
});

const pr = (over: Partial<PrefilterPr> = {}): PrefilterPr => ({ number: 12, title: 'Some PR', body: '', referencedThreads: [], changedIdentifiers: [], ...over });
const ctx = (prs: PrefilterPr[] = [pr()]): PrefilterContext => ({ prs, endpoints: [GET_USER], componentNames: ['ProfileSettings'] });

describe('prefilter', () => {
  it.each([
    'Reminder: standup moves to 10:30 tomorrow.',
    'Does anyone have the link to the new icon set?',
    "It's pinned in the channel details.",
  ])('rejects S-4 noise: %s', (text) => {
    expect(prefilterThread(thread(text), ctx([pr({ changedIdentifiers: ['user_name', 'display_name'] })]))).toEqual({ passes: false, reasons: [] });
  });

  it('passes a thread a candidate or known relevant PR links by permalink (V2-B)', () => {
    const known = pr({ number: 7, referencedThreads: [{ channelId: 'C0000001', rootTs: '1700000000.000100' }] });
    expect(prefilterThread(thread('Proposal: rename it.'), ctx([known]))).toEqual({ passes: true, reasons: ['pr_references_thread'] });
  });

  it('a permalink to the same ts in another channel is no reference', () => {
    const other = pr({ referencedThreads: [{ channelId: 'C0000002', rootTs: '1700000000.000100' }] });
    expect(prefilterThread(thread('Proposal.'), ctx([other])).passes).toBe(false);
  });

  it('passes a thread whose DEC-n a PR mentions', () => {
    expect(prefilterThread(thread('Proposal.', { decisionId: 'DEC-3' }), ctx([pr({ body: 'Implements DEC-3' })]))).toEqual({ passes: true, reasons: ['pr_mentions_decision'] });
    expect(prefilterThread(thread('Proposal.', { decisionId: 'DEC-3' }), ctx([pr({ body: 'Implements DEC-31' })])).passes).toBe(false);
  });

  it.each(['Shipped in #12', 'see PR 12', 'PR #12 is up', 'https://github.com/o/r/pull/12'])('passes a thread that mentions a PR by number: %s', (text) => {
    expect(prefilterThread(thread(text), ctx())).toEqual({ passes: true, reasons: ['thread_mentions_pr'] });
  });

  it('a different number is no mention', () => {
    expect(prefilterThread(thread('Shipped in #120 and PR 1'), ctx()).passes).toBe(false);
  });

  it.each(['in `GET /users/{id}`', 'for /users/:id', 'for /users/&lt;id&gt; (Slack-escaped)'])('passes a thread that mentions a mapped endpoint: %s', (text) => {
    expect(prefilterThread(thread(text), ctx())).toEqual({ passes: true, reasons: ['endpoint_path'] });
  });

  it('passes a thread that mentions an identifier changed by one of the PRs (exact)', () => {
    const changed = ctx([pr({ changedIdentifiers: ['email_verified'] })]);
    expect(prefilterThread(thread('Consider adding `email_verified` (boolean).'), changed)).toEqual({ passes: true, reasons: ['changed_identifier'] });
    expect(prefilterThread(thread('Consider adding email_verified_at.'), changed).passes).toBe(false);
  });

  it('passes a thread that names the component', () => {
    expect(prefilterThread(thread('The profilesettings screen is slow'), ctx())).toEqual({ passes: true, reasons: ['component_name'] });
  });

  it('reads every message in the thread', () => {
    const t = thread('Unrelated root', { messages: [{ ts: '1700000000.000100', text: 'Root' }, { ts: '1700000100.000200', text: 'Reply mentions /users/{id}' }] });
    expect(prefilterThread(t, ctx()).passes).toBe(true);
  });

  it('with no PRs, only endpoint paths and component names can pass a thread', () => {
    expect(prefilterThread(thread('Shipped in #12'), ctx([])).passes).toBe(false);
    expect(prefilterThread(thread('GET /users/{id}'), ctx([])).passes).toBe(true);
  });
});
