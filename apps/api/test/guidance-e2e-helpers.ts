import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { registerAndVerify, unwrap } from './e2e-setup';

/**
 * مساعدات مشتركة لاختبارات الإرشاد: حساب بدور معيّن، وتفعيل المفتاح، ومسار
 * منشور بمحتوى مكتمل عبر الـAPI نفسه (لا إدراج مباشر يتجاوز الفحوص).
 */

type Http = () => request.Agent;

export const auth = (req: request.Test, token: string) => req.set('Authorization', `Bearer ${token}`);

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
  const { TokensService } = await import('../src/modules/auth/tokens.service');
  const user = await prisma.user.create({
    data: { email, fullName, role: 'STUDENT', status: 'ACTIVE', emailVerifiedAt: new Date() },
  });
  const token = app.get(TokensService).signAccessToken({
    sub: user.id,
    sessionVersion: user.sessionVersion,
    email: user.email,
    role: 'STUDENT',
    fullName: user.fullName,
  });
  return { token, id: user.id };
}

export async function setGuidanceEnabled(http: Http, adminToken: string, enabled: boolean) {
  await auth(http().patch('/api/settings/admin'), adminToken).send({ 'guidance.enabled': enabled }).expect(200);
}

/** مسار منشور بمهارتين ومستوى ومرحلة وتحدٍّ أساسي — أصغر محتوى يجتاز المراجعة. */
export async function publishTrack(
  http: Http,
  adminToken: string,
  slug: string,
  skillSlugs: [string, string],
  family = 'PROGRAMMING',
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
          evidenceTypes: ['GIT_COMMIT'],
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
  return { trackId: track.id, versionId, skillIds };
}
