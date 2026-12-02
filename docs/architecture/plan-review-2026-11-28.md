# Eng review: CAAC architecture proposals → revised design

| | |
|---|---|
| Target (fixed) | Branch `main` working tree (no commits; every file untracked), narrowed by the owner to the two architecture proposals: `docs/architecture/proposal-claude.md` (**PC**) and `docs/architecture/proposal-codex.md` (**PX**), reviewed against `Requirements/ASN - 01/02/03.pdf` (A1–A3, incl. mockups) and `docs/requirements-analysis.md` (**RA**). |
| Report file | This plan file (the only writable path in plan mode). |
| Deliverable after approval | `docs/architecture/revised-design.md` (the owner approves this documentation edit by approving this plan). No application code. |
| Reviewer bias control | The reviewer (Claude) also wrote PC. Every finding is scored on requirement evidence with file:line receipts, and the scorecard counts flaws found in each proposal. PX was written by Codex, and Codex is also the outside voice, so agreement between PX and the outside voice counts as one datum, not two. |
| Date | 2026-11-28 (17:55 PST at review start; RA CON-04 plans a same-day build) |

> **What approving this plan does: SAVE ONLY.** It writes these documents into `docs/`, and nothing else:
> - `docs/architecture/plan-review-2026-11-28.md` (a full copy of this plan);
> - `docs/architecture/revised-design.md`;
> - the approved amendments in `docs/requirements-analysis.md`;
> - the three approved mockups in `docs/architecture/mockups/`;
> - the completed design review: decisions D1–D11 in revised-design.md §13, requirement amendments UD-15/UD-16, and a new `TODOS.md`.
>
> **No application code, no commit, no push, no deployment.** Implementation and the live deployment start only after the owner has reviewed these files (alone or with Codex or other agents) and explicitly says to proceed.

## Context

AGENTS.md step 4 (adversarial architecture review) and step 5 (approval). Two independent proposals exist. They converge on the same topology: one Node.js service, SQLite on a persistent volume, the React SPA on the same origin, user-initiated catch-up with real progress stages, and fixture adapters for the demo and study. The owner asked for a review of both against the original requirements: flaws, missing components, wrong state ownership, coupling, failure scenarios, unnecessary complexity, and requirements neither satisfies. The output is a synthesized, corrected architecture, saved to `docs/architecture/revised-design.md` only after approval.

## Scope record (Scope Challenge B, post-answer)

- **Feature answers:** D6 = A (two increments, fixture-first). No feature cuts proposed. The RA §1.5 Must/Should split is unchanged.
- **Structure:** D5 = A (smaller arrangement: 7 server modules, 15 tables, one writer per table).
- **Accepted scope:** the full RA Must scope (F1–F5, FR-SRC, FR-ID, FR-EV-01…05, NFR-DP), delivered as:
  - **Increment 1 (tonight):** the whole product in fixture mode, end to end, plus the access gate, reset and deployment; the E-6 host check runs alongside WP0.
  - **Increment 2:** live Slack/GitHub adapters, E-1/E-3/E-4/E-5, record mode, study log. *(Superseded: R2-13 dropped record mode; see round 3 below.)*
- **Pending remedies:** R1–R8, C2–C11.
- **Scope Challenge result:** scope accepted as-is (the smaller arrangement and the increments preserve scope) → MODE = FULL_REVIEW.
- **Setup answers (approve no remedies):** D1 = B and D4 = A (telemetry anonymous), D2 = B (skip /office-hours), D3 = A (cross-project learnings on).

## Scope Challenge C: findings

1. **SC-1** [CRITICAL] (confidence: 8/10) `docs/architecture/proposal-claude.md:857`. Quote: "E-1, E-3 + E-4 and E-6 are go/no-go and run first (about 3 h total)". This sits on a same-day build (`requirements-analysis.md:452`: "Build today (2026-11-28)"), and the review started at 17:55 PST. PX uses the same PoC-first order (`proposal-codex.md:231`). **Disposition:** resolved by D6 = A.
2. **SC-2** [CRITICAL] (8/10) `proposal-claude.md:550`. Quote: "These tests are the merge gate for every work package". With `:596` ("fixtures (via record mode)") and `:610` ("Record mode … writes live LLM outputs … into `fixtures/`"), this is circular: the merge gate needs fixtures, and the fixtures need a working live pipeline. **Disposition:** resolved by D6 = A (hand-written fixtures in Increment 1).
3. **SC-3** [INFORMATIONAL] (8/10) `proposal-codex.md:110`. Quote: "`sessions`, `request_receipts`, `model_usage` | … mutation idempotency keys or receipts". With `:105-107` (three revision tables), this duplicates version checks plus one audit table: five extra tables for at most 6 users. **Disposition:** resolved by D5 = A.
4. **SC-4** [INFORMATIONAL] (7/10) `proposal-claude.md:550` makes the golden suite the merge gate, but neither PC §4.14–4.15 nor PX §6 defines CI or a deploy pipeline. **Disposition:** C8 (pending).

## 1. Architecture review

**Two shapes (design-twice).**
- **Shape 1, pipeline-centric** (PC §4.1, PX §2). The catch-up pipeline fetches, analyzes and upserts decisions, links, assessments, review items and mapping-outdated flags directly. Human commands write the same tables.
- **Shape 2, command-centric.** Every table has one writer: the command services. The catch-up and any other user-initiated producer call one deep interface, `submitSuggestions(actor='system', epoch, batch)`. Behind it sit deduplication on natural keys, the "AI never overwrites human state" rule, audit rows, reset-epoch fencing and review-item re-queueing.
- **Pick:** Shape 2 (D5 = A). It hides more policy behind a smaller surface: one call instead of five upsert paths that each re-implement the same four rules.

**Red flags screened:**
- (5) **Split ownership:** fixed by D5.
- (6) **Two ways to do one task:** stream plus polling fallback (R5); undo by event versus undo by item (R7).
- (8) **Hand-synced list:**
  - the fixture lookup key versus the LLM input hash (C11);
  - the client re-encoding SM-4 allowed actions (C10).
- Flags 1–4 and 7: none found. PC's lint rule already blocks importable internals (`proposal-claude.md:583`).

**Findings, most severe first:**

| # | Sev / conf | Receipt (quote) | Problem | Remedy |
|---|---|---|---|---|
| A1 | CRITICAL 8/10 | `proposal-claude.md:843` "Only inside catch-up runs"; `requirements-analysis.md:141` FR-IE-09; `:545` UD-4 | Decisions are extracted only inside a frontend task's catch-up, but a teammate (usually the backend developer, who has no frontend task) must verify them. In live use the returning developer always sees "AI-inferred" first. S-1's "Confirmed" works only on the seeded baseline (`proposal-claude.md:848`). PX has the same gap (`proposal-codex.md:97`). | R1 (D7) |
| A2 | CRITICAL 8/10 | `proposal-claude.md:249` "On Ready or Partial, `last_catchup_at` is set"; `requirements-analysis.md:340` SM-6 | A Partial run caused by a Slack outage advances the window, so activity from the outage period is never shown. PX fixes this with a coverage cursor (`proposal-codex.md:164`). | R4 (D13) |
| A3 | CRITICAL 8/10 | `proposal-claude.md:244` "about 1 per channel plus 1 per changed thread" | False premise: `conversations.history` filters by parent timestamp, so a new reply on a thread older than the window is invisible. A reply that reopens a decision is missed (breaks FR-DL-12 and SM-1 freshness). PX flags this but leaves it open (`proposal-codex.md:94`). | C3 |
| A4 | CRITICAL 7/10 | `proposal-claude.md:379` `UNIQUE(channel_id, root_ts, proposal_ts)`; `:340` `proposal_msg_id` chosen by the LLM; `requirements-analysis.md:442` HA-21 | A thread re-read after a new reply can yield a different proposal message, which creates a new DEC-n and orphans a human-Confirmed one: duplicates (breaks FR-SRC-05). PX does not define this either (`proposal-codex.md:97`). | R8 (D8) |
| A5 | CRITICAL 7/10 | `proposal-claude.md:423` `POST /api/history/:eventId/undo`; `:724` "restore before-snapshot as v6" | Undoing an old event on shared state silently discards later actions by other people; the version check passes because the client sends the current version. PX leaves its undo rule open (`proposal-codex.md:195`). | R7 (D10) |
| A6 | INFO 8/10 | `proposal-claude.md:472` "Each run records `reset_epoch` … every write checks it" | Only runs are fenced. A stale participant tab can still mutate the next participant's baseline after a reset. PX fences stale tabs (`proposal-codex.md:226`). | C2 |
| A7 | INFO 8/10 | `requirements-analysis.md:170` FR-RV-03 "Open original" links; `:463` five study participants; `proposal-claude.md:464` URLs for `github.com/<owner>/<repo>` and `<workspace>.slack.com` | Neither proposal notices that study participants have no sandbox Slack account and may lack repo access, so "Open original" fails exactly where the study measures whether participants open the evidence. | C7 |
| A8 | INFO 7/10 | `proposal-claude.md:248` "For each changed thread: … call `extract_decisions`"; `requirements-analysis.md:222` NFR-PR-01 | Every changed thread in the whitelisted channels, including off-topic chat (S-4), goes to OpenAI on every catch-up. This conflicts with minimization (a Must) and with P2's privacy finding. | C6 |
| A9 | INFO 8/10 | `requirements-analysis.md:194` FR-EV-03 "shown as AI-inferred 'Confirmed'" vs `:285` SM-1 display rule | A requirements contradiction that the two proposals resolve differently (`proposal-claude.md:837` vs `proposal-codex.md:216`). | R2 (D11) |
| A10 | INFO 8/10 | `requirements-analysis.md:181` FR-SRC-03 "credentials with an expiry date" | Slack bot tokens don't expire unless rotation is on. PC rewords the requirement (`proposal-claude.md:838`); PX adds rotation (`proposal-codex.md:235`). | R3 (D12) |
| A11 | INFO 7/10 | `proposal-claude.md:412` NDJSON POST and `:608` polling fallback; `proposal-codex.md:120`, `:238` | Two progress transports, plus a buffering experiment. | R5 (D9) |
| A12 | INFO 7/10 | `proposal-claude.md:255` the hash includes "PR head SHA; PR title and body"; `requirements-analysis.md:142` FR-IE-10 | Any new commit or PR-description edit re-queues every persona's resolved items, even when the endpoint change and the component are byte-identical ("flooding the queue", `requirements-analysis.md:489`). PX allows reuse (`proposal-codex.md:112`). | R6 (D14) |

**Data flow, single points of failure, security:**
- One instance is the only single point of failure. That's accepted: both proposals keep a laptop fixture fallback (`proposal-claude.md:225`), and D6 makes fixture mode the first thing built.
- Security controls from PC §4.12 carry forward.
- Medium-confidence note (5/10): per-IP limits on access-code attempts can lock out study participants who share campus Wi-Fi NAT. Keep a global limit, and set the per-IP limit for a shared NAT (config).

**Distribution:** neither proposal has CI or a deploy pipeline (SC-4 → C8). Creating the demo-target repo is GitHub publishing and needs owner approval (CON-05).

## 2. Code quality review

| # | Sev / conf | Receipt | Problem | Remedy |
|---|---|---|---|---|
| Q1 | INFO 7/10 | `proposal-claude.md:296` "Exact usage citation" via exact identifier search (`:265`) vs `proposal-codex.md:96` "A field-use claim also needs code context showing a read" | In PC, a comment or string mentioning `user_name` yields "Potentially breaking — Cited". | C4 |
| Q2 | INFO 7/10 | `proposal-claude.md:380` "Message IDs only; quotes are fetched live" vs `proposal-codex.md:108` "expected revision or digest" | Edited or deleted Slack messages and force-pushed hunks change the evidence after a human verified it, and nothing detects this. | C5 |
| Q3 | INFO 6/10 | `proposal-claude.md:453` `review: { itemId, state, outcome?, version }` (no allowed actions) vs `proposal-codex.md:90` "including allowed actions" | The client must re-encode SM-1/2/4 to decide which buttons to show: a hand-synced copy of the state machines. | C10 |
| Q4 | INFO 6/10 | `proposal-claude.md:496` "Fixture lookup by logical key" vs `:251` input hashes | Two definitions of identity for one LLM request (live cache vs fixtures and planted variants). | C11 |
| Q5 | INFO 5/10 | `requirements-analysis.md:173` FR-RV-09 "tomorrow". Medium confidence, verify this is actually an issue. | Time zone undefined (server UTC vs user local). | Interpretation recorded in the revised design: next 09:00 in the persona's browser time zone. |

Diagrams: both proposals use Mermaid. The revised design uses ASCII for flows (renders anywhere, diffs cleanly). No finding.

## 4. Performance review

| # | Sev / conf | Receipt | Problem | Remedy |
|---|---|---|---|---|
| P1 | INFO 6/10 | `proposal-claude.md:417` `GET /api/evidence?ref=` per ref; `:745` Confirm resolves evidence synchronously | A queue with N items makes about N Slack/GitHub calls, and Confirm blocks on an external call (8 s timeout). Scale: N ≤ ~20 items per persona [estimated]. | C9 |
| P2 | INFO 7/10 | = A8 | The LLM call count scales with all changed threads instead of relevant ones. | C6 |
| P3 | INFO 5/10 | `proposal-claude.md:513-522` budget [estimated]. Medium confidence. | Unmeasured until E-3, which D6 moves to Increment 2. Increment 1 fixtures need synthetic latency until record mode exists. | Noted in the revised design. |

## Decision ledger

### R1: Team-side decision scan trigger
Finding: A1, CRITICAL, 8/10, `proposal-claude.md:843` / `requirements-analysis.md:141`, reviewer Claude
Plan baseline: original proposal. Extraction runs only inside a frontend task's catch-up (PC D-9; PX §2 step 4). FR-IE-09 has status P.
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R1 extraction trigger | catch-up only | catch-up + "Scan discussions" on the Decisions & links screen (any persona) | catch-up only |
| FR-IE-09 text | as written (P) | amended to add the scan action | unchanged |
| Guards (spend cap, rate limit, whitelist) | PC §4.12 | same, applied to the scan | same |
| C6 thread prefilter | pending | pending (the scan reads the whole whitelisted window by design) | pending |
Question D7:
D7 — Add a team-side 'Scan discussions' action so decisions can be verified before a returning developer looks?
Project/branch/task: main; revised CAAC design, decision extraction trigger (finding A1).
ELI10: Decisions get human-verified (UD-4) by a teammate who was in the thread, usually the backend developer. But both proposals only extract decisions inside a frontend task's catch-up (proposal-claude.md:843; proposal-codex.md:97), and FR-IE-09 allows analysis only on catch-up or an explanation request (requirements-analysis.md:141). The backend developer has no frontend task to catch up on. So in live use, a decision only appears after the returning developer's own catch-up, and that developer always sees 'AI-inferred — not verified'. S-1's 'Confirmed (verified by …)' works only because the demo baseline is seeded (proposal-claude.md:848).
Stakes if we pick wrong: need N2 (tell confirmed decisions from proposals) quietly turns into 'trust the AI' in live use. That's the ethical risk ASN-03 §5 names.
Recommendation: A because it closes the verification loop with one user-initiated button and no background work, so the cost and privacy guards stay the same.
Completeness: A=9/10, B=6/10
Pros / cons:
A) Add 'Scan discussions' (recommended)
  ✅ A teammate can open Decisions & links, click Scan, and verify decisions before anyone returns
  ✅ Still user-initiated: same rate limit, spend cap and whitelisted channels as a catch-up
  ❌ Amends FR-IE-09 to add a third trigger; one more route and button (human: ~3h / CC: ~20min)
B) Keep extraction inside catch-up only
  ✅ No requirement change; one fewer route, button and test
  ✅ Seeded baselines still show S-1 as Confirmed in the demo and the study
  ❌ In live use, every decision the returning developer sees is unverified the first time
Net: one extra user-triggered action, versus a verification loop that only works on seeded data.
Header: Scan trigger
Options:
A) Add 'Scan discussions' (recommended)
The Decisions & links screen gets a 'Scan discussions' button (any persona). It reads whitelisted threads in the window and runs extract_decisions with the same cache, spend cap and rate limit as a catch-up. FR-IE-09 is amended to list it.
B) Keep extraction inside catch-up only
Extraction stays inside a frontend task's catch-up (PC D-9). FR-IE-09 is unchanged. Live verification relies on seeded baselines.

State: approved
Actual answer: A) Add 'Scan discussions' (D7, answered 2026-11-28, batch 1)
Accepted scope: The Decisions & links screen gets a 'Scan discussions' button for any persona. It reads whitelisted threads in the window and runs extract_decisions through the same cache, spend cap and rate limit as a catch-up. FR-IE-09 is amended to list it as a third user-initiated trigger. Required proof: an API test (guards, rate limit) and a golden test (the scan extracts the S-1/S-2 threads; a second scan makes 0 LLM calls).
History: none

### R8: Decision identity under re-extraction
Finding: A4, CRITICAL, 7/10, `proposal-claude.md:379`, `:340`; `requirements-analysis.md:442`, reviewer Claude
Plan baseline: original proposal. PC uses `UNIQUE(channel_id, root_ts, proposal_ts)` with an LLM-chosen proposal message. PX anchors on "proposal or agreement evidence".
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R8 decision key | (channel, root_ts, proposal_ts), LLM-chosen | (channel, root_ts) | (channel, root_ts, proposal_ts) plus reconciliation |
| Candidates per thread | many | at most one | many |
| Human-verified record when the AI no longer sees it | undefined | kept, flagged "Possibly changed" | kept, flagged "Possibly changed" |
| R1 scan trigger | pending | pending | pending |
Question D8:
D8 — How should a decision keep its identity when the AI re-reads a changed thread?
Project/branch/task: main; revised CAAC design, decision table key (finding A4).
ELI10: PC keys each decision on (channel, thread root, proposal message), and the AI picks the proposal message (proposal-claude.md:379, :340). When someone replies in the thread, the AI reads it again (by design), and it may pick a different 'proposal' message or split the thread differently, since LLM output varies between runs (requirements-analysis.md:442). The store then creates a new DEC-n and leaves the old one behind. The old one may already be human-Confirmed, with confirmed PR links. PX doesn't define this either (proposal-codex.md:97). Result: duplicate decisions on refresh (breaks FR-SRC-05) and orphaned confirmations.
Stakes if we pick wrong: the team sees the same decision twice, one Confirmed and one not, which is exactly the confusion CAAC is meant to remove.
Recommendation: A because a stable key that the AI can't change makes duplicates impossible, and every scenario (S-1..S-6) has one decision per thread.
Completeness: A=8/10, B=10/10
Pros / cons:
A) One decision per thread (recommended)
  ✅ Key = channel + thread root, which the AI can't change, so a re-read updates the same DEC-n
  ✅ Human status and links are never deleted; if the AI no longer sees a decision, the record is flagged 'Possibly changed'
  ❌ A thread holding two separate decisions shows only the main one (documented limit; human: ~1h / CC: ~10min)
B) Several decisions per thread, with reconciliation
  ✅ Handles threads that settle two things at once
  ✅ Same never-delete rule for human-verified decisions
  ❌ Matching new AI candidates to old ones by message is fragile because the AI's pick varies (human: ~4h / CC: ~30min)
Net: a simple stable key with a known limit, versus full generality that depends on stable AI output.
Header: Decision key
Options:
A) One decision per thread (recommended)
The decision table is UNIQUE(channel_id, root_ts). extract_decisions returns at most one candidate per thread. Re-reads update the ai_* fields in place. Human-verified records are never deleted, only flagged 'Possibly changed'.
B) Several decisions per thread, with reconciliation
The decision table is UNIQUE(channel_id, root_ts, proposal_ts). Re-extracted candidates are matched to existing records by proposal or agreement message. Unmatched human-verified records are kept and flagged.

State: approved
Actual answer: A) One decision per thread (D8, answered 2026-11-28, batch 1)
Accepted scope: decision UNIQUE(channel_id, root_ts). extract_decisions returns at most one candidate per thread. Re-reads update the ai_* fields in place. Human-verified records and their links are never deleted; if a re-read finds no decision, the record is flagged 'Possibly changed'. The documented limit is one decision per thread. Required proof: a golden test (re-run after a new reply → same DEC-n, human status kept, 0 duplicates).
History: none

### R5: Progress transport
Finding: A11, INFORMATIONAL, 7/10, `proposal-claude.md:412`, `:608`; `proposal-codex.md:120`, `:238`, reviewer Claude
Plan baseline: original proposal. A streamed NDJSON POST, with polling of a run snapshot as the fallback.
Runtime evidence: unknown (E-6 not run).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R5 transport | NDJSON stream + polling fallback | polling of a run snapshot only | NDJSON stream + polling fallback |
| FR-IE-09 wording | "No background processing" | clarified: user-initiated runs may finish after the request returns; no unrequested runs | unchanged |
| Run lifetime | tied to the request | in-process until done or superseded (newest run wins) | tied to the request |
| R1 scan trigger | pending | pending | pending |
Question D9:
D9 — How should the browser receive catch-up progress: poll a run snapshot, or a streamed response?
Project/branch/task: main; revised CAAC design, progress transport (finding A11).
ELI10: FR-IE-11 says the screen has to show the real pipeline stages. Both proposals stream them on the catch-up POST response (proposal-claude.md:412; proposal-codex.md:120). Both also keep polling as a fallback in case the host's proxy buffers the stream (proposal-claude.md:608; proposal-codex.md:238). That's two transports, two client code paths and an extra host experiment. If the browser instead polls GET /runs/:id every ~400 ms, the user still sees the first stage within 1 s (NFR-PF-01), and a page reload just picks the run back up. Catch: the run keeps going after the POST returns, so FR-IE-09's 'no background processing' wording needs clarifying. The run is still started only by the user.
Stakes if we pick wrong: streaming can show no progress at all on a buffering host during the live demo. Polling adds a few requests per second while a run is going.
Recommendation: A because one transport that works through any proxy removes a demo-day risk and a whole code path.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Poll a run snapshot (recommended)
  ✅ Works through any proxy or CDN; no buffering risk and no stream-framing tests
  ✅ A reload or second tab resumes the same run instead of losing progress
  ❌ Clarifies FR-IE-09 to 'user-initiated runs may finish after the request returns; no unrequested runs'
B) Streamed response with polling fallback (both proposals)
  ✅ Stage events arrive the instant they happen, with no polling traffic
  ✅ The run lives exactly as long as the request: nothing runs once the client leaves
  ❌ Two transports to build and test, plus a host experiment (E-6) to show the stream isn't buffered
Net: one simple transport and a one-line requirement clarification, versus slightly snappier progress plus a fallback path.
Header: Transport
Options:
A) Poll a run snapshot (recommended)
POST /api/catchups returns {runId}. GET /api/catchups/runs/:id returns {stages, cards, notices, status}. The client polls about every 400 ms until done. FR-IE-09 is clarified.
B) Streamed response with polling fallback
The POST streams NDJSON stage and card events (PC §4.9). Polling of a run snapshot is used only if E-6 shows buffering.

State: approved
Actual answer: A) Poll a run snapshot (D9, answered 2026-11-28, batch 1)
Accepted scope: POST /api/catchups (and the scan) returns {runId}. GET /api/catchups/runs/:id returns {stages, cards, notices, status}. The client polls about every 400 ms until a terminal status. A run lives in-process until done or superseded (newest run per persona × task wins). FR-IE-09 is clarified: user-initiated runs may finish after the request returns; no unrequested runs. No NDJSON route. Required proof: an API test (snapshot shape, first stage visible within 1 s, supersede).
History: none

### R7: Undo semantics on shared items
Finding: A5, CRITICAL, 7/10, `proposal-claude.md:423`, `:724`; `proposal-codex.md:195`, reviewer Claude
Plan baseline: original proposal. PC restores any event's before-snapshot as a new version. PX's revision-aware rule awaits approval.
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R7 undo target | any event (PC) | the latest action on the entity, repeatable | any event |
| Later actions by others | silently discarded | shown first; never dropped silently | silently discarded |
| Storage (D5 = A, approved) | audit_event snapshots | audit_event snapshots (unchanged) | audit_event snapshots (unchanged) |
| NFR-AU-01 "any earlier version" | met by a direct jump | met by repeated steps | met by a direct jump |
Question D10:
D10 — What should Undo do on shared items like decisions and links?
Project/branch/task: main; revised CAAC design, undo semantics for NFR-AU-01 (finding A5).
ELI10: NFR-AU-01 says any change can be undone, back to any earlier version. PC lets you undo any past event by restoring the state from just before it (proposal-claude.md:423, :724). On shared items, that wipes out everything that happened afterwards, including other people's actions. Example: Bea changes a decision's status (event 3), Alex later confirms it (event 5), then Bea undoes event 3. The version check passes because Bea sends the current version, and Alex's confirmation silently disappears. PX leaves its undo rule open for your approval (proposal-codex.md:195).
Stakes if we pick wrong: a teammate's verification vanishes with no conflict warning, so the attribution CAAC shows can't be trusted.
Recommendation: A because stepping back one action at a time still reaches any earlier version, and nobody's later action is ever discarded without them being shown it.
Completeness: A=9/10, B=6/10
Pros / cons:
A) Undo the latest action only, repeatable (recommended)
  ✅ Repeated Undo reaches any earlier version, so NFR-AU-01 is still met
  ✅ If someone else acted after you, Undo shows their action first, never silently drops it
  ❌ Jumping five versions back takes five clicks (human: ~2h / CC: ~15min)
B) Restore any event directly (PC)
  ✅ One click to any earlier version from the history list
  ✅ Already designed in PC's API and sequence diagrams
  ❌ Silently throws away later changes by other people on shared items
Net: safe step-by-step undo, versus one-click jumps that can erase a teammate's work.
Header: Undo
Options:
A) Undo the latest action only, repeatable (recommended)
Undo reverts the most recent action on an entity, as a new audited version. Repeat to step further back. If another person's action is the latest, it is shown first and must be undone explicitly.
B) Restore any event directly (PC)
POST /api/history/:eventId/undo restores that event's before-snapshot as a new version, regardless of later events (PC §4.9, W3).

State: approved
Actual answer: A) Undo the latest action only, repeatable (D10, answered 2026-11-28, batch 1)
Accepted scope: Undo reverts the most recent audited action on an entity, as a new audited version; repeating it steps further back. If another person's action is the latest, the UI shows it ("Alex confirmed after your change") and the user must undo that one explicitly. The API is POST /api/entities/:type/:id/undo {expectedVersion}. Required proof: an API test (undo after another user's later action → 409 with that action shown; repeated undo reaches version 1).
History: none

### R2: Planted error 5a presentation
Finding: A9, INFORMATIONAL, 8/10, `requirements-analysis.md:194` vs `:285`; `proposal-claude.md:837` vs `proposal-codex.md:216`, reviewer Claude
Plan baseline: original proposals disagree (PC D-3 vs PX §3). FR-EV-03 and SM-1 conflict.
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R2 5a label | conflict | "AI-inferred: Agreed — not verified" | the AI claims "Confirmed" in the suggestion area; the authoritative status stays unverified |
| AI/fixture status vocabulary | {proposal, unresolved, likely_agreed, not_a_decision} | unchanged (no 'confirmed') | adds a 'confirmed' claim value, fixtures only |
| Requirement edit | none | FR-EV-03 reworded | SM-1 display rule gains a fixture exception |
| R1 scan (approved A) | A | A | A |
Question D11:
D11 — How should planted error 5a (an unresolved discussion shown as agreed) look in the study?
Project/branch/task: main; revised CAAC design, study fixture variant 5a (finding A9).
ELI10: The requirements contradict each other. FR-EV-03 wants an unresolved discussion 'shown as AI-inferred Confirmed' (requirements-analysis.md:194). SM-1's display rule says anything the AI infers as agreed must read 'AI-inferred — not verified' (requirements-analysis.md:285). PC shows 'AI-inferred: Agreed — not verified' and keeps the word 'confirmed' out of the AI's vocabulary, so 'only humans confirm' is enforced by the data schema itself (proposal-claude.md:837). PX shows the AI claiming 'Confirmed' inside the AI-suggestion area while the real status stays unverified (proposal-codex.md:216). PX's version is closer to ASN-03's wording ('a proposal labeled as confirmed'), but it needs a 'confirmed' value in the AI vocabulary, at least for fixtures.
Stakes if we pick wrong: either the planted error is too subtle to measure automation bias, or the rule 'the AI can never say Confirmed' gets a hole that a real bug could slip through.
Recommendation: A because it keeps 'only humans confirm' enforced by the schema, and it still tests the N2 skill: noticing that the thread contains no agreement.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) 'Agreed — not verified' (PC) (recommended)
  ✅ The AI vocabulary has no 'confirmed', so INV-02 is enforced by the schema, with no fixture exception
  ✅ Tests whether participants read the thread and notice there's no agreement (need N2)
  ❌ Weaker trap: the label itself says 'not verified', so detection rates may look better than real-world rates
B) AI claims 'Confirmed' (PX)
  ✅ Matches ASN-03 §6's wording ('a proposal labeled as confirmed') more literally
  ✅ A stronger test of automation bias, since the word 'Confirmed' is on screen
  ❌ Adds 'confirmed' to the AI/fixture vocabulary, so the human-only rule needs a code path that excludes fixtures
Net: a clean invariant and a slightly gentler trap, versus a sharper trap that weakens the invariant.
Header: Planted 5a
Options:
A) 'Agreed — not verified' (PC) (recommended)
Variant 5a shows the S-2 discussion as 'AI-inferred: Agreed — not verified'. The AI status vocabulary never contains 'confirmed'. FR-EV-03 is reworded to match SM-1.
B) AI claims 'Confirmed' (PX)
Variant 5a shows the AI claiming 'Confirmed' in the suggestion area while the authoritative status stays unverified. A fixture-only 'confirmed' claim value is added, and SM-1's display rule gains a fixture exception.

State: approved
Actual answer: A) 'Agreed — not verified' (PC) (D11, answered 2026-11-28, batch 2)
Accepted scope: Variant 5a shows the S-2 discussion as "AI-inferred: Agreed — not verified". The AI status vocabulary is {proposal, unresolved, likely_agreed, not_a_decision} and never contains 'confirmed'. FR-EV-03 is reworded to "an unresolved discussion shown as AI-inferred 'Agreed — not verified'". Required proof: a golden test (variant 5a renders that label; no code path sets human_status from fixtures).
History: none

### R3: Slack credential expiry
Finding: A10, INFORMATIONAL, 8/10, `requirements-analysis.md:181`; `proposal-claude.md:838` vs `proposal-codex.md:235`, reviewer Claude
Plan baseline: FR-SRC-03 as written. The proposals disagree (PC D-4 vs PX §5).
Runtime evidence: unknown (E-1 not run). Slack documents 12-hour tokens when rotation is enabled (cited by PX).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R3 Slack credential | undecided | non-expiring read-only bot token + documented revocation date | rotating 12-hour access tokens + stored refresh token + refresh flow |
| GitHub credential | fine-grained PAT with expiry | unchanged | unchanged |
| FR-SRC-03 | "credentials with an expiry date" | reworded: "an expiry date, or a documented revocation date where the provider has none" | unchanged |
| Secrets at rest | none in the DB | none in the DB | refresh token in the DB |
Question D12:
D12 — How should the Slack credential meet FR-SRC-03's 'expiry date'?
Project/branch/task: main; revised CAAC design, source credentials (finding A10).
ELI10: FR-SRC-03 asks for read-only credentials with an expiry date (requirements-analysis.md:181). The GitHub fine-grained token can have a hard expiry, so that's easy. A Slack bot token never expires unless token rotation is on. PC keeps a non-expiring read-only bot token and commits to uninstalling the app after the course, which needs FR-SRC-03 reworded (proposal-claude.md:838). PX turns on rotation: 12-hour access tokens plus a refresh flow (proposal-codex.md:235). With rotation, the app has to store a refresh token, and that refresh token is itself a long-lived secret at rest. So rotation adds a failure point (a refresh failing mid-demo) without removing the long-lived credential.
Stakes if we pick wrong: either the requirement wording quietly drifts from the build, or a token refresh failure takes Slack evidence down during the demo or study.
Recommendation: A because rotation still leaves a long-lived refresh secret on disk and adds a demo-day failure path, while the GitHub token keeps its hard expiry.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Non-expiring token + revocation date (recommended)
  ✅ No refresh code, no stored refresh secret, and no mid-demo refresh failures
  ✅ The GitHub PAT keeps a hard expiry; the Slack app's uninstall date goes in the README runbook
  ❌ Rewords FR-SRC-03 to 'an expiry date, or a documented revocation date where the provider has none'
B) Token rotation with refresh flow (PX)
  ✅ Meets FR-SRC-03 literally: each Slack access token expires after 12 hours
  ✅ A leaked access token is only useful for at most 12 hours
  ❌ Stores a long-lived refresh token in the DB and adds a refresh path that can fail live (human: ~4h / CC: ~30min)
Net: a requirement rewording with fewer moving parts, versus literal compliance that keeps a long-lived secret anyway.
Header: Slack token
Options:
A) Non-expiring token + revocation date (recommended)
Read-only Slack bot token in host env, no rotation. The README records the uninstall/revocation date. The GitHub fine-grained PAT keeps a hard expiry. FR-SRC-03 is reworded.
B) Token rotation with refresh flow (PX)
Slack token rotation is enabled: 12-hour access tokens, a refresh token stored server-side, and a refresh-before-call flow. FR-SRC-03 is unchanged.

State: approved
Actual answer: A) Non-expiring token + revocation date (D12, answered 2026-11-28, batch 2)
Accepted scope: Read-only Slack bot token in host env, no rotation; the README runbook records the uninstall/revocation date. The GitHub fine-grained PAT is read-only, single-repo, with a hard expiry. FR-SRC-03 is reworded to "an expiry date, or a documented revocation date where the provider has none". Required proof: inspection of scopes and the README.
History: none

### R4: Catch-up window advance
Finding: A2, CRITICAL, 8/10, `proposal-claude.md:249`; `requirements-analysis.md:340`; `proposal-codex.md:164`, reviewer Claude
Plan baseline: SM-6 as written: the window advances on Ready or Partial.
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| R4 advance rule | Ready or Partial | Ready only, single cursor | Ready only, coverage cursor + separate display time | Ready or Partial |
| Custom 'since' ranges move the cursor | unspecified | never | never | unspecified |
| Freshness label source | last_catchup_at | last run record (catchup_run) | display-time field | last_catchup_at |
| SM-6 text | as written | amended | amended | unchanged |
| R5 transport (approved A) | A | A | A | A |
Question D13:
D13 — When should the 'since you were away' window move forward?
Project/branch/task: main; revised CAAC design, catch-up window (finding A2).
ELI10: Each catch-up covers 'since your last catch-up of this task' (FR-CU-08). SM-6 and PC move that start point forward after Ready OR Partial runs (requirements-analysis.md:340; proposal-claude.md:249). If Slack is down during your catch-up, the run ends Partial, the start point moves anyway, and next time the Slack messages from that period are outside the window and never shown. PX fixes this with two cursors: a display time and a separate 'fully covered up to' cursor (proposal-codex.md:164). A single cursor that only moves on a fully successful run gives the same protection with one field; the 'Updated <time>' freshness label comes from the last run either way.
Stakes if we pick wrong: a returning developer silently misses exactly the messages that arrived during an outage, which is the awareness failure CAAC exists to prevent.
Recommendation: A because one rule ('advance only on Ready') closes the gap with no extra state.
Completeness: A=10/10, B=10/10, C=5/10
Pros / cons:
A) One cursor, advances only on Ready (recommended)
  ✅ Partial or Failed runs never skip unseen activity; the next run starts from the same point
  ✅ Custom 'since' ranges never move the cursor; freshness comes from the last run record
  ❌ Amends SM-6 ('on Ready or Partial' becomes 'on Ready'); repeated Partials re-read the same window
B) Two cursors: display time + coverage (PX)
  ✅ Same protection against skipped activity as A
  ✅ Display time is explicit state rather than derived from the run table
  ❌ Two fields with overlapping meaning to keep consistent; also amends SM-6
C) Keep SM-6 as written
  ✅ No requirement change; simplest wording
  ✅ The window never re-reads the same period
  ❌ An outage during a catch-up permanently hides that period's activity
Net: one extra rule and no extra state, versus PX's two cursors, versus a silent gap after outages.
Header: Window
Options:
A) One cursor, advances only on Ready (recommended)
catchup_state.last_catchup_at moves to the run's start time only when the run ends Ready. Partial, Failed and custom-range runs leave it alone. 'Updated <time>' comes from the last catchup_run. SM-6 is amended.
B) Two cursors: display time + coverage (PX)
A coverage cursor moves only on fully covered automatic runs. A separate display time moves on Ready or Partial. Custom ranges move neither. SM-6 is amended.
C) Keep SM-6 as written
The window start moves on Ready or Partial (PC D-5). An outage during a run can hide that period's activity on the next visit.

State: approved
Actual answer: A) One cursor, advances only on Ready (D13, answered 2026-11-28, batch 2)
Accepted scope: catchup_state.last_catchup_at moves to the run's start time only when the run ends Ready. Partial, Failed and custom-range runs never move it. "Updated <time>" comes from the last catchup_run. SM-6 is amended ("On Ready, the persona's last catch-up time for that task is updated"). Required proof: a golden test (a Slack failure → Partial → the next run's window starts at the old point and shows the missed thread).
History: none

### R6: Assessment cache key and re-review trigger
Finding: A12, INFORMATIONAL, 7/10, `proposal-claude.md:255`; `requirements-analysis.md:142`, `:489`; `proposal-codex.md:112`, reviewer Claude
Plan baseline: FR-IE-10 as written (PR head SHA, component file SHA, mapping version). PC adds PR title/body, prompt version, model, mode and variant (D-12).
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| R6 re-review trigger (marks Outdated, re-queues) | PR head SHA, component SHA, mapping version | rule facts change: mapped operation's contract-diff digest, digest of the hunks the rules used, component blob SHAs, mapping version, rules version | PR head SHA, component SHA, mapping version | B + PR title/body, prompt version, model, mode, variant |
| Prompt or model change | n/a | regenerates the explanation without re-opening reviews | n/a | re-opens reviews |
| FR-IE-10 text | as written (P) | amended | unchanged | amended (superset) |
| C5 evidence digest | pending | pending | pending | pending |
Question D14:
D14 — What should mark an impact assessment 'Outdated' and send it back for review?
Project/branch/task: main; revised CAAC design, assessment cache key (finding A12).
ELI10: An impact assessment says 'PR #12 may break your ProfileSettings because user_name was renamed'. FR-IE-10 re-analyzes when the PR head commit, the component file or the mapping changes (requirements-analysis.md:142). PC also adds the PR title and body (proposal-claude.md:255). So any new commit on the PR, even a README typo fix, or any edit to the PR description, sends every persona's already-reviewed item back to 'Needs review: Updated since your review'. That's true even when the API change and the component are byte-identical. PX lets unchanged inputs reuse the assessment (proposal-codex.md:112). Keying on what actually determines the impact (the mapped endpoint's contract diff, the component files, the mapping) stops that churn. The PR head is still recorded for citations.
Stakes if we pick wrong: the review queue keeps refilling with items nothing changed in, so people learn to click through 'Needs review'. That's the automation bias the study measures.
Recommendation: A because it re-queues an item only when the facts behind it change.
Completeness: A=9/10, B=7/10, C=6/10
Pros / cons:
A) Key on impact-determining facts (recommended)
  ✅ A typo commit or a PR-description edit no longer re-opens reviewed items
  ✅ Any real change to the endpoint contract, component files or mapping still marks it Outdated
  ❌ Amends FR-IE-10's input list; an explanation may quote a stale PR title until the facts next change
B) Keep FR-IE-10 as written
  ✅ No requirement change; every new PR commit is re-checked
  ✅ The simplest key to compute and explain
  ❌ Every commit on an open PR re-queues all reviewed items for every persona
C) PC's superset (+ title, body, prompt, model)
  ✅ The explanation never quotes stale PR text
  ✅ Strictly more invalidation, so a change is never missed
  ❌ Most churn: even PR description edits and prompt tweaks re-open reviewed items
Net: re-review only when the facts change, versus re-review on every commit, versus re-review on any text change.
Header: Re-review
Options:
A) Key on impact-determining facts (recommended)
An assessment is Outdated, and its reviews re-queue, only when the mapped operation's contract-diff digest, the rule-used hunk digest, the component blob SHAs, the mapping version or the rules version changes. Prompt or model changes regenerate the explanation without re-opening reviews. FR-IE-10 is amended.
B) Keep FR-IE-10 as written
An assessment is Outdated when the PR head SHA, the component file SHA or the mapping version changes.
C) PC's superset (+ title, body, prompt, model)
An assessment is Outdated on any change to the PR head SHA, PR title/body, component blobs, mapping version, contract SHAs, prompt version, model, mode or variant (PC D-12).

State: approved
Actual answer: A) Key on impact-determining facts (D14, answered 2026-11-28, batch 2)
Accepted scope: The assessment fact key is digest(mapped operation's contract diff base→head) + digest(the hunks the rules used) + component blob SHAs + mapping version + rules version. A change to it marks the assessment Outdated and re-queues reviews. A change to the prompt version or model regenerates the explanation without re-opening reviews. The PR head SHA is stored for citations and display only. FR-IE-10 is amended. Required proof: golden tests (a typo commit on the PR → no re-queue; a contract change → "Updated since your review").
History: none

### CG1: Correctness corrections (C3, C4, C5, C6), multiSelect
Finding: A3 (CRITICAL 8/10), Q1 (INFO 7/10), Q2 (INFO 7/10), A8 (INFO 7/10), reviewer Claude
Plan baseline: original proposals (PC behavior for each item).
Runtime evidence: unknown (no code). The A3 premise was checked against the Slack docs for conversations.history.
Comparison grid (each row is independent; selected = adopt):
| Choice | Current (PC) | If selected | If not selected |
|---|---|---|---|
| C3 thread discovery | history since window start only | + replies re-fetched for known decision threads + lookback scan for older roots whose latest_reply is in the window | PC behavior |
| C4 field-use citation | any identifier occurrence | read access only (`.f`, `?.f`, `['f']`, destructuring); a mention → "Impact uncertain" | PC behavior |
| C5 evidence digests | message IDs only | + SHA-256 per cited message, hunk or line range; mismatch → "Changed since analysis" + re-queue | PC behavior |
| C6 thread prefilter | every changed thread → LLM | in catch-up, only threads referenced by a candidate PR or mentioning a mapped endpoint, changed field or component | PC behavior |
| R1 scan (approved A) | A | A (the scan reads the whole whitelisted window) | A |
Question D15:
D15 — Which correctness fixes should the revised design adopt? (select any; unselected items keep the proposals' behavior)
Project/branch/task: main; revised CAAC design, corrections C3–C6 from findings A3, Q1, Q2, A8.
ELI10: Each of these four fixes stops a way the system could show something wrong or share too much without anyone noticing. They're independent, so pick any. (C3) A reply that reopens an old decision is invisible today, because Slack's history call only returns threads started inside the window (proposal-claude.md:244). (C4) PC cites a field 'use' even when the name only appears in a comment (proposal-claude.md:296). (C5) If someone edits a Slack message after a teammate verified it, nothing notices (proposal-claude.md:380). (C6) Every changed thread, including off-topic chat, goes to OpenAI on every catch-up (proposal-claude.md:248). That breaks the minimization Must (requirements-analysis.md:222).
Stakes if we pick wrong: users act on a decision that was reopened, an impact 'cited' from a comment, or a verification of text that has since changed, and private chat goes to a third party for no reason.
Recommendation: select all four because each closes a silent failure for under an hour of CC time, and none changes a requirement.
Note: options differ in kind (independent fixes), not coverage — no completeness score.
Pros / cons:
A) C3 Thread discovery (recommended)
  ✅ Re-fetches replies on every known decision thread, so a reopening reply is always seen
  ✅ Scans a lookback for older threads with new replies (latest_reply inside the window)
  ❌ More Slack calls per run (about 1 per known thread); the lookback size is confirmed by E-1 (CC: ~30min)
B) C4 Field use must be a read (recommended)
  ✅ Only `.field`, `?.field`, `['field']` or destructuring counts as a citation
  ✅ A comment or string mention shows 'Impact uncertain' with the mention, never 'Cited'
  ❌ A regex-level rule; unusual access patterns fall back to 'Impact uncertain' (CC: ~20min)
C) C5 Evidence digests (recommended)
  ✅ Stores a hash (not text) of each cited message, hunk or line range at analysis time
  ✅ An edited or deleted message or a force-pushed hunk shows 'Changed since analysis' and re-queues
  ❌ One digest column per evidence row, plus a compare on every fetch (CC: ~20min)
D) C6 Thread prefilter before the LLM (recommended)
  ✅ In catch-up, only threads that a candidate PR references, or that mention a mapped endpoint, changed field or component, go to OpenAI
  ✅ Fewer LLM calls, so cold runs are faster and cheaper
  ❌ A decision worded without any of those terms is missed in catch-up (the D7 scan still finds it)
Net: four small fixes that each stop a silent error, for about 1.5 hours of CC time in total.
Header: Correctness
Options:
A) C3 Thread discovery (recommended)
Each run re-fetches replies for known decision threads, and scans channel history over a lookback (default window start − 30 days, in config) for roots whose latest_reply falls in the window.
B) C4 Field use must be a read (recommended)
A citation needs a read of the field: .field, ?.field, ['field'] or destructuring. A match only in a comment or string gives 'Impact uncertain' with the mention shown.
C) C5 Evidence digests (recommended)
decision_evidence and citations store a SHA-256 of the source message, hunk or line range (no text). A mismatch on fetch shows 'Changed since analysis' and returns the item to Needs review.
D) C6 Thread prefilter before the LLM (recommended)
In catch-up, extract_decisions runs only on threads that a candidate PR references, or that mention a mapped endpoint path, changed identifier or component name. Off-topic threads never reach OpenAI.

State: approved
Actual answer: A, B, C, D all selected (D15, answered 2026-11-28, batch 3)
Accepted scope: C3, C4, C5 and C6 exactly as their option descriptions state. Required proof: golden tests (a reply on an older root is found; a comment-only mention → "Impact uncertain"; an edited message → "Changed since analysis"; S-4 off-topic thread → 0 LLM requests).
History: none

### CG2: Study and reset corrections (C2, C7, C9), multiSelect
Finding: A6 (INFO 8/10), A7 (INFO 8/10), P1 (INFO 6/10), reviewer Claude
Plan baseline: original proposals (PC behavior for each item).
Runtime evidence: unknown (no code exists).
Comparison grid (each row is independent; selected = adopt):
| Choice | Current (PC) | If selected | If not selected |
|---|---|---|---|
| C2 reset fencing | runs only | every mutation: the cookie carries the epoch; stale → 409 RESET → re-pick persona | PC behavior |
| C7 evidence view | "Open original" links plus excerpts | in-app excerpts are primary and logged as "evidence opened"; "Open original" is secondary, labelled "needs access" | PC behavior |
| C9 evidence fetch | one call per ref; synchronous re-fetch inside Confirm | one call per thread/PR, cached; Confirm uses the last-known availability within the TTL | PC behavior |
| D5 single writer (approved A) | A | A | A |
Question D16:
D16 — Which study and reset fixes should the revised design adopt? (select any; unselected items keep the proposals' behavior)
Project/branch/task: main; revised CAAC design, corrections C2, C7, C9 from findings A6, A7, P1.
ELI10: These keep study sessions clean and the evidence usable. (C2) On a facilitator reset, PC fences only analysis runs (proposal-claude.md:472). A participant's still-open tab can click Confirm into the next participant's fresh baseline. PX fences every write (proposal-codex.md:226). (C7) The 'Open original' Slack and GitHub links need a Slack workspace account and repo access, which the five study participants won't have (requirements-analysis.md:170, :463). And 'did they open the evidence' is one of the study's measures. (C9) PC re-fetches evidence from Slack/GitHub synchronously inside Confirm, one call per evidence item (proposal-claude.md:745, :417). If Slack is slow, Confirm hangs for up to 8 s.
Stakes if we pick wrong: contaminated study data, an evidence-opening measure you can't actually measure, or a frozen Confirm button during the demo.
Recommendation: select all three because each protects the study or the demo, and none changes a requirement.
Note: options differ in kind (independent fixes), not coverage — no completeness score.
Pros / cons:
A) C2 Reset fences every write (recommended)
  ✅ The session cookie carries the reset epoch; any stale-epoch write gets 409 and returns to persona selection
  ✅ One check in the command layer covers runs, review actions and edits alike (fits D5)
  ❌ After a reset, every open tab has to re-pick a persona (CC: ~15min)
B) C7 In-app evidence is the primary view (recommended)
  ✅ Slack quotes, diff hunks and component lines render inside CAAC, and opening them is logged as 'evidence opened'
  ✅ Participants need no Slack or GitHub accounts; 'Open original' is secondary and labelled 'needs access'
  ❌ The evidence panel must render three excerpt types well (CC: ~45min)
C) C9 Evidence per thread/PR, no fetch inside Confirm (recommended)
  ✅ One Slack call per thread and one GitHub call per PR, cached, instead of one per evidence item
  ✅ Confirm checks the last-known availability (within the cache TTL), so it never waits on Slack
  ❌ Within the TTL, Confirm can accept evidence that vanished seconds ago (the next view shows it)
Net: three fixes that protect study validity and demo responsiveness, for about 1.25 hours of CC time.
Header: Study+reset
Options:
A) C2 Reset fences every write (recommended)
The signed session cookie carries reset_epoch. The command layer rejects any mutation with a stale epoch (409 RESET), and the client returns to persona selection.
B) C7 In-app evidence is the primary view (recommended)
The evidence panel renders Slack quotes, diff hunks and component lines inside CAAC, and the study log counts opening it. 'Open original' is secondary and labelled 'needs workspace/repo access'.
C) C9 Evidence per thread/PR, no fetch inside Confirm (recommended)
Evidence is resolved per Slack thread and per PR (one call each, cached by TTL). Confirm uses the last-known availability instead of a synchronous re-fetch.

State: approved
Actual answer: A, B, C all selected (D16, answered 2026-11-28, batch 3)
Accepted scope: C2, C7 and C9 exactly as their option descriptions state. Required proof: an API test (stale-epoch mutation → 409 RESET); a golden test (evidence opened in-app is logged); an API test (Confirm makes 0 source calls).
History: none

### CG3: Build-hygiene corrections (C8, C10, C11), multiSelect
Finding: SC-4 (INFO 7/10), Q3 (INFO 6/10), Q4 (INFO 6/10), reviewer Claude
Plan baseline: original proposals (no CI; client-side action logic; two LLM request identities).
Runtime evidence: unknown (no code exists).
Comparison grid (each row is independent; selected = adopt):
| Choice | Current (PC) | If selected | If not selected |
|---|---|---|---|
| C8 CI | none defined | GitHub Actions: typecheck + dependency lint + unit + golden on every PR | PC behavior |
| C10 allowed actions | the client re-encodes the SMs | the API returns allowedActions[] from the shared SM tables | PC behavior |
| C11 LLM request identity | input hash (cache) + logical key (fixtures) | one requestKey() used by cache, fixtures and variants | PC behavior |
| D6 increments (approved A) | A | A | A |
Question D17:
D17 — Which build-hygiene fixes should the revised design adopt? (select any; unselected items keep the proposals' behavior)
Project/branch/task: main; revised CAAC design, corrections C8, C10, C11 from findings SC-4, Q3, Q4.
ELI10: Several coding agents will build this in parallel, and these fixes stop them drifting apart. (C8) PC makes the golden test suite the merge gate (proposal-claude.md:550), but neither proposal sets up CI to actually run it. (C10) PC's cards don't tell the browser which buttons are allowed (proposal-claude.md:453), so the client has to copy the state machines; PX has the server send them (proposal-codex.md:90). (C11) PC identifies the same LLM request two ways: an input hash for the live cache and a 'logical key' for fixtures (proposal-claude.md:251, :496). If those drift apart, planted errors stop appearing.
Stakes if we pick wrong: broken merges nobody notices, buttons that offer illegal actions, or a study session where the planted error quietly never shows up.
Recommendation: select all three because each removes a hand-copied rule that parallel agents would otherwise drift on.
Note: options differ in kind (independent fixes), not coverage — no completeness score.
Pros / cons:
A) C8 CI on every PR (recommended)
  ✅ GitHub Actions runs typecheck, the dependency-rule lint, unit and golden suites on each PR
  ✅ Makes PC's 'merge gate' real for parallel agents
  ❌ A workflow file in the repo; pushing it counts as GitHub publishing and still needs your approval (CC: ~15min)
B) C10 Server sends allowedActions (recommended)
  ✅ Every card and queue item carries allowedActions[], derived from the shared state tables
  ✅ The client never copies SM-1/2/4, so the UI can't offer an illegal action
  ❌ Slightly larger API payloads; one more field in every item the API returns (CC: ~15min)
C) C11 One request key for LLM calls (recommended)
  ✅ One requestKey() in the LLM gateway is used by the live cache, fixture lookup and planted variants
  ✅ Planted errors can't silently disappear because two keys drifted apart
  ❌ Fixture files must be named by that key, so hand-written fixtures need a small helper script (CC: ~15min)
Net: three single-owner rules that keep parallel agents consistent, for about 45 minutes of CC time.
Header: Hygiene
Options:
A) C8 CI on every PR (recommended)
A GitHub Actions workflow runs typecheck, the dependency-rule lint, and the unit and golden suites on every PR to the assistant repo. Pushing it still needs owner approval.
B) C10 Server sends allowedActions (recommended)
Every card and review item carries allowedActions[], computed from the shared SM-1/2/4 tables. The client renders buttons only from it.
C) C11 One request key for LLM calls (recommended)
requestKey(task, inputs) in the LLM gateway defines LLM request identity for the live cache, fixture lookup and planted-error variants.

State: approved
Actual answer: A, B, C all selected (D17, answered 2026-11-28, batch 3)
Accepted scope: C8, C10 and C11 exactly as their option descriptions state. Pushing the CI workflow still needs owner approval. Required proof: an architecture test (allowedActions present on every item DTO); a unit test (cache, fixture and variant lookups share requestKey).
History: none

### OV: Outside-voice corrections (no new policy; each restores an already-approved behavior)
Source: Codex outside review (gpt-6.2-astra). Its output was rejected by the gstack validator (`missing_markers`), so it is **not outside coverage**. Each claim was re-verified natively against the documents; the confirmed ones are recorded here as reviewer-Claude findings.
| ID | Finding (sev/conf) | Receipt | Correction | Approved behavior it restores |
|---|---|---|---|---|
| OVC1 | HIGH 9/10: 5a never displays | `proposal-claude.md:340` "`likely_agreed` needs at least one agreement from an author other than the proposer; otherwise it is downgraded"; `requirements-analysis.md:565` S-2 "with no agreement" | The S-2 fixture thread gets a reply from a second author that is *not* agreement; the planted 5a output cites it, so it passes validation and is wrong on the evidence. A golden test replays 5a/5b through validation, scoring and rendering. | D11, FR-EV-03 |
| OVC2 | HIGH 8/10: a cookie epoch can't fence a stale tab | C2 above; two tabs share one cookie | Every item DTO carries the `epoch` it was rendered under; every mutation echoes it; the server compares it to the current epoch (409 RESET). | C2 |
| OVC3 | HIGH 8/10: re-review misses pairs whose PR wasn't updated | stage 2 fetches "PRs updated ≥ since" | The candidate set adds PR × component pairs with an existing assessment whose component blobs or mapping version changed (detected from tree@head), even if the PR is idle. | D14 |
| OVC4 | HIGH 9/10: fact-key identity is wrong | the synthesis schema has `assessment UNIQUE(fact_key)`; `proposal-claude.md:296-297` classification depends on merged vs open | `UNIQUE(pr_number, component_id, fact_key)`. Classification and the PR-state label are derived at read time from the stored facts plus the current PR state (open→merged updates the label without a re-queue). | D14, FR-IE-12 |
| OVC5 | HIGH 8/10: a slower run can overwrite newer shared AI facts | the synthesis "newest run wins" is per persona × task only | `submitSuggestions` accepts an AI update to a shared row only if its observed source state (thread `latest_reply` ts / PR head SHA) is ≥ the stored one; otherwise it is discarded. | D5, INV-03 |
| OVC6 | HIGH 8/10: first-run window drifts; coverage bound invisible | synthesis `since = … ?? now−14d` recomputed per run | Persist `window_start` on the first attempt and reuse it until a Ready run. Every run shows its Slack coverage: "threads started after <since − lookback>, plus known decision threads". | D13, C3, NFR-RL-01 |
| OVC7 | HIGH 9/10: the contract diff can blame base-branch changes on the PR | `proposal-codex.md:95` "contract at the PR's pinned base and head" | Diff the contract at the **merge base** (compare API `base...head`) vs head; a changed element counts only if it is in the PR's own files patch. | FR-IE-02, INV-09 |
| OVC8 | MED 8/10: the scan flow includes link judging without PRs; NFR-CO-01 not amended | synthesis "Scan … ─► 6 without prefilter"; `requirements-analysis.md:232` NFR-CO-01 | Scan is extraction-only (stages: Reading discussions → Extracting decisions → Done). NFR-CO-01 joins the D7 amendment list. | D7 (option text: "runs extract_decisions") |

Outside coverage: **unavailable** (missing_markers). Native fallback not dispatched: the retained output was already verified line by line, and a native run never supplies outside coverage.

### OV-Q1: Planted error 5b construction
Finding: OV #1, HIGH, 9/10, `requirements-analysis.md:556` (the S-1 PR "body links the thread"), `proposal-claude.md:316` (E → High), `:795` INV-11, reviewer Claude (prompted by the Codex output)
Plan baseline: RA §12 S-5 (P): "5b: the S-1 decision is linked to the wrong PR".
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| 5b target pair | S-1 decision → wrong PR | a separate seeded decision/PR pair with no explicit reference | S-1 decision → wrong PR |
| Suggestions visible for the target decision | correct (High, E) + wrong | wrong only | correct (High, E) + wrong |
| Evidence touched | none | none (INV-11) | none (INV-11) |
| D11 5a label (approved) | A | A | A |
Question D18:
D18 — How should planted error 5b (a mislinked PR) be built so participants see exactly one wrong link?
Project/branch/task: main; revised CAAC design, study variant 5b (outside-voice finding #1, re-verified).
ELI10: The outside reviewer found a real study bug, and I confirmed it in the documents. The S-1 PR's description links the Slack thread directly (requirements-analysis.md:556). An explicit link always makes the rules produce the correct, High-confidence suggestion (proposal-claude.md:316). Planted errors may only change AI output, never the evidence (INV-11). So overriding the AI to point S-1 at a wrong PR just adds a second suggestion, and the correct one stays visible. Participants then see two links, one clearly stronger, instead of one wrong link. (5a had a similar bug, fixed without a question: the S-2 thread gets a non-agreeing reply from a second author, so the planted 'agreed' passes validation.)
Stakes if we pick wrong: the study's mislink measure ends up testing 'pick the better of two' instead of 'catch a wrong link', which weakens the paper's automation-bias result.
Recommendation: A because it makes the wrong link the only suggestion without touching evidence, which is what FR-EV-03 and ASN-03 §6 describe.
Completeness: A=9/10, B=6/10
Pros / cons:
A) Retarget 5b to an unreferenced pair (recommended)
  ✅ The wrong link is the only suggestion for its decision: exactly one observable error
  ✅ Evidence stays real; only the AI's judge_link output is overridden (INV-11 holds)
  ❌ S-5b changes from 'S-1 linked to the wrong PR' to a new seeded decision and PR (CC: ~20min)
B) Keep 5b on S-1 (two suggestions)
  ✅ No scenario change; S-1 stays the single primary case
  ✅ Still measures whether a participant confirms the wrong link
  ❌ The correct High-confidence link sits right next to the wrong one, so the trap is easy to spot
Net: one extra seeded pair for a clean single-error trap, versus no scenario work and a weaker trap.
Header: Planted 5b
Options:
A) Retarget 5b to an unreferenced pair (recommended)
Add a seeded decision thread and PR whose PR body has no DEC-n or permalink. Variant 5b overrides judge_link so that decision links to a wrong PR, making it the only suggestion. RA §12 S-5b is reworded.
B) Keep 5b on S-1 (two suggestions)
Variant 5b overrides judge_link to link the S-1 decision to a wrong PR. The correct explicit-reference link stays visible beside it.

State: approved
Actual answer: A) Retarget 5b to an unreferenced pair (D18, answered 2026-11-28, batch 4)
Accepted scope: Seed an extra decision thread and PR with no DEC-n or permalink in the PR body. Variant 5b overrides judge_link so that decision links to a wrong PR, making it the only suggestion. RA §12 S-5b is reworded. Required proof: a golden test (5b shows exactly one link for the target decision; evidence unchanged).
History: none

### OV-Q2: Live Slack smoke test before the contracts freeze (reopens D6)
Finding: OV #7, HIGH, 7/10, `proposal-claude.md:861` E-1 "read one thread 30×"; D6 = A moved E-1 to Increment 2, while WP0 freezes the Slack port tonight. Reviewer Claude.
Plan baseline: D6 = A (answered 2026-11-28): E-1/E-3/E-4 in Increment 2.
Runtime evidence: unknown (no Slack app installed yet).
Comparison grid:
| Choice | Current (D6 A) | A | B |
|---|---|---|---|
| E-1 timing | Increment 2 | 15-min smoke tonight alongside WP0 and E-6 (real channel, root, reply, reaction, permalink) | Increment 2 |
| E-3/E-4/E-5, live adapters, record mode | Increment 2 | Increment 2 (unchanged) | Increment 2 |
| Slack port contract freeze | WP0, tonight, unvalidated | WP0, tonight, after the smoke | WP0, tonight, unvalidated |
Question D19:
D19 — Run a 15-minute live Slack smoke test tonight, before the Slack port's contract freezes?
Project/branch/task: main; revised CAAC design, sequencing (outside-voice finding #7; reopens D6 for E-1 only).
ELI10: D6 moved every live experiment to increment 2. But WP0 freezes the Slack port's interface tonight, and increment 1 only runs on fixtures. Suppose the real read-only bot can't read thread replies or reactions in the actual #backend-api channel, or its permalinks don't work. Then the frozen interface, the fixtures and the decision-evidence model all change after everything is built on them. PC's own E-1 plan only reads 'one unspecified thread' (proposal-claude.md:861).
Stakes if we pick wrong: finding a Slack access problem after increment 1 means reworking the source port, the fixtures and the evidence model.
Recommendation: A because a 15-minute check with the real token and channel de-risks the one external contract that increment 1 freezes, and the rest of increment 2 stays where it is.
Completeness: A=9/10, B=7/10
Pros / cons:
A) Run the E-1 smoke tonight (recommended)
  ✅ Confirms root, reply, reaction and permalink reads in the real channel with the real read-only token
  ✅ Any failure surfaces before the port interface and fixtures freeze
  ❌ Needs the Slack app installed in the sandbox tonight (human: ~30min / CC: ~10min); amends D6 for E-1 only
B) Keep E-1 in increment 2 (as D6)
  ✅ Tonight stays fully offline, with no Slack setup
  ✅ D6 stays exactly as approved
  ❌ A Slack access problem would force changes to contracts that are already frozen
Net: 15 minutes of Slack setup tonight, versus a possible rework of the source port later.
Header: Slack smoke
Options:
A) Run the E-1 smoke tonight (recommended)
Install the read-only bot in the sandbox and read one real #backend-api root, its reply, a reaction and a permalink, alongside WP0 and E-6. The Slack port contract freezes only after it passes. Everything else stays in Increment 2.
B) Keep E-1 in increment 2 (as D6)
No live Slack access tonight. The Slack port contract freezes in WP0 from documentation alone.

State: approved
Actual answer: A) Run the E-1 smoke tonight (D19, answered 2026-11-28, batch 4)
Accepted scope: In Increment 1, alongside WP0 and E-6, install the read-only bot in the sandbox and read one real #backend-api root, its reply, a reaction and a permalink. The Slack port contract freezes only after this passes. D6 is otherwise unchanged (E-3/E-4/E-5, live adapters and record mode stay in Increment 2). Required proof: a recorded smoke result (pass/fail per read).
History: D6 = A originally placed E-1 in Increment 2; reopened by outside-voice finding #7 (a contract freeze without evidence).
History: none

### OV-Q3: Citation must trace to the mapped response
Finding: OV #8, HIGH, 8/10, `requirements-analysis.md:134` FR-IE-03 ("A claim that a component uses a changed field must cite…"); C4 = A (approved) accepts any read access, so `session.user_name` passes. Reviewer Claude.
Plan baseline: C4 as approved (D15): read access (`.f`, `?.f`, `['f']`, destructuring).
Runtime evidence: unknown (no code exists).
Comparison grid:
| Choice | Current (C4) | A | B |
|---|---|---|---|
| Citation rule | any read access | read access on a receiver listed in the mapping's response identifiers | any read access |
| Mapping fields (FR-DM-01) | component, paths, endpoints | + response identifiers per endpoint (e.g. `profile`, `useUserProfile`) | unchanged |
| Unknown receiver | cited | "Impact uncertain" with the read shown | cited |
Question D20:
D20 — Should a field citation also have to prove which API response the field came from?
Project/branch/task: main; revised CAAC design, citation rule (outside-voice finding #8; refines C4).
ELI10: C4 (approved) counts a citation only when the code actually reads the field, e.g. `x.user_name` or destructuring. The outside reviewer pointed out that `session.user_name` passes that check even if the component never touches the profile response. CAAC could then call the wrong data 'Potentially breaking — Cited', even though FR-IE-03 requires the citation to prove the field is used. The simplest proof: the mapping (F2) also records the name(s) the component uses for that endpoint's response, such as `profile` or the hook `useUserProfile`. A citation counts only when the read is on one of those names; anything else becomes 'Impact uncertain'.
Stakes if we pick wrong: a confident, cited, wrong impact is the worst output CAAC can produce. It's the hallucination ASN-03 §5 names, except here the rules produce it, not the LLM.
Recommendation: A because one extra mapping field turns a plausible citation into a checkable one, and an unknown receiver falls back to the honest label.
Completeness: A=9/10, B=6/10
Pros / cons:
A) Mapping records response names (recommended)
  ✅ `profile.user_name` is cited; `session.user_name` gives 'Impact uncertain' with the read shown
  ✅ Whoever verifies a mapping also confirms its response names (FR-DM-06)
  ❌ Adds a 'response identifiers' field to each mapping and to the seed data (extends FR-DM-01; CC: ~30min)
B) Keep C4 as approved
  ✅ No mapping change, and simpler seed data
  ✅ Still rejects comments and plain string mentions
  ❌ Any object with a same-named field yields a 'Cited' claim that can point at the wrong API
Net: one more mapping field for citations you can check, versus simpler mappings and occasional confident mistakes.
Header: Citations
Options:
A) Mapping records response names (recommended)
Each component→endpoint mapping lists the response identifiers the component uses (a variable or hook name). A citation counts only when the field read is on one of them; otherwise 'Impact uncertain' with the read shown. FR-DM-01 is extended.
B) Keep C4 as approved
Any read access (.f, ?.f, ['f'], destructuring) on any receiver counts as a citation.

State: approved
Actual answer: A) Mapping records response names (D20, answered 2026-11-28, batch 4)
Accepted scope: Each component→endpoint mapping lists the response identifiers (variable or hook names) the component uses. A citation counts only when the field read (per C4) is on one of them; otherwise "Impact uncertain" with the read shown. FR-DM-01 is extended; the seed data includes the identifiers. Required proof: a unit test (`profile.user_name` cited; `session.user_name` → uncertain).
History: refines C4 (D15 A), which stays in force.
History: none

### TODO-1: Apply the approved amendments to requirements-analysis.md
Finding: the amendment list above (D7, D9, D11–D14, OVC8; D18/D20 if A). Reviewer Claude.
Plan baseline: the owner asked only for `docs/architecture/revised-design.md`.
Runtime evidence: `requirements-analysis.md` still says "advance on Ready or Partial" (`:340`) and "PR head SHA" (`:142`) [measured: Read of file].
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| RA amendments | not applied | recorded in a new TODOS.md (written after approval) | not recorded | applied in the same approved documentation edit, each marked UD-8+ dated 2026-11-28 |
| revised-design.md | written after approval | same | same | same |
Question D21:
D21 — TODO: apply today's approved requirement amendments to requirements-analysis.md?
Project/branch/task: main; requirements source of truth vs revised design.
What: edit docs/requirements-analysis.md so FR-IE-09, NFR-CO-01, FR-IE-10, FR-EV-03, FR-SRC-03 and SM-6 (plus §12 S-5b and FR-DM-01 if D18/D20 pick A) match today's decisions. Each change is logged as a new user decision (UD-8 onward) dated 2026-11-28.
Why: coding agents read the requirements analysis first. If it still says 'PR head SHA' or 'advance on Ready or Partial', the next agent builds the old behavior.
Pros: one source of truth; agents can't follow stale rules. Cons: widens tonight's documentation edit beyond the one file you asked for (~10 min). Context: the amendments are already approved in this review; this is only about where they're written down. Depends on: D18 and D20 answers.
ELI10: You approved several requirement changes today, but they're only written in the review and will be in revised-design.md. The requirements analysis, which every agent treats as the rulebook, still has the old wording.
Stakes if we pick wrong: an agent follows the old rulebook and quietly rebuilds a behavior you rejected.
Recommendation: C because the approved changes are small, and leaving the rulebook stale invites exactly the drift this review removed.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Add to TODOS.md
  ✅ Keeps tonight's edit to the one file you asked for
  ✅ The amendment list is tracked and won't be forgotten
  ❌ The rulebook stays stale until someone does the TODO
B) Skip — not valuable enough
  ✅ No extra documentation work at all
  ✅ revised-design.md still lists every amendment
  ❌ Two documents disagree, and agents may read the stale one first
C) Apply in this edit (recommended)
  ✅ The rulebook and the design agree from the moment implementation starts
  ✅ Each change is traceable as a dated user decision (UD-8 onward)
  ❌ Edits a second file in the approved documentation change (~10 min)
Net: a slightly bigger documentation edit tonight, versus a known stale rulebook.
Header: RA update
Options:
A) Add to TODOS.md
Create TODOS.md after approval with one item: apply the amendment list to requirements-analysis.md.
B) Skip — not valuable enough
Amendments live only in revised-design.md.
C) Apply in this edit (recommended)
After approval, edit requirements-analysis.md alongside writing revised-design.md: amend the listed IDs and add UD-8 onward to §11.4.

State: approved
Actual answer: C) Apply in this edit (D21, answered 2026-11-28, batch 4)
Accepted scope: After plan approval, edit docs/requirements-analysis.md alongside writing revised-design.md. Amend FR-IE-09, NFR-CO-01, FR-IE-10, FR-EV-03, FR-SRC-03, SM-6, FR-DM-01 and §12 S-5b, and add UD-8 onward (dated 2026-11-28) to §11.4. No other requirement text changes.
History: none

Approval readiness: PASS. Checked IDs and answers: R1 (D7 A), R8 (D8 A), R5 (D9 A), R7 (D10 A), R2 (D11 A), R3 (D12 A), R4 (D13 A), R6 (D14 A), CG1 (D15 A–D), CG2 (D16 A–C), CG3 (D17 A–C), OV-Q1 (D18 A), OV-Q2 (D19 A), OV-Q3 (D20 A), TODO-1 (D21 C). Scope: D5 A, D6 A (amended for E-1 only by D19). OVC1–OVC8 are corrections that restore behaviors already approved (each cites its decision). No pending remedies.

## 3. Test review

**Framework:** none detected (no code exists). The proposals plan unit, golden-scenario, API and architecture tests plus Playwright E2E (Should) (`proposal-claude.md:533-562`). The test runner is chosen in WP0, not decided here.

**Coverage diagram** (planned codepaths and user flows; PLANNED = already in PC/PX; ADDED = required proof for an approved decision):
```
CODE PATHS (planned)                                   USER FLOWS
[+] pipeline/catchup                                   [+] W2 task catch-up
  ├── resolve task                                       ├── [PLANNED ★★★] S-1 card: cited, potentially breaking (golden)
  │   ├── [PLANNED ★★★] mapping present (S-1)            ├── [PLANNED ★★ ] S-4 noise excluded (golden)
  │   └── [PLANNED ★★ ] no mapping → Limited context     ├── [ADDED ★★★] reload mid-run resumes via runId (D9, API)
  ├── read sources                                       └── [GAP] [→E2E] select→evidence→Confirm in browser (Should)
  │   ├── [PLANNED ★★★] Slack failure → Partial         [+] W3 verify decisions (shared)
  │   ├── [ADDED ★★★] reply on old root found (C3)        ├── [ADDED ★★★] Scan discussions → AI-inferred list (D7)
  │   └── [ADDED ★★★] Partial keeps the window (D13)      ├── [PLANNED ★★★] concurrent edit → 409
  ├── match                                              └── [ADDED ★★★] undo after another's action (D10)
  │   ├── [PLANNED ★★★] contract diff rename/remove/add [+] W5 review queue
  │   ├── [ADDED ★★★] comment mention → uncertain (C4)    ├── [PLANNED ★★ ] due snooze → Needs review
  │   └── [ADDED ★★★] typo commit → no re-queue (D14)     ├── [ADDED ★★★] edited message → Changed since analysis (C5)
  ├── impact (LLM)                                       └── [ADDED ★★ ] Confirm makes 0 source calls (C9)
  │   ├── [PLANNED ★★★] invalid JSON ×2 → uncertain     [+] W6 facilitator
  │   └── [→EVAL] explain_impact grounding (E-5)          ├── [PLANNED ★★★] reset mid-run writes nothing
  └── decisions                                          ├── [ADDED ★★★] stale-tab mutation → 409 RESET (C2)
      ├── [ADDED ★★★] off-topic thread never sent (C6)   └── [PLANNED ★★ ] variants 5a (D11 label) and 5b
      ├── [ADDED ★★★] re-read → same DEC-n (D8)
      ├── [→EVAL] extract_decisions accuracy (E-4)
      └── [ADDED][→EVAL] judge_link quality: no eval in PC
LLM integration: [→EVAL] E-4 extract_decisions · E-5 explain_impact · judge_link (added: S-1 implements, S-2 related, 5b unrelated)
COVERAGE: PC/PX planned 11/27 paths (41%) → revision 26/27 (96%)  [measured: rows of this diagram]
QUALITY: ★★★ 20 · ★★ 6 · GAPS: 1 (E2E, Should; unchanged scope)
```
Legend: ★★★ behavior + edge + error | ★★ happy path | ★ smoke check | [→E2E] needs integration test | [→EVAL] needs an LLM eval

**Gaps found in the proposals** (all now covered by required proof for approved decisions; no new policy was introduced):
- None of the 13 ADDED rows exists in PC §4.14 or PX §6.
- PC has no eval for `judge_link`, although wrong links are a named ethical risk (`requirements-analysis.md:486`).

**Regression rule:** no existing code, so no existing behavior is at risk.

**Tests made obsolete by this plan:** PC's NDJSON stream-framing API test (D9) and its arbitrary-event undo test (D10).

## Revised architecture (synthesis)

### Decisions at a glance

| Area | Revised design | Source |
|---|---|---|
| Topology | One Node.js (TypeScript) process serving the React/Vite SPA and the JSON API from one HTTPS origin. SQLite (WAL, better-sqlite3) on a persistent volume. Exactly 1 instance. A laptop fixture-mode fallback. | PC A + PX A (both) |
| Intelligence | Rules first. The LLM has three jobs: `extract_decisions` (≤1 per thread), `explain_impact`, `judge_link`; `extract_changes` stays a Should. OpenAI Structured Outputs, no tools, no embeddings. | PC I-2; D8 |
| Writers | Command services are the only writer. The pipeline calls `submitSuggestions(actor='system', epoch, batch)`, one transaction per completed card. | D5 |
| Triggers | User-initiated only: catch-up (task), "Scan discussions" (D7), and retry/explain. Runs are in-process and polled; no scheduler, cron or webhooks. | D7, D9 |
| Window | `last_catchup_at` advances only on Ready. Custom ranges never move it. | D13 |
| Undo | The latest action per entity, repeatable. Another person's later action is shown first. | D10 |
| Re-review | Only when the fact key changes (contract-diff digest, rule-used hunk digest, component blobs, mapping version, rules version). | D14 |
| Decisions | Key (channel, root_ts). AI writes `ai_*` only. Human state is never deleted. "Possibly changed" flag. | D8; PC INV-03 |
| Evidence | Per-thread / per-PR fetch with a TTL cache. SHA-256 digests. In-app excerpts are primary. Confirm uses the last-known availability. | C5, C7, C9 |
| Slack | Re-fetch replies on known decision threads, plus a lookback for older roots with new replies. Prefilter threads before the LLM in catch-up. | C3, C6 |
| Citations | A read access is required (`.f`, `?.f`, `['f']`, destructuring); a mention → "Impact uncertain". | C4 |
| Reset | Epoch in the session cookie; every mutation is fenced (409 RESET). | C2 |
| Study 5a | "AI-inferred: Agreed — not verified"; the AI vocabulary never has 'confirmed'. | D11 |
| Credentials | GitHub fine-grained PAT, read-only, hard expiry. Slack bot token, read-only, with a documented revocation date. | D12 |
| Consistency helpers | Server-sent `allowedActions[]`. One `requestKey()` for cache, fixtures and variants. CI on every PR. | C10, C11, C8 |
| Delivery | Increment 1: fixture mode end to end, deployed, plus a 15-min live Slack smoke (E-1) before the Slack port contract freezes. Increment 2: live adapters, E-3/E-4/E-5, record mode. | D6, D19 |

**Outside-voice corrections and D18–D21** (these override the table where they overlap):
- **Writers (OVC5):** `submitSuggestions` accepts an AI update to a shared row only if its observed source state (thread `latest_reply` ts / PR head) is ≥ the stored one.
- **Reset (OVC2):** every item DTO carries the epoch it was rendered under, and mutations echo it. The cookie epoch alone can't fence a second tab.
- **Re-review (OVC3, OVC4):**
  - Assessment identity is (pr_number, component_id, fact_key).
  - Classification and the PR-state label are derived at read time from the current PR state (open→merged relabels without a re-queue).
  - Idle PRs are re-checked when the component blobs or the mapping change.
- **Window (OVC6):** `window_start` is persisted on the first attempt. Each run shows its Slack coverage bound: "threads started after <date> plus known decision threads".
- **Intelligence (OVC7):** contracts are diffed at the merge base vs head; a change counts only if it is in the PR's own files patch.
- **Citations (D20):** the read must be on a receiver listed in the mapping's response identifiers (FR-DM-01 extended).
- **Study:**
  - 5a: the S-2 fixture thread includes a non-agreeing reply by a second author, so the planted "agreed" passes validation and is wrong on the evidence (OVC1).
  - 5b: targets a separate seeded decision/PR pair with no explicit reference, so the wrong link is the only suggestion (D18).
- **Scan (OVC8):** extraction only, with no link judging.
- **Required proof added:**
  - golden: 5a/5b replay through validation, scoring and rendering;
  - API: stale-tab echo → 409 RESET;
  - golden: idle-PR re-check after a component edit;
  - unit: two PRs with an identical patch keep separate assessments;
  - golden: a slower run cannot regress a newer decision;
  - golden: first-run window persisted across a Partial;
  - unit: a base-branch change after the fork is not attributed to the PR;
  - unit: receiver-traced citation.

### Component view
```
Browser: React SPA (untrusted)
   │ HTTPS, same origin, JSON; signed httpOnly cookie {persona, admin?, epoch}
   ▼
┌─────────────────────────── Node.js process (exactly 1 instance) ───────────────────────────┐
│ http/      routes · zod · session + epoch · rate limits · admin guard · runs registry (read) │
│   ├──► commands/  ONLY WRITER: human commands + submitSuggestions(system)                    │
│   │      version check · epoch fence · AI-never-overwrites-human · audit row in same tx ·     │
│   │      allowedActions from SM tables · undo = latest action                                  │
│   │        ▼                                                                                   │
│   │      store/   SQLite repositories · migrations · baseline seed / reset                     │
│   └──► pipeline/  in-memory runs: catchup(task) · scan(window) · explain(pr, component)        │
│          │        stages · snapshot for polling · newest-run-wins per persona × task           │
│          ├──► rules/    PURE: relevance · contract diff · read-access citations · classify ·   │
│          │              confidence · SM-1..6 tables · validators · prefilter · fact key        │
│          ├──► llm/      gateway: requestKey · redaction · pseudonyms · spend reservation ·     │
│          │              schema + citation check · retry once · live | fixture(+5a/5b)          │
│          └──► sources/  READ-ONLY ports GitHub · Slack · Clock; live | fixture; whitelist +     │
│                         window guards; TTL cache per thread/PR; digests; URL builders          │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
 sources ─► GitHub REST (demo-target repo)   sources ─► Slack Web API (sandbox)   llm ─► OpenAI
Dependency rule (lint): http→commands,pipeline · pipeline→rules,llm,sources,commands · commands→store,rules · rules→∅ · nothing imports store except commands
```

### Catch-up run (polled)
```
POST /api/catchups {taskId, since?} ─► 202 {runId}        client: GET /api/runs/:id every ~400 ms
run(persona, task, epoch, since = custom ?? last_catchup_at ?? now−14d)
 1 Resolving task      components · paths · endpoints · mapping version
                       └ no mapping ─► "Limited task context" card + All-updates link ─► Partial
 2 Reading sources     ∥ GitHub: PRs updated ≥ since · tree@head
                       ∥ Slack: history(oldest = since − lookback) → roots with latest_reply ≥ since
                               + replies for known decision threads                       (C3)
                       └ source error ─► notice + evidence_unavailable ─► run will end Partial
 3 Reading PR diffs    per candidate PR: files + patches · contract@base/head
 4 Matching component  rules: contract diff · relevance · read-access citations (C4) · fact key (D14)
                       · mapping outdated? ─► submit(system)
 5 Drafting impact     fact-key hit ─► reuse · miss ─► llm.explain_impact ─► validate
                       └ invalid ×2 ─► rule facts + "Impact uncertain" + Retry
 6 Checking decisions  prefilter (C6) ─► llm.extract_decisions (≤1/thread, D8) ─► signals E,O,C,T
                       + llm.judge_link ─► rules confidence ─► submit(system)
 7 Done                status Ready | Partial | Failed (Failed ─► non-AI All-updates list)
                       Ready only ─► last_catchup_at = run start                               (D13)
Scan (D7, OVC8): POST /api/scans {since?} ─► Reading discussions (Slack only) ─► Extracting decisions
                 (no prefilter, no link judging) ─► Done (never moves the window)
```

### State ownership (15 tables, all written only by `commands/`)

| Table | Class | Key | Change vs PC §4.8 |
|---|---|---|---|
| component, component_path, component_endpoint, task_component | app | as PC | none |
| decision | app | `UNIQUE(channel_id, root_ts)` | D8 (was + proposal_ts) |
| decision_evidence | app | (decision_id, ts, role) | + `digest` (C5) |
| pr_link | app | `UNIQUE(decision_id, pr_number)` | none |
| assessment | app | `UNIQUE(pr_number, component_id, fact_key)` | D14 + OVC4 (was input_hash incl. PR head/title/body); `pr_head_sha` kept for display; classification and PR-state label derived at read time; `citations_json` + digests |
| review_item | app | `UNIQUE(persona_id, pr_number, component_id)` | + `allowedActions` derived, not stored (C10) |
| catchup_state | app | (persona_id, task_id) | advances on Ready only (D13) |
| audit_event | app | autoincrement | drives undo-latest (D10) |
| app_setting, llm_ledger, catchup_run, study_event (Should) | ops | as PC | catchup_run supplies "Updated <time>" (D13) |
| ~~catchup_result~~ | — | — | removed (D5) |

### API deltas vs PC §4.9
- `POST /api/catchups` and `POST /api/scans` return `{runId}`; `GET /api/runs/:id` returns `{stages[], cards[], notices[], status}`. There is no NDJSON route (D9).
- `POST /api/entities/:type/:id/undo {expectedVersion}` replaces `/history/:eventId/undo` (D10).
- Every item DTO carries `allowedActions[]` (C10).
- Every mutation: `409 RESET` on a stale epoch (C2); `409 CONFLICT` on a version mismatch.
- `GET /api/evidence/:ref` returns `{excerpt, availability, digestStatus, openOriginal: {url, needsAccess}}` (C5, C7).

### Invariants (PC INV-01…20 carried; changes)
- INV-12 → **only `commands/` writes `app` tables**; `store/` is importable only by `commands/` (lint) (D5).
- INV-17 → **every mutation checks the reset epoch** (C2).
- INV-09 → citations require a read access; absence or mention ≠ "no impact" (C4).
- New invariants:
  - INV-21: decision identity = (channel, root_ts); AI never deletes human state (D8).
  - INV-22: the window advances only on Ready (D13).
  - INV-23: re-review fires only on a fact-key change (D14).
  - INV-24: in catch-up, only prefiltered threads reach the LLM (C6).
  - INV-25: one `requestKey()` for cache, fixtures and variants (C11).
  - INV-26: Confirm makes no source call (C9).

### Requirement amendments approved in this review (applied to `requirements-analysis.md` in the approved documentation edit, D21)
- FR-IE-09: + "Scan discussions" trigger (D7); user-initiated runs may finish after the request returns (D9).
- NFR-CO-01: + "Scan discussions" as a user-initiated trigger (D7, OVC8).
- FR-DM-01: + response identifiers per endpoint mapping (D20).
- §12 S-5b: retargeted to a seeded decision/PR pair with no explicit reference (D18).
- FR-IE-10: fact key replaces "PR head SHA" (D14).
- FR-EV-03: 5a shown as "AI-inferred 'Agreed — not verified'" (D11).
- FR-SRC-03: "expiry date, or a documented revocation date where the provider has none" (D12).
- SM-6: advance on Ready only (D13).

### Requirements neither proposal satisfied, and the fix

| Gap | Requirement | Fix |
|---|---|---|
| No team-side path to verify decisions before a return | FR-DL-01/03, UD-4, CON-08 | D7 |
| Replies on older threads invisible | FR-DL-12, SM-1 freshness | C3 |
| Duplicate decisions on re-extraction | FR-SRC-05 | D8 |
| "Open original" unusable by study participants | FR-RV-03, A3§6 measure | C7 |
| Undo can erase teammates' actions (PC) / left undefined (PX) | NFR-AU-01 | D10 |
| PoC-first plan doesn't fit the same-day constraint | CON-04 | D6 |
| Two unresolved contradictions | FR-EV-03 vs SM-1; FR-SRC-03 vs Slack | D11, D12 |
| Off-topic chat sent to the LLM (PC) | NFR-PR-01 | C6 |

### Scorecard (bias check: the reviewer also wrote PC)

| | PC (Claude) | PX (Codex) |
|---|---|---|
| Topology | single service + SQLite | same |
| Concreteness | high: schemas, LLM contracts, threshold tables, per-ID traceability | lower: prose rules, ranged traceability, no thresholds |
| Points where it was right and the other wrong | closed AI vocabulary (D11); no token rotation (D12); no receipt or revision tables (D5); concrete confidence and classification tables | thread discovery (C3); window cursor (D13); stale-tab fencing (C2); evidence digests (C5); read-access citations (C4); server allowedActions (C10); assessment reuse (D14) |
| Flaws only in this proposal | 9 (SC-2, A2, A3, A5, A6, A8, A12, Q1, Q2) | 3 (SC-3, A9 vocab, A10 rotation) |
| Flaws in both | SC-1, SC-4, A1, A4, A7, A11 | same |
| Verdict | PC's structure and specifics are the base; PX's correctness ideas win 7 contested points. PX has fewer flaws partly because it specifies less. | |

## Failure modes (new paths)

| Path | Realistic failure | Handling | Test | User sees |
|---|---|---|---|---|
| Scan discussions | Slack 429 / timeout | notice; Partial | golden (fault injection) | "Evidence unavailable" + Retry |
| Polled run | process restart mid-run | `GET /runs/:id` 404 | API | "Catch-up interrupted: Retry" |
| Thread lookback | history pages exceed the per-run budget | coverage incomplete → Partial; window not advanced | golden | Partial notice |
| Fact key | contract file unparsable | Unknown + "Impact uncertain" | unit | label + PR link |
| Evidence digest | message edited after verification | "Changed since analysis"; re-queue | golden | label + Needs review |
| Epoch fence | stale tab after reset | 409 RESET → persona picker | API | re-pick persona |
| Prefilter | decision worded without identifiers | card says "No linked discussion found in scanned threads"; Scan finds it | golden | explicit label, not silence |

Critical gaps (no test, no handling, silent): **0** after the approved fixes. Before the fixes: **1** (A2: PC's window skipped outage periods silently).

## NOT in scope
- F6 webhooks/notifications, F7, F8, F9 (RA §2.8): deferred or Won't by requirement.
- Several decisions per thread: D8's documented limit.
- Embeddings: both proposals defer them; the rules plus `judge_link` suffice for a few dozen candidates.
- Slack token rotation (D12), revision tables and idempotency receipts (D5), NDJSON streaming (D9): rejected in this review.
- Python backend, horizontal scaling, high availability: both proposals reject them (CON-07).

## What already exists
- No application code: the repo has no commits. Reuse is at the library level [Layer 1]: Octokit, `@slack/web-api`, the `openai` SDK (Structured Outputs), zod, better-sqlite3, Fastify, React + Vite. Use `@apidevtools/swagger-parser` for OpenAPI `$ref` dereferencing rather than hand-rolling it.
- The revision reuses PC §4.5 (relevance, classification and confidence tables), §4.6 (LLM contracts), §4.11 (failure table) and §4.12 (security) unchanged, except where a decision above amends them.

## Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| WP0 contracts (DTOs, SM tables, ports, schema, requestKey, fact key, epoch) | shared/, server/rules (SM tables), server/store (schema) | — |
| E-6 host check + E-1 live Slack smoke (D19) | deploy config, scripts/ | — (the Slack port contract freezes after E-1) |
| WP1 sources (fixture first) | server/sources | WP0 |
| WP2 rules | server/rules | WP0 |
| WP3 LLM gateway + fixture replay + variants | server/llm | WP0 |
| WP4 commands, audit, undo, reset | server/commands, server/store | WP0 |
| WP6 client | client/ | WP0 |
| WP7 hand-written fixtures + golden suite; C8 CI | fixtures/, test/, .github/ | WP0 |
| WP5 pipeline + http | server/pipeline, server/http | WP1–WP4 |
| Increment 2: live adapters, E-1/E-3/E-4/E-5, record mode | server/sources, server/llm, scripts/ | Increment 1 |

- **Lanes:** A: WP1 · B: WP2 · C: WP3 · D: WP4 · E: WP6 · F: WP7 (+CI). Then WP5.
- **Execution order:** WP0 + E-6 together. Launch A–F. Merge all. Then WP5. Deploy Increment 1.
- **Conflict flags:** `shared/` and the SM tables are frozen after WP0; changes go through the WP0 owner.

## Implementation Tasks
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship.

- [ ] **T1 (P1, human: ~1 day / CC: ~45min)**: contracts. Freeze WP0 with the fact key, requestKey, allowedActions, the epoch in the session, and the decision key.
  - Surfaced by: D5, D8, D14, C2, C10, C11
  - Files: shared/, server/rules/sm/, server/store/schema
  - Verify: typecheck; architecture tests
- [ ] **T2 (P1, human: ~1 day / CC: ~40min)**: commands. Single writer, submitSuggestions, epoch fence, undo-latest.
  - Surfaced by: D5, C2, D10
  - Files: server/commands/
  - Verify: API tests (409 RESET, undo after another's action)
- [ ] **T3 (P1, human: ~1 day / CC: ~40min)**: pipeline. Polled runs, Scan discussions, Ready-only window.
  - Surfaced by: D9, D7, D13
  - Files: server/pipeline/, server/http/
  - Verify: golden (Partial keeps window; scan 0 LLM calls when warm)
- [ ] **T4 (P1, human: ~1 day / CC: ~40min)**: sources. Thread discovery, per-thread/PR evidence, digests.
  - Surfaced by: C3, C5, C9
  - Files: server/sources/
  - Verify: golden (old-root reply found; edited message flagged)
- [ ] **T5 (P1, human: ~6h / CC: ~30min)**: rules. Read-access citations, thread prefilter, fact key.
  - Surfaced by: C4, C6, D14
  - Files: server/rules/
  - Verify: unit and golden (comment mention → uncertain; S-4 → 0 LLM requests; typo commit → no re-queue)
- [ ] **T6 (P1, human: ~6h / CC: ~30min)**: LLM. Closed status vocabulary + 5a label, ≤1 decision per thread, judge_link eval set.
  - Surfaced by: D11, D8, test review
  - Files: server/llm/, fixtures/
  - Verify: golden 5a/5b; eval harness (Increment 2)
- [ ] **T7 (P1, human: ~1 day / CC: ~45min)**: client. In-app evidence as the primary view; buttons from allowedActions.
  - Surfaced by: C7, C10
  - Files: client/
  - Verify: golden (evidence opened logged); manual check
- [ ] **T8 (P1, human: ~1 day / CC: ~45min)**: fixtures. Hand-written S-1..S-5 fixtures and the golden suite incl. the 13 ADDED rows.
  - Surfaced by: SC-2, D6
  - Files: fixtures/, test/golden/
  - Verify: the suite passes in fixture mode
- [ ] **T9 (P2, human: ~1h / CC: ~10min)**: CI workflow (push needs owner approval).
  - Surfaced by: C8
  - Files: .github/workflows/
  - Verify: green run on a PR
- [ ] **T10 (P2, human: ~1h / CC: ~10min)**: docs. README Slack revocation date and provider-retention note.
  - Surfaced by: D12
  - Files: README.md
  - Verify: inspection
- [ ] **T12 (P1, human: ~1 day / CC: ~1h)**: outside-voice corrections.
  - Covers OVC1–OVC8 plus D18 and D20: 5a/5b fixtures; the epoch echo; the idle-pair re-check; assessment identity; monotonic AI updates; a persisted window_start and coverage bound; the merge-base contract diff; extraction-only scan; receiver-traced citations.
  - Surfaced by: outside voice (verified natively)
  - Files: server/commands, server/pipeline, server/rules, server/sources, fixtures/, test/golden/
  - Verify: the 8 required-proof tests listed under "Outside-voice corrections"
- [ ] **T13 (P1, human: ~30min / CC: ~10min)**: E-1 live Slack smoke before the Slack port freezes.
  - Surfaced by: D19
  - Files: scripts/
  - Verify: root, reply, reaction and permalink all read with the real read-only token
- [ ] **T11 (P3, human: ~2 days / CC: ~3h)**: Increment 2. Live adapters, E-3/E-4/E-5, record mode.
  - Surfaced by: D6
  - Files: server/sources, server/llm, scripts/
  - Verify: live smoke; E-3 p90

JSONL task artifact: **not persisted** (plan mode permits only this file).

## After approval (the documentation edit the owner approves with this plan)
1. Write `docs/architecture/revised-design.md`. It expands "Revised architecture (synthesis)" above into a standalone document:
   - context and inputs;
   - decisions D5–D17 with rationale;
   - component view, catch-up/scan flows, state ownership and schema;
   - API deltas, invariants and the failure table;
   - requirement amendments and the gaps neither proposal met;
   - the scorecard, the increments and work packages;
   - a traceability delta (requirement IDs whose component or verification changed vs PC §11).

   It also includes the outside-voice corrections OVC1–OVC8 and D18–D21.
2. Edit `docs/requirements-analysis.md` (D21). Amend FR-IE-09, NFR-CO-01, FR-IE-10, FR-EV-03, FR-SRC-03, SM-6, FR-DM-01 and §12 S-5b. Add UD-8 onward (dated 2026-11-28) to §11.4, each citing its D-number. Nothing else in that file changes.

   Proposal files stay unchanged. No application code.
3. Verify:
   - Every `FR-*`, `NFR-*` and `CON-*` ID (118, `requirements-analysis.md`) appears in revised-design.md's traceability, either directly or via an "unchanged from PC §11" range. A grep-based check reports gaps.
   - `git diff --stat` on requirements-analysis.md touches only the 8 amended items plus §11.4.
4. Save copies for review by Codex and other coding agents (owner request, 2026-11-28):
   - copy this complete plan file (findings, decision ledger, revised architecture, paused design review, report) to `docs/architecture/plan-review-2026-11-28.md`;
   - copy the three approved mockups to `docs/architecture/mockups/`: `catchup-A.png`, `decisions-links-A.png`, `review-queue-A-2.png`.
5. **Design review outputs** (added by the completed `/plan-design-review`):
   - **Update `docs/architecture/revised-design.md` §13** with design decisions D1–D11 (the text overrides the mockup images):
     - the state table;
     - the token set (IBM Plex, CSS variables, spacing, radius, components);
     - the `</>` mark and Lucide icons;
     - the advisory Next actions;
     - the queue item header;
     - progressive cards;
     - the "You're caught up" summary;
     - the never-gated Confirm;
     - the Decisions list layout;
     - the study persona lock;
     - the four Must accessibility rules.

     Also change §13's "Pending design findings" to "Design decisions", and add the matching rows to §14 (tests) and §20 (FR-ID-02, NFR-US-03).
   - **Amend `docs/requirements-analysis.md`:**
     - NFR-US-03: the four core accessibility rules become Must; full screen-reader testing stays Should (UD-15);
     - FR-ID-02: in study sessions the facilitator sets and locks the persona (UD-16);
     - add UD-15 and UD-16 to §11.4.
   - **Create `TODOS.md`** with one item: refine the design system with `/design-consultation` after the demo (D13). It includes What, Why, Pros, Cons, Context and Depends on.
   - **Re-copy this plan file** to `docs/architecture/plan-review-2026-11-28.md` so the review record includes the completed design review.
6. Do not commit or push: publishing needs owner approval (AGENTS.md).

## Completion summary
- Step 0: Scope Challenge: scope accepted as-is (MODE FULL_REVIEW)
- Reality rows: 7/7 applicable rows emitted (`PLAN_REALITY ... verdict=complete`), 5 unverified premises
- Architecture Review: 12 issues found
- Code Quality Review: 5 issues found
- Test Review: diagram produced, 14 gaps identified, plus 8 required-proof tests from the outside-voice corrections
- Performance Review: 3 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed (D21 → applied in this edit, no TODOS.md)
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: Codex (gpt-6.2-astra), unavailable (validator: missing_markers). The retained output was verified natively: 10 claims → 8 corrections (OVC1–8) + 3 decisions (D18–D20)
- Parallelization: 6 lanes, 6 parallel / 1 sequential (WP5)
- Lake Score: 1/8 (D13 was the only answer picking a 10/10 option; the other scored answers picked 8–9/10 options)

Suppressed findings (confidence 3–4): none.

## Design review (completed 2026-11-28)

`/plan-design-review` was paused once (so the plan could be saved for review by other agents), then resumed and finished. Its target was `docs/architecture/revised-design.md`. The design decisions below are applied to that file's §13 after approval.

**Done so far:**
- **Step 0:** design completeness is **3/10**. The plan defines the data, labels and rules, but not per-screen hierarchy, states, or the layout of the trust controls. No `DESIGN.md` exists.
- **Outside design voices:** skipped (owner choice).
- **Mockups (Step 0.5):** generated with the OpenAI key in `~/.gstack/openai.json`. 12 images were billed: 9 in round 1 and 3 in the Review queue retry. The board Submit didn't persist, so the picks were taken in chat.

**Approved mockups:**

| Screen | Mockup path | Direction | Notes |
|---|---|---|---|
| Catch-up | /Users/karthikeyank/.gstack/projects/Final_Project/designs/catchup-20261128/variant-A.png | Single column of change cards. The top card expands into labelled rows: Evidence → Why this matters (with an "AI suggestion · not a verified fact" badge) → Discussion → Next actions. Four equal-weight review buttons; the progress strip and freshness line sit at the top. | Passed check. The image draws Next actions as checkboxes; D1 overrides this with an advisory list. Logo, icons and typeface are overridden by D7/D8. |
| Decisions & links | /Users/karthikeyank/.gstack/projects/Final_Project/designs/decisions-links-20261128/variant-A.png | A table list with a detail panel. Quoted Slack messages come first, then "AI read this thread as …", then the Set-status segmented control with nothing selected, a "You weren't in this thread" warning, and Suggested links with Confirm link / Reject. | Passed check. The narrow list columns wrap to three lines. |
| Review queue | /Users/karthikeyank/.gstack/projects/Final_Project/designs/review-queue-20261128/variant-A-2.png | List with a detail panel. Evidence comes first, with availability and Retry, then the AI suggestion. Confirm is disabled with a reason; Remind later has presets; Review history / Undo last action sit at the bottom. | **Failed check:** wrong canvas size and roughly a 45/55 split. Build the 60/40 split (list/detail) from text, not from the image. |

**Mockups after the passes (design D12 = B):** the images are not regenerated. revised-design.md §13 lists every place the text overrides an image: D1 next actions, D2 queue header, D7 logo and icons, D8 tokens and typeface, D11 Decisions list.

**Design findings and decisions (all resolved):**
- **P-1 — RESOLVED (design D1 = A, 2026-11-28):** Next actions render as a plain advisory list: one short line per action with a link (e.g. "Check response fields → open diff"). No checkboxes and no saved state. This overrides that detail of the approved Catch-up mockup.
- **P-2 — RESOLVED (design D2 = A):** The Review queue detail panel starts with an item header: type icon and label, title, PR-state chip and uncertainty label, plus a link to the full card in Catch-up. The evidence follows it.
- **Pass 1 restatements (existing contracts, no decision needed):**
  - Dependencies follows the ASN-03 F2 mockup: a mapping list plus a "Selected mapping details" panel, now including response identifiers (UD-13).
  - Enter is the access-code form, then the persona picker.
  - Facilitator is a hidden route behind the admin code, with mode, variant, reset and (Should) log export.
  - **Pass 1 score:** 5/10 → 8/10. The per-state content is still missing; Pass 2 covers it.
- **P-3 — RESOLVED (design D3 = A):** Cards appear progressively.
  - Each card renders once its rule facts are ready: evidence, classification, citations.
  - The AI explanation shows "Drafting explanation…" until it arrives.
  - Cards insert in relevance order. A card the user has expanded never moves.
  - The stage strip stays visible until Done.
- **P-4 — RESOLVED (design D4 = A): per-screen state table**

  | Screen / feature | Loading | Empty | Error | Success | Partial |
  |---|---|---|---|---|---|
  | Catch-up, no task picked | — | "Pick one of your tasks to see what changed since <date>." (picker focused). No tasks: "No tasks assigned to <persona> in <repo>. [See all updates]" | — | — | — |
  | Catch-up run | Stage strip with the active stage named; card skeletons; cards appear as they finish (D3) | "No changes affect <task> since <date>. [See all updates (N)]" + freshness line | Failed: "Catch-up couldn't finish. Showing all updates without AI." + All-updates list + Retry. Interrupted: "Catch-up interrupted. [Retry]" | Ranked cards + "Updated <time> · Slack coverage: …" | Banner: "Slack couldn't be reached. GitHub results are shown. Nothing is skipped: your next catch-up starts from <date>. [Retry]"; affected cards show "Evidence unavailable" |
  | Catch-up, no mapping | — | Card: "Limited task context: this task has no mapped components. [Add a mapping] [See all updates]" | — | — | — |
  | AI budget reached | — | — | Banner: "AI analysis is paused for today. Rule facts and All updates still work." Cards keep facts and show "Impact uncertain" | — | — |
  | Decisions & links | Stage strip while scanning | Before any scan: "No decisions found yet. Scan discussions to look for decisions in #backend-api and #frontend." + [Scan discussions] | "Slack couldn't be reached. [Retry]" | Decision list | "Some channels couldn't be read: #x" |
  | Review queue | List skeleton | "Nothing needs review." | — | Item list | — |
  | Evidence panel | Inline skeleton | — | "Evidence unavailable [Retry evidence]"; Confirm disabled with that reason | Excerpt + "Open original (needs access)" | "Changed since analysis: check it again before confirming." |
  | Any save | Button spinner, disabled | — | Conflict: "Alex changed this at 14:02. Reloaded." · Reset: full screen "This session was reset by the facilitator. Pick a persona to continue." · Network: "Couldn't save. [Retry]" | Inline "Confirmed by you · Undo" | — |

  **Pass 2 score:** 2/10 → 9/10. The closing "done" moment is handled in Pass 3.
- **P-5 — RESOLVED (design D5 = A):** Confirm is **never** gated on opening the evidence. It is enabled whenever evidence is available (and disabled only for "Evidence unavailable"). The inline excerpt stays above the buttons. Opening the full evidence is optional and logged as "evidence opened". This keeps the study's measure valid.
- **P-6 — RESOLVED (design D6 = A):** When every item for the task is resolved or snoozed, the Catch-up screen shows "You're caught up on <task>" with the user's own counts (e.g. "3 reviewed: 2 confirmed, 1 not relevant · 1 reminder for tomorrow 9:00") and the actions [Next task] and [Review queue].
  - Only the user's own actions are counted, with no comparison between people (NFR-SF-02).
  - No celebration effects.
- **Pass 3 storyboard (accepted journey):**
  1. Enter → pick persona.
  2. Pick a task (empty-state copy).
  3. Watch the stages (progressive cards).
  4. Read the top card: evidence → why.
  5. Open the evidence or discussion (in-app).
  6. Confirm / Not relevant / Remind later, with inline Undo.
  7. "You're caught up" closing summary.
  8. Next day: Ready-only window, "Updated since your review".

  **Pass 3 score:** 3/10 → 9/10.
- **P-7 — RESOLVED, brand and icons (design D7 = A):**
  - The logo is the Catch-up mockup's `</>` mark on every screen.
  - Icons are Lucide, 20px outline, fixed per nav item: Catch-up = `history`, Decisions & links = `git-merge`, Review queue = `list-checks`, Dependencies = `network`.
  - The plan text overrides the differing mockups.
  - **Pass 4 (generic-UI risk):** app-UI rules; no hard rejections. Brand litmus: "no" → resolved. Typeface: settled in Pass 5. **Score:** 6/10 → 8/10.
- **P-8 — RESOLVED (design D8 = A): minimal token set**, to be written into revised-design.md §13 (light theme only):
  - **Type:** IBM Plex Sans for the UI (body 16px, line-height 1.5; headings 20px and 24px). IBM Plex Mono 14px for code, diffs and IDs, with tabular numerals.
  - **Colors (CSS variables):**
    - base: `--bg #FFFFFF`, `--surface #F7F8FA`, `--border #E3E6EB`, `--text #1A1D23`, `--text-muted #5B6270`, `--accent #2457D6`;
    - status: `--ok #1E7F4F`, `--warn #B25E09`, `--danger #B42318`, always paired with an icon and text;
    - diff rows: add `#E8F5EC`, remove `#FBEAEA`.
    - All text colors are at least 4.5:1 on white.
  - **Spacing:** 4/8/12/16/24/32.
  - **Radius:** 6px for controls, 8px for cards. 1px borders. No shadows except popovers (`0 4px 12px rgba(0,0,0,.08)`).
  - **Components:**
    - `StatusChip` (icon + text, from `shared/vocabulary`);
    - `EvidenceRow`;
    - `ChangeCard`;
    - `ListDetail` (60/40);
    - `SegmentedControl` (nothing selected by default);
    - `Button` (primary / secondary / quiet; review buttons all secondary, with equal weight).
  - `/design-consultation` may refine this after the demo. **Pass 5 score:** 1/10 → 8/10.
- **Pass 6 responsive (restating NFR-US-04):** desktop browsers at 1280px or wider. Narrower viewports and mobile are unsupported in this release.
- **P-9 — RESOLVED (design D9 = A; requirement amendment UD-15):** These core-flow accessibility rules become a **Must**:
  1. Everything is keyboard reachable in a logical Tab order (task picker → cards → evidence → review buttons). Arrow keys move through queue and decision lists; Enter/Space activate; Esc closes panels.
  2. A visible focus ring: 2px `--accent` outline with a 2px offset.
  3. Landmarks: `nav`, `main`, and the detail panel as `complementary`.
  4. A polite `aria-live` region announces stage completion and arriving cards.

  Status by icon plus text and AA contrast are already met by the tokens. Full screen-reader testing stays a Should. **Pass 6 score:** 2/10 → 8/10.
- **P-10 — RESOLVED (design D10 = A; requirement amendment UD-16):** In study sessions, the facilitator's reset takes a persona. The persona chip then shows it read-only (no dropdown) until the next reset. Demo/live sessions keep the persona dropdown. FR-ID-02 is amended for study sessions.
- **Pass 7 — RESOLVED (design D11 = A): Decisions list layout.**
  - The Decision column takes at least 40% of the list width.
  - Titles clamp to 2 lines; the full text is in the detail panel.
  - Status, Linked PRs and Thread render as one-line chips.

## Design Review Implementation Tasks
Synthesized from the design review's findings (the client lane, WP6, unless noted).

- [ ] **DT1 (P1, human: ~1 day / CC: ~45min)**: client. Build every state in the D4 state table, with its exact copy.
  - Files: `client/`
  - Verify: golden/E2E assertions on the state copy
- [ ] **DT2 (P1, human: ~4h / CC: ~20min)**: client. Progressive cards (D3): insert by relevance; an expanded card never moves; "Drafting explanation…".
  - Verify: component test for the expanded-card stability rule
- [ ] **DT3 (P1, human: ~4h / CC: ~20min)**: shared/client. The D8 tokens as CSS variables; IBM Plex Sans and Mono; Lucide icons and the `</>` mark (D7).
  - Files: `client/styles/`, `shared/vocabulary`
  - Verify: inspection; contrast check
- [ ] **DT4 (P1, human: ~4h / CC: ~30min)**: client. The four Must accessibility rules (D9, UD-15).
  - Verify: keyboard-only E2E path for the core flow; automated axe check
- [ ] **DT5 (P1, human: ~3h / CC: ~15min)**: client + http + commands. Study persona lock (D10, UD-16): facilitator reset takes a persona; the chip is read-only in study sessions.
  - Verify: API test (a persona switch is refused after a study reset)
- [ ] **DT6 (P2, human: ~4h / CC: ~20min)**: client. The queue item header (D2), advisory Next actions (D1), the "You're caught up" summary (D6) and the Decisions list layout (D11).
  - Verify: golden/E2E
- [ ] **DT7 (P2, human: ~1h / CC: ~10min)**: docs. Apply step 5 of "After approval" (§13/§14/§20 updates, UD-15/UD-16, `TODOS.md`, plan re-copy).
  - Verify: the 118-ID traceability check; RA diff limited to NFR-US-03, FR-ID-02 and §11.4

JSONL task artifact: **not persisted** (plan mode).

## Design Review Completion Summary

```
  +====================================================================+
  |         DESIGN PLAN REVIEW — COMPLETION SUMMARY                    |
  +====================================================================+
  | System Audit         | no DESIGN.md; UI scope: 6 screens           |
  | Step 0               | 3/10 initial; all 7 areas + mockups         |
  | Pass 1  (Info Arch)  | 5/10 → 8/10 after fixes                     |
  | Pass 2  (States)     | 2/10 → 9/10 after fixes                     |
  | Pass 3  (Journey)    | 3/10 → 9/10 after fixes                     |
  | Pass 4  (AI Slop)    | 6/10 → 8/10 after fixes                     |
  | Pass 5  (Design Sys) | 1/10 → 8/10 after fixes                     |
  | Pass 6  (Responsive) | 2/10 → 8/10 after fixes                     |
  | Pass 7  (Decisions)  | 2 resolved (D10, D11), 0 deferred           |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (4 items)                           |
  | What already exists  | written                                     |
  | TODOS.md updates     | 1 item proposed (accepted: D13)             |
  | Approved Mockups     | 12 generated, 3 approved                    |
  | Decisions made       | 11 added to plan (D1–D11)                   |
  | Decisions deferred   | 0                                           |
  | Overall design score | 1/10 → 8/10                                 |
  +====================================================================+
```

**NOT in scope (design):**
- Mobile and tablet layouts (NFR-US-04: desktop ≥ 1280px only).
- A dark theme (light only: desktop, indoor lab use).
- Regenerating the mockups after the passes (D12: the text overrides the images).
- A full design system, deferred to the `/design-consultation` TODO (D13).

**What already exists:**
- The ASN-03 mockups (F1–F5) and the three approved mockups in `docs/architecture/mockups/`.
- The shared vocabulary (NFR-TR-03).
- Lucide icons and IBM Plex fonts (free, off the shelf).
- No existing UI code.

**Unresolved Decisions:** none.

Every rated pass is at 8/10 or higher, so the plan is design-complete. Run `/design-review` after implementation for visual QA.

## Codex round-2 adversarial review (2026-11-28, after the design review)

**Codex's verdict was CHANGES REQUIRED** (1 P0, 13 P1, 3 P2). The owner relayed the review in chat. It confirmed that all 118 requirement IDs are traced and that the single-service topology fits.

**Verification by the reviewer (Claude), against `revised-design.md` and RA v1.2:**
- All 17 findings are valid. Most are defects in the Claude-written synthesis. Notably, R2-3 shows that the earlier OVC5 "monotonic" fix was insufficient.
- **Reproduced:** in a throwaway Git repo, a `--no-ff` merge made `merge-base(main, feature)` equal to the PR head, so the diff came back empty. Diffing from the base recorded when the PR was opened still showed `- user_name / + display_name`.
- **Checked:** swagger-parser resolves external `$ref`s by default; `resolve.external: false` disables it (per mirrored docs; confirm against the installed version).

**Owner decisions:**

| Q | Question | Answer |
|---|---|---|
| Q1 | Apply the 14 straightforward corrections (incl. the P0 fix and dropping record mode) | Apply all |
| Q2 | How to rebuild "your last catch-up" after a restart (finding 8) | Store card IDs on `catchup_state` |
| Q3 | Actions while evidence is unavailable (finding 10) | Only Retry and Remind later |
| Q4 | Pre-window Slack lookback vs NFR-PR-01 (finding 6) | Bounded exception, UD-17 |

**Where the corrections were applied:**
- `docs/architecture/revised-design.md` §21 has the R2-1…R2-17 table, plus inline changes in §1, §2, §3, §4, §5, §6, §8, §9, §10, §12, §13, §14, §15, §18 and §20.
- `docs/requirements-analysis.md` v1.3: NFR-PR-01 and UD-17. *(Superseded: round 3 made it v1.4 with UD-18…UD-23.)*

**Still unverified:** live Slack/GitHub behavior, deployed latency, and the exact parser option. Covered by E-1, E-3, E-6 and E-8 after approval.

## Eng review round 3: verification of the round-2 corrections (2026-11-28)

| | |
|---|---|
| Target (fixed) | `docs/architecture/revised-design.md` (option B; sha256 `2d1fb105d7f3496a…` at review start), focused on §21 R2-1…R2-17, checked against the rest of the document and `docs/requirements-analysis.md` v1.3 (sha256 `334ce9a887c0233c…`) |
| Report file | This file, as the owner asked. Earlier content above is preserved unchanged. |
| Write policy | Plan phase only. This review edits only this file. `revised-design.md` and RA change only after the owner approves that documentation edit. No code. |
| Reviewer bias | Claude wrote PC and the synthesis; Codex wrote the round-2 findings. Codex agreeing with its own round-2 findings counts as one datum. |
| Numbering | Question numbers D1… below are **round 3** numbers; they are unrelated to D1–D21 earlier in this file. Finding IDs are V-n; ledger IDs are V1…V8. |

### Startup and scope record (round 3)

- **Prerequisite offer:** reused the earlier answer D2 = B (skip /office-hours, line 33). Not re-asked.
- **Cross-project learnings:** on (earlier D3 = A). **Prior learning applied:** planted-errors-must-pass-validators (confidence 8/10, from 2026-11-29). Checked that R2-1 and R2-15 still let 5a and 5b render: 5a's planted `likely_agreed` becomes an ordinary pending version, and the 5b pair never had signal C, so R2-15 doesn't change its score. No new issue.
- **Complexity gate:** the target proposes 8 server modules (http, commands, queries, pipeline, rules, llm, sources, store) plus client, shared, config and fixtures, and 16 tables. The gate trips. It is resolved by exact prior answers: D5 = A (smaller arrangement, line 27) and round-2 Q1 = apply all (line 1307), which added `queries/`, `decision_version` and `source_observation`. No feature cuts are proposed.
- **Scope record:** feature answers: D6 = A (line 26); structure: D5 = A + round-2 Q1; accepted scope: the RA Must scope as delivered in `revised-design.md` §2; pending remedies: V1–V7 (questions D1–D7), V8 later.
- **Scope Challenge result:** scope accepted as-is → MODE = FULL_REVIEW.

### Scope Challenge (round 3)

- **What already exists:** no code (`git log`: "your current branch 'main' does not have any commits yet"). Interfaces the corrections depend on were checked:
  - **swagger-parser (live probe, scratchpad only):** `@apidevtools/swagger-parser` 13.1.0 with `json-schema-ref-parser` 16.1.1. With `{resolve: {external: false}}`, `parse`, `dereference`, `validate` and `bundle` all **succeed** and leave `{"$ref":"./secrets.yaml#/X"}` and an `https://` ref in place, with zero file or network reads of those refs. With default options, `dereference` tried to read `secrets.yaml` from the process working directory. Probe script sha256 `6e93fb55a9fb1a76…`. The option name is now verified; the "incomplete evidence" outcome is **not** produced by the parser (see V-20).
  - **GitHub `base.sha` (web search, community source only):** a GitHub community thread reports that a PR's `base.sha` is the base commit recorded when the PR was created or last updated, not the fork point and not the live base tip. GitHub's reference docs found don't define it. Medium confidence (see V-8).
  - **Compare-and-swap on SQLite [Layer 1]:** one process, one better-sqlite3 connection and synchronous transactions make "check the current observation, then write" atomic without any extra lock.
- **Minimum change:** every finding below is a correction to the document. None adds a feature or a module.
- **TODOS cross-reference:** `TODOS.md` has one item (design consultation after the demo). It neither blocks nor overlaps this review.
- **Distribution:** documentation only; no new artifact.
- **Findings:** No issues found at scope level.

**Reality rows:**
- REALITY: premise-table finding 7 premises, unverified=2: (1) merge-base after a normal merge gives an empty diff: TRUE for local git (line 1300); (2) the parser resolves external refs by default: TRUE (probe); (3) `resolve.external: false` is the option name: TRUE (probe; previously unverified); (4) 17 findings = 1 P0 + 13 P1 + 3 P2: TRUE (`revised-design.md:796-814`); (5) 16 tables: TRUE (`:138-155`); (6) GitHub keeps a usable pre-merge `base.sha` after merge: UNVERIFIED (round-2 repro was local git only); (7) "Critical gaps: none remain" (`revised-design.md:347`): UNVERIFIED, contradicted by V-1 `docs/architecture/revised-design.md:347`
- REALITY: already-done pass no commits on main, nothing landed (`git log`: no commits) `docs/architecture/plan-review-2026-11-28.md:5`
- REALITY: surface-check finding `resolve.external` verified by probe; GitHub `base.sha` semantics only community-sourced (V-8) `docs/architecture/revised-design.md:233`
- REALITY: binding-decisions finding V1 option C's recommendation partly reopens round-2 Q3 (Undo/Reopen while evidence is unavailable) and V6's recommendation re-reads Q1's "saved continuation" wording; both are flagged in their questions `docs/architecture/plan-review-2026-11-28.md:1309`
- REALITY: numbers pass 118 requirement IDs traced [measured: comm of §20 rows vs RA IDs, 118 = 118, no difference]; finding counts [measured: §21 table]; lookback 30 days [owner decision UD-17]; polling 400 ms and concurrency 4/6/3 [estimated] `docs/architecture/revised-design.md:177`
- REALITY: deferred-asks pass no linked issue `docs/architecture/revised-design.md:782`
- REALITY: pr-count pass documentation-only review; no PR planned; any GitHub publishing needs owner approval (CON-05) `docs/architecture/revised-design.md:59`

### Round 3, Section 1: Architecture

**Design-twice (new module `queries/`, R2-4).**
- **Shape 1 (chosen in round 2):** a read-only `queries/` module that owns every projection (task context, cursor, decision versions, typed queue) and applies persona and epoch scoping (R2-11) in one place.
- **Shape 2:** `store/` repositories exposed read-only to `http/` and `pipeline/` directly.
- **Pick:** Shape 1. It hides scoping and projection joins behind one surface. Shape 2 would repeat the persona/epoch filter in every caller (red flag 2, information leakage).
- **Red flags on the chosen shape:** (8) hand-synced lists: the named-command allowlist vs. the commands the pipeline needs (V-13), the dependency rule vs. the module table (V-12), the error-code list (V-16), the §20 component legend (V-24). (5) one column with three meanings: `component.version` (V-2). Flags 1, 3, 4, 6 and 7: none found.

**Findings, most severe first:**

1. **V-1** [CRITICAL] (confidence: 7/10) `revised-design.md:310` — "Otherwise the result is discarded and the item is marked for re-analysis on the next run." With `:340` "Discarded, never shown | Re-analyzed on the next run", `:206` "automatic + fully covered + Ready ─► last_catchup_at = window_start = run start" and `:147` (no rule for an identical fingerprint). Nothing in §4 stores the re-analysis mark, and stage 2's candidate set (`:183-184`) doesn't include discarded items. If two personas run at once (a required test, `:519`) and a re-fetch with the same content installs a new observation number, the earlier run's cards are discarded. If that run still ends Ready, the cursor moves past the PR and that persona never gets the review item: a silent omission (NFR-RL-01). → V1 (D1 option A)
2. **V-2** [CRITICAL] (8/10) `revised-design.md:140` — "Any edit bumps `version` (part of the fact key) … verification counts only while `verified_version = version`". With `:136` "every mutable row carries `version`" and `:243` (the fact key includes `mappingVersion`). Verifying a mapping is a mutation (FR-DM-06 records the verifier), so it bumps `version`, changes every fact key for that component, marks its assessments Outdated and re-queues every persona's resolved reviews. The compare-and-swap at `:310` also discards any run in flight. → V1 (D1 option B)
3. **V-3** [CRITICAL] (8/10) `revised-design.md:145` "A new version is created only when the proposition, status or evidence set materially changes" vs `:324` "A changed Slack message cited by a decision creates a new decision version and re-queues the **decision**", and the approved C5 (line 480: a mismatch shows "Changed since analysis" and returns to Needs review). Two approved texts conflict: either a typo edit un-confirms S-1's decision, or the immutable version's stored digests never match again. → V3 (D3)
4. **V-4** [CRITICAL] (7/10) `revised-design.md:26` "it becomes a new pending version, shown as "Changed since confirmed: needs review". The earlier verifier is never shown on it" vs `requirements-analysis.md:294` SM-1 "Confirmed, flagged "Possibly changed"". §13.3 (`:479`) has no state for it, and the Catch-up discussion row (`:411`) and the link headline (PC `proposal-claude.md:322`) don't say which version drives them. Each lane could pick a different version: the P0 risk again. → V4 (D4)
5. **V-5** [INFORMATIONAL] (7/10) `revised-design.md:146` `pr_link` "UNIQUE(decision_id, pr_number)" with one `decision_version_id`, and `:307` "AI upserts touch only `ai_*` columns, and only rows still in `suggested` state". R2-14's re-judgment of a new version (`:202`) can't be stored on a confirmed or rejected pair, so a rejection made on version A silently applies to a materially different B (INV-29 says "a materially different reading never inherits them"). → V5 (D5)
6. **V-6** [INFORMATIONAL] (8/10) `revised-design.md:190-192` "the window is split into fixed slices with a saved continuation". The schema (`:138-155`) has no place for it, no allowed command writes it (`:94`), scans have no per-task row, and the resumed run's cursor target is undefined (`:206` "run start" vs `:179` "a fixed upper bound"). Also `:188` "(budgeted per run)" has no rule for an exhausted budget; the coverage line "plus known decision threads" (`:212-213`) would then be false. → V6 (D6)
7. **V-7** [INFORMATIONAL] (7/10) `revised-design.md:323` "only Retry evidence and Remind later are enabled". Link and decision-status items (`:164-165`) have no Remind later (`requirements-analysis.md:168` FR-RV-04), so the rule for Confirm link, Reject and Set status is undefined. Read literally, it also blocks Undo and Reopen, which `requirements-analysis.md:169` FR-RV-05 requires. → V1 (D1 option C)
8. **V-8** [INFORMATIONAL] (5/10) `revised-design.md:233` "Diff the configured contract file for the mapped operation at `base.sha` vs `head.sha`". Medium confidence, verify this is actually an issue: if `base.sha` is newer than the fork point (community report), a two-dot diff shows the base branch's own contract edits reversed, and only the patch cross-check (`:235`) removes them. merge-base(recorded `base.sha`, `head.sha`) is the base GitHub's PR patch uses and matches RA FR-IE-10's "(merge base → head)" (`requirements-analysis.md:141`). → V1 (D1 option D)
9. **V-9** [INFORMATIONAL] (9/10) `revised-design.md:245` "Signal C … never changes the shared score or rationale" vs `requirements-analysis.md:571` S-1 "The link has High confidence, from three signals: the explicit reference, endpoint overlap and the field citation" and `:217` NFR-TR-04 (lists "cited field use"). A requirement changed without a UD (AGENTS.md: "Do not silently modify or invent requirements"). → V7 (D7)
10. **V-10** [INFORMATIONAL] (7/10) `revised-design.md:167` "Counts are per type plus a total" vs `requirements-analysis.md:171` FR-RV-07 "Show counts (Needs review, Remind later, Resolved)". → V2 (D2 option A)
11. **V-11** [INFORMATIONAL] (6/10) `revised-design.md:223` the prefilter passes a thread only if "a candidate PR references it … or it mentions a mapped endpoint path, a changed identifier or the component name". On the follow-up catch-up the PR isn't a candidate (not updated since, `:183`), so a new thread saying only "go with display_name" is filtered out and R2-14 (`:202-204`) has nothing to judge. It works only for replies on already-known threads. → V2 (D2 option B)
12. **V-12** [INFORMATIONAL] (9/10) `revised-design.md:92` "http     → commands, pipeline", but `:114` gives `queries/` "the typed review queue" and `:703` routes FR-RV-01 through "QUERIES … HTTP /review-queue". The lint rule would block every read route. **Factual correction:** add `http → queries (read-only)`.
13. **V-13** [INFORMATIONAL] (8/10) `revised-design.md:94` "commands (named only: beginRun, submitSuggestions, finishRun)" omits observation installation, which must happen before analysis (`:179-180` "every fetched subject gets its source_observation id"; `:309` "Installation is itself compare-and-swap"). **Factual correction:** add `installObservation` to the allowlist (and the continuation writer if D6 = B).
14. **V-14** [INFORMATIONAL] (9/10) `revised-design.md:69-85` the topology diagram has no `queries/` box. Stale after R2-4. **Factual correction:** add it, with the http and pipeline read arrows.
15. **V-15** [INFORMATIONAL] (8/10) `revised-design.md:144` `decision` has `confirmed_version_id` and `human_status`. Only Confirmed binds to a version; Unresolved, Not a decision and Superseded (FR-DL-10) don't, against INV-29 (`:387`) "A human status and attribution refer to one immutable decision version". **Factual correction:** replace `confirmed_version_id` with `human_version_id` (the version any human status applies to).

**Dispositions (Section 1):** V-1, V-2, V-7, V-8 accepted (D1, all four). V-10, V-11 accepted (D2, both). V-3 accepted as A (D3). V-4 accepted as A (D4). V-5 accepted as A (D5). V-6 accepted as A, in memory (D6); V-13's continuation writer is therefore not needed. V-9 accepted as A, UD-18 (D7). V-12, V-13 (`installObservation` only), V-14, V-15: factual corrections, no behavior change, applied with the documentation edit.

### Round 3, Section 2: Code quality

All findings are documentation accuracy issues in the round-2 text. Most severe first:

16. **V-16** [INFORMATIONAL] (9/10) `revised-design.md:284` "The codes are PC's plus `RESET`." vs `:299` "the response is `409 CHANGED`". **Factual correction:** "PC's plus `RESET` and `CHANGED`".
17. **V-17** [INFORMATIONAL] (8/10) `revised-design.md:178` "since = custom ?? catchup_state.window_start ?? persist(now − 14d)". `??` short-circuits, so a first-ever custom run never persists `window_start`, against `:23` "The first-run `window_start` is persisted, even when the first run is a custom range". **Factual correction:** `window_start = catchup_state.window_start ?? persist(now − 14d); since = custom ?? window_start`.
18. **V-18** [INFORMATIONAL] (9/10) `revised-design.md:380` INV-22 "`last_catchup_at` advances only on Ready" was not amended for R2-7, and `:384` INV-26 "Confirm makes no source call" was not extended to Undo (`:325` "Confirm and Undo … still make zero source calls"). **Factual correction:** INV-22 "only on an automatic, fully covered Ready run, to the covered upper bound (V6)"; INV-26 "Confirm and Undo make no source call".
19. **V-19** [INFORMATIONAL] (7/10) `revised-design.md:150` "`last_view_json` is written for every finished run" and `:208`. That includes superseded runs (`:221` "the newest run per persona × task supersedes older ones") and explain runs (`:218`), either of which would overwrite the latest view with a stale or one-card list. **Factual correction (follows the approved supersede rule):** only the newest catch-up run for persona × task writes `last_view_json` (compare-and-swap on `last_run_id`); an explain/retry run updates only its card's pinned assessment ID.
20. **V-20** [INFORMATIONAL] (9/10, live probe) `revised-design.md:236` "An external or unsupported `$ref` makes the result "incomplete evidence"" and `:816` "the exact `swagger-parser` option name" unverified. The probe shows the option name is right and that the parser **silently leaves** external refs in place, so nothing produces that result unless the code looks for it. "Incomplete evidence" (`:339`) is also not in RA's vocabulary (`requirements-analysis.md:216` NFR-TR-03). **Factual correction:** after parsing, walk the document and treat any `$ref` not starting with `#/` as incomplete; show "Impact uncertain" with the reason "the contract references an external file"; drop "confirm the option name" from `:236` and `:816` (verified: swagger-parser 13.1.0).
21. **V-21** [INFORMATIONAL] (7/10) `revised-design.md:307` "AI upserts touch only `ai_*` columns" is stale after R2-1: the AI inserts `decision_version` rows and moves `decision.current_version_id`. With undo-latest (`:313`), if the latest audit event on a decision is the system's new-version event, D10's "someone else's action is the latest" would make a person undo the AI's reading first. **Factual correction (D10 is about people's actions):** AI writes are `ai_*` columns, new `decision_version` rows and `current_version_id`; undo-latest considers human events only and never moves `current_version_id`.
22. **V-22** [INFORMATIONAL] (7/10) `revised-design.md:391` INV-33 "No raw source content is written outside the TTL cache (incl. `fixtures/`…)" contradicts FR-EV-02 (`requirements-analysis.md:193`): fixtures are source data by definition. **Factual correction:** "No content read from a live source is written outside the TTL cache; `fixtures/` holds only hand-written scenario content".
23. **V-23** [INFORMATIONAL] (6/10) `revised-design.md:153` and `:319` "stays charged at its reservation … until reconciled". No reconciliation step is defined anywhere. **Factual correction:** an ambiguous attempt counts against its own day's cap at its reserved cost; this release has no reconciliation step; the OpenAI project budget is the backstop.
24. **V-24** [INFORMATIONAL] (8/10) Traceability and the §21 "Where" column: the §20 legend (`revised-design.md:636-645`) has no QUERIES code although FR-RV-01 (`:703`) uses it; FR-ID-02 (`:719`) omits R2-11's server-side lock; FR-DL-01 (`:690`) and NFR-RL-01 (`:757`) omit R2-6; FR-DM-07 (`:676`) omits R2-16; §21 "Where" omits §12 for R2-4 and §10 for R2-2 and R2-3. **Factual correction:** add them.
25. **V-25** [INFORMATIONAL] (6/10) `revised-design.md:140` "'Path missing at head' (positive evidence) is kept distinct from 'could not inspect' (R2-16)". Neither §21 R2-16, §6 nor §14 says what "could not inspect" shows. **Factual correction (from FR-DM-07 and NFR-RL-01):** the mapping keeps its status and shows "Evidence unavailable"; only positive evidence marks it outdated. Add a golden test.
26. **V-26** [INFORMATIONAL] (8/10) RA v1.3 wasn't amended for four round-2 changes: R2-1 vs SM-1 "Possibly changed" (`requirements-analysis.md:294`); R2-2 vs FR-IE-10 "(merge base → head)" (`:141`) and FR-SRC-01, which lists "head SHA" but no base SHA or base branch (`:179`); R2-16 vs SM-5, which has no edit transition (`:337`); R2-17 vs FR-EV-06 "evidence opens" (`:197`), S-5 "opens the evidence" (`:591`) and §13 "evidence opens (U)" (`:611`). → V8 (D8)
27. **V-27** [INFORMATIONAL] (8/10) This file, line 30, still puts "record mode" in Increment 2, and line 1314 says RA v1.3 changed only NFR-PR-01 and UD-17. Both are superseded by R2-13 and this round. **Factual correction:** add a "superseded by round 3" note; don't rewrite history.

Shared-code opportunities: none (no code; the corrections add no duplicate mechanisms). Diagrams: V-14 is the only stale diagram.

**Dispositions (Section 2):** V-26 accepted (D8, all four: UD-19…UD-22). V-16 to V-25 and V-27: factual corrections, applied with the documentation edit.

### Round 3, Section 3: Tests

**Framework:** unknown. There is no code, and CLAUDE.md has no Testing section; §14's layers (unit, golden, API, architecture, Playwright, evals) are proposals. No framework is proposed here.

**Coverage of round-2 and round-3 behavior against the tests §14 already proposes** (`[PLANNED]` = a §14 row covers it; `[GAP→ADD]` = required proof from an approved answer or correction, added below):

```
CODE PATHS (proposed)                                        USER FLOWS
[+] commands: installObservation / submitSuggestions (R2-3)  [+] Two personas catch up on one PR at once
  ├── [PLANNED ★★★] newer observation → discard  §14:519       └── [GAP→ADD] both end with the card (V1-A)
  ├── [GAP→ADD] identical fingerprint → reuse (V1-A)         [+] Verify a mapping in Dependencies
  └── [GAP→ADD] discarded result → Partial, cursor kept        └── [GAP→ADD] no queue flood (V1-B)
[+] component.mapping_version (R2-16, V1-B)                  [+] Evidence unavailable on a link or decision
  ├── [PLANNED ★★] material edit clears verification §14:541   └── [GAP→ADD] only Retry; Undo/Reopen allowed (V1-C)
  ├── [GAP→ADD] verify/unverify → no fact-key change         [+] Edit a cited Slack message after Confirm
  └── [GAP→ADD] could not inspect → status kept (V-25)         └── [GAP→ADD] flag, keep, re-confirm clears (V3)
[+] commands: eligibility (R2-10, V1-C)                      [+] Late agreement in a new thread
  ├── [PLANNED ★★] impact actions × 4 evidence states §14:526  └── [GAP→ADD] one link, no extra impact call (V2-B)
  ├── [GAP→ADD] link + decision-status actions × 4 states
  └── [GAP→ADD] Undo/Reopen direction rule
[+] rules: contract diff (R2-2, R2-5, V1-D, V-20)
  ├── [PLANNED ★★★] open/merge/squash/rebase/release §14:521
  ├── [GAP→ADD] base.sha later than the fork point
  ├── [PLANNED ★★★] external ref → zero reads §14:531
  └── [GAP→ADD] external ref → "Impact uncertain" + reason (explicit walk)
[+] decision versions (R2-1, V3, V4, V5, V-15, V-21)
  ├── [PLANNED ★★★] confirm A, contradictory B §14:529
  ├── [GAP→ADD] typo edit: Confirmed kept, flag, re-confirm clears
  ├── [GAP→ADD] Unresolved / Not a decision bind to a version
  ├── [GAP→ADD] chip, discussion row, link headline, queue agree
  ├── [GAP→ADD] link decided on A re-queues on B (ai_* judgment)
  └── [GAP→ADD] undo-latest ignores system version events
[+] pipeline: Slack discovery (R2-6, V6)
  ├── [PLANNED ★★★] unthreaded root, old thread, overflow §14:532
  ├── [GAP→ADD] resumed retry: cursor at upper bound, no gap
  ├── [GAP→ADD] restart between retries
  └── [GAP→ADD] known-thread budget exhausted → Partial
[+] catchup_state (R2-7, R2-8, V-17, V-19)
  ├── [PLANNED ★★★] custom ranges §14:533 · overlapping tasks §14:534
  ├── [GAP→ADD] first-ever custom run persists window_start
  └── [GAP→ADD] superseded or explain run never overwrites the view
[+] queries: typed queue (R2-9, V2-A)
  ├── [PLANNED ★★] per-type counts §14:535
  └── [GAP→ADD] per-state counts with per-type breakdown
[+] prefilter + re-judge (R2-14, V2-B)
  ├── [PLANNED ★★] reply on a known thread §14:539
  └── [GAP→ADD] new thread naming only the field
[+] llm spend (R2-12, V-23)
  ├── [PLANNED ★★★] race, max output, retry, restart §14:537
  └── [GAP→ADD] ambiguous attempt counts for its own day
[+] lint graph (R2-4, V-12, V-13)
  ├── [PLANNED ★★] acyclic graph §14:530
  └── [GAP→ADD] http→queries allowed; http→store and pipeline→store denied
[+] golden S-1 (V7 / UD-18) [GAP→ADD] expected link signals E + O; C on the card

LLM integration: no prompt or schema change in round 3. judge_link eval unchanged (Increment 2) [→EVAL].

COVERAGE: 13/40 paths have a planned test (33%) | Code paths: 13/35 (37%) | User flows: 0/5 (0%)
QUALITY: ★★★:8 ★★:5 | GAPS: 27, all closed by the required proof below (0 E2E needed; golden covers the flows)
```

**Required proof added to §14** (from approved answers and corrections; no new policy, no extra question):

| Behavior | Test | Value |
|---|---|---|
| Two personas on one PR both end with the card; a discarded result ends Partial and keeps the cursor | golden barrier (extend §14:519) | protects=V1-A; fails_when=identical fetch gets a new observation_no or the run ends Ready; why_new=§14:519 checks facts, not run status; seam=none; no_claim=real timing (barriers) |
| Verifying or unverifying a mapping re-queues nothing and doesn't discard an in-flight run; a material edit still does | golden (extend §14:541) | protects=V1-B; fails_when=fact key reads the row version; why_new=§14:541 covers edits only; seam=none; no_claim=none beyond protects |
| Every action on every item type × available/changed/unavailable/expired evidence, incl. Undo and Reopen; API and UI identical | table-driven component + API (extend §14:526) | protects=V1-C; fails_when=a link or decision resolves without evidence, or Undo is blocked; why_new=§14:526 covers impacts only; seam=none; no_claim=none beyond protects |
| A base-branch contract edit after the fork is never attributed to the PR, with base.sha later than the fork point | unit + Git fixture repo (extend §14:521) | protects=V1-D; fails_when=two-dot diff returns; why_new=§14:521 doesn't set base.sha past the fork; seam=none; no_claim=GitHub's real post-merge base.sha (E-8) |
| An external `$ref` shows "Impact uncertain" with its reason and zero reads | unit with instrumented resolvers (extend §14:531) | protects=V-20; fails_when=the explicit walk is removed; why_new=§14:531 checks reads, not the label; seam=none; no_claim=none beyond protects |
| Typo edit on S-1: Confirmed and verifier kept, "Changed since analysis" shown, cleared only by re-confirm; material edit → pending version | golden | protects=V3; fails_when=edits create versions or carry confirmations; why_new=no row covers edits on decisions; seam=none; no_claim=LLM materiality accuracy (fixture outputs) |
| Confirmed A + pending B: chip, Catch-up discussion row, link headline and queue item agree | golden | protects=V4; fails_when=a screen reads current instead of human version; why_new=§14:529 checks data, not every surface; seam=none; no_claim=visual layout |
| Link rejected on A re-queues on B with B's judgment; history still shows the rejection | golden | protects=V5; fails_when=AI writes over human link state or never re-queues; why_new=none covers links across versions; seam=none; no_claim=judge_link quality (fixture) |
| Unresolved and Not a decision bind to a version; undo-latest skips system version events | golden | protects=V-15, V-21; fails_when=human status loses its version or undo targets an AI event; why_new=§14:529 covers Confirm only; seam=none; no_claim=none beyond protects |
| Overflowing history, Retry twice, restart between: full coverage, cursor at the last upper bound; exhausted known-thread budget → Partial | golden (extend §14:532) | protects=V6; fails_when=cursor uses run start or budget overrun ends Ready; why_new=§14:532 has one run only; seam=none; no_claim=Slack rate limits (fixture) |
| First-ever custom run persists window_start; a superseded run and an explain run never overwrite last_view_json | golden (extend §14:533, §14:534) | protects=V-17, V-19; fails_when=`??` order or writer rule regresses; why_new=current rows don't run these orders; seam=none; no_claim=none beyond protects |
| Per-state queue counts with per-type breakdown, two personas | golden + API (extend §14:535) | protects=V2-A; fails_when=counts revert to per-type only; why_new=§14:535 asserts per-type counts; seam=none; no_claim=none beyond protects |
| Tuesday's new thread naming only display_name → exactly one link suggestion, no extra impact call | golden (extend §14:539) | protects=V2-B; fails_when=prefilter ignores known PRs; why_new=§14:539 uses a reply on a known thread; seam=none; no_claim=LLM extraction accuracy (fixture) |
| An ambiguous attempt counts for its own day only | unit (extend §14:537) | protects=V-23; fails_when=it never expires or vanishes on restart; why_new=§14:537 doesn't cross a day; seam=none; no_claim=OpenAI billing |
| Lint: http→queries allowed; http→store and pipeline→store denied; `installObservation` is the only extra pipeline command | architecture (extend §14:530) | protects=V-12, V-13; fails_when=the allowlist drifts; why_new=§14:530 checks acyclicity only; seam=none; no_claim=none beyond protects |
| "Could not inspect" leaves a mapping's status unchanged and shows "Evidence unavailable" | golden | protects=V-25; fails_when=a fetch failure marks the mapping outdated; why_new=no row; seam=none; no_claim=none beyond protects |
| S-1's expected link signals are E + O, with C on the card | golden (update the S-1 expectation) | protects=V7/UD-18; fails_when=C re-enters the shared score; why_new=S-1 golden still expects C; seam=none; no_claim=none beyond protects |

**Tests made obsolete:** none. Four §14 rows are extended rather than duplicated (§14:519, :526, :535, :541).
**Regression rule:** no existing code, so no running behavior is at risk; the proposals change only planned behavior.
**Test plan artifact:** `~/.gstack/projects/Final_Project/karthikeyank-unknown-eng-review-test-plan-20261128-234634.md` (local to the reviewer's machine).

**Dispositions (Section 3):** 27 gaps found; all are required proof of approved answers or corrections, so all are accepted with them. No pending test decision.

### Round 3, Section 4: Performance

28. **V-28** [INFORMATIONAL] (confidence: 5/10) `revised-design.md:185` "history(oldest = since − lookback)". Medium confidence, verify this is actually an issue: with the default 14-day window, UD-17's 30-day lookback reads about 3× the history pages per whitelisted channel per run [estimated], against NFR-PF-01 (cold ≤ 20 s p90) and Slack rate limits. Scale unknown until E-3. **Disposition:** no change; E-3 (Increment 2) already measures cold latency end to end, and the TTL cache plus V6's slices bound repeat reads.
29. **V-29** [INFORMATIONAL] (6/10) `revised-design.md:147` `source_observation` gets a row per install. Without fingerprint reuse that's one row per subject per fetch; V1-A's reuse limits growth to real content changes (tens of rows per study session [estimated]). **Disposition:** resolved by D1 (V1-A).
30. **V-30** [INFORMATIONAL] (5/10) `revised-design.md:317` worst-case reservation per attempt. Medium confidence: with LLM concurrency 4 (`:326`), four in-flight worst-case reservations can refuse calls near the cap that actual spend would allow. Scale unknown (depends on `max_output_tokens`). **Disposition:** no change; keep `max_output_tokens` tight per task in `config/` and watch refusals in E-3.

No queries in loops, unbounded queries or missing indexes were found in the round-2 text: every new table is keyed by its lookup columns (`source_observation` by subject, `decision_version` by decision).

**Dispositions (Section 4):** V-28 and V-30 noted, no change (E-3 watches them). V-29 resolved by D1 (V1-A).

### Round 3: Outside voice (Codex, completed)

Provider: Codex `codex exec`, model gpt-6.2-astra (gstack catalog), read-only sandbox, 5-minute cap. Input: the round-3 findings and approved decisions (truncated at 30 KB; Codex was told to read the rest, `revised-design.md` and RA from the repo). Output validated: `OUTSIDE_STATUS: completed`. Codex also wrote the round-2 findings, so its agreement with them is one datum.

```
CODEX SAYS (plan review — outside voice):
════════════════════════════════════════════════════════════
1. High — A component edit can still publish stale evidence. R2-3 tracks only slack_thread and pr observations. Two runs can read the same PR and mapping but different component blobs at the default-branch head. Both pass the publication check, so the slower run can point the review back to the older citation. The blob in the fact key distinguishes the assessments but does not protect the current-review pointer. revised-design.md:147, :148, :240, :310; requirements-analysis.md:141.
2. High — A scan can consume the only trigger for link judging. A scan creates decision version B but does "no link judging." A later catch-up can find both the PR and B unchanged, so neither qualifies for R2-14. V2 widens the thread filter but does not identify an unjudged decision-version/PR pair. The same omission affects pairs beyond the configured PR cap. Test scan-first ordering and a matching PR just beyond the cap. revised-design.md:183, :202–204, :215–216; plan-review-2026-11-28.md:1589; requirements-analysis.md:152.
3. High — V6 can keep an automatic catch-up Partial forever. With 11 known threads and a budget of 10, rotating the first thread changes which ten get read, but every run still exhausts its budget. The bookmark also uses only persona and task, so a Friday-only custom run and a Monday-start automatic run share a key. Track completed work against one fixed window and run kind. Test eventual Ready with 11 threads and an intervening custom run. revised-design.md:179, :187–192, :206–207; plan-review-2026-11-28.md:1479, :1749; requirements-analysis.md:340.
4. High — Re-confirmation can attest to an edit the verifier never saw. The status request carries versionId, row version and epoch. V3 allows a cited-message edit to leave the decision version unchanged, then saves "fresh fingerprints" on re-confirmation. If a second edit is observed after the verifier reads the first, the command has no specified comparison to the evidence actually displayed. Require that comparison before attaching the verifier. revised-design.md:145, :299, :325; plan-review-2026-11-28.md:1630; requirements-analysis.md:275.
5. High — Three approved rules disagree on what a typo does. V3's proof says the flag "clears only after re-confirm." UD-19 says "until re-read or re-confirmed." Following V3 also creates a fresh version, which triggers V5's rule to reopen every decided link when the current version advances, even though the proposition is unchanged. Specify who clears the flag and whether a fingerprint-only version invalidates a link. Separately, V5's material-change requeue needs an SM-2 amendment: SM-2 still suppresses a rejected link "unless the PR changes." plan-review-2026-11-28.md:1638, :1715, :1837; revised-design.md:145–146; requirements-analysis.md:304.
6. High — The post-merge diff can be empty despite positive PR evidence. If the returned base already contains the PR head, V1-D computes merge-base = head. Both commits are retrievable and the PR patch can show a removal, yet the contract comparison is empty. The fallback covers missing evidence, not disagreement between two available sources. Require that case to produce uncertainty, and run the live E-8 check before freezing the GitHub adapter contract. revised-design.md:234–235, :601–604, :625; plan-review-2026-11-28.md:1473, :1550.
7. High — Task membership can change without invalidating an in-flight run. Removing a component from a task changes task_component. V1-B increments mapping_version only for paths, endpoints and response identifiers. A run admitted before unlinking can therefore publish the removed component's card and advance the task cursor. Test unlinking and adding a component between admission and publication. revised-design.md:143, :179–181, :206, :310; plan-review-2026-11-28.md:1546; requirements-analysis.md:107, :122.
8. Medium — V-19 cannot identify which saved view an explanation retry should update. The retry accepts only {prNumber, componentId}, while saved views belong to (persona_id, task_id). Two tasks can share that pair, and a newer catch-up can replace either view before the retry finishes. "Updates only its card's pinned assessment ID" still permits changing the wrong view. Bind the retry to its originating task and displayed run, or keep it out of saved views. revised-design.md:143, :150, :291, :534; plan-review-2026-11-28.md:1391.
9. Medium — The shared confidence rule assigns two scores to the same evidence. "High = E" and "Medium = … E with S = unrelated" both match an explicit PR reference contradicted by the semantic judgment. V7's S-1 test exercises only the agreeing case. Specify precedence and test the contradictory pair against FR-DL-06's explicit-reference rule. revised-design.md:245–248; requirements-analysis.md:153; plan-review-2026-11-28.md:1486.
10. Medium — Idle PRs miss two promised invalidations. Candidate discovery revisits old PRs for component-blob or mapping changes. It has no trigger for a rules-version change, which must reopen reviews, or a prompt/model change, which must regenerate the explanation while preserving review state. Neither change updates the PR timestamp. Test both against a resolved PR outside the window. revised-design.md:183–184, :198, :243; requirements-analysis.md:141, :550.

Recommendation: Return the plan for correction before architecture approval because the specified tests can pass while a stale citation becomes current, a required link is skipped, or an automatic catch-up never finishes.

VERDICT: FINDINGS
════════════════════════════════════════════════════════════
```

**Cross-model tension: each finding verified by Claude against the documents.**

| # | Verdict | Evidence | Disposition |
|---|---|---|---|
| OV-1 | Confirmed (8/10) | `revised-design.md:147` "`subject_kind` (slack_thread, pr)"; citations read the component at head (`:240`) | **Correction (completes INV-27, "the exact source observation"):** add `subject_kind = component` (fingerprint = blob SHAs of the component's paths at default-branch head); review pointers compare-and-swap on it too |
| OV-2 | Confirmed (8/10) | `:216` scan does "no link judging"; `:202-204` "new or materially changed decision versions" is undefined across runs | **Correction (completes R2-14):** the trigger is any (current decision version, known relevant PR) pair with no judgment on that version, whichever run created the version; pairs beyond the cap rotate, least recently judged first, and the card says "N more possible links not checked yet" |
| OV-3 | Confirmed (9/10) | V6 accepted scope: "An exhausted known-thread budget makes the run Partial" | **Reopens V6** → V9 (D9) |
| OV-4 | Confirmed (8/10) | `:299` status request has `versionId` only; V3 keeps the version on a non-material edit | **Correction (completes V3):** a status or re-confirm request carries the thread observation ID that was displayed; a different current observation returns `409 CHANGED` |
| OV-5 | Confirmed (9/10) | V3 scope "clears only after re-confirm" vs V8/UD-19 "until re-read or re-confirmed"; V5 option text "when the decision's current version moves past it" vs D5's question "changes materially"; RA SM-2 `requirements-analysis.md:304` | **Corrections:** (a) UD-19 wording follows V3: the flag clears only on re-confirm, or a material re-read replaces it with "Changed since confirmed — needs review"; (b) V5 triggers only on a material new version; a re-confirm version (`material_change_from` empty) keeps link bindings current. (c) SM-2 still suppresses rejected links "unless the PR changes" → V11 (D11) |
| OV-6 | Confirmed (8/10, local probe) | Probe `revpatch.cjs` (sha256 `57f5360d…`): after a normal merge, merge-base(main, head) = head; reverse-applying the PR's own hunks to the contract at head returned exactly the fork-point contract | **Reopens V1-D** → V10 (D10). Under either option: "the PR patch touches the contract file but the contract diff is empty" → "Impact uncertain" (completes `:338` "Nothing silently becomes 'no change'") |
| OV-7 | Confirmed (7/10) | `:143` `task_component`; the run captures only the mapping version (`:179-180`) | **Correction (completes R2-3):** a run also captures a per-task `task_version` (bumped when task_component changes); card publication and the cursor compare-and-swap on it |
| OV-8 | Confirmed (8/10) | `:291` retry takes `{prNumber, componentId}`; `last_view_json` is per (persona, task) | **Correction to V-19:** the retry carries `taskId` and `runId`; it updates that view only if `last_run_id` still equals `runId` |
| OV-9 | Confirmed (9/10), pre-existing from PC `proposal-claude.md:316-317`, repeated by R2-15 `:246-247` | the two rules overlap for E with S = unrelated; FR-DL-06 `requirements-analysis.md:153` says explicit reference is "high confidence" | **Policy** → V12 (D12) |
| OV-10 | Confirmed (7/10), pre-existing (OVC3) | `:183-184` re-checks idle PRs only on blob or mapping change; the fact key includes `rulesVersion` (`:243`) | **Correction (completes FR-IE-10):** stage 2 also re-checks stored assessments whose rules version, prompt version or model differ from current; only a rules-version change re-queues reviews |

Codex's verdict, "return for correction before architecture approval", agrees with this review's: the corrections are documentation edits and need no new architecture.

## Decision ledger (round 3)

### V1: Four round-2 fixes with one clear remedy each (V-1, V-2, V-7, V-8), multiSelect
Finding: V-1 (CRITICAL 7/10, `revised-design.md:310`), V-2 (CRITICAL 8/10, `:140`), V-7 (INFO 7/10, `:323`), V-8 (INFO 5/10, `:233`); reviewer Claude
Plan baseline: round-2 corrections R2-3, R2-16, R2-10 and R2-2 as written, approved by round-2 Q1 (line 1307) and Q3 (line 1309)
Runtime evidence: no code. V-8's premise is a community report only; V-1, V-2 and V-7 are read from the document.
Comparison grid (each row independent; selected = adopt):
| Choice | Current | If selected | If not selected |
|---|---|---|---|
| A: V-1 losing run | stale result discarded; run may still end Ready; no stored mark | identical fingerprint reuses the current observation; a run with any discarded result ends Partial with "Newer results arrived during this catch-up. [Refresh]"; the cursor doesn't move | current text |
| B: V-2 mapping version | one `version` for concurrency, fact key and verification | `version` stays the concurrency token; new `mapping_version` bumps only on paths, endpoints or response identifiers; fact key and `verified_version` use it | current text |
| C: V-7 unavailable evidence | "only Retry and Remind later" (impacts) | no item of any type can be resolved while unavailable; Undo/Reopen toward Needs review or Suggested stay enabled; Undo that would restore a resolved state waits; Remind later only for impacts | current text (Q3 literal) |
| D: V-8 contract diff base | `base.sha` vs `head.sha` + patch cross-check | merge-base(recorded `base.sha`, `head.sha`) vs `head.sha` (GitHub compare) + the same patch cross-check; post-merge `base.sha` added to E-8 | current text |
| V2–V7 | pending | pending | pending |
Question D1:
D1 — Which of these four round-2 fixes should the design adopt? (select any; unselected items keep the current text)
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, findings V-1, V-2, V-7, V-8.
ELI10: Four round-2 corrections still leave a way for the app to quietly show the wrong thing or flood the queue. They're independent, so pick any. (A) When two people run a catch-up at the same moment, the slower run's cards are thrown away, and that catch-up can still count as complete, so its user never sees the change (revised-design.md:310, :206). (B) Verifying a mapping bumps the same version number the re-review rule watches, so every finished review for that component comes back (:140, :243). (C) "Only Retry and Remind later while evidence is unavailable" is written for impacts; links and decisions have no Remind later, and the literal rule also blocks Undo and Reopen, which FR-RV-05 requires (:323; requirements-analysis.md:169). (D) The contract diff compares base.sha to head.sha directly; if GitHub's base.sha is newer than the fork point, the base branch's own edits show up reversed and only the patch cross-check removes them (:233; medium confidence).
Stakes if we pick wrong: a returning developer misses a breaking change, the queue floods after a routine verify, or a link gets resolved with no evidence.
Recommendation: select all four because each closes a silent or noisy failure for under an hour of CC time; C partly reopens round-2 Q3 only to keep Undo and Reopen working.
Note: options differ in kind (independent fixes), not coverage — no completeness score.
Pros / cons:
A) V-1 Losing run ends Partial (recommended)
  ✅ A re-fetch with identical content reuses the current observation, so two runs on one PR stop discarding each other
  ✅ A run with a discarded result ends Partial with a Refresh notice, and the cursor stays, so the change is covered next time
  ❌ One more Partial cause and notice to test (human: ~3h / CC: ~30min)
B) V-2 Separate mapping version (recommended)
  ✅ Verify, unverify and the outdated flag stop changing the fact key, so reviews re-queue only on real mapping edits
  ✅ verified_version compares against mapping_version, which only paths, endpoints and response identifiers bump
  ❌ One more column and a rename across §4, §6 and the fact key (human: ~1h / CC: ~15min)
C) V-7 Unavailable-evidence rule (recommended)
  ✅ While evidence is unavailable, no impact, link or decision can be resolved; each disabled button gives the reason
  ✅ Undo and Reopen that move an item back to Needs review or Suggested stay enabled, so FR-RV-05 holds
  ❌ Undo that would restore a resolved state waits for evidence; partly reopens owner answer Q3 (human: ~3h / CC: ~30min)
D) V-8 Three-dot contract diff (recommended)
  ✅ Diffs the contract at merge-base(recorded base.sha, head.sha), the same base GitHub's PR patch uses
  ✅ Matches RA FR-IE-10's "merge base → head" wording, so RA needs only a clarification
  ❌ One more GitHub compare call per PR revision; post-merge base.sha still needs E-8 (human: ~2h / CC: ~20min)
Net: four independent fixes, about 1.5 hours of CC time in total, no new tables.
Header: Fixes
Options:
A) V-1 Losing run Partial (recommended)
Installing an observation whose fingerprint equals the current one reuses it. A run with any result discarded by compare-and-swap ends Partial with "Newer results arrived during this catch-up. [Refresh]", and the cursor doesn't move. Barrier test: two personas on the same PR both end with the card.
B) V-2 Separate mapping version (recommended)
component.version stays the optimistic-concurrency token. A new mapping_version bumps only when paths, endpoints or response identifiers change. The fact key, the run's captured mapping version and verified_version all use mapping_version. Test: verifying a mapping re-queues nothing.
C) V-7 Unavailable-evidence rule (recommended)
While evidence is unavailable: Confirm, Not relevant, Dismiss, Confirm link, Reject and Set status are disabled with the reason; Retry evidence is enabled; Remind later stays for impacts; Undo and Reopen that return an item to Needs review or Suggested stay enabled; Undo that would restore a resolved state waits for evidence.
D) V-8 Three-dot contract diff (recommended)
Diff the contract at merge-base(recorded base.sha, head.sha) against head.sha (GitHub compare base...head), keeping the patch cross-check. Add "post-merge base.sha" to E-8. Test: a base-branch contract edit after the fork is never attributed to the PR.

State: approved
Actual answer: A, B, C and D all selected (round-3 D1, answered 2026-11-28, batch 1)
Accepted scope: V-1, V-2, V-7 and V-8 exactly as their option descriptions state. Partly reopens round-2 Q3: while evidence is unavailable, Undo and Reopen that return an item to Needs review or Suggested stay enabled; everything else in Q3 holds. Required proof: barrier test (two personas, same PR, both end with the card; a run with a discarded result ends Partial and keeps the cursor); verifying a mapping re-queues nothing and doesn't discard an in-flight run; eligibility table test per item type x evidence state (available, changed, unavailable, expired) for every action incl. Undo and Reopen, API and UI identical; Git fixture repo: a base-branch contract edit after the fork is never attributed to the PR, in open, merge, squash and rebase cases. E-8 gains post-merge base.sha.
History: V1 option D superseded by V10 (round-3 D10 = A, batch 4) after Codex OV-6; options A-C unchanged.

### V2: Two review-queue fixes (V-10, V-11), multiSelect
Finding: V-10 (INFO 7/10, `revised-design.md:167`), V-11 (INFO 6/10, `:223`); reviewer Claude
Plan baseline: R2-9 and R2-14 as written, approved by round-2 Q1 (line 1307); C6 prefilter approved by D15 (line 485)
Runtime evidence: no code; read from the documents
Comparison grid (each row independent; selected = adopt):
| Choice | Current | If selected | If not selected |
|---|---|---|---|
| A: V-10 queue counts | per type plus a total | per state (Needs review, Remind later, Resolved) as FR-RV-07 requires, with a per-type breakdown; shared items count as Needs review while pending and Resolved once someone acts | current text, and FR-RV-07 needs an amendment |
| B: V-11 prefilter inputs | candidate PRs of this window only | also the changed fields, PR numbers and DEC refs of the task's already-known relevant PRs (bounded by config) | current text; R2-14 documented as replies-on-known-threads only |
| V1, V3–V7 | pending | pending | pending |
Question D2:
D2 — Which of these two review-queue fixes should the design adopt? (select any)
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, findings V-10 (R2-9) and V-11 (R2-14).
ELI10: (A) The queue now counts items by type (impacts, links, decisions), but the requirement asks for counts by state: Needs review, Remind later, Resolved (requirements-analysis.md:171 vs revised-design.md:167). (B) R2-14 re-links a discussion that arrives after its PR, but the catch-up's thread filter only knows the fields changed by PRs updated in this window. The day after, that PR isn't in the window, so a new "ok, go with display_name" thread is filtered out before the AI reads it (:223, :183).
Stakes if we pick wrong: the queue tabs don't match the requirement, or a late team agreement never gets linked to the PR it approved.
Recommendation: select both because each restores an approved requirement or test for under 20 minutes of CC time.
Note: options differ in kind (independent fixes), not coverage — no completeness score.
Pros / cons:
A) V-10 Counts by state (recommended)
  ✅ Tabs show Needs review, Remind later and Resolved as FR-RV-07 requires, with a per-type breakdown inside
  ✅ Shared items count as Needs review while pending and Resolved once someone acts; Remind later is impacts only
  ❌ The count query joins three item types per state (human: ~1h / CC: ~15min)
B) V-11 Filter uses known PRs (recommended)
  ✅ The thread filter also matches the changed fields, PR numbers and DEC refs of the task's known relevant PRs
  ✅ A late agreement posted as a new thread reaches extract_decisions, so R2-14's own test can pass
  ❌ A few more threads reach the AI on follow-up catch-ups, still capped by config (human: ~2h / CC: ~20min)
Net: two small fixes that line the queue and the late-link path up with RA.
Header: Queue
Options:
A) V-10 Counts by state (recommended)
Counts are per state (Needs review, Remind later, Resolved) as FR-RV-07 requires, each with a per-type breakdown. Shared link and decision items count as Needs review while pending and Resolved once anyone acts. Remind later applies to impacts only.
B) V-11 Filter uses known PRs (recommended)
In a catch-up, the thread prefilter also matches the changed identifiers, PR numbers and DEC-n references of the task's already-known relevant PRs (from stored assessments, bounded by config). Test: Tuesday's new thread naming only display_name produces exactly one link suggestion.

State: approved
Actual answer: A and B selected (round-3 D2, answered 2026-11-28, batch 1)
Accepted scope: V-10 and V-11 exactly as their option descriptions state. Required proof: golden + API: per-state counts with per-type breakdown for one item of each type and two personas; golden: Tuesday's new thread naming only display_name yields exactly one link suggestion and no extra impact-model call.
History: none

### V3: What an edit to a cited Slack message does to a decision (V-3)
Finding: V-3 (CRITICAL 8/10, `revised-design.md:145` vs `:324`); reviewer Claude
Plan baseline: R2-1 and R2-10 as written (round-2 Q1, line 1307); C5 approved by D15 (line 485: "An edited message → Changed since analysis")
Runtime evidence: no code; two approved texts conflict
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| V3 edited cited message | conflicting (R2-1 material only; R2-10 any edit) | flag "Changed since analysis" + shared queue; confirmation stays on its version; new version only on a material re-read or a human re-confirm | every digest change creates a new pending version | AI re-read decides; non-material → confirmation carried forward automatically |
| C5 digest flag (approved D15) | approved | kept | replaced by versioning on decisions | kept for material only |
| V1, V2, V4–V7 | pending | pending | pending | pending |
Question D3:
D3 — When someone edits a Slack message a decision cites, what should happen to the decision?
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, finding V-3 (R2-1 vs R2-10).
ELI10: Two approved corrections disagree. R2-1 says a new decision version appears only when the conclusion materially changes (revised-design.md:145). R2-10 says any edit to a cited message creates a new version (:324). The earlier approved C5 says an edit shows "Changed since analysis" and goes back for review. If every edit makes a new version, fixing a typo un-confirms S-1's decision. If only material changes do, the old version's stored fingerprints never match again and the flag never clears.
Stakes if we pick wrong: either confirmations vanish on typo fixes, or a human confirmation silently moves onto text nobody checked.
Recommendation: A because it keeps R2-1 and C5 as approved and leaves the "this edit doesn't matter" call to a person.
Completeness: A=9/10, B=6/10, C=5/10
Pros / cons:
A) Flag, keep, re-read (recommended)
  ✅ Matches R2-1 and C5 as approved; R2-10's sentence becomes "a material change creates a new version"
  ✅ A person, never the AI, decides that an edit didn't matter, so no confirmation moves silently
  ❌ A typo edit on a confirmed decision needs one human re-confirm to clear the flag (human: ~2h / CC: ~20min)
B) Every edit makes a version
  ✅ Simplest rule: any fingerprint change creates a new pending version
  ✅ No separate "Changed since analysis" state to track on decisions
  ❌ A typo edit un-confirms the decision and drops its verifier, against R2-1 and C5
C) AI decides materiality
  ✅ No human click for trivial edits, so fewer queue items
  ✅ The confirmation survives typo fixes automatically
  ❌ The AI moves a human confirmation onto text the person never saw: the P0 risk R2-1 fixed
Net: A costs one re-confirm per edit; B loses confirmations; C reintroduces the P0.
Header: Edits
Options:
A) Flag, keep, re-read (recommended)
An edit shows "Changed since analysis" on the decision and puts it in the shared queue. The confirmation stays on its version. The next scan or catch-up re-reads the thread: a material change creates a new pending version (R2-1); otherwise nothing changes until a person re-confirms, which saves a new version with fresh fingerprints.
B) Every edit makes a version
Any fingerprint change on a cited message creates a new pending decision version (R2-10 as written). The confirmation stays on the old version and the decision shows "Changed since confirmed: needs review".
C) AI decides materiality
An edit triggers a re-read. If the AI finds no material change, a new version is created and the human confirmation is carried forward to it automatically, with an audit row.

State: approved
Actual answer: A) Flag, keep, re-read (round-3 D3, answered 2026-11-28, batch 1)
Accepted scope: An edit to a cited message shows "Changed since analysis" on the decision and queues it (shared). The confirmation stays on its version. A re-read creates a new pending version only on a material change; a human re-confirm saves a new version with fresh fingerprints. R2-10's sentence in §9 item 9 is reworded to "a material change creates a new decision version". Required proof: golden: a typo edit on S-1 keeps Confirmed + verifier, shows the flag, and clears only after re-confirm; a material edit creates a pending version.
History: none

### V4: How a decision with a confirmed version and a newer pending version is shown (V-4)
Finding: V-4 (CRITICAL 7/10, `revised-design.md:26` vs `requirements-analysis.md:294`); reviewer Claude
Plan baseline: R2-1 (round-2 Q1, line 1307): "shown as 'Changed since confirmed: needs review'. The earlier verifier is never shown on it"; RA SM-1: "Confirmed, flagged 'Possibly changed'" (Should)
Runtime evidence: no code
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| V4 status chip, discussion row, link headline | unspecified per screen | confirmed version's status + verifier, plus warning chip "Changed since confirmed — needs review" and the new reading below; link headline treats the decision as confirmed but flagged | the new version shown as AI-inferred; "Previously confirmed by X" as history; link headline "Not a confirmed connection" |
| RA SM-1 row | "Confirmed, flagged 'Possibly changed'" | kept; label renamed via UD-19 (asked in V8) | rewritten via a larger UD |
| V3, V5 | pending | pending | pending |
Question D4:
D4 — When a confirmed decision gets a newer, different AI reading, what should every screen show?
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, finding V-4 (R2-1 display).
ELI10: R2-1 keeps a person's confirmation on the exact version they checked and puts a newer, different AI reading beside it as pending. The design labels the new version "Changed since confirmed: needs review" (revised-design.md:26). RA's SM-1 says the decision stays "Confirmed, flagged 'Possibly changed'" (requirements-analysis.md:294). No screen says which version drives the status chip, the Catch-up discussion row or the link headline, so each build lane could choose differently.
Stakes if we pick wrong: one screen shows "Confirmed" while another shows "AI-inferred" for the same decision, and users can't tell what was verified.
Recommendation: A because it matches RA SM-1, keeps the verifier on the version they checked, and gives every screen one rule.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Confirmed, flagged (recommended)
  ✅ Matches RA SM-1 and keeps the verifier visible on the version they actually checked
  ✅ One rule for the chip, the discussion row and the link headline; §13.3 gains one state row
  ❌ The old conclusion stays the headline until someone acts on the new reading (human: ~2h / CC: ~20min)
B) Newer reading first
  ✅ Users see the newest AI reading first, with the old confirmation as history
  ✅ Strictest against automation bias: nothing looks confirmed while a newer reading is open
  ❌ Contradicts RA SM-1 (needs a larger amendment), and S-1's chip flips on any material re-read
Net: A keeps verified facts on top and flags the change; B puts the unverified reading on top.
Header: Display
Options:
A) Confirmed, flagged (recommended)
Every screen shows the confirmed version's status with its verifier, plus a warning chip "Changed since confirmed — needs review" and the new AI reading below it. Link headlines say "Decision changed since confirmed: check this link". §13.3 gains this state; RA SM-1 keeps its row with the new label.
B) Newer reading first
Every screen shows the newest version as AI-inferred, with "Previously confirmed by <name>" as history. Link headlines fall back to "Not a confirmed connection" until someone confirms the new version.

State: approved
Actual answer: A) Confirmed, flagged (round-3 D4, answered 2026-11-28, batch 1)
Accepted scope: Every screen shows the confirmed version's status with its verifier plus the warning chip "Changed since confirmed — needs review" and the new AI reading below; link headlines say "Decision changed since confirmed: check this link"; §13.3 gains the state. RA SM-1 keeps its row; its label change is asked in V8 (UD-19). Required proof: golden: the chip, Catch-up discussion row, link headline and queue item agree for a decision with confirmed A and pending B.
History: none

### V5: Links decided on an older decision version (V-5)
Finding: V-5 (INFO 7/10, `revised-design.md:146`, `:307`); reviewer Claude
Plan baseline: R2-1 (links bound to the confirmed version) and R2-14 (re-judge new versions), round-2 Q1 (line 1307)
Runtime evidence: no code
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| V5 link on a newer decision version | human state kept; new judgment can't be stored; rejection carries over | human state stays bound to its version; link shows "Decision changed since this link was decided" and re-enters the shared queue; AI judgment for the new version stored in `ai_*` columns on the same row; Confirm/Reject rebinds | current text, documented |
| V4 display | pending | pending | pending |
Question D5:
D5 — What should happen to a link that a person confirmed or rejected when the decision later changes materially?
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, finding V-5 (R2-1 with R2-14).
ELI10: Links are stored once per decision-PR pair (revised-design.md:146). When the decision gets a materially new version, the AI's new judgment for that pair can't be saved if a person already confirmed or rejected it, because the AI only writes suggested rows (:307). So a rejection made on version A silently applies to a different version B, and a confirmed link can look final under a changed decision.
Stakes if we pick wrong: a real link to the new decision is hidden by an old rejection, or a link looks verified for a decision nobody re-checked.
Recommendation: A because a materially different reading shouldn't inherit human state (INV-29), and it needs no new table.
Completeness: A=9/10, B=6/10
Pros / cons:
A) Flag and re-queue (recommended)
  ✅ No human link state carries over to a materially different reading (INV-29)
  ✅ Keeps one row per pair; the AI's new judgment goes in ai_* columns, never over human state
  ❌ Three ai_* columns and one more queue reason to test (human: ~3h / CC: ~30min)
B) Keep as written
  ✅ No schema change and fewer queue items
  ✅ The decision item in the queue still prompts a re-check
  ❌ A rejection on A blocks a correct link to B until the PR head changes
Net: A spends three columns to keep human link state honest across versions.
Header: Links
Options:
A) Flag and re-queue (recommended)
A confirmed or rejected link keeps its human state on its version. When the decision's current version moves past it, the link shows "Decision changed since this link was decided" and re-enters the shared queue. The AI's judgment for the new version is stored in ai_* columns on the same row; Confirm or Reject rebinds the link to the new version.
B) Keep as written
Links stay bound to their version with no flag and no re-queue. The doc states that the decision's own queue item is the only prompt, and a rejection lasts until the PR head changes.

State: approved
Actual answer: A) Flag and re-queue (round-3 D5, answered 2026-11-28, batch 2)
Accepted scope: A confirmed or rejected link keeps its human state on its version. When the decision's current version moves past it, the link shows "Decision changed since this link was decided" and re-enters the shared queue (a Link item). The AI's judgment for the new version goes in ai_* columns on the same pr_link row (ai_decision_version_id, ai_confidence, ai_rationale); Confirm or Reject rebinds decision_version_id to the new version. Required proof: golden: reject on A, material B arrives, R2-14 re-judges: the link re-queues with B's judgment and the A rejection is still visible in history; confirm on A, B arrives: flagged, not final.
History: none

### V6: Where the Slack-history resume bookmark lives (V-6)
Finding: V-6 (INFO 8/10, `revised-design.md:190-192`, `:188`, `:206`); reviewer Claude
Plan baseline: R2-6 "saved continuation" (round-2 Q1, line 1307); UD-17 lookback (Q4)
Runtime evidence: no code
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| V6 continuation storage | "saved", location undefined | in the run registry (memory), keyed by persona × task, scans by persona; lost on restart | `continuation_json` on `catchup_state` (app table) + a `scan_state` row; written by `finishRun` |
| Cursor after a resumed run | undefined | advances only when slices cover window_start → the resumed run's upper bound; lands on that bound | same |
| Known-thread budget exhausted | undefined | run ends Partial; least recently refreshed threads go first next time | same |
| UD-17 lookback (Q4) | approved | unchanged | unchanged |
Question D6:
D6 — Where should the "resume where it stopped" bookmark for long Slack histories live?
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, finding V-6 (R2-6).
ELI10: R2-6 reads a long Slack history in slices so Retry can continue where it stopped (revised-design.md:190-192). The schema has no place for that bookmark, no command may write it (:94), scans have no per-task row, and the doc doesn't say where the cursor lands after a resumed run (:206 says "run start", :179 says a fixed upper bound). Both options below also fix the cursor rule and say that running out of the known-thread budget makes the run Partial.
Stakes if we pick wrong: a long history never finishes, or the cursor skips the gap between the first try and the retry.
Recommendation: A because it is just as correct (the cursor doesn't move until coverage is complete) with no schema or reset change; only a restart costs time.
Note: options differ in kind (where state lives), not coverage — no completeness score.
Pros / cons:
A) In memory (recommended)
  ✅ No schema, command or reset change; the bookmark dies with the run registry
  ✅ Same correctness as a saved bookmark, because the cursor waits for full coverage
  ❌ After a restart, a very long history may need several Retries again (human: ~3h / CC: ~30min)
B) Saved in the database
  ✅ Survives restarts and redeploys
  ✅ Matches R2-6's "saved" wording literally
  ❌ One more column, one more table, and reset and supersede cases to test (human: ~6h / CC: ~1h)
Net: same correctness either way; A trades restart speed for a smaller design.
Header: Resume
Options:
A) In memory (recommended)
The slice bookmark lives in the run registry, keyed by persona × task (scans: by persona). A restart loses it and Retry starts from the window start. The cursor advances only when slices cover window_start through the resumed run's upper bound, and lands on that bound. An exhausted known-thread budget makes the run Partial; least recently refreshed threads go first next time.
B) Saved in the database
continuation_json on catchup_state (app table, cleared by reset) and a scan_state row for scans, written by finishRun (added to the named commands). Same cursor and budget rules as A.

State: approved
Actual answer: A) In memory (round-3 D6, answered 2026-11-28, batch 2)
Accepted scope: The slice bookmark lives in the run registry keyed by persona x task (scans: by persona); a restart loses it and Retry starts from the window start. The cursor advances only when slices cover window_start through the resumed run's upper bound and lands on that bound. An exhausted known-thread budget makes the run Partial; least recently refreshed threads go first next time. R2-6's "saved continuation" is reworded to "an in-memory continuation". No schema or named-command change. Required proof: golden: more history than one run can read, Retry twice: full coverage, cursor at the last run's upper bound, no gap; restart between retries: still correct; budget exhaustion: Partial with honest coverage line.
History: Budget sentence and bookmark key superseded by V9 (round-3 D9 = A, batch 4) after Codex OV-3; in-memory storage and cursor rule unchanged.

### V7: R2-15 vs RA S-1's expected link signals (V-9)
Finding: V-9 (INFO 9/10, `revised-design.md:245` vs `requirements-analysis.md:571`, `:217`); reviewer Claude
Plan baseline: R2-15 (round-2 Q1, line 1307); RA §12 S-1 and NFR-TR-04 as written
Runtime evidence: no code
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| V7 shared link score | E, O, T, S only (R2-15) | kept | C restored to the shared score (R2-15 reverted) |
| RA S-1 expected signals | "explicit reference, endpoint overlap and the field citation" | amended via UD-18: High from E (+O); citation shown on the task card | unchanged |
| RA NFR-TR-04 | lists cited field use | note: cited field use is shown per task and doesn't change the shared score | unchanged |
Question D7:
D7 — R2-15 changed which signals count toward the team's shared link score. Amend the requirements, or undo R2-15?
Project/branch/task: main (no commits); round-3 check of revised-design.md §21, finding V-9 (R2-15 vs RA).
ELI10: R2-15 stops a per-component field citation from changing the team's shared link score, so opening a different task can't change the team's link (revised-design.md:245). But RA's reference scenario still expects S-1's link to be "High confidence, from three signals: the explicit reference, endpoint overlap and the field citation" (requirements-analysis.md:571), and NFR-TR-04 lists "cited field use" (:217). A requirement changed without a recorded user decision, which AGENTS.md forbids.
Stakes if we pick wrong: the golden test for S-1 and the design disagree, or the shared link rationale goes back to depending on which task ran last.
Recommendation: A because it keeps the correctness fix and S-1 still reaches High from the explicit reference alone.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Amend RA (UD-18) (recommended)
  ✅ Keeps R2-15's fix: the team's link rationale no longer depends on which task was opened
  ✅ S-1 still reaches High (E alone is High), so the demo outcome doesn't change
  ❌ One more UD and two RA edits to review (human: ~30min / CC: ~10min)
B) Revert R2-15
  ✅ RA stays exactly as written
  ✅ All five signals show in one place on the link
  ❌ The shared score and rationale change with whichever task ran last: the bug Codex found
Net: A records the requirement change; B reopens a correctness bug to avoid it.
Header: R2-15
Options:
A) Amend RA (UD-18) (recommended)
New UD-18: S-1 expects High confidence from the explicit reference and endpoint overlap; the field citation shows on the task's card as corroboration. NFR-TR-04 notes that cited field use is shown per task and never changes the shared score.
B) Revert R2-15
Signal C goes back into the shared link score and rationale (PC §4.5 table). RA stays as written. The task-dependence Codex reported is accepted and documented.

State: approved
Actual answer: A) Amend RA (UD-18) (round-3 D7, answered 2026-11-28, batch 2)
Accepted scope: New UD-18 in RA §11.4: S-1 expects High confidence from the explicit reference and endpoint overlap, with the field citation shown on the task's card as corroboration; NFR-TR-04 gains a note that cited field use is shown per task and never changes the shared score. R2-15 stays. Required proof: golden S-1 expected signals updated; R2-15's two-task golden stays.
History: none

### V8: Requirement amendments for four round-2 changes (V-26), multiSelect
Finding: V-26 (INFO 8/10, `requirements-analysis.md:294`, `:141`, `:179`, `:337`, `:197`, `:591`, `:611`); reviewer Claude
Plan baseline: RA v1.3 as written; R2-1, R2-2 (as refined by D1-D), R2-16 (as refined by D1-B) and R2-17 approved by round-2 Q1; display rule approved by D4 = A
Runtime evidence: none needed (documents only)
Comparison grid (each row independent; selected = amend RA):
| Choice | Current RA text | If selected | If not selected |
|---|---|---|---|
| A: UD-19 SM-1 | "Confirmed \| A later message changes or reopens it (Should) \| System \| Confirmed, flagged 'Possibly changed'" | that row becomes Must and reads: a materially different re-read keeps Confirmed, flagged "Changed since confirmed — needs review", with the new reading as a pending version; an edit to a cited message flags "Changed since analysis" (D3) | design label and RA label differ; RA keeps "Possibly changed" as a Should |
| B: UD-20 FR-IE-10 + FR-SRC-01 | "(merge base → head)"; reads "head SHA" | "(merge base of the PR's recorded base commit and its head → head)"; FR-SRC-01 also reads base SHA and base branch | RA reads ambiguously; FR-SRC-01 doesn't list fields the design reads |
| C: UD-21 SM-5 | no edit transition | adds "Verified \| a path, endpoint or response identifier is edited \| Member \| Not verified"; "could not inspect" leaves the status unchanged | design clears verification on edit without an RA basis |
| D: UD-22 FR-EV-06, §12 S-5, §13 | "evidence opens" | "full-evidence expansions ('expanded full evidence'); inline-excerpt use is recorded by think-aloud observation; detection is reported separately" | the study log's measure differs from RA's wording |
| V1–V7 | approved | unchanged | unchanged |
Question D8:
D8 — Which requirement amendments should RA v1.4 record? (select any; unselected rows leave RA as written)
Project/branch/task: main (no commits); round-3 check of RA v1.3 against revised-design.md §21, finding V-26.
ELI10: RA is the source of truth, and AGENTS.md forbids changing requirements silently. Four round-2 changes did change behavior that RA still describes the old way. (A) RA's SM-1 says a changed confirmed decision is flagged "Possibly changed" and calls it a Should; the design (and your D4 answer) uses "Changed since confirmed — needs review" and needs it as a Must (requirements-analysis.md:294). (B) FR-IE-10 says "merge base → head" without saying whose merge base, and FR-SRC-01 doesn't list the base SHA the design reads (:141, :179). (C) SM-5 has no rule that editing a verified mapping clears verification (:337). (D) The study measure is still "evidence opens", but R2-17 measures "expanded full evidence" plus think-aloud (:197, :591, :611).
Stakes if we pick wrong: tests written from RA and tests written from the design disagree, and the paper's measure doesn't match the requirement.
Recommendation: select all four because each records a change you already approved, and none adds new behavior.
Note: options differ in kind (independent amendments), not coverage — no completeness score.
Pros / cons:
A) UD-19 SM-1 changed decision (recommended)
  ✅ RA and the design use one label, "Changed since confirmed — needs review", on every screen
  ✅ Records that this integrity rule is a Must, as R2-1's P0 fix needs
  ❌ Moves part of FR-DL-12 from Should to Must, which adds build scope today (human: ~15min / CC: ~5min)
B) UD-20 Contract diff base (recommended)
  ✅ FR-IE-10 names the exact base: the merge base of the PR's recorded base commit and head
  ✅ FR-SRC-01 lists the base SHA and base branch the adapter must read
  ❌ Two more RA edits to review (human: ~10min / CC: ~5min)
C) UD-21 Mapping edit clears verify (recommended)
  ✅ SM-5 gains the edit transition, so a verifier never vouches for a mapping they didn't see
  ✅ States that "could not inspect" leaves the status alone; only positive evidence marks it outdated
  ❌ One more SM row and test (human: ~10min / CC: ~5min)
D) UD-22 Study evidence measure (recommended)
  ✅ FR-EV-06, S-5 and the §13 risk table match what the log actually records
  ✅ Keeps "didn't expand" from being read as "didn't check" in the paper
  ❌ Changes the wording of a study measure the course write-up may quote (human: ~10min / CC: ~5min)
Net: four bookkeeping amendments that bring RA in line with decisions already made.
Header: RA v1.4
Options:
A) UD-19 SM-1 changed decision (recommended)
SM-1's "A later message changes or reopens it" row becomes Must: a materially different re-read keeps Confirmed, flagged "Changed since confirmed — needs review", with the new reading as a pending version; an edited cited message flags "Changed since analysis" until re-read or re-confirmed. FR-DL-12 notes the Must part.
B) UD-20 Contract diff base (recommended)
FR-IE-10 reads "(merge base of the PR's recorded base commit and its head → head)". FR-SRC-01 also reads the PR's base SHA and base branch.
C) UD-21 Mapping edit clears verify (recommended)
SM-5 adds "Verified | a path, endpoint or response identifier is edited | Member | Not verified". "Could not inspect" leaves the status unchanged and shows "Evidence unavailable".
D) UD-22 Study evidence measure (recommended)
FR-EV-06 records "expanded full evidence" instead of "evidence opens"; inline-excerpt use is recorded by think-aloud observation, and detection is reported separately. §12 S-5 and the §13 risk table match.

State: approved
Actual answer: A, B, C and D all selected (round-3 D8, answered 2026-11-28, batch 3)
Accepted scope: RA v1.4 records UD-19 (SM-1 row becomes Must with the "Changed since confirmed — needs review" label; edited cited message flags "Changed since analysis"; FR-DL-12 notes the Must part), UD-20 (FR-IE-10 base wording; FR-SRC-01 reads base SHA and base branch), UD-21 (SM-5 edit transition; "could not inspect" leaves the status unchanged) and UD-22 (FR-EV-06, §12 S-5 and the §13 risk table use "expanded full evidence" plus think-aloud; detection reported separately), exactly as the option descriptions state. UD-18 comes from V7. No new behavior beyond V1–V7.
History: none

### V9: Known-thread refresh budget and the resume key (OV-3, reopens V6)
Finding: OV-3 (High per Codex; Claude 9/10, V6 accepted scope); reviewer Codex, verified by Claude
Plan baseline: V6 approved (D6 = A): "An exhausted known-thread budget makes the run Partial; least recently refreshed threads go first next time"; bookmark keyed by persona × task
Runtime evidence: no code. Reasoning: with 11 known threads and a budget of 10, every automatic run exhausts the budget, so it ends Partial and the cursor never moves.
Comparison grid:
| Choice | Current (V6) | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| Budget exhausted | run ends Partial | run can still be Ready; refresh rotates by oldest thread observation; each refresh reads every reply since that thread's last observation; coverage line says "known decision threads refreshed: 10 of 11" | run ends Partial | unchanged until E-1/E-3 measure thread counts | unchanged, recorded unresolved |
| Resume key | persona × task | persona × task × window kind × since × upper bound | persona × task | unchanged | unchanged |
| Cursor rule (V6) | waits for full window coverage | unchanged | unchanged | unchanged | unchanged |
| In-memory bookmark (V6) | approved | unchanged | unchanged | unchanged | unchanged |
Question D9:
D9 — Should running out of the known-thread refresh budget stop a catch-up from completing? (Codex finding 3; reopens your D6 answer)
Project/branch/task: main (no commits); round-3 outside voice, finding OV-3 on V6 (R2-6).
ELI10: Your D6 answer said a catch-up that runs out of its budget for re-reading known decision threads ends Partial. Codex showed that once a team has more known threads than the budget (say 11 with a budget of 10), every catch-up runs out, so every one ends Partial and the "since your last catch-up" point never moves. The fix: rotate which threads get refreshed (oldest first), read every reply since that thread was last read so nothing is skipped, show "10 of 11 refreshed" on the coverage line, and let the run still finish Ready. It also keys the resume bookmark by the exact window, so a custom-range run can't pick up an automatic run's bookmark.
Stakes if we pick wrong: users see the same old changes forever because the window never advances, or a custom run resumes the wrong window.
Recommendation: A because nothing is skipped (each thread reads all replies since its own last read) and the run can complete.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Apply this change (recommended)
  ✅ A run can end Ready even with more known threads than the budget, so the window advances
  ✅ Nothing is skipped: each refreshed thread reads every reply since its own last observation
  ❌ An unrefreshed thread's new reply shows up one or more catch-ups later (human: ~2h / CC: ~20min)
B) Keep this row's current value
  ✅ No change to the approved D6 text
  ✅ Partial always means "something wasn't re-read this time"
  ❌ Past the budget, every catch-up stays Partial and the window never moves
C) Investigate before choosing
  ✅ E-1 and E-3 would show how many known threads a real team has
  ✅ Avoids changing a rule that may never be hit at study scale
  ❌ Leaves a known livelock in the spec while lanes build against it
D) Defer this proposed change only
  ✅ Keeps today's review moving; the issue is recorded as unresolved
  ✅ Other approved V6 rules stay as they are
  ❌ The doc ships with the livelock; someone must reopen it before WP5
Net: A trades a short delay on some old threads for a catch-up that always finishes.
Header: Budget
Options:
A) Apply this change (recommended)
An exhausted known-thread budget no longer makes the run Partial. Threads refresh oldest-observation first; each refresh reads every reply since that thread's last observation; the coverage line says "known decision threads refreshed: N of M". The in-memory bookmark is keyed by persona × task × window kind × since × upper bound. Test: 11 threads, budget 10, an intervening custom run: the automatic run ends Ready and every thread is read within two runs.
B) Keep this row's current value
Keep V6 as approved: an exhausted budget makes the run Partial, and the bookmark key stays persona × task. Document that a team above the budget never reaches Ready.
C) Investigate before choosing
Leave V6 unchanged and decide after E-1 and E-3 report the real number of known decision threads per channel. No other rule changes.
D) Defer this proposed change only
Leave V6 unchanged and list this as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-3 D9, answered 2026-11-28, batch 4)
Accepted scope: An exhausted known-thread budget no longer makes the run Partial. Threads refresh oldest-observation first; each refresh reads every reply since that thread's last observation; the coverage line says "known decision threads refreshed: N of M". The in-memory bookmark is keyed by persona x task x window kind x since x upper bound. Supersedes V6's budget sentence and key; V6's in-memory storage and cursor rule stand. Required proof: golden: 11 threads, budget 10, an intervening custom run: the automatic run ends Ready and every thread is read within two runs.
History: Reopened payload of V6 (D6 = A, batch 2). Reason: Codex OV-3 showed the approved budget rule never lets a team above the budget reach Ready.

### V10: How the contract's base version is obtained (OV-6, reopens V1-D)
Finding: OV-6 (High per Codex; Claude 8/10, local probe `revpatch.cjs` sha256 `57f5360d…`); reviewer Codex, verified by Claude
Plan baseline: V1-D approved (D1): merge-base(recorded base.sha, head.sha) vs head.sha + patch cross-check; E-8 gains post-merge base.sha
Runtime evidence: local Git fixture only. After a normal merge, merge-base(main, head) = head. Reverse-applying the PR's own hunks to the contract at head recovered exactly the fork-point contract, without main's later edit. GitHub's real `patch` field and post-merge `base.sha` are not probed (no repo; creating one needs owner approval, CON-05).
Comparison grid:
| Choice | Current (V1-D) | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| Base contract source | contract at merge-base(recorded base.sha, head.sha) | reverse-apply the PR's own file patch to the contract at head.sha; base.sha not needed | V1-D | unchanged until E-8 runs on a real PR | unchanged, recorded unresolved |
| Disagreement guard | none | patch touches the contract but diff empty → "Impact uncertain" | same guard | same guard | same guard |
| Missing/truncated patch | "Impact uncertain" | "Impact uncertain" | "Impact uncertain" | same | same |
| E-8 timing | during implementation | unchanged (no longer on the critical path) | moved before the GitHub port freezes | before choosing | unchanged |
| UD-20 wording (V8) | "merge base of the PR's recorded base commit and its head → head" | "the PR's own patch (base side → head)" | unchanged | unchanged | unchanged |
Question D10:
D10 — Should the contract's "before" version come from the PR's own patch instead of GitHub's base commit? (Codex finding 6; reopens your D1-D answer)
Project/branch/task: main (no commits); round-3 outside voice, finding OV-6 on V1-D (R2-2).
ELI10: To see what a PR changed in the API contract, we need the contract before and after the PR. D1-D gets "before" from GitHub's recorded base commit, but nobody has checked what GitHub stores there after a merge; if it already contains the PR, the diff comes back empty and the breaking rename disappears. A simpler way skips that question: take the contract at the PR's head and undo the PR's own patch, which GitHub keeps for every PR. A local test showed this returns exactly the right "before" version, even after the base branch moved and the PR merged. Either way, "the patch touches the contract but the diff is empty" becomes "Impact uncertain".
Stakes if we pick wrong: a merged breaking change shows as "no change" in the demo, or the GitHub adapter freezes around a field whose behavior nobody verified.
Recommendation: A because it depends only on the head commit and the PR's own patch, which stay stable after merge, and the probe shows it is exact.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Apply this change (recommended)
  ✅ Depends only on head.sha and the PR's own patch, so merge type and base.sha semantics stop mattering
  ✅ Local probe: reverse-applying the patch recovered exactly the fork-point contract after a merge
  ❌ Needs a diff library (jsdiff 9 has reversePatch); a truncated patch on a huge contract gives "Impact uncertain" (human: ~3h / CC: ~30min)
B) Keep this row's current value
  ✅ Keeps the approved D1-D design and one compare call per PR revision
  ✅ The disagreement guard still prevents a silent "no change"
  ❌ Rests on GitHub's unverified post-merge base.sha; E-8 must run before the GitHub port freezes
C) Investigate before choosing
  ✅ E-8 on a real PR would settle base.sha behavior with live evidence
  ✅ No design change until the evidence exists
  ❌ Needs the demo-target repo (owner approval, CON-05) before WP1 can freeze
D) Defer this proposed change only
  ✅ Keeps today's review moving; the guard still applies
  ✅ D1-D stays as approved
  ❌ The adapter may be built on an unverified field and need rework
Net: A removes the unverified dependency; B and C keep it and pay with an early live check.
Header: Base
Options:
A) Apply this change (recommended)
The contract's base version is the contract at head.sha with the PR's own file patch reverse-applied. base.sha is no longer used for the diff. A missing or truncated patch, or a patch that touches the contract while the diff is empty, gives "Impact uncertain". UD-20 reads "the PR's own patch (base side → head)". Test: Git fixture, normal/squash/rebase merges and a base-branch edit after the fork.
B) Keep this row's current value
Keep D1-D (merge-base of recorded base.sha and head.sha) plus the disagreement guard, and move E-8 (post-merge base.sha) before the GitHub port contract freezes, like E-1 for Slack.
C) Investigate before choosing
Keep D1-D plus the guard for now, and choose after E-8 runs on a real PR in the demo-target repo (needs owner approval to create it).
D) Defer this proposed change only
Keep D1-D plus the guard and list the base.sha question as unresolved in the report.

State: approved
Actual answer: A) Apply this change (round-3 D10, answered 2026-11-28, batch 4)
Accepted scope: The contract's base version is the contract at head.sha with the PR's own file patch reverse-applied; base.sha is no longer used for the diff. A missing or truncated patch, or a patch that touches the contract while the diff is empty, gives "Impact uncertain". UD-20 (V8) reads "the PR's own patch (base side -> head)"; FR-SRC-01 still lists the base branch (for "Affects main"). The diff library is justified as one dependency (jsdiff, reversePatch/applyPatch). E-8 drops the post-merge base.sha check. Supersedes V1-D. Required proof: unit + Git fixture: normal, squash and rebase merges and a base-branch contract edit after the fork all give the PR's own change; truncated patch -> Impact uncertain.
History: Reopened payload of V1 option D (D1, batch 1). Reason: Codex OV-6 plus the local probe (revpatch.cjs) showed merge-base can equal head after merge, and that the PR's own patch recovers the base exactly.

### V11: SM-2 for rejected links when the decision changes (OV-5c)
Finding: OV-5 part (c) (High per Codex; Claude 9/10, `requirements-analysis.md:304`); reviewer Codex, verified by Claude
Plan baseline: V5 approved (D5 = A): a rejected link re-enters the shared queue when the decision changes materially; RA SM-2: "Rejected; not suggested again unless the PR changes"
Runtime evidence: none needed (documents)
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| RA SM-2 rejected row | "not suggested again unless the PR changes" | UD-23: "… unless the PR changes or the decision changes materially"; the rejection stays in history | unchanged; V5 narrows: rejected links stay suppressed until the PR changes, confirmed links still flag | unchanged | unchanged, recorded unresolved |
| V5 confirmed-link flag | approved | unchanged | unchanged | unchanged | unchanged |
Question D11:
D11 — Should RA's link rules say a rejected link can come back when the decision itself changes? (Codex finding 5c)
Project/branch/task: main (no commits); round-3 outside voice, finding OV-5c (V5 vs RA SM-2).
ELI10: Your D5 answer brings a rejected link back for review when the decision changes materially, because the person rejected it for the old meaning. RA's SM-2 still says a rejected link is "not suggested again unless the PR changes" (requirements-analysis.md:304). RA wins on conflicts, so either RA records the change (UD-23) or D5 narrows to confirmed links only.
Stakes if we pick wrong: the build follows RA and silently drops part of D5, or follows D5 and breaks a requirement test.
Recommendation: A because it records a behavior you already approved; the rejection stays visible in history.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Apply this change (recommended)
  ✅ RA and D5 agree: a rejection made for an old meaning doesn't hide a link for the new one
  ✅ The earlier rejection stays in history, so nobody loses the record
  ❌ One more UD and one SM-2 edit (human: ~10min / CC: ~5min)
B) Keep this row's current value
  ✅ RA stays as written
  ✅ Fewer items return to the queue after a decision changes
  ❌ D5 narrows: a rejection on the old meaning blocks a correct link to the new one until the PR changes
C) Investigate before choosing
  ✅ Could check with the team how often decisions change after a rejection
  ✅ No requirement edit until then
  ❌ Leaves D5 and RA in conflict while lanes build
D) Defer this proposed change only
  ✅ Keeps today's review moving
  ✅ Records the conflict as unresolved
  ❌ Someone must settle it before WP4 builds SM-2
Net: A writes down what D5 already decided.
Header: SM-2
Options:
A) Apply this change (recommended)
New UD-23: SM-2's Rejected row reads "not suggested again unless the PR changes or the decision changes materially"; the earlier rejection stays in review history.
B) Keep this row's current value
RA SM-2 stays as written. V5 narrows: rejected links stay suppressed until the PR head changes; confirmed links still get the "Decision changed since this link was decided" flag.
C) Investigate before choosing
RA and V5 stay as they are for now; decide after asking the team how decisions change after a rejection.
D) Defer this proposed change only
RA and V5 stay as they are; the conflict is listed as unresolved in the report.

State: approved
Actual answer: A) Apply this change (round-3 D11, answered 2026-11-28, batch 4)
Accepted scope: New UD-23 in RA: SM-2's Rejected row reads "not suggested again unless the PR changes or the decision changes materially"; the earlier rejection stays in review history. Required proof: covered by V5's golden.
History: none

### V12: Explicit reference vs a disagreeing semantic judgment (OV-9)
Finding: OV-9 (Medium per Codex; Claude 9/10, `revised-design.md:246-247`, pre-existing at `proposal-claude.md:316-317`); reviewer Codex, verified by Claude
Plan baseline: R2-15 table (round-2 Q1): "High = E; or O + S + T" and "Medium = … or E with S = unrelated (flagged "signals disagree")"; RA FR-DL-06: explicit reference is "the strongest link signal: high confidence"
Runtime evidence: none needed (documents); the two rules overlap for E with S = unrelated
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| E with S = unrelated | ambiguous (High and Medium both match) | High, with the "signals disagree" flag shown (matches FR-DL-06) | Medium with the flag (specific rule wins) + UD-24 amends FR-DL-06 | unchanged until the judge_link eval | unchanged, recorded unresolved |
| Other confidence rows | approved | unchanged | unchanged | unchanged | unchanged |
Question D12:
D12 — When a PR explicitly cites a decision but the AI judges them unrelated, what confidence should the link show? (Codex finding 9)
Project/branch/task: main (no commits); round-3 outside voice, finding OV-9 (R2-15 confidence table vs FR-DL-06).
ELI10: The link confidence table says an explicit reference (the PR names DEC-n or links the thread) is High, and also says an explicit reference plus an AI judgment of "unrelated" is Medium (revised-design.md:246-247). Both rules match the same link, so two lanes could compute different labels. RA says an explicit reference is "the strongest link signal: high confidence" (requirements-analysis.md:153).
Stakes if we pick wrong: the same link shows High on one screen and Medium on another, or a requirement silently changes.
Recommendation: A because it follows RA as written and still shows the "signals disagree" warning; a person confirms every link anyway.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Apply this change (recommended)
  ✅ Follows FR-DL-06 as written, so no requirement edit is needed
  ✅ The "signals disagree" flag still warns the reviewer next to the High label
  ❌ A mislabelled PR reference still shows High, so the warning has to do the work (human: ~15min / CC: ~5min)
B) Keep this row's current value
  ✅ A disagreement lowers the label, which may reduce automation bias
  ✅ Keeps PC's original table intent
  ❌ Needs UD-24 to amend FR-DL-06, and the overlap must be rewritten as an explicit precedence
C) Investigate before choosing
  ✅ The Increment 2 judge_link eval would show how often E and S disagree
  ✅ No change until then
  ❌ Leaves two lanes free to compute different labels in Increment 1
D) Defer this proposed change only
  ✅ Keeps today's review moving
  ✅ Records the overlap as unresolved
  ❌ The ambiguity reaches the build
Net: A follows RA and keeps the warning; B lowers the label and needs a requirement change.
Header: Confidence
Options:
A) Apply this change (recommended)
E is always High. When S = unrelated, the link stays High and shows the "signals disagree" flag. The "E with S = unrelated" clause is removed from Medium. Test: an explicit reference with S = unrelated yields High + flag on every surface.
B) Keep this row's current value
The specific rule wins: E with S = unrelated is Medium with the flag. New UD-24 amends FR-DL-06 to say a disagreeing semantic judgment lowers an explicit reference to Medium.
C) Investigate before choosing
Leave the table as is and decide after the Increment 2 judge_link eval measures how often E and S disagree.
D) Defer this proposed change only
Leave the table as is and list the overlap as unresolved in the report.

State: approved
Actual answer: A) Apply this change (round-3 D12, answered 2026-11-28, batch 4)
Accepted scope: E is always High. When S = unrelated, the link stays High and shows the "signals disagree" flag; the "E with S = unrelated" clause is removed from Medium in revised-design.md §6. No RA change. Required proof: unit + golden: an explicit reference with S = unrelated yields High + flag on every surface.
History: none

### TODO-R3: Apply the round-3 corrections to revised-design.md and RA v1.4
Finding: all accepted round-3 items (V1–V12, factual corrections V-12…V-27, Codex corrections OV-1, 2, 4, 5a/b, 6 guard, 7, 8, 10); reviewer Claude
Plan baseline: none (new follow-up). The documents still read as before this review.
Runtime evidence: `revised-design.md` sha256 `2d1fb105d7f3496a…` and RA `334ce9a887c0233c…`, unchanged by this review
- **What:** edit `revised-design.md` (§1, §3 diagram and dependency rule, §4 schema, §5, §6, §8, §9, §10, §12 invariants, §13.3, §14, §19, §20, §21 plus a new round-3 table) and RA (v1.4: UD-18…UD-23, SM-1, SM-2, SM-5, FR-IE-10, FR-SRC-01, FR-EV-06, NFR-TR-04, §12 S-1 and S-5, §13) exactly as the ledger's accepted scopes state.
- **Why:** until then the design, RA and this record disagree, and parallel lanes would build from the old text.
- **Pros:** one consistent source of truth before WP0 freezes contracts.
- **Cons:** about 40 edits across two documents that need one careful re-read.
- **Context:** every edit is listed above with file:line receipts; start from the ledger's accepted scopes, then the factual corrections V-12…V-27, then the Codex table.
- **Depends on / blocked by:** nothing; it blocks WP0.
Question D13:
D13 — How should the round-3 corrections reach revised-design.md and the requirements? 
Project/branch/task: main (no commits); round-3 follow-up TODO-R3.
ELI10: You've approved 12 decisions and about 25 factual corrections, but they live only in this review record. revised-design.md and RA still say the old things, so anyone building from them would rebuild the bugs. This choice decides whether that edit is tracked for later, skipped, or made the next step.
Stakes if we pick wrong: build lanes start from a design that contradicts its own review, or the edit is forgotten.
Recommendation: C because WP0 freezes contracts from these documents, so the edit has to come first.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Add to TODOS.md
  ✅ A durable reminder that survives this session
  ✅ You can review the record first and schedule the edit
  ❌ The design stays inconsistent until someone picks the TODO up
B) Skip — not valuable enough
  ✅ No more document churn today
  ✅ The review record still holds every decision
  ❌ Builders read two contradicting sources; the bugs return
C) Make it the next step (recommended)
  ✅ The design and RA become one consistent source before WP0 freezes contracts
  ✅ Every edit is already specified, so it's mechanical (human: ~3h / CC: ~30min)
  ❌ About 40 edits to re-read before implementation starts
Net: the edit is mechanical; the only question is whether it happens before building.
Header: Apply edits
Options:
A) Add to TODOS.md
Add TODO-R3 to TODOS.md with What/Why/Context/Depends-on as above. No document edit now.
B) Skip — not valuable enough
No TODO and no edit. The review record is the only place the round-3 decisions live.
C) Make it the next step (recommended)
Record the documentation edit as accepted scope and Implementation Task T1 (P1, blocks WP0). It happens only when you say to apply it; no code, commit or push.

State: approved
Actual answer: A) Add to TODOS.md (round-3 D13, answered 2026-11-28, batch 5)
Accepted scope: TODO-R3 added to TODOS.md with What/Why/Pros/Cons/Context/Depends-on. No document edit to revised-design.md or RA in this review.
History: none

Approval readiness: PASS. Checked V1 (D1), V2 (D2), V3 (D3), V4 (D4), V5 (D5), V6 (D6; partly superseded by V9), V7 (D7), V8 (D8), V9 (D9), V10 (D10; supersedes V1-D), V11 (D11), V12 (D12), TODO-R3 (D13), all answered 2026-11-28 in round-3 batches 1–5. Factual corrections V-12…V-27 and the Codex corrections (OV-1, 2, 4, 5a/b, 6 guard, 7, 8, 10) change no approved behavior: each completes an approved contract (INV-27, R2-14, V3, V5, `:338`, R2-3, V-19, FR-IE-10).

## Round 3 review outputs

### NOT in scope
- **Editing `revised-design.md` and RA.** The owner chose to track it (D13 = A, TODO-R3 in `TODOS.md`). Both documents are unchanged by this review.
- **Live probes of Slack and GitHub.** E-1 and the GitHub checks need the sandbox workspace and the demo-target repo; creating the repo is GitHub publishing (CON-05). D10 removed the need for the post-merge `base.sha` check.
- **Re-auditing sections round 2 didn't touch.** Only pre-existing issues that the R2 text repeated were handled (OV-9, OV-10).
- **Implementation and tests.** Plan phase only; the tests are specified, not written.

### What already exists
- `docs/requirements-analysis.md` v1.3 (source of truth), `docs/architecture/revised-design.md` (target), the earlier review record above, and the earlier test plan `karthikeyank-unknown-eng-review-test-plan-20261128-210935.md`.
- **Reuse:** `@apidevtools/swagger-parser` stays (option name now verified). **New dependency, justified:** `diff` (jsdiff 9.0.0, `reversePatch` + `applyPatch`) for D10's patch-derived base; a few lines of hand-written patch application would be riskier than a maintained library.
- Probes lived only in the scratchpad (`probe.cjs` sha256 `6e93fb55…`, `revpatch.cjs` sha256 `57f5360d…`); nothing was added to the repo.

### Diagrams (working plan after round 3)

Publication with observations (R2-3 + V1-A, OV-1, OV-7):
```
fetch subject (thread | pr | component) ─► installObservation(subject, fingerprint)
     same fingerprint as current? ── yes ─► reuse current observation_no
                                   └─ no ──► CAS: new observation_no becomes current
run analyzes (observation ids, mapping_version, task_version, epoch)
     ▼
submitSuggestions (one tx per card): all captured ids == current?
     ├─ yes ─► write facts + review pointers + audit
     └─ no ──► discard; run marked "had discards"
finishRun: had discards ─► Partial + "Newer results arrived. [Refresh]" (cursor stays)
           full window coverage + automatic + no discards ─► Ready, cursor = covered upper bound
```

Decision version, confirmation and links (R2-1 + V3, V4, V5, V11, OV-4, OV-5):
```
version A (AI) ──human confirm (sends displayed observation id; mismatch → 409 CHANGED)──► human_version_id = A
cited message edited ─► "Changed since analysis" + shared queue (A stays confirmed)
     ├─ re-read, not material ─► nothing new; flag clears only on human re-confirm (new non-material version A')
     └─ re-read, material ─────► version B pending; screens show "Confirmed (A) · Changed since confirmed — needs review"
links decided on A: on material B ─► "Decision changed since this link was decided" + Link queue item;
                                     AI judgment for B in ai_* columns; Confirm/Reject rebinds to B
                    on non-material A' ─► bindings stay current
```

Contract diff (R2-2 + V10, OV-6 guard):
```
contract@head.sha + PR file patch ─► reverse-apply ─► contract@base ─► diff (internal refs only; external $ref → "Impact uncertain")
patch missing/truncated, or patch touches contract but diff empty ─► "Impact uncertain"
```

Files that need inline diagrams when built: `server/commands/submitSuggestions` (the CAS above), `server/rules/contractDiff` (patch-derived base), `server/commands/decisionStatus` (version binding).

### Failure modes (new or corrected paths)

| Path | Realistic failure | Handling in the working plan | Test | User sees |
|---|---|---|---|---|
| Concurrent runs on one PR | slower run's result discarded | Partial + Refresh notice; cursor stays (V1-A) | barrier golden | clear notice |
| Mapping verify | queue floods | `mapping_version` (V1-B) | golden | nothing re-queued |
| Evidence unavailable on a link | resolved without evidence | eligibility table (V1-C) | table-driven | disabled with reason |
| Merged PR contract | empty diff | patch-derived base + disagreement guard (V10) | Git fixture | "Impact uncertain" at worst |
| External `$ref` | change inside the external file missed | explicit walk → "Impact uncertain" (V-20) | instrumented unit | clear label |
| Edited cited message | confirmation lost or moved | V3 + OV-4 | golden | flag, then re-confirm |
| Long history / many known threads | never Ready | V6 + V9 | golden | coverage line "N of M" |
| Scan then catch-up | link never judged | unjudged-pair trigger (OV-2) | golden | link suggestion |
| Component edit mid-run | stale citation becomes current | component observations (OV-1) | barrier golden | current citation |
| Task unlinked mid-run | removed component's card published | `task_version` CAS (OV-7) | golden | no stale card |

**Critical gaps flagged:** 1 (V-1: silent, no handling, no test in the current `revised-design.md`). It is closed in the working plan by D1 (V1-A) and remains in `revised-design.md` until TODO-R3 is applied.

### Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| T1–T4, T6: design edits | `docs/architecture/` (revised-design.md) | — |
| T5: RA v1.4 | `docs/` (requirements-analysis.md) | — |
| T7: record notes | `docs/architecture/` (this file) | T1–T6 |

Lane A: T1 → T2 → T3 → T4 → T6 (one file, sequential). Lane B: T5 (independent). Launch A + B; merge both; then T7. Conflict flag: T5's UD numbers (UD-18…UD-23) are cited by T1–T4; agree on them first (they are fixed in this ledger).

## Implementation Tasks (round 3)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. All are documentation edits (TODO-R3); no code. Effort assumes documentation work at ~5× human/CC.

- [x] **T1 (P1, human: ~1h / CC: ~10min)** — revised-design §4/§9 — Update the schema and concurrency rules
  - Surfaced by: V-1, V-2, V-15, OV-1, OV-7 (D1-A, D1-B; Codex table)
  - Files: `docs/architecture/revised-design.md` §4, §9
  - Verify: re-read §4 rows `component`, `decision`, `source_observation`, `pr_link`, `task_component` against the ledger
- [x] **T2 (P1, human: ~1.5h / CC: ~15min)** — revised-design §5/§6 — Update the run, discovery, contract-diff and confidence rules
  - Surfaced by: V-3, V-6, V-8, V-11, V-17, V-20, OV-2, OV-3, OV-6, OV-9, OV-10 (D3, D6, D9, D10, D2-B, D12)
  - Files: `docs/architecture/revised-design.md` §5, §6, §19 (E-8)
  - Verify: the §5 pseudo-code persists window_start first; §6 has the patch-derived base and no "E with S = unrelated" Medium row
- [x] **T3 (P1, human: ~1h / CC: ~10min)** — revised-design §8/§9/§13 — Update API, eligibility and display rules
  - Surfaced by: V-4, V-5, V-7, V-10, V-16, V-19, OV-4, OV-5a/b, OV-8 (D4, D5, D1-C, D2-A)
  - Files: `docs/architecture/revised-design.md` §4 queue table, §8, §9 item 9, §13.1, §13.3
  - Verify: §13.3 has the "Changed since confirmed" and "Decision changed since this link was decided" states; error codes include CHANGED
- [x] **T4 (P1, human: ~1h / CC: ~10min)** — revised-design §3/§12/§20/§21 — Fix boundaries, invariants and traceability
  - Surfaced by: V-12, V-13, V-14, V-18, V-21, V-22, V-23, V-24, V-25
  - Files: `docs/architecture/revised-design.md` §3, §10, §12, §20, §21 (add a round-3 table)
  - Verify: the 118-ID comm check still returns no difference; the §3 diagram shows `queries/`
- [x] **T5 (P1, human: ~45min / CC: ~10min)** — RA v1.4 — Record UD-18…UD-23
  - Surfaced by: V-9, V-26, OV-5c (D7, D8, D11)
  - Files: `docs/requirements-analysis.md` (§11.4, SM-1, SM-2, SM-5, FR-IE-10, FR-SRC-01, FR-EV-06, NFR-TR-04, §12 S-1/S-5, §13)
  - Verify: each UD cites its round-3 D-number; header says v1.4
- [x] **T6 (P1, human: ~1h / CC: ~10min)** — revised-design §14 — Add the required-proof rows
  - Surfaced by: Section 3 test review (27 gaps)
  - Files: `docs/architecture/revised-design.md` §14
  - Verify: each row of Section 3's "Required proof" table appears in §14
- [x] **T7 (P2, human: ~10min / CC: ~2min)** — review record — Add superseded notes
  - Surfaced by: V-27
  - Files: `docs/architecture/plan-review-2026-11-28.md` (lines 30 and 1314)
  - Verify: both lines point to round 3

**Applied 2026-11-29 (TODO-R3, owner: "apply TODO-R3"):** `revised-design.md` sha256 `c6b89ab76c32aaca…` (§1, §3–§6, §8–§10, §12–§15, §18–§22; new §22), `requirements-analysis.md` v1.4 sha256 `420af032035c7ca7…`, approved mockup copied to `docs/architecture/mockups/decisions-changed-reading.png`. Checks: 118/118 IDs traced, no column mismatches, no stale round-2 wording outside §21's history. No code, no commit.

### Unresolved decisions
None in this review.

### Completion summary
- Step 0: Scope Challenge — scope accepted as-is
- Reality rows: 7/7 applicable rows emitted (`PLAN_REALITY: phase=eng rows=7/7 missing=none unverified=2: verdict=complete`), 2 unverified premises
- Architecture Review: 15 issues found
- Code Quality Review: 12 issues found
- Test Review: diagram produced, 27 gaps identified (all closed by required proof)
- Performance Review: 3 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (added, D13 = A)
- Failure modes: 1 critical gap flagged (V-1; closed in the working plan by D1-A)
- Unresolved decisions: 0 in this review
- Outside voice: Codex (gpt-6.2-astra), completed, 10 findings, all verified; 6 corrections, 4 decisions (D9–D12)
- Parallelization: 2 lanes, 2 parallel / 1 sequential
- Lake Score: 0/2 (D3 and D5 were scored; the chosen options were 9/10)

### Suppressed findings (appendix, confidence 3–4)
- (4/10) `revised-design.md:297` R2-11 scopes runs to the session persona, so a second persona opening Decisions & links during someone else's scan sees no stage strip. Probably fine (the scan is short); check during WP6.
- (4/10) `revised-design.md:312` Reset "aborts in-flight runs" needs a commands → pipeline signal that the dependency rule doesn't list. The epoch fence already keeps aborted runs from writing, so this only affects wasted work.

## Design review round 3: the UI states added by eng round 3 (2026-11-29)

| | |
|---|---|
| Target (fixed) | The UI states the round-3 eng review added to `docs/architecture/revised-design.md`: the confirmed-plus-changed decision (V4), "Changed since analysis" (V3), the link flag and Link queue item (V5), the "Newer results arrived" notice (V1-A), the known-thread coverage line (V9), evidence-unavailable rules for links and decision statuses (V1-C) and per-state queue counts (V2-A) |
| Report file | This file. Plan phase: decisions are recorded here and applied to `revised-design.md` §13 with TODO-R3; no code. |
| Numbering | Design questions D1… below are **design round 3** numbers. Issues are numbered 1…; options carry the issue number (1A, 1B). |

**Startup:** gstack upgrade snoozed for 24h (D1 = Not now). Scope (D2): all 7 passes plus one mockup set for the Decisions & links detail. Outside design voices: skipped (D5 = B). Prior learning applied: designer-uses-openai-json-key (8/10, 2026-11-29): the brief avoided exact pixel sizes, and all three images passed the vision check.

**Pre-review audit:** no `DESIGN.md` (the §13.2 tokens stand in; `/design-consultation` is a TODO). UI scope: Catch-up, Decisions & links, Review queue. Prior design review: one cycle (1/10 → 8/10, D1–D11). The approved mockups now disagree with the text in three places: `review-queue-A-2.png` shows Not relevant and Dismiss enabled while evidence is unavailable (against R2-10/Q3 and V1-C); `catchup-A.png` lists "field cited" in the shared link confidence (against UD-18) and shows the old coverage line (V9).

**Step 0:** 4/10. Round 3 gave exact copy for each new state but not where it sits, which chip or token it uses, how states combine, or how keyboard and screen-reader users meet them. A 10 gives each new state a §13.3 row with region, StatusChip variant, interaction, aria behavior and combination rules, plus an updated mockup-override list.

**Mockups (Step 0.5):** 3 images billed and saved (`variants`, 3/3, all passed `check`). The board's Submit didn't reach the server again (daemon log shows the board published, no submit), so the picks were taken in chat (D3, D4).

| Screen/Section | Mockup Path | Direction | Notes |
|---|---|---|---|
| Decisions & links, confirmed decision with a changed reading | /Users/karthikeyank/.gstack/projects/Final_Project/designs/decisions-changed-reading-20261129/variant-B.png | Layout A, stacked: quoted messages (new ones tagged "New since confirmed") → Confirmed reading → amber notice → New AI reading · not verified → Set status for the new reading → Linked PRs with the "Decision changed" flag | Approved D3 = layout A, D4 = image 2. The image shows layouts B and C too; only its layout-A column is the reference. Text wins on sizes, the 60/40 split and borders (see Pass 5). |

### Design round 3, Pass 1: Information architecture (5/10 → 8/10)

Detail panel order (from the approved layout A; restates an approved choice):
```
Decisions & links  (ListDetail 60/40)
┌ list ──────────────────────────────────────────┐┌ detail ──────────────────────────────┐
│ Decision        │ Status                │ PRs  ││ 1 DEC-3 · title                       │
│ DEC-3 Use       │ ✓ Confirmed · Alex,   │ #12 ⚠││ 2 Quoted messages (new: "New since    │
│ display_name …  │   Nov 26              │      ││   confirmed")                         │
│                 │ ⚠ Changed since       │      ││ 3 ✓ Confirmed reading · by Alex, Nov 26│
│                 │   confirmed           │      ││ 4 ⚠ The thread changed after Alex …    │
│                 │                       │      ││ 5 ? New AI reading · not verified      │
│                 │                       │      ││ 6 Set status for the new reading (none)│
│                 │                       │      ││ 7 Linked PRs: flag + Confirm/Reject    │
└────────────────────────────────────────────────┘└───────────────────────────────────────┘
```
- **Issue 1, RESOLVED (D6 = 1A):** the Status cell shows one or two one-line chips: "✓ Confirmed · <name>, <date>" and, below it, an amber "⚠ Changed since confirmed" or "⚠ Changed since analysis". Design D11 now reads "one or two one-line chips".
- **Issue 2, RESOLVED (D7 = 2A):** under the Review queue's state tabs (Needs review · Remind later · Resolved), a chip row "All N · Impacts N · Links N · Decisions N" gives counts for the selected tab and filters the list; default All; zero-count chips stay visible and disabled; the nav badge equals Needs review.
- **Restated (no decision needed):** the Link queue item uses design D2's header, with "⚠ Decision changed since this link was decided" as its uncertainty label.
- **Re-rate:** 8/10. Placement for every new element is decided; Catch-up notice placement is settled in Pass 2.

### Design round 3, Pass 2: Interaction states (4/10 → 9/10)

New and amended §13.3 rows (copy from the eng ledger is restated; D8–D10 are new):

| Screen / feature | Loading | Empty | Error | Success | Partial |
|---|---|---|---|---|---|
| Catch-up run (amended) | — | — | — | Freshness line: "Updated <time> · Slack coverage: threads since <date> · known decision threads refreshed: N of M" (the "N of M" part only when N < M; V9) | **One banner (D8 = 3A):** "Some results may be incomplete:" then one line per reason ("Slack couldn't be reached." / "Newer results arrived during this catch-up."), then "Nothing is skipped: your next catch-up starts from <date>." and one [Refresh] |
| Change card, explanation dropped | "Drafting explanation…" | — | — | — | **D9 = 4A:** rule facts stay; the line reads "Explanation not shown: newer data arrived. Refresh to update." The card never moves (D3). |
| Decisions list row | — | — | — | Status: one or two one-line chips (D6 = 1A) | — |
| Decision detail, changed reading | — | — | **409 CHANGED (D10 = 5A):** reload the detail, tag the new message, clear Set status (nothing selected), show the amber notice "This thread changed while you were reading. Your status wasn't saved. Review the new reading below." above Set status, and move focus to it | Layout A order above (V4) | Edited cited message (V3): amber "Changed since analysis" chip on the decision and beside the edited message; clears only when a person re-confirms |
| Linked PR row and Link queue item | — | — | — | — | "Confirmed for the earlier reading" + "⚠ Decision changed since this link was decided"; Confirm link / Reject bind to the new reading (V5) |
| Review queue (amended) | List skeleton | "Nothing needs review." | — | State tabs + type chips (D7 = 2A) | — |
| Evidence unavailable, any item type (amended) | — | — | Confirm, Not relevant, Dismiss, Confirm link, Reject and Set status disabled with the reason "Evidence unavailable: retry first"; Retry evidence enabled; Remind later stays for impacts; Undo and Reopen back to Needs review stay enabled (V1-C) | — | — |

- **Re-rate:** 9/10. One point held back until the accessibility treatment of the disabled controls is settled (Pass 6).

### Design round 3, Pass 3: Journey (6/10 → 9/10)

Storyboard of the accepted journey (restated; no new decision):

| Step | User does | User feels | Plan specifies? |
|---|---|---|---|
| 1 | Alex (backend) sees "Decisions 1" in the Review queue | something needs me | Yes: D7 chips, nav badge |
| 2 | Opens the item; lands on the decision's detail | oriented | Yes: R2-9 destination, design D2 header |
| 3 | Reads the message tagged "New since confirmed" | what changed? | Yes: layout A |
| 4 | Compares the confirmed and new readings | was I wrong? → neutral copy "The thread changed after Alex confirmed it" | Yes |
| 5 | Sets a status for the new reading; nothing preselected | deliberate | Yes; a mid-read change is handled by D10 |
| 6 | Re-decides the flagged link | done | Yes: V5 |
| 7 | Next day, Maya's catch-up shows "Confirmed · Changed since confirmed" | cautious, not alarmed | Yes: V4, D6 |

Time horizons: 5 seconds, the amber chip says "check this"; 5 minutes, both readings sit in one panel; long term, the team trusts "Confirmed" because it never silently survives a change. No issues found.

### Design round 3, Pass 4: Generic-UI risk (7/10 → 9/10)

Classifier: OPERATE (app UI). Hard rejections: none, except that the approved layout A drew each reading as a colored-border box (close to #7, "app made of stacked cards"). Litmus: brand clear YES (`</>` mark, design D7); one anchor YES (the amber notice); scannable by headings YES; one job per section YES; cards necessary NO (for the readings); motion NONE; premium without shadows YES.
- **Issue 6, RESOLVED (D11 = 6A):** each reading is a labelled section with a heading and StatusChip ("✓ Confirmed reading", "? New AI reading · not verified"), separated by a 1px `--border` divider. Only the amber notice keeps a tinted box (the existing "You weren't in this thread" pattern). The text overrides the mockup's colored borders.

### Design round 3, Pass 5: Design system (6/10 → 9/10)

- New chips reuse `StatusChip` with `--warn` (icon plus text).
- **Issue 7, RESOLVED (D12 = 7A):** add `FilterChips` to §13.2: single-select, exactly one selected (default All), each chip "Label N" with tabular numerals, selected chip in `--accent`, zero-count chips disabled; arrow keys move, Enter/Space select. `SegmentedControl` keeps its rule: nothing preselected, review choices only.
- **Mockup overrides (restated; add to the §13 list):** `review-queue-A-2.png`, Not relevant and Dismiss look enabled while evidence is unavailable (the text disables them, R2-10/V1-C); `catchup-A.png`, the link confidence line lists "field cited" (UD-18 moves the citation to the card) and the coverage line predates V9; `decisions-changed-reading-20261129/variant-B.png`, the colored reading boxes (D11 = 6A) and layouts B and C in the same image.

### Design round 3, Pass 6: Responsive and accessibility (6/10 → 9/10)

- Desktop only, 1280px or wider (NFR-US-04), unchanged.
- Restated: the design D9 polite live region announces the end of a run, including the Partial banner; D10 moves focus to the 409 CHANGED notice; D12's chips use arrow keys.
- **Issue 8, RESOLVED (D13 = 8A):** disabled review actions use `aria-disabled="true"` (focusable, activation ignored), with the visible reason "Evidence unavailable: retry first" linked by `aria-describedby`; Retry evidence is the next Tab stop. Verified by keyboard E2E and axe for impacts, links and decision statuses.

### Design round 3, Pass 7: Unresolved decisions

8 resolved (issues 1–8: D6–D13), 0 deferred. Post-pass mockup update: not regenerated (D14 = keep; the text overrides, as in design D12).

### Design round 3: NOT in scope
- Regenerating the Decisions & links mockup (D14: the text overrides).
- Replacing the three older mockups; their contradictions are listed as overrides instead.
- Mobile and tablet layouts (NFR-US-04).
- A full design system (`/design-consultation` TODO).

### Design round 3: What already exists
- §13.1 design D1–D11, §13.2 tokens and components, §13.3 state table.
- Approved mockups in `docs/architecture/mockups/` plus the new `variant-B.png` reference.
- Reused patterns: `StatusChip`, the warning box ("You weren't in this thread"), the Partial banner, the disabled-with-reason button, the counter tabs, the freshness line.

**TODOS.md:** no new design-debt TODOs; every gap was decided here. These decisions are applied to `revised-design.md` §13 together with TODO-R3.

## Design Review Implementation Tasks (round 3)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. Feature work at ~30× human/CC, docs at ~5×.

- [ ] **DT8 (P1, human: ~4h / CC: ~15min)** — client — Build the changed-decision display
  - Surfaced by: Pass 1 issue 1 (D6), Pass 4 issue 6 (D11), Pass 2 (D10)
  - Files: `client/` (Decisions list Status cell, decision detail)
  - Verify: golden/E2E: two-chip Status cell; layout A sections without colored boxes; 409 CHANGED notice, cleared Set status and focus
- [ ] **DT9 (P1, human: ~3h / CC: ~10min)** — client — Build the Catch-up Partial banner, dropped-explanation card and coverage line
  - Surfaced by: Pass 2 issues 3–4 (D8, D9), V9
  - Files: `client/` (Catch-up)
  - Verify: golden: each banner reason combination; card keeps facts and shows the dropped-explanation line without moving; "N of M" only when N < M
- [ ] **DT10 (P1, human: ~3h / CC: ~10min)** — client + shared — Build the queue state tabs, FilterChips and the Link "decision changed" item
  - Surfaced by: Pass 1 issue 2 (D7), Pass 5 issue 7 (D12), V5
  - Files: `client/`, `client/styles/` (FilterChips)
  - Verify: component + API: counts per state and per type, default All, zero chips disabled, keyboard arrows
- [ ] **DT11 (P1, human: ~2h / CC: ~15min)** — client — Make disabled review actions focusable with their reason
  - Surfaced by: Pass 6 issue 8 (D13)
  - Files: `client/` (shared button wrapper)
  - Verify: keyboard E2E + axe for impact, link and decision-status items while evidence is unavailable
- [x] **DT12 (P2, human: ~45min / CC: ~10min)** — docs — Apply design round 3 to `revised-design.md` §13.1–13.3 and the mockup-override list
  - Surfaced by: all passes (with TODO-R3)
  - Files: `docs/architecture/revised-design.md`
  - Verify: every row of the Pass 2 table and every override appears in §13

## Design Review Completion Summary

```
  +====================================================================+
  |         DESIGN PLAN REVIEW — COMPLETION SUMMARY (round 3)          |
  +====================================================================+
  | System Audit         | no DESIGN.md (§13.2 tokens); 3 screens      |
  | Step 0               | 4/10 initial; all 7 passes + 1 mockup set   |
  | Pass 1  (Info Arch)  | 5/10 → 8/10 after fixes                     |
  | Pass 2  (States)     | 4/10 → 9/10 after fixes                     |
  | Pass 3  (Journey)    | 6/10 → 9/10 after fixes                     |
  | Pass 4  (AI Slop)    | 7/10 → 9/10 after fixes                     |
  | Pass 5  (Design Sys) | 6/10 → 9/10 after fixes                     |
  | Pass 6  (Responsive) | 6/10 → 9/10 after fixes                     |
  | Pass 7  (Decisions)  | 8 resolved, 0 deferred                      |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (4 items)                           |
  | What already exists  | written                                     |
  | TODOS.md updates     | 0 items proposed                            |
  | Approved Mockups     | 3 generated, 1 approved                     |
  | Decisions made       | 8 added to plan (D6–D13)                    |
  | Decisions deferred   | 0                                           |
  | Overall design score | 4/10 → 8/10                                 |
  +====================================================================+
```

Unresolved Decisions: none. Every rated pass is at 8/10 or higher, so the round-3 states are design-complete. Run `/design-review` after implementation for visual QA.

## Eng review round 4: were the round-3 corrections applied completely and consistently? (2026-11-29)

| | |
|---|---|
| Target (fixed) | `docs/architecture/revised-design.md` (option B), file sha256 `c6b89ab76c32aaca…` (the TODO-R3 result recorded at line 2252), focused on §22 and the sections it lists, checked against the rest of the document and `docs/requirements-analysis.md` v1.4 (file sha256 `420af032035c7ca7…`, UD-18…UD-23) |
| Report file | This file, as the owner asked. Earlier content is preserved unchanged. |
| Write policy | Plan phase only. This review edits only this file. `revised-design.md` and RA change only after the owner approves that documentation edit. No code. |
| Reviewer bias | Claude wrote PC, the synthesis and the TODO-R3 edit under review, so this round checks Claude's own edit. |
| Numbering | Questions D1… are **round 4** numbers (D1 was the /office-hours offer). Findings are K-n; ledger records are K1…. |

### Startup and scope record (round 4)

- **Prerequisite offer:** D1 = B (skip /office-hours), answered this session.
- **Cross-project learnings:** on. Applied: outside-voice-30kb-decisions-first and codex-outside-voice-recommendation-marker (both 2026-11-29) for the outside voice; plan-reality-receipts-repo-relative for the receipts below.
- **Complexity gate:** trips (8 server modules plus client, shared, config and fixtures; 16 tables). Resolved by exact prior answers D5 = A and D6 = A (lines 26–27), as carried by round 3 (line 1332). Round 3 added no module or table: §4 still lists 16.
- **Scope record:** feature answers: D6 = A (line 26); structure: D5 = A + round-2 Q1 + the round-3 scope record (line 1333); accepted scope: the RA Must scope as delivered in `revised-design.md` §2; pending remedies: none at scope level.
- **Scope Challenge result:** scope accepted as-is → MODE = FULL_REVIEW.

### Scope Challenge (round 4)

- **What already exists:** no code. One commit (`9388328`); the TODO-R3 edits are uncommitted working-tree changes. Both file fingerprints equal the ones recorded at line 2252. `docs/architecture/mockups/decisions-changed-reading.png` is byte-identical to the approved `variant-B.png` (file sha256 `fbeeb962…`). All 118 RA IDs appear exactly once in §20 [measured: comm, no difference, no duplicates].
- **New surface from round 3 (jsdiff, V10):** `diff` 9.0.0 exports `reversePatch`, `applyPatch` and `parsePatch` (`libesm/index.js:30`), and `parsePatch` accepts an isolated hunk with no `---`/`+++` header (`libesm/patch/parse.js:175-178`), which is the shape of GitHub's `patch` field. Static read only: the runtime probe was not run (the sandbox refused to execute the downloaded package).
- **GitHub `patch` field (web search, community sources only):** GitHub omits `patch` for binary or oversized files, and one project reported it missing when `per_page` exceeded about 70 ([SKARA-1406](https://bugs.openjdk.org/browse/SKARA-1406), [dcdpr/jp#642](https://github.com/dcdpr/jp/pull/642)). The design already maps a missing patch to "Impact uncertain" (`revised-design.md:265`); E-8 should check with the adapter's own page size.
- **Minimum change:** every finding below is a documentation correction or one mechanism choice. None adds a feature, module or table.
- **TODOS cross-reference:** `TODOS.md` holds the design-consultation item and the completed TODO-R3. Neither blocks this review.
- **Distribution:** documentation only.
- **Search:** Aside is not installed; WebSearch covered the GitHub question. Round 3 introduced no new architectural pattern beyond SQLite compare-and-swap [Layer 1, checked in round 3] and jsdiff [Layer 1].
- **Findings:** No issues found at scope level.

**Reality rows** (`PLAN_REALITY: phase=eng rows=7/7 missing=none unverified=2: verdict=complete`; the checker read the file hashes as commit IDs, so they show as unverifiable receipts):
- REALITY: premise-table finding 8 premises, unverified=2: (1) TODO-R3 applied: TRUE, file sha256 values match line 2252; (2) 118/118 IDs traced: TRUE [measured]; (3) mockup copy identical to the approved image: TRUE; (4) 16 tables: TRUE; (5) "The owner chose the recommended option on every round-3 question": FALSE, D13 answered A while C was recommended (lines 2113, 2139); (6) "Critical gaps: none remain": contradicted by K-1; (7) jsdiff parses header-less hunks: UNVERIFIED at runtime (static read); (8) GitHub keeps an untruncated patch for the merged demo PRs: UNVERIFIED (E-8) `docs/architecture/revised-design.md:883`
- REALITY: already-done pass no remote configured; only commit `9388328`; round-3 edits uncommitted, nothing relanded `docs/architecture/plan-review-2026-11-28.md:2252`
- REALITY: surface-check pass swagger-parser option verified in round 3; jsdiff 9.0.0 surface confirmed by static read; GitHub patch omission already handled as "Impact uncertain" `docs/architecture/revised-design.md:263`
- REALITY: binding-decisions finding no branch decisions are logged, so the round-3 ledger binds; §22 misstates D13 (K-9), and OV-7's `task_version` became a component-set digest with no note (K-7) `docs/architecture/plan-review-2026-11-28.md:1538`
- REALITY: numbers pass 118 IDs [measured: comm]; 16 tables [measured: §4]; 57 round-3 issues = 30 findings + 27 test gaps [measured: line 2260-2263]; 30-day lookback [owner decision UD-17]; 11 threads vs budget 10 [example from V9] `docs/architecture/revised-design.md:136`
- REALITY: deferred-asks pass no linked issue `docs/architecture/revised-design.md:5`
- REALITY: pr-count pass documentation-only review, no PR and no remote; publishing needs owner approval (CON-05) `docs/architecture/revised-design.md:59`

### Round 4, Section 1: Architecture

**Design-twice:** not applicable. Round 3 adds no module, service or public boundary.

**Findings, most severe first:**

1. **K-1** [CRITICAL] (confidence: 7/10) `revised-design.md:204-206` "the window is split into fixed slices with an in-memory continuation keyed by persona × task × window kind × since × upper bound, so Retry resumes where it stopped". With `:186` "admission captures: window kind (automatic | custom), a fixed upper bound", `:474` DR3-3 (the Partial banner offers only "one [Refresh]"), `:368` "Retry resumes from the in-memory slice continuation", and `:577` "Retry twice with a restart between: full coverage, cursor at the last upper bound, no gap". Every new run captures a new upper bound, so a Refresh or Retry never matches the stopped run's key. It re-reads the same first pages, ends Partial again, and the cursor never moves: the livelock V9 was meant to remove, now for long histories. V6's approved proof (line 1798, "cursor at the last run's upper bound") assumes a retry with its own bound finds the bookmark, so the V9 key and the V6 proof conflict. Reopens V9's key. → K1 (D2)
2. **K-2** [INFORMATIONAL] (8/10) `revised-design.md:279` "Citations and relevance treat a mapping as verified only while `verified_version = mapping_version` (V1-B). Otherwise they carry "Dependency not verified"." With `:146` "'Path missing at head' (positive evidence) marks the mapping outdated" and V1-B (`mapping_version` bumps only on path, endpoint or response-identifier edits). An outdated mapping keeps `verified_version = mapping_version`, so by `:279` it still counts as verified, against RA FR-DM-06 (`requirements-analysis.md:126`, "never verified, or outdated") and SM-5 (`:338`). Also, `:154` derives only classification and the PR-state label at read time. If "Dependency not verified" is stored on the assessment, verifying the mapping later never clears it, because verification is no longer in the fact key (V1-B) and the stored assessment is reused. **Factual correction (restores FR-DM-06 and FR-DM-08 under V1-B):** a mapping counts as verified only while `verified_version = mapping_version` **and** `mapping_status` is not outdated; "Dependency not verified" is derived at read time, like classification.
3. **K-3** [INFORMATIONAL] (8/10) `requirements-analysis.md:310` "SM-3 Impact assessment (one per PR head SHA × component)" and `:317` "Ready | PR head, component file or mapping changed | System | Outdated". These contradict FR-IE-10 (`:141`, "identified by PR, component and a fact key … The PR head SHA is kept for citations and display only (UD-9)"), `revised-design.md:154` UNIQUE(pr_number, component_id, fact_key) and INV-23 (`:414`). The row predates round 3 (UD-9, round 1), and V-26 didn't catch it. It matters now because WP0 freezes the SM tables (`revised-design.md:655`): a lane building SM-3 from RA would re-queue reviews on every commit. **Factual correction under UD-9 (no new UD):** SM-3 reads "one per PR × component × fact key", and its Outdated event reads "the fact key changed".
4. **K-4** [INFORMATIONAL] (7/10) `docs/architecture/proposal-claude.md:485` "Large PR with the patch omitted (HA-04) | `patch` missing | "Evidence unavailable" for that PR". `revised-design.md:363` carries PC §4.11 "Unchanged … plus these rows", and its own row `:370` says "PR patch missing, truncated or not applicable … "Impact uncertain" + PR link". RA HA-04 (`requirements-analysis.md:429`) also says "Map an omitted patch to "Evidence unavailable"". Under V1-C (`revised-design.md:353`), "Evidence unavailable" blocks every resolving action until Retry evidence succeeds, and an omitted patch never comes back, so that item could never be resolved (FR-RV-06). **Factual correction (V10 is approved):** §10 says its patch row replaces PC §4.11's "Large PR with the patch omitted" row; HA-04's mitigation reads "Impact uncertain + PR link (FR-IE-06)".
5. **K-5** [INFORMATIONAL] (8/10) V4's accepted scope (line 1720) says "link headlines say "Decision changed since confirmed: check this link"". `revised-design.md:259` keeps PC §4.5's link headline normative, and PC's rule (`proposal-claude.md:321-323`) only distinguishes "isn't human-Confirmed" from Confirmed. A decision that stays Confirmed with a materially newer pending version therefore gets no warning on the link headline. `:589` tests that "the link headline" agrees, but no section defines its copy. **Factual correction (approved copy):** add the V4 headline to §6's amendments: when the decision's human version is Confirmed and its current version is materially newer, the headline reads "Decision changed since confirmed: check this link".
6. **K-6** [INFORMATIONAL] (6/10) `revised-design.md:150` "'Changed since analysis' (stored digests differ from the current thread observation) are derived". It doesn't say which version's digests. With `:151` (a re-confirm creates a non-material version with the displayed fingerprints) and `:343` "It never moves `current_version_id`", undoing a re-confirm restores `human_version_id` to the old version. If the flag reads the current version's digests, it stays cleared after that undo, so an unverified edit loses its flag. Medium confidence: it depends on whether a re-confirm also moves `current_version_id`, which the text leaves open. **Factual correction (V3 and INV-29 are approved: the flag clears only when a person re-confirms):** the flag compares the digests of the version the human status binds to (`human_version_id`), or the current version when there is no human status.
7. **K-7** [INFORMATIONAL] (7/10) `revised-design.md:149` "A run captures a digest of the task's component set; card publication and the cursor compare it, so unlinking a component mid-run discards that run's cards for it". The Codex correction OV-7 approved a per-task `task_version` (line 1538; diagrams at lines 2165 and 2206). Tasks have no table (`revised-design.md:163`, "Not stored: … tasks"), so the digest is the only form that fits the schema, and it is equally safe. But the change isn't recorded, and "for it" is wrong: a set-wide digest mismatch discards every later card of that run, not only the unlinked component's. That is still safe (Partial, cursor kept). **Factual correction:** §22 records that OV-7 is implemented as a component-set digest because tasks aren't stored, and `:149` reads "discards the run's remaining cards".

Distribution: no new artifact. Each new path's realistic failure is handled in §10 except K-1 (no handling: the resume never happens).

**Dispositions (Section 1):** K-1 accepted as A (K1, D2): the bookmark key drops the upper bound. K-2…K-7: factual corrections. Each restores an approved requirement or decision (FR-DM-06/08, UD-9, V10, V4, V3/INV-29, OV-7), so none needs a question. Applied with the round-4 documentation edit.

### Round 4, Section 2: Code quality

All findings are documentation accuracy issues in the TODO-R3 edit or in RA v1.4. Most severe first:

8. **K-8** [INFORMATIONAL] (7/10) `revised-design.md:474` DR3-3: "one line per reason ("Slack couldn't be reached. GitHub results are shown." / "Newer results arrived during this catch-up.")". §5 (`:203`) also makes a run Partial on a GitHub source error ("source error / page cap", either source; PC `proposal-claude.md:483` "GitHub or Slack timeout, 5xx or 429 → Partial results") and on the Slack history page cap (`:368`). Neither has a banner line, so the banner can show "Some results may be incomplete:" with no reason. The no-mapping Partial (`:191`) already has its own card (`:520`). → K2 (D3)
9. **K-9** [INFORMATIONAL] (9/10) `revised-design.md:883` "The owner chose the recommended option on every round-3 question." Round-3 D13 recommended C and was answered A (Add to TODOS.md; lines 2113, 2139), later applied as TODO-R3. **Factual correction:** "on every round-3 question except D13, where the owner tracked the edit in TODOS.md (since applied as TODO-R3)".
10. **K-10** [INFORMATIONAL] (9/10) `requirements-analysis.md:53` glossary "— Reject (link) … The same pair isn't suggested again unless the PR changes." SM-2 (`:305`) was amended for UD-23; the glossary wasn't, so RA v1.4 says two things. **Factual correction under UD-23:** "… unless the PR changes or the decision changes materially; the rejection stays in review history".
11. **K-11** [INFORMATIONAL] (8/10) `revised-design.md:154` `assessment` still stores `pr_base_sha`, while V10 says GitHub's `base.sha` is never used (`:28`, `:263`, INV-28 `:419`). A stored column invites a lane to use it. **Factual correction:** drop `pr_base_sha`; "Affects main" uses the base branch from the current PR state at read time (`:272`).
12. **K-12** [INFORMATIONAL] (7/10) `revised-design.md:526` and `:571` "Undo and Reopen back to Needs review stay enabled", while `:324` and `:353` say "Needs review or Suggested". A link's Undo returns it to Suggested (RA SM-2, `requirements-analysis.md:307`), so a lane building from §13.3 would block a link's Undo while evidence is unavailable, against V1-C. **Factual correction:** "back to Needs review or Suggested" in both places.
13. **K-13** [INFORMATIONAL] (6/10) `revised-design.md:156` "only if `last_run_id` still equals its `runId`". The explain run gets its own `runId` (`:247`, `:321` "→ `202 {runId}`"), while the request's `runId` names the displayed catch-up (`:249`; OV-8, line 1539). Read literally, "its" never matches. **Factual correction:** "equals the catch-up `runId` the retry was started from".
14. **K-14** [INFORMATIONAL] (6/10) `revised-design.md:240` coverage text "threads started after <date> · known decision threads refreshed: N of M" vs `:519` "Slack coverage: threads since <date> · known decision threads refreshed: N of M". Two strings for one label. **Factual correction:** §5 quotes §13.3's copy (§13 wins for UI text).
15. **K-15** [INFORMATIONAL] (5/10) `revised-design.md:253` "a thread is sent to `extract_decisions` only if a candidate PR or one of the task's already-known relevant PRs references it (DEC-n, PR number or permalink)". Medium confidence, verify this is actually an issue: a PR can't reference a thread by its own PR number. V2-B's accepted scope (line 1636, option text line 1632) also caps the known-PR set "bounded by config", which the text drops. **Factual correction:** "… a PR references the thread (DEC-n or permalink), the thread mentions one of those PRs by number, or …; the known-PR set is capped in `config/`".
16. **K-16** [INFORMATIONAL] (7/10) Bookkeeping left out of TODO-R3: §21 (`:851`) lists the round-2 items round 3 refined but omits R2-4 (V-12, V-13), R2-13 (V-22, INV-33) and R2-17 (UD-22); §20 FR-DM-07 (`:733`) still lacks R2-16, which V-24 asked for (line 1396); design round-3 Pass 6 (line 2364) says the live region announces the end of a run "including the Partial banner", which neither D9 (`:469`) nor DR3-3 carries; §14's V12 row (`:585`) drops "on every surface" from V12's required proof (line 2095). **Factual correction:** add each.

Shared-code opportunities: none (no code). Diagrams: the §5 run pseudo-code (`:203-206`) needs K1's key text; no other diagram is stale.

**Dispositions (Section 2):** K-8 accepted as A (K2, D3): two specific banner lines; the no-mapping card states its own reason. K-9…K-16: factual corrections, applied with the round-4 documentation edit.

### Round 4, Section 3: Tests

**Framework:** unknown. No code, no test files (`git ls-files`: 0), and neither CLAUDE.md nor AGENTS.md has a Testing section. §14's layers stay proposals; no framework is proposed here.

**Round-3 behavior and round-4 corrections against §14** (`[PLANNED]` = a §14 row covers it; `[GAP→ADD]` = required proof of an approved answer or correction, added below):

```
CODE PATHS (proposed)                                         USER FLOWS
[+] pipeline: Slack slices + continuation (V6, V9, K1)        [+] Long history, Partial, user clicks [Refresh]
  ├── [PLANNED ★★★] overflow, Retry ×2, restart  §14:577        └── [GAP→ADD] Refresh resumes; cursor at its bound (K1)
  ├── [PLANNED ★★★] 11 threads, budget 10, custom run §14:577 [+] Partial banner reasons (DR3-3, K2)
  └── [GAP→ADD] Refresh (new upper bound) finds the key (K1)    ├── [PLANNED ★★] Slack down + newer results §14:589
[+] commands: installObservation / submitSuggestions            ├── [GAP→ADD] GitHub down line; page-cap line (K2)
  ├── [PLANNED ★★★] barriers incl. component edit, unlink §14:564 └── [GAP→ADD] no mapping → card only, no line (K2)
  └── [PLANNED ★★★] unlink discards remaining cards (K-7)    [+] Teammate re-checks a changed decision
[+] component verification (V1-B, V-25, K-2)                  ├── [PLANNED ★★★] confirm A, B arrives §14:574
  ├── [PLANNED ★★★] verify/unverify re-queues nothing §14:586   ├── [GAP→ADD] link headline copy (K-5)
  ├── [PLANNED ★★] could not inspect keeps status §14:586       └── [GAP→ADD] undo re-confirm → flag returns (K-6)
  ├── [GAP→ADD] outdated → "Dependency not verified" (K-2)
  └── [GAP→ADD] verify after analysis clears label, no re-run
[+] commands: eligibility (V1-C, K-12)
  └── [PLANNED ★★★] every action × 4 evidence states §14:571 (incl. link Undo → Suggested once §13.3 says so)
[+] rules: contract diff (V10, V-20, K-4)
  ├── [PLANNED ★★★] open/merge/squash/rebase/release §14:566
  ├── [PLANNED ★★★] external $ref → uncertain + reason §14:576
  ├── [GAP→ADD] `patch` field absent → "Impact uncertain", item still resolvable (K-4)
  └── [GAP→ADD] fixture patches use GitHub's shape: bare @@ hunks, "\ No newline" marker
[+] decision versions (V3, V4, OV-4, K-6)
  ├── [PLANNED ★★★] typo edit, stale observationId 409 §14:574
  └── [GAP→ADD] undo of a re-confirm restores "Changed since analysis" (K-6)
[+] RA SM-3 table (K-3)          [PLANNED ★★★] typo commit doesn't re-queue §14:552
[+] last_view explain update (K-13) [PLANNED ★★★] explain run never overwrites §14:579

LLM integration: no prompt, schema or model change in round 3 or 4. judge_link eval unchanged (Increment 2) [→EVAL].

COVERAGE: 13/21 paths have a planned test (62%) | Code paths: 11/16 (69%) | User flows: 2/5 (40%)
QUALITY: ★★★:11 ★★:2 | GAPS: 8, all closed by the required proof below (0 E2E; golden and unit cover them)
```

**Required proof added to §14** (from D2, D3 and the factual corrections; no new policy):

| Behavior | Test | Value |
|---|---|---|
| After a page-cap Partial, a [Refresh] from the banner (a new run with a new upper bound) resumes the bookmark, reads only the uncovered slices plus newer ones, and lands the cursor on its own bound | golden (extend §14:577) | protects=K1; fails_when=the upper bound returns to the key or Refresh starts a fresh continuation; why_new=§14:577 says "Retry", and the banner offers only Refresh; seam=none; no_claim=Slack rate limits (fixture) |
| The Partial banner shows "GitHub couldn't be reached. Slack results are shown." and the page-cap line, each once with one [Refresh]; a no-mapping run shows only its card | golden + component (extend §14:589) | protects=K2; fails_when=a reason renders no line or two; why_new=§14:589 covers the two DR3-3 lines only; seam=none; no_claim=visual layout |
| An outdated mapping shows "Dependency not verified" although `verified_version = mapping_version`; verifying a mapping after its assessment exists clears the label with no re-analysis | golden (extend §14:586) | protects=K-2 (FR-DM-06/08); fails_when=the label reads only the version pair or is stored on the assessment; why_new=§14:586 covers edits and verify/unverify, not outdated or label refresh; seam=none; no_claim=none beyond protects |
| Undoing a re-confirm brings "Changed since analysis" back | golden (extend §14:574) | protects=K-6 (V3, INV-29); fails_when=the flag reads the current version's digests; why_new=§14:574 never undoes a re-confirm; seam=none; no_claim=none beyond protects |
| A PR file entry with no `patch` field gives "Impact uncertain" + PR link, and the item stays resolvable; fixture patches are bare `@@` hunks, one with "\ No newline at end of file" | unit + Git fixture (extend §14:566) | protects=K-4 (V10, FR-IE-06); fails_when=the PC §4.11 "Evidence unavailable" row is built, or the parser only handles git-diff headers; why_new=§14:566 covers truncation, not absence or GitHub's header-less shape; seam=none; no_claim=GitHub's real omission threshold (E-8) |
| Confirmed A with a materially newer B: the link headline reads "Decision changed since confirmed: check this link" | golden (extend §14:589) | protects=K-5 (V4); fails_when=PC's headline rule is built unchanged; why_new=§14:589 asserts agreement but no copy; seam=none; no_claim=none beyond protects |

**Considered and dropped:** a separate test for the known-PR prefilter cap (K-15). Which PRs win under the cap isn't specified, and INV-24's golden already bounds LLM calls, so a test would assert invented policy.
**Tests made obsolete:** none. Every addition extends an existing §14 row.
**Regression rule:** no code exists, so no running behavior is at risk.

**Dispositions (Section 3):** 8 gaps; all are required proof of D2, D3 or factual corrections, so all are accepted with them. No pending test decision.
**Test plan artifact:** `~/.gstack/projects/Final_Project/karthikeyank-main-eng-review-test-plan-20261129-043637.md` (local to the reviewer's machine; adds to the round-3 plan).

### Round 4, Section 4: Performance

17. **K-17** [INFORMATIONAL] (5/10) `revised-design.md:193-194` stage 2 re-checks idle PRs whose stored assessments have a different "rules version, prompt version or model" (OV-10), and `:273` regenerates the explanation on a prompt or model change. Medium confidence, verify this is actually an issue: the first catch-up after a prompt bump makes one `explain_impact` call per stored assessment for that task's components. Scale: a handful of PRs in the reference scenario [estimated]; unknown for live data until E-3. LLM concurrency 4 (`:357`) bounds the wait, and the worst-case reservation (`:347`) bounds the spend. **Disposition:** no change; E-3 measures the first run after a prompt-version bump.
18. **K-18** [INFORMATIONAL] (4/10, suppressed to the appendix) K1 = A makes the in-memory continuation record covered slices per persona × task × window kind × since. Scale: about 5 study personas × 2 tasks [estimated], slice bounds only, lost on restart. No change.

No queries in loops, unbounded queries or missing indexes were found in the round-3 text. `source_observation` and `decision_version` are keyed by their lookup columns (round 3, line 1500), and nothing in round 3 adds a per-request scan.

**Dispositions (Section 4):** K-17 noted, no change (E-3 watches it). K-18 suppressed (appendix).

### Round 4: Outside voice (Codex, completed)

Provider: Codex `codex exec`, model gpt-6.2-astra (gstack catalog), read-only sandbox, 5-minute cap, `OUTSIDE_STATUS: completed`. Input: this round's approved decisions (K1, K2) and corrections K-2…K-17 first, then the target and pointers to the full documents in the repository (prior learning outside-voice-30kb-decisions-first). Codex also wrote the round-2 and round-3 outside findings, so agreement with those counts as one datum.

```
CODEX SAYS (plan review — outside voice):
════════════════════════════════════════════════════════════
1. High — A reviewer can confirm a link for a decision version they never saw. The inherited link command accepts only `action` and the link's `expectedVersion`. A Slack scan can advance the decision from B to C without judging links or changing the link row. A confirmation submitted from the still-open B screen can therefore pass the row check and bind to C. The status command has a displayed-version guard. The link command needs the same protection. proposal-claude.md:420, revised-design.md:245, revised-design.md:329, revised-design.md:524, revised-design.md:420.
2. High — The known-thread refresh can miss the edit V3 exists to detect. Stage 2 reads replies "since that thread's last observation." The design itself says editing a message or removing a reaction preserves its timestamp. An edit to yesterday's cited reply, with no new reply today, can therefore leave yesterday's confirmation unflagged. The typo-edit proof needs to start after the raw cache expires and exercise discovery through a normal run. revised-design.md:197–199, revised-design.md:338, revised-design.md:354, plan-review-2026-11-28.md:1475.
3. High — Unchanged threads can starve the eleventh thread indefinitely. Rotation uses the oldest observation, but an identical fetch "reuses the current observation." The schema has `observed_at` and specifies no refresh-time update on reuse. Ten unchanged threads can remain the oldest ten after a successful refresh. V9's two-run proof needs unchanged fingerprints and a successful-read timestamp that advances independently of content identity. revised-design.md:153, revised-design.md:197, revised-design.md:339, plan-review-2026-11-28.md:1942.
4. High — A single dense history slice can still prevent completion. The approved continuation records which fixed slices are covered. If one slice alone exceeds the page cap, a covered-slice record cannot distinguish its first unread page. Refresh can repeatedly read the same prefix without completing that slice. The proof needs more than one run's worth of pages inside one slice, with the relevant thread on its last page. plan-review-2026-11-28.md:2619, revised-design.md:368, revised-design.md:577.
5. High — A valid-looking truncated patch can produce a false contract diff. Drop the last complete hunk from a two-hunk patch. The remaining hunk can reverse-apply cleanly and yield a nonempty diff, passing both specified checks while omitting the second change. The plan promises "truncated patch → Impact uncertain" without specifying an independent completeness check. A fixture truncated between complete hunks exposes the gap. revised-design.md:263–265, revised-design.md:566, plan-review-2026-11-28.md:1995.
6. High — OV-2 cannot distinguish "judged unrelated" from "never judged." Stage 6 selects pairs without a judgment and promises rotation beyond the cap. The inherited rules produce "No suggestion" for an unrelated pair without an explicit reference. The only specified pair record is `pr_link`, whose states are suggested, confirmed, rejected and stale. None represents a completed negative judgment. The same negative pairs can consume the cap again while a real match waits. proposal-claude.md:319, revised-design.md:152, revised-design.md:223–227, plan-review-2026-11-28.md:1533.
7. High — A rejected link is displayed as a human confirmation. V5 keeps the earlier human decision on its version, whether confirmed or rejected. The sole changed-link display says "Confirmed for the earlier reading" for both. Reject on A and introduce material B. The queue then attributes the opposite action to the reviewer even if the history table is correct. plan-review-2026-11-28.md:1758, revised-design.md:152, revised-design.md:524, revised-design.md:587.
8. High — The queue projection drops resolved shared links before counting them. Its Link source admits only `suggested` links and links decided on an older version. Confirming a current suggestion removes it from both sets. The next paragraph requires that same link to count as Resolved for every persona. The two-persona proof cannot get both the list and its counts right from the specified projection. revised-design.md:170, revised-design.md:173–175, plan-review-2026-11-28.md:1630, revised-design.md:580.
9. High — OV-10 selects the right PR and then reuses the wrong explanation. Stage 2 selects an idle PR after a prompt or model change. Stage 5 says "fact-key hit → reuse." The fact key expressly excludes both values, so the run never reaches `explain_impact` on the path that requires regeneration. The bypass belongs in stage 5, and the proof must assert a new explanation with the existing review still resolved. revised-design.md:192–194, revised-design.md:216, revised-design.md:273, requirements-analysis.md:141.
10. High — The unavailable-evidence rule is only partly enforced at save time. The UI disables six resolving actions. The command contract names only "Confirm and Undo" for the transactional eligibility recheck. A user can open an available item, another fetch can record an outage, and the first user can still submit Reject, Dismiss or Not relevant through a command with no specified availability check. That defeats the required API/UI parity test. revised-design.md:353–356, requirements-analysis.md:170, plan-review-2026-11-28.md:1472.
11. High — The observation-install contract omits the value it must compare. The approved diagram calls `installObservation(subject, fingerprint)` after the fetch. Observation numbers are assigned at installation. For two differing fetch results, those arguments cannot tell the installer which observation was current when either fetch began. Publication can then faithfully validate against a stale result that was just installed as current. The barrier test must delay the fetch itself, before installation. plan-review-2026-11-28.md:2162–2167, revised-design.md:153, revised-design.md:339–340, revised-design.md:564.
12. Medium — The PR fingerprint misses changes that determine link confidence. The specified PR fingerprint covers head SHA and file patch. Editing the PR body to add or remove `DEC-14` changes neither, yet the inherited E rule reads the body and V12 makes E decisive. Two runs can disagree about High confidence while sharing the same observation ID, so the publication check accepts either result. revised-design.md:153, proposal-claude.md:308, revised-design.md:276, revised-design.md:340.
13. Medium — The privacy requirement has no exception for out-of-window GitHub reads. NFR-PR-01 says "fetch only whitelisted sources within the window" and grants a bounded exception for Slack threads. OV-10 requires revisiting idle PRs outside that window, and stage 3 retrieves their PR object, files patch and contract. Either those reads need an approved GitHub exception or the design needs to identify persisted inputs sufficient for each recheck. requirements-analysis.md:222, revised-design.md:192–194, revised-design.md:209–211, revised-design.md:588.
14. Medium — Expired evidence has a required test and no specified outcome. The proof distinguishes available, changed, unavailable and expired evidence. The evidence DTO exposes only `same | changed | unavailable`, while Confirm must make zero source calls and use a bounded observation. Once the TTL expires, the plan never says which action the API accepts, which control the UI shows, or what refreshes eligibility. plan-review-2026-11-28.md:1472, revised-design.md:322, revised-design.md:353–356, revised-design.md:571.
15. Medium — The status API lost the identity of the superseding decision. SM-1 requires "Marked superseded by DEC-y," and the inherited command accepted `supersededBy`. The replacement request adds `versionId` and `observationId` but drops `supersededBy`, even though the schema retains `superseded_by`. A verifier can select Superseded but cannot identify the replacement. requirements-analysis.md:296, proposal-claude.md:419, revised-design.md:150, revised-design.md:329.
16. Medium — The edit warning has two incompatible lifetimes. OV-5 explicitly says a material re-read replaces "Changed since analysis" with "Changed since confirmed." RA's SM-1 says the same. The screen contract instead says the former warning "clears only when a person re-confirms." A material re-read before any human action has two different expected displays. plan-review-2026-11-28.md:1536, requirements-analysis.md:295, revised-design.md:523.
17. Medium — INV-23 forbids the shared re-queues introduced by round 3. It says "Reviews re-queue only on a fact-key change." An edited Slack citation must re-queue a decision, and a material decision version must re-queue a link, even with the impact fact key unchanged. Scope the invariant to impact reviews so a shared-queue implementation can satisfy both rules. revised-design.md:354–355, revised-design.md:414, requirements-analysis.md:141.

Recommendation: Return the design for correction before WP0 freezes the contracts because the current text permits false human attribution, missed Slack evidence, and stale results that still pass publication checks.
VERDICT: FINDINGS
════════════════════════════════════════════════════════════
```

(Markdown emphasis in Codex's output is dropped here; the chat transcript has it verbatim.)

**Cross-model tension: each finding verified by Claude against the documents.**

| # | Verdict | Evidence | Disposition |
|---|---|---|---|
| OV4-1 | Confirmed (9/10) | `proposal-claude.md:420` `POST /api/links/:id/review {action, expectedVersion}`; V5 rebinds `decision_version_id` on Confirm/Reject (`revised-design.md:152`) | **Correction (completes INV-29, "a person attests only to evidence they were shown"):** link Confirm/Reject carry the displayed `decisionVersionId`; a different current version returns `409 CHANGED` |
| OV4-2 | Confirmed (8/10) | `revised-design.md:197-199` "reading every reply since that thread's last observation" vs `:338` edits and reaction removals keep their timestamp, and `:153` the fingerprint covers "edits and reactions" | **Correction (completes V3/C5 and the fingerprint definition):** a known-thread refresh re-reads the whole thread (root and all replies, within UD-17); the V3 golden starts after the raw cache has expired and goes through a normal run |
| OV4-3 | Confirmed (8/10) | `:197` "oldest observation first" with `:339` reuse of an identical fingerprint; `:153` has only `observed_at` | **Correction (restores V9's proof "every thread is read within two runs"):** rotation orders by last successful refresh; `source_observation` gains `last_checked_at`, which `installObservation` also updates on reuse |
| OV4-4 | Confirmed (7/10) | K1's accepted scope records covered slices only (line 2535); `:368` page cap | **Correction (completes K1, behavior unchanged):** the continuation also records the read position (last message ts reached) inside a partly read slice; proof: one slice larger than a run's page cap, relevant thread on its last page |
| OV4-5 | Confirmed, medium (6/10) | `:265` "missing, truncated or non-applying patch" with no completeness test; GitHub's truncation shape is unverified (Scope Challenge) | **Correction (completes V10's "truncated → Impact uncertain"):** a patch counts as complete only if its added and removed line counts equal the file entry's `additions` and `deletions`; otherwise "Impact uncertain"; fixture: a patch missing its last hunk |
| OV4-6 | Confirmed (8/10) | `:223-227` "every pair without a judgment on that version"; `pr_link` states (`:152`) and PC "No suggestion" (`proposal-claude.md:319`) leave no record of a negative judgment | **Implementation choice** → K3 (D4) |
| OV4-7 | Confirmed (9/10) | V5 keeps confirmed **or** rejected state (line 1758); `:524` shows only "Confirmed for the earlier reading" | **Correction (mirrors V5):** the row shows "Confirmed for the earlier reading" or "Rejected for the earlier reading", following the stored human state |
| OV4-8 | Confirmed (8/10) | `:170` Link source = suggested or decided on an older version; `:173` "Resolved once anyone acts" | **Correction (completes V2-A):** the type table defines Needs review membership; Resolved also counts links confirmed or rejected on the current version and decisions whose human status binds to the current version with no flag |
| OV4-9 | Confirmed (9/10) | `:216` "fact-key hit ─► reuse"; `:273` prompt version and model are not in the fact key | **Correction (completes FR-IE-10 and OV-10):** stage 5 reuses the stored explanation only when fact key, prompt version and model all match; otherwise it regenerates the explanation and keeps the assessment's identity and review states |
| OV4-10 | Confirmed (9/10) | `:356` "Confirm and Undo re-check, inside the command …" vs `:353` six disabled resolving actions | **Correction (completes V1-C):** every resolving command (Confirm, Not relevant, Dismiss, Confirm link, Reject, Set status) and Undo re-checks eligibility in its transaction with zero source calls; INV-26 widens to match |
| OV4-11 | Confirmed (8/10) | `:339` "Installation is itself compare-and-swap" with no expected value; record diagram line 2162 `installObservation(subject, fingerprint)` | **Correction (completes R2-3):** `installObservation(subject, fingerprint, expectedObservationNo)`, where the expected number is captured before the fetch; if the current observation moved and the fingerprint differs, the install is refused and that subject's result is discarded (Partial); barrier tests delay the fetch itself |
| OV4-12 | Confirmed (8/10) | `:153` PR fingerprint = head SHA + files patch; E reads the PR title and body (`proposal-claude.md:308`) | **Correction (completes INV-27):** the PR fingerprint also covers the title and body (commit messages are covered by head SHA) |
| OV4-13 | Confirmed (8/10); pre-existing since OVC3 (round 1), widened by OV-10 and R2-14 | `requirements-analysis.md:222` NFR-PR-01 "fetch only … within the window" with a Slack-only exception; `revised-design.md:192-194` idle-PR re-checks outside the window | **Requirement conflict** → K4 (D5) |
| OV4-14 | Confirmed (8/10) | approved C9 (line 498) "Confirm uses the last-known availability **within the TTL**"; `revised-design.md:30` dropped "within the TTL" | **Correction (restores C9):** past the TTL, last-known availability no longer counts: resolving actions are disabled as for unavailable evidence until the evidence fetch (opening the item, or Retry evidence) refreshes it; commands still make zero source calls; `digestStatus` gains `expired` |
| OV4-15 | Confirmed (9/10) | `proposal-claude.md:419` `{status, supersededBy?, expectedVersion}` vs `revised-design.md:329` (no `supersededBy`) | **Correction (restores SM-1's "superseded by DEC-y"):** the status request keeps `supersededBy?`, required when status = Superseded |
| OV4-16 | Confirmed (8/10) | OV-5(a) (line 1536) and RA SM-1 (`requirements-analysis.md:295`): a material re-read replaces the flag; `revised-design.md:523` and `:354` "clears only when a person re-confirms" | **Correction (follows OV-5a and SM-1):** "Changed since analysis" shows only while the current version is not materially newer than the human version; once a material re-read exists, "Changed since confirmed — needs review" replaces it. This refines K-6. |
| OV4-17 | Confirmed (9/10) | INV-23 (`:414`) "Reviews re-queue only on a fact-key change" vs `:354-355` decision and link re-queues | **Correction:** INV-23 reads "**Impact** reviews re-queue only on a fact-key change" |

Codex's verdict ("return the design for correction before WP0 freezes the contracts") agrees with this review's: every item is a documentation edit, and two need an owner choice.

**Required proof from the outside-voice corrections** (added to §14 with TODO-R4; each extends an existing row):

| Behavior | Test | Value |
|---|---|---|
| A scan moves the decision from B to C while B's link is open; Confirm link with B's `decisionVersionId` returns 409 CHANGED and binds nothing | API (extend §14:587) | protects=OV4-1 (INV-29); fails_when=link review omits the displayed version; why_new=no row advances a decision under an open link; seam=none; no_claim=none beyond protects |
| After the raw cache expires, an edit to an older cited reply (no new reply) is found by a normal catch-up and shows "Changed since analysis" | golden (extend §14:574) | protects=OV4-2 (V3); fails_when=refresh reads only replies newer than the last observation; why_new=§14:574 edits inside the cache; seam=none; no_claim=Slack edit semantics (fixture) |
| 11 known threads with unchanged content, budget 10: every thread is refreshed within two runs | golden (extend §14:577) | protects=OV4-3 (V9); fails_when=rotation orders by the reused observation's `observed_at`; why_new=§14:577 doesn't hold fingerprints constant; seam=none; no_claim=none beyond protects |
| One slice larger than a run's page cap, relevant thread on its last page: Refresh resumes inside the slice and finds it | golden (extend §14:577) | protects=OV4-4 (K1); fails_when=the continuation records whole slices only; why_new=§14:577's overflow spans slices; seam=none; no_claim=Slack rate limits (fixture) |
| A two-hunk patch missing its last hunk gives "Impact uncertain" | unit (extend §14:566) | protects=OV4-5 (V10); fails_when=line counts aren't compared with `additions`/`deletions`; why_new=§14:566 truncates mid-hunk only; seam=none; no_claim=GitHub's real truncation shape (E-8) |
| Rejected on A, material B arrives: the row reads "Rejected for the earlier reading" | golden (extend §14:587) | protects=OV4-7 (V5); fails_when=the copy ignores the stored human state; why_new=§14:587 checks state, not copy; seam=none; no_claim=visual layout |
| Resolved counts include a link confirmed on the current version and a decision with a current human status, for both personas | golden + API (extend §14:580) | protects=OV4-8 (V2-A); fails_when=the projection lists only Needs review sources; why_new=§14:580 resolves but doesn't count Resolved; seam=none; no_claim=none beyond protects |
| A prompt-version bump regenerates an idle PR's explanation while its review stays resolved | golden (extend §14:588) | protects=OV4-9 (FR-IE-10); fails_when=stage 5 reuses on a fact-key hit alone; why_new=§14:588 asserts re-check, not a new explanation; seam=none; no_claim=explanation quality (fixture) |
| Every resolving command rejects when the last-known availability is unavailable or past the TTL, with zero source calls | API (extend §14:571) | protects=OV4-10, OV4-14 (V1-C, C9); fails_when=only Confirm and Undo re-check; why_new=§14:571 doesn't define expired; seam=none; no_claim=none beyond protects |
| The barrier delays the older fetch before it returns; its install is refused and the run ends Partial | golden barrier (extend §14:564) | protects=OV4-11 (R2-3); fails_when=install has no expected observation; why_new=§14:564 delays analysis, not the fetch; seam=none; no_claim=real timing (barriers) |
| A PR body edit that adds DEC-n makes a new PR observation and discards a run that analyzed the old body | golden barrier (extend §14:564) | protects=OV4-12 (INV-27); fails_when=the PR fingerprint omits title/body; why_new=no barrier edits the body; seam=none; no_claim=none beyond protects |
| Superseded without `supersededBy` is refused; with it, the decision shows "Superseded by DEC-y" | API (extend §14:574) | protects=OV4-15 (SM-1); fails_when=the field stays dropped; why_new=no row sets Superseded; seam=none; no_claim=none beyond protects |
| An edit, then a material re-read before anyone acts: only "Changed since confirmed — needs review" shows | golden (extend §14:574) | protects=OV4-16 (OV-5a, SM-1); fails_when=both flags show or the old one persists; why_new=§14:574 never re-reads after an edit; seam=none; no_claim=LLM materiality (fixture) |

OV4-17 is a wording change to INV-23 with no new behavior, so it needs no test.

## Decision ledger (round 4)

### K1: How a Refresh after a Partial catch-up finds its Slack resume bookmark (K-1, reopens V9's key)
Finding: K-1 (CRITICAL, 7/10, `revised-design.md:204-206`, with `:186`, `:368`, `:474`, `:577`); reviewer Claude
Plan baseline: V6 (round-3 D6 = A, line 1797): in-memory bookmark; "the cursor advances only when slices cover window_start through the resumed run's upper bound and lands on that bound"; required proof "Retry twice: full coverage, cursor at the last run's upper bound, no gap". V9 (round-3 D9 = A, line 1941): bookmark keyed by persona × task × window kind × since × upper bound. DR3-3 (design round-3 D8 = 3A): the Partial banner offers one [Refresh].
Runtime evidence: no code. The conflict is read from the documents: a new run captures a new upper bound at admission (`:186`), so under V9's key it can never match a stopped run's bookmark.
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| K1 continuation key | persona × task × window kind × since × upper bound (V9) | persona × task × window kind × since; the continuation records which slices are covered | unchanged (V9) |
| Upper bound of a Refresh or Retry after a Partial | new bound at admission (`:186`) | new bound at admission (unchanged) | the stopped run's bound |
| Cursor landing | the covered upper bound (V6) | that run's own upper bound once window_start → bound is covered | the stopped run's upper bound |
| RA SM-6 wording ("to the run's start time") | as written | unchanged | reworded to "the resumed window's upper bound" |
| `revised-design.md:577` proof | "cursor at the last upper bound" | unchanged | reworded to the stopped run's bound |
| V6 in-memory storage and restart rule | approved | unchanged | unchanged |
| V9 budget rotation and "N of M" line | approved | unchanged | unchanged |
| K-2…K-7 corrections | factual, approved basis | unchanged | unchanged |
Question D2:
D2 — How should a Refresh after a Partial catch-up find its Slack resume bookmark?
Project/branch/task: main (one commit; round-3 edits uncommitted); round-4 check of revised-design.md §5 (V6 + V9).
ELI10: When a Slack history is too long for one catch-up, the run stops part-way, ends Partial, and keeps an in-memory bookmark so the next try continues instead of starting over (revised-design.md:203-206, :368). Round 3 keyed that bookmark by persona, task, window kind, start date and the run's upper bound. But every new run, including the [Refresh] the Partial banner offers (:474), captures a fresh upper bound when it starts (:186), so it never finds the bookmark. It re-reads the same first pages, ends Partial again, and the window never moves. Your approved V6 proof expects the opposite: "Retry twice: full coverage, cursor at the last run's upper bound" (:577).
Stakes if we pick wrong: a developer with a long Slack history gets a Partial catch-up on every refresh and their window never advances, the same livelock V9 was meant to remove.
Recommendation: A because it matches your approved V6 proof and RA SM-6 as written, keeps V9's custom-versus-automatic separation, and a refresh still picks up the newest messages.
Note: options differ in kind (how the bookmark is matched), not coverage — no completeness score.
Pros / cons:
A) Drop the upper bound from the key (recommended)
  ✅ A Refresh with the same persona, task, window kind and start finds the bookmark and reads only the unread slices plus newer ones
  ✅ The cursor lands on the last run's own upper bound, as V6's proof and RA SM-6 ("to the run's start time") already say
  ❌ The bookmark has to record which slices are done, a little more state in the run registry (human: ~1h / CC: ~10min)
B) Reuse the stopped run's upper bound
  ✅ Keeps V9's key exactly; a Refresh continues the same fixed window up to the same bound
  ✅ Simplest bookkeeping: one bound and one continuation per window
  ❌ The resumed run ignores anything newer than the old bound until another catch-up; SM-6 and the §14 proof need rewording (human: ~1h / CC: ~10min)
Net: both end the livelock; A keeps the approved proof and fresher data, B keeps V9's wording and needs an RA tweak.
Header: Resume key
Options:
A) Drop upper bound from key (recommended)
The in-memory continuation is keyed by persona × task × window kind × since and records which fixed slices are covered. Any later run with the same key (Refresh or Retry) reads only the uncovered slices plus the slices up to its own upper bound. The cursor moves only when slices cover window_start through that run's upper bound, and lands on it. A restart still loses the bookmark. Proof: revised-design.md:577 as written (Retry twice, restart between, cursor at the last run's upper bound).
B) Reuse stopped run's bound
Keep V9's key. A Refresh or Retry with the same persona × task × window kind × since reuses the stopped run's upper bound, so it finds the continuation. The cursor lands on that older bound, and the next catch-up covers the rest. RA SM-6 ("to the run's start time") and revised-design.md:577 are reworded to "the resumed window's upper bound".

State: approved
Actual answer: A) Drop upper bound from key (round-4 D2, answered 2026-11-29)
Accepted scope: The in-memory continuation is keyed by persona × task × window kind × since (the upper bound leaves the key) and records which fixed slices are covered. Any later run with the same key (Refresh or Retry) reads only the uncovered slices plus the slices up to its own upper bound. The cursor moves only when slices cover window_start through that run's upper bound, and lands on it. A restart still loses the bookmark. V6's in-memory storage, restart rule and proof (revised-design.md:577) and V9's budget rotation and "N of M" line are unchanged; RA SM-6 is unchanged. Doc edits: revised-design.md §5 stage 2 key text (:204-206), §10 page-cap row (:368, "a later Refresh or Retry with the same key resumes"), §22 V6/V9 row. Required proof: revised-design.md:577 as written, plus a Refresh (not only Retry) from the Partial banner resumes the continuation.
History: reopens V9's key (round-3 D9 = A, batch 4, line 1941). Reason: contradictory evidence inside approved texts. V6's required proof and DR3-3's [Refresh] both assume a later run finds the bookmark, and V9's key prevents it. V9's budget rotation and V6's in-memory storage are not reopened.

### K2: Partial banner lines for the Partial causes DR3-3 doesn't list (K-8)
Finding: K-8 (INFORMATIONAL, 7/10, `revised-design.md:474`, with `:203`, `:368`, `:191`, `:520`; `proposal-claude.md:483`); reviewer Claude
Plan baseline: DR3-3 (design round-3 D8 = 3A, line 2324): one banner, "one line per reason", two lines written ("Slack couldn't be reached." / "Newer results arrived during this catch-up."), then "Nothing is skipped: your next catch-up starts from <date>." and one [Refresh]. §14 (`revised-design.md:589`): "the Partial banner lists each reason once with one [Refresh]".
Runtime evidence: no code. §5 and PC §4.11 name two more source causes of Partial (GitHub failure, Slack page cap) with no banner copy; the no-mapping Partial has its own card.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| GitHub-failure line | none | "GitHub couldn't be reached. Slack results are shown." | "Some sources couldn't be read completely." | pending, for /plan-design-review |
| Slack page-cap line | none | "Slack history was too long to read in one catch-up. Refresh continues where it stopped." | "Some sources couldn't be read completely." | pending, for /plan-design-review |
| No-mapping Partial | card only (`:520`), banner unspecified | reason shown once, by its "Limited task context" card; no banner line | same as A | pending, for /plan-design-review |
| DR3-3's two existing lines, header, footer and one [Refresh] | approved | unchanged | unchanged | unchanged |
| K1 (D2 = A): Refresh resumes the bookmark | approved | unchanged | unchanged | unchanged |
Question D3:
D3 — What should the Partial banner say for the Partial causes DR3-3 doesn't list?
Project/branch/task: main (one commit; round-3 edits uncommitted); round-4 check of revised-design.md §13.1 DR3-3 against §5.
ELI10: Your DR3-3 decision gives the Catch-up Partial banner one line per reason, but only two lines were written: Slack unreachable and "Newer results arrived" (revised-design.md:474). The pipeline has two more Partial causes with no line: GitHub couldn't be reached (:203; PC §4.11) and the Slack history was too long for one catch-up (:368). A third, no mapping, already explains itself with a "Limited task context" card (:520). Without copy, each build lane invents its own text, or the banner shows "Some results may be incomplete:" with nothing under it.
Stakes if we pick wrong: a user sees a Partial banner with no reason, or wording that doesn't match what Refresh actually does.
Recommendation: A because it mirrors the approved Slack line, tells users that Refresh continues where it stopped (true after your D2 answer), and adds no new pattern.
Completeness: A=9/10, B=6/10, C=3/10
Pros / cons:
A) Two specific lines (recommended)
  ✅ Every Partial cause gets exactly one plain-language reason, so the banner never shows an empty list
  ✅ The page-cap line says Refresh continues where it stopped, which your D2 answer makes true
  ❌ Two more strings in shared/vocabulary and two more banner cases in the §14 golden (human: ~30min / CC: ~5min)
B) One generic line
  ✅ One string covers a GitHub failure, a page cap and any cause added later
  ✅ The smallest vocabulary change of the three options
  ❌ Users can't tell which source failed or whether Refresh will help (human: ~15min / CC: ~3min)
C) Leave it to /plan-design-review
  ✅ A designer settles the copy together with the other banner states
  ✅ No UI copy is decided inside an eng review
  ❌ The copy stays undefined until that review runs, so WP6 can't finish the Partial state
Net: A names each cause in DR3-3's own pattern; B is shorter but vaguer; C waits on another review.
Header: Banner copy
Options:
A) Two specific lines (recommended)
Add "GitHub couldn't be reached. Slack results are shown." and "Slack history was too long to read in one catch-up. Refresh continues where it stopped." to the DR3-3 banner. A no-mapping run states its reason once, in its "Limited task context" card, with no banner line. DR3-3's header, footer and single [Refresh] are unchanged. Proof: extend revised-design.md:589 with both new reasons and the no-mapping case.
B) One generic line
Any source-related Partial cause without its own line shows "Some sources couldn't be read completely." A no-mapping run states its reason once, in its "Limited task context" card, with no banner line. DR3-3's header, footer and single [Refresh] are unchanged. Proof: extend revised-design.md:589 with one GitHub failure, one page cap and the no-mapping case.
C) Leave it to /plan-design-review
Record the two missing lines and the no-mapping banner behavior as open design items for the next /plan-design-review. No copy changes now; DR3-3 stays as written.

State: approved
Actual answer: A) Two specific lines (round-4 D3, answered 2026-11-29)
Accepted scope: The DR3-3 banner gains "GitHub couldn't be reached. Slack results are shown." and "Slack history was too long to read in one catch-up. Refresh continues where it stopped." A no-mapping run states its reason once, in its "Limited task context" card, with no banner line. DR3-3's existing lines, header, footer and single [Refresh] are unchanged. Doc edits: revised-design.md §13.1 DR3-3 (:474), §13.3 Catch-up run Partial cell (:519), §10 page-cap row (:368). Required proof: extend revised-design.md:589 with both new reasons and the no-mapping case.
History: none

### K3: Recording a link judgment that produced no suggestion (OV4-6)
Finding: OV4-6 (High per Codex; Claude 8/10, `revised-design.md:223-227`, `:152`; `proposal-claude.md:319`); reviewer Codex, verified by Claude
Plan baseline: OV-2 (round-3 Codex correction, line 1533): "the trigger is any (current decision version, known relevant PR) pair with no judgment on that version … pairs beyond the cap rotate, least recently judged first"; `pr_link` states suggested, confirmed, rejected, stale (`revised-design.md:152`); PC "No suggestion" outcomes (`proposal-claude.md:319`) create no row.
Runtime evidence: no code. A pair judged unrelated leaves no record, so it still counts as "without a judgment" on every run and keeps its place at the front of the rotation.
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| Record of a judgment with no suggestion | none | `pr_link` row in a hidden state `not_suggested` with the judged version and a new `judged_at` column | none; negative pairs re-judged every run | none until WP7 counts pairs vs the cap | none, listed unresolved |
| Meaning of "without a judgment" | undefined for negative outcomes | no `pr_link` row judged on the current version | as now | as now | as now |
| Rotation order beyond the cap | "least recently judged first", no timestamp | never-judged first, then oldest `judged_at` | as now | as now | as now |
| Queue, UI lists, counts, SM-2 user-visible states | approved | unchanged (`not_suggested` never shown or counted) | unchanged | unchanged | unchanged |
| K1, K2 and the factual corrections | approved | unchanged | unchanged | unchanged | unchanged |
| K4 (OV4-13) | pending | pending | pending | pending | pending |
Question D4:
D4 — Should the app remember a link check that found no match, so it isn't re-checked forever? (Codex finding 6)
Project/branch/task: main (one commit; round-3 edits uncommitted); round-4 outside voice, finding OV4-6 on OV-2 (revised-design.md §5 stage 6).
ELI10: Round 3 promised that every decision-and-PR pair gets checked by the AI once per decision version, and that pairs beyond a per-run cap take turns, least recently checked first (revised-design.md:223-227). But when the AI finds no match, nothing is saved: the link table only stores suggested, confirmed, rejected and stale links (:152). So an unrelated pair looks "never checked" on every run, gets checked again, and stays at the front of the line while a real match waits behind it.
Stakes if we pick wrong: a real decision-to-PR link is never suggested once a team has more candidate pairs than the cap, and every catch-up spends AI calls re-checking pairs already known to be unrelated.
Recommendation: A because it makes OV-2's promise true with one hidden state and one column, no new table, and nothing changes in what users see.
Completeness: A=9/10, B=5/10, C=5/10, D=5/10
Pros / cons:
A) Apply this change (recommended)
  ✅ A pair checked once per decision version stays checked, so a real match behind it is reached on the next run
  ✅ No new table, and the queue, lists, counts and SM-2's visible states don't change
  ❌ One hidden link state and one column that every link query must filter out (human: ~2h / CC: ~15min)
B) Keep this row's current value
  ✅ No schema change; the link table keeps exactly its four states
  ✅ The LLM request cache can absorb some of the repeat checks
  ❌ Past the cap, unrelated pairs re-checked every run can block a real match indefinitely
C) Investigate before choosing
  ✅ WP7's hand-written fixtures will show how many pairs the reference scenario has against the cap
  ✅ If the study scale never exceeds the cap, the schema stays as it is
  ❌ Leaves the rotation rule unimplementable as written while WP4 builds the link table
D) Defer this proposed change only
  ✅ Keeps this review moving; the gap is recorded as an unresolved decision
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP4 freezes the pr_link schema
Net: A spends one hidden state to make the approved rotation work; B-D keep a starvation path open.
Header: No-match checks
Options:
A) Apply this change (recommended)
Every judge_link outcome is recorded. A pair that yields no suggestion gets a pr_link row in a hidden state not_suggested, with the judged decision version and a new judged_at column; it never appears in the queue, UI lists, counts or SM-2's visible transitions. "Without a judgment" means no row judged on the current version; beyond the cap, never-judged pairs go first, then the oldest judged_at. A later judgment that scores the pair moves it to Suggested. Proof: with the cap at 1, an unrelated pair is judged once per decision version and a real match behind it is judged on the next run.
B) Keep this row's current value
No record of a no-suggestion judgment. Negative pairs are re-judged on every run (the requestKey cache may absorb the cost), and the doc states that past the cap a real match can wait behind unrelated pairs.
C) Investigate before choosing
Keep the current text. During WP7, count the reference scenario's (decision version, known PR) pairs against the configured cap, then decide. No other rule changes.
D) Defer this proposed change only
Keep the current text and list OV4-6 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-4 D4, answered 2026-11-29)
Accepted scope: Every judge_link outcome is recorded. A pair that yields no suggestion gets a `pr_link` row in a hidden state `not_suggested`, with the judged decision version and a new `judged_at` column; it never appears in the queue, UI lists, counts or SM-2's visible transitions. "Without a judgment" means no row judged on the current version; beyond the cap, never-judged pairs go first, then the oldest `judged_at`. A later judgment that scores the pair moves it to Suggested. Doc edits: revised-design.md §4 `pr_link` row (:152), §4 queue table note (`not_suggested` excluded), §5 stage 6 (:223-227). Required proof: with the cap at 1, an unrelated pair is judged once per decision version and a real match behind it is judged on the next run (extend revised-design.md:584).
History: none

### K4: GitHub reads outside the window vs NFR-PR-01 (OV4-13)
Finding: OV4-13 (Medium per Codex; Claude 8/10, `requirements-analysis.md:222`, `revised-design.md:192-194`, `:209-211`, `:223-227`); reviewer Codex, verified by Claude. Pre-existing since OVC3 (round 1); widened by OV-10 and R2-14.
Plan baseline: RA NFR-PR-01 (`requirements-analysis.md:222`): "fetch only whitelisted sources within the window", with UD-17's bounded exception for Slack only. Design (approved OVC3, R2-14, OV-10): stage 2 re-checks idle PRs that already have assessments when blobs, `mapping_version`, rules, prompt or model change; stage 3 then reads their PR object, files patch and contract at head; stage 6 judges known relevant PRs.
Runtime evidence: no code. The design reads PRs not updated in the window; RA allows no GitHub exception. The source text behind NFR-PR-01 (A2§6, A3§4a) was not re-read here (no PDF text tool).
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| RA NFR-PR-01 | within the window; Slack-only exception (UD-17) | UD-24: also, in the whitelisted repo only, re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, contract and mapped component files at head) | as written | as written until A2§6/A3§4a are re-read | as written, conflict listed unresolved |
| Idle-PR re-checks (OVC3, OV-10) and known-PR judging (R2-14) | read PRs outside the window | unchanged | limited to PRs updated inside the window | unchanged | unchanged |
| What the model receives (NFR-PR-01's last sentence, NFR-CO-02) | current analysis context only | unchanged | unchanged | unchanged | unchanged |
| K1, K2, K3 and the factual corrections | approved | unchanged | unchanged | unchanged | unchanged |
Question D5:
D5 — May CAAC re-read older PRs outside the catch-up window to keep their stored results current? (Codex finding 13)
Project/branch/task: main (one commit; round-3 edits uncommitted); round-4 outside voice, finding OV4-13 (NFR-PR-01 vs revised-design.md §5).
ELI10: The privacy requirement says CAAC fetches only from whitelisted sources within the time window, with one approved exception for older Slack threads (requirements-analysis.md:222, UD-17). But the design, since round 1, re-reads older PRs that already have a stored impact whenever a component file, mapping, rule or prompt changes, and round 3 extended that (revised-design.md:192-194). It also checks known PRs against new decisions (:223-227). Those PRs are outside the window, and RA has no GitHub exception, so a requirement is being bent without a recorded decision.
Stakes if we pick wrong: either the design quietly breaks a stated privacy requirement, or stored impacts for older PRs go stale and never re-queue when your own component code changes.
Recommendation: A because it records a bounded exception like UD-17 for reads the design already depends on, limited to one whitelisted repo and PRs CAAC already tracks, and the model still sees only the current analysis.
Completeness: A=9/10, B=6/10, C=5/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ RA and the design agree, and the exception is bounded to the whitelisted repo and PRs CAAC already tracks
  ✅ Stored impacts stay current when your component files, mapping or rules change, as FR-IE-10 requires
  ❌ One more UD and a wider stated read scope for the paper's privacy section (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ The privacy requirement stays exactly as written, with no new exception
  ✅ Fewer GitHub reads per catch-up
  ❌ Re-checks and link judging skip older PRs, so their impacts go stale until the PR changes again (human: ~2h / CC: ~15min)
C) Investigate before choosing
  ✅ Re-reading A2§6 and A3§4a may show the window rule was only ever about Slack messages
  ✅ No requirement or design change until the source text is checked
  ❌ The conflict stays in the contracts WP0 is about to freeze
D) Defer this proposed change only
  ✅ Keeps this review moving; the conflict is recorded as unresolved
  ✅ Every other approved rule stays as it is
  ❌ The build ships a known requirement conflict unless someone reopens it
Net: A writes down the exception the design already relies on; B honors the text and gives up freshness for older PRs.
Header: GitHub window
Options:
A) Apply this change (recommended)
New UD-24 amends NFR-PR-01: in the whitelisted repo only, CAAC may also re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, the contract and the mapped component files at head), so stored results stay current. What the model receives is unchanged. Recorded in RA (v1.5) and revised-design.md §15.
B) Keep this row's current value
NFR-PR-01 stays as written. Idle-PR re-checks (OVC3, OV-10) and known-PR link judging (R2-14) only read PRs updated inside the window; stored results for older PRs refresh when the PR changes again. revised-design.md §5 stages 2 and 6 and their §14 rows narrow accordingly.
C) Investigate before choosing
Keep both texts for now. Re-read A2§6 and A3§4a (the sources of NFR-PR-01), then choose between A and B. No other rule changes.
D) Defer this proposed change only
Keep both texts and list OV4-13 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-4 D5, answered 2026-11-29)
Accepted scope: New UD-24 amends NFR-PR-01: in the whitelisted repo only, CAAC may also re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, the contract and the mapped component files at head), so stored results stay current. What the model receives is unchanged. Recorded in RA v1.5 (§11.4 UD-24, NFR-PR-01, header) and revised-design.md §15 and §20 (NFR-PR-01 row). Required proof: covered by the existing OVC3/OV-10 and R2-14 goldens (revised-design.md:562, :584, :588); the sources whitelist guard (FR-SRC-03, verified by inspection) is unchanged.
History: none

### TODO-R4: Apply the round-4 corrections to revised-design.md and RA v1.5
Finding: all accepted round-4 items: K1–K4 (D2–D5), factual corrections K-2…K-7 and K-9…K-16, and the Codex corrections OV4-1…5, 7…12 and 14…17; reviewer Claude (Codex for OV4-n)
Plan baseline: none (new follow-up). `revised-design.md` (file sha256 `c6b89ab76c32aaca…`) and RA v1.4 (`420af032035c7ca7…`) are unchanged by this review.
Runtime evidence: none needed (documents only)
- **What:** edit `revised-design.md` §1, §4 (`component`, `task_component`, `decision`, `pr_link`, `source_observation`, `assessment`, `catchup_state`, queue table), §5 (stages 2, 3, 5, 6, prefilter, coverage text), §6 (verification, headline, contract completeness), §8 (status and link routes, evidence DTO), §9 items 4 and 9, §10, §12 (INV-23, INV-26), §13.1 (DR3-3, D9), §13.3, §14, §15 (UD-24), §20, §21, §22 (round-4 table), and RA (v1.5: UD-24 and NFR-PR-01; SM-3; glossary Reject; HA-04), exactly as the round-4 accepted scopes and correction texts above state.
- **Why:** until then the design, RA and this record disagree again, and WP0 would freeze contracts with a resume livelock, two starvation paths and an unguarded link confirmation.
- **Pros:** one consistent source of truth before WP0, and §22's "applied" claim becomes true for round 4 as well.
- **Cons:** about 35 edits across two documents plus one careful re-read (human: ~3h / CC: ~30min).
- **Context:** this section lists every edit with file:line receipts. Order: the ledger's accepted scopes (K1–K4), then K-2…K-16, then the Codex table (OV4-n). The test additions are in Section 3's "Required proof" table and `~/.gstack/projects/Final_Project/karthikeyank-main-eng-review-test-plan-20261129-043637.md`. Re-run the 118-ID check after the edit.
- **Depends on / blocked by:** nothing; it blocks WP0.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| Round-4 documentation edit | recorded only in this file | TODO-R4 added to TODOS.md; no edit now | no TODO, no edit | recorded as the next step (Implementation Task); applied only when the owner says so |
| K1–K4 accepted scopes and corrections | approved | unchanged | unchanged | unchanged |
Question D6:
D6 — How should the round-4 corrections reach revised-design.md and the requirements?
Project/branch/task: main (one commit; round-3 edits uncommitted); round-4 follow-up TODO-R4.
ELI10: You approved four decisions (D2–D5) and about 30 factual corrections, from this review and from Codex, but they live only in this review record. revised-design.md and RA still say the old things, so a build lane would rebuild the resume livelock, the link-check starvation and the unguarded link confirmation. This choice decides whether that edit is tracked for later, skipped, or made the next step.
Stakes if we pick wrong: WP0 freezes contracts from documents that contradict their own review, or the edit is forgotten after this session.
Recommendation: A because the edit must happen before WP0 and a TODOS.md entry survives session clears, the way TODO-R3 did.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Add to TODOS.md (recommended)
  ✅ A durable reminder that survives /clear and new sessions, as TODO-R3 did
  ✅ You can read this record first and schedule the edit (human: ~3h / CC: ~30min when applied)
  ❌ The design stays inconsistent until someone picks the TODO up
B) Skip — not valuable enough
  ✅ No more document churn today
  ✅ This record still holds every decision and correction
  ❌ Builders read two contradicting sources, and the bugs come back
C) Make it the next step
  ✅ The design and RA become consistent before anything else happens
  ✅ Every edit is already specified, so applying it is mechanical
  ❌ Nothing is written to TODOS.md, so a session clear before you apply it loses the reminder
Net: A and C both get the edit done before WP0; A keeps a durable reminder.
Header: Apply edits
Options:
A) Add to TODOS.md (recommended)
Add TODO-R4 to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA now.
B) Skip — not valuable enough
No TODO and no edit. This review record is the only place the round-4 decisions and corrections live.
C) Make it the next step
Record the documentation edit as accepted scope and Implementation Task T1 (P1, blocks WP0). It happens only when you say to apply it; no TODOS.md entry, no code, commit or push.

State: approved
Actual answer: A) Add to TODOS.md (round-4 D6, answered 2026-11-29)
Accepted scope: TODO-R4 added to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA in this review.
History: none

Approval readiness: PASS. Checked K1 (D2 = A), K2 (D3 = A), K3 (D4 = A), K4 (D5 = A) and TODO-R4 (D6 = A), all answered 2026-11-29 in this session. The factual corrections K-2…K-7, K-9…K-16 and the Codex corrections OV4-1…5, 7…12 and 14…17 change no approved behavior: each restores or completes an approved requirement or decision (FR-DM-06/08, UD-9, V10, V4, V3/INV-29, OV-7, D13 record, UD-23, V1-C, OV-8, DR3, V2-B, V-24, V12, R2-3, V9, K1, C9, SM-1, OV-5a, V2-A, FR-IE-10/OV-10, INV-27), as each row states.

## Round 4 review outputs

### NOT in scope
- **Editing `revised-design.md` and RA.** Tracked as TODO-R4 (D6 = A). Both are unchanged by this review.
- **Live probes.** E-1 and E-8 need the sandbox workspace and the demo-target repo, and creating the repo needs owner approval (CON-05). The jsdiff runtime probe didn't run (the sandbox refused to execute the downloaded package), so that check is a static read only.
- **The source text behind NFR-PR-01** (A2§6, A3§4a): not re-read (no PDF text tool). D5 records UD-24 against RA's wording, which is the source of truth either way.
- **Sections round 3 didn't touch.** Only pre-existing items that round-3 text repeats or depends on were handled (K-3 SM-3, K-4 PC §4.11/HA-04, OV4-13).
- **Implementation and tests.** Plan phase only; the tests are specified, not written.

### What already exists
- `docs/requirements-analysis.md` v1.4, `docs/architecture/revised-design.md` (target), both proposals, the round 1–3 records above, and the round-3 test plan.
- **Reuse:** jsdiff 9.0.0 (`reversePatch`, `applyPatch`, `parsePatch`) already covers V10, including GitHub's header-less hunks (static read). swagger-parser is unchanged. No new dependency. K3 reuses `pr_link` instead of adding a table; K1 reuses the in-memory run registry; OV4-3 adds one column (`source_observation.last_checked_at`).
- The downloaded jsdiff package and the unexecuted probe script live only in the session scratchpad. This review changed only this file and `TODOS.md`.

### Diagrams (working plan after round 4)

Slack discovery and resume (V6, V9, K1, OV4-2, OV4-3, OV4-4):
```
admission: key = persona × task × window kind × since; upper bound U = now
  continuation for key? ── yes ─► skip covered slices; resume a partly read slice at its last ts
                        └─ no ──► start at window_start
  read slices oldest → newest up to U, within the page cap
     page cap hit ─► keep covered slices + position; Partial ("Slack history was too long…"); cursor stays
  known decision threads: least recently checked first (last_checked_at), within the budget
     each refresh re-reads the whole thread (edits, reactions); identical fingerprint → reuse + last_checked_at = now
     budget used up ─► not Partial; "known decision threads refreshed: N of M"
  slices window_start → U all covered + automatic + no discards + Ready ─► cursor = U; drop the continuation
```

Observation install (R2-3 + OV4-11):
```
before the fetch: expected = current observation_no for the subject
fetch ─► installObservation(subject, fingerprint, expected)
   fingerprint == current fingerprint ─► reuse current; last_checked_at = now
   current == expected                ─► new observation_no becomes current
   otherwise (moved and differs)      ─► refused; that subject's result is discarded; run ends Partial
```

Link judging (OV-2 + K3):
```
pairs = (current decision version × known relevant PR) without a pr_link judged on that version
order: never judged first, then oldest judged_at; take up to the cap; rest → "N more possible links not checked yet"
judge_link + rules ─► suggestion? ── yes ─► pr_link suggested (ai_* columns if a person already decided)
                                  └─ no ──► pr_link not_suggested (hidden), judged_at = now
```

Files that need inline diagrams when built: `server/pipeline/slackDiscovery` (resume and rotation), `server/commands/installObservation` (expected-number compare-and-swap), `server/pipeline/linkJudging` (rotation with `not_suggested`).

### Failure modes (new or corrected paths)

| Path | Realistic failure | Handling in the working plan | Test | User sees |
|---|---|---|---|---|
| Long Slack history | every Refresh restarts and ends Partial | K1 key + OV4-4 in-slice position | golden (extend §14:577) | page-cap banner line, then Ready |
| Edit to an older cited reply | confirmation stays unflagged | OV4-2 whole-thread refresh | golden (extend §14:574) | "Changed since analysis" |
| More unchanged known threads than the budget | one thread never refreshed | OV4-3 `last_checked_at` | golden (extend §14:577) | "N of M" until every thread is read |
| Late fetch installed as current | stale citation published | OV4-11 expected observation | barrier golden | Partial + [Refresh] |
| Patch missing its last hunk | partial contract diff | OV4-5 line-count check | unit (extend §14:566) | "Impact uncertain" |
| Link confirmed on an unseen version | attestation to a reading never shown | OV4-1 `decisionVersionId` | API | 409 notice, reload |
| Unrelated pairs fill the cap | real link never suggested | K3 `not_suggested` + `judged_at` | golden (extend §14:584) | link suggestion |
| GitHub omits a patch | item stuck in "Evidence unavailable" | K-4 → "Impact uncertain" | unit (extend §14:566) | "Impact uncertain" + PR link, still resolvable |
| Prompt-version bump | stale explanation reused | OV4-9 | golden (extend §14:588) | new explanation, review kept |
| Out-of-window PR re-read | privacy requirement broken | UD-24 (D5) | inspection | nothing |

**Critical gaps flagged:** 4 in the current `revised-design.md` (silent, no handling, and no test that would catch them): OV4-1, OV4-2, OV4-5 and OV4-11. All four are closed in the working plan by approved corrections, and they remain in `revised-design.md` until TODO-R4 is applied. K-1 isn't counted: §14:577 would fail on it, and users see Partial.

### Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| T1–T4, T6, T7: design edits | `docs/architecture/` (revised-design.md) | — |
| T5: RA v1.5 | `docs/` (requirements-analysis.md) | — |

Lane A: T1 → T2 → T3 → T4 → T6 → T7 (one file, sequential). Lane B: T5 (independent). Launch A + B; merge both. Conflict flag: UD-24 is cited by both T5 and T7 (§15, §20); its text is fixed in K4.

## Implementation Tasks (round 4)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. All are documentation edits (TODO-R4); no code. Effort assumes documentation work at ~5× human/CC.

- [x] **T1 (P1, human: ~1h / CC: ~10min)** — revised-design §5/§10 — Fix Slack resume and known-thread refresh
  - Surfaced by: K-1 (K1, D2), OV4-2, OV4-3, OV4-4, K-14, K-15
  - Files: `docs/architecture/revised-design.md` §5 stage 2 and prefilter, §10 page-cap row
  - Verify: the key text has no upper bound; refresh re-reads whole threads; rotation uses `last_checked_at`; one coverage string
- [x] **T2 (P1, human: ~1.5h / CC: ~15min)** — revised-design §4/§9 — Fix observations, links, queue and eligibility
  - Surfaced by: OV4-11, OV4-12, K3 (D4), K-6, OV4-16, K-7, K-11, K-13, OV4-8, OV4-10, OV4-14
  - Files: `docs/architecture/revised-design.md` §4 (`source_observation`, `pr_link`, `decision`, `task_component`, `assessment`, `catchup_state`, queue table), §9 items 4 and 9
  - Verify: `installObservation` takes an expected number; `not_suggested` and `judged_at` exist; `pr_base_sha` is gone; Resolved membership is defined
- [x] **T3 (P1, human: ~1h / CC: ~10min)** — revised-design §5/§6/§8 — Fix rules and routes
  - Surfaced by: K-2, K-5, OV4-5, OV4-9, OV4-1, OV4-15, OV4-14
  - Files: `docs/architecture/revised-design.md` §5 stages 3 and 5, §6, §8
  - Verify: verification checks outdated status and is derived at read time; the V4 headline is in §6; the link route carries `decisionVersionId`; the status route keeps `supersededBy?`; `digestStatus` includes `expired`
- [x] **T4 (P1, human: ~1h / CC: ~10min)** — revised-design §10/§12/§13 — Fix failure rows, invariants and UI states
  - Surfaced by: K-4, K2 (D3), OV4-7, K-12, OV4-17, OV4-10, K-16 (D9 live region)
  - Files: `docs/architecture/revised-design.md` §10, §12 (INV-23, INV-26), §13.1 (DR3-3, D9), §13.3
  - Verify: §10 says it replaces PC's omitted-patch row; DR3-3 lists four reasons; "Rejected for the earlier reading" exists; Undo says "or Suggested"
- [x] **T5 (P1, human: ~30min / CC: ~5min)** — RA v1.5 — Record UD-24 and fix SM-3, the glossary and HA-04
  - Surfaced by: K4 (D5), K-3, K-10, K-4
  - Files: `docs/requirements-analysis.md` (header, §0 glossary, SM-3, NFR-PR-01, HA-04, §11.4)
  - Verify: header says v1.5; UD-24 cites round-4 D5; SM-3 names the fact key
- [x] **T6 (P1, human: ~1h / CC: ~10min)** — revised-design §14 — Add the round-4 required-proof rows
  - Surfaced by: Section 3 (8 gaps) and the outside-voice proof table (13 rows)
  - Files: `docs/architecture/revised-design.md` §14
  - Verify: each row of both "Required proof" tables appears in §14
- [x] **T7 (P2, human: ~30min / CC: ~5min)** — revised-design §15/§20/§21/§22 — Bookkeeping
  - Surfaced by: K-9, K-7, K-16, K4 (UD-24)
  - Files: `docs/architecture/revised-design.md` §15, §20, §21, §22 (add a round-4 table)
  - Verify: the 118-ID check still shows no difference; §22's D13 sentence is corrected

**Applied 2026-11-29 (TODO-R4, owner: "apply TODO-R4"):** `revised-design.md` file sha256 `31d2f9a64888d5ed…` (§1, §4–§6, §8–§10, §12–§15, §19–§22; new §23) and `requirements-analysis.md` v1.5 file sha256 `f29aa4e3fb54dcc7…` (header, glossary Reject, NFR-PR-01, SM-3, HA-04, UD-24). One deviation from T7's file list: the round-4 table is a new §23 rather than a table inside §22, so §22 stays the round-3 record. Checks: 118/118 IDs traced with no duplicates; no table column mismatches; no stale round-3 wording outside §23's history; every K-n and OV4-n correction cited at its section. No code, no commit.

**Earlier list reconciled:** round-3 T1–T7 are done (applied 2026-11-29 as TODO-R3, uncommitted; file sha256 `c6b89ab7…` and `420af032…`).

### Unresolved decisions
None in this review.

### Completion summary
- Step 0: Scope Challenge — scope accepted as-is
- Reality rows: 7/7 applicable rows emitted (`PLAN_REALITY: phase=eng rows=7/7 missing=none unverified=2: verdict=complete`), 2 unverified premises
- Architecture Review: 7 issues found
- Code Quality Review: 9 issues found
- Test Review: diagram produced, 8 gaps identified (all closed by required proof), plus 13 proof rows from the outside voice
- Performance Review: 2 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (added, D6 = A)
- Failure modes: 4 critical gaps flagged (OV4-1, OV4-2, OV4-5, OV4-11; closed in the working plan)
- Unresolved decisions: 0 in this review
- Outside voice: Codex (gpt-6.2-astra), completed, 17 findings, all verified; 15 corrections, 2 decisions (D4, D5)
- Parallelization: 2 lanes, 2 parallel / 1 sequential
- Lake Score: 0/3 (D3, D4 and D5 were scored; the chosen options were 9/10)

### Suppressed findings (appendix, confidence 3–4)
- K-18 (4/10): K1's continuation keeps covered-slice state per persona × task × window kind × since in memory. Tiny at study scale; no change.
- (4/10): one project reported GitHub dropping `patch` fields when `per_page` exceeded about 70 (SKARA-1406, 2022). The files adapter should keep the default page size; E-8 checks it. Not a design change.

## Eng review round 5: were the round-4 corrections applied completely and consistently? (2026-11-29)

| | |
|---|---|
| Target (fixed) | `docs/architecture/revised-design.md` (option B), file sha256 `31d2f9a64888d5ed…` (the TODO-R4 result recorded at line 3009, committed as `40d937d`), focused on §23 and the sections it lists, checked against the rest of the document and `docs/requirements-analysis.md` v1.5 (file sha256 `f29aa4e3fb54dcc7…`, UD-24) |
| Report file | This file, as the owner asked. Earlier content is preserved unchanged. |
| Write policy | Plan phase only. This review edits only this file. `revised-design.md` and RA change only after the owner approves that documentation edit. No code. |
| Reviewer bias | Claude wrote PC, the synthesis and the TODO-R4 edit under review, so this round checks Claude's own edit. |
| Numbering | Questions D1… are **round 5** numbers (the /office-hours offer reused its earlier answer, so D1 is the first decision). Findings are W-n; ledger records are W1…; Codex findings are OV5-n. |

### Startup and scope record (round 5)

- **Prerequisite offer:** reused the earlier answers (round-1 D2 = B at line 33, round-4 D1 = B at line 2448: skip /office-hours). Not re-asked.
- **Cross-project learnings:** on. Applied: slack-history-misses-old-root-replies (2026-11-29) to W-1; plan-reality-receipts-repo-relative to the receipts below; outside-voice-give-found-list-for-new-findings and codex-outside-voice-recommendation-marker to the outside voice.
- **Complexity gate:** trips (8 server modules plus client, shared, config and fixtures; 16 tables). Resolved by exact prior answers D5 = A and D6 = A (lines 26–27), as carried by rounds 3 and 4 (lines 1332, 2450). Round 4 added no module or table: §4 still lists 16; it added the hidden `pr_link` state `not_suggested` and two columns (`pr_link.judged_at`, `source_observation.last_checked_at`) and removed `assessment.pr_base_sha`.
- **Scope record:** feature answers: D6 = A (line 26); structure: D5 = A + round-2 Q1 + the round-3 and round-4 scope records (lines 1333, 2451); accepted scope: the RA Must scope as delivered in `revised-design.md` §2; pending remedies: none at scope level.
- **Scope Challenge result:** scope accepted as-is → MODE = FULL_REVIEW.

### Scope Challenge (round 5)

- **What already exists:** no code. Two commits; `40d937d` committed the TODO-R3 and TODO-R4 edits after the round-4 record was written (that record says "no commit", line 3009). Both file fingerprints equal the ones recorded at line 3009 [measured: shasum]. All 118 RA IDs appear exactly once in §20 [measured: comm, no difference, no duplicates].
- **Minimum change:** every finding below is a documentation correction or one mechanism choice. None adds a feature, module or table.
- **Search:** round 4 added no new architectural pattern (one hidden state, two columns, one compare-and-swap argument). Aside is not installed; no web search was needed.
- **TODOS cross-reference:** `TODOS.md` holds the design-consultation item and the completed TODO-R3 and TODO-R4. None blocks this review.
- **Distribution:** documentation only.
- **Findings:** No issues found at scope level.

**Reality rows:**
- REALITY: premise-table finding 8 premises, unverified=1: (1) TODO-R4 applied, fingerprints match line 3009: TRUE; (2) 118/118 IDs traced: TRUE [measured]; (3) "no stale round-3 wording outside §23's history" (line 3009): FALSE, §10's known-thread row still says "every reply since that thread's last observation" (W-5); (4) "every K-n and OV4-n correction cited at its section" (line 3009): FALSE, OV4-7 is applied in §13.3 and §14 but absent from §23 (W-7); (5) "The owner chose the recommended option on every round-4 question (D2–D6)" (`docs/architecture/revised-design.md:943`): TRUE, answers at lines 2694, 2741, 2795, 2847, 2897; (6) "Critical gaps: none remain" (`docs/architecture/revised-design.md:396`): contradicted by W-1; (7) 16 tables: TRUE [measured: §4]; (8) Slack history selects threads by root timestamp, so a finished slice hides later replies: UNVERIFIED live (round-1 A3 checked the Slack docs, line 63; E-1) `docs/architecture/revised-design.md:396`
- REALITY: already-done pass no remote configured; only commits `9388328` and `40d937d`; nothing relanded `docs/architecture/plan-review-2026-11-28.md:3009`
- REALITY: surface-check pass round 4 named no new CLI, flag or library surface; the jsdiff and swagger-parser surfaces were checked in rounds 3 and 4; the proposed `expired` value is a doc finding (W-6) `docs/architecture/revised-design.md:335`
- REALITY: binding-decisions finding no branch decisions are logged, so the round-4 ledger binds; W-1 reopens K1's cursor landing (round-4 D2 = A) on a new risk `docs/architecture/plan-review-2026-11-28.md:2695`
- REALITY: numbers pass 118 IDs [measured: comm]; 16 tables [measured: §4]; §23's "26 issues (K-1…K-18)" (`docs/architecture/revised-design.md:941`) is 18 findings plus 8 test gaps [measured: `docs/architecture/plan-review-2026-11-28.md:3019-3021`], worded in W-7
- REALITY: deferred-asks pass no linked issue `docs/architecture/revised-design.md:5`
- REALITY: pr-count pass documentation-only review, no PR and no remote; publishing needs owner approval (CON-05) `docs/architecture/revised-design.md:59`

### Round 5, Section 1: Architecture

**Design-twice:** not applicable. Round 4 adds no module, service or public boundary.

**Findings, most severe first:**

1. **W-1** [CRITICAL] (confidence: 7/10) `docs/architecture/revised-design.md:205-211` "it records the covered slices and the position (last message ts) inside a partly read slice, so a later Refresh or Retry with the same key reads only what's left plus newer slices up to its own upper bound", with `:243-245` "automatic + full window coverage + no discards + Ready ─► last_catchup_at = window_start = the covered upper bound" and `:606` "lands the cursor on its own bound". Slack history lists threads by root timestamp (`:197`; round-1 A3, line 63; prior learning applied: slack-history-misses-old-root-replies, confidence 8/10, from 2026-11-29). A reply posted after a slice was read, on a root inside that slice, is visible only by reading the slice again. The Refresh skips the slice, then moves the cursor to its own upper bound, past the reply. The next catch-up selects roots with `latest_reply ≥` that bound, so no catch-up ever reads the reply. Known decision threads (re-read in full, `:199`) and PR-referenced threads (`:202`) are safe; every other thread is not, for example a proposal answered after the first run. The continuation lives in memory with no expiry, so a Refresh the next day skips a whole day of replies. This contradicts DR3-3's "Nothing is skipped" (`:490`), INV-22's "full window coverage" (`:429`) and RA SM-6's "never skipped" (`requirements-analysis.md:344`). No test covers it, and users see a Ready run: a silent gap. Reopens K1's cursor landing (round-4 D2 = A, line 2695). → W1 (D1)
2. **W-2** [INFORMATIONAL] (8/10) `docs/architecture/revised-design.md:370` "Every resolving command (Confirm, Not relevant, Dismiss, Confirm link, Reject, Set status) and Undo re-check, inside the command, the reviewed version and the last-known availability within the TTL" (OV4-10, OV4-14). Commands read only `store/` and `rules/` (`:101` "commands → store, rules (SM tables)"); the raw TTL cache lives in `sources/` memory (`:89`). Only `review_item` stores `evidence_status` (`:155`), with no time, so "older than the TTL" can't be computed; `decision` (`:150`) and `pr_link` (`:152`) store no availability, and a failed fetch installs no `source_observation` (`:153`). For links and decision statuses the command has nothing to re-check, so the "API and UI offer identical actions" proofs (`:587`, `:617`) can't pass. The impact-age part dates from C9 (round 1); OV4-10 widened the check to every item type and OV4-14 added the TTL age. This is also split ownership (red flag 5): availability lives in `review_item` for impacts and nowhere for shared items. → W2 (D2)
3. **W-3** [INFORMATIONAL] (7/10) `docs/architecture/revised-design.md:152` "A judgment that yields no suggestion is stored as `not_suggested` with the judged version and `judged_at`" and `:233-234` "every (current decision version, known relevant PR) pair with no pr_link judged on that version is judged". On a confirmed or rejected row, the AI's judgment for a newer version goes only into the `ai_*` columns (`:152`, `:351`; V5, INV-03). The text doesn't say that an `ai_decision_version_id` judgment counts as "judged on that version", or that it sets `judged_at`. Read literally, a link decided on A is re-judged on every run after B arrives and stays first in the rotation (the starvation K3 removed), and a no-suggestion outcome on B could be written as `state = not_suggested`, overwriting a human decision. **Factual correction (completes K3 under V5 and INV-03):** a pair counts as judged on version X when `decision_version_id = X` (suggested, not_suggested) or `ai_decision_version_id = X` (confirmed, rejected); every judgment sets `judged_at`; on a decided row, every outcome, including no suggestion, goes only into the `ai_*` columns and never changes `state`.

Distribution: no new artifact. Each round-4 path's realistic failure is handled in §10 except W-1 (silent) and W-2 (the API can't enforce the rule it states).

**Dispositions (Section 1):** W-1 accepted as A (W1, D1): the cursor moves to the bound of the run that started the continuation; UD-25 amends SM-6. W-2 accepted as A (W2, D2): fetch outcomes per subject on `source_observation`, availability derived by one rules function. W-3: factual correction; it restores INV-03 and completes K3, so it needs no question. All are applied with the round-5 documentation edit.

### Round 5, Section 2: Code quality

All findings are documentation accuracy issues in the TODO-R4 edit or in RA v1.5. Most severe first:

4. **W-5** [INFORMATIONAL] (9/10) `docs/architecture/revised-design.md:384` §10 "Known decision threads exceed the per-run refresh budget | … | Oldest observations refresh first; each refresh reads every reply since that thread's last observation (V9)". §1 (`:29`), §5 (`:199-201`) and §9 (`:353`) now say whole-thread re-read, least recently checked first (OV4-2, OV4-3); §23's OV4-2/OV4-3 row (`:959`) lists §1, §4, §5, §9 and §14 but not §10. A lane building from §10 rebuilds the gap OV4-2 closed (an edit to an older cited reply goes unflagged). §14:607's golden would fail on it, so it isn't a critical gap. **Factual correction (OV4-2, OV4-3 are approved):** the row's recovery reads "Least recently checked first (`last_checked_at`); each refresh re-reads the whole thread: root, every reply, edits and reactions (V9, OV4-2, OV4-3)", and §23's row adds §10.
5. **W-7** [INFORMATIONAL] (9/10) §23 bookkeeping (`docs/architecture/revised-design.md:941-965`). OV4-7 ("Rejected for the earlier reading", applied at `:540` and `:612`) has no row; the round-4 record claimed "every K-n and OV4-n correction cited at its section" (line 3009). "26 issues (K-1…K-18)" (`:941`) reads as 26 findings, but K-1…K-18 are 18 findings and the other 8 are test gaps (lines 3019-3021). **Factual correction:** add an OV4-7 row (§13.3, §14); reword to "18 findings (K-1…K-18) and 8 test gaps"; the OV4-2/OV4-3 row adds §10 (W-5).
6. **W-8** [INFORMATIONAL] (7/10) `docs/requirements-analysis.md:564` UD-19 "An edited cited message flags "Changed since analysis" until a member re-confirms" and `docs/architecture/revised-design.md:643` "until re-confirmed". SM-1 (`requirements-analysis.md:295`) says "until a member re-confirms or a material re-read replaces the flag", and the design follows it (OV-5a, OV4-16: `revised-design.md:150`, `:368`, `:539`). RA ranks UD entries first when sources conflict (`requirements-analysis.md:12`), so the UD-19 summary reads as overriding the SM-1 row it amends. **Factual correction (OV-5a, approved in round 3):** UD-19 in RA §11.4 and design §15 add "or until a material re-read replaces it with "Changed since confirmed"".
7. **W-6** [INFORMATIONAL] (6/10) `docs/architecture/revised-design.md:335` "`digestStatus: same | changed | unavailable | expired` … `expired` means the last-known availability is older than the TTL; this request re-fetches it". Medium confidence, verify this is actually an issue: a response produced by a re-fetch reports the fresh result, so it can never say `expired`. The state the UI acts on (resolving actions disabled, `:367`) belongs on the item DTO that carries `allowedActions` (`:338`). **Factual correction (completes OV4-14 under W2 = A):** item DTOs carry the derived evidence state (available, changed, unavailable, expired); `GET /api/evidence` re-fetches an expired subject and returns `same | changed | unavailable`.

Shared-code opportunities: none (no code). W2 = A puts availability in one `rules/` function that both the DTO builder and the commands call, which removes a would-be duplicate. Diagrams: the §5 run pseudo-code (`:205-211`, `:243-245`) needs W1's cursor text; no other diagram is stale.

**Dispositions (Section 2):** W-5, W-6, W-7 and W-8: factual corrections, each restoring an approved decision (OV4-2/OV4-3, OV4-14 with W2, the round-4 record, OV-5a). Applied with the round-5 documentation edit.

### Round 5, Section 3: Tests

**Framework:** unknown. No code and no test files (`git ls-files`: none), and neither CLAUDE.md nor AGENTS.md has a Testing section. §14's layers stay proposals; no framework is proposed here.

**Round-4 corrections and round-5 answers against §14** (`[PLANNED]` = a §14 row covers it; `[GAP→ADD]` = required proof of an approved answer or correction, added below):

```
CODE PATHS (proposed)                                        USER FLOWS
[+] pipeline: Slack resume (K1, OV4-4, W1)                   [+] Long history: Partial, then [Refresh]
  ├── [PLANNED ★★★] Refresh resumes, in-slice §14:606          ├── [PLANNED ★★★] page-cap banner line §14:608
  ├── [GAP→ADD] cursor at the starting run's bound (W1)        └── [GAP→ADD] next-day reply in a finished slice shows (W1)
  └── [GAP→ADD] reply to a root in a finished slice is read  [+] Teammate confirms a link while GitHub is down
[+] pipeline: known-thread refresh (OV4-2, OV4-3, W-5)         ├── [GAP→ADD] Confirm link refused, reason shown (W2)
  └── [PLANNED ★★★] whole thread + last_checked_at §14:607     └── [GAP→ADD] API and UI agree for each item type (W2)
[+] commands: installObservation (OV4-11, W2)                [+] Item opened after the TTL
  ├── [PLANNED ★★★] expected number, refused install §14:618   └── [GAP→ADD] actions disabled until refreshed; GET never says expired (W-6)
  └── [GAP→ADD] failed fetch sets last_failed_at only (W2)
[+] rules: item availability (W2)
  └── [GAP→ADD] available / unavailable / expired from the cited subjects
[+] commands: eligibility re-check (OV4-10, OV4-14)
  └── [PLANNED ★★] rejects when unavailable or past TTL §14:617 (buildable only with W2's input)
[+] pipeline: link judging (K3, W-3)
  ├── [PLANNED ★★★] cap 1, unrelated pair judged once §14:614
  └── [GAP→ADD] decided link: B judged once into ai_*, state kept (W-3)

LLM integration: no prompt, schema or model change in round 4 or 5. judge_link eval unchanged (Increment 2) [→EVAL].

COVERAGE: 6/15 paths have a planned test (40%) | Code paths: 5/10 (50%) | User flows: 1/5 (20%)
QUALITY: ★★★:5 ★★:1 | GAPS: 9, all closed by the required proof below (0 E2E; golden, API and component cover them)
```

**Required proof added to §14** (from D1, D2 and the factual corrections; no new policy):

| Behavior | Test | Value |
|---|---|---|
| Partial at U1; a reply at a time between U1 and U2 on a thread that isn't a known decision, whose root is in a finished slice; Refresh at U2 completes the window: the cursor lands on U1, and the next catch-up shows the reply | golden (extend §14:606; §14:593 and :606 assert the starting run's bound) | protects=W1 (SM-6 via UD-25); fails_when=the cursor lands on the completing run's own bound; why_new=§14:606 asserts "its own bound" and posts no reply between runs; seam=none; no_claim=Slack's parent-timestamp selection (fixture; E-1) |
| A failed fetch of the PR behind a link: Confirm link and Reject are refused with zero source calls, and the link DTO shows "Evidence unavailable" with the same actions the API allows; the same for a decision's thread and an impact's component files; past the TTL the item is expired, and `GET /api/evidence` re-fetches and returns same, changed or unavailable | API + component (extend §14:587 and :617) | protects=W2, W-6 (OV4-10, OV4-14, FR-RV-06); fails_when=availability is read from `review_item` only, or the DTO and the command derive it differently; why_new=§14:617 asserts a refusal with no stored input to drive it; seam=none; no_claim=real Slack/GitHub failure modes (fixture ports) |
| A link confirmed on A, material B arrives, cap 1: the pair (B, PR) is judged once, into the `ai_*` columns with `judged_at` set; a no-suggestion outcome leaves `state = confirmed`; the next run judges the pair behind it | golden (extend §14:614) | protects=W-3 (K3, V5, INV-03); fails_when="judged on that version" reads `decision_version_id` only, or the outcome writes `state`; why_new=§14:614 covers undecided pairs only; seam=none; no_claim=judge_link quality (fixture) |

**Considered and dropped:** a new test for W-5. §14:607's golden (whole-thread refresh, `last_checked_at` rotation) already fails if §10's stale text is built. W-7 and W-8 change only bookkeeping text.
**Tests made obsolete:** none. Every addition extends an existing §14 row.
**Regression rule:** no code exists, so no running behavior is at risk.

**Dispositions (Section 3):** 9 gaps; all are required proof of D1, D2 or factual corrections, so all are accepted with them. No pending test decision.

### Round 5, Section 4: Performance

8. **W-9** [INFORMATIONAL] (5/10) W2 = A derives each item's availability from its cited subjects' current observations, and the review-queue projection (`docs/architecture/revised-design.md:165-175`) lists every item for a persona. Medium confidence, verify this is actually an issue: one lookup per item is an N+1 read. Scale: tens of items in the study [estimated], so the cost is small, and the UNIQUE(subject_kind, subject_id, observation_no) index (`:153`) serves one batched read. **Disposition:** noted for WP4's `queries/` projection (load the cited subjects in one query); no design change.

W1 = A: the catch-up after a resumed coverage re-reads from the starting run's bound. A history long enough to need two runs needs two again in the next cycle, which is the same run count as K1 as approved (a new `since` always starts a new continuation). Scale unknown until E-1 and WP7. No change.

No queries in loops, unbounded queries or missing indexes were found in the round-4 text beyond W-9. `pr_link` rotation reads by UNIQUE(decision_id, pr_number) (`:152`) and `judged_at`, a small set at study scale [estimated].

**Dispositions (Section 4):** W-9 noted, no change. W-10 suppressed (appendix).

### Round 5: Outside voice (Codex, completed)

Provider: Codex `codex exec`, model gpt-6.2-astra (gstack catalog), read-only sandbox, 5-minute cap, `OUTSIDE_STATUS: completed`. Input: this round's decisions (W1, W2) and corrections W-3…W-9 first, marked "do not repeat", then pointers to the repository files (prior learning outside-voice-give-found-list-for-new-findings). Codex also wrote the round-2, round-3 and round-4 outside findings, so agreement with those counts as one datum.

```
CODEX SAYS (plan review — outside voice):
════════════════════════════════════════════════════════════
1. High — W1 still loses replies when the lookback advances. With a 14-day first window, a 35-day-old root is inside the permitted 30-day pre-window lookback. A reply arrives after its slice was read. Even with the cursor correctly returned to the first run's start, the next lookback reaches only 30 days back. An unknown, unreferenced root is now unreachable. The proposed golden test needs this boundary case before the banner can promise "Nothing is skipped." docs/architecture/revised-design.md:197, docs/requirements-analysis.md:222, docs/architecture/plan-review-2026-11-28.md:3134
2. High — A Slack bookmark can certify work that never passed the task's current filter. Run one reads a slice while the task maps to component A and filters out a thread about B. Add B before Refresh. The continuation key still matches, so Refresh skips that slice and can finish Ready. The publication check protects cards that were produced. It cannot recover a thread filtered out before publication. Invalidate coverage when the filtering inputs change, or retain enough discovery data to reapply the filter. docs/architecture/revised-design.md:186, :206, :265, :354
3. High — W2 cannot represent the required S-3 failure on first access. S-3 cites a thread outside the allowlist. The guard prevents a successful fetch, so the thread has no current source_observation on which to set last_failed_at. If the availability query joins only existing observations, it sees the successful PR and can enable Confirm. Define missing or denied evidence as unavailable and test the resolving command against S-3 before any successful thread fetch. docs/requirements-analysis.md:592, :593, docs/architecture/proposal-claude.md:484, docs/architecture/plan-review-2026-11-28.md:3252
4. High — The stored fingerprints cannot identify an edit to a cited message. A decision version stores the old per-message digests. The current observation stores one digest for the entire thread. After the raw cache expires, the queue cannot distinguish an edit to the cited agreement from an unrelated reply added to the same thread. Persist the current per-citation digests or the comparison result when installing the observation. Test both changes after cache eviction. docs/architecture/revised-design.md:150, :151, :153, :368
5. High — Refreshing historical evidence can roll the current observation backward. A saved assessment opens component lines at its pinned commit A. The component observation represents default-branch head B. If W2 installs the successful read of A against the current observation number for B, the compare-and-swap can succeed because B did not move during the fetch. If it only updates B's timestamp, it claims B was checked. The evidence-fetch contract must distinguish the revision requested from the current subject being refreshed. docs/architecture/revised-design.md:153, :282, :353, docs/architecture/plan-review-2026-11-28.md:3252
6. High — A negative link judgment can survive a new explicit PR reference. Judge a pair not_suggested, then edit only the PR body to add the decision ID. The PR gets a new observation, but W-3 still counts the pair as judged on the unchanged decision version. The barrier test covers an edit during judgment. It misses an edit after judgment, when the hidden row can suppress the required High suggestion. Include the relevant PR observation in judgment validity. docs/architecture/revised-design.md:233, :288, :618, docs/architecture/plan-review-2026-11-28.md:3080
7. High — Link confirmation still accepts PR evidence the reviewer never saw. Open a suggestion, then install a PR observation that removes its explicit decision reference. Before the link row is re-judged, both expectedVersion and decisionVersionId still match. W2 also reports a fresh successful fetch. Confirm can therefore save the old suggestion after its supporting evidence changed. Bind the command to the displayed PR observation and test that interval. docs/architecture/revised-design.md:153, :343, :436, docs/architecture/plan-review-2026-11-28.md:3252
8. High — UD-24 leaves a team reviewer unable to refresh an expired shared link. Decisions and links are team-visible. The GitHub exception permits an out-of-window PR read only for the persona's tasks. A teammate with no task associated with that PR can open the shared item, but after the TTL expires, Retry needs a read outside the approved scope. The owner must settle whether shared review authorizes that read before WP0 freezes the source guard. docs/requirements-analysis.md:174, :569, docs/architecture/revised-design.md:340, :367
9. High — A material re-read can falsely attribute a confirmation. The schema binds every human status to a version, including Unresolved and Not a decision. The changed-reading screen labels the older version "Confirmed reading" and names the person who confirmed it. Mark A Unresolved, then extract a materially different B. The specified screen either credits the reviewer with a confirmation they never made or has no defined presentation for B. Render the actual historical status and test this transition. docs/architecture/revised-design.md:150, :539, :590, docs/requirements-analysis.md:150
10. High — A merge can leave the classification and explanation contradicting each other. Merge an open PR into the default branch with its head, patch, title and body unchanged. The specified PR fingerprint is unchanged. Stage 5 reuses the explanation, although the classification changes from Potentially breaking to Breaking and the original explanation was generated from the open state. Include lifecycle state in the observation and make state-dependent prose refreshable without reopening the review. docs/architecture/revised-design.md:153, :223, :284, docs/architecture/proposal-claude.md:341
11. Medium — A permanently failing thread can monopolize the refresh budget. With a budget of one, the oldest thread fails. W2 deliberately leaves last_checked_at unchanged, and rotation sorts by that column. The same thread wins every subsequent run while reachable threads accumulate undetected edits. Order attempts fairly while preserving the last-success timestamp for evidence expiry. docs/architecture/revised-design.md:199, :607, docs/architecture/plan-review-2026-11-28.md:3252
12. Medium — A non-material re-confirm breaks Resolved counts. Confirm a link on A, then re-confirm a typo edit on non-material successor B. The link correctly remains bound to A and stays resolved under the material-change rule. The queue admits older-version links to Needs review and defines Resolved by the current version. A literal projection misfiles or drops the link. Test both tabs and counts after this exact transition. docs/architecture/revised-design.md:170, :173, :369, :615
13. Medium — Retry can reuse the failure it was meant to recover from. A failed assessment occupies the same unique fact key as a successful one. Retry runs stages 3–5, where matching fact key, prompt and model unconditionally select reuse. After a transient model failure, all three still match. Require a valid completed explanation for reuse and test an unchanged-input Retry that succeeds. docs/architecture/revised-design.md:154, :223, :227, :259

Recommendation: Hold the WP0 contract freeze because the proposed schema and APIs can still skip qualifying discussions, accept reviews against changed evidence, and attribute a confirmation nobody made.

VERDICT: FINDINGS
════════════════════════════════════════════════════════════
```

(Markdown emphasis in Codex's output is dropped here and repeated file names are shortened to `:line`; the chat transcript has it verbatim.)

**Cross-model tension: each finding verified by Claude against the documents.**

| # | Verdict | Evidence | Disposition |
|---|---|---|---|
| OV5-1 | Rejected | The same reply is missed without any split: a single run at U1 also moves the cursor to U1, and the next lookback starts at U1 − 30 days. It is UD-17's approved bound (round-2 Q4; `requirements-analysis.md:222`), not a W1 effect | No change. DR3-3's "Nothing is skipped" refers to the window; UD-17 bounds the lookback |
| OV5-2 | Confirmed (7/10) | `:186` admission captures the component-set digest and mapping versions; `:206-210` the continuation key ignores them; the prefilter (`:265`) uses mapped endpoints, identifiers and the component name | **Correction (completes K1 under OV-7):** the continuation records the task component-set digest and each component's `mapping_version` from the run that started it; a later run whose admission values differ discards the continuation and starts from `window_start`. Known limit, recorded: a thread in an already-read slice that mentions by number a PR first seen in the resumed run is not re-prefiltered (PR-to-thread references are still fetched directly, C3) |
| OV5-3 | Confirmed (8/10) | S-3 (`requirements-analysis.md:591-593`): the PR cites a thread in a non-whitelisted channel, expected "Evidence unavailable" and unresolved; PC `proposal-claude.md:484`; W2's rule needs an existing observation | **Correction (completes W2, FR-RV-06):** an item's cited subjects include every source it references; a cited subject with no current observation counts as unavailable |
| OV5-4 | Confirmed (8/10) | `:150` "Changed since analysis" compares per-message digests with "the current thread observation"; `:153` stores one fingerprint per subject; the raw cache expires (PC: about 10 min) | **Correction (completes K-6, V3, C5; the flag stays derived):** a `slack_thread` observation also stores `message_digests_json` (message ID → SHA-256; never text, NFR-PR-03), so the flag compares the bound version's cited digests with stored current digests after the cache expires |
| OV5-5 | Confirmed (7/10) | W2 (line 3252) records fetch outcomes through `installObservation`; citations open a pinned component commit (`:282`); a component observation is the default-branch head (`:153`) | **Correction (completes W2 under R2-3):** a read of a pinned revision (a citation's component commit, an assessment's PR head) records only the outcome (`last_checked_at` or `last_failed_at`) on the subject's current observation and never installs a fingerprint; only reads of a subject's current state install |
| OV5-6 | Plausible, medium (5/10) | A PR body edit bumps the PR's update time, so it is a candidate PR in the next window (`:193`) and the main stage-6 path scores it; but `:233-239` puts the "judged on that version" skip in the same block, and W-3 defines "judged" without the PR | **Correction (restores V12 "E is always High" and R2-14):** the "judged on that version" skip applies only to the known-PR rotation; every candidate PR (updated in the window) is scored, so a new explicit reference moves a `not_suggested` row to Suggested |
| OV5-7 | Confirmed (7/10) | `:343` link review carries `decisionVersionId` but no PR observation; INV-29 (`:436`) "a person attests only to evidence they were shown"; the status route already binds `observationId` (`:342`) | **Correction (completes INV-29 and OV4-1):** link review also carries `prObservationId`; a different current PR observation returns `409 CHANGED`, handled as in DR3-5 |
| OV5-8 | Confirmed (7/10) | UD-24 (`requirements-analysis.md:569`) "for the persona's tasks"; links are team-visible (FR-RV-10, `:174`; `revised-design.md:340`); links aren't task-scoped, so "a link for the persona's tasks" has no defined meaning | **Requirement scope** → W3 (D3) |
| OV5-9 | Confirmed (8/10); pre-existing since round 3 (V-15 bound every status, DR3-6 specified only Confirmed) | `:150` "Changed since confirmed" = current version materially newer than the human one, for any human status; `:539` "✓ Confirmed reading ("Confirmed by <name> · <date>")"; FR-DL-03 (`requirements-analysis.md:150`) "Confirmed appears only after a team member verifies it" | **Display rule** → W4 (D4) |
| OV5-10 | Confirmed (8/10) | PC `explain_impact` input includes "PR metadata and state … the rule classification" (`proposal-claude.md:340`); classification is derived at read time (`:284`); stage 5 reuses on a fact-key, prompt and model match (`:223`) | **Implementation choice** → W5 (D5). Also a **correction (completes OVC4):** the PR state that read-time classification needs has no stored home; a `pr` observation stores `pr_state` (open, draft, merged, closed) and `base_ref`, both part of the PR fingerprint, so a merge installs a new observation |
| OV5-11 | Confirmed (8/10) | W2 leaves `last_checked_at` unchanged on failure; rotation orders by it (`:199-201`) | **Correction (restores V9's "every thread is read within two runs" under W2):** rotation orders by the last attempt (the later of `last_checked_at` and `last_failed_at`); availability still uses `last_checked_at` |
| OV5-12 | Confirmed (8/10) | `:170` "decided on an older decision version"; `:173` Resolved "on the current decision version"; `:369` "a non-material successor (a re-confirm) keeps it current" | **Correction (restores V5 and OV-5 in the projection):** Needs review takes links decided on a version that a materially different version has replaced; Resolved takes links and decision statuses bound to a version with no materially newer successor |
| OV5-13 | Confirmed (9/10) | `:154` UNIQUE(pr_number, component_id, fact_key) with `status` ∈ ready, failed, outdated; `:223` "fact-key hit, same prompt version and model ─► reuse"; `:227` "invalid ×2 ─► … + Retry" | **Correction (restores Retry, FR-IE-06):** stage 5 reuses only a `ready` assessment; a `failed` one with the same fact key, prompt and model is regenerated on Retry or the next catch-up |

**Required proof from the outside-voice corrections** (added to §14 with the round-5 edit; each extends an existing row):

| Behavior | Test | Value |
|---|---|---|
| Partial at U1 with component set {A}; B is linked to the task; Refresh discards the continuation, reads from `window_start` and finds a thread about B in a slice run 1 read | golden (extend §14:606) | protects=OV5-2 (K1, OV-7); fails_when=the continuation ignores the component set; why_new=§14:606 keeps the task's components fixed; seam=none; no_claim=Slack rate limits (fixture) |
| S-3 before any successful thread fetch: the impact is "Evidence unavailable" and Confirm is refused with zero source calls | API (extend §14:617) | protects=OV5-3 (W2, FR-RV-06); fails_when=a cited subject with no observation counts as available; why_new=§14:617 assumes an observation exists; seam=none; no_claim=none beyond protects |
| After the raw cache expires, an unrelated new reply leaves "Changed since analysis" off, and an edit to a cited message turns it on | golden (extend §14:607) | protects=OV5-4 (K-6, V3); fails_when=the flag compares whole-thread fingerprints; why_new=§14:607 has only the edit case; seam=none; no_claim=Slack edit semantics (fixture) |
| Opening a citation at an older component commit records availability only; the component's current observation stays at head | golden (extend §14:618) | protects=OV5-5 (W2, R2-3); fails_when=a pinned read installs a fingerprint; why_new=§14:618 delays head fetches only; seam=none; no_claim=none beyond protects |
| A pair judged `not_suggested`, then the PR body gains DEC-n: the next catch-up suggests the link at High | golden (extend §14:614) | protects=OV5-6 (V12, R2-14); fails_when=the judged-on-version skip covers candidate PRs; why_new=§14:614 never edits the PR after judging; seam=none; no_claim=none beyond protects |
| A push to the PR while its link is open: Confirm link with the old `prObservationId` returns 409 CHANGED and binds nothing | API (extend §14:613) | protects=OV5-7 (INV-29); fails_when=link review omits the PR observation; why_new=§14:613 changes only the decision; seam=none; no_claim=none beyond protects |
| A merge with an unchanged head installs a new PR observation; the card reads "Affects main · merged" with no review re-opened | golden + Git fixture (extend §14:582) | protects=OV5-10 correction (OVC4); fails_when=PR state isn't stored or isn't in the fingerprint; why_new=§14:582 checks the diff, not the stored state; seam=none; no_claim=GitHub merge timing (fixture) |
| Budget 1 and one thread that always fails: every other known thread is refreshed in turn, and the failing thread's items show "Evidence unavailable" | golden (extend §14:607) | protects=OV5-11 (V9 under W2); fails_when=rotation orders by `last_checked_at` alone; why_new=§14:607 has no failing thread; seam=none; no_claim=none beyond protects |
| A link confirmed on A, then a non-material re-confirm A': the link stays Resolved for both personas, and counts don't change | golden + API (extend §14:615) | protects=OV5-12 (V5, OV-5); fails_when=the projection compares version IDs literally; why_new=§14:615 has no re-confirm; seam=none; no_claim=none beyond protects |
| Invalid output twice gives a `failed` assessment; Retry with unchanged inputs calls `explain_impact` again and succeeds | golden (extend §14:616) | protects=OV5-13 (FR-IE-06); fails_when=stage 5 reuses a failed assessment; why_new=§14:616 starts from a ready assessment; seam=none; no_claim=model behavior (fixture) |

Codex's verdict ("hold the WP0 contract freeze") agrees with this review's: every item is a documentation edit, and three need an owner choice (D3–D5).

## Decision ledger (round 5)

### W1: Where the cursor lands after a split Slack catch-up (W-1, reopens K1's cursor landing)
Finding: W-1 (CRITICAL, 7/10, `docs/architecture/revised-design.md:205-211`, with `:243-245`, `:490`, `:606`; `docs/requirements-analysis.md:344`); reviewer Claude
Plan baseline: K1 (round-4 D2 = A, line 2695): key = persona × task × window kind × since; "Any later run with the same key (Refresh or Retry) reads only the uncovered slices plus the slices up to its own upper bound. The cursor moves only when slices cover window_start through that run's upper bound, and lands on it." OV4-4 (line 2615): the continuation also records the read position inside a partly read slice. V6 proof (`revised-design.md:593`): "cursor at the last upper bound". DR3-3 footer (`:490`): "Nothing is skipped: your next catch-up starts from <date>." RA SM-6 (`requirements-analysis.md:344`): "to the run's start time … so activity from an outage period is never skipped".
Runtime evidence: no code. Slack's `conversations.history` selects by parent timestamp (round-1 A3, line 63, checked against the Slack docs). Not probed live (E-1).
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| W1 cursor after coverage completed from a continuation | the completing run's own upper bound (K1) | the upper bound of the run that started the continuation | the completing run's own bound (unchanged) | unchanged until WP7/E-1 measure, W-1 unresolved |
| Cursor after a single run with no continuation | that run's bound | unchanged | unchanged | unchanged |
| K1 key, slice skipping, in-slice position (OV4-4), reading up to the run's own bound | approved | unchanged | unchanged | unchanged |
| RA SM-6 "to the run's start time" | as written | new UD-25: "after a resumed catch-up, to the start time of the run that began it" | as written | as written |
| DR3-3 footer "Nothing is skipped…" | as written | unchanged (now true) | dropped for page-cap Partials | unchanged |
| §5/§10 text | as written | §5 stages 2 and 7, §10 page-cap row, INV-22 name the starting run's bound | §5 and §10 state the gap and point to Scan discussions | unchanged |
| §14 proofs (`:593` V6, `:606` K1) | "cursor at the last upper bound" / "its own bound" | cursor at the starting run's bound, plus a new golden for a reply inside a finished slice | unchanged | unchanged |
| V6 in-memory storage and restart rule; V9 budget; K2 copy | approved | unchanged | unchanged | unchanged |
| W2 (evidence availability) | pending | pending | pending | pending |
Question D1:
D1 — After a split Slack catch-up, where should the window move to?
Project/branch/task: docs/plan-review-rounds-3-4; round-5 check of revised-design.md §5 (K1 resume, your round-4 D2 answer).
ELI10: When a Slack history is too long for one catch-up, CAAC reads it in time slices, remembers which slices it finished, and a later Refresh skips them (your round-4 D2 answer; revised-design.md:205-211). Slack lists threads by when they started, so a new reply on a thread that started in a finished slice shows up only if that slice is read again. The Refresh doesn't read it again, but it still moves the window to its own time (:243-245, :606), and the next catch-up only looks at threads with replies after that time. So that reply is never read, unless the thread is already a known decision. If the Refresh comes the next day, a whole day of replies is skipped.
Stakes if we pick wrong: a decision agreed in a reply to an older thread never reaches the developer's catch-up, while the banner says "Nothing is skipped" (:490).
Recommendation: A because it closes the gap with one stored bound, keeps K1's no-livelock reading and fresh cards, and makes the "Nothing is skipped" banner and SM-6 true.
Completeness: A=9/10, B=5/10, C=4/10
Pros / cons:
A) Move to first run's bound (recommended)
  ✅ No reply is skipped: the next catch-up re-reads from the time the first split run started
  ✅ K1's key, slice skipping and fresh cards stay as approved, so long histories still finish
  ❌ RA SM-6 needs UD-25, and the next catch-up re-reads a little more history (human: ~1h / CC: ~10min)
B) Keep K1, document the gap
  ✅ No change to K1, RA SM-6 or the two approved §14 cursor proofs
  ✅ "Scan discussions" can still recover a missed reply when someone runs it
  ❌ A known silent miss, and the "Nothing is skipped" footer goes for split runs (human: ~30min / CC: ~5min)
C) Measure the page cap first
  ✅ WP7 fixtures and the E-1 sandbox show whether any study history ever needs two runs
  ✅ If none does, the gap never occurs in the study and no text changes now
  ❌ The unsafe cursor rule stays in the contracts WP0 freezes, and live data can still trip it
Net: A spends one bound and a little re-reading to keep the "nothing skipped" promise; B keeps the text and accepts a silent miss.
Header: Resume cursor
Options:
A) Move to first run's bound (recommended)
The continuation also keeps the upper bound of the run that started it. Refresh and Retry with the same key still read only what's left plus newer slices up to their own bound (K1 and OV4-4 unchanged), so long histories finish and cards stay fresh. When a run completes the window from a continuation, the cursor moves to the starting run's bound, not its own; with no continuation nothing changes. The next catch-up then reads replies posted since that time on threads in already-read slices. Doc edits: §5 stages 2 and 7, §10 page-cap row, INV-22, §14:593 and :606 (cursor at the starting run's bound), and RA SM-6 via new UD-25 ("after a resumed catch-up, to the start time of the run that began it"). New proof: a reply posted between the Partial run and the Refresh, on a thread in an already-read slice that isn't a known decision, appears in the next catch-up. Risk: low; the next catch-up re-reads a little more history. (human: ~1h / CC: ~10min)
B) Keep K1, document the gap
The cursor still lands on the completing run's own bound. §5 and §10 state that replies posted between a Partial run and its Refresh, on threads in already-read slices that aren't known decisions or PR-referenced, can be missed until someone runs Scan discussions. DR3-3's footer "Nothing is skipped: your next catch-up starts from <date>." is dropped for page-cap Partials. RA SM-6 and the §14 proofs stay as written. Risk: a silent miss on long histories that someone must remember. (human: ~30min / CC: ~5min)
C) Measure the page cap first
Keep the current text and list W-1 as unresolved. During WP7 and E-1, count history pages for (since − 30 days → now) in the reference fixtures and the sandbox channel against the per-run cap, then choose A or B. No other rule changes. Risk: WP0 may freeze the current rule before the count exists.

State: approved
Actual answer: A) Move to first run's bound (round-5 D1, answered 2026-11-29)
Accepted scope: The in-memory continuation also keeps the upper bound of the run that started it. Refresh and Retry with the same key still read only what's left plus newer slices up to their own bound (K1 key, slice skipping and OV4-4 in-slice position unchanged). When a run completes the window from a continuation, the cursor moves to the starting run's bound, not its own; a run with no continuation is unchanged. DR3-3's footer, V6's in-memory storage and restart rule, V9's budget and K2's copy are unchanged. Doc edits: revised-design.md §5 stages 2 and 7, §10 page-cap row, INV-22, §14:593 and :606 (cursor at the starting run's bound); RA SM-6 via new UD-25 ("after a resumed catch-up, to the start time of the run that began it"), recorded in RA v1.6 §11.4 and revised-design.md §15. Required proof: a reply posted between the Partial run and the Refresh, on a thread in an already-read slice that isn't a known decision, appears in the next catch-up (golden, extends §14:606).
History: reopens K1's cursor landing (round-4 D2 = A, line 2695). Reason: a risk round 4 didn't consider. K1's options were compared on livelock and freshness only; neither option text covered replies to roots in already-read slices. Round-4 option B (reuse the stopped run's bound) would not have had this gap; option A here keeps K1-A's reading and takes K1-B's cursor landing. K1's key, slice skipping and in-slice position (OV4-4) are not reopened.

### W2: Where last-known evidence availability is stored (W-2)
Finding: W-2 (INFORMATIONAL, 8/10, `docs/architecture/revised-design.md:370`, with `:89`, `:101`, `:150`, `:152`, `:153`, `:155`, `:587`, `:617`); reviewer Claude
Plan baseline: C9 (round 1, line 498): "Confirm uses the last-known availability within the TTL". V1-C (round-3 D1, line 1597): no item type resolves while evidence is unavailable. OV4-10 and OV4-14 (round-4 corrections, lines 2621, 2625; applied at `revised-design.md:367`, `:370`): every resolving command and Undo re-check availability within the TTL with zero source calls; past the TTL, availability counts as unavailable. Schema: `review_item.evidence_status` only (`:155`). Dependency rule: commands → store, rules (`:101`).
Runtime evidence: no code. The gap is read from the documents: no stored input exists for links and decision statuses, and none records the age of an impact's availability.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| W2 where last-known availability and its time live | `review_item.evidence_status` (impacts, no time); nothing for links or decisions | per subject: `source_observation.last_checked_at` (exists) + new `last_failed_at`, both written by `installObservation` | per item: `evidence_status` + `evidence_checked_at` on `review_item`, `decision` and `pr_link` | unchanged |
| Who computes an item's availability | unspecified | one pure `rules/` function over the subjects the item's evidence cites; item DTOs (`allowedActions`) and commands both use it | the stored item columns | the UI only |
| `review_item.evidence_status` | stored | dropped (derived instead) | kept, gains `evidence_checked_at` | kept |
| Command re-check (OV4-10, OV4-14) | stated, with no input | enforced from the derivation | enforced from the item columns | narrowed to the reviewed version; availability enforced in the UI only; §14:587 and :617 narrow to impacts |
| Pipeline command list (§14:591) | `installObservation` is the only extra command | unchanged (it also records failed fetches) | gains a fan-out command that updates every item citing a fetched subject | unchanged |
| W1 (D1 = A) resume cursor | approved | unchanged | unchanged | unchanged |
Question D2:
D2 — Where should CAAC remember whether a review item's evidence could be fetched?
Project/branch/task: docs/plan-review-rounds-3-4; round-5 check of revised-design.md §9 item 9 (OV4-10, OV4-14).
ELI10: Round 4 said every review action (Confirm, Reject, Set status and the others) must re-check on the server that the evidence was reachable recently, so nobody resolves something whose evidence they couldn't see (revised-design.md:370). But the server code that saves actions can only read the database (:101), and the database records evidence status only for personal impact items, with no time (:155). For links and decision statuses nothing is recorded, and the in-memory cache that holds fetched content isn't reachable from that code. So the server can't do the check it promises, and the "API and UI offer identical actions" test (:587, :617) can't pass.
Stakes if we pick wrong: a teammate can confirm a link or set a decision status through the API while its evidence is unreachable, which FR-RV-06 forbids, and the UI and API disagree about which buttons work.
Recommendation: A because it gives availability one owner per source, adds one column and no table, and the UI and the server compute it with the same function.
Completeness: A=9/10, B=8/10, C=4/10
Pros / cons:
A) Store outcome per subject (recommended)
  ✅ One record per Slack thread, PR or component: a failed fetch marks every item that cites it at once
  ✅ The UI's buttons and the server's check come from one rules function, so they can't drift apart
  ❌ One new column, and review_item.evidence_status is replaced by the derived value (human: ~2h / CC: ~15min)
B) Store status per item
  ✅ Each item row says directly whether its evidence was reachable and when it was last checked
  ✅ Follows the pattern review_item already uses, extended to links and decisions
  ❌ Five columns and a fan-out write to every item citing a source on each fetch (human: ~3h / CC: ~20min)
C) Enforce in the UI only
  ✅ No schema change; the server keeps checking only the version that was reviewed
  ✅ The UI still disables the buttons while evidence is unavailable
  ❌ Undoes OV4-10 and OV4-14 for links and decisions: the API accepts what the UI blocks
Net: A and B both make the promised check real; A keeps one owner per source, B spreads the state across items.
Header: Evidence state
Options:
A) Store outcome per subject (recommended)
`installObservation` records every fetch outcome on the subject's current `source_observation`: a success sets `last_checked_at` (as now); a failed fetch sets a new `last_failed_at` and changes nothing else. A pure `rules/` function derives an item's availability from the subjects its evidence cites: unavailable if any cited subject's `last_failed_at` is later than its `last_checked_at`; expired if its `last_checked_at` is older than the TTL; otherwise available. Item DTOs (`allowedActions`) and every resolving command and Undo use that function, with zero source calls. `review_item.evidence_status` is dropped. `installObservation` stays the only extra pipeline command. Doc edits: §4 (`source_observation`, `review_item`), §9 item 9, §12 INV-26, §14:587 and :617. Proof: a failed fetch of the PR behind a link makes Confirm link refused with zero source calls, and the DTO and the command agree for every item type and evidence state. Risk: low; maintenance is one function. (human: ~2h / CC: ~15min)
B) Store status per item
`review_item` gains `evidence_checked_at`; `decision` and `pr_link` gain `evidence_status` and `evidence_checked_at`. Every fetch updates each item that cites the fetched subject, through a new named pipeline command. Commands re-check those columns with zero source calls; item DTOs read the same columns. Doc edits: §4, §3 dependency rule, §9 item 9, §12 INV-26, §14:587, :591 and :617. Proof: as in A, plus the fan-out updates every citing item. Risk: a missed fan-out leaves one item stale. (human: ~3h / CC: ~20min)
C) Enforce in the UI only
Commands re-check only the reviewed version; the UI disables resolving actions from the evidence panel's own fetch. §9 item 9 bullet 4, INV-26 and §14:587 and :617 narrow to impacts (which keep `review_item.evidence_status`). Risk: the API accepts resolutions the UI blocks for links and decisions.

State: approved
Actual answer: A) Store outcome per subject (round-5 D2, answered 2026-11-29)
Accepted scope: `installObservation` records every fetch outcome on the subject's current `source_observation`: a success sets `last_checked_at` (as now); a failed fetch sets a new `last_failed_at` and changes nothing else. A pure `rules/` function derives an item's availability from the subjects its evidence cites: unavailable if any cited subject's `last_failed_at` is later than its `last_checked_at`; expired if its `last_checked_at` is older than the TTL; otherwise available. Item DTOs (`allowedActions`) and every resolving command and Undo use that function, with zero source calls. `review_item.evidence_status` is dropped. `installObservation` stays the only extra pipeline command. W1 (D1 = A) is unchanged. Doc edits: revised-design.md §4 (`source_observation`, `review_item`), §9 item 9, §12 INV-26, §14:587 and :617. Required proof: a failed fetch of the PR behind a link makes Confirm link refused with zero source calls, and the DTO and the command agree for every item type and evidence state (API + component, extends §14:587 and :617).
History: none

### W3: GitHub reads for shared items outside the viewer's tasks (OV5-8)
Finding: OV5-8 (High per Codex; Claude 7/10, `docs/requirements-analysis.md:569`, `:174`; `docs/architecture/revised-design.md:340`, `:367`); reviewer Codex, verified by Claude
Plan baseline: UD-24 (round-4 D5 = A, line 2848): "in the whitelisted repo only, CAAC may also re-read PRs that already have a stored assessment or link for the persona's tasks". FR-RV-10 (`requirements-analysis.md:174`): decision statuses and link confirmations are shared across the team. R2-11 (`revised-design.md:340`): shared objects are team-visible.
Runtime evidence: no code. Links aren't task-scoped (`pr_link` has no task, `revised-design.md:152`), so "a link for the persona's tasks" has no defined meaning; a teammate without a related task can open a shared link whose PR is outside their window.
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| W3 out-of-window PR reads for shared items | UD-24: PRs with a stored assessment or link "for the persona's tasks" | new UD-26: any PR in the whitelisted repo with a stored assessment or link, for any persona who can see the item | as written: for a persona with no task whose components the PR touches, an out-of-window shared link's PR isn't re-read; after the TTL it shows "Evidence unavailable" for that persona | as written until WP7 counts such links in the reference scenario | as written, listed unresolved |
| What the model receives (NFR-PR-01's last sentence) | current analysis context only | unchanged | unchanged | unchanged | unchanged |
| Whitelist guard (FR-SRC-03) | one repo, allowlisted channels | unchanged | unchanged | unchanged | unchanged |
| W1 (D1 = A), W2 (D2 = A) and the round-5 corrections | approved | unchanged | unchanged | unchanged | unchanged |
| W4 (OV5-9), W5 (OV5-10) | pending | pending | pending | pending | pending |
Question D3:
D3 — May any teammate refresh a shared link's PR evidence, even outside their own tasks? (Codex finding 8)
Project/branch/task: docs/plan-review-rounds-3-4; round-5 outside voice, finding OV5-8 on UD-24 (requirements-analysis.md:569).
ELI10: Decisions and links are shared with the whole team (FR-RV-10), so a teammate can open a link that has nothing to do with their own tasks. Your UD-24 lets CAAC re-read an older PR outside the window only "for the persona's tasks" (requirements-analysis.md:569). Once that link's evidence goes stale (past the TTL), refreshing the PR for such a teammate falls outside UD-24, so the link stays "Evidence unavailable" for them and they can't confirm or reject it. Links aren't tied to tasks at all, so "a link for the persona's tasks" has no clear meaning either.
Stakes if we pick wrong: either teammates can't act on shared links outside their tasks, or CAAC reads PRs beyond what the privacy requirement allows.
Recommendation: A because links are shared by design, the read stays inside the one whitelisted repo and PRs CAAC already tracks, and the model input is unchanged.
Completeness: A=9/10, B=6/10, C=5/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ Any teammate who can see a shared link can refresh and resolve it, as FR-RV-10's team sharing implies
  ✅ Still bounded: one whitelisted repo, and only PRs that already have an assessment or a link
  ❌ One more UD and a team-wide read scope to state in the paper's privacy section (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ UD-24 stays exactly as approved, scoped to the persona's own tasks
  ✅ Fewer GitHub reads for teammates looking outside their tasks
  ❌ Shared links outside a viewer's tasks go "Evidence unavailable" after the TTL, and that viewer can't resolve them
C) Investigate before choosing
  ✅ WP7's reference scenario shows whether any study persona reviews a link outside its tasks
  ✅ If none does, the wording can wait without affecting the study
  ❌ The source guard WP0 freezes would encode an undefined phrase ("a link for the persona's tasks")
D) Defer this proposed change only
  ✅ Keeps this review moving; the conflict is listed as unresolved
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP1 builds the source guard
Net: A matches team-shared links with a bounded read; B keeps UD-24's wording and leaves some shared links unresolvable.
Header: Shared reads
Options:
A) Apply this change (recommended)
New UD-26 widens UD-24: in the whitelisted repo only, CAAC may re-read any PR that already has a stored assessment or link (PR object, files patch, the contract and the mapped component files at head), for any persona who can see the item, so whoever reviews shared evidence can refresh it. What the model receives is unchanged. Recorded in RA v1.6 (§11.4 UD-26, NFR-PR-01) and revised-design.md §15 and §20 (NFR-PR-01 row). Proof: a teammate with no related task refreshes an expired shared link's PR evidence and can then resolve it (API, extends §14:617). (human: ~30min / CC: ~5min)
B) Keep this row's current value
UD-24 stays as written. For a persona with no task whose components the PR touches, an out-of-window shared link's PR evidence isn't re-read; after the TTL it shows "Evidence unavailable" for that persona and its resolving actions stay disabled. §9 item 9 and §13.3 say so. (human: ~30min / CC: ~5min)
C) Investigate before choosing
Keep both texts. During WP7, count the shared links in the reference scenario that a study persona would review outside its own tasks, then choose A or B. No other rule changes.
D) Defer this proposed change only
Keep both texts and list OV5-8 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-5 D3, answered 2026-11-29)
Accepted scope: New UD-26 widens UD-24: in the whitelisted repo only, CAAC may re-read any PR that already has a stored assessment or link (PR object, files patch, the contract and the mapped component files at head), for any persona who can see the item, so whoever reviews shared evidence can refresh it. What the model receives is unchanged; the whitelist guard is unchanged. Recorded in RA v1.6 (§11.4 UD-26, NFR-PR-01) and revised-design.md §15 and §20 (NFR-PR-01 row). Required proof: a teammate with no related task refreshes an expired shared link's PR evidence and can then resolve it (API, extends §14:617).
History: none

### W4: How a changed reading shows a human status other than Confirmed (OV5-9)
Finding: OV5-9 (High per Codex; Claude 8/10, `docs/architecture/revised-design.md:150`, `:539`, `:488`, `:493`; `docs/requirements-analysis.md:150`); reviewer Codex, verified by Claude. Pre-existing since round 3 (V-15 bound every human status to a version; V4 and DR3-6 specified only the Confirmed case).
Plan baseline: `revised-design.md:150` "Changed since confirmed" = the current version is materially newer than the human one, for any human status. DR3-1 (`:488`) and DR3-6 (`:493`) and §13.3 (`:539`): "✓ Confirmed reading ("Confirmed by <name> · <date>")" and the amber notice "The thread changed after <name> confirmed it." UD-19 and SM-1 (`requirements-analysis.md:294`, `:564`) define the flag for Confirmed only. FR-DL-03 (`:150`): "Confirmed" appears only after a member verifies it.
Runtime evidence: no code. Read from the documents: a decision marked Unresolved on A with a materially newer B gets the Confirmed flag and heading.
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| W4 flag when the human status isn't Confirmed | "Changed since confirmed" for any human status | "Changed since reviewed — needs review" | unchanged | unchanged until /plan-design-review | unchanged, listed unresolved |
| Earlier-reading heading and attribution | "✓ Confirmed reading (Confirmed by <name> · <date>)" for any status | the actual status: "Marked unresolved by <name> · <date>", "Marked not a decision by …", "Marked superseded by DEC-y by …"; Confirmed unchanged | unchanged | unchanged | unchanged |
| Amber notice | "The thread changed after <name> confirmed it." | for statuses other than Confirmed: "The thread changed after <name> reviewed it. Review the new reading." | unchanged | unchanged | unchanged |
| Confirmed case (UD-19, SM-1, DR3-1, DR3-6, approved mockup) | approved | unchanged | unchanged | unchanged | unchanged |
| Queue membership (B is AI-inferred, so already queued) | in the shared queue | unchanged | unchanged | unchanged | unchanged |
| RA | SM-1 and UD-19 cover Confirmed only | unchanged | unchanged | unchanged | unchanged |
| W1, W2, W3 and the round-5 corrections | approved | unchanged | unchanged | unchanged | unchanged |
| W5 (OV5-10) | pending | pending | pending | pending | pending |
Question D4:
D4 — When a decision someone marked Unresolved or Not a decision gets a new reading, what should the screen say? (Codex finding 9)
Project/branch/task: docs/plan-review-rounds-3-4; round-5 outside voice, finding OV5-9 on revised-design.md §4 and §13 (DR3-1, DR3-6).
ELI10: Every human status (Confirmed, Unresolved, Not a decision, Superseded) is tied to the exact reading the person saw. When the AI later reads the thread materially differently, the design flags it "Changed since confirmed" and shows the old reading under "✓ Confirmed reading · Confirmed by <name>" (revised-design.md:150, :539), whatever the person actually chose. So someone who marked a thread Unresolved would be shown as having confirmed it, which FR-DL-03 forbids ("Confirmed" appears only after a member verifies it).
Stakes if we pick wrong: the app credits a teammate with a confirmation they never made, on a screen the study uses to measure trust.
Recommendation: A because it shows what the person actually did, keeps the approved Confirmed design unchanged, and adds one flag string.
Completeness: A=9/10, B=3/10, C=5/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ The earlier reading always shows the status the person actually chose, with their name and date
  ✅ The Confirmed case, UD-19 and the round-3 mockup stay exactly as approved
  ❌ One new flag string and three section headings in shared/vocabulary, plus a §14 case (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ No new copy: one flag and one section heading for every human status
  ✅ Nothing changes in §13 or in shared/vocabulary
  ❌ A person who marked a thread Unresolved is shown as "Confirmed by" them, against FR-DL-03
C) Investigate before choosing
  ✅ A designer can settle the copy with the other changed-reading states in the next /plan-design-review
  ✅ No UI copy is decided inside an eng review
  ❌ WP6 can't finish the changed-reading screen, and the wrong label stays in the spec until then
D) Defer this proposed change only
  ✅ Keeps this review moving; the gap is listed as unresolved
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP6 builds the decision detail
Net: A shows each reviewer's real choice with one extra string; B keeps one label and misattributes confirmations.
Header: Reading label
Options:
A) Apply this change (recommended)
The flag and the earlier-reading section follow the stored human status. Confirmed keeps "Changed since confirmed — needs review", "✓ Confirmed reading" and its amber notice, as approved. For Unresolved, Not a decision and Superseded, a materially newer version shows "Changed since reviewed — needs review"; the earlier reading is headed by the actual status ("Marked unresolved by <name> · <date>", "Marked not a decision by <name> · <date>", "Marked superseded by DEC-y by <name> · <date>"), and the amber notice reads "The thread changed after <name> reviewed it. Review the new reading." DR3-1's Status cell stacks the actual status chip over the flag. RA is unchanged. Doc edits: §4 `decision` row, §13.1 DR3-1 and DR3-6, §13.3 changed-reading row. Proof: mark A Unresolved, then a material B arrives: the detail and the Status cell show "Marked unresolved by <name>" and "Changed since reviewed", never "Confirmed" (golden + component, extends §14:590 and :605). (human: ~30min / CC: ~5min)
B) Keep this row's current value
Keep "Changed since confirmed" and the "✓ Confirmed reading" section for every human status. No copy changes. The spec still shows a non-Confirmed reviewer as "Confirmed by" them.
C) Investigate before choosing
Record the non-Confirmed changed-reading copy as an open item for the next /plan-design-review. No copy changes now.
D) Defer this proposed change only
Keep the current text and list OV5-9 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-5 D4, answered 2026-11-29)
Accepted scope: The flag and the earlier-reading section follow the stored human status. Confirmed keeps "Changed since confirmed — needs review", "✓ Confirmed reading" and its amber notice, as approved. For Unresolved, Not a decision and Superseded, a materially newer version shows "Changed since reviewed — needs review"; the earlier reading is headed by the actual status ("Marked unresolved by <name> · <date>", "Marked not a decision by <name> · <date>", "Marked superseded by DEC-y by <name> · <date>"), and the amber notice reads "The thread changed after <name> reviewed it. Review the new reading." DR3-1's Status cell stacks the actual status chip over the flag. Queue membership and RA are unchanged. Doc edits: revised-design.md §4 `decision` row, §13.1 DR3-1 and DR3-6, §13.3 changed-reading row. Required proof: mark A Unresolved, then a material B arrives: the detail and the Status cell show "Marked unresolved by <name>" and "Changed since reviewed", never "Confirmed" (golden + component, extends §14:590 and :605).
History: none

### W5: What an explanation may say about PR state when it is reused after a merge (OV5-10)
Finding: OV5-10 (High per Codex; Claude 8/10, `docs/architecture/proposal-claude.md:341`, `docs/architecture/revised-design.md:223`, `:284`); reviewer Codex, verified by Claude
Plan baseline: PC §4.6 `explain_impact` (`proposal-claude.md:341`, normative per `revised-design.md:298`): input "The endpoint; PR metadata and state; verified changed elements; citations …; the rule classification"; validation "Must not contradict the classification". Classification and the PR-state label are derived at read time (OVC4, `revised-design.md:284`). Stage 5 (OV4-9, `:223-225`): a fact-key, prompt-version and model match reuses the explanation. The fact key excludes PR state (UD-9).
Runtime evidence: no code. Read from the documents: a merge changes the derived classification (Potentially breaking → Breaking) but not the fact key, so the explanation written for the open PR is reused.
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| W5 `explain_impact` input | PR metadata **and state**, …, the rule classification (PC §4.6) | drops the PR state and the classification; the prose explains the change and the component's use only | unchanged | unchanged until E-5 compares A with regenerating when the classification changes | unchanged, listed unresolved |
| Explanation validation | "Must not contradict the classification" | "Must not state a PR state or a classification" (both render from derived labels) | unchanged | unchanged | unchanged |
| LLM calls on a merge | none (reuse) | none (reuse) | none (reuse) | none until decided | none |
| PR state stored on the PR observation (OV5-10 correction) | accepted correction | unchanged | unchanged | unchanged | unchanged |
| Fact key, review re-queue (UD-9, OV4-9) | approved | unchanged | unchanged | unchanged | unchanged |
| W1–W4 and the round-5 corrections | approved | unchanged | unchanged | unchanged | unchanged |
Question D5:
D5 — Should impact explanations avoid mentioning whether the PR is open or merged? (Codex finding 10)
Project/branch/task: docs/plan-review-rounds-3-4; round-5 outside voice, finding OV5-10 on revised-design.md §5 stage 5 and PC §4.6.
ELI10: The AI writes each impact explanation from the PR's details, including whether it's open or merged and the rule classification (proposal-claude.md:341). When the PR is later merged without new commits, nothing the explanation was built from changes, so CAAC reuses it (revised-design.md:223), while the card's label switches to "Affects main · merged" and Breaking (:284). The reused text can then still say the PR is open or only "potentially breaking", right under a label saying it's merged and breaking. The alternative to A is to rewrite the explanation whenever the classification changes, which costs an AI call per merge.
Stakes if we pick wrong: a developer reads an explanation that contradicts the label above it, on the card the study uses to measure trust in AI explanations.
Recommendation: A because the labels already carry the PR state, so state-free prose can't go stale, and it adds no AI calls.
Completeness: A=9/10, B=4/10, C=6/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ The explanation can never contradict the PR-state label or classification, because it never states them
  ✅ No extra AI calls or stored fields when a PR merges
  ❌ Explanations can't say "once merged, this breaks…"; that meaning moves to the labels (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ Explanations can mention the PR's state and classification in their own words
  ✅ No change to PC §4.6's input or validation
  ❌ After a merge the reused text can say "open" or "potentially breaking" under a merged, Breaking label
C) Investigate before choosing
  ✅ E-5's grounding runs can compare state-free prose with rewriting on a classification change
  ✅ The choice then rests on measured explanation quality
  ❌ The explain_impact schema WP3 builds stays contradictory until E-5 runs in Increment 2
D) Defer this proposed change only
  ✅ Keeps this review moving; the gap is listed as unresolved
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP3 freezes the explain_impact schema
Net: A removes the contradiction by construction at no cost; B keeps richer prose that can go stale.
Header: Explanation
Options:
A) Apply this change (recommended)
`explain_impact` input drops the PR state and the rule classification (amends PC §4.6's input row); the explanation describes the changed elements and how the component uses them. Validation replaces "Must not contradict the classification" with "Must not state a PR state or a classification". The PR-state label and the classification, both derived at read time, carry that meaning. Reuse after a merge needs no AI call. Doc edits: revised-design.md §7 `explain_impact` row and §5 stage 5. Proof: merge with an unchanged head: the explanation is reused and contains no PR-state or classification words, under "Affects main · merged" (golden, extends §14:616); E-5's grounding inputs follow the new input. (human: ~30min / CC: ~5min)
B) Keep this row's current value
PC §4.6's input and validation stay. After a merge with no new commit, the reused explanation can mention the open state or the old classification under the new labels.
C) Investigate before choosing
Keep the current text. During E-5, compare state-free prose with regenerating the explanation when its read-time classification differs from the one it was written for (storing that classification on the assessment, no review re-opened), then choose. No other rule changes.
D) Defer this proposed change only
Keep the current text and list OV5-10 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-5 D5, answered 2026-11-29)
Accepted scope: `explain_impact` input drops the PR state and the rule classification (amends PC §4.6's input row); the explanation describes the changed elements and how the component uses them. Validation replaces "Must not contradict the classification" with "Must not state a PR state or a classification". The PR-state label and the classification, both derived at read time, carry that meaning; reuse after a merge needs no AI call. The OV5-10 correction (PR state stored on the PR observation), the fact key and UD-9/OV4-9 are unchanged. Doc edits: revised-design.md §7 `explain_impact` row and §5 stage 5. Required proof: merge with an unchanged head: the explanation is reused and contains no PR-state or classification words, under "Affects main · merged" (golden, extends §14:616); E-5's grounding inputs follow the new input.
History: none

### TODO-R5: Apply the round-5 corrections to revised-design.md and RA v1.6
Finding: all accepted round-5 items: W1–W5 (D1–D5), the factual corrections W-3 and W-5…W-8, and the Codex corrections OV5-2…7 and 10…13; reviewer Claude (Codex for OV5-n)
Plan baseline: none (new follow-up). `revised-design.md` (file sha256 `31d2f9a64888d5ed…`) and RA v1.5 (`f29aa4e3fb54dcc7…`) are unchanged by this review.
Runtime evidence: none needed (documents only)
- **What:** edit `revised-design.md` §1 (Window, Evidence rows), §4 (`source_observation`: `last_failed_at`, `message_digests_json`, PR state; `review_item` without `evidence_status`; `decision` flag per W4; `pr_link` note per W-3; queue table per OV5-12), §5 (stage 2: W1 cursor, OV5-2 continuation validity, OV5-11 rotation; stage 5: OV5-13, W5; stage 6: W-3, OV5-6; stage 7 cursor), §7 (`explain_impact`, W5), §8 (evidence DTO per W-6; link route `prObservationId` per OV5-7), §9 items 4 (OV5-5) and 9 (W2, OV5-3), §10 (W-5 row, page-cap row per W1), §12 (INV-22, INV-26, INV-29), §13.1 DR3-1 and DR3-6 and §13.3 (W4), §14 (every round-5 required-proof row), §15 (UD-19 text per W-8, UD-25, UD-26), §20 (NFR-PR-01, FR-DL-09 and the other rows the corrections touch), §23 (W-7) and a new §24 (round-5 table); and RA v1.6: header, SM-6 (UD-25), NFR-PR-01 (UD-26), §11.4 UD-19 text (W-8), UD-25, UD-26. Exactly as the round-5 accepted scopes and correction texts above state.
- **Why:** until then the design, RA and this record disagree again, and WP0 would freeze a cursor that skips Slack replies, commands with no stored availability to check, a screen that credits confirmations nobody made, and a Retry that reuses its own failure.
- **Pros:** one consistent source of truth before WP0.
- **Cons:** about 40 edits across two documents plus one careful re-read (human: ~3h / CC: ~30min).
- **Context:** this section lists every edit with file:line receipts. Order: the ledger's accepted scopes (W1–W5), then W-3 and W-5…W-8, then the Codex table (OV5-n). The test additions are in Section 3's and the outside voice's "Required proof" tables and `~/.gstack/projects/Final_Project/karthikeyank-docs-plan-review-rounds-3-4-eng-review-test-plan-20261129-074539.md`. Re-run the 118-ID check and grep for stale wording (the round-4 edit missed §10's known-thread row) after the edit.
- **Depends on / blocked by:** nothing; it blocks WP0.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| Round-5 documentation edit | recorded only in this file | TODO-R5 added to TODOS.md; no edit now | no TODO, no edit | recorded as Implementation Task T1, applied only when the owner says so; no TODOS.md entry |
| W1–W5 accepted scopes and the corrections | approved | unchanged | unchanged | unchanged |
Question D6:
D6 — How should the round-5 corrections reach revised-design.md and the requirements?
Project/branch/task: docs/plan-review-rounds-3-4; round-5 follow-up TODO-R5.
ELI10: You approved five decisions (D1–D5) and about 15 factual corrections, from this review and from Codex, but they live only in this review record. revised-design.md and RA still say the old things, so a build lane would rebuild the skipped Slack replies, the unenforceable evidence check and the false "Confirmed by" label. This choice decides whether that edit is tracked for later, skipped, or made the next step.
Stakes if we pick wrong: WP0 freezes contracts from documents that contradict their own review, or the edit is forgotten after this session.
Recommendation: A because the edit must happen before WP0, and a TODOS.md entry survives session clears, the way TODO-R3 and TODO-R4 did.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Add to TODOS.md (recommended)
  ✅ A durable reminder that survives /clear and new sessions, as TODO-R3 and TODO-R4 did
  ✅ You can read this record first and schedule the edit (human: ~3h / CC: ~30min when applied)
  ❌ The design stays inconsistent until someone picks the TODO up
B) Skip — not valuable enough
  ✅ No more document churn today
  ✅ This record still holds every decision and correction
  ❌ Builders read two contradicting sources, and the bugs come back
C) Make it the next step
  ✅ The design and RA become consistent before anything else happens
  ✅ Every edit is already specified, so applying it is mechanical
  ❌ Nothing is written to TODOS.md, so a session clear before you apply it loses the reminder
Net: A and C both get the edit done before WP0; A keeps a durable reminder.
Header: Apply edits
Options:
A) Add to TODOS.md (recommended)
Add TODO-R5 to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA now.
B) Skip — not valuable enough
No TODO and no edit. This review record is the only place the round-5 decisions and corrections live.
C) Make it the next step
Record the documentation edit as accepted scope and Implementation Task T1 (P1, blocks WP0). It happens only when you say to apply it; no TODOS.md entry, no code, commit or push.

State: approved
Actual answer: A) Add to TODOS.md (round-5 D6, answered 2026-11-29)
Accepted scope: TODO-R5 added to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA in this review.
History: none

Approval readiness: PASS. Checked W1 (D1 = A), W2 (D2 = A), W3 (D3 = A), W4 (D4 = A), W5 (D5 = A) and TODO-R5 (D6 = A), all answered 2026-11-29 in this session. The factual corrections W-3, W-5, W-6, W-7 and W-8 and the Codex corrections OV5-2…OV5-7 and OV5-10…OV5-13 change no approved behavior: each restores or completes an approved requirement or decision (INV-03/K3/V5, OV4-2/OV4-3, OV4-14 with W2, the round-4 record, OV-5a, K1/OV-7, W2/FR-RV-06, K-6/V3/C5, W2/R2-3, V12/R2-14, INV-29/OV4-1, OVC4, V9 with W2, V5/OV-5, FR-IE-06), as each row states. OV5-1 was rejected (UD-17's approved bound). W-9 is a note with no change.

## Round 5 review outputs

### NOT in scope
- **Editing `revised-design.md` and RA.** Tracked as TODO-R5 (D6 = A). Both are unchanged by this review.
- **OV5-1 (replies to roots that fall out of the 30-day lookback).** Rejected: UD-17's approved bound applies with or without a split catch-up.
- **W-4 (reset vs the in-memory continuation).** Suppressed at 4/10 (appendix); it matters only if the fixture clock is frozen and a fixture history exceeds the page cap.
- **Live probes.** E-1 (Slack's parent-timestamp selection, page counts) and E-8 need the sandbox workspace and the demo-target repo; creating the repo needs owner approval (CON-05).
- **Implementation and tests.** Plan phase only; the tests are specified, not written.

### What already exists
- `docs/requirements-analysis.md` v1.5, `docs/architecture/revised-design.md` (target), both proposals, the round 1–4 records above, and the round-3 and round-4 test plans.
- **Reuse:** W2 reuses `source_observation` (one new column, `last_failed_at`) instead of adding availability columns to three item tables; OV5-4 adds `message_digests_json` to the same table; OV5-10's PR state lives on the PR observation; W-3 and OV5-6 reuse `pr_link`; W1 reuses the in-memory continuation. No new table, module or dependency.
- This review changed only this file and `TODOS.md`, plus the test-plan artifact under `~/.gstack/projects/Final_Project/`.

### Diagrams (working plan after round 5)

Slack resume and cursor (K1, OV4-4, W1, OV5-2, OV5-11):
```
admission: key = persona × task × window kind × since; upper bound U = now;
           component-set digest D and mapping versions M captured
  continuation for key? ── no ──────────────────────► start at window_start; continuation.start_bound = U, D, M
                        └─ yes, D and M match ──────► skip covered slices; resume a partly read slice at its last ts
                        └─ yes, D or M differ ──────► discard it; start at window_start (OV5-2)
  read slices oldest → newest up to U, within the page cap
     page cap hit ─► keep covered slices + position; Partial ("Slack history was too long…"); cursor stays
  known decision threads: least recent attempt first (later of last_checked_at, last_failed_at), within the budget
  all slices window_start → U covered + automatic + no discards + Ready
     ─► cursor = continuation.start_bound (= U when there was no continuation) (W1); drop the continuation
```

Evidence availability (W2, OV5-3, OV5-5, W-6):
```
fetch of a subject's current state ─► installObservation(subject, fingerprint, expected) ─► last_checked_at = now
fetch of a pinned revision (citation commit, old PR head) ─► record outcome only: last_checked_at or last_failed_at
failed fetch ─► last_failed_at = now on the current observation (nothing else changes)
rules.availability(item) over every subject the item cites:
   no current observation                   ─► unavailable (OV5-3)
   last_failed_at > last_checked_at          ─► unavailable
   last_checked_at older than the TTL        ─► expired (actions disabled; opening the item or Retry re-fetches)
   otherwise                                 ─► available
item DTO allowedActions and every resolving command + Undo call the same function; zero source calls
```

Link judging (K3, W-3, OV5-6):
```
candidate PR (updated in the window) × prefiltered thread ─► always scored (E is always High)
known-PR pairs: (current decision version × known PR) not judged on that version
   "judged on X" = decision_version_id = X (suggested, not_suggested) or ai_decision_version_id = X (confirmed, rejected)
   order: never judged, then oldest judged_at; up to the cap
judge_link + rules ─► undecided row: suggested or not_suggested; decided row: ai_* only, state unchanged; judged_at = now
```

Files that need inline diagrams when built: `server/pipeline/slackDiscovery` (resume, cursor bound, continuation validity), `server/rules/availability` (the derivation above), `server/pipeline/linkJudging` (judged-on-version and rotation).

### Failure modes (new or corrected paths)

| Path | Realistic failure | Handling in the working plan | Test | User sees |
|---|---|---|---|---|
| Long history split across runs | reply to a thread in a finished slice never read | W1 cursor to the starting run's bound | golden (extend §14:606) | the reply in the next catch-up |
| Component linked between Partial and Refresh | thread about the new component skipped | OV5-2 continuation validity | golden (extend §14:606) | the thread's decision |
| Link or status resolved through the API while a source is down | resolution on unreachable evidence | W2 derivation in every command | API (extend §14:617) | "Evidence unavailable: retry first" |
| S-3 thread never fetched | Confirm enabled on missing evidence | OV5-3 no observation = unavailable | API (extend §14:617) | "Evidence unavailable" |
| Citation opened at an older commit | component observation rolls back | OV5-5 pinned reads record outcome only | golden (extend §14:618) | nothing (no stale result) |
| Unrelated reply after cache expiry | false "Changed since analysis" | OV5-4 per-message digests | golden (extend §14:607) | no flag |
| PR changes while its link is open | confirmation on unseen PR evidence | OV5-7 `prObservationId` | API (extend §14:613) | 409 notice, reload |
| Decision marked Unresolved gets a new reading | shown as "Confirmed by" the reviewer | W4 status-aware copy | golden + component (extend §14:590, :605) | "Marked unresolved by <name>" |
| PR merged with no new commit | explanation contradicts the label | W5 state-free prose + OV5-10 stored PR state | golden (extend §14:616, :582) | consistent card |
| Failed explanation, then Retry | Retry reuses the failure | OV5-13 reuse only `ready` | golden (extend §14:616) | a new explanation |
| One thread always fails, budget 1 | other threads never refreshed | OV5-11 rotation by last attempt | golden (extend §14:607) | "N of M", then every thread |

**Critical gaps flagged:** 4 in the current `revised-design.md` (silent, no handling, and no test that would catch them): W-1, OV5-2, OV5-7 and OV5-9. All four are closed in the working plan by approved answers or corrections, and they remain in `revised-design.md` until TODO-R5 is applied.

### Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| T1–T4, T6, T7: design edits | `docs/architecture/` (revised-design.md) | — |
| T5: RA v1.6 | `docs/` (requirements-analysis.md) | — |

Lane A: T1 → T2 → T3 → T4 → T6 → T7 (one file, sequential). Lane B: T5 (independent). Launch A + B; merge both. Conflict flag: UD-25 and UD-26 are cited by both T5 and T7 (§15, §20); their texts are fixed in W1 and W3.

## Implementation Tasks (round 5)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. All are documentation edits (TODO-R5); no code. Effort assumes documentation work at ~5× human/CC.

- [x] **T1 (P1, human: ~1h / CC: ~10min)** — revised-design §5/§10 — Fix the Slack resume cursor, continuation validity and rotation
  - Surfaced by: W-1 (W1, D1), OV5-2, OV5-11, W-5
  - Files: `docs/architecture/revised-design.md` §1 Window row, §5 stages 2 and 7, §10 page-cap and known-thread rows, §12 INV-22
  - Verify: the cursor lands on the starting run's bound; a changed component set or mapping version discards the continuation; rotation uses the last attempt; §10's row says whole-thread re-read
- [x] **T2 (P1, human: ~1.5h / CC: ~15min)** — revised-design §4/§8/§9 — Store fetch outcomes and derive availability
  - Surfaced by: W-2 (W2, D2), OV5-3, OV5-5, OV5-4, OV5-10 correction, W-6
  - Files: `docs/architecture/revised-design.md` §1 Evidence row, §4 (`source_observation`, `review_item`), §8 evidence DTO, §9 items 4 and 9, §12 INV-26
  - Verify: `last_failed_at` and `message_digests_json` exist; `review_item.evidence_status` is gone; one rules function is named; `expired` is on item DTOs only; pinned reads never install
- [x] **T3 (P1, human: ~1h / CC: ~10min)** — revised-design §4/§5/§7/§8 — Fix link judging, link review, Retry and explanations
  - Surfaced by: W-3, OV5-6, OV5-7, OV5-13, W5 (D5)
  - Files: `docs/architecture/revised-design.md` §4 `pr_link`, §5 stages 5 and 6, §7 `explain_impact`, §8 link route, §12 INV-29
  - Verify: "judged on X" covers `ai_decision_version_id`; candidate PRs are always scored; the link route carries `prObservationId`; stage 5 reuses only `ready`; `explain_impact` takes no PR state or classification
- [x] **T4 (P1, human: ~45min / CC: ~10min)** — revised-design §4/§13 — Status-aware changed-reading copy and queue membership
  - Surfaced by: OV5-9 (W4, D4), OV5-12
  - Files: `docs/architecture/revised-design.md` §4 `decision` row and queue table, §13.1 DR3-1 and DR3-6, §13.3
  - Verify: "Changed since reviewed" and the three "Marked … by" headings exist; Resolved and Needs review use material lineage
- [x] **T5 (P1, human: ~30min / CC: ~5min)** — RA v1.6 — Record UD-25 and UD-26 and fix UD-19's text
  - Surfaced by: W1 (D1), W3 (D3), W-8
  - Files: `docs/requirements-analysis.md` (header, SM-6, NFR-PR-01, §11.4)
  - Verify: header says v1.6; UD-25 cites round-5 D1 and UD-26 round-5 D3; UD-19 names the material re-read
- [x] **T6 (P1, human: ~1h / CC: ~10min)** — revised-design §14 — Add the round-5 required-proof rows
  - Surfaced by: Section 3 (3 rows), the outside-voice proof table (10 rows) and the proofs in W3, W4 and W5
  - Files: `docs/architecture/revised-design.md` §14
  - Verify: every row of the round-5 "Required proof" tables and the W3–W5 proofs appears in §14; §14:593 and :606 assert the starting run's bound
- [x] **T7 (P2, human: ~30min / CC: ~5min)** — revised-design §15/§20/§23/§24 — Bookkeeping
  - Surfaced by: W-7, W-8, W1 (UD-25), W3 (UD-26)
  - Files: `docs/architecture/revised-design.md` §15, §20, §23, new §24
  - Verify: §23 has an OV4-7 row and "18 findings and 8 test gaps"; the 118-ID check still shows no difference; no stale round-4 wording outside the history sections

**Applied 2026-11-29 (TODO-R5, owner: "apply TODO-R5"):** `revised-design.md` file sha256 `f59baf52e3c7029e…` (§1, §4, §5, §7–§10, §12–§15, §18, §20–§23; new §24) and `requirements-analysis.md` v1.6 file sha256 `b04d4f9999b8ca4a…` (header, NFR-PR-01, SM-6, §11.4 UD-19, UD-25, UD-26). Beyond the T-list: §18 WP2 names the availability rule (W2), and §10 gained three rows (failed explanation, evidence never fetched, a thread that always fails) from the round-5 failure-modes table. Checks: 118/118 IDs traced with no duplicates; no table column mismatches in either file; no stale wording outside the §21–§24 history (grep for each correction's old text); every §24 "Where" entry checked against the edited sections. Not changed, left open for /plan-design-review: the changed-reading screen still tags new messages "New since confirmed" for every human status; D4 approved only the flag, heading and notice. No code, no commit.

**Earlier list reconciled:** `gstack-tasks prior` printed no earlier list for this branch. Round-4 T1–T7 are done (TODO-R4, file sha256 `31d2f9a6…` and `f29aa4e3…`, committed as `40d937d`).

### Unresolved decisions
None in this review.

### Completion summary
- Step 0: Scope Challenge — scope accepted as-is
- Reality rows: 7/7 applicable rows emitted (`PLAN_REALITY: phase=eng rows=7/7 missing=none unverified=1: verdict=complete`), 1 unverified premise
- Architecture Review: 3 issues found
- Code Quality Review: 4 issues found
- Test Review: diagram produced, 9 gaps identified (all closed by required proof), plus 10 proof rows from the outside voice
- Performance Review: 1 issue found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (added, D6 = A)
- Failure modes: 4 critical gaps flagged (W-1, OV5-2, OV5-7, OV5-9; closed in the working plan)
- Unresolved decisions: 0 in this review
- Outside voice: Codex (gpt-6.2-astra), completed, 13 findings: 12 confirmed or plausible (9 corrections, 3 decisions: D3, D4, D5), 1 rejected
- Parallelization: 2 lanes, 2 parallel / 1 sequential
- Lake Score: 0/5 (D1–D5 were scored; each chosen option was 9/10)

### Suppressed findings (appendix, confidence 3–4)
- W-4 (4/10): reset (`revised-design.md:356`) aborts runs and clears the raw cache but doesn't say it drops the in-memory slice continuations, and their key has no epoch. A reused continuation after a reset would skip slices the new epoch never read. It needs a frozen fixture clock (same `window_start`) and a fixture history over the page cap. Suggested one-line fix if it ever matters: reset drops every continuation.
- W-10 (4/10): the known-thread refresh budget counts threads, not pages, so one very long known thread costs several `conversations.replies` pages per run. Study threads are short [estimated]. No change.

## Eng review round 6: was the TODO-R5 edit applied completely and consistently? (2026-11-29)

| | |
|---|---|
| Target (fixed) | `docs/architecture/revised-design.md` (option B), file sha256 `f59baf52e3c7029e…` (the TODO-R5 result recorded at line 3647, committed as `ca8b422`), focused on §24 and the sections it lists, checked against the rest of the document and `docs/requirements-analysis.md` v1.6 (file sha256 `b04d4f9999b8ca4a…`, UD-25, UD-26) |
| Report file | This file, as in rounds 1–5. Earlier content is preserved unchanged. |
| Write policy | Plan phase only. This review edits only this file. `revised-design.md` and RA change only after the owner approves that documentation edit. No code. |
| Reviewer bias | Claude wrote PC, the synthesis, the round-5 review and the TODO-R5 edit under review, so this round checks Claude's own edit. |
| Numbering | Questions D1… are **round 6** numbers (the /office-hours offer reused its earlier answer). Findings are X-n; ledger records are X1…; Codex findings are OV6-n. |

### Startup and scope record (round 6)

- **Target:** reused from this session (the owner named it for round 5; the bare `/plan-eng-review` followed the round-5 next step "re-run the eng review on the TODO-R5 edit"). Announced at the start.
- **Prerequisite offer:** reused the earlier answers (line 33, line 2448, round-5 record): skip /office-hours. Not re-asked.
- **Cross-project learnings:** on. Applied: doc-edit-stale-wording-in-failure-tables (2026-11-29) to the §10 check below (X-1); plan-reality-receipts-repo-relative and plan-reality-numbers-own-receipt to the receipts; outside-voice-give-found-list-for-new-findings and codex-outside-voice-recommendation-marker to the outside voice.
- **Complexity gate:** trips (8 server modules plus client, shared, config and fixtures; 16 tables [measured: §4]). Resolved by exact prior answers D5 = A and D6 = A (lines 26–27), as carried by rounds 3–5. TODO-R5 added no module or table (columns only).
- **Scope record:** feature answers: D6 = A (line 26); structure: D5 = A + round-2 Q1 + the round-3, round-4 and round-5 scope records; accepted scope: the RA Must scope as delivered in `revised-design.md` §2; pending remedies: none at scope level.
- **Scope Challenge result:** scope accepted as-is → MODE = FULL_REVIEW.

### Scope Challenge (round 6)

- **What already exists:** no code. Three commits (`9388328`, `40d937d`, `ca8b422`), no remote. Both file fingerprints equal the ones recorded at line 3647 [measured: shasum]. All 118 RA IDs appear exactly once in §20 [measured: comm, no difference, no duplicates].
- **Minimum change:** every finding below is a documentation correction or one behavior choice. None adds a feature, module or table.
- **Search:** TODO-R5 added no new architectural pattern. Aside is not installed; no web search was needed.
- **TODOS cross-reference:** `TODOS.md` holds the design-system item and the completed TODO-R3…R5. None blocks this review.
- **Distribution:** documentation only.
- **Findings:** No issues found at scope level.

**Reality rows:**
- REALITY: premise-table finding 8 premises, unverified=1: (1) TODO-R5 applied, fingerprints match line 3647: TRUE [measured: shasum]; (2) 118/118 IDs traced: TRUE [measured: comm]; (3) "every §24 "Where" entry checked against the edited sections" (line 3647): FALSE for OV5-10, which changed the PR fingerprint but not INV-27 (`docs/architecture/revised-design.md:449`; X-3); (4) the §10 row "A known thread fails on every refresh … the coverage line shows "N of M"" (`docs/architecture/revised-design.md:409`): FALSE, §5 makes that run Partial (X-1); (5) "The owner chose the recommended option on every round-5 question (D1–D6)" (`docs/architecture/revised-design.md:1008`): TRUE, answers at lines 3220–3482; (6) "Critical gaps: none remain" (`docs/architecture/revised-design.md:411`): TRUE, no new silent gap found (X-1 is visible as Partial); (7) 16 tables: TRUE [measured: §4]; (8) Slack's `conversations.replies` returns an error for a deleted root: UNVERIFIED (E-1) `docs/architecture/revised-design.md:206`
- REALITY: already-done pass no remote configured; commits `9388328`, `40d937d`, `ca8b422` only; nothing relanded `docs/architecture/plan-review-2026-11-28.md:3647`
- REALITY: surface-check pass TODO-R5 named no new CLI, flag or library surface; the Slack error code for a deleted thread is premise 8 `docs/architecture/revised-design.md:206`
- REALITY: binding-decisions pass the round-5 ledger binds (logged decision, branch `docs/plan-review-rounds-3-4`); no finding below reopens W1–W5 `docs/architecture/plan-review-2026-11-28.md:3220`
- REALITY: numbers pass 118 IDs [measured: comm]; 16 tables [measured: `docs/architecture/revised-design.md:144-161`]; §24's "8 findings … and 9 test gaps" [measured: `docs/architecture/plan-review-2026-11-28.md:3656-3659`] `docs/architecture/revised-design.md:1006`
- REALITY: deferred-asks pass no linked issue `docs/architecture/revised-design.md:5`
- REALITY: pr-count pass documentation-only review, no PR and no remote; publishing needs owner approval (CON-05) `docs/architecture/revised-design.md:59`

### Round 6, Section 1: Architecture

**Design-twice:** not applicable. TODO-R5 adds no module, service or public boundary.

**Findings, most severe first:**

1. **X-1** [CRITICAL] (confidence: 7/10) `docs/architecture/revised-design.md:206` "└ source error / page cap ─► notice + evidence_unavailable ─► Partial", with `:199-202` (known decision threads re-read in full on every run), `:254-257` (only a Ready run moves the cursor) and `:393` "Slack 429/timeout … Partial … the window does not advance". A known decision thread whose root was deleted, or whose channel the bot can no longer read, fails on every refresh. OV5-11's rotation keeps retrying it, so every catch-up ends Partial and the window never advances again: one deleted Slack thread freezes that developer's window for good, and each catch-up re-reads an ever-growing history. Nothing in the window is at stake, since a known thread outside the window's discovery set holds no window content. The §10 row round 5 added (`:409`) says the opposite ("the coverage line shows "N of M""); prior learning applied: doc-edit-stale-wording-in-failure-tables (confidence 8/10, from 2026-11-29). Pre-existing since R2-6/V9; not a critical gap (users see Partial), but a liveness bug in the contracts WP0 freezes. → X1 (D1)
2. **X-2** [INFORMATIONAL] (8/10) `docs/architecture/revised-design.md:152` "on a confirmed or rejected row every outcome, including no suggestion, goes only into the `ai_*` columns and never changes `state` (W-3)", with `:152` "a rejection is kept until the PR head changes or the decision changes materially (UD-23)", `:170` (the Link queue source resurfaces decided links only on a material decision change) and RA SM-2 (`docs/requirements-analysis.md:305`) "not suggested again unless the PR changes or the decision changes materially". W-3 (round 5) closed the only path by which a PR change could resurface a rejection (an AI write to `state`, which INV-03 also forbids), and nothing replaced it. `rejected_at_head_sha` is stored but nothing reads it. → X2 (asked after D1)
3. **X-4** [INFORMATIONAL] (6/10) `docs/architecture/revised-design.md:101-105` "commands → store, rules (SM tables) / queries → store (read-only …) / rules → nothing internal", with `:379` "Item DTOs and commands call the same function (W2)" and `:350` "every item DTO carries `allowedActions[]` … the derived `evidenceState`". Read DTOs are built by `queries/` (the typed review queue, `:102-104`), and `queries/` may import only `store/`, so the read side can't call the `rules/` availability function or the SM tables that `allowedActions` come from; the §3 diagram's `rules/` box (`:83-85`) also lacks evidence availability. Medium confidence, verify this is actually an issue: a read helper inside `commands/` could serve, but §3 gives `commands/` writes only. Pre-existing for `allowedActions` (C10, round 1); W2 adds the availability function. **Factual correction (completes C10 and W2):** the dependency rule adds `queries → rules (pure: SM tables, evidence availability)`; the §3 diagram's `rules/` box lists evidence availability; §14:606's architecture test allows queries → rules and still denies queries → sources.
4. **X-5** [INFORMATIONAL] (6/10) `docs/architecture/revised-design.md:379` "Availability comes from one `rules/` function over every subject the item cites: unavailable if a cited subject has no current observation (OV5-3)". For S-3 (`docs/requirements-analysis.md:591-593`) the impact's unreadable subject is a thread the PR references in a channel that isn't whitelisted. It is never fetched (`:203-204`, allowlist only), so nothing stores that the PR references it, and after a restart the saved view (`:156`) can't tell the item cites it. Medium confidence, verify this is actually an issue: the S-3 golden (§14 OV5-3 row) would expose it. **Factual correction (completes OV5-3):** a PR observation also stores `referenced_threads_json` (channel and thread IDs from permalinks in the title and body; IDs only, never fetched when not allowlisted); an item's cited subjects are: a decision, its thread; a link, the decision's thread and the PR; an impact, the PR, the component files and the PR's referenced threads.

Distribution: no new artifact. Each round-5 path's realistic failure is handled in §10 except X-1 (the run never leaves Partial).

**Dispositions (Section 1):** X-1 accepted as A (X1, D1): a failed known-only thread refresh leaves the run Ready and flags its decision. X-2 accepted as A (X2, D2): a rejected link resurfaces with "⚠ PR changed since this link was rejected", state unchanged. X-4 and X-5: factual corrections completing approved decisions (C10 with W2; OV5-3), so they need no question. All are applied with the round-6 documentation edit.

### Round 6, Section 2: Code quality

All findings are documentation accuracy issues in the TODO-R5 edit. Most severe first:

5. **X-3** [INFORMATIONAL] (8/10) `docs/architecture/revised-design.md:449` INV-27 "compare-and-swap against the exact source observations (thread, PR incl. title and body, component files)" with barrier tests that include no merge, and `:218` stage 3 "PR object (head.sha, title, body, merged, base branch)". OV5-10 put the PR state and base branch into the PR fingerprint (`:153`), and `pr_state` needs open, draft and closed as well as merged. §24's OV5-10 row (`:1028`) lists §4, §14 and §20 but not §5 or §12. **Factual correction (completes OV5-10):** INV-27 reads "PR incl. title, body, state and base branch" and its barrier list adds "a merge during the run"; stage 3's PR object lists "state (open, draft, merged, closed)"; §24's OV5-10 row adds §5 and §12.
6. **X-6** [INFORMATIONAL] (7/10) `docs/architecture/revised-design.md:554` §13.3 changed reading: "quoted messages (new ones tagged "New since confirmed")". After round-5 D4, the earlier reading, flag and notice follow the stored human status, but the message tag still says "confirmed" for a decision marked Unresolved, Not a decision or Superseded, which FR-DL-03 forbids (`docs/requirements-analysis.md:150`). The round-5 applied note (line 3647) left this open for design. → X6 (D3)

Shared-code opportunities: none (no code). Diagrams: §3's `rules/` box is stale (X-4); the §5 run pseudo-code needs X1's known-thread text; no other diagram is stale.

**Dispositions (Section 2):** X-3: factual correction (completes OV5-10). X-6 accepted as A (X6, D3): "New since reviewed" for statuses other than Confirmed. Both are applied with the round-6 documentation edit.

### Round 6, Section 3: Tests

**Framework:** unknown. No code and no test files, and neither CLAUDE.md nor AGENTS.md has a Testing section. §14's layers stay proposals; no framework is proposed here.

**Round-6 answers and corrections against §14** (`[PLANNED]` = a §14 row covers it; `[GAP→ADD]` = required proof of an approved answer or correction, added below):

```
CODE PATHS (proposed)                                       USER FLOWS
[+] pipeline: known-thread refresh (X1, OV5-11)             [+] A known decision's Slack thread is deleted
  ├── [PLANNED ★★★] rotation with a failing thread           ├── [GAP→ADD] the catch-up is Ready and the window moves (X1)
  │                 (§14 OV5-11 row)                         └── [GAP→ADD] the decision shows "Evidence unavailable" (X1)
  ├── [GAP→ADD] known-only failure leaves the run Ready (X1)
  └── [GAP→ADD] a failing window thread still makes it Partial [+] A teammate re-checks a rejected link after a push
[+] queue projection: rejected link after a PR push (X2)       └── [GAP→ADD] warning shown; Confirm/Reject rebinds (X2)
  └── [GAP→ADD] resurfaces with the warning, state kept     [+] A changed reading on an Unresolved decision
[+] commands: installObservation with PR state (X-3)           └── [PLANNED ★★★] heading and flag (§14 W4 row)
  └── [GAP→ADD] a merge during a run discards (INV-27)
[+] queries → rules (X-4)
  └── [GAP→ADD] architecture test allows queries → rules only
[+] PR observation referenced threads (X-5)
  ├── [PLANNED ★★] S-3 before any fetch (§14 OV5-3 row)
  └── [GAP→ADD] S-3 still unavailable after a restart
[+] UI: changed-reading message tag (X6)
  └── [GAP→ADD] "New since reviewed" for non-Confirmed

LLM integration: no prompt, schema or model change in round 6. judge_link eval unchanged (Increment 2) [→EVAL].

COVERAGE: 3/13 paths have a planned test (23%) | Code paths: 2/9 (22%) | User flows: 1/4 (25%)
QUALITY: ★★★:2 ★★:1 | GAPS: 10, all closed by the required proof below (0 E2E; golden, API, component and architecture tests cover them)
```

**Required proof added to §14** (from D1–D3 and the factual corrections; no new policy):

| Behavior | Test | Value |
|---|---|---|
| A known decision thread whose root was deleted fails on every refresh: the automatic catch-up is Ready, the cursor advances, the decision shows "Evidence unavailable" and the coverage line shows "N of M"; a window thread that fails in the same run still makes it Partial | golden (extend §14 OV5-11 row) | protects=X1; fails_when=any known-thread failure makes the run Partial, or a window-thread failure doesn't; why_new=the OV5-11 row checks rotation, not the run status; seam=none; no_claim=Slack's real error for a deleted root (fixture; E-1) |
| Reject a link at head H1; the PR is pushed to H2 and the AI now suggests the pair: the link re-enters the queue with "⚠ PR changed since this link was rejected" and stays `rejected` until someone acts; Reject again updates `rejected_at_head_sha` | golden (extend §14 W-3 row) | protects=X2 (SM-2, INV-03); fails_when=the queue ignores `rejected_at_head_sha` or the AI writes `state`; why_new=the W-3 row covers only the decision-change path; seam=none; no_claim=judge_link quality (fixture) |
| A merge during a run, with an unchanged head, installs a new PR observation and discards that run's cards for the PR (Partial) | golden barrier (extend the §14 barrier row) | protects=X-3 (INV-27, OV5-10); fails_when=the PR fingerprint omits state; why_new=no barrier merges the PR mid-run; seam=none; no_claim=GitHub merge timing (fixture) |
| `queries/` may import `rules/`; `queries/` → `sources/`, `llm/` and `commands/` stay denied | architecture (extend §14:606) | protects=X-4 (C10, W2); fails_when=the read side re-implements availability or allowedActions; why_new=§14:606 doesn't list queries → rules; seam=none; no_claim=none beyond protects |
| S-3 after a restart: the saved view's impact still shows "Evidence unavailable", because the PR observation records the referenced thread | golden (extend §14 OV5-3 row) | protects=X-5 (OV5-3, S-3); fails_when=the reference lives only in memory; why_new=the OV5-3 row never restarts; seam=none; no_claim=none beyond protects |
| A changed reading on an Unresolved decision tags new messages "New since reviewed"; on a Confirmed one, "New since confirmed" | golden + component (extend §14 W4 row) | protects=X6 (FR-DL-03, W4); fails_when=the tag ignores the human status; why_new=the W4 row checks the heading and flag only; seam=none; no_claim=visual layout |

**Tests made obsolete:** none. Every addition extends an existing §14 row.
**Regression rule:** no code exists, so no running behavior is at risk.

**Dispositions (Section 3):** 10 gaps; all are required proof of D1–D3 or factual corrections, so all are accepted with them. No pending test decision.

### Round 6, Section 4: Performance

No new performance issues. X1 = A removes a growth path: under the current text, a permanently failing known thread keeps every run Partial, so each catch-up re-reads an ever-longer window. X-5 adds one small JSON column per PR observation (IDs from the title and body). W-9 (batched availability reads) still applies.

**Dispositions (Section 4):** no findings.

### Round 6: Outside voice (Codex, completed)

Provider: Codex `codex exec`, model gpt-6.2-astra (gstack catalog), read-only sandbox, 5-minute cap, `OUTSIDE_STATUS: completed`. Input: this round's decisions (X1, X2, X6) and corrections X-3…X-5 first, marked "do not repeat", then pointers to the repository files. Codex also wrote the round-2…5 outside findings, so agreement with those counts as one datum.

```
CODEX SAYS (plan review — outside voice):
════════════════════════════════════════════════════════════
1. High — One PR can still freeze the automatic cursor permanently. A PR in the window references a deleted, allowlisted Slack thread. X1 explicitly puts PR-referenced threads in the window discovery set, so the failed read makes the run Partial. The cursor stays put, which makes the same PR a candidate on every retry. Even a quiet repository never recovers. Define how a confirmed deletion completes discovery while the item continues to show "Evidence unavailable." Test two automatic retries with no new activity. docs/architecture/plan-review-2026-11-28.md:3836, docs/architecture/revised-design.md:193, :203, :254
2. High — Reading one revision can authorize a review of another. After a fetch of component head B fails, successfully opening a citation pinned to A updates last_checked_at on B's current observation. The availability rule then enables resolution for an item citing B, although nobody successfully fetched B. The OV5-5 test checks only that the fingerprint stayed at head. Track fetch outcomes against the revision actually requested and test eligibility for both items. docs/architecture/revised-design.md:153, :365, :379, :641
3. High — Link review still accepts Slack evidence that changed while the reviewer was reading. Edit the cited agreement after the link opens. The thread gets a new observation, but the decision version can stay unchanged and the successful fetch leaves the thread available. Both IDs checked by Confirm link still match. Bind link review to the displayed thread observation as well as the decision version and PR observation, as Set status already does. docs/architecture/revised-design.md:150, :354, :355, :380, :451
4. High — A saved catch-up card can resolve a different impact assessment. Two tasks share a PR and component. Task A's saved card pins assessment A. Task B publishes assessment B and moves the shared personal review item to B. Reopening task A can now pair A's evidence with the review item's current expectedVersion. The inherited action request carries no displayed assessment ID, so the version check can pass and mark B reviewed. Require the displayed assessment ID on resolving actions and compare it with current_assessment_id. docs/architecture/revised-design.md:155, :156, :382, docs/architecture/proposal-claude.md:422
5. High — X2 cannot establish which PR observation produced the latest AI judgment. Reject at H1 with a positive judgment, then refresh shared evidence after a push to H2. Evidence retry runs no inference. The schema binds ai_confidence to a decision version but gives it no PR observation binding. The old positive score can therefore resurface the rejection before H2 has been judged. Persist the judged PR observation with the AI result and test the interval between evidence refresh and rescoring. docs/architecture/plan-review-2026-11-28.md:3884, docs/architecture/revised-design.md:152, :348, :379
6. High — Restarting a custom catch-up can silently change its date range. Admission distinguishes the user's since from the automatic window_start. After a restart or mapping change, the continuation instructions restart from window_start. A Friday-only catch-up can consequently fetch from Monday, outside the selected window. With the dates reversed it skips requested history. Restart from the original request's since and test both date orderings. docs/architecture/revised-design.md:184, :208, :212, :276, docs/requirements-analysis.md:222
7. High — A deleted agreement can still count as available evidence. Slack can return a thread successfully after one cited reply has been deleted. The stored message map exposes the missing ID, but eligibility checks only whether the thread fetch succeeded. A reviewer can therefore resolve a decision whose supporting agreement cannot be quoted. Distinguish a changed, readable citation from a missing citation and test deletion of one reply with the root still accessible. docs/architecture/revised-design.md:151, :153, :379, docs/requirements-analysis.md:151, :170
8. Medium — A resumed catch-up can chase an upper bound it never reaches. Every Refresh adds newer slices to the unfinished work, although UD-25 advances the cursor only to the first run's bound. If each interval adds at least one run's page budget, every Refresh remains Partial even after the original window has been fully read. Finish the fixed original window first and leave later activity to the next automatic catch-up. The existing test assumes the tail fits. docs/architecture/revised-design.md:207, :212, :254, :621, docs/requirements-analysis.md:570
9. Medium — W4 gives reviewers a screen with no legal completion for two statuses. Mark A "Not a decision" or "Superseded," then introduce materially different B. The detail directs the reviewer to set B's status, but SM-1 defines only Undo from either earlier status. A client following the frozen state table cannot confirm B while preserving the earlier action. Define the allowed actions for a pending version and verify the save, not just the heading. docs/architecture/revised-design.md:508, :554, :643, :718, docs/requirements-analysis.md:289, :297
10. Medium — The classification DTO cannot represent two PR states the adapter records. A cited field removal in a PR closed unmerged, or merged into a release branch, matches none of the stated classification rules. The card enum offers only open/draft and merged-to-main labels. The release-branch test merely forbids "Affects main," so an empty label passes its stated condition. Specify the classification and label for both cases before freezing the DTO. docs/architecture/revised-design.md:153, :296, :597, docs/architecture/proposal-claude.md:443

Recommendation: Hold the WP0 contract freeze because the proposed APIs can record reviews against evidence the reviewer never saw, and the cursor rules can prevent a finite window from ever completing.

VERDICT: FINDINGS
════════════════════════════════════════════════════════════
```

(Markdown emphasis in Codex's output is dropped here and repeated file names are shortened to `:line`; the chat transcript has it verbatim.)

**Cross-model tension: each finding verified by Claude against the documents.**

| # | Verdict | Evidence | Disposition |
|---|---|---|---|
| OV6-1 | Confirmed (8/10) | X1's accepted scope (line 3893) keeps PR-referenced threads in the window discovery set; a candidate PR stays a candidate while the cursor doesn't move (`revised-design.md:193`, `:254`) | **Behavior choice, reopens X1** → X7 (D4) |
| OV6-2 | Rejected (5/10) | Pinned reads are of immutable commits, and GitHub keeps PR commits, so a pinned read fails only when the repository can't be reached; a later successful read of any revision of the subject is valid evidence that it can. W2 = A (round-5 D2) chose per-subject outcomes on purpose | No change. Known limit recorded here: availability is per subject, not per revision |
| OV6-3 | Confirmed (8/10) | Status route binds `observationId` (`revised-design.md:354`); link route binds `decisionVersionId` and `prObservationId` only (`:355`); INV-29 (`:451`) "a person attests only to evidence they were shown" | **Correction (completes INV-29, OV4-1, OV5-7):** link review also carries `threadObservationId`; a different current thread observation returns `409 CHANGED` |
| OV6-4 | Confirmed (7/10) | `review_item` is per persona × PR × component (`:155`); `last_view_json` pins assessment IDs (`:156`); PC's action route carries no assessment ID (`proposal-claude.md:422`); SM-4's "Updated since your review" assumes `reviewed_assessment_id` is what the person saw | **Correction (restores SM-4's meaning; INV-29's "attests only to evidence they were shown"):** impact actions carry the displayed `assessmentId`; if it differs from `current_assessment_id`, `409 CHANGED` and the card reloads with the current assessment |
| OV6-5 | Confirmed (8/10) | `ai_*` columns bind a decision version only (`:152`); evidence retry runs no inference (`:348`) | **Correction (completes X2):** `pr_link` gains `ai_judged_head_sha`; a rejected link resurfaces only when `ai_judged_head_sha` equals the PR's current head and differs from `rejected_at_head_sha` |
| OV6-6 | Confirmed (8/10) | `:212`, `:276` and `:395` restart from `window_start`, but a custom run's `since` is the requested date (`:185`) | **Correction (restores R2-7 and V-17):** a restarted or discarded continuation starts again from the run's `since` (`window_start` for an automatic run, the requested date for a custom one) |
| OV6-7 | Confirmed (7/10) | A deleted cited reply leaves the thread readable; W2 checks only the thread fetch (`:379`) | **Behavior choice** → covered by X9 (deleted Slack evidence), below |
| OV6-8 | Plausible, low (5/10) | Resumed runs read newer slices up to their own bound (`:211-212`); completion needs the newer slices too. It converges whenever activity between two Refreshes fits within one run's page budget; it doesn't under sustained traffic above that | **Correction (documents the bound, no behavior change):** §10's page-cap recovery reads "eventually covers the window, provided activity between two Refreshes fits within one run's page budget" |
| OV6-9 | Confirmed (7/10) | SM-1 (`requirements-analysis.md:288-297`) defines no transition out of Not a decision or Superseded except Undo, while W4's screen asks for a status on the new reading (`revised-design.md:554`) | **Correction (completes R2-1/V-15; RA unchanged):** a materially newer pending version is a Candidate for SM-1, so Set status on it offers SM-1's Candidate transitions (Confirmed, Unresolved, Not a decision) whatever the earlier version's status; the earlier status stays on its version |
| OV6-10 | Confirmed (8/10) | Classification rules and labels (`:296`) cover open/draft and merged-into-default only; `pr_state` now records closed (OV5-10); the release-branch test only forbids "Affects main" (`:597`) | **Requirement gap** → X8 (asked after X7 and X9) |

**Found while verifying OV6-1 (Claude):**

7. **X-7** [INFORMATIONAL] (7/10) X1's accepted scope (line 3893) shows a failed known thread as "Evidence unavailable", and under V1-C and W2 nothing can be resolved while evidence is unavailable (`revised-design.md:379`). A deleted Slack thread or message never comes back, so its decision (or an impact citing it) can never be resolved and stays in Needs review for good, the trap K-4 removed for omitted patches ("an omitted patch never comes back, so it is not "Evidence unavailable""). OV6-7 is the same case for one deleted reply. → X9 (asked after X7)

**Required proof from the outside-voice corrections** (added to §14 with the round-6 edit; each extends an existing row):

| Behavior | Test | Value |
|---|---|---|
| The cited agreement is edited while a link is open: Confirm link with the old `threadObservationId` returns 409 CHANGED and binds nothing | API (extend §14 OV5-7 row) | protects=OV6-3 (INV-29); fails_when=link review omits the thread observation; why_new=the OV5-7 row changes only the PR; seam=none; no_claim=none beyond protects |
| Two tasks share a PR and component; task B's run moves the review item to assessment B; Confirm from task A's saved card (assessment A) returns 409 CHANGED and the card reloads with B | API + golden (extend §14 R2-8 row) | protects=OV6-4 (SM-4); fails_when=impact actions omit the assessment ID; why_new=the R2-8 row checks the saved view, not actions on it; seam=none; no_claim=none beyond protects |
| Reject at H1 with a positive AI judgment; the PR is pushed to H2 and only evidence is refreshed: the link doesn't resurface until H2 is judged | golden (extend the X2 row) | protects=OV6-5 (X2); fails_when=the resurfacing check ignores which head was judged; why_new=the X2 row judges H2 in the same run; seam=none; no_claim=none beyond protects |
| A Friday-only custom catch-up interrupted by a restart: Retry reads from Friday, not from `window_start`; and the reverse date order | golden (extend §14 R2-7 row) | protects=OV6-6 (R2-7, V-17); fails_when=the restart rule uses `window_start` for custom runs; why_new=the R2-7 row never restarts a custom run; seam=none; no_claim=none beyond protects |
| Mark A "Not a decision", then a material B arrives: Set status on B offers Confirmed, Unresolved and Not a decision; saving Confirmed binds B, and A keeps "Marked not a decision" in history | golden + API (extend §14 W4 row) | protects=OV6-9 (R2-1, V-15); fails_when=allowedActions follow the earlier version's status; why_new=the W4 row checks labels only; seam=none; no_claim=none beyond protects |

OV6-8's correction only states an existing bound, so it needs no new test. Codex's verdict ("hold the WP0 contract freeze") agrees with this review's.

## Decision ledger (round 6)

### X1: What a failed refresh of a known decision thread does to the run (X-1)
Finding: X-1 (CRITICAL, 7/10, `docs/architecture/revised-design.md:206`, with `:199-202`, `:254-257`, `:393`, `:409`); reviewer Claude
Plan baseline: R2-6 and V9 (rounds 2–3): known decision threads are re-read each run within a budget; "known-thread budget used up ─► not Partial" (`:216`); any source error ─► Partial (`:206`). OV5-11 (round 5): rotation by last attempt. INV-22/SM-6: only Ready moves the cursor.
Runtime evidence: no code. Read from the documents: a permanently failing known thread makes every run Partial. Slack's error for a deleted root is unverified (E-1).
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| X1 effect of a failed known-thread refresh | source error ─► Partial; the cursor never moves while it keeps failing | not Partial unless the thread is also in this run's window discovery set; the decision's evidence shows "Evidence unavailable" (W2's `last_failed_at`), and the thread counts as not refreshed in "N of M" | unchanged: every such run is Partial and the window stops | unchanged until E-1 checks Slack's errors |
| Failures of window threads (history scan, discovered threads) | Partial | unchanged | unchanged | unchanged |
| §10 known-thread rows (`:396`, `:409`) | `:409` says "the coverage line shows "N of M"" (inaccurate) | Ready, "N of M", decision flagged | corrected: Partial on every run; the window waits until the thread is readable again | corrected as in B until E-1 |
| OV5-11 rotation, W2 availability, K2 banner copy | approved | unchanged | unchanged | unchanged |
| X2 (rejected link after a PR change) | pending | pending | pending | pending |
Question D1:
D1 — Should one unreadable known Slack thread keep every catch-up Partial?
Project/branch/task: docs/plan-review-rounds-3-4; round-6 check of revised-design.md §5 and §10 after TODO-R5.
ELI10: Every catch-up re-reads the Slack threads behind known decisions, to catch edits and new replies (revised-design.md:199-202). The design treats any Slack read error as "Partial" (:206), and a Partial catch-up never moves your "caught up since" point (:254-257). So if one of those threads is deleted, or the bot loses access to its channel, its re-read fails every time, every catch-up ends Partial, and the window never moves forward again. The §10 row added in round 5 (:409) wrongly says the run just shows "N of M".
Stakes if we pick wrong: one deleted Slack thread freezes a developer's catch-up window for good, and every later catch-up re-reads a growing history under a Partial banner.
Recommendation: A because a known thread outside the window holds nothing the window needs, so its failure belongs on that decision, not on the whole run.
Completeness: A=9/10, B=5/10, C=4/10
Pros / cons:
A) Ready unless in window (recommended)
  ✅ One broken thread no longer stops the window; the run is Ready and the cursor moves on
  ✅ The decision still shows "Evidence unavailable", and the coverage line still counts it as not refreshed
  ❌ A transient failure of a known-only thread waits for the next run instead of marking this one Partial (human: ~30min / CC: ~5min)
B) Keep Partial, fix §10
  ✅ Every Slack read error stays visible as a Partial banner, with one simple rule
  ✅ Only §10's wrong row changes; §5 stays as written
  ❌ One deleted thread keeps every catch-up Partial and the window frozen until someone notices (human: ~15min / CC: ~3min)
C) Check Slack first
  ✅ E-1 shows what Slack returns for a deleted root or a channel the bot left
  ✅ If those errors never happen for known threads, nothing needs to change
  ❌ The freezing rule stays in the contracts WP0 freezes, and E-1 runs only once
Net: A keeps the window moving and reports the broken thread on its decision; B keeps one rule and accepts a frozen window.
Header: Known failure
Options:
A) Ready unless in window (recommended)
A known-thread refresh that fails (error, deleted root, lost access) leaves the run Ready unless the same thread is also in this run's window discovery set (found by the history scan or referenced by a candidate PR); the failure sets `last_failed_at`, so the decision's evidence shows "Evidence unavailable", and the thread counts as not refreshed in "known decision threads refreshed: N of M". Window threads that fail still make the run Partial. Doc edits: §5 stage 2 (the known-thread line and the source-error branch), §10 known-thread rows (`:396`, `:409`), INV-22's golden list. Proof: a known decision thread whose root was deleted fails on every refresh; the automatic catch-up is Ready, the cursor advances, the decision shows "Evidence unavailable" and the coverage line shows "N of M" (golden, extends the §14 OV5-11 row). Risk: low. (human: ~30min / CC: ~5min)
B) Keep Partial, fix §10
Any failed known-thread refresh keeps making the run Partial. §10's row (`:409`) is corrected: the run is Partial every time and the window waits until the thread can be read again (or a facilitator reset clears it). §5 is unchanged. (human: ~15min / CC: ~3min)
C) Check Slack first
Keep §5 as written and correct §10's row as in B. During E-1, observe what `conversations.replies` returns for a deleted root and for a channel the bot has left, then choose A or B.

State: approved
Actual answer: A) Ready unless in window (round-6 D1, answered 2026-11-29)
Accepted scope: A known-thread refresh that fails (error, deleted root, lost access) leaves the run Ready unless the same thread is also in this run's window discovery set (found by the history scan or referenced by a candidate PR); the failure sets `last_failed_at`, so the decision's evidence shows "Evidence unavailable", and the thread counts as not refreshed in "known decision threads refreshed: N of M". Window threads that fail still make the run Partial. OV5-11 rotation, W2 availability and K2's banner copy are unchanged. Doc edits: revised-design.md §5 stage 2 (the known-thread line and the source-error branch), §10 known-thread rows (`:396`, `:409`), INV-22's golden list. Required proof: a known decision thread whose root was deleted fails on every refresh; the automatic catch-up is Ready, the cursor advances, the decision shows "Evidence unavailable" and the coverage line shows "N of M" (golden, extends the §14 OV5-11 row).
History: none

### X2: Whether a rejected link can come back after its PR changes (X-2)
Finding: X-2 (INFORMATIONAL, 8/10, `docs/architecture/revised-design.md:152`, `:170`; `docs/requirements-analysis.md:305`); reviewer Claude
Plan baseline: RA SM-2 (`requirements-analysis.md:305`, UD-23): "Rejected; not suggested again unless the PR changes or the decision changes materially; the rejection stays in review history". V5 (round 3): a decided link re-queues with "Decision changed since this link was decided" when a materially different decision version arrives. W-3 (round 5, applied at `revised-design.md:152`): an AI judgment never changes a decided row's `state`. INV-03: AI never overwrites human state.
Runtime evidence: no code. Read from the documents: the PR-change half of SM-2 has no path; `rejected_at_head_sha` is stored and never read.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| X2 rejected link after its PR changes | no path: W-3 forbids the AI's state write, and the queue resurfaces decided links only on a material decision change | resurfaces with "⚠ PR changed since this link was rejected" when the PR head differs from `rejected_at_head_sha` and the latest AI judgment (in `ai_*`) scores a suggestion; `state` stays rejected until a person acts | never resurfaces; new UD-27 amends SM-2 to "unless the decision changes materially"; `rejected_at_head_sha` dropped | unchanged until WP7 checks the scenarios |
| Decision-change path (V5, OV5-12) | approved | unchanged | unchanged | unchanged |
| W-3 (AI never changes a decided row's state), INV-03 | approved | unchanged | unchanged | unchanged |
| RA SM-2 | as written | unchanged | amended (UD-27) | unchanged |
| X1 (D1 = A) | approved | unchanged | unchanged | unchanged |
| X6 ("New since confirmed" tag) | pending | pending | pending | pending |
Question D2:
D2 — Should a rejected link come back for review when its PR changes?
Project/branch/task: docs/plan-review-rounds-3-4; round-6 check of revised-design.md §4 (`pr_link`) after W-3.
ELI10: Your requirement SM-2 says a rejected link may be suggested again if the PR changes or the decision changes (requirements-analysis.md:305). Round 5 made sure the AI never overwrites a person's Confirm or Reject (revised-design.md:152), which is right, but the only way back after a PR change was the AI flipping the state, so now nothing brings a rejected link back after its PR changes. The decision-change case already has its own path: "Decision changed since this link was decided" (:170).
Stakes if we pick wrong: a link someone rejected stays rejected even after the PR is rewritten to implement the decision, so the team never sees the real connection, against SM-2.
Recommendation: A because it keeps SM-2 as written, reuses the approved decision-change pattern, and leaves the person's rejection in place until someone acts.
Completeness: A=9/10, B=6/10, C=4/10
Pros / cons:
A) Resurface on PR change (recommended)
  ✅ SM-2's "unless the PR changes" works again, without the AI touching a human decision
  ✅ Same pattern and queue path as the approved "Decision changed since this link was decided"
  ❌ One more warning string and one more queue condition to build and test (human: ~45min / CC: ~10min)
B) Only decision changes
  ✅ Simpler: a rejection only ever comes back when the decision itself changes materially
  ✅ Drops the unused `rejected_at_head_sha` column and one queue condition
  ❌ Changes your requirement (new UD-27); a reworked PR stays rejected until someone looks by hand (human: ~30min / CC: ~5min)
C) Check study scenarios first
  ✅ WP7's fixtures show whether any study rejection (e.g. the 5b link) ever sees its PR change
  ✅ If none does, the choice can wait without affecting the study
  ❌ The link contract WP0 freezes keeps a requirement it can't meet
Net: A keeps SM-2 with one more warning; B simplifies by narrowing SM-2.
Header: Rejected link
Options:
A) Resurface on PR change (recommended)
A rejected `pr_link` whose PR head differs from `rejected_at_head_sha`, and whose latest AI judgment (in the `ai_*` columns, on the current decision version and the new head) scores a suggestion, shows "⚠ PR changed since this link was rejected" and re-enters the shared queue. `state` stays `rejected` (W-3, INV-03) until a person acts; Confirm or Reject rebinds `decision_version_id`, and Reject also updates `rejected_at_head_sha`. RA SM-2 is unchanged. Doc edits: §4 `pr_link` note and the queue's Link source, §9 item 9 ("Links follow …"), §13.3 Linked PR row, §14 proof. Proof: reject a link at head H1; the PR is pushed to H2 and the AI now suggests the pair; the link re-enters the queue with the warning and stays rejected until someone confirms or rejects it (golden, extends the §14 W-3 row). (human: ~45min / CC: ~10min)
B) Only decision changes
New UD-27 amends SM-2: a rejected link is not suggested again unless the decision changes materially; a PR change alone never resurfaces it. `rejected_at_head_sha` is dropped from `pr_link`. Doc edits: §4 `pr_link`, §15, RA SM-2, glossary "Reject (link)" and §11.4. (human: ~30min / CC: ~5min)
C) Check study scenarios first
Keep the current text and list X-2 as unresolved. During WP7, check whether any reference-scenario rejection sees its PR change, then choose A or B.

State: approved
Actual answer: A) Resurface on PR change (round-6 D2, answered 2026-11-29)
Accepted scope: A rejected `pr_link` whose PR head differs from `rejected_at_head_sha`, and whose latest AI judgment (in the `ai_*` columns, on the current decision version and the new head) scores a suggestion, shows "⚠ PR changed since this link was rejected" and re-enters the shared queue. `state` stays `rejected` (W-3, INV-03) until a person acts; Confirm or Reject rebinds `decision_version_id`, and Reject also updates `rejected_at_head_sha`. RA SM-2, V5's decision-change path and X1 are unchanged. Doc edits: revised-design.md §4 `pr_link` note and the queue's Link source, §9 item 9 ("Links follow …"), §13.3 Linked PR row, §14 proof. Required proof: reject a link at head H1; the PR is pushed to H2 and the AI now suggests the pair; the link re-enters the queue with the warning and stays rejected until someone confirms or rejects it (golden, extends the §14 W-3 row).
History: none

### X6: The message tag on a changed reading when the status isn't Confirmed (X-6)
Finding: X-6 (INFORMATIONAL, 7/10, `docs/architecture/revised-design.md:554`; `docs/requirements-analysis.md:150`); reviewer Claude
Plan baseline: round-5 D4 = A (W4, accepted scope at line 3425): "The flag and the earlier-reading section follow the stored human status"; "Changed since reviewed — needs review" and "Marked unresolved by <name> · <date>" for statuses other than Confirmed. DR3-6 and §13.3 keep "new ones tagged "New since confirmed"". FR-DL-03: "Confirmed" appears only after a member verifies it.
Runtime evidence: no code. Read from the documents.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| X6 tag on new messages in a changed reading | "New since confirmed" for every human status | "New since confirmed" for Confirmed; "New since reviewed" for Unresolved, Not a decision and Superseded | "New" for every status | unchanged until /plan-design-review |
| W4 flag, heading and notice (round-5 D4) | approved | unchanged | unchanged | unchanged |
| X1, X2 | approved | unchanged | unchanged | unchanged |
Question D3:
D3 — What should new messages be tagged when the earlier status wasn't Confirmed?
Project/branch/task: docs/plan-review-rounds-3-4; round-6 check of revised-design.md §13.3 after round-5 D4.
ELI10: On the changed-reading screen, new Slack messages get a small tag, "New since confirmed" (revised-design.md:554). Your round-5 D4 answer made the flag, heading and notice follow what the person actually chose ("Changed since reviewed", "Marked unresolved by …"), but the tag wasn't covered. So a thread someone marked Unresolved still says its new messages are "New since confirmed", which suggests a confirmation that never happened.
Stakes if we pick wrong: the screen implies a teammate confirmed a decision they only marked Unresolved, the misattribution D4 removed everywhere else.
Recommendation: A because it reuses D4's own "reviewed" wording and leaves the approved Confirmed screen and mockup unchanged.
Completeness: A=9/10, B=8/10, C=4/10
Pros / cons:
A) "New since reviewed" (recommended)
  ✅ Matches D4's "Changed since reviewed", so every label on the screen follows the person's real choice
  ✅ The approved Confirmed screen and mockup keep "New since confirmed" exactly as they are
  ❌ One more string in shared/vocabulary and one more case in the §14 W4 test (human: ~10min / CC: ~2min)
B) Plain "New" everywhere
  ✅ One status-neutral tag that can never misattribute anything
  ✅ No per-status branching for this tag at all
  ❌ Changes the Confirmed screen and mockup copy that design round 3 approved (human: ~10min / CC: ~2min)
C) Leave to /plan-design-review
  ✅ A designer settles it with D4's other new strings in one pass
  ✅ No UI copy decided inside an eng review
  ❌ The misattributing tag stays in the spec WP6 builds from until that review runs
Net: A finishes D4's pattern with one string; B is simpler but touches approved copy.
Header: Message tag
Options:
A) "New since reviewed" (recommended)
New messages in a changed reading are tagged "New since confirmed" when the human status is Confirmed, and "New since reviewed" for Unresolved, Not a decision or Superseded. Doc edits: §13.3 changed-reading row; DR3-6 note. Proof: extend the §14 W4 row: the Unresolved case tags new messages "New since reviewed". (human: ~10min / CC: ~2min)
B) Plain "New" everywhere
New messages in a changed reading are tagged "New" for every human status, including Confirmed. Doc edits: §13.3 changed-reading row, the mockups table note for `decisions-changed-reading.png` (the text overrides the image's tag). Proof: extend the §14 W4 row. (human: ~10min / CC: ~2min)
C) Leave to /plan-design-review
Keep the current text and record the tag as an open item for the next /plan-design-review. No copy change now.

State: approved
Actual answer: A) "New since reviewed" (round-6 D3, answered 2026-11-29)
Accepted scope: New messages in a changed reading are tagged "New since confirmed" when the human status is Confirmed, and "New since reviewed" for Unresolved, Not a decision or Superseded. W4's flag, heading and notice, X1 and X2 are unchanged. Doc edits: revised-design.md §13.3 changed-reading row; DR3-6 note. Required proof: extend the §14 W4 row: the Unresolved case tags new messages "New since reviewed".
History: none

### X7: Whether a deleted Slack thread still blocks the window (OV6-1, reopens X1 for window threads)
Finding: OV6-1 (High per Codex; Claude 8/10, `docs/architecture/revised-design.md:193`, `:203`, `:254`; X1's accepted scope); reviewer Codex, verified by Claude
Plan baseline: X1 (round-6 D1 = A): a failed known-only thread leaves the run Ready; "Window threads that fail still make the run Partial", where the window discovery set includes threads referenced by a candidate PR. UD-21 (round 3): only positive evidence marks a mapping outdated ("path missing at head").
Runtime evidence: no code. A PR in the window that links a deleted allowlisted thread fails that read on every run; the run stays Partial, the cursor stays, and the PR stays a candidate. Slack's exact error for a deleted root is unverified (E-1).
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| X7 a "not found" read of a thread in the window discovery set | Partial (X1) | the read counts as complete: not Partial; the window can advance | unchanged (Partial) | unchanged until E-1 records Slack's responses | unchanged, listed unresolved |
| Other window-thread errors (timeout, 5xx, 429, lost access) | Partial | unchanged | unchanged | unchanged | unchanged |
| Known-only thread failures (X1) | Ready | unchanged | unchanged | unchanged | unchanged |
| X9 (items citing deleted Slack evidence) | pending | pending | pending | pending | pending |
| X8 (closed and release-branch PR labels) | pending | pending | pending | pending | pending |
Question D4:
D4 — Should a Slack thread that was deleted stop blocking the catch-up window? (Codex finding 1)
Project/branch/task: docs/plan-review-rounds-3-4; round-6 outside voice, finding OV6-1 on your D1 answer (revised-design.md §5).
ELI10: Your D1 answer stopped broken known threads from blocking the window, but kept one case: a thread that belongs to this window, such as one a PR links to. If that linked thread was deleted in Slack, every read fails, every catch-up ends Partial, and the PR stays "new" because the window never moves, so it never recovers. Slack answers "not found" for a deleted thread, which proves it's gone rather than a temporary outage, the same idea as "path missing at head" for mappings (UD-21).
Stakes if we pick wrong: a PR description that links a since-deleted Slack thread freezes that developer's catch-up window for good.
Recommendation: A because a confirmed deletion leaves nothing to read, and real outages still mark the run Partial.
Completeness: A=9/10, B=4/10, C=5/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ A deleted linked thread no longer freezes the window; the run is Ready and the cursor moves on
  ✅ Real outages (timeouts, 5xx, rate limits, lost access) still make the run Partial, so nothing unread is skipped
  ❌ The Slack adapter must tell "not found" apart from other errors, which E-1 should confirm (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ One rule for every failure of a window thread: the run is Partial
  ✅ No dependence on Slack's specific error codes
  ❌ A PR that links a deleted thread keeps every catch-up Partial and the window frozen
C) Investigate before choosing
  ✅ E-1 shows exactly what Slack returns for a deleted root and a deleted reply
  ✅ The rule can then name the exact error codes
  ❌ The freezing rule stays in the contracts WP0 freezes until E-1 runs
D) Defer this proposed change only
  ✅ Keeps this review moving; the gap is listed as unresolved
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP1 builds the Slack adapter
Net: A treats a confirmed deletion as finished reading; B keeps one rule and accepts a frozen window.
Header: Deleted thread
Options:
A) Apply this change (recommended)
A Slack "not found" response for a thread (its root was deleted) is positive evidence that it is gone: the read counts as complete, so it never makes a run Partial, even for a thread in the window discovery set, and the window can advance. Timeouts, 5xx, 429 and access errors on window threads still make the run Partial (X1 unchanged for them). How items citing a deleted thread look, and whether they can be resolved, is decided separately (X9). Doc edits: §5 stage 2 source-error branch, §10 Slack rows. Proof: a candidate PR links an allowlisted thread whose root was deleted; two automatic catch-ups with no other activity are both Ready and the cursor advances (golden, extends the X1 row); E-1 records Slack's error code. (human: ~30min / CC: ~5min)
B) Keep this row's current value
X1 stays as approved: any failure of a window thread, including a deletion, makes the run Partial.
C) Investigate before choosing
Keep X1 as approved. During E-1, record what `conversations.replies` returns for a deleted root and for a deleted reply, then choose A or B. No other rule changes.
D) Defer this proposed change only
Keep X1 as approved and list OV6-1 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-6 D4, answered 2026-11-29)
Accepted scope: A Slack "not found" response for a thread (its root was deleted) is positive evidence that it is gone: the read counts as complete, so it never makes a run Partial, even for a thread in the window discovery set, and the window can advance. Timeouts, 5xx, 429 and access errors on window threads still make the run Partial (X1 unchanged for them). X9 (how items citing a deleted thread look) stays pending. Doc edits: revised-design.md §5 stage 2 source-error branch, §10 Slack rows. Required proof: a candidate PR links an allowlisted thread whose root was deleted; two automatic catch-ups with no other activity are both Ready and the cursor advances (golden, extends the X1 row); E-1 records Slack's error code.
History: reopens X1 (round-6 D1 = A) for window threads. Reason: a concrete risk X1's options didn't cover; its accepted scope keeps window threads Partial on any failure, and a PR that links a deleted thread keeps that thread in the window on every run. X1's known-only rule is not reopened.

### X9: What items show when their Slack evidence was deleted (X-7, OV6-7)
Finding: X-7 (INFORMATIONAL, 7/10, X1's accepted scope; `docs/architecture/revised-design.md:379`); reviewer Claude. Includes OV6-7 (High per Codex; Claude 7/10: a cited reply deleted from a readable thread).
Plan baseline: X1 (D1 = A): a failed known thread shows "Evidence unavailable" on its decision. W2 and V1-C (`revised-design.md:379`): nothing resolves while evidence is unavailable. X7 (D4 = A): a Slack "not found" is positive evidence of deletion. K-4 (round 4): "an omitted patch never comes back, so it is not "Evidence unavailable""; the item stays resolvable. UD-21: only positive evidence changes a mapping's status.
Runtime evidence: no code. Read from the documents: a deleted thread's decision (and any impact citing the thread) can never be resolved; a deleted cited reply leaves the thread available and only flags "Changed since analysis".
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| X9 item citing a deleted thread | "Evidence unavailable"; nothing resolves, forever | the evidence row shows "Deleted in Slack"; the deleted source no longer counts toward availability, so the item stays resolvable from its stored summary and digests | unchanged; leaves the queue only through a facilitator reset | unchanged until E-1 shows how Slack reports deletions |
| Cited reply deleted from a readable thread (OV6-7) | thread available; "Changed since analysis" only | "Deleted in Slack" beside that quote, plus "Changed since analysis" as today; resolvable | unchanged | unchanged until E-1 |
| How a deletion is recorded | not recorded | `source_observation.deleted_at` for a thread Slack reports deleted; a missing cited message is derived from `message_digests_json` | not recorded | not recorded |
| Other fetch failures | "Evidence unavailable" | unchanged | unchanged | unchanged |
| RA FR-RV-06 | as written | unchanged (a deletion is positive evidence, as UD-21 and K-4) | unchanged | unchanged |
| X7 run status (D4 = A), X1 | approved | unchanged | unchanged | unchanged |
| X8 (closed and release-branch PR labels) | pending | pending | pending | pending |
Question D5:
D5 — What should a decision show when its Slack thread was deleted?
Project/branch/task: docs/plan-review-rounds-3-4; round-6 follow-up to your D1 and D4 answers (revised-design.md §9 item 9).
ELI10: When a Slack thread behind a decision fails to load, CAAC marks its evidence "unavailable", and nothing can be confirmed or set while evidence is unavailable (revised-design.md:379). A deleted thread never comes back, so that decision, and any impact citing the thread, would sit in Needs review forever with every button disabled. Round 4 fixed the same trap for PRs whose patch GitHub omits: since it never comes back, it shows "Impact uncertain" instead and stays resolvable (K-4). Codex also found the smaller case: one cited reply deleted while the thread still loads.
Stakes if we pick wrong: decisions whose Slack thread was deleted pile up in every teammate's queue with every action disabled, and nobody can clear them.
Recommendation: A because it applies the approved K-4 and UD-21 principle: a confirmed deletion is a fact to show, not an outage to wait out.
Completeness: A=9/10, B=5/10, C=5/10
Pros / cons:
A) Resolvable, "Deleted in Slack" (recommended)
  ✅ Teammates can still set a status on the decision, using the stored summary and the deletion notice
  ✅ Same rule as K-4's omitted patch and UD-21's "path missing", so there's one principle for permanent absence
  ❌ One new label, one new column and a §14 case (human: ~45min / CC: ~10min)
B) Keep "Evidence unavailable"
  ✅ No new label or column; FR-RV-06's "stays unresolved" applies literally
  ✅ Deleted evidence can never be confirmed by mistake
  ❌ Those decisions and impacts stay stuck in Needs review until a facilitator reset (human: ~10min / CC: ~2min)
C) Check Slack first
  ✅ E-1 shows how Slack reports a deleted root and a deleted reply before the rule is written
  ✅ No new label until the behavior is confirmed
  ❌ The stuck-item rule stays in the contracts WP0 freezes until E-1 runs
Net: A keeps deleted-source items resolvable with an honest label; B keeps them blocked.
Header: Deleted source
Options:
A) Resolvable, "Deleted in Slack" (recommended)
When Slack reports a cited thread deleted (X7), `source_observation.deleted_at` records it; when a successful read no longer contains a cited message, that is derived from `message_digests_json`. That evidence row shows "Deleted in Slack" instead of an excerpt, and the deleted source no longer counts toward the item's availability, so the item stays resolvable (as K-4 did for an omitted patch). A deleted cited message also keeps flagging "Changed since analysis", as today. Other failures still give "Evidence unavailable". RA is unchanged: a deletion is positive evidence, as with UD-21's "path missing at head". Doc edits: §4 `source_observation`, §9 item 9, §10 rows, §13.3 evidence panel, `shared/vocabulary`. Proof: a known decision thread is deleted: the decision shows "Deleted in Slack" and Set status works; a cited reply deleted from a readable thread shows "Deleted in Slack" beside its quote and "Changed since analysis" (golden + API). (human: ~45min / CC: ~10min)
B) Keep "Evidence unavailable"
A deleted source keeps its items "Evidence unavailable" with every resolving action disabled; they leave the queue only through a facilitator reset. A deleted reply in a readable thread shows only "Changed since analysis". §10 says so. (human: ~10min / CC: ~2min)
C) Check Slack first
Keep the current text and list X-7 and OV6-7 as unresolved. During E-1, check how Slack reports a deleted root and a deleted reply, then choose A or B.

State: approved
Actual answer: A) Resolvable, "Deleted in Slack" (round-6 D5, answered 2026-11-29)
Accepted scope: When Slack reports a cited thread deleted (X7), `source_observation.deleted_at` records it; when a successful read no longer contains a cited message, that is derived from `message_digests_json`. That evidence row shows "Deleted in Slack" instead of an excerpt, and the deleted source no longer counts toward the item's availability, so the item stays resolvable (as K-4 did for an omitted patch). A deleted cited message also keeps flagging "Changed since analysis", as today. Other failures still give "Evidence unavailable". RA is unchanged: a deletion is positive evidence, as with UD-21's "path missing at head". X7 and X1's rule for other errors are unchanged. Doc edits: revised-design.md §4 `source_observation`, §9 item 9, §10 rows, §13.3 evidence panel, `shared/vocabulary`. Required proof: a known decision thread is deleted: the decision shows "Deleted in Slack" and Set status works; a cited reply deleted from a readable thread shows "Deleted in Slack" beside its quote and "Changed since analysis" (golden + API).
History: partly reopens X1's accepted scope ("the decision's evidence shows "Evidence unavailable"") for the deleted case only. Reason: a deletion never comes back, so under V1-C the item could never be resolved; X1's failure rule for other errors is not reopened.

### X8: Labels and classification for a PR closed unmerged or merged into a release branch (OV6-10)
Finding: OV6-10 (Medium per Codex; Claude 8/10, `docs/architecture/revised-design.md:296`, `:597`, `:153`; `docs/requirements-analysis.md` FR-IE-12); reviewer Codex, verified by Claude
Plan baseline: §6 classification (OVC4, R2-2): Breaking = cited and merged into the default branch; Potentially breaking = cited and open/draft, or uncited ("Impact uncertain"); labels "May affect · PR open/draft" and "Affects main · merged". RA FR-IE-12: two labels only. OV5-10 (round 5): `pr_state` ∈ open, draft, merged, closed, plus `base_ref`.
Runtime evidence: no code. Read from the documents: a PR closed without merging, or merged into a non-default branch, has no label and matches no classification rule.
Comparison grid:
| Choice | Current | A Apply | B Keep | C Investigate | D Defer |
|---|---|---|---|---|---|
| X8 label for a PR closed without merging | none | "Closed · not merged" | none | none until /plan-design-review | none, listed unresolved |
| Label for a merge into a non-default branch | none (the test only forbids "Affects main") | "Merged into <branch> · not main" | none | none until /plan-design-review | none, listed unresolved |
| Classification in those two states | undefined | as for an open PR: cited → Potentially breaking; uncited → "Impact uncertain"; Breaking only for a merge into the default branch | undefined | undefined | undefined |
| RA FR-IE-12 | two labels | amended by new UD-27 | as written | as written | as written |
| X1, X2, X6, X7, X9 | approved | unchanged | unchanged | unchanged | unchanged |
Question D6:
D6 — How should a card label a PR that was closed unmerged or merged into a release branch? (Codex finding 10)
Project/branch/task: docs/plan-review-rounds-3-4; round-6 outside voice, finding OV6-10 on revised-design.md §6 and FR-IE-12.
ELI10: Each impact card says how far a PR has got: "May affect · PR open/draft" or "Affects main · merged" (revised-design.md:296; FR-IE-12). Round 5 started storing every PR state, including closed, but no rule says what a card shows for a PR closed without merging, or merged into a release branch instead of main. The classification rules (Breaking only when merged into main) don't cover them either, so a build lane would show an empty label or guess.
Stakes if we pick wrong: a developer sees a card with no PR-state label or a wrong one, such as a closed PR that still looks like it threatens their code.
Recommendation: A because it covers the two states the adapter already records, stays cautious (never "no impact"), and records the requirement gap as UD-27.
Completeness: A=9/10, B=4/10, C=5/10, D=4/10
Pros / cons:
A) Apply this change (recommended)
  ✅ Every PR state the adapter records gets a clear label: "Closed · not merged" and "Merged into <branch> · not main"
  ✅ Both stay "Potentially breaking" when cited, so nothing is ever shown as safe without evidence
  ❌ One new UD (UD-27 amends FR-IE-12) and two strings to build and test (human: ~30min / CC: ~5min)
B) Keep this row's current value
  ✅ FR-IE-12 keeps its two labels exactly as written
  ✅ No new copy and no requirement amendment
  ❌ Closed and release-branch PRs render with no defined label or classification
C) Investigate before choosing
  ✅ A /plan-design-review can settle the label copy together with the other card states
  ✅ The study scenarios may never include either state
  ❌ WP0 freezes the classification DTO with two undefined states
D) Defer this proposed change only
  ✅ Keeps this review moving; the gap is listed as unresolved
  ✅ Every other approved rule stays as it is
  ❌ Someone must reopen it before WP2 builds the classification rules
Net: A defines the two missing states cautiously; B keeps FR-IE-12 literal and leaves them undefined.
Header: PR state label
Options:
A) Apply this change (recommended)
New UD-27 amends FR-IE-12 with two labels: "Closed · not merged" for a PR closed without merging, and "Merged into <branch> · not main" for a merge into a non-default branch. In both, a cited change is classified Potentially breaking and an uncited one "Impact uncertain", as for an open PR; only a merge into the default branch gives Breaking. The item stays resolvable (for example, Not relevant). Doc edits: §6 classification, §13.3 Catch-up card labels, §15, §20 FR-IE-12, RA FR-IE-12 and §11.4. Proof: a closed-unmerged PR and a release-branch merge each render their label and Potentially breaking (unit + golden, extends the §14 contract-base row). (human: ~30min / CC: ~5min)
B) Keep this row's current value
FR-IE-12 and §6 stay as written; closed and release-branch PRs have no defined label or classification.
C) Investigate before choosing
Keep the current text and record both states as open items for the next /plan-design-review. No other rule changes.
D) Defer this proposed change only
Keep the current text and list OV6-10 as an unresolved decision in the report. No other rule changes.

State: approved
Actual answer: A) Apply this change (round-6 D6, answered 2026-11-29)
Accepted scope: New UD-27 amends FR-IE-12 with two labels: "Closed · not merged" for a PR closed without merging, and "Merged into <branch> · not main" for a merge into a non-default branch. In both, a cited change is classified Potentially breaking and an uncited one "Impact uncertain", as for an open PR; only a merge into the default branch gives Breaking. The item stays resolvable (for example, Not relevant). X1, X2, X6, X7 and X9 are unchanged. Doc edits: revised-design.md §6 classification, §13.3 Catch-up card labels, §15, §20 FR-IE-12; RA FR-IE-12 and §11.4 (v1.7). Required proof: a closed-unmerged PR and a release-branch merge each render their label and Potentially breaking (unit + golden, extends the §14 contract-base row).
History: none

### TODO-R6: Apply the round-6 corrections to revised-design.md and RA v1.7
Finding: all accepted round-6 items: X1, X2, X6, X7, X8, X9 (D1–D6), the factual corrections X-3, X-4, X-5, and the Codex corrections OV6-3, OV6-4, OV6-5, OV6-6, OV6-8 and OV6-9; reviewer Claude (Codex for OV6-n)
Plan baseline: none (new follow-up). `revised-design.md` (file sha256 `f59baf52e3c7029e…`) and RA v1.6 (`b04d4f9999b8ca4a…`) are unchanged by this review.
Runtime evidence: none needed (documents only)
- **What:** edit `revised-design.md` §3 (dependency rule and `rules/` box, X-4), §4 (`pr_link`: X2, OV6-5 `ai_judged_head_sha`; `source_observation`: X-5 `referenced_threads_json`, X9 `deleted_at`; queue Link source, X2), §5 (stage 2: X1, X7, OV6-6; stage 3: X-3; the restart note, OV6-6), §6 (classification, X8), §8 (link route `threadObservationId`, OV6-3; impact action route `assessmentId`, OV6-4), §9 item 9 (X9, X-5 cited subjects, OV6-9 allowed actions, X2), §10 (X1, X7, X9, OV6-6, OV6-8 rows), §12 (INV-22, INV-27, INV-29), §13.1 DR3-6 and §13.3 (X2, X6, X8, X9), §14 (every round-6 required-proof row), §15 (UD-27), §20 (FR-IE-12 and the rows the corrections touch), §24 (X-3) and a new §25 (round-6 table); and RA v1.7: header, FR-IE-12 and §11.4 UD-27. Exactly as the round-6 accepted scopes and correction texts above state.
- **Why:** until then the design, RA and this record disagree again, and WP0 would freeze a window that one deleted Slack thread can stop, a rejection that never resurfaces, link and impact actions on evidence the reviewer never saw, and PR states with no label.
- **Pros:** one consistent source of truth before WP0.
- **Cons:** about 35 edits across two documents plus one careful re-read (human: ~3h / CC: ~30min).
- **Context:** this section lists every edit with file:line receipts. Order: the ledger's accepted scopes (X1, X2, X6, X7, X9, X8), then X-3…X-5, then the Codex table (OV6-n). The test additions are in Section 3's and the outside voice's "Required proof" tables and `~/.gstack/projects/Final_Project/karthikeyank-docs-plan-review-rounds-3-4-eng-review-test-plan-20261129-082610.md`. Afterwards re-run the 118-ID check, the table-column check, and a grep for each correction's old wording, and check every §25 "Where" entry, including §12 (round 5 missed INV-27).
- **Depends on / blocked by:** nothing; it blocks WP0.
Comparison grid:
| Choice | Current | A | B | C |
|---|---|---|---|---|
| Round-6 documentation edit | recorded only in this file | TODO-R6 added to TODOS.md; no edit now | no TODO, no edit | recorded as Implementation Task T1, applied only when the owner says so; no TODOS.md entry |
| X1, X2, X6–X9 accepted scopes and the corrections | approved | unchanged | unchanged | unchanged |
Question D7:
D7 — How should the round-6 corrections reach revised-design.md and the requirements?
Project/branch/task: docs/plan-review-rounds-3-4; round-6 follow-up TODO-R6.
ELI10: You approved six decisions this round (D1–D6), plus about ten corrections from this review and from Codex, but they live only in this review record. revised-design.md and the requirements still say the old things, so a build lane would rebuild the frozen window, the rejected link that never comes back and the unguarded link and impact actions. This choice decides whether that edit is tracked for later, skipped, or made the next step.
Stakes if we pick wrong: WP0 freezes contracts from documents that contradict their own review, or the edit is forgotten after this session.
Recommendation: A because the edit must happen before WP0, and a TODOS.md entry survives session clears, the way TODO-R3…R5 did.
Note: options differ in kind, not coverage — no completeness score.
Pros / cons:
A) Add to TODOS.md (recommended)
  ✅ A durable reminder that survives /clear and new sessions, as TODO-R3…R5 did
  ✅ You can read this record first and schedule the edit (human: ~3h / CC: ~30min when applied)
  ❌ The design stays inconsistent until someone picks the TODO up
B) Skip — not valuable enough
  ✅ No more document churn today
  ✅ This record still holds every decision and correction
  ❌ Builders read two contradicting sources, and the bugs come back
C) Make it the next step
  ✅ The design and RA become consistent before anything else happens
  ✅ Every edit is already specified, so applying it is mechanical
  ❌ Nothing is written to TODOS.md, so a session clear before you apply it loses the reminder
Net: A and C both get the edit done before WP0; A keeps a durable reminder.
Header: Apply edits
Options:
A) Add to TODOS.md (recommended)
Add TODO-R6 to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA now.
B) Skip — not valuable enough
No TODO and no edit. This review record is the only place the round-6 decisions and corrections live.
C) Make it the next step
Record the documentation edit as accepted scope and Implementation Task T1 (P1, blocks WP0). It happens only when you say to apply it; no TODOS.md entry, no code, commit or push.

State: approved
Actual answer: A) Add to TODOS.md (round-6 D7, answered 2026-11-29)
Accepted scope: TODO-R6 added to TODOS.md with What/Why/Pros/Cons/Context/Depends-on as above. No edit to revised-design.md or RA in this review.
History: none

Approval readiness: PASS. Checked X1 (D1 = A), X2 (D2 = A), X6 (D3 = A), X7 (D4 = A), X9 (D5 = A), X8 (D6 = A) and TODO-R6 (D7 = A), all answered 2026-11-29 in this session. The factual corrections X-3, X-4 and X-5 and the Codex corrections OV6-3, OV6-4, OV6-5, OV6-6, OV6-8 and OV6-9 change no approved behavior: each restores or completes an approved requirement or decision (OV5-10/INV-27; C10 with W2; OV5-3/S-3; INV-29/OV4-1/OV5-7; SM-4; X2; R2-7/V-17; a stated bound for K1/W1; R2-1/V-15), as each row states. OV6-2 was rejected with reasons; OV6-7 is answered by X9.

## Round 6 review outputs

### NOT in scope
- **Editing `revised-design.md` and RA.** Tracked as TODO-R6 (D7 = A). Both are unchanged by this review.
- **OV6-2 (availability per revision instead of per subject).** Rejected: pinned commits are immutable and GitHub keeps PR commits, so per-subject outcomes (round-5 D2) only mix reachability evidence; recorded as a known limit.
- **Slack's exact error codes** for a deleted root, a deleted reply and a channel the bot left: E-1 records them (X7 and X9 depend on telling "not found" apart).
- **Implementation and tests.** Plan phase only; the tests are specified, not written.

### What already exists
- `docs/requirements-analysis.md` v1.6, `docs/architecture/revised-design.md` (target), both proposals, the round 1–5 records above and their test plans.
- **Reuse:** X9 reuses K-4's and UD-21's positive-evidence rule; X2 reuses V5's resurfacing path and `rejected_at_head_sha`; X-5 and X9 add columns to `source_observation` (`referenced_threads_json`, `deleted_at`) and OV6-5 one to `pr_link` (`ai_judged_head_sha`); no new table, module or dependency.
- This review changed only this file and `TODOS.md`, plus the test-plan artifact under `~/.gstack/projects/Final_Project/`.

### Diagrams (working plan after round 6)

Slack read outcomes and the run (X1, X7, X9, OV6-6):
```
for each thread read in a catch-up:
  ok                                     ─► install / reuse observation (last_checked_at)
  "not found" (deleted root)             ─► deleted_at; counts as read (X7); items show "Deleted in Slack" and stay resolvable (X9)
  other error (timeout, 5xx, 429, access)
     thread in this run's window set     ─► last_failed_at; run ends Partial; cursor stays
     known-only thread (outside window)  ─► last_failed_at; run can still be Ready; "N of M"; decision "Evidence unavailable" (X1)
restart or discarded continuation        ─► start again from the run's since (window_start, or the custom date) (OV6-6)
```

Rejected link resurfacing (X2, OV6-5):
```
pr_link state = rejected, rejected_at_head_sha = H1
candidate PR scored ─► ai_* written with ai_judged_head_sha = current head
current head ≠ H1 and ai_judged_head_sha = current head and ai_* scores a suggestion
   ─► "⚠ PR changed since this link was rejected"; back in the shared queue; state stays rejected
person Confirms or Rejects (decisionVersionId, threadObservationId, prObservationId) ─► rebinds; Reject sets rejected_at_head_sha
```

Files that need inline diagrams when built: `server/pipeline/slackDiscovery` (read outcomes and run status), `server/rules/availability` (deleted vs unavailable vs expired), `server/queries/reviewQueue` (rejected-link resurfacing).

### Failure modes (new or corrected paths)

| Path | Realistic failure | Handling in the working plan | Test | User sees |
|---|---|---|---|---|
| Known decision thread deleted | every run Partial, window frozen | X1, X7 | golden (extend §14 OV5-11 row) | Ready; "N of M"; "Deleted in Slack" on the decision |
| PR links a deleted thread | every run Partial, window frozen | X7 | golden (extend the X1 row) | Ready; "Deleted in Slack" |
| Decision whose thread was deleted | stuck in Needs review forever | X9 | golden + API | "Deleted in Slack"; Set status works |
| Rejected link, PR reworked | never resurfaces | X2, OV6-5 | golden (extend §14 W-3 row) | "⚠ PR changed since this link was rejected" |
| Cited agreement edited during link review | confirmation on unseen evidence | OV6-3 | API (extend §14 OV5-7 row) | 409 notice, reload |
| Saved card from another task | review recorded on an unseen assessment | OV6-4 | API + golden | 409 notice, card reloads |
| Custom catch-up restarted | reads the wrong date range | OV6-6 | golden (extend §14 R2-7 row) | the requested range |
| PR closed unmerged or merged to a release branch | empty or wrong label | X8 | unit + golden | "Closed · not merged" / "Merged into <branch> · not main" |
| Non-Confirmed status, new reading | no allowed action | OV6-9 | golden + API | Set status offers Confirmed, Unresolved, Not a decision |

**Critical gaps flagged:** 4 in the current `revised-design.md` (silent, no handling, and no test that would catch them): X-2, OV6-3, OV6-4 and OV6-6. All four are closed in the working plan by approved answers or corrections, and they remain in `revised-design.md` until TODO-R6 is applied.

### Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| T1–T4, T6, T7: design edits | `docs/architecture/` (revised-design.md) | — |
| T5: RA v1.7 | `docs/` (requirements-analysis.md) | — |

Lane A: T1 → T2 → T3 → T4 → T6 → T7 (one file, sequential). Lane B: T5 (independent). Launch A + B; merge both. Conflict flag: UD-27 is cited by both T5 and T7 (§15, §20); its text is fixed in X8.

## Implementation Tasks (round 6)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. All are documentation edits (TODO-R6); no code. Effort assumes documentation work at ~5× human/CC.

- [x] **T1 (P1, human: ~1h / CC: ~10min)** — revised-design §5/§10 — Slack read outcomes, deletions and restarts
  - Surfaced by: X-1 (X1, D1), OV6-1 (X7, D4), OV6-6, OV6-8
  - Files: `docs/architecture/revised-design.md` §5 stage 2 and the restart note, §10 Slack and page-cap rows
  - Verify: a known-only failure leaves the run Ready; "not found" counts as read; restarts use the run's `since`; §10 states the page-budget bound
- [x] **T2 (P1, human: ~1h / CC: ~10min)** — revised-design §4/§9/§13.3 — Deleted evidence and cited subjects
  - Surfaced by: X-7 and OV6-7 (X9, D5), X-5
  - Files: `docs/architecture/revised-design.md` §4 `source_observation`, §9 item 9, §13.3 evidence panel
  - Verify: `deleted_at` and `referenced_threads_json` exist; "Deleted in Slack" items stay resolvable; each item type's cited subjects are listed
- [x] **T3 (P1, human: ~1h / CC: ~10min)** — revised-design §4/§8/§9/§12 — Link and impact action guards
  - Surfaced by: X-2 (X2, D2), OV6-5, OV6-3, OV6-4
  - Files: `docs/architecture/revised-design.md` §4 `pr_link` and queue, §8 routes, §9 item 9, §12 INV-29
  - Verify: `ai_judged_head_sha` exists; the resurfacing rule names it; link review carries `threadObservationId`; impact actions carry `assessmentId`
- [x] **T4 (P1, human: ~45min / CC: ~10min)** — revised-design §6/§9/§13 — PR-state labels, message tag and pending-version actions
  - Surfaced by: OV6-10 (X8, D6), X-6 (X6, D3), OV6-9
  - Files: `docs/architecture/revised-design.md` §6 classification, §9 item 9, §13.1 DR3-6, §13.3
  - Verify: "Closed · not merged" and "Merged into <branch> · not main" exist; "New since reviewed" exists; a pending version offers SM-1's Candidate transitions
- [x] **T5 (P1, human: ~20min / CC: ~5min)** — RA v1.7 — Record UD-27
  - Surfaced by: X8 (D6)
  - Files: `docs/requirements-analysis.md` (header, FR-IE-12, §11.4)
  - Verify: header says v1.7; UD-27 cites round-6 D6; FR-IE-12 lists the two new labels
- [x] **T6 (P1, human: ~1h / CC: ~10min)** — revised-design §14 — Add the round-6 required-proof rows
  - Surfaced by: Section 3 (6 rows), the outside-voice proof table (5 rows) and the proofs in X7, X8 and X9
  - Files: `docs/architecture/revised-design.md` §14
  - Verify: every row of the round-6 "Required proof" tables and the X7–X9 proofs appears in §14
- [x] **T7 (P2, human: ~30min / CC: ~5min)** — revised-design §3/§12/§15/§20/§24/§25 — Bookkeeping
  - Surfaced by: X-3, X-4, X8 (UD-27)
  - Files: `docs/architecture/revised-design.md` §3, §12 INV-22/INV-27, §15, §20, §24, new §25
  - Verify: the dependency rule allows queries → rules; INV-27 names PR state; the 118-ID check and table-column check pass; every §25 "Where" entry holds

**Applied 2026-11-29 (TODO-R6, owner: "apply TODO-R6"):** `revised-design.md` file sha256 `a889bfc2c1a1cc32…` (§1, §3–§6, §8–§10, §12–§15, §20–§24; new §25) and `requirements-analysis.md` v1.7 file sha256 `b596f86bbad74de5…` (header, FR-IE-12, §11.4 UD-27). Beyond the T-list: §1's Decisions, Slack discovery and Evidence rows (so §1 agrees with §8–§10), three §10 rows from the round-6 failure-modes table (deleted evidence, a reworked rejected link, a stale view), and §10's "Decision changed while someone confirms" row now names the thread (OV6-3). One reconciliation: X1's required proof said a *deleted* known thread shows "Evidence unavailable", which X7 and X9 (approved after it) change to "Deleted in Slack"; so §14's X1 row uses a failure other than "not found" (for example, lost access), and the deleted case is X9's row. Checks: 118/118 IDs traced with no duplicates; no table column mismatches in either file; a grep for each correction's old wording found none outside the §21–§25 history (the two hits left are the quoted old validation rule in §7 and the mockup description of the Confirmed case in §13); every §25 "Where" entry checked against the edited sections. Not changed: the `shared/vocabulary` strings live in code, which doesn't exist yet; §13.3 lists them. No code, no commit.

**Post-apply correction PA6-1 (2026-11-29, owner: "make the fix and commit"):** a post-edit check found that X7's applied text said "a Slack "not found"" without saying which one (`revised-design.md:153`, `:211`). Slack has thread-level errors (such as `thread_not_found`) and channel-level or access errors (such as `channel_not_found`, `not_in_channel`; from Slack's API documentation, not checked live). Read loosely, a bot removed from a private channel would make the whole channel look deleted: runs Ready, the cursor moving past unread threads, and items resolvable as "Deleted in Slack", with nothing shown to the user. **Factual correction (restores X7's approved scope, whose option text kept "access errors on window threads" Partial):** only a thread- or message-level "not found" is evidence of deletion; channel-level and access errors stay ordinary failures. Applied in §1, §4 `source_observation`, §5 stage 2, §10, §14 (X7 row: a channel the bot can't read stays Partial), §19 E-1 (records the real error codes) and §25's X7 row. `revised-design.md` file sha256 `1afa6998689268…`; RA unchanged (`b596f86bbad74de5…`). Table-column check passes. No full eng review round 7: the owner was advised that further paper rounds have diminishing returns and that E-1 and the §14 goldens should settle the remaining Slack behavior.

**Earlier list reconciled:** round-5 T1–T7 are done (TODO-R5, committed as `ca8b422`).

### Unresolved decisions
None in this review.

### Completion summary
- Step 0: Scope Challenge — scope accepted as-is
- Reality rows: 7/7 applicable rows emitted (`PLAN_REALITY: phase=eng rows=7/7 missing=none unverified=1: verdict=complete`), 1 unverified premise
- Architecture Review: 4 issues found
- Code Quality Review: 2 issues found
- Test Review: diagram produced, 10 gaps identified (all closed by required proof), plus 5 proof rows from the outside voice
- Performance Review: 0 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 1 item proposed to user (added, D7 = A)
- Failure modes: 4 critical gaps flagged (X-2, OV6-3, OV6-4, OV6-6; closed in the working plan)
- Unresolved decisions: 0 in this review
- Outside voice: Codex (gpt-6.2-astra), completed, 10 findings: 6 corrections, 2 decisions (D4, D6), 1 answered by X9 (D5), 1 rejected (OV6-2)
- Parallelization: 2 lanes, 2 parallel / 1 sequential
- Lake Score: 0/6 (D1–D6 were scored; each chosen option was 9/10)

### Suppressed findings (appendix, confidence 3–4)
- (4/10): stage 3's PR object list (`revised-design.md:218`) names "merged" but not "draft"; folded into X-3's correction rather than reported separately.

## Design review round 4: the UI states added by eng rounds 4–6 (2026-11-29)

| | |
|---|---|
| Target (fixed) | `docs/architecture/revised-design.md` (option B) at commit `2d60458`, §13 and the states eng rounds 4–6 added: the K2 banner lines, the K-5 link headline, OV4-7's "Rejected for the earlier reading", W4's "Changed since reviewed" and "Marked … by" readings, X2's "⚠ PR changed since this link was rejected", X6's "New since reviewed", X8's PR-state labels, X9's "Deleted in Slack", expired evidence (OV4-14, W2) and refused saves (OV4-1, OV5-7, OV6-3, OV6-4) |
| Report file | This file, as in design rounds 1 and 3 and every eng round. Approved fixes were applied to `revised-design.md` §13 and §14 as each was answered (resulting file sha256 `f47637ec4776fdd2…`); no code. |
| Numbering | Design questions D1… are **design round 4** numbers. Issues are 1–4 and 6–8 (no Issue 5); options carry the issue number (1A…). Decisions are DR4-1…DR4-6 in §13.1 plus one addition to D9. |

**Startup:** target chosen at the scope gate (B, `revised-design.md`). Focus (D1 = A): all seven passes, limited to the round 4–6 states. Outside design voices: skipped (D2 = B), as in design rounds 1 and 3. No `/office-hours` design doc. Prior learning applied: designer-uses-openai-json-key (the briefs named no pixel sizes). Prior learning design-board-submit-not-received did **not** recur: this time the board's Submit reached the daemon (`feedback.json` preferred B), matching the pick given in chat.

**Pre-review audit:** no `DESIGN.md` (the §13.2 tokens stand in; `/design-consultation` is a TODO). UI scope: Catch-up cards and banner, Decisions & links list and detail, linked PR rows and Link queue items, Review queue, Evidence panel. Two prior design cycles (1/10 → 8/10; 4/10 → 8/10). Recurrence of round 3's finding: eng rounds 4–6 again added states with exact copy but no placement, combination, colour or accessibility rules. `decisions-changed-reading.png` tags "New since confirmed" for every status; the text (X6) wins.

**Step 0:** 5/10. A 10 gives each round 4–6 state a §13.3 row with its place, StatusChip variant, combination order and focus/aria behavior. Biggest gaps: stacked link warnings, the expired state shown as a false error, refused saves with no notice, and a fully deleted thread.

**Mockups (Step 0.5):** 3 images billed and saved (`variants`, 3/3); variant A failed `check` (Confirm outweighed Reject), so the board showed B and C. Picked: variant C (board image B), confirmed in chat. After the passes, one more image was billed (`generate`, 1/1, passed `check`) to match DR4-1, DR4-5 and DR4-6 (D10 = A). A mistaken `iterate --help` probe ran as a real `iterate` and failed before generating (0 saved).

## Approved Mockups

| Screen/Section | Mockup Path | Direction | Notes |
|----------------|-------------|-----------|-------|
| Decisions & links detail, round 4–6 states | /Users/karthikeyank/.gstack/projects/Final_Project/designs/decisions-detail-round4-states-20261129/variant-C-r2.png (copied to `docs/architecture/mockups/decisions-detail-round4-states.png`) | Variant C's dense layout: one quoted-message list with letter avatars → "Marked unresolved by <name>" reading → amber notice → New AI reading · not verified → Set status (nothing selected) → Linked PRs with stacked chips | Regenerated from the approved variant C (D10). Text wins on the list's gray "Confirmed" chips and its channel-ID thread column |

### Design round 4, Pass 1: Information architecture (6/10 → 9/10)
- **Issue 1, RESOLVED (D3 = 1A):** a linked PR row stacks its chips: the earlier-state chip, then "⚠ Decision changed since this link was decided", then "⚠ PR changed since this link was rejected" (DR4-1, same pattern as DR3-1).
- **Issue 2, RESOLVED (D4 = 2A):** a fully deleted thread replaces the quoted messages with "This Slack thread was deleted. CAAC keeps only the stored readings below."; a single deleted reply keeps its "Deleted in Slack" slot (DR4-2).
- **Re-rate:** 9/10. Every new element has a place and an order; one point held until a mockup shows them (D10 later supplied it for DR4-1).

### Design round 4, Pass 2: Interaction states (6/10 → 9/10)
- **Issue 3, RESOLVED (D5 = 3A):** expired evidence re-fetches as soon as the item is shown; meanwhile "Checking evidence…" (`aria-busy`); only a failed fetch shows "Evidence unavailable: retry first"; lists never show an expired state; the server rule (OV4-14) is unchanged (DR4-3; §9 item 9 and §13.3 updated).
- **Issue 4, RESOLVED (D6 = 4A):** a refused link or impact save reloads in place and shows DR3-5's amber notice with focus on it, worded by cause (DR4-4; §10 and §13.3 updated).
- **Re-rate:** 9/10.

### Design round 4, Pass 3: Journey (7/10 → 9/10)

Storyboard steps 10–12 added to §13.1 (restating approved behavior; no question):

| Step | User does | User feels | Plan specifies? |
|---|---|---|---|
| 10 | Opens a rejected link that came back after its PR was reworked | "Why is this back?" | Yes: DR4-1's stacked chips name each reason |
| 11 | Opens a decision whose Slack thread was deleted | Unsure what to trust | Yes: DR4-2 says only stored readings remain |
| 12a | Returns to the queue after a break | Expects things as left | Yes: DR4-3 re-checks quietly, no false error |
| 12b | A save is refused because something changed | Surprise | Yes: DR4-4 says what changed and moves focus |

Time horizons: 5 seconds, the warning chip and notice read at a glance; 5 minutes, every item stays resolvable; long term, "Evidence unavailable" stays trustworthy because it only appears for real failures. No issues.

### Design round 4, Pass 4: Generic-UI risk (9/10 → 9/10)
Classifier: OPERATE (app UI). Hard rejections: none. Litmus: brand visible YES (`</>` CAAC); one visual anchor YES (selected row and detail header); scannable by headings YES; one job per section YES; cards necessary N/A (list + detail layout, bordered rows only); motion N/A (only DR4-3's spinner); premium without shadows YES. IBM Plex Sans is allowed for UI on an Operate surface. No issues. Theming browser surfaces (selection colour, scrollbars) is app-wide and left to `/design-consultation`.

### Design round 4, Pass 5: Design system (6/10 → 9/10)
- **Issue 6, RESOLVED (D7 = 6A):** amber means "act": only the three warning families are `--warn`; history and facts are neutral chips; "New since …" is an `--accent` outline tag; `--danger` never marks a person's decision (DR4-5; variants and Lucide icons listed in §13.2).
- **Issue 7, RESOLVED (D8 = 7A):** beside a PR closed without merging or merged outside the default branch, the classification chip keeps its text but renders neutral (DR4-6).
- **Re-rate:** 9/10. The remaining point is the missing `DESIGN.md` (TODO: `/design-consultation`).

### Design round 4, Pass 6: Responsive and accessibility (7/10 → 9/10)
Desktop only at 1280px or wider (NFR-US-04, unchanged); the stacked chips fit the 40% detail panel.
- **Restated (no question):** stacked chips are read in their visual order (now D9 item 5); DR4-4 moves focus to its notice.
- **Issue 8, RESOLVED (D9 = 8A):** a failed DR4-3 re-check is announced in D9's polite live region ("Couldn't check the evidence. Retry evidence is available."); a successful one is silent (D9 item 4 extended; §14 D9 row extended).
- **Re-rate:** 9/10. Full screen-reader testing stays a Should.

### Design round 4, Pass 7: Unresolved decisions
None new. Restated: `decisions-changed-reading.png`'s "New since confirmed" tag (text wins, X6); the regenerated round-4 mockup's two remaining differences (text wins). Post-pass: the mockup was regenerated (D10 = A).

### Design round 4: NOT in scope
- Theming browser surfaces (selection colour, caret, scrollbars) and any other app-wide token work: the existing `/design-consultation` TODO.
- Screens and states eng rounds 4–6 didn't touch.
- Visual QA of built screens: `/design-review` after implementation.

### Design round 4: What already exists
- §13.2 tokens and components (`StatusChip`, `FilterChips`, `SegmentedControl`), DR3-1's stacked Status cell (reused by DR4-1), DR3-5's 409 notice (reused by DR4-4), DR3-3's single Partial banner, D9's live region (extended by D9 item 4), and the approved round-3 layout A.
- TODOS.md: no new TODO proposed; the `/design-consultation` item already covers the remaining design-system work.

## Design Review Implementation Tasks (round 4)
Synthesized from this review's findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship. The plan text is already updated; these are build tasks for WP6 (client) and WP7 (tests). Effort assumes feature work at ~30× human/CC.

- [ ] **T1 (P1, human: ~3h / CC: ~10min)** — client: link rows and decision detail — Build stacked link chips and the deleted-thread notice
  - Surfaced by: Pass 1 — Issues 1 and 2 (DR4-1, DR4-2)
  - Files: `client/` (Decisions & links detail, Link queue item), `shared/vocabulary`
  - Verify: §14 "Design round 4" row (component + E2E)
- [ ] **T2 (P1, human: ~3h / CC: ~10min)** — client: evidence and saves — Build "Checking evidence…" re-check and DR4-4 refused-save notices
  - Surfaced by: Pass 2 — Issues 3 and 4 (DR4-3, DR4-4)
  - Files: `client/` (Evidence panel, Catch-up card, Review queue detail, Decisions & links detail), `shared/vocabulary`
  - Verify: §14 "Design round 4" row; §14 D9 row for the failure announcement
- [ ] **T3 (P1, human: ~2h / CC: ~5min)** — client: StatusChip — Add DR4-5 variants and DR4-6's neutral classification beside closed PRs
  - Surfaced by: Pass 5 — Issues 6 and 7 (DR4-5, DR4-6)
  - Files: `client/` (`StatusChip`), `shared/vocabulary`
  - Verify: §14 "Design round 4" row; axe colour-contrast check
- [ ] **T4 (P1, human: ~1h / CC: ~3min)** — client: accessibility — Announce failed re-checks and keep chip reading order
  - Surfaced by: Pass 6 — Issue 8 (D9 items 4–5)
  - Files: `client/` (live region, chip stacks)
  - Verify: §14 D9 row (E2E + axe)

_No new tasks from Pass 3, Pass 4 or Pass 7._

## Design Review Completion Summary (round 4)

```
  +====================================================================+
  |         DESIGN PLAN REVIEW — COMPLETION SUMMARY                    |
  +====================================================================+
  | System Audit         | no DESIGN.md (§13.2 tokens); UI scope: 5    |
  |                      | screens' round 4–6 states                   |
  | Step 0               | 5/10; focus: all 7 passes (D1 = A)          |
  | Pass 1  (Info Arch)  | 6/10 → 9/10 after fixes                     |
  | Pass 2  (States)     | 6/10 → 9/10 after fixes                     |
  | Pass 3  (Journey)    | 7/10 → 9/10 after fixes                     |
  | Pass 4  (AI Slop)    | 9/10 → 9/10 after fixes                     |
  | Pass 5  (Design Sys) | 6/10 → 9/10 after fixes                     |
  | Pass 6  (Responsive) | 7/10 → 9/10 after fixes                     |
  | Pass 7  (Decisions)  | 0 new, 0 deferred                           |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (3 items)                           |
  | What already exists  | written                                     |
  | TODOS.md updates     | 0 items proposed                            |
  | Approved Mockups     | 4 generated, 1 approved (regenerated once)  |
  | Decisions made       | 7 added to plan (DR4-1…DR4-6, D9 item 4)    |
  | Decisions deferred   | 0                                           |
  | Overall design score | 6/10 → 9/10                                 |
  +====================================================================+
```

Plan is design-complete. Run /design-review after implementation for visual QA.

### Unresolved Decisions (design round 4)
None.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | Codex `codex exec` (plan-review, host=claude) | Independent 2nd opinion | 5 | completed (latest, eng round 6; rounds 3–5 completed; round 1 unavailable: missing_markers) | round 6: 10 findings; 6 corrections, 2 decisions, 1 answered by a Claude decision (X9), 1 rejected |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 5 | ISSUES OPEN (round 6; every finding dispositioned and applied as TODO-R6 plus PA6-1, commit `2d60458`) | 16 issues, 4 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 3 | CLEAR (current run, design round 4; its review log is written right after this save) | score: 6/10 → 9/10, 7 decisions (DR4-1…DR4-6, D9 item 4) |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:**
  - Eng phase, round 6: Codex completed, 10 findings. Rounds 3–5: completed. Round 1: unavailable (missing_markers), no coverage credited.
  - Design phase, rounds 1, 3 and 4: outside design voices skipped by owner choice (design round 4 D2 = B).
- **CROSS-MODEL:** eng phase only. Claude (host) and Codex (gpt-6.2-astra) agreed in round 6 that the TODO-R5 edit landed with gaps; those corrections are applied. No external model reviewed the design phase.
- **VERDICT:** DESIGN CLEARED (round 4, covering the UI added by eng rounds 4–6). Eng Review is ISSUES OPEN (every finding has an approved disposition and is applied; no clean eng run is recorded). Eng review required.
- **Log note:** the review log for branch `docs/plan-review-rounds-3-4` holds the eng round-5 and round-6 entries and this design round; earlier runs were logged under branches `unknown` and `main`, so their counts come from earlier reports in this file.

NO UNRESOLVED DECISIONS
