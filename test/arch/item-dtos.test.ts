// Every item DTO requires allowedActions, evidenceState and epoch (§14.15, schema half; C10, C9, OVC2),
// and every item DTO that a route returns is in the registry.
import { describe, expect, it } from 'vitest';
import { ITEM_DTO_SCHEMAS } from '#shared/dto/items.ts';

describe.each(Object.entries(ITEM_DTO_SCHEMAS))('%s', (_name, schema) => {
  it.each(['allowedActions', 'evidenceState', 'epoch'])('requires %s', (field) => {
    const shape = schema.shape as Record<string, { safeParse(v: unknown): { success: boolean } }>;
    expect(shape[field], field).toBeDefined();
    expect(shape[field]!.safeParse(undefined).success, `${field} must not be optional`).toBe(false);
  });
});

describe('the registry', () => {
  it('covers cards, links, decisions (list and detail) and mappings', () => {
    expect(Object.keys(ITEM_DTO_SCHEMAS).sort()).toEqual(['DecisionDetail', 'DecisionListItem', 'ImpactCard', 'LimitedTaskContextCard', 'LinkItem', 'MappingItem']);
  });
});
