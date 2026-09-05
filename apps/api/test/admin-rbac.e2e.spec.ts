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
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * صلاحيات الإدارة — بند «اختبار كامل لصلاحيات الإدارة» في قائمة الإطلاق.
 *
 * ### لماذا يُبنى المسح من الموجّه لا من قائمة مكتوبة
 *
 * قائمة مسارات مكتوبة يدوياً تتقادم بصمت: يُضاف مسار `admin/` جديد ولا يُضاف
 * إلى القائمة، فيبقى بلا اختبار صلاحية إلى الأبد. هنا تُقرأ المسارات من
 * موجّه Nest نفسه وقت التشغيل، فكل مسار إداري جديد يدخل الاختبار تلقائياً
 * يوم يُكتب.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

/** مسارات إدارية مستثناة بسبب أثر جانبي حقيقي لا يجوز في اختبار. */
const SKIP = new Set<string>([]);

describeE2E('صلاحيات الإدارة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let studentToken: string;
  /** كل مسارات `admin/` المسجّلة فعلاً في التطبيق. */
  let adminRoutes: { method: string; path: string }[] = [];

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const codes = await captureOtpCodes(app);
    studentToken = await registerAndVerify(http, codes, {
      fullName: 'طالب عادي',
      email: 'rbac-student@ops.test',
      password: 'RbacPass123',
    });

    // قراءة جدول المسارات من express تحت Nest.
    const server = app.getHttpAdapter().getInstance() as {
      _router?: { stack: unknown[] };
      router?: { stack: unknown[] };
    };
    const stack = (server.router ?? server._router)?.stack ?? [];
    for (const layer of stack as {
      route?: { path: string; methods: Record<string, boolean> };
    }[]) {
      if (!layer.route) continue;
      const path = layer.route.path;
      if (!path.includes('/admin')) continue;
      for (const [method, on] of Object.entries(layer.route.methods)) {
        if (on) adminRoutes.push({ method: method.toUpperCase(), path });
      }
    }
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  it('عُثر على مسارات إدارية للفحص', () => {
    // بلا هذا الفحص يمرّ الملف كلّه صامتاً لو تغيّرت بنية الموجّه في نسخة
    // أحدث من express — فيصير المسح على قائمة فارغة ويبدو ناجحاً.
    // الحدّ ٣٠ لا ٥: المنصة فيها عشرات المسارات الإدارية، وعدد ضئيل يعني
    // أن القراءة التقطت جزءاً منها فقط.
    console.log(`[rbac] مُسِح ${adminRoutes.length} مساراً إدارياً`);
    expect(adminRoutes.length).toBeGreaterThan(30);

    // ومن بينها مسارات الميزتين الجديدتين تحديداً
    const paths = adminRoutes.map((r) => r.path);
    expect(paths.some((p) => p.includes('/badges/admin'))).toBe(true);
    expect(paths.some((p) => p.includes('/student-verification/admin'))).toBe(
      true,
    );
  });

  it('⛔ لا مسار إداري يُستجاب لطالب مصادَق', async () => {
    const leaks: string[] = [];

    for (const route of adminRoutes) {
      if (SKIP.has(`${route.method} ${route.path}`)) continue;

      // معرّفات صالحة الشكل: نريد أن يوقفنا الحارس لا `ParseUUIDPipe`.
      const url = route.path
        .replace(/:[A-Za-z]+Id/g, '00000000-0000-4000-8000-000000000000')
        .replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000');

      const res = await http()
        [route.method.toLowerCase() as 'get'](url)
        .set({ Authorization: `Bearer ${studentToken}` })
        .send({});

      // ٤٠٣ هو المتوقَّع. و٤٠٤/٤٠٠ مقبولان **فقط** إن سبقهما الحارس — لكن
      // ٢٠٠/٢٠١ تعني تسريباً مهما كان المسار.
      if (res.status < 300) {
        leaks.push(`${route.method} ${route.path} → ${res.status}`);
      }
    }

    expect(leaks).toEqual([]);
  });

  it('لا مسار إداري يُستجاب لطلب بلا مصادقة', async () => {
    const leaks: string[] = [];

    for (const route of adminRoutes) {
      if (SKIP.has(`${route.method} ${route.path}`)) continue;
      const url = route.path.replace(
        /:[A-Za-z]+/g,
        '00000000-0000-4000-8000-000000000000',
      );
      const res = await http()
        [route.method.toLowerCase() as 'get'](url)
        .send({});
      if (res.status < 300) {
        leaks.push(`${route.method} ${route.path} → ${res.status}`);
      }
    }

    expect(leaks).toEqual([]);
  });

  it('الأدمن يبلغ ما يُمنع منه الطالب', async () => {
    // الجانب الآخر من الحارس: منعُ الجميع ليس نجاحاً.
    await prisma.user.update({
      where: { email: 'rbac-student@ops.test' },
      data: { role: 'ADMIN' },
    });

    const codes = await captureOtpCodes(app);
    const adminToken = await registerAndVerify(http, codes, {
      fullName: 'مشرف',
      email: 'rbac-admin@ops.test',
      password: 'RbacPass123',
    });
    await prisma.user.update({
      where: { email: 'rbac-admin@ops.test' },
      data: { role: 'ADMIN' },
    });

    // رمز الجلسة يحمل الدور وقت إصداره، فنعيد تسجيل الدخول بعد الترقية.
    const login = await http()
      .post('/api/auth/login')
      .send({ email: 'rbac-admin@ops.test', password: 'RbacPass123' });

    const token =
      (login.body as { data?: { accessToken?: string } }).data?.accessToken ??
      adminToken;

    await http()
      .get('/api/badges/admin')
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);

    await http()
      .get('/api/student-verification/admin/requests')
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
  });

  /**
   * الجانب الثالث من الحارس: دور المالية يبلغ المال ولا يبلغ سواه. المسح
   * أعلاه يثبت أن الطالب ممنوع من كل شيء، وهذا يثبت أن المنع ليس شاملاً —
   * وأنه لم يُفتح أكثر ممّا يجب.
   */
  it('المالية تبلغ مسارات القراءة المالية ولا تبلغ سواها', async () => {
    const codes = await captureOtpCodes(app);
    const token = await registerAndVerify(http, codes, {
      fullName: 'محاسب',
      email: 'rbac-finance@ops.test',
      password: 'RbacPass123',
    });
    await prisma.user.update({
      where: { email: 'rbac-finance@ops.test' },
      data: { role: 'FINANCE' },
    });

    // الرمز أُصدر قبل الترقية ويُستعمل بعدها عمداً: `JwtStrategy.validate`
    // يقرأ الدور من القاعدة في كل طلب، فترقية موظّف تسري فوراً بلا إعادة دخول.
    const auth = { Authorization: `Bearer ${token}` };

    const blocked: string[] = [];
    for (const path of [
      '/api/payments/admin/summary',
      '/api/payments/admin',
      '/api/invoices/admin',
      '/api/subscriptions/admin',
      '/api/reports/admin/overview',
    ]) {
      const res = await http().get(path).set(auth);
      if (res.status >= 300) blocked.push(`${path} → ${res.status}`);
    }
    expect(blocked, 'مسارات مالية حُجبت عن المالية').toEqual([]);

    const leaked: string[] = [];
    for (const path of [
      '/api/users',
      '/api/badges/admin',
      '/api/student-verification/admin/requests',
      '/api/coupons/admin',
    ]) {
      const res = await http().get(path).set(auth);
      if (res.status < 300) leaked.push(`${path} → ${res.status}`);
    }
    expect(leaked, 'مسارات غير مالية تسرّبت للمالية').toEqual([]);
  });
});
