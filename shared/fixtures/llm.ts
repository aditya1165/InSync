// Hand-written LLM output fixtures (fixtures/llm/<task>/<requestKey>.json) and planted variants
// (fixtures/variants/5a.json, 5b.json). Lookup is by requestKey() only (C11, INV-25); a missing
// fixture is an LLM failure (PC §4.11). Variants override outputs only in the fixture provider (INV-11).
import { z } from 'zod';
import { sha256HexSchema } from '../ids.ts';
import {
  explainImpactOutputSchema,
  extractChangesOutputSchema,
  extractDecisionsOutputSchema,
  judgeLinkOutputSchema,
} from '../llm/schemas.ts';

const meta = {
  requestKey: sha256HexSchema,
  promptVersion: z.string().min(1),
  model: z.string().min(1),
  /** Why this output exists, for reviewers (e.g. "S-1: T1 read as likely agreed"). */
  note: z.string().min(1),
};

export const llmFixtureSchema = z.discriminatedUnion('task', [
  z.strictObject({ task: z.literal('extract_decisions'), output: extractDecisionsOutputSchema, ...meta }),
  z.strictObject({ task: z.literal('explain_impact'), output: explainImpactOutputSchema, ...meta }),
  z.strictObject({ task: z.literal('judge_link'), output: judgeLinkOutputSchema, ...meta }),
  z.strictObject({ task: z.literal('extract_changes'), output: extractChangesOutputSchema, ...meta }),
]);
export type LlmFixture = z.infer<typeof llmFixtureSchema>;

export const variantFixtureSchema = z.strictObject({
  variant: z.enum(['5a', '5b']),
  overrides: z.array(llmFixtureSchema).min(1),
});
export type VariantFixture = z.infer<typeof variantFixtureSchema>;
