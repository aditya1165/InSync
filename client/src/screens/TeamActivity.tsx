// Team activity (InSync layout): every update in the approved Slack channels and GitHub repository for a
// chosen time range, unfiltered and without AI (FR-CU-06), grouped by source. Threads and PRs that a
// stored decision already points to show that decision and its status chips, so the person can see how
// the sources connect without opening each one. Only sources the server already allows are listed.
import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { DecisionListItem } from '#shared/dto/decisions.ts';
import type { UpdatesResponse } from '#shared/dto/updates.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp } from '../app/context.tsx';
import { useLoad } from '../api/hooks.ts';
import { Button } from '../components/Button.tsx';
import { Icon } from '../components/Icon.tsx';
import { Notice } from '../components/Notice.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { fmtWhen } from '../lib/format.ts';
import { t } from '../lib/text.ts';

const DAY = 86_400_000;
type Range = '1' | '7' | '14';
type Source = 'all' | 'github' | 'slack';
type Thread = UpdatesResponse['threads'][number];
type Pr = UpdatesResponse['prs'][number];

const RANGES = [
  { value: '1', label: label('team.range_day') },
  { value: '7', label: label('team.range_week') },
  { value: '14', label: label('team.range_two_weeks') },
] as const;
const SOURCES = [
  { value: 'all', label: label('team.source_all') },
  { value: 'github', label: label('team.source_github') },
  { value: 'slack', label: label('team.source_slack') },
] as const;

const threadKey = (channelId: string, rootTs: string) => `${channelId}:${rootTs}`;
const rootTsOf = (thread: Thread): string | null => (thread.ref.kind === 'slack_thread' ? thread.ref.rootTs : null);
const lastActivity = (thread: Thread) => thread.latestReplyAt ?? thread.startedAt;

