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
});
