// Stacked chips (DR3-1, DR4-1; T1, T4): one chip per line, in the server's order. The list's DOM order is
// its visual order, so assistive technology reads the chips in the order they are shown (D9 item 5).
import type { LabelRef } from '#shared/vocabulary.ts';
import { StatusChip } from './StatusChip.tsx';

export function ChipStack({ chips }: { chips: readonly LabelRef[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="chip-stack">
      {chips.map((chip, i) => (
        <li key={`${chip.key}-${i}`}>
          <StatusChip label={chip} />
        </li>
      ))}
    </ul>
  );
}
