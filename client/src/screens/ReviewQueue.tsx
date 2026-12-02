// Review queue (design §13 and §13.3; D2, DR3-2, DR3-7): state tabs with counts, a FilterChips row for
// the selected tab, the list (uncertain items first, as the API orders them) and the detail: the item
// header, then evidence, then the AI suggestion, then the actions, Review history and Undo last action.
import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Link } from 'react-router';
import type { ReviewQueueItem } from '#shared/dto/queue.ts';
import type { QueueItemType, QueueTab } from '#shared/enums.ts';
import { QUEUE_TABS } from '#shared/enums.ts';
import type { VocabularyKey } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp } from '../app/context.tsx';
import { useEvidence } from '../app/evidence.ts';
import { useLoad } from '../api/hooks.ts';
import { Button } from '../components/Button.tsx';
import { ChangeCard } from '../components/ChangeCard.tsx';
import { DecisionDetailPanel } from '../components/DecisionDetail.tsx';
import { EvidenceContent } from '../components/EvidenceRow.tsx';
import { FilterChips } from '../components/FilterChips.tsx';
import { Icon } from '../components/Icon.tsx';
import { LinkRow } from '../components/LinkRow.tsx';
import { ListDetail, listKeys } from '../components/ListDetail.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { fmtTime } from '../lib/format.ts';
import { isVocabularyKey, t, text, tk } from '../lib/text.ts';

type Filter = QueueItemType | 'all';
const TAB_LABEL: Record<QueueTab, VocabularyKey> = { needs_review: 'uncertainty.needs_review', remind_later: 'action.remind_later', resolved: 'queue.tab.resolved' };
const TYPE_ICON = { impact: 'impact', link: 'link', decision: 'discussion' } as const;
const UNDO_LAST = { undo: 'queue.undo_last' } as const;

const keyOf = (item: ReviewQueueItem) => `${item.type}:${item.type === 'impact' ? item.item.review.itemId : item.item.id}`;

