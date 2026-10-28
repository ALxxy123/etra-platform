import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { registerAndVerify, signWebhook, unwrap } from './e2e-setup';

/**
 * مساعدات مشتركة لاختبارات الإرشاد: حساب بدور معيّن، وتفعيل المفتاح، ومسار
 * منشور بمحتوى مكتمل عبر الـAPI نفسه (لا إدراج مباشر يتجاوز الفحوص).
 */

type Http = () => request.Agent;

export const auth = (req: request.Test, token: string) => req.set('Authorization', `Bearer ${token}`);

/** Explicit synthetic operational declarations; production never gets inferred defaults. */
export const MENTOR_REQUIREMENTS = { language: 'ar' as const, levelKey: 'L1' };
export function verifiedMentorEligibility(trackIds: string[], levelKeys = ['L1']) {
  return {
    languages: ['ar' as const],
    tracks: trackIds.map((trackId) => ({ trackId, levelKeys })),
    weeklyMinutes: 600,
    availableUntil: new Date(Date.now() + 30 * 86400_000).toISOString(),
    verificationNote: 'إقرار أهلية وتوفر مصطنع لحساب اختبار محلي',
  };
}

/** يسجّل حساباً ويرقّيه للدور المطلوب ثم يدخل من جديد — الرمز يحمل الدور وقت إصداره. */
export async function accountAs(
  http: Http,
  prisma: PrismaService,
  codes: Map<string, string>,
  role: 'ADMIN' | 'STUDENT' | 'MENTOR',
  email: string,
  fullName = email,
): Promise<{ token: string; id: string }> {
  const password = 'GuidancePass123';
  let token = await registerAndVerify(http, codes, { fullName, email, password });
  const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  if (role !== 'STUDENT') {
    await prisma.user.update({ where: { email }, data: { role } });
    const res = await http().post('/api/auth/login').send({ email, password }).expect(200);
    const direct = unwrap<{ accessToken?: string }>(res.body).accessToken;
    if (direct) {
      token = direct;
    } else {
      const code = codes.get(email);
      if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
      const verified = await http().post('/api/auth/verify-otp').send({ email, code, purpose: 'LOGIN' }).expect(200);
      token = unwrap<{ accessToken: string }>(verified.body).accessToken;
    }
  }
  return { token, id: user.id };
}

/**
 * طالب بلا المرور بمسار التسجيل — لاختبارات تحتاج طلاباً كثيرين: حدّ معدّل
 * التسجيل والدخول (429) حارسٌ صحيح لا نريد تعطيله. الرمز يُوقَّع بـ`TokensService`
 * نفسه فيمرّ بـ`JwtStrategy` الحقيقي (الدور ونسخة الجلسة من القاعدة).
 */
export async function seededStudent(
  app: INestApplication,
  prisma: PrismaService,
  email: string,
  fullName = email,
): Promise<{ token: string; id: string }> {
  return seededAccount(app, prisma, email, 'STUDENT', fullName);
}

/** حساب بأي دور بلا مسار التسجيل — المرشدون الكثيرون في اختبارات المطابقة مثلاً. */
export async function seededAccount(
  app: INestApplication,
  prisma: PrismaService,
  email: string,
  role: 'STUDENT' | 'MENTOR' | 'ADMIN',
  fullName = email,
): Promise<{ token: string; id: string }> {
  const { TokensService } = await import('../src/modules/auth/tokens.service');
  const user = await prisma.user.create({
    data: { email, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
  });
  const token = app.get(TokensService).signAccessToken({
    sub: user.id,
    sessionVersion: user.sessionVersion,
    email: user.email,
    role,
    fullName: user.fullName,
  });
  return { token, id: user.id };
}

export async function setGuidanceEnabled(http: Http, adminToken: string, enabled: boolean) {
  await auth(http().patch('/api/settings/admin'), adminToken).send({ 'guidance.service.enabled': enabled }).expect(200);
}

/** مسار منشور بمهارتين ومستوى ومرحلة وتحدٍّ أساسي — أصغر محتوى يجتاز المراجعة. */
export async function publishTrack(
  http: Http,
  adminToken: string,
  slug: string,
  skillSlugs: [string, string],
  family = 'PROGRAMMING',
  /** أنواع الدليل المقبولة في مرحلة المسار — الافتراضي commit وحده. */
  evidenceTypes: string[] = ['GIT_COMMIT'],
): Promise<{ trackId: string; versionId: string; skillIds: [string, string] }> {
  const skillIds = [] as unknown as [string, string];
  for (const skillSlug of skillSlugs) {
    const res = await auth(http().post('/api/guidance/admin/skills'), adminToken)
      .send({ slug: skillSlug, name: `مهارة ${skillSlug}` })
      .expect(201);
    skillIds.push(unwrap<{ id: string }>(res.body).id);
  }
  const created = await auth(http().post('/api/guidance/admin/tracks'), adminToken)
    .send({ slug, title: `مسار ${slug}`, family })
    .expect(201);
  const { track, versionId } = unwrap<{ track: { id: string }; versionId: string }>(created.body);

  await auth(http().put(`/api/guidance/admin/versions/${versionId}/content`), adminToken)
    .send({
      requirements: ['حاسوب شخصي'],
      levels: [{ key: 'L1', title: 'الأساسيات' }],
      skills: skillIds.map((skillId) => ({ skillId, levelKey: 'L1', targetLevel: 3 })),
      rubrics: [{ key: 'r', title: 'Rubric', passingScore: 70, criteria: [{ title: 'الصحة', weight: 100, isCritical: true }] }],
      milestones: [
        {
          key: 'm1',
          levelKey: 'L1',
          title: 'المرحلة الأولى',
          problem: 'مشكلة عملية واضحة للمرحلة',
          expectedOutput: 'مخرج قابل للتقييم',
          acceptanceCriteria: 'شرط قبول واضح',
          estimatedHours: 10,
          evidenceTypes,
          rubricKey: 'r',
          skillIds,
          challenges: [
            { key: `${slug}-baseline`, title: 'التحدي الأساسي', prompt: 'نص التحدي الأساسي للمسار', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true },
          ],
        },
      ],
    })
    .expect(200);
  for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) {
    await auth(http().post(`/api/guidance/admin/versions/${versionId}/transition`), adminToken)
      .send({ action })
      .expect(200);
  }
  // Public fixtures explicitly open sales; publishing content alone keeps it private.
  await auth(http().put(`/api/guidance/admin/tracks/${track.id}/launch`), adminToken)
    .send({ launchState: 'OPEN', emergencyDisabled: false, reason: 'Synthetic public-route fixture in an isolated test database' })
    .expect(200);
  return { trackId: track.id, versionId, skillIds };
}

