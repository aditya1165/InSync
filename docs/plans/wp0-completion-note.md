# WP0 completion note: contracts (for the owner checkpoint)

| | |
|---|---|
| Status | **Accepted at the owner checkpoint, 2026-11-29.** Owner approved the nine §3.2 interpretations, the §3.3 copy and icons, the §3.4 defaults and the TypeScript 6 / ESLint 9 pins; Q1 and Q2 decided as UD-28 and UD-29 (§3.1). Committed on `wp0-contracts`, merged into `impl/increment-1`, tagged `wp0-freeze` (local). |
| Branch | `wp0-contracts`, from `impl/increment-1`, from `docs/increment-1-plan` at `684f399` |
| Plan | `docs/plans/increment-1-implementation-plan.md` §6 |
| Gate | `npm run gate`: every step green (E2E skipped until WP5 tier 5.G); no open todos |

## 1. What was built (plan §6 build steps)

| Step | Where | Notes |
|---|---|---|
| 1 Scaffold | `package.json`, `tsconfig.*.json`, `eslint.config.js`, `.dependency-cruiser.cjs`, `vitest.config.ts`, `playwright.config.ts`, `vite.config.ts`, `.nvmrc`, `Dockerfile`, `.dockerignore`, `.gitignore`, `scripts/gate.ts` | `npm run gate` runs plan §2.2's order and prints open todos per `[awaits WPn]` tag |
| 2 `shared/` | `enums.ts`, `errors.ts`, `ids.ts`, `session.ts`, `clock.ts`, `canonical.ts`, `evidence.ts`, `vocabulary.ts`, `config.ts`, `baseline.ts`, `routes.ts`, `dto/*`, `llm/schemas.ts`, `fixtures/*` | 37 routes, each with request and response schemas; 6 item DTOs; 239 vocabulary entries |
| 3 SM tables | `server/rules/sm/` | SM-1…SM-6 as data, `nextState()`, `cursorTarget()` (SM-6 cursor rule) and `allowedActions()` |
| 4 Keys | `server/rules/factKey.ts`, `server/llm/requestKey.ts` | Implemented; SHA-256 over canonical JSON |
| 5 Ports | `server/sources/ports.ts`, `server/llm/providers/provider.ts` | Read methods only; Slack error taxonomy marked provisional until E-1 |
| 6 Fixture control | `server/sources/fixture/control.ts` | Timeline mutations, faults, barriers, call counters, fake clock |
| 7 Command and query signatures | `server/commands/{pipeline-api,spend-api,human-api,result}.ts`, `server/queries/api.ts` | Stub bodies throw "not implemented yet (WP4)" |
| 8 Migration | `server/store/migrations/001_init.sql`, `server/store/db.ts`, `server/store/tableClasses.ts` | The 16 tables of design §4, with keys, unique constraints, enum CHECKs and an immutability trigger |
| 9 Session payload | `shared/session.ts` | `{persona?, admin?, epoch}`; mutation and create envelopes |
| 10 Config | `config/{roster,sources,rules,limits}.json` + `shared/config.ts` | Validated; secret-shaped values rejected (INV-13) |

The client has only a scaffold (`client/index.html`, `client/src/main.tsx`), so the client typecheck, lint and component layer run. WP6 builds the screens.

## 2. Tests first

The tests were written against stubs: `allowedActions` returned `[]`, both keys returned `''`, the migration and table registry were empty. **44 of 413 tests failed on their assertions**:
- allowedActions: 18
- schema: 16
- fact key: 7
- requestKey: 3

The 44th was a real vocabulary gap: "Excluded" had no icon. All 413 then passed. The review fixes (§4) added 6 regression tests, and the UD-28/UD-29 contract changes added 3 more, so there are now 422, all passing.

| Layer | Files | Tests |
|---|---|---|
| Unit (`test/unit/`) | 11 | 344 |
| Architecture (`test/arch/`) | 3 | 78 |
| Command, golden, API, component | — | none yet (later WPs) |

