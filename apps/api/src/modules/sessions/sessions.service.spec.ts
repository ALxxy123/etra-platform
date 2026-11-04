import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionsService } from './sessions.service';
import {
  createSessionSchema,
  recordingSchema,
  updateSessionSchema,
} from './dto/session.dto';

const NOW = new Date('2026-08-03T10:00:00.000Z');
const FUTURE = new Date('2026-08-04T10:00:00.000Z');
const PAST = new Date('2026-08-02T10:00:00.000Z');

const STUDENT = { id: 'student-1', role: 'STUDENT' } as never;
const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;

/** ساعة ثابتة: قواعد «لا حجز في الماضي» لا تُختبر بساعة تتحرّك. */
class TestSessionsService extends SessionsService {
  protected override now(): Date {
    return NOW;
  }
}

function build(overrides: {
  repository?: Record<string, unknown>;
  access?: Record<string, unknown>;
}) {
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    createForUsers: vi.fn(async (ids: string[]) => ids.length),
  };
  // ملكية الدورة والسجلّ: لا تخصّان هذه الاختبارات، والجلسة بلا `courseId` لا
  // تمسّهما أصلاً — لكن الباني يطلبهما.
  const courseAccess = { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) };
  const roster = {
    addEnrolledToSession: vi.fn().mockResolvedValue(0),
    syncQuietly: vi.fn().mockImplementation((_label, run) => run()),
  };
  const lifecycle = { sessionChanged: vi.fn().mockResolvedValue(undefined) };
  // حارس مدة الوصول: بلا مشتركين بمدة محددة ما لم يقل الاختبار غير ذلك.
  const repository = overrides.repository && {
    earliestActiveTimedEnrollmentExpiry: vi.fn().mockResolvedValue(null),
    ...overrides.repository,
  };
  const service = new TestSessionsService(
    repository as never,
    overrides.access as never,
    notifications as never,
    courseAccess as never,
    roster as never,
    lifecycle as never,
  );
  return { service, notifications, courseAccess, roster, lifecycle };
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: '7.9.0',
  });
}

