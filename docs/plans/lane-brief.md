# Lane brief: rules for every parallel work package (WP1, WP2, WP3, WP4, WP6, WP7)

Every lane starts from `impl/increment-1` after the `wp0-freeze` tag. This brief collects the rules from plan §2 and the WP0 checkpoint that every lane follows. Where it and the plan differ, the plan wins.

## Read first
1. `AGENTS.md`
2. Plan `docs/plans/increment-1-implementation-plan.md`:
   - §2 (rules for every WP), §3.3 (assumptions) and §5 (layout and tooling);
   - your WP's section;
   - Appendix A rows tagged with your WP.
3. `docs/plans/wp0-completion-note.md`: WP0's contracts, its interpretations and UD-28/UD-29.
4. The design sections your WP section cites (`docs/architecture/revised-design.md`; PC = `docs/architecture/proposal-claude.md`).

## Branch and scope
- **Branch:** work on a branch named for your lane (`wp1-sources`, `wp2-rules`, `wp3-llm`, `wp4-commands`, `wp6-client`, `wp7-fixtures`). Commit there; commits stay local.
- **Hands off:** never push, never add a remote, never merge into `impl/increment-1`, never tag, and never change another branch. The integration owner merges each lane after its independent review.
- **Stay in your directories** (plan §4, collision control):

| Lane | Owns |
|---|---|
| WP1 | `server/sources/` (except the frozen files below), `test/unit/sources/` |
| WP2 | `server/rules/` (except `sm/`; you implement the bodies behind the frozen signatures), `test/unit/rules/` (add files; don't change WP0's), `docs/experiments/wp2-spike.md` |
| WP3 | `server/llm/` (except `requestKey.ts` and `providers/provider.ts`), `test/unit/llm/` |
| WP4 | `server/commands/` and `server/queries/` (bodies behind the frozen signatures), `server/store/` (except `migrations/001_init.sql` and `tableClasses.ts`), `test/commands/` |
| WP6 | `client/`, plus component tests under `client/src/` |
| WP7 | `fixtures/`, `test/golden/`, `scripts/fixture-tools.ts`, `.github/workflows/ci.yml`, the canary test in `test/arch/`, `docs/plans/wp7-5b-amendment-draft.md` |

- **No new dependencies.** Everything the plan's §5.2 approves for the lanes is installed. If you truly need another, stop that item and report it.

## Frozen contracts (WP0; plan §2.4)
These are frozen: `shared/**`, `server/rules/sm/**`, `server/store/migrations/001_init.sql`, `server/store/tableClasses.ts`, `server/sources/ports.ts`, `server/sources/fixture/control.ts`, `server/llm/requestKey.ts`, `server/llm/providers/provider.ts`, and the exported signatures in:
- `server/commands/{pipeline-api,spend-api,human-api,result}.ts`
- `server/queries/api.ts`
- `server/rules/{availability,materiality,decisionFlags,linkFlags,factKey}.ts`

You implement bodies, never signatures. If a contract blocks you, don't edit it: record the exact change you need, with the reason, under "Contract change requests" in your report, and carry on with the rest. The one exception is the Slack error taxonomy in `ports.ts`, which stays provisional until E-1. WP1 keeps the marker.

## How to work
- **Setup:** run `npm ci` once in your worktree.
- **Tests first** (plan §2.1):
  - Write your WP's "Tests first" list.
  - Run it and confirm each test fails on its assertion. Keep the counts for your report.
  - Then implement.
  - A test that needs a later WP is a todo tagged with that WP, for example `it.todo('[awaits WP5] …')`.
- **The gate:** `npm run gate` must be green before you finish. Never weaken or skip another lane's or WP0's tests to get there.
- **No live services:** never call Slack, GitHub or OpenAI. The only network use allowed is `npm ci`.
- **Never record live content** into `fixtures/` (R2-13).
- **Scenario literals** (persona names, channel names, field names, PR titles) never go in `server/` or `client/` (INV-20; an architecture test enforces this).
- **No secrets anywhere.** Build fake secret-shaped test strings at runtime, as `test/unit/config/config.test.ts` does, so a later gitleaks scan stays clean.
- **Where the plan and design are silent or contradict each other,** choose the smallest reading consistent with the design, write it down in your report, and don't invent requirements.

## Report when you finish
1. Your branch name and its commits.
2. What you built, per build step of your WP section.
3. Tests-first evidence: how many failed against stubs before you implemented, and the final counts per layer.
4. Todos left, by tag.
5. Each acceptance check of your WP, met or open, with evidence (test names or command output).
6. Contract change requests, if any.
7. Open questions and the interpretations you chose.
8. `npm run gate` summary output.
