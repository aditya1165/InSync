# UI re-skin, Option 1: the template look on today's screens

**Status:** approved 2026-12-01; implementing on branch `ui/template-reskin` (Increment 2 committed first as `e50e920` on `impl/increment-1`, local only).
**Owner decisions so far:** Option 1 (re-skin, same screens and layouts) and Light + Dark themes with a toggle.
**Reference mockups:** `docs/architecture/mockups/reskin/catchup-option1-light.png` and `catchup-option1-dark.png` (HTML sources beside them). Option 2 mockups are kept there for the record.

## 1. Goal

Make the CAAC client look like `Template_past_project/ui_template` (InSync) while keeping CAAC's screens, layouts, behaviour, wording, accessibility rules and tests. Only the visual layer changes: the shell, colours, type, cards, chips, buttons, lists and diffs.

## 2. Scope

**In scope (all screens: Enter, persona picker, Catch-up, Decisions & links, Review queue, Dependencies, Facilitator, full-screen reset):**
- **Shell:** the template sidebar: the `</>` mark in a tilted rounded square plus a "CAAC" wordmark, a "Workspace" label, nav items with a filled active state and chevrons, the Review queue count as a pill, an Appearance (Light / Dark) switch and the persona card at the bottom. The same nav order and icons apply (D7).
- **Top bar:** a breadcrumb ("Workspace › <screen>") and a mode pill ("Live sandbox" or "Fixture scenario", from `me.mode`).
- **Page header:** a larger h1 (36px). On Catch-up, the freshness line moves under the h1 (as in the mockup); the controls stay on the right.
- **Components restyled in place:** cards (14px radius, soft shadow), card rows with coloured icon tiles, chips as tinted pills, buttons (primary / secondary / quiet / equal-weight review buttons), notices, the stage strip, excerpts and diffs, list/detail panels, tabs, filter chips, the segmented control, forms, the decisions table and the Enter / Facilitator boxes.
- **Themes:** Light (default) and Dark, chosen in the sidebar and remembered per browser (`localStorage`).

**Out of scope:** new screens or layouts (that was Option 2), any change to behaviour, server code, the API or the data. No copy changes beyond the few shell labels in §4.

## 3. Design-rule amendments needed (owner approval)

These approved rules in `docs/architecture/revised-design.md` change. I will record each as an amendment (UI-R1…UI-R4) in §13 instead of silently editing it:

| ID | Rule today | Change |
|---|---|---|
| UI-R1 | §13.1 restated contracts: "light theme only" | Light and Dark, with a toggle; Light is the default |
| UI-R2 | §13.2 tokens (D8): the IBM Plex palette, 6/8px radii, "no shadows except popovers" | The new token table (§5 here) in both themes; 9/14px radii; card shadows come only from `--shadow-card` / `--shadow-soft` tokens |
| UI-R3 | §13.2 type: IBM Plex Sans / Mono | Decision needed (§9, Q2): keep IBM Plex (recommended) or switch to the template's Inter / system font. The sizes stay: 16px body, 14px minimum, 20/24px headings, with h1 36px |
| UI-R4 | D7 brand: the `</>` mark | Kept; it gains the tilted frame and the "CAAC" wordmark |

Unchanged: the 4.5:1 contrast rule (now checked in both themes), the 2px `--accent` focus ring, status always icon + text, DR4-5 chip meanings (amber = act, history neutral), equal-weight review buttons, nothing preselected, evidence before the recommendation, and the 60/40 list/detail split.

## 4. New wording (goes into `shared/vocabulary.ts`, NFR-TR-03)

`shell.workspace` "Workspace", `shell.appearance` "Appearance", `shell.theme_light` "Light", `shell.theme_dark` "Dark", `shell.mode_live` "Live sandbox", `shell.mode_fixture` "Fixture scenario", plus an accessible name for the theme group, `shell.theme_group` "Colour theme". The breadcrumb reuses the `nav.*` labels.

## 5. Tokens (from the mockup stylesheet, all measured at 4.5:1 or better on every surface they sit on)

| Token | Light | Dark |
|---|---|---|
| `--bg` (page) / `--surface` (card) / `--sunken` / `--selected` | #F3F7FB / #FFFFFF / #F3F8FB / #E7F4FB | #05080F / #0A1122 / #0D162A / #11203D |
| `--border` / `--border-strong` | #D8E5EE / #C3D5E2 | #1A2947 / #23375B |
| `--text` / `--text-body` / `--text-muted` / `--text-faint` | #152F45 / #344D62 / #4F677B / #566D80 | #F8FAFC / #CBD5E1 / #94A3B8 / #8796AE |
| `--accent` (+ white text on it 5.6:1) | #0A6F96 | #00F2FE (gradient from #0284C7 on primary buttons, dark text) |
| `--ok` / `--warn` / `--danger` | #087C55 / #995500 / #B91C1C | #34D399 / #FBBF24 / #F87171 |
| Tints for ok / warn / danger / accent | #E3F5EC / #FCF3DF / #FCEBED / #E7F4FB | #0D281E / #2A1F0A / #2A1215 / #11203D |
| Slack / GitHub source colours (icon tiles only) | #A72E6B / #0A6F96 | #F472B6 / #38BDF8 |
| Diff add / remove / highlighted line | tinted rows + 3px coloured left border | the same, dark tints |

