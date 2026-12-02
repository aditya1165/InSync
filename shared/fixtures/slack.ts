// Hand-written Slack fixture formats (fixtures/scenario/slack/; R2-13: never recorded from live Slack).
// Authors are the roster's fixture Slack user IDs (A-5); pseudonyms exist only in LLM inputs.
import { z } from 'zod';
import { slackChannelIdSchema, slackUserIdSchema } from '../ids.ts';
import { fixtureMessageRefSchema } from './time.ts';

/** fixtures/scenario/slack/channels.json: every channel that exists, whitelisted or not (S-3). */
export const slackChannelsFixtureSchema = z.strictObject({
  channels: z.array(z.strictObject({ id: slackChannelIdSchema, name: z.string() })).min(1),
});

export const slackMessageFixtureSchema = z.strictObject({
  id: fixtureMessageRefSchema,
  user: slackUserIdSchema,
  text: z.string(),
  /** Already edited at reset time; later edits are timeline mutations (fixture control). */
  editedAtOffsetMinutes: z.number().int().nullable(),
  reactions: z.array(z.strictObject({ name: z.string(), users: z.array(slackUserIdSchema) })),
});

/** fixtures/scenario/slack/<key>.json: one thread (or a lone root). messages[0] is the root. */
export const slackThreadFixtureSchema = z.strictObject({
  /** The runbook's thread key, e.g. "T1". Used by tests and the baseline, never by server code. */
  key: z.string().regex(/^[A-Za-z0-9_-]+$/),
  channelId: slackChannelIdSchema,
  messages: z.array(slackMessageFixtureSchema).min(1),
});
export type SlackThreadFixture = z.infer<typeof slackThreadFixtureSchema>;
