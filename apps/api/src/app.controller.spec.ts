import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppController } from './app.controller';
import type { PrismaService } from './database/prisma/prisma.service';

const controller = (queryRaw: () => Promise<unknown>) =>
  new AppController({ $queryRaw: queryRaw } as unknown as PrismaService);

describe('health endpoints', () => {
  it('health stays 200 with db "down" (a platform health check must not restart the container for a database outage)', async () => {
    const result = await controller(() => Promise.reject(new Error('down'))).health();
    expect(result).toMatchObject({ status: 'ok', db: 'down' });
  });

  it('ready reports up', async () => {
    await expect(controller(() => Promise.resolve([{ '?column?': 1 }])).ready()).resolves.toMatchObject({ status: 'ready', db: 'up' });
  });

  it('ready answers 503 when the database fails', async () => {
    await expect(controller(() => Promise.reject(new Error('down'))).ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('a saturated pool reports down after the probe timeout instead of hanging', async () => {
    vi.useFakeTimers();
    try {
      const pending = controller(() => new Promise(() => undefined)).health();
      await vi.advanceTimersByTimeAsync(3100);
      await expect(pending).resolves.toMatchObject({ db: 'down' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares a timed-out query across health and readiness until the real query settles', async () => {
    vi.useFakeTimers();
    try {
      let resolveQuery!: (value: unknown) => void;
      const query = vi.fn(() => new Promise((resolve) => { resolveQuery = resolve; }));
      const app = controller(query);
      const health = app.health();
      // Attach a rejection handler before advancing the readiness timeout.
      const ready = app.ready().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(3100);
      await expect(health).resolves.toMatchObject({ db: 'down' });
      expect(await ready).toBeInstanceOf(ServiceUnavailableException);
      for (let index = 0; index < 5; index++) {
        await expect(app.health()).resolves.toMatchObject({ db: 'down' });
        await expect(app.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
      }
      expect(query).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      resolveQuery([{ '?column?': 1 }]);
      await vi.advanceTimersByTimeAsync(0);
      await expect(app.ready()).resolves.toMatchObject({ db: 'up' });
      expect(query).toHaveBeenCalledTimes(1);

      // A settled probe is cached briefly, then a fresh query can establish recovery.
      query.mockImplementation(() => Promise.resolve([]));
      await vi.advanceTimersByTimeAsync(1001);
      await expect(app.health()).resolves.toMatchObject({ db: 'up' });
      expect(query).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles a late query rejection and permits a new probe after the short cache expires', async () => {
    vi.useFakeTimers();
    try {
      let rejectQuery!: (reason: Error) => void;
      const query = vi.fn(() => new Promise((_, reject) => { rejectQuery = reject; }));
      const app = controller(query);
      const pending = app.health();
      await vi.advanceTimersByTimeAsync(3100);
      await expect(pending).resolves.toMatchObject({ db: 'down' });
      rejectQuery(new Error('late connection failure'));
      await vi.advanceTimersByTimeAsync(0);
      await expect(app.health()).resolves.toMatchObject({ db: 'down' });
      expect(query).toHaveBeenCalledTimes(1);
      query.mockImplementation(() => Promise.resolve([]));
      await vi.advanceTimersByTimeAsync(1001);
      await expect(app.ready()).resolves.toMatchObject({ db: 'up' });
      expect(query).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
