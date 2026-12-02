// Who wrote a Slack message, for evidence excerpts: the roster persona whose identity in the *active mode*
// has that Slack user ID, else "Team member". Live and fixture use different Slack IDs, so the fixture
// identities must not be used in live mode (that showed every live author as "Team member").
import type { RosterConfig } from '#shared/config.ts';
import type { AppMode } from '#shared/enums.ts';

export function slackAuthor(roster: RosterConfig, mode: AppMode, slackUserId: string): { personaId: string | null; displayName: string } {
  const identities = roster.identities[mode] ?? roster.identities.fixture;
  const entry = Object.entries(identities).find(([, identity]) => identity.slackUserId === slackUserId);
  const member = roster.personas.find(({ id }) => id === entry?.[0]);
  return { personaId: member?.id ?? null, displayName: member?.displayName ?? 'Team member' };
}
