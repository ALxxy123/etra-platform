import { describe, expect, it } from 'vitest';
import { KeyedQueue } from './keyed-queue';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

describe('KeyedQueue', () => {
  it('runs one job per key at a time, in arrival order, while other keys proceed', async () => {
    const queue = new KeyedQueue(10);
    const log: string[] = [];
    let active = 0; let peak = 0;
    const job = (key: string, id: number) => queue.run(key, async () => {
      active++; peak = Math.max(peak, active); log.push(`${key}${id}+`); await tick(); log.push(`${key}${id}-`); active--;
    });
    await Promise.all([job('a', 1), job('a', 2), job('b', 1), job('a', 3)]);
    expect(log.filter(entry => entry.startsWith('a'))).toEqual(['a1+', 'a1-', 'a2+', 'a2-', 'a3+', 'a3-']);
    expect(peak).toBe(2); // one "a" and one "b" at most
    expect(queue.depth('a')).toBe(0);
  });

  it('a failing job does not block the next one', async () => {
    const queue = new KeyedQueue(10);
    const results = await Promise.allSettled([queue.run('a', async () => { throw new Error('boom'); }), queue.run('a', async () => 'ok')]);
    expect(results.map(result => result.status)).toEqual(['rejected', 'fulfilled']);
  });

  it('refuses beyond the depth limit with 429 and recovers afterwards', async () => {
    const queue = new KeyedQueue(2);
    const slow = () => queue.run('a', tick);
    const results = await Promise.allSettled([slow(), slow(), slow()]);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    expect(String((results[2] as PromiseRejectedResult).reason?.getStatus?.())).toBe('429');
    await expect(queue.run('a', async () => 1)).resolves.toBe(1);
  });
});
