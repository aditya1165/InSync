// Every route in design §8 and PC §4.9 (minus the NDJSON stream and arbitrary-event undo) exists exactly once.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '#shared/routes.ts';

const EXPECTED = [
  // PC §4.9, unchanged
  'POST /api/session',
  'GET /api/personas',
  'PUT /api/session/persona',
  'GET /api/me',
  'DELETE /api/session',
  'GET /api/tasks',
  'GET /api/catchups/latest',
  'GET /api/updates',
  'GET /api/assessments/:id',
  'GET /api/decisions',
  'GET /api/links',
  'POST /api/links',
  'GET /api/review-queue',
  'GET /api/history',
  'GET /api/mappings',
  'POST /api/mappings',
  'PUT /api/mappings/:id',
  'POST /api/mappings/:id/verify',
  'DELETE /api/mappings/:id',
  'POST /api/admin/session',
  'GET /api/admin/state',
  'POST /api/admin/reset',
  'GET /api/admin/metrics',
  'GET /api/admin/study-log.csv',
  'POST /api/study-events',
  'GET /api/health',
  // design §8 (new or replaced bodies)
  'POST /api/catchups',
  'POST /api/scans',
  'GET /api/runs/:id',
  'POST /api/assessments/retry',
  'GET /api/evidence/:ref',
  'POST /api/evidence/retry',
  'POST /api/entities/:type/:id/undo',
  'POST /api/decisions/:id/status',
  'POST /api/links/:id/review',
  'POST /api/review-items/:id/actions',
  // added by WP0: the decision detail panel (design §13 Decisions & links detail)
  'GET /api/decisions/:id',
];

describe('route registry', () => {
  const declared = Object.values(ROUTES).map((r) => `${r.method} ${r.path}`);

  it('declares exactly the expected routes, each once', () => {
    expect([...declared].sort()).toEqual([...EXPECTED].sort());
    expect(new Set(declared).size).toBe(declared.length);
  });

  it('has no NDJSON stream route and no arbitrary-event undo (D9, D10)', () => {
    expect(declared).not.toContain('POST /api/history/:eventId/undo');
  });

  it('puts every route under /api and admin routes behind the admin guard (TB4)', () => {
    for (const r of Object.values(ROUTES)) {
      expect(r.path.startsWith('/api/')).toBe(true);
      if (r.path.startsWith('/api/admin/') && r.path !== '/api/admin/session') expect(r.guard).toBe('admin');
    }
  });
});
