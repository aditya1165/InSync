// ChangeCard (§13 Catch-up mockup row; D1, D3, D5, DR3-4, DR4-3, DR4-4, DR4-6): Evidence → Why this
// matters → Discussion → Next actions → four equal review buttons and "No code is modified
// automatically". Used by Catch-up (collapsible) and the Review queue detail (always open).
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { ImpactCard } from '#shared/dto/cards.ts';
import { impactCardSchema } from '#shared/dto/cards.ts';
import type { ItemAction, RemindPreset } from '#shared/enums.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import type { LabelRef } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';
import { useApp } from '../app/context.tsx';
import { useRecheck } from '../app/evidence.ts';
import { SaveError, useItemSave } from '../app/save.tsx';
import { browserTimeZone, fmtWhen } from '../lib/format.ts';
import { t, text } from '../lib/text.ts';
import { ActionBar } from './ActionBar.tsx';
import { Button } from './Button.tsx';
import { ChipStack } from './ChipStack.tsx';
import { EvidenceRow } from './EvidenceRow.tsx';
import { Icon } from './Icon.tsx';
import type { LayoutIcon } from './Icon.tsx';
import { Notice } from './Notice.tsx';
import { Chips, StatusChip } from './StatusChip.tsx';

export interface ChangeCardProps {
  card: ImpactCard;
  onReplace: (card: ImpactCard) => void;
  /** Collapsible in Catch-up; undefined in the queue detail, where the card is always open. */
  expanded?: boolean;
  onToggle?: () => void;
  /** The displayed catch-up run, echoed by explain/retry (OV-8). */
  runId?: string | null;
  labels?: Partial<Record<ItemAction, 'queue.undo_last'>>;
}

/** The subjects behind an impact's availability: its PR and its cited component lines (W2). */
export function impactRefs(card: ImpactCard): EvidenceRef[] {
  return [{ kind: 'pr', number: card.pr.number }, ...card.impact.citations.map((c) => c.ref)];
}

function savedLabel(card: ImpactCard): LabelRef | null {
  const { state, outcome, snoozeUntil } = card.review;
  if (state === 'snoozed' && snoozeUntil) return label('save.reminder_set', { when: fmtWhen(snoozeUntil) });
  if (state !== 'resolved') return null;
  if (outcome === 'confirmed') return label('save.confirmed_by_you');
  if (outcome === 'not_relevant') return label('save.not_relevant_by_you');
  if (outcome === 'dismissed') return label('save.dismissed_by_you');
  return null;
}

/** The review actions and evidence re-check behind an impact card; shared by ChangeCard and My work's dashboard. */
export function useImpactActions(card: ImpactCard, onReplace: (card: ImpactCard) => void, runId: string | null = null) {
  const { api, pollMs } = useApp();
  const recheck = useRecheck(card.evidenceState, impactRefs(card), { type: 'impact', id: String(card.review.itemId) }, card.epoch, impactCardSchema, onReplace);
  const save = useItemSave(impactCardSchema, onReplace, 'save.card_not_saved');
  const checking = card.evidenceState === 'expired' && recheck === 'checking';
  const recheckFailed = card.evidenceState === 'expired' && recheck === 'failed';

  const body = { assessmentId: card.impact.assessmentId, expectedVersion: card.review.version, epoch: card.epoch };
  const parseItem = (item: unknown) => {
    const parsed = impactCardSchema.safeParse(item);
    return parsed.success ? parsed.data : null;
  };

  const onAction = (action: ItemAction, option?: string) => {
    const itemId = card.review.itemId;
    switch (action) {
      case 'confirm':
      case 'not_relevant':
      case 'dismiss':
      case 'reopen':
      case 'remind_later': {
        const preset = option as RemindPreset | undefined;
        const extra = action === 'remind_later' && preset ? { remindPreset: preset, ...(preset === 'tomorrow_0900' ? { timeZone: browserTimeZone() } : {}) } : {};
        save.run(action, () => api.call('reviewItemAction', { params: { id: itemId }, body: { action, ...body, ...extra } }), (r) => r, savedLabel);
        return;
      }
      case 'undo':
        save.run(action, () => api.call('undo', { params: { type: 'review_item', id: String(itemId) }, body: { expectedVersion: card.review.version, epoch: card.epoch } }), (r) => parseItem(r.item));
        return;
      case 'retry_evidence':
        save.run(action, () => api.call('retryEvidence', { body: { itemRef: { type: 'impact', id: String(itemId) }, epoch: card.epoch } }), (r) => parseItem(r.item));
        return;
      case 'retry_analysis':
        save.run(
          action,
          async () => {
            const displayed = runId ?? (await api.call('latestCatchup', { query: { taskId: card.taskId } })).runId;
            if (!displayed) return null;
            const { runId: explainRun } = await api.call('retryAssessment', { body: { prNumber: card.pr.number, componentId: card.component.id, taskId: card.taskId, runId: displayed } });
            for (;;) {
              const snapshot = await api.call('run', { params: { id: explainRun } });
              if (snapshot.status !== 'running') return snapshot.cards.find((c) => c.cardId === card.cardId) ?? null;
              await new Promise((resolve) => setTimeout(resolve, pollMs));
            }
          },
          (r) => (r && r.kind === 'impact' ? r : null),
        );
        return;
      default:
        return;
    }
  };
  return { recheck, save, onAction, checking, recheckFailed };
}

