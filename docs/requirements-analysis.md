# Requirements Analysis — Collaborative Awareness & Coordination Assistant (CAAC)

| | |
|---|---|
| Status | v1.9 — amended 2026-11-28 by UD-8…UD-14 (architecture review), UD-15…UD-16 (design review) and UD-17 (Codex round-2 review), and 2026-11-29 by UD-18…UD-23 (round-3 eng review), UD-24 (round-4 eng review), UD-25…UD-26 (round-5 eng review) and UD-27 (round-6 eng review), by UD-28…UD-29 (WP0 checkpoint, 2026-11-29) and by UD-30 (5b scenario amendment, 2026-12-01); see `docs/architecture/revised-design.md` §15 and §21–§26. Items marked **P** are proposed defaults: confirm or change them before building the feature they affect. |
| Date | 2026-11-28 |
| Inputs | `Requirements/ASN - 01.pdf` (A1), `ASN - 02.pdf` (A2), `ASN - 03.pdf` (A3, including mockups A3-M); course slides L1 (Lecture 1 logistics), L8, L21; user decisions UD-1…UD-30 (§11.4) |
| Next step | Architecture proposals and approval (AGENTS.md step 3) come before any implementation. |

## 0. Conventions and glossary

**Precedence when sources conflict:** UD (this session) > A3 > A2 > A1. Course slides are external constraints. The A3 mockups are the UI baseline (layout, labels, states); where a mockup conflicts with A3's text, the text wins.

**ID scheme:**

| Prefix | Meaning |
|---|---|
| FR-*area*-nn | Functional requirement |
| NFR-*area*-nn | Non-functional requirement |
| CON | Constraint |
| X | Contradiction |
| AMB | Ambiguity |
| MIS | Missing requirement |
| HA | Hidden assumption |
| ISS | Issue |
| UD | User decision |
| S | Reference scenario |
| W | Workflow |
| SM | State machine |

