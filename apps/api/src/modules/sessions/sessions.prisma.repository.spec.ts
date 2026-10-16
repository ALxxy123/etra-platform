import { describe, expect, it, vi } from 'vitest';
import { PrismaSessionsRepository } from './sessions.prisma.repository';

describe('session mutation deadlines after row-lock waits', () => {
  it.each(['join', 'attendance'] as const)(
    'rejects %s when its deadline passes while waiting for the lock', async (operation) => {
      let release!: () => void;
      let acquired!: () => void;
      const waiting = new Promise<void>((resolve) => { acquired = resolve; });
      const lock = new Promise<void>((resolve) => { release = resolve; });
      const deadline = new Date('2026-10-16T10:00:00Z');
      let now = new Date(deadline.getTime() - 1);
      const clock = vi.fn(() => now);
      const tx = {
        $queryRaw: vi.fn(async () => { acquired(); await lock; }),
        liveSession: {
          findFirst: vi.fn().mockResolvedValue({
            status: 'SCHEDULED', kind: 'GROUP', courseId: null, capacity: 2,
            startAt: operation === 'join' ? deadline : new Date(deadline.getTime() - 60_000),
            endAt: operation === 'attendance' ? deadline : new Date(deadline.getTime() + 60_000),
          }),
        },
        sessionParticipant: { count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
      };
      const repository = new PrismaSessionsRepository({
        $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
      } as never);
      const result = operation === 'join'
        ? repository.joinGroupSession('session', 'student', clock)
        : repository.markSelfAttendanceIfScheduled('session', 'student', clock);
      await waiting;
      expect(clock).not.toHaveBeenCalled();
      now = new Date(deadline.getTime() + 1);
      release();
      expect(await result).toEqual(operation === 'join' ? { status: 'PAST' } : false);
      expect(clock).toHaveBeenCalledOnce();
      expect(tx.sessionParticipant.create).not.toHaveBeenCalled();
      expect(tx.sessionParticipant.updateMany).not.toHaveBeenCalled();
    },
  );
});
