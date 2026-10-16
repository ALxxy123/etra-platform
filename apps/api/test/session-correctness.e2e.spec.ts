import { BadRequestException, ConflictException, type INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { SessionsService } from '../src/modules/sessions/sessions.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describeE2E('session privacy, capacity and manual attendance precedence (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sessions: SessionsService;
  let mentorId: string;
  let studentIds: string[];

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    sessions = app.get(SessionsService);
    const mentor = await prisma.user.create({
      data: { email: 'host@sessions.test', fullName: 'Session host', role: 'MENTOR', status: 'ACTIVE' },
    });
    mentorId = mentor.id;
    studentIds = [];
    for (let index = 0; index < 3; index += 1) {
      const student = await prisma.user.create({
        data: { email: `student-${index}@sessions.test`, fullName: `Student ${index}`, status: 'ACTIVE' },
      });
      studentIds.push(student.id);
    }
  }, 180_000);

  afterAll(async () => { await app?.close(); });
  afterEach(() => { vi.restoreAllMocks(); });

  const createGroup = (overrides: Partial<Prisma.LiveSessionUncheckedCreateInput> = {}) =>
    prisma.liveSession.create({
      data: {
        mentorId, title: 'Capacity regression', kind: 'GROUP', capacity: 2,
        startAt: new Date(Date.now() + 3_600_000), endAt: new Date(Date.now() + 7_200_000),
        ...overrides,
      },
    });

  // Hold a real PostgreSQL row lock until every contender is waiting. This
  // forces the race without relying on request speed or arbitrary delays.
  async function holdSession(id: string) {
    const locked = deferred();
    const release = deferred();
    let transaction!: Prisma.TransactionClient;
    const done = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM live_sessions WHERE id = ${id}::uuid FOR UPDATE`;
      transaction = tx;
      locked.resolve();
      await release.promise;
    }, { timeout: 15_000 });
    await locked.promise;
    return { release: release.resolve, done, transaction };
  }

  async function waitForContenders(count: number) {
    await expect.poll(async () => {
      const [row] = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND (query LIKE '%live_sessions%' OR query LIKE '%session_participants%')
          AND pid <> pg_backend_pid()`;
      return row!.count;
    }, { timeout: 5_000, interval: 10 }).toBeGreaterThanOrEqual(count);
  }

  it.each(['join', 'attendance'] as const)(
    'rejects %s when the clock crosses its deadline during a real row-lock wait', async (operation) => {
      const deadline = new Date(Date.now() + 3_600_000);
      let now = new Date(deadline.getTime() - 1);
      vi.spyOn(sessions as unknown as { now(): Date }, 'now').mockImplementation(() => now);
      const session = await createGroup({
        startAt: operation === 'join' ? deadline : new Date(deadline.getTime() - 60_000),
        endAt: operation === 'attendance' ? deadline : new Date(deadline.getTime() + 60_000),
      });
      const studentId = studentIds[0]!;
      if (operation === 'attendance') {
        await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId } });
      }
      const hold = await holdSession(session.id);
      const result = (operation === 'join'
        ? sessions.join(studentId, session.id, {} as never)
        : sessions.markSelfAttendance(studentId, session.id)
      ).then(() => null, (error: unknown) => error);
      try {
        await waitForContenders(1);
        now = new Date(deadline.getTime() + 1);
      } finally {
        hold.release();
        await hold.done;
      }
      expect(await result).toBeInstanceOf(BadRequestException);
      if (operation === 'join') {
        expect(await prisma.sessionParticipant.count({ where: { sessionId: session.id } })).toBe(0);
      } else {
        expect(await prisma.sessionParticipant.findUniqueOrThrow({
          where: { sessionId_studentId: { sessionId: session.id, studentId } },
        })).toMatchObject({ attended: false });
      }
    },
  );

  it('lets exactly one of two distinct students take the last standalone group seat', async () => {
    const session = await createGroup();
    await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId: studentIds[0]! } });
    const hold = await holdSession(session.id);
    const joins = studentIds.slice(1).map((studentId) =>
      sessions.join(studentId, session.id, { goals: 'My private goal' } as never));
    const results = Promise.allSettled(joins);
    try {
      await waitForContenders(2);
    } finally {
      hold.release();
      await hold.done;
    }
    const settled = await results;
    expect(settled.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    const rejected = settled.find((row) => row.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.sessionParticipant.count({ where: { sessionId: session.id } })).toBe(2);
  });

  it.each(['CANCELLED', 'PAST', 'COURSE_BOUND'] as const)(
    'rechecks %s eligibility after a waiting join acquires the session lock', async (change) => {
      const session = await createGroup();
      const course = change === 'COURSE_BOUND'
        ? await prisma.course.create({ data: { title: 'Paid session', slug: 'session-course-bound', mentorId } })
        : null;
      const hold = await holdSession(session.id);
      const join = sessions.join(studentIds[0]!, session.id, {} as never)
        .then(() => null, (error: unknown) => error);
      try {
        await waitForContenders(1);
        await hold.transaction.liveSession.update({
          where: { id: session.id },
          data: change === 'CANCELLED' ? { status: 'CANCELLED' }
            : change === 'PAST' ? { startAt: new Date(Date.now() - 3_600_000) }
              : { courseId: course!.id },
        });
      } finally {
        hold.release();
        await hold.done;
      }
      expect(await join).toBeInstanceOf(BadRequestException);
      expect(await prisma.sessionParticipant.count({ where: { sessionId: session.id } })).toBe(0);
    },
  );

  it.each(['mentor-first', 'student-first'] as const)(
    'keeps explicit absence when completion races self attendance (%s)', async (order) => {
      const studentId = studentIds[0]!;
      const session = await createGroup({
        startAt: new Date(Date.now() - 600_000), endAt: new Date(Date.now() + 3_600_000),
      });
      await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId } });
      const hold = await holdSession(session.id);
      const mark = () => sessions.markSelfAttendance(studentId, session.id)
        .then(() => null, (error: unknown) => error);
      const complete = () => sessions.complete({ id: mentorId, role: 'MENTOR' } as never, session.id, {
        attendance: { [studentId]: false }, summary: 'Mentor decided absent',
      } as never);
      let self!: Promise<unknown>;
      let completion!: ReturnType<typeof complete>;
      try {
        if (order === 'mentor-first') completion = complete();
        else self = mark();
        await waitForContenders(1);
        if (order === 'mentor-first') self = mark();
        else completion = complete();
        await waitForContenders(2);
      } finally {
        hold.release();
        await hold.done;
      }
      await completion;
      const selfResult = await self;
      if (order === 'mentor-first') expect(selfResult).toBeInstanceOf(BadRequestException);
      else expect(selfResult).toBeNull();
      expect(await prisma.sessionParticipant.findUniqueOrThrow({
        where: { sessionId_studentId: { sessionId: session.id, studentId } },
      })).toMatchObject({ attended: false });
      await expect(sessions.markSelfAttendance(studentId, session.id)).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('marks ordinary attendance during a scheduled session', async () => {
    const session = await createGroup({
      startAt: new Date(Date.now() - 600_000), endAt: new Date(Date.now() + 3_600_000),
    });
    const studentId = studentIds[0]!;
    await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId } });
    await sessions.markSelfAttendance(studentId, session.id);
    expect(await prisma.sessionParticipant.findUniqueOrThrow({
      where: { sessionId_studentId: { sessionId: session.id, studentId } },
    })).toMatchObject({ attended: true });
  });

  it('redacts peer goals and an early course meeting URL for a promoted student attending as mentor', async () => {
    const attendeeId = studentIds[0]!;
    const peerId = studentIds[1]!;
    await prisma.user.update({ where: { id: attendeeId }, data: { role: 'MENTOR' } });
    const course = await prisma.course.create({
      data: { title: 'Promoted attendee', slug: 'promoted-session-attendee', mentorId },
    });
    await prisma.enrollment.create({ data: { courseId: course.id, studentId: attendeeId, mentorId } });
    const session = await createGroup({ courseId: course.id, meetingUrl: 'https://discord.gg/session-private' });
    await prisma.sessionParticipant.createMany({ data: [
      { sessionId: session.id, studentId: attendeeId, goals: 'My own goal' },
      { sessionId: session.id, studentId: peerId, goals: 'Peer confidential goal' },
    ] });
    const attendee = await sessions.getOne({ id: attendeeId, role: 'MENTOR' } as never, session.id);
    expect(attendee.meetingUrl).toBeNull();
    expect(attendee.participants.find((p) => p.studentId === attendeeId)?.goals).toBe('My own goal');
    expect(attendee.participants.find((p) => p.studentId === peerId)?.goals).toBeNull();
    for (const user of [{ id: mentorId, role: 'MENTOR' }, { id: 'admin-viewer', role: 'ADMIN' }]) {
      const privileged = await sessions.getOne(user as never, session.id);
      expect(privileged.meetingUrl).toBe('https://discord.gg/session-private');
      expect(privileged.participants.find((p) => p.studentId === peerId)?.goals).toBe('Peer confidential goal');
    }
  });
});
