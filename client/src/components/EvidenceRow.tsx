// EvidenceRow (§13.2; §13.3 "Evidence panel"): one piece of evidence shown in the app (C7) — its title,
// its availability chip, the excerpt, and "Open original (needs access)" as a secondary link. Loading is an
// inline skeleton; a source Slack reports deleted shows "Deleted in Slack" instead of an excerpt (X9).
import type { ReactNode } from 'react';
import type { Excerpt as ExcerptDto } from '#shared/evidence.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { label } from '#shared/vocabulary.ts';
import { useEvidence } from '../app/evidence.ts';
import { fmtTime } from '../lib/format.ts';
import { t } from '../lib/text.ts';
import { StatusChip } from './StatusChip.tsx';

export function EvidenceRow({ evidenceRef, title }: { evidenceRef: EvidenceRef; title?: ReactNode }) {
  return <EvidenceContent result={useEvidence(evidenceRef)} title={title} />;
}

export function EvidenceContent({ result: { data, loading, error }, title }: { result: ReturnType<typeof useEvidence>; title?: ReactNode }) {
  return (
    <div className="evidence-row" aria-busy={loading ? 'true' : undefined}>
      {title ? <div className="evidence-row__head">{title}</div> : null}
      {loading ? <div className="skeleton-line" /> : null}
      {error || (data?.availability === 'unavailable' && !data.deleted) ? <StatusChip label={label('uncertainty.evidence_unavailable')} /> : null}
      {data?.deleted ? <StatusChip label={label('thread.deleted_in_slack')} /> : null}
      {data?.digestStatus === 'changed' ? <StatusChip label={label('status.changed_since_analysis')} /> : null}
      {data?.excerpt ? <Excerpt excerpt={data.excerpt} /> : null}
      {data?.openOriginal ? (
        <a className="small" href={data.openOriginal.url} target="_blank" rel="noreferrer">
          {t('evidence.open_original')}
        </a>
      ) : null}
    </div>
  );
}

export function Excerpt({ excerpt }: { excerpt: ExcerptDto }) {
  switch (excerpt.kind) {
    case 'code':
      return (
        <div className="excerpt">
          <div className="excerpt__header">{excerpt.path}</div>
          {excerpt.lines.map((line) => (
            <div key={line.no} className={`excerpt__line${line.highlight ? ' excerpt__line--highlight' : ''}`}>
              <span className="excerpt__no">{line.no}</span>
              <span />
              <span>{line.text}</span>
            </div>
          ))}
        </div>
      );
    case 'diff':
      return (
        <div className="excerpt">
          <div className="excerpt__header">{excerpt.path}</div>
          <div className="excerpt__header">{excerpt.header}</div>
          {excerpt.lines.map((line, i) => (
            <DiffLine key={i} type={line.type} no={line.newNo ?? line.oldNo} text={line.text} />
          ))}
        </div>
      );
    case 'contract':
      return (
        <div className="excerpt">
          <div className="excerpt__header">
            {excerpt.method} {excerpt.path}
          </div>
          {excerpt.lines.map((line, i) => (
            <DiffLine key={i} type={line.type} no={null} text={line.text} />
          ))}
        </div>
      );
    case 'pr':
      return (
        <p className="mono">
          #{excerpt.number} {excerpt.title}
        </p>
      );
    case 'slack':
      return (
        <ul className="stack">
          {excerpt.messages.map((m) => (
            <li key={m.ts} className="message">
              <span className="message__head">
                <strong>{m.author.displayName}</strong>
                <span className="muted small">{fmtTime(new Date(Number(m.ts.split('.')[0]) * 1000).toISOString())}</span>
              </span>
              {m.deleted ? <StatusChip label={label('thread.deleted_in_slack')} /> : <span>{m.text}</span>}
            </li>
          ))}
        </ul>
      );
  }
}

function DiffLine({ type, no, text }: { type: 'add' | 'remove' | 'context'; no: number | null; text: string }) {
  const marker = type === 'add' ? '+' : type === 'remove' ? '−' : '';
  return (
    <div className={`excerpt__line excerpt__line--${type === 'context' ? 'context' : type}`}>
      <span className="excerpt__no">{no ?? ''}</span>
      <span aria-hidden="true">{marker}</span>
      <span>{text}</span>
    </div>
  );
}
