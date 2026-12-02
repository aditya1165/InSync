// My work's change workspace (InSync dashboard layout): a list of the proposed changes on the left, the
// selected change on the right (summary, why it matters, suggested next steps, the evidence tabs and the
// review actions), and the selected change's Slack discussion below. The data and every review action are
// the impact card's (useImpactActions), so the dashboard behaves exactly like the CAAC change card.
import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Link } from 'react-router';
import type { ImpactCard } from '#shared/dto/cards.ts';
import type { DecisionListItem } from '#shared/dto/decisions.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { label } from '#shared/vocabulary.ts';
import type { LinkItem } from '#shared/dto/links.ts';
import { useApp } from '../app/context.tsx';
import { SaveError } from '../app/save.tsx';
import { useLoad } from '../api/hooks.ts';
import { t, text } from '../lib/text.ts';
import { ActionBar } from './ActionBar.tsx';
import { Button } from './Button.tsx';
import { NextActions, useImpactActions, Why } from './ChangeCard.tsx';
import { ChipStack } from './ChipStack.tsx';
import { EvidenceRow } from './EvidenceRow.tsx';
import { Icon } from './Icon.tsx';
import { LinkRow } from './LinkRow.tsx';
import { Notice } from './Notice.tsx';
import { Chips, StatusChip } from './StatusChip.tsx';

export interface ChangeWorkspaceProps {
  taskTitle: string;
  cards: readonly ImpactCard[];
  selectedId: string | null;
  onSelect: (cardId: string) => void;
  onReplace: (card: ImpactCard) => void;
  runId: string | null;
  decisions: readonly DecisionListItem[];
}

const PR_LINE = { open: 'mywork.pr_open', draft: 'mywork.pr_draft', merged: 'mywork.pr_merged', closed: 'mywork.pr_closed' } as const;

