// The review buttons of one item. Buttons come only from the server's `allowedActions` (C10); the client
// never decides which actions a state offers. A disabled entry stays focusable with its visible reason
// (DR3-8), and Retry evidence follows the disabled actions as the next Tab stop. For an expired item the
// client re-checks the evidence at once (DR4-3): while it checks, the resolving actions show "Checking
// evidence…" (aria-busy); a successful check enables the entries the server held back for it
// (`checking_evidence`), and a failed one shows "Evidence unavailable: retry first".
import { useId, useRef, useState } from 'react';
import type { ActionState } from '#shared/dto/common.ts';
import type { DisabledReason, EvidenceState, ItemAction } from '#shared/enums.ts';
import { RESOLVING_ACTIONS } from '#shared/enums.ts';
import type { VocabularyKey } from '#shared/vocabulary.ts';
import { t, tk } from '../lib/text.ts';
import { Button } from './Button.tsx';

export type Recheck = 'idle' | 'checking' | 'ok' | 'failed';

export interface ActionBarProps {
  actions: readonly ActionState[];
  evidenceState?: EvidenceState;
  recheck?: Recheck;
  onAction: (action: ItemAction, option?: string) => void;
  busyAction?: ItemAction | null;
  labels?: Partial<Record<ItemAction, VocabularyKey>>;
  exclude?: readonly ItemAction[];
}

const DEFAULT_LABEL: Record<ItemAction, VocabularyKey> = {
  confirm: 'action.confirm',
  not_relevant: 'action.not_relevant',
  remind_later: 'action.remind_later',
  dismiss: 'action.dismiss',
  reopen: 'action.reopen',
  retry_analysis: 'action.retry',
  confirm_link: 'action.confirm_link',
  reject_link: 'action.reject_link',
  set_status: 'set_status.heading',
  edit_mapping: 'action.edit_mapping',
  verify_mapping: 'action.verify_mapping',
  unverify_mapping: 'action.unverify_mapping',
  remove_mapping: 'action.remove_mapping',
  retry_evidence: 'action.retry_evidence',
  undo: 'action.undo',
};

const REASON_LABEL: Record<DisabledReason, VocabularyKey> = {
  evidence_unavailable: 'evidence.unavailable_retry_first',
  checking_evidence: 'evidence.checking',
};

const isResolving = (action: ItemAction) => (RESOLVING_ACTIONS as readonly ItemAction[]).includes(action);

/** The entries as displayed, given the client's evidence re-check (DR4-3). Exported for the Set status control. */
export function displayedActions(actions: readonly ActionState[], evidenceState: EvidenceState | undefined, recheck: Recheck): ActionState[] {
  if (evidenceState !== 'expired' || recheck === 'idle') return [...actions];
  return actions.map((a) => {
    if (recheck === 'checking' && isResolving(a.action)) return { ...a, enabled: false, reason: 'checking_evidence' };
    if (recheck === 'failed' && isResolving(a.action)) return { ...a, enabled: false, reason: 'evidence_unavailable' };
    return a;
  });
}

/** Retry evidence goes right after the last disabled action, so it is the next Tab stop (DR3-8). */
function ordered(actions: ActionState[]): ActionState[] {
  const retry = actions.find((a) => a.action === 'retry_evidence');
  const lastDisabled = actions.map((a) => !a.enabled).lastIndexOf(true);
  if (!retry || lastDisabled < 0) return actions;
  const rest = actions.filter((a) => a !== retry);
  const at = rest.map((a) => !a.enabled).lastIndexOf(true) + 1;
  return [...rest.slice(0, at), retry, ...rest.slice(at)];
}

export function ActionBar({ actions, evidenceState, recheck = 'idle', onAction, busyAction = null, labels = {}, exclude = [] }: ActionBarProps) {
  const id = useId();
  const visible = ordered(displayedActions(actions, evidenceState, recheck).filter((a) => !exclude.includes(a.action)));
  const reasons = [...new Set(visible.filter((a) => !a.enabled && a.reason).map((a) => a.reason as DisabledReason))];
  const reasonId = (reason: DisabledReason) => `${id}-${reason}`;
  const checking = evidenceState === 'expired' && recheck === 'checking';
  if (visible.length === 0) return null;
  return (
    <div className="action-bar" role="group" aria-busy={checking ? 'true' : undefined}>
      {reasons.map((reason) => (
        <p key={reason} id={reasonId(reason)} className="action-bar__reason">
          {tk(REASON_LABEL[reason])}
        </p>
      ))}
      <div className="action-bar__buttons">
        {visible.map((a) => {
          const name = tk(labels[a.action] ?? DEFAULT_LABEL[a.action]);
          const common = {
            disabled: !a.enabled,
            reasonId: a.reason ? reasonId(a.reason) : null,
            busy: busyAction === a.action,
          };
          if (a.action === 'remind_later' && a.enabled && a.options && a.options.length > 0) {
            return <RemindMenu key={a.action} name={name} options={a.options as string[]} busy={common.busy} onPick={(option) => onAction('remind_later', option)} />;
          }
          return (
            <Button key={a.action} {...common} onClick={() => onAction(a.action, undefined)}>
              {name}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function RemindMenu({ name, options, busy, onPick }: { name: string; options: string[]; busy: boolean; onPick: (option: string) => void }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div
      className="menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <Button ref={toggle} busy={busy} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
        {name}
      </Button>
      {open ? (
        <div className="menu__list" id={listId}>
          {options.map((option) => (
            <Button
              key={option}
              variant="quiet"
              onClick={() => {
                setOpen(false);
                onPick(option);
              }}
            >
              {t(option === 'in_1_hour' ? 'remind.in_1_hour' : 'remind.tomorrow_0900')}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
