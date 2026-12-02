// Notice: the amber tinted box (DR3-5, DR4-4, DR3-3 banner), an info box, or a plain line. A notice that
// takes focus (DR3-5, DR4-4) is focusable with tabIndex -1 and is focused when it appears.
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { LabelRef } from '#shared/vocabulary.ts';
import { VOCABULARY, formatLabel } from '#shared/vocabulary.ts';
import { Icon } from './Icon.tsx';

export interface NoticeProps {
  lines: readonly LabelRef[];
  tone?: 'notice' | 'info' | 'plain';
  focus?: boolean;
  kind?: string;
  children?: ReactNode;
}

export function Notice({ lines, tone = 'notice', focus = false, kind, children }: NoticeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const first = lines.map((l) => l.key).join('|');
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus, first]);
  return (
    <div ref={ref} className={`notice notice--${tone}`} data-notice={kind} tabIndex={focus ? -1 : undefined}>
      {lines.map((line, i) => {
        const icon = VOCABULARY[line.key].icon;
        return (
          <p key={`${line.key}-${i}`} className="notice__line">
            {icon ? <Icon name={icon} /> : null}
            {formatLabel(line)}
          </p>
        );
      })}
      {children ? <div className="notice__actions">{children}</div> : null}
    </div>
  );
}
