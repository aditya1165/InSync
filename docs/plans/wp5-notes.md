# WP5 tier 5.A completion

The local fixture server serves assigned tasks, Catch-up admission and polling, saved catches, Scan, and All updates. Catch-up publishes cards in relevance order. The newest run for a persona and task supersedes the previous run, and all asynchronous publication checks cancellation before calling the write commands.

- The fixture loader builds the default branch from the merged fixture PRs and preserves the fork snapshot for PRs.
- Migration 003 stores the fixture reset time in ops settings so Slack IDs remain stable across process restarts. A production boot checks for `.volume-marker` before opening SQLite. `TRUSTED_PROXIES` configures the TLS proxy peers when present. The default trusts no forwarded headers.
- The run limiter has its own counters and uses the existing configured global and per-IP ceilings. Login and admin-code attempts use separate counters.
- The approved 5b draft described the PR-G explanation with no citation IDs. The existing explanation validator requires one input reference, so the replay fixture cites PR-G itself for the advisory text. There is no changed-field citation for this card.
- The two endpoint citation kinds use the WP2 call-site rules through `citableEndpoints()`. The fixture PR port provides creation time for link timing, with update time as the fallback for older callers.

The Tier A golden suite covers S-1 through S-4, the 5a and 5b variants, the first reset and clock rebasing, Scan replay, and budget refusal. Replay tests compare generated fixture files with real pipeline request keys. The canary test covers fixture files, SQLite and captured HTTP logs. API tests cover task and run scoping, supersession, and Catch-up and Scan throttling.

A local Fastify injection run with the configured fixture delays showed the first stage after 125 ms and completed the profile scenario with two cards after 9.1 s. The SPA build passed. The production entry point refused to boot without the volume marker.

## WP5 fixture integration

- Keep the Slack reply window distinct from a full-thread fetch in the cache. A bounded read retains its root and its in-window replies, and it cannot replace a newer complete observation.
- Store an assessment input signature and a PR observation's head revision in additive migrations. Older rows can be read and the next run recomputes a missing signature. A PR patch read is checked against the metadata revision before publication.
- Publish rule facts progressively. Explanations and reviews bind to the observation and assessment the user saw. A newer write can reject publication, and the saved card explains when an explanation was dropped.
- Evidence refresh uses the item's authorized subjects and returns the current item and action bindings. Retry uses sources only. The browser keeps focus on a stale-save notice and waits for refreshed bindings before allowing a new save.

The rest of Tier 5.B and Tiers 5.C–5.G use the existing fixture ports, single writer and SQLite store. See the [Increment 1 acceptance record](../experiments/increment-1-acceptance.md) for local results and open live checks.
