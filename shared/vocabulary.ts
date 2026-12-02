// The one vocabulary module (NFR-TR-03, INV-15): every label and message the UI shows, as templates
// with typed `{placeholder}`s, each with its StatusChip variant and Lucide icon (design §13.1–§13.3,
// DR4-5). The server sends `LabelRef`s ({key, params}); the client renders them with formatLabel().
//
// `source` names where the copy comes from. `proposed: true` marks copy the design doesn't spell out
// (buttons, form labels, live-region messages, labels for enum values); the owner reviews these at the
// WP0 checkpoint. A leading glyph in the design's copy (✓, ⚠, ?) is the entry's icon, not its text.
// The AI vocabulary never contains "confirmed" (INV-02).
import { z } from 'zod';

/**
 * Chip and copy variants. DR4-5: `warning` (--warn + alert-triangle) only for "Changed since …",
 * "Decision changed since this link was decided" and "PR changed since this link was rejected";
 * `neutral` (--text-muted icon + text, no fill) for facts and history; `tag` (--accent 1px outline, no
 * icon) for "New since …"; `--danger` never on a person's decision. `ok`, `caution` and `danger` keep the
 * colours of the existing chips ("✓ Confirmed", classification, availability). `notice` is the amber
 * tinted box (DR3-5, DR4-4); `plain` is ordinary copy (headings, buttons, messages).
 */
export const CHIP_VARIANTS = ['plain', 'notice', 'neutral', 'warning', 'tag', 'ok', 'caution', 'danger', 'info'] as const;
export type ChipVariant = (typeof CHIP_VARIANTS)[number];

/** Lucide icon names used by the vocabulary (D7, DR4-5). */
export const ICONS = [
  'history',
  'git-merge',
  'list-checks',
  'network',
  'check',
  'x',
  'help-circle',
  'circle-slash',
  'arrow-right',
  'circle',
  'trash-2',
  'alert-triangle',
  'alert-octagon',
  'alert-circle',
  'check-circle',
  'cloud-off',
  'sparkles',
  'info',
  'loader',
  'lock',
] as const;
export type Icon = (typeof ICONS)[number];

interface Entry {
  readonly text: string;
  readonly variant: ChipVariant;
  readonly icon: Icon | null;
  readonly source: string;
  readonly proposed?: true;
}

// Generic in the text so each entry keeps its literal template type (for typed placeholders).
const e = <const T extends string>(text: T, variant: ChipVariant, icon: Icon | null, source: string) => ({ text, variant, icon, source });
const p = <const T extends string>(text: T, variant: ChipVariant, icon: Icon | null, source: string) => ({
  text,
  variant,
  icon,
  source,
  proposed: true as const,
});

