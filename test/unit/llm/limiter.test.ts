// The concurrency limiter behind the gateway's LLM limit (design §9 item 10).
import { describe, expect, it } from 'vitest';
import { createLimiter } from '#shared/concurrency.ts';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('createLimiter', () => {
  it('admits at most max holders and hands slots over in FIFO order', async () => {
    const limiter = createLimiter(2);
    const order: number[] = [];
    const releases = await Promise.all([limiter.acquire(), limiter.acquire()]);
    const waiting = [3, 4].map((n) => limiter.acquire().then((release) => (order.push(n), release)));
    await tick();
    expect(limiter.active).toBe(2);
    expect(limiter.queued).toBe(2);
    releases[0]!();
    await tick();
    expect(order).toEqual([3]);
    releases[1]!();
    await tick();
    expect(order).toEqual([3, 4]);
    for (const release of await Promise.all(waiting)) release();
    expect(limiter.active).toBe(0);
  });

  it('a waiter aborted in the queue never takes a slot', async () => {
    const limiter = createLimiter(1);
    const release = await limiter.acquire();
    const controller = new AbortController();
    const aborted = limiter.acquire(controller.signal);
    controller.abort();
    await expect(aborted).rejects.toBeDefined();
    expect(limiter.queued).toBe(0);
    release();
    expect(limiter.active).toBe(0);
  });

  it('an already aborted signal is refused at once', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createLimiter(1).acquire(controller.signal)).rejects.toBeDefined();
  });

  it('releasing twice frees only one slot', async () => {
    const limiter = createLimiter(1);
    const release = await limiter.acquire();
    release();
    release();
    expect(limiter.active).toBe(0);
    const again = await limiter.acquire();
    expect(limiter.active).toBe(1);
    again();
  });

  it('refuses a limit below 1', () => {
    expect(() => createLimiter(0)).toThrow();
  });
});
