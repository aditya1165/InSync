# E-8 GitHub sandbox verification

December 1, 2026. The owner approved the GitHub changes in the existing private `KarthikeyanK1206/Insync-demo-target` repository. It has the three runbook collaborators. The existing branches for the profile rename, additive email field, and notification change were reused.

| Runbook item | GitHub record | Status |
| --- | --- | --- |
| Fourth task | [Issue #4](https://github.com/KarthikeyanK1206/Insync-demo-target/issues/4) | Assigned to Alex. The repository issues endpoint now yields assigned tasks #1, #2, and #4 after filtering out pull requests. |
| Order-history baseline | [PR #5](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/5) | Open for review. |
| A. Profile rename | [PR #11](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/11) | Ready for review with the T1 Slack decision permalink. |
| B. Add email verification | [PR #6](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/6) | Open. |
| C. Notification channels | [PR #12](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/12) | Ready for review with the T3 Slack permalink. |
| D, E, F. Unrelated changes | [PR #7](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/7), [PR #8](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/8), [PR #9](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/9) | Open under the authorized CLI account. The runbook describes these as Sam's merged changes. |
| G. Export dates | [PR #10](https://github.com/KarthikeyanK1206/Insync-demo-target/pull/10) | Open. Local verification confirmed that the CSV retains three columns and the API still returns the UTC timestamp. |

All eight pull request CI runs succeeded. CAAC's Slack permalink parser resolved the expected thread IDs from the published PR bodies for #11 and #12. The baseline and noise PRs await landing.

## Contract patches from the real PR files endpoint

The read-only diagnostic used the signed-in GitHub CLI session. Requests used the production page size of 100. For each PR, CAAC's reconstruction matched the exact local Git merge-base contract after reading the head contract at GitHub's reported SHA.

| PR | Added lines | Removed lines | Changed operation |
| --- | ---: | ---: | --- |
| #11 | 2 | 2 | `GET /users/{id}` |
| #6 | 2 | 0 | `GET /users/{id}` |
| #12 | 7 | 2 | `GET /notifications/preferences` |

GitHub's issue detail endpoint returned the `pull_request` marker for all three PR numbers. The application's normalizer excluded these entries from the assigned-task view. [GitHub issues API](https://docs.github.com/en/rest/issues/issues)

Run `node scripts/e8-github-smoke.ts --fixture` for the offline probe. With the live source block configured and the repository-scoped read-only token loaded, `node scripts/e8-github-smoke.ts --live karthikeyan120602 1 11 6 12` passed for all three contract patches. GitHub also returned the app token's expiry header. The remaining E-8 check is to open the PR-files destinations in a browser signed into the private repository.
