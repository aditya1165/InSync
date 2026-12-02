// DR3-2, DR3-7: FilterChips is single-select with exactly one selected, default All, "Label N" counts,
// zero-count chips visible and disabled, arrow keys move and Enter/Space select.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { label } from '#shared/vocabulary.ts';
import '../test/render.tsx';
import type { FilterChipOption } from './FilterChips.tsx';
import { FilterChips } from './FilterChips.tsx';

type F = 'all' | 'impact' | 'link' | 'decision';
const options: FilterChipOption<F>[] = [
  { value: 'all', label: label('queue.filter.all', { count: 3 }), count: 3 },
  { value: 'impact', label: label('queue.filter.impacts', { count: 1 }), count: 1 },
  { value: 'link', label: label('queue.filter.links', { count: 2 }), count: 2 },
  { value: 'decision', label: label('queue.filter.decisions', { count: 0 }), count: 0 },
];

function Harness({ onChange }: { onChange?: (v: F) => void }) {
  const [value, setValue] = useState<F>('all');
  return (
    <FilterChips
      options={options}
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}

describe('FilterChips', () => {
  it('shows "Label N" for each type and selects All by default, exactly one selected', () => {
    render(<Harness />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['All 3', 'Impacts 1', 'Links 2', 'Decisions 0']);
    const pressed = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.textContent)).toEqual(['All 3']);
  });

  it('keeps zero-count chips visible and disabled', () => {
    render(<Harness />);
    const zero = screen.getByRole('button', { name: 'Decisions 0' });
    expect((zero as HTMLButtonElement).disabled).toBe(true);
  });

  it('selecting a chip makes it the only selected one', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Links 2' }));
    expect(onChange).toHaveBeenCalledWith('link');
    const pressed = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.textContent)).toEqual(['Links 2']);
  });

  it('arrow keys move focus (skipping disabled chips) and Enter selects', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    screen.getByRole('button', { name: 'All 3' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.textContent).toBe('Impacts 1');
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement?.textContent).toBe('All 3');
    await userEvent.keyboard('{ArrowLeft}');
    expect(document.activeElement?.textContent).toBe('Links 2');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('link');
  });

  it('uses a roving tab stop: only the selected chip is in the Tab order', () => {
    render(<Harness />);
    const tabbable = screen.getAllByRole('button').filter((b) => b.tabIndex === 0);
    expect(tabbable.map((b) => b.textContent)).toEqual(['All 3']);
  });
});
