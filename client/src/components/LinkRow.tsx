// A linked PR row and a Link queue item (§13.3; DR4-1, DR4-4, DR4-6; T1, T2): the PR, its state and
// classification chips, the stacked chips in the server's order (the earlier-state chip, then each
// warning on its own line), the headline and signals, and Confirm link / Reject on the right. Confirm
// link and Reject echo the binding shown; a refused save (409 CHANGED) reloads the link and shows DR4-4's
// notice above its buttons, with focus on it.
import type { LinkItem } from '#shared/dto/links.ts';
import { linkItemSchema } from '#shared/dto/links.ts';
import type { ItemAction } from '#shared/enums.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { label } from '#shared/vocabulary.ts';
import { useApi } from '../app/context.tsx';
import { useRecheck } from '../app/evidence.ts';
import { SaveError, useItemSave } from '../app/save.tsx';
import { t } from '../lib/text.ts';
import { ActionBar } from './ActionBar.tsx';
import { ChipStack } from './ChipStack.tsx';
import { Notice } from './Notice.tsx';
import { Chips, StatusChip } from './StatusChip.tsx';

export interface LinkRowProps {
  link: LinkItem;
  onReplace: (link: LinkItem) => void;
  /** The decision's thread, when known, so an expired link re-checks it too (DR4-3). */
  threadRef?: EvidenceRef;
  labels?: Partial<Record<ItemAction, 'queue.undo_last'>>;
  as?: 'li' | 'div';
  reviewEvidence?: 'checking' | 'unavailable' | 'available';
}

export function LinkRow({ link, onReplace, threadRef, labels, as = 'li', reviewEvidence = 'available' }: LinkRowProps) {
  const api = useApi();
  const refs: EvidenceRef[] = [{ kind: 'pr', number: link.pr.number }, ...(threadRef ? [threadRef] : [])];
  const recheck = useRecheck(link.evidenceState, refs, { type: 'link', id: String(link.id) }, link.epoch, linkItemSchema, onReplace);
  const actions = link.allowedActions.map((entry) => {
    if (reviewEvidence === 'available' || (entry.action !== 'confirm_link' && entry.action !== 'reject_link')) return entry;
    return { ...entry, enabled: false, reason: reviewEvidence === 'checking' ? 'checking_evidence' as const : 'evidence_unavailable' as const };
  });
  // onReplace runs after a save and after a refused one; the decision detail then reloads silently, so a
  // refused link shows the new reading (DR4-4).
  const save = useItemSave(linkItemSchema, onReplace, 'link.not_saved');
  const parse = (item: unknown) => {
    const parsed = linkItemSchema.safeParse(item);
    return parsed.success ? parsed.data : null;
  };

  const onAction = (action: ItemAction) => {
    const envelope = { expectedVersion: link.version, epoch: link.epoch };
    if (action === 'confirm_link' || action === 'reject_link') {
      const { decisionVersionId, threadObservationId, prObservationId } = link.binding;
      if (threadObservationId === null || prObservationId === null) return;
      save.run(
        action,
        () =>
          api.call('reviewLink', {
            params: { id: link.id },
            body: { action: action === 'confirm_link' ? 'confirm' : 'reject', decisionVersionId, threadObservationId, prObservationId, ...envelope },
          }),
        (r) => r,
      );
    } else if (action === 'undo') {
      save.run(action, () => api.call('undo', { params: { type: 'pr_link', id: String(link.id) }, body: envelope }), (r) => parse(r.item));
    } else if (action === 'retry_evidence') {
      save.run(action, () => api.call('retryEvidence', { body: { itemRef: { type: 'link', id: String(link.id) }, epoch: link.epoch } }), (r) => parse(r.item));
    }
  };

  const Tag = as;
  return (
    <Tag className="link-row">
      <div className="link-row__main">
        {/* Until the PR is fetched again after a restart, its title is just "#<number>": don't print it twice. */}
        <h4>{`#${link.pr.number} ${link.pr.title === `#${link.pr.number}` ? t('mywork.evidence_pr') : link.pr.title}`}</h4>
        <span className="chips">
          <StatusChip label={link.pr.stateLabel} />
          {link.classification ? <StatusChip label={link.classification.label} tone={link.classification.tone} /> : null}
        </span>
        <ChipStack chips={link.chips} />
        <Chips labels={link.headline} />
        <span className="chips small">
          {link.confidence ? <StatusChip label={label(`confidence.${link.confidence}`)} /> : null}
          {link.signals.length > 0 ? <span className="muted">{link.signals.map((s) => t(`signal.${s}`)).join(' · ')}</span> : null}
          {link.flags.includes('signals_disagree') ? <StatusChip label={label('link.signals_disagree')} /> : null}
        </span>
        {link.rationale ? <p className="muted small">{link.rationale}</p> : null}
      </div>
      <div className="stack">
        {save.state.notice ? <Notice lines={[save.state.notice]} focus /> : null}
        <SaveError error={save.state.error} onRetry={save.state.retry} />
        <ActionBar actions={actions} evidenceState={link.evidenceState} recheck={recheck} onAction={onAction} busyAction={save.state.busy} labels={labels} />
      </div>
    </Tag>
  );
}
