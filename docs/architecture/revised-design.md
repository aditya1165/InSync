# CAAC: Revised Architecture

| | |
|---|---|
| Status | **Approved for review**, 2026-11-28. Supersedes `proposal-claude.md` (PC) and `proposal-codex.md` (PX) as the design to implement. Implementation and deployment start only after the owner explicitly approves them. Revised the same day after Codex's round-2 adversarial review: 17 findings (1 P0, 13 P1, 3 P2), all accepted (§21). Revised again on 2026-11-29 after the round-3 eng and design reviews (corrections in §22), after the round-4 eng review (corrections in §23), after the round-5 eng review (corrections in §24) and after the round-6 eng review (corrections in §25). Approved for implementation by the owner on 2026-11-29 (at `5898afe`); amended the same day by the WP0 checkpoint decisions UD-28 and UD-29 (§26). |
| Date | 2026-11-28 |
| Inputs | `Requirements/ASN - 01/02/03.pdf` (A1–A3, incl. mockups); `docs/requirements-analysis.md` (RA, v1.7, amended by UD-8…UD-27); `docs/architecture/proposal-claude.md`; `docs/architecture/proposal-codex.md` |
| Review record | `docs/architecture/plan-review-2026-11-28.md`: every finding with file:line receipts, decisions D1–D21 with the owner's answers, the outside-voice verification and the review report. Round 3 (2026-11-29) adds its own eng ledger (V1–V12) and design decisions (round-3 D6–D13, here DR3-1…DR3-8). Round 4 (2026-11-29) adds the ledger K1–K4 and TODO-R4 (round-4 D2–D6). Round 5 (2026-11-29) adds the ledger W1–W5 and TODO-R5 (round-5 D1–D6). Round 6 (2026-11-29) adds the ledger X1, X2, X6–X9 and TODO-R6 (round-6 D1–D7). Design round 4 (2026-11-29) adds DR4-1…DR4-6 (design round-4 D3–D9) |
| Approved mockups | `docs/architecture/mockups/catchup-A.png`, `decisions-links-A.png`, `review-queue-A-2.png`, (round 3) `decisions-changed-reading.png`, layout A only, and (design round 4) `decisions-detail-round4-states.png`. Where §13 differs from an image, the text wins. |
| Design review | Completed 2026-11-28 (design completeness 1/10 → 8/10; D1–D11) for the round-3 states on 2026-11-29 (4/10 → 8/10; DR3-1…DR3-8), and for the states added by eng rounds 4–6 on 2026-11-29 (5/10 → 9/10; DR4-1…DR4-6); decisions in §13.1–13.3 |
| Precedence | RA (as amended) is the requirements source of truth. This document overrides PC and PX wherever they differ. PC sections cited as "unchanged" remain normative. |

---

## 1. Decisions at a glance

| Area | Design | Decision |
|---|---|---|
| Topology | One Node.js (TypeScript) process serves the React/Vite SPA and the JSON API from one HTTPS origin. SQLite (WAL, better-sqlite3) sits on a persistent volume. Exactly one instance, plus a laptop fallback in fixture mode. | PC + PX (both) |
| Intelligence | Rules first. The LLM has three jobs: `extract_decisions` (at most one per thread), `explain_impact` and `judge_link`; `extract_changes` stays a Should. OpenAI Structured Outputs, no model tools, no embeddings. | PC I-2; D8 |
| Writers | The command services are the **only writer** of every table. The pipeline calls `installObservation` for each fetched subject and `submitSuggestions(actor='system', epoch, batch)`, one transaction per completed card. Publication is **compare-and-swap**: shared facts change only if the subject's current source observation (Slack thread, PR or component files), each component's `mapping_version`, the task's component set and the epoch still match what the run analyzed. Installing an observation compares it with the one that was current when the fetch began. A run with any discarded result ends Partial. The pipeline reads through a read-only `queries/` interface and named lifecycle commands. | D5; R2-3, R2-4; V1-A, OV-1, OV-7; OV4-11 |
| Triggers | User-initiated only: a catch-up (per task), "Scan discussions" (team-side, extraction only) and retry/explain. Runs live in process and are **polled**. No scheduler, cron or webhooks. | D7, D9; OVC8 |
| Window | A catch-up covers `window_start → now`. `last_catchup_at` advances **only on an automatic Ready run with full window coverage and no discarded results**, to the covered upper bound (after a catch-up resumed across runs, the upper bound of the run that began it); the window kind is captured when the run starts. The first-run `window_start` is persisted, even when the first run is a custom range, and custom ranges never move the cursor. Every run shows its Slack coverage bound, and the newest catch-up's card list is saved. | D13; OVC6; R2-7, R2-8; V6, V9, V-17, V-19; W1 (UD-25) |
| Undo | Undo reverts the latest human action on an entity and can be repeated. If someone else's action is the latest, it is shown first and must be undone explicitly. AI readings are not actions here. | D10; V-21 |
| Re-review | An assessment's identity is (PR, component, fact key). It goes **Outdated** (and its reviews re-queue) only when the fact key changes. Classification and the PR-state label are derived at read time. Idle PRs are re-checked (a bounded exception to the window, UD-24) when component blobs, a component's `mapping_version`, the rules version, or the prompt version or model change; a prompt or model change regenerates only the explanation, and only a fact-key change re-queues reviews. A failed assessment is never reused: Retry regenerates it. Explanations never state the PR state or the classification (both derived at read time), so a merge alone needs no new explanation. | D14; OVC3, OVC4; OV-10; OV4-9, UD-24; OV5-13, W5 |
| Decisions | Key: (channel, thread root ts), one decision per thread. **Any human status binds to an immutable decision version** (`human_version_id`: summary + evidence IDs + digests). A materially different re-read becomes a new pending version; the decision stays Confirmed (with its verifier, on the version they checked) and shows "Changed since confirmed — needs review"; any other human status shows "Changed since reviewed — needs review" with the status the person actually chose. An edit to a cited message shows "Changed since analysis" until a person re-confirms what they were shown, or until a material re-read replaces it with "Changed since confirmed" (or "Changed since reviewed"). Links decided on an older version are flagged and re-queued when a materially new version arrives, and a rejected link comes back for review, still rejected, when the AI matches the pair on a newer PR head; Confirm link and Reject bind only the decision version, the thread observation and the PR observation the person was shown. The AI never deletes human state. | D8; R2-1; V3, V4, V5, OV-4; OV4-1, OV4-16; W4, OV5-7; X2, OV6-3 |
| Citations | A field-use citation requires a **read access** (`.f`, `?.f`, `['f']`, destructuring) **on a receiver listed in the mapping's response identifiers**. Anything else gives "Impact uncertain" with the read shown. | C4; D20 |
| Contract diff | The contract's base version is the contract at the PR's head commit with **the PR's own file patch reverse-applied**. GitHub's `base.sha` and the current target branch are never used: after a merge, merge-base = head gives an empty diff (reproduced locally). A missing patch, a truncated one (its line counts don't match the file's additions and deletions), or a patch that touches the contract while the diff is empty, gives "Impact uncertain". **External `$ref`s are never resolved.** | OVC7; R2-2, R2-5; V10, V-20; OV4-5 |
| Slack discovery | Re-read known decision threads in full (root, every reply, edits and reactions), least recently attempted first within a per-run budget; scan a lookback for older roots whose `latest_reply` falls in the window. A long history is read in slices, and a later Refresh continues where the last run stopped, unless the task's components or mappings changed in between (then it starts over from the run's `since`); when the resumed coverage completes, the window moves to the start of the run that began it. A failed re-read of a known-only thread doesn't make the run Partial, and a thread Slack reports deleted (a thread-level "not found", never a channel or access error) counts as read. In catch-up, only prefiltered threads reach the LLM; the prefilter also uses the task's already-known relevant PRs. | C3; C6; R2-6; V9, V2-B; K1, OV4-2, OV4-3; W1, OV5-2, OV5-11; X1, X7, OV6-6 |
| Evidence | Fetched per Slack thread and per PR, with a TTL cache. A SHA-256 digest of each cited message, hunk or line range is stored; a mismatch shows "Changed since analysis". **In-app excerpts are the primary view.** Each fetch outcome is recorded per subject (`last_checked_at`, `last_failed_at`), and one rules function derives an item's availability (available, unavailable or expired) for both the item DTO and every resolving command; commands never make a source call. Evidence Slack reports deleted shows "Deleted in Slack" and doesn't block resolution. | C5; C7; C9; OV4-10, OV4-14; W2, OV5-3; X9 |
| Reset | Each item DTO carries the epoch it was rendered under, and every mutation echoes it; a stale epoch gets 409 RESET. The session cookie also carries the epoch. | C2; OVC2 |
| Study 5a / 5b | 5a: "AI-inferred: Agreed, not verified" (the AI vocabulary never contains "confirmed"); the S-2 thread has a second-author reply that is not agreement. 5b: a separately seeded decision/PR pair with no explicit reference, so the wrong link is its only suggestion. | D11; D18; OVC1 |
| Credentials | GitHub: fine-grained PAT, read-only, single repo, hard expiry. Slack: read-only bot token with a documented revocation date. | D12 |
| Consistency helpers | Server-sent `allowedActions[]`; one `requestKey()` for the LLM cache, fixtures and variants; CI on every PR. | C10; C11; C8 |
| Delivery | **Increment 1:** the full F1–F5 product in fixture mode, deployed, plus a 15-minute live Slack smoke test (E-1) before the Slack port contract freezes. **Increment 2:** live adapters and E-3/E-4/E-5. **Record mode is dropped:** fixtures are hand-written only. | D6; D19; R2-13 |

---

## 2. Delivery plan

```
Increment 1 (fixture mode end to end, deployed)
  WP0 contracts ─┬─ E-6 host check (deploy hello-world: volume survives redeploy, cookie OK in Safari)
                 ├─ E-1 live Slack smoke: real #backend-api root + reply + reaction + permalink with the
                 │   read-only bot token  ──►  Slack port contract freezes only after this passes
                 ▼
  parallel lanes: WP1 sources (fixture adapters first) · WP2 rules · WP3 LLM gateway + fixture replay
                  · WP4 commands/store/audit/undo/reset · WP6 client · WP7 hand-written fixtures,
                  golden suite and CI
                 ▼
  WP5 pipeline + http  ──►  deploy Increment 1 (fixture mode)

Increment 2 (live data)
  live GitHub/Slack adapters · E-3 latency/cost · E-4 decision extraction accuracy + injection
  · E-5 explanation grounding · judge_link eval   (no record mode: fixtures stay hand-written, R2-13)
```

- **The merge gate is the golden scenario suite on hand-written fixtures**, run by CI on every PR (C8). Fixtures are written by hand and never recorded from live sources (R2-13). That keeps real Slack content out of the repo (NFR-PR-03) and also removes PC's circular merge gate.
- Creating the demo-target repo and pushing CI both count as GitHub publishing and need owner approval (CON-05).

---

## 3. Topology and components

```
Browser: React SPA (untrusted)
   │ HTTPS, same origin, JSON; signed httpOnly cookie {persona, admin?, epoch}; DTOs carry epoch
   ▼
┌───────────────────────────── Node.js process (exactly 1 instance) ──────────────────────────────┐
│ http/      routes · zod validation · session + epoch · rate limits · admin guard · run reads    │
│   ├──► commands/  ONLY WRITER: human commands + installObservation + submitSuggestions(system)  │
│   │      version check · epoch fence · AI-never-overwrites-human · CAS on observations,         │
│   │      mapping_version and task component set · audit row in same tx · undo-latest            │
│   │      (human events only) · allowedActions from SM tables                                    │
│   │        ▼                                                                                    │
│   │      store/   SQLite repositories · migrations · baseline seed / reset                      │
│   ├──► queries/   READ-ONLY projections, persona + epoch scoped: task context, cursor, decision │
│   │               versions, known relevant PRs, last view, typed review queue ──► store/        │
│   └──► pipeline/  in-memory run registry: catchup(task) · scan(window) · explain(pr, component) │
│          │        stages · snapshot for polling · newest run wins per persona × task ·          │
│          │        in-memory slice continuation                                                  │
│          ├──► queries/  (reads only)                                                            │
│          ├──► rules/    PURE: relevance · contract diff (PR's own patch) · citations (read      │
│          │              access on mapped receivers) · classification · link confidence ·        │
│          │              SM-1…6 tables · validators · thread prefilter · fact key · availability │
│          ├──► llm/      gateway: requestKey · redaction · pseudonyms · spend reservation ·      │
│          │              strict schemas · citation check · retry once · live | fixture(+5a/5b)   │
│          └──► sources/  READ-ONLY ports GitHub · Slack · Clock; live | fixture; whitelist and   │
│                         window guards; TTL cache per thread/PR; digests; URL builders           │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
 sources ─► GitHub REST (demo-target repo)   sources ─► Slack Web API (sandbox)   llm ─► OpenAI
```

**Dependency rule** (enforced by lint, e.g. `no-restricted-imports`):

```
http     → commands, pipeline, queries (read-only routes; V-12)
pipeline → rules, llm, sources, queries,
           commands (named only: beginRun, installObservation, submitSuggestions, finishRun; V-13)
llm      → commands (named only: reserveSpend, settleSpend)
commands → store, rules (SM tables)
queries  → store (read-only: task context, mappings, cursor, prior assessments,
           known decisions and their versions, known relevant PRs, last-run view,
           typed review queue), rules (pure: SM tables, evidence availability; X-4)
rules    → nothing internal
store    importable only by commands and queries
(the module graph must be acyclic; checked by the lint rule — R2-4)
openai   SDK importable only by llm
```

| Module | Owns | Must never |
|---|---|---|
| `client/` (React + Vite) | View state; renders server-supplied labels and `allowedActions` | Hold secrets; render HTML/markdown from model or Slack text; preselect a review option; re-encode state machines |
| `server/http` | Routing, validation, session, rate limits, run-snapshot reads, read routes through `queries/`, error envelope | Contain business rules |
| `server/commands` | Every write; transactions; audit; epoch and version checks; undo | Call external SDKs |
| `server/pipeline` | Run lifecycle in memory; stage progress; card assembly | Write the DB directly; persist raw content |
| `server/rules` | Pure functions and thresholds (`config/rules.json`) | Perform I/O |
| `server/llm` | Prompts and versions, redaction, spend ledger, validation, fixture replay and planted variants | Be bypassed; log prompt content |
| `server/sources` | Read-only adapters, guards, cache, digests, URL builders, clock | Expose any write method |
| `server/queries` | Read-only projections: task context, mappings, cursor, prior assessments, decision versions, known relevant PRs, the last-run view, and the typed review queue (R2-4, R2-9) | Write anything; bypass persona/epoch scoping (R2-11) |
| `server/store` | Schema, migrations, repositories, seed and reset | Store message text, diffs or file contents |
| `shared/` | zod DTOs, enums, vocabulary (NFR-TR-03), LLM I/O schemas | — |
| `config/` | Roster, whitelists, repo, contract path, rules, limits | Contain secrets |
| `fixtures/` | Scenario sources, LLM outputs keyed by `requestKey`, variants 5a/5b, baselines | — |

**Trust boundaries** (unchanged from PC §4.2):
- **TB1** browser → server
- **TB2** server ← Slack/GitHub (content is untrusted)
- **TB3** server → OpenAI (minimized, redacted, pseudonymized)
- **TB4** facilitator (separate admin claim)

**Deployment** (unchanged from PC §4.3): a container on a host with a persistent volume, TLS, environment secrets and exactly one pinned instance, chosen by E-6. A fail-fast boot check confirms the volume marker. The laptop fallback runs the same image with `MODE=fixture`.

---

## 4. State ownership and schema (16 tables, all written only by `commands/`; read by `queries/`)

- **Settings:** WAL mode, `foreign_keys=ON`, `busy_timeout`.
- **Access:** hand-written SQL through better-sqlite3; numbered migrations.
- **Timestamps:** ISO-8601 UTC.
- **Optimistic concurrency:** every mutable row carries `version`. A component also carries `mapping_version`, which only material edits bump (round-3 V1-B).
- **Table classes:** each table is `app` (cleared by reset) or `ops` (kept across resets).

