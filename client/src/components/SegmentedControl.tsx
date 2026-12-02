// SegmentedControl (§13.2, DR3-7): review choices only, nothing selected by default (NFR-TR-05). A radio
// group with a roving Tab stop; arrow keys move and select. When the choice is disabled (DR3-8), every
// segment stays focusable with `aria-disabled` and the reason linked, and activation is ignored.
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { LabelRef } from '#shared/vocabulary.ts';
import { formatLabel } from '#shared/vocabulary.ts';

export interface SegmentedControlProps<T extends string> {
  options: readonly { value: T; label: LabelRef }[];
  value: T | null;
  onChange: (value: T) => void;
  labelledBy: string;
  /** Set when the control is disabled: the id of the visible reason. */
  disabledReasonId?: string | null;
}

export function SegmentedControl<T extends string>({ options, value, onChange, labelledBy, disabledReasonId = null }: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const disabled = disabledReasonId !== null;
  const selectedIndex = options.findIndex((o) => o.value === value);
  const tabStop = selectedIndex >= 0 ? selectedIndex : 0;

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    refs.current[next]?.focus();
    const option = options[next];
    if (!disabled && option) onChange(option.value);
  };

  return (
    <div className="segmented" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option, i) => (
        <button
          key={option.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          className="segmented__option"
          aria-checked={option.value === value}
          aria-disabled={disabled ? 'true' : undefined}
          aria-describedby={disabledReasonId ?? undefined}
          tabIndex={i === tabStop ? 0 : -1}
          onClick={() => {
            if (!disabled) onChange(option.value);
          }}
          onKeyDown={(event) => onKeyDown(event, i)}
        >
          {formatLabel(option.label)}
        </button>
      ))}
    </div>
  );
}
