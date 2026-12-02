// Saving an item (design §13.3 "Any save"): a button spinner while saving; on success the new item and
// an inline confirmation; 409 CHANGED reloads the item in place with its cause-specific notice, which
// takes focus (DR3-5, DR4-4); 409 CONFLICT reloads with "<name> changed this at <time>. Reloaded.";
// RESET goes to the full-screen reset; anything else shows "Couldn't save." with Retry.
import { useCallback, useState } from 'react';
import type { z } from 'zod';
import type { ItemAction } from '#shared/enums.ts';
import type { LabelRef, VocabularyKey } from '#shared/vocabulary.ts';
import { label } from '#shared/vocabulary.ts';
import type { ApiError } from '../api/types.ts';
import { isApiError } from '../api/types.ts';
import { Button } from '../components/Button.tsx';
import { useAnnounce } from '../components/LiveRegion.tsx';
import { fmtTime } from '../lib/format.ts';
import { t, text } from '../lib/text.ts';
import { useApp, useErrorRouter } from './context.tsx';

export interface SaveState {
  busy: ItemAction | null;
  error: ApiError | null;
  notice: LabelRef | null;
  saved: LabelRef | null;
  retry: (() => void) | null;
}

const IDLE: SaveState = { busy: null, error: null, notice: null, saved: null, retry: null };

export function useItemSave<T>(schema: z.ZodType<T>, onItem: (item: T) => void, changedNotice: VocabularyKey) {
  const { bump } = useApp();
  const route = useErrorRouter();
  const announce = useAnnounce();
  const [state, setState] = useState<SaveState>(IDLE);

  const run = useCallback(
    function perform<R>(action: ItemAction, call: () => Promise<R>, toItem: (result: R) => T | null, saved?: (item: T) => LabelRef | null): void {
      setState((s) => ({ ...s, busy: action, error: null, retry: null }));
      call().then(
        (result) => {
          const item = toItem(result);
          if (item) onItem(item);
          const savedLabel = item && saved ? saved(item) : null;
          if (savedLabel) announce(text(savedLabel));
          setState({ ...IDLE, saved: savedLabel });
          bump();
        },
        (error: unknown) => {
          if (route(error)) {
            setState(IDLE);
            return;
          }
          const current = isApiError(error) ? schema.safeParse(error.current?.item) : null;
          if (isApiError(error, 'CHANGED')) {
            if (current?.success) onItem(current.data);
            setState({ ...IDLE, notice: label(changedNotice as 'save.card_not_saved') });
            bump();
            return;
          }
          if (isApiError(error, 'CONFLICT') && current?.success) onItem(current.data);
          setState({
            ...IDLE,
            error: isApiError(error) ? error : null,
            retry: isApiError(error, 'CONFLICT') ? null : () => perform(action, call, toItem, saved),
          });
        },
      );
    },
    [announce, bump, changedNotice, onItem, route, schema],
  );

  const clear = useCallback(() => setState(IDLE), []);
  return { state, run, clear };
}

/** The error line of a failed save. */
export function SaveError({ error, onRetry }: { error: ApiError | null; onRetry: (() => void) | null }) {
  if (!error) return null;
  if (error.code === 'CONFLICT') {
    const by = error.current?.changedBy;
    const at = error.current?.changedAt;
    if (by && at) return <p role="alert">{t('save.conflict', { name: by.displayName, time: fmtTime(at) })}</p>;
  }
  const line =
    error.code === 'EVIDENCE_UNAVAILABLE' ? t('evidence.unavailable_retry_first') : error.code === 'BUDGET_EXHAUSTED' ? t('budget.paused') : t('save.network');
  return (
    <div role="alert" className="chips">
      <span>{line}</span>
      {onRetry ? (
        <Button variant="quiet" onClick={onRetry}>
          {t('action.retry')}
        </Button>
      ) : null}
    </div>
  );
}
