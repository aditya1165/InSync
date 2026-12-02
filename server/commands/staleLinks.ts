// SM-2's system transition Confirmed → Stale ("PR closed or decision superseded"), recomputed in the same
// transaction as the change that causes it, and back when the cause goes away (an undone Superseded, a
// reopened PR): derived state is recomputed, never undone (PC §4.10 item 8).
import { linkSnapshot } from './entities.ts';
import { subjectIds } from '../store/repos/read.ts';
import type { Tx } from './core.ts';

export function recomputeStaleLinks(tx: Tx, scope: { decisionId?: string; prNumber?: number }): void {
  const links = scope.decisionId !== undefined ? tx.read.listLinksForDecision(scope.decisionId) : tx.read.listLinksForPr(scope.prNumber!);
  for (const link of links) {
    if (link.state !== 'confirmed' && link.state !== 'stale') continue;
    const decision = tx.read.getDecision(link.decisionId);
    const pr = tx.read.getCurrentObservation('pr', subjectIds.pr(link.prNumber));
    const shouldBeStale = decision?.humanStatus === 'superseded' || pr?.prState === 'closed';
    const next = shouldBeStale ? 'stale' : 'confirmed';
    if (next === link.state) continue;
    tx.write.updateLink(link.id, { state: next });
    tx.systemAudit('pr_link', String(link.id), next === 'stale' ? 'stale' : 'unstale', linkSnapshot(link), { ...linkSnapshot(link), state: next });
  }
}
