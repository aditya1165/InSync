# CAAC: Increment 1 implementation plan

| | |
|---|---|
| Status | **Decisions recorded**, 2026-11-29 (AGENTS.md step 7). The owner chose P-2 = A and approved P-1, P-5 and P-6 as recommended; P-3 and P-4 still need the owner's input (§3.1). No application code is written until the owner gives the go-ahead to start WP0. |
| Approved design | `docs/architecture/revised-design.md` at commit `5898afe`, approved for implementation by the owner on 2026-11-29 (AGENTS.md step 5). Amended at the WP0 checkpoint by UD-28 and UD-29 (design §26). Where this plan and the design differ, the design wins. Gaps found while planning are listed in §3 for decision; none is applied here. |
| Scope | Increment 1 (design §2): WP0–WP7 from design §18, run entirely on hand-written fixtures, plus E-6 and E-1, deployed. **Not in scope:** live GitHub, Slack and OpenAI adapters; E-3, E-4, E-5, E-8, E-10; the `judge_link` eval (all Increment 2). |
| Inputs | Design §1–§25; `docs/requirements-analysis.md` (RA v1.7); the parts of `proposal-claude.md` (PC) the design keeps normative (§4.5, §4.6, §4.9, §4.11, §4.12, §4.14); `docs/runbooks/scenario-runbook.md` (source for the WP7 fixtures and for E-1); `docs/architecture/plan-review-2026-11-28.md`, "Design Review Implementation Tasks (round 4)" T1–T4 |
| Branch | `docs/increment-1-plan`, from `docs/plan-review-rounds-3-4` at `5898afe`. |
| AGENTS.md steps | Step 6 (proofs of concept): E-6, E-1 and the WP2 jsdiff spike. Step 7: this plan. Step 8: WP0 → lanes → WP5. Step 9: an independent review per WP (§2.3). Step 10: §15. |

---

## 1. How to read this plan

- §2: rules for every work package (tests first, the gate, definition of done, branches and approvals).
- §3: decisions and inputs needed from the owner, and the assumptions this plan makes.
- §4: build order and lanes.
- §5: repository layout and tooling (approved, P-1).
- §6–§14: one section per work package, **in design §18's order**: WP0 → E-6 and E-1 → WP1 → WP2 → WP3 → WP4 → WP6 → WP7 → WP5. WP5 comes last because it depends on WP1–WP4. Each section has: goal, build steps, **tests first**, and **acceptance checks**.
- §15: integration, deployment and the Increment 1 exit criteria.
- §16: risks for this increment.
- Appendix A: every row of design §14's "Required proof" table, with the WP that writes its test and the WP by which it must pass.
- Appendix B: design §20 components mapped to WPs, so every requirement ID traces to a WP.

**Notation.** "§14.n" is the n-th row of design §14's "Required proof" table, numbered in Appendix A. "Design §x" refers to `revised-design.md`; "RA" to `requirements-analysis.md`; "runbook" to `scenario-runbook.md`.

---

## 2. Rules for every work package

### 2.1 Tests first

1. Write the WP's **Tests first** list before its implementation. WP0's interface stubs make the tests compile, so each one fails on its assertion. Run them and confirm they fail for the stated reason.
2. Implement until they pass. A bug found later gets a failing test before its fix.
3. A test that needs a later WP is committed as a `todo` tagged with the WP it waits for (for example `[awaits WP5]`). Most golden tests wait for WP5's pipeline. The gate prints the number of open todos per tag. **A WP isn't accepted while a todo tagged with it remains.** This keeps tests first without a red merge gate.
4. Test layers and locations (design §14, plus one addition):

| Layer | Location | Runs against |
|---|---|---|
| Unit | `test/unit/<module>/` | pure functions, adapters, the gateway |
| **Command** (added by this plan) | `test/commands/` | `commands/` and `queries/` on in-memory SQLite, with no pipeline. Gives WP4 its own proof before WP5 exists. |
| Golden (the merge gate, C8) | `test/golden/` | the whole app in-process: fixture ports, in-memory SQLite, fake clock |
| API | `test/api/` | the Fastify app through `inject` |
| Architecture | `test/arch/` | import graph, schema, source text |
| Component | `client/src/**/*.test.tsx` | React components, with Testing Library and axe |
| E2E | `e2e/` | Playwright against the server in fixture mode |

### 2.2 The gate

`npm run gate` runs: typecheck (server and client) → lint → dependency rules → unit → command → golden → API → architecture → component → E2E (only once WP5 serves the client). It then prints the open-todo counts. It is the merge gate for every merge into the integration branch (design §2, C8). CI runs the same command once a remote exists (decision P-5).

### 2.3 Definition of done (every WP)

- [ ] The WP's **Tests first** list was written first and is now green; no todo tagged with this WP remains.
- [ ] `npm run gate` is green on the integration branch after the merge.
- [ ] Every acceptance check is met, with its evidence: command output, a test name, or a screenshot for UI.
- [ ] An **independent review** of the WP's diff (AGENTS.md step 9): `/review`, `/code-review` or Codex. Every finding is fixed, or recorded with the owner's disposition.
- [ ] A completion note in the merge commit: what was built, test counts, todos left for later WPs, and the review result.

### 2.4 Branches and approvals

- Implementation starts only after the owner approves this plan and answers §3.1.
- Integration branch `impl/increment-1`, from the approved docs branch. One branch (git worktree) per lane: `wp0-contracts`, `wp1-sources`, `wp2-rules`, `wp3-llm`, `wp4-commands`, `wp5-pipeline-http`, `wp6-client`, `wp7-fixtures`. Each merges into `impl/increment-1` after its review. `main` doesn't change until the owner approves a merge.
- **No push, no remote, no GitHub repo, no deploy** without the owner's explicit go-ahead (CON-05). The E-6 hello-world deploy and the Increment 1 deploy each need their own go-ahead.
- At the end of WP0, these **freeze**: `shared/`, the config schemas, the SM tables, the schema migration, the fixture file formats and the fixture-control interface. A later change goes through the WP0 owner (design §18) and is listed in that WP's completion note.
- A change to approved design behavior goes to the owner first (AGENTS.md).

### 2.5 Scenario data stays out of code

