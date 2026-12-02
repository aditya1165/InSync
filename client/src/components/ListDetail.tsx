// ListDetail (§13.2): a list and a detail panel at 60/40 (the review queue mockup is about 45/55; the
// text wins). The detail is the `complementary` landmark (D9 item 3), named by its heading. Esc closes
// it and returns focus to the list (D9 item 1).
import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

/** `stacked` puts the detail below the list at full width (Decisions & links), instead of beside it. */
export function ListDetail({ list, detail, detailLabelId, onClose, variant = 'side' }: { list: ReactNode; detail: ReactNode | null; detailLabelId?: string; onClose: () => void; variant?: 'side' | 'stacked' }) {
  const root = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !detail || event.defaultPrevented) return;
    event.preventDefault();
    const selected = root.current?.querySelector<HTMLElement>('[data-list-item][aria-current="true"]') ?? root.current?.querySelector<HTMLElement>('[data-list-item][tabindex="0"]');
    onClose();
    requestAnimationFrame(() => selected?.focus());
  };
  return (
    <div ref={root} className={`list-detail${detail ? '' : ' list-detail--closed'}${variant === 'stacked' ? ' list-detail--stacked' : ''}`} onKeyDown={onKeyDown}>
      <section className="list-detail__list">{list}</section>
      {detail ? (
        <aside className="list-detail__detail" aria-labelledby={detailLabelId}>
          {detail}
        </aside>
      ) : null}
    </div>
  );
}

/** Arrow keys move through a list of buttons (D9 item 1); selection follows focus. */
export function listKeys(event: KeyboardEvent<HTMLElement>, container: HTMLElement | null, select: (index: number) => void): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const items = [...(container?.querySelectorAll<HTMLElement>('[data-list-item]') ?? [])];
  const index = items.indexOf(event.currentTarget);
  const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
  select(items.indexOf(next));
}
