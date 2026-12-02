// Every route has request and response schemas, and every DTO round-trips a sample (plan §6, WP0).
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ROUTES, type RouteName } from '#shared/routes.ts';
import { DTO_SAMPLES } from '../../fixtures/dto-samples.ts';

const routeNames = Object.keys(ROUTES) as RouteName[];

function roundTrip(schema: z.ZodType, sample: unknown) {
  const wire = JSON.parse(JSON.stringify(sample)) as unknown;
  const parsed = schema.safeParse(wire);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'));
  // Re-serializing the parsed value gives the same wire JSON (no fields silently dropped or added).
  expect(JSON.parse(JSON.stringify(parsed.data))).toEqual(wire);
}

describe.each(routeNames)('route %s', (name) => {
  const route = ROUTES[name];
  const sample = DTO_SAMPLES[name];

  it('declares a response schema, and a body schema when it is a mutation that takes input', () => {
    expect(route.response.schema).toBeDefined();
    if ('body' in route) expect(route.body).toBeDefined();
  });

  it('round-trips its samples', () => {
    if ('params' in route && route.params) roundTrip(route.params, sample.params);
    if ('query' in route && route.query && sample.query !== undefined) {
      expect(route.query.safeParse(sample.query).success).toBe(true);
    }
    if ('body' in route && route.body) roundTrip(route.body, sample.body);
    if (typeof route.response.schema !== 'string') roundTrip(route.response.schema, sample.response);
  });
});

describe('request validation', () => {
  it('Superseded needs supersededBy, and only Superseded takes it (OV4-15)', () => {
    const body = { versionId: 1, observationId: 1, expectedVersion: 1, epoch: 1 };
    const schema = ROUTES.setDecisionStatus.body;
    expect(schema.safeParse({ ...body, status: 'superseded' }).success).toBe(false);
    expect(schema.safeParse({ ...body, status: 'superseded', supersededBy: 'DEC-2' }).success).toBe(true);
    expect(schema.safeParse({ ...body, status: 'confirmed', supersededBy: 'DEC-2' }).success).toBe(false);
  });

  it('every mutation of an existing row echoes expectedVersion and epoch (design §8)', () => {
    for (const name of ['setDecisionStatus', 'reviewLink', 'reviewItemAction', 'undo', 'updateMapping', 'verifyMapping', 'removeMapping'] as const) {
      const shape = (ROUTES[name].body as unknown as { shape?: Record<string, unknown>; def?: { schema?: { shape: Record<string, unknown> } } });
      const keys = Object.keys(shape.shape ?? shape.def?.schema?.shape ?? {});
      expect(keys, name).toEqual(expect.arrayContaining(['expectedVersion', 'epoch']));
    }
  });

  it('Remind later needs a preset, and Tomorrow 9:00 needs the browser time zone (design §9 item 7)', () => {
    const body = { assessmentId: 1, expectedVersion: 1, epoch: 1 };
    const schema = ROUTES.reviewItemAction.body;
    expect(schema.safeParse({ ...body, action: 'remind_later' }).success).toBe(false);
    expect(schema.safeParse({ ...body, action: 'remind_later', remindPreset: 'tomorrow_0900' }).success).toBe(false);
    expect(schema.safeParse({ ...body, action: 'remind_later', remindPreset: 'tomorrow_0900', timeZone: 'Europe/Berlin' }).success).toBe(true);
    expect(schema.safeParse({ ...body, action: 'confirm', remindPreset: 'in_1_hour' }).success).toBe(false);
    expect(schema.safeParse({ ...body, action: 'remind_later', remindPreset: 'tomorrow_0900', timeZone: 'Mars/Olympus' }).success).toBe(false);
  });

  it('a label with missing or extra params is rejected', () => {
    const card = DTO_SAMPLES.reviewItemAction.response as { flags: Array<{ label: unknown }> };
    const bad = structuredClone(card);
    bad.flags[0]!.label = { key: 'catchup.empty', params: { task: 'x' } };
    expect(ROUTES.reviewItemAction.response.schema.safeParse(bad).success).toBe(false);
  });
});