No scenario literal (persona names, channel names, field names such as `user_name`, PR titles) appears in `server/` or `client/`. Scenario data lives in `fixtures/`, `config/` and the baseline (INV-20, NFR-MT-02). Tests may use it. Copy that names scenario things (for example §13.3's "#backend-api and #frontend") is a vocabulary template whose placeholders are filled from config.

---

## 3. Decisions, inputs and assumptions

### 3.1 Decisions (owner review, 2026-11-29)

The owner's answers are in the last column. P-3 and P-4 had no default to approve, so they stay open.

| ID | Question | Recommendation | Blocks | Outcome |
|---|---|---|---|---|
| P-1 | Approve the Increment 1 tooling in §5.2 (AGENTS.md: no technology without justification). | Approve §5.2 as listed. | WP0 | **Approved.** §5.2 as listed. |
| P-2 | **Planted error 5b can't appear as designed.** Nothing ever calls `judge_link` on the T5 / PR-G pair: <br>• PR-G changes only `ordersCsv.ts`, with no contract change, so it is relevant to none of Alex's tasks and is never a candidate or known relevant PR (design §5 stage 6);<br>• T5 names no mapped endpoint, component or changed identifier, so it passes no task's prefilter (design §5);<br>• "Scan discussions" doesn't judge links (D7).<br>So §14.22 can't pass. | **A:** amend the scenario (runbook Parts D–E, RA §12 S-5b): add an Alex task and mapping under which PR-G is a candidate PR and T5 passes the prefilter (for example an order-history component mapped to the orders list endpoint, with T5 and PR-G naming that endpoint). The default `judge_link` fixture says `unrelated` (no suggestion), and variant 5b overrides it to `implements`. No architecture change. WP7 drafts the exact texts for approval.<br>**B:** let Scan judge newly extracted decisions against open PRs in the window. That changes D7/UD-8 and adds LLM calls to every scan. | WP7's 5b fixtures; §14.22 | **A.** WP7 drafts the amendment first and the owner approves the texts before the affected fixtures are written (§13.0). |
| P-3 | Hosting provider for E-6 and the deploy. | The owner's choice among hosts that pin exactly one instance with a persistent volume (PC §4.3 lists Fly.io, Railway, Render with a paid disk). Nothing in the docs favors one; E-6 decides whether it passes. | E-6, deploy | **Open.** The owner names the host before E-6. |
| P-4 | Schedule. CON-04 ("build today, 2026-11-28") has passed. What are the target dates for the deployed Increment 1 and the ASN-04 demo? | Set both dates. This plan sizes the WPs (§4) but doesn't schedule them. | Lane staffing | **Open.** The owner sets both dates. No WP waits on them. |
| P-5 | CI. The design's merge gate runs in CI on every PR, but the repo has no remote, and creating one is publishing (CON-05). | Use the local gate (§2.2) until the owner approves a private remote. WP7 still writes `.github/workflows/ci.yml`. | CI only | **Approved.** The local gate is the merge gate. This doesn't approve creating a remote. |
| P-6 | E-1 doesn't check rate limits. In 2025 Slack announced much tighter `conversations.history` and `conversations.replies` limits for commercially distributed apps outside the Marketplace; apps a team builds for its own workspace were exempt. Ours should be exempt, but nothing run so far confirms the limits it gets, and discovery's page budget assumes normal limits. | Add one step to runbook Part B: 30 consecutive `conversations.replies` reads on the E-1 thread; record any 429 and its `Retry-After`. | E-1 | **Approved.** Added to runbook Part B as step 7, before the cleanup step (§7.2). |

### 3.2 Inputs the owner provides

| Input | Needed by | Notes |
|---|---|---|
| Host account and choice (P-3) | E-6, at the start | |
| Slack sandbox per runbook Part A: workspace, three accounts (Alex, Priya, Sam), the read-only app, its bot token as an environment secret, `#caac-e1` | E-1 | The owner posts and reacts as Part B says; the script only reads |
| Access code, admin code and session secret values | Deploy | Environment secrets only (NFR-SEC-01) |
| Go-ahead for each deploy | E-6, §15 | |
| Approval of the 5b scenario texts (P-2 = A) | WP7, before the T5, PR-G, issue and baseline fixtures | Runbook Parts C–E and RA §12 (§13.0) |

Not needed for Increment 1: the `caac-demo-target` repo, the GitHub PAT, and the OpenAI key and budget (all Increment 2).

### 3.3 Assumptions in this plan (none overruled at the 2026-11-29 review; the owner may still overrule any)

| ID | Assumption | Why |
|---|---|---|
| A-1 | LLM output validators (IDs ⊆ input, the `likely_agreed` downgrade, lengths, no PR-state or classification words) live in `server/llm/validators`. | Design §3 lists "validators" under `rules/`, but its dependency rule lets `llm/` import only two commands, and the gateway's retry needs the validators. This keeps the dependency rule unchanged. The alternative is to allow `llm → rules` (pure, so no cycle). |
| A-2 | The composition root `server/main.ts` may import every module to wire adapters by mode; nothing imports it. The dependency rules exempt it and `test/`. | PC INV-10 ("one composition root") needs one place that sees every module. |
| A-3 | Golden tests waiting on WP5 are tagged todos (§2.1). | Tests first without a red merge gate. |
| A-4 | Increment 1 requires the **Must-level** E2E tests only: §14.27 (D9 keyboard path, UD-15), §14.87 (design round 4), and the browser-only parts of §14.24, §14.26 and §14.44. The broader Playwright suite for workflows W1–W6 stays a Should. | Design §14 lists Playwright as a Should, but those rows need a browser, and UD-15 makes the core accessibility rules a Must. |
| A-5 | Fixture Slack messages carry the roster's fixture user IDs. Per-thread pseudonyms (M1, M2…) appear only in what the gateway sends, and so in the LLM fixtures. | Runbook Part E says fixture authors are "pseudonymized per thread", but the UI must name Priya and Sam ("You weren't in this thread", attributions). |
| A-6 | Fixture mode delays each LLM task and source call by a configured amount (0 in tests). | INV-10 says fixtures replay recorded latency so participants can't tell the modes apart (FR-EV-02), but record mode is gone (R2-13), so nothing is recorded. |
| A-7 | The fixture baseline seeds the T1 thread's `source_observation` and DEC-1's version, with digests precomputed by the fixture tools. | `decision_version.source_observation_id` needs an observation, and commands can't read sources. A golden test proves that reset plus the first catch-up show no "Changed since …" flag. |
| A-8 | `config/roster.json` and `config/sources.json` hold one identity block per mode (fixture now; live filled in during Increment 2). | One roster file (FR-ID-03) works for both modes. |
| A-9 | In Increment 1 the Facilitator's mode control offers Fixture only. No new copy. | The live adapters arrive in Increment 2. |
| A-10 | E-1 records only response structure, error codes and the scripted E-1 strings, never other workspace content. | The spirit of INV-33 and NFR-PR-03. |
| A-11 | Fonts and icons are bundled, not loaded from a CDN. | The laptop fallback must run offline (NFR-RL-02). |

---

## 4. Build order and lanes

```
WP0 contracts ──────────────────────────────► owner checkpoint: review the contracts, then freeze
  ├─ E-6 host check     (needs P-3 and a deploy go-ahead)
  └─ E-1 Slack smoke    (needs the Slack sandbox) ──► Slack port freeze in WP1
                 ▼
Lanes in parallel, one worktree each:
  WP1 sources (fixture adapters) │ WP2 rules │ WP3 LLM gateway │ WP4 commands + queries + store
  WP6 client (against a typed fake API)      │ WP7 fixtures + golden harness + golden tests (todo) + CI file
                 ▼  (WP1–WP4 and WP7's fixtures merged)
WP5 pipeline + http, in tiers 5.A → 5.E, each turning a tier of WP7's golden todos green;
    5.G switches WP6 from the fake API to the server and runs the E2E tests
                 ▼
§15: deploy in fixture mode (go-ahead), laptop fallback, README, walk-through, exit review
```

- **Critical path:** WP0 → WP4 → WP5 → deploy. WP4 is the largest lane.
- **Merge order into `impl/increment-1`:** WP0 → WP2, WP1, WP3 (any order) → WP4 → WP7 → WP5 tier by tier → WP6 integration (5.G).
- **Relative size:** WP0 M · WP1 M · WP2 M · WP3 M · WP4 L · WP6 L · WP7 L · WP5 L.
- **Collision control:** one directory per lane; `shared/` and the other WP0 artifacts are frozen (§2.4); WP1 and WP3 test against small synthetic fixtures under `test/`, while WP7 owns `fixtures/`.

---

## 5. Repository layout and tooling

### 5.1 Layout

Module boundaries are design §3's; the layout follows PC §4.15 with design §3's module names.

```
package.json · tsconfig.server.json · tsconfig.client.json · .nvmrc · Dockerfile
.dependency-cruiser.cjs · eslint.config.js · vitest.config.ts · playwright.config.ts
shared/       dto/ (zod, one file per route group) · enums.ts · errors.ts · vocabulary.ts · llm/ (LLM I/O schemas)
              · fixtures/ (fixture file formats) · baseline.ts (baseline format)
server/
  main.ts     composition root: mode → adapters; boot checks (A-2)
  http/       app · routes/ · session · guards · rate limits · error envelope · static SPA
  commands/   the only writer: core (tx + audit + epoch + version) · human/ · system/ · undo · reset · spend
  queries/    read-only projections: task context · cursor · decisions · known PRs · last view · review queue · item DTOs
  pipeline/   run registry · catchup · scan · explain · stages · continuation · snapshot · evidence · all updates
  rules/      sm/ (SM-1…6, allowedActions) · factKey · contractDiff · externalRefs · citations · relevance
              · classification · prLabels · confidence · headline · prefilter · availability · mappingStatus
              · materiality · decisionFlags · rotation
  llm/        gateway · requestKey · redact · pseudonyms · prompts/ · inputs/ · validators/ (A-1)
              · providers/ (fixture, fake; live in Increment 2) · variants
  sources/    ports · guards · discovery · fingerprints · digests · urls · cache · clock · fixture/ (github, slack, control)
  store/      db · migrations/001_init.sql · repos/ (read and write interfaces) · seed · tableClasses
client/src/   app/ · screens/ (Enter, CatchUp, Decisions, ReviewQueue, Dependencies, Facilitator)
              · components/ (StatusChip, EvidenceRow, ChangeCard, ListDetail, SegmentedControl, FilterChips,
                Button, LiveRegion, Notice) · api/ (client, poll, fake) · styles/tokens.css
config/       roster.json · sources.json · rules.json · limits.json   (no secrets; per-mode blocks, A-8)
fixtures/     scenario/slack/ · scenario/github/ · llm/<task>/<requestKey>.json · variants/5a.json, 5b.json
              · baselines/fixture.json
scripts/      e1-slack-smoke.ts · fixture-tools.ts
test/         unit/ · commands/ · golden/ (harness/, tier-a … tier-e) · api/ · arch/ (+ samples/) · fixtures/
e2e/          Playwright specs (fixture mode)
docs/         experiments/e1-slack-smoke.md · experiments/e6-host-check.md · experiments/increment-1-acceptance.md
```

### 5.2 Tooling (approved, P-1)

| Tool | Used for | Why this, and not something else |
|---|---|---|
| TypeScript (strict) on Node.js, the current Active LTS, pinned in `.nvmrc` and the Dockerfile | everything | Design §1 (PC D-1). E-6 confirms better-sqlite3 has a prebuilt binary for that Node version; if not, use the previous LTS. |
| npm, one `package.json`, two tsconfigs with a `shared/` path alias | build | PC §4.15; the smallest setup that shares zod types between client and server |
| Fastify, `@fastify/cookie` (signed), `@fastify/static`, `@fastify/rate-limit` | HTTP | Fastify is the design's choice (review record, "What already exists"); `inject` gives API tests without a socket. The plugins cover signed cookies, the SPA and the global plus per-IP limits without hand-written code. |
| zod (v4) | DTOs, LLM schemas, config, fixture formats | Design §3. `z.toJSONSchema` lets WP0 check that the LLM schemas suit strict Structured Outputs without the OpenAI SDK. |
| better-sqlite3 | store | Design §1 |
| `diff` (jsdiff) | reverse-applying the PR's patch | Design §6 (`reversePatch` + `applyPatch`) |
| `@apidevtools/swagger-parser`, pinned to 13.1.x | contract parsing | Design §6; the `{resolve: {external: false}}` option was verified on 13.1.0 (round 3) |
| `js-yaml` (already a dependency of swagger-parser) | parsing the contract text into an object | The parser then gets an object, never a path, so it never reads a file (INV-30) |
| React, Vite, React Router | client | React and Vite are the design's choice. The router gives the hidden Facilitator route and links from a queue item to its Catch-up card. |
| `lucide-react`; `@fontsource/ibm-plex-sans` and `-mono` | icons and fonts | Design D7 and §13.2; bundled for offline use (A-11) |
| Vitest, Testing Library, jsdom, axe-core | unit, command, golden, API, component tests | One runner for server and client, TypeScript-native |
| Playwright, `@axe-core/playwright` | the Must-level E2E tests (A-4) | Real keyboard and focus behavior; automated axe checks (§14.27) |
| dependency-cruiser | the design §3 dependency rules and the acyclic-graph check | One config expresses both "may import" rules and cycle detection (R2-4) |
| ESLint, typescript-eslint, eslint-plugin-react | `react/no-danger`, no timers in server code | §11 (no raw HTML), INV-16 |
| gitleaks | secret scan before any publish | Design §11 |
| `@slack/web-api` (dev dependency in Increment 1) | E-1 script | Increment 2's live adapter uses the same SDK, so E-1 sees the same error shapes |
| Docker (`node:<LTS>-slim`) | deploy and laptop fallback | Design §3 deployment |

**Not used, and why:** no ORM (the design specifies hand-written SQL); no client state library or data-fetching library (the server sends state; polling is one hook); no CSS framework (the §13.2 tokens are a handful of CSS variables); no mock-server library (the client's API layer is an interface with a typed fake); no OpenAI SDK or Octokit until Increment 2.

---

## 6. WP0 — Contracts (freeze)

**Goal.** Fix and review every interface the lanes share, so WP1–WP4, WP6 and WP7 can build in parallel. Design §18 (WP0: "DTOs, SM tables, ports, schema, requestKey, fact key, epoch, allowedActions"); review task T1 of the first eng review ("Freeze WP0 with the fact key, requestKey, allowedActions, the epoch in the session, and the decision key").

**Build, in order:**
1. **Scaffold:** package scripts (`gate`, `test:*`), tsconfigs, lint, dependency-cruiser rules equal to design §3 (plus A-2's exemption; `client/` may import only `shared/`), Vitest and Playwright configs, `.nvmrc`, Dockerfile skeleton, `.gitignore` (env files, `*.db`).
2. **`shared/`:**
   - Enums for every state in design §4 and §5: link states (incl. the hidden `not_suggested`), review item states, assessment status, `ai_status` ∈ {proposal, unresolved, likely_agreed, not_a_decision}, human statuses, PR state, evidence state (available, changed, unavailable, expired), window kind, run kind and status, stage names, Partial reasons, next actions.
   - The error envelope and codes: PC §4.9's plus `RESET` and `CHANGED`.
   - zod DTOs for every route: design §8 plus PC §4.9's unchanged routes. The NDJSON stream (D9) and arbitrary-event undo (D10) are dropped. Every item DTO requires `allowedActions[]`, `evidenceState` and `epoch`; every mutation requires `expectedVersion` and `epoch`. The run snapshot is `{runId, kind, stages[], cards[], notices[], status, window, coverage}`. Also the Card, the `EvidenceRef` types and the review-queue projection (per-state counts with a per-type breakdown).
   - **Vocabulary:** every label and message in design §13.1–§13.3, NFR-TR-03 and the DR4 copy, as templates with typed placeholders (`<task>`, `<date>`, `<name>`, `<channels>`…), each with its StatusChip variant and Lucide icon (DR4-5). The AI vocabulary contains no "confirmed" (INV-02). WP6 then needs no `shared/` change for T1–T4.
   - LLM I/O schemas for the four tasks (PC §4.6 as amended by design §7: at most one candidate per thread; `explain_impact` input without PR state or classification).
   - Formats of the fixture files and of the baseline, so WP1, WP3, WP4 and WP7 agree.
3. **`server/rules/sm/`:** SM-1…SM-6 transition tables as data (RA §4, as amended by UD-19, UD-21, UD-23, UD-25 and design OV6-9), and the pure `allowedActions(itemType, state, availability, flags)`. WP2 supplies the availability input; WP0 fixes its type.
4. **`rules/factKey` and `llm/requestKey`, implemented** (design §6, C11), because fixtures and the cache depend on their exact output.
5. **Ports** (`server/sources/ports.ts`): GitHubPort, SlackPort and ClockPort with read methods only, and the LLM provider interface. The Slack error taxonomy is {deleted (thread- or message-level not found), channel or access, transient, page cap}, marked **provisional until E-1**.
6. **Fixture-control interface** (used by WP1, WP3 and WP7): timeline mutations (post, edit or delete a message; add or remove a reaction; push, merge or close a PR; edit a PR body; change a component file), fault injection (per channel, thread, PR or call), barriers (pause a fetch until released), per-port call counters and a fake clock.
7. **Command and query signatures** with stub bodies: `beginRun`, `installObservation(subject, fingerprint, expectedObservationNo)`, `submitSuggestions(actor='system', epoch, batch)`, `finishRun`, `reserveSpend`, `settleSpend`, every human command, every query projection.
8. **Migration `001_init.sql`:** the 16 tables of design §4 with every key and unique constraint, the `version` columns and a table-class registry (`app` or `ops`). No content columns.
9. **Session payload** `{persona, admin?, epoch}` and the mutation envelope types.
10. **Config schemas and files:** roster (per-mode blocks, A-8; the personas from the runbook's Cast); sources (whitelisted channels, repo, contract path, workspace domain); `rules.json` (PC §4.5 as amended by design §6, with a rules version); `limits.json` (default window 14 days, lookback 30 days, page cap, known-thread budget, known-PR cap, link-judging cap, evidence TTL, concurrency LLM 4 / GitHub 6 / Slack 3, daily spend cap, max tokens per task). The design doesn't give every default value; WP0 proposes them for the owner checkpoint.

**Tests first:**
- *Architecture* (`test/arch`): every edge design §3 allows passes, and every forbidden edge fails, proved by deliberately bad sample files under `test/arch/samples/` (http → store, pipeline → store, queries → sources, llm or commands, store imported outside commands and queries, an LLM SDK outside `llm/`, any cycle); port interfaces expose no write-like methods (INV-01, FR-WONT-01/03); every migrated table has a class (INV-18); no `dangerouslySetInnerHTML` or `innerHTML` in `client/` (§11); no `setInterval` or cron library in `server/` (INV-16); no scenario literals in `server/` or `client/` (INV-20); every item DTO schema requires `allowedActions`, `evidenceState` and `epoch` (§14.15, schema half).
- *Unit:* `requestKey` is stable across object-key order, and differs by task, inputs, prompt version and model (§14.16, contract half); the fact key changes with each listed part, and not with the prompt version or model (design §6); the SM tables are exhaustive, covering allowed and forbidden transitions for SM-1…SM-6, including UD-19's rows, OV6-9 (a materially newer pending version offers Confirmed, Unresolved and Not a decision) and X2 (a resurfaced rejection stays Rejected); `allowedActions`: unavailable or expired evidence disables every resolving action but keeps Retry evidence, Remind later (impacts) and Undo or Reopen back to Needs review or Suggested (V1-C); deleted evidence doesn't block (X9).
- *Schema:* the migration applies to in-memory and file databases; on a file database WAL, `foreign_keys` and `busy_timeout` are set; each unique key rejects a duplicate (decision (channel, root_ts); assessment (PR, component, fact key); review item (persona, PR, component); observation (subject, number)).
- *Shared:* every DTO round-trips a sample; every LLM schema converts to a JSON Schema that strict Structured Outputs accepts (all properties required, `additionalProperties: false`); the AI status enum has no "confirmed"; a vocabulary snapshot contains every §13.3 string exactly once, with typed placeholders.
- *Config:* the committed config files validate; a secret-shaped value (for example `xoxb-…` or `ghp_…`) in any config file fails validation (INV-13).

**Acceptance checks:**
- [ ] `npm run gate` is green on `wp0-contracts`, and every bad-import sample is rejected.
- [ ] Every route in design §8 and PC §4.9 (minus the dropped ones) has request and response schemas; every design §13.3 string is in `shared/vocabulary` (checklist in the completion note).
- [ ] Each lane (WP1–WP7) reads WP0 and lists what it is missing before the freeze; every gap is closed.
- [ ] Independent review, then the **owner checkpoint**: the owner reviews the WP0 diff (contracts, config defaults) before the lanes start.
- [ ] The freeze is recorded with a local tag `wp0-freeze`.

---

## 7. E-6 host check and E-1 live Slack smoke

Both run alongside WP0 (design §2, §19). They need the owner's inputs (§3.2). Neither blocks the lanes; both block the Increment 1 exit.

### 7.1 E-6 host check

**Goal.** Show that the chosen host keeps the volume across redeploys, sets a cookie Safari accepts, runs better-sqlite3, and passes polling through its proxy (design §19).

**Build.** A hello-world image with the real stack (Node LTS, Fastify, better-sqlite3, one static page). Routes: `POST /login` sets a signed httpOnly, Secure, SameSite=Lax cookie; `GET /me`; `POST /counter` writes a row; `GET /counter`. A boot check refuses to start in production when `/data/.volume-marker` is missing (PC §4.11, HA-14). Deploy to the P-3 host (go-ahead first) with one pinned instance and a volume.

**Tests first.** Locally: a missing marker makes the process exit non-zero with a clear message, and a present marker lets it start; an API test checks the cookie flags.

**Acceptance checks** (recorded in `docs/experiments/e6-host-check.md`):
- [ ] The counter survives two redeploys (NFR-DP-02).
- [ ] With the volume unmounted, the app refuses to start.
- [ ] Log in, reload, `GET /me` works in Safari, Chrome and Firefox; the cookie flags are as specified (NFR-US-04, NFR-SEC-04).
- [ ] Polling `GET /counter` every 400 ms for 60 s shows each change within 1 s, with no proxy caching (the transport for NFR-PF-01).
- [ ] HTTPS only; the HSTS header reaches the browser.
- [ ] Exactly one instance; the host's restart behavior is noted.
- If any check fails: report to the owner with options (another host; `node:sqlite` as the fallback, PC R11) before WP5's deploy work.

### 7.2 E-1 live Slack smoke (runbook Parts A and B)

**Goal.** Confirm that the read-only bot reads the root, replies, reactions, edits and permalinks, and record Slack's exact responses for deletions and for a lost channel, before the Slack port freezes (design §19, D19; X7, X9, PA6-1).

**Prerequisite.** The owner has done runbook Part A: the workspace, three accounts, the "CAAC (read-only)" app with read-only scopes only (`channels:history`, `channels:read`, `reactions:read`, `users:read`), the bot token as an environment secret, and the bot invited to `#caac-e1`.

**Build.** `scripts/e1-slack-smoke.ts`:
- calls only read methods, from an allowlist (`conversations.history`, `conversations.replies`, `conversations.info`, `chat.getPermalink`, `users.info`);
- refuses any channel other than `#caac-e1` and `#caac-e1-left` (by ID);
- prints a structural summary only: timestamps, user IDs, the `edited` field, `subtype`, reply counts, reaction names and users, the permalink format and verbatim error codes. It prints no message text except the scripted E-1 strings (A-10).

**Tests first** (with a fake Slack client): the script refuses other channels; it never calls a method outside the allowlist; its output contains no text beyond the E-1 strings.

**Steps.** Runbook Part B, steps 1–8, exactly as written (step 7, the rate-limit check, was added under P-6). The owner posts, edits, deletes and reacts; the script reads after each step.

**Acceptance checks** (recorded in `docs/experiments/e1-slack-smoke.md`):
- [ ] Step 1: the root, the reply and the reaction are readable with user IDs; CAAC's permalink format equals the copied link and `chat.getPermalink` (§14.23).
- [ ] Step 2: the edited text comes back with the same `ts` and an `edited` field.
- [ ] Step 3: a deleted reply in a readable thread is recorded (missing, or a placeholder).
- [ ] Step 4: reading a deleted lone root records its error (expected: a thread-level "not found" such as `thread_not_found`).
- [ ] Step 5: a deleted root with replies is recorded (a placeholder with the replies, or an error).
- [ ] Step 6: the channel the bot was removed from records its error (expected `not_in_channel` or `channel_not_found`); CAAC must map it to a failure, never a deletion.
- [ ] Step 7 (P-6): 30 consecutive `conversations.replies` reads on the step-1 thread; any 429 is recorded with the read count it came at and its `Retry-After`. If the recorded limit can't support the Slack page budget in `limits.json`, take it to the owner before changing the budget.
- [ ] Step 8: `#caac-e1` is removed from the whitelist.
- [ ] **Slack port freeze:** WP1's error taxonomy and permalink builder are updated to the recorded responses, and the "provisional" marker is removed. **If a recorded response doesn't fit design §4/§5 as written** (for example, if no thread-level "not found" exists for a case X7 relies on), stop and take it to the owner before changing the design.

---

## 8. WP1 — Sources (fixture adapters first)

**Goal.** Read-only ports whose fixture adapters behave like the live services in every way the design relies on, plus guards, discovery, fingerprints and digests, URL builders, the TTL cache and the clock. Design §18 (WP1), §5 stages 2–3, §9 item 4; review task T4 of the first eng review.

**Build:**
1. **Fixture GitHub adapter:** issues assigned to a login, with PRs filtered out (the E-8 note in PC §9); PRs updated since a time; the PR object (`head.sha`, title, body, state open, draft, merged or closed, base branch, author, timestamps); PR files with `patch`, `additions` and `deletions` (a fixture may omit or truncate the patch); file contents at a ref; the default-branch tree with blob SHAs. Timestamps are rebased on the clock.
2. **Fixture Slack adapter:** `history` with `oldest`, `latest`, cursors and a configurable page size; whole-thread `replies`; reactions; edits; deletions (shaped as E-1 records them); channel errors; permalinks. It implements the fixture-control interface (timeline, faults, barriers, counters).
3. **Guards:** channel and repo whitelists refuse before any call (S-3's channel is never fetched); a window guard with the bounded exceptions: the lookback of up to 30 days in whitelisted channels (UD-17), known decision threads, allowlisted threads referenced by candidate PRs, and tracked PRs (UD-24, UD-26).
4. **Discovery primitives:** from `history(oldest = since − lookback)`, roots created at or after `since` (even with no replies) or with `latest_reply` at or after it; fixed time slices with a page budget, returning the covered slices and the position inside a partly read slice (the continuation registry itself is WP5's); the known-thread rotation order (the later of `last_checked_at` and `last_failed_at`, oldest first) within a budget, reporting N of M; referenced-thread extraction from PR title and body permalinks, allowlisted or not (X-5).
5. **Normalization, fingerprints and digests:** thread fingerprint (normalized content incl. edits and reactions); PR fingerprint (head SHA, title, body, files patch, state, base branch); component fingerprint (path blob SHAs at default-branch head); per-message SHA-256 digests; hunk and line-range digests for citations. A pinned-revision read reports its outcome only.
6. **Error mapping:** a thread- or message-level "not found" → deleted; channel or access errors → failure; 429 and timeouts → failure; the page cap → page cap (Partial upstream). Provisional until E-1.
7. **URL builders** for allowlisted hosts only (INV-14): the Slack permalink (format from E-1), a GitHub PR, its files, a file at a commit with lines.
8. **TTL raw cache** per thread and PR, in memory only, cleared on reset; the real and fake clock.
9. **A port contract test suite** that every adapter must pass: the fixture adapters now, the live ones in Increment 2.

**Tests first** (`test/unit/sources`, plus the contract suite):
- Whitelist guard: a non-whitelisted channel or repo is refused with zero calls (S-3, FR-SRC-03).
- Window guard: in-window reads allowed; lookback roots allowed only within 30 days and only in whitelisted channels; a tracked PR may be re-read outside the window (UD-24, UD-26).
- Discovery: an unreplied root created in the window is found (R2-6); a reply in the window on a root older than the window (within the lookback) is found (§14.8, unit half; C3); a root older than the lookback isn't read; slices with a page budget report covered slices and the in-slice position (unit half of §14.32 and §14.45).
- Rotation: least recently attempted first, using the later of the two timestamps; a thread that always fails doesn't starve the others (§14.61, unit half); N of M is reported.
- Fingerprints: a same-timestamp edit and a reaction removal each change the thread fingerprint; identical content gives an identical fingerprint; a PR body edit, a merge with an unchanged head and a base-branch change each change the PR fingerprint; a component blob change changes the component fingerprint (unit inputs to §14.19, §14.57, §14.79).
- Digests: per-message digests are stable and change only for the edited message (§14.66, unit half).
- Referenced threads: permalinks in a PR title or body are extracted with channel and timestamp, allowlisted or not (X-5).
- Error mapping: `thread_not_found` → deleted; `channel_not_found` and `not_in_channel` → failure (§14.75, unit half; X7); 429 → failure.
- Time rebasing: the same normalized output with the clock 30 days later (E-9, unit half).
- URL builders refuse non-allowlisted hosts and produce E-1's permalink format.
- GitHub fixture: the issues listing excludes PRs; PR files carry `additions` and `deletions`; a missing patch is modeled.

**Acceptance checks:**
- [ ] All the tests above and the port contract suite are green for the fixture adapters.
- [ ] After E-1: the Slack error taxonomy and permalink builder match `docs/experiments/e1-slack-smoke.md`, and the "provisional" marker is gone (Slack port frozen). WP1 may merge before E-1 with the marker in place; Increment 1 can't exit with it.
- [ ] Nothing is written anywhere except the in-memory TTL cache (inspection; WP7's canary test proves it end to end).
- [ ] Independent review.

---

## 9. WP2 — Rules (pure)

**Goal.** The deterministic core: patch-derived contract diff, external-`$ref` walk, receiver-traced citations, relevance, classification and PR-state labels derived at read time, pair-wide link confidence and the headline, the prefilter, evidence availability, mapping verification, materiality and the changed-decision flags. Design §6, §9 item 9; PC §4.5 as amended. Review task T5 of the first eng review.

**First, a spike** (AGENTS.md step 6). Run jsdiff's `parsePatch`, `reversePatch` and `applyPatch` on header-less, GitHub-style hunks produced by the Git fixture (including multi-hunk patches and "\ No newline at end of file"), and run swagger-parser 13.1.x with `{resolve: {external: false}}` on a contract with local and external `$ref`s. Record the result in the completion note. A real GitHub patch stays unverified until E-8 (Increment 2).

**Build:**
1. **`contractDiff`:** the base contract is the head contract with the PR's own contract patch reverse-applied; a completeness check (the patch's added and removed line counts equal the file's `additions` and `deletions`); parse both sides via js-yaml and swagger-parser with external resolution off; walk for any `$ref` not starting with `#/`; diff the mapped operation (normalized method and path template): fields removed, added or possibly renamed, and path or method changes. The result is a change set, or "Impact uncertain" with its reason.
2. **`citations`:** read accesses (`.f`, `?.f`, `['f']`, destructuring) on the mapping's response identifiers only; a comment- or string-only match or another receiver gives "Impact uncertain" with the line; a citation records the component commit SHA, path, lines, blob SHA and digest.
3. **Relevance** (PC §4.5), **classification at read time** (design §6, incl. "Affects main" only for merges into the default branch), **PR-state labels** incl. UD-27, and the DR4-6 neutral flag.
4. **Confidence** from E, O, T and S (design §6: E is always High; the "signals disagree" flag); signal C shown per task and never in the shared score (R2-15); the **link headline**, incl. K-5.
5. **Prefilter** (design §5), using candidate and already-known relevant PRs.
6. **`availability(citedSubjects, observations, now, ttl)`** → available, unavailable or expired: no current observation → unavailable (OV5-3); `last_failed_at` later than `last_checked_at` → unavailable; older than the TTL → expired; a deleted source no longer counts (X9). One function for queries and commands (W2).
7. **Mapping verification** derived at read time: verified only while `verified_version = mapping_version` and the mapping isn't outdated (K-2).
8. **Materiality and flags:** whether a new reading changes the proposition, status or evidence set; "Changed since confirmed", "Changed since reviewed" and "Changed since analysis" by human status and digests (K-6, OV4-16, W4, OV5-4).
9. Every threshold read from `rules.json`; the rules version changes with it.

**Tests first** (`test/unit/rules`, with a Git fixture built at test time by the `git` CLI in a temporary folder):
- §14.9: a comment-only mention and `session.user_name` → "Impact uncertain"; `profile.user_name`, `profile?.user_name`, `profile['user_name']` and `const { user_name } = profile` → cited.
- §14.21: the PR's own change is found while the PR is open and after an ordinary, squash and rebase merge; a base-branch edit after the fork isn't attributed to the PR; a release-branch merge isn't "Affects main"; a head change during retrieval gives a consistent result.
- §14.31: local fragments resolve; an external `$ref` gives "Impact uncertain" with its reason; instrumented file and network resolvers record zero reads (INV-30).
- §14.50: a file with no `patch`, a two-hunk patch missing its last hunk, bare `@@` hunks and one with "\ No newline at end of file".
- §14.86, unit half: "Closed · not merged" and "Merged into <branch> · not main" with Potentially breaking.
- §14.40, unit half: the confidence table, including E with S = unrelated → High with the flag; C never changes the score.
- The relevance table, incl. Excluded for S-4's noise; the classification table, incl. INV-09 (no citation never means "no impact"; Non-breaking only from the additive-only rule); the headline (FR-DL-08, K-5).
- Prefilter: an S-4 thread is rejected (§14.11, unit half); a thread passes through a known relevant PR (V2-B), DEC-n or a permalink, an endpoint path, a changed identifier or the component name.
- Availability: every combination of no observation, a later failure, an expired check, a deletion and a healthy subject; each item type's cited subjects (a decision: its thread; a link: the thread and the PR; an impact: the PR, the component files and the threads the PR references) (unit half of §14.62 and §14.63).
- Mapping verification (K-2, V1-B); materiality and flags (K-6, OV4-16, W4, OV5-4).
- E-2 on the runbook's contract edits: PR-A gives "removed `user_name`, added `display_name` (possible rename)"; PR-B is additive only; PR-C replaces `email_opt_in` with a `channels` object; PR-F changes no contract.

**Acceptance checks:**
- [ ] All green; `rules/` imports nothing internal and does no I/O (dependency rules plus the instrumented test).
- [ ] The spike result is recorded.
- [ ] Changing `rules.json` changes the rules version (test).
- [ ] Independent review.

---

## 10. WP3 — LLM gateway, fixture replay, variants 5a/5b

**Goal.** The only path to a model: request keys, redaction, pseudonyms, versioned prompts, strict schemas, validators, one retry, worst-case spend reservation and a concurrency limit of 4; and a fixture provider that replays hand-written outputs by request key, with variants 5a and 5b. Design §7, §9 item 8; PC §4.6.

**Build:**
1. **Input builders** per task, minimized (NFR-CO-02): `extract_decisions` (one thread: IDs, per-thread pseudonymous authors, text, reactions); `explain_impact` (rule-verified facts only, never PR state or classification; W5); `judge_link` (one PR plus at most 8 candidate decisions). `extract_changes` is a Should, built last if time allows.
2. **Redaction** (PC §4.12 patterns) and **per-thread pseudonyms**; the server keeps the mapping.
3. **Prompts** with versions; the system prompt frames data as untrusted (NFR-SEC-02).
4. **Validators** in `server/llm/validators` (A-1): IDs ⊆ input (INV-04, NFR-TR-02); `likely_agreed` requires agreement from another author, else it is downgraded to `unresolved`; at most one candidate per thread; explanation of at most 3 sentences and 400 characters; no identifier-like token absent from the input; no PR-state or classification wording (W5); `next_actions` from the fixed list; mentioned identifiers must appear verbatim.
5. **Gateway flow:** request key → cache or fixture lookup → `reserveSpend` at worst case → dispatch → validate → one retry with the errors appended (a separate reservation) → `settleSpend` → a result, or failed (uncertainty labels). Ledger rows record purpose, model, tokens, cost, latency and outcome, never prompt content.
6. **Fixture provider:** outputs at `fixtures/llm/<task>/<requestKey>.json`; a missing fixture is treated as an LLM failure (PC §4.11); variants 5a and 5b override outputs only here (INV-11); configured latency (A-6).
7. **Fake provider** for tests: scripted outputs, delays, and a crash after dispatch.

**Tests first** (`test/unit/llm`):
- §14.16: the cache, the fixtures and the variants resolve through the same `requestKey` (C11, INV-25).
- E-7 / NFR-PR-02: every planted secret pattern from PC §4.12 is masked; field names such as `api_key` are kept.
- Pseudonyms are stable per thread; real user IDs never appear in a request.
- Validators: forged IDs are rejected (INV-04); `likely_agreed` without another author's agreement is downgraded; the planted 5a output (citing Sam's reply) passes validation (OVC1; §14.5, unit half); the planted 5b output passes; an explanation that says "merged" or "Breaking" is rejected (W5); over-length output is rejected.
- Retry: invalid then valid succeeds; invalid twice → failed, with no third call (NFR-RL-03; §14.73, unit half).
- Spend (§14.37, unit half, against an in-memory ledger fake of WP0's interface): racing requests near the cap never push settled plus outstanding above it; the reservation uses max tokens × price; a retry reserves separately; a refusal makes zero provider calls; a crash after dispatch leaves the reservation counted against its own day.
- The `explain_impact` input never contains PR state or classification (W5).
- The system prompt carries the untrusted-data rule; the data block is JSON whose items carry IDs.

**Acceptance checks:**
- [ ] All green; no prompt content reaches the logs (log-capture test).
- [ ] Only `server/llm` may import an LLM SDK (rule in place for Increment 2).
- [ ] Independent review.

---

## 11. WP4 — Commands, queries and store

**Goal.** The single writer and the read side: transactions with audit, the epoch fence, optimistic concurrency, observation installs and compare-and-swap publication, decision versions, links, assessments and reviews, undo-latest, reset, the spend ledger, owner scoping and the typed review queue. Design §4, §9; review task T2 of the first eng review. **The largest WP:** build it in the steps below, each with its tests first.

**Build:**
1. **Store:** open the database (WAL, `foreign_keys`, `busy_timeout`); migrations; repositories with separate read and write interfaces (queries get only the read one); the transaction helper; the seed loader for `fixtures/baselines/<mode>.json`; reset (epoch + 1, abort hook for runs, cache-clear hook, delete the `app` tables, load the baseline, all in one transaction); the volume-marker helper.
2. **Command core:** one wrapper for every command: epoch fence (409 RESET), version check (409 CONFLICT with the current state), audit row in the same transaction (INV-12), owner scoping (R2-11).
3. **Human commands:**
   - Mappings and task links: a material edit (path, endpoint, response identifier) bumps `mapping_version` and clears verification in the same transaction; verifying bumps only `version` (V1-B); removal is soft and undoable.
   - Decision status: binds `versionId` and `observationId`, else 409 CHANGED; Superseded requires `supersededBy` (OV4-15); a re-confirm after "Changed since analysis" saves a non-material version with the displayed fingerprints (V3).
   - Link review: binds `decisionVersionId`, `threadObservationId` and `prObservationId`, else 409 CHANGED; Reject records `rejected_at_head_sha`.
   - Review-item actions: bind `assessmentId`, else 409 CHANGED (OV6-4); Confirm, Not relevant, Dismiss, Remind later (1 hour; tomorrow 09:00 in the browser time zone sent with the request) and Reopen; due snoozes flip lazily on read.
   - Every resolving command and Undo re-check eligibility through `rules/` (availability and `allowedActions`), with zero source calls (INV-26).
4. **Undo-latest:** restores the before-snapshot of the latest non-undone human event on the entity, as a new version; another persona's later action returns 409 CONFLICT showing it; never moves `current_version_id` (V-21); derived state is recomputed, not undone.
5. **System commands:**
   - `beginRun` captures the epoch, window kind, upper bound, each mapping version and the task's component-set digest.
   - `installObservation`: compare-and-swap on `expectedObservationNo`; an identical fingerprint reuses the current observation and sets `last_checked_at`; a failed fetch sets only `last_failed_at`; a pinned-revision read records only its outcome; a thread-level "not found" sets `deleted_at`.
   - `submitSuggestions`: compare-and-swap on the analyzed observations, mapping versions, component-set digest and epoch, else discard and flag the run Partial; decisions keyed by (channel, root_ts) with a new version only on a material change; AI writes limited to `ai_*` columns, new versions and `current_version_id`; links: suggested, hidden `not_suggested`, `ai_*` on decided rows, `judged_at`, `ai_judged_head_sha`, the X2 resurfacing rule and re-queue on material versions; assessments keyed by fact key (reuse only `ready`; regenerate `failed`; Outdated and re-queue only on a fact-key change); the review item's current pointer and `updated_since_review`.
   - `finishRun`: the status; the cursor moves only for an automatic, fully covered Ready run with no discards, to its bound or the bound of the run that began the continuation (W1); `last_view_json` by compare-and-swap on `last_run_id`; an explain run updates its card's pinned assessment only if `last_run_id` still equals its `runId` (OV-8); the `catchup_run` row.
   - `reserveSpend` and `settleSpend`: atomic, worst case; an unsettled attempt stays counted.
6. **Queries:** task context, mappings, cursor, prior assessments, decision versions with derived flags, known relevant PRs (capped), the last-run view, and the typed review queue (impacts personal; links and decision statuses shared; Needs review, Remind later and Resolved with per-type counts; Resolved membership through material lineage; uncertain items first); item DTOs carry `allowedActions`, `evidenceState` and `epoch`; everything is scoped to persona and epoch.

**Tests first** (`test/commands`; the end-to-end golden versions are WP7's):
- *Core:* every mutation writes exactly one audit row inside its transaction (INV-12); a stale epoch → RESET with nothing written (§14.13, command half; INV-17); a stale version → CONFLICT with the current state.
- *Scoping:* another persona's review item, run, view or undo → not found, with no audit row (§14.36, command half; INV-32).
- *Mappings:* a material edit bumps `mapping_version` and clears verification; verify and unverify re-queue nothing (§14.41, command half; V1-B, R2-16).
- *Decisions:* the same (channel, root_ts) keeps the same DEC-n with no duplicates (§14.2, command half; INV-21); a materially different reading creates a pending version and the human status stays on its version (§14.29, command half; the R2-1 P0); a non-material re-confirm keeps links current (OV-5); a stale `versionId` or `observationId` → CHANGED with nothing saved; Superseded without `supersededBy` is refused (§14.58, command half); OV6-9's offered statuses.
- *Links:* a stale `decisionVersionId`, `threadObservationId` or `prObservationId` → CHANGED (command halves of §14.52, §14.70, §14.83); a material version flags and re-queues a decided link (V5); an AI judgment on a decided row goes only into `ai_*` (W-3); `not_suggested` rows stay out of the queue and counts (K3); a rejected link whose PR has a new head that the AI now matches resurfaces and stays Rejected (X2); an evidence-only refresh doesn't resurface it (OV6-5).
- *Assessments and reviews:* two PRs with identical patches keep separate assessments (§14.18); a fact-key change → Outdated, re-queue and `updated_since_review`; the same fact key with a new prompt version regenerates the explanation and keeps the review state (OV4-9); a failed assessment is never reused (OV5-13); a stale `assessmentId` → CHANGED (§14.84, command half).
- *Observations:* an install whose subject moved on is refused (OV4-11); an identical fingerprint reuses the observation and sets `last_checked_at` (V1-A, OV4-3); a failed fetch sets only `last_failed_at`; a pinned read records only its outcome (OV5-5); a thread-level "not found" sets `deleted_at`.
- *Publication:* a batch analyzed against a stale observation, mapping version, component-set digest or epoch is discarded and flagged (command inputs to §14.19, §14.57, §14.79).
- *Cursor and view:* the INV-22 matrix (automatic, full coverage, no discards and Ready moves it; Partial, custom and discarded runs don't); a completed continuation moves it to the starting run's bound (W1); `last_view_json` compare-and-swap; the explain-run guard (OV-8).
- *Eligibility:* every resolving command and Undo refuse on unavailable or expired evidence with zero source calls (command halves of §14.14 and §14.56; INV-26); Undo and Reopen back to Needs review or Suggested are allowed (V1-C).
- *Undo:* another persona's later action → CONFLICT showing it; repeated undo walks back to v1 (§14.4, command half); undoing a re-confirm brings "Changed since analysis" back (K-6); undo never moves `current_version_id` (V-21).
- *Queue:* per-state counts with a per-type breakdown; a shared action updates both personas; Resolved includes a link confirmed on the current version and a decision with a current human status (OV4-8); a non-material re-confirm changes no counts (OV5-12); uncertain items first; due snoozes flip on read; "tomorrow" uses the request's time zone (FR-RV-09).
- *Spend:* reserve and settle are atomic; the ledger survives a reset (`ops`); an unsettled attempt counts against its own day (§14.37, ledger half; INV-31).
- *Reset:* the `app` tables are cleared, the baseline loaded and the epoch incremented in one transaction; the `ops` tables are untouched (INV-18); a mode or variant change implies a reset (FR-EV-04).

**Acceptance checks:**
- [ ] All command tests green. `store/` is imported only by `commands/` and `queries/`; `queries/` uses only read repositories; `commands/` imports no source or LLM module (dependency rules).
- [ ] Two independent reviews: one focused on `installObservation`, `submitSuggestions` and `finishRun` (where the earlier P0 and most compare-and-swap findings sat), one on the rest.

---

## 12. WP6 — Client (including design-review tasks T1–T4)

**Goal.** The six screens of design §13 with the §13.2 tokens and components and every §13.3 state. The client renders only server-supplied labels and `allowedActions`, polls runs, and shows evidence in the app. It is built against WP0's DTOs with a typed fake API until WP5 lands (5.G).

**Build:**
1. **Shell:** §13.2 tokens as CSS variables; IBM Plex; the `</>` mark and Lucide nav icons (D7); landmarks, the focus ring and the polite live region (D9); `ListDetail` at 60/40; an API client for the error envelope (RESET → the full-screen "This session was reset by the facilitator. Pick a persona to continue."; CONFLICT → "<name> changed this at <time>. Reloaded."; network → "Couldn't save. [Retry]"); the polling hook (about 400 ms); the typed fake API.
2. **Components:** `StatusChip` (variants from the vocabulary, incl. DR4-5), `EvidenceRow`, `ChangeCard`, `SegmentedControl` (nothing selected; review choices only), `FilterChips` (DR3-7), `Button` (equal-weight review buttons), `Notice`.
3. **Screens:**
   - **Enter:** access code, then persona; the study persona lock shows a read-only chip (D10).
   - **Catch-up:** task picker and its empty states; stage strip and card skeletons; progressive cards in relevance order, an expanded card never moving (D3); the freshness and coverage line; one Partial banner (DR3-3); the dropped-explanation card (DR3-4); the evidence panel with the inline excerpt and "Open original (needs access)"; the "AI suggestion · not a verified fact" badge; advisory next actions (D1); four equal review buttons and "No code is modified automatically"; inline Undo; "You're caught up" (D6); the All-updates fallback; an interrupted run (404) with Retry.
   - **Decisions & links:** Scan discussions; the list (D11) with DR3-1's stacked Status cell; the detail: quoted messages → readings (DR3-6) → Set status → Linked PRs; "You weren't in this thread" (FR-DL-13, Should); the DR3-5 notice on 409 CHANGED.
   - **Review queue:** state tabs and `FilterChips` (DR3-2); list and detail with the item header (D2); evidence first; review history and Undo; Remind later with 1 hour and Tomorrow 9:00.
   - **Dependencies:** the mapping list and "Selected mapping details", incl. response identifiers; add, edit, remove, verify.
   - **Facilitator** (hidden route, admin code): mode (Fixture only, A-9), variant, study persona, reset; log export (Should).
4. **Design-review build tasks T1–T4** (review record, "Design Review Implementation Tasks (round 4)"; tick each there when shipped):
   - **T1 — stacked link chips and the deleted-thread notice (DR4-1, DR4-2).** On linked PR rows and Link queue items, the earlier-state chip ("Confirmed for the earlier reading" / "Rejected for the earlier reading") comes first, then "⚠ Decision changed since this link was decided", then "⚠ PR changed since this link was rejected", each on its own line, with Confirm link and Reject on the right. A fully deleted thread replaces the quoted messages with "This Slack thread was deleted. CAAC keeps only the stored readings below."; a single deleted reply keeps its "Deleted in Slack" slot. Verify: §14.87 (component + E2E).
   - **T2 — "Checking evidence…" and refused-save notices (DR4-3, DR4-4).** When an expired item's card renders or its detail opens, fetch `GET /api/evidence/:ref` at once; show an inline spinner and disable the resolving buttons as "Checking evidence…" with `aria-busy`; success enables them silently; failure shows "Evidence unavailable: retry first". On 409 CHANGED for a link or impact, reload it in place, clear any selection, show DR4-4's cause-specific amber notice above the buttons and move focus to it; the card keeps its place (D3). Verify: §14.87; §14.27 for the announcement.
   - **T3 — StatusChip variants and the neutral classification (DR4-5, DR4-6).** Neutral, warning and tag variants with the §13.2 icons; `--danger` is never used for a person's decision; the classification chip turns neutral beside "Closed · not merged" or "Merged into <branch> · not main", and regains its colour when the PR is reopened or merged into the default branch. Verify: §14.87; axe colour contrast.
   - **T4 — announcements and reading order (D9 items 4–5).** The live region announces a failed re-check ("Couldn't check the evidence. Retry evidence is available.") and stays silent on success; stacked chips are read in their visual order. Verify: §14.27 (E2E + axe).
5. The "expanded full evidence" study event (FR-EV-06, Should; R2-17).

**Tests first** (component tests now, against the fake API; E2E tests written now and tagged `todo [awaits WP5]`):
- §14.25: an expanded card never moves while later cards arrive (D3).
- §14.26: Confirm is enabled without opening the full evidence. With unavailable evidence, every resolving action on all three item types is `aria-disabled`, with the reason linked by `aria-describedby`, and Retry evidence is the next Tab stop; Undo and Reopen back to Needs review or Suggested stay enabled; the buttons are exactly `allowedActions`.
- §14.24: every design §13.3 state renders its exact vocabulary copy and next action (one component test per row).
- §14.44, component half: a changed decision shows the same state on the Status cell, the discussion row, the link headline and the queue item; one Partial banner with one [Refresh]; a dropped explanation keeps its facts in place; `FilterChips` counts; the DR3-5 notice clears Set status and takes focus.
- Component halves of §14.47 (K2 banner lines; a no-mapping run shows only its card), §14.62 (a link DTO with "Evidence unavailable" shows exactly the API's actions), §14.67 ("Marked unresolved by <name>", "Changed since reviewed") and §14.81 ("New since reviewed" vs "New since confirmed").
- §14.87 (T1–T3): the stacking order; the deleted-thread notice; "Checking evidence…" then enabled or the failure; DR4-4 notices with focus; DR4-5 variants with no `--danger` on decisions; DR4-6's neutral classification.
- §14.27 (E2E + axe; T4): the keyboard-only core flow (task picker → cards → evidence → review buttons); arrow keys in lists; Esc closes panels; a visible focus ring; landmarks; the live region announces stages, arriving cards, the end of a run incl. Partial, and a failed re-check, never a successful one; chips read in visual order.
- axe colour contrast on every token pairing (§13.2: at least 4.5:1).
- No review option is preselected (NFR-TR-05).
- §14.12, client half (Should): expanding the full evidence posts "expanded full evidence".

**Acceptance checks:**
- [ ] Component tests green against the fake API; after 5.G, the E2E tests green against the real server in fixture mode.
- [ ] T1–T4 each meet their "Verify" line and are ticked in `plan-review-2026-11-28.md`.
- [ ] The client imports only `shared/` (dependency rule) and contains no status-to-action logic (inspection: it never re-encodes a state machine).
- [ ] Visual check against the approved mockups, with design §13's text winning where they differ; `/design-review` run on the built screens (the review record asks for visual QA after implementation).
- [ ] Independent review.

---

## 13. WP7 — Fixtures, golden suite and CI

**Goal.** The reference scenario as hand-written fixtures copied from the runbook, the baseline, variants 5a and 5b, the fixture tools, the golden harness and every golden test (as todos until WP5), the canary test and the CI file. Design §2, §14, §18; R2-13.

### 13.0 Scenario amendment for 5b (P-2 = A), first

Before writing the T5, PR-G, issue or baseline fixtures, WP7 drafts this amendment for the owner's approval:
- **Runbook Part C:** T5's text names the orders list endpoint.
- **Runbook Part D:** PR-G's change and body name the same endpoint; a new issue for Alex's order-history task; the order-history component file on `main`.
- **Runbook Part E:** the order-history mapping (component → orders list endpoint) and the new task link.
- **RA:** §12 S-5b updated, and a new UD entry (UD-30; UD-28 and UD-29 went to the WP0 checkpoint) recording why.
- **Expected results:**
  - With no variant, T5 passes the new task's prefilter, PR-G is a candidate, and the default `judge_link` fixture says `unrelated`, so no link is suggested.
  - With 5b, exactly one (wrong) `implements` link appears (§14.22).

No architecture change: design §5 and D7 stay as written. Once the owner approves, the fixture texts are copied from the runbook like every other row in §13.1.

**Acceptance:** the owner has approved the drafted texts; the S-1…S-4 and 5a golden expectations are unchanged by the new task.

### 13.1 Fixture content (source: the runbook)

Texts, authors and structure are copied **verbatim** from the runbook (its "One source of truth" row). Timestamps are relative to reset time and fall inside the 14-day window; T5 and PR-G are within ±7 days of each other (signal T).

| Runbook | Fixture | Content |
|---|---|---|
| Cast | `config/roster.json`, fixture block | Alex (frontend, the study persona), Priya (backend lead), Sam (backend); synthetic Slack user IDs and GitHub logins (A-5, A-8) |
| Part A channels | `config/sources.json` fixture block; `fixtures/scenario/slack/channels.json` | `#backend-api` and `#frontend` whitelisted; `#product-internal` exists and isn't whitelisted (S-3) |
| T1 (S-1) | `fixtures/scenario/slack/T1.json` | Priya's proposal root; Sam's "Agreed. …" reply; Sam's ✅ reaction on the root; its permalink goes in PR-A's body |
| T2 (S-2, 5a) | `T2.json` | Priya's root; Sam's non-agreeing reply (5a cites it) |
| T3 (S-3) | `T3.json`, in `#product-internal` | never fetched in a normal run; PR-C's body links it |
| T4 (S-4) | `T4.json` | the three noise messages (Sam in `#backend-api`; Alex and Priya's reply in `#frontend`) |
| T5 (S-5b) | `T5.json` | Priya's root; Sam's "+1, agreed."; no PR mentions it; names the orders list endpoint (§13.0) |
| Part D, files on `main` | `fixtures/scenario/github/files/main/…` | `openapi.yaml`, `ProfileSettings.tsx` and `NotificationPreferences.tsx` verbatim; the other listed files small and realistic, every `$ref` local |
| Part D, issues | `issues.json` | #1 and #2 assigned to Alex, #3 to Priya, plus Alex's order-history issue (§13.0) |
| Part D, PRs A–G | `prs/A.json` … `G.json` and their head files | changes, titles, bodies and states as in the runbook table (D, E and F merged; the rest open); patches with `additions` and `deletions` generated by the fixture tools from the base and head files |
| Part E, baseline | `fixtures/baselines/fixture.json` | mapping ProfileSettings → `GET /users/{id}`, identifiers `profile` and `useUserProfile`, verified by Priya; mapping NotificationPreferences → `GET /notifications/preferences`, identifiers `prefs` and `useNotificationPreferences`, not verified; task links #1 → ProfileSettings, #2 → NotificationPreferences; the T1 decision Confirmed by Priya, with its version, the T1 thread observation and per-message digests (A-7) |
| Part E, variants | `fixtures/variants/5a.json`, `5b.json` | 5a: T2 read as `likely_agreed`, citing Sam's reply; 5b: T5 judged as implemented by PR-G (§13.0) |
| LLM outputs | `fixtures/llm/<task>/<requestKey>.json` | hand-written: T1 → `likely_agreed`, matching the baseline version so no flag appears; T2 → `unresolved`; T5 → `likely_agreed`; explanations for PR-A × ProfileSettings, PR-B × ProfileSettings, PR-C × NotificationPreferences, PR-G × the order-history component (§13.0); `judge_link`: S-1 implements, S-2 related, T5 × PR-G unrelated |

**Fixture tools** (`scripts/fixture-tools.ts`): compute patches and their line counts from base and head files, Git blob SHAs, per-message digests, the baseline's version digests, and request keys. Request keys come from running the real input builders through the golden harness in a "report keys" mode, so they can't drift from the pipeline. Nothing is read from a live source.

### 13.2 Golden harness

- The app in-process from the composition root in fixture mode: in-memory SQLite, the fake clock, fixture ports with the fixture-control interface, the fixture or fake LLM provider, call counters.
- Helpers: `reset(mode, variant, persona?)`, `catchup(persona, task, since?)`, `scan()`, `retry(…)`, `restart()` (drops in-memory state and keeps the database), timeline mutations, faults and barriers. Assertions use the item DTOs from `queries/`, the same ones the API returns.
- Test-only scenario changes go through the timeline API; no live content (R2-13).

### 13.3 Golden tests (written now, `todo [awaits WP5]`, grouped by WP5's tiers)

- **Tier A, base scenario and variants:**
  - S-1 (RA §12): High relevance; Potentially breaking; a citation to the `profile.user_name` line of `ProfileSettings.tsx`; "Confirmed (verified by Priya)"; a High link from E + O with the citation on the card (UD-18); next actions shown.
  - S-2: AI-inferred Unresolved; "Possible match — not verified"; Non-breaking; never shown as decided.
  - S-3: "Evidence unavailable" with Retry; "Dependency not verified"; the item stays unresolved.
  - S-4: excluded from the task view and present under All updates; §14.11 (zero LLM requests for the off-topic thread).
  - Variants: §14.5 (5a) and §14.22 (5b, using the §13.0 amendment).
  - **Baseline coherence:** after reset and the first catch-up, T1 is Confirmed by Priya under the same DEC-n with no "Changed since …" flag (A-7).
  - E-9: with the clock 30 days later, the same cards.
  - §14.1 (scan), §14.30 (golden half), §14.38 (canary).
- **Tier B, window and discovery:** §14.6, 8, 20, 32, 33, 34, 45, 46, 59, 60, 61, 74, 75, 85.
- **Tier C, versions, links, reviews and queue:** §14.2, 7, 10, 17, 29, 35, 39, 40, 41, 42, 43, 48, 49, 51, 53, 54, 55, 66, 67, 68, 69, 71, 73, 77, 78, 81, 82, 84, 86, 89, 90.
- **Tier D, compare-and-swap barriers:** §14.19, 57, 72, 79.
- **Tier E, evidence, deletion and restart:** §14.47, 65, 76, 80; the golden halves of §14.24 (the DTO label for each §13.3 state) and §14.44; and §14.12 (Should).

### 13.4 Other tests and CI

- **Fixture consistency** (`test/fixtures`, runs now): each PR's patch applies to its base file and yields its head file; line counts match `additions` and `deletions`; blob SHAs match file contents; the baseline digests match the T1 messages; every permalink in a PR body points at a fixture thread; every base-scenario LLM call has a fixture and no fixture is orphaned (after WP5); **every quoted runbook line under T1–T5 matches its fixture text exactly**, so the runbook stays the source of truth.
- **Canary** (§14.38): an off-script synthetic canary string placed next to the approved scenario data in a test-only overlay never reaches `fixtures/` (its hash is unchanged), the database file or the logs, and the offline F1–F5 scenario still passes.
- **CI:** `.github/workflows/ci.yml` runs `npm ci` and `npm run gate` (with cached Playwright browsers). It is inert until a remote exists (P-5).

**Acceptance checks:**
- [ ] Fixture consistency and runbook-text tests green.
- [ ] The harness runs a smoke test once WP4 has merged.
- [ ] Every golden test in Appendix A is written and tagged `todo [awaits WP5]` with its tier; the gate prints the counts.
- [ ] No code path can write into `fixtures/` from a source (inspection: no recording code exists).
- [ ] The CI file is present.
- [ ] Independent review, including a read of the fixtures against the runbook.

---

## 14. WP5 — Pipeline and HTTP

**Goal.** Catch-up, scan and explain or retry as in-memory, polled runs over the WP1–WP4 interfaces, and the HTTP API, turning every WP7 golden todo green tier by tier. Design §5, §8, §9, §10, §11; review task T3 of the first eng review.

**Build, in tiers.** Each tier ends with its golden tests green and the gate passing, and merges on its own.
- **5.0 Server shell:** `server/main.ts` (fixture adapters by mode; the live ones arrive in Increment 2); the Fastify app; the session cookie `{persona, admin?, epoch}` (signed, httpOnly, Secure, SameSite=Lax); access and admin codes with constant-time comparison, a global limit and a per-IP limit high enough for a shared campus NAT (design §11); Origin and JSON checks on mutations; HSTS; the error envelope; the static SPA; `/api/health`; the volume boot check; logs with IDs and counts only.
- **5.A Vertical slice, then the base scenario (Tier A):** the run registry (the newest run per persona × task wins; a superseded run is aborted); stages and labels; admission captures; Reading sources → Reading PR diffs → Matching component → Drafting impact → Checking decisions → Done; progressive cards in relevance order; the snapshot; `finishRun`; Scan; All updates (a read through `sources/` with no LLM); variants. S-1 end to end first, then the rest of Tier A.
- **5.B Window and discovery (Tier B):** `window_start` persistence; custom ranges; the lookback; slices and the continuation registry keyed by persona × task × window kind × since (covered slices, position, the starting run's bound, component-set digest and mapping versions; discarded on a mismatch; lost on restart, so Retry reads from the run's `since`); the known-thread budget with N of M; Partial reasons; the cursor through `finishRun`.
- **5.C Versions, links and reviews (Tier C):** stage 6's known-pair judging with its cap and rotation (never-judged pairs first, then the oldest `judged_at`), candidate PRs always scored; re-checks of tracked PRs on a change of blob, mapping version, rules version, prompt version or model (UD-24, UD-26); explain and retry.
- **5.D Compare-and-swap (Tier D):** the barrier scenarios through the fixture-control interface.
- **5.E Evidence and restart (Tier E):** `GET /api/evidence/:ref` re-fetches a subject older than the TTL, records the outcome through `installObservation` and never returns `expired`; `POST /api/evidence/retry`; deleted evidence; after a restart `GET /api/runs/:id` returns 404 and the client offers Retry; the budget-exhausted banner.
- **5.F Remaining routes:** mappings, history and undo, links, decisions, the review queue and item actions; admin (mode, variant, study persona, reset), study events (Should), metrics.
- **5.G Client integration:** WP6 switches from the fake API to the server; the E2E tests run in fixture mode.

**Tests first** (API tests with `fastify.inject`, written at the start of WP5, before the routes):
- §14.3: the run snapshot's shape; the first stage visible within 1 s; a newer run supersedes.
- §14.4: undo after another persona's later action → 409 showing it; repeated undo reaches v1.
- §14.13: a stale epoch, incl. the second-tab case → 409 RESET.
- §14.14: Confirm makes zero source calls.
- §14.15, runtime half: every item DTO from every route carries `allowedActions` (responses are schema-validated).
- §14.26, API half: the API and the UI offer identical actions in each availability state.
- §14.28: a persona switch is refused after a study reset.
- §14.36: cross-persona personal read, action and undo (two sessions, plus a same-browser switch) are denied with no audit change; both personas can review a shared decision; a fresh study session gets its locked persona.
- §14.37, API half: a budget refusal shows "AI analysis is paused for today. Rule facts and All updates still work." with zero provider calls.
- §14.52, 56, 58, 62, 63, 64, 70, 83, and the API halves of §14.35, 54, 71, 76, 82 and 84 (Appendix A).
- **Security** (PC §4.12, design §11): attempt limits on the access and admin codes (global and per IP); constant-time comparison; admin routes need the admin claim (FR-EV-05); mutations need the same Origin and a JSON content type; cookie flags; HSTS; the error envelope's shape; links only for allowlisted hosts; no content in the logs (log capture with the canary).

**Acceptance checks:**
- [ ] No `todo [awaits WP5]` remains; the gate is green.
- [ ] Every API test green; every route validates its request and response with WP0's schemas.
- [ ] §14.30: the pipeline uses only `queries/` and the named commands (dependency rules plus the golden half).
- [ ] In fixture mode the first stage appears within 1 s (API test), and a full scenario run's timing is recorded. E-3 proper is Increment 2.
- [ ] The E2E tests (A-4) green against the real server.
- [ ] An independent review of `pipeline/` and `http/`, and a security review (`/security-review`) before any deploy.

---

## 15. Integration, deployment and Increment 1 exit

**Steps:**
1. Release candidate on `impl/increment-1`: the gate is green; no open todos; E-1 recorded and the Slack port frozen; E-6 passed.
2. Docker image with fixture mode as the Increment 1 default. **Laptop fallback:** the same image with `MODE=fixture`, run locally with the network off (NFR-RL-02).
3. README (NFR-DP-03): setup, configuration, running, deployment, fixture mode, the facilitator reset; the statement that the LLM provider receives request data and may retain it (NFR-PR-04, needed once Increment 2 is live); the Slack app's revocation date (D12, UD-11).
4. gitleaks scan of the working tree and the history (NFR-SEC-01), before anything is published.
5. Deploy to the E-6 host after the owner's go-ahead: one instance, the volume, environment secrets (access code, admin code, session secret); the boot check passes.
6. Walk-through on the deployed URL in Chrome and Safari: journey storyboard steps 1–12 (design §13.1); a facilitator reset with each variant (none, 5a, 5b); the study persona lock; a reset between two "participants". Record it with screenshots in `docs/experiments/increment-1-acceptance.md`.
7. Redeploy once and confirm the state survived (NFR-DP-02).
8. Owner sign-off. Merging to `main`, creating a remote and pushing are separate approvals.

**Exit criteria:**
- [ ] Every Appendix A row is green except §14.88 (the Increment 2 eval) and the study-pilot part of §14.12.
- [ ] E-1 and E-6 are recorded in `docs/experiments/`.
- [ ] The deployed URL passes the walk-through; the laptop fallback works offline.
- [ ] The README is written; the secret scan is clean.
- [ ] Every requirement ID in design §20 is covered for its Increment 1 verification methods: Tu, Tg, Ta and Tx by green tests in its components' WPs (Appendix B); D by the walk-through; I by an inspection checklist in the acceptance record. Methods that belong to Increment 2 (E-3, E-4, E-5, E-8, E-10, Ev) or to the study (U, A) are listed there as open.
- [ ] Owner sign-off.

---

## 16. Risks for this increment

| Risk | Mitigation |
|---|---|
| WP4 is large, and compare-and-swap and versioning bugs are subtle (the round-2 P0 sat here) | Build steps 1–6 with command tests first; two focused reviews; golden Tier D barrier tests |
| WP5 integrates everything at once | Tiers 5.A–5.E merged one at a time, each green; S-1 end to end first |
| Fixtures drift from the runbook or from the pipeline's request keys | Runbook-text and consistency tests; keys computed by the real input builders |
| E-1 or E-6 waits on the owner's inputs | Neither blocks the lanes; both block the exit; requested in §3.2 at the start |
| E-1 contradicts the design's Slack assumptions (X7, X9) | The stop rule in §7.2: the owner decides before any design change |
| Parallel agents collide | WP0 freeze; one directory per lane; a fixed merge order; the gate on every merge |
| GitHub's real patch shape differs from the fixtures | The WP2 spike now; E-8 in Increment 2 |
| The Should items crowd out the Musts | The Shoulds are built last and dropped first (RA §1.5): FR-DL-11 (link a different PR), FR-DL-13 (not-in-thread warning), FR-EV-06 (study log), `extract_changes`, the log export and the broader E2E suite. Evidence links, uncertainty labels and human verification are never dropped. |

---

## Appendix A — Design §14 required proof → work packages

"Written in" is where the test is written first (a "command half" means WP4 also proves the command-level part). "Green by" is the WP whose acceptance requires the test to pass. Golden tests carry their tier (A–E).

| # | Behavior (short) | Layer | Written in | Green by |
|---|---|---|---|---|
| 1 | Scan extracts S-1/S-2; a second scan makes 0 LLM calls | golden | WP7 (A) | WP5 |
| 2 | A re-read after a new reply keeps DEC-n and the status; no duplicates | golden | WP7 (C); WP4 command half | WP5 |
| 3 | Run snapshot shape; first stage < 1 s; supersede | API | WP5 | WP5 |
| 4 | Undo after another's later action → 409; repeated undo reaches v1 | API | WP5; WP4 command half | WP5 |
| 5 | Variant 5a renders "Agreed, not verified" and passes validation | golden | WP7 (A); WP3 unit half | WP5 |
| 6 | Slack failure → Partial → the next window starts at the old point | golden | WP7 (B) | WP5 |
| 7 | Typo commit doesn't re-queue; contract change → "Updated since your review" | golden | WP7 (C) | WP5 |
| 8 | A reply on a root older than the window is found | golden | WP7 (B); WP1 unit half | WP5 |
| 9 | Comment mention or another receiver → uncertain; `profile.user_name` cited | unit | WP2 | WP2 |
| 10 | Edited message → "Changed since analysis" | golden | WP7 (C) | WP5 |
| 11 | S-4 off-topic thread → 0 LLM requests | golden | WP7 (A); WP2 unit half | WP5 |
| 12 | "Expanded full evidence" logged (Should) | golden + study pilot | WP7 (E); WP6 | WP5 (the pilot is the study's) |
| 13 | Stale epoch → 409 RESET | API | WP5; WP4 command half | WP5 |
| 14 | Confirm makes 0 source calls | API | WP5; WP4 command half | WP5 |
| 15 | `allowedActions` on every item DTO | architecture | WP0 (schemas); WP5 (runtime) | WP5 |
| 16 | Cache, fixtures and variants share `requestKey` | unit | WP3 (WP0 defines it) | WP3 |
| 17 | An idle PR is re-checked after a component edit | golden | WP7 (C) | WP5 |
| 18 | Two PRs with identical patches keep separate assessments | unit | WP4 | WP4 |
| 19 | Barriers: same-timestamp edit, reaction removal, force-push, mapping change, component edit, task unlink, two personas, scan overlap | golden barrier | WP7 (D); WP4 command half | WP5 |
| 20 | The first-run window persists across a Partial | golden | WP7 (B) | WP5 |
| 21 | Contract base = the PR's own patch reversed (Git fixture cases) | unit + Git fixture | WP2 | WP2 |
| 22 | Variant 5b shows exactly one (wrong) link | golden | WP7 (A), after §13.0 | WP5 |
| 23 | E-1: root, reply, reaction, permalink read live | recorded result | E-1 | E-1 |
| 24 | Every §13.3 state renders its exact copy and next action | golden/E2E | WP6 (component); WP7 (E) | WP5 |
| 25 | An expanded card never moves | component | WP6 | WP6 |
| 26 | Unavailable-evidence action matrix; UI = API; keyboard reach | component + API + axe | WP6; WP5 API half | WP5 |
| 27 | Keyboard core flow, focus ring, landmarks, live region | E2E + axe | WP6 | WP5 (5.G) |
| 28 | Persona switch refused after a study reset | API | WP5 | WP5 |
| 29 | Version A confirmed, contradictory B arrives (the R2-1 P0) | golden | WP7 (C); WP4 command half | WP5 |
| 30 | Only `queries/` and named commands; acyclic graph | architecture + golden | WP0 (rules); WP7 (A) | WP5 |
| 31 | External `$ref` → uncertain; zero file or network reads | unit | WP2 | WP2 |
| 32 | Unthreaded proposal, old referenced thread, long history; retry with restart; 11 threads with budget 10 | golden | WP7 (B); WP1 unit half | WP5 |
| 33 | Custom runs and the cursor (Monday/Friday/Tuesday) | golden | WP7 (B) | WP5 |
| 34 | Saved views per task across a restart | golden | WP7 (B) | WP5 |
| 35 | Queue: per-state counts, per-type breakdown, shared resolution | golden + API | WP7 (C); WP5; WP4 command half | WP5 |
| 36 | Cross-persona read, action and undo denied | API | WP5; WP4 command half | WP5 |
| 37 | Spend cap under races, max output, retry, restart | unit + API | WP3 (unit); WP4 (ledger); WP5 (API) | WP5 |
| 38 | A canary never reaches fixtures, the DB or logs | architecture | WP7 (A) | WP5 |
| 39 | A later Slack agreement gives exactly one link and no extra impact call | golden | WP7 (C) | WP5 |
| 40 | The shared score doesn't depend on the task; S-1 High from E + O | golden + unit | WP2 (unit); WP7 (C) | WP5 |
| 41 | Receiver change needs re-verification; verifying re-queues nothing | golden | WP7 (C); WP4 command half | WP5 |
| 42 | A link rejected on A re-queues with material B | golden | WP7 (C); WP4 command half | WP5 |
| 43 | A rules, prompt or model change re-checks an idle PR | golden | WP7 (C) | WP5 |
| 44 | A changed decision shows the same state everywhere; banner; `FilterChips`; DR3-5 | golden/E2E + component | WP6; WP7 (E) | WP5 |
| 45 | A page-cap Refresh resumes the bookmark | golden | WP7 (B) | WP5 |
| 46 | 11 known threads with budget 10; an older reply's edit found after cache expiry | golden | WP7 (B) | WP5 |
| 47 | GitHub-failure and page-cap banner lines; no-mapping card | golden + component | WP7 (E); WP6 | WP5 |
| 48 | An outdated mapping shows "Dependency not verified" | golden | WP7 (C) | WP5 |
| 49 | Undoing a re-confirm brings the flag back; edit plus material re-read | golden | WP7 (C) | WP5 |
| 50 | Missing or truncated patch → "Impact uncertain" | unit + Git fixture | WP2 | WP2 |
| 51 | "Decision changed since confirmed: check this link"; "Rejected for the earlier reading" | golden | WP7 (C) | WP5 |
| 52 | A stale `decisionVersionId` → 409 CHANGED | API | WP5; WP4 command half | WP5 |
| 53 | Link-judging cap 1 and rotation; `not_suggested` hidden | golden | WP7 (C) | WP5 |
| 54 | Resolved counts for both personas | golden + API | WP7 (C); WP5 | WP5 |
| 55 | A prompt bump regenerates the explanation; the review stays resolved | golden | WP7 (C) | WP5 |
| 56 | Resolving commands refuse unavailable or expired evidence with 0 source calls | API | WP5; WP4 command half | WP5 |
| 57 | A delayed fetch's install is refused; a PR body edit adding DEC-n | golden barrier | WP7 (D) | WP5 |
| 58 | Superseded requires `supersededBy` | API | WP5; WP4 command half | WP5 |
| 59 | The cursor lands on U1 after a completed resume (W1) | golden | WP7 (B) | WP5 |
| 60 | A component-set change discards the continuation | golden | WP7 (B) | WP5 |
| 61 | Budget 1 with an always-failing thread still rotates | golden | WP7 (B); WP1 unit half | WP5 |
| 62 | A failed PR fetch refuses link actions; DTO parity; expired → `GET /api/evidence` re-fetches | API + component | WP5; WP6 | WP5 |
| 63 | S-3 before any fetch: unavailable, Confirm refused | API | WP5 | WP5 |
| 64 | A teammate without the task refreshes a shared link's PR evidence | API | WP5 | WP5 |
| 65 | A citation at an older commit records availability only | golden | WP7 (E) | WP5 |
| 66 | Unrelated reply: no flag; edit of a cited message: flag (after cache expiry) | golden | WP7 (C) | WP5 |
| 67 | Marked Unresolved, then material B → "Changed since reviewed" | golden + component | WP7 (C); WP6 | WP5 |
| 68 | A confirmed link with material B, cap 1 → `ai_*` only | golden | WP7 (C) | WP5 |
| 69 | `not_suggested`, then the PR body gains DEC-n → High | golden | WP7 (C) | WP5 |
| 70 | A stale `prObservationId` → 409 CHANGED | API | WP5; WP4 command half | WP5 |
| 71 | A non-material re-confirm keeps the link Resolved | golden + API | WP7 (C); WP5 | WP5 |
| 72 | A merge with an unchanged head: new observation, "Affects main · merged", no re-queue, no state words | golden + Git fixture | WP7 (D) | WP5 |
| 73 | Invalid output twice → failed; Retry calls the model again | golden | WP7 (C); WP3 unit half | WP5 |
| 74 | A known thread that always fails (not "not found") → Ready, N of M | golden | WP7 (B) | WP5 |
| 75 | A PR linking a deleted thread → Ready twice; a lost channel stays Partial | golden | WP7 (B); WP1 unit half | WP5 |
| 76 | A deleted known thread → "Deleted in Slack", Set status works; a deleted reply | golden + API | WP7 (E); WP5 | WP5 |
| 77 | A rejected link resurfaces on a new head | golden | WP7 (C) | WP5 |
| 78 | An evidence-only refresh doesn't resurface it | golden | WP7 (C) | WP5 |
| 79 | A merge during a run discards that run's cards | golden barrier | WP7 (D) | WP5 |
| 80 | S-3 after a restart is still unavailable | golden | WP7 (E) | WP5 |
| 81 | "New since reviewed" vs "New since confirmed" | golden + component | WP7 (C); WP6 | WP5 |
| 82 | "Not a decision", then material B offers three statuses | golden + API | WP7 (C); WP5 | WP5 |
| 83 | A stale `threadObservationId` → 409 CHANGED | API | WP5; WP4 command half | WP5 |
| 84 | A saved card from task A after task B moved the item → 409 CHANGED | API + golden | WP5; WP7 (C); WP4 command half | WP5 |
| 85 | A custom run interrupted by a restart retries from its own date | golden | WP7 (B) | WP5 |
| 86 | "Closed · not merged" and release-branch labels | unit + golden | WP2; WP7 (C) | WP5 |
| 87 | Design round 4 states (T1–T4) | component + E2E | WP6 | WP5 (5.G) |
| 88 | `judge_link` quality on S-1, S-2 and the 5b pair | eval | Increment 2 | — |
| 89 | Reaffirming Unresolved, Not a decision or Superseded after changed evidence (UD-28) | unit + golden + API | WP0 (unit), WP7 (golden), WP5 (API) | WP5 |
| 90 | A Suggested link re-judged unrelated leaves the queue and can resurface (UD-29) | unit + golden | WP0 (unit), WP7 (golden) | WP5 |

## Appendix B — Design §20 components → work packages

Each requirement ID in design §20 names its components; this table gives the WPs that build and test them.

| §20 code | Component | Work packages |
|---|---|---|
| VOC | `shared/vocabulary` | WP0 |
| CFG | config | WP0 (schemas, defaults), WP7 (fixture values) |
| ST | store and schema | WP0 (migration), WP4 (repositories) |
| RULES | `server/rules` | WP0 (SM tables, `allowedActions`, fact key), WP2 |
| SRC | `server/sources` | WP0 (ports), WP1; live adapters in Increment 2 |
| LLM | `server/llm` | WP0 (`requestKey`, schemas), WP3; live provider in Increment 2 |
| CMD | `server/commands` | WP0 (signatures), WP4 |
| QUERIES | `server/queries` | WP0 (signatures), WP4 |
| AUD | audit and undo | WP4 |
| RST | reset and seed | WP4 (mechanism), WP7 (baseline) |
| OPS | `ops` tables | WP0 (schema), WP4 (ledger, runs), WP5 (study events, metrics) |
| PIPE | `server/pipeline` | WP5 |
| HTTP | `server/http` | WP5 |
| UI | client | WP6 |
| FIX | fixtures and fixture adapters | WP7 (content), WP1 (source adapters), WP3 (LLM fixture provider) |
| DEP | deployment | E-6, §15 |
| DOC | docs and README | E-1 and E-6 records, §15 README; the runbook already exists |
