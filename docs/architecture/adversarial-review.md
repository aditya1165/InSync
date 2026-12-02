# CAAC adversarial architecture review

**Decision requested: implementation approval. Recommendation: CHANGES REQUIRED.** The most consequential failure is that a team member can appear to have confirmed a different proposition from the one they reviewed. Other blockers can hide a merged API change, skip an interval of team activity, or read data outside the approved sources.

The single Node service, SQLite transactions, fixture adapters and polled runs fit a single-team deployment. The corrections below fit that topology. The expensive changes would come from freezing the wrong contracts for decision identity, source revisions, run membership and access control.

## Basis and verification performed

I reviewed the [three assignment PDFs](../../Requirements), including the F1–F5 mockups, the [requirements analysis](../requirements-analysis.md), the [Claude proposal](proposal-claude.md), the [Codex proposal](proposal-codex.md) and the [revised design](revised-design.md). I used the [decision record](plan-review-2026-11-28.md) to distinguish accepted limits from defects. The document and line numbers below refer to this review snapshot.

I compared the requirement and constraint IDs mechanically. All 118 appear exactly once in the revised matrix. I also exercised the merge-base rule in a disposable Git repository and checked the contract parser's resolver documentation. Those checks establish ID coverage, Git behavior and the parser boundary. The verifications under individual findings are acceptance tests to perform. Live provider access, deployed latency and application behavior remain unmeasured in this review.

## P0 — Fundamental architectural failure

### 1. Human confirmation has no stable object

