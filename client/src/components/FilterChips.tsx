// FilterChips (§13.2, DR3-2, DR3-7): single-select, exactly one selected, default All, "Label N" with
// tabular numerals, zero-count chips visible and disabled; arrow keys move focus, Enter/Space select.
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { LabelRef } from '#shared/vocabulary.ts';
import { formatLabel } from '#shared/vocabulary.ts';

export interface FilterChipOption<T extends string> {
  value: T;
  label: LabelRef;
  count: number;
}

export function FilterChips<T extends string>({ options, value, onChange }: { options: readonly FilterChipOption<T>[]; value: T; onChange: (value: T) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = (i: number) => options[i]?.count !== 0 || options[i]?.value === value;

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    for (let n = 1; n <= options.length; n++) {
      const next = (index + step * n + options.length * n) % options.length;
      if (enabled(next)) {
        refs.current[next]?.focus();
        return;
      }
    }
  };

  return (
    <div className="filter-chips" role="toolbar">
      {options.map((option, i) => (
        <button
          key={option.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          className="filter-chip"
          aria-pressed={option.value === value}
          disabled={!enabled(i)}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => onKeyDown(event, i)}
        >
          {formatLabel(option.label)}
        </button>
      ))}
    </div>
  );
}
