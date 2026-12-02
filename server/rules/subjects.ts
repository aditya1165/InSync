// The subjects each item type cites, for availability (design §9 item 9, X-5, W2). Pure.
import type { SubjectKind } from '#shared/enums.ts';

/** slack_thread: `<channelId>:<rootTs>`; pr: the PR number; component: the component ID. */
export interface SubjectKey {
  readonly kind: SubjectKind;
  readonly id: string;
}

export type CitingItem =
  | { readonly type: 'decision'; readonly channelId: string; readonly rootTs: string }
  | { readonly type: 'link'; readonly channelId: string; readonly rootTs: string; readonly prNumber: number }
  | {
      readonly type: 'impact';
      readonly prNumber: number;
      readonly componentId: string;
      /** Every thread the PR's title and body reference, allowlisted or not (X-5). */
      readonly referencedThreads: ReadonlyArray<{ readonly channelId: string; readonly rootTs: string }>;
    };

export function threadSubject(channelId: string, rootTs: string): SubjectKey {
  return { kind: 'slack_thread', id: `${channelId}:${rootTs}` };
}

export function prSubject(prNumber: number): SubjectKey {
  return { kind: 'pr', id: String(prNumber) };
}

export function componentSubject(componentId: string): SubjectKey {
  return { kind: 'component', id: componentId };
}

/** A decision: its thread. A link: the decision's thread and the PR. An impact: the PR, the component files and every thread the PR references. */
export function citedSubjects(item: CitingItem): SubjectKey[] {
  switch (item.type) {
    case 'decision':
      return [threadSubject(item.channelId, item.rootTs)];
    case 'link':
      return [threadSubject(item.channelId, item.rootTs), prSubject(item.prNumber)];
    case 'impact': {
      const threads = [...new Set(item.referencedThreads.map((t) => `${t.channelId}:${t.rootTs}`))].map((id) => ({ kind: 'slack_thread' as const, id }));
      return [prSubject(item.prNumber), componentSubject(item.componentId), ...threads];
    }
  }
}