**Evidence and failure.** One row holds the thread's decision summary, current AI interpretation, human status and verifier. Supporting messages are keyed to the decision. There is no reference from the human action to the exact proposition and evidence it approved. The specified re-extraction test positively requires the human status to survive a new reply. A developer confirms “remove the old field.” The team later agrees in the same thread to keep it for a transition period. Re-extraction can replace the evidence under the same ID. Displaying the new interpretation as Confirmed misattributes the original developer's approval. Freezing only the summary would still allow the old claim to acquire new supporting evidence. This breaks the central trust requirement in ASN-03 §5 and FR-DL-03/04. [Revised §§4, 14, lines 138–140 and 431](revised-design.md#4-state-ownership-and-schema-15-tables-all-written-only-by-commands), [Codex proposal, revision-specific confirmation](proposal-codex.md#4-invariants-and-failure-controls)

**Correction.** Keep the approved one-decision-per-thread limit. Capture the confirmed summary, evidence IDs and digests as an immutable reviewed version, or reference an audit snapshot containing them. Show a materially different inference separately for review. Resolve confirmed PR links against the proposition actually approved.

**Verify.** Confirm version A, then introduce contradictory B under the same root. Rescan, reload, inspect its link and undo a later action. A retains its original verifier and evidence. B acquires confirmation only after a new human action on B.

## P1 — Serious design flaws

### 2. Git comparisons and citations need immutable, distinct revisions

**Evidence and failure.** The contract diff uses the merge base of `base...head`. The design does not specify how to recover the review-time base for a PR first seen after merge. I tested a normal two-parent merge. Comparing the original target to the PR head yielded one removed and one added contract line. Using the current target after merge made the PR head its own merge base and yielded an empty diff. The same evidence contract stores a blob SHA for component lines, although FR-IE-03 requires a stated commit. The component can come from a newer default-branch commit than the PR head. A blob identifies content, but does not identify the commit and path the developer should open. [Revised §§4–6, lines 141, 161–168 and 195–201](revised-design.md#6-rules), [FR-IE-02/03](../requirements-analysis.md#23-f3--ai-impact-explanation-must-needs-n1-n3)

**Correction.** Have the GitHub adapter supply the immutable PR comparison base and head, target branch, and separately the inspected component commit, path and blob. For a merged PR, use a verified historical comparison or PR patch with sufficient provenance. Show uncertainty when it cannot be reconstructed. “Affects main” also requires evidence that the change reached the default branch.

**Verify.** First discover the same field removal while open and after ordinary, squash and rebase merges. Include a merge to a release branch, a default-branch-only component edit and a head change during retrieval. Each definitive result must point to an attributable diff and the cited lines at the stated commit.

### 3. Source hashes detect differences but cannot order competing writes

**Evidence and failure.** Publication compares PR head SHAs or accepts a thread observation when its latest reply timestamp is at least the stored value. SHAs have no chronological ordering. Editing a message or removing a reaction can leave the latest reply timestamp unchanged. Two personas can run concurrently. A slow analysis of the old evidence can finish after a fast analysis of the edit, pass the timestamp check and replace the newer inference. The reset epoch is identical for both. [Revised §§4, 9, lines 138–142 and 255–259](revised-design.md#9-concurrency-consistency-and-reset), [Codex proposal, invariant 4](proposal-codex.md#4-invariants-and-failure-controls)

**Correction.** Give each subject a current source-observation version and content fingerprint. Order source refreshes per subject, or guard their installation with compare-and-swap so a late fetch cannot become current by arrival alone. At publication, atomically match the observation version, mapping version and epoch captured for analysis before changing shared facts or a current-review pointer.

**Verify.** Use barriers to finish old analysis last after a same-timestamp edit, reaction removal, force-push and mapping change. Repeat with two personas and with a scan overlapping a catch-up. The current decision, assessment pointer and review state must match the current observation.

### 4. The pipeline cannot perform its required work through the permitted interfaces

**Evidence and failure.** The import rule permits the pipeline to call commands for submission only, and only commands can import the store. Stage 1 needs durable mappings and the cursor. Later stages need prior assessments, known decisions, a first-window write and a terminal cursor write. The gateway owns spend accounting, but only commands can write its ledger. Even the fixture-only catch-up cannot complete through the declared interfaces. Parallel implementers must either bypass the boundary or expand an AI suggestion submission into an unrelated persistence API. [Revised §§3–5, lines 89–109 and 157–175](revised-design.md#3-topology-and-components)

**Correction.** Expose narrow reads for task context, prior assessments and known decisions. Expose named commands for beginning and finishing a run, publishing suggestions, and reserving and settling model usage. Wire these capabilities into the callers. Keep transaction and audit ownership in commands.

**Verify.** Walk through first catch-up, warm catch-up, scan, budget refusal and interruption using only the published interfaces. Check that each durable read and write has an owner and that the module graph is acyclic. Run the import checks against that graph before freezing the parallel work packages.

### 5. OpenAPI resolution crosses the source trust boundary

**Evidence and failure.** The design puts dereferencing of PR-controlled OpenAPI documents in a pure rules module. Swagger Parser includes local-file and HTTP resolvers. The design specifies no resolver restrictions. An external reference in an otherwise valid contract can cause server I/O outside the GitHub adapter and its repository allowlist. The read-only GitHub token and browser link validation do not constrain those reads. [Revised §§3, 6, lines 78–85 and 195](revised-design.md#6-rules), [Swagger Parser resolver options](https://apidevtools.com/swagger-parser/options.html)

**Correction.** For the one-file demo contract, allow internal document fragments only. Disable filesystem and network resolvers and classify unsupported references as incomplete evidence. If multi-file contracts become necessary, resolve them through the source adapter at the pinned commit with explicit path and size bounds.

**Verify.** With instrumented, offline file and network adapters, compare a local-fragment contract and contracts containing unsupported references. The former resolves and the latter produce an uncertainty result with zero external reads.

### 6. Slack discovery can omit a new proposal and repeatedly fail to finish the same window

**Evidence and failure.** Stage 2 selects history roots by `latest_reply ≥ since`. A new proposal with no replies has a root timestamp but no latest reply. Even “Scan discussions” can miss it. At the other extreme, a page cap produces Partial and leaves the cursor unchanged. The prescribed recovery widens the lookback. For a channel that already exceeds the cap, retry can read the same prefix forever. Re-fetching every known decision thread also increases calls with accumulated history, even as the selected task window shrinks. NFR-PR-01 limits retrieval to the window, while this algorithm deliberately reads before it. [Revised §§5, 10, lines 161–180 and 273–274](revised-design.md#5-runs-polled), [FR-DL-01 and NFR-PR-01](../requirements-analysis.md), [Slack thread and pagination semantics](https://docs.slack.dev/reference/methods/conversations.replies/)

**Correction.** Include roots created in the window independently of reply activity. Resolve explicit references within the allowlist. Give a capped scan a continuation or split its fixed window into bounded slices that can finish on a user retry. Specify the approved exception for older context, its limit and the coverage claim. Budget known-thread refreshes and retain enough progress to avoid starving older pages.

**Verify.** Use an unthreaded proposal, an old referenced thread and more history than one run can read. Put the only relevant item on the last page. Verify eventual discovery, truthful Partial coverage and bounded calls. Measure cold and warm latency with the reference scenario and a larger set of known threads.

### 7. A custom Ready run can skip unseen automatic-window activity

**Evidence and failure.** The decision summary and SM-6 say custom ranges leave the automatic cursor unchanged. Stage 7 unconditionally advances both timestamps on Ready. With Monday as the cursor, a user who requests only Friday's activity can cause the next automatic run to begin on Friday. Tuesday through Thursday disappear. Both implementations could claim to follow the design. [Revised lines 23, 158 and 174](revised-design.md#5-runs-polled), [SM-6, line 340](../requirements-analysis.md#4-user-workflows-and-state-transitions)

**Correction.** Capture the window kind and fixed upper bound at admission. Make the terminal transaction advance the cursor only for the current, fully covered, automatic Ready run. Preserve the automatic first-run lower bound even when the first user action is a custom query.

**Verify.** Start from Monday, complete a Friday-only run and then run an automatic catch-up. Assert the Tuesday item appears. Repeat with a first-ever custom run and with a custom run overlapping an automatic one.

### 8. The last catch-up cannot be reconstructed from the personal queue

**Evidence and failure.** The design removes the per-run card references and rebuilds cards from assessments and review items. Neither records membership of a particular task run or its result order. Two tasks may share a component. Run A shows PR 12, then run B in a different window shows PR 19 for that component. After restart there is no membership record that distinguishes A's result from the union of both reviews. Returning PR 19 under A's earlier freshness timestamp is incorrect. An empty completed run is another counterexample. [Revised §4, lines 141–150](revised-design.md#4-state-ownership-and-schema-15-tables-all-written-only-by-commands), [inherited latest-catch-up route, line 413](proposal-claude.md#49-api-contracts)

**Correction.** Save the latest displayed run's ordered card references, pinned assessment IDs, window and coverage per persona and task. Keep the queue's window-independent state separate. An IDs-only projection on an existing record is sufficient for this release.

**Verify.** Run two overlapping tasks with disjoint windows, restart, and reload each latest view. Check exact membership, order, freshness and coverage, including an empty and a Partial run. Older pending items must still appear in the queue.

### 9. The review queue does not specify how to review all three required item types

**Evidence and failure.** FR-RV-01 requires impacts, suggested links and inferred statuses in one queue. The only review-item table explicitly stores impacts. A union read could satisfy the requirement, but the queue contract does not define it, its counts or its action targets. The UI also requires a PR chip and a link to a catch-up card for every detail. A standalone discussion produced by Scan can have neither. It can disappear from a queue that claims “Nothing needs review.” [FR-RV-01–10](../requirements-analysis.md#25-f5--evidence-and-user-controls-must-needs-n2-n3), [revised lines 138–142, 178 and 357](revised-design.md#13-ui-baseline)

**Correction.** Specify a typed queue projection over personal impacts and shared decisions and links. Define count, uncertainty ordering, evidence and legal actions for each type. Route a standalone decision to its thread detail. A shared confirmation must update the queue for all personas.

**Verify.** Seed one item of each type, including a decision without a PR. Check counts and destinations for two personas. Resolve a personal impact and a shared link as one persona, then verify exactly which items moved for the other.

### 10. Review eligibility is ambiguous when evidence changes or disappears

**Evidence and failure.** FR-RV-06 says unavailable evidence leaves an item unresolved. SM-4 resolves an item on Dismiss or Not relevant, and the UI disables only Confirm. Separately, the failure table returns an edited message to review, while INV-23 limits re-queueing to fact-key changes. A Slack edit can change the discussion shown on an impact card without changing any input to the impact fact key. A single blanket policy either loses unresolved work or repeatedly invalidates unrelated personal reviews. [FR-RV-04–06 and SM-4](../requirements-analysis.md), [revised lines 276, 315, 342 and 360](revised-design.md#12-invariants)

**Correction.** Define transitions by suggestion type and by the evidence required for that action. Keep unavailable items unresolved under FR-RV-06, with an explicit policy for hiding or snoozing them. Distinguish a changed decision citation from a changed impact assessment. Confirm and undo must check the reviewed version and the bounded evidence-availability observation inside the command. Preserve the accepted zero-source-call Confirm.

**Verify.** Exercise every closing action and Undo with available, changed, unavailable and expired evidence. Change only a linked Slack message after resolving an impact. Verify the decision returns for review, the impact follows its fact key, and the API and UI offer identical actions.

### 11. Personal operations lack an explicit object-authorization rule

**Evidence and failure.** The inherited API marks review actions and history as requiring a persona, while the revised poll and generic undo endpoints accept a resource ID. The design does not specify a server-side ownership check for those objects. A second browser tab can still show persona A's item after a switch to B in the same epoch. Clicking Undo can operate on A's personal state under B's session if the handler checks only epoch, role and version. UD-7 allows deliberate role selection. FR-RV-10 still makes each impact review personal to the selected role. [Inherited routes, lines 409–426](proposal-claude.md#49-api-contracts), [revised §8, lines 239–249](revised-design.md#8-api-deltas-vs-pc-49-all-other-pc-routes-unchanged)

**Correction.** Derive persona from the session on every operation. Scope personal history, run reads, review mutations and undo to that owner and current epoch. Authorize task selection against assignment. Resolve evidence references against authorized app records and allowlisted sources. Define team-visible operations separately and bind the facilitator's study-persona lock on the server for fresh sessions as well as existing tabs.

**Verify.** Use two persona sessions plus a same-browser persona switch. Exercise personal reads, actions and undo for the other persona and verify denial and unchanged audit history. Verify that both personas can still review a shared decision and that a fresh study session receives its locked persona.

### 12. Estimated-cost reservations cannot enforce the daily spend cap

**Evidence and failure.** The gateway reserves an estimate and reconciles actual cost after completion. If six cents remain and a call reserves four but costs eight, reconciliation discovers the overrun after the provider has charged it. Serial transactions do not fix under-reservation. A process restart between dispatch and settlement also leaves the ledger without a specified disposition. NFR-SEC-03 requires an application-enforced cap. [Revised §9, line 262](revised-design.md#9-concurrency-consistency-and-reset), [Codex proposal, invariant 8](proposal-codex.md#4-invariants-and-failure-controls)

**Correction.** Bound input and output tokens and reserve a conservative upper bound for each billable attempt, including retries. Settle from actual usage when available. Retain the conservative charge for an ambiguous dispatched attempt until reconciliation, including across resets and restarts.

**Verify.** With a fake provider and a nearly exhausted cap, race two requests, force maximum-length output, trigger a retry and restart after dispatch. Assert settled spend plus outstanding maximum liability stays within the cap and a refused attempt makes zero calls.

### 13. Recording live fixtures creates a second, durable source-content store

**Evidence and failure.** NFR-PR-03 limits raw source content to a short-lived cache. Increment 2 includes record mode, which the Claude proposal defines as writing normalized live source snapshots into the fixtures directory. The privacy test inspects the database and logs. A real message interleaved with scripted demo messages can therefore be retained in a fixture and later shipped, while that test passes. Developer-only execution controls who records, not what is retained. [NFR-PR-03](../requirements-analysis.md#3-non-functional-requirements), [revised lines 53–58 and 421](revised-design.md#2-delivery-plan), [record-mode definition, line 610](proposal-claude.md#416-complexity-and-the-cut-line)

**Correction.** Use the already planned hand-authored fixtures. If recording is retained, restrict it to explicitly approved synthetic scenario inputs and a reviewed export format. An allowlisted channel by itself does not establish that every message is fixture content.

**Verify.** Place an off-script synthetic canary beside approved scenario data. Inspect recorder output, packaged fixtures, database and logs. Only approved fixture content may survive. The offline F1–F5 scenario must still pass.

### 14. A discussion that arrives after its PR has no path to link evaluation

**Evidence and failure.** Catch-up considers recently updated PRs plus previously assessed pairs whose component blobs or mappings changed. Scan extracts decisions without judging links. Suppose Monday's catch-up sees a relevant open PR. On Tuesday the team agrees in Slack that this PR implements the proposal. The PR, component and mapping stay unchanged. Tuesday's scan can extract the decision, but the next automatic catch-up has no reason to include Monday's PR. The team's most recent explanation for the change never reaches F4. This is the PR-before-discussion case explicitly identified by HA-18. [Revised §5, lines 161–180](revised-design.md#5-runs-polled), [requirements analysis, HA-18](../requirements-analysis.md#8-hidden-technical-assumptions)

**Correction.** During a user-initiated catch-up, evaluate newly discovered or materially changed decision candidates against a bounded set of already-known relevant PRs for the task. Include explicit references and endpoint overlap within the configured matching policy. Keep link reevaluation independent of impact reanalysis and of the automatic coverage cursor.

**Verify.** Finish Monday's catch-up, add only Tuesday's Slack agreement, scan, and run the next default catch-up. Assert exactly one link suggestion for Monday's PR, no duplicate impact review and no repeated impact-model call. Repeat with unrelated Tuesday chat and expect no link.

## P2 — Important improvements

### 15. One shared link score includes evidence specific to the requesting component

**Evidence and failure.** The link row is unique per decision and PR and stores one confidence and signal set. Signal C derives from a citation in the component under analysis. With endpoint overlap and no semantic agreement signal, one task can produce Medium from overlap plus a citation while another yields Low from overlap alone. Sequential refreshes can change the team's apparent rationale for the same link merely because a different task was opened. [Revised §4, line 140](revised-design.md#4-state-ownership-and-schema-15-tables-all-written-only-by-commands), [normative confidence rules, lines 304–319](proposal-claude.md#45-rules-initial-thresholds)

**Correction.** Define the evidence scope of a shared score. Compute it from stable pair-wide facts and show task-specific corroboration on the card, or include the contributing components explicitly in a deterministic shared aggregation. Keep the team's human link decision shared.

**Verify.** With two components and only one valid citation, run both task orders and compare scores, rationales and human status on the shared Decisions screen.

### 16. Editing a verified mapping can carry its verifier onto new facts

**Evidence and failure.** The schema increments a mapping version on edit and holds the verifier and timestamp directly on the component. SM-5 specifies invalidation on missing paths but leaves the transition for editing an endpoint or response identifier undefined. A user can change the receiver used to justify citations while the UI still attributes verification to the teammate who checked the old receiver. [FR-DM-06/08 and SM-5](../requirements-analysis.md), [revised lines 134–137 and 196–199](revised-design.md#6-rules)

**Correction.** Bind verification to the inspected mapping version, or clear verification on a material edit. A changed identifier must invalidate that attribution atomically with the edit. Keep inspection failure distinct from positive evidence that a path disappeared.

**Verify.** Verify a mapping, change only its receiver, then run catch-up and inspect the mapping card. The revised dependency requires verification and its impacts carry that limitation until the new version is verified.

### 17. The study's evidence-open event measures only one way of inspecting evidence

**Evidence and failure.** ASN-03 §6 pairs planted-error detection with whether participants open evidence. The approved design displays the excerpt before the action, then logs opening the full evidence panel. A participant can quote the excerpt and correctly reject the wrong suggestion without opening anything. Reporting that event as whether the participant checked evidence would misinterpret the study. [Revised §13.1, line 360](revised-design.md#131-design-decisions-from-plan-design-review-2026-11-28), [ASN-03, pp. 6–7](../../Requirements/ASN%20-%2003.pdf)

**Correction.** Keep the evidence-first UI. Name the event “expanded full evidence,” report error detection independently, and use the planned think-aloud protocol to record use of the inline excerpt. Manual observation suffices if the optional study log is cut.

**Verify.** Pilot two successful rejections, one from the inline excerpt and one after expansion. The study sheet must record both detections and distinguish the two evidence-viewing paths.

## Approval decision

Resolve finding 1 and the P1 contracts before freezing WP0. Demonstrate their behavior with concrete input/output examples and carry the listed tests into the affected work packages. The existing Slack access and durable-host experiments remain appropriate for the post-approval proof of concept. The P2 items have narrower fixes and can be assigned to the corresponding rule, mapping and study work packages.

The 118-row traceability matrix is complete as an index. Its tests currently allow a different proposition to inherit a human confirmation, and its Git comparison contract permits an empty diff for a genuine merged change. Either failure reaches the primary developer workflow.

**CHANGES REQUIRED**
