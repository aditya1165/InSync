// The decision detail (design §13.3 "Decision detail, changed reading"; DR3-5, DR3-6, DR4-2, X6, X9,
// FR-DL-13, OV6-9; T1): quoted messages → readings as labelled sections → the amber notice → Set status
// (nothing selected) → Linked PRs. Used by Decisions & links and by a Decision queue item.
import { useCallback, useEffect, useId, useState } from 'react';
import type { DecisionDetail as Detail } from '#shared/dto/decisions.ts';
import { decisionDetailSchema } from '#shared/dto/decisions.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import type { HumanStatus, ItemAction } from '#shared/enums.ts';
import { decisionIdSchema } from '#shared/ids.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp, useErrorRouter } from '../app/context.tsx';
import { useEvidence, useRecheck } from '../app/evidence.ts';
import { SaveError, useItemSave } from '../app/save.tsx';
import { fmtTime } from '../lib/format.ts';
import { t, text } from '../lib/text.ts';
import { ActionBar, displayedActions } from './ActionBar.tsx';
import { Button } from './Button.tsx';
import { ChipStack } from './ChipStack.tsx';
import { Icon } from './Icon.tsx';
import { LinkRow } from './LinkRow.tsx';
import { Notice } from './Notice.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';
import { StatusChip } from './StatusChip.tsx';

export function DecisionDetailPanel({ id, headingId, labels }: { id: string; headingId: string; labels?: Partial<Record<ItemAction, 'queue.undo_last'>> }) {
  const { api, revision } = useApp();
  const route = useErrorRouter();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    api.call('decision', { params: { id } }).then((item) => {
      setFailed(false);
      setDetail(item);
    }, (error: unknown) => {
      if (!route(error)) setFailed(true);
    });
  }, [api, id, route]);

  useEffect(() => {
    setDetail(null);
    setFailed(false);
    refresh();
  }, [refresh]);

  // Another surface saved something (a link, the queue): pick it up without clearing the panel.
  useEffect(() => {
    if (revision > 0) refresh();
  }, [revision, refresh]);

  if (failed) {
    return (
      <Notice lines={[label('save.network')]} tone="plain">
        <Button onClick={refresh}>{t('action.retry')}</Button>
      </Notice>
    );
  }
  if (!detail) return <div className="skeleton-line" aria-hidden="true" />;
  return <Loaded detail={detail} setDetail={setDetail} headingId={headingId} labels={labels} />;
}

