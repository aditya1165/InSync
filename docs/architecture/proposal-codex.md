# CAAC architecture proposal

**Recommend a React app and a single Node.js service backed by SQLite on a durable local volume.** Serve the UI and API from the same HTTPS origin. Run catch-up inside a bounded, user-initiated request and stream actual progress stages. Keep shared decisions, personal reviews, and facilitator resets in one transactional database. Live and fixture modes use the same application services and UI.

For one student team, the hard problem is preserving the relationship between a suggestion, its evidence, and the human action taken on it. A single service can keep that relationship consistent across refreshes, edits, reviews, and resets. External latency and Slack coverage are the main risks to validate before implementation.

I reviewed all three assignments, including the ASN‑03 mockups, and used the requirements analysis for the consolidated IDs and recorded decisions. ASN‑03 and the recorded decisions define the release scope. Defaults marked **P** in the analysis remain proposals. The traceability matrix covers all 118 requirement and constraint IDs. [Requirements analysis](../requirements-analysis.md), [ASN‑01](../../Requirements/ASN%20-%2001.pdf), [ASN‑02](../../Requirements/ASN%20-%2002.pdf), [ASN‑03](../../Requirements/ASN%20-%2003.pdf)

## 1. Architecture alternatives

```mermaid
flowchart TB
    subgraph A["A · Single web service"]
        A1[React browser] --> A2[Node HTTPS API and catch-up pipeline]
        A2 --> A3[(SQLite on durable local volume)]
        A2 --> A4[Slack, GitHub, OpenAI or fixtures]
    end
    subgraph B["B · Serverless requests"]
        B1[React static host] --> B2[API and catch-up functions]
        B2 --> B3[(Managed PostgreSQL)]
        B2 --> B4[Slack, GitHub, OpenAI or fixtures]
    end
    subgraph C["C · Web service and durable worker"]
        C1[React browser] --> C2[Node HTTPS API]
        C2 --> C3[(PostgreSQL state and job table)]
        C3 --> C4[Analysis worker]
        C4 --> C3
        C4 --> C5[Slack, GitHub, OpenAI or fixtures]
    end
```

