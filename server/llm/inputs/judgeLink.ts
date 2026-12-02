// judge_link input (plan §10 step 1; PC §4.6): one PR (metadata and changed elements) plus at most
// config/rules.json `llmOutput.judgeLinkMaxDecisions` candidate decisions, each with its summary and
// quoted message excerpts. Decisions are d1, d2… and their messages d1-m1… (request-local, so a DEC-n
// numbering or a rebased fixture time never changes the key); the caller batches larger sets.
import type { LlmInput } from '#shared/llm/schemas.ts';
import type { AiStatus } from '#shared/enums.ts';
import { changedElementsInput, prAlias, type ChangedElementSource } from './explainImpact.ts';
import type { AliasTarget, BuiltInput } from './types.ts';

export interface JudgeLinkSource {
  readonly pr: { readonly number: number; readonly title: string; readonly changedElements: readonly ChangedElementSource[] };
  readonly decisions: ReadonlyArray<{
    readonly decisionId: string;
    /** The decision version's AI summary. */
    readonly summary: string;
    readonly readingStatus?: AiStatus;
    /** The quoted messages (proposal, agreements, changes), in thread order. */
    readonly messages: ReadonlyArray<{ readonly ts: string; readonly text: string }>;
  }>;
}

export function buildJudgeLinkInput(source: JudgeLinkSource, options: { readonly maxDecisions: number }): BuiltInput<'judge_link'> {
  const count = source.decisions.length;
  if (count < 1 || count > options.maxDecisions) {
    throw new RangeError(`judge_link: 1 to ${options.maxDecisions} decisions per call, got ${count}`);
  }
  const aliases = new Map<string, AliasTarget>();
  const prId = prAlias(source.pr.number);
  aliases.set(prId, { kind: 'pr', number: source.pr.number });

  const decisions = source.decisions.map((d, i) => {
    const decisionAlias = `d${i + 1}`;
    aliases.set(decisionAlias, { kind: 'decision', decisionId: d.decisionId });
    return {
      decision_id: decisionAlias,
      summary: d.summary,
      ...(d.readingStatus ? { reading_status: d.readingStatus } : {}),
      messages: d.messages.map((m, j) => {
        const id = `${decisionAlias}-m${j + 1}`;
        aliases.set(id, { kind: 'message', ts: m.ts, decisionId: d.decisionId });
        return { id, excerpt: m.text };
      }),
    };
  });

  const input: LlmInput<'judge_link'> = {
    pr: { id: prId, number: source.pr.number, title: source.pr.title, changed_elements: changedElementsInput(source.pr.changedElements, aliases) },
    decisions,
  };
  return { task: 'judge_link', input, aliases, pseudonyms: new Map() };
}