function Loaded({ detail, setDetail, headingId, labels }: { detail: Detail; setDetail: (d: Detail) => void; headingId: string; labels?: Partial<Record<ItemAction, 'queue.undo_last'>> }) {
  const { api } = useApp();
  const recheck = useRecheck(detail.evidenceState, [detail.thread.ref], { type: 'decision', id: detail.id }, detail.epoch, decisionDetailSchema, setDetail);
  const [choice, setChoice] = useState<HumanStatus | null>(null);
  const [supersededBy, setSupersededBy] = useState(detail.setStatus?.supersededBy ?? '');
  const [invalid, setInvalid] = useState(false);
  const setStatusHeadingId = useId();
  const reasonId = useId();
  const save = useItemSave(
    decisionDetailSchema,
    (item) => {
      setDetail(item);
      setChoice(null);
    },
    'reading.status_not_saved',
  );

  const entry = displayedActions(detail.allowedActions, detail.evidenceState, recheck).find((a) => a.action === 'set_status');
  const options = (entry?.options ?? []) as HumanStatus[];

  const submit = () => {
    const bound = detail.setStatus;
    if (!bound || !choice) return;
    if (choice === 'superseded' && !decisionIdSchema.safeParse(supersededBy).success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    save.run('set_status', () =>
      api.call('setDecisionStatus', {
        params: { id: detail.id },
        body: {
          versionId: bound.versionId,
          observationId: bound.observationId,
          status: choice,
          ...(choice === 'superseded' ? { supersededBy } : {}),
          expectedVersion: detail.version,
          epoch: detail.epoch,
        },
      }), (r) => r);
  };

  const onAction = (action: ItemAction) => {
    if (action === 'undo') {
      save.run(action, () => api.call('undo', { params: { type: 'decision', id: detail.id }, body: { expectedVersion: detail.version, epoch: detail.epoch } }), (r) => {
        const parsed = decisionDetailSchema.safeParse(r.item);
        return parsed.success ? parsed.data : null;
      });
    } else if (action === 'retry_evidence') {
      save.run(action, () => api.call('retryEvidence', { body: { itemRef: { type: 'decision', id: detail.id }, epoch: detail.epoch } }), (r) => {
        const parsed = decisionDetailSchema.safeParse(r.item);
        return parsed.success ? parsed.data : null;
      });
    }
  };

  const replaceLink = (link: LinkItem) => {
    setDetail({ ...detail, links: detail.links.map((l) => (l.id === link.id ? link : l)) });
    api.call('decision', { params: { id: detail.id } }).then(setDetail, () => {});
  };

  const suggested = detail.links.filter((l) => l.state === 'suggested');
  const decided = detail.links.filter((l) => l.state !== 'suggested');
  const { readings } = detail;

  return (
    <>
      <div className="item-header decision-header">
        <h2 id={headingId}>{`${detail.id} · ${detail.title}`}</h2>
        <span className="chips">
          <span className="chip chip--neutral">{`#${detail.channel.name}`}</span>
          <ChipStack chips={detail.status.chips} />
        </span>
      </div>

      <div className="decision-detail__grid">
        <div className="decision-detail__col">
          <section className="section">
            <h3 className="detail-heading">
              <span className="tile tile--discussion">
                <Icon name="discussion" size={18} />
              </span>
              {t('decisions.section_thread')}
            </h3>
            {detail.thread.deleted ? <p className="muted">{t('thread.deleted_notice')}</p> : <Messages key={`${detail.id}:${detail.readings.current.versionId}:${detail.setStatus?.observationId ?? detail.version}`} detail={detail} />}
            {!detail.thread.viewerInThread ? <Notice tone="info" lines={[label('thread.not_in_thread')]} /> : null}
          </section>
        </div>

        <div className="decision-detail__col">
          <section className="section">
            <h3 className="detail-heading">
              <span className="tile tile--why">
                <Icon name="why" size={18} />
              </span>
              {t('decisions.section_reading')}
            </h3>
            {readings.earlier ? <ReadingView reading={readings.earlier} /> : null}
            {readings.notice ? <Notice lines={[readings.notice]} /> : null}
            <ReadingView reading={readings.current} ai />
          </section>

          {detail.setStatus && entry ? (
            <section className="section">
              <h3 id={setStatusHeadingId}>{text(detail.setStatus.heading)}</h3>
              {save.state.notice ? <Notice lines={[save.state.notice]} focus /> : null}
              {!entry.enabled && entry.reason ? (
                <p id={reasonId} className="action-bar__reason">
                  {t(entry.reason === 'checking_evidence' ? 'evidence.checking' : 'evidence.unavailable_retry_first')}
                </p>
              ) : null}
              <SegmentedControl
                options={options.map((value) => ({ value, label: label(`set_status.${value}`) }))}
                value={choice}
                onChange={setChoice}
                labelledBy={setStatusHeadingId}
                disabledReasonId={entry.enabled ? null : reasonId}
              />
              {choice === 'superseded' && entry.enabled ? (
                <label className="field">
                  {t('set_status.superseded_by_field')}
                  <input value={supersededBy} onChange={(e) => setSupersededBy(e.target.value)} aria-invalid={invalid ? 'true' : undefined} />
                </label>
              ) : null}
              {choice && entry.enabled ? (
                <span>
                  <Button variant="primary" busy={save.state.busy === 'set_status'} onClick={submit}>
                    {t('action.save')}
                  </Button>
                </span>
              ) : null}
              <SaveError error={save.state.error} onRetry={save.state.retry} />
              <ActionBar actions={detail.allowedActions} evidenceState={detail.evidenceState} recheck={recheck} onAction={onAction} busyAction={save.state.busy} exclude={['set_status']} labels={labels} />
            </section>
          ) : (
            <ActionBar actions={detail.allowedActions} evidenceState={detail.evidenceState} recheck={recheck} onAction={onAction} busyAction={save.state.busy} exclude={['set_status']} labels={labels} />
          )}
        </div>
      </div>

      {suggested.length > 0 ? (
        <section className="section">
          <h3 className="detail-heading">
            <span className="tile">
              <Icon name="link" size={18} />
            </span>
            {t('link.suggested_heading')}
          </h3>
          <ul className="stack">
            {suggested.map((link) => (
              <LinkRow key={link.id} link={link} onReplace={replaceLink} threadRef={detail.thread.ref} />
            ))}
          </ul>
        </section>
      ) : null}
      {decided.length > 0 ? (
        <section className="section">
          <h3 className="detail-heading">
            <span className="tile">
              <Icon name="link" size={18} />
            </span>
            {t('decisions.column.linked_prs')}
          </h3>
          <ul className="stack">
            {decided.map((link) => (
              <LinkRow key={link.id} link={link} onReplace={replaceLink} threadRef={detail.thread.ref} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Messages({ detail }: { detail: Detail }) {
  const evidence = useEvidence(detail.thread.ref);
  const excerpt = evidence.data?.excerpt?.kind === 'slack' ? evidence.data.excerpt : null;
  const unavailable = evidence.error !== null || evidence.data?.availability === 'unavailable';
  return (
    <>
      {unavailable ? <StatusChip label={label('uncertainty.evidence_unavailable')} /> : null}
      <ol className="messages stack">
        {detail.thread.messages.map((m) => {
          const quoted = excerpt?.messages.find((x) => x.ts === m.ts);
          return (
            <li key={m.ts} className="message">
              <span className="message__head">
                {/* After a restart the detail's author cache is empty until the thread is fetched again; the evidence excerpt has it. */}
                <strong>{m.author.displayName || quoted?.author.displayName}</strong>
                <span className="muted small">{fmtTime(new Date(Number(m.ts.split('.')[0]) * 1000).toISOString())}</span>
                {m.tags.map((tag) => (
                  <StatusChip key={tag} label={label(`thread.${tag}`)} />
                ))}
                {m.changedSinceAnalysis ? <StatusChip label={label('status.changed_since_analysis')} /> : null}
              </span>
              {m.deleted || quoted?.deleted ? <StatusChip label={label('thread.deleted_in_slack')} /> : quoted ? <span>{quoted.text}</span> : evidence.loading ? <span className="skeleton-line" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>
      {evidence.data?.openOriginal ? (
        <a className="small" href={evidence.data.openOriginal.url} target="_blank" rel="noreferrer">
          {t('evidence.open_original')}
        </a>
      ) : null}
    </>
  );
}

function ReadingView({ reading, ai = false }: { reading: Detail['readings']['current']; ai?: boolean }) {
  return (
    <div className="reading">
      <span className="chips">
        <StatusChip label={reading.heading} />
      </span>
      {reading.byline ? <p className="muted small">{text(reading.byline)}</p> : null}
      <p>{reading.summary}</p>
      {ai && reading.humanStatus === null ? (
        <span className="chips">
          <StatusChip label={reading.aiLabel} />
          <StatusChip label={label('uncertainty.ai_suggestion')} />
        </span>
      ) : null}
    </div>
  );
}
