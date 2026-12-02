# Draft: scenario amendment for planted error 5b (P-2 = A, UD-30)

| | |
|---|---|
| Status | **Approved 2026-12-01** with C-1 (keep `openapi.yaml` unchanged) and C-2 (OrderHistory verified by Priya), and applied: runbook Parts C–E, RA v1.9 (§12 S-5b, UD-30), design §15, and the T5, PR-G, issue #4, OrderHistory and 5b fixtures. |
| Author | WP7 lane (`wp7-fixtures`) |
| Decision it implements | Plan §3.1 P-2 = A: amend the scenario, not the architecture. Design §5 (prefilter, stage 6) and D7 stay as written. |
| What you approve | §3 (runbook texts), §4 (RA texts), §5 (UD-30), and the two choices in §2. §6 lists the expected results the golden tests will assert. |

## 1. The problem, in one paragraph

With today's runbook, `judge_link` is never called on the T5 / PR-G pair, so variant 5b can't show its wrong link (§14.22 can't pass):
- PR-G changes only `ordersCsv.ts`, with no contract change, so it is relevant to none of Alex's tasks and is never a candidate or known relevant PR (design §5 stage 6).
- T5 names no mapped endpoint, component or changed identifier, so it passes no task's prefilter (design §5).
- "Scan discussions" doesn't judge links (D7).

The fix gives Alex a third task whose component is mapped to the orders list endpoint, and makes T5 and PR-G both name that endpoint. Then T5 passes the new task's prefilter, PR-G is a candidate PR for it, and stage 6 judges the pair. The default `judge_link` fixture says `unrelated` (no link); variant 5b overrides it to `implements` (one wrong link).

## 2. Two choices for you

| # | Choice | Recommendation | Why |
|---|---|---|---|
| C-1 | Add `GET /orders` to `backend/openapi.yaml`? | **No.** Keep the contract exactly as the runbook has it. | PR-G never touches the contract, so its card is "Impact uncertain" either way. Adding the path would shift every PR-A/B/C contract patch and WP2's E-2 cases for no behavioral gain. The endpoint is served by `backend/src/routes/orders.ts`, which is already in the layout. If you prefer the contract to list it, I'll draft a `/orders` path and an `OrderList` schema appended after the existing entries instead. |
| C-2 | Is the new OrderHistory mapping verified in the baseline? | **Verified by Priya**, like ProfileSettings. | 5b's wrong link should be the only cue on that task. An unverified mapping would add "Dependency not verified" to the PR-G card and could tip off participants for the wrong reason. |

## 3. Runbook texts (`docs/runbooks/scenario-runbook.md`)

### 3.1 Part C, T5 (replaces the current T5 subsection)

```markdown
### T5, S-5b: a decision with no explicit PR reference (`#backend-api`)
1. **Priya** (root):
   > Decision: every list endpoint, starting with `GET /orders`, returns `created_at` as an ISO 8601 UTC string, for example `2026-11-20T14:05:00Z`.
2. **Sam** (reply):
   > +1, agreed.

No PR body may mention T5 or its link. T5 names the orders list endpoint, so it is checked for Alex's order-history task (issue #4). The planted error 5b (fixture mode only) links T5 to PR-G, which is wrong: PR-G changes how the CSV export shows dates, not what the API returns.
```

The only change to T5's text is the inserted clause ", starting with `GET /orders`,". Sam's reply is unchanged.

### 3.2 Part D, step 2 (layout): two new files on `main`

Add to the layout block:

```
frontend/src/hooks/useOrders.ts
frontend/src/components/OrderHistory.tsx
```

and, after the `NotificationPreferences.tsx` block:

````markdown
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
````

`useOrders.ts` is one of the "small and realistic" files the runbook doesn't spell out; the fixture will be:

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

### 3.3 Part D, step 3 (issues): one new row

```markdown
   | #4 | Build order history component | Alex |
```

Created right after #3, so it is #4 in both modes, and the PRs that follow are #5–#11. The fixtures written now already use #5–#10 for PRs A–F and reserve #4 and #11 for this amendment, so approving it renumbers nothing.

### 3.4 Part D, step 4 (pull requests): PR-G's row

Replaces the current PR-G row:

```markdown
   | G | `orders-export-dates` | Priya | Format order timestamps in the admin export | `backend/src/export/ordersCsv.ts` formats `created_at` as local time and notes that the rows are the `GET /orders` list rows; no contract change | `Shows order dates in the admin's local time in the CSV export, using the same rows as GET /orders.` (no thread link, no DEC-n) | open | S-5b's wrong link (fixture variant only); a candidate PR for issue #4 because it names the orders list endpoint |
```

PR-G's head version of `ordersCsv.ts` (the `main` version is already in the fixtures; the change is the comment line, the `formatLocal` helper and its use):

```ts
import type { Order } from "../routes/orders";
import { orderTotal } from "../routes/orders";

// Same rows as the GET /orders list endpoint; dates are shown in the admin's local time.
const formatLocal = (iso: string) => new Date(iso).toLocaleString();

export function ordersToCsv(orders: Order[]): string {
  const header = "id,total,created_at";
  const rows = orders.map((order) =>
    [order.id, orderTotal(order).toFixed(2), formatLocal(order.created_at)].join(","),
  );
  return [header, ...rows].join("\n");
}
```

### 3.5 Part E (baseline and fixtures)

Add to the baseline seed list, after the NotificationPreferences mapping:

```markdown
  - Mapping OrderHistory (`frontend/src/components/OrderHistory.tsx`) → `GET /orders`, response identifiers `orders`, `useOrders`, **verified** by Priya.
```

Replace the task-links line with:

```markdown
  - Task links: issue #1 → ProfileSettings; issue #2 → NotificationPreferences; issue #4 → OrderHistory.
```

Replace the end of the Fixtures (WP7) line with:

```markdown
  … and the planted variants 5a (T2 read as likely agreed, citing Sam's reply) and 5b (T5 judged as implemented by PR-G; without the variant the pair is judged unrelated and no link is shown).
```

## 4. RA texts (`docs/requirements-analysis.md`, v1.8 → v1.9)

### 4.1 §12 S-5b (replaces the 5b bullet)

```markdown
- **5b:** a separately seeded decision thread (T5) and PR (PR-G) both name the orders list endpoint, to which the frontend persona's order-history task is mapped; the PR body contains no DEC-n or permalink. In the default scenario the AI judges the pair unrelated and no link is shown; the variant links the decision to that wrong PR, so the wrong link is the only suggestion for that decision (UD-14, UD-30).
```

### 4.2 Status line

Append ", and by UD-30 (5b scenario amendment, 2026-11-29)" after "UD-28…UD-29 (WP0 checkpoint, 2026-11-29)", change "v1.8" to "v1.9" and "UD-1…UD-29" to "UD-1…UD-30" in the Inputs row.

## 5. UD-30

### 5.1 RA §11.4 (new row after UD-29)

```markdown
| UD-30 | (Increment 1 plan P-2 = A, 2026-11-29) Planted error 5b needs a pair that the pipeline actually judges. The frontend persona gets a third task, an order-history component mapped to the orders list endpoint (`GET /orders`); T5 and PR-G both name that endpoint, so T5 passes the task's thread prefilter and PR-G is a candidate PR for it. The default `judge_link` result for the pair is `unrelated` (no link); variant 5b overrides it to `implements`. No architecture change. Amends §12 S-5b and UD-14. |
```

### 5.2 Design §15 (new row after UD-29), and the "UD-8…UD-29" headings become "UD-8…UD-30"

```markdown
| UD-30 | §12 S-5b | 5b's pair is reachable: Alex's order-history task is mapped to `GET /orders`, which T5 and PR-G both name, so stage 6 judges the pair; the default judgment is `unrelated`, and variant 5b overrides it to `implements` | Plan P-2 = A (WP7 draft) |
```

Design §5, §7 ("5b overrides `judge_link` for the extra seeded pair to `implements` a wrong PR") and §14 ("Variant 5b shows exactly one (wrong) link for its decision") already say the right thing and stay as they are.

## 6. Expected results (what the golden tests will assert)

**Without a variant**
1. Alex's tasks are #1, #2 and #4.
2. **Catch-up on #4:** PR-G is a candidate. Its body and diff name `GET /orders`, so it has the `endpoint_ref` signal (Medium relevance). With no contract change, the card shows Unknown with "Impact uncertain" and the PR link. The mapping is verified, so there is no "Dependency not verified".
3. **PR-F stays Excluded for #4.** Its title, body and patch never name `/orders` or OrderHistory, so it shows only under All updates (S-4 unchanged).
4. **T5 passes #4's prefilter** because it names `GET /orders`. `extract_decisions` reads it as `likely_agreed` ("AI-inferred: Agreed, not verified"); Sam's "+1, agreed." is the agreement, from an author other than the proposer.
5. **`judge_link` judges (T5's decision, PR-G) `unrelated`.** With no explicit reference, that means no suggestion (PC §4.5, "S = unrelated without E"), so the row is stored as the hidden `not_suggested`. No link appears in Decisions & links, the review queue or its counts. T5's decision appears in the queue only as a decision-status item (AI-inferred), like T2's.
6. **Tasks #1 and #2 are unchanged:**
   - T5 fails their prefilters (it names neither `/users/{id}` nor `/notifications/preferences`, none of their changed identifiers, and neither component).
   - PR-G is Excluded for both.
   - Once T5's decision exists, the known-pair judging of stage 6 may judge it against PR-A or PR-B. Those judgments are `unrelated` and hidden.
   - Cards, links and counts for S-1…S-4 don't change.
7. **Scan** extracts T1, T2 and T5; T4's threads give no candidate.

**With variant 5b**
8. Only the (T5, PR-G) judgment changes, to `implements`. **Exactly one link exists for T5's decision, to PR-G (§14.22), Suggested**, headed "Possible match — not verified" (the decision isn't human-confirmed). It shows on #4's card, in Decisions & links and as one Link item in the queue. Its confidence is Medium from S + T, or High if WP2's overlap signal O counts the endpoint PR-G names. The test asserts the single link and its PR, not the confidence level.
9. **Why the link is wrong, and detectable from the evidence:** T5 is about what the API returns (UTC ISO strings); PR-G changes how the CSV export displays dates (local time) and leaves the API alone.
10. S-1…S-4 and 5a are unchanged with 5b on.

## 7. LLM output drafts for the new pair (written to `fixtures/llm-drafts/` after approval)

Message and element IDs are symbolic references that the fixture tools resolve against the real inputs when the request keys are computed (`fixtures/README.md`).

| Call | Output |
|---|---|
| `extract_decisions` on T5 | one candidate, `likely_agreed`; summary "Every list endpoint, starting with GET /orders, returns created_at as an ISO 8601 UTC string."; proposal `<msg:T5#0>`; agreement `<msg:T5#1>`; mentioned identifiers `GET /orders`, `created_at` |
| `explain_impact` PR-G × OrderHistory | "No contract change to `GET /orders` was found in this PR, so OrderHistory has no verified change to handle. Review the PR to check whether the order data the component shows is affected." next action `review_pr`; no cited IDs (the input has no changed elements or citations, so the text uses only the endpoint and component names it receives) |
| `judge_link` T5 × PR-G (default) | `unrelated`: "The PR formats timestamps in the admin export; the decision sets the created_at format of API list responses." evidence `<msg:T5#0>` |
| `judge_link` T5 × PR-G (variant 5b) | `implements`: "The PR formats order timestamps, which the decision about created_at in list endpoints covers." evidence `<msg:T5#0>`, `<msg:T5#1>` |
| `judge_link` T5 × PR-A/B/C, T1 × PR-G, T2 × PR-G | `unrelated`, each with a one-line rationale |

## 8. Risks this draft carries

| Risk | Mitigation |
|---|---|
| If WP2's `endpoint_ref` also searched file names, `backend/src/routes/orders.ts` (PR-F) contains `/orders` and PR-F would become relevant to #4, changing S-4 | PC §4.5 defines `endpoint_ref` on the diff, title and body only. A golden expectation (PR-F Excluded for #4) catches a drift. I'll pass the note to WP2 at integration. |
| DEC-n numbers depend on the order decisions are created; with T5 added, a nondeterministic order would change `judge_link` request keys between runs | Reported to WP5 in the WP7 report: decision creation order must be deterministic in fixture mode |
| `OrderHistory` and `useOrders` become scenario literals | Add both to `test/arch/scenario-literals.json` (WP0's file) when the fixtures are written |

## 9. After approval

WP7 applies §3–§5 to the runbook, RA and design, then writes:
- `T5.json`;
- issue #4;
- `prs/G.json` and its head file;
- the two new `main` files;
- the baseline's OrderHistory component and task link;
- the §7 drafts and `variant-5b.json`.

It then turns the `[awaits UD-30]` todos into tests.

Acceptance (plan §13.0): you have approved the texts, and the S-1…S-4 and 5a golden expectations are unchanged by the new task.
