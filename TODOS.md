# TODOs

## Refine the design system with `/design-consultation` (after the ASN-04 demo)

- **What:** Replace the minimal token set in `docs/architecture/revised-design.md` §13.2 (IBM Plex, the CSS-variable palette, spacing, radius, the chip and button components, now including `FilterChips`) with a full `DESIGN.md`. That means a researched type pairing, palette, component previews, and art direction for empty states.
- **Why:** The minimal tokens keep the parallel build consistent but are deliberately plain. A refined system helps the user study, the paper's figures and the final demo.
- **Pros:** A stronger visual identity, and one `DESIGN.md` that future agents read before touching the UI.
- **Cons:** About an hour of design work, plus restyling screens that are already built.
- **Context:**
  - Tokens: `docs/architecture/revised-design.md` §13.2.
  - Design decisions D1–D11, DR3-1…DR3-8 and DR4-1…DR4-6 (including the StatusChip variants of DR4-5): §13.1–§13.2.
  - Approved mockups: `docs/architecture/mockups/`.
  - Full review record: `docs/architecture/plan-review-2026-11-28.md`.
  - Decided by the owner on 2026-11-28 (design review D13).
- **Depends on:** Increment 1 being built and demoed.

## Show a PR's title after the raw cache expires (owner decision, Increment 1 sign-off)

- **What:** A saved card or link shows `#5` instead of the PR title once the 15-minute raw cache (`limits.evidence.ttlMinutes`) has expired or the server has restarted. Opening the card's evidence re-fetches the PR and the title returns. Seen on the hosted Railway app on 2026-12-01 (`docs/experiments/increment-1-screenshots/06-confirmed-after-redeploy.png`).
- **Why it happens:** The store keeps no PR titles (INV-15, NFR-PR-03: raw source data lives only in the short-lived cache). `server/queries/present.ts` `prSummary` falls back to `#<number>` when the cache has no entry.
- **Options:**
  - A. Accept for Increment 1 and note it in the demo script. Costs nothing, but a returning user sees a bare number on every first load.
  - B. Store the PR title (a derived label, like decision summaries) in the store. Needs the owner to amend NFR-PR-03 and a migration. Simple and fully offline-safe.
  - C. Re-fetch missing titles on read through the GitHub port. Keeps NFR-PR-03 intact, but makes read routes depend on a live source and adds requests (NFR-PR-01).
  - D. Fixture mode only: warm the cache from the fixture world at startup and after reset. Does not fix the 15-minute expiry, so it only helps the demo.
- **Recommendation:** B. A title is a label, not message, diff or file content, and the cost is one column and a one-line requirements amendment.
- **Depends on:** Owner choice. Architecture change, so no code until approved.

## Completed

- **TODO-R6: apply the round-6 eng-review corrections** (done 2026-11-29). `revised-design.md` gained the round-6 changes and a new §25; `requirements-analysis.md` is v1.7 (UD-27). Details and fingerprints: `docs/architecture/plan-review-2026-11-28.md`, "Implementation Tasks (round 6)".
- **TODO-R5: apply the round-5 eng-review corrections** (done 2026-11-29). `revised-design.md` gained the round-5 changes and a new §24; `requirements-analysis.md` is v1.6 (UD-25, UD-26). Details and fingerprints: `docs/architecture/plan-review-2026-11-28.md`, "Implementation Tasks (round 5)".
- **TODO-R4: apply the round-4 eng-review corrections** (done 2026-11-29). `revised-design.md` gained the round-4 changes and a new §23; `requirements-analysis.md` is v1.5 (UD-24). Details and fingerprints: `docs/architecture/plan-review-2026-11-28.md`, "Implementation Tasks (round 4)".
- **TODO-R3: apply the round-3 eng and design corrections** (done 2026-11-29). `revised-design.md` gained the round-3 changes and a new §22; `requirements-analysis.md` is v1.4 (UD-18…UD-23). Details and fingerprints: `docs/architecture/plan-review-2026-11-28.md`, "Implementation Tasks (round 3)".
