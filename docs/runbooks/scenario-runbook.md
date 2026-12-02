# Scenario runbook: Slack sandbox and demo-target repo

| | |
|---|---|
| Status | **Proposed**, 2026-11-29, for owner review. Part B step 7 (rate limit) added 2026-11-29 under decision P-6 of `docs/plans/increment-1-implementation-plan.md`. Fills FR-EV-01 ("the reference scenario exists in the sandbox Slack workspace and the demo-target repo, and can be rebuilt from a documented runbook") and MIS-13. |
| Source | `docs/requirements-analysis.md` §12 (scenarios S-1…S-5), `docs/architecture/revised-design.md` (§1 credentials, §5 window and lookback, §6 contract rules, §19 E-1). |
| Who does what | People post the Slack messages from their own accounts and click the GitHub buttons. CAAC never writes to Slack or GitHub (NFR-SF-01); its tokens stay read-only. Creating the demo-target repo needs the owner's approval (CON-05). |
| One source of truth | The hand-written fixtures (WP7) copy this runbook's text, authors and structure exactly, so fixture mode and live mode show the same scenario. Never record live Slack content into `fixtures/` (R2-13). |

## When you need each part

| Part | Needed for | When |
|---|---|---|
| A. Slack sandbox setup | E-1 and everything live | Increment 1, alongside WP0 |
| B. E-1 live Slack check | Freezing the Slack port contract | Increment 1, alongside WP0 (about 15 minutes) |
| C. Scenario conversations | Live demo, Increment 2 | Before Increment 2, within 14 days of the demo |
| D. Demo-target GitHub repo | Live demo, Increment 2, E-8 | Before Increment 2 (owner approval first) |
| E. CAAC configuration and baseline | Both modes | WP0 (config shape), WP4/WP7 (seed) |

Increment 1 (WP0…WP7) runs entirely on hand-written fixtures and needs no Slack or GitHub data except Part B.

## Cast (personas)

Three people, each with a Slack account and a GitHub account. Use real teammates or extra accounts you control; each account needs its own email address. Two different Slack authors are required: S-1 needs agreement from someone other than the proposer, and S-2 needs a non-agreeing reply from a second person. A script posting as one bot would make every message come from the same author and break both scenarios.

| Persona | Role | Slack | GitHub | Takes part in |
|---|---|---|---|---|
| Alex | Frontend developer; the catch-up user (study participants role-play Alex) | posts only off-topic chat | assignee of the frontend issues | S-4 chat; owns the tasks |
| Priya | Backend lead; proposes changes, verifies S-1 in the baseline | proposes in S-1, S-2, S-3, S-5b | author of the backend PRs | S-1, S-2, S-3, S-5b |
| Sam | Backend developer | agrees in S-1 and S-5b, hesitates in S-2 | author of the noise PRs | S-1, S-2, S-4, S-5b |

Alex stays out of the S-1 and S-2 threads on purpose: the scenario is a developer catching up on decisions made while they were away, and it exercises the "You weren't in this thread" warning (FR-DL-13).

After the accounts exist, record each persona's name, role, Slack user ID and GitHub login in `config/roster.json` (FR-ID-03). The Slack user ID is under the person's profile → ⋮ → "Copy member ID".

## Part A. Slack sandbox setup (one time)

1. **Workspace.** Create a new free Slack workspace for the project (recommended), or use dedicated channels in the existing workspace. Real team conversations must never be readable by CAAC (HA-03).
2. **Channels.** Create these public channels:

   | Channel | Whitelisted in CAAC? | Bot invited? | Purpose |
   |---|---|---|---|
   | `#backend-api` | yes | yes | S-1, S-2, S-5b, S-4 chat |
   | `#frontend` | yes | yes | S-4 chat |
   | `#product-internal` | **no** | **no** | S-3's thread that CAAC must not be able to read |
   | `#caac-e1` | only during E-1 | yes | scratch channel for E-1's checks, including deletions |

3. **Slack app.** At api.slack.com → Your Apps → Create New App → From scratch, name it "CAAC (read-only)" and pick the workspace. Under OAuth & Permissions → Bot Token Scopes, add read-only scopes only. These should be enough for public channels; E-1 confirms them:
   - `channels:history` (messages and thread replies)
   - `channels:read` (channel info)
   - `reactions:read` (reactions)
   - `users:read` (user IDs and display names)

   Do **not** add any `chat:write`, `reactions:write` or other write scope (INV-01).
