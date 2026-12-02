// Catch-up (design §13 and §13.3; D3, D6, DR3-3, DR3-4; FR-CU-01…08). Picking a task starts a catch-up;
// returning to a task shows its saved view (R2-8). The run is polled (D9); cards arrive in relevance
// order and an expanded card never moves (D3).
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Card, ImpactCard } from '#shared/dto/cards.ts';
import type { CatchupView, RunSnapshot } from '#shared/dto/runs.ts';
import type { Task } from '#shared/dto/tasks.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp, useErrorRouter } from '../app/context.tsx';
import { useLoad, usePolledRun } from '../api/hooks.ts';
import { Button } from '../components/Button.tsx';
import { ChangeCard } from '../components/ChangeCard.tsx';
import { ChangeWorkspace } from '../components/ChangeWorkspace.tsx';
import { Icon } from '../components/Icon.tsx';
import { useAnnounce } from '../components/LiveRegion.tsx';
import { Notice } from '../components/Notice.tsx';
import { StageStrip } from '../components/StageStrip.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { fmtDate, fmtTime, fmtWhen } from '../lib/format.ts';
import { stableOrder } from '../lib/stableOrder.ts';
import { t, text } from '../lib/text.ts';

const DAY = 86_400_000;
/** Before any run the client has no window from the server; the design's default is 14 days (FR-CU-08). */
const DEFAULT_WINDOW_DAYS = 14;

interface Display {
  status: CatchupView['status'];
  cards: Card[];
  notices: RunSnapshot['notices'];
  window: CatchupView['window'];
  coverage: CatchupView['coverage'];
  updatedAt: string | null;
  stages: RunSnapshot['stages'];
}

function defaultSince(tasks: readonly Task[]): string {
  const last = tasks.map((task) => task.lastCatchupAt).filter((d): d is string => d !== null).sort();
  if (last.length > 0) return last[last.length - 1] as string;
  const starts = tasks.map((task) => task.windowStart).filter((d): d is string => d !== null).sort();
  return starts[0] ?? new Date(Date.now() - DEFAULT_WINDOW_DAYS * DAY).toISOString();
}

/**
 * `picker="cards"` shows the tasks as selectable cards, and `autoStart={false}` waits for "Catch me up"
 * instead of starting a run when a task without a saved view is picked (InSync "My work" layout).
 */
export interface CatchUpProps {
  heading?: 'nav.catchup' | 'nav.my_work';
  picker?: 'select' | 'cards';
  autoStart?: boolean;
}

