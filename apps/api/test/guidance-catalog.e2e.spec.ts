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
 * كتالوج «إرشاد إترا» على قاعدة وتطبيق حقيقيين.
 *
 * ما لا تثبته اختبارات الوحدة: أن مفتاح الإيقاف يسبق المصادقة فعلاً (404 لا
 * 401/403، وللأدمن أيضاً)، وأن مستند المحتوى يُكتب ويُقرأ كما هو عبر كل
 * الجداول، وأن الفهارس الجزئية وأقفال الصفوف تصمد أمام طلبات متزامنة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('كتالوج الإرشاد (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let adminToken = '';
  let studentToken = '';
  const skillIds: Record<string, string> = {};
  let trackId = '';
  let v1 = '';

  const auth = (req: request.Test, token: string) => req.set('Authorization', `Bearer ${token}`);

  /**
   * دخول بعد الترقية إلى أدمن — رمز الجلسة يحمل الدور وقت إصداره. الدخول بعد
   * تحقق حديث يُصدر الرمز مباشرة، وإلا فبتحدّي رمز البريد.
   */
  async function login(email: string, password: string, codes: Map<string, string>) {
    const res = await http().post('/api/auth/login').send({ email, password }).expect(200);
    const direct = unwrap<{ accessToken?: string }>(res.body).accessToken;
    if (direct) return direct;
    const code = codes.get(email);
    if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
    const verified = await http()
      .post('/api/auth/verify-otp')
      .send({ email, code, purpose: 'LOGIN' })
      .expect(200);
    return unwrap<{ accessToken: string }>(verified.body).accessToken;
  }

  function content() {
    return {
      changeNote: 'الإصدار الأول',
      requirements: ['حاسوب بذاكرة ٨ جيجابايت', 'معرفة أساسية بلغة برمجة'],
      levels: [{ key: 'L1', title: 'أساسيات الخادم' }],
      skills: [
        { skillId: skillIds.http, levelKey: 'L1', targetLevel: 3 },
        { skillId: skillIds.api, levelKey: 'L1', targetLevel: 3 },
      ],
      prerequisites: [{ skillId: skillIds.api, requiresSkillId: skillIds.http }],
      rubrics: [
        {
          key: 'code',
          title: 'Rubric المشروع البرمجي',
          passingScore: 70,
          criteria: [
            { title: 'صحة الوظائف', weight: 35, isCritical: true },
            { title: 'التصميم', weight: 20, isCritical: false },
            { title: 'الاختبارات', weight: 20, isCritical: false },
            { title: 'الأمان', weight: 15, isCritical: false },
            { title: 'التوثيق والعرض', weight: 10, isCritical: false },
          ],
        },
      ],
      milestones: [
        {
          key: 'booking-api',
          levelKey: 'L1',
          title: 'بناء API حجز',
          problem: 'منع الحجز المزدوج لمورد واحد',
          expectedOutput: 'API موثّق',
          concept: 'المعاملات والقيود الفريدة',
          acceptanceCriteria: 'لا يُنشأ حجزان للمورد نفسه',
          mentorInsight: 'سرّ داخلي: لا يظهر للزائر',
          estimatedHours: 6,
          evidenceTypes: ['GIT_COMMIT'],
          rubricKey: 'code',
          isRequired: true,
          skillIds: [skillIds.http, skillIds.api],
          resources: [{ title: 'توثيق', url: 'https://example.test/docs' }],
          challenges: [
            {
              key: 'baseline',
              title: 'التحدي الأساسي',
              prompt: 'ابنِ مساراً يعيد قائمة الحجوزات مع اختبار واحد',
              evidenceTypes: ['GIT_COMMIT'],
              rubricKey: 'code',
              isBaseline: true,
            },
          ],
        },
      ],
    };
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const codes = await captureOtpCodes(app);
    studentToken = await registerAndVerify(http, codes, {
      fullName: 'طالب الإرشاد',
      email: 'guidance-student@ops.test',
      password: 'GuidancePass123',
    });
    await registerAndVerify(http, codes, {
      fullName: 'أدمن الإرشاد',
      email: 'guidance-admin@ops.test',
      password: 'GuidancePass123',
    });
    await prisma.user.update({
      where: { email: 'guidance-admin@ops.test' },
      data: { role: 'ADMIN' },
    });
    adminToken = await login('guidance-admin@ops.test', 'GuidancePass123', codes);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  // ══════════════════════════ مفتاح الإيقاف ══════════════════════════

  describe('المفتاح مطفأ (الافتراضي)', () => {
    it('الإتاحة false', async () => {
      const res = await http().get('/api/guidance-availability').expect(200);
      expect(unwrap(res.body)).toEqual({ available: false });
    });

    it('404 للأدمن على مسار إداري — لا 200 ولا 403', async () => {
      await auth(http().get('/api/guidance/admin/tracks'), adminToken).expect(404);
    });

    it('404 للزائر بلا مصادقة — لا 401 يكشف وجود المسار', async () => {
      await http().get('/api/guidance/admin/tracks').expect(404);
      await http().get('/api/guidance/tracks').expect(404);
    });
  });

  describe('تفعيل المفتاح', () => {
    it('الأدمن يفعّله من الإعدادات فتصبح الإتاحة true', async () => {
      await auth(http().patch('/api/settings/admin'), adminToken)
        .send({ 'guidance.service.enabled': true })
        .expect(200);
      const res = await http().get('/api/guidance-availability').expect(200);
      expect(unwrap(res.body)).toEqual({ available: false });
      const adminAvailability = await auth(http().get('/api/guidance-availability'), adminToken).expect(200);
      expect(unwrap(adminAvailability.body)).toEqual({ available: true });
    });

    it('الطالب لا يبلغ الإدارة (403)، والزائر يحتاج مصادقة (401)', async () => {
      await auth(http().get('/api/guidance/admin/tracks'), studentToken).expect(404);
      await http().get('/api/guidance/admin/tracks').expect(401);
    });
  });

  // ══════════════════════════ الكتالوج ══════════════════════════

  describe('المهارات والمسار', () => {
    it('إنشاء المهارات', async () => {
      for (const [slug, name] of [['http', 'HTTP'], ['api', 'تصميم API'], ['db', 'قواعد البيانات']]) {
        const res = await auth(http().post('/api/guidance/admin/skills'), adminToken)
          .send({ slug, name })
          .expect(201);
        skillIds[slug!] = unwrap<{ id: string }>(res.body).id;
      }
    });

    it('إنشاء مسار يُنشئ الإصدار ١ مسودة', async () => {
      const res = await auth(http().post('/api/guidance/admin/tracks'), adminToken)
        .send({ slug: 'backend', title: 'تطوير Backend للويب', family: 'PROGRAMMING' })
        .expect(201);
      const body = unwrap<{ track: { id: string; versions: { status: string }[] }; versionId: string }>(res.body);
      trackId = body.track.id;
      v1 = body.versionId;
      expect(body.track.versions).toEqual([expect.objectContaining({ version: 1, status: 'DRAFT' })]);
    });

    it('slug مكرّر ⇒ 409', async () => {
      await auth(http().post('/api/guidance/admin/tracks'), adminToken)
        .send({ slug: 'backend', title: 'نسخة', family: 'PROGRAMMING' })
        .expect(409);
    });

    it('الإرسال بمحتوى فارغ ⇒ 422 بقائمة ما ينقص', async () => {
      const res = await auth(http().post(`/api/guidance/admin/versions/${v1}/transition`), adminToken)
        .send({ action: 'SUBMIT' })
        .expect(422);
      expect(JSON.stringify(res.body)).toContain('أضف مستوى واحداً على الأقل');
    });

    it('الحفظ ثم القراءة يعيدان المستند نفسه عبر كل الجداول', async () => {
      const saved = await auth(http().put(`/api/guidance/admin/versions/${v1}/content`), adminToken)
        .send(content())
        .expect(200);
      const version = unwrap<{ content: ReturnType<typeof content>; reviewIssues: string[] }>(saved.body);
      expect(version.reviewIssues).toEqual([]);
      expect(version.content).toEqual(content());
    });

    it('مرجع لمهارة غير موجودة ⇒ 422 ولا يُمسّ المحتوى المحفوظ', async () => {
      const broken = content();
      broken.milestones[0]!.skillIds.push('00000000-0000-4000-8000-00000000dead');
      await auth(http().put(`/api/guidance/admin/versions/${v1}/content`), adminToken)
        .send(broken)
        .expect(422);
      const res = await auth(http().get(`/api/guidance/admin/versions/${v1}`), adminToken).expect(200);
      expect(unwrap<{ content: unknown }>(res.body).content).toEqual(content());
    });
  });

  describe('دورة المراجعة والنشر', () => {
    it('إرسال ⇒ اعتماد ⇒ نشر', async () => {
      for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) {
        await auth(http().post(`/api/guidance/admin/versions/${v1}/transition`), adminToken)
          .send({ action })
          .expect(200);
      }
      const row = await prisma.guidanceTrackVersion.findUniqueOrThrow({ where: { id: v1 } });
      expect(row.status).toBe('PUBLISHED');
      expect(row.publishedAt).not.toBeNull();
      await http().get('/api/guidance/tracks').expect(404);
      await auth(http().put(`/api/guidance/admin/tracks/${row.trackId}/launch`), adminToken)
        .send({ launchState: 'OPEN', emergencyDisabled: false, reason: 'اختبار إطلاق مستقل عن نشر نسخة المحتوى' }).expect(200);
    });

    it('المنشور لا يُحرَّر ⇒ 409 (AC-05)', async () => {
      await auth(http().put(`/api/guidance/admin/versions/${v1}/content`), adminToken)
        .send(content())
        .expect(409);
    });

    it('العرض العام يظهر المخطّط بلا خبرة المرشد ولا نصوص التعلّم', async () => {
      const list = await http().get('/api/guidance/tracks').expect(200);
      expect(unwrap<{ slug: string }[]>(list.body).map((t) => t.slug)).toEqual(['backend']);
      const res = await http().get('/api/guidance/tracks/backend').expect(200);
      const raw = JSON.stringify(res.body);
      expect(raw).toContain('بناء API حجز');
      expect(raw).not.toContain('سرّ داخلي');
      expect(raw).not.toContain('المعاملات والقيود الفريدة');
      expect(raw).not.toContain('التحدي الأساسي');
    });

    it('إصدار ثانٍ ينسخ المحتوى، ولا ثالث وهو مفتوح', async () => {
      const res = await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), adminToken).expect(201);
      const v2 = unwrap<{ id: string; version: number; content: { milestones: unknown[] } }>(res.body);
      expect(v2.version).toBe(2);
      expect(v2.content.milestones).toHaveLength(1);
      await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), adminToken).expect(409);
    });

    it('إرسالان متزامنان للإصدار نفسه: ينجح واحد ويُرفض الآخر بـ409', async () => {
      const track = await prisma.guidanceTrackVersion.findFirstOrThrow({
        where: { trackId, version: 2 },
      });
      const results = await Promise.all(
        [0, 1].map(() =>
          auth(http().post(`/api/guidance/admin/versions/${track.id}/transition`), adminToken).send({
            action: 'SUBMIT',
          }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('نشر الثاني يُوقف الأول — منشور واحد دائماً', async () => {
      const v2 = await prisma.guidanceTrackVersion.findFirstOrThrow({ where: { trackId, version: 2 } });
      for (const action of ['APPROVE', 'PUBLISH']) {
        await auth(http().post(`/api/guidance/admin/versions/${v2.id}/transition`), adminToken)
          .send({ action })
          .expect(200);
      }
      const rows = await prisma.guidanceTrackVersion.findMany({
        where: { trackId },
        orderBy: { version: 'asc' },
      });
      expect(rows.map((r) => r.status)).toEqual(['DEPRECATED', 'PUBLISHED']);
    });

    it('المهارة المستعملة لا تُؤرشف، وغير المستعملة تُؤرشف بسبب', async () => {
      await auth(http().post(`/api/guidance/admin/skills/${skillIds.http}/archive`), adminToken)
        .send({ reason: 'تجربة' })
        .expect(409);
      await auth(http().post(`/api/guidance/admin/skills/${skillIds.db}/archive`), adminToken)
        .send({ reason: 'غير مستعملة' })
        .expect(204);
    });

    it('سجلّ التدقيق يحمل كل خطوة بفاعلها', async () => {
      const res = await auth(
        http().get(`/api/guidance/admin/audit?entityType=track_version&entityId=${v1}`),
        adminToken,
      ).expect(200);
      const actions = unwrap<{ action: string; actor: { fullName: string } }[]>(res.body);
      expect(actions.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          'catalog.version.save',
          'catalog.version.submit',
          'catalog.version.approve',
          'catalog.version.publish',
        ]),
      );
      expect(actions.every((a) => a.actor.fullName === 'أدمن الإرشاد')).toBe(true);
    });
  });

  describe('إطفاء المفتاح من جديد', () => {
    it('كل مسارات الإرشاد تعود 404 للأدمن فوراً', async () => {
      await auth(http().patch('/api/settings/admin'), adminToken)
        .send({ 'guidance.service.enabled': false })
        .expect(200);
      await auth(http().get('/api/guidance/admin/tracks'), adminToken).expect(404);
      await http().get('/api/guidance/tracks/backend').expect(404);
    });
  });
});