Existing token names (`--bg`, `--surface`, `--border`, `--text`, `--text-muted`, `--accent`, `--ok`, `--warn`, `--danger`, `--diff-add`, `--diff-remove`, `--highlight`, `--notice-*`, `--info-*`) stay, so most of `app.css` keeps working; new ones are added.

## 6. Changes by file

| File | Change |
|---|---|
| `client/src/styles/tokens.css` | Light values under `:root`, dark values under `:root[data-theme="dark"]`, new tokens from §5 |
| `client/src/styles/app.css` | Restyle the shell, header, cards, rows, chips, buttons, notices, stage strip, excerpts, lists, tables, tabs, forms, Enter and Facilitator |
| `client/src/app/Shell.tsx` | The sidebar structure (wordmark, labels, chevrons, count pill), the theme switch, the persona card, and a new top bar with the breadcrumb and mode pill |
| `client/src/app/theme.ts` (new) | Read and save the theme (`localStorage`, default Light), set `data-theme` on `<html>`; applied in `main.tsx` before the first render to avoid a flash |
| `client/src/components/ChangeCard.tsx` | Row icons in coloured tiles; no change to content or order |
| `client/src/screens/*.tsx` | Class-name tweaks only where the header layout needs it (Catch-up: freshness under the h1). No logic changes |
| `shared/vocabulary.ts` | The keys in §4 |
| Fonts | Depends on Q2 (§9). Either nothing changes, or `@fontsource/inter` is added and IBM Plex Sans is removed |

## 7. Tests and verification

- **`client/src/styles/tokens.test.tsx`:** rewritten for the new tables. It checks every token in both themes, checks contrast for every text/surface pair in both themes, keeps the focus-ring check, and replaces "no shadows except popovers" with "shadows only through tokens".
- **`client/src/app/a11y.test.tsx`:** the `</>` mark and nav-icon checks stay. It adds checks for the theme switch (`aria-pressed`, keyboard use, persistence) and runs axe in both themes.
- **Component tests:** expected to pass unchanged, because DOM roles, names and wording stay. Any test tied to a class name or markup I change is updated in the same step and noted.
- **E2E (Playwright):** the fixture walkthrough passes. It runs once in Dark, and a browser axe contrast run covers both themes.
- **`npm run gate`** is green before I call the work done.
- **Visual check:** screenshots of every screen in both themes at 1280 and 1440px, compared against the mockup. I'll look for overlaps (the 1440px chip and Dependencies path fixes must hold).

## 8. Risks

1. **The presentation shows today's UI.** The deck's screenshots and the two demo videos (`presentation/`) will no longer match the app. The fix is to re-capture them after the re-skin (`presentation/build/capture.ts`); the live recordings need the Slack sandbox, which works only until **Dec 8**. Otherwise, keep presenting from today's UI on `impl/increment-1`.
2. **Uncommitted Increment 2 work.** `CatchUp.tsx`, `Facilitator.tsx` and `app.css` already have uncommitted changes that the re-skin also edits. Mixing the two makes both hard to review or roll back. Recommendation: commit Increment 2 first, then re-skin on its own branch (§9, Q1).
3. **The lint gate and untracked folders.** `eslint .` lints `**/*.{ts,tsx,js,cjs}` and does not ignore `Template_past_project/` or `presentation/`. Before I start, I'll check whether these untracked folders already break `npm run gate`; if so, I'll add them to the ESLint ignores (your call; it's one line).
4. **The other screens have no mockup yet.** Only Catch-up was mocked. They use the same shared classes, so they follow automatically, but if you want to see Decisions & links and Review queue before I build, I can mock them the same way (about 20 minutes).

**Estimate:** about half a day, plus the presentation re-capture if wanted.

## 9. Owner answers (2026-12-01)

- **Q1:** yes. Increment 2 is committed locally; the re-skin is on `ui/template-reskin`.
- **Q2:** keep IBM Plex Sans / Mono (UI-R3 resolved: no font change).
- **Q3:** the demos follow `~/Downloads/InSync_Final_Presentation_v2.pdf`, not the old CAAC deck. Record the re-skinned CAAC app on its own scenario (PR #11, DEC-1, ProfileSettings), following the deck's interaction flows (slide 7: select task → catch up → open the PR → inspect the contract diff → read next steps; slide 8: why did this change → the decision linked to the PR → inspect both sources → confirm the link). Output: two silent 30–60 s MP4s, a 10–15 s preview for slide 1, poster images, and replacement text for slides 7–8 (they name ProductList, PR #1 and DEC-15). Mapping: `docs/final-presentation-backend-scenarios.md`.
- **Q4:** not answered; building directly.

## 10. Original questions

- **Q1, git:** Commit the Increment 2 work locally (no push; leaving out `Template_past_project/`, `presentation/` and `.DS_Store`), then build on a new local branch `ui/template-reskin`? *(Recommended: yes. Today's UI stays on `impl/increment-1` for the demo.)*
- **Q2, font:** Keep IBM Plex Sans / Mono (no new dependency; the mockups used the template's Inter / system font, and the look barely changes), or switch to Inter? *(Recommended: keep IBM Plex.)*
- **Q3, presentation:** Re-capture the deck's screenshots and demo videos after the re-skin, or keep presenting with today's UI?
- **Q4, mockups:** Mock Decisions & links and Review queue first, or go straight to implementation?
