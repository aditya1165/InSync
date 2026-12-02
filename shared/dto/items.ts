// The registry of item DTOs: every DTO a person acts on. Each carries allowedActions[], evidenceState
// and epoch (design §8, C10, C9, OVC2); an architecture test checks every entry (§14.15).
import type { z } from 'zod';
import { impactCardSchema, limitedTaskContextCardSchema } from './cards.ts';
import { decisionDetailSchema, decisionListItemSchema } from './decisions.ts';
import { linkItemSchema } from './links.ts';
import { mappingItemSchema } from './mappings.ts';

export const ITEM_DTO_SCHEMAS: Readonly<Record<string, z.ZodObject>> = {
  ImpactCard: impactCardSchema,
  LimitedTaskContextCard: limitedTaskContextCardSchema,
  LinkItem: linkItemSchema,
  DecisionListItem: decisionListItemSchema,
  DecisionDetail: decisionDetailSchema,
  MappingItem: mappingItemSchema,
};