What the tests check:
- **Dependency rules:** the project has no violations. 18 deliberately bad samples under `test/arch/samples/` are each rejected by the named rule, and an `allowed/` tree with every edge design §3 allows passes.
- **Ports:** they expose only `get…`, `list…` and `read…` methods.
- **Command facades:** the pipeline facade has exactly beginRun, installObservation, submitSuggestions and finishRun; the llm facade has exactly reserveSpend and settleSpend.
- **Schema:** every table is classed; no content columns; no raw HTML in the client; no `setInterval` or cron in the server; no scenario literals in `server/` or `client/`.
- **Item DTOs:** every one requires `allowedActions`, `evidenceState` and `epoch`.
- **State machines:** exhaustive. All 6 machines are checked for every (from, event, actor, guard set) combination against rows written independently from RA §4, including UD-19, OV6-9, X2 and K3.
- **Keys:** `requestKey` is stable across key order and differs by task, input, prompt version and model. The fact key changes with each part and ignores the prompt version and model.
- **Migration:** runs on an in-memory and a file database (WAL, `foreign_keys`, `busy_timeout`). Each unique key rejects a duplicate, and every enum CHECK equals its `shared/enums.ts` list.
- **DTOs and vocabulary:** every route's samples round-trip, and every LLM output schema is strict-mode compatible. Every design §13.1–§13.3 string, the DR4 copy and NFR-TR-03's terms appear exactly once, with typed placeholders.
- **Config:** every committed config file validates, and a planted secret in any of them fails.

## 3. For the owner checkpoint

### 3.1 Questions (the design doesn't settle these) and the owner's decisions

**Decided at the checkpoint:**
- **Q1 → UD-28.** Reviewers may reaffirm Unresolved, Not a decision or Superseded after reading changed evidence. The superseding decision is preserved. The warning clears only if the save succeeds against the observation the reviewer saw. The OV6-9 flow for materially newer readings is unchanged.
  - Contracts: SM-1 `reaffirm` replaces `reconfirm`, for every human status while "Changed since analysis"; `allowedActions` offers the current status again; `decision_version.created_by = 'person_reaffirm'`; `DecisionDetail.setStatus.supersededBy` is echoed.
- **Q2 → UD-29.** A Suggested link leaves the queue when a successful re-judgment explicitly finds it unrelated, and its row is kept so it can resurface. Failed or skipped judgments leave it Suggested, and human-confirmed or human-rejected links keep their status.
  - Contracts: SM-2 `judged_unrelated` (suggested → not_suggested); `LinkJudgment.no_suggestion` carries judge_link's agreement.

Both decisions are recorded in RA v1.8 (SM-1, SM-2, §11.4), in design §4, §9, §13.3, §14 (two new rows, 89 and 90), §15 and §26, and in plan Appendix A. The 5b scenario amendment moves to UD-30.

The questions as they were asked:

| # | Question | What WP0 did before the decision |
|---|---|---|
| Q1 | SM-1: how does "Changed since analysis" clear for a status other than Confirmed? Design §4 defines a re-confirm only for Confirmed (V3). | Re-confirm is offered only for Confirmed. On Unresolved, Not a decision or Superseded, the flag stays until a material re-read replaces it or a person sets a status SM-1 allows. Alternative: allow re-affirming the same status, creating a non-material version as V3 does. |
| Q2 | SM-2: if a Suggested link is re-judged with no suggestion, does it leave the queue? K3 only defines `not_suggested → suggested`. | Not defined: the row stays Suggested and is re-scored. Alternative: `suggested → not_suggested` (system), which hides it. |

### 3.2 Interpretations to confirm