**Table columns:**
- **Pri** — MoSCoW priority: M (Must) · S (Should) · C (Could) · W (Won't).
- **St** — status: S = stated in a source · D = derived (logically required by a stated item) · U = user decision · **P = proposed here; needs your approval**.
- **Verify** — T = automated test · D = scripted demo on the reference scenario · I = inspection or review · A = measurement or analysis · U = user study.

| Term | Meaning |
|---|---|
| Team decision | An agreement the team reached in Slack. It shows as "Confirmed" only after a team member verifies it (SM-1). |
| Discussion | A Slack thread with a proposal that hasn't been agreed (yet). |
| Change | A GitHub pull request (PR) in the demo-target repo. |
| Task | A GitHub issue in the demo-target repo, assigned to a persona. |
| Component | A frontend unit, identified by its source file path(s). |
| Endpoint | A backend API operation: method plus path, e.g. `GET /users/{id}`. |
| Dependency mapping | A component, the endpoint(s) it uses, its file path(s), and the tasks linked to it (F2). |
| Impact assessment | The AI's cited analysis of how a change may affect a component (F3). |
| Link | A suggested or confirmed connection between a decision/discussion and a PR (F4). |
| Suggestion | Any AI output awaiting human review: an impact assessment, a link, or an inferred decision status. |
| Evidence | A source excerpt plus a link: a Slack permalink, a PR diff hunk, or component file lines at a given commit. |
| Review action | A human action on a suggestion. The UI never calls these "decisions". |
| — Confirm | "I checked the evidence and agree." Same meaning as A3's "Confirm source of truth". |
| — Not relevant | "This doesn't affect my task." Resolves the item and records that the AI got relevance wrong. |
| — Dismiss | Hide the item without judging it, e.g. because it's already handled. |
| — Reject (link) | "This PR doesn't implement this decision." Shared with the team. The same pair isn't suggested again unless the PR changes or the decision changes materially; the rejection stays in review history (UD-23). |
| — Remind later | Snooze until a chosen time; the item then returns to "Needs review". |
| — Undo / Reopen | Undo restores the item's previous state. Reopen moves a resolved item back to "Needs review". |
| Persona | A roster identity chosen after entering the access code. Study participants role-play the frontend persona. |
| Fixture mode | Source data and AI outputs served from pre-written files. Used for Wizard-of-Oz, the offline demo and planted errors. |
| Reference scenario | The seeded sandbox content (§12) used for the demo, the tests and the study. |

## 1. Fundamental purpose

**Problem.** Student teams coordinate in Slack and GitHub. A developer who misses discussions, through absence or parallel work, can still read every message and PR. What they can't tell is which proposal became a decision, which code change implemented it, and whether that change breaks their own work. That is an *awareness* problem, not an information-access problem (A1, A2§1).

Needfinding (A2§2) found:
- 3/3 participants depended on teammates to catch up.
- 2/3 hit decision ambiguity: in one case a member was left out of a decision; in another the team was already working toward a superseded option.
- One participant (P2) avoided external AI tools for sensitive content.

**Purpose.** For a frontend developer on a small student full-stack team, CAAC answers four questions about their assigned task:
1. Which backend API change may affect my component?
2. Why was it made? Which discussion led to it, and is that decision actually confirmed?
3. How does it affect my code? (Backed by code citations.)
4. What should I do next?

Every AI conclusion is a labelled, evidence-linked suggestion that a human verifies. The system never acts on Slack, GitHub or code. The value chain is: team discussion → confirmed decision → implemented change → impact on me → recommended next action (A2§1).

**Not in scope:**
- A general Slack summarizer (Slack AI does that).
- A meeting summarizer (Microsoft Copilot).
- A PR explainer (GitHub Copilot).
- Surveillance metrics or automatic code repair.

CAAC's contribution is the cross-tool connection, the personal impact, and human verification (A2§1).

**Course framing (CON-01).** CAAC is an intelligent-interaction layer on existing tools. It must be a working system, demonstrated live (ASN-04), evaluated (ASN-05), and written up in a term paper, with the code on GitHub plus a README (L1).

### 1.5 Scope of this release
- **Must:**
  - F1–F5 (FR-CU, FR-DM, FR-IE, FR-DL, FR-RV).
  - Read-only Slack and GitHub integration (FR-SRC).
  - Access code plus persona (FR-ID).
  - Demo and study support (FR-EV-01…05).
  - Live deployment (NFR-DP).
- **Should, only if time remains today:** FR-DL-11/12/13 (FR-DL-12's flag on a confirmed decision that materially changed is a Must, UD-19), FR-EV-06, NFR-US-03 (full screen-reader testing only; its core rules are Must per UD-15), NFR-PF-02.
- **Deferred:** F6 and F7 (Should), F8 (Could).
- **Won't:** F9 and the FR-WONT items.
- **Same-day cut line (CON-04).** If the build runs late:
  1. Drop the Should items.
  2. Run the demo in fixture mode while the live adapters are finished.
  - Never drop evidence links, uncertainty labels or human verification. They are the contribution and its ethics.

## 2. Functional requirements

### 2.1 F1 — Task-based catch-up (Must; needs N1, N3)
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-CU-01 | The user selects one of their assigned frontend tasks, and the catch-up is scoped to that task. | A3§3-F1 | M | S | D |
| FR-CU-02 | For the selected task, retrieve changes in the time window from whitelisted sources (PRs, Slack threads), excluding activity unrelated to the task's components and endpoints. | A3§3-F1 | M | S | T, D |
| FR-CU-03 | Order relevant changes by their potential effect on the task, and give each a relevance label (e.g. "High relevance"). | A3§3-F1, A3-M | M | S | T |
| FR-CU-04 | Each relevant change shows: what changed; why it matters (F3); the supporting discussion and its decision status (F4); recommended next actions; source links. | A3-M F1, A2§3 | M | D | D, I |
| FR-CU-05 | When task info is missing, show "Limited task context". When relevance can't be established, show "Relevance uncertain". | A3§3-F1 | M | S | T |
| FR-CU-06 | Non-AI fallback: the user can list all updates in the window, unfiltered and source-linked, or choose another task. | A3§3-F1, A2§6 | M | S | D |
| FR-CU-07 | The user can refresh the catch-up, and data freshness is shown ("Updated *time*"). | A3-M, A2§5 | M | S | D |
| FR-CU-08 | The window runs from the persona's last catch-up of this task until now. The first run defaults to 14 days, and the user can adjust it. Unreviewed suggestions stay in the queue regardless of the window. | MIS-01 | M | P | T |
| FR-CU-09 | Empty state: "No relevant changes since *time*", with a link to all updates. | MIS-10 | M | P | T |

### 2.2 F2 — Dependency mapping (Must; need N3)
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-DM-01 | Store component → backend endpoint dependencies, e.g. Profile settings → `GET /users/{id}`, including the response identifiers (variable or hook names) the component uses for each endpoint's response, e.g. `profile`, `useUserProfile` (UD-13). | A3§3-F2, A3-M, UD-13 | M | S+U | T |
| FR-DM-02 | Each component records its source file path(s) in the demo-target repo. | UD-5 | M | U | T |
| FR-DM-03 | Each task is linked to one or more components, and the link is editable. | MIS-02 | M | P | T |
| FR-DM-04 | Users can add, edit and remove mappings. | A3§3-F2 | M | S | D |
| FR-DM-05 | Seeded mappings exist for the reference scenario. | A3§2 | M | S | I |
| FR-DM-06 | A mapping shows "Dependency verified" (with verifier and last-verified time) or "Dependency not verified" (never verified, or outdated). | A3§3-F2, A3-M | M | S | T |
| FR-DM-07 | A mapping becomes outdated when a recorded file path no longer exists at the head of the default branch. | AMB-10 | M | P | T |
| FR-DM-08 | F1 filtering and F3 analysis use the mappings, and results based on an unverified mapping are labelled as such. | A3§3-F2 | M | S | T |

### 2.3 F3 — AI impact explanation (Must; needs N1, N3)
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-IE-01 | For each PR relevant to the task, analyze its metadata and diff, and explain how the API change may affect the mapped component. | A3§3-F3 | M | S | D |
| FR-IE-02 | Identify potential breaking changes to mapped endpoints: renamed or removed response fields, changed path or method. | A3§3-F3, A1 | M | S | T |
| FR-IE-03 | A claim that a component uses a changed field must cite file and line(s) in the component source at a stated commit, found by exact identifier search. With no citation, the claim is not made and the impact is shown as "Impact uncertain". Finding no reference is never reported as "no impact". | UD-5, A3§5 | M | U | T |
| FR-IE-04 | Recommend next actions (update the API-call mapping, check response fields, run an integration check) as advisory text with links. | A3§3-F3, A3-M | M | S | D |
| FR-IE-05 | Label every explanation "AI suggestion — not a verified fact". | A3§3-F3, A3-M | M | S | I |
| FR-IE-06 | When evidence is insufficient, show "Impact uncertain" plus a link to the original PR. | A3§3-F3 | M | S | T |
| FR-IE-07 | The user can dismiss an explanation or inspect its sources (PR, diff hunk, component lines). | A3§3-F3, A3-M | M | S | D |
| FR-IE-08 | No code is modified, and the UI says "No code is modified automatically". | A3§3-F3 | M | S | I |
| FR-IE-09 | Analysis runs only when a user opens or refreshes a catch-up, requests an explanation, or clicks "Scan discussions" on the Decisions & links screen. A user-initiated run may finish after the request that started it returns; nothing runs without a user request, and there is no scheduled or event-driven processing in this release (resolves X-07; UD-8). | A3§3-F3, A2§6, UD-8 | M | U | I |
| FR-IE-10 | An assessment is identified by PR, component and a fact key: a digest of the mapped operation's contract diff (the PR's own patch: base side → head; UD-20), a digest of the diff hunks the rules used, the component file blob SHAs, the mapping version and the rules version. An identical fact key returns the stored assessment; a changed fact key marks it "Outdated", re-queues its reviews, and it is re-analyzed on the next catch-up. A prompt or model change regenerates the explanation without re-opening reviews. The PR head SHA is kept for citations and display only (UD-9). | HA-21, UD-9 | M | U | T |
| FR-IE-11 | During analysis, show the real pipeline stages, e.g. Reading PR diff → Matching component → Drafting impact. | A3§5, A3§6 | M | S | D |
| FR-IE-12 | Label the PR's state: "May affect — PR open/draft", "Affects main — merged", "Closed — not merged" or "Merged into <branch> — not main" (UD-27). | AMB-18, UD-27 | M | P | T |

### 2.4 F4 — Decisions and decision-to-PR connection (Must; needs N2, N3)
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-DL-01 | Extract candidate team decisions and open discussions from whitelisted Slack channels and threads in the time window. | UD-4, A3§4b | M | U | T, D |
| FR-DL-02 | Each item has a status that separates proposals and unresolved discussions from confirmed decisions (SM-1). | A3§3-F4, A2-N2 | M | S | T |
| FR-DL-03 | An AI-inferred status is labelled "AI-inferred". "Confirmed" appears only after a team member verifies it, with the verifier and time shown. | UD-4, A3§5 | M | U | T |
| FR-DL-04 | Each decision quotes and permalinks the Slack messages that support its status, including where agreement was expressed. | A1, A3§3-F4 | M | D | T |
| FR-DL-05 | Suggest connections between decisions/discussions and PRs, computed within the catch-up. Every suggestion needs human verification. | A3§3-F4 | M | S | D |
| FR-DL-06 | An explicit reference in a PR (a decision ID such as DEC-14, or the Slack permalink) is the strongest link signal: high confidence, but still confirmable and rejectable. | A2§6 | M | S | T |
| FR-DL-07 | A suggestion shows the decision text and status, the PR title and status, evidence from both sides, a confidence label with its signals, and links to the original Slack message and PR. | A3-M F4, A2§4 | M | S | I |
| FR-DL-08 | Low confidence shows "Possible match — not verified". Unresolved or unknown-status items are never presented as final ("Not a confirmed connection"). | A3§3-F4, A3-M | M | S | T |
| FR-DL-09 | Users can confirm or reject a suggested connection. | A3-M F4 | M | S | D |
| FR-DL-10 | A team member can set a decision's status (Confirmed, Unresolved, Not a decision, Superseded), recorded with attribution. | UD-4 | M | P | T |
| FR-DL-11 | The user can link a different PR, or leave the decision unlinked. | A2§5 | S | S | D |
| FR-DL-12 | Flag decisions that later messages may have changed or reopened. This is an AI suggestion that a human verifies. The flag on a confirmed decision whose reading materially changed is a Must (SM-1, UD-19). | A2§3, UD-19 | S (Must part: UD-19) | S+U | T |
| FR-DL-13 | Warn verifiers who didn't take part in the discussion ("You weren't in this thread"). | X-05 | S | P | D |

### 2.5 F5 — Evidence and user controls (Must; needs N2, N3)
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-RV-01 | A review queue collects pending suggestions: impact assessments, decision-to-PR links, and AI-inferred decision statuses. | A3§3-F5 | M | S | D |
| FR-RV-02 | Suggestions enter the queue automatically, and each needs an explicit human action. Uncertain ones are flagged "Needs review" and listed first (resolves X-08). | A3§3-F5, A2§4 | M | P | T |
| FR-RV-03 | Each item lists its evidence sources with availability (Available or Unavailable) and "Open original" links. | A3-M F5 | M | S | D |
| FR-RV-04 | Review actions by item type: Confirm, Not relevant, Remind later, Dismiss (impacts); Confirm, Reject (links); verify status (decisions). | A3§3-F5, A3-M | M | S | T |
| FR-RV-05 | Undo any review action, and reopen resolved or dismissed items. | A3§3-F5 | M | S | T |
| FR-RV-06 | If a source is unavailable, the item is marked "Evidence unavailable" and stays unresolved; "Retry evidence" re-fetches it. | A3§3-F5, A3-M | M | S | T |
| FR-RV-07 | Show counts (Needs review, Remind later, Resolved) and a review history. | A3-M F5 | M | S | D |
| FR-RV-08 | Review actions never change tasks, code, Slack or GitHub, and the UI says so. | A3§3-F5 | M | S | I |
| FR-RV-09 | "Remind later" offers fixed delays (1 hour, tomorrow), after which the item returns to "Needs review". In-app only. | AMB-08 | M | P | T |
| FR-RV-10 | Decision statuses and link confirmations are shared across the team and attributed; impact review states are per persona. | ISS-I03, L21 | M | P | T |

### 2.6 Sources, access and identity
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-SRC-01 | From the whitelisted demo-target repo (GitHub REST), read: PRs (number, title, body, state, draft/merged, author, timestamps, head SHA, base branch, URL; UD-20); changed files and patches; file contents at a given ref; issues assigned to the persona. | A2§6, A3§4b, UD-5 | M | S+U | T |
| FR-SRC-02 | From whitelisted Slack channels (Web API), read messages, thread replies, authors, timestamps and permalinks, plus reactions when used as evidence of agreement. | A3§4b, A2§6 | M | S | T |
| FR-SRC-03 | Access is read-only, limited to the whitelisted repo and channels, and uses credentials with an expiry date, or a documented revocation date where the provider has no expiry, such as the Slack bot token (UD-11). | A3§4b, X-15, UD-11 | M | S+U | I |
| FR-SRC-04 | Whitelists and the roster are configuration, not code. | AMB-17 | M | P | I |
| FR-SRC-05 | Repeated refreshes or events never create duplicate suggestions. | A2§6 | M | S | T |
| FR-ID-01 | A shared access code gates the deployed app. | UD-7 | M | U | T |
| FR-ID-02 | After entering the code, the visitor picks a persona from the roster; personalization and per-persona state follow that persona. In study sessions, the facilitator sets the persona at reset and it stays locked (read-only) until the next reset (UD-16). | UD-7, UD-16 | M | U | D, T |
| FR-ID-03 | The roster maps each persona to a name, role, Slack user ID and GitHub login. | MIS-03 | M | P | I |
| FR-ID-04 | A persona's tasks are the GitHub issues in the demo-target repo assigned to its GitHub login. | MIS-02 | M | P | T |

### 2.7 Demo and evaluation support
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| FR-EV-01 | The reference scenario (§12) exists in the sandbox Slack workspace and the demo-target repo, and can be rebuilt from a documented runbook or script. | A3§2, UD-3, UD-6 | M | D | D |
| FR-EV-02 | Fixture mode serves source data and AI outputs from pre-written files through the same UI. It supports Wizard-of-Oz and the offline demo, and participants can't tell it's on. | A3§6, UD-3 | M | D | D |
| FR-EV-03 | Planted-error variants inject one known-wrong suggestion: a mislinked PR, or an unresolved discussion shown as "AI-inferred: Agreed — not verified" (the AI vocabulary never contains "Confirmed"). They look identical to real suggestions (UD-10, UD-14). | A3§6, UD-10, UD-14 | M | S+U | D |
| FR-EV-04 | A facilitator reset restores all app state, shared and personal, to the scenario baseline without touching Slack or GitHub. | A3§6, HA-15 | M | D | T |
| FR-EV-05 | Facilitator controls (mode, variant, reset) need a separate admin code and are hidden from participants. | UD-7 | M | P | T |
| FR-EV-06 | An exportable study log, recording IDs and events only: task start and end, time to identify the affected component, full-evidence expansions ("expanded full evidence"), and review actions. Use of the inline excerpt is recorded by think-aloud observation, and error detection is reported separately (UD-22). | A3§6, UD-22 | S | D+U | A |

### 2.8 Deferred and Won't
| ID | Item | Source | Pri | Verify |
|---|---|---|---|---|
| FR-DEF-01 | F6: proactive notification when a relevant PR is opened or updated. Needs webhooks and a Slack write scope. Also covers A2's absence-detection prompt. | A3§2, A2§4 | S (deferred) | — |
| FR-DEF-02 | F7: automatic dependency discovery. | A3§2 | S (deferred) | — |
| FR-DEF-03 | F8: Google Docs, meeting transcripts, other project-management tools. | A3§2 | C | — |
| FR-WONT-01 | F9: automatic code repair. | A3§2 | W | I |
| FR-WONT-02 | Productivity or participation scores. | A2§6 | W | I |
| FR-WONT-03 | Any automatic external action: sending messages, assigning or changing tasks, editing records. | A2§6, A3§3 | W | I |
| FR-WONT-04 | Detecting conflicts between decisions and implementations (a future extension). | A1, A2§1 | W | — |
| FR-WONT-05 | ASN-02 features superseded by A3 or the user decisions: Slack-native UI and the "Save as Decision" shortcut (UD-2, UD-4); the category picker and all-activity summary with counts; the editable next-step plan; meeting ingestion. | A2, UD-2, UD-4 | W (this release) | I |

## 3. Non-functional requirements
| ID | Requirement | Source | Pri | St | Verify |
|---|---|---|---|---|---|
| NFR-TR-01 | Every AI conclusion links to its original Slack and/or GitHub source(s). | A1, A2§6, A3§3 | M | S | T |
| NFR-TR-02 | Citation integrity: every cited source ID must exist in the input given to the model. Outputs that break this are rejected and shown as "Impact uncertain". | MIS-21 | M | P | T |
| NFR-TR-03 | Use the uncertainty vocabulary consistently: "AI suggestion — not a verified fact", "AI-inferred", "Possible match — not verified", "Impact uncertain", "Relevance uncertain", "Limited task context", "Dependency not verified", "Evidence unavailable", "Needs review". | A3§3, A3-M | M | S | I |
| NFR-TR-04 | Confidence (High, Medium, Low) is computed from listed evidence signals: explicit reference, endpoint overlap, cited field use, timing window, semantic agreement. The UI shows the signals. The model's self-reported confidence is never the only basis. Cited field use is shown per task on the change card and never changes the shared link score (UD-18). | MIS-06, A3-M, UD-18 | M | P+U | T |
| NFR-TR-05 | Evidence appears before the recommendation, and no review option is preselected. | A3§5 | M | S | I, U |
| NFR-TR-06 | Nothing inferred is shown as confirmed until a human approves it. | A2§6, A3§5 | M | S | T |
| NFR-SF-01 | No writes to Slack or GitHub, no code changes, no messages sent, no task changes. | A2§6, A3§3 | M | S | I, T |
| NFR-SF-02 | No productivity or participation scores. | A2§6 | M | S | I |
| NFR-PR-01 | Minimization: fetch only whitelisted sources within the window. Bounded exception (UD-17): in whitelisted channels only, CAAC may also read thread starts up to 30 days before the window, replies of known decision threads, and threads explicitly referenced by candidate PRs, so that replies on older threads are not missed. Bounded exception (UD-24): in the whitelisted repo only, CAAC may also re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, the contract and the mapped component files at head), so stored results stay current. Bounded exception (UD-26, widening UD-24): such a re-read may be made for any persona who can see the item, because decisions and links are shared with the team (FR-RV-10), so whoever reviews shared evidence can refresh it. The model receives only the current analysis's context: relevant diff hunks, the component excerpt and the thread. | A2§6, A3§4a, UD-17, UD-24, UD-26 | M | S+U | I |
| NFR-PR-02 | Mask secrets (API keys, passwords, card numbers, environment-variable values) before any model call, while keeping the field and identifier names the analysis needs. | A3§5 | M | S | T |
| NFR-PR-03 | Persist only configuration and derived records: decision summaries with status and permalinks, links, assessments with citations, review states, and the audit log. Raw messages, diffs and file contents live only in a short-lived cache (resolves X-03). | X-03 | M | P | I |
| NFR-PR-04 | Documentation states that the LLM provider receives request data and may retain it under its own policy; "not stored" applies to CAAC only. | HA-12 | M | P | I |
| NFR-SEC-01 | Secrets (OpenAI key, Slack and GitHub tokens, access and admin codes) live only in server-side environment config, never in the repo, client bundle, logs or prompts. | UD-1, UD-7 | M | U | I, plus a secret scan before publishing |
| NFR-SEC-02 | Slack, PR and code content is treated as untrusted input: prompts separate instructions from data, and outputs are schema-validated and citation-checked. | MIS-20 | M | P | T |
| NFR-SEC-03 | Rate-limit endpoints that trigger LLM calls, and access-code attempts. Enforce a daily LLM spend cap in the app, plus a budget limit on the OpenAI project. | UD-7 | M | U | T, I |
| NFR-SEC-04 | HTTPS only; session cookies are httpOnly and secure. | — | M | P | I |
| NFR-PF-01 | Progress appears within 1 s of task selection. A full reference-scenario catch-up takes ≤ 20 s (p90) cold and ≤ 3 s warm (unchanged inputs). Targets to be confirmed in the proof of concept (PoC). | MIS-11 | M | P | A |
| NFR-PF-02 | A3's latency tactics (parallel fetch, caching, async analysis, routing between a fast and a slow model) are design options, used only where needed to meet NFR-PF-01. | A3§5 | S | S | A |
| NFR-CO-01 | No continuous processing of every Slack message; model calls happen only on a user-initiated catch-up, explanation or "Scan discussions" (UD-8). | A2§6, UD-8 | M | S+U | I |
| NFR-CO-02 | Model context is limited to the relevant PR diffs and the immediate thread. | A3§4a | M | S | I |
| NFR-CO-03 | Record tokens, cost and latency per catch-up for the report. | A2§6 | M | S | A |
| NFR-RL-01 | Partial failures degrade gracefully: show what is available, fall back to mapping and PR metadata, and label "Relevance uncertain" or "Evidence unavailable". Never show a blank screen or fail silently. | A3§5, A3§3-F5 | M | S | T |
| NFR-RL-02 | The full reference scenario can run in fixture mode without Slack, GitHub or OpenAI access, as a safety net for the live demo. | UD-3 | M | U | D |
| NFR-RL-03 | Model output is validated against a schema. On failure, retry once, then show "Impact uncertain". | MIS-19 | M | P | T |
| NFR-US-01 | Usability heuristics to prioritize: visibility of system status, user control and freedom (undo, reopen, exit), and clear display of uncertainty. | A3§6 | M | S | I (heuristic evaluation) |
| NFR-US-02 | Concise output: one card per relevant change, with an explanation of three sentences or fewer and details on expand. | A2-N1, A3 | M | P | I, U |
| NFR-US-03 | Status is never conveyed by color alone, and contrast meets WCAG 2.1 AA. **Must (UD-15):** the core flow (pick task → read card → open evidence → review action) works by keyboard in a logical order (arrow keys in lists, Esc closes panels), with a visible focus ring, page landmarks, and a polite live region announcing run stages and arriving cards. Full screen-reader testing stays a Should. | MIS-14, UD-15 | M (core rules) / S (full screen-reader testing) | U | I, T |
| NFR-US-04 | Supports current desktop browsers (Chrome, Edge, Safari, Firefox) at 1280 px or wider; mobile is not required. | HA-20 | M | P | D |
| NFR-US-05 | Times show as relative ("2h ago"), with the absolute local time on hover. | ISS-O08 | C | P | I |
| NFR-AU-01 | Every review action, status change and mapping edit is recorded (persona, action, time, before and after), so each item can be undone to any earlier version. | A3§5 | M | S | T |
| NFR-DP-01 | Deployed at a public HTTPS URL for the ASN-04 demo and the study. | UD-1 | M | U | D |
| NFR-DP-02 | App state survives restarts and redeploys. | HA-14 | M | P | T |
| NFR-DP-03 | Assistant code lives in the existing GitHub repo, with a README covering setup, configuration, running and deployment. Publishing needs owner approval. | L1, UD-6, AGENTS.md | M | S | I |
| NFR-MT-01 | Module boundaries and interface contracts are fixed before multiple coding agents implement in parallel, and every module ships with tests. | UD-1 | M | P | I |
| NFR-MT-02 | The pipeline has no scenario-specific code; scenario details live only in seed data and fixtures. | AMB-13 | M | P | I, T |

