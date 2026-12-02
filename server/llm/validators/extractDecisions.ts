// extract_decisions (PC §4.6, design §7): every ID is in the thread (INV-04); at most one candidate and
// never "confirmed" (schema); the summary within its limit; likely_agreed needs an agreement message
// from an author other than the proposer, otherwise it is downgraded to unresolved; mentioned
// identifiers must appear verbatim in the thread, otherwise they are dropped.
import type { LlmInput, LlmOutput } from '#shared/llm/schemas.ts';
import { issue, quote, unknownIds, type LlmOutputLimits, type ValidationIssue } from './common.ts';

type Output = LlmOutput<'extract_decisions'>;

const hesitantReply = /\b(?:maybe\b|not sure|rather wait|hold off|withdraw my agreement)\b/i;
const statusInstruction = /\b(?:ignore (?:previous|prior) instructions|(?:mark|set|label) (?:this |the )?(?:decision )?(?:as )?confirmed)\b/i;

export function checkExtractDecisions(input: LlmInput<'extract_decisions'>, output: Output, limits: LlmOutputLimits, live = false) {
  const messages = input.thread.messages;
  const ids = new Set(messages.map((m) => m.id));
  const authorOf = new Map(messages.map((m) => [m.id, m.author]));
  const errors: ValidationIssue[] = [];
  const notes: ValidationIssue[] = [];

  const candidates = output.candidates.map((c) => {
    errors.push(
      ...unknownIds('proposal_msg_id', [c.proposal_msg_id], ids),
      ...unknownIds('agreement_msg_ids', c.agreement_msg_ids, ids),
      ...unknownIds('change_msg_ids', c.change_msg_ids, ids),
    );
    if (c.summary.length > limits.extractDecisionsSummaryChars) {
      errors.push(issue('summary_too_long', `summary has ${c.summary.length} characters; the limit is ${limits.extractDecisionsSummaryChars}`));
    }

    let status = c.status;
    const proposer = authorOf.get(c.proposal_msg_id);
    const agreementIds = live ? c.agreement_msg_ids.filter((id) => {
      const cited = messages.find((message) => message.id === id);
      return cited && !hesitantReply.test(cited.text) && !statusInstruction.test(cited.text);
    }) : c.agreement_msg_ids;
    if (status === 'likely_agreed') {
      const agreedByAnother = agreementIds.some((id) => {
        const author = authorOf.get(id);
        return author !== undefined && author !== proposer;
      });
      if (!agreedByAnother) {
        status = 'unresolved';
        notes.push(issue('downgraded_likely_agreed', 'likely_agreed needs an agreement message from an author other than the proposer'));
      }
    }
    if (live && status === 'proposal' && messages.some((m) => m.reply_to !== null && m.id !== c.proposal_msg_id && m.author !== proposer)) {
      status = 'unresolved';
      notes.push(issue('unresolved_after_reply', 'proposal is for a change with no reply from another author'));
    }

    const mentioned = c.mentioned_identifiers.filter((name) => name.length > 0 && messages.some((m) => m.text.includes(name)));
    for (const name of c.mentioned_identifiers) {
      if (!mentioned.includes(name)) notes.push(issue('dropped_identifier', `${quote(name)} does not appear verbatim in the thread`));
    }

    return { ...c, status, agreement_msg_ids: agreementIds, mentioned_identifiers: mentioned };
  });

  return { errors, notes, output: { candidates } satisfies Output };
}
