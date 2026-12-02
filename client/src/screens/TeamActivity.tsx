// Team activity (InSync layout): every update in the approved Slack channels and GitHub repository for a
// chosen time range, unfiltered (FR-CU-06). A summary and four highlight cards come first (decisions,
// unresolved discussions, code changes and the person's pending reviews), each item with links to its
// Slack and GitHub evidence; the source records follow, grouped by source. Decisions keep their own status
// chips, so an AI reading is never shown as a confirmed decision. Only sources the server allows are listed.
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DecisionListItem } from '#shared/dto/decisions.ts';
import type { ReviewQueueItem } from '#shared/dto/queue.ts';
import type { UpdatesResponse } from '#shared/dto/updates.ts';
import type { LabelRef } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp } from '../app/context.tsx';
import { useLoad } from '../api/hooks.ts';
import { Button } from '../components/Button.tsx';
import { ChipStack } from '../components/ChipStack.tsx';
import { Icon } from '../components/Icon.tsx';
import type { LayoutIcon } from '../components/Icon.tsx';
import { Notice } from '../components/Notice.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { fmtWhen } from '../lib/format.ts';
import { t } from '../lib/text.ts';

const DAY = 86_400_000;
/** Items shown per highlight card; the rest are in the source records below. */
const CARD_LIMIT = 4;
type Range = '1' | '7' | '14';
type Source = 'all' | 'github' | 'slack';
type Thread = UpdatesResponse['threads'][number];
type Pr = UpdatesResponse['prs'][number];
type Tone = 'decision' | 'unresolved' | 'code' | 'next';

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
const isUnresolved = (d: DecisionListItem) => d.status.sm === 'unresolved' || (d.status.sm === 'candidate' && d.status.aiStatus === 'unresolved');
const isDecision = (d: DecisionListItem) => d.status.sm === 'confirmed' || (d.status.sm === 'candidate' && (d.status.aiStatus === 'proposal' || d.status.aiStatus === 'likely_agreed'));

