// The relevance table (PC §4.5 as amended by design §6; FR-CU-02/03/05, FR-DM-08), including Excluded
// for S-4's noise.
import { describe, expect, it } from 'vitest';
import { relevance, relevanceLabelRef, type RelevanceInput } from '../../../server/rules/relevance.ts';
import { GET_PREFS, GET_USER, PROFILE_SETTINGS, PROFILE_SETTINGS_PATH } from './helpers/scenario.ts';

const profileComponent = {
  name: 'ProfileSettings',
  paths: [PROFILE_SETTINGS_PATH],
  endpoints: [GET_USER],
  sources: [{ path: PROFILE_SETTINGS_PATH, content: PROFILE_SETTINGS }],
};

const input = (over: Partial<RelevanceInput> = {}): RelevanceInput => ({
  pr: { title: 'Some change', body: '', files: [{ path: 'README.md', patch: '@@ -1 +1 @@\n-teh\n+the' }] },
  component: profileComponent,
  contract: { status: 'untouched', mappedOperationChanged: false },
  changedIdentifiers: [],
  mappingVerified: true,
  llmFallbackOnly: false,
  ...over,
});

const prA: Partial<RelevanceInput> = {
  pr: {
    title: 'Update user profile API response',
    body: 'Renames user_name to display_name in GET /users/{id}, as agreed in https://example.slack.com/archives/C0000001/p1700000000000100.',
    files: [{ path: 'backend/openapi.yaml', patch: '@@ -38,7 +38,7 @@\n-      required: [id, user_name, avatar_url]\n+      required: [id, display_name, avatar_url]' }],
  },
  contract: { status: 'diffed', mappedOperationChanged: true },
  changedIdentifiers: ['user_name', 'display_name'],
};

describe('relevance labels', () => {
  it('S-1: a contract change on the mapped operation is High', () => {
    const r = relevance(input(prA));
    expect(r.label).toBe('high');
    expect(r.signals).toEqual(['contract_change', 'endpoint_ref', 'field_overlap']);
    expect(r.uncertainty).toEqual([]);
  });

  it('an endpoint mention plus a field overlap is High without a contract change', () => {
    const r = relevance(input({ pr: { title: 'Serializer', body: 'Touches /users/:id', files: [] }, changedIdentifiers: ['user_name'] }));
    expect(r).toEqual({ label: 'high', signals: ['endpoint_ref', 'field_overlap'], uncertainty: [] });
  });

  it.each([
    ['{id}', 'GET /users/{id}'],
    [':id', 'see /users/:userId'],
    ['<id>', 'path /users/<id>'],
    ['a template literal in the diff', null],
  ])('an endpoint mention alone is Medium (%s)', (_name, body) => {
    const pr = body === null
      ? { title: 'x', body: '', files: [{ path: 'backend/src/routes/users.ts', patch: '@@ -1 +1 @@\n-router.get(`/users/${id}`, a)\n+router.get(`/users/${id}`, b)' }] }
      : { title: 'x', body, files: [] };
    expect(relevance(input({ pr }))).toEqual({ label: 'medium', signals: ['endpoint_ref'], uncertainty: [] });
  });

  it.each([
    ['the component name in the title', { title: 'Fix profilesettings layout', body: '', files: [] }],
    ['the component file in the diff', { title: 'x', body: '', files: [{ path: PROFILE_SETTINGS_PATH, patch: '@@ -1 +1 @@\n-a\n+b' }] }],
  ])('a component mention alone is Medium (%s)', (_name, pr) => {
    expect(relevance(input({ pr }))).toEqual({ label: 'medium', signals: ['component_ref'], uncertainty: [] });
  });

  it.each([
    ['PR-D (README typos)', { title: 'Fix typos in README', body: 'Typos.', files: [{ path: 'README.md', patch: '@@ -1 +1 @@\n-teh\n+the' }] }],
    ['PR-E (CI cache)', { title: 'Cache dependencies in CI', body: 'Faster CI.', files: [{ path: '.github/workflows/ci.yml', patch: '@@ -1 +1,2 @@\n a\n+b' }] }],
    ['PR-F (orders refactor)', { title: 'Refactor order totals calculation', body: 'Cleanup.', files: [{ path: 'backend/src/routes/orders.ts', patch: '@@ -1 +1 @@\n-a\n+b' }] }],
  ])('S-4 noise is Excluded: %s', (_name, pr) => {
    expect(relevance(input({ pr }))).toEqual({ label: 'excluded', signals: [], uncertainty: [] });
    // Noise stays Excluded for an unverified mapping too.
    expect(relevance(input({ pr, mappingVerified: false })).label).toBe('excluded');
  });

  it('S-3: an unverified mapping turns a relevant PR into "Relevance uncertain" (FR-DM-08)', () => {
    const r = relevance(
      input({
        pr: { title: 'Change notification preferences API', body: 'Moves notification preferences to a channels object.', files: [] },
        component: { name: 'NotificationPreferences', paths: ['frontend/src/components/NotificationPreferences.tsx'], endpoints: [GET_PREFS], sources: [] },
        contract: { status: 'diffed', mappedOperationChanged: true },
        changedIdentifiers: ['email_opt_in', 'channels'],
        mappingVerified: false,
      }),
    );
    expect(r).toEqual({ label: 'relevance_uncertain', signals: ['contract_change'], uncertainty: ['mapping_not_verified'] });
  });

  it('patches unavailable but the metadata hints at the endpoint: "Relevance uncertain"', () => {
    const r = relevance(input({ pr: { title: 'x', body: 'Changes GET /users/{id}', files: [{ path: 'backend/openapi.yaml', patch: null }] }, contract: { status: 'uncertain', mappedOperationChanged: false } }));
    expect(r).toEqual({ label: 'relevance_uncertain', signals: ['endpoint_ref'], uncertainty: ['contract_uncertain'] });
  });

  it('patches unavailable and no hint: Excluded', () => {
    expect(relevance(input({ pr: { title: 'x', body: '', files: [{ path: 'backend/openapi.yaml', patch: null }] }, contract: { status: 'uncertain', mappedOperationChanged: false } })).label).toBe('excluded');
  });

  it('a result only from the LLM fallback is "Relevance uncertain"', () => {
    const r = relevance(input({ pr: { title: 'x', body: 'GET /users/{id}', files: [] }, llmFallbackOnly: true }));
    expect(r).toEqual({ label: 'relevance_uncertain', signals: ['endpoint_ref'], uncertainty: ['llm_fallback_only'] });
  });

  it('field overlap uses exact identifier search', () => {
    expect(relevance(input({ pr: { title: 'x', body: '/users/{id}', files: [] }, changedIdentifiers: ['user'] })).signals).toEqual(['endpoint_ref']);
  });

  it('has a label for every relevance value', () => {
    expect(relevanceLabelRef('high')).toEqual({ key: 'relevance.high', params: {} });
    expect(relevanceLabelRef('medium')).toEqual({ key: 'relevance.medium', params: {} });
    expect(relevanceLabelRef('relevance_uncertain')).toEqual({ key: 'uncertainty.relevance_uncertain', params: {} });
    expect(relevanceLabelRef('excluded')).toEqual({ key: 'relevance.excluded', params: {} });
  });
});
