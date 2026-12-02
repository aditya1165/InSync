// GitHub REST → port shapes, shared by the fixture adapter now and the live adapter in Increment 2.
import type { PrState } from '#shared/enums.ts';
import type { Issue } from './ports.ts';

/** An issue-listing item as GitHub returns it: PRs are issues too, marked by `pull_request` (PC §9, E-8). */
export interface IssueListingItem {
  readonly number: number;
  readonly title: string;
  readonly state: 'open' | 'closed';
  readonly assigneeLogins: readonly string[];
  readonly isPullRequest: boolean;
}

/** Tasks are issues: drop the PRs from a listing, sorted by number. */
export function issuesFromListing(items: readonly IssueListingItem[]): Issue[] {
  return items
    .filter((item) => !item.isPullRequest)
    .map((item) => ({ number: item.number, title: item.title, state: item.state, assigneeLogins: [...item.assigneeLogins] }))
    .sort((a, b) => a.number - b.number);
}

/** GitHub's `state` (open/closed), `draft` and `merged` as one PR state. */
export function prStateOf(pr: { readonly state: 'open' | 'closed'; readonly draft: boolean; readonly merged: boolean }): PrState {
  if (pr.merged) return 'merged';
  if (pr.state === 'closed') return 'closed';
  return pr.draft ? 'draft' : 'open';
}