1. **`allowedActions[]` entries are `{action, enabled, reason, options}`.** Disabled actions are listed with their reason, because DR3-8 and DR4-3 need a server-supplied reason ("Evidence unavailable: retry first", "Checking evidence…"). `options` carries Set status choices (SM-1, OV6-9) and Remind later presets.
2. **New route `GET /api/decisions/:id`** for the detail panel. Neither PC §4.9 nor design §8 lists one. `GET /api/history` with no parameters returns the persona's own history (Review history).
3. **Creates (mapping, link) echo `epoch` only.** There is no prior version to send as `expectedVersion`.
4. **EvidenceRef gains `slack_thread`**, a decision's whole thread for one excerpt request. `:ref` is base64url of the ref's canonical JSON, and anything that doesn't decode to a valid ref is refused (including paths with `..`).
5. **Fixture time model.** A fixture message is identified by `(offsetMinutes, seq)` relative to reset, and its Slack ts is derived from the reset time. So the baseline's precomputed digests (A-7) must not depend on absolute timestamps; WP1's digest function has to follow this.
6. **Migrations are tracked in `PRAGMA user_version`**, so the schema stays at exactly design §4's 16 tables.
7. **Integrity checks the design implies, enforced in the schema:**
   - a human status needs its `human_version_id`;
   - Superseded holds exactly when `superseded_by` is set;
   - a snoozed item has a snooze time, and a resolved one has an outcome;
   - a verified mapping has its verifier and verified version;
   - `decision_version` rows can't be updated (a trigger, R2-1).
8. **Mappings:**
   - an outdated mapping isn't offered Verify until it is edited (K-2);
   - "could not inspect" adds Retry evidence and keeps every other action (V-25).
9. **Copy:** where the RA and the design punctuate a label differently, the design wins. For example, RA FR-IE-12 has "May affect — PR open/draft"; design §6 and §13.3 have "May affect · PR open/draft".

### 3.3 Proposed copy (77 of 239 vocabulary entries)

Every entry with `proposed: true` in `shared/vocabulary.ts` is copy the design doesn't spell out:
- Enter-screen labels;
- AI-status labels other than "AI-inferred: Agreed, not verified" (for example, "AI-inferred: Unresolved, not verified");
- relevance and signal labels;
- "Impact uncertain" reasons;
- changed-element phrasing;
- next-action labels other than "Check response fields";
- live-region messages;
- save confirmations other than "Confirmed by you";
- mapping and Facilitator labels.

Icons outside D7 and DR4-5 are proposals too.

### 3.4 Proposed config defaults (`config/limits.json`, `config/rules.json`)

| Setting | Value | Basis |
|---|---|---|
| Default window / lookback | 14 / 30 days | FR-CU-08, UD-17 |
| Slack history page size / pages per run / slice | 200 / 10 / 24 h | proposed |
| Known-thread budget | 10 | the design's own test (11 threads, budget 10) |
| Known relevant PR cap / link pairs judged per run | 20 / 8 | proposed (K-15, K3); 8 matches judge_link's decisions per call |
| Evidence TTL | 15 min | proposed (C9) |
| Concurrency LLM / GitHub / Slack | 4 / 6 / 3 | design §9 item 10 |
| Daily spend cap | $2.00 | proposed (NFR-CO-03) |
| Max output tokens: extract / explain / judge / changes | 400 / 300 / 800 / 400 | proposed |
| Prices per 1M tokens (in / out) | $0.40 / $1.60 | placeholder until E-3 picks the model |
| Access attempts: global / per IP | 120 / 60 per minute | proposed (design §11: per-IP high enough for a campus NAT) |
| Fixture latency: LLM / GitHub / Slack | 700 / 120 / 120 ms | proposed (A-6) |
| Link timing window | ±7 days | PC §4.5 (HA-18) |
| Output limits | 160 / 400 chars and 3 sentences / 200 / 8 decisions | PC §4.6 |

### 3.5 Tooling, as installed (P-1 approved the list)

