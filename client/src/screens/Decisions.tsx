// Decisions & links (design §13 and §13.3; D7, D11, DR3-1): "Scan discussions" (a polled scan run), the
// decision list as a table (the Decision column ≥ 40%, titles clamped to 2 lines, the Status cell
// stacking two chips) and the detail panel.
import { useCallback, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { DecisionListItem } from '#shared/dto/decisions.ts';
import type { RunSnapshot } from '#shared/dto/runs.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp, useErrorRouter } from '../app/context.tsx';
import { useLoad, usePolledRun } from '../api/hooks.ts';
import { Button } from '../components/Button.tsx';
import { ChipStack } from '../components/ChipStack.tsx';
import { DecisionDetailPanel } from '../components/DecisionDetail.tsx';
import { ListDetail, listKeys } from '../components/ListDetail.tsx';
import { useAnnounce } from '../components/LiveRegion.tsx';
import { Notice } from '../components/Notice.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { StageStrip } from '../components/StageStrip.tsx';
import { fmtChannels, fmtTime } from '../lib/format.ts';
import { t, text } from '../lib/text.ts';

type Filter = 'all' | 'confirmed' | 'unverified' | 'unresolved';
const isConfirmed = (d: DecisionListItem) => d.status.sm === 'confirmed';
const isUnresolved = (d: DecisionListItem) => d.status.sm === 'unresolved' || (d.status.sm === 'candidate' && d.status.aiStatus === 'unresolved');
const isUnverified = (d: DecisionListItem) => d.status.sm === 'candidate' && !isUnresolved(d);
const FILTERS: Record<Exclude<Filter, 'all'>, (d: DecisionListItem) => boolean> = { confirmed: isConfirmed, unverified: isUnverified, unresolved: isUnresolved };
const FILTER_OPTIONS = [
  { value: 'all', label: label('decisions.filter_all') },
  { value: 'confirmed', label: label('set_status.confirmed') },
  { value: 'unverified', label: label('decisions.stat_unverified') },
  { value: 'unresolved', label: label('decisions.stat_unresolved') },
] as const;

export function Decisions() {
  const { api, revision } = useApp();
  const route = useErrorRouter();
  const announce = useAnnounce();
  const [params, setParams] = useSearchParams();
  const selected = params.get('d');
  const detailHeadingId = useId();
  const table = useRef<HTMLTableSectionElement>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [scanTick, setScanTick] = useState(0);
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [scanError, setScanError] = useState(false);
  const list = useLoad(() => api.call('decisions'), [api, revision, scanTick]);
  // Links waiting for this person's review, for the summary (the queue is the source of truth).
  const queue = useLoad(() => api.call('reviewQueue', { query: { tab: 'needs_review', type: 'link' } }), [api, revision, scanTick]);
  const [filter, setFilter] = useState<Filter>('all');
  const filterId = useId();

  const onSnapshot = useCallback(
    (snap: RunSnapshot) => {
      setSnapshot(snap);
      if (snap.status !== 'running') {
        announce(t('stage.done'));
        setScanTick((n) => n + 1);
      }
    },
    [announce],
  );
  const [pollRetry, setPollRetry] = useState(0);
  const poll = usePolledRun(scanId, onSnapshot, pollRetry);

  const scan = () => {
    setScanError(false);
    setSnapshot(null);
    api.call('startScan', { body: {} }).then(
      ({ runId }) => setScanId(runId),
      (error: unknown) => {
        if (!route(error)) setScanError(true);
      },
    );
  };

  const select = (id: string | null) => setParams(id ? { d: id } : {});
  const scanning = poll.status === 'polling';
  const failed = scanError || poll.status === 'lost' || (snapshot !== null && snapshot.status === 'failed');
  const all = list.data?.decisions ?? [];
  const counts = { confirmed: all.filter(isConfirmed).length, unverified: all.filter(isUnverified).length, unresolved: all.filter(isUnresolved).length };
  const decisions = filter === 'all' ? all : all.filter(FILTERS[filter]);

  const listView = (
    <table className="decisions-table">
      <thead>
        <tr>
          <th scope="col" className="col-decision">
            {t('decisions.column.decision')}
          </th>
          <th scope="col">{t('decisions.column.status')}</th>
          <th scope="col">{t('decisions.column.linked_prs')}</th>
          <th scope="col">{t('decisions.column.thread')}</th>
        </tr>
      </thead>
      <tbody ref={table}>
        {decisions.map((d, i) => (
          <tr key={d.id} data-selected={d.id === selected ? 'true' : undefined}>
            <th scope="row">
              <button
                type="button"
                className="decision-button"
                data-list-item
                aria-current={d.id === selected ? 'true' : undefined}
                tabIndex={d.id === selected || (!selected && i === 0) ? 0 : -1}
                onClick={() => select(d.id)}
                onKeyDown={(event) => listKeys(event, table.current, (index) => select(decisions[index]?.id ?? null))}
              >
                {`${d.id} · ${d.title}`}
              </button>
            </th>
            <td>
              <ChipStack chips={d.status.chips} />
            </td>
            <td>
              <ul className="stack">
                {d.linkedPrs.map((p) => (
                  <li key={p.linkId}>
                    <span className="mono">{`#${p.number}`}</span>
                    <ChipStack chips={p.chips} />
                  </li>
                ))}
              </ul>
            </td>
            <td>
              <span className="mono">{`#${d.channel.name}`}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="stack">
      <div className="screen-head">
        <div className="screen-head__title">
          <h1>{t('nav.decisions')}</h1>
          <p className="freshness">{t('decisions.lead')}</p>
        </div>
        <div className="toolbar">
          {list.data?.lastScan ? <span className="muted small">{t('catchup.updated', { time: fmtTime(list.data.lastScan.finishedAt) })}</span> : null}
          <Button variant="primary" busy={scanning} onClick={scan}>
            {t('action.scan')}
          </Button>
        </div>
      </div>
      {list.data && all.length > 0 ? (
        <>
          <dl className="activity-stats">
            <div className="stat--ok">
              <dt>{t('decisions.stat_confirmed')}</dt>
              <dd>{counts.confirmed}</dd>
            </div>
            <div className="stat--warn">
              <dt>{t('decisions.stat_unverified')}</dt>
              <dd>{counts.unverified}</dd>
            </div>
            <div className="stat--danger">
              <dt>{t('decisions.stat_unresolved')}</dt>
              <dd>{counts.unresolved}</dd>
            </div>
            <div>
              <dt>{t('decisions.stat_links')}</dt>
              <dd>{queue.data ? queue.data.counts.needs_review.link : '–'}</dd>
            </div>
          </dl>
          <span className="filter-group">
            <span id={filterId} className="muted small">{t('decisions.filter_label')}</span>
            <SegmentedControl options={FILTER_OPTIONS} value={filter} onChange={setFilter} labelledBy={filterId} />
          </span>
        </>
      ) : null}
      {scanning && snapshot ? <StageStrip stages={snapshot.stages} /> : null}
      {failed && !scanning ? (
        <Notice lines={[label('decisions.slack_unreachable')]} tone="plain">
          <Button onClick={scan}>{t('action.retry')}</Button>
        </Notice>
      ) : null}
      {poll.status === 'error' ? (
        <Notice lines={[label('save.network')]} tone="plain">
          <Button onClick={() => setPollRetry((value) => value + 1)}>{t('action.retry')}</Button>
        </Notice>
      ) : null}
      {!scanning && snapshot
        ? snapshot.notices.map((n, i) => (n.kind === 'channels_unreadable' ? <Notice key={i} kind={n.kind} lines={[n.label]} /> : null))
        : null}
      {list.data && decisions.length === 0 ? (
        <div className="stack">
          <p>{t('decisions.empty', { channels: fmtChannels(list.data.channels.map((c) => c.name)) })}</p>
          <span>
            <Button busy={scanning} onClick={scan}>
              {t('action.scan')}
            </Button>
          </span>
        </div>
      ) : null}
      {all.length > 0 && decisions.length === 0 ? <p className="muted">{t('decisions.filter_empty')}</p> : null}
      {decisions.length > 0 ? (
        <ListDetail
          variant="stacked"
          list={listView}
          detailLabelId={detailHeadingId}
          onClose={() => select(null)}
          detail={selected ? <DecisionDetailPanel key={selected} id={selected} headingId={detailHeadingId} /> : null}
        />
      ) : null}
      {list.error ? <p role="alert">{text(label('save.network'))}</p> : null}
    </div>
  );
}