describe('SessionsService.book', () => {
  it('يرفض الحجز في موعد مضى', async () => {
    const { service } = build({
      repository: {
        findSchedule: vi.fn().mockResolvedValue({
          id: 'slot-1',
          mentorId: 'mentor-1',
          startAt: PAST,
          endAt: PAST,
          title: 'موعد قديم',
        }),
      },
    });

    await expect(
      service.book('student-1', { scheduleId: 'slot-1' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض موعداً غير موجود', async () => {
    const { service } = build({
      repository: { findSchedule: vi.fn().mockResolvedValue(null) },
    });

    await expect(
      service.book('student-1', { scheduleId: 'missing' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('يحوّل سباق الحجز على الفتحة نفسها إلى 409 لا 500', async () => {
    // قيد @unique على scheduleId هو خط الدفاع؛ الخدمة تترجم انتهاكه لرسالة مفهومة
    const { service } = build({
      repository: {
        findSchedule: vi.fn().mockResolvedValue({
          id: 'slot-1',
          mentorId: 'mentor-1',
          startAt: FUTURE,
          endAt: FUTURE,
          title: 'استشارة',
        }),
        createBooking: vi.fn().mockRejectedValue(uniqueViolation()),
      },
    });

    await expect(
      service.book('student-1', { scheduleId: 'slot-1' } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('يحجز عبر createBooking لا عبر create — منعاً لسرقة الفتحة', async () => {
    // `create` مع `schedule: { connect }` يفكّ ارتباط الجلسة السابقة بالفتحة
    // بدل أن يصطدم بقيد التفرّد، فيسرق الحاجزُ الثاني موعدَ الأول بصمت.
    const createBooking = vi.fn().mockResolvedValue({ id: 'session-1' });
    const create = vi.fn();
    const schedule = {
      id: 'slot-1',
      mentorId: 'mentor-1',
      startAt: FUTURE,
      endAt: FUTURE,
      title: 'استشارة',
      description: null,
      meetingUrl: null,
    };
    const { service, notifications } = build({
      repository: {
        findSchedule: vi.fn().mockResolvedValue(schedule),
        createBooking,
        create,
      },
    });

    await service.book('student-1', {
      scheduleId: 'slot-1',
      goals: 'مراجعة المشروع',
    } as never);

    expect(create).not.toHaveBeenCalled();
    expect(createBooking).toHaveBeenCalledWith({
      schedule,
      studentId: 'student-1',
      goals: 'مراجعة المشروع',
    });
    expect(notifications.create).toHaveBeenCalledOnce();
  });
});

describe('SessionsService.join', () => {
  const groupSession = {
    id: 'session-1',
    kind: 'GROUP',
    status: 'SCHEDULED',
    capacity: 3,
    startAt: FUTURE,
    title: 'ورشة',
    mentorId: 'mentor-1',
    participants: [],
  };

  it('يرفض الانضمام لجلسة فردية', async () => {
    const { service } = build({
      access: {
        getSessionOrThrow: vi
          .fn()
          .mockResolvedValue({ ...groupSession, kind: 'ONE_ON_ONE' }),
      },
      repository: {},
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض الانضمام لجلسة ملغاة', async () => {
    const { service } = build({
      access: {
        getSessionOrThrow: vi
          .fn()
          .mockResolvedValue({ ...groupSession, status: 'CANCELLED' }),
      },
      repository: {},
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض الانضمام بعد اكتمال المقاعد', async () => {
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(groupSession) },
      repository: { joinGroupSession: vi.fn().mockResolvedValue({ status: 'FULL' }) },
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('يترجم الانضمام المكرر إلى 409', async () => {
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(groupSession) },
      repository: {
        joinGroupSession: vi.fn().mockRejectedValue(uniqueViolation()),
      },
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('ينضم بنجاح حين يتوفّر مقعد', async () => {
    const joinGroupSession = vi.fn().mockResolvedValue({ status: 'JOINED', participant: { id: 'p-1' } });
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(groupSession) },
      repository: {
        joinGroupSession,
      },
    });

    await expect(
      service.join('student-1', 'session-1', { goals: 'أتعلم' } as never),
    ).resolves.toEqual({ id: 'p-1' });
    expect(joinGroupSession).toHaveBeenCalledWith('session-1', 'student-1', expect.any(Function), 'أتعلم');
  });

  it.each([
    ['NOT_FOUND', NotFoundException],
    ['UNAVAILABLE', BadRequestException],
    ['PAST', BadRequestException],
    ['NOT_GROUP', BadRequestException],
    ['COURSE_BOUND', BadRequestException],
  ])('maps a locked eligibility recheck of %s to the expected response', async (status, error) => {
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(groupSession) },
      repository: { joinGroupSession: vi.fn().mockResolvedValue({ status }) },
    });
    await expect(service.join('student-1', 'session-1', {} as never)).rejects.toBeInstanceOf(error);
  });
});

describe('SessionsService.leave', () => {
  const oneOnOne = {
    id: 'session-1',
    kind: 'ONE_ON_ONE',
    status: 'SCHEDULED',
    startAt: FUTURE,
    title: 'استشارة',
    mentorId: 'mentor-1',
    participants: [{ studentId: 'student-1' }],
  };

  it('يلغي الجلسة الفردية بانسحاب صاحبها ويُشعر المرشد', async () => {
    const update = vi.fn().mockResolvedValue({});
    const { service, notifications } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(oneOnOne) },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1' }),
        removeParticipant: vi.fn().mockResolvedValue(undefined),
        update,
      },
    });

    await service.leave('student-1', 'session-1');

    expect(update).toHaveBeenCalledWith('session-1', { status: 'CANCELLED' });
    expect(notifications.create).toHaveBeenCalledOnce();
  });

  it('لا يلغي الجلسة الجماعية بانسحاب مشارك واحد', async () => {
    const update = vi.fn();
    const { service } = build({
      access: {
        getSessionOrThrow: vi
          .fn()
          .mockResolvedValue({ ...oneOnOne, kind: 'GROUP', capacity: 5 }),
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1' }),
        removeParticipant: vi.fn().mockResolvedValue(undefined),
        update,
      },
    });

    await service.leave('student-1', 'session-1');
    expect(update).not.toHaveBeenCalled();
  });

  it('يرفض الانسحاب بعد بدء الجلسة', async () => {
    const { service } = build({
      access: {
        getSessionOrThrow: vi
          .fn()
          .mockResolvedValue({ ...oneOnOne, startAt: PAST }),
      },
      repository: {},
    });

    await expect(service.leave('student-1', 'session-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('يرفض انسحاب من ليس مشاركاً', async () => {
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(oneOnOne) },
      repository: { findParticipant: vi.fn().mockResolvedValue(null) },
    });

    await expect(service.leave('other', 'session-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('SessionsService.update', () => {
  const session = {
    id: 'session-1',
    status: 'SCHEDULED',
    title: 'ورشة',
    courseId: null,
    startAt: new Date(FUTURE.getTime() - 60 * 60_000),
    participants: [{ studentId: 's1' }, { studentId: 's2' }],
  };

  it('يرفض خفض السعة تحت عدد المشاركين الحاليين', async () => {
    const { service } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: {},
    });

    await expect(
      service.update(MENTOR, 'session-1', { capacity: 1 } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يُشعر المشاركين عند تغيّر الموعد', async () => {
    const { service, notifications, lifecycle } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { update: vi.fn().mockResolvedValue({ title: 'ورشة' }) },
    });

    await service.update(MENTOR, 'session-1', {
      startAt: FUTURE,
      endAt: FUTURE,
    } as never);

    // كتابة واحدة تحمل المشاركَين — جلسة معسكر قد تضمّ مئات.
    expect(notifications.createForUsers).toHaveBeenCalledTimes(1);
    expect(notifications.createForUsers.mock.calls[0]![0]).toHaveLength(2);
    // والبريد للمبلَّغين أنفسهم بالموعد الجديد.
    expect(lifecycle.sessionChanged).toHaveBeenCalledWith(
      expect.objectContaining({ change: 'rescheduled', startAt: FUTURE, recipients: ['s1', 's2'] }),
    );
  });

  it('لا يجدول بريد تغيير موعد حين يتغيّر الرابط وحده', async () => {
    const { service, lifecycle } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { update: vi.fn().mockResolvedValue({ title: 'ورشة' }) },
    });

    await service.update(MENTOR, 'session-1', { meetingUrl: 'https://meet.example/x' } as never);

    expect(lifecycle.sessionChanged).not.toHaveBeenCalled();
  });

  it('لا يُشعر أحداً عند تعديل العنوان وحده', async () => {
    const { service, notifications } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { update: vi.fn().mockResolvedValue({}) },
    });

    await service.update(MENTOR, 'session-1', { title: 'عنوان جديد' } as never);
    expect(notifications.createForUsers).not.toHaveBeenCalled();
  });
});

describe('SessionsService.complete', () => {
  const session = {
    id: 'session-1',
    status: 'SCHEDULED',
    title: 'ورشة',
    participants: [{ studentId: 's1' }],
  };

  it('يرفض حضوراً لمعرّف ليس مشاركاً', async () => {
    const { service } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { completeWithAttendance: vi.fn() },
    });

    await expect(
      service.complete(MENTOR, 'session-1', {
        attendance: { intruder: true },
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يتحقق من كامل قائمة الحضور قبل تغيير أي طالب', async () => {
    const completeWithAttendance = vi.fn();
    const { service } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { completeWithAttendance },
    });
    await expect(service.complete(MENTOR, 'session-1', {
      attendance: { s1: true, intruder: true },
    } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(completeWithAttendance).not.toHaveBeenCalled();
  });

  it('يرفض إنهاء جلسة ملغاة', async () => {
    const { service } = build({
      access: {
        ensureCanManage: vi
          .fn()
          .mockResolvedValue({ ...session, status: 'CANCELLED' }),
      },
      repository: {},
    });

    await expect(
      service.complete(MENTOR, 'session-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يسجّل الحضور ويُرسل الملخص', async () => {
    const completeWithAttendance = vi.fn().mockResolvedValue({});
    const { service, notifications } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { completeWithAttendance },
    });

    await service.complete(MENTOR, 'session-1', {
      summary: 'راجعنا المشروع',
      attendance: { s1: true },
    } as never);

    expect(completeWithAttendance).toHaveBeenCalledWith(
      'session-1', { status: 'COMPLETED', summary: 'راجعنا المشروع' }, [['s1', true]],
    );
    expect(notifications.createForUsers).toHaveBeenCalledOnce();
  });

  it('does not announce completion if the locked session was cancelled meanwhile', async () => {
    const { service, notifications } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(session) },
      repository: { completeWithAttendance: vi.fn().mockResolvedValue(null) },
    });
    await expect(service.complete(MENTOR, 'session-1', {} as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(notifications.createForUsers).not.toHaveBeenCalled();
  });
});

describe('SessionsService.setRecording', () => {
  const ended = {
    id: 'session-1',
    status: 'COMPLETED',
    title: 'الجلسة الثالثة',
    recordingUrl: null,
    participants: [{ studentId: 's1' }, { studentId: 's2' }],
  };
  const URL = 'https://video.example/replay-3';

  it('ينشر تسجيل جلسة منتهية — الحالة الطبيعية حين يتوفّر التسجيل', async () => {
    const update = vi.fn().mockResolvedValue({ ...ended, recordingUrl: URL });
    const { service, notifications } = build({
      access: { ensureCanManage: vi.fn().mockResolvedValue(ended) },
      repository: { update },
    });

    await service.setRecording(MENTOR, 'session-1', { recordingUrl: URL });

    expect(update).toHaveBeenCalledWith('session-1', { recordingUrl: URL });
    expect(notifications.createForUsers).toHaveBeenCalledOnce();
    expect(notifications.createForUsers.mock.calls[0]![0]).toEqual(['s1', 's2']);
  });

  it('لا يُعيد الإشعار عند تحديث رابط منشور سلفاً', async () => {
    const { service, notifications } = build({
      access: {
        ensureCanManage: vi
          .fn()
          .mockResolvedValue({ ...ended, recordingUrl: 'https://old.example/v' }),
      },
      repository: { update: vi.fn().mockResolvedValue({}) },
    });

    await service.setRecording(MENTOR, 'session-1', { recordingUrl: URL });
    expect(notifications.createForUsers).not.toHaveBeenCalled();
  });

  it('يرفض نشر تسجيل لجلسة ملغاة', async () => {
    const update = vi.fn();
    const { service } = build({
      access: {
        ensureCanManage: vi
          .fn()
          .mockResolvedValue({ ...ended, status: 'CANCELLED' }),
      },
      repository: { update },
    });

    await expect(
      service.setRecording(MENTOR, 'session-1', { recordingUrl: URL }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('المخطط يقبل http(s) وحده', () => {
    expect(recordingSchema.safeParse({ recordingUrl: URL }).success).toBe(true);
    expect(
      recordingSchema.safeParse({ recordingUrl: 'javascript:alert(1)' }).success,
    ).toBe(false);
    expect(recordingSchema.safeParse({}).success).toBe(false);
  });
});

describe('SessionsService.createBatch — جدول المعسكر', () => {
  const day = 24 * 3600 * 1000;
  const slot = (title: string, offsetDays: number, hours = 2) => ({
    title,
    startAt: new Date(FUTURE.getTime() + offsetDays * day),
    endAt: new Date(FUTURE.getTime() + offsetDays * day + hours * 3600_000),
    meetingUrl: 'https://discord.gg/camp',
    delivery: 'EXTERNAL' as 'EXTERNAL' | 'ETRA_LIVE',
  });
  const build2 = (existing: unknown[] = []) => {
    const createMany = vi.fn(async (rows: Array<{ title: string }>) =>
      rows.map((row, index) => ({ id: `new-${index}`, ...row })),
    );
    const findById = vi.fn().mockResolvedValue({
      id: 'new-0',
      participants: [{ studentId: 's1' }, { studentId: 's2' }],
    });
    const built = build({
      repository: {
        createMany,
        findById,
        listForCourse: vi.fn().mockResolvedValue(existing),
      },
    });
    return { ...built, createMany, findById };
  };

  describe('طريقة البث (فصل إترا المباشر)', () => {
    const live = (title: string, offsetDays: number) => ({ ...slot(title, offsetDays), delivery: 'ETRA_LIVE' as const });
    const env = { ...process.env };
    afterEach(() => {
      process.env = { ...env };
    });

    it('يرفض فصل إترا ما لم يكن مفعّلاً للمرشد، ولا يُنشئ شيئاً', async () => {
      process.env.LIVE_CLASSROOM_ENABLED = 'false';
      const { service, createMany } = build2();
      await expect(service.createBatch(MENTOR, 'course-1', { sessions: [live('ج', 0)] })).rejects.toThrow('غير مفعّل');
      expect(createMany).not.toHaveBeenCalled();
    });

    it('يخزّن ETRA_LIVE بلا رابط خارجي حين يكون المرشد ضمن التجربة', async () => {
      process.env.LIVE_CLASSROOM_ENABLED = 'true';
      process.env.SCHEDULER_ENABLED = 'true';
      process.env.LIVE_CLASSROOM_ACCESS_MODE = 'allowlist';
      process.env.LIVE_CLASSROOM_TEST_USER_IDS = 'mentor-1';
      const { service, createMany } = build2();
      await service.createBatch(MENTOR, 'course-1', { sessions: [live('ج ١', 0), slot('ج ٢', 2)] });
      const rows = createMany.mock.calls[0]![0] as unknown as Array<{ delivery: string; meetingUrl: string | null }>;
      expect(rows.map((row) => [row.delivery, row.meetingUrl])).toEqual([
        ['ETRA_LIVE', null],
        ['EXTERNAL', 'https://discord.gg/camp'],
      ]);
    });

    it('يقبل وضع staff للمرشدين بلا قائمة', async () => {
      process.env.LIVE_CLASSROOM_ENABLED = 'true';
      process.env.SCHEDULER_ENABLED = 'true';
      process.env.LIVE_CLASSROOM_ACCESS_MODE = 'staff';
      process.env.LIVE_CLASSROOM_TEST_USER_IDS = '';
      const { service, createMany } = build2();
      await service.createBatch(MENTOR, 'course-1', { sessions: [live('ج', 0)] });
      expect(createMany).toHaveBeenCalled();
    });
  });

  it('ينشئ الجدول كلّه في معاملة ويربط المسجّلين ويُشعرهم مرّة واحدة', async () => {
    const { service, createMany, courseAccess, roster, notifications } = build2();

    const created = await service.createBatch(MENTOR, 'course-1', {
      sessions: [slot('الجلسة ١', 0), slot('الجلسة ٢', 2), slot('الجلسة ٣', 4)],
    });

    expect(courseAccess.ensureCanManageCourse).toHaveBeenCalledWith(MENTOR, 'course-1');
    expect(createMany).toHaveBeenCalledOnce();
    expect(createMany.mock.calls[0]![0]).toHaveLength(3);
    expect(createMany.mock.calls[0]![0][0]).toMatchObject({
      kind: 'GROUP',
      course: { connect: { id: 'course-1' } },
      mentor: { connect: { id: 'mentor-1' } },
    });
    expect(created).toHaveLength(3);
    expect(roster.addEnrolledToSession).toHaveBeenCalledTimes(3);
    expect(notifications.createForUsers).toHaveBeenCalledOnce();
    expect(notifications.createForUsers.mock.calls[0]![0]).toEqual(['s1', 's2']);
  });

  it('يرفض جلستين متداخلتين في الدفعة ولا ينشئ شيئاً', async () => {
    const { service, createMany } = build2();
    await expect(
      service.createBatch(MENTOR, 'course-1', {
        sessions: [slot('الأولى', 0, 3), { ...slot('الثانية', 0), startAt: new Date(FUTURE.getTime() + 3600_000) }],
      }),
    ).rejects.toThrow(/الثانية/);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('يرفض التداخل مع جلسة قائمة غير ملغاة ويتجاهل الملغاة', async () => {
    const existing = { ...slot('جلسة قائمة', 2), status: 'SCHEDULED' };
    const { service } = build2([existing]);
    await expect(
      service.createBatch(MENTOR, 'course-1', { sessions: [slot('جديدة', 2)] }),
    ).rejects.toThrow(/جلسة قائمة/);

    const cancelled = build2([{ ...existing, status: 'CANCELLED' }]);
    await expect(
      cancelled.service.createBatch(MENTOR, 'course-1', { sessions: [slot('جديدة', 2)] }),
    ).resolves.toHaveLength(1);
  });

  it('يرفض جلسة في الماضي', async () => {
    const { service, createMany } = build2();
    await expect(
      service.createBatch(MENTOR, 'course-1', {
        sessions: [{ ...slot('قديمة', 0), startAt: PAST, endAt: new Date(PAST.getTime() + 3600_000) }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe('SessionsService — رابط جلسة المعسكر للطالب', () => {
  const courseSession = {
    id: 'session-1',
    mentorId: 'mentor-1',
    courseId: 'course-1',
    startAt: FUTURE,
    endAt: new Date(FUTURE.getTime() + 7200_000),
    meetingUrl: 'https://discord.gg/s1',
    participants: [],
  };

  it('يحجب الرابط عن الطالب قبل النافذة في «جلساتي» وفي صفحة الجلسة', async () => {
    const { service } = build({
      repository: { listForStudent: vi.fn().mockResolvedValue([courseSession]) },
      access: { ensureCanView: vi.fn().mockResolvedValue(courseSession) },
    });
    const [listed] = await service.listMine(STUDENT, 'upcoming');
    expect(listed).toMatchObject({ meetingUrl: null, hasMeetingLink: true });
    await expect(service.getOne(STUDENT, 'session-1')).resolves.toMatchObject({ meetingUrl: null });
  });

  it('يبقيه كاملاً للمرشد', async () => {
    const { service } = build({
      repository: { listForMentor: vi.fn().mockResolvedValue([courseSession]) },
      access: { ensureCanView: vi.fn().mockResolvedValue(courseSession) },
    });
    const [listed] = await service.listMine(MENTOR, 'upcoming');
    expect(listed!.meetingUrl).toBe('https://discord.gg/s1');
    await expect(service.getOne(MENTOR, 'session-1')).resolves.toMatchObject({ meetingUrl: 'https://discord.gg/s1' });
  });
});

describe('SessionsService.listForCourse', () => {
  it('يشترط إدارة المعسكر', async () => {
    const listForCourse = vi.fn().mockResolvedValue([]);
    const { service, courseAccess } = build({ repository: { listForCourse } });
    await service.listForCourse(MENTOR, 'course-1');
    expect(courseAccess.ensureCanManageCourse).toHaveBeenCalledWith(MENTOR, 'course-1');
    expect(listForCourse).toHaveBeenCalledWith('course-1');
  });
});

describe('SessionsService.create', () => {
  it('يثبّت سعة الجلسة الفردية على واحد مهما أُرسل', async () => {
    const create = vi.fn().mockResolvedValue({ id: 's' });
    const { service } = build({ repository: { create } });

    await service.create(MENTOR, {
      title: 'فردية',
      kind: 'ONE_ON_ONE',
      capacity: 50,
      startAt: FUTURE,
      endAt: FUTURE,
    } as never);

    expect((create.mock.calls[0]![0] as { capacity: number }).capacity).toBe(1);
  });

  it('يرفع سعة الجلسة الجماعية إلى مقعدين على الأقل', async () => {
    const create = vi.fn().mockResolvedValue({ id: 's' });
    const { service } = build({ repository: { create } });

    await service.create(MENTOR, {
      title: 'جماعية',
      kind: 'GROUP',
      capacity: 1,
      startAt: FUTURE,
      endAt: FUTURE,
    } as never);

    expect((create.mock.calls[0]![0] as { capacity: number }).capacity).toBe(2);
  });

  it('يرفض جلسة تبدأ في الماضي', async () => {
    const { service } = build({ repository: { create: vi.fn() } });

    await expect(
      service.create(MENTOR, {
        title: 'قديمة',
        kind: 'GROUP',
        capacity: 5,
        startAt: PAST,
        endAt: PAST,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض جلسة معسكر تنتهي بعد أقرب انتهاء وصول نشط', async () => {
    const expiry = new Date(FUTURE.getTime() + 30 * 60_000);
    const create = vi.fn();
    const { service } = build({
      repository: {
        create,
        earliestActiveTimedEnrollmentExpiry: vi.fn().mockResolvedValue(expiry),
      },
    });

    await expect(
      service.create(MENTOR, {
        title: 'جلسة متأخرة',
        kind: 'GROUP',
        capacity: 20,
        startAt: FUTURE,
        endAt: new Date(FUTURE.getTime() + 60 * 60_000),
        courseId: 'course-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('SessionsService.update — صلاحية جلسة المعسكر', () => {
  it('يرفض نقل جلسة قائمة بعد أقرب انتهاء وصول نشط', async () => {
    const expiry = new Date(FUTURE.getTime() + 30 * 60_000);
    const update = vi.fn();
    const { service } = build({
      access: {
        ensureCanManage: vi.fn().mockResolvedValue({
          id: 'session-1',
          courseId: 'course-1',
          status: 'SCHEDULED',
          participants: [],
        }),
      },
      repository: {
        update,
        earliestActiveTimedEnrollmentExpiry: vi.fn().mockResolvedValue(expiry),
      },
    });

    await expect(
      service.update(MENTOR, 'session-1', {
        startAt: FUTURE,
        endAt: new Date(FUTURE.getTime() + 60 * 60_000),
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('مخططات الجلسة', () => {
  const base = {
    title: 'ورشة عملية',
    startAt: '2026-08-04T10:00:00.000Z',
    endAt: '2026-08-04T11:00:00.000Z',
  };

  it('يقبل نافذة صحيحة ويحوّل النص إلى تاريخ', () => {
    const parsed = createSessionSchema.parse(base);
    expect(parsed.startAt).toBeInstanceOf(Date);
    expect(parsed.kind).toBe('GROUP');
  });

  it('يرفض نهاية قبل البداية', () => {
    const result = createSessionSchema.safeParse({
      ...base,
      endAt: '2026-08-04T09:00:00.000Z',
    });
    expect(result.success).toBe(false);
  });

  it('يرفض جلسة تتجاوز ٨ ساعات', () => {
    const result = createSessionSchema.safeParse({
      ...base,
      endAt: '2026-08-04T20:00:00.000Z',
    });
    expect(result.success).toBe(false);
  });

  it('يرفض تعديل التوقيت بطرف واحد', () => {
    expect(updateSessionSchema.safeParse({ startAt: base.startAt }).success).toBe(
      false,
    );
    expect(
      updateSessionSchema.safeParse({ startAt: base.startAt, endAt: base.endAt })
        .success,
    ).toBe(true);
  });

  it('يسمح بتعديل لا يمسّ التوقيت', () => {
    expect(updateSessionSchema.safeParse({ title: 'جديد' }).success).toBe(true);
  });
});

describe('SessionsService.listMine', () => {
  it('يوجّه الطالب لقائمة المشاركة والمرشد لقائمة الجلسات التي يقودها', async () => {
    const listForStudent = vi.fn().mockResolvedValue([]);
    const listForMentor = vi.fn().mockResolvedValue([]);
    const { service } = build({
      repository: { listForStudent, listForMentor },
    });

    await service.listMine(STUDENT, 'upcoming');
    expect(listForStudent).toHaveBeenCalledOnce();
    expect(listForMentor).not.toHaveBeenCalled();

    await service.listMine(MENTOR, 'upcoming');
    expect(listForMentor).toHaveBeenCalledOnce();
  });
});

/**
 * ⚠️ ثغرة مُصلَحة: «ورش مفتوحة» مسارٌ يقرؤه أي مستخدم مصادَق، وكان يُرجع
 * صفوف المشاركين كاملة — اسم كل طالب وصورته ومعرّفه و**أهدافه التي كتبها
 * عند الحجز** — لكل من فتح الصفحة. العرض يحتاج عدد المقاعد وحده.
 */
describe('SessionsService.listOpenGroupSessions — لا بيانات مشاركين', () => {
  it('يُرجع عدد المقاعد بلا أي صفّ مشارك ولا ملخّص ولا مهام', async () => {
    const { service } = build({
      access: {},
      repository: {
        listOpenGroupSessions: vi.fn().mockResolvedValue([
          {
            id: 'session-1',
            capacity: 10,
            meetingUrl: 'https://meet.example/secret',
            recordingUrl: null,
            summary: 'ملاحظات المرشد',
            actionItems: [{ id: 'a-1', title: 'مهمة' }],
            participants: [
              {
                studentId: 'student-2',
                goals: 'أريد تجاوز القلق من المقابلات',
                student: { id: 'student-2', fullName: 'طالب آخر', avatarUrl: null },
              },
            ],
          },
        ]),
      },
    });

    const [session] = await service.listOpenGroupSessions();

    expect(session).toMatchObject({ id: 'session-1', seatsLeft: 9, seatsTaken: 1 });
    expect(session!.participants).toEqual([]);
    expect(session!.actionItems).toEqual([]);
    expect(session!.summary).toBeNull();
    expect(JSON.stringify(session)).not.toContain('student-2');
    expect(JSON.stringify(session)).not.toContain('meet.example');
  });
});

/**
 * ⚠️ ثغرة مُصلَحة: تفاصيل الجلسة وقوائم «جلساتي» كانت تُظهر للطالب **أهداف
 * زملائه** التي كتبوها عند الحجز لمرشدهم. الطالب يرى أهدافه هو وحده.
 */
describe('SessionsService — أهداف الزملاء خاصة', () => {
  const shared = () => ({
    id: 'session-1',
    mentorId: 'mentor-1',
    kind: 'GROUP',
    status: 'SCHEDULED',
    courseId: null,
    meetingUrl: null,
    startAt: FUTURE,
    participants: [
      { studentId: 'student-1', goals: 'هدفي أنا', student: { id: 'student-1' } },
      { studentId: 'student-2', goals: 'هدف زميلي الخاص', student: { id: 'student-2' } },
    ],
  });

  it('getOne يحجب أهداف الآخرين عن الطالب ويُبقي أهدافه', async () => {
    const { service } = build({
      access: { ensureCanView: vi.fn().mockResolvedValue(shared()) },
      repository: {},
    });

    const session = await service.getOne(
      { id: 'student-1', role: 'STUDENT' } as never,
      'session-1',
    );

    expect(session.participants.map((p) => p.goals)).toEqual(['هدفي أنا', null]);
  });

  it('a participating mentor still sees only their own goals and the course join window', async () => {
    const original = {
      ...shared(), courseId: 'course-1',
      endAt: new Date(FUTURE.getTime() + 3_600_000),
      meetingUrl: 'https://discord.gg/private-session',
    };
    const { service } = build({
      access: { ensureCanView: vi.fn().mockResolvedValue(original) },
      repository: {},
    });
    const session = await service.getOne({ id: 'student-1', role: 'MENTOR' } as never, 'session-1');
    expect(session.participants.map((p) => p.goals)).toEqual(['هدفي أنا', null]);
    expect(session.meetingUrl).toBeNull();
    expect(original.participants[1]!.goals).toBe('هدف زميلي الخاص');
    expect(original.meetingUrl).toBe('https://discord.gg/private-session');
  });

  it('an administrator retains access to every participant goal', async () => {
    const { service } = build({
      access: { ensureCanView: vi.fn().mockResolvedValue(shared()) },
      repository: {},
    });
    const session = await service.getOne({ id: 'admin-1', role: 'ADMIN' } as never, 'session-1');
    expect(session.participants.map((p) => p.goals)).toEqual(['هدفي أنا', 'هدف زميلي الخاص']);
  });

  it('قوائم الطالب تحجب أهداف الآخرين كذلك', async () => {
    const { service } = build({
      access: {},
      repository: { listForStudent: vi.fn().mockResolvedValue([shared()]) },
    });

    const [session] = await service.listMine(
      { id: 'student-1', role: 'STUDENT' } as never,
      'upcoming' as never,
    );

    expect(JSON.stringify(session)).not.toContain('هدف زميلي الخاص');
  });

  it('المرشد يرى أهداف كل المشاركين', async () => {
    const { service } = build({
      access: { ensureCanView: vi.fn().mockResolvedValue(shared()) },
      repository: {},
    });

    const session = await service.getOne(
      { id: 'mentor-1', role: 'MENTOR' } as never,
      'session-1',
    );

    expect(session.participants.map((p) => p.goals)).toEqual([
      'هدفي أنا',
      'هدف زميلي الخاص',
    ]);
  });
});

/**
 * جلسات الدفعة لا تُحجز فردياً.
 *
 * كان `listOpenGroupSessions` يعرض جلسات المعسكر المدفوعة في «ورش مفتوحة
 * للانضمام»، و`join` يفحص الحالة والوقت والنوع والسعة ولا يفحص الشراء — فأي
 * طالب مسجَّل دخول ينضم لجلسة معسكر مدفوع مجاناً.
 */
describe('SessionsService — جلسات مرتبطة بدورة', () => {
  const cohortSession = {
    id: 'session-1',
    kind: 'GROUP',
    status: 'SCHEDULED',
    capacity: 30,
    startAt: FUTURE,
    title: 'جلسة معسكر',
    mentorId: 'mentor-1',
    courseId: 'course-1',
    participants: [],
  };

  it('يرفض الانضمام المباشر لجلسة معسكر', async () => {
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(cohortSession) },
      repository: {},
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض الانسحاب من جلسة معسكر', async () => {
    // صفّ المشاركة هو ما يمنح المشتري رؤية الجلسة؛ حذفه يحبسه خارج ما دفع ثمنه.
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue(cohortSession) },
      repository: {},
    });

    await expect(service.leave('student-1', 'session-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('لا يمنع الانضمام لورشة عامة بلا دورة', async () => {
    const { service } = build({
      access: {
        getSessionOrThrow: vi
          .fn()
          .mockResolvedValue({ ...cohortSession, courseId: null }),
      },
      repository: {
        joinGroupSession: vi.fn().mockResolvedValue({ status: 'JOINED', participant: { id: 'p-1' } }),
      },
    });

    await expect(
      service.join('student-1', 'session-1', {} as never),
    ).resolves.toEqual({ id: 'p-1' });
  });
});

/**
 * ربط الجلسة بدورة يمنح مسجّليها وصولاً إليها.
 *
 * فبلا فحص ملكية كان أي مرشد يُلحق جلسة بمعسكر ليس له، فيبلغ بها مسجّليه —
 * ويدخل سجلّهم تلقائياً عبر `BootcampRosterService`.
 */
describe('SessionsService.create — ربط الجلسة بمعسكر', () => {
  const dto = {
    title: 'جلسة الدفعة',
    kind: 'GROUP',
    capacity: 30,
    startAt: FUTURE,
    endAt: FUTURE,
    courseId: 'course-1',
  }

  it('يرفض الربط بدورة لا يملكها المرشد', async () => {
    const { service, courseAccess, roster } = build({
      repository: { create: vi.fn() },
      access: {},
    })
    courseAccess.ensureCanManageCourse.mockRejectedValue(
      new BadRequestException('لا تملك هذه الدورة'),
    )

    await expect(service.create(MENTOR, dto as never)).rejects.toBeInstanceOf(
      BadRequestException,
    )
    // الفحص يسبق الكتابة: لا جلسة تُنشأ ولا سجلّ يُمسّ.
    expect(roster.addEnrolledToSession).not.toHaveBeenCalled()
  })

  it('يُدرج مسجّلي المعسكر في الجلسة بعد إنشائها', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'session-1' })
    const { service, roster } = build({ repository: { create }, access: {} })

    await service.create(MENTOR, dto as never)

    expect(roster.addEnrolledToSession).toHaveBeenCalledWith(
      'session-1',
      'course-1',
    )
  })

  it('لا يمسّ السجلّ لجلسة بلا دورة', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'session-2' })
    const { service, roster, courseAccess } = build({
      repository: { create },
      access: {},
    })

    await service.create(MENTOR, { ...dto, courseId: undefined } as never)

    expect(courseAccess.ensureCanManageCourse).not.toHaveBeenCalled()
    expect(roster.addEnrolledToSession).not.toHaveBeenCalled()
  })
})

describe('SessionsService.markSelfAttendance', () => {
  /*
   * الساعة الثابتة `NOW = 2026-08-03T10:00`. النافذة هي `isSessionJoinable`:
   * ربع ساعة قبل البداية حتى النهاية.
   */
  const live = {
    id: 'session-1',
    status: 'SCHEDULED',
    startAt: new Date('2026-08-03T09:30:00.000Z'),
    endAt: new Date('2026-08-03T11:00:00.000Z'),
  }

  it.each(['COMPLETED', 'CANCELLED'])('rejects %s sessions even inside the time window', async (status) => {
    const markSelfAttendanceIfScheduled = vi.fn();
    const { service } = build({
      access: { getSessionOrThrow: vi.fn().mockResolvedValue({ ...live, status }) },
      repository: { markSelfAttendanceIfScheduled, findParticipant: vi.fn() },
    });
    await expect(service.markSelfAttendance('student-1', 'session-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled();
  });

  it('rejects a session completed after the initial access check', async () => {
    const markSelfAttendanceIfScheduled = vi.fn().mockResolvedValue(false);
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue(live),
        ensureCurrentAccess: vi.fn().mockResolvedValue(undefined),
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1', attended: false }),
        markSelfAttendanceIfScheduled,
      },
    });
    await expect(service.markSelfAttendance('student-1', 'session-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(markSelfAttendanceIfScheduled).toHaveBeenCalledWith('session-1', 'student-1', expect.any(Function));
  });

  it('يسجّل الحضور داخل النافذة', async () => {
    const markSelfAttendanceIfScheduled = vi.fn().mockResolvedValue(true)
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue(live),
        ensureCurrentAccess: vi.fn().mockResolvedValue(undefined),
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1', attended: false }),
        markSelfAttendanceIfScheduled,
      },
    })

    await service.markSelfAttendance('student-1', 'session-1')

    expect(markSelfAttendanceIfScheduled).toHaveBeenCalledWith('session-1', 'student-1', expect.any(Function))
  })

  it('يفتح قبل الموعد بربع ساعة', async () => {
    const markSelfAttendanceIfScheduled = vi.fn().mockResolvedValue(true)
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue({
          ...live,
          startAt: new Date('2026-08-03T10:10:00.000Z'),
          endAt: new Date('2026-08-03T11:10:00.000Z'),
        }),
        ensureCurrentAccess: vi.fn().mockResolvedValue(undefined),
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1', attended: false }),
        markSelfAttendanceIfScheduled,
      },
    })

    await service.markSelfAttendance('student-1', 'session-1')

    expect(markSelfAttendanceIfScheduled).toHaveBeenCalled()
  })

  it('يرفض قبل النافذة', async () => {
    const markSelfAttendanceIfScheduled = vi.fn()
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue({
          ...live,
          startAt: new Date('2026-08-03T12:00:00.000Z'),
          endAt: new Date('2026-08-03T13:00:00.000Z'),
        }),
      },
      repository: { findParticipant: vi.fn(), markSelfAttendanceIfScheduled },
    })

    await expect(
      service.markSelfAttendance('student-1', 'session-1'),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled()
  })

  it('يرفض بعد انتهاء الجلسة', async () => {
    const markSelfAttendanceIfScheduled = vi.fn()
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue({
          ...live,
          startAt: new Date('2026-08-03T07:00:00.000Z'),
          endAt: new Date('2026-08-03T08:00:00.000Z'),
        }),
      },
      repository: { findParticipant: vi.fn(), markSelfAttendanceIfScheduled },
    })

    await expect(
      service.markSelfAttendance('student-1', 'session-1'),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled()
  })

  it('يرفض من ليس مشاركاً', async () => {
    const markSelfAttendanceIfScheduled = vi.fn()
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue(live),
        ensureCurrentAccess: vi.fn().mockResolvedValue(undefined),
      },
      repository: { findParticipant: vi.fn().mockResolvedValue(null), markSelfAttendanceIfScheduled },
    })

    await expect(
      service.markSelfAttendance('student-1', 'session-1'),
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled()
  })

  it('لا يكتب شيئاً حين الحضور مُعلَّم أصلاً', async () => {
    const markSelfAttendanceIfScheduled = vi.fn()
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue(live),
        ensureCurrentAccess: vi.fn().mockResolvedValue(undefined),
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1', attended: true }),
        markSelfAttendanceIfScheduled,
      },
    })

    await service.markSelfAttendance('student-1', 'session-1')

    // تعليم المرشد هو المرجع: الطالب لا يعيد كتابته ولا يُنقصه.
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled()
  })

  it('يرفض مَن سُحب وصوله للمعسكر وإن بقي صفّ مشاركته', async () => {
    const markSelfAttendanceIfScheduled = vi.fn()
    const ensureCurrentAccess = vi
      .fn()
      .mockRejectedValue(new ForbiddenException('انتهى وصولك إلى هذا المعسكر'))
    const { service } = build({
      access: {
        getSessionOrThrow: vi.fn().mockResolvedValue({ ...live, courseId: 'course-1' }),
        ensureCurrentAccess,
      },
      repository: {
        findParticipant: vi.fn().mockResolvedValue({ id: 'p-1', attended: false }),
        markSelfAttendanceIfScheduled,
      },
    })

    await expect(
      service.markSelfAttendance('student-1', 'session-1'),
    ).rejects.toBeInstanceOf(ForbiddenException)
    expect(ensureCurrentAccess).toHaveBeenCalledWith(
      'student-1',
      expect.objectContaining({ courseId: 'course-1' }),
      NOW,
    )
    expect(markSelfAttendanceIfScheduled).not.toHaveBeenCalled()
  })
})

describe('SessionsService — مرشد جلسة المعسكر', () => {
  const ADMIN = { id: 'admin-1', role: 'ADMIN' } as never
  const row = {
    title: 'الأسبوع الأول',
    startAt: FUTURE,
    endAt: new Date(FUTURE.getTime() + 3600_000),
  }

  it('جدولٌ يبنيه الأدمن يُسند لمرشد المعسكر لا للأدمن', async () => {
    const createMany = vi.fn(async (rows: unknown[]) =>
      rows.map((_, index) => ({ id: `new-${index}` })),
    )
    const { service, courseAccess } = build({
      repository: {
        createMany,
        listForCourse: vi.fn().mockResolvedValue([]),
        findById: vi.fn().mockResolvedValue({ id: 'new-0', participants: [] }),
      },
    })
    courseAccess.ensureCanManageCourse.mockResolvedValue({
      id: 'course-1',
      mentorId: 'mentor-7',
    })

    await service.createBatch(ADMIN, 'course-1', { sessions: [row] } as never)

    expect(createMany.mock.calls[0]![0][0]).toMatchObject({
      mentor: { connect: { id: 'mentor-7' } },
    })
  })

  it('معسكر بلا مرشد مسنَد: تبقى الجلسة لمنشئها', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'session-1' })
    const { service, courseAccess } = build({ repository: { create }, access: {} })
    courseAccess.ensureCanManageCourse.mockResolvedValue({
      id: 'course-1',
      mentorId: null,
    })

    await service.create(ADMIN, {
      ...row,
      kind: 'GROUP',
      capacity: 30,
      courseId: 'course-1',
    } as never)

    expect(create.mock.calls[0]![0]).toMatchObject({
      mentor: { connect: { id: 'admin-1' } },
    })
  })

  it('المرشد الذي يُنشئ بنفسه يبقى هو المرشد', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'session-1' })
    const { service, courseAccess } = build({ repository: { create }, access: {} })
    courseAccess.ensureCanManageCourse.mockResolvedValue({
      id: 'course-1',
      mentorId: 'mentor-7',
    })

    await service.create(MENTOR, {
      ...row,
      kind: 'GROUP',
      capacity: 30,
      courseId: 'course-1',
    } as never)

    expect(create.mock.calls[0]![0]).toMatchObject({
      mentor: { connect: { id: 'mentor-1' } },
    })
  })
})

describe('SessionsService — إشعارات جلسة الدورة', () => {
  it('لا يُبلَّغ المسحوب بتسجيل لم يعد يحقّ له فتحه', async () => {
    const filterActiveCourseStudents = vi.fn().mockResolvedValue(['s1'])
    const { service, notifications } = build({
      access: {
        ensureCanManage: vi.fn().mockResolvedValue({
          id: 'session-1',
          courseId: 'course-1',
          status: 'COMPLETED',
          title: 'الجلسة الثالثة',
          recordingUrl: null,
          participants: [{ studentId: 's1' }, { studentId: 's2' }],
        }),
      },
      repository: { update: vi.fn().mockResolvedValue({}), filterActiveCourseStudents },
    })

    await service.setRecording(MENTOR, 'session-1', {
      recordingUrl: 'https://video.example/replay-3',
    })

    expect(filterActiveCourseStudents).toHaveBeenCalledWith('course-1', ['s1', 's2'], NOW)
    expect(notifications.createForUsers.mock.calls[0]![0]).toEqual(['s1'])
  })
})