export const VOCABULARY = {
  // ── Navigation and shell (D7) ──────────────────────────────────────────────────────────────────
  'nav.catchup': e('Catch-up', 'plain', 'history', 'D7'),
  'nav.decisions': e('Decisions & links', 'plain', 'git-merge', 'D7'),
  'nav.review_queue': e('Review queue', 'plain', 'list-checks', 'D7'),
  'nav.dependencies': e('Dependencies', 'plain', 'network', 'D7'),
  // ── InSync two-view layout (ASN-04 gallery UI on the CAAC backend) ─────────────────────────────
  'nav.my_work': p('My work', 'plain', null, 'InSync layout: task-specific catch-up'),
  'nav.team_activity': p('Team activity', 'plain', null, 'InSync layout: unfiltered team updates'),
  'mywork.task_new': p('Not caught up yet', 'plain', null, 'InSync layout: task card status'),
  'mywork.task_last': p('Last caught up {date}', 'plain', null, 'InSync layout: task card status'),
  'mywork.catch_me_up': p('Catch me up', 'plain', null, 'InSync layout: explicit start'),
  'mywork.kicker': p('Your work', 'plain', null, 'InSync dashboard: hero'),
  'mywork.hero_line1': p('See what may affect', 'plain', null, 'InSync dashboard: hero'),
  'mywork.hero_line2': p('your work.', 'plain', null, 'InSync dashboard: hero'),
  'mywork.hero_lead': p('Pick an assigned task to see related code changes and team updates.', 'plain', null, 'InSync dashboard: hero'),
  'mywork.tasks_eyebrow': p('GitHub issues assigned to you', 'plain', null, 'InSync dashboard: task panel'),
  'mywork.tasks_title': p('My tasks', 'plain', null, 'InSync dashboard: task panel'),
  'mywork.tasks_lead': p("Choose what you're working on, then catch up.", 'plain', null, 'InSync dashboard: task panel'),
  'mywork.task_source': p('GitHub · #{id}', 'plain', null, 'InSync dashboard: task card'),
  'mywork.task_selected': p('Selected', 'plain', null, 'InSync dashboard: task card'),
  'mywork.task_select': p('Select', 'plain', null, 'InSync dashboard: task card'),
  'mywork.task_components': p('Component: {names}', 'plain', null, 'InSync dashboard: task card'),
  'mywork.footer_idle': p('Updates appear after you click.', 'plain', null, 'InSync dashboard: task panel footer'),
  'mywork.footer_pick': p('Pick a task first.', 'plain', null, 'InSync dashboard: task panel footer'),
  'mywork.changes_for': p('Changes for {task}', 'plain', null, 'InSync dashboard: change workspace'),
  'mywork.changes_one': p('1 change', 'plain', null, 'InSync dashboard: change workspace'),
  'mywork.changes_many': p('{count} changes', 'plain', null, 'InSync dashboard: change workspace'),
  'mywork.changes_label': p('Proposed changes', 'plain', null, 'InSync dashboard: change list'),
  'mywork.pr_open': p('PR #{number} · Open', 'plain', null, 'InSync dashboard: change list'),
  'mywork.pr_draft': p('PR #{number} · Draft', 'plain', null, 'InSync dashboard: change list'),
  'mywork.pr_merged': p('PR #{number} · Merged', 'plain', null, 'InSync dashboard: change list'),
  'mywork.pr_closed': p('PR #{number} · Closed', 'plain', null, 'InSync dashboard: change list'),
  'mywork.pr_pill': p('PR #{number}', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.why_title': p('Why this may affect your work', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.next_step': p('Suggested next steps', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.evidence_title': p('What changed', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.evidence_hint': p('Choose an item to inspect the evidence.', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.evidence_pr': p('Pull request', 'plain', null, 'InSync dashboard: change detail tabs'),
  'mywork.view_pr': p('View PR #{number} on GitHub', 'plain', null, 'InSync dashboard: change detail'),
  'mywork.why_changed': p('Why did this change?', 'plain', null, 'InSync dashboard: jump to the Slack discussion'),
  'mywork.from_slack': p('From Slack', 'plain', null, 'InSync dashboard: discussion'),
  'mywork.for_pr': p('For PR #{number}', 'plain', null, 'InSync dashboard: discussion'),
  'mywork.view_slack': p('View Slack source', 'plain', null, 'InSync dashboard: discussion'),
  'mywork.hide_slack': p('Hide Slack source', 'plain', null, 'InSync dashboard: discussion'),
  'mywork.view_decision': p('View decision and link', 'plain', null, 'InSync dashboard: discussion'),
  'team.lead': p('Everything new in the approved Slack channels and GitHub repository. Not filtered to your task.', 'plain', null, 'InSync layout: team scope note'),
  'team.range_label': p('Time range', 'plain', null, 'InSync layout: time range'),
  'team.range_day': p('Last 24 hours', 'plain', null, 'InSync layout: time range'),
  'team.range_week': p('Last 7 days', 'plain', null, 'InSync layout: time range'),
  'team.range_two_weeks': p('Last 14 days', 'plain', null, 'InSync layout: time range'),
  'team.empty': p('No updates in this time range.', 'plain', null, 'InSync layout: empty state'),
  'team.source_label': p('Source', 'plain', null, 'InSync layout: source filter'),
  'team.source_all': p('All sources', 'plain', null, 'InSync layout: source filter'),
  'team.source_github': p('GitHub', 'plain', null, 'InSync layout: source filter'),
  'team.source_slack': p('Slack', 'plain', null, 'InSync layout: source filter'),
  'team.stat_prs': p('Pull requests', 'plain', null, 'InSync layout: summary'),
  'team.stat_threads': p('Slack threads', 'plain', null, 'InSync layout: summary'),
  'team.stat_review': p('Waiting for your review', 'plain', null, 'InSync layout: summary'),
  'team.notice': p('Grouped from the GitHub and Slack records in this range and the decisions InSync has stored. AI readings stay marked as not verified until someone confirms them.', 'plain', null, 'InSync layout: highlights scope note'),
  'team.card_decisions': p('Decisions', 'plain', null, 'InSync layout: highlight card'),
  'team.card_decisions_note': p('Confirmed decisions, and possible ones that are not yet verified', 'plain', null, 'InSync layout: highlight card'),
  'team.card_unresolved': p('Unresolved discussions', 'plain', null, 'InSync layout: highlight card'),
  'team.card_unresolved_note': p('Questions and proposals that still need an answer', 'plain', null, 'InSync layout: highlight card'),
  'team.card_code': p('Code changes', 'plain', null, 'InSync layout: highlight card'),
  'team.card_code_note': p('Pull requests in this range, with their current state', 'plain', null, 'InSync layout: highlight card'),
  'team.card_next': p('Suggested next actions', 'plain', null, 'InSync layout: highlight card'),
  'team.card_next_note': p('Items waiting for your review', 'plain', null, 'InSync layout: highlight card'),
  'team.none_decisions': p('No decisions in this range.', 'plain', null, 'InSync layout: empty highlight card'),
  'team.none_unresolved': p('No unresolved discussions in this range.', 'plain', null, 'InSync layout: empty highlight card'),
  'team.none_review': p('Nothing is waiting for your review.', 'plain', null, 'InSync layout: empty highlight card'),
  'team.decision_links': p('Linked to {prs}', 'plain', null, 'InSync layout: decision summary'),
  'team.decision_no_links': p('No pull request linked yet', 'plain', null, 'InSync layout: decision summary'),
  'team.decision_where': p('Discussed in #{channel}', 'plain', null, 'InSync layout: decision summary'),
  'team.evidence_slack': p('Slack evidence', 'plain', null, 'InSync layout: evidence link'),
  'team.evidence_github': p('GitHub evidence', 'plain', null, 'InSync layout: evidence link'),
  'team.open_review': p('Open to review', 'plain', null, 'InSync layout: review link'),
  'team.more_below': p('{count} more in Source records below', 'plain', null, 'InSync layout: highlight overflow'),
  'team.source_records': p('Source records', 'plain', null, 'InSync layout: source lists'),
  'team.github_heading': p('GitHub · pull requests', 'plain', null, 'InSync layout: source group'),
  'team.slack_heading': p('Slack · #{channel}', 'plain', null, 'InSync layout: source group'),
  'team.pr_meta': p('{author} · updated {when}', 'plain', null, 'InSync layout: PR row'),
  'team.pr_into': p('into {branch}', 'plain', null, 'InSync layout: PR row'),
  'team.thread_untitled': p('Slack discussion', 'plain', null, 'InSync layout: thread row'),
  'team.thread_started': p('Started {when}', 'plain', null, 'InSync layout: thread row'),
  'team.thread_no_replies': p('No replies', 'plain', null, 'InSync layout: thread row'),
  'team.thread_one_reply': p('1 reply', 'plain', null, 'InSync layout: thread row'),
  'team.thread_replies': p('{count} replies', 'plain', null, 'InSync layout: thread row'),
  'team.thread_latest': p('latest {when}', 'plain', null, 'InSync layout: thread row'),
  'team.discussed_in': p('Discussed in', 'plain', null, 'InSync layout: PR row decision links'),
  'team.open_github': p('Open in GitHub', 'plain', null, 'InSync layout: source link'),
  'team.open_slack': p('Open in Slack', 'plain', null, 'InSync layout: source link'),
  'team.open_decision': p('View decision', 'plain', null, 'InSync layout: decision link'),
  'team.none_github': p('No pull requests were updated in this time range.', 'plain', null, 'InSync layout: empty group'),
  'team.none_slack': p('No Slack threads in this time range.', 'plain', null, 'InSync layout: empty group'),
  'shell.product': p('InSync', 'plain', null, 'D7 wordmark beside the </> mark (UI-R4)'),
  'shell.workspace': p('Workspace', 'plain', null, 'UI re-skin (docs/plans/ui-reskin-option1.md §4)'),
  'shell.appearance': p('Appearance', 'plain', null, 'UI re-skin §4 (UI-R1)'),
  'shell.theme_group': p('Colour theme', 'plain', null, 'UI re-skin §4 (UI-R1)'),
  'shell.theme_light': p('Light', 'plain', null, 'UI re-skin §4 (UI-R1)'),
  'shell.theme_dark': p('Dark', 'plain', null, 'UI re-skin §4 (UI-R1)'),
  'shell.mode_live': p('Live sandbox', 'plain', null, 'UI re-skin §4'),
  'shell.mode_fixture': p('Fixture scenario', 'plain', null, 'UI re-skin §4'),

  // ── Enter, session and persona (W1, D10) ──────────────────────────────────────────────────────
  'enter.access_code': p('Access code', 'plain', null, 'W1'),
  'enter.continue': p('Continue', 'plain', null, 'W1'),
  'enter.invalid_code': p("That access code didn't work.", 'plain', null, 'W1'),
  'enter.choose_persona': p('Choose a persona', 'plain', null, 'W1'),
  'session.persona_locked': p('Set by the facilitator', 'neutral', 'lock', 'D10'),
  'session.reset': e('This session was reset by the facilitator. Pick a persona to continue.', 'plain', null, '§13.3 Any save'),

  // ── Uncertainty vocabulary (NFR-TR-03) ────────────────────────────────────────────────────────
  'uncertainty.ai_suggestion': e('AI suggestion · not a verified fact', 'neutral', 'sparkles', 'NFR-TR-03; §13 Catch-up mockup row'),
  'uncertainty.ai_inferred': e('AI-inferred', 'neutral', 'sparkles', 'NFR-TR-03'),
  'uncertainty.possible_match': e('Possible match — not verified', 'caution', 'help-circle', 'NFR-TR-03; PC §4.5 headline'),
  'uncertainty.not_confirmed_connection': e('Not a confirmed connection', 'caution', 'help-circle', 'FR-DL-08; PC §4.5 headline'),
  'uncertainty.impact_uncertain': e('Impact uncertain', 'caution', 'help-circle', 'NFR-TR-03; FR-IE-06'),
  'uncertainty.relevance_uncertain': e('Relevance uncertain', 'caution', 'help-circle', 'NFR-TR-03; FR-CU-05'),
  'uncertainty.limited_task_context': e('Limited task context', 'caution', 'alert-circle', 'NFR-TR-03; FR-CU-05'),
  'uncertainty.dependency_not_verified': e('Dependency not verified', 'caution', 'alert-circle', 'NFR-TR-03; FR-DM-08'),
  'uncertainty.evidence_unavailable': e('Evidence unavailable', 'caution', 'cloud-off', 'NFR-TR-03; FR-RV-06'),
  'uncertainty.needs_review': e('Needs review', 'plain', null, 'NFR-TR-03; DR3-2 state tab'),

  // ── AI readings of a thread (SM-1 display rule; INV-02) ───────────────────────────────────────
  'ai.likely_agreed': e('AI-inferred: Agreed, not verified', 'neutral', 'sparkles', '§1 Study 5a; D11'),
  'ai.unresolved': p('AI-inferred: Unresolved, not verified', 'neutral', 'sparkles', 'SM-1 display rule; pattern of D11'),
  'ai.proposal': p('AI-inferred: Proposal, not verified', 'neutral', 'sparkles', 'SM-1 display rule; pattern of D11'),
  'ai.not_a_decision': p('AI-inferred: Not a decision, not verified', 'neutral', 'sparkles', 'SM-1 display rule; pattern of D11'),
  'ai.read_thread_as': p('AI read this thread as: {status}', 'plain', null, '§13 Decisions & links mockup row'),

  // ── Human status chips (DR3-1, DR4-5) ─────────────────────────────────────────────────────────
  'status.confirmed_by': e('Confirmed · {name}, {date}', 'ok', 'check', 'DR3-1'),
  'status.marked_unresolved_by': e('Marked unresolved · {name}, {date}', 'neutral', 'help-circle', 'DR3-1'),
  'status.marked_not_a_decision_by': p('Marked not a decision · {name}, {date}', 'neutral', 'circle-slash', 'DR3-1 pattern'),
  'status.marked_superseded_by': p('Marked superseded by {decision} · {name}, {date}', 'neutral', 'arrow-right', 'DR3-1 pattern'),
  'status.marked_unresolved': e('Marked unresolved', 'neutral', 'help-circle', 'DR4-5'),
  'status.marked_not_a_decision': e('Marked not a decision', 'neutral', 'circle-slash', 'DR4-5'),
  'status.marked_superseded': e('Marked superseded by {decision}', 'neutral', 'arrow-right', 'DR4-5'),
  'status.superseded_by': e('Superseded by {decision}', 'neutral', 'arrow-right', '§14 (OV4-15)'),
  'status.changed_since_confirmed': e('Changed since confirmed', 'warning', 'alert-triangle', 'DR3-1; DR4-5'),
  'status.changed_since_reviewed': e('Changed since reviewed', 'warning', 'alert-triangle', 'DR3-1 (round-5 D4); DR4-5'),
  'status.changed_since_analysis': e('Changed since analysis', 'warning', 'alert-triangle', 'DR3-1; DR4-5; §13.3'),
  'status.changed_since_confirmed_needs_review': e('Changed since confirmed — needs review', 'warning', 'alert-triangle', '§1 Decisions; SM-1 (UD-19)'),
  'status.changed_since_reviewed_needs_review': e('Changed since reviewed — needs review', 'warning', 'alert-triangle', '§1 Decisions (W4)'),

  // ── Set status (SM-1, OV6-9) ──────────────────────────────────────────────────────────────────
  'set_status.heading': e('Set status', 'plain', null, '§13 Decisions & links mockup row'),
  'set_status.heading_new_reading': e('Set status for the new reading', 'plain', null, '§13.3 Decision detail'),
  'set_status.confirmed': e('Confirmed', 'plain', null, 'SM-1'),
  'set_status.unresolved': e('Unresolved', 'plain', null, 'SM-1'),
  'set_status.not_a_decision': e('Not a decision', 'plain', null, 'SM-1'),
  'set_status.superseded': e('Superseded', 'plain', null, 'SM-1'),
  'set_status.superseded_by_field': p('Superseded by', 'plain', null, 'SM-1 (OV4-15)'),

  // ── Readings in the decision detail (DR3-6, W4, §13.3) ────────────────────────────────────────
  'reading.confirmed': e('Confirmed reading', 'ok', 'check', 'DR3-6'),
  'reading.confirmed_by': e('Confirmed by {name} · {date}', 'plain', null, '§13.3 Decision detail'),
  'reading.marked_unresolved_by': e('Marked unresolved by {name} · {date}', 'neutral', 'help-circle', 'DR3-6; §13.3'),
  'reading.marked_not_a_decision_by': e('Marked not a decision by {name} · {date}', 'neutral', 'circle-slash', 'DR3-6'),
  'reading.marked_superseded_by': e('Marked superseded by {decision} by {name} · {date}', 'neutral', 'arrow-right', 'DR3-6'),
  'reading.new_ai': e('New AI reading · not verified', 'neutral', 'help-circle', 'DR3-6'),
  'reading.notice_changed_after_confirmed': e('The thread changed after {name} confirmed it. Review the new reading.', 'notice', null, '§13.3 Decision detail'),
  'reading.notice_changed_after_reviewed': e('The thread changed after {name} reviewed it. Review the new reading.', 'notice', null, '§13.3 Decision detail (W4)'),
  'reading.status_not_saved': e("This thread changed while you were reading. Your status wasn't saved. Review the new reading below.", 'notice', null, 'DR3-5'),

  // ── Thread messages (DR3-6, DR4-2, X6, X9, FR-DL-13) ──────────────────────────────────────────
  'thread.new_since_confirmed': e('New since confirmed', 'tag', null, 'DR3-6; DR4-5'),
  'thread.new_since_reviewed': e('New since reviewed', 'tag', null, 'DR3-6 (round-6 D3); DR4-5'),
  'thread.deleted_in_slack': e('Deleted in Slack', 'neutral', 'trash-2', 'DR4-5; §13.3'),
  'thread.deleted_notice': e('This Slack thread was deleted. CAAC keeps only the stored readings below.', 'plain', null, 'DR4-2'),
  'thread.not_in_thread': e("You weren't in this thread", 'info', 'info', '§13 Decisions & links mockup row; FR-DL-13'),

  // ── Links (SM-2, DR4-1, K-5, V12) ─────────────────────────────────────────────────────────────
  'link.suggested_heading': e('Suggested links', 'plain', null, '§13 Decisions & links mockup row'),
  'link.confirmed_earlier': e('Confirmed for the earlier reading', 'neutral', 'check', 'DR4-1; DR4-5'),
  'link.rejected_earlier': e('Rejected for the earlier reading', 'neutral', 'x', 'DR4-1; DR4-5'),
  'link.decision_changed': e('Decision changed since this link was decided', 'warning', 'alert-triangle', 'DR4-1; DR4-5'),
  'link.pr_changed_since_rejected': e('PR changed since this link was rejected', 'warning', 'alert-triangle', 'DR4-1; DR4-5 (X2)'),
  'link.headline_decision_changed': e('Decision changed since confirmed: check this link', 'plain', null, '§6 link headline (K-5)'),
  'link.not_saved': e("This decision, its Slack thread or this PR changed while you were reading. Your choice wasn't saved. Review the link below.", 'notice', null, 'DR4-4'),
  'link.signals_disagree': e('signals disagree', 'caution', 'alert-circle', '§6 (V12); PC §4.5'),
  'link.more_not_checked': e('{count} more possible links not checked yet', 'plain', null, '§5 stage 6'),
  'link.none_found': e('No linked discussion found in scanned threads', 'plain', null, '§5 prefilter'),
  'link.rejected_by': p('Rejected · {name}, {date}', 'neutral', 'x', 'SM-2'),
  'link.stale': p('Stale link', 'caution', 'alert-circle', 'SM-2 ("shown with a warning")'),
  'confidence.high': e('High', 'plain', null, 'NFR-TR-04'),
  'confidence.medium': e('Medium', 'plain', null, 'NFR-TR-04'),
  'confidence.low': e('Low', 'plain', null, 'NFR-TR-04'),
  'signal.explicit_reference': e('explicit reference', 'plain', null, 'NFR-TR-04'),
  'signal.endpoint_overlap': e('endpoint overlap', 'plain', null, 'NFR-TR-04'),
  'signal.cited_field_use': e('cited field use', 'plain', null, 'NFR-TR-04 (UD-18)'),
  'signal.timing': e('timing window', 'plain', null, 'NFR-TR-04'),
  'signal.semantic_agreement': e('semantic agreement', 'plain', null, 'NFR-TR-04'),

  // ── Catch-up screen (§13.3) ───────────────────────────────────────────────────────────────────
  'catchup.select_task': p('Select a task', 'plain', null, '§13.3 Catch-up task picker'),
  'catchup.pick_task': e('Pick one of your tasks to see what changed since {date}.', 'plain', null, '§13.3 Catch-up, no task picked'),
  'catchup.no_tasks': e('No tasks assigned to {persona} in {repo}.', 'plain', null, '§13.3 Catch-up, no task picked'),
  'catchup.see_all_updates': e('See all updates', 'plain', null, '§13.3'),
  'catchup.see_all_updates_count': e('See all updates ({count})', 'plain', null, '§13.3 Catch-up run'),
  'catchup.empty': e('No changes affect {task} since {date}.', 'plain', null, '§13.3 Catch-up run'),
  'catchup.failed': e("Catch-up couldn't finish. Showing all updates without AI.", 'plain', null, '§13.3 Catch-up run'),
  'catchup.interrupted': e('Catch-up interrupted.', 'plain', null, '§13.3 Catch-up run; §5 restart'),
  'catchup.updated': e('Updated {time}', 'plain', null, '§13.3 Catch-up run; FR-CU-07'),
  'catchup.slack_coverage': e('Slack coverage: threads since {date}', 'plain', null, '§5 stage 7; §13.3'),
  'catchup.known_threads': e('known decision threads refreshed: {refreshed} of {total}', 'plain', null, '§5 stage 7; §13.3 (V9)'),
  'catchup.caught_up': e("You're caught up on {task}", 'plain', null, 'D6'),
  'catchup.caught_up_reviewed': p('{count} reviewed', 'plain', null, 'D6 example'),
  'catchup.caught_up_confirmed': p('{count} confirmed', 'plain', null, 'D6 example'),
  'catchup.caught_up_not_relevant': p('{count} not relevant', 'plain', null, 'D6 example'),
  'catchup.caught_up_dismissed': p('{count} dismissed', 'plain', null, 'D6 pattern'),
  'catchup.caught_up_reminders': p('{count} reminder(s) for {when}', 'plain', null, 'D6 example'),
  'catchup.next_task': e('Next task', 'plain', null, 'D6'),
  'catchup.custom_range': p('Since', 'plain', null, 'FR-CU-08 (adjustable window)'),
  'partial.heading': e('Some results may be incomplete:', 'notice', null, 'DR3-3'),
  'partial.slack_unreachable': e("Slack couldn't be reached. GitHub results are shown.", 'plain', null, 'DR3-3'),
  'partial.github_unreachable': e("GitHub couldn't be reached. Slack results are shown.", 'plain', null, 'DR3-3 (K2)'),
  'partial.slack_history_too_long': e('Slack history was too long to read in one catch-up. Refresh continues where it stopped.', 'plain', null, 'DR3-3 (K2)'),
  'partial.newer_results': e('Newer results arrived during this catch-up.', 'plain', null, 'DR3-3'),
  'partial.decision_analysis_incomplete': e('Some discussions could not be analyzed.', 'plain', null, 'DR3-3'),
  'updates.slack_history_capped': e('This date range contains more Slack history than can be shown.', 'plain', null, 'FR-CU-06'),
  'partial.nothing_skipped': e('Nothing is skipped: your next catch-up starts from {date}.', 'plain', null, 'DR3-3'),
  'budget.paused': e('AI analysis is paused for today. Rule facts and All updates still work.', 'notice', null, '§13.3 AI budget reached'),

  // ── Change cards (§13 Catch-up mockup row, D1, D3, DR3-4, DR4-6) ──────────────────────────────
  'card.section.evidence': e('Evidence', 'plain', null, '§13 Catch-up mockup row'),
  'card.section.why': e('Why this matters', 'plain', null, '§13 Catch-up mockup row'),
  'card.section.discussion': e('Discussion', 'plain', null, '§13 Catch-up mockup row'),
  'card.section.next_actions': e('Next actions', 'plain', null, '§13 Catch-up mockup row; D1'),
  'card.no_code_modified': e('No code is modified automatically', 'plain', null, '§13 Catch-up mockup row; FR-RV-08'),
  'card.drafting': e('Drafting explanation…', 'plain', 'loader', 'D3'),
  'card.explanation_dropped': e('Explanation not shown: newer data arrived. Refresh to update.', 'plain', null, 'DR3-4'),
  'card.limited_task_context': e('Limited task context: this task has no mapped components.', 'plain', null, '§13.3 Catch-up, no mapping'),
  'card.add_mapping': e('Add a mapping', 'plain', null, '§13.3 Catch-up, no mapping'),
  'card.updated_since_review': e('Updated since your review', 'caution', 'alert-circle', 'RA W2(e); SM-4'),
  'pr_state.may_affect_open': e('May affect · PR open/draft', 'caution', 'circle', '§6; §13.3 (FR-IE-12)'),
  'pr_state.affects_main_merged': e('Affects main · merged', 'danger', 'git-merge', '§6; §13.3 (FR-IE-12)'),
  'pr_state.closed_not_merged': e('Closed · not merged', 'neutral', 'circle', '§6; DR4-5 (UD-27)'),
  'pr_state.merged_not_main': e('Merged into {branch} · not main', 'neutral', 'git-merge', '§6; DR4-5 (UD-27)'),
  'classification.breaking': e('Breaking', 'danger', 'alert-octagon', 'PC §4.5; SM-3'),
  'classification.potentially_breaking': e('Potentially breaking', 'caution', 'alert-circle', 'PC §4.5; SM-3'),
  'classification.non_breaking': e('Non-breaking', 'ok', 'check-circle', 'PC §4.5; SM-3'),
  'classification.unknown': e('Unknown', 'neutral', 'help-circle', 'PC §4.5; SM-3'),
  'certainty.cited': e('Cited', 'ok', 'check', 'PC §4.5 certainty label'),
  'relevance.high': p('High relevance', 'plain', null, 'PC §4.5 relevance label'),
  'relevance.medium': p('Medium relevance', 'plain', null, 'PC §4.5 relevance label'),
  'relevance.excluded': p('Excluded', 'neutral', 'circle-slash', 'PC §4.5 relevance label'),
  'relevance_signal.contract_change': p('contract change', 'plain', null, 'PC §4.5'),
  'relevance_signal.endpoint_ref': p('endpoint mentioned', 'plain', null, 'PC §4.5'),
  'relevance_signal.component_ref': p('component mentioned', 'plain', null, 'PC §4.5'),
  'relevance_signal.field_overlap': p('field overlap', 'plain', null, 'PC §4.5'),
  'uncertain_reason.external_ref': e('the contract references an external file', 'plain', null, '§6 parsing; §10'),
  'uncertain_reason.patch_missing': p("the PR's patch for this file isn't available", 'plain', null, '§6 uncertain cases (K-4)'),
  'uncertain_reason.patch_truncated': p("the PR's patch is incomplete", 'plain', null, '§6 uncertain cases (OV4-5)'),
  'uncertain_reason.patch_not_applicable': p("the PR's patch doesn't apply to the contract", 'plain', null, '§6 uncertain cases'),
  'uncertain_reason.patch_diff_disagree': p('the patch changes the contract, but no operation changed', 'plain', null, '§6 uncertain cases'),
  'uncertain_reason.contract_unparsable': p("the contract couldn't be parsed", 'plain', null, '§10'),
  'uncertain_reason.no_verifiable_change': p('no verifiable contract change', 'plain', null, 'PC §4.5 classification'),
  'uncertain_reason.uncited_read': p("read on a receiver that isn't in the mapping", 'plain', null, '§6 citations (C4, D20)'),
  'uncertain_reason.no_reference_found': p('no reference found in the component (this does not mean no impact)', 'plain', null, '§6 citations (INV-09)'),
  'uncertain_reason.explanation_invalid': p("the explanation didn't pass validation", 'plain', null, '§5 stage 5; §10'),
  'uncertain_reason.budget_paused': p('AI analysis is paused for today', 'plain', null, '§13.3 AI budget reached'),
  'change.removed_field': p('removed {old}', 'plain', null, '§6'),
  'change.renamed_field': p('renamed {old} to {new}', 'plain', null, '§6'),
  'change.added_field': p('added {new}', 'plain', null, '§6'),
  'change.path_changed': p('path changed from {old} to {new}', 'plain', null, '§6'),
  'change.type_changed': p('type of {old} changed to {new}', 'plain', null, '§6; owner decision 2026-12-01'),
  'change.became_optional': p('{old} became optional', 'plain', null, '§6; owner decision 2026-12-01'),
  'change.method_changed': p('method changed from {old} to {new}', 'plain', null, '§6'),
  'change.possible_rename': e('removed {old}, added {new} (possible rename)', 'plain', null, '§6 renames'),
  'next_action.update_api_mapping': p('Update API mapping', 'plain', null, 'FR-IE-04; D1'),
  'next_action.check_response_fields': e('Check response fields', 'plain', null, 'D1'),
  'next_action.run_integration_check': p('Run integration check', 'plain', null, 'FR-IE-04; D1'),
  'next_action.review_pr': p('Review PR', 'plain', null, 'FR-IE-04; D1'),
  'next_action.open_diff': e('open diff', 'plain', null, 'D1'),
  'next_action.open_mapping': p('open mapping', 'plain', null, 'D1 pattern'),
  'next_action.open_pr': p('open PR', 'plain', null, 'D1 pattern'),

  // ── Run stages (design §5; the stage strip and the live region) ───────────────────────────────
  'stage.resolving_task': e('Resolving task', 'plain', null, '§5 stage 1'),
  'stage.reading_sources': e('Reading sources', 'plain', null, '§5 stage 2'),
  'stage.reading_pr_diffs': e('Reading PR diffs', 'plain', null, '§5 stage 3'),
  'stage.matching_component': e('Matching component', 'plain', null, '§5 stage 4'),
  'stage.drafting_impact': e('Drafting impact', 'plain', null, '§5 stage 5'),
  'stage.checking_decisions': e('Checking decisions', 'plain', null, '§5 stage 6'),
  'stage.reading_discussions': e('Reading discussions', 'plain', null, '§5 scan'),
  'stage.extracting_decisions': e('Extracting decisions', 'plain', null, '§5 scan'),
  'stage.done': e('Done', 'plain', null, '§5 stage 7'),
  'live.stage_done': p('{stage}: done', 'plain', null, 'D9 item 4'),
  'live.cards_arrived': p('{count} new card(s)', 'plain', null, 'D9 item 4'),
  'live.run_done': p('Catch-up finished', 'plain', null, 'D9 item 4'),

  // ── Evidence panel (§13.3, DR3-8, DR4-3, D9) ──────────────────────────────────────────────────
  'evidence.available': e('Available', 'ok', 'check', 'FR-RV-03'),
  'evidence.checking': e('Checking evidence…', 'plain', 'loader', 'DR4-3; §13.3 Evidence panel'),
  'evidence.unavailable_retry_first': e('Evidence unavailable: retry first', 'plain', null, 'DR3-8; §13.3 Evidence panel'),
  'evidence.recheck_failed': e("Couldn't check the evidence. Retry evidence is available.", 'plain', null, 'D9 item 4 (DR4-3)'),
  'evidence.open_original': e('Open original (needs access)', 'plain', null, '§13.3 Evidence panel (C7)'),
  'evidence.changed': e('Changed since analysis: check it again before confirming.', 'notice', null, '§13.3 Evidence panel'),
  'evidence.expand_full': p('Show full evidence', 'plain', null, 'D5 ("expanded full evidence")'),

  // ── Review actions and their results (FR-RV-04/05/09, §13.3 Any save) ─────────────────────────
  'action.confirm': e('Confirm', 'plain', null, 'FR-RV-04'),
  'action.not_relevant': e('Not relevant', 'plain', null, 'FR-RV-04'),
  'action.remind_later': e('Remind later', 'plain', null, 'FR-RV-04; DR3-2 state tab'),
  'action.dismiss': e('Dismiss', 'plain', null, 'FR-RV-04'),
  'action.reopen': e('Reopen', 'plain', null, 'FR-RV-05'),
  'action.undo': e('Undo', 'plain', null, 'FR-RV-05; §13.3 Any save'),
  'action.confirm_link': e('Confirm link', 'plain', null, '§13 Decisions & links mockup row'),
  'action.reject_link': e('Reject', 'plain', null, '§13 Decisions & links mockup row'),
  'action.retry': e('Retry', 'plain', null, '§13.3'),
  'action.refresh': e('Refresh', 'plain', null, 'DR3-3'),
  'action.retry_evidence': e('Retry evidence', 'plain', null, 'FR-RV-06; §13.3 Evidence panel'),
  'action.scan': e('Scan discussions', 'plain', null, 'D7; §13.3 Decisions & links'),
  'remind.in_1_hour': e('1 hour', 'plain', null, '§13 Review queue mockup row'),
  'remind.tomorrow_0900': e('Tomorrow 9:00', 'plain', null, '§13 Review queue mockup row'),
  'save.confirmed_by_you': e('Confirmed by you', 'plain', null, '§13.3 Any save'),
  'save.not_relevant_by_you': p('Marked not relevant by you', 'plain', null, '§13.3 Any save pattern'),
  'save.dismissed_by_you': p('Dismissed by you', 'plain', null, '§13.3 Any save pattern'),
  'save.reminder_set': p('Reminder set for {when}', 'plain', null, '§13.3 Any save pattern'),
  'save.conflict': e('{name} changed this at {time}. Reloaded.', 'plain', null, '§13.3 Any save'),
  'save.network': e("Couldn't save.", 'plain', null, '§13.3 Any save'),
  'save.card_not_saved': e("A newer catch-up updated this card. Your review wasn't saved. Check the card below.", 'notice', null, 'DR4-4'),

  // ── Decisions & links screen (§13.3, D11) ─────────────────────────────────────────────────────
  'decisions.empty': e('No decisions found yet. Scan discussions to look for decisions in {channels}.', 'plain', null, '§13.3 Decisions & links'),
  'decisions.slack_unreachable': e("Slack couldn't be reached.", 'plain', null, '§13.3 Decisions & links'),
  'decisions.channels_unreadable': e("Some channels couldn't be read: {channels}", 'notice', null, '§13.3 Decisions & links'),
  'decisions.column.decision': e('Decision', 'plain', null, 'D11'),
  'decisions.column.status': e('Status', 'plain', null, 'D11'),
  'decisions.column.linked_prs': e('Linked PRs', 'plain', null, 'D11; DR3-6'),
  'decisions.column.thread': e('Thread', 'plain', null, 'D11'),
  'decisions.lead': p('What the team discussed in Slack, and which pull requests may carry it out. AI readings stay unverified until a person confirms them.', 'plain', null, 'InSync layout: Decisions & links'),
  'decisions.stat_confirmed': p('Confirmed decisions', 'plain', null, 'InSync layout: Decisions & links summary'),
  'decisions.stat_unverified': p('Not yet verified', 'plain', null, 'InSync layout: Decisions & links summary and filter'),
  'decisions.stat_unresolved': p('Still unresolved', 'plain', null, 'InSync layout: Decisions & links summary and filter'),
  'decisions.stat_links': p('Links to review', 'plain', null, 'InSync layout: Decisions & links summary'),
  'decisions.filter_label': p('Show', 'plain', null, 'InSync layout: Decisions & links filter'),
  'decisions.filter_all': p('All decisions', 'plain', null, 'InSync layout: Decisions & links filter'),
  'decisions.filter_empty': p('No decisions match this filter.', 'plain', null, 'InSync layout: Decisions & links filter'),
  'decisions.section_thread': p('Slack conversation', 'plain', null, 'InSync layout: decision detail'),
  'decisions.section_reading': p("InSync's reading", 'plain', null, 'InSync layout: decision detail'),

  // ── Review queue (DR3-2, D2) ──────────────────────────────────────────────────────────────────
  'queue.tab.resolved': e('Resolved', 'plain', null, 'DR3-2'),
  'queue.filter.all': e('All {count}', 'plain', null, 'DR3-2'),
  'queue.filter.impacts': e('Impacts {count}', 'plain', null, 'DR3-2'),
  'queue.filter.links': e('Links {count}', 'plain', null, 'DR3-2'),
  'queue.filter.decisions': e('Decisions {count}', 'plain', null, 'DR3-2'),
  'queue.empty': e('Nothing needs review.', 'plain', null, '§13.3 Review queue'),
  'queue.history': e('Review history', 'plain', null, '§13 Review queue mockup row'),
  'queue.undo_last': e('Undo last action', 'plain', null, '§13 Review queue mockup row'),
  'queue.type.impact': e('Impact', 'plain', null, '§4 review queue projection'),
  'queue.type.link': e('Link', 'plain', null, '§4 review queue projection'),
  'queue.type.decision': e('Decision status', 'plain', null, '§4 review queue projection'),
  'queue.open_card': p('Open in Catch-up', 'plain', null, 'D2'),

  // ── Dependencies (SM-5, UD-13, ASN-03 F2 mockup) ──────────────────────────────────────────────
  'mapping.verified': e('Verified', 'ok', 'check', 'SM-5'),
  'mapping.not_verified': e('Not verified', 'neutral', 'help-circle', 'SM-5'),
  'mapping.outdated': e('Not verified (outdated)', 'caution', 'alert-circle', 'SM-5'),
  'mapping.removed': p('Removed', 'neutral', 'trash-2', 'SM-5'),
  'mapping.verified_by': p('Verified by {name} · {date}', 'plain', null, 'SM-5 ("verifier and time recorded")'),
  'mapping.details': e('Selected mapping details', 'plain', null, '§13.1 restated contracts (ASN-03 F2)'),
  'mapping.paths': p('File paths', 'plain', null, 'FR-DM-02'),
  'mapping.endpoints': p('Endpoints', 'plain', null, 'FR-DM-01'),
  'mapping.response_identifiers': p('Response identifiers', 'plain', null, 'UD-13'),
  'mapping.tasks': p('Linked tasks', 'plain', null, 'FR-DM-03'),
  'action.edit_mapping': p('Edit', 'plain', null, 'W4'),
  'action.verify_mapping': p('Verify', 'plain', null, 'W4; SM-5'),
  'action.unverify_mapping': p('Mark not verified', 'plain', null, 'V1-B'),
  'action.remove_mapping': p('Remove', 'plain', null, 'W4; SM-5'),
  'action.save': p('Save', 'plain', null, 'W4'),

  // ── Facilitator (W6, D10) ─────────────────────────────────────────────────────────────────────
  'admin.code': p('Admin code', 'plain', null, 'W6'),
  'admin.mode': p('Mode', 'plain', null, 'W6'),
  'admin.mode.fixture': p('Fixture', 'plain', null, 'W6'),
  'admin.mode.live': p('Live', 'plain', null, 'W6'),
  'admin.variant': p('Planted-error variant', 'plain', null, 'W6'),
  'admin.variant.none': p('None', 'plain', null, 'W6'),
  'admin.variant.5a': p('5a: AI-inferred agreement', 'plain', null, 'W6; D11'),
  'admin.variant.5b': p('5b: wrong link', 'plain', null, 'W6; D18'),
  'admin.study_persona': p('Study persona', 'plain', null, 'D10'),
  'admin.reset': p('Reset to baseline', 'plain', null, 'W6'),
  'admin.export_log': p('Export log', 'plain', null, 'W6 (Should)'),
} as const satisfies Record<string, Entry>;

export type VocabularyKey = keyof typeof VOCABULARY;
export const VOCABULARY_KEYS = Object.keys(VOCABULARY) as [VocabularyKey, ...VocabularyKey[]];

type TextOf<K extends VocabularyKey> = (typeof VOCABULARY)[K]['text'];
type PlaceholdersIn<S extends string> = S extends `${string}{${infer P}}${infer Rest}` ? P | PlaceholdersIn<Rest> : never;
export type PlaceholderOf<K extends VocabularyKey> = PlaceholdersIn<TextOf<K>>;
export type VocabularyParams<K extends VocabularyKey> = { [P in PlaceholderOf<K>]: string | number };

/** The placeholder names in a template, in order of first appearance. */
export function placeholdersOf(template: string): string[] {
  return [...new Set([...template.matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g)].map((m) => m[1] as string))];
}

/** A server-sent label: the client renders text, icon and variant from the vocabulary. */
export const labelRefSchema = z
  .object({
    key: z.enum(VOCABULARY_KEYS),
    params: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .superRefine((ref, ctx) => {
    const expected = placeholdersOf(VOCABULARY[ref.key].text).sort();
    const given = Object.keys(ref.params).sort();
    if (expected.join(',') !== given.join(',')) {
      ctx.addIssue({ code: 'custom', message: `label ${ref.key} needs params {${expected.join(', ')}}, got {${given.join(', ')}}` });
    }
  });
export type LabelRef = z.infer<typeof labelRefSchema>;

/** Typed constructor for a LabelRef. */
export function label<K extends VocabularyKey>(
  key: K,
  ...params: [PlaceholderOf<K>] extends [never] ? [] : [VocabularyParams<K>]
): LabelRef {
  return { key, params: (params[0] ?? {}) as Record<string, string | number> };
}

/** Fill a template. Throws if a placeholder is missing, so a missing value never renders as "{name}". */
export function formatLabel(ref: LabelRef): string {
  return VOCABULARY[ref.key].text.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (_, name: string) => {
    const value = ref.params[name];
    if (value === undefined) throw new Error(`formatLabel: ${ref.key} is missing {${name}}`);
    return String(value);
  });
}