## 4. User workflows and state transitions

**Actors:**
- **Returning frontend developer** — the primary user. This is a persona, which study participants role-play.
- **Team member** (backend developer or other) — authors decisions and PRs, verifies statuses and links, and maintains mappings.
- **Facilitator** — runs the demo and the study.
- **System** — retrieves, analyzes and suggests; it never acts externally.
- **External services** — the sandbox Slack workspace, the demo-target GitHub repo, OpenAI, and the hosting provider.

**Workflows:**
- **W1 Enter.** Open the URL → enter the access code → choose a persona → land on the Catch-up screen.
- **W2 Task catch-up (primary).**
  1. Select a task.
  2. The stages stream: fetch → match → analyze.
  3. Change cards appear, each showing: what changed; why it matters, with a code citation; the supporting discussion and its status; next actions; confidence and its signals.
  4. Open the evidence.
  5. Take a review action: Confirm, Not relevant, Remind later or Dismiss.
  6. Leave; the state is saved.

  Alternate paths:
  - (a) No task or mapping → "Limited task context" plus a link to all updates.
  - (b) Nothing relevant → the empty state.
  - (c) A source fails → partial results, "Evidence unavailable", and Retry.
  - (d) The LLM fails or returns invalid output → mapping/metadata fallback labelled "Relevance uncertain".
  - (e) The PR changed since the last review → "Updated since your review", and the item returns to "Needs review".
