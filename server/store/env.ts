// What commands and queries need besides the database: validated config, the baseline loader, the reset
// hooks and the display lookups for data the store never holds (PR titles, message authors, URLs).
//
// WP0 froze the command and query factories as `(store, clock)`, so this rides on the Store handle the
// composition root builds (contract change request CCR-1 in the WP4 report proposes passing it to the
// factories instead). Store imports no other server module, so everything here is shared/ types or
// plain functions the composition root wires to sources/ and pipeline/.
import type { Baseline } from '#shared/baseline.ts';
import type { LimitsConfig, RosterConfig, SourcesConfig } from '#shared/config.ts';
import type { AppMode } from '#shared/enums.ts';

/** PR facts the store doesn't keep (NFR-PR-03 keeps content out; these come from the sources cache). */
export interface PrDisplay {
  readonly title: string;
  readonly authorLogin: string;
  readonly updatedAt: string;
  readonly headSha: string;
}

export interface DisplayPort {
  /** The PR's title, author, update time and head, when the sources cache knows it; else null. */
  pr(prNumber: number): PrDisplay | null;
  /** Message ts → Slack user ID for a thread, when the sources cache knows it; else null. */
  threadAuthors(channelId: string, rootTs: string): Readonly<Record<string, string>> | null;
  /** URL builders for allowlisted hosts only (INV-14); WP1's sources/urls behind them. */
  slackThreadUrl(channelId: string, rootTs: string): string;
  prUrl(prNumber: number): string;
}

export interface StoreEnv {
  readonly limits: LimitsConfig;
  readonly roster: RosterConfig;
  readonly sources: SourcesConfig;
  readonly display: DisplayPort;
  readonly availableModes?: AppMode[];
  /** The baseline for a mode (fixtures/baselines/<mode>.json); validated by the seed loader. */
  readonly loadBaseline: (mode: AppMode) => unknown;
  /**
   * Called right after a reset commits, in the same synchronous call (so nothing interleaves): aborts
   * in-flight runs and clears the raw TTL cache (design §9 item 5). The epoch fence already stops any
   * late write from an aborted run.
   */
  readonly onReset: (epoch: number) => void;
}

export type { Baseline };