export function TeamActivity() {
  const { api } = useApp();
  const rangeId = useId();
  const sourceId = useId();
  const [range, setRange] = useState<Range>('7');
  const [source, setSource] = useState<Source>('all');
  // Rounded to the minute so the lists don't reload on every render.
  const since = useMemo(() => new Date(Math.floor((Date.now() - Number(range) * DAY) / 60_000) * 60_000).toISOString(), [range]);
  const updates = useLoad(() => api.call('updates', { query: { since } }), [api, since]);
  // Decisions only add context; the page still works without them.
  const decisions = useLoad(() => api.call('decisions'), [api]);

  const joins = useMemo(() => {
    const byThread = new Map<string, DecisionListItem>();
    const byPr = new Map<number, DecisionListItem[]>();
    for (const decision of decisions.data?.decisions ?? []) {
      byThread.set(threadKey(decision.channel.id, decision.rootTs), decision);
      for (const pr of decision.linkedPrs) byPr.set(pr.number, [...(byPr.get(pr.number) ?? []), decision]);
    }
    return { byThread, byPr };
  }, [decisions.data]);

  const data = updates.data;
  const prs = data ? [...data.prs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
  const channels = data ? groupByChannel(data.threads) : [];
  const decisionFor = (thread: Thread) => {
    const rootTs = rootTsOf(thread);
    return rootTs ? joins.byThread.get(threadKey(thread.channel.id, rootTs)) : undefined;
  };
  const linkedDecisions = new Set<string>([
    ...prs.flatMap((pr) => (joins.byPr.get(pr.number) ?? []).map((d) => d.id)),
    ...(data?.threads ?? []).flatMap((thread) => decisionFor(thread)?.id ?? []),
  ]);

  return (
    <div className="stack">
      <div className="screen-head">
        <div className="screen-head__title">
          <h1>{t('nav.team_activity')}</h1>
          <p className="freshness">{t('team.lead')}</p>
        </div>
        <div className="toolbar">
          <span className="filter-group">
            <span id={rangeId} className="muted small">{t('team.range_label')}</span>
            <SegmentedControl options={RANGES} value={range} onChange={setRange} labelledBy={rangeId} />
          </span>
          <span className="filter-group">
            <span id={sourceId} className="muted small">{t('team.source_label')}</span>
            <SegmentedControl options={SOURCES} value={source} onChange={setSource} labelledBy={sourceId} />
          </span>
        </div>
      </div>

      {updates.error ? (
        <Notice lines={[label('save.network')]} tone="plain">
          <Button onClick={updates.reload}>{t('action.retry')}</Button>
        </Notice>
      ) : null}
      {!data && !updates.error ? <div className="skeleton-line" aria-hidden="true" /> : null}

      {data ? (
        <>
          {data.problems?.length ? (
            <Notice kind="partial" lines={data.problems.map(({ label: problem }) => problem)}>
              <Button onClick={updates.reload}>{t('action.refresh')}</Button>
            </Notice>
          ) : null}

          <dl className="activity-stats">
            <div>
              <dt>{t('team.stat_prs')}</dt>
              <dd>{prs.length}</dd>
            </div>
            <div>
              <dt>{t('team.stat_threads')}</dt>
              <dd>{data.threads.length}</dd>
            </div>
            <div>
              <dt>{t('team.stat_decisions')}</dt>
              <dd>{linkedDecisions.size}</dd>
            </div>
          </dl>

          {source !== 'slack' ? (
            <section className="activity-group" aria-labelledby={`${rangeId}-github`}>
              <h2 id={`${rangeId}-github`}>
                <Icon name="code-xml" size={18} />
                {t('team.github_heading')}
                <span className="badge">{prs.length}</span>
              </h2>
              {prs.length === 0 ? (
                <p className="muted">{t('team.none_github')}</p>
              ) : (
                <ul className="activity-list">
                  {prs.map((pr) => (
                    <PrItem key={pr.number} pr={pr} decisions={joins.byPr.get(pr.number) ?? []} />
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {source !== 'github' ? (
            channels.length === 0 ? (
              <section className="activity-group" aria-labelledby={`${rangeId}-slack`}>
                <h2 id={`${rangeId}-slack`}>
                  <Icon name="discussion" size={18} />
                  {t('team.source_slack')}
                </h2>
                <p className="muted">{t('team.none_slack')}</p>
              </section>
            ) : (
              channels.map(({ channel, threads }) => (
                <section key={channel.id} className="activity-group" aria-labelledby={`${rangeId}-${channel.id}`}>
                  <h2 id={`${rangeId}-${channel.id}`}>
                    <Icon name="discussion" size={18} />
                    {t('team.slack_heading', { channel: channel.name })}
                    <span className="badge">{threads.length}</span>
                  </h2>
                  <ul className="activity-list">
                    {threads.map((thread) => (
                      <ThreadItem key={`${thread.channel.id}${thread.startedAt}`} thread={thread} decision={decisionFor(thread)} />
                    ))}
                  </ul>
                </section>
              ))
            )
          ) : null}

          {prs.length === 0 && data.threads.length === 0 && !data.problems?.length ? <p>{t('team.empty')}</p> : null}
        </>
      ) : null}
    </div>
  );
}

function groupByChannel(threads: readonly Thread[]) {
  const groups = new Map<string, { channel: Thread['channel']; threads: Thread[] }>();
  for (const thread of threads) {
    const group = groups.get(thread.channel.id) ?? { channel: thread.channel, threads: [] };
    group.threads.push(thread);
    groups.set(thread.channel.id, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, threads: group.threads.sort((a, b) => lastActivity(b).localeCompare(lastActivity(a))) }))
    .sort((a, b) => a.channel.name.localeCompare(b.channel.name));
}

function PrItem({ pr, decisions }: { pr: Pr; decisions: readonly DecisionListItem[] }) {
  const meta = [t('team.pr_meta', { author: pr.authorName, when: fmtWhen(pr.updatedAt) }), pr.baseRef !== 'main' ? t('team.pr_into', { branch: pr.baseRef }) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <li className="activity-item">
      <div className="activity-item__head">
        <a className="activity-item__title" href={pr.url} target="_blank" rel="noreferrer">{`#${pr.number} ${pr.title}`}</a>
        <StatusChip label={pr.stateLabel} />
      </div>
      <p className="activity-item__meta">{meta}</p>
      {decisions.length > 0 ? (
        <p className="activity-item__links">
          <span className="muted small">{t('team.discussed_in')}</span>
          {decisions.map((decision) => (
            <Link key={decision.id} to={`/decisions?d=${encodeURIComponent(decision.id)}`}>{`${decision.id} · ${decision.title}`}</Link>
          ))}
        </p>
      ) : null}
    </li>
  );
}

function ThreadItem({ thread, decision }: { thread: Thread; decision: DecisionListItem | undefined }) {
  const replies = thread.replyCount === 0 ? t('team.thread_no_replies') : thread.replyCount === 1 ? t('team.thread_one_reply') : t('team.thread_replies', { count: thread.replyCount });
  const meta = [t('team.thread_started', { when: fmtWhen(thread.startedAt) }), replies, thread.latestReplyAt ? t('team.thread_latest', { when: fmtWhen(thread.latestReplyAt) }) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <li className="activity-item">
      <div className="activity-item__head">
        <strong className="activity-item__title">{decision ? `${decision.id} · ${decision.title}` : t('team.thread_untitled')}</strong>
        {decision ? decision.status.chips.map((chip, i) => <StatusChip key={i} label={chip} />) : null}
      </div>
      <p className="activity-item__meta">{meta}</p>
      <p className="activity-item__links">
        <a href={thread.url} target="_blank" rel="noreferrer">{t('team.open_slack')}</a>
        {decision ? <Link to={`/decisions?d=${encodeURIComponent(decision.id)}`}>{t('team.open_decision')}</Link> : null}
      </p>
    </li>
  );
}