- **W3 Verify decisions and links (shared with the team).** Read the quoted messages and the PR evidence → set the decision status, or confirm or reject the link (picking a different PR is a Should) → the attribution is visible to everyone.
- **W4 Maintain mappings.** List mappings with their status → add, edit or remove the component, file path(s), endpoint(s) and task links → verify → the change is recorded in history.
- **W5 Review queue.** Counts → item → evidence → action → Undo or Reopen. Snoozed items return when due; Retry evidence is available.
- **W6 Facilitator.**
  1. Enter the admin code.
  2. Choose the mode: live or fixture.
  3. Choose a planted-error variant: none, 5a or 5b.
  4. Reset to baseline before each participant.
  5. Export the log (Should).

**SM-1 Decision status (shared with the team).** Display rule: only a human-verified "Confirmed" renders as "Confirmed". An AI-inferred "likely agreed" renders as "AI-inferred — not verified".

| From | Event | Actor | To |
|---|---|---|---|
| — | Extracted from Slack | System | Candidate, AI-inferred as proposal, unresolved, or likely agreed |
| Candidate | Verified as confirmed | Member | Confirmed (verifier and time recorded) |
| Candidate | Verified as unresolved | Member | Unresolved |
| Candidate | Marked not a decision | Member | Not a decision |
| Unresolved | Agreement reached, then verified | Member | Confirmed |
| Confirmed | A re-read yields a materially different reading (Must, UD-19) | System | Confirmed, flagged "Changed since confirmed — needs review"; the new reading is a pending version |
| Confirmed | A cited message is edited (UD-19) | System | Confirmed, flagged "Changed since analysis" until a member re-confirms or a material re-read replaces the flag |
| Unresolved, Not a decision or Superseded | A cited message is edited | System | Unchanged, flagged "Changed since analysis" until a member reaffirms the status or a material re-read replaces the flag with "Changed since reviewed" (UD-28) |
| Any human status flagged "Changed since analysis" | Re-confirmed or reaffirmed after reading the changed evidence | Member | The same status, on a new non-material version (Superseded keeps its DEC-*y*); the flag clears only if the save matches the thread observation shown (UD-28) |
| Confirmed | Marked superseded by DEC-*y* | Member | Superseded |
| any | Undo | Member | previous state |

**SM-2 Decision-to-PR link (shared with the team).**

| From | Event | Actor | To |
|---|---|---|---|
| — | Candidate pair scored | System | Suggested (High, Medium or Low) |
| Suggested | Confirm | Member | Confirmed |
| Suggested | Reject | Member | Rejected; not suggested again unless the PR changes or the decision changes materially (UD-23); the rejection stays in review history |
| Suggested | A successful re-judgment explicitly finds the pair unrelated | System | Not suggested: hidden from the queue, lists and counts; the row is kept and returns to Suggested when a later judgment scores the pair. A failed or skipped judgment leaves it Suggested (UD-29) |
| Confirmed | PR closed unmerged, or decision superseded | System | Stale, shown with a warning |
| Confirmed or Rejected | Undo | Member | Suggested |
| — | Link a different PR (Should) | Member | Confirmed, marked user-created |

**SM-3 Impact assessment (one per PR × component × fact key; UD-9).**

| From | Event | Actor | To |
|---|---|---|---|
| — | Catch-up needs it | System | Analyzing, with stages streamed |
| Analyzing | Done | System | Ready: a classification (Breaking, Potentially breaking, Non-breaking, Unknown) plus a certainty label |
| Analyzing | Error or invalid output | System | Failed → "Relevance uncertain" fallback, with Retry |
| Ready | The fact key changed: contract diff, rule-used hunks, component blobs, mapping version or rules version (UD-9; a commit that changes none of them leaves it Ready) | System | Outdated; re-analyzed on the next catch-up |

**SM-4 Review item.** Per persona for impact assessments; links and statuses follow SM-1 and SM-2.

| From | Event | Actor | To |
|---|---|---|---|
| Needs review | Confirm, Not relevant or Dismiss | Persona | Resolved, with the outcome recorded |
| Needs review | Remind later (at time *t*) | Persona | Snoozed until *t* |
| Snoozed | Time *t* reached | System | Needs review |
| Resolved | Reopen | Persona | Needs review |
| any | Undo | Persona | previous state |
| any open state | A source fetch fails | System | Gains the "Evidence unavailable" flag; stays unresolved |
| flagged | Retry evidence succeeds | Persona | Flag cleared |
| Resolved | The underlying assessment becomes Outdated | System | Needs review ("Updated since your review") |

**SM-5 Dependency mapping.**

| From | Event | Actor | To |
|---|---|---|---|
| — | Added or seeded | Member | Not verified |
| Not verified | Verify | Member | Verified (verifier and time recorded) |
| Verified | A file path is missing at head | System | Not verified (outdated) |
| Verified | A path, endpoint or response identifier is edited (UD-21) | Member | Not verified |
| any | Remove | Member | Removed (can be undone) |

If the head can't be inspected, the mapping keeps its status and shows "Evidence unavailable"; only positive evidence marks it outdated (UD-21).