| Criterion | A. Single service and SQLite | B. Serverless and PostgreSQL | C. Web service and durable worker |
|---|---|---|---|
| Requirement coverage | Covers F1–F5, shared and personal reviews, fixtures, reset, and on-demand progress if the host supports the request and storage needs. | Covers the same feature scope if the function runtime supports the required duration and delivers progress through ingress. | Covers the feature scope. Continuing or retrying after the initiating request ends needs approval under FR-IE-09. |
| Component responsibilities | React presents state. One API owns access, orchestration, domain rules, and persistence. | Functions run the same domain modules. A streaming function handles catch-up, and short handlers serve reads and edits. | API owns access and user mutations. Worker executes admitted catch-ups and publishes typed progress and results. |
| System boundaries | One public origin, one application process, and one durable volume. Provider calls stay server-side. | Static UI, function runtime, database, and providers are separate boundaries. Route UI and API through one origin where the host permits it. | Public API and private worker share a database. The worker alone needs model credentials and can own source retrieval for runs. |
| Data flow | Request → source reads → matching and inference → validation → transactional publication → browser. | Same flow inside the catch-up function. Other invocations read committed projections from PostgreSQL. | Request → job insert → worker claim → retrieval and analysis → result commit → browser polls or streams job status. |
| State ownership | SQLite owns durable app state. A bounded process cache holds source payloads and active runs. | PostgreSQL owns durable state plus any coordination needed across invocations. Invocation caches are opportunistic. | PostgreSQL owns durable app and job state. The worker holds raw provider payloads while executing a job. |
| Database design | Relational tables for mappings, suggestion revisions, review state, audit, scenario generation, and usage. | Same domain schema plus cross-invocation leases or locks for duplicate work and database-backed rate limits. | Same domain schema plus jobs, progress, claim leases, attempt counters, and terminal outcomes. A database job table is sufficient for this scale. |
| API contracts | JSON resource APIs, versioned mutations, and a streamed catch-up `POST`. | Same browser contracts if streaming works through the host. Aborted functions need explicit retry semantics. | Catch-up `POST` returns `202` and a job ID. A status endpoint or event stream exposes progress. |
| Concurrency and consistency | Short SQL transactions, unique keys, and revision checks. In-process deduplication avoids overlapping analysis for identical inputs. | Database constraints and coordination must hold across simultaneous invocations. Connection limits and lease expiry become design concerns. | At-least-once job execution requires idempotent commits, expiring claims, and a scenario-generation check before publication. |
| Failure and recovery | A process restart interrupts active work. Committed state survives and an explicit retry can reuse it. | Function termination or proxy buffering can break progress. The database preserves completed writes, while incomplete work depends on user retry. | A worker restart can resume admitted work, subject to a retry policy. A provider call can be charged twice if a worker dies before recording its result. |
| Security | One authorization boundary and one location for secret config. A process compromise can expose both app and provider access. | Permissions can differ by function. More deployments and connections make secret distribution and access review more complex. | Worker credentials can be isolated. Job admission and payloads become additional trust boundaries. |
| Performance | Low local state overhead. Provider calls dominate cold runs. One instance and one SQLite writer constrain scale. | Independent request scaling helps bursts. Cold starts, database connections, and streaming limits add latency. | Worker concurrency can protect API responsiveness. Queue wait adds latency and cannot make a slow provider faster. |
| Testability | One integration harness can exercise adapters, HTTP contracts, transactions, and fixture flows. | The same domain tests apply. Add deployed tests for function deadlines, streaming, concurrency, and network configuration. | Add crash, lease expiry, reset-during-job, replay, and progress delivery tests. |
| Maintainability | Few operational components. Explicit module boundaries support parallel implementation. | Adds hosting-specific deployment and coordination behavior. | Adds a job lifecycle and cross-process contracts that the team has to operate and debug. |
| Implementation complexity | Lowest if a durable, single-instance host is available. | Moderate. Managed storage simplifies durability, while distributed execution adds coordination work. | Highest. The team must build and test the worker lifecycle and its recovery semantics. |

**What could go wrong**

