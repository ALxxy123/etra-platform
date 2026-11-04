import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mentorMessageContentSchema } from './dto/mentor-message.dto';
import { mentorMessageEmail, mentorMessagePreheader } from './mentor-message.template';
import { MentorMessagesDispatcher } from './mentor-messages.dispatcher';
import {
  MAX_MESSAGES_PER_COURSE_PER_DAY,
  MentorMessagesService,
  messageState,
} from './mentor-messages.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOW = new Date('2026-11-04T10:00:00Z');
const COURSE = { id: '11111111-1111-4111-8111-111111111111', title: 'معسكر الأمن السيبراني' };

describe('mentorMessageEmail', () => {
  const base = {
    to: 's@x.sa',
    recipientName: 'سارة أحمد',
    mentorName: 'خالد',
    courseId: COURSE.id,
    courseTitle: COURSE.title,
    subject: 'موعد الجلسة القادمة',
    body: 'أهلاً بالجميع\n\n- النقطة الأولى\n- النقطة الثانية\n\n<script>alert(1)</script> **مهم**',
  };

  it('escapes mentor text, keeps formatting and greets by first name', () => {
    const mail = mentorMessageEmail(base);
    expect(mail.subject).toBe('موعد الجلسة القادمة');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('<ul');
    expect(mail.html).toContain('<strong style="color:#17211b;font-weight:700">مهم</strong>');
    expect(mail.html).toContain('مرحباً سارة،');
    expect(mail.html).toContain(`/student/bootcamps/${COURSE.id}`);
    expect(mail.html).toContain('/student/chat');
    expect(mail.text).toContain('مهم');
    expect(mail.text).not.toContain('**');
  });

  it('marks test copies in subject and body', () => {
    const mail = mentorMessageEmail({ ...base, test: true });
    expect(mail.subject.startsWith('[تجربة]')).toBe(true);
    expect(mail.html).toContain('نسخة تجربة');
  });

  it('builds a short preheader from the first line', () => {
    expect(mentorMessagePreheader('\n- **مرحباً** يا طلاب\nبقية')).toBe('مرحباً يا طلاب');
    expect(mentorMessagePreheader('أ'.repeat(200)).length).toBe(110);
  });
});

describe('mentorMessageContentSchema', () => {
  it('rejects multi-line subjects and empty bodies', () => {
    expect(mentorMessageContentSchema.safeParse({ subject: 'سطر\nآخر', body: 'نص كافٍ للرسالة' }).success).toBe(false);
    expect(mentorMessageContentSchema.safeParse({ subject: 'عنوان', body: '  ' }).success).toBe(false);
    expect(mentorMessageContentSchema.safeParse({ subject: 'عنوان', body: 'نص كافٍ للرسالة', extra: 1 }).success).toBe(false);
    expect(mentorMessageContentSchema.safeParse({ subject: ' عنوان ', body: 'نص كافٍ للرسالة' }).data?.subject).toBe('عنوان');
  });
});

describe('MentorMessagesService', () => {
  let prisma: any;
  let tx: any;
  let mail: any;
  let service: MentorMessagesService;
  const content = { subject: 'تذكير', body: 'لا تنسوا الواجب القادم' };

  beforeEach(() => {
    tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      mentorBootcampMessage: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'm1', createdAt: NOW }),
      },
      mentorBootcampMessageDelivery: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      enrollment: {
        findMany: vi.fn().mockResolvedValue([{ studentId: 'a' }, { studentId: 'b' }]),
      },
    };
    prisma = {
      course: { findFirst: vi.fn().mockResolvedValue(COURSE) },
      user: { findUnique: vi.fn().mockResolvedValue({ email: 'm@x.sa', fullName: 'خالد' }) },
      $transaction: vi.fn((run: any) => run(tx)),
    };
    mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
    service = new MentorMessagesService(prisma, mail);
  });

  it('only lets the bootcamp mentor send', async () => {
    prisma.course.findFirst.mockResolvedValue(null);
    await expect(service.send('other', COURSE.id, content, NOW)).rejects.toThrow('غير مسند إليك');
    expect(prisma.course.findFirst.mock.calls[0][0].where).toMatchObject({
      id: COURSE.id,
      kind: 'BOOTCAMP',
      mentorId: 'other',
      deletedAt: null,
    });
  });

  it('queues one delivery per eligible enrolled student', async () => {
    const result = await service.send('mentor', COURSE.id, content, NOW);
    expect(result).toMatchObject({ id: 'm1', recipientCount: 2, state: 'SENDING' });
    const where = tx.enrollment.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      courseId: COURSE.id,
      deletedAt: null,
      student: { deletedAt: null, status: 'ACTIVE', emailVerifiedAt: { not: null } },
    });
    expect(tx.mentorBootcampMessageDelivery.createMany).toHaveBeenCalledWith({
      data: [
        { messageId: 'm1', userId: 'a' },
        { messageId: 'm1', userId: 'b' },
      ],
      skipDuplicates: true,
    });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('refuses when mail is not configured or nobody is reachable', async () => {
    mail.isConfigured = false;
    await expect(service.send('mentor', COURSE.id, content, NOW)).rejects.toThrow('البريد غير مهيّأ');
    mail.isConfigured = true;
    tx.enrollment.findMany.mockResolvedValue([]);
    await expect(service.send('mentor', COURSE.id, content, NOW)).rejects.toThrow('لا يوجد في المعسكر');
  });

  it('enforces the minimum gap and the daily cap', async () => {
    tx.mentorBootcampMessage.findMany.mockResolvedValue([
      { createdAt: new Date(NOW.getTime() - 30_000) },
    ]);
    await expect(service.send('mentor', COURSE.id, content, NOW)).rejects.toThrow('دقيقتين');

    tx.mentorBootcampMessage.findMany.mockResolvedValue(
      Array.from({ length: MAX_MESSAGES_PER_COURSE_PER_DAY }, (_, i) => ({
        createdAt: new Date(NOW.getTime() - (i + 1) * 60 * 60 * 1000),
      })),
    );
    await expect(service.send('mentor', COURSE.id, content, NOW)).rejects.toThrow('حد');
    expect(tx.mentorBootcampMessage.create).not.toHaveBeenCalled();
  });

  it('sends a test copy to the mentor only', async () => {
    await expect(service.sendTest('mentor', COURSE.id, content)).resolves.toEqual({ sentTo: 'm@x.sa' });
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][0]).toMatchObject({ to: 'm@x.sa', subject: '[تجربة] تذكير' });
  });

  it('derives the state shown to the mentor', () => {
    expect(messageState(3, 0)).toBe('SENDING');
    expect(messageState(0, 1)).toBe('PARTIAL');
    expect(messageState(0, 0)).toBe('SENT');
  });
});

