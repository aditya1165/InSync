// T1 / T4 (DR3-1, DR4-1, D9 item 5): stacked chips each take their own line, in the server's order,
// and are read in the order they are shown.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatLabel, label } from '#shared/vocabulary.ts';
import '../test/render.tsx';
import { ChipStack } from './ChipStack.tsx';

describe('ChipStack', () => {
  const chips = [label('link.rejected_earlier'), label('link.decision_changed'), label('link.pr_changed_since_rejected')];

  it('renders one list item per chip, in the given order', () => {
    const { container } = render(<ChipStack chips={chips} />);
    const items = [...container.querySelectorAll('li')];
    expect(items.map((li) => li.textContent)).toEqual(chips.map(formatLabel));
    expect(container.querySelector('ul')?.className).toContain('chip-stack');
  });

  it('keeps the DOM (reading) order equal to the visual order', () => {
    const { container } = render(<ChipStack chips={[label('status.confirmed_by', { name: 'Pat', date: 'Nov 26' }), label('status.changed_since_confirmed')]} />);
    expect(container.textContent).toBe('Confirmed · Pat, Nov 26Changed since confirmed');
  });

  it('renders nothing for no chips', () => {
    const { container } = render(<ChipStack chips={[]} />);
    expect(container.querySelector('li')).toBeNull();
  });
});
