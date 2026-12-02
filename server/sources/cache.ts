// The raw TTL cache (plan §8 step 8; design §3; C9, NFR-PR-03): Slack threads and GitHub PRs in memory
// only, never written anywhere, cleared on reset. Expiry is lazy (checked on read): no timers (INV-16).
import type { ClockPort, FileAtRef, PullDetail, PullFile, SlackMessage } from './ports.ts';

export interface TtlCache<V> {
  /** The value while younger than the TTL; an expired entry is dropped. */
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  delete(key: string): void;
  clear(): void;
  /** Live (unexpired) entries. */
  readonly size: number;
}

export function createTtlCache<V>(options: { readonly clock: ClockPort; readonly ttlMs: number }): TtlCache<V> {
  const entries = new Map<string, { readonly value: V; readonly storedAt: number }>();
  const now = () => Date.parse(options.clock.now());
  const fresh = (storedAt: number, at: number) => at - storedAt < options.ttlMs;
  const purge = (at: number) => {
    for (const [key, entry] of entries) if (!fresh(entry.storedAt, at)) entries.delete(key);
  };
  return {
    get(key) {
      const entry = entries.get(key);
      if (entry === undefined) return undefined;
      if (fresh(entry.storedAt, now())) return entry.value;
      entries.delete(key);
      return undefined;
    },
    set(key, value) {
      const at = now();
      purge(at);
      entries.set(key, { value, storedAt: at });
    },
    delete(key) {
      entries.delete(key);
    },
    clear() {
      entries.clear();
    },
    get size() {
      purge(now());
      return entries.size;
    },
  };
}

export interface CachedPull {
  readonly pull: PullDetail;
  readonly files: readonly PullFile[];
  readonly contract?: FileAtRef;
  readonly patchVerified?: true;
}

export interface CachedComponent {
  readonly headSha: string;
  readonly paths: readonly string[];
  readonly files: readonly FileAtRef[];
}

/** Raw content per thread, PR and component. */
export interface RawCache {
  readonly threads: TtlCache<readonly SlackMessage[]>;
  readonly wholeThreads: TtlCache<true>;
  readonly pulls: TtlCache<CachedPull>;
  readonly components: TtlCache<CachedComponent>;
  /** Called by reset (design §9 item 5). */
  clear(): void;
}

/** TTL from limits.evidence.ttlMinutes. */
export function createRawCache(options: { readonly clock: ClockPort; readonly ttlMinutes: number }): RawCache {
  const ttlMs = options.ttlMinutes * 60_000;
  const threads = createTtlCache<readonly SlackMessage[]>({ clock: options.clock, ttlMs });
  const wholeThreads = createTtlCache<true>({ clock: options.clock, ttlMs });
  const pulls = createTtlCache<CachedPull>({ clock: options.clock, ttlMs });
  const components = createTtlCache<CachedComponent>({ clock: options.clock, ttlMs });
  return {
    threads,
    wholeThreads,
    pulls,
    components,
    clear() {
      threads.clear();
      wholeThreads.clear();
      pulls.clear();
      components.clear();
    },
  };
}

/** The thread key, which is also its subject ID (`<channelId>:<rootTs>`, commands/pipeline-api SubjectRef). */
export function threadKey(channelId: string, rootTs: string): string {
  return `${channelId}:${rootTs}`;
}

export function pullKey(number: number): string {
  return String(number);
}
