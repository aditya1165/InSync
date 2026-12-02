// StatusChip (§13.2, DR4-5, DR4-6; T3): icon + text from shared/vocabulary in the entry's variant, so
// status is never colour alone. A classification chip with tone `neutral` (beside a closed or non-main
// PR) renders neutral and keeps its text.
import type { LabelRef } from '#shared/vocabulary.ts';
import { VOCABULARY, formatLabel } from '#shared/vocabulary.ts';
import { Icon } from './Icon.tsx';

export function StatusChip({ label, tone = 'normal' }: { label: LabelRef; tone?: 'normal' | 'neutral' }) {
  const entry = VOCABULARY[label.key];
  const variant = tone === 'neutral' ? 'neutral' : entry.variant;
  const loading = entry.icon === 'loader';
  return (
    <span className={`chip chip--${variant}`} data-variant={variant} data-key={label.key}>
      {entry.icon ? <Icon name={entry.icon} size={14} spin={loading} /> : null}
      <span>{formatLabel(label)}</span>
    </span>
  );
}

/** Several chips on one line. */
export function Chips({ labels }: { labels: readonly LabelRef[] }) {
  if (labels.length === 0) return null;
  return (
    <span className="chips">
      {labels.map((l, i) => (
        <StatusChip key={`${l.key}-${i}`} label={l} />
      ))}
    </span>
  );
}