- **TypeScript 6.0.3**, not 7: typescript-eslint 8.74 supports only `<6.1`.
- **ESLint 9**, not 10: eslint-plugin-react 7.37 supports only ESLint ≤ 9.
- **Node 24** is pinned in `.nvmrc`, `engines` and the Dockerfile, because it is the version installed here. Node 26 is now the Active LTS; E-6 decides the deploy version.
- **No build step for the server:** it runs on Node's built-in TypeScript type stripping (`erasableSyntaxOnly` keeps the code compatible).
- **`#shared/*` package imports** replace a tsconfig path alias. They resolve in Node, Vite, Vitest, tsc and dependency-cruiser with no extra tool.
- **better-sqlite3 13.2 ships prebuilt binaries**, including `linux-x64`, which lowers the E-6 risk. npm 12 blocked its install script, but the prebuilt binary loads.
- **Not built or run locally:** Docker and gitleaks aren't installed, so the Dockerfile skeleton is unbuilt. The gitleaks scan must run before anything is published.
- **Added later by the lanes that need them:** Fastify and its plugins, jsdiff, swagger-parser, js-yaml, lucide-react, the fonts, Testing Library, axe and `@slack/web-api`.

### 3.6 Lane read-through (acceptance: "each lane lists what it is missing")

I read plan §8–§14 against WP0 and found two gaps. Both are closed:
- `beginRun` now returns what admission captures: mapping versions and the component-set digest (design §5).
- `finishRun` now takes the explain run's `explainPin`, which applies only while that catch-up is still the displayed one (OV-8, K-13).

While recording UD-28 and UD-29, a third gap showed up: WP4's commands and queries call `rules/` functions that WP2 builds. WP0 now fixes their signatures as stubs:
- `availability()`
- `isMaterialChange()`
- `decisionFlags()`
- `linkFlags()`

Left to the lanes: WP1 owns the digest function, which follows item 5 above.

## 4. Independent review

`/code-review` (medium) ran on the staged WP0 diff on 2026-11-29. It found 1 important issue and 9 nits; all 10 are fixed and the gate is green again.

| Finding | Severity | Fix |
|---|---|---|
| The decision detail allowed `setStatus.observationId` to be null, but the Set status request requires it, so the button could always fail | important | Now non-null: a decision always has a thread observation, because every `decision_version` is read from one |
| Undo was offered on a stale link, but SM-2 has no undo row from Stale | nit | `allowedActions` offers Undo only where the item's state machine has an undo row; tests cover stale links and Candidate decisions |
| LLM output limits were defined both in `shared/llm/schemas.ts` and in `rules.json` | nit | The constant is removed; `config/rules.json` is the one source |
| `timeZone` was checked only for length | nit | Must be a real IANA zone; an invalid one gets 400, not 500 |
| `file_lines` refs allowed start > end | nit | Refined: start ≤ end |
| Non-canonical `:ref` encodings decoded to the same ref | nit | Strict variants, and decode accepts only the canonical encoding |
| The secret scan checked values, not keys | nit | Keys are checked too |
| A persona with no identity for a mode passed validation | nit | Every persona needs an entry in each identity block |
| The Dockerfile copies `fixtures/` (untracked and empty) and runs a `server/main.ts` that doesn't exist | nit | Header now says it isn't buildable until E-6 and WP7; `fixtures/README.md` keeps the folder tracked |
| The gate's file scan could crash on a dangling link, and skipped every folder named `samples` | nit | `readdirSync` with `withFileTypes`, and only `test/arch/samples` is skipped |

## 5. After the checkpoint

When you approve WP0:
1. Commit `wp0-contracts` and merge it into `impl/increment-1` with this note.
2. Tag it `wp0-freeze` (local). From then on, the frozen contracts (`shared/`, the config schemas, the SM tables, the migration, the fixture formats and the fixture-control interface) change only through the WP0 owner (plan §2.4).
3. Start the lanes.