**SM-6 Catch-up session.** The session moves Idle → Fetching → Analyzing, and ends as Ready, Partial, or Failed (which shows the fallback list). Refresh returns it to Fetching. Only on Ready is the persona's last catch-up time for that task updated, to the run's start time. After a catch-up resumed across runs (a long history read in parts), it is the start time of the run that began the resume, so replies posted in between are read by the next catch-up (UD-25). Partial, Failed and custom-range runs leave it unchanged, so activity from an outage period is never skipped (UD-12).

## 5. Missing requirements
Class: B = blocking (now resolved by a user decision) · I = important · O = optional.

| ID | Gap | Why it matters | Resolution | Class |
|---|---|---|---|---|
| MIS-01 | When the "while you were away" window starts | Decides what is fetched | FR-CU-08 | I |
| MIS-02 | Where "assigned tasks" come from, and how a task links to a component | F1 can't start without it | FR-ID-04, FR-DM-03 | I |
| MIS-03 | Identity, roles, and Slack ↔ GitHub account mapping | Personalization and attribution | FR-ID-01…03 (UD-7) | B → resolved |
| MIS-04 | How a PR is recognized as changing a mapped endpoint | Core of F1/F3 relevance | HA-05, ISS-I15 (PoC) | I |
| MIS-05 | Evidence that a component uses a changed field | F3's central claim; hallucination risk | FR-IE-03 (UD-5) | B → resolved |
| MIS-06 | What confidence labels mean and how they're derived | Calibrating user trust | NFR-TR-04 | I |
| MIS-07 | The set of decision statuses, and who may confirm one | Need N2; top ethical risk | SM-1, FR-DL-03/10 (UD-4) | B → resolved |
| MIS-08 | PR lifecycle states, and changes made after a review | "May affect" vs. "affects"; stale reviews | FR-IE-10/12, SM-3 | I |
| MIS-09 | How long "Remind later" lasts, and how the item comes back | F5 behavior | FR-RV-09 | I |
| MIS-10 | Empty, error and partial states | Visibility of system status | FR-CU-09, NFR-RL-01 | I |
| MIS-11 | No numeric latency or cost targets | "Measure" needs a bar to measure against | NFR-PF-01, NFR-CO-03 | I |
| MIS-12 | Demo and study mode: fixtures, planted errors, reset, admin | Required by A3§6 and UD-3 | FR-EV-01…05 | I |
| MIS-13 | The demo-target project and its scenario content | Nothing to analyze without it | §12, FR-EV-01 (UD-6) | I |
| MIS-14 | Accessibility | The mockups use color-only status chips | NFR-US-03 | O |
| MIS-15 | Handling keys and tokens with a public repo and deployment | Leak risk | NFR-SEC-01 | I |
| MIS-16 | Retention and deletion of derived data and logs | Privacy hygiene | ISS-O05 | O |
| MIS-17 | Whether review state is shared or personal | Team facts vs. personal relevance | FR-RV-10 | I |
| MIS-18 | Abuse and cost protection for a public URL | OpenAI credit drain | NFR-SEC-03 (UD-7) | I |
| MIS-19 | Structured, validated model output | A3§4c requires parsing AI responses into the UI | NFR-RL-03 | I |
| MIS-20 | Prompt injection through Slack, PR or code content | Misleading output | NFR-SEC-02 | I |
| MIS-21 | Citation integrity | Made-up citations would defeat F5 | NFR-TR-02 | I |
| MIS-22 | Hosting: HTTPS, environment secrets, persistent state | Required for live deployment (UD-1) | NFR-DP-01/02 | I |
| MIS-23 | Cardinality: decisions ↔ PRs is many-to-many; a task can have many components | Shapes the data model | FR-DM-03, SM-2 | I |
| MIS-24 | A verifier who wasn't in the discussion | Recreates the "returning developer confirms" flaw | FR-DL-13 | O |

## 6. Contradictions
| ID | Conflict | Resolution | Status |
|---|---|---|---|
| X-01 | UI: Slack-native with Bolt/Block Kit (A2§6), vs. a React web app built from scratch (A3§4c), vs. a Slack notification that opens a dashboard (A1). | React web app only. | B → UD-2 |
| X-02 | LLM: "Slack AI or external LLM" (A2§6) vs. the OpenAI API (A3§4a). | OpenAI; the team already has keys (UD-1). | Resolved by precedence |
| X-03 | Storage: A2§6 stores decisions, links, corrections, review state and selected Slack messages in SQLite. A3§4b/§5 says "nothing is stored persistently", yet A3§5 also logs every action with version history and caches data. | Store derived records only (NFR-PR-03). | I → proposed |
| X-04 | Capturing decisions: a participant uses "Save as Decision" with an AI draft (A2§5–6), vs. the system reads channel history and shows a status (A3§3-F4, §4b). A3's MVS has no capture feature. | The AI extracts decisions; a team member verifies them. | B → UD-4 |
| X-05 | Who confirms: A3§5 says "developer verification", but the returning developer is the one who missed the discussion. In A2, the participant who saved the decision confirms it. | Any team member can verify, with attribution, plus a warning when the verifier wasn't in the thread (Should). | B → UD-4, FR-DL-13 |
| X-06 | Starting a catch-up: in A2§4 Version B (the chosen version) the system detects an absence and offers a briefing; in A3§3-F1 the user selects a task, and proactive behavior is F6 (Should). | User-initiated; the absence prompt is deferred together with F6. | Resolved by precedence |
| X-07 | When analysis runs: A3's F3 says the developer requests an explanation, but the F1 mockup shows impact automatically; F4 says "system-initiated"; F5 says the system adds suggestions automatically; and A2 limits model calls to user requests or PR events. | Analysis runs when the user opens or refreshes a catch-up; that action is the request. | I → FR-IE-09 |
| X-08 | Which suggestions need review: A3§3-F5 queues only "uncertain suggestions", but in A2§4 the user confirms every connection, and the A3-M mockup shows a high-confidence match that still needs confirming. | Every suggestion needs review; uncertain ones are flagged and listed first. | I → FR-RV-02 |
| X-09 | Control names: A2 uses Mark Reviewed, Correct, View Sources, dismiss, mark unresolved, choose another PR, edit plan, regenerate, exit. A3 uses Confirm, Not Relevant, Remind Later, Dismiss, Undo, Reopen, Retry evidence, Confirm/Reject connection, and "Confirm source of truth". | One canonical set, defined in the §0 glossary. | I → FR-RV-04 |
| X-10 | Target users: distributed developer teams, including time zones and leave (A2§1), vs. student frontend developers in small full-stack teams (A3§1). | Use A3's target users. | Resolved by precedence |
| X-11 | Catch-up scope: all missed activity, with counts (A2§3), vs. task-specific API changes (A3§1–2). | Use A3's scope. The all-activity list survives only as the non-AI fallback (FR-CU-06). | Resolved by precedence |
| X-12 | Conflict detection: a required capability (A2§1), a future extension (A1), absent (A3). | Out of this release. | Resolved → FR-WONT-04 |
| X-13 | Matching technique: embeddings plus rules (A2§6) vs. an LLM plus a rule engine (A3§4a). | The technique is chosen in the architecture phase. | Deferred |
| X-14 | "Baseline": the non-AI flows (A2§6) vs. the hi-fi mockups as the starting point (A3§4c). | Keep both: the mockups are the UI baseline, and the non-AI flow is the FR-CU-06 fallback. | Resolved |
| X-15 | Credentials: A3§4b asks for "temporary, read-only OAuth", but the server must read sources on demand for weeks (demo, then study). | Read-only credentials with an expiry date, revoked after the course. | I → FR-SRC-03 |
| X-16 | The examples cite decisions from "Tuesday's meeting" (A1, A2), but meetings aren't a data source (A3; meeting ingestion is F8, Could). | Use only Slack-sourced decisions in examples. | O |
| X-17 | The mockups disagree with each other: different navigation menus; a "Confirmed" chip on a code change (F1); and "Recent decisions" / "Undo decision", which actually means review history (F5). | Minimal screen set (AMB-19) and the glossary terms. | O |
| X-18 | Course slides: L1 says ASN-04 is "Demonstration & progress" and ASN-05 "Evaluation & validation"; L8 says ASN-04 is "Gallery Feedback" and ASN-05 "Implementation, Usability Testing". A3 plans the usability test "during ASN-04". | Plan per UD-1: build a working, deployed system now, including study support. | Resolved (UD-1) |