| Table | Class | Key / uniqueness | Main columns | Notes |
|---|---|---|---|---|
| `component` | app | `id` | name, `version` (optimistic concurrency), **`mapping_version`**, `mapping_status`, `outdated_reason`, `verified_by/at`, **`verified_version`**, `removed_at` | `version` bumps on every write. **`mapping_version` bumps only on a material edit (path, endpoint, response identifier)**; it is the mapping version in the fact key and in run compare-and-swap, so verifying or unverifying re-queues nothing (V1-B). A material edit clears verification in the same transaction; verification counts only while `verified_version = mapping_version` **and** the mapping isn't outdated (R2-16, K-2). "Path missing at head" (positive evidence) marks the mapping outdated; "could not inspect" keeps its status and shows "Evidence unavailable" (V-25, UD-21) |
| `component_path` | app | (component_id, path) | — | FR-DM-02 |
| `component_endpoint` | app | (component_id, method, path_template) | `response_identifiers_json` | FR-DM-01 + D20 (variable/hook names, written as part of the mapping) |
| `task_component` | app | (task_id, component_id) | — | `task_id` = GitHub issue number. A run captures a digest of the task's component set (tasks have no table, so the digest stands in for OV-7's `task_version`); card publication and the cursor compare it, so unlinking a component mid-run discards the run's remaining cards and the run ends Partial (OV-7, K-7) |
| `decision` | app | `id` = DEC-n; **UNIQUE(channel_id, root_ts)** | `current_version_id` (latest AI reading), **`human_version_id`** (the version any human status applies to: Confirmed, Unresolved, Not a decision or Superseded), `human_status`, `human_by/at`, `superseded_by`, `version` | D8 + R2-1 + V-15. The thread's identity; human state points at an exact version. "Changed since confirmed" (human status Confirmed and the current version materially newer than the human one; for Unresolved, Not a decision or Superseded the same condition reads "Changed since reviewed", W4) and "Changed since analysis" (the cited-message digests of the version the human status binds to, or of the current version when there is no human status, differ from the current thread observation's stored per-message digests, OV5-4) are derived, not stored. "Changed since analysis" shows only while the current version isn't materially newer than the human one; once it is, "Changed since confirmed" (or "Changed since reviewed") replaces it (K-6, OV4-16). A person may also reaffirm Unresolved, Not a decision or Superseded after reading changed evidence, as a Confirmed decision is re-confirmed: a non-material version with the fingerprints they were shown, keeping `superseded_by`; the flag clears only if the save binds the thread observation they saw (UD-28, §26) |
| `decision_version` | app | id; UNIQUE(decision_id, version_no) | `summary`, `ai_status`, `evidence_json` (per message: ID, role ∈ proposal/agreement/reaction/change, SHA-256 digest; never text — C5, NFR-PR-03), `source_observation_id`, `prompt_version`, `created_at`, `created_by` (AI re-read or a person's re-confirm), `material_change_from` | **Immutable** (R2-1). The AI creates a version only when the proposition, status or evidence set materially changes. A person's re-confirm after "Changed since analysis" creates a non-material version with the fingerprints they were shown (`material_change_from` empty; V3, OV-4). Human status, attribution and link decisions refer to a version; bindings stay current across non-material successors (OV-5) |
| `pr_link` | app | UNIQUE(decision_id, pr_number) | `state` (suggested, confirmed, rejected, stale, and the hidden `not_suggested`), `origin`, **`decision_version_id`** (the proposition judged or decided), `confidence`, `signals_json` (**pair-wide signals only**: E, O, T, S), `rationale`, **`ai_decision_version_id`, `ai_confidence`, `ai_rationale`, `ai_judged_head_sha`** (the AI's latest judgment of a decided pair and the PR head it judged; OV6-5), `observed_head_sha`, `rejected_at_head_sha`, **`judged_at`**, `decided_by/at`, `version` | SM-2; a rejection is kept until the PR head changes or the decision changes materially (UD-23). When a materially newer decision version becomes current, a confirmed or rejected link shows "Decision changed since this link was decided" and re-enters the shared queue; Confirm or Reject rebinds `decision_version_id` to the version the person was shown (V5, OV4-1). The task-specific citation signal C is shown on the card, not stored in the shared score (R2-15). A judgment that yields no suggestion is stored as `not_suggested` with the judged version and `judged_at`; such rows never appear in the queue, UI lists, counts or SM-2's visible transitions, and a later judgment that scores the pair moves the row to Suggested (K3). A pair counts as judged on version X when `decision_version_id` = X (suggested, not_suggested) or `ai_decision_version_id` = X (confirmed, rejected); every judgment sets `judged_at`; on a confirmed or rejected row every outcome, including no suggestion, goes only into the `ai_*` columns and never changes `state` (W-3). The judged-on-version skip applies only to the known-PR rotation; a candidate PR is always scored, so a new explicit reference is never suppressed (OV5-6). A rejected row whose PR head differs from `rejected_at_head_sha`, and whose `ai_*` judgment was made on the current head (`ai_judged_head_sha`) and the current decision version and scores a suggestion, shows "⚠ PR changed since this link was rejected" and re-enters the shared queue; `state` stays `rejected` until a person acts, and a new Reject updates `rejected_at_head_sha` (X2, OV6-5). A successful re-judgment that explicitly finds a Suggested pair `unrelated` moves it to `not_suggested`: it leaves the queue, the row is kept, and a later judgment that scores the pair brings it back. A failed or skipped judgment leaves it Suggested, and a confirmed or rejected row never changes `state` (UD-29, §26) |
| `source_observation` | app | id; UNIQUE(subject_kind, subject_id, observation_no) | `subject_kind` (slack_thread, pr, component), `subject_id`, `observation_no` (monotonic per subject, assigned when an observation is installed), `fingerprint` (digest of the normalized content, incl. edits and reactions; PR head SHA, title, body, files patch, state and base branch; component path blob SHAs at default-branch head), **`message_digests_json`** (Slack threads: message ID → SHA-256 digest, never text; OV5-4), **`pr_state`** (open, draft, merged, closed), **`base_ref`** and **`referenced_threads_json`** (PRs; the last holds channel and thread IDs from permalinks in the title and body, IDs only, allowlisted or not; OV5-10, X-5), `observed_at`, **`last_checked_at`**, **`last_failed_at`**, **`deleted_at`** (Slack threads that Slack reports deleted; X9) | R2-3 + OV-1. The **current** observation per subject is installed by compare-and-swap: `installObservation(subject, fingerprint, expectedObservationNo)`, where the expected number is read before the fetch. A fingerprint equal to the current one reuses it (V1-A); otherwise the new observation becomes current only if the current one is still the expected one, and a refused install discards that subject's result (OV4-11). Every install, including a reuse, sets `last_checked_at` (OV4-3). A failed fetch sets `last_failed_at` on the current observation and changes nothing else; a read of a pinned revision (a citation's component commit, an assessment's PR head) records only its outcome (`last_checked_at` or `last_failed_at`) and never installs a fingerprint (W2, OV5-5). The PR fingerprint covers the title and body because the explicit-reference signal reads them (OV4-12), and the state and base branch because read-time classification uses them, so a merge installs a new observation (OV5-10). A thread- or message-level Slack "not found" (such as `thread_not_found`) sets `deleted_at` on the subject's current observation: positive evidence of deletion, which counts as read and never makes a run Partial (X7, X9). Channel-level and access errors (such as `channel_not_found` or `not_in_channel`) are never evidence of deletion: they stay ordinary failures (X7). Publication checks the observations it analyzed |
| `assessment` | app | **UNIQUE(pr_number, component_id, fact_key)** | `pr_head_sha` (display/citations), `mapping_version`, `status` (ready, failed, outdated), relevance, `changed_elements_json`, `citations_json` (**component commit SHA**, path, lines, blob SHA, digest), `source_observation_id`, explanation, `next_actions_json`, `prompt_version`, model | D14 + OVC4. Classification, the PR-state label and "Dependency not verified" are derived at read time from stored facts plus the current PR observation's `pr_state` and `base_ref` and mapping verification (K-2, OV5-10). GitHub's `base.sha` isn't stored (K-11). Only a `ready` assessment is reused; a `failed` one is regenerated (OV5-13) |
| `review_item` | app | UNIQUE(persona_id, pr_number, component_id) | `current_assessment_id`, `reviewed_assessment_id`, `state`, outcome, `snooze_until`, `updated_since_review`, `version` | Impacts only (FR-RV-10); `allowedActions` and evidence availability are derived, not stored (W2). An action carries the assessment the person was shown; one that differs from `current_assessment_id` gets 409 CHANGED (OV6-4) |
| `catchup_state` | app | (persona_id, task_id) | **`window_start`**, `last_catchup_at`, `last_run_id`, **`last_view_json`** (the latest displayed catch-up's ordered card IDs and pinned assessment IDs, window, kind, coverage; IDs only) | D13 + OVC6 + R2-7/R2-8. The cursor moves only for an automatic Ready run with full window coverage and no discarded results, to the covered upper bound (V6): the run's own bound or, when the run completed coverage from a continuation, the bound of the run that began it (W1). `last_view_json` is written only by the newest catch-up run for persona × task (compare-and-swap on `last_run_id`; incl. empty and Partial runs); an explain run updates only its card's pinned assessment, and only if `last_run_id` still equals the catch-up `runId` the retry was started from (V-19, OV-8, K-13) |
| `audit_event` | app | autoincrement | at, actor, entity type/id, action, `before_json`, `after_json`, `undoes_event_id` | Drives undo-latest (D10) |
| `app_setting` | ops | key | mode, variant, `reset_epoch` | Mode or variant change implies reset |
| `llm_ledger` | ops | id | run_id, purpose, model, `max_input_tokens`, `max_output_tokens`, **`reserved_max_cost`**, `state` (reserved, settled, ambiguous), actual tokens, actual cost, latency, outcome | Spend cap (R2-12): each attempt, including the retry, reserves its **worst-case** cost before dispatch. An attempt dispatched but not settled (e.g. crash) counts against its own day's cap at its reserved cost, across restarts and resets; this release has no reconciliation step (V-23). NFR-CO-03 |
| `catchup_run` | ops | id | persona, task, kind (catchup, scan, explain), mode, variant, stage timings, status, coverage bound, totals | Source of "Updated <time>" (D13) |
| `study_event` | ops | id | session_id, persona_id, event, `subject_ids_json` | FR-EV-06 (Should); full-evidence expansions are logged as "expanded full evidence" (C7, R2-17, UD-22) |

Not stored: personas (config), tasks (GitHub issues, cached in memory), and any message, diff or file text (NFR-PR-03). Compared with PC: `catchup_result` was removed (D5); the latest run's card list now lives as IDs in `catchup_state.last_view_json` (R2-8). `decision_version` (R2-1) replaces `decision_evidence`, since evidence lives in exactly one place, the version. `source_observation` (R2-3) was added.

**Review queue projection (R2-9).** One typed queue over three item types:

| Type | Scope | Source | Actions (from `allowedActions`) | Destination |
|---|---|---|---|---|
| Impact | personal | `review_item` | Confirm, Not relevant, Remind later, Dismiss | its Catch-up card |
| Link | shared | `pr_link` in `suggested`, or decided on a version that a materially different version has since replaced ("Decision changed since this link was decided", V5, OV5-12), or rejected with a PR change that the AI now judges a match ("⚠ PR changed since this link was rejected", X2); never `not_suggested` (K3) | Confirm link, Reject | Decisions & links detail |
| Decision status | shared | `decision` whose current version is AI-inferred, "Changed since confirmed", "Changed since reviewed" (W4) or "Changed since analysis" | Set status | thread detail (also for decisions with no PR) |

- Counts are per state (Needs review, Remind later, Resolved), each with a per-type breakdown shown as `FilterChips` under the state tabs (V2-A, DR3-2). Shared items count as Needs review while pending and Resolved once anyone acts; Remind later applies to impacts only. The Source column above defines Needs review; Resolved also lists links confirmed or rejected on a version with no materially newer successor, and decisions whose human status binds to such a version with no flag; a non-material re-confirm changes neither (OV4-8, OV5-12).
- Uncertain items come first.
- A shared action updates every persona's queue at once.
- The detail header (design D2) shows the PR chip only when a PR exists.

---

## 5. Runs (polled)

```
POST /api/catchups {taskId, since?} ─► 202 {runId}        client: GET /api/runs/:id every ~400 ms
window_start = catchup_state.window_start ?? persist(now − 14d)                              (V-17)
run(persona, task, epoch, since = custom ?? window_start)
 admission captures: window kind (automatic | custom), a fixed upper bound, each component's
 mapping_version and the task's component-set digest; every fetched subject (Slack thread, PR,
 component files) is installed via installObservation(subject, fingerprint, expected), which
 reuses the current observation when the fingerprint is unchanged and refuses a fetch whose
 subject moved on while it ran                         (R2-3, R2-7, V1-A, OV-1, OV-7, OV4-11)
 1 Resolving task      components · paths · endpoints · response identifiers · mapping_version
                       └ no mapping ─► "Limited task context" card + All-updates link ─► Partial
 2 Reading sources     ∥ GitHub: PRs updated ≥ since · tree@head · PRs with existing assessments for
                         this task's components whose blob SHAs, mapping_version, rules version,
                         prompt version or model changed; re-reading these tracked PRs outside the
                         window is the bounded NFR-PR-01 exception      (OVC3, OV-10, UD-24)
                       ∥ Slack: history(oldest = since − lookback) → roots CREATED ≥ since (even with
                               no replies) or with latest_reply ≥ since                       (R2-6)
                               + known decision threads re-read in full (root, every reply, edits
                                 and reactions), least recently attempted first (the later of
                                 last_checked_at and last_failed_at), within the per-run budget;
                                 a failed refresh of a known-only thread (not in this run's
                                 window set) doesn't make the run Partial: its decision shows
                                 "Evidence unavailable" and it counts as not refreshed in N of M
                                                              (V9, OV4-2, OV4-3, OV5-11, X1)
                               + replies for threads explicitly referenced by candidate PRs
                                 (allowlist only; every referenced thread's ID is kept on the
                                 PR observation, allowlisted or not)                  (C3, X-5)
                               lookback is the bounded NFR-PR-01 exception (UD-17)
                       └ source error on a window thread (history scan, a discovered thread or one
                         a candidate PR references; a thread-level "not found" such as
                         thread_not_found is positive evidence of deletion: it sets deleted_at,
                         counts as read and is no error; channel-level and access errors such as
                         channel_not_found or not_in_channel stay errors; X1, X7, X9)
                         / page cap ─► notice + evidence_unavailable ─► Partial; the
                         window is split into fixed slices with an in-memory continuation keyed by
                         persona × task × window kind × since; it records the covered slices, the
                         position (last message ts) inside a partly read slice, and the upper
                         bound, component-set digest and mapping versions of the run that began
                         it. A later Refresh or Retry with the same key reads only what's left
                         plus newer slices up to its own upper bound (after a restart, from the
                         run's since: window_start, or the custom date); if its component-set
                         digest or a mapping version differs, it discards the continuation and
                         starts again from the run's since
                                                 (R2-6, V6, K1, OV4-4, W1, OV5-2, OV6-6)
                       └ known-thread budget used up ─► not Partial; the coverage line says
                         "known decision threads refreshed: N of M"                          (V9)
 3 Reading PR diffs    per candidate PR: PR object (head.sha, title, body, state: open, draft,
                       merged or closed, base branch; X-3) ·
                       GitHub's PR files patch · contract @ head.sha · contract @ base = the PR's
                       own contract patch reverse-applied to contract @ head            (R2-2, V10)
                       └ patch missing, truncated (its +/- line counts differ from the file's
                         additions/deletions) or not applicable, or it touches the contract
                         while the diff is empty ─► "Impact uncertain"; the item stays
                         resolvable                                              (OV4-5, K-4)
 4 Matching component  rules: contract diff · relevance · citations (read access on mapped receivers)
                       · fact key · mapping outdated? ─► submitSuggestions(system)
 5 Drafting impact     ready assessment, fact-key hit, same prompt version and model ─► reuse
                       fact-key hit, different prompt version or model, or a failed assessment
                         ─► llm.explain_impact regenerates the explanation; identity and review
                         states stay                                          (OV4-9, OV5-13)
                       miss ─► llm.explain_impact ─► validate
                       the explanation never states the PR state or the classification (both
                         derived at read time), so a merge alone needs no new explanation (W5)
                       └ invalid ×2 ─► rule facts + "Impact uncertain" + Retry
                       └ explanation discarded (newer data) ─► the card keeps its facts and shows
                         "Explanation not shown: newer data arrived. Refresh to update."  (DR3-4)
 6 Checking decisions  prefilter threads (C6, incl. the task's known relevant PRs, V2-B)
                       ─► llm.extract_decisions (≤1 per thread) ─► pair-wide signals E, O, T
                       + llm.judge_link (S) ─► rules confidence ─► submitSuggestions(system)
                       + every (current decision version, known relevant PR) pair with no pr_link
                         judged on that version is judged, whichever run created the version
                         (a scan included), independent of impact re-analysis and of the cursor;
                         beyond the config cap, never-judged pairs go first, then the oldest
                         judged_at, and the card says "N more possible links not checked yet";
                         a judgment with no suggestion is stored as pr_link not_suggested
                         (hidden)                                            (R2-14, OV-2, K3)
                       candidate PRs are always scored; the judged-on-version skip covers only
                         the known-PR pairs. "Judged on X" = decision_version_id = X or
                         ai_decision_version_id = X; a decided row's outcome goes to ai_* only,
                         and every judgment sets judged_at (and, on a decided row,
                         ai_judged_head_sha)                             (W-3, OV5-6, OV6-5)
 7 Done                Ready | Partial | Failed (Failed ─► the non-AI All-updates list)
                       any result discarded by compare-and-swap ─► Partial, with "Newer results
                         arrived during this catch-up." in the Partial banner      (V1-A, DR3-3)
                       automatic + full window coverage + no discards + Ready ─► last_catchup_at =
                         window_start = the covered upper bound: the run's own bound, or the
                         bound of the run that began the continuation it completed; custom-range
                         runs never move the cursor                        (D13, R2-7, V6, W1)
                       the newest catch-up run for persona × task saves its ordered card IDs,
                         window and coverage to catchup_state.last_view_json (compare-and-swap
                         on last_run_id; incl. empty and Partial runs)          (R2-8, V-19)
                       publication is compare-and-swap on the captured observations, mapping
                         versions, task component-set digest and epoch; a stale result is
                         discarded, not merged                             (R2-3, OV-1, OV-7)
                       every run records its Slack coverage bound: "Slack coverage: threads since
                         <date> · known decision threads refreshed: N of M" (N of M only when
                         N < M; §13.3 holds the copy)                             (OVC6, V9, K-14)

Scan (D7, OVC8): POST /api/scans {since?} ─► Reading discussions (Slack only, same discovery as stage 2)
                 ─► Extracting decisions (whole whitelisted window, no prefilter, no link judging)
                 ─► Done (never moves any window)
Explain/retry:  POST /api/assessments/retry {prNumber, componentId, taskId, runId} ─► stages 3–5
                for one pair; it updates that task's saved view only if last_run_id = runId (OV-8)
```

- **Run snapshot:** `{runId, kind, stages[{name, label, status}], cards[], notices[], status, window, coverage}`. The first stage is visible within 1 s (NFR-PF-01). A reload resumes the same run, and the newest run per persona × task supersedes older ones.
- **Process restart:** `GET /api/runs/:id` returns 404, and the client shows "Catch-up interrupted: Retry". Committed work is reused. The in-memory slice continuation is lost, so Retry re-reads from the run's `since` (`window_start` for an automatic run, the requested date for a custom one; OV6-6); the cursor hasn't moved, so nothing is skipped (V6).
- **Thread prefilter (C6, V2-B):** in a catch-up, a thread is sent to `extract_decisions` only if a candidate PR or one of the task's already-known relevant PRs references the thread (DEC-n or permalink), the thread mentions one of those PRs by number, or it mentions a mapped endpoint path, an identifier changed by any of those PRs, or the component name. The set of known relevant PRs is capped in `config/` (K-15). When no thread qualifies, the card shows "No linked discussion found in scanned threads" (never "no decision").

---

## 6. Rules

Thresholds live in `config/rules.json`. Except where amended below, the tables in **PC §4.5** (relevance signals and labels, impact classification, link signals E/O/C/T/S and confidence, link headline) are normative.

**Amendments:**
- **Contract diff (OVC7, corrected by R2-2 and R2-5, refined in round 3 by V10 and V-20).**
  - **Comparison points.** The GitHub adapter supplies the PR's `head.sha`, its files patch, whether it merged, and its base branch. The contract at head is the configured contract file at `head.sha`; the contract at base is that file with **the PR's own patch for it reverse-applied** (e.g. jsdiff `reversePatch` + `applyPatch`). Diff the mapped operation between the two. GitHub's `base.sha` is not used.
  - **Why.** After a normal merge the PR head is its own merge base, so a diff against the target branch, or against a merge base computed from a later base commit, comes back empty (reproduced locally in rounds 2 and 3). The PR's own patch is the change GitHub shows for the PR, whether it is open, merged, squashed or rebased; a round-3 local probe recovered the exact fork-point contract after a merge while the base branch had moved on.
  - **Uncertain cases.** A missing, truncated or non-applying patch, or a patch that touches the contract file while the contract diff is empty, gives "Impact uncertain" with the PR link, and the item stays resolvable (an omitted patch never comes back, so it is not "Evidence unavailable"; K-4). A patch counts as complete only if its added and removed line counts equal the file entry's `additions` and `deletions` (OV4-5). Nothing silently becomes "no change".
  - **Parsing.** Parse with `@apidevtools/swagger-parser` with external resolution disabled (`{resolve: {external: false}}`, verified on 13.1.0). With it, the parser leaves external `$ref`s in place **without an error**, so after parsing, walk the document: any `$ref` not starting with `#/` gives "Impact uncertain" with the reason "the contract references an external file". Zero file or network reads (R2-5, V-20).
  - **Renames.** A removal plus an addition is reported as "removed X, added Y (possible rename)" unless the evidence supports a rename.
- **Citations (C4 + D20).** For each changed field, search the component files at head for a **read** (`<recv>.field`, `<recv>?.field`, `<recv>['field']`, or destructuring `{ field }` from `<recv>`). `<recv>` must be one of the mapping's response identifiers for that endpoint.
  - A read on another receiver, or a match only in a comment or string, gives "Impact uncertain" with the line shown.
  - Each citation stores the **component commit SHA** that was inspected (which may differ from the PR head), plus path, lines, blob SHA and a digest of the cited lines. The UI opens that commit and path (R2-2).
  - "No reference found" never means "no impact" (INV-09).
- **Classification at read time (OVC4).** The stored facts (verified changed elements and citations) plus the current PR state give: Breaking = cited **and** merged **into the default branch** (a merge into a release branch is not "Affects main"); Potentially breaking = cited and open/draft, closed without merging, or merged into a non-default branch; or uncited ("Impact uncertain"); Non-breaking = additive-only (a positive rule); Unknown = no verifiable change. PR-state labels: "May affect · PR open/draft", "Affects main · merged", "Closed · not merged" or "Merged into <branch> · not main" (UD-27, X8). The item stays resolvable in every state.
- **Fact key (D14).** `sha256(contractDiffDigest(mapped op, patch base→head) ‖ hunkDigest(rule-used hunks) ‖ componentBlobSHAs ‖ mapping_version ‖ rulesVersion)`. The prompt version and model are *not* in the fact key; changing them regenerates the explanation without re-opening reviews. Idle PRs are re-checked for a rules-version, prompt or model change too (OV-10).
- **Prefilter.** As in §5.
- **Shared link confidence (R2-15).** The shared score on `pr_link` is computed only from **pair-wide** signals: E (explicit reference), O (endpoint/field overlap between the decision and the PR), T (timing) and S (semantic agreement). Signal C (a field citation in a particular component) is **task-specific**: it appears on that task's card as corroboration, and never changes the shared score or rationale. Opening a different task therefore can't change the team's link rationale. This adjusts PC §4.5's confidence table:
  - High = E, always (FR-DL-06); when S = unrelated the link also shows the "signals disagree" flag (round-3 V12). Or O + S + T.
  - Medium = O + S; or S + T.
  - Low = O alone or S alone.
- **Link headline (V4, K-5).** PC §4.5's headline rule stands, plus one case: when the decision's human status is Confirmed on an older version and its current version is materially newer, the headline reads "Decision changed since confirmed: check this link".
- **Mapping verification (R2-16).** Citations and relevance treat a mapping as verified only while `verified_version = mapping_version` (V1-B) and the mapping isn't outdated (K-2). Otherwise they show "Dependency not verified". The label is derived at read time, so verifying a mapping clears it without re-analysis. A head that can't be inspected leaves the status unchanged (V-25).

---

## 7. LLM tasks

Rules shared by all tasks (unchanged from **PC §4.6**):
- strict Structured Outputs schemas defined in `shared/`;
- no model tools;
- the system prompt frames data blocks as untrusted;
- data is a JSON block whose items carry IDs;
- Slack authors are pseudonymized per thread;
- the gateway redacts secrets (tested with planted secrets);
- validation failure → one retry with the errors appended → uncertainty labels.

| Task | Change vs PC §4.6 |
|---|---|
| `extract_decisions` | Returns **at most one** candidate per thread (D8). Status vocabulary is `{proposal, unresolved, likely_agreed, not_a_decision}`, never "confirmed" (INV-02, D11). `likely_agreed` requires an agreement message from an author other than the proposer; otherwise it is downgraded to `unresolved`. |
| `explain_impact` | Input carries only rule-verified facts, without the PR state or the rule classification (amends PC §4.6's input row; both are derived at read time). Validation replaces "Must not contradict the classification" with "Must not state a PR state or a classification" (W5). Output: explanation of at most 3 sentences; `next_actions ∈ {update_api_mapping, check_response_fields, run_integration_check, review_pr}`, rendered as **advisory text** (FR-IE-04; see pending design finding P-1). |
| `judge_link` | Unchanged; now covered by an eval (S-1 implements, S-2 related, the 5b pair unrelated). |
| `extract_changes` | Should; used only when no contract change is found. |

**`requestKey(task, inputs)` (C11)** defines request identity for the live cache, fixture lookup and planted-error variants. Fixture files are named by it, and a helper script computes keys for hand-written fixtures.

**Planted variants (fixture LLM adapter only; INV-11):**
- **5a** overrides `extract_decisions` for S-2 to `likely_agreed`, citing the second author's non-agreeing reply.
- **5b** overrides `judge_link` for the extra seeded pair to `implements` a wrong PR.

Both variants must pass validation and render identically to real suggestions; golden tests prove it.

---

## 8. API (deltas vs PC §4.9; all other PC routes unchanged)

- **Same origin, JSON.** Every request and response is a zod schema. Mutations carry `expectedVersion` **and** `epoch`.
- **Error envelope:** `{ error: { code, message, current? } }`. The codes are PC's plus `RESET` and `CHANGED`.

| Method and path | Purpose |
|---|---|
| `POST /api/catchups {taskId, since?}` → `202 {runId}` | Start a catch-up run (replaces the NDJSON stream) |
| `POST /api/scans {since?}` → `202 {runId}` | "Scan discussions" (D7) |
| `GET /api/runs/:id` | Run snapshot for polling |
| `POST /api/assessments/retry {prNumber, componentId, taskId, runId}` → `202 {runId}` | Explain/retry one pair; updates that task's saved view only if it is still the displayed run (OV-8) |
| `GET /api/evidence/:ref` | `{excerpt, availability, digestStatus: same \| changed \| unavailable, openOriginal: {url, needsAccess: true}}` (C5, C7). It re-fetches a subject whose last-known availability is older than the TTL and records the outcome, so it never returns `expired` (C9, OV4-14, W2, W-6) |
| `POST /api/evidence/retry {itemRef}` | Re-fetch evidence; never runs inference |
| `POST /api/entities/:type/:id/undo {expectedVersion, epoch}` | Undo-latest (D10), over human actions only (V-21); `409 CONFLICT` shows another person's later action. While evidence is unavailable, Undo is allowed when it returns the item to Needs review or Suggested (V1-C) |
| every item DTO | carries `allowedActions[]` (C10), the derived `evidenceState` (available, changed, unavailable, expired; C9, OV4-14, W2, W-6) and the `epoch` it was rendered under (OVC2) |
| any mutation with a stale epoch | `409 RESET` → client returns to persona selection (C2) |
| **object authorization (R2-11)** | The persona always comes from the session, never from the request. Personal objects (review items, personal history, runs, the last-run view, undo of personal actions) are scoped to the session persona and the current epoch. Another persona's object returns `404`, with no audit row written. A task is authorized against the persona's assignments. Evidence refs resolve only through authorized app records and allowlisted sources. Shared objects (decisions, links, mappings) are team-visible, and their actions are attributed to the session persona. The study persona lock (design D10) is enforced on the server for new sessions as well as open tabs. |
| `GET /api/review-queue` | The typed projection from §4 (impacts, links, decision statuses), with per-state counts and a per-type breakdown (R2-9, V2-A) |
| `POST /api/decisions/:id/status {versionId, observationId, status, supersededBy?, expectedVersion, epoch}` | Sets the human status **on that exact decision version, as displayed**: `observationId` is the thread observation the person was shown. If the current version or the thread observation differs, the response is `409 CHANGED` and nothing is saved (R2-1, OV-4; UI in DR3-5). A re-confirm after "Changed since analysis" saves a new non-material version with the displayed fingerprints (V3). `supersededBy` (a DEC-n) is required when status = Superseded (SM-1, OV4-15) |
| `POST /api/links/:id/review {action, decisionVersionId, threadObservationId, prObservationId, expectedVersion, epoch}` | Confirm link or Reject **for the decision version, the thread observation and the PR observation the person was shown** (`decisionVersionId`, `threadObservationId`, `prObservationId`). If any of them differs from the current one, the response is `409 CHANGED` and nothing is saved; the detail reloads as in DR3-5 (INV-29, OV4-1, OV5-7, OV6-3). Replaces the body of PC's route |
| `POST /api/review-items/:id/actions {action, assessmentId, remindPreset?, expectedVersion, epoch}` | PC's impact action route, plus **the assessment the person was shown** (`assessmentId`). If it differs from the review item's `current_assessment_id`, the response is `409 CHANGED`, nothing is saved, and the card reloads with the current assessment (SM-4, OV6-4) |

---

## 9. Concurrency, consistency and reset

1. **One instance, one writer module.** Each command is one transaction: mutation + audit row (+ review re-queue when needed).
2. **Optimistic concurrency** on every mutable row via `version`. A conflict returns 409 with the current state.
3. **AI never overwrites human state** (INV-03). AI writes are limited to `ai_*` columns, new `decision_version` rows and `decision.current_version_id` (V-21). On a link a person already decided, the AI's judgment for a newer decision version goes only into that row's `ai_*` columns (V5).
4. **Compare-and-swap publication (R2-3; replaces OVC5; completed in round 3).** Timestamps and SHAs can't order competing writes: editing a message or removing a reaction keeps its timestamp, and SHAs have no order.
   - Each fetched subject (Slack thread, PR, a component's files at default-branch head) is installed as a `source_observation` with a per-subject `observation_no` and content fingerprint (OV-1). Installation is itself compare-and-swap against the observation that was current when the fetch began (`expectedObservationNo`), so a late fetch can't become current just by arriving last; a refused install discards that subject's result (OV4-11). Installing a fingerprint equal to the current one reuses the current observation (V1-A) and updates its `last_checked_at` (OV4-3). A failed fetch sets `last_failed_at` on the current observation and changes nothing else; a read of a pinned revision (a citation's component commit, an assessment's PR head) records only its outcome and never installs a fingerprint, so the current observation can't roll back (W2, OV5-5).
   - `submitSuggestions` changes shared facts or a current-review pointer only if, inside its transaction, the subject's current observations, each component's `mapping_version`, the task's component-set digest and the epoch all equal what the run analyzed (OV-7). Otherwise the result is discarded and the run ends Partial with "Newer results arrived during this catch-up"; the cursor doesn't move, so the next catch-up re-covers it (V1-A).
   - The same check covers two personas running at once and a scan overlapping a catch-up.
5. **Reset fencing (C2 + OVC2).** Reset increments `reset_epoch`, aborts in-flight runs, clears the raw cache, deletes the `app` tables and loads the baseline for the chosen mode/variant, in one transaction. Every mutation (run or human) checks the epoch it echoes.
6. **Undo-latest (D10).** It restores the before-snapshot of the latest non-undone human event on an entity, as a new version. It never moves `current_version_id` (AI readings are not undone; V-21). Derived state is recomputed, never undone (PC §4.10-8).
7. **Lazy time transitions.** Due snoozes flip to Needs review when read. "Tomorrow" means 09:00 in the persona's browser time zone, sent with the request.
8. **Spend cap (R2-12).**
   - Every LLM attempt has bounded input and `max_output_tokens`.
   - Before dispatch, `reserveSpend` atomically checks that settled spend plus all outstanding reservations plus this attempt's **worst-case** cost (max tokens × price, the retry being a separate attempt) stays within the daily cap. If it doesn't, the attempt is refused with zero provider calls.
   - `settleSpend` replaces the reservation with the actual usage.
   - An attempt dispatched but never settled (crash, timeout) counts against its own day's cap at its reserved cost, across restarts and resets; this release has no reconciliation step (V-23).

   The OpenAI project budget remains the second control.
9. **Review eligibility by type and evidence (R2-10; round-3 V1-C, V3, V5).**
   - **While evidence is unavailable,** no item of any type can be resolved: Confirm, Not relevant, Dismiss, Confirm link, Reject and Set status are disabled with the reason "Evidence unavailable: retry first" (focusable, `aria-disabled`; DR3-8). Retry evidence is enabled; Remind later stays for impacts; Undo and Reopen that return an item to Needs review or Suggested stay enabled (FR-RV-05); Undo that would restore a resolved state waits for evidence. Availability comes from one `rules/` function over every subject the item cites (a decision: its thread; a link: the decision's thread and the PR; an impact: the PR, the component files and the threads the PR references; X-5): unavailable if a cited subject has no current observation (OV5-3) or its `last_failed_at` is later than its `last_checked_at`; expired if its `last_checked_at` is older than the TTL; otherwise available. Item DTOs and commands call the same function (W2). Expired counts as unavailable until the evidence fetch (opening the item, or Retry evidence) refreshes it (C9, OV4-14); the UI starts that fetch as soon as the item is shown and says "Checking evidence…" meanwhile (DR4-3). A source Slack reports deleted (`deleted_at`), or a cited message missing from a successful read, shows "Deleted in Slack" and no longer counts toward availability, so the item stays resolvable (X9). Any persona who can see a shared item may refresh its PR evidence (UD-26).
   - **An edited Slack message** cited by a decision shows "Changed since analysis" and puts the decision in the shared queue; the human status stays on its version. A re-read creates a new pending version only if the reading materially changes (R2-1). Otherwise the flag clears only when a person re-confirms (Confirmed) or reaffirms (Unresolved, Not a decision, Superseded with its DEC-y), which saves a new non-material version with the fingerprints they were shown, and only if that save binds the thread observation they saw (V3, OV-4, UD-28); a material re-read replaces it with "Changed since confirmed — needs review", or "Changed since reviewed — needs review" for any other human status (OV-5a, OV4-16, W4). A materially newer pending version is a Candidate for SM-1: Set status on it offers Confirmed, Unresolved and Not a decision, whatever the earlier version's status, which stays on its version (OV6-9). It does not re-queue an impact unless the impact's fact key changed (INV-23).
   - **Links follow material versions only.** A link decided on version A is flagged "Decision changed since this link was decided" and re-queued when a materially different version becomes current; a non-material successor (a re-confirm) keeps it current (V5, OV-5). A rejected link also re-enters the queue, still rejected, when its PR head changed since the rejection and the AI's judgment of the new head scores a suggestion ("⚠ PR changed since this link was rejected"; X2, OV6-5). Confirm link and Reject carry the decision version, the thread observation and the PR observation the person was shown; a different current one returns 409 CHANGED (OV4-1, OV5-7, OV6-3).
   - **Commands re-check eligibility.** Every resolving command (Confirm, Not relevant, Dismiss, Confirm link, Reject, Set status) and Undo re-check, inside the command, the reviewed version (for impacts, the displayed assessment; OV6-4) and the derived availability above, and still make zero source calls (C9, OV4-10, W2).
10. **Concurrency limits** (config): LLM 4, GitHub 6, Slack 3.

---

## 10. Failure handling

Unchanged from PC §4.11, plus these rows. The "PR patch missing …" row below replaces PC's "Large PR with the patch omitted" row (K-4).

| Failure | What the user sees | Recovery |
|---|---|---|
| Slack 429/timeout during a catch-up or scan | Partial when a window thread is affected (a known-only thread isn't, X1); "Evidence unavailable" on affected items; the window does not advance | Retry evidence or refresh; nothing from that period is skipped |
| GitHub 429/timeout during a catch-up | Partial banner line "GitHub couldn't be reached. Slack results are shown."; "Evidence unavailable" on affected items; the window does not advance | Refresh; nothing from that period is skipped (K2) |
| History pages exceed the per-run cap | Partial banner line "Slack history was too long to read in one catch-up. Refresh continues where it stopped.", with the coverage bound shown (K2) | A later Refresh or Retry with the same key resumes from the in-memory continuation, including inside a partly read slice (after a restart, or when the task's components or mappings changed, from the run's `since`: `window_start`, or the custom date; OV6-6), and eventually covers the window, provided activity between two Refreshes fits within one run's page budget (OV6-8); the cursor then moves to the bound of the run that began the continuation, so replies posted in between are read by the next catch-up (R2-6, V6, K1, OV4-4, W1, OV5-2, OV6-6, OV6-8) |
| Known decision threads exceed the per-run refresh budget | Coverage line: "known decision threads refreshed: N of M"; the run can still be Ready | Least recently attempted first (the later of `last_checked_at` and `last_failed_at`); each refresh re-reads the whole thread: root, every reply, edits and reactions (V9, OV4-2, OV4-3, W-5, OV5-11) |
| PR patch missing, truncated (its line counts differ from the file's additions/deletions) or not applicable, or it touches the contract while the diff is empty | "Impact uncertain" + PR link; the item stays resolvable | Nothing silently becomes "no change" (R2-2, V10, K-4, OV4-5) |
| Contract contains an external `$ref` | "Impact uncertain" ("the contract references an external file"); zero file/network reads | Inline the referenced schema in the demo contract (R2-5, V-20) |
| Late result after a newer observation | Partial banner line "Newer results arrived during this catch-up." with [Refresh]; a card whose explanation was dropped keeps its facts (DR3-3, DR3-4) | Refresh; the cursor didn't move, so the next catch-up re-covers it (R2-3, V1-A) |
| Process restart mid-run | "Catch-up interrupted: Retry" (`GET /runs/:id` → 404) | Re-run; committed results are reused |
| Message edited after verification | "Changed since analysis"; the decision stays Confirmed and returns to the shared queue | A person re-confirms, or a material re-read creates a pending version (V3) |
| Thread changed while someone sets a status | "This thread changed while you were reading. Your status wasn't saved. Review the new reading below." | Choose again on the new reading (OV-4, DR3-5) |
| Decision, its thread or the PR changed while someone confirms or rejects a link | 409 CHANGED; the detail reloads with the new reading, as in DR3-5 | Decide the link again on the new reading (OV4-1, OV5-7, OV6-3) |
| Stale tab after a facilitator reset | 409 RESET → persona picker | Re-pick persona |
| Prefilter finds no related thread | "No linked discussion found in scanned threads" | Run "Scan discussions" |
| Contract file unparsable | Unknown + "Impact uncertain" + PR link | Fix the demo contract |
| Explanation invalid twice | Rule facts + "Impact uncertain" + Retry | Retry calls `explain_impact` again; a failed assessment is never reused (OV5-13) |
| Cited evidence never fetched (e.g. a thread in a channel that isn't whitelisted, S-3) | "Evidence unavailable"; resolving actions disabled with their reason | Fix the config, then Retry evidence (OV5-3) |
| A known thread fails on every refresh | The run can still be Ready and the window advances; its decision shows "Evidence unavailable" and the coverage line shows "N of M" (X1) | Other known threads still rotate in, because rotation uses the last attempt (OV5-11) |
| Slack reports a cited thread or message deleted (a thread- or message-level "not found"; channel-level and access errors are ordinary failures) | "Deleted in Slack" on that evidence; the item stays resolvable; the run isn't Partial | Nothing to retry: a deletion is positive evidence (X7, X9) |
| A rejected link's PR was reworked | "⚠ PR changed since this link was rejected"; the link is back in the shared queue, still rejected | Confirm link or Reject again (X2, OV6-5) |
| A review submitted from a stale view (another task's saved card, or a thread edited during link review) | 409 CHANGED; the card or detail reloads with the current evidence and DR4-4's notice | Decide again on what is shown (OV6-3, OV6-4) |

**Critical gaps** (no test, no handling, and silent): none remain after the approved fixes, including round 4's (OV4-1, OV4-2, OV4-5, OV4-11) and round 5's (W-1, OV5-2, OV5-7, OV5-9).

---

## 11. Security

Unchanged from **PC §4.12**:
- access and admin codes with attempt limits and constant-time comparison;
- signed httpOnly/Secure/SameSite=Lax cookie;
- Origin and JSON checks on mutations, and HSTS;
- React escaping, with no raw HTML or markdown;
- links built on the server from IDs, for allowlisted hosts only;
- prompt-injection framing;
- secret redaction;
- secrets only in the environment, with a gitleaks scan before publishing;
- logs carry IDs and counts only.

Changes:
- **Credentials (D12):** a GitHub fine-grained PAT (read-only, one repo, hard expiry) and a read-only Slack bot token with no rotation. The README records the date the Slack app will be uninstalled (revocation).
- **Access attempts:** keep a global limit, and set the per-IP limit high enough for study participants on a shared campus NAT.

---

## 12. Invariants

PC INV-01…20 are carried, with these changes and additions:

| ID | Invariant | Enforced by | Verified by |
|---|---|---|---|
| INV-09 (amended) | A citation requires a read access on a mapped response identifier; absence or a mere mention never means "no impact" | rules/citations | unit tests |
| INV-12 (amended) | Only `commands/` writes `app` tables. `store/` is importable only by `commands/` (writes) and `queries/` (read-only, R2-4) | lint dependency rule | architecture test |
| INV-17 (amended) | Every mutation (run or human) checks the reset epoch it echoes | commands | API + golden tests |
| INV-21 | Decision identity = (channel, root_ts); AI never deletes human state | schema + commands | golden re-run test |
| INV-22 (amended, rounds 3, 5 and 6) | `last_catchup_at` advances only on an automatic Ready run with full window coverage and no discarded results, to the covered upper bound; after a resumed catch-up, the upper bound of the run that began it (W1, UD-25) | commands | golden (Partial keeps window; custom run; resumed retry; reply posted between a Partial run and its Refresh; a known-only thread that keeps failing (X1); a PR linking a deleted thread (X7); discarded result) |
| INV-23 (amended, round 4) | Impact reviews re-queue only on a fact-key change; decision and link items re-queue as §9 item 9 says (OV4-17) | rules/factKey + commands | golden (typo commit, contract change) |
| INV-24 | In a catch-up, only prefiltered threads reach the LLM | rules/prefilter | golden (S-4 thread → 0 LLM requests) |
| INV-25 | One `requestKey()` for cache, fixtures and variants | llm | unit test |
| INV-26 (amended, rounds 4 and 5) | Resolving commands (Confirm, Not relevant, Dismiss, Confirm link, Reject, Set status) and Undo make no source call and use the same derived availability as the item DTO (OV4-10, W2) | commands, rules/availability | API test |
| INV-27 (amended, R2-3, rounds 3, 4 and 6) | Shared facts and review pointers change only by compare-and-swap against the exact source observations (thread, PR incl. title, body, state and base branch, component files), mapping versions, task component set and epoch analyzed; an identical fingerprint reuses the current observation; an install whose subject moved on during the fetch is refused (OV4-11, OV4-12, OV5-10, X-3) | commands, `source_observation` | barrier tests: same-timestamp edit, reaction removal, force-push, PR body edit, a merge during the run, delayed fetch, mapping change, component edit, task unlink, two personas on one PR, scan overlapping a catch-up |
| INV-28 (amended, R2-2, round 3) | Contract changes come from the PR's own patch reverse-applied to the contract at its head, never from the current target branch or `base.sha`; a missing patch or a patch/diff disagreement gives "Impact uncertain" | sources/GitHub, rules/contractDiff | Git fixture: open, merge, squash, rebase and release-branch merge cases and a base-branch edit after the fork all give the PR's own change |
| INV-29 (amended, rounds 3–6) | Any human status, attribution and link decision refers to one immutable decision version (`human_version_id`, `pr_link.decision_version_id`); a materially different reading never inherits them, and a person attests only to evidence they were shown | schema + commands | version A confirmed, contradictory B arrives: A keeps its verifier; B is confirmed only after a new action; a stale `observationId` gets 409 CHANGED, and so does a link review with a stale `decisionVersionId`, `threadObservationId` or `prObservationId` (OV4-1, OV5-7, OV6-3); an impact action with a stale `assessmentId` gets 409 CHANGED (OV6-4) |
| INV-30 | No file or network I/O happens outside `sources/`; contract parsing never resolves external refs | rules config + architecture test | instrumented resolvers record zero reads |
| INV-31 | Settled spend + outstanding reservations ≤ daily cap at all times | llm + commands | fake-provider race, max output, retry, restart after dispatch |
| INV-32 | Every personal read and write is scoped to the session persona and epoch | http + commands | cross-persona read, action and undo are denied, with no audit change |
| INV-33 (amended) | No content read from a live source is written outside the TTL cache; `fixtures/` holds only hand-written scenario content | process + architecture test | off-script canary never appears in fixtures, DB or logs |

---

## 13. UI baseline

**Screens** (RA AMB-19):
- Enter (access code → persona)
- **Catch-up** (task picker, progress strip, freshness and coverage line, change cards with impact detail and the evidence panel)
- **Decisions & links** ("Scan discussions")
- **Review queue** (with Review history and Undo)
- Dependencies
- a hidden Facilitator panel

The navigation order follows the approved mockups: Catch-up, Decisions & links, Review queue, Dependencies.

**Approved mockups** (images are visual references; the text in this document wins on sizes and behavior):

| Screen | File | Direction |
|---|---|---|
| Catch-up | `mockups/catchup-A.png` | A single column of change cards. The top card expands into labelled rows: **Evidence** (contract diff excerpt, component line with the field highlighted) → **Why this matters** (with an "AI suggestion · not a verified fact" badge and a classification) → **Discussion** (decision status with attribution, link confidence and its signals) → **Next actions** → four equal-weight review buttons (Confirm, Not relevant, Remind later, Dismiss) and "No code is modified automatically". The text overrides its link-confidence line, which lists "field cited" (UD-18 puts the citation on the card), and its coverage line (V9). |
| Decisions & links | `mockups/decisions-links-A.png` | A table list plus a detail panel. Quoted Slack messages first, then "AI read this thread as …", then the Set-status segmented control with nothing selected, a "You weren't in this thread" warning, and Suggested links with Confirm link / Reject. |
| Review queue | `mockups/review-queue-A-2.png` | Counter tabs, a list, and a detail panel with Evidence (availability, Retry) first, then the AI suggestion, then actions with nothing preselected. Confirm is disabled with a reason when evidence is unavailable. Remind later offers 1 hour / Tomorrow 9:00. Review history / Undo last action. **Build a 60/40 list/detail split**; the image is roughly 45/55. The image shows Not relevant and Dismiss enabled while evidence is unavailable; the text disables them (R2-10, V1-C). |
| Decisions & links, changed reading (round 3) | `mockups/decisions-changed-reading.png` | Only the image's left column, "A · Stacked cards": quoted messages (new ones tagged "New since confirmed") → Confirmed reading → amber notice → New AI reading · not verified → Set status for the new reading (nothing selected) → Linked PRs with the "Decision changed" flag. The text overrides its colored reading boxes (DR3-6) and its B and C columns. |
| Decisions & links detail, round-4 states (design round 4) | `mockups/decisions-detail-round4-states.png` | The detail panel for a decision marked Unresolved with a materially new reading: quoted messages (one "Deleted in Slack", one tagged "New since reviewed") → "Marked unresolved by <name>" reading → amber notice → New AI reading · not verified → Set status (Confirmed, Unresolved, Not a decision; nothing selected) → Linked PRs with the round-4–6 link states. Regenerated after the review (design round 4, D10) to show DR4-1's stacked chips, DR4-5's neutral history chips and DR4-6's neutral classification beside a closed PR. The text overrides its gray list "Confirmed" chips (existing chips keep their colours) and its channel-ID thread column. |

**UI rules carried from the requirements:**
- Evidence appears before the recommendation, and no review option is preselected (NFR-TR-05).
- Every status is shown as an icon plus text from `shared/vocabulary`.
- Excerpts are shown in the app; "Open original" is secondary and labelled "needs access" (C7).
- Buttons come only from `allowedActions` (C10).

### 13.1 Design decisions (from `/plan-design-review`, 2026-11-28)

Design completeness went from 1/10 to 8/10 (every rated pass is now at 8 or above). **Where this text differs from a mockup image, the text wins.** The images were deliberately not regenerated (design D12). Round 3 (2026-11-29) reviewed the states added by the round-3 eng review: 4/10 → 8/10, decisions DR3-1…DR3-8 below (round-3 design D6–D13 in the review record). Round 4 (2026-11-29) reviewed the states added by eng rounds 4–6: 5/10 → 9/10, decisions DR4-1…DR4-6 below (design round-4 D3–D9 in the review record).

| # | Decision | Applies to |
|---|---|---|
| D1 | **Next actions** are a plain advisory list: one short line per action with a link (e.g. "Check response fields → open diff"). No checkboxes, no saved state (FR-IE-04, FR-RV-08). | Catch-up card (overrides the mockup checkboxes) |
| D2 | The **Review queue detail panel starts with an item header**: type icon and label, title, PR-state chip, uncertainty label, plus a link to the full card in Catch-up. Evidence follows it. | Review queue |
| D3 | **Progressive cards:**<br>• a card renders as soon as its rule facts (evidence, classification, citations) are ready;<br>• the AI explanation shows "Drafting explanation…" until it arrives;<br>• cards insert in relevance order;<br>• **a card the user has expanded never moves**;<br>• the stage strip stays until Done. | Catch-up |
| D4 | Per-screen **state table** (§13.3). | All screens |
| D5 | **Confirm is never gated on opening the evidence.** It is enabled whenever evidence is available. While evidence is unavailable, nothing can be resolved, and the disabled actions stay focusable with their reason (§9 item 9; R2-10, V1-C, DR3-8). The inline excerpt sits above the buttons. Expanding the full evidence is optional and logged as **"expanded full evidence"**. Use of the inline excerpt is recorded through think-aloud observation, and error detection is reported separately, so the study doesn't mistake "didn't expand" for "didn't check" (R2-17). | Catch-up, Review queue |
| D6 | **"You're caught up" closing state.** When every item for the task is resolved or snoozed, show "You're caught up on <task>" with the user's own counts (e.g. "3 reviewed: 2 confirmed, 1 not relevant · 1 reminder for tomorrow 9:00") and [Next task] [Review queue]. It shows only the user's own actions, never comparisons (NFR-SF-02), and has no celebration effects. | Catch-up |
| D7 | **Brand and icons:**<br>• the `</>` mark (from the Catch-up mockup) on every screen;<br>• Lucide icons, 20px outline, fixed per nav item: Catch-up = `history`, Decisions & links = `git-merge`, Review queue = `list-checks`, Dependencies = `network`. | All screens (overrides the differing mockup logos and icons) |
| D8 | **Design tokens** (§13.2). | All screens |
| D9 | **Accessibility Musts** (UD-15):<br>1. Keyboard-reachable core flow in a logical Tab order (task picker → cards → evidence → review buttons); arrow keys move through queue and decision lists; Enter/Space activate; Esc closes panels.<br>2. A visible focus ring: 2px `--accent` outline, 2px offset.<br>3. Landmarks: `nav`, `main`, and the detail panel as `complementary`.<br>4. A polite `aria-live` region announcing stage completion, arriving cards and the end of a run, including the Partial banner, and a failed evidence re-check: "Couldn't check the evidence. Retry evidence is available." (a successful re-check is silent; DR4-3, design round 4 D9).<br>5. Stacked chips (DR3-1, DR4-1) are read in the order they are shown.<br>Full screen-reader testing stays a Should. | All screens |
| D10 | **Study persona lock** (UD-16). In study sessions, the facilitator's reset takes a persona, and the persona chip shows it read-only (no dropdown) until the next reset. Demo/live sessions keep the dropdown. | Enter, header chip, Facilitator |
| D11 | **Decisions list layout:**<br>• the Decision column takes at least 40% of the list width;<br>• titles clamp to 2 lines (full text in the detail panel);<br>• Status, Linked PRs and Thread render as one-line chips; Status may stack two (DR3-1). | Decisions & links (overrides the cramped mockup columns) |
| DR3-1 | **Changed decisions in the list:** the Status cell stacks the human status chip ("✓ Confirmed · <name>, <date>", or the status the person actually chose, e.g. "Marked unresolved · <name>, <date>") over an amber "⚠ Changed since confirmed", "⚠ Changed since reviewed" (any other human status; round-5 D4) or "⚠ Changed since analysis". | Decisions & links |
| DR3-2 | **Queue counts:** state tabs (Needs review · Remind later · Resolved), with a `FilterChips` row "All N · Impacts N · Links N · Decisions N" for the selected tab; default All; zero-count chips stay visible and disabled; the nav badge equals Needs review. | Review queue |
| DR3-3 | **One Partial banner:** "Some results may be incomplete:", one line per reason ("Slack couldn't be reached. GitHub results are shown." / "GitHub couldn't be reached. Slack results are shown." / "Slack history was too long to read in one catch-up. Refresh continues where it stopped." / "Newer results arrived during this catch-up."), then "Nothing is skipped: your next catch-up starts from <date>." and one [Refresh]. A no-mapping run states its reason once, in its "Limited task context" card, with no banner line (round-4 D3). | Catch-up |
| DR3-4 | **Dropped explanation:** the card keeps its rule facts and shows "Explanation not shown: newer data arrived. Refresh to update."; it never moves (D3). | Catch-up |
| DR3-5 | **409 CHANGED on Set status:** reload the detail, tag the new message, clear Set status (nothing selected), show "This thread changed while you were reading. Your status wasn't saved. Review the new reading below." above Set status, and move focus to it. | Decisions & links |
| DR3-6 | **Readings as labelled sections:** "✓ Confirmed reading" (or, for any other human status, the earlier reading headed by that status: "Marked unresolved by <name> · <date>", "Marked not a decision by <name> · <date>" or "Marked superseded by DEC-y by <name> · <date>"; round-5 D4) and "? New AI reading · not verified" are headed sections with a StatusChip, split by a 1px `--border` divider; only the amber notice uses the tinted warning box. New messages are tagged "New since confirmed", or "New since reviewed" for any other human status (round-6 D3). | Decisions & links detail (overrides the round-3 mockup's colored boxes) |
| DR3-7 | **`FilterChips` component** (§13.2); `SegmentedControl` stays for review choices only, with nothing preselected. | Review queue |
| DR3-8 | **Disabled actions stay reachable:** `aria-disabled="true"` (focusable, activation ignored) with the visible reason "Evidence unavailable: retry first" linked by `aria-describedby`; Retry evidence is the next Tab stop. | All review actions |
| DR4-1 | **Stacked link warnings:** a linked PR row shows the earlier-state chip ("Confirmed for the earlier reading" / "Rejected for the earlier reading") on its first line and each warning on its own line below it, "⚠ Decision changed since this link was decided" before "⚠ PR changed since this link was rejected"; Confirm link and Reject stay on the right. Same pattern as DR3-1 (design round 4, D3). | Decisions & links detail, Link queue item (overrides the side-by-side chips in the round-4 mockup) |
| DR4-2 | **Deleted thread:** when Slack reports the whole thread deleted, the quoted-messages section is replaced by one muted line, "This Slack thread was deleted. CAAC keeps only the stored readings below."; the readings, Set status and Linked PRs keep their layout. A single deleted reply in a readable thread keeps its per-message "Deleted in Slack" placeholder (design round 4, D4). | Decisions & links detail |
| DR4-3 | **Expired evidence refreshes quietly:** when an expired item's detail opens or its card renders, CAAC re-fetches its evidence at once. Meanwhile the evidence row shows an inline spinner and the resolving buttons are disabled with "Checking evidence…" (`aria-busy`); success enables them silently, and only a failed fetch shows "Evidence unavailable: retry first" and is announced in D9's live region. Lists never show an expired state. The server still refuses a resolving command on expired evidence (OV4-14) (design round 4, D5). | Catch-up cards, Review queue and Decisions & links details |
| DR4-4 | **Refused link and impact saves:** on 409 CHANGED, reload the link or card, clear any selection, show DR3-5's amber notice above its buttons and move focus to it. Link (decision, its thread or the PR changed): "This decision, its Slack thread or this PR changed while you were reading. Your choice wasn't saved. Review the link below." Impact card (a newer assessment): "A newer catch-up updated this card. Your review wasn't saved. Check the card below." The card keeps its place in the list (D3) (design round 4, D6). | Decisions & links detail, Link queue item, Catch-up card, Review queue detail |
| DR4-5 | **Amber means act; history is neutral:** warning chips (`--warn`, ⚠) are only "Changed since …", "Decision changed since this link was decided" and "PR changed since this link was rejected". Facts and history are neutral chips (`--text-muted` icon + text, no fill). "New since confirmed / reviewed" is an `--accent` outline tag. `--danger` is never used for a person's decision. Variants are listed in §13.2 (design round 4, D7). | All screens (overrides the round-4 mockup's red ✗ and green check on link rows) |
| DR4-6 | **Classification beside a closed PR:** when the PR is closed without merging or merged into a non-default branch, the classification chip keeps its text ("Potentially breaking" or "Impact uncertain") but renders neutral (DR4-5); it regains its normal colour when the PR is reopened or merged into the default branch (design round 4, D8). | Catch-up card, Review queue item header, Linked PR row (overrides the round-4 mockup's amber chip beside "Closed · not merged") |

**Restated contracts (no decision needed):**
- Dependencies follows the ASN-03 F2 mockup: a mapping list plus "Selected mapping details", now including response identifiers (UD-13).
- Enter is the access-code form, then the persona picker.
- Facilitator is a hidden route behind the admin code, with mode, variant, persona (study), reset and (Should) log export.
- Layout: desktop browsers at 1280px or wider (NFR-US-04); light theme only.

**Journey storyboard:**
1. Enter → pick persona.
2. Pick a task (empty-state copy).
3. Watch the stages (progressive cards).
4. Read the top card: evidence → why.
5. Open the evidence or discussion (in-app).
6. Confirm / Not relevant / Remind later, with inline Undo.
7. "You're caught up."
8. Next day: Ready-only window, "Updated since your review".
9. A teammate verifies a changed decision: queue item → detail → compare the confirmed and new readings → Set status for the new reading → re-decide the flagged link (round 3).
10. A teammate re-checks a rejected link whose PR was reworked: Link queue item → stacked chips (DR4-1) → re-read the PR → Confirm link or Reject (X2).
11. A decision whose Slack thread was deleted: the detail shows DR4-2's notice → Set status from the stored readings (X9).
12. Back after a break: an item re-checks its expired evidence as it opens ("Checking evidence…", DR4-3); if a save is refused because something changed, DR4-4's notice says what changed and the person decides again.

### 13.2 Design tokens (D8)

These are the shared values every lane uses. A full design system is deferred to `/design-consultation` after the demo (see `TODOS.md`).

| Token | Value |
|---|---|
| UI font | IBM Plex Sans; body 16px, line-height 1.5; headings 20px and 24px |
| Code font | IBM Plex Mono 14px for code, diffs and IDs; tabular numerals |
| Base colors (CSS variables) | `--bg #FFFFFF`, `--surface #F7F8FA`, `--border #E3E6EB`, `--text #1A1D23`, `--text-muted #5B6270`, `--accent #2457D6` |
| Status colors | `--ok #1E7F4F`, `--warn #B25E09`, `--danger #B42318`, always paired with an icon and text (never color alone) |
| Diff rows | add `#E8F5EC`, remove `#FBEAEA`, plus the `+`/`−` markers |
| Contrast | All text colors are at least 4.5:1 on white |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 px |
| Radius, borders, shadows | 6px for controls, 8px for cards; 1px borders; no shadows except popovers (`0 4px 12px rgba(0,0,0,.08)`) |
| StatusChip variants (DR4-5) | Neutral (`--text-muted` icon + text, no fill; Lucide icon in brackets): "Confirmed for the earlier reading" (check), "Rejected for the earlier reading" (x), "Marked unresolved" (help-circle), "Marked not a decision" (circle-slash), "Marked superseded by DEC-y" (arrow-right), "Closed · not merged" (circle), "Merged into <branch> · not main" (git-merge), "Deleted in Slack" (trash-2). Warning (`--warn`, alert-triangle): "Changed since confirmed / reviewed / analysis", "Decision changed since this link was decided", "PR changed since this link was rejected". Tag (`--accent` 1px outline, no icon): "New since confirmed / reviewed". Existing chips ("✓ Confirmed", classification, availability) keep their current colours, except a classification chip beside a closed or non-main PR, which is neutral (DR4-6) |
| Components | `StatusChip` (icon + text from `shared/vocabulary`), `EvidenceRow`, `ChangeCard`, `ListDetail` (60/40), `SegmentedControl` (nothing selected by default; review choices only), `FilterChips` (single-select, exactly one selected, default All, "Label N" with tabular numerals, selected chip in `--accent`, zero-count chips disabled, arrow keys move and Enter/Space select; DR3-7), `Button` (primary / secondary / quiet; all review buttons secondary and equal weight) |

### 13.3 Per-screen states (D4)

| Screen / feature | Loading | Empty | Error | Success | Partial |
|---|---|---|---|---|---|
| Catch-up, no task picked | — | "Pick one of your tasks to see what changed since <date>." (picker focused). No tasks: "No tasks assigned to <persona> in <repo>. [See all updates]" | — | — | — |
| Catch-up run | Stage strip with the active stage named; card skeletons; cards appear as they finish (D3) | "No changes affect <task> since <date>. [See all updates (N)]" + freshness line | Failed: "Catch-up couldn't finish. Showing all updates without AI." + All-updates list + Retry. Interrupted: "Catch-up interrupted. [Retry]" | Ranked cards + "Updated <time> · Slack coverage: threads since <date> · known decision threads refreshed: N of M" (the N of M part only when N < M; V9); when all done, "You're caught up" (D6) | One banner (DR3-3) listing each reason with one [Refresh] (a no-mapping run shows only its card); affected cards show "Evidence unavailable"; a card whose explanation was dropped shows "Explanation not shown: newer data arrived. Refresh to update." (DR3-4) |
| Catch-up, no mapping | — | Card: "Limited task context: this task has no mapped components. [Add a mapping] [See all updates]" | — | — | — |
| Catch-up card, PR-state label | — | — | — | "May affect · PR open/draft", "Affects main · merged", "Closed · not merged" or "Merged into <branch> · not main" (UD-27, X8); beside the last two, the classification chip is neutral (DR4-6) | — |
| AI budget reached | — | — | Banner: "AI analysis is paused for today. Rule facts and All updates still work." Cards keep facts and show "Impact uncertain" | — | — |
| Decisions & links | Stage strip while scanning | Before any scan: "No decisions found yet. Scan discussions to look for decisions in #backend-api and #frontend." + [Scan discussions] | "Slack couldn't be reached. [Retry]" | Decision list (D11, DR3-1) | "Some channels couldn't be read: #x" |
| Decision detail, changed reading | — | — | 409 CHANGED: the DR3-5 notice, reload, Set status cleared, focus on the notice | Header → quoted messages (new ones tagged "New since confirmed", or "New since reviewed" for any other human status; X6) → ✓ Confirmed reading ("Confirmed by <name> · <date>") → amber notice "The thread changed after <name> confirmed it. Review the new reading." → ? New AI reading · not verified → "Set status for the new reading" (nothing selected; it offers Confirmed, Unresolved and Not a decision, whatever the earlier status; OV6-9) → Linked PRs (DR3-6). For any other human status, the earlier reading is headed by that status ("Marked unresolved by <name> · <date>" and the like) and the notice reads "The thread changed after <name> reviewed it. Review the new reading." (W4) | Edited cited message: "Changed since analysis" on the decision and beside the edited message; clears only when a person re-confirms or reaffirms the status (UD-28), or a material re-read replaces it with "Changed since confirmed" or "Changed since reviewed" (V3, OV4-16, W4). A deleted reply shows "Deleted in Slack" in its slot; a deleted thread shows DR4-2's one-line notice instead of the quoted messages (X9) |
| Linked PR row and Link queue item | — | — | 409 CHANGED on Confirm link / Reject (the decision, its thread or the PR changed): the detail reloads with the new reading and shows DR4-4's link notice, with focus on it (OV4-1, OV5-7, OV6-3) | For a confirmed decision whose current reading is materially newer, the link headline reads "Decision changed since confirmed: check this link" (V4, K-5) | "Confirmed for the earlier reading" or "Rejected for the earlier reading", following the stored human state, + "⚠ Decision changed since this link was decided"; Confirm link / Reject bind to the new reading shown (V5, OV4-7). A rejected link whose PR was reworked and that the AI now matches shows "⚠ PR changed since this link was rejected" and stays rejected until someone decides again (X2). When several apply, the chips stack in DR4-1's order |
| Review queue | List skeleton | "Nothing needs review." | — | State tabs + `FilterChips` (DR3-2) + item list + detail with item header (D2) | — |
| Evidence panel | Inline skeleton; for an expired item, an inline spinner with the resolving buttons disabled as "Checking evidence…" while it re-fetches (DR4-3) | — | "Evidence unavailable [Retry evidence]"; Confirm, Not relevant, Dismiss, Confirm link, Reject and Set status disabled with the reason "Evidence unavailable: retry first" (focusable, DR3-8); Remind later stays for impacts; Undo and Reopen back to Needs review or Suggested stay enabled (V1-C, K-12). An expired item (its last successful fetch is older than the TTL) is re-fetched as soon as it is shown (DR4-3) and shows this error only if that fetch fails; evidence never fetched counts as unavailable (OV4-14, W2, OV5-3). A source Slack reports deleted shows "Deleted in Slack" instead of an excerpt and doesn't block resolution (X9) | Excerpt + "Open original (needs access)" | "Changed since analysis: check it again before confirming." |
| Any save | Button spinner, disabled | — | Refused impact review (a newer assessment, OV6-4): the card reloads in place with DR4-4's card notice, focus on it · Conflict: "Alex changed this at 14:02. Reloaded." · Reset: full screen "This session was reset by the facilitator. Pick a persona to continue." · Network: "Couldn't save. [Retry]" | Inline "Confirmed by you · Undo" | — |

---

## 14. Testing and verification

Test layers (as in PC §4.14):
- unit tests (pure rules, validators, SM tables);
- golden scenario tests (in-process, fixture ports, in-memory SQLite; the **merge gate**, run in CI);
- API tests;
- architecture tests (import rules, no write methods on ports, no scenario literals outside fixtures and seed, table classes, no `dangerouslySetInnerHTML`, canary strings never stored or logged);
- Playwright E2E (Should);
- a live smoke script;
- LLM evals.

**Required proof added by this design** (beyond PC §4.14):

| Behavior | Test |
|---|---|
| Scan extracts S-1/S-2; a second scan makes 0 LLM calls | golden (D7) |
| A re-read after a new reply keeps the same DEC-n and human status; 0 duplicates | golden (D8) |
| Run snapshot shape; first stage visible < 1 s; supersede | API (D9) |
| Undo after another user's later action → 409 showing it; repeated undo reaches v1 | API (D10) |
| Variant 5a renders "Agreed, not verified" and passes validation; no fixture path sets `human_status` | golden (D11, OVC1) |
| A Slack failure → Partial → the next window starts at the old point and shows the missed thread | golden (D13) |
| A typo commit doesn't re-queue; a contract change → "Updated since your review" | golden (D14) |
| A reply on a root older than the window is found | golden (C3) |
| A comment-only mention or `session.user_name` → "Impact uncertain"; `profile.user_name` → cited | unit (C4, D20) |
| An edited message → "Changed since analysis" | golden (C5) |
| An S-4 off-topic thread → 0 LLM requests | golden (C6) |
| Expanding the full evidence is logged as "expanded full evidence"; the study sheet records detection and inline-excerpt use separately (pilot: one rejection from the excerpt, one after expanding) | golden + study pilot (C7, R2-17) |
| A stale-epoch mutation (including the second-tab case) → 409 RESET | API (C2, OVC2) |
| Confirm makes 0 source calls | API (C9) |
| `allowedActions` present on every item DTO | architecture (C10) |
| Cache, fixtures and variants share `requestKey` | unit (C11) |
| An idle PR is re-checked after a component edit | golden (OVC3) |
| Two PRs with identical patches keep separate assessments | unit (OVC4) |
| With barriers, an old analysis finishes after a same-timestamp edit, a reaction removal, a force-push, a mapping change, a component edit or a task unlink (also two personas on one PR, and a scan overlapping a catch-up): current facts match the current observations; an identical re-fetch reuses the observation, so both personas end with the card; a run with a discarded result ends Partial and keeps its cursor | golden barrier tests (R2-3, V1-A, OV-1, OV-7) |
| The first-run window persists across a Partial | golden (OVC6) |
| The contract base is the PR's own patch reverse-applied to the contract at head: a base-branch change after the fork is not attributed to the PR; the same field removal is found while the PR is open and after ordinary, squash and rebase merges; a truncated patch or a patch/diff disagreement gives "Impact uncertain"; a release-branch merge is not "Affects main"; a head change during retrieval gives a consistent result | unit + Git fixture repo (R2-2, V10) |
| Variant 5b shows exactly one (wrong) link for its decision | golden (D18) |
| E-1 smoke: root, reply, reaction and permalink read live | recorded smoke result (D19) |
| Every state in §13.3 renders its exact copy and next action | golden/E2E (D4) |
| An expanded card never moves while later cards arrive | component test (D3) |
| Confirm is enabled without opening the full evidence. While evidence is unavailable, no impact, link or decision status can be resolved; Undo and Reopen back to Needs review or Suggested stay enabled. Every action on every item type, including Undo and Reopen, is exercised with available, changed, unavailable and expired evidence; API and UI offer identical actions; keyboard users reach the disabled actions and hear the reason | component + API + axe (D5, R2-10, V1-C, DR3-8) |
| Keyboard-only path through the core flow; focus ring visible; landmarks present; live region announces stages and a failed evidence re-check (never a successful one); stacked chips are read in their visual order | E2E + automated axe check (D9, DR4-3) |
| A persona switch is refused after a study reset | API (D10) |
| Confirm version A, then introduce contradictory B in the same thread. Rescan, reload, inspect the link and undo a later action: A keeps its verifier and evidence; B is confirmed only after a new action on B. A typo edit keeps Confirmed and shows "Changed since analysis" until a re-confirm; a stale `observationId` gets 409 CHANGED; Unresolved and Not a decision bind to a version; undo-latest skips system version events | golden (R2-1 P0, V3, OV-4, V-15, V-21) |
| First catch-up, warm catch-up, scan, budget refusal and interruption all complete using only the published `queries/` and named commands; the module graph is acyclic; http → queries and queries → rules are allowed; http → store, pipeline → store and queries → sources, llm or commands are denied; and `installObservation` is the only extra pipeline command | architecture + golden (R2-4, V-12, V-13, X-4) |
| A contract with only local fragments resolves; one with external refs gives "Impact uncertain" with its reason and zero file/network reads | unit with instrumented resolvers (R2-5, V-20) |
| An unthreaded new proposal, an old referenced thread, and more history than one run can read (relevant item on the last page): eventual discovery, truthful Partial coverage, bounded calls. Retry twice with a restart between: full coverage, cursor at the upper bound of the first run after the restart (the run that began the continuation the last Retry completed; W1), no gap. 11 known threads with a budget of 10 and an intervening custom run: the automatic run is Ready and every thread is read within two runs | golden (R2-6, V6, V9) |
| From a Monday cursor, a Friday-only custom run and then an automatic run: the Tuesday item appears. Also a first-ever custom run (it persists `window_start`), and a custom run overlapping an automatic one | golden (R2-7, V-17) |
| Two overlapping tasks with disjoint windows, restart, reload each latest view: exact membership, order, freshness and coverage (incl. empty and Partial runs); a superseded run and an explain run never overwrite the saved view | golden (R2-8, V-19, OV-8) |
| One item of each type (incl. a decision without a PR), two personas: per-state counts with a per-type breakdown and destinations correct; a shared resolution updates both queues | golden + API (R2-9, V2-A) |
| Cross-persona personal read, action and undo (two sessions, plus a same-browser switch) are denied with no audit change; both personas can review a shared decision; a fresh study session gets its locked persona | API (R2-11) |
| Fake provider, nearly exhausted cap: racing requests, maximum output, retry and restart after dispatch never push settled + outstanding above the cap; a refused attempt makes zero calls; an ambiguous attempt counts for its own day only | unit + API (R2-12, V-23) |
| An off-script synthetic canary next to approved scenario data never reaches fixtures, the DB or logs; the offline F1–F5 scenario still passes | architecture (R2-13) |
| Monday's catch-up sees the PR; only Tuesday's Slack agreement is added (as a reply, and separately as a new thread naming only display_name): the next default catch-up suggests exactly one link and causes no duplicate impact review and no extra impact-model call; a version first created by a scan is still judged; pairs beyond the cap rotate; unrelated chat produces no link | golden (R2-14, V2-B, OV-2) |
| Two components, one valid citation, both task orders: the shared score, rationale and human status are identical. S-1 expects High from E + O with the citation on the card (UD-18); an explicit reference with S = unrelated is High with the "signals disagree" flag on every surface | golden + unit (R2-15, UD-18, V12) |
| Verify a mapping, change only its receiver: the mapping needs verification again and its impacts show "Dependency not verified"; verifying or unverifying re-queues nothing and doesn't discard an in-flight run; "could not inspect" keeps the status and shows "Evidence unavailable" | golden (R2-16, V1-B, V-25) |
| A link rejected on version A re-queues with B's judgment when B is materially different, and the rejection stays in history; a confirmed link on A is flagged, not final; a re-confirm (non-material) keeps links current | golden (V5, OV-5, UD-23) |
| A rules-version or prompt/model change re-checks an idle PR outside the window; only the rules-version change re-queues reviews | golden (OV-10) |
| A changed decision shows the same state on the Status cell, the Catch-up discussion row, the link headline and the queue item; the Partial banner lists each reason once with one [Refresh]; a dropped explanation keeps the card's facts without moving it; `FilterChips` counts per state and type; the 409 CHANGED notice clears Set status and takes focus | golden/E2E + component (V4, DR3-1…DR3-7) |
| After a page-cap Partial, a [Refresh] (a new run with a new upper bound) resumes the bookmark, reads only the uncovered slices plus newer ones, and lands the cursor on the bound of the run that began the continuation. With one slice larger than a run's page cap and the relevant thread on its last page, Refresh resumes inside the slice | golden (K1, OV4-4, W1) |
| 11 known threads with unchanged content and a budget of 10: every thread is refreshed within two runs. After the raw cache expires, an edit to an older cited reply (no new reply) is found by a normal catch-up and shows "Changed since analysis" | golden (OV4-2, OV4-3) |
| The Partial banner shows "GitHub couldn't be reached. Slack results are shown." and the page-cap line, each once with one [Refresh]; a no-mapping run shows only its card | golden + component (K2) |
| An outdated mapping shows "Dependency not verified" although `verified_version = mapping_version`; verifying a mapping after its assessment exists clears the label with no re-analysis | golden (K-2) |
| Undoing a re-confirm brings "Changed since analysis" back. An edit followed by a material re-read before anyone acts shows only "Changed since confirmed — needs review" | golden (K-6, OV4-16) |
| A PR file with no `patch` field gives "Impact uncertain" + PR link and the item stays resolvable; a two-hunk patch missing its last hunk gives "Impact uncertain"; fixture patches are bare `@@` hunks, one with "\ No newline at end of file" | unit + Git fixture (K-4, OV4-5) |
| Confirmed A with a materially newer B: the link headline reads "Decision changed since confirmed: check this link". Rejected on A: the row reads "Rejected for the earlier reading" | golden (K-5, OV4-7) |
| A scan moves the decision from B to C while B's link is open: Confirm link with B's `decisionVersionId` returns 409 CHANGED and binds nothing | API (OV4-1) |
| With the cap at 1, an unrelated pair is judged once per decision version, and a real match behind it is judged on the next run; `not_suggested` rows never appear in the queue, lists or counts | golden (K3) |
| Resolved counts include a link confirmed on the current version and a decision with a current human status, for both personas | golden + API (OV4-8) |
| A prompt-version bump regenerates an idle PR's explanation while its review stays resolved | golden (OV4-9) |
| Every resolving command rejects when the last-known availability is unavailable or older than the TTL, with zero source calls | API (OV4-10, OV4-14) |
| Barrier: the older fetch is delayed before it returns; its install is refused and the run ends Partial. A PR body edit that adds DEC-n makes a new PR observation and discards a run that analyzed the old body | golden barrier (OV4-11, OV4-12) |
| Superseded without `supersededBy` is refused; with it, the decision shows "Superseded by DEC-y" | API (OV4-15) |
| Partial at U1; a reply posted between U1 and U2 on a thread that isn't a known decision, whose root is in a finished slice; Refresh at U2 completes the window: the cursor lands on U1, and the next catch-up shows the reply | golden (W1, UD-25) |
| Partial with component set {A}; B is linked to the task; Refresh discards the continuation, reads from `window_start` and finds a thread about B in a slice the first run read | golden (OV5-2) |
| Budget 1 and one known thread that always fails: every other known thread is refreshed in turn, and the failing thread's items show "Evidence unavailable" | golden (OV5-11) |
| A failed fetch of the PR behind a link: Confirm link and Reject are refused with zero source calls, and the link DTO shows "Evidence unavailable" with the same actions the API allows; the same for a decision's thread and an impact's component files. Past the TTL the item is expired, and `GET /api/evidence` re-fetches and returns same, changed or unavailable | API + component (W2, W-6) |
| S-3 before any successful thread fetch: the impact is "Evidence unavailable" and Confirm is refused with zero source calls | API (OV5-3) |
| A teammate with no related task refreshes an expired shared link's PR evidence and can then resolve it | API (W3, UD-26) |
| Opening a citation at an older component commit records availability only; the component's current observation stays at head | golden (OV5-5) |
| After the raw cache expires, an unrelated new reply leaves "Changed since analysis" off, and an edit to a cited message turns it on | golden (OV5-4) |
| Mark A Unresolved, then a material B arrives: the detail and the Status cell show "Marked unresolved by <name>" and "Changed since reviewed", never "Confirmed" | golden + component (W4) |
| A link confirmed on A, material B arrives, cap 1: the pair (B, PR) is judged once, into the `ai_*` columns with `judged_at` set; a no-suggestion outcome leaves `state = confirmed`; the next run judges the pair behind it | golden (W-3) |
| A pair judged `not_suggested`, then the PR body gains DEC-n: the next catch-up suggests the link at High | golden (OV5-6) |
| A push to the PR while its link is open: Confirm link with the old `prObservationId` returns 409 CHANGED and binds nothing | API (OV5-7) |
| A link confirmed on A, then a non-material re-confirm A': the link stays Resolved for both personas, and counts don't change | golden + API (OV5-12) |
| A merge with an unchanged head installs a new PR observation; the card reads "Affects main · merged" with no review re-opened, and the reused explanation contains no PR-state or classification words | golden + Git fixture (OV5-10, W5) |
| Invalid output twice gives a `failed` assessment; Retry with unchanged inputs calls `explain_impact` again and succeeds | golden (OV5-13) |
| A known decision thread that fails on every refresh with an error other than "not found" (for example, lost access): the automatic catch-up is Ready, the cursor advances, the decision shows "Evidence unavailable" and the coverage line shows "N of M"; a window thread that fails in the same run still makes it Partial | golden (X1) |
| A candidate PR links an allowlisted thread whose root was deleted: two automatic catch-ups with no other activity are both Ready and the cursor advances. A channel the bot can no longer read (`channel_not_found`, `not_in_channel`) still makes the run Partial and never shows "Deleted in Slack" | golden (X7) |
| A known decision thread is deleted: the decision shows "Deleted in Slack" and Set status works; a cited reply deleted from a readable thread shows "Deleted in Slack" beside its quote and "Changed since analysis" | golden + API (X9) |
| Reject a link at head H1; the PR is pushed to H2 and the AI now suggests the pair: the link re-enters the queue with "⚠ PR changed since this link was rejected" and stays `rejected` until someone acts; Reject again updates `rejected_at_head_sha` | golden (X2) |
| Reject at H1 with a positive AI judgment; the PR is pushed to H2 and only evidence is refreshed: the link doesn't resurface until H2 is judged | golden (OV6-5) |
| A merge during a run, with an unchanged head, installs a new PR observation and discards that run's cards for the PR (Partial) | golden barrier (X-3) |
| S-3 after a restart: the saved view's impact still shows "Evidence unavailable", because the PR observation records the referenced thread | golden (X-5) |
| A changed reading on an Unresolved decision tags new messages "New since reviewed"; on a Confirmed one, "New since confirmed" | golden + component (X6) |
| Mark A "Not a decision", then a material B arrives: Set status on B offers Confirmed, Unresolved and Not a decision; saving Confirmed binds B, and A keeps "Marked not a decision" in history | golden + API (OV6-9) |
| The cited agreement is edited while a link is open: Confirm link with the old `threadObservationId` returns 409 CHANGED and binds nothing | API (OV6-3) |
| Two tasks share a PR and component; task B's run moves the review item to assessment B; Confirm from task A's saved card (assessment A) returns 409 CHANGED and the card reloads with B | API + golden (OV6-4) |
| A Friday-only custom catch-up interrupted by a restart: Retry reads from Friday, not from `window_start`; and the reverse date order | golden (OV6-6) |
| A PR closed without merging and a merge into a release branch each render their label ("Closed · not merged", "Merged into <branch> · not main") and Potentially breaking | unit + golden (X8, UD-27) |
| Design round 4: a rejected link with both warnings stacks them under its earlier-state chip in DR4-1's order; a fully deleted thread shows DR4-2's notice instead of the quoted messages; an expired item shows "Checking evidence…" while it re-fetches, then enables its buttons or shows "Evidence unavailable: retry first" (DR4-3); a refused link or impact save shows DR4-4's notice with focus on it; the new chips use DR4-5's variants (no `--danger` on a person's decision); a classification chip beside a closed or non-main PR is neutral (DR4-6) | component + E2E (DR4-1…DR4-6) |
| `judge_link` quality on S-1 / S-2 / the 5b pair | eval (Increment 2) |
| An edit to a cited message on an Unresolved, a Not a decision and a Superseded decision: Set status offers the same status again; reaffirming against the observation shown saves a non-material version (Superseded keeps its DEC-y) and clears "Changed since analysis"; a stale `observationId` gets 409 CHANGED and the flag stays; a materially newer reading still follows OV6-9 | unit + golden + API (UD-28) |
| A Suggested link re-judged `unrelated` leaves the queue and its row is kept as `not_suggested`; a later judgment that scores the pair brings it back as Suggested; a failed or skipped judgment leaves it Suggested; a confirmed or rejected link judged `unrelated` keeps its state (ai_* only) | unit + golden (UD-29) |

**Tests dropped from PC:** NDJSON stream framing (D9) and arbitrary-event undo (D10).

The QA test plan is at `~/.gstack/projects/Final_Project/karthikeyank-unknown-eng-review-test-plan-20261128-210935.md` (local to the reviewer's machine). Round 3 added `~/.gstack/projects/Final_Project/karthikeyank-unknown-eng-review-test-plan-20261128-234634.md`, round 4 added `~/.gstack/projects/Final_Project/karthikeyank-main-eng-review-test-plan-20261129-043637.md`, round 5 added `~/.gstack/projects/Final_Project/karthikeyank-docs-plan-review-rounds-3-4-eng-review-test-plan-20261129-074539.md`, and round 6 added `~/.gstack/projects/Final_Project/karthikeyank-docs-plan-review-rounds-3-4-eng-review-test-plan-20261129-082610.md`.

---

## 15. Requirement amendments (UD-8…UD-30; RA is now v1.9)

| UD | Requirement | Change | Decision |
|---|---|---|---|
| UD-8 | FR-IE-09, NFR-CO-01 | Adds "Scan discussions" as a user-initiated trigger; user-initiated runs may finish after the request returns | D7, D9 |
| UD-9 | FR-IE-10 | The fact key replaces "PR head SHA" as the re-analysis trigger | D14 |
| UD-10 | FR-EV-03, §12 S-5a | 5a shown as "AI-inferred: Agreed, not verified"; S-2 includes a non-agreeing second-author reply | D11, OVC1 |
| UD-11 | FR-SRC-03 | "an expiry date, or a documented revocation date where the provider has none" | D12 |
| UD-12 | SM-6 | The window advances on Ready only | D13 |
| UD-13 | FR-DM-01 | Mappings include response identifiers | D20 |
| UD-14 | §12 S-5b | 5b retargeted to a separately seeded pair with no explicit reference | D18 |
| UD-15 | NFR-US-03 | Four core-flow accessibility rules (keyboard, focus ring, landmarks, live region) become Must; full screen-reader testing stays Should | design D9 |
| UD-16 | FR-ID-02 | In study sessions the facilitator sets and locks the persona; demo/live sessions keep persona selection | design D10 |
| UD-17 | NFR-PR-01 | Bounded exception to "fetch only within the window": in allowlisted channels only, CAAC may read thread starts up to 30 days before the window, replies of known decision threads, and threads explicitly referenced by candidate PRs, so replies on older threads aren't missed. Content sent to the model stays prefiltered | round-2 Q4 (R2-6) |
| UD-18 | NFR-TR-04, §12 S-1 | Cited field use is a per-task signal shown on the change card; it never changes the shared link score. S-1 reaches High from E + O | round-3 eng D7 (R2-15) |
| UD-19 | SM-1, FR-DL-12 | A materially changed confirmed decision stays Confirmed, flagged "Changed since confirmed — needs review" (Must); an edited cited message flags "Changed since analysis" until re-confirmed, or until a material re-read replaces it with "Changed since confirmed" (OV-5a, W-8) | round-3 eng D8 (V3, V4) |
| UD-20 | FR-IE-10, FR-SRC-01 | The contract diff uses the PR's own patch (base side → head); the adapter also reads the base branch | round-3 eng D8, D10 (V10) |
| UD-21 | SM-5 | Editing a verified mapping's path, endpoint or response identifier makes it Not verified; an uninspectable head leaves the status unchanged | round-3 eng D8 (V1-B, V-25) |
| UD-22 | FR-EV-06, §12 S-5, §13 | The study log records "expanded full evidence"; inline-excerpt use comes from think-aloud; detection is reported separately | round-3 eng D8 (R2-17) |
| UD-23 | SM-2 | A rejected link may be suggested again when the decision changes materially; the rejection stays in history | round-3 eng D11 (V5) |
| UD-24 | NFR-PR-01 | Bounded GitHub exception to "fetch only within the window": in the whitelisted repo only, CAAC may also re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, the contract and the mapped component files at head), so stored results stay current. What the model receives is unchanged | round-4 eng D5 (K4, OV4-13) |
| UD-25 | SM-6 | After a catch-up resumed across runs, the cursor moves to the start time (upper bound) of the run that began the resume, not of the run that completed it, so replies posted in between are read by the next catch-up | round-5 eng D1 (W1) |
| UD-26 | NFR-PR-01 | Widens UD-24: in the whitelisted repo only, CAAC may re-read any PR that already has a stored assessment or link (PR object, files patch, the contract and the mapped component files at head), for any persona who can see the item, so whoever reviews shared evidence can refresh it. What the model receives is unchanged | round-5 eng D3 (W3, OV5-8) |
| UD-27 | FR-IE-12 | Two more PR-state labels: "Closed · not merged" for a PR closed without merging and "Merged into <branch> · not main" for a merge into a non-default branch; in both, a cited change is Potentially breaking and an uncited one "Impact uncertain" | round-6 eng D6 (X8, OV6-10) |
| UD-28 | SM-1, FR-DL-12 | After reading changed evidence, a member may reaffirm Unresolved, Not a decision or Superseded (keeping its DEC-y), as Confirmed is re-confirmed; "Changed since analysis" clears only if the save binds the observation shown | WP0 checkpoint Q1 (§26) |
| UD-29 | SM-2 | A successful re-judgment that explicitly finds a Suggested link unrelated takes it out of the queue (hidden `not_suggested`, row kept); failed or skipped judgments leave it Suggested; human-confirmed and human-rejected links keep their state | WP0 checkpoint Q2 (§26) |
| UD-30 | §12 S-5b | 5b's pair is reachable: Alex's order-history task is mapped to `GET /orders`, which T5 and PR-G both name, so stage 6 judges the pair; the default judgment is `unrelated`, and variant 5b overrides it to `implements` | Plan P-2 = A (WP7 draft, approved 2026-12-01) |

---

## 16. Gaps that neither proposal met, and the fix

| Gap | Requirement | Fix |
|---|---|---|
| No team-side way to verify decisions before a developer returns | FR-DL-01/03, UD-4, CON-08 | D7 |
| Replies on older threads were invisible | FR-DL-12, SM-1 freshness | C3 |
| Duplicate decisions on re-extraction | FR-SRC-05 | D8 |
| "Open original" unusable by study participants | FR-RV-03, the A3§6 measure | C7 |
| Undo could erase teammates' actions (PC) or was undefined (PX) | NFR-AU-01 | D10 |
| A PoC-first plan didn't fit the same-day constraint; the merge gate was circular | CON-04 | D6, D19 |
| Two requirement contradictions | FR-EV-03 vs SM-1; FR-SRC-03 vs Slack | D11, D12 |
| Off-topic chat sent to the LLM (PC) | NFR-PR-01 | C6 |
| Planted errors would never display (5a) or not be the only error (5b) | FR-EV-03 | OVC1, D18 |

---

## 17. Scorecard (bias check: the reviewer also wrote PC)

| | PC (Claude) | PX (Codex) |
|---|---|---|
| Topology | single service + SQLite | same |
| Concreteness | high: schemas, LLM contracts, threshold tables, per-ID traceability | lower: prose rules, ranged traceability, no thresholds |
| Right where the other was wrong | closed AI vocabulary; no token rotation; no receipt or revision tables; concrete confidence and classification tables | thread discovery; window cursor; stale-tab fencing; evidence digests; read-access citations; server allowedActions; assessment reuse across unrelated commits |
| Flaws only in this proposal | 9 | 3 |
| Flaws in both | 6 (PoC-first timeline, no CI, no scan trigger, unstable decision identity, unusable "Open original" for participants, two progress transports) | same |

**Verdict:** PC supplies the structure and specifics; PX's correctness ideas win 7 contested points. Part of PX's lower flaw count is that it specifies less. Codex (the PX author) also served as the outside voice; its 10 findings were verified against the source documents before adoption (8 corrections, 3 decisions).

---

## 18. Work packages and parallel lanes

| Step | Modules | Depends on |
|---|---|---|
| WP0 contracts: DTOs, SM tables, ports, schema, requestKey, fact key, epoch, allowedActions | `shared/`, `server/rules` (SM tables), `server/store` (schema) | — |
| E-6 host check + E-1 live Slack smoke | deploy config, `scripts/` | — (the Slack port contract freezes after E-1) |
| WP1 sources (fixture first; thread discovery with known-thread rotation, digests, per-thread/PR evidence, PR files patch, component observations) | `server/sources` | WP0 |
| WP2 rules (patch-derived contract diff, external-ref walk, receiver-traced citations, prefilter incl. known PRs, fact key, confidence table, evidence availability from per-subject fetch outcomes) | `server/rules` | WP0 |
| WP3 LLM gateway, fixture replay, variants 5a/5b | `server/llm` | WP0 |
| WP4 commands + queries: audit, undo-latest (human events), reset, observation install and compare-and-swap (thread, PR, component; task component set), decision versions with `human_version_id`, link re-queue on material versions, spend reservations, owner scoping, typed queue projection with per-state counts | `server/commands`, `server/queries`, `server/store` | WP0 |
| WP6 client (in-app evidence, allowedActions, polling, round-3 states in §13.3, `FilterChips`, focusable disabled actions) | `client/` | WP0 |
| WP7 hand-written fixtures (incl. S-2 non-agreeing reply, the extra 5b pair), golden suite, CI | `fixtures/`, `test/`, `.github/` | WP0 |
| WP5 pipeline + http (runs, scan, snapshot) | `server/pipeline`, `server/http` | WP1–WP4 |
| Increment 2: live adapters, E-3/E-4/E-5, judge_link eval (no record mode, R2-13) | `server/sources`, `server/llm`, `scripts/` | Increment 1 |

- **Lanes:** WP1 · WP2 · WP3 · WP4 · WP6 · WP7 run in parallel after WP0. WP5 starts once WP1–WP4 interfaces are merged.
- **Conflict flags:** `shared/` and the SM tables freeze after WP0; changes go through the WP0 owner.

---

## 19. Risks and experiments

| ID | Assumption / risk | Experiment | When |
|---|---|---|---|
| E-1 | The read-only bot can read the root, replies, reactions and permalinks in the real channel; Slack's errors for a deleted root, a deleted reply and a channel the bot has left are as §4 assumes (X7, X9) | 15-minute smoke test, which records those error codes (`docs/runbooks/scenario-runbook.md`, Part B) | Increment 1, before the Slack port freezes (D19) |
| E-6 | The volume survives redeploys; the cookie works in Safari; better-sqlite3 runs on the host; polling works through the proxy | Deploy a hello-world image | Increment 1, alongside WP0 |
| E-3 | Cold catch-up ≤ 20 s p90, warm ≤ 3 s; cost per run known | Scripted runs | Increment 2 |
| E-4 / E-5 | Extraction accuracy and stability; injection never yields a confirmed status; explanations stay grounded | 10 runs per case | Increment 2 |
| E-2, E-7…E-10 | As in PC §9 | — | During implementation |
| R | Automation bias, which the architecture cannot remove | Planted-error study (5a, 5b) | Study |

E-8 no longer needs to check GitHub's post-merge `base.sha` (round-3 V10); it confirms that the demo PRs' files patches for the contract are present and untruncated (HA-04), using the adapter's own page size, and that each patch's line counts match the file's `additions` and `deletions` (OV4-5).

Unverified premises are carried from the review: Safari third-party cookies, free Postgres tiers pausing, OpenAI budget enforcement, the GitHub PR-files cap, and proxy buffering. They no longer matter for transport now that runs are polled.

---

## 20. Traceability (all 118 requirement and constraint IDs)

**Components:**

| Code | Component | Code | Component |
|---|---|---|---|
| UI | client | VOC | shared/vocabulary |
| HTTP | server/http | CMD | server/commands |
| PIPE | server/pipeline | RULES | server/rules |
| LLM | server/llm | SRC | server/sources |
| FIX | fixtures + fixture adapters | ST | store/schema |
| AUD | audit + undo | RST | reset + seed |
| OPS | ops tables | CFG | config |
| DEP | deployment | DOC | docs/README |
| QUERIES | server/queries (read-only) | — | — |

**Verification:**

| Code | Method | Code | Method |
|---|---|---|---|
| Tu | unit | Tg | golden |
| Ta | API | Tx | architecture |
| D | demo | I | inspection |
| A | measurement | U | user study |
| E-n | experiment | Ev | LLM eval |

"=PC" means unchanged from PC §11.

| ID | Component(s) | Verification | Change |
|---|---|---|---|
| FR-CU-01 | UI, HTTP /tasks, SRC | D, Ta | =PC |
| FR-CU-02 | PIPE, RULES relevance + prefilter, SRC guards | Tg | C6 |
| FR-CU-03 | RULES, PIPE | Tu | =PC |
| FR-CU-04 | PIPE, UI evidence panel | D, I | C7 |
| FR-CU-05 | PIPE, RULES | Tg | =PC |
| FR-CU-06 | HTTP /updates, UI | D, Tg | =PC |
| FR-CU-07 | UI, HTTP /runs, ST catchup_state.last_view_json, OPS catchup_run | D, Ta, Tg | D9, D13, R2-8, V9, V-19, OV-8 |
| FR-CU-08 | ST catchup_state, CMD, PIPE | Tg | D13, OVC6, R2-7, V6, V-17, W1, OV5-2, X1, X7, OV6-6 (UD-25) |
| FR-CU-09 | PIPE, UI | Tg | §13.3 copy (design D4) |
| FR-DM-01 | ST component_endpoint, CMD | Ta | D20 (UD-13) |
| FR-DM-02 | ST component_path | Ta | =PC |
| FR-DM-03 | ST task_component | Ta | =PC |
| FR-DM-04 | HTTP, CMD, AUD, UI | D, Ta | D5 |
| FR-DM-05 | RST, FIX | I, Tg | =PC |
| FR-DM-06 | ST (verified_version, mapping_version), UI, VOC | Tu, I, Tg | R2-16, V1-B (UD-21) |
| FR-DM-07 | PIPE, SRC tree@head, CMD | Tg | D5, R2-16, V-25 (UD-21) |
| FR-DM-08 | RULES, PIPE | Tg | =PC |
| FR-IE-01 | PIPE, RULES, LLM explain_impact | D, Tg | W5 (no PR state or classification in the input) |
| FR-IE-02 | SRC GitHub (PR head + files patch), RULES contract diff (patch-derived base, external-ref walk) | Tu, E-2, Git fixture repo | R2-2, R2-5, V10, V-20, OV4-5 |
| FR-IE-03 | RULES citations (component commit + path) | Tu, Tg | C4, D20, R2-2 |
| FR-IE-04 | LLM fixed action list, UI advisory list | D, Tu | design D1 |
| FR-IE-05 | VOC, UI | I | =PC |
| FR-IE-06 | RULES, PIPE, UI | Tg | =PC |
| FR-IE-07 | UI evidence panel, HTTP /evidence | D | C7 |
| FR-IE-08 | SRC (no writes), VOC | I, Tx | =PC |
| FR-IE-09 | PIPE runs, HTTP | Tx, Ta | D7, D9 (UD-8) |
| FR-IE-10 | ST assessment, RULES fact key, CMD | Tg | D14, OVC3, OVC4, OV-10, OV4-9, OV5-13 (UD-9, UD-20, UD-24) |
| FR-IE-11 | PIPE run snapshot, UI polling | D, Ta | D9 |
| FR-IE-12 | RULES (derived at read), ST source_observation (`pr_state`, `base_ref`) | Tu, Tg | OVC4, OV5-10, X8 (UD-27) |
| FR-DL-01 | PIPE, SRC discovery, LLM extract_decisions | Tg, D, E-4 | D7, D8, C3, R2-6, V9, V2-B |
| FR-DL-02 | ST ai_status/human_status, RULES SM-1 | Tu | =PC |
| FR-DL-03 | LLM closed vocabulary, CMD, ST decision_version (human_version_id), VOC | Tu, Tg | D11, R2-1, V3, V4, OV-4, W4, X6, OV6-9 |
| FR-DL-04 | ST decision_version.evidence_json (IDs + digests), SRC, HTTP /evidence | Tu, Tg | C5, R2-1 |
| FR-DL-05 | PIPE (incl. re-linking known PRs), RULES pair-wide signals, LLM judge_link | D, Tg, Ev | judge_link eval, R2-14, R2-15, V5, OV-2, K3, W-3, OV5-6, X2, OV6-5 (UD-23) |
| FR-DL-06 | RULES confidence | Tu | V12 (E is always High) |
| FR-DL-07 | UI, HTTP /links | I | =PC |
| FR-DL-08 | RULES headline, VOC | Tu, Tg | =PC |
| FR-DL-09 | HTTP, CMD, AUD | D, Ta | OV4-1, OV5-7, OV6-3 (binds the displayed decision version, thread observation and PR observation) |
| FR-DL-10 | HTTP, CMD, AUD | Ta | D10, OV4-15 (`supersededBy`) |
| FR-DL-11 | HTTP POST /links, UI | D | =PC (Should) |
| FR-DL-12 | LLM, SRC discovery, derived flags | Tg | C3, D8, V4, OV4-2, OV4-16, OV5-4, W4, X9 (UD-19: the changed-confirmation flag is Must) |
| FR-DL-13 | CMD, UI | D | =PC (Should) |
| FR-RV-01 | QUERIES typed queue projection, HTTP /review-queue, UI | D, Tg | R2-9, V2-A, DR3-2 |
| FR-RV-02 | CMD submitSuggestions | Tg | D5 |
| FR-RV-03 | HTTP /evidence, SRC, RULES availability, UI | D, Ta | C7, C9, W2 |
| FR-RV-04 | CMD, RULES SM tables, allowedActions | Tu, Ta | C10, X-4, OV6-4 (impact actions bind the displayed assessment) |
| FR-RV-05 | AUD, CMD | Ta, Tg | D10, V1-C, V-21 |
| FR-RV-06 | PIPE, HTTP evidence retry, CMD eligibility, RULES availability | Tg, Ta | C9, R2-10, V1-C (nothing resolves while unavailable; Undo/Reopen allowed), OV4-10, OV4-14, W2, OV5-3, X-5, X9 |
| FR-RV-07 | HTTP, AUD, QUERIES counts | D, Tg | V2-A (per-state counts), OV4-8, OV5-12 |
| FR-RV-08 | SRC (no writes), VOC | I, Tx | =PC |
| FR-RV-09 | CMD, lazy snooze | Tu | "tomorrow" = 09:00 browser TZ |
| FR-RV-10 | ST scoping, HTTP/CMD owner checks | Ta | R2-11 |
| FR-SRC-01 | SRC GitHub (PR object head + base branch, PR files patch) | Tu, E-8, smoke | R2-2, V10 (UD-20) |
| FR-SRC-02 | SRC Slack | Tu, E-1 | C3, D19 |
| FR-SRC-03 | CFG, SRC guards | I | D12 (UD-11) |
| FR-SRC-04 | CFG | I | =PC |
| FR-SRC-05 | ST unique keys, CMD compare-and-swap | Tg | D8, R2-3, V1-A, OV-1, OV4-11, OV4-12, OV5-5, X-3 |
| FR-ID-01 | HTTP session, limiter | Ta | per-IP limit tuned |
| FR-ID-02 | HTTP, UI, cookie, Facilitator reset | D, Ta | design D10 (UD-16), R2-11 (server-enforced lock) |
| FR-ID-03 | CFG roster | I | =PC |
| FR-ID-04 | SRC GitHub (filter PRs) | Tu, E-8 | =PC |
| FR-EV-01 | DOC runbook (`docs/runbooks/scenario-runbook.md`), FIX, RST | D | D18 (extra seeded pair) |
| FR-EV-02 | FIX at every port | D, Tg | D6 (hand-written first) |
| FR-EV-03 | FIX variants at the LLM port | Tg, D | D11, D18, OVC1 (UD-10, UD-14) |
| FR-EV-04 | RST, epoch | Tg, Ta | C2, OVC2 |
| FR-EV-05 | HTTP admin guard, UI hidden route | Ta | =PC |
| FR-EV-06 | OPS study_event ("expanded full evidence") | A | C7, R2-17 (UD-22; Should) |
| FR-DEF-01 | — (extension point: webhook adapter → PIPE) | I | =PC |
| FR-DEF-02 | — (extension point: mapping suggestions → CMD) | I | =PC |
| FR-DEF-03 | — (extension point: new source ports) | I | =PC |
| FR-WONT-01 | no write ports | I, Tx | =PC |
| FR-WONT-02 | no score code | I | =PC |
| FR-WONT-03 | no write ports; read-only tokens | I, Tx | =PC |
| FR-WONT-04 | not built | I | =PC |
| FR-WONT-05 | not built | I | =PC |
| NFR-TR-01 | schemas, URL builders | Tu | =PC |
| NFR-TR-02 | LLM validators | Tu | =PC |
| NFR-TR-03 | VOC | I, snapshot | =PC |
| NFR-TR-04 | RULES confidence (pair-wide), UI change card (C) | Tu, Tg | R2-15, V12 (UD-18) |
| NFR-TR-05 | UI layout | I, U | design D5 |
| NFR-TR-06 | INV-02 | Tg | D11 |
| NFR-SF-01 | SRC ports, tokens | I, Tx | =PC |
| NFR-SF-02 | — | I | =PC |
| NFR-PR-01 | SRC guards, RULES prefilter | I, Tg | C6, UD-17 (bounded lookback), UD-24 (tracked PRs outside the window), UD-26 (any persona who can see a shared item) |
| NFR-PR-02 | LLM redaction | Tu, E-7 | =PC |
| NFR-PR-03 | ST schema (IDs and digests only); hand-written fixtures only | Tx canary, I | C5, R2-13 |
| NFR-PR-04 | DOC README | I | =PC |
| NFR-SEC-01 | CFG, DEP | I, secret scan | =PC |
| NFR-SEC-02 | LLM framing, validators, contract parser without external refs | Tu, E-4 | R2-5, V-20 |
| NFR-SEC-03 | HTTP limiter, LLM ledger (scan included, worst-case reservation) | Ta, Tu, E-10 | D7, R2-12, V-23 |
| NFR-SEC-04 | DEP, HTTP | I, E-6 | =PC |
| NFR-PF-01 | PIPE parallelism, caches, polling | A, E-3 | D9 |
| NFR-PF-02 | PC §4.13 levers | A | =PC |
| NFR-CO-01 | no scheduler (INV-16) | Tx | UD-8 |
| NFR-CO-02 | LLM input builders | I, Tu | =PC |
| NFR-CO-03 | OPS llm_ledger, catchup_run | A | =PC |
| NFR-RL-01 | PIPE source isolation, card flags, coverage bound | Tg | OVC6, R2-6, V1-A, V9, DR3-3, DR3-4, K1, K2, W1, OV5-11, X1, X7 |
| NFR-RL-02 | FIX, laptop image | D | D6 |
| NFR-RL-03 | LLM gateway | Tu | =PC |
| NFR-US-01 | UI | I | =PC |
| NFR-US-02 | LLM length validator, UI | I, U | =PC |
| NFR-US-03 | UI, VOC, tokens (§13.2) | I, E2E, axe | design D9 (UD-15: core rules Must), DR3-8 |
| NFR-US-04 | UI | D, E-6 | =PC |
| NFR-US-05 | UI | I | =PC (Could) |
| NFR-AU-01 | AUD | Tu, Ta | D10 |
| NFR-DP-01 | DEP | D | =PC |
| NFR-DP-02 | DEP volume, boot check | E-6, D | =PC |
| NFR-DP-03 | DOC | I | =PC |
| NFR-MT-01 | WP0, `shared/`, CI | I | C8 |
| NFR-MT-02 | FIX and seed only (INV-20) | Tx | =PC |
| CON-01 | whole architecture; FIX; OPS | D, A, U | =PC |
| CON-02 | React, Node/TS, OpenAI, GitHub REST, Slack Web API, JSON | I | =PC |
| CON-03 | CFG, DEP | I | =PC |
| CON-04 | §2 increments, §18 lanes | I | D6, D19 |
| CON-05 | approval gates (publishing, demo repo, CI push) | I | =PC |
| CON-06 | INV-01/02/03, FR-WONT | Tx, I | =PC |
| CON-07 | single instance, single DB | I | =PC |
| CON-08 | shared, attributed decisions and links; Scan discussions | D | D7 |

---

## 21. Round-2 corrections (Codex adversarial review, 2026-11-28)

**Codex's verdict was CHANGES REQUIRED: 1 P0, 13 P1, 3 P2.** Every finding was checked against this document and the requirements, and all 17 were accepted. Two were reproduced directly:
- In a throwaway Git repo, the merge-base comparison returned an empty diff after a normal merge (R2-2).
- The OpenAPI parser resolves external `$ref`s by default (R2-5).

Owner decisions on 2026-11-28:
- **Q1:** apply all corrections.
- **Q2:** store the latest run's card IDs.
- **Q3:** while evidence is unavailable, only Retry and Remind later (partly reopened in round 3: Undo and Reopen toward Needs review stay enabled, and the rule covers every item type; §22 V1-C).
- **Q4:** a bounded lookback exception in NFR-PR-01 (UD-17).

The correction text is normative in the sections listed. **Round 3 (§22) refines R2-1, R2-2, R2-3, R2-4, R2-5, R2-6, R2-7, R2-8, R2-9, R2-10, R2-12, R2-13, R2-14, R2-15, R2-16 and R2-17, and rounds 4–6 (§23–§25) refine some of them again; where they differ, the later section wins.**

| ID | Sev | Finding | Correction | Where |
|---|---|---|---|---|
| R2-1 | P0 | A human confirmation could be shown on a different conclusion than the one reviewed | Immutable `decision_version`; human status, attribution and confirmed links bind to a version; a material change creates a new pending version | §1, §4, §8, §12 INV-29, §14 |
| R2-2 | P1 | A merged PR's diff could become empty; citations lacked a commit | The PR's recorded base/head + preserved patch (superseded by §22 V10: the PR's own patch reverse-applied to the contract at head); component commit + path in citations; "Affects main" only for merges into the default branch | §1, §5, §6, §10, §12 INV-28, §14, §20 |
| R2-3 | P1 | A late, slow run could overwrite newer evidence | `source_observation` with per-subject numbers; compare-and-swap installation and publication (completed in §22: components, task component set, identical-fingerprint reuse) | §1, §4, §5, §9 item 4, §10, §12 INV-27, §14 |
| R2-4 | P1 | The pipeline had no permitted way to read what it needs | A read-only `queries/` module; named commands (beginRun, installObservation, submitSuggestions, finishRun, reserveSpend, settleSpend); acyclic graph; http reads through `queries/` | §1, §3, §12 INV-12, §18, §14 |
| R2-5 | P1 | Contract parsing could read files/URLs named in a PR | External `$ref` resolution disabled; "incomplete evidence" instead (§22 V-20: shown as "Impact uncertain" with its reason, found by an explicit walk) | §1, §6, §10, §12 INV-30, §14 |
| R2-6 | P1 | New unreplied proposals missed; capped windows never finished | Include roots created in the window; resumable slices; budgeted known-thread refresh; bounded lookback (UD-17) | §5, §10, §15, §14 |
| R2-7 | P1 | A custom-range run could move the automatic cursor | The cursor moves only for automatic, fully covered Ready runs; the window kind is captured at admission | §1, §4, §5, §14 |
| R2-8 | P1 | "Your last catch-up" couldn't be rebuilt after a restart | `catchup_state.last_view_json` (IDs only) | §1, §4, §5, §14 |
| R2-9 | P1 | The queue didn't define its three item types | Typed queue projection with per-type counts, actions and destinations | §4, §8, §14 |
| R2-10 | P1 | Rules for unavailable or changed evidence conflicted | While unavailable, only Retry and Remind later; a changed Slack citation re-queues the decision, not the impact; commands re-check eligibility (refined in §22 V1-C and V3) | §9 item 9, §13, §14 |
| R2-11 | P1 | Personal objects had no ownership rule | The persona always comes from the session; personal objects scoped to persona + epoch; study lock enforced on the server | §8, §12 INV-32, §14 |
| R2-12 | P1 | An estimated reservation could overrun the spend cap | Reserve worst case per attempt; ambiguous dispatches stay charged | §4, §9 item 8, §12 INV-31, §14 |
| R2-13 | P1 | Record mode would store real Slack text in `fixtures/` | Record mode dropped; fixtures hand-written only | §1, §2, §12 INV-33, §18, §14 |
| R2-14 | P1 | A discussion that arrives after its PR was never linked | Catch-up re-judges new or changed decision versions against already-known relevant PRs | §5, §14 |
| R2-15 | P2 | A shared link score depended on which task was opened | The shared score uses pair-wide signals only; the component citation shows on the card | §4, §6, §14 |
| R2-16 | P2 | Editing a verified mapping kept the old verifier | A material edit clears verification (`verified_version`) | §4, §6, §14 |
| R2-17 | P2 | "Evidence opened" mismeasured how participants checked evidence | The event is renamed "expanded full evidence"; inline-excerpt use is recorded via think-aloud; detection is reported separately | §13.1, §14 |

**Still unverified (as of round 2):** live provider behavior (Slack/GitHub), deployed latency, and the exact `swagger-parser` option name. Round 3 verified the option name; see §22.

---

## 22. Round-3 corrections (eng and design reviews, 2026-11-29)

The round-3 eng review checked §21 against the rest of this document and RA v1.3: 57 issues plus 10 Codex outside-voice findings, each verified, each with an owner-approved disposition. The round-3 design review then specified the new UI states (4/10 → 8/10). Full record: `docs/architecture/plan-review-2026-11-28.md` ("Eng review round 3", "Decision ledger (round 3)", "Design review round 3"). Two checks ran outside the documents, in a scratch folder:
- swagger-parser 13.1.0: `{resolve: {external: false}}` is the right option, and it leaves external `$ref`s in place without an error (hence the explicit walk in §6).
- A local Git fixture: after a merge, merge-base(main, head) = head; reverse-applying the PR's own patch to the contract at head recovered the exact fork-point contract.

The owner chose the recommended option on every round-3 question except D13, where the edit was tracked in `TODOS.md` (since applied as TODO-R3). The correction text is normative in the sections listed; rounds 4–6 (§23–§25) refine some of it.

| ID | Finding | Correction | Where |
|---|---|---|---|
| V1-A | Concurrent runs could discard a card while the run still counted as complete | Identical fingerprints reuse the current observation; a run with a discarded result ends Partial and keeps its cursor | §1, §4, §5, §9 item 4, §10, §12 INV-22/27, §14 |
| V1-B | Verifying a mapping changed the fact key and re-queued reviews | `mapping_version`, separate from the concurrency `version` | §4, §6, §14 |
| V1-C | The unavailable-evidence rule covered impacts only and blocked Undo and Reopen | No item type resolves while evidence is unavailable; Undo and Reopen toward Needs review stay enabled | §8, §9 item 9, §13, §14 |
| V10 (supersedes V1-D) | Merge-base comparisons can come back empty after a merge | Contract base = the PR's own patch reverse-applied to the contract at head; a patch/diff disagreement gives "Impact uncertain" | §1, §5, §6, §10, §12 INV-28, §14, §19, §20 |
| V2-A | The queue counted by type; RA asks for counts by state | Per-state counts with a per-type breakdown (`FilterChips`) | §4, §8, §13, §14 |
| V2-B | The prefilter ignored PRs found in earlier catch-ups | The prefilter also uses the task's known relevant PRs | §1, §5, §14 |
| V3 | R2-1 and R2-10 disagreed on edited messages | "Changed since analysis"; the confirmation stays; a new version only on a material re-read or a person's re-confirm | §1, §4, §8, §9 item 9, §10, §13, §14 |
| V4 | No display rule for a confirmed decision with a newer reading | Confirmed stays on top with "Changed since confirmed — needs review" (DR3-1, DR3-6) | §1, §13 |
| V5, V11 | Link decisions carried over to a materially different version | Flag and re-queue on a material version; the AI's judgment goes in `ai_*` columns; UD-23 | §4, §9, §13, §14, §15 |
| V6, V9 | The resume bookmark had no home; an exhausted thread budget blocked Ready forever | In-memory continuation keyed by the exact window (refined in §23: K1 drops the upper bound from the key; and in §24: W1 moves the cursor to the bound of the run that began the continuation); budget rotation without Partial; cursor to the covered upper bound | §1, §4, §5, §10, §12, §14 |
| V7 | R2-15 changed S-1's expected signals without a UD | UD-18 | §15, RA |
| V8 | RA wasn't amended for R2-1, R2-2, R2-16 and R2-17 | UD-19…UD-22 | §15, RA |
| V12 | "High = E" and "Medium = E with S unrelated" both matched | E is always High, with a "signals disagree" flag | §6, §14 |
| OV-1, 2, 4, 5, 7, 8, 10 | Seven gaps inside approved contracts (Codex) | Component observations; scan-created versions still judged; a re-confirm attests only the displayed evidence; material-only link re-queue; task component set in compare-and-swap (a component-set digest, since tasks have no table; K-7); retry bound to its task and run; idle PRs re-checked on rules, prompt or model change | §4, §5, §6, §8, §9, §14 |
| V-12…V-25, V-27 | Doc-sync errors in the round-2 text | http → queries; `installObservation`; §3 diagram; `human_version_id`; the `CHANGED` code; `window_start` order; INV-22/26/33; last-view writers; external-ref walk; AI write scope and undo; ambiguous spend; traceability; "could not inspect" | §3, §4, §5, §6, §8, §9, §12, §20, §21 |
| DR3-1…DR3-8 | The new states had copy but no placement, combination or accessibility rules | Two-chip Status cell; state tabs with `FilterChips`; one Partial banner; dropped-explanation card; 409 CHANGED notice; labelled reading sections; focusable disabled actions | §13.1–13.3 |

**Still unverified:** live Slack and GitHub behavior (including untruncated contract patches for the demo PRs, E-8) and deployed latency (E-3, E-6). They are checked after approval.

---

## 23. Round-4 corrections (eng review, 2026-11-29)

The round-4 eng review checked §22 against the rest of this document and RA v1.4: 18 findings (K-1…K-18) and 8 test gaps, plus 17 Codex outside-voice findings (OV4-1…OV4-17), each verified and each with an owner-approved disposition. Full record: `docs/architecture/plan-review-2026-11-28.md` ("Eng review round 4", "Decision ledger (round 4)"). A static read of jsdiff 9.0.0 confirmed that `parsePatch` accepts GitHub's header-less hunks and that `reversePatch` and `applyPatch` are exported; it was not executed.

The owner chose the recommended option on every round-4 question (D2–D6). The correction text is normative in the sections listed; where it differs from §21 or §22, §23 wins. Rounds 5 and 6 (§24, §25) refine some of it.

| ID | Finding | Correction | Where |
|---|---|---|---|
| K1 (D2) | V9's resume key included the run's upper bound, so a Refresh (a new run) never found the bookmark and long histories never completed | Key = persona × task × window kind × since; the continuation records covered slices and the position inside a partly read slice (OV4-4) | §1, §5, §10, §14, §22 |
| K2 (D3) | Two Partial causes had no banner line | "GitHub couldn't be reached. Slack results are shown." and "Slack history was too long to read in one catch-up. Refresh continues where it stopped."; a no-mapping run uses its card | §10, §13.1, §13.3, §14 |
| K3 (D4) | A link judgment with no suggestion left no record, so rotation could starve a real match | Hidden `pr_link` state `not_suggested` with `judged_at`; never-judged pairs first, then oldest `judged_at` | §4, §5, §14, §20 |
| K4 (D5) | Idle-PR re-checks read GitHub outside the window with no RA exception | UD-24 (RA v1.5) | §1, §5, §15, §20 |
| K-2 | An outdated mapping still counted as verified, and the label could go stale | Verified needs `verified_version = mapping_version` and not outdated; "Dependency not verified" is derived at read time | §4, §6, §14 |
| K-3 | RA SM-3 was keyed by PR head SHA | SM-3 uses the fact key (UD-9) | RA |
| K-4, OV4-5 | PC §4.11 and HA-04 mapped an omitted patch to "Evidence unavailable"; truncation had no check | "Impact uncertain", item stays resolvable; patch line counts must match `additions`/`deletions` | §1, §5, §6, §10, §14, §19, RA |
| K-5 | V4's link headline wasn't in §6 | "Decision changed since confirmed: check this link" | §6, §13.3, §14 |
| K-6, OV4-16 | Which digests "Changed since analysis" compares, and when it gives way | The digests of the human-bound version; a material re-read replaces it with "Changed since confirmed" | §1, §4, §9, §13.3, §14 |
| K-7 | OV-7's `task_version` became a digest without a note | Recorded; unlinking discards the run's remaining cards | §4, §22 |
| K-9…K-16 | Doc-sync errors in the round-3 text | §22's D13 sentence; RA glossary Reject (UD-23); no `pr_base_sha`; Undo "or Suggested"; the explain-run `runId`; one coverage string; prefilter wording and cap; §21 refine list, FR-DM-07, the D9 live region, V12 "on every surface" | §4, §5, §13, §14, §20, §21, §22, RA |
| OV4-1 | A link could be confirmed for a decision version the person never saw | Link review carries `decisionVersionId`; 409 CHANGED | §1, §4, §8, §9, §10, §12, §13.3, §14, §20 |
| OV4-7 | A link rejected on an older reading was labelled "Confirmed for the earlier reading" | "Confirmed for the earlier reading" or "Rejected for the earlier reading", following the stored human state (row added in round 5, W-7) | §13.3, §14 |
| OV4-2, OV4-3 | Known-thread refresh missed edits to older replies; unchanged threads could starve one thread | Whole-thread re-read; rotation by `last_checked_at` | §1, §4, §5, §9, §10 (round 5, W-5), §14 |
| OV4-8 | Resolved shared items had no projection | Resolved membership defined | §4, §14, §20 |
| OV4-9 | A prompt or model change reused the old explanation | Stage 5 regenerates the explanation and keeps review states | §1, §5, §14, §20 |
| OV4-10, OV4-14 | Only Confirm and Undo re-checked eligibility; "expired" evidence had no outcome | Every resolving command re-checks; availability older than the TTL counts as unavailable | §1, §8, §9, §12, §13.3, §14, §20 |
| OV4-11, OV4-12 | Installs had no expected value; the PR fingerprint ignored title and body | `installObservation(…, expectedObservationNo)`; PR fingerprint includes title and body | §1, §4, §5, §9, §12, §14, §20 |
| OV4-15 | The status request lost `supersededBy` | Restored | §8, §14, §20 |
| OV4-17 | INV-23 forbade decision and link re-queues | "Impact reviews re-queue only on a fact-key change" | §12 |

**Still unverified:** live Slack and GitHub behavior (E-1, E-8, including GitHub's real truncation shape and `per_page` effects), deployed latency (E-3, E-6), and a runtime run of jsdiff on a real GitHub patch.

---

## 24. Round-5 corrections (eng review, 2026-11-29)

The round-5 eng review checked §23 against the rest of this document and RA v1.5: 8 findings (W-1…W-3, W-5…W-9) and 9 test gaps, plus 13 Codex outside-voice findings (OV5-1…OV5-13; 12 accepted, OV5-1 rejected as UD-17's approved lookback bound), each with an owner-approved disposition. Two findings were suppressed at low confidence (W-4, W-10). Full record: `docs/architecture/plan-review-2026-11-28.md` ("Eng review round 5", "Decision ledger (round 5)").

The owner chose the recommended option on every round-5 question (D1–D6). The correction text is normative in the sections listed; where it differs from §21, §22 or §23, §24 wins. Round 6 (§25) refines some of it.

| ID | Finding | Correction | Where |
|---|---|---|---|
| W1 (D1) | A Refresh skipped already-read slices but moved the cursor to its own bound, so replies posted in between on threads in those slices were never read | The continuation keeps the upper bound of the run that began it; a run that completes coverage from it moves the cursor to that bound. UD-25 (RA v1.6) | §1, §4, §5, §10, §12, §14, §15, §20, RA |
| W2 (D2) | Commands couldn't re-check availability: nothing stored it for links and decisions, nor its age for impacts | Fetch outcomes per subject (`last_checked_at`, new `last_failed_at`); one `rules/` function derives available, unavailable or expired for item DTOs and commands; `review_item.evidence_status` dropped | §1, §4, §8, §9, §12, §13.3, §14, §20 |
| W3 (D3) | UD-24 allowed out-of-window PR re-reads only "for the persona's tasks", but links are shared and not task-scoped | UD-26 (RA v1.6): any persona who can see a shared item may refresh its PR evidence | §9, §14, §15, §20, RA |
| W4 (D4) | A material re-read labelled every human status as a confirmation | "Changed since reviewed — needs review" and the actual status ("Marked unresolved by <name> · <date>" and the like) for statuses other than Confirmed | §1, §4, §9, §13.1, §13.3, §14, §20 |
| W5 (D5) | A reused explanation could contradict the PR-state label after a merge | `explain_impact` gets no PR state or classification; validation forbids stating them | §1, §5, §7, §14, §20 |
| W-3 | "Judged on that version" ignored the AI judgment stored on decided links | `ai_decision_version_id` counts; every judgment sets `judged_at`; a decided row's outcome goes to `ai_*` only | §4, §5, §14, §20 |
| W-5 | §10 kept the pre-round-4 known-thread refresh text | Whole-thread re-read, least recently attempted first | §10, §23 |
| W-6 | `GET /api/evidence` listed `expired`, which a re-fetching request can't return | Item DTOs carry `evidenceState`; the GET re-fetches and returns same, changed or unavailable | §8, §14 |
| W-7 | §23 omitted OV4-7 and counted test gaps as issues | OV4-7 row added; "18 findings and 8 test gaps" | §23 |
| W-8 | UD-19's summary omitted the material re-read that SM-1 names | "or until a material re-read replaces it" | §15, RA |
| OV5-2 | A continuation could certify slices filtered under an older component set | The continuation records the component-set digest and mapping versions; a mismatch starts from `window_start` | §1, §5, §10, §14, §20 |
| OV5-3 | Evidence never fetched (S-3) had no observation to mark unavailable | A cited subject with no current observation counts as unavailable | §9, §10, §13.3, §14, §20 |
| OV5-4 | "Changed since analysis" needed per-message digests once the raw cache expires | `source_observation.message_digests_json` for Slack threads | §4, §14, §20 |
| OV5-5 | A pinned-revision read could install as the current observation | Pinned reads record the outcome only | §4, §9, §14, §20 |
| OV5-6 | A `not_suggested` row could suppress a new explicit reference | Candidate PRs are always scored; the skip covers the known-PR rotation only | §4, §5, §14, §20 |
| OV5-7 | Link review didn't bind the PR observation the person saw | `prObservationId`; 409 CHANGED | §1, §8, §9, §10, §12, §13.3, §14, §20 |
| OV5-10 | Read-time classification had no stored PR state | `pr_state` and `base_ref` on the PR observation, in its fingerprint | §4, §5 and §12 (added in round 6, X-3), §14, §20 |
| OV5-11 | A thread that always fails could hold the refresh budget | Rotation by last attempt | §1, §5, §10, §14, §20 |
| OV5-12 | The queue compared version IDs literally across a non-material re-confirm | Material lineage defines Needs review and Resolved | §4, §14, §20 |
| OV5-13 | Retry could reuse the failed assessment it was meant to replace | Only `ready` assessments are reused | §1, §4, §5, §10, §14, §20 |

**Still unverified:** that Slack's history API selects threads by root timestamp (checked against the Slack docs in round 1; E-1 confirms it live), live Slack and GitHub behavior (E-1, E-8), deployed latency (E-3, E-6), and a runtime run of jsdiff on a real GitHub patch.

---

## 25. Round-6 corrections (eng review, 2026-11-29)

The round-6 eng review checked §24 against the rest of this document and RA v1.6: 6 findings (X-1…X-6) and 10 test gaps, plus 10 Codex outside-voice findings (OV6-1…OV6-10; OV6-2 rejected, OV6-7 answered by X9) and one finding found while verifying them (X-7), each with an owner-approved disposition. Full record: `docs/architecture/plan-review-2026-11-28.md` ("Eng review round 6", "Decision ledger (round 6)").

The owner chose the recommended option on every round-6 question (D1–D7). The correction text is normative in the sections listed; where it differs from §21–§24, §25 wins.

| ID | Finding | Correction | Where |
|---|---|---|---|
| X1 (D1) | Any Slack error made the run Partial, so one known thread that keeps failing froze the window | A failed refresh of a known-only thread leaves the run Ready; its decision shows "Evidence unavailable" and it counts as not refreshed in "N of M"; window threads still make the run Partial | §1, §5, §10, §12, §14, §20 |
| X7 (D4) | A PR linking a deleted thread kept that thread in the window, so the run stayed Partial for good | A thread- or message-level Slack "not found" is positive evidence of deletion: it sets `deleted_at`, counts as read and never makes a run Partial; channel-level and access errors stay failures | §1, §4, §5, §10, §12, §14, §20 |
| X9 (D5) | Evidence that was deleted stayed "Evidence unavailable", so its items could never be resolved | "Deleted in Slack" on that evidence; a deleted source no longer counts toward availability, so the item stays resolvable (as K-4 did for an omitted patch) | §1, §4, §9, §10, §13.3, §14, §20 |
| X2 (D2) | W-3 closed SM-2's only path for resurfacing a rejection after a PR change | A rejected link re-enters the queue, still rejected, with "⚠ PR changed since this link was rejected" when the AI matches the pair on the new head | §1, §4, §9, §10, §13.3, §14, §20 |
| X6 (D3) | The changed-reading tag said "New since confirmed" for every human status | "New since reviewed" for statuses other than Confirmed | §13.1, §13.3, §14, §20 |
| X8 (D6) | No label or classification for a PR closed unmerged or merged into a release branch | "Closed · not merged" and "Merged into <branch> · not main"; cited changes stay Potentially breaking; UD-27 (RA v1.7) | §6, §13.3, §14, §15, §20, RA |
| X-3 | INV-27 and stage 3 lagged OV5-10's PR state | INV-27 names PR state and base branch, with a merge-during-run barrier; stage 3 lists every PR state | §5, §12, §14, §24 |
| X-4 | The read side couldn't call the availability rule or the SM tables | Dependency rule: `queries → rules` (pure); the §3 diagram's `rules/` box lists availability | §3, §14, §20 |
| X-5 | Nothing stored which threads a PR references, so S-3 couldn't survive a restart | `source_observation.referenced_threads_json`; each item type's cited subjects are listed | §4, §5, §9, §14, §20 |
| OV6-3 | Link review didn't bind the thread observation the person saw | `threadObservationId`; 409 CHANGED | §1, §8, §9, §10, §12, §13.3, §14, §20 |
| OV6-4 | An impact action from another task's saved card could record a review of an assessment nobody saw | Impact actions carry `assessmentId`; a mismatch with `current_assessment_id` gets 409 CHANGED | §4, §8, §9, §10, §12, §14, §20 |
| OV6-5 | A resurfacing check couldn't tell which PR head the AI had judged | `pr_link.ai_judged_head_sha` | §4, §5, §9, §14 |
| OV6-6 | Restarts read from `window_start` even for custom runs | A restarted or discarded continuation starts again from the run's `since` | §1, §5, §10, §14, §20 |
| OV6-8 | The page-cap recovery promised coverage without a bound | "provided activity between two Refreshes fits within one run's page budget" | §10 |
| OV6-9 | A pending version had no allowed status when the earlier status was Not a decision or Superseded | A materially newer pending version is a Candidate for SM-1: Set status offers Confirmed, Unresolved and Not a decision | §9, §13.3, §14, §20 |

**Not changed:** OV6-2 (availability per revision): pinned commits are immutable and GitHub keeps PR commits, so per-subject fetch outcomes (round-5 D2) only mix reachability evidence; recorded as a known limit in the review record.

**Still unverified:** Slack's exact responses for a deleted root, a deleted reply and a channel the bot left (E-1; X7 and X9 rely on telling "not found" apart), live Slack and GitHub behavior (E-1, E-8), deployed latency (E-3, E-6), and a runtime run of jsdiff on a real GitHub patch.

---

## 26. WP0 checkpoint decisions (owner, 2026-11-29)

At the WP0 checkpoint (`docs/plans/wp0-completion-note.md` §3.1) the owner settled two state-machine questions the design left open. Both are recorded in RA v1.8 and the SM tables in `server/rules/sm/`, and §14's last two rows prove them.

| ID | Question | Decision | Where |
|---|---|---|---|
| UD-28 (Q1) | How does "Changed since analysis" clear on a decision whose human status isn't Confirmed? V3 defined only a re-confirm. | A member may **reaffirm** Unresolved, Not a decision or Superseded after reading the changed evidence, exactly as Confirmed is re-confirmed: Set status offers the same status again, and saving it creates a non-material `decision_version` (`created_by = person_reaffirm`) with the fingerprints shown. Superseded keeps its superseding DEC-y (the request must echo the current one). The warning clears only if the save succeeds against the thread observation the reviewer saw; a stale `observationId` gets 409 CHANGED. A materially newer reading keeps the OV6-9 flow (a Candidate: Confirmed, Unresolved, Not a decision). | §4 `decision`, §9 item 9, §13.3, §14 |
| UD-29 (Q2) | If a Suggested link is re-judged with no suggestion, does it leave the queue? K3 defined only `not_suggested → suggested`. | A **successful** re-judgment that **explicitly finds the pair unrelated** (`judge_link` returns `unrelated` and the confidence rules give no suggestion) moves a Suggested link to `not_suggested`: it leaves the queue, lists and counts, and the row is kept, so a later judgment that scores the pair brings it back as Suggested (K3). A failed or skipped judgment, or any other no-suggestion outcome, leaves it Suggested. Confirmed and rejected links never change state: their judgments go to the `ai_*` columns only (W-3). | §4 `pr_link`, §14 |

