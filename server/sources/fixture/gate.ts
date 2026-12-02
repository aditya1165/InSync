// The fixture call gate: every fixture port call (GitHub, Slack, and the LLM fixture provider through
// the composition root) passes through it, in this order:
//   1. the call is counted (CallCounters);
//   2. a matching fault, if any, is consumed; otherwise the result is computed from the current state;
//   3. the call waits at every matching unreleased barrier (so a delayed fetch returns the state it read
//      before the pause, as a slow live fetch would; barrier tests, INV-27);
//   4. the configured fixture latency elapses (A-6; 0 in tests);
//   5. the result is returned, or the fault's (or the read's own) error thrown.
// llm/ can't import sources/ (design §3), so the composition root hands `run` to the LLM fixture
// provider as a plain function.
import type { Barrier, BarrierControl, CallCounters, FaultControl, FaultError, FaultMatch, PortName } from './control.ts';

/** What a call is about, for fault and barrier matching. */
export interface FixtureCall {
  readonly port: PortName;
  readonly method: string;
  readonly channelId?: string;
  readonly rootTs?: string;
  readonly prNumber?: number;
}

export interface FixtureGate {
  readonly faults: FaultControl;
  readonly barriers: BarrierControl;
  readonly counters: CallCounters;
  /** Runs one port call through the gate; `toError` turns an injected fault into the port's error. */
  run<T>(call: FixtureCall, compute: () => T, toError: (fault: FaultError) => Error): Promise<T>;
}

export interface FixtureLatency {
  readonly github: number;
  readonly slack: number;
  readonly llm: number;
}

/** Every field the match names must equal the call's. */
function matches(match: FaultMatch, call: FixtureCall): boolean {
  return (
    match.port === call.port &&
    (match.method === undefined || match.method === call.method) &&
    (match.channelId === undefined || match.channelId === call.channelId) &&
    (match.rootTs === undefined || match.rootTs === call.rootTs) &&
    (match.prNumber === undefined || match.prNumber === call.prNumber)
  );
}

interface Fault {
  readonly match: FaultMatch;
  readonly error: FaultError;
  remaining: number | null;
}

interface PendingBarrier {
  readonly match: FaultMatch;
  released: boolean;
  readonly release: Promise<void>;
  reach(): void;
}

export function createFixtureGate(options?: { readonly latencyMs?: FixtureLatency; readonly concurrency?: Readonly<Record<'github' | 'slack', number>> }): FixtureGate {
  let faults: Fault[] = [];
  let barriers: PendingBarrier[] = [];
  const counts = new Map<string, number>();
  const inFlight = { github: 0, slack: 0 };
  const queued = { github: [] as Array<() => void>, slack: [] as Array<() => void> };

  const faultControl: FaultControl = {
    inject(match, error, times) {
      if (error.port !== match.port) throw new Error(`fault for port ${match.port} carries a ${error.port} error`);
      if (times !== null && (!Number.isInteger(times) || times < 1)) throw new RangeError(`fault times must be a positive integer or null, got ${times}`);
      const fault: Fault = { match, error, remaining: times };
      faults.push(fault);
      return {
        clear() {
          faults = faults.filter((f) => f !== fault);
        },
      };
    },
    clearAll() {
      faults = [];
    },
  };

  const barrierControl: BarrierControl = {
    pause(match): Barrier {
      let reach!: () => void;
      let release!: () => void;
      const reached = new Promise<void>((resolve) => (reach = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const pending: PendingBarrier = { match, released: false, release: released, reach };
      barriers.push(pending);
      return {
        reached,
        release() {
          pending.released = true;
          barriers = barriers.filter((b) => b !== pending);
          release();
        },
      };
    },
  };

  const counters: CallCounters = {
    count(port, method) {
      if (method !== undefined) return counts.get(`${port}:${method}`) ?? 0;
      let total = 0;
      for (const [key, n] of counts) if (key.startsWith(`${port}:`)) total += n;
      return total;
    },
    reset() {
      counts.clear();
    },
  };

  async function dispatch<T>(call: FixtureCall, compute: () => T, toError: (fault: FaultError) => Error): Promise<T> {
      const key = `${call.port}:${call.method}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);

      let outcome: { ok: true; value: T } | { ok: false; error: unknown };
      const fault = faults.find((f) => matches(f.match, call));
      if (fault) {
        if (fault.remaining !== null) {
          fault.remaining -= 1;
          if (fault.remaining <= 0) faults = faults.filter((f) => f !== fault);
        }
        outcome = { ok: false, error: toError(fault.error) };
      } else {
        try {
          outcome = { ok: true, value: compute() };
        } catch (error) {
          outcome = { ok: false, error };
        }
      }

      for (const barrier of barriers.filter((b) => !b.released && matches(b.match, call))) {
        barrier.reach();
        await barrier.release;
      }
      const latency = options?.latencyMs?.[call.port] ?? 0;
      if (latency > 0) await new Promise<void>((resolve) => setTimeout(resolve, latency));

      if (!outcome.ok) throw outcome.error;
      return outcome.value;
  }

  return {
    faults: faultControl,
    barriers: barrierControl,
    counters,
    async run(call, compute, toError) {
      const port = call.port;
      if (port === 'llm' || !options?.concurrency) return dispatch(call, compute, toError);
      if (inFlight[port] >= options.concurrency[port]) {
        await new Promise<void>((resume) => queued[port].push(resume));
      } else {
        inFlight[port]++;
      }
      try {
        return await dispatch(call, compute, toError);
      } finally {
        const resume = queued[port].shift();
        if (resume) resume();
        else inFlight[port]--;
      }
    },
  };
}