export function ReviewQueue() {
  const { api, revision } = useApp();
  const [tab, setTab] = useState<QueueTab>('needs_review');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<ReviewQueueItem | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const tabsId = useId();
  const detailHeadingId = useId();
  const queue = useLoad(() => api.call('reviewQueue', { query: { tab, type: filter } }), [api, tab, filter, revision]);

  const counts = queue.data?.counts;
  const items = queue.data?.items ?? [];
  const selectedKey = selected ? keyOf(selected) : null;
  const focusKey = items.some((item) => keyOf(item) === selectedKey) ? selectedKey : null;

  const onTabKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + QUEUE_TABS.length) % QUEUE_TABS.length;
    tabRefs.current[next]?.focus();
    chooseTab(QUEUE_TABS[next] as QueueTab);
  };
  const chooseTab = (next: QueueTab) => {
    setTab(next);
    setFilter('all');
    setSelected(null);
  };

  const listView =
    items.length === 0 && queue.data ? (
      <p className="list-item">{t('queue.empty')}</p>
    ) : (
      <ul className="queue-list" ref={listRef}>
        {items.map((item, i) => {
          const key = keyOf(item);
          const chip = item.header.uncertainty ?? item.header.prChip;
          return (
            <li key={key}>
              <button
                type="button"
                className="list-item"
                data-list-item
                aria-current={key === selectedKey ? 'true' : undefined}
                tabIndex={key === focusKey || (!focusKey && i === 0) ? 0 : -1}
                onClick={() => setSelected(item)}
                onKeyDown={(event) => listKeys(event, listRef.current, (index) => setSelected(items[index] ?? null))}
              >
                <Icon name={TYPE_ICON[item.type]} size={20} />
                <span className="list-item__main">{`${text(item.header.typeLabel)} · ${item.header.title}`}</span>
                {chip ? <StatusChip label={chip} /> : null}
              </button>
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="stack">
      <h1>{t('nav.review_queue')}</h1>
      {/* The tabs appear with their counts, never as empty labels (the data is kept while a filter reloads). */}
      <div className="tabs" role="tablist" hidden={!counts}>
        {counts && QUEUE_TABS.map((name, i) => (
          <button
            key={name}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            id={`${tabsId}-${name}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === name}
            aria-controls={`${tabsId}-panel`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => chooseTab(name)}
            onKeyDown={(event) => onTabKey(event, i)}
          >
            {tk(TAB_LABEL[name])} <span className="num">{counts[name].all}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
        {counts ? (
          <FilterChips<Filter>
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setSelected(null);
            }}
            options={[
              { value: 'all', label: label('queue.filter.all', { count: counts[tab].all }), count: counts[tab].all },
              { value: 'impact', label: label('queue.filter.impacts', { count: counts[tab].impact }), count: counts[tab].impact },
              { value: 'link', label: label('queue.filter.links', { count: counts[tab].link }), count: counts[tab].link },
              { value: 'decision', label: label('queue.filter.decisions', { count: counts[tab].decision }), count: counts[tab].decision },
            ]}
          />
        ) : null}
        <ListDetail
          list={listView}
          detailLabelId={detailHeadingId}
          onClose={() => setSelected(null)}
          detail={selected ? <QueueDetail key={selectedKey} item={selected} headingId={detailHeadingId} onReplace={setSelected} /> : null}
        />
      </div>
    </div>
  );
}

function QueueDetail({ item, headingId, onReplace }: { item: ReviewQueueItem; headingId: string; onReplace: (item: ReviewQueueItem) => void }) {
  const decisionHeadingId = useId();
  const destination =
    item.destination.screen === 'catchup' ? (
      <Link to={`/my-work?task=${item.destination.taskId}&card=${encodeURIComponent(item.destination.cardId)}`}>{t('queue.open_card')}</Link>
    ) : (
      <Link to={`/decisions?d=${encodeURIComponent(item.destination.decisionId)}`}>{t('nav.decisions')}</Link>
    );
  const entity =
    item.type === 'impact'
      ? { entityType: 'review_item' as const, entityId: String(item.item.review.itemId) }
      : item.type === 'link'
        ? { entityType: 'pr_link' as const, entityId: String(item.item.id) }
        : { entityType: 'decision' as const, entityId: item.item.id };
  return (
    <>
      <div className="item-header">
        <span className="chips">
          <Icon name={TYPE_ICON[item.type]} size={20} />
          <span>{text(item.header.typeLabel)}</span>
        </span>
        <h2 id={headingId}>{item.header.title}</h2>
        <span className="chips">
          {item.header.prChip ? <StatusChip label={item.header.prChip} /> : null}
          {item.header.uncertainty ? <StatusChip label={item.header.uncertainty} /> : null}
          {destination}
        </span>
      </div>
      {item.type === 'impact' ? <ChangeCard card={item.item} labels={UNDO_LAST} onReplace={(card) => onReplace({ ...item, item: card })} /> : null}
      {item.type === 'link' ? <QueueLink item={item} onReplace={onReplace} /> : null}
      {item.type === 'decision' ? <DecisionDetailPanel id={item.item.id} headingId={decisionHeadingId} labels={UNDO_LAST} /> : null}
      <History entityType={entity.entityType} entityId={entity.entityId} />
    </>
  );
}

function QueueLink({ item, onReplace }: { item: Extract<ReviewQueueItem, { type: 'link' }>; onReplace: (item: ReviewQueueItem) => void }) {
  const { api } = useApp();
  const { id } = item.item.decision;
  const detail = useLoad(() => api.call('decision', { params: { id } }), [api, id, item.item.binding.threadObservationId]);
  const threadRef = detail.data?.thread.ref;
  const slack = useEvidence(threadRef ?? null, item.item.binding.threadObservationId);
  const pr = useEvidence({ kind: 'pr', number: item.item.pr.number }, item.item.binding.prObservationId);
  const available = (result: typeof slack) => result.data?.availability === 'available' || result.data?.deleted === true;
  const reviewEvidence = detail.loading || slack.loading || pr.loading ? 'checking'
    : available(slack) && available(pr) ? 'available' : 'unavailable';
  return (
    <>
      {threadRef ? <EvidenceContent result={slack} /> : null}
      <EvidenceContent result={pr} />
      <LinkRow as="div" link={item.item} {...(threadRef ? { threadRef } : {})} reviewEvidence={reviewEvidence} labels={UNDO_LAST} onReplace={(link) => onReplace({ ...item, item: link })} />
    </>
  );
}

function History({ entityType, entityId }: { entityType: 'review_item' | 'pr_link' | 'decision'; entityId: string }) {
  const { api, revision } = useApp();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const history = useLoad(open ? () => api.call('history', { query: { entityType, entityId } }) : null, [api, open, entityType, entityId, revision]);
  return (
    <div className="stack">
      <span>
        <Button variant="quiet" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
          {t('queue.history')}
        </Button>
      </span>
      {open ? (
        <ul id={listId} aria-label={t('queue.history')} className="stack small">
          {(history.data?.events ?? []).map((event) => {
            const key = `action.${event.action}`;
            const action = isVocabularyKey(key) ? tk(key) : event.action;
            return <li key={event.id}>{[event.actor?.displayName, action, fmtTime(event.at)].filter(Boolean).join(' · ')}</li>;
          })}
        </ul>
      ) : null}
    </div>
  );
}