4. **Install** the app to the workspace and copy the Bot User OAuth Token (`xoxb-…`). Store it only as an environment secret (NFR-SEC-01), never in the repo. Write down the date you will uninstall the app; the README records it as the token's revocation date (D12, UD-11).
5. **Invite the bot** with `/invite @CAAC (read-only)` in `#backend-api`, `#frontend` and `#caac-e1`. Do not invite it to `#product-internal`.
6. **Record the channel IDs** (channel name → View channel details → bottom of the About tab) in the CAAC whitelist config: `#backend-api` and `#frontend` (plus `#caac-e1` only while E-1 runs).

## Part B. E-1 live Slack check (Increment 1, about 15 minutes)

Run every step in `#caac-e1` so the scenario channels are never damaged. Record each result (what the API returned, verbatim error codes) in `docs/experiments/e1-slack-smoke.md`; §4 and §5 of the design depend on them (X7, X9, PA6-1).

1. **Root, reply, reaction, permalink**
   - Priya posts: `E-1 check: this is a root message.`
   - Sam replies in that thread: `E-1 check: this is a reply.`
   - Alex adds a 👍 reaction to the root.
   - Copy the root's link (⋮ → Copy link).
   - Check with the bot token: the root, the reply and the reaction are readable with their user IDs; the link has the same format as CAAC's URL builder produces.
