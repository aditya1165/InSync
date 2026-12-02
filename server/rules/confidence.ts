// Pair-wide link signals and the shared confidence (design §6 R2-15, V12, UD-18; PC §4.5; NFR-TR-04,
// FR-DL-06, HA-18, UD-29). Pure. The model's self-reported confidence is never an input.
//
// High = E, always (with "signals disagree" when S = unrelated), or O + S + T. Medium = O + S, or S + T.
// Low = O or S without the other. No suggestion = T alone, nothing, or S = unrelated without E. Signal C
// (cited field use) is task-specific: shown on the card, never in the shared score.
import type { CardLinkSignal, JudgeAgreement, LinkConfidence, PairLinkSignal } from '#shared/enums.ts';
import type { OperationRef } from './contractDiff.ts';
import { containsDecisionId, containsIdentifier, normalizePathTemplate, pathMentions } from './text.ts';

export interface PairSignals {
  readonly explicitReference: boolean;
  readonly endpointOverlap: boolean;
  readonly timing: boolean;
  /** judge_link's agreement; null when not judged (S counts only for `implements`). */
  readonly agreement: JudgeAgreement | null;
}

export interface LinkScore {
  /** null: no suggestion. */
  readonly confidence: LinkConfidence | null;
  readonly signals: PairLinkSignal[];
  /** E with S = unrelated: High with the "signals disagree" flag (V12). */
  readonly signalsDisagree: boolean;
  /** SM-2 event for a pair that isn't decided: scored, judged_unrelated (UD-29) or judged_no_suggestion. */
  readonly outcome: 'scored' | 'judged_unrelated' | 'judged_no_suggestion';
}

export function linkConfidence(input: PairSignals): LinkScore {
  const E = input.explicitReference;
  const O = input.endpointOverlap;
  const T = input.timing;
  const S = input.agreement === 'implements';
  const unrelated = input.agreement === 'unrelated';
  const signals: PairLinkSignal[] = [];
  if (E) signals.push('explicit_reference');
  if (O) signals.push('endpoint_overlap');
  if (T) signals.push('timing');
  if (S) signals.push('semantic_agreement');
  const scored = (confidence: LinkConfidence, signalsDisagree = false): LinkScore => ({ confidence, signals, signalsDisagree, outcome: 'scored' });
  if (E) return scored('high', unrelated);
  if (unrelated) return { confidence: null, signals, signalsDisagree: false, outcome: 'judged_unrelated' };
  if (O && S && T) return scored('high');
  if ((O && S) || (S && T)) return scored('medium');
  if (O || S) return scored('low');
  return { confidence: null, signals, signalsDisagree: false, outcome: 'judged_no_suggestion' };
}

export interface ExplicitReferenceInput {
  readonly decisionId: string | null;
  readonly channelId: string;
  readonly rootTs: string;
  /** Every message ts in the thread (a permalink may point at a reply). */
  readonly messageTs: readonly string[];
  readonly pr: {
    readonly title: string;
    readonly body: string;
    /** Threads referenced by permalinks in the title and body (the PR observation's referenced_threads). */
    readonly referencedThreads: ReadonlyArray<{ readonly channelId: string; readonly rootTs: string }>;
  };
}

/** E: the PR title or body contains DEC-n, the thread's permalink, or its root timestamp. */
export function explicitReferenceSignal(input: ExplicitReferenceInput): boolean {
  const text = `${input.pr.title}\n${input.pr.body}`;
  if (input.decisionId !== null && containsDecisionId(text, input.decisionId)) return true;
  const inThread = new Set([input.rootTs, ...input.messageTs]);
  if (input.pr.referencedThreads.some((r) => r.channelId === input.channelId && inThread.has(r.rootTs))) return true;
  const compact = input.rootTs.replace('.', '');
  return new RegExp(`(?<![0-9.])(${input.rootTs.replace('.', '\\.')}|p?${compact})(?![0-9])`).test(text);
}

export interface EndpointOverlapInput {
  /** The decision's mentioned identifiers, already verified verbatim in the thread (extract_decisions). */
  readonly mentionedIdentifiers: readonly string[];
  readonly changedOperations: readonly OperationRef[];
  readonly changedIdentifiers: readonly string[];
}

/** O: identifiers the decision mentions overlap the PR's changed endpoints or fields. */
export function endpointOverlapSignal(input: EndpointOverlapInput): boolean {
  const paths = new Set(input.changedOperations.map((o) => normalizePathTemplate(o.pathTemplate)));
  return input.mentionedIdentifiers.some((m) => {
    if ([...pathMentions(m)].some((p) => paths.has(p))) return true;
    return input.changedIdentifiers.some((id) => m === id || (!m.includes('/') && containsIdentifier(m, id) && m.split('.').pop() === id));
  });
}

export interface TimingInput {
  readonly pr: { readonly createdAt: string; readonly updatedAt: string };
  readonly thread: { readonly firstAt: string; readonly lastAt: string };
  /** rules.json link.timingWindowDays. */
  readonly windowDays: number;
}

/** T: PR activity within ±N days of the thread's activity, in either order (HA-18). */
export function timingSignal(input: TimingInput): boolean {
  const pr = [Date.parse(input.pr.createdAt), Date.parse(input.pr.updatedAt)];
  const thread = [Date.parse(input.thread.firstAt), Date.parse(input.thread.lastAt)];
  const gap = Math.max(0, Math.max(Math.min(...pr), Math.min(...thread)) - Math.min(Math.max(...pr), Math.max(...thread)));
  return gap <= input.windowDays * 86_400_000;
}

/** The card's signals: the pair-wide ones plus this task's cited field use (C), which never changes the score. */
export function cardLinkSignals(pair: readonly PairLinkSignal[], citedFieldUse: boolean): CardLinkSignal[] {
  return citedFieldUse ? [...pair, 'cited_field_use'] : [...pair];
}