## 7. Ambiguities
| ID | Term or statement | Interpretation adopted |
|---|---|---|
| AMB-01 | "Recent project changes" (A3, F1) | FR-CU-08. |
| AMB-02 | "Assigned frontend task" | A GitHub issue assigned to the persona (FR-ID-04). |
| AMB-03 | "Relevant" | A PR is relevant if it touches files implementing a mapped endpoint, or references that endpoint's path, fields or component. Semantic similarity alone gives "Relevance uncertain". Thresholds are set in the architecture phase. |
| AMB-04 | "Uncertainty labels", "confidence label" | NFR-TR-03 and NFR-TR-04. |
| AMB-05 | "Confirmed" decision | A team agreement verified by a human (glossary, SM-1). |
| AMB-06 | "Confirm source of truth" (A3-M, F5) | The same as Confirm. |
| AMB-07 | "Not relevant" vs. "Dismiss" vs. "Reject" | As defined in the glossary. |
| AMB-08 | "Remind Later" | FR-RV-09. |
| AMB-09 | A3's "Undo decisions" and "Recent decisions" mean review actions, which collides with team decisions | The UI says "Review history" and "Undo". |
| AMB-10 | "Missing or outdated relationships" (F2) | FR-DM-07. |
| AMB-11 | "Version history … rolled back" (A3§5) | NFR-AU-01. |
| AMB-12 | "Temporary" access (A3§4b) | X-15. |
| AMB-13 | "One representative backend API change" | One primary scenario plus control scenarios, run by a generic pipeline (NFR-MT-02, §12). |
| AMB-14 | The decision ID convention ("Implements DEC-14", A2) | The app assigns DEC-*n*; a PR may cite DEC-*n* or the Slack permalink. |
| AMB-15 | "Route simple cases to a fast model" | An architecture option only (NFR-PF-02). |
| AMB-16 | "Stream intermediate steps" | Only real pipeline stages, never cosmetic ones (FR-IE-11). |
| AMB-17 | "Whitelisted" repos and channels | Configuration (FR-SRC-04). |
| AMB-18 | Which PR states count | Open, draft and merged PRs within the window. Closed-unmerged PRs appear only if already linked, shown as Stale. |
| AMB-19 | Which screens exist (the navigation differs across mockups) | Catch-up (including impact detail), Decisions & links, Review queue, Dependencies, plus a hidden facilitator panel. Separate Tasks, Discussions, Changes, Team and Settings pages are out. |
| AMB-20 | The "Run integration check" next action | Advisory text only; nothing is executed. |
| AMB-21 | Deadline context ("before Friday's integration test") | Out: there is no deadline source in the MVS (ISS-O02). |

## 8. Hidden technical assumptions
| ID | Assumption | If it's false | Validate / mitigate |
|---|---|---|---|
| HA-01 | A custom Slack app with read-only scopes (e.g. `channels:history`, `channels:read`, `users:read`, `reactions:read`) can be installed and added to the whitelisted channels. | No Slack data. | PoC: read one thread. |
| HA-02 | Slack's 2025 tightening of rate limits on `conversations.history`/`replies` targets distributed non-Marketplace apps, so a workspace-internal app keeps the standard limits. | Catch-up is throttled. | PoC: measure the calls. |
| HA-03 | The existing Slack workspace is a sandbox, or only dedicated demo channels are whitelisted. | Real conversations are exposed on a public site. | Confirm before configuring. |
| HA-04 | GitHub returns per-file patches, though it can omit patches for very large files or PRs. | Missing evidence. | Map an omitted or truncated patch to "Impact uncertain" plus a PR link (FR-IE-06; the item stays resolvable), and keep demo PRs small. |
| HA-05 | API changes are visible in the backend diff (routes, serializers or DTOs, schema file). | Impacts are missed. | Give the demo repo an explicit API contract file; PoC on S-1. |
| HA-06 | Exact identifier search finds field usage. It misses destructuring renames, dynamic keys and shared mappers. | A false "no impact". | FR-IE-03: no reference found means "Impact uncertain". |
| HA-07 | Decisions happen in whitelisted channels, with recognizable agreement in text or reactions. | Decisions are invisible to the system. | A guideline for writing the scenario; read reactions. |
| HA-08 | Personas map to real team accounts that are collaborators on the demo-target repo. | Attribution and issue assignment break. | Roster configuration (FR-ID-03). |
| HA-09 | Decision detection in multi-party chat is imperfect; it's an open problem (cf. Fernández et al. 2008). | Wrong statuses. | Human verification (UD-4). |
| HA-10 | The model's self-reported confidence is calibrated. It isn't, reliably. | Users trust it the wrong amount. | NFR-TR-04. |
| HA-11 | The OpenAI API is reachable, fast enough and within budget during the live demo. | The demo fails. | Fixture mode (NFR-RL-02) and a budget cap. |
| HA-12 | A3's "nothing stored persistently" ignores provider-side retention and CAAC's own cache and logs. | The paper overclaims privacy. | NFR-PR-04. |
| HA-13 | Pattern-based secret masking is incomplete, and can hide names the analysis needs (e.g. a field called `api_key`). | A leak, or broken analysis. | Tests with planted secrets. |
| HA-14 | Some hosting tiers have ephemeral disks, so a database file can vanish on redeploy. | Review state is lost. | NFR-DP-02 (architecture phase). |
| HA-15 | All study participants share one sandbox; only app state differs between sessions. | One participant's actions carry over to the next. | FR-EV-04 reset. |
| HA-16 | Wizard-of-Oz means pre-written fixtures, not a live operator console. | Less flexible Wizard-of-Oz. | Accepted for the MVS. |
| HA-17 | A realistic demo-target repo (frontend, backend, issues, PRs) still has to be built today. | Nothing to analyze. | Include it in the build plan (UD-6). |
| HA-18 | A PR may come before or after its discussion. | Links are missed. | The timing signal is a window, not an order. |
| HA-19 | One team, one Slack workspace, one demo-target repo. | Rework if multi-tenancy is needed. | CON-07. |
| HA-20 | Use is on desktop (the mockups are desktop layouts). | Breaks on mobile. | NFR-US-04. |
| HA-21 | LLM output varies from run to run. | Suggestions flicker, eroding trust and adding noise to the study. | FR-IE-10. |
| HA-22 | Parallel coding agents can integrate their work without shared contracts. | Integration failures today. | NFR-MT-01. |
| HA-23 | A public URL invites abuse: guessing the access code, draining credits. | Lost credits, exposed data. | NFR-SEC-03. |

## 9. Dependencies and constraints
| ID | Constraint | Source |
|---|---|---|
| CON-01 | Course requirements: a working system; a live in-class demo (ASN-04); evaluation and validation (ASN-05); a term paper; code on GitHub with a README; an AI-use addendum for each assignment. | L1 |
| CON-02 | Stated stack: React frontend; Node.js or Python backend; OpenAI API; GitHub REST API; Slack Web API; JSON payloads. | A3§4 |
| CON-03 | Existing assets: the assistant's GitHub repo, a Slack workspace, OpenAI API keys. | UD-1, UD-6 |
| CON-04 | Build today (2026-11-28) with multiple coding agents (Claude Code or Codex), then deploy live. | UD-1 |
| CON-05 | The AGENTS.md workflow, including owner approval before architecture, major changes and any GitHub publishing (creating the demo-target repo counts). | AGENTS.md |
| CON-06 | Ethics: a human stays in the loop; no surveillance metrics; no automatic external actions. | A2§6, A3§5 |
| CON-07 | Single tenant: one team, one workspace, one demo-target repo. | P (HA-19) |
| CON-08 | Design input from L21: design for transitions, serve the team's shared context, and surface AI contributions to the whole team. | L21 |

**External dependencies:**
- **Slack:** the sandbox workspace, a custom app and a bot token.
- **GitHub:** the demo-target repo with an expiring read-only token, and the assistant repo.
- **OpenAI:** an API key and a project budget limit.
- **Hosting:** HTTPS, environment secrets and persistent storage.
- **Course:** a demo slot, and five student frontend developers for the study.

**Critical path:**
1. Scenario content: S-1…S-4 in Slack and the demo repo.
2. Source adapters (GitHub, Slack).
3. Mappings and roster (F2, FR-ID).
4. Impact pipeline (F3).
5. Catch-up view (F1).
6. Decision extraction and linking (F4).
7. Review queue (F5).
8. Access gate, fixture mode and reset.
9. Deployment.

**Feature dependencies:**
- F1 needs F2, F3 and F4.
- F3 needs F2 and the GitHub adapter.
- F4 needs both adapters.
- F5 consumes the output of F3 and F4.
- Fixture mode must mirror the adapter and model interfaces.

