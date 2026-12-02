# WP2 spike: jsdiff on GitHub-style hunks, swagger-parser with external refs off

| | |
|---|---|
| Date | 2026-11-29 |
| Plan | `docs/plans/increment-1-implementation-plan.md` §9 ("First, a spike"); AGENTS.md step 6 |
| Design under test | `docs/architecture/revised-design.md` §6 (contract diff: base = head with the PR's own patch reverse-applied; parse with external resolution off, then walk for external `$ref`s) |
| Versions | `diff` (jsdiff) 9.0.0, `@apidevtools/swagger-parser` 13.1.0 (with `@apidevtools/json-schema-ref-parser` 16.x), `js-yaml` 5.5.0, Node 24.15, Git 2.50 |
| Result | **The design holds.** Nothing in §6 needs to change. |

## Method

A throwaway script built a Git repository in a temporary folder with the `git` CLI (no network) and produced GitHub-style patches from it: `git diff <fork point> <head> -- openapi.yaml` with every line before the first `@@` removed, and no trailing newline, which is the shape of the `patch` field in GitHub's PR files API. The contract was long enough for one PR to make **two hunks**, and it had **no newline at the end**, so the patch carried `\ No newline at end of file`.

The same experiments are now permanent unit tests (`test/unit/rules/contractDiff.test.ts`, which builds its Git fixture at test time), so the spike's result is re-checked on every gate run.

## jsdiff 9.0.0

| Check | Result |
|---|---|
| `parsePatch` on a header-less patch (bare `@@` hunks, hunk headers with a section heading) | Parses into **one** index with both hunks; `oldFileName`/`newFileName` are `undefined` (no headers), which `applyPatch` doesn't need |
| `\ No newline at end of file` | Parsed and honored: reverse-apply and forward-apply both round-trip byte for byte |
| `reversePatch` + `applyPatch` on the contract at head | Returns exactly the fork-point contract |
| Forward round trip: `applyPatch(base, patch) === head` | Yes (used as a consistency check in `contractDiff`) |
| Two-hunk patch missing its last hunk | Still parses and still reverse-applies, so **`applyPatch` alone can't detect truncation**. Its `+`/`-` line counts (2/2) differ from the file's `additions`/`deletions` (3/3, from `git diff --numstat`), so the design's completeness check (OV4-5) is what catches it |
| A hunk cut in the middle | `parsePatch` throws ("Added line count did not match for hunk at line 1") |
| Ordinary merge after `main` moved on | `git merge-base main <head>` = head, and `git diff main...<head>` is empty (the failure the design avoids); the PR's own patch still reverse-applies to the contract at head and recovers the fork point |
| The contract at head moved on in a way the patch doesn't describe | `applyPatch` returns `false` (context mismatch), so the result is "Impact uncertain", never a wrong base |

## swagger-parser 13.1.0

Input: a parsed object (from `js-yaml`'s `load`), never a path. Options `{resolve: {external: false, file: {read}, http: {read}}}`, where both `read` functions count calls and throw.

| Check | Result |
|---|---|
| `SwaggerParser.dereference(doc, {resolve: {external: false}})` with a local `$ref` and two external `$ref`s (`./orders.yaml#/Order`, `https://…/remote.json`) | **No error.** Local refs are resolved (nested `#/components/schemas/Address` too); both external `$ref`s are left in place as `{ $ref: "…" }` |
| File and HTTP resolver reads | **0 and 0** |
| Same call with the default resolvers | No error |
| Passing a **string** instead of an object | The string is treated as a path or URL and the resolvers **are** called (1 file read attempt). So `contractDiff` must always pass the object from `js-yaml`, and it installs throwing `read` functions as a second guard |
| A document without `info` | No error (`dereference` doesn't validate) |
| A document that isn't OpenAPI or Swagger (`foo: bar`) | Throws "is not a valid Openapi API definition" → "Impact uncertain" (contract unparsable) |
| A missing local `$ref` target | Throws "Missing $ref pointer …" → "Impact uncertain" (contract unparsable) |
| A circular local `$ref` | No error; the result has an object-identity cycle, so every walk over the dereferenced document keeps a visited set |
| Input object | Mutated in place, so each side is loaded fresh |

## Consequences for the implementation

- `contractDiff` checks completeness (the patch's `+`/`-` counts against `additions`/`deletions`) **before** reverse-applying, because a patch missing whole hunks still applies.
- After reverse-applying it also re-applies the patch forward and requires the head text back.
- It parses with `js-yaml`'s `CORE_SCHEMA` (no timestamp objects), passes the object to `SwaggerParser.dereference` with `external: false` and throwing file and HTTP readers, then walks the result (cycle-safe) for any `$ref` not starting with `#/` (design §6, R2-5, V-20).
- A real GitHub patch is still unverified until E-8 (Increment 2), as the plan says.