- **A:** An ephemeral volume loses review history on redeploy. A proxy can buffer progress until the response ends. Holding a database transaction open during a provider call can block reviews. Validate the actual host, keep every transaction short, and back up and restore the database using a supported SQLite mechanism. SQLite WAL allows concurrent readers and one writer and requires a compatible same-host filesystem. [SQLite WAL documentation](https://sqlite.org/wal.html)
- **B:** A cold invocation or hard runtime cutoff can interrupt the main interaction. Two functions can independently pay for the same analysis before either commits. Database-backed coordination can address duplicate work, while streaming and runtime limits require a deployed test.
- **C:** A job can finish after a facilitator reset and repopulate the study with old suggestions. An expired lease can produce two attempts, and a long queue can make progress appear stalled. Generation checks protect committed state, while attempt limits and budget reservations bound the cost of duplicate execution.

Use **A** for the release. If the host lacks a suitable durable volume, keep the single-service topology and use managed PostgreSQL. Consider a durable worker if the host interrupts otherwise viable requests and the owner approves continuing work after disconnect. A worker alone would deliver little benefit if the latency comes from provider rate limits or slow inference.

## 2. Recommended components and boundaries

```mermaid
flowchart LR
    B[React browser] -->|Same-origin HTTPS| H[HTTP API and session gate]
    subgraph S["One Node.js service"]
        H --> C[Catch-up orchestrator]
        H --> M[Tasks and dependency mappings]
        H --> R[Decision and review commands]
        H --> F[Facilitator controls]
        M --> A[Source adapters]
        C --> M
        C --> A
        C --> P[Matching and evidence rules]
        P --> G[Model gateway]
        R --> A
        C --> D[Transactional persistence]
        M --> D
        R --> D
        F --> D
    end
    A -->|Read only| SL[Slack sandbox]
    A -->|Read only| GH[GitHub demo-target repository]
    G -->|Redacted excerpts and evidence IDs| O[OpenAI]
    A --> FX[Bundled scenario fixtures]
    G --> FX
    D --> DB[(SQLite)]
```

- **HTTP and session gate.** Checks the shared access code, binds the chosen roster persona to a server-authorized session, and enforces a separate facilitator capability. Attribution identifies the selected persona. UD-7 makes that a role-play identity.
- **Tasks and mappings.** GitHub owns issue assignment and task content. CAAC owns task-to-component links, component paths, normalized endpoint dependencies, mapping versions, and verification. One task can use several components, and one component can use several endpoints.
- **Source adapters.** Return typed issues, PR snapshots, pinned file contents, Slack threads and evidence availability. Server configuration selects the workspace, channels, repository, and roster. Provider URLs come from validated source locators. The adapters expose only the reads needed by the application.
- **Catch-up and evidence rules.** The orchestrator fixes a task, window, persona, mode, and scenario generation at request start. It filters noise, ranks candidates, invokes the model when needed, and publishes validated suggestions. The evidence rules own endpoint matching, citation checks, confidence signals, and fallback labels.
- **Review and facilitator commands.** Review commands own typed state transitions, history, staleness, and undo. Facilitator commands choose the source and model adapters and atomically restore the scenario baseline. React renders state supplied by the server, including allowed actions and evidence availability.

### Retrieval, grounding, and confidence

1. **Retrieve the window.** Capture a server-side upper bound at run start. Fetch assigned issues, eligible PR activity, and whitelisted Slack activity with bounded pagination. Use recent thread roots and explicitly referenced or already-known older threads where the approved policy permits that context. Record incomplete coverage per source. Slack channel history and thread replies are separate reads, so finding recent replies in previously unseen older threads needs a live spike and a coverage decision. GitHub’s changed-files endpoint is paginated and capped. An omitted or truncated patch is missing evidence. [Slack channel history](https://docs.slack.dev/reference/methods/conversations.history/), [Slack thread replies](https://docs.slack.dev/reference/methods/conversations.replies/), [GitHub PR files](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files)
2. **Match changes to endpoints.** Use a small, explicit API contract in the demo-target repository, pending the proof of concept. Compare the contract at the PR’s pinned base and head. Match normalized method and path, then identify response-field removals and additions, or path and method changes. Describe a removal plus addition as a possible rename unless the evidence supports that relationship. Use PR metadata and mapped paths as fallback signals. Semantic similarity alone gives “Relevance uncertain.”
3. **Ground component impact.** Read only mapped component files at a captured default-branch commit. An exact identifier occurrence supplies a line citation. A field-use claim also needs code context showing a read, such as property access or destructuring. A comment, string mention, indirect access, or missing reference can leave “Impact uncertain.” Render factual claims from validated records and use the model to explain their meaning in context. Limit recommendations to advisory actions with supported links.
4. **Extract and link decisions.** Give the model the immediate redacted thread and approved evidence IDs. Anchor each candidate to its proposal or agreement evidence and assign a persistent `DEC-*` ID. Prefer a resolvable explicit ID or permalink in the PR for **High** confidence. Propose **Medium** for endpoint overlap plus independent corroboration, and **Low** for weaker plausible matches. Timing can corroborate a match in either direction. A bare mention with contradictory context needs review. The S‑1 explicit reference and S‑2 low-confidence match are calibration cases. Decision status, PR link status, and impact review remain independent, so an association with an unresolved discussion cannot imply a final team decision.
5. **Publish evidence with limitations.** Persist validated derived records and source locators. Rehydrate short, redacted quotes and code excerpts from the source or a bounded in-memory cache. A changed source revision is indicated as changed evidence. For a provider outage or invalid model response, show the usable data, its freshness, and the relevant uncertainty label. The all-updates view gives a source-linked, non-AI fallback and identifies unavailable sources.

### State and database design

| Durable records | Identity and ownership |
|---|---|
| `components`, `component_files`, `component_endpoints`, `task_components` | Shared CAAC configuration and dependency state. Mapping changes increment the relevant version. Verification refers to the version actually inspected. A confirmed missing path invalidates verification. A provider authorization failure makes availability uncertain. |
| `decisions`, `decision_revisions` | Stable decision ID with a Slack thread and evidence anchor. Inferred status and its evidence revision are separate from the attributed human status and the revision reviewed. Multiple decisions per thread are supported. |
| `decision_pr_links`, `link_revisions` | One shared record per decision and PR pair. Store evidence revisions and the PR head at rejection. Repeat refreshes preserve that rejection until the PR changes. A closed-unmerged PR or a superseded decision makes a confirmed link stale. |
| `impacts`, `impact_revisions`, `impact_reviews` | One logical impact per PR and component, with immutable assessment revisions. Personal review is keyed by persona and logical impact. A changed assessment reopens affected reviews against the new revision and keeps prior outcomes in history. |
| `evidence_refs`, `audit_events` | Evidence references identify the provider, stable source locator, expected revision or digest, and line range where applicable. Audit records include actor, time, before and after, and the revision affected. Raw Slack text, patches, and file bodies stay out of both tables. |
| `catch_up_watermarks`, `scenario_state` | Per persona and task, keep the last displayed catch-up time and the last fully covered automatic window separately. A scenario generation identifies the currently active mode, variant, and baseline. |
| `sessions`, `request_receipts`, `model_usage` | Operational state holds session metadata, mutation idempotency keys or receipts, and token, timing, and spend accounting. Daily model limits and access protection survive a study reset. This is a proposed clarification to the persistence and reset boundaries. |

The impact cache key includes the PR base/head inputs, the mapped file blob set, mapping version, and analysis-rule or prompt version. Include any additional inputs that can change the assessment. A PR can move from open to merged without changing its head, so lifecycle display is refreshed separately. Use “Affects main — merged” only when the evidence supports the effect and the change reached the default branch. For open or draft PRs use “May affect.” An unrelated commit that leaves the mapped blobs unchanged can reuse an assessment with its original pinned citation.

### Browser API

| Contract | Behavior |
|---|---|
| `POST /api/access`, `GET /api/personas`, `POST /api/session/persona` | Validate access, expose the roster to admitted sessions, and bind the persona server-side. A persona change rotates the session. |
| `GET /api/tasks`, `GET /api/mappings`, `POST /api/mappings`, `PATCH` or `DELETE /api/mappings/{id}`, `POST /api/mappings/{id}/verify` | List assigned issues and dependency state. Create, edit, remove, and verify mappings with version checks and audit. An explicit verify action checks paths at a pinned ref. |
| `POST /api/catch-ups`, `POST /api/impacts/{id}/explain` | Accept a task and optional bounded window, or an authorized impact reference. Stream typed progress and a terminal result with a run ID, timestamps, coverage, and status `ready`, `partial`, or `failed`. The request owns the work. |
| `GET /api/updates`, `GET /api/decisions`, `GET /api/review` | Return the non-AI source list, shared decision and link state, and the persona’s queue with counts and history. List reads make zero model calls. |
| `GET /api/evidence/{id}`, `POST /api/evidence/{id}/retry` | Resolve a stored, authorized evidence reference using the configured adapter. Return availability, a bounded excerpt where possible, and the validated original link. Retry fetches evidence without triggering inference. |
| `POST /api/review/{id}/actions` | Accept the action, item version, expected assessment or evidence revision, and idempotency key. The service derives the actor and scope from the session. This covers verification, rejection, snooze, reopen, and undo. |
| `POST /api/facilitator/access`, `POST /api/facilitator/reset` | Require the separate facilitator capability. A reset takes the target mode and variant, validates the bundle, and makes a new baseline active atomically. |

Mutations return the committed projection and version. Use `409` for a changed revision or generation and `429` for throttling. Expected provider failures are represented in the result with their coverage and retry state. Use one stable error envelope for request failures.

## 3. Important sequences

### Task catch-up, including partial failure

```mermaid
sequenceDiagram
    actor User
    participant UI as React
    participant API as Catch-up service
    participant Src as Slack and GitHub adapters
    participant AI as Rules and model gateway
    participant DB as SQLite

    User->>UI: Select task or refresh
    UI->>API: POST catch-up with task and optional window
    API->>DB: Resolve persona, generation, mappings and window
    API-->>UI: Fetching sources
    API->>Src: Fetch bounded window and pin relevant revisions
    Src-->>API: Source results and coverage
    API-->>UI: Matching components
    API->>DB: Read reusable assessments and prior outcomes
    opt New inputs with sufficient evidence
        API-->>UI: Drafting impact
        API->>AI: Evaluate validated facts and redacted excerpts
        AI-->>API: Validated suggestions or structured failure
    end
    API->>DB: Check generation and versions, publish derived results
    alt Covered automatic window
        DB-->>API: Commit results and coverage cursor
        API-->>UI: Ready with freshness and source links
    else Incomplete coverage or analysis
        DB-->>API: Commit usable results and keep coverage cursor
        API-->>UI: Partial with affected sources, fallback and retry
    end
```

A first automatic run uses the proposed 14-day lookback. Preserve the first lower bound across interrupted attempts. Ready or Partial updates the displayed catch-up time per SM‑6. Only a fully covered automatic run advances the default window. A custom range leaves that cursor alone. This prevents a Slack outage, missing pages, or an analysis failure from skipping unseen work. Queue items remain available outside the catch-up window.

### Review, concurrent edit, and undo

```mermaid
sequenceDiagram
    actor User
    participant UI as React
    participant R as Review service
    participant E as Evidence adapter
    participant DB as SQLite

    User->>UI: Open evidence and select a review action
    UI->>R: Action with item version, evidence revision and request key
    opt Availability needs revalidation
        R->>E: Resolve the authorized evidence reference
        E-->>R: Current availability and revision
    end
    R->>DB: Check generation, versions and legal transition
    alt Current and permitted
        DB-->>R: Commit state, audit event and receipt together
        R-->>UI: Show outcome and attribution
    else Stale or unavailable
        R-->>UI: Show updated item or Evidence unavailable
    end
    User->>UI: Undo or restore eligible earlier version
    UI->>R: New versioned review action
    R->>DB: Validate restored state and append reversal event
    R-->>UI: Show restored result and history
```

An unavailable required source leaves the item unresolved. Snooze is still possible and its expiry is computed from server time on read. Undo adds a history entry. A previous confirmation whose evidence has since changed can be inspected in history, while the current item returns to review. That distinction needs approval under the “any earlier version” wording of NFR‑AU‑01.

### Facilitator reset while a catch-up is running

```mermaid
sequenceDiagram
    actor F as Facilitator
    participant API as Web service
    participant DB as SQLite
    participant Run as In-flight catch-up

    Run->>DB: Capture scenario generation
    F->>API: Reset with target mode and variant
    API->>API: Authorize and validate baseline
    API->>DB: Transactionally activate new generation and seed baseline
    DB-->>API: New scenario ready
    API-->>F: Show reset result
    Run->>DB: Attempt to publish using captured generation
    DB-->>Run: Reject stale generation
```

Study fixtures provide prewritten source and model results through the same validation and rendering path. A planted link can point to the wrong PR using real fixture evidence IDs. The planted decision error should show the model claim **“AI-inferred: ‘Confirmed’”** in the suggestion area, while the authoritative decision remains unverified. This preserves the planted error and the human-verification invariant. The study protocol needs to confirm that this presentation measures the intended behavior.

## 4. Invariants and failure controls

1. **Provider writes are outside the runtime boundary.** Credentials are expiring and least privilege. The live adapters use the configured Slack channels and GitHub repo only. The app sends advisory text and records app-local actions. The sandbox runbook provisions scenario content as a separate operator activity.
2. **Human confirmation is attributable and revision-specific.** The model can propose an impact, status, or link. A human command is required to make it authoritative. Evidence comes before recommendations, and review choices begin unselected. Fixture baseline confirmations carry seeded human action records.
3. **A citation resolves to supplied evidence.** The gateway separates instructions and source data, masks sensitive values, disables model tools, validates the response schema, and accepts only evidence IDs supplied to that call. The application constructs URLs and line ranges from provider records. An invalid result gets one bounded retry and then the appropriate uncertainty fallback.
4. **Mutations are atomic and idempotent.** Unique keys deduplicate suggestions, and state, audit, and mutation receipt commit together. A version check prevents one reviewer from silently overwriting another. A run can publish only against the mapping, scenario, and relevant source-observation versions it captured. If another run has already published for that subject, the stale run reloads the committed version or asks for a refresh. Provider calls happen outside SQL transactions.
5. **Freshness and completeness are explicit.** The providers offer independent observations. CAAC publishes the refs and retrieval times used for each result. Page limits, throttling, missing patches, and expired credentials produce a scoped partial result. A fetch failure cannot be represented as an empty successful window. On restart, an uncommitted run is interrupted and the next explicit catch-up can reuse committed assessments.
6. **Personal reviews and shared facts have separate owners.** Decision statuses and link reviews are shared and attributed. Impacts can share a computed assessment, while relevance, dismissal, and snooze belong to the selected persona. A changed assessment triggers review again for the affected personas. An identical refresh preserves their prior actions.
7. **Reset fences all scenario work.** Reads and writes use the active generation. A stale tab, in-flight run, or retried mutation from a prior generation cannot write into the new baseline. Freeze the scenario configuration for each run. Reset covers study and scenario state, with operational security and spend accounting preserved.
8. **The public URL enforces both access and cost boundaries.** Use HTTPS, secure HttpOnly session cookies, same-origin checks on mutations, a restrictive content policy, and server-side throttling for access and model work. Render provider and model content as text. Keep credentials in server secret configuration and use synthetic sandbox content. The shared code admits any holder to the roster, so attribution offers no individual identity assurance. Reserve the maximum allowed cost of each model attempt before calling the provider and settle from recorded usage. Keep the provider project limit as a second control, since provider enforcement can lag. [OpenAI project spend limits](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

For latency, fetch independent sources in parallel within provider limits, prune candidates before fetching file bodies, and cache validated derived assessments. Use real progress events from the service. A warm run still needs source checks wherever the app claims that inputs are current. Track request latency, model time, token usage, cost, cache hits, and partial coverage without logging raw inputs.

## 5. Assumptions to validate before implementation

| Experiment | Evidence needed | Consequence if it fails |
|---|---|---|
| **Slack access, coverage, and credential renewal** | With the intended workspace installation, retrieve an in-window root, a new reply on an older root, reactions used as evidence, and a working permalink. Verify allowed-channel enforcement, pagination, throttling and an expiry/renewal cycle. Slack documents 12-hour access tokens when rotation is enabled. [Slack token rotation](https://docs.slack.dev/authentication/using-token-rotation/) | Agree on a narrower live coverage definition if old replies cannot be discovered with the authorized API and budget. Keep explicit and known thread handling. Validate an operator-managed renewal procedure or secret-backed renewal before relying on the integration for the study. |
| **GitHub snapshots and endpoint detection** | Use small S‑1/S‑2 PRs for removal, suspected rename, and addition. Exercise missing patches, a force-push during fetch, an unmerged closure, and a merge to the default branch. Verify cited blobs and diff hunks against the pinned refs. | Keep contract-level conclusions where supported and show uncertainty for source states the adapter cannot prove. Treat an explicit demo contract as a dependency if backend diffs alone fail. |
| **Field evidence and link quality** | Test direct reads, comments, aliases and indirect access, genuinely unresolved discussion, similar but unrelated PRs, invalid citation IDs, sensitive values, and adversarial source text. Measure misses and false positives against a hand-labelled set. | Narrow the claims the app can publish, adjust confidence rules, or expand validation before enabling broader outputs. |
| **Hosted stream and end-to-end latency** | Through the chosen HTTPS ingress and target browsers, measure time to first real progress, cold p90, unchanged warm runs, and forced disconnects or 429s. Test the proposed goals of progress within 1 s, cold completion within 20 s at p90, and warm completion within 3 s. | Fix proxy buffering or use a bounded polling variant if approved. Reduce unnecessary provider fetches and model context first. Revisit request ownership if runs reliably exceed the host deadline. |
| **Durability, concurrent review, and reset** | Restart and redeploy with saved mappings and reviews. Restore a backup. Race two conflicting reviews, an in-flight analysis, a mapping edit and a reset. Verify one accepted outcome where required, preserved audit history, and zero old-generation writes. | Switch to managed PostgreSQL if the host cannot supply durable local storage. Fix state transitions and publication guards before implementation proceeds beyond the prototype. |
| **Fixture and evaluation fidelity** | Disable all three provider connections and run S‑1 through S‑5 in the deployed app. Validate both error variants, source inspection, facilitator isolation, clean resets, and the interpretation of the planted status. | Revise the fixture presentation or study protocol before collecting participant results. |

## 6. Requirements traceability

Ranges below are inclusive. Verification describes the expected acceptance work for implementation and release.

| Requirement IDs | Responsible component | Verification |
|---|---|---|
| FR-CU-01–04 | Tasks, catch-up, rules, React | Use two personas and separate issue assignments. Verify S‑1 versus S‑4 task filtering, effect ranking, decision status, guidance, and source links. |
| FR-CU-05–09 | Catch-up, updates API, cursors, React | Exercise missing mappings, weak evidence, all updates, task switching, refresh freshness, first/custom windows, partial recovery, queue retention, and the empty state. |
| FR-DM-01–05 | Mappings, SQLite, fixtures | Exercise endpoint and file storage, task joins, add/edit/remove, and seeded reference data. |
| FR-DM-06–08 | Mappings, GitHub adapter, rules | Verify attribution and time, missing-file invalidation, and propagation of unverified mappings into filtering and impact display. |
| FR-IE-01–04 | GitHub adapter, evidence rules, model gateway | Demonstrate PR and diff analysis. Test field removal or rename, path or method changes, exact pinned citations, unsupported field-use claims, and linked advisory actions. |
| FR-IE-05–08 | Evidence, reviews, React | Inspect labels and uncertainty fallback, open PR/diff/file evidence, dismiss an impact, and verify the UI and external write boundary. |
| FR-IE-09–12 | Catch-up, revisions, React | Assert calls require an explicit trigger. Rerun unchanged and changed inputs, observe real stages, and verify open, draft, merged, and stale lifecycle cases. |
| FR-DL-01–04 | Slack adapter, extraction, decision commands | Use proposal, agreement, edited message, and deleted message cases. Verify whitelist, evidence quotes, permalinks, inferred labels and attributed confirmation. |
| FR-DL-05–08 | Link rules, evidence, React | Run S‑1/S‑2. Verify the explicit reference signal, both evidence sources, separate statuses, and the low-confidence and unresolved presentation. |
| FR-DL-09–10 | Decision and link commands | Confirm and reject links. Exercise all human statuses, attribution, and rejection deduplication on unchanged PRs. |
| FR-DL-11–13 | Decision and link commands, React | If implemented, demonstrate manual link and unlink, a possible reopening flag, and the verifier participation warning. |
| FR-RV-01–03 | Review projection, evidence, React | Verify all three suggestion types, automatic queue admission, uncertain-first ordering, evidence availability, and original links. |
| FR-RV-04–07 | Review commands, evidence, audit | Exercise each typed action, undo, reopen, failed and successful evidence retries, counts, and history. |
| FR-RV-08–10 | Reviews, persona sessions, adapters | Verify no provider mutation, snooze expiry with a controlled clock, shared decisions and links, and independent persona impact outcomes. |
| FR-SRC-01–04 | GitHub and Slack adapters, server config | Run adapter contracts for required fields, pagination, scopes, expiry, allowlists and roster configuration. Verify reactions when used. |
| FR-SRC-05 | Persistence, orchestration | Repeat and race refreshes. Assert one logical suggestion per key and preservation of prior human actions. |
| FR-ID-01–04 | Session gate, roster, tasks | Test denied access, persona selection, roster fields, persona switching, and correct GitHub issue assignment. |
| FR-EV-01–03 | Sandbox runbook, fixtures, React | Rebuild the reference sources, demonstrate fixture parity with live results, and run each planted-error variant with one known wrong suggestion. |
| FR-EV-04–05 | Facilitator, scenario generation, persistence | Reset after shared and personal actions and during a run. Verify baseline restoration, zero provider writes, and denied participant access. |
| FR-EV-06 | Study events and facilitator export | If implemented, verify IDs-only event export and reconstruct the timed task, evidence opens, and review actions. |
| FR-DEF-01–03 | Release scope, source boundaries | Inspect absence of proactive processing, automatic dependency discovery, and additional integration routes in the release. |
| FR-WONT-01–05 | Release scope, UI, adapters | Inspect absent code repair, scoring, external writes, conflict detection, and superseded Slack-native, planning and ingestion flows. |
| NFR-TR-01–03 | Evidence rules, gateway, React | Trace conclusions to authorized source IDs. Reject fabricated citations and inspect consistent uncertainty vocabulary. |
| NFR-TR-04–06 | Confidence rules, review commands, React | Test signal-derived labels and conflicting signals. Inspect evidence-first order, unselected controls, and the human-confirmation gate. |
| NFR-SF-01–02 | Provider adapters, UI, analytics | Inspect credentials and adapter methods. Assert zero writes in exercise flows and verify the absence of participation or productivity scores. |
| NFR-PR-01–04 | Adapters, gateway, cache, database, docs | Inspect fetch and model payload scope. Test secret redaction while preserving identifiers. Scan persistence and logs for raw inputs and review provider-retention wording. |
| NFR-SEC-01–04 | Hosting, session gate, model gateway | Scan repo, browser bundle and logs. Test source-content isolation, schema validation, access throttling, concurrent budget reservations and cookie/HTTPS settings. Inspect the provider project limit. |
| NFR-PF-01–02 | Catch-up, ingress, instrumentation | Time real cold and unchanged warm runs. Verify first progress is delivered promptly and measure the effect of any added latency tactic. |
| NFR-CO-01–03 | Orchestrator, gateway, usage counters | Assert zero unrequested model calls. Inspect bounded prompts and verify token, cost and latency accounting. |
| NFR-RL-01–03 | Adapters, fixtures, gateway, React | Simulate timeouts, rate limits, forbidden evidence and invalid model output. Verify partial fallback, one validation retry, and a provider-disconnected demo. |
| NFR-US-01–05 | React, evaluation protocol | Walk through status, exit and review controls. Inspect concise cards and expand behavior. Test named desktop browsers. Check keyboard, color and contrast for the proposed Should and relative/local times for the Could. |
| NFR-AU-01 | Transactional commands and audit | Assert attributed before/after history, reproducible undo, restoration checks against current evidence, and conflict behavior. |
| NFR-DP-01–03 | Hosting, database, release docs | Demonstrate the public HTTPS deployment, recover state across restart and redeploy, restore a backup, and inspect the README and publishing approval. |
| NFR-MT-01–02 | Module contracts, tests and fixtures | Review interfaces before parallel implementation. Run the same application path against a second fixture to check for scenario-specific branches. |
| CON-01–08 | Architecture and release process | Verify course deliverables and AI-use addendum, the required stack and assets, the cut line and approval gates, ethical boundaries, one-team configuration, and shared AI contributions in the UI. |

## 7. Decisions for approval

- **Deployment and storage.** Approve the single-service topology with SQLite contingent on the host tests, and managed PostgreSQL as the storage fallback. Approve persistence of derived records, audit, minimal operational records, and evidence locators. This resolves the conflict between ASN‑03’s privacy wording and its requirement for durable, reversible review history.
- **Coverage and freshness.** Approve separate display time and coverage cursor semantics, plus the allowed older-thread context. The Slack spike determines whether live catch-up can include newly active threads that started before the window and were previously unknown.
- **Review and study semantics.** Approve revision-aware undo, preserving an unavailable item as unresolved, and the fixture’s visibly AI-inferred “Confirmed” claim. Approve atomic mode/variant resets with scenario data fenced from operational spending and access controls.
- **Analysis strategy.** Approve the explicit demo API contract and the initial confidence rules as experiment inputs. Freeze the module and API contracts after those experiments.

The design and matrix were checked against the assignment PDFs and all 118 IDs in the requirements analysis. Provider access, runtime behavior, and latency remain experimentally unverified. No application code was written.
