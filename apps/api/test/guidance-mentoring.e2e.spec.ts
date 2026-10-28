import type { Prisma } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  signWebhook,
  unwrap,
} from './e2e-setup';
import {
  accountAs,
  auth,
  paidEnrollment,
  publishPackage,
  publishTrack,
  seededAccount,
  setGuidanceEnabled,
  stubStreamPay,
  verifiedMentorEligibility,
  MENTOR_REQUIREMENTS,
} from './guidance-e2e-helpers';
import {
  GUIDANCE_MENTORING_REPOSITORY,
  type GuidanceMentoringRepository,
} from '../src/modules/guidance/mentoring/mentoring.repository';
import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * مرشدو الإرشاد والمطابقة والتعيين على قاعدة وتطبيق حقيقيين (§29، AC-03).
 *
 * ما لا تثبته الوحدة: قفل سعة المرشد تحت تعيينين متزامنين، والفهرس الجزئي لتعيين
 * نشط واحد، والتزامن المتفائل حين يتغيّر المرشد قبل حفظ الأدمن، وإنهاء التعيين
 * بالاسترداد، وحدود الأدوار.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

type Candidate = {
  mentorId: string;
  fullName: string;
  eligible: boolean;
  blockers: string[];
  reasons: string[];
};
type Matches = {
  enrollment: { status: string; mentor: { id: string } | null };
  candidates: Candidate[];
  unmeasured: string[];
};