E-1 needs the Slack sandbox (runbook Part A), and E-6 needs P-3 and a deploy go-ahead.

## 6. Contract changes accepted during the lanes (2026-12-01)

The integration owner accepted these from WP4's contract change requests and the WP2 review. All are additive except item 8, a nullability change. WP4 (`07ca5b0`, merged as `1d412d3`) implements and tests them; `test/commands/ccr.test.ts` covers CCR-2 to CCR-6.

| # | Change | Where | Why |
|---|---|---|---|
| CCR-1 | `Store` carries `env: StoreEnv` (limits, roster, sources, display lookups, baseline loader, reset hook) | `server/store/db.ts`, `env.ts` | Commands and queries need config and display data and may not import the composition root |
| CCR-2 | `FinishRunInput.partialReasons`; the saved view keeps them, and the catch-up view's Partial notice lists each reason once | `server/commands/pipeline-api.ts`, `store/rows.ts` (`SavedView`) | DR3-3's banner needs the reasons; `finishRun` didn't receive them |
| CCR-3 | `LinkJudgment` scored outcomes carry `agreement` and `signalsDisagree`. New migration `002_link_signals_disagree.sql` adds `pr_link.signals_disagree` and `ai_signals_disagree` | `pipeline-api.ts`, `server/store/migrations/` | "E with S = unrelated" (High with "signals disagree", V12) couldn't be derived from the stored columns. `001_init.sql` stays untouched; the migration number is the new `user_version` |
| CCR-4 | `Queries.getHistory(personaId, entity \| null)` and the `HistoryEvent` type export. A personal review item's events go only to its owner | `server/queries/api.ts`, `shared/dto/history.ts` | `GET /api/history` (D10, V-21) had no query behind it |
| CCR-5 | `AssessmentSuggestion.uncertainReads`, stored in `assessment.uncertain_reads_json` (column already in 001); `UncertainRead` type export | `pipeline-api.ts`, `shared/dto/cards.ts` | The card shows reads on another receiver or in comments or strings beside "Impact uncertain" |
| CCR-6 | `LinkJudgment` carries `decisionVersionId`, `threadObservationNo`, `prObservationNo`; a batch whose judged version or observations moved on is discarded (`observation_moved`) | `pipeline-api.ts` | A judgment must bind to what the judge read (OV-7 style compare-and-swap), or a stale score could land on a newer decision version |
| 7 | `queries/present.ts` takes classification, link headline and PR-state labels from WP2's `rules/classification.ts`, `headline.ts` and `prLabels.ts`, not local copies | `server/queries/present.ts` | One implementation for cards, links and the API (INV-26) |
| 8 | `impactCard.impact.certainty` is nullable: `null` for Non-breaking (PC §4.5; WP2's `classify`) | `shared/dto/cards.ts` | The card has no certainty label for a positive Non-breaking finding |

### Owner decisions on the WP2 held items (2026-12-01), applied

| # | Decision | Change |
|---|---|---|
| 9 | A removed endpoint or changed method can be Breaking, on evidence: a call to the old path in component code (a string literal; a comment, or another method's call, does not count) plus a merge into the default branch. Without a citation it stays Potentially breaking, "Impact uncertain" | `findCitations` takes `endpoints`; `citableEndpoints()` in `rules/contractDiff.ts` |
| 10 | A type change, or a required response field turned optional, is Potentially breaking, and Breaking when cited (a read of the field) and merged into the default branch. An optional field turned required stays a note (it can't break a reader) | `ChangeKind` gains `type_changed` and `became_optional`, with two vocabulary entries (`change.type_changed`, `change.became_optional`), both additive in `shared/` |

Tests: `test/unit/rules/review-fixes.test.ts` (the pinned "held" cases are now these decisions) and `contractDiff.test.ts`. Not yet wired: WP5's pipeline must pass `citableEndpoints(operations)` into `findCitations`.
