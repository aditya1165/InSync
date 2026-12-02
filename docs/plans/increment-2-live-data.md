# Increment 2 live-data checklist

The live-data milestone is one complete Catch-up on the controlled Slack and GitHub sandbox data from ASN-03. Use the existing React, Fastify and SQLite architecture. Fixture mode remains the offline demo and supports the two planted study errors. The full requirement map is in the [approved architecture](../architecture/revised-design.md#20-traceability-all-118-requirement-and-constraint-ids).

## Runtime decisions

| Approach | Trade-off |
| --- | --- |
| Create one pipeline instance per configured mode in the existing process | Each pipeline keeps its source clients, URL builders, cache and pending runs. Both use the same command layer and SQLite database. The facilitator reset selects the active instance and advances the existing epoch. |
| Select a provider independently at each source call | Directly reuses one instance. Every async operation would need to carry the chosen mode so a reset during a request could never mix sources or continue using old results. |
| Run separate deployments for live and fixture | Isolates processes and secrets. Adds two deployments and cannot implement the approved in-app mode switch on one instance. |

The composition root uses the first approach. Reset synchronously cancels registered runs and clears both caches. The database owns the epoch, which rejects late writes from requests already in flight. The live baseline stores Slack message IDs as absolute timestamps. Fixture IDs still rebase with the fixture clock. GitHub and OpenAI use Node's existing HTTP client because each adapter needs a small set of fixed REST endpoints. Slack reuses the SDK exercised by E-1.

## Setup for real sandbox data

1. Reuse the existing private `KarthikeyanK1206/Insync-demo-target` repo and the Acme Slack workspace. The issue and pull request status is in the [GitHub verification record](../experiments/e8-github-smoke.md). Verify that the matching [Slack threads](../runbooks/scenario-runbook.md#part-c-scenario-conversations-before-increment-2) are in the catch-up window and attach their real permalinks to the relevant PRs.
2. Set the sandbox allowlist in the `live` block of `config/sources.json` and the real persona mappings in `config/roster.json` under `identities.live`. Set `llm.model.live` and `llm.livePricePerMillionTokens` for the selected model in `config/limits.json`. Set `llm.liveReasoningEffort` to a value supported by that model if overriding its default.
3. Provide `fixtures/baselines/live.json` with `mode: "live"` and the actual issue IDs, component mappings and verified decision references. Give Slack message and root fields their original Slack timestamps. Store derived observations, digests, and references only. The Slack text, PR diffs, and file contents belong in the runtime TTL cache.
4. Provide `GITHUB_TOKEN`, `SLACK_BOT_TOKEN`, and `OPENAI_API_KEY` through the process or host's secret settings. Use a repository-scoped, read-only, expiring GitHub token and a bot limited to the sandbox channels. Check that the Slack token's documented revocation date covers the rehearsal.
5. With the ordinary access and session settings in place, start with `MODE=live`. A new database uses the live baseline. On restart an existing database resumes its last saved mode. The facilitator can reset to either configured mode. A live reset uses variant `none`. Fixture-only setup continues to use `MODE=fixture`.

## Verification

| Requirement or experiment | Component | Evidence to collect |
| --- | --- | --- |
| FR-SRC-01, FR-ID-04, E-8 | GitHub adapter and task selection | Shared port contract, followed by a real sandbox read of assigned issues and PRs. Check patch counts with the configured page size, reverse the real contract patch, verify the token expiry header, and follow the PR-files link. |
| FR-SRC-02–04, NFR-PR-01, UD-17 | Slack adapter and source guards | Shared port contract, followed by a sandbox check of root and reply pagination, an older root with an in-window reply, edits, reactions, deletion and access errors. E-1 already checked real Slack access and the basic response shapes. |
| FR-EV-02–05, NFR-RL-02 | Runtime selection, reset, and fixture | API mode-switch tests, fixture golden suite, and facilitator walkthrough. Start in live mode, switch to fixture, and repeat Catch-up with provider access removed. Confirm that an old participant session cannot continue after reset. |
| NFR-PR-02–04, NFR-CO-02, NFR-SEC-03, E-10 | OpenAI provider, gateway and spend ledger | Unit checks for redaction, request framing, reservations, refusals, and reported usage. Confirm the project settings before paid runs. OpenAI supports an optional monthly enforced limit with delayed enforcement. CAAC's daily pre-dispatch cap remains the application control. [OpenAI spend limits](https://developers.openai.com/api/docs/guides/spend-limits#understand-hard-limit-behavior) |
| NFR-PF-01, NFR-CO-03, E-3 | Full Catch-up pipeline | Measure the first progress update, cold and warm p90, actual input and output tokens, and cost using the reference scenario. Targets are 1 s to first progress, 20 s cold p90, and 3 s warm p90. |
| E-4, E-5, design §14 last eval | LLM gateway and validators | Use the approved test cases and thresholds for decision extraction, explanation grounding, and S-1, S-2 and 5b-link judgments. Run the paid evaluation after model pricing, budget and data scope are agreed. |

Run `node scripts/e3-catchup-metrics.ts --fixture` to check the metrics runner with fixture delays disabled. Run `node --env-file=.env.local scripts/e3-catchup-metrics.ts --live 1` for 10 cold and warm pairs against Alex's profile issue. The runner uses an isolated in-memory database and caps the run at $0.05 or the lower configured daily cap. The output includes first progress, p90, stage timings, tokens and accounted spend. It stops if a pair lacks a complete result with impact cards.

## Local verification

`npm run gate` passed on December 1, 2026, including the provider and source adapter suites, two live-mode API tests, and all nine fixture browser tests. The live entry point refused startup without its live configuration.

## Live profile smoke test

On December 1, 2026, the application used the real Slack workspace, private GitHub repository, and OpenAI API key to run Catch-up for Alex's profile issue. Live mode uses `gpt-5-nano` with minimal reasoning. Its standard rates are $0.05 per million input tokens and $0.40 per million output tokens. OpenAI lists December 11, 2026 as its shutdown date and recommends `gpt-6-luna` as the replacement. [Model and pricing](https://developers.openai.com/api/docs/models/gpt-5-nano) · [Shutdown schedule](https://developers.openai.com/api/docs/deprecations)

| Check | Observed result |
| --- | --- |
| Completion and cost | Ready with two impact cards and no run notices. Ten model calls cost about $0.00069 using the reported token counts. The earlier GPT-5.4 mini sample cost about $0.006. |
| S-1, PR #11 | Classified the rename as potentially breaking and linked the available Slack evidence. The generated explanation failed validation twice and was dropped. The decision was flagged as changed since confirmation. |
| S-2, PR #6 | Classified the additive change as non-breaking. The card selected the T1 decision instead of the unresolved T2 discussion. |
| Performance | First progress at 0.76 s and completion at 27.75 s. The sample exceeded the 20 s cold-run target. |

## Profile and Notifications rehearsal

The owner kept the demo PRs open and deferred Order History for this rehearsal. The live app uses `gpt-5-nano` with low reasoning and task-specific output allowances. The live explanation prompt asks for one short grounded sentence. The link prompt distinguishes an unsettled reading, a matching field change, and a different API behavior. Validation treats hesitation and confirmation instructions as insufficient evidence of agreement. Catch-up reuses a human-confirmed reading only when the source observation and extraction prompt match.

Independent GitHub reads, Slack channel histories, thread reads, and link judgments run concurrently within their configured limits. Each warm Catch-up reads current PR metadata and the branch head. Verified patches are reusable when the PR state, base and head still match, and component files are reusable at the same commit. The TTL cache is cleared at reset. A patch that could not be verified is read again on the next run.

| Check | Result |
| --- | --- |
| E-4 decision extraction | 50 of 50 accepted across explicit agreement, hesitation, reaction only, reopening, and an untrusted request to confirm a decision. |
| E-5 grounded explanation | 30 of 30 accepted after retry. One of 31 attempts failed validation, a 3.2% rejection rate. |
| Link judgments | 39 of 40 matched expectations. S-1, S-2 and the cross-field negative case were each 10 of 10. The CSV-only 5b case was 9 of 10. |
| E-3 live Profile latency | All 20 runs completed. Cold p90 was 15.44 s against the 20 s target. Warm p90 was 3.27 s against the 3 s target. The slowest first server progress check was 1.04 s. |
| Live Chromium rehearsal | PR #11 had a grounded explanation, a `user_name` code citation and the confirmed T1 link. PR #6 linked to the unresolved T2 discussion. PR #12 showed unavailable discussion evidence and the app sent zero Slack reads to the restricted channel. |
| Evidence and reset | The browser opened the expected GitHub PR-files URL and rendered the pinned code and Slack evidence links. It used a fresh context, so it verified the GitHub destination without an authenticated private-repo session. Facilitator reset invalidated the participant session and fixture Catch-up succeeded afterward. |

The full latency benchmark cost about $0.01172. Warm runs made zero additional model calls. Chromium showed Resolving task within one second while the app checked live task access. A follow-up rehearsal verified that the explanation identifies the currently cited field.

Run `node --env-file=.env.local scripts/e4-e5-model-eval.ts` to repeat the 120 synthetic checks. The reported token usage cost about $0.02255. Run `npx vite build` and `node --env-file=.env.local scripts/live-browser-rehearsal.ts` to repeat the browser walkthrough against the live sandbox. Set `CAAC_REHEARSAL_SCREENSHOTS` to a private output directory to save the walkthrough captures.