describeE2E('مرشدو الإرشاد والمطابقة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let backendTrack = '';
  let dataTrack = '';
  let packageId = '';
  const mentorUsers: Record<string, { token: string; id: string }> = {};
  const mentorIds: Record<string, string> = {};

  const student = (name: string) => seededAccount(app, prisma, `${name}@gm.test`, 'STUDENT', `طالب ${name}`);
  const buy = async (name: string, track = backendTrack) => {
    const s = await student(name);
    return {
      ...s,
      ...(await paidEnrollment(http, prisma, s.token, packageId, track)),
    };
  };
  const matches = async (enrollmentId: string) =>
    unwrap<Matches>(
      (await auth(http().get(`/api/guidance/admin/enrollments/${enrollmentId}/matches?language=ar&levelKey=L1`), admin).expect(200)).body,
    );
  const assign = (enrollmentId: string, mentorId: string, replaceMentorId: string | null = null) =>
    auth(http().post(`/api/guidance/admin/enrollments/${enrollmentId}/assign`), admin).send({
      mentorId,
      replaceMentorId,
      reason: 'مؤهَّل للمسار وسعته تسمح بالمتابعة',
      requirements: MENTOR_REQUIREMENTS,
    });

  async function onboard(key: string, body: { families: string[]; trackIds?: string[]; maxActive: number }) {
    const trackIds = body.trackIds ?? [backendTrack];
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: mentorUsers[key]!.id, ...body, trackIds, eligibility: verifiedMentorEligibility(trackIds) })
      .expect(201);
    mentorIds[key] = unwrap<{ id: string }>(res.body).id;
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gm');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gm-admin@ops.test')).token;
    for (const key of ['exact', 'field', 'data', 'tiny', 'spare']) {
      mentorUsers[key] = await seededAccount(app, prisma, `gm-${key}@ops.test`, 'MENTOR', `مرشد ${key}`);
    }
    await setGuidanceEnabled(http, admin, true);
    ({ trackId: backendTrack } = await publishTrack(http, admin, 'gm-backend', ['gm-a', 'gm-b']));
    ({ trackId: dataTrack } = await publishTrack(http, admin, 'gm-data', ['gm-c', 'gm-d'], 'DATA_ANALYTICS'));
    packageId = await publishPackage(http, admin, 'gm-basic', 'BASIC', 2);
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('ضمّ المرشدين: حسابات المرشدين وحدها، مرة واحدة، وبمسارات موجودة', async () => {
    const candidates = unwrap<{ id: string }[]>(
      (await auth(http().get('/api/guidance/admin/mentor-candidates?q=gm-'), admin).expect(200)).body,
    );
    expect(candidates.map((c) => c.id)).toEqual(expect.arrayContaining(Object.values(mentorUsers).map((m) => m.id)));

    await onboard('exact', {
      families: ['PROGRAMMING'],
      trackIds: [backendTrack],
      maxActive: 8,
    });
    await onboard('field', { families: ['PROGRAMMING'], maxActive: 3 });
    await onboard('data', {
      families: ['DATA_ANALYTICS'],
      trackIds: [dataTrack],
      maxActive: 3,
    });
    await onboard('tiny', { families: ['PROGRAMMING'], maxActive: 1 });

    await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({
        userId: mentorUsers.exact!.id,
        families: ['PROGRAMMING'],
        maxActive: 2,
      })
      .expect(409);
    const someStudent = await student('not-mentor');
    await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: someStudent.id, families: ['PROGRAMMING'], maxActive: 2 })
      .expect(400);
    await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({
        userId: mentorUsers.spare!.id,
        families: ['PROGRAMMING'],
        trackIds: ['00000000-0000-4000-8000-000000000000'],
        maxActive: 2,
      })
      .expect(400);

    const after = unwrap<{ id: string }[]>(
      (await auth(http().get('/api/guidance/admin/mentor-candidates?q=gm-'), admin).expect(200)).body,
    );
    expect(after.map((c) => c.id)).toEqual([mentorUsers.spare!.id]);
  });

  it('المطابقة: المؤهَّلون بأسبابهم، وغير المؤهَّل بموانعه، وبلا نسبة توافق', async () => {
    const s = await buy('match');
    const queue = unwrap<{ enrollmentId: string }[]>(
      (await auth(http().get('/api/guidance/admin/matching'), admin).expect(200)).body,
    );
    expect(queue.map((q) => q.enrollmentId)).toContain(s.enrollmentId);

    const view = await matches(s.enrollmentId);
    expect(view.enrollment).toMatchObject({
      status: 'PENDING_MATCH',
      mentor: null,
    });
    expect(view.candidates[0]!.mentorId).toBe(mentorIds.exact);
    expect(view.candidates[0]!.reasons).toContain('مؤهَّل لهذا المسار تحديداً');
    const data = view.candidates.find((c) => c.mentorId === mentorIds.data)!;
    expect(data).toMatchObject({
      eligible: false,
      blockers: expect.arrayContaining(['لم تُوثَّق أهليته لهذا المسار تحديداً']),
    });
    expect(view.unmeasured).toContain('جودة الأداء');
    expect(JSON.stringify(view)).not.toMatch(/[%٪]|"score"/);
  });

  it('التعيين: غير المؤهَّل يُرفض بموانعه، والمؤهَّل يُعيَّن بسبب فيبدأ التشخيص ويُبلَّغ الطرفان', async () => {
    const s = await buy('assign');
    const refused = await assign(s.enrollmentId, mentorIds.data!).expect(409);
    expect(JSON.stringify(refused.body)).toContain('لم تُوثَّق أهليته لهذا المسار تحديداً');

    await assign(s.enrollmentId, mentorIds.exact!).expect(200);
    expect(
      await prisma.guidanceEnrollment.findUniqueOrThrow({
        where: { id: s.enrollmentId },
      }),
    ).toMatchObject({
      status: 'DIAGNOSIS',
      startsAt: null,
    });
    expect(
      await prisma.notification.count({
        where: { userId: s.id, title: 'عُيّن مرشدك في الإرشاد' },
      }),
    ).toBe(1);
    const studentNotice = await prisma.notification.findFirstOrThrow({
      where: { userId: s.id, title: 'عُيّن مرشدك في الإرشاد' },
    });
    expect(studentNotice.message).not.toContain('exact');
    expect(
      await prisma.notification.count({
        where: { userId: mentorUsers.exact!.id, title: 'طالب جديد في الإرشاد' },
      }),
    ).toBe(1);
    expect(
      await prisma.guidanceAudit.count({
        where: { entityId: s.enrollmentId, action: 'enrollment.mentor.assign' },
      }),
    ).toBe(1);

    const mine = unwrap<{
      enrollments: { id: string; mentor: { fullName: string } | null }[];
    }>((await auth(http().get('/api/guidance/enrollments/mine'), s.token).expect(200)).body);
    expect(mine.enrollments.find((e) => e.id === s.enrollmentId)?.mentor).toEqual({ fullName: 'مرشد' });

    const students = unwrap<{ enrollmentId: string }[]>(
      (await auth(http().get('/api/guidance/mentor/students'), mentorUsers.exact!.token).expect(200)).body,
    );
    expect(students.map((r) => r.enrollmentId)).toContain(s.enrollmentId);
    const others = unwrap<unknown[]>(
      (await auth(http().get('/api/guidance/mentor/students'), mentorUsers.field!.token).expect(200)).body,
    );
    expect(others).toEqual([]);
  });

  it('سعة المرشد: تعيينان متزامنان على آخر مقعد ⇒ واحد ينجح والآخر 409', async () => {
    const [a, b] = [await buy('cap-a'), await buy('cap-b')];
    const results = await Promise.all([
      assign(a.enrollmentId, mentorIds.tiny!),
      assign(b.enrollmentId, mentorIds.tiny!),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const full = (await matches(b.enrollmentId)).candidates.find((c) => c.mentorId === mentorIds.tiny)!;
    expect(full.blockers).toContain('سعته ممتلئة (١ من ١)');
  });

  it('تعيينان متزامنان للطالب نفسه بمرشدين ⇒ واحد، والآخر يُطلب منه التحديث لا يصير تغييراً صامتاً', async () => {
    const s = await buy('race');
    const results = await Promise.all([
      assign(s.enrollmentId, mentorIds.exact!),
      assign(s.enrollmentId, mentorIds.field!),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.guidanceMentorAssignment.count({
        where: { enrollmentId: s.enrollmentId },
      }),
    ).toBe(1);
  });

  it('تغيير المرشد: يُنهي السابق بسببه ويحرّر سعته ويُبلغه', async () => {
    const s = await buy('switch');
    await assign(s.enrollmentId, mentorIds.field!).expect(200);
    await assign(s.enrollmentId, mentorIds.exact!, null).expect(409);
    await assign(s.enrollmentId, mentorIds.exact!, mentorIds.field!).expect(200);

    const history = await prisma.guidanceMentorAssignment.findMany({
      where: { enrollmentId: s.enrollmentId },
      orderBy: { startedAt: 'asc' },
    });
    expect(history.map((h) => h.status)).toEqual(['ENDED', 'ACTIVE']);
    expect(history[0]!.endReason).toBe('مؤهَّل للمسار وسعته تسمح بالمتابعة');
    expect(
      await prisma.notification.count({
        where: {
          userId: mentorUsers.field!.id,
          title: 'انتهى تعيينك لطالب في الإرشاد',
        },
      }),
    ).toBe(1);
    expect(
      await prisma.guidanceEnrollment.findUniqueOrThrow({
        where: { id: s.enrollmentId },
      }),
    ).toMatchObject({ status: 'DIAGNOSIS' });
  });

  it('المرشد الموقوف لا يُرشَّح ولا يُعيَّن، والاسترداد يُنهي التعيين ويحرّر السعة', async () => {
    await auth(http().patch(`/api/guidance/admin/mentors/${mentorIds.field}`), admin)
      .send({ status: 'PAUSED' })
      .expect(200);
    const s = await buy('paused');
    const paused = (await matches(s.enrollmentId)).candidates.find((c) => c.mentorId === mentorIds.field)!;
    expect(paused).toMatchObject({ eligible: false });
    await assign(s.enrollmentId, mentorIds.field!).expect(409);
    const mentor = await prisma.guidanceMentor.findUniqueOrThrow({
      where: { id: mentorIds.field },
      include: { tracks: true },
    });
    expect(mentor.families).toEqual(['PROGRAMMING']);

    await assign(s.enrollmentId, mentorIds.exact!).expect(200);
    const payment = await prisma.guidanceEnrollmentPayment.findFirstOrThrow({
      where: { enrollmentId: s.enrollmentId },
    });
    const stored = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.paymentId },
    });
    const body = JSON.stringify({
      event_type: 'PAYMENT_REFUNDED',
      data: {
        payment: { id: stored.moyasarPaymentId, amount: Number(stored.amount) },
        metadata: { paymentId: stored.id },
      },
    });
    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(200);
    expect(
      await prisma.guidanceMentorAssignment.findFirstOrThrow({
        where: { enrollmentId: s.enrollmentId },
      }),
    ).toMatchObject({
      status: 'ENDED',
      endReason: 'أُلغي الاشتراك بالاسترداد',
    });
    await assign(s.enrollmentId, mentorIds.exact!).expect(409);
  });

  it('rejects suspended onboarding and occupied capacity reduction', async () => {
    await prisma.user.update({
      where: { id: mentorUsers.spare!.id },
      data: { status: 'SUSPENDED' },
    });
    try {
      await auth(http().post('/api/guidance/admin/mentors'), admin)
        .send({
          userId: mentorUsers.spare!.id,
          families: ['PROGRAMMING'],
          maxActive: 2,
        })
        .expect(400);
    } finally {
      await prisma.user.update({
        where: { id: mentorUsers.spare!.id },
        data: { status: 'ACTIVE' },
      });
    }
    await auth(http().patch('/api/guidance/admin/mentors/' + mentorIds.exact), admin)
      .send({ maxActive: 1 })
      .expect(409);
  });

  it('rejects suspended underlying mentor accounts in matching and assignment', async () => {
    const s = await buy('unavailable');
    for (const data of [{ status: 'SUSPENDED' as const }, { deletedAt: new Date() }, { role: 'STUDENT' as const }]) {
      await prisma.user.update({ where: { id: mentorUsers.exact!.id }, data });
      try {
        expect(
          (await matches(s.enrollmentId)).candidates.find((c) => c.mentorId === mentorIds.exact)?.eligible ?? false,
        ).toBe(false);
        expect((await assign(s.enrollmentId, mentorIds.exact!)).status).toBeGreaterThanOrEqual(400);
      } finally {
        await prisma.user.update({
          where: { id: mentorUsers.exact!.id },
          data: { status: 'ACTIVE', deletedAt: null, role: 'MENTOR' },
        });
      }
    }
  });

  it('rechecks profile changes committed after service matching preflight', async () => {
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    const realAssign = repo.assign.bind(repo);
    for (const change of [{ status: 'PAUSED' }, { maxActive: 1 },
      { eligibility: { ...verifiedMentorEligibility([backendTrack]), languages: ['en'] } },
      { trackIds: [], eligibility: null }]) {
      const s = await buy('profile-' + Object.keys(change)[0]);
      let enter!: () => void;
      let release!: () => void;
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const spy = vi.spyOn(repo, 'assign').mockImplementation(async (input) => {
        enter();
        await gate;
        return realAssign(input);
      });
      const pending = assign(s.enrollmentId, mentorIds.exact!).then((r) => r);
      await entered;
      try {
        const edited = await auth(http().patch('/api/guidance/admin/mentors/' + mentorIds.exact), admin).send(change);
        if ('maxActive' in change) expect(edited.status).toBe(409);
        else expect(edited.status).toBe(200);
        release();
        expect((await pending).status).toBe('maxActive' in change ? 200 : 409);
      } finally {
        release();
        spy.mockRestore();
        await auth(http().patch('/api/guidance/admin/mentors/' + mentorIds.exact), admin)
          .send({ families: ['PROGRAMMING'], status: 'ACTIVE', maxActive: 8, trackIds: [backendTrack], eligibility: verifiedMentorEligibility([backendTrack]) })
          .expect(200);
      }
    }
  });

  it('profile edits and assignment wait on the same mentor advisory lock', async () => {
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    const actorId = (
      await prisma.user.findFirstOrThrow({
        where: { email: 'gm-admin@ops.test' },
      })
    ).id;
    const student = await buy('shared-lock');
    let release!: () => void;
    let enter!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const entered = new Promise<void>((r) => {
      enter = r;
    });
    const held = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'guidance-mentor-capacity:' + mentorIds.exact}))`;
        enter();
        await gate;
      },
      { timeout: 10000 },
    );
    await entered;
    const waiting = async (count: number) => {
      for (let i = 0; i < 100; i++) {
        const rows = await prisma.$queryRaw<
          { count: bigint }[]
        >`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'advisory'`;
        if (Number(rows[0]!.count) >= count) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('Expected advisory lock waiter was absent');
    };
    let edited: Promise<unknown> | undefined;
    let assigned: ReturnType<typeof repo.assign> | undefined;
    try {
      edited = repo.updateMentor(mentorIds.exact!, { trackIds: [], eligibility: null }, actorId);
      await waiting(1);
      assigned = repo.assign({
        enrollmentId: student.enrollmentId,
        mentorId: mentorIds.exact!,
        replaceMentorId: null,
        reason: 'locked domain regression',
        requirements: MENTOR_REQUIREMENTS,
        actorId,
      });
      await waiting(2);
      release();
      await held;
      await edited;
      expect(await assigned).toEqual({ ok: false, reason: 'INELIGIBLE' });
    } finally {
      release();
      await held;
      await edited;
      await assigned;
      await repo.updateMentor(mentorIds.exact!, { trackIds: [backendTrack], eligibility: verifiedMentorEligibility([backendTrack]) }, actorId);
    }
  });

  it('assignment locks the underlying user and rechecks a concurrent account suspension', async () => {
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    const actorId = (
      await prisma.user.findFirstOrThrow({
        where: { email: 'gm-admin@ops.test' },
      })
    ).id;
    const s = await buy('account-lock');
    let enter!: () => void;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const entered = new Promise<void>((r) => {
      enter = r;
    });
    const held = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${mentorUsers.exact!.id}::uuid FOR UPDATE`;
        enter();
        await gate;
        await tx.user.update({
          where: { id: mentorUsers.exact!.id },
          data: { status: 'SUSPENDED' },
        });
      },
      { timeout: 10000 },
    );
    await entered;
    const assignment = repo.assign({
      enrollmentId: s.enrollmentId,
      mentorId: mentorIds.exact!,
      replaceMentorId: null,
      reason: 'locked account regression',
      requirements: MENTOR_REQUIREMENTS,
      actorId,
    });
    try {
      let blocked = false;
      for (let i = 0; i < 100; i++) {
        const rows = await prisma.$queryRaw<
          { count: bigint }[]
        >`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'transactionid'`;
        if (Number(rows[0]!.count) > 0) {
          blocked = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(blocked).toBe(true);
      release();
      await held;
      expect(await assignment).toEqual({
        ok: false,
        reason: 'MENTOR_UNAVAILABLE',
      });
    } finally {
      release();
      await held;
      await assignment;
      await prisma.user.update({
        where: { id: mentorUsers.exact!.id },
        data: { status: 'ACTIVE' },
      });
    }
  });

  it('audit failure rolls back onboarding, profile edits, and assignment', async () => {
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    const actorId = (
      await prisma.user.findFirstOrThrow({
        where: { email: 'gm-admin@ops.test' },
      })
    ).id;
    const s = await buy('audit-rollback');
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION reject_mentoring_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced audit failure'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      'CREATE TRIGGER reject_mentoring_audit BEFORE INSERT ON guidance_audits FOR EACH ROW EXECUTE FUNCTION reject_mentoring_audit()',
    );
    try {
      await expect(
        repo.createMentor(
          {
            userId: mentorUsers.spare!.id,
            families: ['PROGRAMMING'],
            trackIds: [],
            maxActive: 3,
          },
          actorId,
        ),
      ).rejects.toThrow();
      expect(
        await prisma.guidanceMentor.findUnique({
          where: { userId: mentorUsers.spare!.id },
        }),
      ).toBeNull();
      await expect(repo.updateMentor(mentorIds.exact!, { bio: 'must rollback' }, actorId)).rejects.toThrow();
      expect(
        (
          await prisma.guidanceMentor.findUniqueOrThrow({
            where: { id: mentorIds.exact! },
          })
        ).bio,
      ).not.toBe('must rollback');
      await expect(
        repo.assign({
          enrollmentId: s.enrollmentId,
          mentorId: mentorIds.exact!,
          replaceMentorId: null,
          reason: 'audit rollback regression',
          requirements: MENTOR_REQUIREMENTS,
          actorId,
        }),
      ).rejects.toThrow();
      expect(
        await prisma.guidanceMentorAssignment.count({
          where: { enrollmentId: s.enrollmentId },
        }),
      ).toBe(0);
      expect(
        (
          await prisma.guidanceEnrollment.findUniqueOrThrow({
            where: { id: s.enrollmentId },
          })
        ).status,
      ).toBe('PENDING_MATCH');
      expect(
        await prisma.notification.count({
          where: {
            userId: s.id,
            dedupeKey: { startsWith: 'guidance-assignment:' },
          },
        }),
      ).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER reject_mentoring_audit ON guidance_audits');
      await prisma.$executeRawUnsafe('DROP FUNCTION reject_mentoring_audit()');
    }
  });

  it('persists every A to B to C to B notification even when realtime delivery fails', async () => {
    const s = await buy('notification-cycle');
    const ids: string[] = [];
    const users: string[] = [];
    for (const key of ['cycle-a', 'cycle-b', 'cycle-c']) {
      mentorUsers[key] = await seededAccount(app, prisma, key + '@gm.test', 'MENTOR', key);
      await onboard(key, { families: ['PROGRAMMING'], maxActive: 5 });
      ids.push(mentorIds[key]!);
      users.push(mentorUsers[key]!.id);
    }
    const notifications = app.get(NotificationsService);
    const emit = vi.spyOn(app.get(RealtimeGateway), 'emitToUser').mockImplementation((userId, _event, payload) => {
      expect((payload as { userId: string }).userId).toBe(userId);
      throw new Error('forced realtime failure');
    });
    try {
      await assign(s.enrollmentId, ids[0]!).expect(200);
      await prisma.notification.updateMany({
        where: { userId: s.id },
        data: { isRead: true },
      });
      await assign(s.enrollmentId, ids[1]!, ids[0]!).expect(200);
      await assign(s.enrollmentId, ids[2]!, ids[1]!).expect(200);
      await assign(s.enrollmentId, ids[1]!, ids[2]!).expect(200);
      const rows = await prisma.notification.findMany({
        where: {
          dedupeKey: { startsWith: 'guidance-assignment:' },
          data: { path: ['enrollmentId'], equals: s.enrollmentId },
        },
      });
      expect(rows).toHaveLength(11);
      expect(rows.filter((r) => r.userId === s.id)).toHaveLength(4);
      expect(rows.filter((r) => r.userId === users[0])).toHaveLength(2);
      expect(rows.filter((r) => r.userId === users[1])).toHaveLength(3);
      expect(rows.filter((r) => r.userId === users[2])).toHaveLength(2);
      expect(new Set(rows.map((r) => r.dedupeKey)).size).toBe(11);
      expect(rows.filter((r) => r.userId === s.id && !r.isRead)).toHaveLength(3);
      // Historic rows persist; former mentors receive no new private payloads.
      expect(emit).toHaveBeenCalledTimes(8);
      for (const [userId, , payload] of emit.mock.calls) {
        expect((payload as { userId: string }).userId).toBe(userId);
      }
    } finally {
      emit.mockRestore();
    }
    const row = await prisma.notification.findFirstOrThrow({
      where: {
        userId: s.id,
        dedupeKey: { startsWith: 'guidance-assignment:' },
      },
    });
    const retried = await notifications.create({
      userId: row.userId,
      type: row.type,
      title: row.title,
      message: row.message,
      dedupeKey: row.dedupeKey!,
    });
    expect(retried.id).toBe(row.id);
    expect(
      await prisma.notification.count({
        where: {
          userId: s.id,
          dedupeKey: { startsWith: 'guidance-assignment:' },
        },
      }),
    ).toBe(4);
  });

  it('mentor report fallback is owned by the student and restricted to the enrollment track', async () => {
    const s = await buy('report-fallback');
    const other = await student('other-report');
    const version = await prisma.guidanceTrackVersion.findFirstOrThrow({
      where: { trackId: backendTrack, status: 'PUBLISHED' },
    });
    const wrongVersion = await prisma.guidanceTrackVersion.findFirstOrThrow({
      where: { trackId: dataTrack, status: 'PUBLISHED' },
    });
    const report = async (userId: string, trackVersionId: string, label: string) => {
      const attempt = await prisma.guidanceAssessmentAttempt.create({
        data: {
          userId,
          trackVersionId,
          stage: 'SKILLS',
          status: 'COMPLETED',
          completedAt: new Date(),
          rulesVersion: 'test',
          goal: 'test',
          background: 'test',
          weeklyHours: 5,
        },
      });
      return prisma.guidanceAssessmentResult.create({
        data: {
          userId,
          trackVersionId,
          attemptId: attempt.id,
          rulesVersion: 'test',
          skills: [],
          brief: { label },
        },
      });
    };
    await report(other.id, version.id, 'wrong owner');
    await report(s.id, wrongVersion.id, 'wrong track');
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    expect((await repo.matchSubject(s.enrollmentId))?.brief).toBeNull();
    const correct = await report(s.id, version.id, 'owned report');
    await assign(s.enrollmentId, mentorIds['cycle-a']!).expect(200);
    const rows = await repo.mentorStudents(mentorUsers['cycle-a']!.id);
    expect(rows.find((r) => r.enrollmentId === s.enrollmentId)?.brief?.brief).toEqual(correct.brief);
    expect((await repo.matchSubject(s.enrollmentId))?.brief?.brief).toEqual(correct.brief);
  });

  it('concurrent opposite mentor swaps both commit without user foreign key deadlock', async () => {
    const a = await buy('opposite-a');
    const b = await buy('opposite-b');
    for (const key of ['swap-a', 'swap-b']) {
      mentorUsers[key] = await seededAccount(app, prisma, key + '@gm.test', 'MENTOR', key);
      await onboard(key, { families: ['PROGRAMMING'], maxActive: 5 });
    }
    const mentorA = mentorIds['swap-a']!;
    const mentorB = mentorIds['swap-b']!;
    await assign(a.enrollmentId, mentorA).expect(200);
    await assign(b.enrollmentId, mentorB).expect(200);
    const original = prisma.$transaction.bind(prisma);
    let arrived = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    // Intercept only the atomic notification write: both real transactions have
    // already acquired their target mentor user lock and performed their mutations.
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation(((
      callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
      options?: object,
    ) =>
      original(
        async (tx) =>
          callback(
            new Proxy(tx, {
              get(target, key, receiver) {
                if (key !== 'notification') return Reflect.get(target, key, receiver);
                return new Proxy(target.notification, {
                  get(delegate, method, delegateReceiver) {
                    if (method !== 'createMany') return Reflect.get(delegate, method, delegateReceiver);
                    return async (args: Prisma.NotificationCreateManyArgs) => {
                      arrived++;
                      if (arrived === 2) release();
                      await gate;
                      return delegate.createMany(args);
                    };
                  },
                });
              },
            }),
          ),
        options,
      )) as typeof prisma.$transaction);
    try {
      const responses = await Promise.all([
        assign(a.enrollmentId, mentorB, mentorA),
        assign(b.enrollmentId, mentorA, mentorB),
      ]);
      expect(arrived).toBe(2);
      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      const active = await prisma.guidanceMentorAssignment.findMany({
        where: { enrollmentId: { in: [a.enrollmentId, b.enrollmentId] }, status: 'ACTIVE' },
      });
      expect(active).toHaveLength(2);
      expect(active.find((r) => r.enrollmentId === a.enrollmentId)?.mentorId).toBe(mentorB);
      expect(active.find((r) => r.enrollmentId === b.enrollmentId)?.mentorId).toBe(mentorA);
      expect(
        await prisma.guidanceAudit.count({
          where: { entityId: { in: [a.enrollmentId, b.enrollmentId] }, action: 'enrollment.mentor.reassign' },
        }),
      ).toBe(2);
      const notices = await prisma.notification.findMany({
        where: {
          dedupeKey: {
            in: active.flatMap((r) => [
              'guidance-assignment:' + r.id + ':student:' + (r.enrollmentId === a.enrollmentId ? a.id : b.id),
              'guidance-assignment:' +
                r.id +
                ':assigned:' +
                (r.mentorId === mentorA ? mentorUsers['swap-a']!.id : mentorUsers['swap-b']!.id),
              'guidance-assignment:' +
                r.id +
                ':ended:' +
                (r.mentorId === mentorA ? mentorUsers['swap-b']!.id : mentorUsers['swap-a']!.id),
            ]),
          },
        },
      });
      expect(notices).toHaveLength(6);
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it('database rejects partially populated ending fields for an active assignment', async () => {
    const active = await prisma.guidanceMentorAssignment.findFirstOrThrow({
      where: { status: 'ACTIVE' },
    });
    await expect(
      prisma.guidanceMentorAssignment.update({
        where: { id: active.id },
        data: { endedAt: new Date() },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.guidanceMentorAssignment.update({
        where: { id: active.id },
        data: { endReason: 'invalid active ending' },
      }),
    ).rejects.toThrow();
  });

  it('requires explicit student requirements and rejects unknown track levels', async () => {
    const s = await buy('eligibility-requirements');
    const unconfirmed = unwrap<Matches>((await auth(http().get(`/api/guidance/admin/enrollments/${s.enrollmentId}/matches`), admin).expect(200)).body);
    expect(unconfirmed.candidates.every((candidate) => !candidate.eligible)).toBe(true);
    expect(unconfirmed.candidates[0]!.blockers).toContain('أكّد لغة الطالب ومستوى المسار قبل التعيين');
    await auth(http().post(`/api/guidance/admin/enrollments/${s.enrollmentId}/assign`), admin)
      .send({ mentorId: mentorIds.exact, replaceMentorId: null, reason: 'تأكيد ملاءمة المرشد لهذا الطالب' }).expect(400);
    await auth(http().get(`/api/guidance/admin/enrollments/${s.enrollmentId}/matches?language=ar&levelKey=unknown`), admin).expect(400);
    await auth(http().post(`/api/guidance/admin/enrollments/${s.enrollmentId}/assign`), admin)
      .send({ mentorId: mentorIds.exact, replaceMentorId: null, reason: 'تأكيد ملاءمة المرشد لهذا الطالب', requirements: { language: 'ar', levelKey: 'unknown' } }).expect(400);
  });

  it('missing, expired, wrong-language or unassigned-track declarations block new matches without ending current assignments', async () => {
    const s = await buy('eligibility-declarations');
    const ongoing = await prisma.guidanceMentorAssignment.count({ where: { mentorId: mentorIds.exact, status: 'ACTIVE' } });
    const declarations = [
      { eligibility: null },
      { eligibility: { ...verifiedMentorEligibility([backendTrack]), availableUntil: new Date(Date.now() - 1000).toISOString() } },
      { eligibility: { ...verifiedMentorEligibility([backendTrack]), languages: ['en'] } },
      { trackIds: [], eligibility: null },
    ];
    try {
      for (const declaration of declarations) {
        await auth(http().patch(`/api/guidance/admin/mentors/${mentorIds.exact}`), admin)
          .send({ trackIds: [backendTrack], ...declaration }).expect(200);
        const candidate = (await matches(s.enrollmentId)).candidates.find((c) => c.mentorId === mentorIds.exact)!;
        expect(candidate.eligible).toBe(false);
        expect(candidate.blockers.some((b) => /الأهلية|التوفر|لغة|المسار/.test(b))).toBe(true);
        await assign(s.enrollmentId, mentorIds.exact!).expect(409);
        expect(await prisma.guidanceMentorAssignment.count({ where: { mentorId: mentorIds.exact, status: 'ACTIVE' } })).toBe(ongoing);
      }
    } finally {
      await auth(http().patch(`/api/guidance/admin/mentors/${mentorIds.exact}`), admin)
        .send({ trackIds: [backendTrack], eligibility: verifiedMentorEligibility([backendTrack]) }).expect(200);
    }
    const declared = verifiedMentorEligibility([backendTrack], ['unknown-level']);
    await auth(http().patch(`/api/guidance/admin/mentors/${mentorIds.exact}`), admin).send({ eligibility: declared }).expect(400);
  });

  it('سعة كل مسار تحت التزامن والسقف الإجمالي يبقيان مستقلين عن التصنيف التاريخي', async () => {
    const m = await seededAccount(app, prisma, 'gm-track-capacity@ops.test', 'MENTOR', 'مرشد السعة المتعددة');
    const created = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: [], trackIds: [backendTrack, dataTrack], maxActive: 2,
        eligibility: verifiedMentorEligibility([backendTrack, dataTrack]),
        trackCapacities: [{ trackId: backendTrack, maxActive: 1 }, { trackId: dataTrack, maxActive: 1 }] }).expect(201)).body);
    const [a, b, data] = [await buy('track-cap-a'), await buy('track-cap-b'), await buy('track-cap-data', dataTrack)];
    const results = await Promise.all([assign(a.enrollmentId, created.id), assign(b.enrollmentId, created.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const remaining = results[0]!.status === 200 ? b : a;
    await assign(data.enrollmentId, created.id).expect(200);
    await assign(remaining.enrollmentId, created.id).expect(409);
    await auth(http().patch(`/api/guidance/admin/mentors/${created.id}`), admin)
      .send({ maxActive: 3, trackCapacities: [{ trackId: backendTrack, maxActive: 2 }] }).expect(200);
    await assign(remaining.enrollmentId, created.id).expect(200);
    await auth(http().patch(`/api/guidance/admin/mentors/${created.id}`), admin)
      .send({ trackCapacities: [{ trackId: backendTrack, maxActive: 1 }] }).expect(409);
    const stored = await prisma.guidanceMentorTrack.findUniqueOrThrow({ where: { mentorId_trackId: { mentorId: created.id, trackId: backendTrack } } });
    expect(stored.maxActive).toBe(2);
    expect(await prisma.guidanceMentorAssignment.count({ where: { mentorId: created.id, status: 'ACTIVE' } })).toBe(3);
    expect(await prisma.guidanceAudit.count({ where: { entityId: created.id, action: 'mentor.update' } })).toBe(1);
    await auth(http().patch(`/api/guidance/admin/mentors/${created.id}`), admin)
      .send({ trackCapacities: [{ trackId: '00000000-0000-4000-8000-000000000000', maxActive: 2 }] }).expect(400);
  });

  it('يحفظ مقاعد تجديد قيد الدفع للطلاب المنتهين حتى تنتهي مهلة الحجز', async () => {
    const m = await seededAccount(app, prisma, 'gm-renewal-holds@ops.test', 'MENTOR');
    const created = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: [], trackIds: [backendTrack], maxActive: 3,
        eligibility: verifiedMentorEligibility([backendTrack]), trackCapacities: [{ trackId: backendTrack, maxActive: 2 }] }).expect(201)).body);
    const heldStudents = [await buy('held-renewal-one'), await buy('held-renewal-two')];
    const holdIds: string[] = [];
    for (const s of heldStudents) {
      await assign(s.enrollmentId, created.id).expect(200);
      await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { status: 'EXPIRED', endsAt: new Date(Date.now() - 60_000) } });
      const subscription = await prisma.guidanceSubscription.findUniqueOrThrow({ where: { enrollmentId: s.enrollmentId } });
      const hold = await prisma.guidanceBillingPeriod.create({ data: {
        enrollmentId: s.enrollmentId, subscriptionId: subscription.id, sequence: 2, purpose: 'RENEWAL', status: 'PENDING',
        holdExpiresAt: new Date(Date.now() + 30 * 60_000), price: subscription.price, currency: subscription.currency,
        packageVersionId: subscription.packageVersionId, entitlementSnapshot: subscription.entitlementSnapshot as Prisma.InputJsonValue,
        idempotencyKey: `synthetic-renewal-hold:${s.enrollmentId}`,
      } });
      holdIds.push(hold.id);
    }
    const repo = app.get<GuidanceMentoringRepository>(GUIDANCE_MENTORING_REPOSITORY);
    expect((await repo.findMentor(created.id))?.active).toBe(2);
    await auth(http().patch(`/api/guidance/admin/mentors/${created.id}`), admin).send({ maxActive: 1 }).expect(409);
    await auth(http().patch(`/api/guidance/admin/mentors/${created.id}`), admin).send({ trackCapacities: [{ trackId: backendTrack, maxActive: 1 }] }).expect(409);
    const fresh = await buy('after-pending-renewals');
    await assign(fresh.enrollmentId, created.id).expect(409);
    // A stale pending period is historical data, not a permanent seat reservation.
    await prisma.guidanceBillingPeriod.update({ where: { id: holdIds[0]! }, data: { holdExpiresAt: new Date(Date.now() - 1) } });
    await assign(fresh.enrollmentId, created.id).expect(200);
    expect((await repo.findMentor(created.id))?.active).toBe(2);
  });

  it('الحدود: الطالب والمرشد لا يصلان للمطابقة، ومرشد بلا ملف إرشاد لا يرى طلاباً، والمفتاح المطفأ 404', async () => {
    const s = await student('bounds');
    await auth(http().get('/api/guidance/admin/matching'), s.token).expect(403);
    await auth(http().get('/api/guidance/admin/mentors'), mentorUsers.exact!.token).expect(403);
    await auth(http().get('/api/guidance/mentor/students'), s.token).expect(403);
    await auth(http().get('/api/guidance/mentor/students'), mentorUsers.spare!.token).expect(404);

    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get('/api/guidance/admin/matching'), admin).expect(404);
      await auth(http().get('/api/guidance/mentor/students'), mentorUsers.exact!.token).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
