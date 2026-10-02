import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import { accountAs, auth, publishTrack, setGuidanceEnabled } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * التقييم الذكي والتقرير المجاني على قاعدة وتطبيق حقيقيين.
 *
 * ما لا تثبته الوحدة: الفهرس الجزئي «محاولة جارية واحدة» تحت طلبات متزامنة،
 * وأن ما يصل المتصفح لا يحمل الإجابات الصحيحة، وحدود الملكية (AC-04)،
 * والاستئناف بعد الخروج (AC-01)، ولقطة الأسئلة التي لا يغيّرها تعديل البنك.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

type View = {
  id: string;
  stage: 'EXPLORATION' | 'SKILLS';
  status: string;
  questions: { id: string; skillName: string | null; options: { key: string; text: string }[] }[];
  answers: Record<string, string>;
  resumeIndex: number;
  progress: { answered: number; total: number };
  recommendation: { slug: string; title: string }[];
};

describeE2E('التقييم الذكي والتقرير المجاني (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let studentA = '';
  let studentB = '';
  let studentC = '';
  let skills: [string, string];
  let attemptA = '';
  let firstQuestionId = '';

  const intake = { goal: 'أريد بناء خدمات خلفية احترافية وقابلة للاختبار', background: 'STUDENT', weeklyHours: 5 };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'ga-admin@ops.test', 'أدمن التقييم')).token;
    studentA = (await accountAs(http, prisma, codes, 'STUDENT', 'ga-a@ops.test')).token;
    studentB = (await accountAs(http, prisma, codes, 'STUDENT', 'ga-b@ops.test')).token;
    studentC = (await accountAs(http, prisma, codes, 'STUDENT', 'ga-c@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ skillIds: skills } = await publishTrack(http, admin, 'backend', ['http', 'api']));
    await publishTrack(http, admin, 'data', ['sql', 'python']);
  }, 240_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  describe('بنك الأسئلة (أدمن)', () => {
    it('يرفض سؤال معرفة بلا خيار صحيح واحد بالضبط ⇒ 400', async () => {
      await auth(http().post('/api/guidance/admin/questions'), admin)
        .send({ kind: 'KNOWLEDGE', skillId: skills[0], difficulty: 1, variantGroup: 'bad', prompt: 'سؤال بلا إجابة صحيحة', options: [{ key: 'a', text: 'أ', correct: false }, { key: 'b', text: 'ب', correct: false }] })
        .expect(400);
    });

    it('ينشئ أسئلة معرفة وسيناريو واستكشاف', async () => {
      for (const skillId of skills) {
        await auth(http().post('/api/guidance/admin/questions'), admin)
          .send({ kind: 'KNOWLEDGE', skillId, difficulty: 2, variantGroup: `k-${skillId.slice(0, 4)}`, prompt: 'ما رمز الاستجابة المناسب لإنشاء مورد؟', options: [{ key: 'a', text: '201', correct: true }, { key: 'b', text: '200', correct: false }] })
          .expect(201);
        await auth(http().post('/api/guidance/admin/questions'), admin)
          .send({ kind: 'SCENARIO', skillId, difficulty: 3, variantGroup: `s-${skillId.slice(0, 4)}`, prompt: 'طلبان متزامنان للمورد نفسه — ماذا تفعل؟', options: [{ key: 'best', text: 'قيد فريد في القاعدة', score: 1 }, { key: 'meh', text: 'فحص في التطبيق', score: 0.3 }] })
          .expect(201);
      }
      await auth(http().post('/api/guidance/admin/questions'), admin)
        .send({ kind: 'EXPLORATION', variantGroup: 'interest', prompt: 'أي عمل يشدّك أكثر في يومك؟', options: [{ key: 'build', text: 'بناء خدمات', trackWeights: { backend: 2 } }, { key: 'analyze', text: 'تحليل أرقام', trackWeights: { data: 3 } }] })
        .expect(201);
    });

    it('الطالب لا يبلغ البنك ⇒ 403', async () => {
      await auth(http().get('/api/guidance/admin/questions'), studentA).expect(403);
    });
  });

  describe('محاولة بمسار مختار', () => {
    it('تبدأ من المهارات، وما يصل المتصفح بلا صحة ولا درجات ولا أوزان', async () => {
      const res = await auth(http().post('/api/guidance/assessment-attempts'), studentA)
        .send({ ...intake, trackSlug: 'backend' })
        .expect(201);
      const view = unwrap<View>(res.body);
      attemptA = view.id;
      firstQuestionId = view.questions[0]!.id;
      expect(view).toMatchObject({ stage: 'SKILLS', status: 'IN_PROGRESS', resumeIndex: 0, progress: { answered: 0, total: 4 } });
      expect(JSON.stringify(res.body)).not.toMatch(/"correct"|"score"|trackWeights|variantGroup/);
    });

    it('محاولة ثانية وهي جارية ⇒ 409 بمعرّف الجارية', async () => {
      const res = await auth(http().post('/api/guidance/assessment-attempts'), studentA)
        .send({ ...intake, trackSlug: 'backend' })
        .expect(409);
      expect(JSON.stringify(res.body)).toContain(attemptA);
    });

    it('طلبان متزامنان لبدء التقييم: ينجح واحد فقط (الفهرس الجزئي)', async () => {
      const results = await Promise.all(
        [0, 1].map(() =>
          auth(http().post('/api/guidance/assessment-attempts'), studentB).send({ ...intake, trackSlug: 'backend' }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.guidanceAssessmentAttempt.count({ where: { user: { email: 'ga-b@ops.test' }, status: 'IN_PROGRESS' } })).toBe(1);
    });

    it('الاستئناف بعد الخروج (AC-01): موضع أول سؤال بلا إجابة والإجابة محفوظة', async () => {
      const view = unwrap<View>(
        (await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}`), studentA).expect(200)).body,
      );
      const optionKey = view.questions[0]!.options[0]!.key;
      await auth(http().put(`/api/guidance/assessment-attempts/${attemptA}/answers`), studentA)
        .send({ questionId: firstQuestionId, optionKey })
        .expect(200);
      const resumed = unwrap<View>((await auth(http().get('/api/guidance/assessment-attempts/current'), studentA).expect(200)).body);
      expect(resumed).toMatchObject({ id: attemptA, resumeIndex: 1, answers: { [firstQuestionId]: optionKey } });
    });

    it('طالب آخر لا يرى ولا يجيب ولا يكمل محاولة غيره ⇒ 404 (AC-04)', async () => {
      await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}`), studentB).expect(404);
      await auth(http().put(`/api/guidance/assessment-attempts/${attemptA}/answers`), studentB)
        .send({ questionId: firstQuestionId, optionKey: 'a' })
        .expect(404);
      await auth(http().post(`/api/guidance/assessment-attempts/${attemptA}/complete`), studentB).expect(404);
      await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}/result`), studentB).expect(404);
    });

    it('خيار غير موجود ⇒ 422', async () => {
      await auth(http().put(`/api/guidance/assessment-attempts/${attemptA}/answers`), studentA)
        .send({ questionId: firstQuestionId, optionKey: 'zzz' })
        .expect(422);
    });

    it('السؤال المعروض في محاولة لا يُعدَّل ⇒ 409، والأرشفة لا تمسّ لقطة المحاولة', async () => {
      await auth(http().put(`/api/guidance/admin/questions/${firstQuestionId}`), admin)
        .send({ kind: 'KNOWLEDGE', skillId: skills[0], difficulty: 2, variantGroup: 'x', prompt: 'سؤال معدّل بأثر رجعي', options: [{ key: 'a', text: 'أ', correct: true }, { key: 'b', text: 'ب', correct: false }] })
        .expect(409);
      await auth(http().post(`/api/guidance/admin/questions/${firstQuestionId}/archive`), admin)
        .send({ reason: 'استبدال بصياغة أوضح' })
        .expect(204);
      const view = unwrap<View>((await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}`), studentA).expect(200)).body);
      expect(view.questions.map((q) => q.id)).toContain(firstQuestionId);
    });

    it('الإكمال يصدر التقرير مرة واحدة، وغير المُجاب «غير مقاس»، والثاني 409', async () => {
      const res = await auth(http().post(`/api/guidance/assessment-attempts/${attemptA}/complete`), studentA).expect(200);
      const report = unwrap<{ skills: { name: string; status: string }[]; brief: { unmeasured: string[]; requirements: string[]; duration: { minWeeks: number } } }>(res.body);
      expect(report.skills.some((s) => s.status === 'MEASURED')).toBe(true);
      expect(report.skills.some((s) => s.status === 'UNMEASURED')).toBe(true);
      expect(report.brief.requirements).toEqual(['حاسوب شخصي']);
      expect(report.brief.duration.minWeeks).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toMatch(/"correct"|trackWeights/);
      await auth(http().post(`/api/guidance/assessment-attempts/${attemptA}/complete`), studentA).expect(409);
      expect(await prisma.guidanceAssessmentResult.count({ where: { attemptId: attemptA } })).toBe(1);
    });

    it('التقرير متاح لصاحبه بعد الإكمال', async () => {
      await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}/result`), studentA).expect(200);
    });
  });

  describe('مسار «لا أعرف»', () => {
    let attemptC = '';

    it('يبدأ بالاستكشاف ثم يوصي بمسار قابل للتغيير', async () => {
      const view = unwrap<View>(
        (await auth(http().post('/api/guidance/assessment-attempts'), studentC).send(intake).expect(201)).body,
      );
      attemptC = view.id;
      expect(view.stage).toBe('EXPLORATION');
      await auth(http().put(`/api/guidance/assessment-attempts/${attemptC}/answers`), studentC)
        .send({ questionId: view.questions[0]!.id, optionKey: 'analyze' })
        .expect(200);
      const withRec = unwrap<View>((await auth(http().get(`/api/guidance/assessment-attempts/${attemptC}`), studentC).expect(200)).body);
      expect(withRec.recommendation[0]).toMatchObject({ slug: 'data' });

      const chosen = unwrap<View>(
        (await auth(http().post(`/api/guidance/assessment-attempts/${attemptC}/choose-track`), studentC).send({ trackSlug: 'backend' }).expect(200)).body,
      );
      expect(chosen.stage).toBe('SKILLS');
      const row = await prisma.guidanceAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptC } });
      expect(row.recommendedTrackId).not.toBeNull();
    });

    it('إجابات الاستكشاف لا تُعدَّل بعد انتهاء مرحلتها ⇒ 409', async () => {
      const row = await prisma.guidanceAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptC } });
      const explorationId = (row.questions as { id: string; stage: string }[]).find((q) => q.stage === 'EXPLORATION')!.id;
      await auth(http().put(`/api/guidance/assessment-attempts/${attemptC}/answers`), studentC)
        .send({ questionId: explorationId, optionKey: 'build' })
        .expect(409);
    });
  });

  describe('الحدود والمفتاح', () => {
    it('حدّ التقييمات المكتملة خلال ٣٠ يوماً ⇒ 429', async () => {
      await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.assessment.maxPer30Days': 1 }).expect(200);
      await auth(http().post('/api/guidance/assessment-attempts'), studentA).send({ ...intake, trackSlug: 'backend' }).expect(429);
    });

    it('المفتاح المطفأ ⇒ 404 للطالب حتى على تقريره', async () => {
      await setGuidanceEnabled(http, admin, false);
      await auth(http().get(`/api/guidance/assessment-attempts/${attemptA}/result`), studentA).expect(404);
      await auth(http().get('/api/guidance/assessment-attempts/current'), studentA).expect(404);
    });
  });
});