export function TeamActivity() {
  const { api, revision } = useApp();
  const rangeId = useId();
  const sourceId = useId();
  const [range, setRange] = useState<Range>('7');
  const [source, setSource] = useState<Source>('all');
  // Rounded to the minute so the lists don't reload on every render.
  const since = useMemo(() => new Date(Math.floor((Date.now() - Number(range) * DAY) / 60_000) * 60_000).toISOString(), [range]);
  const updates = useLoad(() => api.call('updates', { query: { since } }), [api, since]);
  // Decisions and the review queue only add context; the page still works without them.
  const decisions = useLoad(() => api.call('decisions'), [api, revision]);
  const queue = useLoad(() => api.call('reviewQueue', { query: { tab: 'needs_review', type: 'all' } }), [api, revision]);

  const data = updates.data;
  const prs = useMemo(() => (data ? [...data.prs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []), [data]);
  const prByNumber = useMemo(() => new Map(prs.map((pr) => [pr.number, pr])), [prs]);
  const joins = useMemo(() => {
    const byThread = new Map<string, DecisionListItem>();
    const byPr = new Map<number, DecisionListItem[]>();
    for (const decision of decisions.data?.decisions ?? []) {
      byThread.set(threadKey(decision.channel.id, decision.rootTs), decision);
      for (const pr of decision.linkedPrs) byPr.set(pr.number, [...(byPr.get(pr.number) ?? []), decision]);
    }
    return { byThread, byPr };
  }, [decisions.data]);
  const decisionFor = (thread: Thread) => {
    const rootTs = rootTsOf(thread);
    return rootTs ? joins.byThread.get(threadKey(thread.channel.id, rootTs)) : undefined;
  };
  // Decisions in range: their thread is in the window, or they point to a PR updated in the window.
  const inRange = useMemo(() => {
    const threads = new Set((data?.threads ?? []).flatMap((thread) => { const ts = rootTsOf(thread); return ts ? [threadKey(thread.channel.id, ts)] : []; }));
    return (decisions.data?.decisions ?? []).filter((d) => threads.has(threadKey(d.channel.id, d.rootTs)) || d.linkedPrs.some((pr) => prByNumber.has(pr.number)));
  }, [data, decisions.data, prByNumber]);
  const decided = inRange.filter(isDecision);
  const unresolved = inRange.filter(isUnresolved);
  const reviews = queue.data?.items ?? [];
  const channels = data ? groupByChannel(data.threads) : [];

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
            <Stat term={t('team.stat_prs')} value={prs.length} />
            <Stat term={t('team.stat_threads')} value={data.threads.length} />
            <Stat term={t('team.card_decisions')} value={decided.length} />
            <Stat term={t('team.stat_review')} value={queue.data ? queue.data.counts.needs_review.all : null} />
          </dl>

          <p className="scope-note" role="note">
            <Icon name="info" size={18} />
            <span>{t('team.notice')}</span>
          </p>

          <div className="highlight-grid">
            <HighlightCard tone="decision" icon="discussion" title={t('team.card_decisions')} note={t('team.card_decisions_note')} count={decided.length} empty={t('team.none_decisions')}>
              {decided.slice(0, CARD_LIMIT).map((d) => (
                <DecisionHighlight key={d.id} decision={d} prByNumber={prByNumber} />
              ))}
            </HighlightCard>
            <HighlightCard tone="unresolved" icon="alert-circle" title={t('team.card_unresolved')} note={t('team.card_unresolved_note')} count={unresolved.length} empty={t('team.none_unresolved')}>
              {unresolved.slice(0, CARD_LIMIT).map((d) => (
                <DecisionHighlight key={d.id} decision={d} prByNumber={prByNumber} />
              ))}
            </HighlightCard>
            <HighlightCard tone="code" icon="code-xml" title={t('team.card_code')} note={t('team.card_code_note')} count={prs.length} empty={t('team.none_github')} more={prs.length - CARD_LIMIT}>
              {prs.slice(0, CARD_LIMIT).map((pr) => (
                <PrHighlight key={pr.number} pr={pr} decisions={joins.byPr.get(pr.number) ?? []} />
              ))}
            </HighlightCard>
            <HighlightCard tone="next" icon="check-circle" title={t('team.card_next')} note={t('team.card_next_note')} count={reviews.length} empty={t('team.none_review')}>
              {reviews.slice(0, CARD_LIMIT).map((item) => (
                <ReviewHighlight key={reviewKey(item)} item={item} />
              ))}
            </HighlightCard>
          </div>

          <div className="dash-section__head records-head">
            <h2 className="eyebrow-heading">{t('team.source_records')}</h2>
            <span className="filter-group">
              <span id={sourceId} className="muted small">{t('team.source_label')}</span>
              <SegmentedControl options={SOURCES} value={source} onChange={setSource} labelledBy={sourceId} />
            </span>
          </div>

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

function Stat({ term, value }: { term: string; value: number | null }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{value ?? '–'}</dd>
    </div>
  );
}

function HighlightCard({ tone, icon, title, note, count, empty, more = 0, children }: { tone: Tone; icon: LayoutIcon | 'alert-circle' | 'check-circle'; title: string; note: string; count: number; empty: string; more?: number; children: ReactNode }) {
  const id = useId();
  return (
    <section className={`highlight-card highlight-card--${tone}`} aria-labelledby={id}>
      <div className="highlight-card__head">
        <span className="highlight-card__icon">
          <Icon name={icon} size={22} />
        </span>
        <span className="highlight-card__titles">
          <h2 id={id}>{title}</h2>
          <p>{note}</p>
        </span>
        <span className="badge">{count}</span>
      </div>
      {count === 0 ? <p className="muted highlight-card__empty">{empty}</p> : <ul className="highlight-list">{children}</ul>}
      {more > 0 ? <p className="muted small">{t('team.more_below', { count: more })}</p> : null}
    </section>
  );
}

function HighlightItem({ title, chips, summary, children }: { title: string; chips?: readonly LabelRef[]; summary: string; children: ReactNode }) {
  return (
    <li className="highlight-item">
      <div className="highlight-item__head">
        <h3>{title}</h3>
        {chips?.length ? <ChipStack chips={chips} /> : null}
      </div>
      <p className="highlight-item__summary">{summary}</p>
      <p className="evidence-links">{children}</p>
    </li>
  );
}

function EvidenceLink({ kind, href }: { kind: 'slack' | 'github'; href: string }) {
  return (
    <a className={`evidence-link evidence-link--${kind}`} href={href} target="_blank" rel="noreferrer">
      <span className="evidence-link__icon">
        <Icon name={kind === 'slack' ? 'discussion' : 'code-xml'} size={15} />
      </span>
      {t(kind === 'slack' ? 'team.evidence_slack' : 'team.evidence_github')}
      <Icon name="arrow-right" size={14} />
    </a>
  );
}

function DecisionHighlight({ decision, prByNumber }: { decision: DecisionListItem; prByNumber: ReadonlyMap<number, Pr> }) {
  const linked = decision.linkedPrs.map((pr) => `#${pr.number}`);
  const summary = [t('team.decision_where', { channel: decision.channel.name }), linked.length ? t('team.decision_links', { prs: linked.join(', ') }) : t('team.decision_no_links')].join(' · ');
  return (
    <HighlightItem title={`${decision.id} · ${decision.title}`} chips={decision.status.chips} summary={summary}>
      <EvidenceLink kind="slack" href={decision.threadUrl} />
      {decision.linkedPrs.map((pr) => {
        const found = prByNumber.get(pr.number);
        return found ? <EvidenceLink key={pr.number} kind="github" href={found.url} /> : null;
      })}
      <Link className="evidence-link" to={`/decisions?d=${encodeURIComponent(decision.id)}`}>
        {t('team.open_decision')}
        <Icon name="arrow-right" size={14} />
      </Link>
    </HighlightItem>
  );
}

function PrHighlight({ pr, decisions }: { pr: Pr; decisions: readonly DecisionListItem[] }) {
  return (
    <HighlightItem title={`#${pr.number} ${pr.title}`} chips={[pr.stateLabel]} summary={t('team.pr_meta', { author: pr.authorName, when: fmtWhen(pr.updatedAt) })}>
      <EvidenceLink kind="github" href={pr.url} />
      {decisions.map((d) => (
        <EvidenceLink key={d.id} kind="slack" href={d.threadUrl} />
      ))}
    </HighlightItem>
  );
}

function reviewKey(item: ReviewQueueItem): string {
  return item.type === 'impact' ? `impact:${item.destination.cardId}` : `${item.type}:${item.destination.decisionId}:${item.header.title}`;
}

function ReviewHighlight({ item }: { item: ReviewQueueItem }) {
  const to = item.destination.screen === 'catchup' ? `/my-work?task=${item.destination.taskId}&card=${encodeURIComponent(item.destination.cardId)}` : `/decisions?d=${encodeURIComponent(item.destination.decisionId)}`;
  const chips = [item.header.typeLabel, ...(item.header.prChip ? [item.header.prChip] : []), ...(item.header.uncertainty ? [item.header.uncertainty] : [])];
  return (
    <li className="highlight-item">
      <div className="highlight-item__head">
        <h3>{item.header.title}</h3>
      </div>
      <span className="chips">
        {chips.map((chip, i) => (
          <StatusChip key={i} label={chip} />
        ))}
      </span>
      <p className="evidence-links">
        <Link className="evidence-link" to={to}>
          {t('team.open_review')}
          <Icon name="arrow-right" size={14} />
        </Link>
      </p>
    </li>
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