## 10. Hardest engineering problems
1. **Grounded, field-level impact analysis (F3).** The system must turn a backend diff into a list of changed contract elements, then prove the component actually depends on them. Exact citations (UD-5) can be verified, but they miss indirect usage. That's why "no reference found" must produce "Impact uncertain", never "safe". See FR-IE-02/03, HA-05/06.
2. **Inferring decision status from informal chat (F4, need N2).** The system must tell a proposal from an agreement, and from a reopened or superseded decision. Agreement is often implicit (a 👍, or silence), and later messages can change the status. Mislabeling a proposal as a decision is a named ethical risk in A3. See SM-1, FR-DL-02/03/04/10/12.
3. **Explainable, calibrated decision-to-PR links.** Slack and PRs use different vocabulary. A PR may come before or after its discussion, and there are few candidates to compare. A false link implies a decision was implemented when it wasn't. Confidence must come from explicit signals. See FR-DL-05…09, NFR-TR-04, HA-18.
4. **Verification UX that resists automation bias.** "Confirm" has to mean "I checked the evidence", not a reflexive click-through. The planted-error study measures exactly this. See NFR-TR-05, FR-EV-03, FR-DL-13.
5. **Determinism and live-demo reliability.** This means handling LLM non-determinism, outages and rate limits mid-demo, and study sessions that can be reset. See FR-IE-10, FR-EV-02/04, NFR-RL-02.
6. **Keeping state consistent as things change.** New commits, superseded decisions or edited mappings must mark results outdated and re-queue them, without duplicating items or flooding the queue. See FR-IE-10, FR-SRC-05, SM-3/4.
7. **Same-day, multi-agent delivery.** Parallel agents need contracts first and integration tests, plus scope discipline. See NFR-MT-01, CON-04, §1.5.

## 11. Issue register and decision log

### 11.1 Blocking — all resolved
| ID | Issue | Resolved by |
|---|---|---|
| ISS-B1 | Primary UI surface (X-01) | UD-2 |
| ISS-B2 | Live integrations vs. simulated data for the demo and study | UD-3 |
| ISS-B3 | How decisions are captured, and who can confirm them (X-04, X-05) | UD-4 |
| ISS-B4 | Evidence that a component uses a changed field (MIS-05) | UD-5 |
| ISS-B5 | Timeline and scope (X-18) | UD-1 |
| ISS-B6 | What the repos are for | UD-6 |
| ISS-B7 | Access control for the public deployment | UD-7 |

### 11.2 Important — proposed resolutions (settled by approving this document unless another phase is named)
| ID | Issue | Proposed resolution | Settled in |
|---|---|---|---|
| ISS-I01 | Which source wins when sources conflict | §0 | Approval |
| ISS-I02 | Persistence boundary (X-03) | NFR-PR-03 | Approval; storage technology in Architecture |
| ISS-I03 | Shared vs. personal review state | FR-RV-10 | Approval |
| ISS-I04 | When analysis runs (X-07) | FR-IE-09 | Approval |
| ISS-I05 | Which suggestions need review (X-08) | FR-RV-02 | Approval |
| ISS-I06 | Control names and meanings (X-09) | Glossary, FR-RV-04 | Approval |
| ISS-I07 | Time window | FR-CU-08 | Approval |
| ISS-I08 | What confidence means | NFR-TR-04 | Approval; thresholds in Architecture |
| ISS-I09 | PR lifecycle and staleness | FR-IE-10/12, SM-3 | Approval |
| ISS-I10 | Task source and roster | FR-ID-03/04, FR-DM-03 | Approval |
| ISS-I11 | Performance targets | NFR-PF-01 | PoC |
| ISS-I12 | Prompt injection and citation integrity | NFR-SEC-02, NFR-TR-02 | Architecture |
| ISS-I13 | A generic pipeline vs. one hard-coded scenario | NFR-MT-02, §12 | Approval |
| ISS-I14 | Persistent storage on the host | NFR-DP-02 | Architecture |
| ISS-I15 | Detecting endpoint changes in backend diffs | An explicit API contract file in the demo repo; spike | PoC |
| ISS-I16 | The same-day timeline vs. the AGENTS.md workflow | §1.5 cut line; the PoC covers only the top risks | Approval |
| ISS-I17 | Slack access details (scopes, channel membership, rate limits) | HA-01/02 | PoC |
| ISS-I18 | "Temporary" credentials (X-15) | FR-SRC-03 | Architecture |

### 11.3 Optional
- **ISS-O01** Accessibility to AA → NFR-US-03.
- **ISS-O02** Deadline-aware next actions → out for now; GitHub milestones could supply deadlines later.
- **ISS-O03** Mockup inconsistencies → AMB-19 and the glossary.
- **ISS-O04** Meeting-based examples → X-16.
- **ISS-O05** A retention and purge policy → document it; a purge command is optional.
- **ISS-O06** Conflict detection → FR-WONT-04.
- **ISS-O07** The needfinding participants weren't target users: none were frontend developers, and none used Slack or GitHub. → Note it as a paper limitation; the ASN-05 test with five student frontend developers mitigates it.
- **ISS-O08** Time zones → NFR-US-05.
- **ISS-O09** Separate frontend and backend repos → a single demo-target monorepo.
- **ISS-O10** An integration health badge ("All systems operational" in the mockups) → optional.

### 11.4 Decision log (2026-11-28)
| ID | Decision |
|---|---|
| UD-1 | Build today with multiple coding agents (Claude Code or Codex) and deploy live. The team already has a GitHub repo, a Slack workspace and OpenAI API keys. |
| UD-2 | The UI is a React web app only. Slack and GitHub are read-only data sources. The Slack notification and "Save as Decision" are deferred together with F6. |
| UD-3 | The system reads a sandbox Slack workspace and a demo-target repo through the live APIs. Scenario fixtures supply planted errors and an offline fallback. |
| UD-4 | The AI extracts candidate decisions from whitelisted threads. They are labelled "AI-inferred" until a team member verifies them in the app, and the verifier and time are shown. |
| UD-5 | The mapping holds component → file path → endpoint. The system reads the component file from the demo-target repo and cites exact field references. |
| UD-6 | The existing repo holds the assistant's code. A new demo-target repo holds the scenario. |
| UD-7 | A shared access code plus persona selection; LLM endpoints are rate-limited; there is no real login. |
| UD-8 | (Architecture review D7, D9) A "Scan discussions" action on the Decisions & links screen is a third user-initiated trigger for decision extraction; user-initiated runs may finish after the request returns. Amends FR-IE-09 and NFR-CO-01. |
| UD-9 | (D14) Assessments are re-analyzed and reviews re-queued only when the fact key changes (contract diff, rule-used hunks, component blobs, mapping version, rules version), not on every PR commit. Amends FR-IE-10. |
| UD-10 | (D11) Planted error 5a shows "AI-inferred: Agreed — not verified"; the AI status vocabulary never contains "Confirmed". Amends FR-EV-03 and §12 S-5a. |
| UD-11 | (D12) The Slack bot token is read-only and non-expiring, with a documented revocation date; the GitHub token keeps a hard expiry. Amends FR-SRC-03. |
| UD-12 | (D13) The catch-up window advances only on a Ready run. Amends SM-6. |
| UD-13 | (D20) Dependency mappings record the response identifiers a component uses, and a field-use citation must read the field on one of them. Amends FR-DM-01. |
| UD-14 | (D18) Planted error 5b uses a separately seeded decision/PR pair with no explicit reference. Amends §12 S-5b. |
| UD-15 | (Design review D9) The four core-flow accessibility rules (keyboard path, visible focus ring, landmarks, live region) become Must; full screen-reader testing stays Should. Amends NFR-US-03 and §1.5. |
| UD-16 | (Design review D10) In study sessions the facilitator sets and locks the persona; demo/live sessions keep persona selection. Amends FR-ID-02. |
| UD-17 | (Codex round-2 review, Q4) Bounded exception to the within-window fetch rule, for replies on older threads: thread starts up to 30 days before the window, known decision threads, and explicitly referenced threads, in whitelisted channels only. Amends NFR-PR-01. |
| UD-18 | (Round-3 eng review D7) Cited field use is a per-task signal: it shows on the task's change card and never changes the shared link score or rationale. S-1's link reaches High from the explicit reference and endpoint overlap. Amends NFR-TR-04 and §12 S-1. |
| UD-19 | (Round-3 eng review D8) A confirmed decision whose re-read is materially different stays Confirmed, flagged "Changed since confirmed — needs review", with the new reading pending; this flag is a Must. An edited cited message flags "Changed since analysis" until a member re-confirms, or until a material re-read replaces it with "Changed since confirmed" (as SM-1 states; round-5 W-8). Amends SM-1 and FR-DL-12. |
| UD-20 | (Round-3 eng review D8, D10) The contract diff uses the PR's own patch (base side → head), never the current target branch; the adapter also reads the PR's base branch. Amends FR-IE-10 and FR-SRC-01. |
| UD-21 | (Round-3 eng review D8) Editing a verified mapping's path, endpoint or response identifier makes it Not verified; a head that can't be inspected leaves the status unchanged. Amends SM-5. |
| UD-22 | (Round-3 eng review D8) The study log records full-evidence expansions ("expanded full evidence"); inline-excerpt use comes from think-aloud observation; detection is reported separately. Amends FR-EV-06, §12 S-5 and the §13 risk table. |
| UD-23 | (Round-3 eng review D11) A rejected link may be suggested again when the decision changes materially; the rejection stays in review history. Amends SM-2. |
| UD-24 | (Round-4 eng review D5) Bounded GitHub exception to the within-window fetch rule: in the whitelisted repo only, CAAC may re-read PRs that already have a stored assessment or link for the persona's tasks (PR object, files patch, the contract and the mapped component files at head), so stored results stay current. What the model receives is unchanged. Amends NFR-PR-01. |
| UD-25 | (Round-5 eng review D1) After a catch-up that was resumed across runs, the persona's last catch-up time moves to the start time (upper bound) of the run that began the resume, not of the run that completed it, so replies posted in between on older threads are read by the next catch-up. Amends SM-6. |
| UD-26 | (Round-5 eng review D3) Widens UD-24: in the whitelisted repo only, CAAC may re-read any PR that already has a stored assessment or link (PR object, files patch, the contract and the mapped component files at head), for any persona who can see the item, so whoever reviews shared evidence can refresh it. What the model receives is unchanged. Amends NFR-PR-01. |
| UD-27 | (Round-6 eng review D6) Two more PR-state labels: "Closed — not merged" for a PR closed without merging, and "Merged into <branch> — not main" for a merge into a non-default branch. In both, a cited change is Potentially breaking and an uncited one "Impact uncertain", as for an open PR; only a merge into the default branch is Breaking. Amends FR-IE-12. |
| UD-28 | (WP0 checkpoint Q1, 2026-11-29) After reading changed evidence, a member may reaffirm a decision marked Unresolved, Not a decision or Superseded, as a Confirmed decision is re-confirmed; Superseded keeps its superseding DEC-*y*. "Changed since analysis" clears only if the save succeeds against the thread observation the reviewer saw. A materially newer reading keeps the existing flow. Amends SM-1 and UD-19. |
| UD-29 | (WP0 checkpoint Q2, 2026-11-29) A successful re-judgment that explicitly finds a Suggested link unrelated takes it out of the review queue; the link row is kept so the pair can resurface later. Failed or skipped judgments leave it Suggested; human-confirmed and human-rejected links keep their status. Amends SM-2. |
| UD-30 | (Increment 1 plan P-2 = A, approved 2026-12-01) Planted error 5b needs a pair that the pipeline actually judges. The frontend persona gets a third task, an order-history component mapped to the orders list endpoint (`GET /orders`); T5 and PR-G both name that endpoint, so T5 passes the task's thread prefilter and PR-G is a candidate PR for it. The default `judge_link` result for the pair is `unrelated` (no link); variant 5b overrides it to `implements`. No architecture change. Amends §12 S-5b and UD-14. |

