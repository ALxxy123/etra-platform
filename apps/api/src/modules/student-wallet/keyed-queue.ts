import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Runs work for the same key one at a time inside this process.
 *
 * A wallet transaction that waits on the per-student database lock still holds a pool
 * connection while it waits. Queuing here first means one student can occupy at most one
 * connection per instance, however many requests they fire, so a burst on one wallet
 * cannot starve everyone else's transactions (measured: P2028 under a 50-operation storm).
 * The database advisory lock still serializes across instances. A queue deeper than
 * `maxDepth` is refused with 429 instead of growing without bound.
 */
export class KeyedQueue {
  private readonly queues = new Map<string, { tail: Promise<void>; depth: number }>();

  constructor(private readonly maxDepth: number) {}

  depth(key: string): number { return this.queues.get(key)?.depth ?? 0; }

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const entry = this.queues.get(key) ?? { tail: Promise.resolve(), depth: 0 };
    if (entry.depth >= this.maxDepth) throw new HttpException('WALLET_BUSY', HttpStatus.TOO_MANY_REQUESTS);
    entry.depth++;
    this.queues.set(key, entry);
    const previous = entry.tail;
    let release!: () => void;
    entry.tail = new Promise<void>(resolve => { release = resolve; });
    try {
      await previous;
      return await work();
    } finally {
      release();
      if (--entry.depth === 0 && this.queues.get(key) === entry) this.queues.delete(key);
    }
  }
}
