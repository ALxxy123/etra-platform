import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * محرّك الأوسمة على قاعدة وتطبيق حقيقيين.
 *
 * ما يُختبر هنا ولا يمكن اختباره بالوحدة: أن القيد
 * `UNIQUE(user_id, badge_id)` يمنع الازدواج فعلاً في PostgreSQL، وأن الأوسمة
 * تُمنح عبر HTTP كاملاً من الحدث إلى قراءة `/badges/mine`.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('الأوسمة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let studentToken: string;
  let studentId: string;
  let badgeId: string;

  const student = {
    fullName: 'طالب الأوسمة',
    email: 'badges-student@ops.test',
    password: 'BadgePass123',
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const codes = await captureOtpCodes(app);
    studentToken = await registerAndVerify(http, codes, student);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
      select: { id: true },
    });
    studentId = user.id;

    // وسام يُمنح بمجرّد إنشاء الحساب — أبسط قاعدة يمكن التحقق منها.
    const badge = await prisma.badge.create({
      data: {
        name: 'أهلاً بك',
        slug: 'welcome',
        rarity: 'COMMON',
        active: true,
        rules: {
          create: {
            eventType: 'ACCOUNT_CREATED',
            conditionType: 'ALWAYS',
            operator: 'GTE',
            conditionValue: '1',
            active: true,
          },
        },
      },
    });
    badgeId = badge.id;
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('لا يمنح وساماً بلا حدث — الوسام أُنشئ بعد تسجيل الطالب', async () => {
    const res = await http()
      .get('/api/badges/mine')
      .set(auth(studentToken))
      .expect(200);
    expect(unwrap<unknown[]>(res.body)).toHaveLength(0);
  });

  it('يمنح الوسام عند وقوع الحدث ويظهر في أوسمتي', async () => {
    const { BadgesService } = await import(
      '../src/modules/badges/badges.service'
    );
    await app.get(BadgesService).evaluate({
      userId: studentId,
      eventType: 'ACCOUNT_CREATED',
      sourceEventId: `user:${studentId}:created`,
    });

    const res = await http()
      .get('/api/badges/mine')
      .set(auth(studentToken))
      .expect(200);
    const awards = unwrap<{ badgeId: string; badge: { slug: string } }[]>(
      res.body,
    );
    expect(awards).toHaveLength(1);
    expect(awards[0]!.badge.slug).toBe('welcome');
  });

  it('⛔ إعادة الحدث نفسه لا تمنح الوسام مرّتين', async () => {
    // هذا ما يحرسه قيد التفرّد في القاعدة. إعادة إرسال الحدث تقع فعلاً:
    // طابور يعيد المحاولة، أو ردم يدوي.
    const { BadgesService } = await import(
      '../src/modules/badges/badges.service'
    );
    for (let i = 0; i < 3; i++) {
      await app.get(BadgesService).evaluate({
        userId: studentId,
        eventType: 'ACCOUNT_CREATED',
        sourceEventId: `user:${studentId}:created`,
      });
    }

    const count = await prisma.userBadge.count({
      where: { userId: studentId, badgeId },
    });
    expect(count).toBe(1);
  });

  it('يسجّل كل تقييم في سجلّ التدقيق', async () => {
    // بلا هذا السجلّ يصير سؤال «لماذا لم يُمنح الوسام؟» بلا إجابة.
    const events = await prisma.badgeEvent.count({ where: { userId: studentId } });
    expect(events).toBeGreaterThan(0);

    const awarded = await prisma.badgeEvent.count({
      where: { userId: studentId, result: 'AWARDED' },
    });
    expect(awarded).toBe(1);

    const duplicates = await prisma.badgeEvent.count({
      where: { userId: studentId, result: 'ALREADY_AWARDED' },
    });
    expect(duplicates).toBeGreaterThan(0);
  });

  it('يُرسل إشعاراً واحداً لا إشعاراً لكل إعادة تشغيل', async () => {
    const notifications = await prisma.notification.count({
      where: { userId: studentId, type: 'BADGE' },
    });
    expect(notifications).toBe(1);
  });

  it('الوسام المعطَّل لا تُقيَّم قواعده', async () => {
    const disabled = await prisma.badge.create({
      data: {
        name: 'وسام معطّل',
        slug: 'disabled-badge',
        active: false,
        rules: {
          create: {
            eventType: 'CERTIFICATE_EARNED',
            conditionType: 'ALWAYS',
            operator: 'GTE',
            conditionValue: '1',
            active: true,
          },
        },
      },
    });

    const { BadgesService } = await import(
      '../src/modules/badges/badges.service'
    );
    await app.get(BadgesService).evaluate({
      userId: studentId,
      eventType: 'CERTIFICATE_EARNED',
    });

    const count = await prisma.userBadge.count({
      where: { userId: studentId, badgeId: disabled.id },
    });
    expect(count).toBe(0);
  });

  it('الطالب لا يستطيع بلوغ مسارات إدارة الأوسمة', async () => {
    await http()
      .get('/api/badges/admin')
      .set(auth(studentToken))
      .expect(403);
    await http()
      .post('/api/badges/admin')
      .set(auth(studentToken))
      .send({ name: 'وسام مسروق', slug: 'stolen' })
      .expect(403);
    await http()
      .post('/api/badges/admin/award')
      .set(auth(studentToken))
      .send({ userId: studentId, badgeId })
      .expect(403);
  });

  it('لا يوجد مسار يمنح المستخدم وساماً لنفسه', async () => {
    // المنح كلّه على الخادم — من المحرّك أو من الأدمن. أي مسار عام هنا
    // يجعل الأوسمة بلا قيمة.
    await http()
      .post('/api/badges/award')
      .set(auth(studentToken))
      .send({ badgeId })
      .expect(404);
  });
});
