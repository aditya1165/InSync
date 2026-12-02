# E-1 Slack sandbox smoke

The read-only probe and its fake-client tests are in [scripts/e1-slack-smoke.ts](../../scripts/e1-slack-smoke.ts) and [test/unit/sources/e1-smoke.test.ts](../../test/unit/sources/e1-smoke.test.ts). The first sandbox response is recorded below.

Use [scenario runbook Part B](../runbooks/scenario-runbook.md#part-b-e-1-live-slack-check-increment-1-about-15-minutes) to set up and mutate the scratch threads. Start with the existing read-only bot token in `E1_SLACK_TOKEN`, the `#caac-e1` channel ID in `E1_CHANNEL`, and the workspace domain in `E1_WORKSPACE`. Use `E1_DEPARTED_CHANNEL` when you reach step 6.

- Steps 1–5 use `node scripts/e1-slack-smoke.ts thread "$ROOT_TS"` with the appropriate root timestamp after each change.
- Step 6 uses `node scripts/e1-slack-smoke.ts departed` after removing the bot.
- Step 7 uses `node scripts/e1-slack-smoke.ts rate "$ROOT_TS"` on the step 1 root.

The probe checks the scratch channel’s name before reading it. Its output includes structure, IDs, the scripted text, a permalink comparison and error codes, including the first rate-limit response and its Retry-After value.

## Step 1 · Initial sandbox read

- `conversations.history` succeeded and returned the original root, one 👍 reaction, and a separate message from the second author.
- `conversations.replies` succeeded and returned only the root. Its response contained no child message and indicated no further results.
- The link copied from Slack and the initial `chat.getPermalink` response both matched the application's generated direct root link. The author lookup returned a human account.

### Repeat after posting the reply through the thread panel

- `conversations.history` returned the original root with one reply and one 👍 reaction. `conversations.replies` returned the root and one reply with different author IDs, with no further results.
- `chat.getPermalink` returned the same origin and root message path as the application's link. After the reply was posted, the API added `thread_ts` matching the root and `cid` matching the channel. The diagnostic reported no other query parameters or fragment.
- The root, reply, reaction and permalink destination are verified. The builder and probe now support both observed root formats, with thread context when available.

## Step 2 · Edit

- **Passed.** Both history and thread replies returned the edited phrase, `E-1 check: this is a root message. (edited)`, with the original root timestamp, `1796099986.478959`. Slack included a separate `edited.ts` of `1796153961.000000` and attributed the edit to the root author. The reply and reaction were still present.

## Step 3 · Deleted reply

- **Passed.** After Sam deleted the only reply, `conversations.replies` succeeded with just the root and no further results. Slack omitted the deleted reply. The root permalink still resolved and exactly matched the generated URL.

## Step 4 · Deleted root without replies

- **Passed.** Before deletion, `conversations.replies` returned the lone root and its permalink matched. After deletion, channel history still succeeded and omitted the root. `conversations.replies` returned `thread_not_found`, and `chat.getPermalink` returned `message_not_found`.

## Step 5 · Deleted root with a reply

- **Passed.** Both history and thread replies returned a placeholder at the root's original timestamp. Its subtype was `tombstone`, its user was `USLACKBOT`, and its reply count was one. The thread response included the surviving reply.
- `chat.getPermalink` still resolved to the same root path with the matching `thread_ts` and `cid` parameters. The `USLACKBOT` user lookup returned `is_bot: false`, so the `tombstone` subtype identifies the deleted placeholder in this response.

## Step 6 · Bot removed from a channel

- **Passed.** After the bot was removed from `#caac-e1-left`, `conversations.history` returned `not_in_channel`. Treat this as a channel access failure. The thread-level `thread_not_found` result in step 4 is a distinct outcome.

## Steps 7 and 8 · Rate check and allowlist cleanup

- **Passed.** All 30 consecutive `conversations.replies` calls succeeded. Slack returned no HTTP 429 during the probe. This result supports leaving the configured history page and known-thread budgets in place.
- **Verified.** The scratch channel was supplied to the probe at runtime. Neither scratch channel appears in the application's source allowlist.

## Slack port freeze

The observed deletion and access responses match the design's error taxonomy and fixture behavior. The URL builder supports the direct root and threaded root links. Tests cover both links and the transition when the last reply is removed. The owner plans to revoke the Slack sandbox app's token on December 8, 2026, seven days after the Railway trial started.
