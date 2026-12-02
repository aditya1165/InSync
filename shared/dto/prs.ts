// The PR as shown on cards, link rows and queue headers.
import { z } from 'zod';
import { prStateSchema } from '../enums.ts';
import { gitShaSchema, isoDateTimeSchema, prNumberSchema } from '../ids.ts';
import { labelRefSchema } from '../vocabulary.ts';

export const prSummarySchema = z.object({
  number: prNumberSchema,
  title: z.string(),
  /** Built on the server from IDs, for the allowlisted repo only (INV-14). */
  url: z.url(),
  state: prStateSchema,
  headSha: gitShaSchema,
  baseRef: z.string(),
  updatedAt: isoDateTimeSchema,
  /** Roster display name when the GitHub login is in the roster, else the login. */
  authorName: z.string(),
  /** "May affect · PR open/draft", "Affects main · merged", "Closed · not merged", "Merged into <branch> · not main". */
  stateLabel: labelRefSchema,
});
export type PrSummary = z.infer<typeof prSummarySchema>;