export function ChangeWorkspace({ taskTitle, cards, selectedId, onSelect, onReplace, runId, decisions }: ChangeWorkspaceProps) {
  const selected = cards.find((c) => c.cardId === selectedId) ?? cards[0];
  // The Slack source is open for one change at a time; "Why did this change?" opens it and moves there.
  const [sourceFor, setSourceFor] = useState<string | null>(null);
  const slackHeading = useRef<HTMLHeadingElement>(null);
  if (!selected) return null;
  const showWhy = () => {
    setSourceFor(selected.cardId);
    slackHeading.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    slackHeading.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <section className="dash-section" aria-labelledby="changes-heading">
        <div className="dash-section__head">
          <h2 id="changes-heading">
            <Icon name="git-merge" size={20} />
            {t('mywork.changes_for', { task: taskTitle })}
          </h2>
          <span className="dash-eyebrow">{cards.length === 1 ? t('mywork.changes_one') : t('mywork.changes_many', { count: cards.length })}</span>
        </div>
        <div className="change-workspace">
          <ul className="change-list" aria-label={t('mywork.changes_label')}>
            {cards.map((card) => (
              <li key={card.cardId}>
                <button type="button" className="change-list-item" aria-current={card.cardId === selected.cardId ? 'true' : undefined} onClick={() => onSelect(card.cardId)}>
                  <span className="change-list-item__meta">{t(PR_LINE[card.pr.state], { number: card.pr.number })}</span>
                  <strong className="change-list-item__title">{card.pr.title}</strong>
                  <span className="chips small">
                    <StatusChip label={card.impact.classificationChip.label} tone={card.impact.classificationChip.tone} />
                    {card.review.state === 'resolved' && card.review.outcome === 'confirmed' ? <StatusChip label={label('save.confirmed_by_you')} /> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <ChangeDetail key={selected.cardId} card={selected} onReplace={onReplace} runId={runId} onWhy={showWhy} />
        </div>
      </section>
      <FromSlack
        card={selected}
        decisions={decisions}
        headingRef={slackHeading}
        showSource={sourceFor === selected.cardId}
        onToggleSource={() => setSourceFor((open) => (open === selected.cardId ? null : selected.cardId))}
      />
    </>
  );
}

function evidenceTabs(card: ImpactCard): Array<{ key: string; title: string; ref: EvidenceRef }> {
  return [
    ...card.impact.changedElements.map((c, i) => ({ key: `c${i}`, title: text(c.label), ref: c.ref })),
    ...card.impact.citations.map((c) => ({ key: `${c.path}:${c.startLine}`, title: `${c.path}:${c.startLine}`, ref: c.ref })),
    { key: 'pr', title: t('mywork.evidence_pr'), ref: { kind: 'pr', number: card.pr.number } },
  ];
}

function ChangeDetail({ card, onReplace, runId, onWhy }: { card: ImpactCard; onReplace: (card: ImpactCard) => void; runId: string | null; onWhy: () => void }) {
  const { recheck, save, onAction, checking, recheckFailed } = useImpactActions(card, onReplace, runId);
  const tabs = evidenceTabs(card);
  const [tab, setTab] = useState(tabs[0]?.key ?? 'pr');
  const current = tabs.find((x) => x.key === tab) ?? tabs[0];
  return (
    <article className="change-detail" data-card-id={card.cardId} aria-labelledby={`detail-${card.cardId}`}>
      <div className="change-detail__top">
        <span className="chips">
          <span className="pr-pill">
            <Icon name="git-merge" size={14} />
            {t('mywork.pr_pill', { number: card.pr.number })}
          </span>
          <StatusChip label={card.pr.stateLabel} />
          <StatusChip label={card.relevance.text} />
          {card.flags.map((f) => (
            <StatusChip key={f.flag} label={f.label} />
          ))}
          {checking ? <StatusChip label={label('evidence.checking')} /> : null}
          {recheckFailed ? <StatusChip label={label('uncertainty.evidence_unavailable')} /> : null}
        </span>
        <span className="muted small mono">{`${card.component.name} · ${card.endpoint.method} ${card.endpoint.pathTemplate}`}</span>
      </div>
      <h3 id={`detail-${card.cardId}`} className="change-detail__title">{card.pr.title}</h3>

      <div className="change-detail__why">
        <h4>{t('mywork.why_title')}</h4>
        <Why card={card} />
      </div>

      {card.impact.nextActions.length > 0 ? (
        <div className="next-step-callout">
          <h4>{t('mywork.next_step')}</h4>
          <NextActions card={card} />
        </div>
      ) : null}

      <div className="evidence-panel">
        <div className="evidence-panel__head">
          <h4>{t('mywork.evidence_title')}</h4>
          <span className="muted small">{t('mywork.evidence_hint')}</span>
        </div>
        <div className="evidence-tabs" role="group" aria-label={t('card.section.evidence')}>
          {tabs.map((x) => (
            <button key={x.key} type="button" aria-pressed={x.key === current?.key} onClick={() => setTab(x.key)}>
              <Icon name="evidence" size={14} />
              {x.title}
            </button>
          ))}
        </div>
        {current ? <EvidenceRow key={current.key} evidenceRef={current.ref} /> : null}
      </div>

      <p className="change-detail__links">
        <Button variant="primary" onClick={onWhy}>
          <Icon name="why" size={16} />
          {t('mywork.why_changed')}
        </Button>
        <a href={card.pr.url} target="_blank" rel="noreferrer">{t('mywork.view_pr', { number: card.pr.number })}</a>
      </p>

      <div className="card__actions">
        {save.state.notice ? <Notice lines={[save.state.notice]} focus /> : null}
        <SaveError error={save.state.error} onRetry={save.state.retry} />
        {save.state.saved ? <p role="status">{text(save.state.saved)}</p> : null}
        <ActionBar actions={card.allowedActions} evidenceState={card.evidenceState} recheck={recheck} onAction={onAction} busyAction={save.state.busy} />
        <p className="card__foot">{t('card.no_code_modified')}</p>
      </div>
    </article>
  );
}

interface FromSlackProps {
  card: ImpactCard;
  decisions: readonly DecisionListItem[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  showSource: boolean;
  onToggleSource: () => void;
}

function FromSlack({ card, decisions, headingRef, showSource, onToggleSource }: FromSlackProps) {
  const { api, bump } = useApp();
  const d = card.discussion;
  const decision = d.kind === 'linked' ? decisions.find((x) => x.id === d.decision.id) : undefined;
  // The full link (binding, versions, allowed actions) so the person can confirm or reject it here (F5).
  const linkId = d.kind === 'linked' ? d.link.id : null;
  const links = useLoad(linkId !== null ? () => api.call('links') : null, [api, linkId]);
  const link = links.data?.links.find((l) => l.id === linkId);
  const threadRef: EvidenceRef | undefined = decision ? { kind: 'slack_thread', channel: decision.channel.id, rootTs: decision.rootTs } : undefined;
  const replaceLink = (next: LinkItem) => {
    if (links.data) links.setData({ ...links.data, links: links.data.links.map((l) => (l.id === next.id ? next : l)) });
    bump(); // the review queue badge and Team activity's pending reviews
  };
  return (
    <section className="dash-section" aria-labelledby="slack-heading">
      <div className="dash-section__head">
        <h2 id="slack-heading" ref={headingRef} tabIndex={-1}>
          <Icon name="discussion" size={20} />
          {t('mywork.from_slack')}
        </h2>
        <span className="dash-eyebrow">{t('mywork.for_pr', { number: card.pr.number })}</span>
      </div>
      {d.kind === 'none_found' ? <p className="muted">{t('link.none_found')}</p> : null}
      {d.kind === 'unavailable' ? <StatusChip label={d.label} /> : null}
      {d.kind === 'linked' ? (
        <article className={`slack-card ${d.decision.status.sm === 'confirmed' ? 'slack-card--agreed' : 'slack-card--open'}`}>
          <div className="slack-card__top">
            {decision ? (
              <span className="channel-badge">
                <Icon name="discussion" size={14} />
                {`#${decision.channel.name}`}
              </span>
            ) : null}
            <ChipStack chips={d.decision.status.chips} />
          </div>
          <h3>{`${d.decision.id} · ${d.decision.title}`}</h3>
          {link ? (
            <LinkRow as="div" link={link} onReplace={replaceLink} threadRef={threadRef} />
          ) : (
            <>
              <Chips labels={d.link.headline} />
              <ChipStack chips={d.link.chips} />
              {d.link.confidence ? (
                <span className="chips small">
                  <StatusChip label={label(`confidence.${d.link.confidence}`)} />
                  <span className="muted">{d.link.signals.map((s) => t(`signal.${s}`)).join(' · ')}</span>
                </span>
              ) : null}
            </>
          )}
          {d.moreLinksNotChecked > 0 ? <p className="muted small">{t('link.more_not_checked', { count: d.moreLinksNotChecked })}</p> : null}
          <div className="slack-card__actions">
            {decision ? (
              <Button aria-expanded={showSource} onClick={onToggleSource}>
                <Icon name="discussion" size={14} />
                {showSource ? t('mywork.hide_slack') : t('mywork.view_slack')}
              </Button>
            ) : null}
            <Link className="btn btn--secondary" to={`/decisions?d=${encodeURIComponent(d.decision.id)}`}>
              <Icon name="link" size={14} />
              {t('mywork.view_decision')}
            </Link>
          </div>
          {showSource && threadRef ? <EvidenceRow evidenceRef={threadRef} /> : null}
        </article>
      ) : null}
    </section>
  );
}