2. **Edit.** Priya edits her root (add " (edited)"). Check that the edited text is returned while the message timestamp stays the same (the reason for V3's digests).
3. **Deleted reply, thread still readable**
   - Priya posts a new root `E-1 check: reply-deletion thread.`; Sam replies `delete me`; Sam deletes that reply.
   - Record what reading the thread returns: the reply simply missing, or a placeholder.
4. **Deleted root without replies.** Priya posts `E-1 check: lone root.` and deletes it. Record the error when CAAC reads that thread by its timestamp (expected: a thread-level "not found", such as `thread_not_found`).
5. **Deleted root with replies.** Priya posts a root, Sam replies, Priya deletes the root. Record whether Slack returns a "This message was deleted" placeholder with the replies, or an error.
6. **Channel the bot can't read.** Create `#caac-e1-left`, invite the bot, post one message, then remove the bot (`/remove @CAAC (read-only)`). Record the error when reading that channel (expected: a channel-level or access error, such as `not_in_channel` or `channel_not_found`). CAAC must treat this as a failure, never as a deletion.
7. **Rate limit.** Nobody posts anything. The script reads the step 1 thread with `conversations.replies` 30 times in a row, without pausing. Record whether any read returns HTTP 429; if one does, record which read it was and the `Retry-After` value.
8. Remove `#caac-e1` from the whitelist afterwards.

## Part C. Scenario conversations (before Increment 2)

**Timing.** Slack messages can't be backdated. A first catch-up covers the last 14 days (design §5), and older thread starts are read only within the 30-day lookback (UD-17). Post the scenario within the 14 days before a live demo, or re-post it. Cases that need old or next-day content (a reply on a thread older than the window, the "next day" catch-up) are covered by fixture tests, not by the live seed.

**Order.** Post all threads first, then copy the permalinks that Part D needs (T1 and T3). Never edit or delete a scenario message after posting: an edit makes CAAC show "Changed since analysis" (V3), and a deletion shows "Deleted in Slack" (X9).

### T1, S-1: confirmed decision, breaking rename (`#backend-api`)
1. **Priya** (root):
   > Proposal: in `GET /users/{id}`, replace `user_name` with `display_name` in the profile response. `user_name` is the login handle and we keep showing it as the person's name. Plan: rename it in the serializer and `openapi.yaml` in one PR this week, no alias.
2. **Sam** (reply):
   > Agreed. Ship the contract and the serializer change together so the frontend can switch in one go.
3. **Sam** adds a ✅ reaction to the root.
4. Copy the root's link: **T1 permalink** (Part D, PR-A).

### T2, S-2 and S-5a: unresolved discussion, additive change (`#backend-api`)
1. **Priya** (root):
   > Consider adding `email_verified` (boolean) to the `GET /users/{id}` profile response, so the profile page can show a verification badge.
2. **Sam** (reply, deliberately **not** agreement; the planted error 5a cites it):
   > Maybe, but I'd rather wait until we know where verification status will live. Let's revisit after the auth refactor.

### T3, S-3: thread CAAC must not read (`#product-internal`, not whitelisted)
1. **Priya** (root):
   > Notification preferences: we're replacing `email_opt_in` with a `channels` object (`email`, `push`) in `GET /notifications/preferences`.
2. Copy the root's link: **T3 permalink** (Part D, PR-C).

### T4, S-4: noise (both channels)
- `#backend-api`, **Sam**:
  > Reminder: standup moves to 10:30 tomorrow.
- `#frontend`, **Alex**:
  > Does anyone have the link to the new icon set?
- `#frontend`, **Priya** (reply to Alex):
  > It's pinned in the channel details.

### T5, S-5b: a decision with no explicit PR reference (`#backend-api`)
1. **Priya** (root):
   > Decision: every list endpoint, starting with `GET /orders`, returns `created_at` as an ISO 8601 UTC string, for example `2026-11-20T14:05:00Z`.
2. **Sam** (reply):
   > +1, agreed.

No PR body may mention T5 or its link. T5 names the orders list endpoint, so it is checked for Alex's order-history task (issue #4). The planted error 5b (fixture mode only) links T5 to PR-G, which is wrong: PR-G changes how the CSV export shows dates, not what the API returns.

## Part D. Demo-target GitHub repo (before Increment 2; owner approval first)

1. **Create the repo** `caac-demo-target` (private recommended) with default branch `main`. Add Alex, Priya and Sam as collaborators (HA-08).
2. **Initial commit on `main`** with this layout:

   ```
   backend/openapi.yaml                         the contract (configured contract path)
   backend/src/serializers/userSerializer.ts
   backend/src/routes/users.ts
   backend/src/routes/notifications.ts
   backend/src/routes/orders.ts
   backend/src/export/ordersCsv.ts
   frontend/src/hooks/useUserProfile.ts
   frontend/src/hooks/useNotificationPreferences.ts
   frontend/src/hooks/useOrders.ts
   frontend/src/components/ProfileSettings.tsx
   frontend/src/components/NotificationPreferences.tsx
   frontend/src/components/OrderHistory.tsx
   README.md
   .github/workflows/ci.yml
   ```

   `backend/openapi.yaml`: keep every `$ref` local (`#/…`). An external `$ref` makes CAAC report "Impact uncertain" by design (R2-5).

   ```yaml
   openapi: 3.0.3
   info:
     title: Demo API
     version: 1.0.0
   paths:
     /users/{id}:
       get:
         operationId: getUserProfile
         parameters:
           - name: id
             in: path
             required: true
             schema:
               type: string
         responses:
           "200":
             description: The user's profile
             content:
               application/json:
                 schema:
                   $ref: "#/components/schemas/UserProfile"
     /notifications/preferences:
       get:
         operationId: getNotificationPreferences
         responses:
           "200":
             description: The user's notification preferences
             content:
               application/json:
                 schema:
                   $ref: "#/components/schemas/NotificationPreferences"
   components:
     schemas:
       UserProfile:
         type: object
         required: [id, user_name, avatar_url]
         properties:
           id:
             type: string
           user_name:
             type: string
           avatar_url:
             type: string
       NotificationPreferences:
         type: object
         properties:
           email_opt_in:
             type: boolean
   ```

   `frontend/src/components/ProfileSettings.tsx`: the read `profile.user_name` is on a mapped response identifier (`profile`), so CAAC cites this line (C4, D20).

   ```tsx
   import { useUserProfile } from "../hooks/useUserProfile";

   export function ProfileSettings({ userId }: { userId: string }) {
     const { data: profile } = useUserProfile(userId);
     if (!profile) return <p>Loading…</p>;
     return (
       <section>
         <h2>Profile settings</h2>
         <label>Name</label>
         <p>{profile.user_name}</p>
         <img src={profile.avatar_url} alt="" />
       </section>
     );
   }
   ```

   `frontend/src/components/NotificationPreferences.tsx`:

   ```tsx
   import { useNotificationPreferences } from "../hooks/useNotificationPreferences";

   export function NotificationPreferences() {
     const { data: prefs } = useNotificationPreferences();
     if (!prefs) return <p>Loading…</p>;
     return (
       <label>
         <input type="checkbox" checked={prefs.email_opt_in} readOnly /> Email me updates
       </label>
     );
   }
   ```

   `frontend/src/components/OrderHistory.tsx` (issue #4; it reads the `GET /orders` response through `useOrders`):

   ```tsx
   import { useOrders } from "../hooks/useOrders";

   export function OrderHistory() {
     const { data: orders } = useOrders();
     if (!orders) return <p>Loading…</p>;
     return (
       <section>
         <h2>Order history</h2>
         <ul>
           {orders.items.map((order) => (
             <li key={order.id}>
               {order.id}: {new Date(order.created_at).toLocaleDateString()}
             </li>
           ))}
         </ul>
       </section>
     );
   }
   ```

   `frontend/src/hooks/useOrders.ts` (the `GET /orders` hook):

   ```ts
   import { useEffect, useState } from "react";

   export interface OrderSummary {
     id: string;
     total: number;
     created_at: string;
   }

   export function useOrders() {
     const [data, setData] = useState<{ items: OrderSummary[] } | null>(null);
     useEffect(() => {
       fetch("/orders")
         .then((response) => response.json())
         .then(setData);
     }, []);
     return { data };
   }
   ```

   The hooks call the three endpoints; the backend files only need enough code to make each PR's diff realistic. Keep every file small: GitHub can omit the patch for large files (HA-04), and E-8 checks that each demo PR's patch is present and complete.

3. **Issues (tasks).** A persona's tasks are the issues assigned to its GitHub login (FR-ID-04).

   | Issue | Title | Assignee |
   |---|---|---|
   | #1 | Build profile settings component | Alex |
   | #2 | Build notification preferences component | Alex |
   | #3 | Tidy the user serializer | Priya |
   | #4 | Build order history component | Alex |

4. **Pull requests.** Create them after Part C, so the T1 and T3 links exist. Each PR is its own branch from `main`.

   | PR | Branch | Author | Title | Change | Body | State | Scenario |
   |---|---|---|---|---|---|---|---|
   | A | `rename-display-name` | Priya | Update user profile API response | In `openapi.yaml`, `user_name` → `display_name` (in `required` and `properties`); same rename in `userSerializer.ts`. The frontend is **not** changed | `Renames user_name to display_name in GET /users/{id}, as agreed in <T1 permalink>.` | open | S-1 (breaking, cited, High-confidence link) |
   | B | `add-email-verified` | Priya | Add email verified field to profile API response | Add `email_verified: { type: boolean }` to `UserProfile`; serializer adds the field | `Adds email_verified to the profile response.` (no thread link) | open | S-2 (non-breaking; "Possible match — not verified") |
   | C | `notification-channels` | Priya | Change notification preferences API | Replace `email_opt_in` with `channels: { type: object, properties: { email: boolean, push: boolean } }` in `NotificationPreferences` | `Moves notification preferences to a channels object, see <T3 permalink>.` | open | S-3 ("Evidence unavailable"; mapping not verified) |
   | D | `readme-typos` | Sam | Fix typos in README | `README.md` only | short | merged | S-4 noise |
   | E | `ci-cache` | Sam | Cache dependencies in CI | `.github/workflows/ci.yml` only | short | merged | S-4 noise |
   | F | `orders-refactor` | Sam | Refactor order totals calculation | `backend/src/routes/orders.ts` only, no contract change | short | merged | S-4 noise (outside the mapped endpoints) |
   | G | `orders-export-dates` | Priya | Format order timestamps in the admin export | `backend/src/export/ordersCsv.ts` formats `created_at` as local time and notes that the rows are the `GET /orders` list rows; no contract change | `Shows order dates in the admin's local time in the CSV export, using the same rows as GET /orders.` (no thread link, no DEC-n) | open | S-5b's wrong link (fixture variant only); a candidate PR for issue #4 because it names the orders list endpoint |

5. **Optional day-two steps** (live demo of re-review; design §14 D14): push a whitespace or comment-only commit to PR-A (CAAC must not re-queue the review), then push a commit to PR-A that also renames `avatar_url` (CAAC must show "Updated since your review").
6. **Token.** Create a fine-grained personal access token limited to this one repo, with read-only Contents, Pull requests, Issues and Metadata, and an expiry date (D12). Store it only as an environment secret.
7. **Record** the repo owner and name, the default branch and the contract path `backend/openapi.yaml` in CAAC's config.

## Part E. CAAC configuration and baseline (no Slack or GitHub writes)

These are CAAC's own config and seed data, not Slack or GitHub content.

- **Roster** (`config/roster.json`): Alex, Priya and Sam with role, Slack user ID and GitHub login. The study persona is Alex.
- **Whitelists:** channels `#backend-api` and `#frontend`; the repo `caac-demo-target`.
- **Baseline seed** (loaded by reset, FR-DM-05, FR-EV-04):
  - Mapping ProfileSettings (`frontend/src/components/ProfileSettings.tsx`) → `GET /users/{id}`, response identifiers `profile`, `useUserProfile`, **verified** by Priya.
  - Mapping NotificationPreferences (`frontend/src/components/NotificationPreferences.tsx`) → `GET /notifications/preferences`, response identifiers `prefs`, `useNotificationPreferences`, **not verified**.
  - Mapping OrderHistory (`frontend/src/components/OrderHistory.tsx`) → `GET /orders`, response identifiers `orders`, `useOrders`, **verified** by Priya.
  - Task links: issue #1 → ProfileSettings; issue #2 → NotificationPreferences; issue #4 → OrderHistory.
  - The T1 decision, verified as **Confirmed** by Priya (S-1's "seeded baseline").
- **Fixtures (WP7):** one file set per thread and PR above, with the same text, authors (pseudonymized per thread) and structure, timestamps relative to "now" (the fixture adapters rebase them), and the planted variants 5a (T2 read as likely agreed, citing Sam's reply) and 5b (T5 judged as implemented by PR-G; without the variant the pair is judged unrelated and no link is shown).

## Part F. Reset and rebuild

- **Between study sessions** only CAAC's app state is reset (facilitator reset, FR-EV-04); the Slack and GitHub content stays the same for every participant (HA-15).
- **If the scenario content is damaged** (an edited or deleted message, a closed PR): archive the affected channel and re-post its threads from Part C, or close the PR and recreate it from Part D, then update the permalinks in PR bodies and in the fixtures' references.
- **Before a live demo:** check that every Part C message is less than 14 days old; re-post if not.

## Checklist

- [x] Three Slack and GitHub accounts (Alex, Priya, Sam) recorded in the live roster. The Slack account named `karthik` plays Priya.
- [x] Slack sandbox configured. The live bot reads `#backend-api` and `#frontend`. The E-1 check used the scratch channel, and `#product-internal` stays excluded.
- [x] Bot token stored as a secret and planned revocation date recorded in the README.
- [x] E-1 done in `#caac-e1`. See the [Slack smoke record](../experiments/e1-slack-smoke.md).
- [x] T1 proposal and Sam's agreement verified in `#backend-api`. Its permalink is attached to PR-A.
- [x] Sam's ✅ on the T1 proposal verified on December 1. The live reset baseline uses the refreshed T1 fingerprint and proposal digest.
- [x] T2 proposal and Sam's hesitant reply verified in `#backend-api`.
- [x] T3 permalink supplied by the owner and attached to PR-C. `#product-internal` is excluded from the live allowlist.
- [x] T4 standup reminder and icon-set conversation verified in `#backend-api` and `#frontend`.
- [x] Priya's T5 orders decision verified in `#backend-api`.
- [x] Sam's written T5 agreement verified in the thread on December 1. The demo PR bodies contain no T5 permalink.
- [x] Existing private demo repository configured with the owner's approval. The issues and PRs A–G are in place.
- [x] Read-only single-repo PAT stored as a secret. GitHub returned the expiry header.
- [ ] Deferred for the Profile and Notifications demo. Merge the Order History baseline PR #5 and noise PRs #7–#9 after owner approval.
- [ ] Deferred for this demo. Add the Order History mapping for issue #4 to the live baseline after PR #5 lands. The live roster, allowlists, contract path, and mappings for issues #1 and #2 are configured.