export function ChangeCard({ card, onReplace, expanded, onToggle, runId = null, labels }: ChangeCardProps) {
  const { recheck, save, onAction, checking, recheckFailed } = useImpactActions(card, onReplace, runId);
  const collapsible = onToggle !== undefined;
  const open = !collapsible || expanded === true;
  const bodyId = `card-body-${card.cardId}`;

  const chips = (
    <span className="chips">
      <StatusChip label={card.pr.stateLabel} />
      <StatusChip label={card.impact.classificationChip.label} tone={card.impact.classificationChip.tone} />
      <StatusChip label={card.relevance.text} />
      {card.relevance.signals.length > 0 ? <span className="muted small">{card.relevance.signals.map((s) => t(`relevance_signal.${s}`)).join(' · ')}</span> : null}
      {card.flags.map((f) => (
        <StatusChip key={f.flag} label={f.label} />
      ))}
      {checking ? <StatusChip label={label('evidence.checking')} /> : null}
      {recheckFailed ? <StatusChip label={label('uncertainty.evidence_unavailable')} /> : null}
    </span>
  );

  const header = (
    <div className="card__head">
      {collapsible ? (
        <h2>
          <button type="button" className="card__toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
            <span>
              #{card.pr.number} {card.pr.title}
            </span>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} />
          </button>
        </h2>
      ) : null}
      {chips}
    </div>
  );

  return (
    <article className="card" data-card-id={card.cardId}>
      {header}
      {open ? (
        <div className="card__body" id={bodyId}>
          <Row icon="evidence" title={t('card.section.evidence')}>
            <EvidenceSection card={card} checking={checking} failed={recheckFailed} />
          </Row>
          <Row icon="why" title={t('card.section.why')}>
            <Why card={card} />
          </Row>
          <Row icon="discussion" title={t('card.section.discussion')}>
            <Discussion card={card} />
          </Row>
          <Row icon="next-actions" title={t('card.section.next_actions')}>
            <NextActions card={card} />
          </Row>
          <div className="card__actions">
            {save.state.notice ? <Notice lines={[save.state.notice]} focus /> : null}
            <SaveError error={save.state.error} onRetry={save.state.retry} />
            {save.state.saved ? <p role="status">{text(save.state.saved)}</p> : null}
            <ActionBar actions={card.allowedActions} evidenceState={card.evidenceState} recheck={recheck} onAction={onAction} busyAction={save.state.busy} labels={labels} />
            <p className="card__foot">{t('card.no_code_modified')}</p>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function Row({ icon, title, children }: { icon: LayoutIcon; title: string; children: ReactNode }) {
  return (
    <section className="card__row">
      <h3>
        <span className={`tile tile--${icon}`}>
          <Icon name={icon} size={18} />
        </span>
        {title}
      </h3>
      <div>{children}</div>
    </section>
  );
}

function EvidenceSection({ card, checking, failed }: { card: ImpactCard; checking: boolean; failed: boolean }) {
  const { api } = useApp();
  const [full, setFull] = useState(false);
  const [first, ...moreChanges] = card.impact.changedElements;
  const [firstCitation, ...moreCitations] = card.impact.citations;
  const status: LabelRef = checking
    ? label('evidence.checking')
    : failed || card.evidenceState === 'unavailable'
      ? label('uncertainty.evidence_unavailable')
      : label('evidence.available');
  const showFull = () => {
    setFull(true);
    void api.call('studyEvent', { body: { event: 'expanded_full_evidence', subjectIds: [`assessment:${card.impact.assessmentId}`], epoch: card.epoch } }).catch(() => {});
  };
  return (
    <>
      <span className="chips">
        <StatusChip label={status} />
      </span>
      {card.evidenceState === 'changed' ? <Notice lines={[label('evidence.changed')]} /> : null}
      {first ? <EvidenceRow evidenceRef={first.ref} title={<span>{text(first.label)}</span>} /> : null}
      {firstCitation ? <EvidenceRow evidenceRef={firstCitation.ref} title={<code>{`${firstCitation.path}:${firstCitation.startLine}`}</code>} /> : null}
      {card.impact.uncertainReads.map((read) => (
        <p key={`${read.path}:${read.line}`} className="mono">
          {`${read.path}:${read.line} ${read.receiver ?? ''}.${read.field}`}
        </p>
      ))}
      {full ? (
        <>
          {moreChanges.map((c, i) => (
            <EvidenceRow key={`c${i}`} evidenceRef={c.ref} title={<span>{text(c.label)}</span>} />
          ))}
          {moreCitations.map((c) => (
            <EvidenceRow key={`${c.path}:${c.startLine}`} evidenceRef={c.ref} title={<code>{`${c.path}:${c.startLine}`}</code>} />
          ))}
          <EvidenceRow evidenceRef={{ kind: 'pr', number: card.pr.number }} />
        </>
      ) : (
        <span>
          <Button variant="quiet" onClick={showFull}>
            {t('evidence.expand_full')}
          </Button>
        </span>
      )}
    </>
  );
}

export function Why({ card }: { card: ImpactCard }) {
  const { explanation } = card.impact;
  return (
    <>
      {explanation.state === 'drafting' ? <StatusChip label={label('card.drafting')} /> : null}
      {explanation.state === 'ready' && explanation.text ? <p>{explanation.text}</p> : null}
      {explanation.state === 'dropped' ? <p>{t('card.explanation_dropped')}</p> : null}
      {explanation.state === 'failed' ? <p>{t('uncertain_reason.explanation_invalid')}</p> : null}
      {explanation.state === 'budget_paused' ? <p>{t('uncertain_reason.budget_paused')}</p> : null}
      <span className="chips">
        {explanation.state === 'ready' ? <StatusChip label={label('uncertainty.ai_suggestion')} /> : null}
        <StatusChip label={card.impact.classificationChip.label} tone={card.impact.classificationChip.tone} />
        {card.impact.certainty ? <StatusChip label={label(card.impact.certainty === 'cited' ? 'certainty.cited' : 'uncertainty.impact_uncertain')} /> : null}
      </span>
      {card.impact.uncertainReasons.length > 0 ? (
        <ul className="small">
          {card.impact.uncertainReasons.map((r) => (
            <li key={r}>{t(`uncertain_reason.${r}`)}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Discussion({ card }: { card: ImpactCard }) {
  const d = card.discussion;
  if (d.kind === 'none_found') return <p>{t('link.none_found')}</p>;
  if (d.kind === 'unavailable') return <StatusChip label={d.label} />;
  return (
    <>
      <p>
        <Link to={`/decisions?d=${encodeURIComponent(d.decision.id)}`}>
          {d.decision.id} · {d.decision.title}
        </Link>
      </p>
      <ChipStack chips={d.decision.status.chips} />
      <Chips labels={d.link.headline} />
      <ChipStack chips={d.link.chips} />
      <span className="chips small">
        {d.link.confidence ? <StatusChip label={label(`confidence.${d.link.confidence}`)} /> : null}
        <span className="muted">{d.link.signals.map((s) => t(`signal.${s}`)).join(' · ')}</span>
      </span>
      {d.moreLinksNotChecked > 0 ? <p className="muted small">{t('link.more_not_checked', { count: d.moreLinksNotChecked })}</p> : null}
    </>
  );
}

export function NextActions({ card }: { card: ImpactCard }) {
  const [shown, setShown] = useState<number | null>(null);
  return (
    <ul className="stack next-actions">
      {card.impact.nextActions.map((next, i) => (
        <li key={next.action}>
          <span>{text(next.label)}</span>
          <span aria-hidden="true"> → </span>
          {next.action === 'update_api_mapping' ? (
            <Link to={`/dependencies?m=${encodeURIComponent(card.component.id)}`}>{text(next.linkLabel)}</Link>
          ) : next.ref ? (
            <Button variant="quiet" aria-expanded={shown === i} onClick={() => setShown(shown === i ? null : i)}>
              {text(next.linkLabel)}
            </Button>
          ) : (
            <span>{text(next.linkLabel)}</span>
          )}
          {shown === i && next.ref ? <EvidenceRow evidenceRef={next.ref} /> : null}
        </li>
      ))}
    </ul>
  );
}