describe('MentorMessagesDispatcher', () => {
  let prisma: any;
  let mail: any;
  let dispatcher: MentorMessagesDispatcher;
  const claim = (userId: string, attempts = 1) => ({
    id: `d-${userId}`,
    messageId: 'm1',
    userId,
    attempts,
    nextAttemptAt: NOW,
  });
  const outcomeFor = (id: string) =>
    prisma.mentorBootcampMessageDelivery.updateMany.mock.calls
      .map((call: any[]) => call[0])
      .find((arg: any) => arg.where.id === id)?.data;

  beforeEach(() => {
    const user = (id: string, extra: object = {}) => ({
      id,
      email: `${id}@x.sa`,
      fullName: id,
      status: 'ACTIVE',
      deletedAt: null,
      emailVerifiedAt: NOW,
      ...extra,
    });
    prisma = {
      mentorBootcampMessage: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'm1',
          courseId: COURSE.id,
          subject: 'تذكير',
          body: 'نص الرسالة',
          mentor: { fullName: 'خالد' },
          course: COURSE,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      mentorBootcampMessageDelivery: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        groupBy: vi.fn().mockResolvedValue([{ status: 'SENT', _count: { _all: 1 } }]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          user('ok'),
          user('refunded'),
          user('suspended', { status: 'SUSPENDED' }),
          user('reject'),
        ]),
      },
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          { studentId: 'ok', status: 'ACTIVE', deletedAt: null, expiresAt: null },
          { studentId: 'refunded', status: 'CANCELLED', deletedAt: null, expiresAt: null },
          { studentId: 'suspended', status: 'ACTIVE', deletedAt: null, expiresAt: null },
          { studentId: 'reject', status: 'ACTIVE', deletedAt: null, expiresAt: null },
        ]),
      },
    };
    prisma.$transaction = vi.fn((run: any) => run(prisma));
    mail = {
      isConfigured: true,
      send: vi.fn((message: any) => Promise.resolve(!message.to.startsWith('reject'))),
    };
    dispatcher = new MentorMessagesDispatcher(prisma, mail);
  });

  it('rechecks eligibility at send time and retries rejections', async () => {
    await dispatcher.dispatchGroup('m1', [
      claim('ok'),
      claim('refunded'),
      claim('suspended'),
      claim('reject'),
    ]);
    expect(mail.send).toHaveBeenCalledTimes(2);
    expect(outcomeFor('d-ok')).toMatchObject({ status: 'SENT' });
    expect(outcomeFor('d-refunded')).toMatchObject({ status: 'SKIPPED' });
    expect(outcomeFor('d-suspended')).toMatchObject({ status: 'SKIPPED' });
    expect(outcomeFor('d-reject')).toMatchObject({ status: 'PENDING' });
    expect(prisma.mentorBootcampMessage.updateMany).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { sentCount: 1, failedCount: 0, skippedCount: 0 },
    });
  });

  it('does not resend after an uncertain provider error', async () => {
    mail.send.mockRejectedValue(new Error('timeout'));
    await dispatcher.dispatchGroup('m1', [claim('ok')]);
    expect(outcomeFor('d-ok')).toMatchObject({ status: 'FAILED' });
  });

  it('fails a rejected message after the last attempt', async () => {
    await dispatcher.dispatchGroup('m1', [claim('reject', 3)]);
    expect(outcomeFor('d-reject')).toMatchObject({ status: 'FAILED' });
  });
});
