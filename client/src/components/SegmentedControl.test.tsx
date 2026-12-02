// DR3-7, NFR-TR-05: SegmentedControl is for review choices only, with nothing selected by default.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { HumanStatus } from '#shared/enums.ts';
import { label } from '#shared/vocabulary.ts';
import '../test/render.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';

const options = (['confirmed', 'unresolved', 'not_a_decision'] as const).map((value) => ({ value, label: label(`set_status.${value}`) }));

function Harness({ onChange, reasonId }: { onChange?: (v: HumanStatus) => void; reasonId?: string }) {
  const [value, setValue] = useState<HumanStatus | null>(null);
  return (
    <>
      <h3 id="h">Heading</h3>
      {reasonId ? <p id={reasonId}>reason</p> : null}
      <SegmentedControl
        options={options}
        value={value}
        labelledBy="h"
        disabledReasonId={reasonId ?? null}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
    </>
  );
}

describe('SegmentedControl', () => {
  it('is a labelled radio group with nothing selected by default (NFR-TR-05)', () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup');
    expect(group.getAttribute('aria-labelledby')).toBe('h');
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Confirmed', 'Unresolved', 'Not a decision']);
    expect(radios.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  it('the first segment is the Tab stop while nothing is selected', () => {
    render(<Harness />);
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('clicking selects one segment', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Unresolved' }));
    expect(onChange).toHaveBeenCalledWith('unresolved');
    expect(screen.getByRole('radio', { name: 'Unresolved' }).getAttribute('aria-checked')).toBe('true');
  });

  it('arrow keys move and select', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('radio', { name: 'Confirmed' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.textContent).toBe('Unresolved');
    expect(screen.getByRole('radio', { name: 'Unresolved' }).getAttribute('aria-checked')).toBe('true');
  });

  it('a disabled control stays focusable with its reason and ignores activation (DR3-8)', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} reasonId="why" />);
    const radio = screen.getByRole('radio', { name: 'Confirmed' });
    expect(radio.getAttribute('aria-disabled')).toBe('true');
    expect(radio.getAttribute('aria-describedby')).toBe('why');
    await userEvent.click(radio);
    expect(onChange).not.toHaveBeenCalled();
  });
});