/** StreamPay الخارجية وحدها مُحاكاة: رابط دفع ومنتج لكل طلب صادر. يُستدعى قبل إنشاء التطبيق. */
export function stubStreamPay(prefix: string): void {
  let links = 0;
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('/payment_links')) {
      links += 1;
      return Response.json({ id: `${prefix}_${links}`, url: `https://streampay.test/s/${prefix}_${links}` });
    }
    if (url.includes('/products')) return Response.json({ id: `prod_${prefix}_${links}` });
    return Response.json({});
  });
}

/** باقة منشورة عبر الـAPI نفسه (الفحوص كما في الإنتاج). */
export async function publishPackage(
  http: Http,
  adminToken: string,
  slug: string,
  tier: 'BASIC' | 'PRO' | 'ULTIMATE',
  sessions: number,
  price = 349,
  /** استحقاقات إضافية فوق الجلسات — دورات إعادة تسليم المشروع والدفاع مثلاً. */
  extra: { key: string; value: number }[] = [],
): Promise<string> {
  const pkg = unwrap<{ id: string }>(
    (await auth(http().post('/api/guidance/admin/packages'), adminToken).send({ slug, name: slug, tier }).expect(201)).body,
  );
  const draft = unwrap<{ id: string }>(
    (await auth(http().post(`/api/guidance/admin/packages/${pkg.id}/versions`), adminToken).expect(201)).body,
  );
  await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), adminToken)
    .send({
      price,
      durationWeeks: 4,
      billingModel: 'MONTHLY',
      summary: 'باقة اختبار بمحتوى كافٍ',
      outcome: 'مخرج اختبار',
      entitlements: [{ key: 'mentor.sessions.total', value: sessions }, ...extra],
    })
    .expect(200);
  await auth(http().post(`/api/guidance/admin/package-versions/${draft.id}/publish`), adminToken).expect(200);
  return pkg.id;
}

/** اشتراك مدفوع: بدء الدفع ثم webhook موقّع بخطّ التسوية الحقيقي. */
export async function paidEnrollment(
  http: Http,
  prisma: PrismaService,
  studentToken: string,
  packageId: string,
  trackId: string,
): Promise<{ enrollmentId: string; paymentId: string }> {
  const res = await auth(http().post('/api/guidance/enrollments/checkout'), studentToken)
    .send({ packageId, trackId, checkoutKey: randomUUID() })
    .expect(201);
  const checkout = unwrap<{ enrollmentId: string; paymentId: string }>(res.body);
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: checkout.paymentId } });
  const body = JSON.stringify({
    event_type: 'PAYMENT_SUCCEEDED',
    data: {
      payment: { id: payment.moyasarPaymentId, amount: Number(payment.amount) },
      currency: 'SAR',
      metadata: { paymentId: payment.id },
    },
  });
  await http()
    .post('/api/payments/webhook')
    .set('x-webhook-signature', signWebhook(body))
    .set('Content-Type', 'application/json')
    .send(body)
    .expect(200);
  return checkout;
}
