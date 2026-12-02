// Evidence in the app (C7, D5): excerpts come from GET /api/evidence/:ref; and the DR4-3 re-check of an
// expired item, which runs as soon as the item renders.
import { useEffect, useRef, useState } from 'react';
import type { EvidenceResponse } from '#shared/dto/evidence.ts';
import type { ItemRef } from '#shared/dto/evidence.ts';
import type { z } from 'zod';
import type { EvidenceState } from '#shared/enums.ts';
import type { EvidenceRef } from '#shared/evidence.ts';
import { encodeEvidenceRef } from '#shared/evidence.ts';
import { useLoad } from '../api/hooks.ts';
import type { Recheck } from '../components/ActionBar.tsx';
import { useAnnounce } from '../components/LiveRegion.tsx';
import { t } from '../lib/text.ts';
import { useApi, useErrorRouter } from './context.tsx';

export function useEvidence(ref: EvidenceRef | null, observation?: number | null) {
  const api = useApi();
  const key = ref ? encodeEvidenceRef(ref) : null;
  const identity = `${key ?? ''}:${observation ?? ''}`;
  const loaded = useLoad<{ identity: string; result: EvidenceResponse }>(key ? async () => ({ identity, result: await api.call('evidence', { params: { ref: key } }) }) : null, [api, identity]);
  const data = loaded.data?.identity === identity ? loaded.data.result : null;
  return { data, error: loaded.error, loading: key !== null && (loaded.loading || (!data && !loaded.error)) };
}

/**
 * DR4-3: an expired item re-fetches its evidence at once. `checking` while the fetches run; `ok` when
 * every subject is available (a deleted source doesn't block, X9); `failed` otherwise, announced in the
 * live region ("Couldn't check the evidence. Retry evidence is available."). Success is silent.
 */
export function useRecheck<T extends { evidenceState: EvidenceState }>(evidenceState: EvidenceState, refs: readonly EvidenceRef[], itemRef: ItemRef, epoch: number, schema: z.ZodType<T>, onReplace: (item: T) => void): Recheck {
  const api = useApi();
  const route = useErrorRouter();
  const announce = useAnnounce();
  const [state, setState] = useState<Recheck>('idle');
  const keys = refs.map((r) => encodeEvidenceRef(r)).join(',');
  const replace = useRef(onReplace);
  replace.current = onReplace;
  const { type, id } = itemRef;

  useEffect(() => {
    if (evidenceState !== 'expired') {
      setState('idle');
      return;
    }
    let live = true;
    setState('checking');
    void (async () => {
      try {
        const results = await Promise.all(keys ? keys.split(',').map((ref) => api.call('evidence', { params: { ref } })) : []);
        if (!live) return;
        if (results.some((r) => r.availability !== 'available' && !r.deleted)) throw new Error('Evidence unavailable');
        const response = await api.call('retryEvidence', { body: { itemRef: { type, id }, epoch } });
        if (!live) return;
        const refreshed = schema.parse(response.item);
        replace.current(refreshed);
        if (refreshed.evidenceState === 'available' || refreshed.evidenceState === 'changed') return;
        throw new Error('Evidence unavailable');
      } catch (error) {
        if (!live || route(error)) return;
        setState('failed');
        announce(t('evidence.recheck_failed'));
      }
    })();
    return () => {
      live = false;
    };
  }, [api, announce, evidenceState, keys, type, id, epoch, route, schema]);

  return state;
}
