// Slack authors resolve through the active mode's roster identities (live and fixture IDs differ).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rosterConfigSchema } from '#shared/config.ts';
import { slackAuthor } from '../../../server/rules/slackAuthor.ts';

const roster = rosterConfigSchema.parse(JSON.parse(readFileSync(new URL('../../../config/roster.json', import.meta.url), 'utf8')));

describe('slackAuthor', () => {
  it('names a live author from the live identities', () => {
    expect(slackAuthor(roster, 'live', roster.identities.live!.priya!.slackUserId)).toEqual({ personaId: 'priya', displayName: 'Priya' });
  });

  it('names a fixture author from the fixture identities', () => {
    expect(slackAuthor(roster, 'fixture', roster.identities.fixture.sam!.slackUserId)).toEqual({ personaId: 'sam', displayName: 'Sam' });
  });

  it('does not use the other mode\'s identities', () => {
    expect(slackAuthor(roster, 'live', roster.identities.fixture.priya!.slackUserId)).toEqual({ personaId: null, displayName: 'Team member' });
  });

  it('keeps an unknown Slack user as "Team member"', () => {
    expect(slackAuthor(roster, 'live', 'U00000000')).toEqual({ personaId: null, displayName: 'Team member' });
  });
});
