import { verifiedMentorEligibility, MENTOR_REQUIREMENTS } from './guidance-e2e-helpers';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import {
  accountAs,
  auth,
  paidEnrollment,
  publishPackage,
  publishTrack,
  seededAccount,
  setGuidanceEnabled,
  stubStreamPay,
} from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceMailRelay } from '../src/modules/guidance/mail/guidance-mail.relay';
import { LifecycleDispatcher } from '../src/modules/lifecycle/lifecycle.dispatcher';
import { LifecycleService, type LifecycleMode } from '../src/modules/lifecycle/lifecycle.service';
import { MailService } from '../src/modules/mail/mail.service';

/**
 * بريد انتقالات الإرشاد على قاعدة وتطبيق حقيقيين (§41).
 *
 * ما لا تثبته الوحدة: أن إشعار الطالب الذي كتبه مسار العمل يصير رسالة بريد واحدة مهما أُعيد
 * النسخ أو تزامن، وأن إشعارات المرشد والمشرف لا تُنسخ، وأن الرسالة تمرّ بفحوص الصندوق
 * (التفضيلات، الإتاحة) وقت الإرسال — وأن شيئاً من ذلك لا يعمل والمفتاح مطفأ.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type Student = { token: string; id: string; enrollmentId: string };

describeE2E('بريد انتقالات الإرشاد (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let relay: GuidanceMailRelay;
  let dispatcher: LifecycleDispatcher;
  let admin = '';
  let adminId = '';
  let trackId = '';
  let packageId = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let mode: LifecycleMode = 'dry-run';
  const sent: { to: string; subject: string; html: string; text: string }[] = [];

  async function assignedStudent(name: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gm.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, account.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...account, ...e };
  }

  const guidanceNotices = (userId: string) =>
    prisma.notification.findMany({ where: { userId, dedupeKey: { startsWith: 'guidance-' } }, orderBy: { createdAt: 'asc' } });
  const mails = (userId: string) => prisma.lifecycleMessage.findMany({ where: { userId, kind: { startsWith: 'guidance_' } }, orderBy: { createdAt: 'asc' } });
  /** يعالج الصندوق حتى يفرغ. */
  const drain = async () => {
    while ((await dispatcher.process()) > 0);
  };
  const notify = (userId: string, key: string, title: string, data: object = {}) =>
    prisma.notification.create({ data: { userId, type: 'SYSTEM', title, message: 'افتح «إرشادي» لترى خطوتك التالية.', dedupeKey: key, data } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gm');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    relay = app.get(GuidanceMailRelay);
    dispatcher = app.get(LifecycleDispatcher);
    const lifecycle = app.get(LifecycleService);
    vi.spyOn(lifecycle, 'mode', 'get').mockImplementation(() => mode);
    // بدء المحرك قبل أي حدث: ما سبقه لا يُرسل بأثر رجعي.
    await lifecycle.launchedAt();

    const codes = await captureOtpCodes(app);
    const adminAccount = await accountAs(http, prisma, codes, 'ADMIN', 'gm-admin@ops.test');
    admin = adminAccount.token;
    adminId = adminAccount.id;
    // بعد رمز دخول المشرف: `captureOtpCodes` يتجسّس على `send` نفسها، وهذا يلتقط ما بعده.
    vi.spyOn(app.get(MailService), 'send').mockImplementation(async (message) => {
      sent.push(message as (typeof sent)[number]);
      return true;
    });
    await setGuidanceEnabled(http, admin, true);
    ({ trackId } = await publishTrack(http, admin, 'gm-backend', ['gm-http', 'gm-sql']));
    packageId = await publishPackage(http, admin, 'gm-pro', 'PRO', 4);
    const m = await seededAccount(app, prisma, 'gm-mentor@ops.test', 'MENTOR', 'هدى مرشدة البريد');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
  }, 300_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('إشعار الطالب رسالة واحدة مهما أُعيد النسخ أو تزامن، وإشعارات المرشد والمشرف لا تُنسخ', async () => {
    const s = await assignedStudent('first');
    const notices = await guidanceNotices(s.id);
    // الدفع والتعيين كتبا إشعارات الطالب في معاملتيهما — وهي المصدر.
    expect(notices.map((n) => n.title)).toEqual(expect.arrayContaining(['تأكّد اشتراكك في إرشاد إترا', 'عُيّن مرشدك في الإرشاد']));
    expect((await guidanceNotices(mentor.id)).length).toBeGreaterThan(0);

    // تأكيد الاشتراك يغطّيه إيصال الدفع الذي يرسله مسار الدفع؛ ما سواه يُنسخ.
    const relayed = notices.filter((n) => !n.dedupeKey!.endsWith(':paid'));
    expect(relayed).toHaveLength(notices.length - 1);
    expect(await relay.run(new Date())).toBe(relayed.length);
    expect(await relay.run(new Date())).toBe(0);
    await Promise.all([relay.run(new Date()), relay.run(new Date())]);
    const queued = await mails(s.id);
    expect(queued.map((m) => m.dedupeKey).sort()).toEqual(relayed.map((n) => `guidance-mail:${n.id}`).sort());
    expect(queued.every((m) => m.kind === 'guidance_update' && m.category === 'SERVICE' && m.status === 'SCHEDULED')).toBe(true);
    const assigned = queued.find((m) => (m.data as { title: string }).title === 'عُيّن مرشدك في الإرشاد')!;
    expect(assigned.data).toMatchObject({ path: '/student/guidance' });
    expect((assigned.data as { message: string }).message).toBe(notices.find((n) => n.title === 'عُيّن مرشدك في الإرشاد')!.message);
    // المرشد والمشرف يعملان من لوحاتهما.
    expect(await mails(mentor.id)).toHaveLength(0);
    expect(await mails(adminId)).toHaveLength(0);

    // وضع المحاكاة: تجتاز فحوص الأهلية ولا يُستدعى المزوّد.
    await drain();
    expect((await mails(s.id)).every((m) => m.status === 'DRY_RUN')).toBe(true);
    // إيصال الدفع خرج من مسار الدفع؛ ولا رسالة إرشاد خرجت في وضع المحاكاة.
    expect(sent.filter((m) => m.subject.startsWith('إرشادك'))).toHaveLength(0);
  });

  it('الإرسال الفعلي: نص الإشعار ورابط داخل المنصة، وخطوة المتابعة اختيارية يوقفها الطالب', async () => {
    mode = 'live';
    const s = await assignedStudent('live');
    await notify(s.id, `guidance-certificate:${s.enrollmentId}:issued`, 'مبروك! صدرت شهادة إتمام ETRA Guidance', { enrollmentId: s.enrollmentId });
    await notify(s.id, `guidance-risk:${s.enrollmentId}:student`, 'خطوتك التالية بانتظارك', { enrollmentId: s.enrollmentId });
    // إشعار ليس من الإرشاد، وإشعار إرشاد أقدم من نافذة النسخ: لا بريد لهما.
    await notify(s.id, `support:${s.id}`, 'ردّ الدعم على تذكرتك');
    const stale = await notify(s.id, `guidance-plan:${s.enrollmentId}:old`, 'خطتك في الإرشاد جاهزة لمراجعتك', { enrollmentId: s.enrollmentId });
    await prisma.notification.update({ where: { id: stale.id }, data: { createdAt: new Date(Date.now() - 3 * HOUR) } });

    // بلا القديم وبلا تأكيد الاشتراك.
    const expected = (await guidanceNotices(s.id)).length - 2;
    expect(await relay.run(new Date())).toBe(expected);
    await drain();
    const rows = await mails(s.id);
    expect(rows).toHaveLength(expected);
    expect(rows.map((m) => [m.kind, m.status, m.lastError])).toEqual(rows.map((m) => [m.kind, 'ACCEPTED', null]));
    expect(rows.filter((m) => m.kind === 'guidance_nudge').map((m) => m.category)).toEqual(['MOTIVATION']);

    const mine = sent.filter((m) => m.to === 'live@gm.test');
    // إيصال الدفع من مسار الدفع، ولا نسخة ثانية عن الحدث نفسه من الإرشاد.
    expect(mine.map((m) => m.subject).filter((subject) => !subject.startsWith('إرشادك'))).toEqual(['تم استلام دفعتك — إترا']);
    expect(mine.some((m) => m.subject.includes('تأكّد اشتراكك'))).toBe(false);
    expect(mine.filter((m) => m.subject.startsWith('إرشادك'))).toHaveLength(expected);
    const certificate = mine.find((m) => m.subject.includes('صدرت شهادة إتمام'))!;
    expect(certificate.subject).toBe('إرشادك — مبروك! صدرت شهادة إتمام ETRA Guidance | إترا');
    expect(certificate.html).toContain(`/student/guidance/${s.enrollmentId}/report`);
    expect(certificate.html).toContain('طالب live');
    expect(certificate.html).not.toContain('إيقاف هذا النوع من الرسائل');
    const nudge = mine.find((m) => m.subject.includes('خطوتك التالية بانتظارك'))!;
    expect(nudge.html).toContain('/email/unsubscribe?token=');
    expect(nudge.html).not.toMatch(/تعثّر|يحتاج انتباهاً|يحتاج تدخّلاً/);
    expect(mine.some((m) => m.subject.includes('الدعم') || m.subject.includes('جاهزة لمراجعتك'))).toBe(false);

    // من أوقف رسائل المتابعة: خطوة المتابعة تُلغى ورسالة الخدمة تصل.
    const quiet = await assignedStudent('quiet');
    await auth(http().patch('/api/lifecycle/preferences'), quiet.token).send({ motivation: false }).expect(200);
    await notify(quiet.id, `guidance-risk:${quiet.enrollmentId}:student`, 'خطوتك التالية بانتظارك', { enrollmentId: quiet.enrollmentId });
    await relay.run(new Date());
    await drain();
    const quietRows = await mails(quiet.id);
    expect(quietRows.find((m) => m.kind === 'guidance_nudge')).toMatchObject({ status: 'CANCELLED', lastError: 'أوقف المستخدم هذا النوع من الرسائل' });
    expect(quietRows.filter((m) => m.kind === 'guidance_update').every((m) => m.status === 'ACCEPTED')).toBe(true);
    expect(sent.some((m) => m.to === 'quiet@gm.test' && m.subject.includes('خطوتك التالية'))).toBe(false);
  });

  it('الحدود: المفتاح المطفأ يوقف النسخ والإرسال، ومحرك الرسائل المطفأ لا يُكتب في صندوقه', async () => {
    mode = 'live';
    const s = await assignedStudent('bounds');
    await relay.run(new Date());
    const waiting = (await mails(s.id)).filter((m) => m.status === 'SCHEDULED');
    expect(waiting.length).toBeGreaterThan(0);
    const before = sent.length;

    await setGuidanceEnabled(http, admin, false);
    try {
      // رسالة جُدولت قبل إطفاء الإرشاد لا تخرج بعده، وإشعار جديد لا يُنسخ.
      await drain();
      expect((await mails(s.id)).every((m) => m.status === 'CANCELLED' && m.lastError === 'إرشاد إترا غير متاح')).toBe(true);
      expect(sent).toHaveLength(before);
      const late = await notify(s.id, `guidance-plan:${s.enrollmentId}:proposed`, 'خطتك في الإرشاد جاهزة لمراجعتك', { enrollmentId: s.enrollmentId });
      await relay.tick();
      expect(await prisma.lifecycleMessage.count({ where: { dedupeKey: `guidance-mail:${late.id}` } })).toBe(0);

      await setGuidanceEnabled(http, admin, true);
      // والمحرك مطفأ: لا شيء يُكتب في الصندوق.
      mode = 'off';
      await relay.tick();
      expect(await relay.run(new Date())).toBe(0);
      expect(await prisma.lifecycleMessage.count({ where: { dedupeKey: `guidance-mail:${late.id}` } })).toBe(0);

      mode = 'live';
      await relay.tick();
      expect(await prisma.lifecycleMessage.count({ where: { dedupeKey: `guidance-mail:${late.id}` } })).toBe(1);
      await drain();
      expect(sent.at(-1)).toMatchObject({ to: 'bounds@gm.test', subject: 'إرشادك — خطتك في الإرشاد جاهزة لمراجعتك | إترا' });
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