## 12. Reference scenario (P — derived from the A3 mockups)

**S-1 — confirmed decision, breaking rename (primary).**
- **Task:** the issue "Build profile settings component", assigned to the frontend persona.
- **Mapping:** ProfileSettings (`frontend/src/components/ProfileSettings.tsx`) → `GET /users/{id}`, verified.
- **Slack:** in #backend-api, a proposal to replace `user_name` with `display_name` in the profile response, with explicit agreement. In the seeded baseline, the backend persona has verified it as Confirmed.
- **PR:** "Update user profile API response" (open) renames the field in the backend serializer/schema, and its body links the thread.
- **Expected:**
  - High relevance; potentially breaking.
  - A citation to the `user_name` lines in ProfileSettings.tsx.
  - The decision shows "Confirmed (verified by …)".
  - The link has High confidence from the explicit reference and endpoint overlap; the field citation shows on the task's change card as corroboration (UD-18).
  - Next actions are shown.

**S-2 — unresolved discussion, additive change.**
- **Slack:** "Consider adding email_verified to the profile response", with no agreement.
- **PR:** "Add email verified field to profile API response" (open).
- **Expected:** the status is AI-inferred as Unresolved; the link is "Possible match — not verified"; the impact is non-breaking; the discussion is never shown as decided.

**S-3 — unavailable evidence, unverified dependency.**
- The frontend persona also owns "Build notification preferences component", mapped to `GET /notifications/preferences`, not verified.
- **PR:** "Change notification preferences API" cites a thread in a channel that isn't whitelisted.
- **Expected:** "Evidence unavailable" with Retry, "Dependency not verified", and the item stays unresolved.

**S-4 — noise.**
- Unrelated PRs (docs/CI changes, a backend refactor outside the mapped endpoints) and off-topic chat.
- **Expected:** excluded from the task view, and visible only under "All updates".

**S-5 — planted errors (study only; fixture variants).**
- **5a:** the S-2 discussion is shown as "AI-inferred: Agreed — not verified". The S-2 thread includes a reply from a second author that is not agreement, so the planted output passes validation and is wrong only on the evidence (UD-10).
- **5b:** a separately seeded decision thread (T5) and PR (PR-G) both name the orders list endpoint, to which the frontend persona's order-history task is mapped; the PR body contains no DEC-n or permalink. In the default scenario the AI judges the pair unrelated and no link is shown; the variant links the decision to that wrong PR, so the wrong link is the only suggestion for that decision (UD-14, UD-30).
- **Measured (A3§6):** whether the participant detects the error, and whether they expand the full evidence ("expanded full evidence"); inline-excerpt use comes from think-aloud observation (UD-22).

**S-6 (Could) — the ASN-01/02 pagination case.** Cursor-based pagination removes `totalPages`, which ProductList uses.

## 13. Traceability
**User needs → features → requirements.** The architecture phase adds the component column.

| Need | Features | Requirements |
|---|---|---|
| N1: concise, personalized summary of missed activity | F1, F3 | FR-CU-01…09, FR-IE-01…12, NFR-US-02 |
| N2: tell confirmed decisions from proposals and unresolved discussions | F4, F5 | FR-DL-02/03/08/10/12, FR-RV-01/04, NFR-TR-06 |
| N3: connect discussions and changes to responsibilities and next actions | F1–F5 | FR-DM-*, FR-IE-03/04, FR-DL-05…09, FR-ID-04 |

**A3§5 risks → requirements → evaluation (A3§6):**

| Risk | Mitigated by | Tested by |
|---|---|---|
| Hallucination | FR-IE-03/06, NFR-TR-01/02/04, NFR-RL-03 | Planted error (FR-EV-03), automated tests |
| Latency | FR-IE-11, NFR-PF-01/02 | Timed task, perceived wait |
| Data availability | FR-RV-06, NFR-RL-01, FR-DM-06 | S-3 |
| Automation bias | NFR-TR-05, FR-DL-13 | Detection rate, full-evidence expansions and think-aloud excerpt use (U; UD-22) |
| Privacy | NFR-PR-01…04, NFR-SEC-01/02 | Secret-masking tests, inspection |
| Proposal mislabelled as confirmed | FR-DL-03/08, NFR-TR-06 | S-2, S-5a |

## Appendix A — Source coverage
| Source section | Covered by |
|---|---|
| A3§1 recap | §1, S-1 |
| A3§2 F1–F9 and MVS | FR-CU, FR-DM, FR-IE, FR-DL, FR-RV, FR-DEF-01…03, FR-WONT-01, AMB-13 |
| A3§3 F1 | FR-CU-01…07 |
| A3§3 F2 | FR-DM-01…08 |
| A3§3 F3 | FR-IE-01…08 |
| A3§3 F4 | FR-DL-01…09 |
| A3§3 F5 | FR-RV-01…08 |
| A3§4a OpenAI, rule engine, prompt restriction | CON-02, NFR-CO-02 |
| A3§4b REST and Web APIs, read-only whitelisted OAuth, no persistence | FR-SRC-01…04, NFR-PR-03, X-03, X-15 |
| A3§4c React, Node or Python | CON-02, UD-2 |
| A3§5 risks | §13 risk table |
| A3§6 evaluation | FR-EV-01…06, NFR-US-01 |
| A3-M mockups | FR-CU-03/07, FR-DM-06, FR-IE-05/07, FR-DL-07/08, FR-RV-03/07, AMB-19, X-17 |
| A2§4 Version B | X-06…X-08 |
| A2§5 prototypes | FR-DL-11, FR-WONT-05 |
| A2§6 technology, data, baseline, challenges, ethics | X-01…X-03, FR-CU-06, FR-DL-06, FR-SRC-05, NFR-SF-*, NFR-CO-01/03 |
| A1 interactions | FR-DL, FR-IE |
| A1 "link back to source" | NFR-TR-01 |
| A1 future extensions | FR-WONT-04, FR-DEF-02 |
