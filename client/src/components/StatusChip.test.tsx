// T3 (DR4-5, DR4-6): StatusChip renders icon + text from shared/vocabulary in the entry's variant;
// neutral, warning and tag variants; --danger never on a person's decision; a classification chip
// beside a closed or non-main PR renders neutral and keeps its text.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { VocabularyKey } from '#shared/vocabulary.ts';
import { VOCABULARY, VOCABULARY_KEYS, formatLabel, label } from '#shared/vocabulary.ts';
import '../test/render.tsx';
import { StatusChip } from './StatusChip.tsx';

const CHIP_KEYS = VOCABULARY_KEYS.filter((k) => !/\{/.test(VOCABULARY[k].text) && VOCABULARY[k].variant !== 'plain' && VOCABULARY[k].variant !== 'notice');

function chip(key: VocabularyKey, tone?: 'normal' | 'neutral'): HTMLElement {
  const { container } = render(<StatusChip label={{ key, params: {} }} tone={tone} />);
  const el = container.querySelector('[data-variant]');
  if (!(el instanceof HTMLElement)) throw new Error(`no chip for ${key}`);
  return el;
}

describe('StatusChip', () => {
  it.each(CHIP_KEYS)('%s renders its vocabulary text, variant and icon', (key) => {
    const entry = VOCABULARY[key];
    const el = chip(key);
    expect(el.textContent).toBe(entry.text);
    expect(el.dataset.variant).toBe(entry.variant);
    expect(el.querySelector('[data-icon]')?.getAttribute('data-icon') ?? null).toBe(entry.icon);
    expect(el.className).toContain(`chip--${entry.variant}`);
  });

  it('fills placeholders from the LabelRef', () => {
    render(<StatusChip label={label('status.confirmed_by', { name: 'Pat', date: 'Nov 26' })} />);
    expect(screen.getByText('Confirmed · Pat, Nov 26')).toBeTruthy();
  });

  it('DR4-5: the warning variant is exactly the five "act now" chips, each with alert-triangle', () => {
    const warning = VOCABULARY_KEYS.filter((k) => VOCABULARY[k].variant === 'warning').filter((k) => !k.endsWith('_needs_review'));
    expect(warning.sort()).toEqual(
      ['link.decision_changed', 'link.pr_changed_since_rejected', 'status.changed_since_analysis', 'status.changed_since_confirmed', 'status.changed_since_reviewed'].sort(),
    );
    for (const key of warning) {
      const el = chip(key);
      expect(el.dataset.variant).toBe('warning');
      expect(el.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('alert-triangle');
    }
  });

  it('DR4-5: history and facts are neutral chips with their §13.2 icons', () => {
    const expected: Array<[VocabularyKey, string]> = [
      ['link.confirmed_earlier', 'check'],
      ['link.rejected_earlier', 'x'],
      ['status.marked_unresolved', 'help-circle'],
      ['status.marked_not_a_decision', 'circle-slash'],
      ['pr_state.closed_not_merged', 'circle'],
      ['thread.deleted_in_slack', 'trash-2'],
    ];
    for (const [key, icon] of expected) {
      const el = chip(key);
      expect(el.dataset.variant, key).toBe('neutral');
      expect(el.querySelector('[data-icon]')?.getAttribute('data-icon'), key).toBe(icon);
    }
  });

  it('DR4-5: "New since …" tags are accent outlines with no icon', () => {
    for (const key of ['thread.new_since_confirmed', 'thread.new_since_reviewed'] as const) {
      const el = chip(key);
      expect(el.dataset.variant).toBe('tag');
      expect(el.querySelector('[data-icon]')).toBeNull();
    }
  });

  it("DR4-5: --danger is never used for a person's decision", () => {
    const personal = VOCABULARY_KEYS.filter((k) => /^(status|reading|set_status|save)\./.test(k) || ['link.confirmed_earlier', 'link.rejected_earlier', 'link.rejected_by'].includes(k));
    expect(personal.length).toBeGreaterThan(20);
    for (const key of personal) expect(VOCABULARY[key].variant, key).not.toBe('danger');
  });

  it('DR4-6: a classification chip beside a closed or non-main PR is neutral and keeps its text', () => {
    const normal = chip('classification.potentially_breaking', 'normal');
    expect(normal.dataset.variant).toBe('caution');
    const neutral = chip('classification.potentially_breaking', 'neutral');
    expect(neutral.dataset.variant).toBe('neutral');
    expect(neutral.textContent).toBe(formatLabel(label('classification.potentially_breaking')));
    const breaking = chip('classification.breaking', 'neutral');
    expect(breaking.dataset.variant).toBe('neutral');
  });
});
