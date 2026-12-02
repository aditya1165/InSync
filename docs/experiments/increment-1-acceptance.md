# Increment 1 acceptance record

## Local fixture handover · December 1, 2026

The fixture application is available locally and on Railway Limited Trial. The E-1 sandbox checks and the planned Slack token revocation date are recorded. The fixed-origin probe passed E-6. The deployed Chrome walkthrough and SQLite persistence checks passed. Owner sign-off remains open. [Run the fixture application](../../README.md) · [E-6 results](e6-host-check.md) · [Deployed app](https://caac-fixture-production.up.railway.app/)

| Check | Local result |
|---|---|
| `npm run gate` | Type-checking, lint, and dependency rules passed. 1,056 unit, 175 command, 223 golden, 32 API, 86 architecture, 220 component, and 8 Chromium tests passed. The gate reported zero tagged todos. |
| Browser walkthrough and accessibility | The tests exercised task selection, evidence, review saves, decisions, the queue, reset with each variant, the participant-session reset, and the study persona lock. Keyboard, focus, live-region, notice order, and axe checks ran in Chromium. [Browser tests](../../e2e/fixture-walkthrough.spec.ts) |
| Real fixture application without network access | The Docker image refused startup without the volume marker. With the marker in place, it served the SPA, finished the profile scenario with two cards in 10.4 seconds (250 ms polling), and restored the same run and cards after restart on SQLite. The API gate verifies the first stage appears within one second. [Offline smoke](../../scripts/offline-fixture-smoke.ts) · [Run API tests](../../test/api/tier-a.test.ts) |
| Source and host probes | E-1 verified Slack reads, edits, deletions, access loss and 30 consecutive successful thread reads. The fixed-origin E-6 probe verified same-origin checks, HTTPS, cookie flags, polling, the volume marker and SQLite persistence through two Railway redeployments. [E-1](e1-slack-smoke.md) · [E-6](e6-host-check.md) |
| Railway ingress | The production image started with the approved Railway settings on offline loopback and rejected invalid configurations. The API tests verified exact Host and Origin, edge IP validation and rate-limit behavior for sign-in and run triggers. [Ingress implementation and evidence](e6-host-check.md#increment-1-railway-ingress) |
| Secret scan | The predeploy scan with Gitleaks 8.30.1 reported no findings in the tracked and unignored working files or across all 63 commits reachable from local Git refs. The configured exception applies to the exact `requestKey` SHA-256 field in the offline fixture paths. [Gitleaks configuration](../../.gitleaks.toml) |

## Railway deployment · December 1, 2026

The owner separately approved the full app deployment on Railway Limited Trial and selected Chrome for the hosted browser checks. The app uses one replica in its own Railway project environment, one public HTTPS domain, a 500 MB volume at `/data`, and no public TCP proxy. `/api/health` reported the database healthy in fixture mode. HTTP redirected to HTTPS, and the HTTPS response included HSTS and `Cache-Control: no-store`. [Deployed app](https://caac-fixture-production.up.railway.app/)

Railway rejected the Docker `VOLUME` instruction on the first build. The upload bundle removed that directive and used the Railway volume. Its SHA-256 source manifest digest was `b4bd055a93ed8c92da75eb7f14be98ca6bc2254fa6e670bbbd8176b17b404954`. The first successful release, `398179e0-184f-49be-abc5-378d559079d4`, used a one-time start command that checked the real `/data` mount before writing `.volume-marker`. The app then used its ordinary startup guard. [Using Railway volumes](https://docs.railway.com/volumes)

The independent ingress review found two evidence gaps. The owner approved using Chrome for the hosted rerun, and the fixed-origin E-6 probe now has a reproducible patch that passed the offline container smoke. The review found no code issues in the ingress change. Two existing API tests could not create temporary directories in the review sandbox and passed in the repository gate. [E-6 verification](e6-host-check.md#fixed-origin-probe--december-1-2026)

### Hosted Chrome walkthrough

| Check | Result and evidence |
|---|---|
| Entry, task and evidence | Signed in to a fresh session, chose Alex, selected the profile task, saw stage announcements and two cards, and expanded the in-app evidence. [Catch-up and evidence](increment-1-screenshots/01-catchup-evidence.png) |
| Careful review | Confirmed a card, undid the confirmation, marked it Not relevant, set a one-hour reminder on the other card and reached the caught-up state. Read a decision's source thread and inspected the review queue and dependencies. [Decisions & links](increment-1-screenshots/02-decisions-and-links.png) · [Review queue](increment-1-screenshots/03-review-queue.png) · [Dependencies](increment-1-screenshots/04-dependencies.png) |
| Facilitator and study sessions | Reset through the UI with None, 5a and 5b. The old participant session showed the reset message. A newly signed-in participant was locked to Alex, and the API rejected switching to Priya. The facilitator export contained evidence events for two distinct participant sessions. The 5a run returned an unverified agreement for the email-badge thread. The 5b run showed the alternate link to PR #11. [Facilitator reset](increment-1-screenshots/05-facilitator-study-lock.png) |
| State across redeploy | Returned to None and saved Alex's profile Catch-up as Ready with two cards and a confirmed PR #5 review. Deployment `8d1f6796-e1dd-4ae4-b029-f4d84b9d3834` preserved the run and review. A fresh upload of the same bundle activated the ordinary `node server/main.ts` command in deployment `69bd32fc-2242-407b-9da7-ff7153b301aa`. Chrome 158.0.8127.38 signed in again, loaded run `6ed33208-fadc-4e29-a24e-b3d34eefccab` with the same two cards and confirmed outcome, and showed the Undo action. The final deployment reported one replica in IAD and healthy SQLite. [Saved review after redeploy](increment-1-screenshots/06-confirmed-after-redeploy.png) |

The deployed walkthrough used the fixture app's published controls. The next-day window and controlled source edits, deletions and evidence-expiry scenarios have local golden and browser coverage. [Golden restart and evidence tests](../../test/golden/tier-e/evidence-restart.test.ts) · [Local browser tests](../../e2e/fixture-walkthrough.spec.ts)

Chrome exposed three display issues. [Decisions screenshot](increment-1-screenshots/02-decisions-and-links.png) · [Dependencies screenshot](increment-1-screenshots/04-dependencies.png) · [Restart screenshot](increment-1-screenshots/06-confirmed-after-redeploy.png)

| Issue | Status |
|---|---|
| At 1440 px, the status chips overlap the Linked PRs column with the decision panel open. | Fixed locally in `client/src/styles/app.css` (chips wrap inside their cell). Not yet redeployed. |
| A long file path overflows the Dependencies detail panel. | Fixed locally (`minmax(0, 1fr)` column, wrapping values). Not yet redeployed. |
| Saved cards show the PR number in place of the title after a restart or once the 15-minute raw cache expires. | Open. The store keeps no PR titles by design (INV-15, NFR-PR-03). It needs an owner decision: see the TODO "Show a PR's title after the raw cache expires" in `TODOS.md`. |

A Chromium test in `e2e/fixture-walkthrough.spec.ts` ("layout at 1440 px") fails on the old styles and passes on the fix.

The owner separately approved the task-picker label update. Chrome verified that deployment `94f0b456-2e16-41b5-93c3-2a23f9420236` shows **Select a task** before a choice, still lists all three Alex task titles, and opens the same saved profile run with two cards and the confirmed review.

## Requirement evidence

[Design §20](../architecture/revised-design.md#20-traceability-all-118-requirement-and-constraint-ids) maps each requirement to its components and proof methods. [Plan Appendix A](../plans/increment-1-implementation-plan.md#appendix-a--design-14-required-proof--work-packages) maps the testable criteria to suites. [Plan Appendix B](../plans/increment-1-implementation-plan.md#appendix-b--design-20-components--work-packages) maps the components to work packages.

| Proof method | Local evidence |
|---|---|
| Tu, Tg | [Unit tests](../../test/unit), [command tests](../../test/commands), [golden scenario and barrier tests](../../test/golden), and [component tests](../../client/src). The state-table proof combines the API cases, client-rendering tests, and the browser-only checks specified by plan A-4. |
| Ta, Tx | [API tests](../../test/api) and [architecture tests](../../test/arch) cover session and persona boundaries, request and response schemas, read-only source ports, commands, and dependencies. |
| D | The local Chromium walkthrough, offline image smoke and hosted Chrome walkthrough cover fixture operation. Screenshots and SQLite redeploy evidence are recorded above. The owner chose Chrome for this hosted pass. |
| E-2, E-7 | [Contract parser spike](wp2-spike.md) and [LLM unit tests](../../test/unit/llm), including redaction. |

### Inspection checklist

- [x] Evidence excerpts and original-source links are present. Required uncertainty and decision labels come from the shared vocabulary. The browser checks exercise the keyboard path, ordered notices and focus. `FR-CU-04`, `FR-IE-05`, `FR-DL-07`, `NFR-TR-03`, `NFR-TR-05`, `NFR-US-01`–`03`. [Evidence route](../../server/http/routes/evidence.ts) · [Vocabulary](../../shared/vocabulary.ts) · [Browser tests](../../e2e/fixture-walkthrough.spec.ts)
- [x] Fixture reset loads the scenario baseline, and mapping versions carry their verification state. Fixture personas and source allowlists come from configuration. Source scope and bounded lookback are enforced in the pipeline and guards. `FR-DM-05`, `FR-DM-06`, `FR-SRC-03`, `FR-SRC-04`, `FR-ID-03`, `NFR-PR-01`. The owner plans to revoke the Slack sandbox token on December 8, 2026. [Fixtures](../../fixtures/README.md) · [Configuration](../../config) · [Source guards](../../server/sources/guards.ts) · [Revocation date](../../README.md#verification)
- [x] The source interfaces are read-only. The fixture architecture has no live writes, automatic source edits, background ingestion, developer scoring, or private-message inputs. The stored input evidence uses identifiers and digests. `FR-IE-08`, `FR-RV-08`, `FR-DEF-01`–`03`, `FR-WONT-01`–`05`, `NFR-SF-01`, `NFR-SF-02`, `NFR-PR-03`, `CON-06`. [Source ports](../../server/sources/ports.ts) · [Schema](../../server/store/migrations) · [Architecture tests](../../test/arch)
- [x] The README records local and hosted configuration, secrets, one instance and one database, the offline fallback, and potential LLM provider retention. OpenAI and live source integrations are Increment 2. The shared contracts and CI definition are in the repository. `NFR-PR-04`, `NFR-SEC-01`, `NFR-SEC-04`, `NFR-CO-02`, `NFR-DP-03`, `NFR-MT-01`, `CON-02`–`05`, `CON-07`. Host TLS passed under E-6. [README](../../README.md) · [Shared contracts](../../shared) · [CI](../../.github/workflows/ci.yml) · [E-6 results](e6-host-check.md)
- [ ] `NFR-US-05` is a Could item. Relative timestamps with absolute local time on hover remain open.

## Remaining for Increment 1 sign-off

1. Redeploy the CSS fix to Railway and re-check the Decisions and Dependencies screens at 1440 px in Chrome.
2. Choose how to handle the missing PR title (`TODOS.md`), or accept it for Increment 1.
3. Obtain owner sign-off. GitHub publishing, a remote and merging to `main` require separate approval.

Design §14.88 and experiments E-3, E-4, E-5, E-8 and E-10, including the LLM eval (Ev), are scheduled for Increment 2. The §14.12 study pilot and the study and measurement methods (U, A) remain open. Local test results cover the corresponding application and logging behavior where the plan assigns those to Increment 1.