export function CatchUp({ heading = 'nav.catchup', picker: pickerKind = 'select', autoStart = true }: CatchUpProps = {}) {
  const { api, me } = useApp();
  const route = useErrorRouter();
  const announce = useAnnounce();
  const headingId = useId();
  const [params, setParams] = useSearchParams();
  const taskId = Number(params.get('task')) || null;
  const focusCard = params.get('card');
  const tasks = useLoad(() => api.call('tasks'), [api]);
  const reloadTasks = tasks.reload;
  const picker = useRef<HTMLSelectElement>(null);

  const [display, setDisplay] = useState<Display | null>(null);
  const [pollId, setPollId] = useState<string | null>(null);
  const [pollRetry, setPollRetry] = useState(0);
  const [displayedRun, setDisplayedRun] = useState<string | null>(null);
  const [since, setSince] = useState('');
  const [runSince, setRunSince] = useState<string | undefined>(undefined);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [startError, setStartError] = useState(false);
  const [showUpdates, setShowUpdates] = useState(false);
  /** A task is picked but has no saved view, and the screen waits for "Catch me up". */
  const [idle, setIdle] = useState(false);
  /** The InSync dashboard layout (My work): hero, task panel and the change workspace. */
  const dashboard = pickerKind === 'cards';
  const [selectedCard, setSelectedCard] = useState<string | null>(focusCard);
  // The dashboard shows each change's Slack channel and source; reloaded after each run (a scan may add decisions).
  const decisions = useLoad(dashboard ? () => api.call('decisions') : null, [api, dashboard, displayedRun]);
  const reloadDecisions = decisions.reload;
  const previous = useRef<RunSnapshot | null>(null);
  const admission = useRef(0);
  const order = useRef<string[]>([]);

  const start = useCallback(
    (from?: string) => {
      if (!taskId) return;
      setIdle(false);
      setStartError(false);
      setShowUpdates(false);
      setRunSince(from);
      previous.current = null;
      const attempt = ++admission.current;
      api.call('startCatchup', { body: from ? { taskId, since: from } : { taskId } }).then(
        ({ runId }) => {
          if (attempt !== admission.current) return;
          setDisplay((d) => (d ? { ...d, status: 'running', stages: [], notices: [] } : null));
          setDisplayedRun(runId);
          setPollId(runId);
        },
        (error: unknown) => {
          if (attempt === admission.current && !route(error)) setStartError(true);
        },
      );
    },
    [api, route, taskId],
  );

  // A task change: show its saved view, resume its running catch-up, or start one.
  useEffect(() => {
    setDisplay(null);
    setPollId(null);
    setDisplayedRun(null);
    setRunSince(undefined);
    setIdle(false);
    setSelectedCard(focusCard);
    setExpanded(new Set(focusCard ? [focusCard] : []));
    order.current = [];
    if (!taskId) return;
    let live = true;
    api.call('latestCatchup', { query: { taskId } }).then(
      (view) => {
        if (!live) return;
        setRunSince(view.window?.kind === 'custom' ? view.window.since : undefined);
        if (view.runId && view.status === 'running') {
          setDisplayedRun(view.runId);
          setPollId(view.runId);
        } else if (view.runId) {
          setDisplayedRun(view.runId);
          setDisplay({ status: view.status, cards: view.cards, notices: view.notices, window: view.window, coverage: view.coverage, updatedAt: view.updatedAt, stages: [] });
        } else if (autoStart) start();
        else setIdle(true);
      },
      (error: unknown) => live && !route(error) && setStartError(true),
    );
    return () => {
      live = false;
      admission.current++;
    };
    // focusCard only matters when the task changes.
  }, [api, taskId, start, route, autoStart]);

  const onSnapshot = useCallback(
    (snap: RunSnapshot) => {
      const before = previous.current;
      for (const stage of snap.stages) {
        const was = before?.stages.find((s) => s.name === stage.name)?.status;
        if (stage.status === 'done' && was !== 'done' && stage.name !== 'done') announce(t('live.stage_done', { stage: text(stage.label) }));
      }
      const newCards = snap.cards.filter((c) => !before?.cards.some((b) => b.cardId === c.cardId)).length;
      if (newCards > 0) announce(t('live.cards_arrived', { count: newCards }));
      if (snap.status !== 'running' && before?.status !== snap.status) {
        reloadTasks(); // the task's "last caught up" date has moved
        reloadDecisions(); // the run's discussion scan may have stored new decisions
        announce(t('live.run_done'));
        for (const notice of snap.notices) {
          if (notice.kind === 'partial') announce(notice.lines.map(text).join(' '));
          else announce(text(notice.label));
        }
      }
      previous.current = snap;
      setRunSince(snap.window.kind === 'custom' ? snap.window.since : undefined);
      setDisplay({ status: snap.status, cards: snap.cards, notices: snap.notices, window: snap.window, coverage: snap.coverage, updatedAt: snap.finishedAt, stages: snap.stages });
    },
    [announce, reloadTasks, reloadDecisions],
  );
  const poll = usePolledRun(pollId, onSnapshot, pollRetry);

  useEffect(() => {
    if (pickerKind === 'select' && !taskId && tasks.data && tasks.data.tasks.length > 0) picker.current?.focus();
  }, [pickerKind, taskId, tasks.data]);

  const taskList = tasks.data?.tasks ?? [];
  const task = taskList.find((x) => x.id === taskId) ?? null;
  const running = poll.status !== 'error' && poll.status !== 'lost' && (display?.status === 'running' || poll.status === 'polling');
  const lost = poll.status === 'lost';
  const cards = display?.cards ?? [];
  const displayed = stableOrder(order.current, cards.map((c) => c.cardId), expanded);
  order.current = displayed;
  const byId = new Map(cards.map((c) => [c.cardId, c]));
  const partial = display?.notices.find((n) => n.kind === 'partial');

  const replace = (card: ImpactCard) => setDisplay((d) => (d ? { ...d, cards: d.cards.map((c) => (c.cardId === card.cardId ? card : c)) } : d));
  const toggle = (id: string) =>
    setExpanded((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const freshness = display && !running && display.status !== 'failed' && display.updatedAt
    ? [t('catchup.updated', { time: fmtTime(display.updatedAt) }), ...(display.coverage?.labels ?? []).map(text)].join(' · ')
    : null;
  const startFromPicker = () => start(since ? new Date(`${since}T00:00:00`).toISOString() : undefined);
  const impactCards = displayed.map((id) => byId.get(id)).filter((c): c is ImpactCard => c?.kind === 'impact');
  const limitedCards = displayed.map((id) => byId.get(id)).filter((c): c is Exclude<Card, ImpactCard> => c !== undefined && c.kind !== 'impact');

  if (dashboard) {
    return (
      <div className="stack dashboard">
        <section className="hero">
          <span className="hero-kicker">
            <Icon name="sparkles" size={15} />
            {t('mywork.kicker')}
          </span>
          <h1 id={headingId}>
            {t('mywork.hero_line1')}{' '}
            <br />
            <em>{t('mywork.hero_line2')}</em>
          </h1>
          <p>{t('mywork.hero_lead')}</p>
        </section>

        {tasks.data && taskList.length === 0 ? (
          <div className="stack">
            <p>{t('catchup.no_tasks', { persona: me?.persona?.displayName ?? '', repo: `${tasks.data.repo.owner}/${tasks.data.repo.name}` })}</p>
            <span>
              <Button onClick={() => setShowUpdates(true)}>{t('catchup.see_all_updates')}</Button>
            </span>
            {showUpdates ? <AllUpdates since={defaultSince(taskList)} /> : null}
          </div>
        ) : (
          <section className="tasks-panel" aria-labelledby={`${headingId}-tasks`}>
            <span className="panel-eyebrow">
              <Icon name="my-work" size={15} />
              {t('mywork.tasks_eyebrow')}
            </span>
            <h2 id={`${headingId}-tasks`}>{t('mywork.tasks_title')}</h2>
            <p className="muted">{t('mywork.tasks_lead')}</p>
            <div className="task-cards" role="group" aria-labelledby={`${headingId}-tasks`}>
              {taskList.map((x) => (
                <button key={x.id} type="button" className="task-card" aria-pressed={x.id === taskId} onClick={() => setParams({ task: String(x.id) })}>
                  <span className="task-card__top">
                    <span className="task-card__id">{t('mywork.task_source', { id: x.id })}</span>{' '}
                    <span className="task-card__state">{x.id === taskId ? t('mywork.task_selected') : t('mywork.task_select')}</span>
                  </span>{' '}
                  <strong className="task-card__title">{x.title}</strong>{' '}
                  {x.components.length > 0 ? <span className="task-card__desc">{t('mywork.task_components', { names: x.components.map((c) => c.name).join(', ') })}</span> : null}{' '}
                  <span className="task-card__meta">{x.lastCatchupAt ? t('mywork.task_last', { date: fmtDate(x.lastCatchupAt) }) : t('mywork.task_new')}</span>
                </button>
              ))}
            </div>
            <div className="tasks-panel__footer">
              <p className="muted small">{!task ? t('mywork.footer_pick') : freshness ?? t('mywork.footer_idle')}</p>
              <span className="chips">
                <label className="field small">
                  {t('catchup.custom_range')}
                  <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
                </label>
                <Button variant="primary" disabled={!task || running} busy={running} onClick={startFromPicker}>
                  <Icon name="arrow-right" size={16} />
                  {t('mywork.catch_me_up')}
                </Button>
              </span>
            </div>
          </section>
        )}

        {startError ? (
          <Notice lines={[label('save.network')]} tone="plain">
            <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
          </Notice>
        ) : null}
        {lost ? (
          <Notice lines={[label('catchup.interrupted')]} tone="plain">
            <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
          </Notice>
        ) : null}
        {poll.status === 'error' ? (
          <Notice lines={[label('save.network')]} tone="plain">
            <Button onClick={() => setPollRetry((value) => value + 1)}>{t('action.retry')}</Button>
          </Notice>
        ) : null}

        {taskId && !lost && !idle && (running || (task && display === null && !startError && poll.status !== 'error')) ? (
          <StageStrip stages={display?.stages.length ? display.stages : [{ name: 'resolving_task', label: label('stage.resolving_task'), status: 'running' }]} />
        ) : null}

        {display && !running && display.status === 'failed' ? (
          <div className="stack">
            <Notice lines={[label('catchup.failed')]} tone="plain">
              <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
            </Notice>
            {display.window ? <AllUpdates since={display.window.since} /> : null}
          </div>
        ) : null}

        {display && !running
          ? display.notices.map((notice, i) =>
              notice.kind === 'partial' ? (
                <Notice key={i} kind="partial" lines={notice.lines}>
                  <Button onClick={() => start(runSince)}>{t('action.refresh')}</Button>
                </Notice>
              ) : (
                <Notice key={i} kind={notice.kind} lines={[notice.label]} />
              ),
            )
          : null}

        {display && !running && task ? <CaughtUp task={task} cards={cards} tasks={taskList} onNext={(id) => setParams({ task: String(id) })} /> : null}
        {display && !running && display.status !== 'failed' && cards.length === 0 && task && display.window ? <Empty task={task} since={display.window.since} /> : null}

        {taskId && !lost && display?.status !== 'failed' ? (
          <div className="stack" aria-busy={running ? 'true' : undefined}>
            {limitedCards.map((card) => (
              <LimitedCard key={card.cardId} id={card.cardId} message={text(card.message)} since={display?.window?.since ?? defaultSince(taskList)} />
            ))}
            {task && impactCards.length > 0 ? (
              <ChangeWorkspace taskTitle={task.title} cards={impactCards} selectedId={selectedCard} onSelect={setSelectedCard} onReplace={replace} runId={displayedRun} decisions={decisions.data?.decisions ?? []} />
            ) : null}
            {running && cards.length === 0 ? <div className="card-skeleton" aria-hidden="true" /> : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="screen-head">
        <div className="screen-head__title">
          <h1 id={headingId}>{t(heading)}</h1>
          {display && !running && display.status !== 'failed' && display.updatedAt ? (
            <p className="freshness">{[t('catchup.updated', { time: fmtTime(display.updatedAt) }), ...(display.coverage?.labels ?? []).map(text)].join(' · ')}</p>
          ) : null}
        </div>
        <div className="toolbar">
          {pickerKind === 'select' ? (
            <select ref={picker} aria-labelledby={headingId} value={taskId ?? ''} onChange={(e) => setParams(e.target.value ? { task: e.target.value } : {})} onKeyDown={(event) => {
              if (taskId || event.key !== 'ArrowDown' || !taskList.length) return;
              event.preventDefault();
              setParams({ task: String(taskList[0]!.id) });
            }}>
              <option value="" disabled>{t('catchup.select_task')}</option>
              {taskList.map((x) => (
                <option key={x.id} value={x.id}>{`#${x.id} ${x.title}`}</option>
              ))}
            </select>
          ) : null}
          {task && !running && !partial && !idle ? (
            <>
              <label className="field small">
                {t('catchup.custom_range')}
                <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
              </label>
              <Button onClick={() => start(since ? new Date(`${since}T00:00:00`).toISOString() : undefined)}>{t('action.refresh')}</Button>
            </>
          ) : null}
        </div>
      </div>

      {!taskId && tasks.data ? (
        taskList.length > 0 ? (
          <p>{t('catchup.pick_task', { date: fmtDate(defaultSince(taskList)) })}</p>
        ) : (
          <div className="stack">
            <p>{t('catchup.no_tasks', { persona: me?.persona?.displayName ?? '', repo: `${tasks.data.repo.owner}/${tasks.data.repo.name}` })}</p>
            <span>
              <Button onClick={() => setShowUpdates(true)}>{t('catchup.see_all_updates')}</Button>
            </span>
            {showUpdates ? <AllUpdates since={defaultSince(taskList)} /> : null}
          </div>
        )
      ) : null}

      {startError ? (
        <Notice lines={[label('save.network')]} tone="plain">
          <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
        </Notice>
      ) : null}

      {lost ? (
        <Notice lines={[label('catchup.interrupted')]} tone="plain">
          <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
        </Notice>
      ) : null}
      {poll.status === 'error' ? (
        <Notice lines={[label('save.network')]} tone="plain">
          <Button onClick={() => setPollRetry((value) => value + 1)}>{t('action.retry')}</Button>
        </Notice>
      ) : null}

      {taskId && !lost && !idle && (running || (task && display === null && !startError && poll.status !== 'error')) ? (
        <StageStrip stages={display?.stages.length ? display.stages : [
          { name: 'resolving_task', label: label('stage.resolving_task'), status: 'running' },
        ]} />
      ) : null}

      {display && !running && display.status === 'failed' ? (
        <div className="stack">
          <Notice lines={[label('catchup.failed')]} tone="plain">
            <Button onClick={() => start(runSince)}>{t('action.retry')}</Button>
          </Notice>
          {display.window ? <AllUpdates since={display.window.since} /> : null}
        </div>
      ) : null}

      {display && !running
        ? display.notices.map((notice, i) =>
            notice.kind === 'partial' ? (
              <Notice key={i} kind="partial" lines={notice.lines}>
                <Button onClick={() => start(runSince)}>{t('action.refresh')}</Button>
              </Notice>
            ) : (
              <Notice key={i} kind={notice.kind} lines={[notice.label]} />
            ),
          )
        : null}


      {display && !running && task ? <CaughtUp task={task} cards={cards} tasks={taskList} onNext={(id) => setParams({ task: String(id) })} /> : null}

      {display && !running && display.status !== 'failed' && cards.length === 0 && task && display.window ? <Empty task={task} since={display.window.since} /> : null}

      {taskId && !lost && display?.status !== 'failed' ? (
        <ol className="cards" aria-busy={running ? 'true' : undefined}>
          {displayed.map((id) => {
            const card = byId.get(id);
            if (!card) return null;
            return (
              <li key={id}>
                {card.kind === 'impact' ? (
                  <ChangeCard card={card} expanded={expanded.has(id)} onToggle={() => toggle(id)} onReplace={replace} runId={displayedRun} />
                ) : (
                  <LimitedCard id={id} message={text(card.message)} since={display?.window?.since ?? defaultSince(taskList)} />
                )}
              </li>
            );
          })}
          {running && cards.length === 0 ? [0, 1, 2].map((i) => <li key={`s${i}`} className="card-skeleton" aria-hidden="true" />) : null}
        </ol>
      ) : null}
    </div>
  );
}

function LimitedCard({ id, message, since }: { id: string; message: string; since: string }) {
  const [show, setShow] = useState(false);
  return (
    <article className="card" data-card-id={id}>
      <div className="card__head">
        <span className="chips">
          <StatusChip label={label('uncertainty.limited_task_context')} />
        </span>
        <p>{message}</p>
        <span className="chips">
          <Link className="btn btn--secondary" to="/dependencies">
            {t('card.add_mapping')}
          </Link>
          <Button onClick={() => setShow((s) => !s)} aria-expanded={show}>
            {t('catchup.see_all_updates')}
          </Button>
        </span>
        {show ? <AllUpdates since={since} /> : null}
      </div>
    </article>
  );
}

function Empty({ task, since }: { task: Task; since: string }) {
  const { api } = useApp();
  const updates = useLoad(() => api.call('updates', { query: { since } }), [api, since]);
  const [show, setShow] = useState(false);
  const count = updates.data ? updates.data.prs.length + updates.data.threads.length : null;
  return (
    <div className="stack">
      <p>{t('catchup.empty', { task: task.title, date: fmtDate(since) })}</p>
      <span>
        <Button onClick={() => setShow((s) => !s)} aria-expanded={show}>
          {count === null ? t('catchup.see_all_updates') : t('catchup.see_all_updates_count', { count })}
        </Button>
      </span>
      {show ? <AllUpdates since={since} /> : null}
    </div>
  );
}

/** All updates in the window, unfiltered and without AI (FR-CU-06): links to the sources. */
export function AllUpdates({ since }: { since: string }) {
  const { api } = useApp();
  const updates = useLoad(() => api.call('updates', { query: { since } }), [api, since]);
  if (updates.error) return <Notice lines={[label('save.network')]} tone="plain"><Button onClick={updates.reload}>{t('action.retry')}</Button></Notice>;
  if (!updates.data) return <div className="skeleton-line" aria-hidden="true" />;
  if (updates.data.prs.length === 0 && updates.data.threads.length === 0 && !updates.data.problems?.length) return <p>{t('team.empty')}</p>;
  return (
    <>
    {updates.data.problems?.length ? <Notice kind="partial" lines={updates.data.problems.map(({ label: problem }) => problem)}><Button onClick={updates.reload}>{t('action.refresh')}</Button></Notice> : null}
    <ul className="updates">
      {updates.data.prs.map((pr) => (
        <li key={`pr${pr.number}`} className="chips">
          <a href={pr.url} target="_blank" rel="noreferrer">{`#${pr.number} ${pr.title}`}</a>
          <StatusChip label={pr.stateLabel} />
        </li>
      ))}
      {updates.data.threads.map((thread) => (
        <li key={`${thread.channel.id}${thread.startedAt}`} className="chips">
          <a href={thread.url} target="_blank" rel="noreferrer">{`#${thread.channel.name}`}</a>
          <span className="muted small">{fmtDate(thread.startedAt)}</span>
        </li>
      ))}
    </ul>
    </>
  );
}

/** D6: "You're caught up on <task>" with the person's own counts; no comparisons, no celebration. */
function CaughtUp({ task, cards, tasks, onNext }: { task: Task; cards: Card[]; tasks: Task[]; onNext: (id: number) => void }) {
  const impacts = cards.filter((c): c is ImpactCard => c.kind === 'impact');
  if (impacts.length === 0 || impacts.some((c) => c.review.state === 'needs_review')) return null;
  const count = (outcome: string) => impacts.filter((c) => c.review.state === 'resolved' && c.review.outcome === outcome).length;
  const confirmed = count('confirmed');
  const notRelevant = count('not_relevant');
  const dismissed = count('dismissed');
  const snoozed = impacts.filter((c) => c.review.state === 'snoozed' && c.review.snoozeUntil).map((c) => c.review.snoozeUntil as string).sort();
  const reviewed = confirmed + notRelevant + dismissed;
  const parts = [
    confirmed ? t('catchup.caught_up_confirmed', { count: confirmed }) : null,
    notRelevant ? t('catchup.caught_up_not_relevant', { count: notRelevant }) : null,
    dismissed ? t('catchup.caught_up_dismissed', { count: dismissed }) : null,
  ].filter((p): p is string => p !== null);
  const line = [
    reviewed ? `${t('catchup.caught_up_reviewed', { count: reviewed })}: ${parts.join(', ')}` : null,
    snoozed.length ? t('catchup.caught_up_reminders', { count: snoozed.length, when: fmtWhen(snoozed[0] as string) }) : null,
  ]
    .filter((p): p is string => p !== null)
    .join(' · ');
  const others = tasks.filter((x) => x.id !== task.id);
  const next = others.find((x) => x.id > task.id) ?? others[0];
  return (
    <section className="caught-up">
      <h2>{t('catchup.caught_up', { task: task.title })}</h2>
      <p>{line}</p>
      <span className="chips">
        {next ? <Button onClick={() => onNext(next.id)}>{t('catchup.next_task')}</Button> : null}
        <Link className="btn btn--secondary" to="/review-queue">
          {t('nav.review_queue')}
        </Link>
      </span>
    </section>
  );
}
