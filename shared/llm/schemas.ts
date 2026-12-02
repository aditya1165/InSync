// LLM task contracts (PC §4.6 as amended by design §7): input data blocks and strict Structured Outputs
// schemas. Outputs use only what strict mode accepts: every property required, no additional
// properties, nullable instead of optional, no string length limits (the validators in server/llm
// enforce lengths, ID subsets and the likely_agreed downgrade, A-1, with the limits in config/rules.json
// `llmOutput`, their one source). Inputs are the JSON data block,
// whose items all carry IDs; Slack authors are per-thread pseudonyms (M1, M2…).
import { z } from 'zod';
import { AI_STATUSES, CHANGE_KINDS, HTTP_METHODS, JUDGE_AGREEMENTS, NEXT_ACTIONS, type LlmTask } from '../enums.ts';

const id = z.string().min(1);
const pseudonym = z.string().regex(/^M[1-9][0-9]*$/, 'per-thread pseudonym M1, M2, …');

// ── extract_decisions: one thread → at most one candidate (D8) ───────────────────────────────────
export const extractDecisionsInputSchema = z.strictObject({
  thread: z.strictObject({
    thread_id: id,
    messages: z.array(
      z.strictObject({
        id,
        author: pseudonym,
        text: z.string(),
        reply_to: id.nullable(),
        reactions: z.array(z.strictObject({ name: z.string(), authors: z.array(pseudonym) })),
      }),
    ),
  }),
});

export const extractDecisionsOutputSchema = z.strictObject({
  candidates: z
    .array(
      z.strictObject({
        proposal_msg_id: z.string(),
        summary: z.string(),
        /** Never "confirmed" (INV-02). */
        status: z.enum(AI_STATUSES),
        agreement_msg_ids: z.array(z.string()),
        change_msg_ids: z.array(z.string()),
        mentioned_identifiers: z.array(z.string()),
      }),
    )
    .max(1),
});

// ── explain_impact: rule-verified facts only, no PR state or classification (W5) ─────────────────
export const explainImpactInputSchema = z.strictObject({
  endpoint: z.strictObject({ method: z.enum(HTTP_METHODS), path: z.string() }),
  component: z.strictObject({ name: z.string() }),
  pr: z.strictObject({ id, number: z.number().int().positive(), title: z.string() }),
  changed_elements: z.array(
    z.strictObject({ id, kind: z.enum(CHANGE_KINDS), old: z.string().nullable(), new: z.string().nullable() }),
  ),
  citations: z.array(
    z.strictObject({ id, path: z.string(), start_line: z.number().int().positive(), end_line: z.number().int().positive(), excerpt: z.string() }),
  ),
  uncertain_reads: z.array(z.strictObject({ id, path: z.string(), line: z.number().int().positive(), excerpt: z.string() })),
});

export const explainImpactOutputSchema = z.strictObject({
  explanation: z.string(),
  next_actions: z.array(z.enum(NEXT_ACTIONS)),
  cited_ids: z.array(z.string()),
});

// ── judge_link: one PR and at most 8 candidate decisions ─────────────────────────────────────────
export const judgeLinkInputSchema = z.strictObject({
  pr: z.strictObject({
    id,
    number: z.number().int().positive(),
    title: z.string(),
    changed_elements: z.array(z.strictObject({ id, kind: z.enum(CHANGE_KINDS), old: z.string().nullable(), new: z.string().nullable() })),
  }),
  decisions: z
    .array(
      z.strictObject({
        decision_id: id,
        summary: z.string(),
        reading_status: z.enum(AI_STATUSES).optional(),
        messages: z.array(z.strictObject({ id, excerpt: z.string() })),
      }),
    )
    .min(1)
    .max(8),
});

export const judgeLinkOutputSchema = z.strictObject({
  judgments: z.array(
    z.strictObject({
      decision_id: z.string(),
      agreement: z.enum(JUDGE_AGREEMENTS),
      rationale: z.string(),
      evidence_ids: z.array(z.string()),
    }),
  ),
});

// ── extract_changes (Should): only when no contract change is found ───────────────────────────────
export const extractChangesInputSchema = z.strictObject({
  endpoint: z.strictObject({ method: z.enum(HTTP_METHODS), path: z.string() }),
  hunks: z.array(z.strictObject({ hunk_id: id, path: z.string(), lines: z.array(z.string()) })),
});

export const extractChangesOutputSchema = z.strictObject({
  changes: z.array(
    z.strictObject({
      kind: z.enum(CHANGE_KINDS),
      old: z.string().nullable(),
      new: z.string().nullable(),
      hunk_id: z.string(),
    }),
  ),
});

export const LLM_TASK_SCHEMAS = {
  extract_decisions: { input: extractDecisionsInputSchema, output: extractDecisionsOutputSchema },
  explain_impact: { input: explainImpactInputSchema, output: explainImpactOutputSchema },
  judge_link: { input: judgeLinkInputSchema, output: judgeLinkOutputSchema },
  extract_changes: { input: extractChangesInputSchema, output: extractChangesOutputSchema },
} as const satisfies Record<LlmTask, { input: z.ZodType; output: z.ZodType }>;

export type LlmInput<T extends LlmTask> = z.infer<(typeof LLM_TASK_SCHEMAS)[T]['input']>;
export type LlmOutput<T extends LlmTask> = z.infer<(typeof LLM_TASK_SCHEMAS)[T]['output']>;

/** The JSON Schema sent as the strict Structured Outputs `schema` (no `$schema` key). */
export function strictJsonSchema(task: LlmTask): Record<string, unknown> {
  const json = z.toJSONSchema(LLM_TASK_SCHEMAS[task].output, { target: 'draft-2020-12', io: 'output' }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}
