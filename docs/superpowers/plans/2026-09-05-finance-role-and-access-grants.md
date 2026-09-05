# دور المالية والمقاعد الممنوحة — خطة التنفيذ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** دور `FINANCE` يراقب المال ويسجّل التحويلات البنكية، ودفتر «مقاعد ممنوحة» يمكّن الأدمن من فتح معسكر مدفوع لفائز مسابقة بلا تلويث الإيرادات.

**Architecture:** الدور يُبنى على نظام الصلاحيات القائم (`ROLE_PERMISSIONS` + `RolesGuard`) باستبدال `@Roles(ADMIN)` بـ`@Permissions(...)` في أربعة ملفات مالية فقط. والتحويل البنكي يركب خطّ التسوية القائم `settlePaymentLocked` بلا مسار موازٍ. والمنحة لا تُنشئ دفعة إطلاقاً — الوصول يُقرَّر من `Enrollment` لا من `Payment`.

**Tech Stack:** NestJS 11 · Prisma · PostgreSQL · Zod (`nestjs-zod`) · Vitest + supertest · React (prototype) · pnpm workspaces

**Spec:** [`docs/superpowers/specs/2026-09-05-finance-role-and-access-grants-design.md`](../specs/2026-09-05-finance-role-and-access-grants-design.md)

## Global Constraints

- **التعليقات والرسائل بالعربية** — يطابق كامل المستودع. رسائل الأخطاء تصل للمستخدم كما هي.
- **`RolesGuard` يجمع `@Roles` و`@Permissions` بـ«و» لا «أو»** (`roles.guard.ts:40-51`). استبدل، لا تُضِف فوق.
- **`ROLE_PERMISSIONS[ADMIN] = Object.values(PERMISSIONS)`** — أي صلاحية جديدة تصل الأدمن تلقائياً. لا تُعدّد صلاحيات الأدمن يدوياً أبداً.
- **الهجرات تُولَّد لا تُكتب:** `pnpm --filter @etra/api db:migrate --name <اسم>` من جذر المستودع.
- **الاختبارات:** `pnpm test` من **جذر** المستودع (vitest يعمل من الجذر). اختبارات e2e تتخطّى نفسها إن غاب `TEST_DATABASE_URL`.
- **الدفع مباشرة على `main`** بلا فروع — قاعدة المستودع.
- **لا تُضِف `FINANCE` إلى `packages/validators/src/auth.schema.ts:23`** — تلك قائمة أدوار **التسجيل الذاتي**، ولا أحد يسجّل نفسه محاسباً. الدور يُمنح من الأدمن وحده.
- **قيم حرفية للصلاحيات:** `finance:read` · `finance:record` · `finance:refund` · `finance:refund-override` · `access:grant`

---

## بنية الملفات

**تُنشأ:**
| الملف | مسؤوليته |
|---|---|
| `apps/api/src/modules/payments/manual-payments.service.ts` | تسجيل التحويل البنكي: تحقّق + إنشاء دفعة + تسوية + تدقيق |
| `apps/api/src/modules/payments/dto/manual-payment.dto.ts` | مخطط Zod لطلب التسجيل |
| `apps/api/src/modules/access-grants/access-grants.module.ts` | وحدة المنح |
| `apps/api/src/modules/access-grants/access-grants.service.ts` | منح مقعد + سحبه + دفتر المنح |
| `apps/api/src/modules/access-grants/access-grants.controller.ts` | مسارات `access-grants/admin` |
| `apps/api/src/modules/access-grants/dto/access-grant.dto.ts` | مخططات Zod للمنح |
| `apps/api/test/finance-role.e2e.spec.ts` | e2e لدور المالية والمسارين الماليين |
| `apps/web/prototype/pages/financePortal.tsx` | لوحة المالية |
| `apps/web/prototype/pages/financeManualPayment.tsx` | نموذج تسجيل تحويل بنكي |
| `apps/web/prototype/pages/adminAccessGrants.tsx` | شاشة المقاعد الممنوحة |
| `apps/web/prototype/lib/manualPaymentForm.ts` | تحقّق النموذج (قابل للاختبار بلا DOM) |
| `apps/web/prototype/lib/financeCsv.ts` | تحويل المدفوعات إلى CSV |

**تُعدَّل:**
| الملف | التعديل |
|---|---|
| `packages/constants/src/index.ts` | `FINANCE` + ٥ صلاحيات + توزيعها |
| `apps/api/prisma/schema.prisma` | `Role.FINANCE` · `PaymentProvider.OFFLINE` · حقلا `Payment` · `ManualPaymentAudit` · `AccessGrant` |
| `apps/api/src/modules/users/dto/update-profile.dto.ts:19` | إضافة `ROLES.FINANCE` لقائمة الأدوار القابلة للمنح |
| `apps/api/src/modules/payments/payments.controller.ts` | ٥ مسارات إلى `@Permissions` + مسار التسجيل اليدوي |
| `apps/api/src/modules/payments/payments.service.ts` | حراسة التجاوز + تفرّع استرداد `OFFLINE` |
| `apps/api/src/modules/payments/payments.module.ts` | تسجيل `ManualPaymentsService` |
| `apps/api/src/modules/payments/dto/payment.dto.ts` | `reverseReference` في مخطط الاسترداد |
| `apps/api/src/modules/invoices/invoices.controller.ts` | `@Permissions` + سماح المالية بقراءة أي فاتورة |
| `apps/api/src/modules/subscriptions/subscriptions.controller.ts` | مساران للقراءة إلى `@Permissions` (الإلغاء يبقى للأدمن) |
| `apps/api/src/modules/reports/reports.controller.ts` | `@Roles(ADMIN)` → `@Permissions('finance:read')` |
| `apps/api/src/app.module.ts` | تسجيل `AccessGrantsModule` |
| `apps/api/test/admin-rbac.e2e.spec.ts` | مسح دور `FINANCE` |
| `apps/web/prototype/AppRoutes.tsx` | مسارات الشاشات الثلاث |

---

## Task 1: دور FINANCE وصلاحياته

**Files:**
- Modify: `packages/constants/src/index.ts:10-63`
- Modify: `apps/api/prisma/schema.prisma:18-23`
- Modify: `apps/api/src/modules/users/dto/update-profile.dto.ts:19`
- Test: `packages/constants/src/__tests__/finance-role.spec.ts` (Create)

**Interfaces:**
- Consumes: لا شيء (المهمة الأولى)
- Produces: `ROLES.FINANCE` · `PERMISSIONS.FINANCE_READ` (`'finance:read'`) · `FINANCE_RECORD` (`'finance:record'`) · `FINANCE_REFUND` (`'finance:refund'`) · `FINANCE_REFUND_OVERRIDE` (`'finance:refund-override'`) · `ACCESS_GRANT` (`'access:grant'`) · `ROLE_PERMISSIONS['FINANCE']`

- [ ] **Step 1: اكتب الاختبار الفاشل**

أنشئ `packages/constants/src/__tests__/finance-role.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '../index.js';

describe('دور المالية', () => {
  it('الدور موجود', () => {
    expect(ROLES.FINANCE).toBe('FINANCE');
  });

  it('يملك القراءة المالية والتسجيل والاسترداد', () => {
    const granted = ROLE_PERMISSIONS[ROLES.FINANCE];
    expect(granted).toContain(PERMISSIONS.FINANCE_READ);
    expect(granted).toContain(PERMISSIONS.FINANCE_RECORD);
    expect(granted).toContain(PERMISSIONS.FINANCE_REFUND);
  });

  it('⛔ لا يملك التجاوز ولا المنح ولا إدارة المنصة', () => {
    const granted = ROLE_PERMISSIONS[ROLES.FINANCE];
    expect(granted).not.toContain(PERMISSIONS.FINANCE_REFUND_OVERRIDE);
    expect(granted).not.toContain(PERMISSIONS.ACCESS_GRANT);
    expect(granted).not.toContain(PERMISSIONS.PLATFORM_MANAGE);
    expect(granted).not.toContain(PERMISSIONS.USERS_MANAGE);
    expect(granted).not.toContain(PERMISSIONS.COURSES_MANAGE);
  });

  it('الأدمن يملك كل شيء بما فيه الجديد', () => {
    const granted = ROLE_PERMISSIONS[ROLES.ADMIN];
    for (const permission of Object.values(PERMISSIONS)) {
      expect(granted).toContain(permission);
    }
  });

  it('⛔ لا دور آخر يمسّ المال', () => {
    for (const role of [ROLES.STUDENT, ROLES.MENTOR, ROLES.AMBASSADOR]) {
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.FINANCE_READ);
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.FINANCE_RECORD);
    }
  });
});
```

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- packages/constants
```
المتوقَّع: فشل — `ROLES.FINANCE` غير معرّف.

- [ ] **Step 3: أضف الدور والصلاحيات**

في `packages/constants/src/index.ts` عدّل `ROLES` بإضافة سطر واحد:

```ts
export const ROLES = {
  ADMIN: 'ADMIN',
  MENTOR: 'MENTOR',
  STUDENT: 'STUDENT',
  AMBASSADOR: 'AMBASSADOR',
  /** قسم المالية: يراقب المال ويسجّله، ولا يدير منصة ولا محتوى. */
  FINANCE: 'FINANCE',
} as const;
```

وفي `PERMISSIONS` أضف الخمس **قبل** القوس الختامي:

```ts
  /**
   * صلاحيات المال، مفصولة عن `PAYMENTS_MANAGE` العام عمداً: «يرى المدفوعات»
   * و«يسترد بتجاوز الضوابط» قراران مختلفان في الخطورة، ودمجهما في صلاحية
   * واحدة يعني أن مانح الأولى يمنح الثانية بلا قصد.
   */
  FINANCE_READ: 'finance:read',
  FINANCE_RECORD: 'finance:record',
  FINANCE_REFUND: 'finance:refund',
  FINANCE_REFUND_OVERRIDE: 'finance:refund-override',
  ACCESS_GRANT: 'access:grant',
```

وفي `ROLE_PERMISSIONS` أضف الدور بعد `AMBASSADOR`:

```ts
  [ROLES.FINANCE]: [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.FINANCE_RECORD,
    PERMISSIONS.FINANCE_REFUND,
  ],
```

> `ROLES.ADMIN` يبقى `Object.values(PERMISSIONS)` — لا تلمسه، يلتقط الخمس تلقائياً.

- [ ] **Step 4: أضف الدور إلى مخطط Prisma**

في `apps/api/prisma/schema.prisma`:

```prisma
enum Role {
  ADMIN
  MENTOR
  STUDENT
  AMBASSADOR
  /// قسم المالية — مراقبة المال وتسجيله. لا يدير منصة ولا محتوى ولا مستخدمين.
  FINANCE
}
```

- [ ] **Step 5: افتح الدور للمنح من لوحة الأدمن**

في `apps/api/src/modules/users/dto/update-profile.dto.ts:19`:

```ts
  role: z.enum([
    ROLES.ADMIN,
    ROLES.MENTOR,
    ROLES.STUDENT,
    ROLES.AMBASSADOR,
    ROLES.FINANCE,
  ]),
```

> بدون هذه الخطوة الدور موجود ولا سبيل لمنحه لأحد. و**لا** تلمس `packages/validators/src/auth.schema.ts:23` — تلك أدوار التسجيل الذاتي.

- [ ] **Step 6: ولّد الهجرة**

```bash
pnpm --filter @etra/api db:migrate --name add_finance_role
```
المتوقَّع: هجرة تضيف `FINANCE` إلى `"Role"`.

- [ ] **Step 7: شغّل الاختبارات وتأكّد أنها تنجح**

```bash
pnpm test -- packages/constants
pnpm typecheck
```
المتوقَّع: نجاح الاثنين.

- [ ] **Step 8: Commit**

```bash
git add packages/constants apps/api/prisma apps/api/src/modules/users/dto/update-profile.dto.ts
git commit -m "feat: دور FINANCE وصلاحياته المالية الخمس"
```

---

## Task 2: تحويل المسارات المالية إلى حراسة بالصلاحيات

**Files:**
- Modify: `apps/api/src/modules/payments/payments.controller.ts:95-128`
- Modify: `apps/api/src/modules/invoices/invoices.controller.ts:19-32`
- Modify: `apps/api/src/modules/subscriptions/subscriptions.controller.ts:24-31`
- Modify: `apps/api/src/modules/reports/reports.controller.ts:11`
- Test: `apps/api/test/admin-rbac.e2e.spec.ts` (Modify)

**Interfaces:**
- Consumes: `PERMISSIONS.FINANCE_READ` من Task 1
- Produces: مسارات القراءة المالية مفتوحة لـ`FINANCE` و`ADMIN` معاً

- [ ] **Step 1: اكتب الاختبار الفاشل**

في `apps/api/test/admin-rbac.e2e.spec.ts` أضف قبل القوس الختامي لـ`describeE2E`:

```ts
  it('المالية تبلغ مسارات القراءة المالية ولا تبلغ سواها', async () => {
    const codes = await captureOtpCodes(app);
    await registerAndVerify(http, codes, {
      fullName: 'محاسب',
      email: 'rbac-finance@ops.test',
      password: 'RbacPass123',
    });
    await prisma.user.update({
      where: { email: 'rbac-finance@ops.test' },
      data: { role: 'FINANCE' },
    });
    // الدور يُقرأ من القاعدة في كل طلب (jwt.strategy)، لكن نعيد الدخول
    // لنطابق ما تفعله الواجهة فعلاً.
    const login = await http()
      .post('/api/auth/login')
      .send({ email: 'rbac-finance@ops.test', password: 'RbacPass123' });
    const token = (login.body as { data?: { accessToken?: string } }).data
      ?.accessToken as string;
    const auth = { Authorization: `Bearer ${token}` };

    // ✅ يبلغ
    for (const path of [
      '/api/payments/admin/summary',
      '/api/payments/admin',
      '/api/invoices/admin',
      '/api/subscriptions/admin',
      '/api/reports/admin/overview',
    ]) {
      const res = await http().get(path).set(auth);
      expect(
        res.status,
        `المالية حُجبت عن ${path}`,
      ).toBeLessThan(300);
    }

    // ⛔ يُمنع
    const denied: string[] = [];
    for (const path of [
      '/api/users',
      '/api/badges/admin',
      '/api/student-verification/admin/requests',
      '/api/coupons/admin',
    ]) {
      const res = await http().get(path).set(auth);
      if (res.status < 300) denied.push(`${path} → ${res.status}`);
    }
    expect(denied).toEqual([]);
  });
```

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/api/test/admin-rbac.e2e.spec.ts
```
المتوقَّع: فشل بـ«المالية حُجبت عن /api/payments/admin/summary» (الحارس ما زال `@Roles(ADMIN)`).

> إن تخطّى الاختبار نفسه فـ`TEST_DATABASE_URL` غير مضبوط. اضبطه على قاعدة Postgres رميّة قبل المتابعة — هذه المهمة لا تُقاس بلا قاعدة.

- [ ] **Step 3: حوّل مسارات المدفوعات**

في `apps/api/src/modules/payments/payments.controller.ts` أضف للاستيرادات:

```ts
import { PERMISSIONS, ROLES } from '@etra/constants';
import { Permissions } from '../../common/decorators/permissions.decorator';
```

ثم **استبدل** `@Roles(ROLES.ADMIN)` بـ`@Permissions(...)` في الخمسة (لا تُبقِ `@Roles` فوقها — الحارس يجمعهما بـ«و»):

```ts
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/summary')
  adminSummary() {
    return this.payments.adminSummary();
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  adminList() {
    return this.payments.listAllForAdmin();
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/page')
  adminPage(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('pageSize', new DefaultValuePipe(50), ParseIntPipe) pageSize: number,
  ) {
    return this.payments.listPageForAdmin(page, pageSize);
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/:id/refund-context')
  adminRefundContext(@Param('id') id: string) {
    return this.payments.refundContext(id);
  }
```

ومسار الاسترداد — بدّل حارسه فقط، وعدّل تعليقه لأنه صار كاذباً. **لا تمرّر
وسائط جديدة هنا** — تلك من نصيب Task 3، وإضافتها الآن تكسر `tsc` في نهاية هذه
المهمة:

```ts
  /**
   * الاسترداد داخل النافذة متاح للمالية والأدمن. أمّا **تجاوز الضوابط**
   * (`override`) فيُحرَس داخل الخدمة لا هنا: الديكوريتر يحرس المسار كلّه،
   * والمطلوب حراسة وسيط في جسم الطلب — انظر Task 3.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_REFUND)
  @Post('admin/:id/refund')
  adminRefund(
    @Param('id') id: string,
    @Body() dto: RefundPaymentDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.payments.refundByAdmin(
      id,
      { reason: dto.reason, note: dto.note, override: dto.override },
      actorId,
    );
  }
```

> ⚠️ **نقطة أمنية مؤقّتة:** بين نهاية هذه المهمة وبداية Task 3، تستطيع المالية
> أن تسترد بتجاوز الضوابط. Task 3 يقفلها. نفّذهما متتاليتين ولا تدفع هذه وحدها
> إلى الإنتاج.

- [ ] **Step 4: حوّل مسار الفواتير**

في `apps/api/src/modules/invoices/invoices.controller.ts` استبدل الملف كاملاً بـ:

```ts
import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, type Permission } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { InvoicesService } from './invoices.service';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get('mine')
  listMine(@CurrentUser('id') userId: string) {
    return this.invoices.listMine(userId);
  }

  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  listForAdmin() {
    return this.invoices.listForAdmin();
  }

  /**
   * قراءة فاتورة بعينها. الوسيط الثالث «هل يرى فواتير الغير؟» — وهو يُشتق من
   * الصلاحية لا من الدور: ربطُه بـ`ADMIN` كان سيعني أن المالية تقرأ قائمة
   * الفواتير ولا تفتح أيّاً منها.
   */
  @Get(':id')
  getOne(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('permissions') permissions: Permission[] | undefined,
  ) {
    return this.invoices.getForUser(
      id,
      userId,
      (permissions ?? []).includes(PERMISSIONS.FINANCE_READ),
    );
  }
}
```

- [ ] **Step 5: حوّل مسارات الاشتراكات والتقارير**

في `apps/api/src/modules/subscriptions/subscriptions.controller.ts` استبدل `@Roles(ROLES.ADMIN)` بـ`@Permissions(PERMISSIONS.FINANCE_READ)` على **مسارَي القراءة فقط** (`admin/summary` و `admin`). **أبقِ** `@Roles(ROLES.ADMIN)` على `DELETE admin/:id` (`adminCancel`) كما هو — إلغاء اشتراك إجراءٌ يغيّر حالة العميل لا قراءةٌ مالية. أضف الاستيرادين المطلوبين واحتفظ باستيراد `ROLES` لأنه ما زال مستعملاً.

وفي `apps/api/src/modules/reports/reports.controller.ts:11` استبدل سطر الصنف:

```ts
@Roles(ROLES.ADMIN)   // ← احذف هذا
@Permissions(PERMISSIONS.FINANCE_READ)   // ← ضع هذا
@Controller('reports/admin')
```

مع استيراد `Permissions` و`PERMISSIONS`. **احتفظ** بـ`@Roles(ROLES.MENTOR)` على `MentorReportsController` في نفس الملف — واستيراد `ROLES` و`Roles` يبقى لأجله.

- [ ] **Step 6: شغّل الاختبار وتأكّد أنه ينجح**

```bash
pnpm test -- apps/api/test/admin-rbac.e2e.spec.ts
pnpm --filter @etra/api lint && pnpm typecheck
```
المتوقَّع: نجاح الكل — بما فيه الاختبارات القديمة الثلاثة (الطالب ما زال ممنوعاً، وغير المصادَق ممنوع، والأدمن يبلغ).

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules apps/api/test/admin-rbac.e2e.spec.ts
git commit -m "feat: حراسة المسارات المالية بالصلاحيات بدل الدور"
```

---

## Task 3: حراسة تجاوز الضوابط داخل خدمة الاسترداد

**Files:**
- Modify: `apps/api/src/modules/payments/payments.service.ts:493-520`
- Test: `apps/api/src/modules/payments/payments.service.spec.ts` (Modify)

**Interfaces:**
- Consumes: `PERMISSIONS.FINANCE_REFUND_OVERRIDE` من Task 1؛ `actorPermissions` من Task 2
- Produces: `refundByAdmin(paymentId, input, actorId, actorPermissions?)` — حيث `input` يكتسب `reverseReference?: string`

- [ ] **Step 1: اكتب الاختبار الفاشل**

في `apps/api/src/modules/payments/payments.service.spec.ts` أضف داخل الـ`describe` الأعلى:

```ts
  it('⛔ ترفض التجاوز ممّن لا يملك صلاحيته', async () => {
    await expect(
      service.refundByAdmin(
        'any-payment-id',
        { reason: 'OTHER', note: 'محاولة', override: true },
        'finance-actor-id',
        [PERMISSIONS.FINANCE_READ, PERMISSIONS.FINANCE_REFUND],
      ),
    ).rejects.toThrow('تجاوز ضوابط الاسترداد يتطلّب صلاحية إدارية');
  });
```

مع استيراد `PERMISSIONS` من `@etra/constants` أعلى الملف.

> الفحص يسبق أي قراءة من القاعدة، فمعرّف دفعة وهمي يكفي.

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/api/src/modules/payments/payments.service.spec.ts
```
المتوقَّع: فشل — إمّا خطأ عدد الوسائط، أو «الدفعة غير موجودة» بدل الرسالة المطلوبة.

- [ ] **Step 3: نفّذ الحراسة**

في `apps/api/src/modules/payments/payments.service.ts` عدّل `refundByAdmin`:

```ts
  /**
   * الاسترداد الإداري. المالية تسترد داخل النافذة؛ والتجاوز يحتاج
   * `finance:refund-override` الذي لا يملكه إلا الأدمن.
   *
   * الفحص هنا لا في الديكوريتر: الديكوريتر يحرس المسار كلّه، والمطلوب حراسة
   * وسيطٍ في جسم الطلب. ويسبق القفل والقراءة عمداً — رفضٌ مبكّر لا يحجز قفلاً.
   */
  async refundByAdmin(
    paymentId: string,
    input: {
      reason: RefundReason;
      note?: string;
      override?: boolean;
      reverseReference?: string;
    },
    actorId: string,
    actorPermissions: Permission[] = [],
  ): Promise<{ status: string }> {
    if (
      input.override &&
      !actorPermissions.includes(PERMISSIONS.FINANCE_REFUND_OVERRIDE)
    ) {
      throw new ForbiddenException(
        'تجاوز ضوابط الاسترداد يتطلّب صلاحية إدارية',
      );
    }
    return this.paymentLock.run(paymentId, () =>
      this.refundByAdminLocked(paymentId, input, actorId),
    );
  }
```

وعدّل توقيع `refundByAdminLocked` ليقبل `reverseReference?: string` في نوع `input` (بلا استعمال بعد — Task 7 يستعمله).

استورد `ForbiddenException` من `@nestjs/common` و`PERMISSIONS` و`type Permission` من `@etra/constants` إن لم تكن مستوردة.

- [ ] **Step 4: أضف `reverseReference` إلى مخطط الطلب**

في `apps/api/src/modules/payments/dto/payment.dto.ts` داخل `refundPaymentSchema` قبل الـ`.refine`:

```ts
    /**
     * رقم مرجع التحويل العكسي — إلزامي لدفعة `OFFLINE` وحدها (يُفرض في
     * الخدمة، حيث يُعرف مزوّد الدفعة). المال أُعيد في البنك خارج المنصة،
     * والمنصة تسجّل ما حدث لا تُحدثه.
     */
    reverseReference: z.string().trim().min(3).max(128).optional(),
```

- [ ] **Step 5: مرّر صلاحيات المنفّذ من الموجّه**

في `apps/api/src/modules/payments/payments.controller.ts` عدّل `adminRefund`
(الذي بدّلتَ حارسه في Task 2) ليمرّر الوسيطين الجديدين:

```ts
  adminRefund(
    @Param('id') id: string,
    @Body() dto: RefundPaymentDto,
    @CurrentUser('id') actorId: string,
    @CurrentUser('permissions') actorPermissions: Permission[] | undefined,
  ) {
    return this.payments.refundByAdmin(
      id,
      {
        reason: dto.reason,
        note: dto.note,
        override: dto.override,
        reverseReference: dto.reverseReference,
      },
      actorId,
      actorPermissions ?? [],
    );
  }
```

مع استيراد النوع: `import type { Permission } from '@etra/constants';`

> `reverseReference` يُمرَّر الآن ويبقى بلا أثر حتى Task 7 — وهذا مقصود:
> تمريره هنا يجعل Task 7 تعديلاً في الخدمة وحدها.

- [ ] **Step 6: شغّل الاختبارات وتأكّد أنها تنجح**

```bash
pnpm test -- apps/api/src/modules/payments
pnpm typecheck && pnpm --filter @etra/api build
```
المتوقَّع: نجاح الكل، بما فيه اختبارات الاسترداد القائمة (الوسيط الرابع له قيمة افتراضية، فلا تنكسر النداءات القديمة).

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: تجاوز ضوابط الاسترداد يتطلّب صلاحية إدارية"
```

---

## Task 4: مخطط التحويل البنكي

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (`PaymentProvider`, `Payment`, نموذج جديد)

**Interfaces:**
- Consumes: لا شيء من مهام سابقة
- Produces: `PaymentProvider.OFFLINE` · `Payment.offlineReference` (فريد) · `Payment.offlineTransferredAt` · `model ManualPaymentAudit`

- [ ] **Step 1: أضف المزوّد والحقلين**

في `apps/api/prisma/schema.prisma`:

```prisma
enum PaymentProvider {
  MOYASAR
  MOCK
  STREAMPAY
  /// تحويل بنكي تمّ خارج المنصة وسجّلته المالية يدوياً. لا معرّف بوابة له،
  /// فاستردادُه لا يمرّ ببوابة — انظر التفرّع في `refundByAdminLocked`.
  OFFLINE
}
```

وفي `model Payment` بعد `moyasarPaymentId`:

```prisma
  /// رقم مرجع التحويل البنكي. **فريد** — وهذا الفهرس هو ما يمنع قيد التحويل
  /// نفسه مرّتين. فحصٌ في الكود وحده يسقط أمام طلبين متزامنين.
  offlineReference    String?   @unique
  /// تاريخ التحويل في البنك — يختلف عن `paidAt` (لحظة القيد في المنصة).
  offlineTransferredAt DateTime?
```

- [ ] **Step 2: أضف نموذج التدقيق**

بعد `model PaymentRefundAudit` مباشرةً:

```prisma
/// سجلّ تدقيق لكل تحويل بنكي تسجّله المالية — إلحاقي لا يُعدَّل، على نمط
/// `PaymentRefundAudit`. سببه أن التسجيل اليدوي يمنح وصولاً ويُدخل مبلغاً في
/// الإيرادات بلا أثر من بوابة، فلا شاهد عليه إلا هذا الدفتر.
model ManualPaymentAudit {
  id            String   @id @default(uuid()) @db.Uuid
  paymentId     String   @db.Uuid
  /// المنفّذ. `SetNull` لا `Cascade`: حذف حسابه لاحقاً يجب ألّا يمحو أثر ما نفّذه.
  actorId       String?  @db.Uuid
  reference     String
  amount        Decimal  @db.Decimal(10, 2)
  transferredAt DateTime
  note          String?
  createdAt     DateTime @default(now())

  payment Payment @relation(fields: [paymentId], references: [id], onDelete: Cascade)
  actor   User?   @relation("ManualPaymentActor", fields: [actorId], references: [id], onDelete: SetNull)

  @@index([paymentId])
  @@index([createdAt])
  @@map("manual_payment_audits")
}
```

وأضف العلاقة العكسية في `model Payment`: `manualAudits ManualPaymentAudit[]`
وفي `model User`: `manualPaymentActions ManualPaymentAudit[] @relation("ManualPaymentActor")`

- [ ] **Step 3: ولّد الهجرة**

```bash
pnpm --filter @etra/api db:migrate --name manual_offline_payments
```
المتوقَّع: هجرة فيها `ALTER TYPE "PaymentProvider" ADD VALUE 'OFFLINE'` وجدول `manual_payment_audits` وفهرس فريد على `offlineReference`.

- [ ] **Step 4: تأكّد من توليد عميل Prisma والأنواع**

```bash
pnpm --filter @etra/api db:generate && pnpm typecheck
```
المتوقَّع: نجاح.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma
git commit -m "feat: مخطط التحويلات البنكية اليدوية ودفتر تدقيقها"
```

---

## Task 5: خدمة تسجيل التحويل البنكي

**Files:**
- Create: `apps/api/src/modules/payments/manual-payments.service.ts`
- Create: `apps/api/src/modules/payments/manual-payments.service.spec.ts`
- Modify: `apps/api/src/modules/payments/payments.module.ts`

**Interfaces:**
- Consumes: `Payment` بحقولها الجديدة من Task 4؛ `settlePayment` من `PaymentsService`
- Produces: `ManualPaymentsService.record(input, actorId): Promise<Payment>` حيث
  `input = { studentId: string; courseId: string; amount: number; reference: string; transferredAt: Date; note?: string }`

- [ ] **Step 1: اكشف خطّ التسوية للوحدة الجارة**

في `apps/api/src/modules/payments/payments.service.ts` غيّر `private async settlePayment` إلى:

```ts
  /**
   * علنيّة لتستعملها `ManualPaymentsService`: التحويل البنكي يجب أن يمرّ على
   * **نفس** خطّ التسوية لا على نسخةٍ منه — نسختان تعنيان أن أي إصلاح في
   * إحداهما يفوت الأخرى.
   */
  async settlePayment(
```

(بقية التوقيع والجسم بلا تغيير.)

- [ ] **Step 2: اكتب الاختبار الفاشل**

أنشئ `apps/api/src/modules/payments/manual-payments.service.spec.ts`:

```ts
import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManualPaymentsService } from './manual-payments.service';

const VALID = {
  studentId: '11111111-1111-4111-8111-111111111111',
  courseId: '22222222-2222-4222-8222-222222222222',
  amount: 330,
  reference: 'TRF-2026-0001',
  transferredAt: new Date('2026-09-01T10:00:00Z'),
};
const ACTOR = '33333333-3333-4333-8333-333333333333';

describe('ManualPaymentsService', () => {
  let prisma: any;
  let payments: any;
  let pricing: any;
  let enrollments: any;
  let service: ManualPaymentsService;

  beforeEach(() => {
    prisma = {
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: VALID.courseId,
          title: 'معسكر',
          price: 330,
          isFree: false,
          mentorId: 'mentor-1',
          deletedAt: null,
        }),
      },
      user: {
        findFirst: vi.fn().mockResolvedValue({ id: VALID.studentId }),
      },
      payment: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'pay-1', ...VALID }),
      },
      manualPaymentAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    payments = { settlePayment: vi.fn().mockResolvedValue({ id: 'pay-1' }) };
    pricing = { mentorSharePct: vi.fn().mockResolvedValue(50) };
    enrollments = { hasLiveEnrollment: vi.fn().mockResolvedValue(false) };
    service = new ManualPaymentsService(prisma, payments, pricing, enrollments);
  });

  it('⛔ ترفض تسجيل دفعة لنفس المنفّذ', async () => {
    await expect(
      service.record({ ...VALID, studentId: ACTOR }, ACTOR),
    ).rejects.toThrow('لا يجوز تسجيل دفعة لنفسك');
  });

  it('⛔ ترفض رقم مرجع مكرّر', async () => {
    prisma.payment.findUnique.mockResolvedValue({ id: 'old' });
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      'رقم المرجع مُسجَّل مسبقاً',
    );
  });

  it('⛔ ترفض مبلغاً غير موجب', async () => {
    await expect(
      service.record({ ...VALID, amount: 0 }, ACTOR),
    ).rejects.toThrow(BadRequestException);
  });

  it('⛔ ترفض طالباً مسجّلاً فعلاً', async () => {
    enrollments.hasLiveEnrollment.mockResolvedValue(true);
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      'الطالب مسجّل في هذا المعسكر بالفعل',
    );
  });

  it('تُنشئ الدفعة PENDING بمزوّد OFFLINE ثم تُسوّيها', async () => {
    await service.record(VALID, ACTOR);

    const data = prisma.payment.create.mock.calls[0][0].data;
    expect(data.provider).toBe('OFFLINE');
    expect(data.status).toBe('PENDING');
    expect(data.offlineReference).toBe('TRF-2026-0001');
    expect(data.amount).toBe(330);
    // حصة المرشد لقطةً وقت البيع — كما في الشراء العادي
    expect(data.earningMentorId).toBe('mentor-1');
    expect(data.mentorSharePctSnapshot).toBe(50);
    expect(data.mentorShareAmount).toBe(165);

    expect(payments.settlePayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pay-1' }),
      true,
    );
  });

  it('تكتب سطر تدقيق باسم المنفّذ', async () => {
    await service.record(VALID, ACTOR);
    const data = prisma.manualPaymentAudit.create.mock.calls[0][0].data;
    expect(data.actorId).toBe(ACTOR);
    expect(data.reference).toBe('TRF-2026-0001');
    expect(data.amount).toBe(330);
  });
});
```

- [ ] **Step 3: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/api/src/modules/payments/manual-payments.service.spec.ts
```
المتوقَّع: فشل — الوحدة غير موجودة.

- [ ] **Step 4: اكتب الخدمة**

أنشئ `apps/api/src/modules/payments/manual-payments.service.ts`:

```ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  forwardRef,
  Inject,
} from '@nestjs/common';
import type { Payment } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { PricingService } from './pricing.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';

export interface RecordManualPaymentInput {
  studentId: string;
  courseId: string;
  amount: number;
  reference: string;
  transferredAt: Date;
  note?: string;
}

/**
 * تسجيل تحويل بنكي تمّ خارج البوابة.
 *
 * الدفعة تُنشأ `PENDING` ثم تُمرَّر على `settlePayment` القائم — لا على نسخة
 * منه. فالتسوية هي من يمنح الوصول ويقيّد حصة المرشد ويُصدر الفاتورة والإيصال
 * ويضبط `settlementPending` لإعادة المحاولة عند التعثّر. إنشاؤها `PAID`
 * ابتداءً كان سيعني دفعةً في الإيرادات وطالباً بلا وصول عند أول عطل.
 */
@Injectable()
export class ManualPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly payments: PaymentsService,
    private readonly pricing: PricingService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  async record(
    input: RecordManualPaymentInput,
    actorId: string,
  ): Promise<Payment> {
    // أوضح ثغرة في التسجيل اليدوي: من يقدر أن يقيّد «تحويلاً وصل» يقدر أن
    // يمنح نفسه معسكراً مجاناً ويجعل الدفتر يشهد بأن مالاً دخل.
    if (input.studentId === actorId) {
      throw new BadRequestException('لا يجوز تسجيل دفعة لنفسك');
    }
    if (!(input.amount > 0)) {
      throw new BadRequestException('مبلغ غير صالح');
    }

    const reference = input.reference.trim();
    // فحصٌ مبكّر لرسالة واضحة. الضمان الحقيقي هو الفهرس الفريد في القاعدة،
    // الذي يلتقط الطلبين المتزامنين اللذين يفوتان هذا الفحص.
    if (await this.prisma.payment.findUnique({ where: { offlineReference: reference } })) {
      throw new ConflictException('رقم المرجع مُسجَّل مسبقاً');
    }

    const student = await this.prisma.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException('الطالب غير موجود');

    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.isFree) {
      throw new BadRequestException('هذا المعسكر مجاني — لا يُسجَّل له تحويل');
    }
    if (await this.enrollments.hasLiveEnrollment(input.studentId, course.id)) {
      throw new BadRequestException('الطالب مسجّل في هذا المعسكر بالفعل');
    }

    const mentorSharePct = course.mentorId
      ? await this.pricing.mentorSharePct()
      : null;

    let payment: Payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          userId: input.studentId,
          type: 'ONE_TIME',
          status: 'PENDING',
          provider: 'OFFLINE',
          amount: input.amount,
          currency: 'SAR',
          courseId: course.id,
          description: `تحويل بنكي: ${course.title}`,
          metadata: { gateway: 'OFFLINE', recordedBy: actorId },
          offlineReference: reference,
          offlineTransferredAt: input.transferredAt,
          earningMentorId: course.mentorId,
          mentorSharePctSnapshot: mentorSharePct,
          mentorShareAmount:
            mentorSharePct === null
              ? null
              : Math.round(((input.amount * mentorSharePct) / 100) * 100) / 100,
        },
      });
    } catch (error) {
      // الفهرس الفريد التقط سباقاً فات الفحص المبكّر.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('رقم المرجع مُسجَّل مسبقاً');
      }
      throw error;
    }

    const settled = await this.payments.settlePayment(payment, true);

    await this.prisma.manualPaymentAudit.create({
      data: {
        paymentId: payment.id,
        actorId,
        reference,
        amount: input.amount,
        transferredAt: input.transferredAt,
        note: input.note,
      },
    });

    return settled;
  }
}
```

> **قبل الكتابة:** تحقّق من الاسم الفعلي لخدمة التسعير ومسارها (`this.pricing.mentorSharePct()` مستعملة في `payments.service.ts:createCoursePayment`) واستورد من حيث تستورده `PaymentsService` نفسها. وكذلك مسار `PrismaService`. `DEFAULT_CURRENCY` مصدَّرة في وحدة المدفوعات — استعملها بدل `'SAR'` الحرفية إن كانت متاحة للاستيراد.

- [ ] **Step 5: سجّل الخدمة في الوحدة**

في `apps/api/src/modules/payments/payments.module.ts` أضف `ManualPaymentsService` إلى `providers` و`exports`. إن ظهر دور تبعية دائري بين `PaymentsService` و`ManualPaymentsService` فـ`forwardRef` في الخدمة يعالجه؛ وإن لزم `forwardRef` على مستوى الوحدة فأضفه.

- [ ] **Step 6: شغّل الاختبارات وتأكّد أنها تنجح**

```bash
pnpm test -- apps/api/src/modules/payments
pnpm typecheck
```
المتوقَّع: نجاح الستة الجديدة والقديمة معاً.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: خدمة تسجيل التحويلات البنكية على خطّ التسوية القائم"
```

---

## Task 6: مسار تسجيل التحويل البنكي

**Files:**
- Create: `apps/api/src/modules/payments/dto/manual-payment.dto.ts`
- Modify: `apps/api/src/modules/payments/payments.controller.ts`

**Interfaces:**
- Consumes: `ManualPaymentsService.record` من Task 5؛ `PERMISSIONS.FINANCE_RECORD` من Task 1
- Produces: `POST /api/payments/admin/manual` — يقبل الجسم أدناه ويردّ الدفعة المسوّاة

- [ ] **Step 1: اكتب المخطط**

أنشئ `apps/api/src/modules/payments/dto/manual-payment.dto.ts`:

```ts
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * تسجيل تحويل بنكي. المرجع والتاريخ إلزامان: قيدٌ بلا ورقة بنكية تُطابَق بها
 * لا يُدقَّق، والمرجع هو ما يمنع تسجيل التحويل نفسه مرّتين (فهرس فريد).
 */
export const recordManualPaymentSchema = z.object({
  studentId: z.string().uuid(),
  courseId: z.string().uuid(),
  amount: z.number().positive().max(1_000_000),
  reference: z.string().trim().min(3).max(128),
  /** تاريخ التحويل في البنك — لا يكون في المستقبل. */
  transferredAt: z.coerce
    .date()
    .refine((date) => date.getTime() <= Date.now(), {
      message: 'تاريخ التحويل لا يكون في المستقبل',
    }),
  note: z.string().trim().max(512).optional(),
});

export class RecordManualPaymentDto extends createZodDto(
  recordManualPaymentSchema,
) {}
```

- [ ] **Step 2: أضف المسار**

في `apps/api/src/modules/payments/payments.controller.ts` أضف بعد `adminRefundContext`:

```ts
  /**
   * تسجيل تحويل بنكي تمّ خارج البوابة. يمنح الوصول ويُصدر الفاتورة والإيصال
   * ويقيّد حصة المرشد — لأنه يمرّ على خطّ التسوية نفسه الذي يمرّ عليه الشراء.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_RECORD)
  @Post('admin/manual')
  adminRecordManual(
    @Body() dto: RecordManualPaymentDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.manualPayments.record(
      {
        studentId: dto.studentId,
        courseId: dto.courseId,
        amount: dto.amount,
        reference: dto.reference,
        transferredAt: dto.transferredAt,
        note: dto.note,
      },
      actorId,
    );
  }
```

وأضف `ManualPaymentsService` إلى الباني:

```ts
  constructor(
    private readonly payments: PaymentsService,
    private readonly manualPayments: ManualPaymentsService,
  ) {}
```

مع استيراد الخدمة والـDTO.

- [ ] **Step 3: تأكّد أن المسار مُحصَّن**

```bash
pnpm test -- apps/api/test/admin-rbac.e2e.spec.ts
```
المتوقَّع: نجاح — مسح الموجّه التقط `POST /api/payments/admin/manual` تلقائياً وأثبت أن الطالب وغير المصادَق ممنوعان منه.

- [ ] **Step 4: شغّل التحقّق الكامل**

```bash
pnpm --filter @etra/api lint && pnpm typecheck && pnpm --filter @etra/api build
```
المتوقَّع: نجاح — `nest build` يكشف أخطاء الحقن التي يفوتها `tsc`.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: مسار تسجيل التحويل البنكي للمالية"
```

---

## Task 7: استرداد دفعة OFFLINE بلا بوابة

**Files:**
- Modify: `apps/api/src/modules/payments/payments.service.ts:503-590`
- Test: `apps/api/src/modules/payments/payments.service.spec.ts` (Modify)

**Interfaces:**
- Consumes: `reverseReference` من Task 3؛ `PaymentProvider.OFFLINE` من Task 4
- Produces: استرداد يعمل على دفعات `OFFLINE` بلا نداء بوابة

- [ ] **Step 1: اكتب الاختبارين الفاشلين**

في `apps/api/src/modules/payments/payments.service.spec.ts`:

```ts
  it('⛔ استرداد دفعة OFFLINE بلا مرجع عكسي يُرفض', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      id: 'pay-offline',
      status: 'PAID',
      provider: 'OFFLINE',
      moyasarPaymentId: null,
      paidAt: new Date(),
      courseId: 'course-1',
      userId: 'student-1',
      amount: 330,
      settlementPending: false,
    });

    await expect(
      service.refundByAdmin(
        'pay-offline',
        { reason: 'REQUESTED_BY_CUSTOMER' },
        'admin-1',
        [PERMISSIONS.FINANCE_REFUND],
      ),
    ).rejects.toThrow('استرداد التحويل البنكي يتطلّب رقم مرجع التحويل العكسي');
  });

  it('استرداد دفعة OFFLINE لا ينادي البوابة', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      id: 'pay-offline',
      status: 'PAID',
      provider: 'OFFLINE',
      moyasarPaymentId: null,
      paidAt: new Date(),
      courseId: 'course-1',
      userId: 'student-1',
      amount: 330,
      settlementPending: false,
    });

    const result = await service.refundByAdmin(
      'pay-offline',
      { reason: 'REQUESTED_BY_CUSTOMER', reverseReference: 'TRF-REV-0001' },
      'admin-1',
      [PERMISSIONS.FINANCE_REFUND],
    );

    expect(result.status).toBe('REFUNDED');
    expect(providerMock.refund).not.toHaveBeenCalled();
  });
```

> طابِق أسماء الـmocks (`prismaMock`, `providerMock`) مع ما هو مستعمل فعلاً في أعلى ملف الاختبار؛ لا تخترع أسماء جديدة.

- [ ] **Step 2: شغّل الاختبارين وتأكّد أنهما يفشلان**

```bash
pnpm test -- apps/api/src/modules/payments/payments.service.spec.ts
```
المتوقَّع: فشل — الكود الحالي يرمي لغياب `moyasarPaymentId`.

- [ ] **Step 3: أضف التفرّع**

في `refundByAdminLocked`، **قبل** فحص `if (!payment.moyasarPaymentId)`، أضف:

```ts
    // التحويل البنكي لا معرّف بوابة له، فلا بوابة تُنادى: المال أُعيد في البنك
    // خارج المنصة، والمنصة تسجّل ما حدث لا تُحدثه. ولذلك يُلزَم بمرجع التحويل
    // العكسي — وإلّا صار في الدفتر استردادٌ لا ورقة تُطابَق به.
    if (payment.provider === 'OFFLINE') {
      const reverseReference = input.reverseReference?.trim();
      if (!reverseReference) {
        throw new BadRequestException(
          'استرداد التحويل البنكي يتطلّب رقم مرجع التحويل العكسي',
        );
      }
      // الضوابط نفسها تنطبق: النافذة، وبدء المعسكر، وحراسة التجاوز.
      const gate = await this.refundGate(payment);
      if (!override && (gate.outsideWindow || gate.bootcampStarted)) {
        throw new BadRequestException(
          'الاسترداد خارج الضوابط المسموحة — يتطلّب تجاوزاً إدارياً',
        );
      }
      await this.refundPaymentLocked(payment);
      await this.recordRefundAudit(payment, {
        actorId,
        reason,
        note: [note, `مرجع عكسي: ${reverseReference}`]
          .filter(Boolean)
          .join(' — '),
        overridden: override,
        gate,
      });
      return { status: 'REFUNDED' };
    }
```

> **قبل الكتابة:** اقرأ `refundByAdminLocked` و`recordRefundAudit` و`refundGate` كاملةً وطابِق أشكال الوسائط الفعلية (`gate` قد يحتاج حقولاً بأسماء بعينها). التزم بالتوقيعات القائمة ولا تغيّرها.

- [ ] **Step 4: شغّل الاختبارات وتأكّد أنها تنجح**

```bash
pnpm test -- apps/api/src/modules/payments
```
المتوقَّع: نجاح الجديدين، وبقاء اختبارات استرداد البوابة القائمة خضراء.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/payments
git commit -m "feat: استرداد التحويل البنكي بمرجع عكسي بلا نداء بوابة"
```

---

## Task 8: مخطط المقاعد الممنوحة

**Files:**
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Produces: `model AccessGrant` بحقوله المذكورة أدناه

- [ ] **Step 1: أضف النموذج**

في `apps/api/prisma/schema.prisma` بعد `model Enrollment`:

```prisma
/// دفتر المقاعد الممنوحة — مقعد في معسكر مدفوع يُفتح بقرار إداري (فائز
/// مسابقة مثلاً) بلا دفع.
///
/// **لا يُنشئ `Payment` عمداً.** الوصول يُقرَّر من `Enrollment` لا من
/// `Payment`، فالدفعة الصفرية لا لزوم لها — وهي تلوّث «متوسط قيمة الطلب»
/// ونِسَب التحويل في التقارير. والإيرادات تفلتر `status='PAID'`، فالمنحة
/// خارجها تلقائياً بلا تعديل في وحدة التقارير.
model AccessGrant {
  id          String  @id @default(uuid()) @db.Uuid
  studentId   String  @db.Uuid
  courseId    String  @db.Uuid
  /// من منح. `SetNull` لا `Cascade`: حذف حساب الأدمن لاحقاً لا يمحو أثر المنحة.
  grantedById String? @db.Uuid
  reason      String
  note        String?

  /// قيمة المقعد وقت المنح — لقطة على نمط `mentorSharePctSnapshot`. تغيير
  /// سعر المعسكر لاحقاً يجب ألّا يُعيد كتابة تاريخ ما وُهب.
  listPriceSnapshot Decimal @db.Decimal(10, 2)

  enrollmentId String?   @db.Uuid
  revokedAt    DateTime?
  revokedById  String?   @db.Uuid

  createdAt DateTime @default(now())

  student   User   @relation("AccessGrantStudent", fields: [studentId], references: [id], onDelete: Cascade)
  course    Course @relation(fields: [courseId], references: [id], onDelete: Cascade)
  grantedBy User?  @relation("AccessGrantGranter", fields: [grantedById], references: [id], onDelete: SetNull)
  revokedBy User?  @relation("AccessGrantRevoker", fields: [revokedById], references: [id], onDelete: SetNull)

  @@index([studentId])
  @@index([courseId])
  @@index([createdAt])
  @@map("access_grants")
}
```

وأضف العلاقات العكسية:
- في `model User`: `accessGrants AccessGrant[] @relation("AccessGrantStudent")` و `accessGrantsGiven AccessGrant[] @relation("AccessGrantGranter")` و `accessGrantsRevoked AccessGrant[] @relation("AccessGrantRevoker")`
- في `model Course`: `accessGrants AccessGrant[]`

> **لا قيد فريد على `[studentId, courseId]`** — الدفتر إلحاقي: طالب مُنح ثم سُحبت منحته ثم مُنح ثانية له سطران، ومحوُ الأول يمحو تاريخاً. منعُ المنحة المكرّرة يتمّ بفحص التسجيل النشط في الخدمة.

- [ ] **Step 2: ولّد الهجرة**

```bash
pnpm --filter @etra/api db:migrate --name access_grants
```
المتوقَّع: هجرة تُنشئ `access_grants`.

- [ ] **Step 3: تأكّد**

```bash
pnpm --filter @etra/api db:generate && pnpm typecheck
```

- [ ] **Step 4: Commit**

```bash
git add apps/api/prisma
git commit -m "feat: مخطط دفتر المقاعد الممنوحة"
```

---

## Task 9: خدمة المنح

**Files:**
- Create: `apps/api/src/modules/access-grants/access-grants.service.ts`
- Create: `apps/api/src/modules/access-grants/access-grants.service.spec.ts`
- Create: `apps/api/src/modules/access-grants/access-grants.module.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `AccessGrant` من Task 8؛ `EnrollmentsService.enrollAfterPayment` و`.revokeAccess`؛ `BootcampsService.noteOversellAtSettlement`
- Produces:
  - `AccessGrantsService.grant({ studentId, courseId, reason, note? }, actorId): Promise<AccessGrant>`
  - `AccessGrantsService.revoke(grantId, actorId): Promise<AccessGrant>`
  - `AccessGrantsService.list({ page?, pageSize? }): Promise<{ items: AccessGrant[]; total: number; totalValue: number }>`

- [ ] **Step 1: اكتب الاختبار الفاشل**

أنشئ `apps/api/src/modules/access-grants/access-grants.service.spec.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessGrantsService } from './access-grants.service';

const STUDENT = '11111111-1111-4111-8111-111111111111';
const COURSE = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';

describe('AccessGrantsService', () => {
  let prisma: any;
  let enrollments: any;
  let bootcamps: any;
  let notifications: any;
  let service: AccessGrantsService;

  beforeEach(() => {
    prisma = {
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: COURSE,
          title: 'معسكر الذكاء',
          price: 330,
          deletedAt: null,
        }),
      },
      user: { findFirst: vi.fn().mockResolvedValue({ id: STUDENT }) },
      accessGrant: {
        create: vi.fn().mockResolvedValue({ id: 'grant-1' }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi.fn().mockResolvedValue({ _sum: { listPriceSnapshot: 0 } }),
      },
      payment: { create: vi.fn() },
    };
    enrollments = {
      hasLiveEnrollment: vi.fn().mockResolvedValue(false),
      enrollAfterPayment: vi.fn().mockResolvedValue({ id: 'enr-1' }),
      revokeAccess: vi.fn().mockResolvedValue(undefined),
    };
    bootcamps = { noteOversellAtSettlement: vi.fn().mockResolvedValue(undefined) };
    notifications = { create: vi.fn().mockResolvedValue(undefined) };
    service = new AccessGrantsService(
      prisma,
      enrollments,
      bootcamps,
      notifications,
    );
  });

  it('⛔ ترفض منح مقعد للنفس', async () => {
    await expect(
      service.grant(
        { studentId: ADMIN, courseId: COURSE, reason: 'فائز مسابقة' },
        ADMIN,
      ),
    ).rejects.toThrow('لا يجوز منح مقعد لنفسك');
  });

  it('⛔ ترفض طالباً مسجّلاً فعلاً', async () => {
    enrollments.hasLiveEnrollment.mockResolvedValue(true);
    await expect(
      service.grant(
        { studentId: STUDENT, courseId: COURSE, reason: 'فائز مسابقة' },
        ADMIN,
      ),
    ).rejects.toThrow('الطالب مسجّل في هذا المعسكر بالفعل');
  });

  it('تُنشئ تسجيلاً ولا تُنشئ دفعة إطلاقاً', async () => {
    await service.grant(
      { studentId: STUDENT, courseId: COURSE, reason: 'فائز مسابقة رمضان' },
      ADMIN,
    );

    expect(enrollments.enrollAfterPayment).toHaveBeenCalledWith(STUDENT, COURSE);
    // جوهر القرار: لا مال ولا دفعة ولا حصة مرشد.
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('تحفظ قيمة المقعد لقطةً وقت المنح', async () => {
    await service.grant(
      { studentId: STUDENT, courseId: COURSE, reason: 'فائز' },
      ADMIN,
    );
    const data = prisma.accessGrant.create.mock.calls[0][0].data;
    expect(Number(data.listPriceSnapshot)).toBe(330);
    expect(data.grantedById).toBe(ADMIN);
    expect(data.enrollmentId).toBe('enr-1');
  });

  it('تُسجّل تجاوز المقاعد ولا تمنع المنحة في معسكر ممتلئ', async () => {
    await service.grant(
      { studentId: STUDENT, courseId: COURSE, reason: 'فائز' },
      ADMIN,
    );
    // `noteOversellAtSettlement` تُسجّل ولا ترمي — بخلاف `ensurePurchasable`.
    expect(bootcamps.noteOversellAtSettlement).toHaveBeenCalledWith(
      COURSE,
      STUDENT,
    );
  });
});
```

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/api/src/modules/access-grants
```
المتوقَّع: فشل — الوحدة غير موجودة.

- [ ] **Step 3: اكتب الخدمة**

أنشئ `apps/api/src/modules/access-grants/access-grants.service.ts`:

```ts
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessGrant } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { BootcampsService } from '../courses/bootcamps.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface GrantAccessInput {
  studentId: string;
  courseId: string;
  reason: string;
  note?: string;
}

/**
 * منح مقعد في معسكر مدفوع بقرار إداري.
 *
 * **ما لا يحدث هنا عمداً:** لا `Payment`، ولا حصة مرشد، ولا أوسمة شراء
 * (`FIRST_PURCHASE` / `PURCHASE_COUNT`)، ولا فاتورة. لم يكن شراءً، وإطلاق
 * أوسمة الشراء عليه كذبٌ على الطالب وعلى الدفتر معاً.
 */
@Injectable()
export class AccessGrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enrollments: EnrollmentsService,
    private readonly bootcamps: BootcampsService,
    private readonly notifications: NotificationsService,
  ) {}

  async grant(
    input: GrantAccessInput,
    actorId: string,
  ): Promise<AccessGrant> {
    if (input.studentId === actorId) {
      throw new BadRequestException('لا يجوز منح مقعد لنفسك');
    }

    const student = await this.prisma.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException('الطالب غير موجود');

    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');

    if (await this.enrollments.hasLiveEnrollment(input.studentId, course.id)) {
      throw new BadRequestException('الطالب مسجّل في هذا المعسكر بالفعل');
    }

    const enrollment = await this.enrollments.enrollAfterPayment(
      input.studentId,
      course.id,
    );

    // `noteOversellAtSettlement` لا `ensurePurchasable`: منحُ فائزٍ مقعداً في
    // معسكر ممتلئ قرارٌ إداري يجب أن ينجح ويُسجَّل التجاوز، لا أن يُرفض. وهو
    // نفس ما يفعله خطّ التسوية للشراء المدفوع.
    await this.bootcamps.noteOversellAtSettlement(course.id, input.studentId);

    const grant = await this.prisma.accessGrant.create({
      data: {
        studentId: input.studentId,
        courseId: course.id,
        grantedById: actorId,
        reason: input.reason,
        note: input.note,
        listPriceSnapshot: course.price,
        enrollmentId: enrollment.id,
      },
    });

    await this.notifications.create({
      userId: input.studentId,
      title: 'فُتح لك معسكر',
      body: `تم فتح «${course.title}» لك. بالتوفيق!`,
    });

    return grant;
  }

  /** سحب المنحة. الدفتر إلحاقي: يُختم السطر ولا يُحذف. */
  async revoke(grantId: string, actorId: string): Promise<AccessGrant> {
    const grant = await this.prisma.accessGrant.findUnique({
      where: { id: grantId },
    });
    if (!grant) throw new NotFoundException('المنحة غير موجودة');
    if (grant.revokedAt) throw new BadRequestException('المنحة مسحوبة مسبقاً');

    await this.enrollments.revokeAccess(
      grant.studentId,
      grant.courseId,
      'سحب منحة',
    );

    return this.prisma.accessGrant.update({
      where: { id: grantId },
      data: { revokedAt: new Date(), revokedById: actorId },
    });
  }

  /**
   * دفتر المنح مع **مجموع القيمة التقديرية** — جواب سؤال المالية «كم مقعد
   * وهبناه وكم يساوي؟».
   */
  async list(options: { page?: number; pageSize?: number } = {}) {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, options.pageSize ?? 50));

    const [items, total, sum] = await Promise.all([
      this.prisma.accessGrant.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          student: { select: { id: true, fullName: true, email: true } },
          course: { select: { id: true, title: true } },
          grantedBy: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.accessGrant.count(),
      this.prisma.accessGrant.aggregate({
        _sum: { listPriceSnapshot: true },
      }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
      totalValue: Number(sum._sum.listPriceSnapshot ?? 0),
    };
  }
}
```

> **قبل الكتابة:** تحقّق من التوقيع الفعلي لـ`NotificationsService.create` (أسماء الحقول قد تختلف) ومن مسار `BootcampsService`، وطابِقها. إن اختلف توقيع الإشعار فعدّل النداء لا الخدمة.

- [ ] **Step 4: اكتب الوحدة وسجّلها**

أنشئ `apps/api/src/modules/access-grants/access-grants.module.ts` يستورد الوحدات التي توفّر `EnrollmentsService` و`BootcampsService` و`NotificationsService` و`PrismaModule`، ويعلن `AccessGrantsService` و`AccessGrantsController` (يُضاف في Task 10). ثم أضف `AccessGrantsModule` إلى `imports` في `apps/api/src/app.module.ts`.

- [ ] **Step 5: شغّل الاختبارات وتأكّد أنها تنجح**

```bash
pnpm test -- apps/api/src/modules/access-grants
pnpm typecheck
```
المتوقَّع: نجاح الخمسة.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/access-grants apps/api/src/app.module.ts
git commit -m "feat: خدمة منح المقاعد المجانية ودفترها"
```

---

## Task 10: مسارات المنح

**Files:**
- Create: `apps/api/src/modules/access-grants/dto/access-grant.dto.ts`
- Create: `apps/api/src/modules/access-grants/access-grants.controller.ts`

**Interfaces:**
- Consumes: `AccessGrantsService` من Task 9؛ `PERMISSIONS.ACCESS_GRANT` و`FINANCE_READ` من Task 1
- Produces: `POST /api/access-grants/admin` · `GET /api/access-grants/admin` · `DELETE /api/access-grants/admin/:id`

- [ ] **Step 1: اكتب المخطط**

أنشئ `apps/api/src/modules/access-grants/dto/access-grant.dto.ts`:

```ts
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * السبب إلزامي: منحةٌ بلا سبب مكتوب لا تُراجَع بعد شهر، ودفترٌ لا يُراجَع لا
 * قيمة له.
 */
export const grantAccessSchema = z.object({
  studentId: z.string().uuid(),
  courseId: z.string().uuid(),
  reason: z.string().trim().min(3).max(200),
  note: z.string().trim().max(512).optional(),
});

export class GrantAccessDto extends createZodDto(grantAccessSchema) {}
```

- [ ] **Step 2: اكتب الموجّه**

أنشئ `apps/api/src/modules/access-grants/access-grants.controller.ts`:

```ts
import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { AccessGrantsService } from './access-grants.service';
import { GrantAccessDto } from './dto/access-grant.dto';

@ApiTags('access-grants')
@ApiBearerAuth()
@Controller('access-grants')
export class AccessGrantsController {
  constructor(private readonly grants: AccessGrantsService) {}

  /** منح مقعد مجاني — الأدمن وحده يملك `access:grant`. */
  @Permissions(PERMISSIONS.ACCESS_GRANT)
  @Post('admin')
  grant(@Body() dto: GrantAccessDto, @CurrentUser('id') actorId: string) {
    return this.grants.grant(
      {
        studentId: dto.studentId,
        courseId: dto.courseId,
        reason: dto.reason,
        note: dto.note,
      },
      actorId,
    );
  }

  /**
   * الدفتر مفتوح لـ`finance:read`: المالية لا تمنح، لكنها **تحتاج أن ترى** ما
   * وُهب وبكم — وإلّا صار في المنصة وصولٌ لا يفسّره أي قيد في دفاترها.
   */
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('pageSize', new DefaultValuePipe(50), ParseIntPipe) pageSize: number,
  ) {
    return this.grants.list({ page, pageSize });
  }

  @Permissions(PERMISSIONS.ACCESS_GRANT)
  @Delete('admin/:id')
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
  ) {
    return this.grants.revoke(id, actorId);
  }
}
```

سجّل الموجّه في `access-grants.module.ts` تحت `controllers`.

- [ ] **Step 3: تأكّد أن المسارات مُحصَّنة تلقائياً**

```bash
pnpm test -- apps/api/test/admin-rbac.e2e.spec.ts
```
المتوقَّع: نجاح — المسح التقط الثلاثة وأثبت منع الطالب وغير المصادَق.

- [ ] **Step 4: تحقّق كامل**

```bash
pnpm --filter @etra/api lint && pnpm typecheck && pnpm --filter @etra/api build
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/access-grants
git commit -m "feat: مسارات منح المقاعد ودفترها"
```

---

## Task 11: اختبار e2e شامل للمسارين الماليين

**Files:**
- Create: `apps/api/test/finance-role.e2e.spec.ts`

**Interfaces:**
- Consumes: كل ما سبق
- Produces: إثبات أن الأثر المالي مطابق للقرارات المعتمدة

- [ ] **Step 1: اكتب الاختبار**

أنشئ `apps/api/test/finance-role.e2e.spec.ts` بالبنية التالية (استعمل مساعدي `e2e-setup` القائمين: `applyTestEnv`, `resetTestSchema`, `createTestApp`, `captureOtpCodes`, `registerAndVerify`, `unwrap`, `hasTestDatabase`):

```ts
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('دور المالية والمقاعد الممنوحة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let financeToken: string;
  let adminToken: string;
  let studentId: string;
  let courseId: string;
  let mentorId: string;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    // أنشئ: محاسباً، وأدمن، وطالباً، ومرشداً، ومعسكراً مدفوعاً بسعر ٣٣٠
    // ورقّ الأدوار عبر prisma.user.update ثم سجّل الدخول لكلٍّ.
    // (اتبع نمط admin-rbac.e2e.spec.ts حرفياً في إنشاء الحسابات وترقيتها.)
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('⛔ المالية لا تسجّل دفعة لنفسها', async () => {
    const financeUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'finance@ops.test' },
    });
    await http()
      .post('/api/payments/admin/manual')
      .set({ Authorization: `Bearer ${financeToken}` })
      .send({
        studentId: financeUser.id,
        courseId,
        amount: 330,
        reference: 'TRF-SELF-1',
        transferredAt: '2026-09-01',
      })
      .expect(400);
  });

  it('التحويل البنكي يمنح الوصول ويقيّد حصة المرشد ويدخل الإيرادات', async () => {
    await http()
      .post('/api/payments/admin/manual')
      .set({ Authorization: `Bearer ${financeToken}` })
      .send({
        studentId,
        courseId,
        amount: 330,
        reference: 'TRF-2026-0001',
        transferredAt: '2026-09-01',
      })
      .expect(201);

    // ١. الطالب صار مسجّلاً
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId, courseId, status: 'ACTIVE' },
    });
    expect(enrollment).not.toBeNull();

    // ٢. الدفعة PAID بمزوّد OFFLINE — فتدخل الإيرادات (status=PAID + paidAt)
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });
    expect(payment.status).toBe('PAID');
    expect(payment.provider).toBe('OFFLINE');
    expect(payment.paidAt).not.toBeNull();

    // ٣. المرشد استلم حصته
    const wallet = await prisma.walletTransaction.findFirst({
      where: { paymentId: payment.id },
    });
    expect(wallet).not.toBeNull();

    // ٤. سطر التدقيق مكتوب
    const audit = await prisma.manualPaymentAudit.findFirst({
      where: { paymentId: payment.id },
    });
    expect(audit?.reference).toBe('TRF-2026-0001');
  });

  it('⛔ رقم المرجع المكرّر يُرفض', async () => {
    await http()
      .post('/api/payments/admin/manual')
      .set({ Authorization: `Bearer ${financeToken}` })
      .send({
        studentId,
        courseId,
        amount: 330,
        reference: 'TRF-2026-0001',
        transferredAt: '2026-09-01',
      })
      .expect(409);
  });

  it('⛔ المالية لا تسترد بتجاوز الضوابط', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });
    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set({ Authorization: `Bearer ${financeToken}` })
      .send({ reason: 'OTHER', note: 'محاولة تجاوز', override: true })
      .expect(403);
  });

  it('⛔ المالية لا تمنح مقعداً', async () => {
    await http()
      .post('/api/access-grants/admin')
      .set({ Authorization: `Bearer ${financeToken}` })
      .send({ studentId, courseId, reason: 'محاولة' })
      .expect(403);
  });

  it('المنحة تفتح الوصول ولا تُنشئ دفعة ولا حصة مرشد', async () => {
    // طالب ثانٍ لم يُسجَّل له شيء
    const winner = await prisma.user.findUniqueOrThrow({
      where: { email: 'winner@ops.test' },
    });
    const paymentsBefore = await prisma.payment.count();
    const walletBefore = await prisma.walletTransaction.count();

    await http()
      .post('/api/access-grants/admin')
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ studentId: winner.id, courseId, reason: 'فائز مسابقة رمضان' })
      .expect(201);

    // ١. وصول حقيقي
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: winner.id, courseId, status: 'ACTIVE' },
    });
    expect(enrollment).not.toBeNull();

    // ٢. **لا دفعة ولا حصة** — جوهر القرار المعتمد
    expect(await prisma.payment.count()).toBe(paymentsBefore);
    expect(await prisma.walletTransaction.count()).toBe(walletBefore);

    // ٣. الدفتر يحمل القيمة التقديرية
    const ledger = unwrap<{ totalValue: number; total: number }>(
      (
        await http()
          .get('/api/access-grants/admin')
          .set({ Authorization: `Bearer ${adminToken}` })
          .expect(200)
      ).body,
    );
    expect(ledger.total).toBe(1);
    expect(ledger.totalValue).toBe(330);
  });

  it('استرداد دفعة OFFLINE يلزم بمرجع عكسي ولا ينادي بوابة', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });

    // بلا مرجع عكسي → رفض
    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ reason: 'REQUESTED_BY_CUSTOMER' })
      .expect(400);

    // بمرجع عكسي → نجاح وسحب الوصول
    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({
        reason: 'REQUESTED_BY_CUSTOMER',
        reverseReference: 'TRF-REV-0001',
      })
      .expect(201);

    const after = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(after.status).toBe('REFUNDED');
  });
});
```

> **ملاحظات تنفيذية:** ١) أسماء نماذج المحفظة (`walletTransaction`) تُطابَق مع المخطط الفعلي قبل الكتابة. ٢) رمز حالة `POST` في هذا المستودع قد يكون `201` أو `200` — اقرأ ما تفعله اختبارات e2e القائمة وطابِقه. ٣) إن سقط اختبار الاسترداد لضوابط النافذة، اضبط `paidAt` عبر prisma قبله بدل تمرير `override`.

- [ ] **Step 2: شغّل الاختبار**

```bash
pnpm test -- apps/api/test/finance-role.e2e.spec.ts
```
المتوقَّع: نجاح الكل. إن تخطّى، اضبط `TEST_DATABASE_URL` — لا تُعلن المهمة منجزةً بلا تشغيل فعلي.

- [ ] **Step 3: Commit**

```bash
git add apps/api/test/finance-role.e2e.spec.ts
git commit -m "test: e2e لدور المالية والتحويلات البنكية والمنح"
```

---

## Task 12: لوحة المالية وتصدير CSV

**Files:**
- Create: `apps/web/prototype/lib/financeCsv.ts`
- Create: `apps/web/prototype/lib/financeCsv.spec.ts`
- Create: `apps/web/prototype/pages/financePortal.tsx`
- Modify: `apps/web/prototype/AppRoutes.tsx`

**Interfaces:**
- Consumes: `GET /api/payments/admin/page` · `/api/payments/admin/summary` · `/api/invoices/admin` · `/api/subscriptions/admin` · `/api/reports/admin/overview`
- Produces: `paymentsToCsv(rows: FinancePaymentRow[]): string`

- [ ] **Step 1: اكتب اختبار CSV الفاشل**

أنشئ `apps/web/prototype/lib/financeCsv.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { paymentsToCsv } from './financeCsv';

describe('paymentsToCsv', () => {
  it('يكتب ترويسة وصفاً لكل دفعة', () => {
    const csv = paymentsToCsv([
      {
        id: 'p1',
        studentName: 'أحمد',
        courseTitle: 'معسكر',
        amount: 330,
        currency: 'SAR',
        status: 'PAID',
        provider: 'OFFLINE',
        reference: 'TRF-1',
        paidAt: '2026-09-01T10:00:00.000Z',
      },
    ]);
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('المبلغ');
    expect(lines[1]).toContain('330');
  });

  it('يهرّب الفواصل وعلامات الاقتباس في النصوص', () => {
    const csv = paymentsToCsv([
      {
        id: 'p2',
        studentName: 'أحمد, "أبو علي"',
        courseTitle: 'معسكر',
        amount: 100,
        currency: 'SAR',
        status: 'PAID',
        provider: 'OFFLINE',
        reference: null,
        paidAt: null,
      },
    ]);
    // اسمٌ فيه فاصلة بلا تهريب يزيح كل الأعمدة بعده في إكسل.
    expect(csv).toContain('"أحمد, ""أبو علي"""');
  });

  it('يبدأ بعلامة BOM ليقرأ إكسل العربية صحيحةً', () => {
    const csv = paymentsToCsv([]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
});
```

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/web/prototype/lib/financeCsv.spec.ts
```
المتوقَّع: فشل — الوحدة غير موجودة.

- [ ] **Step 3: اكتب المحوّل**

أنشئ `apps/web/prototype/lib/financeCsv.ts`:

```ts
export interface FinancePaymentRow {
  id: string;
  studentName: string;
  courseTitle: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  reference: string | null;
  paidAt: string | null;
}

const HEADERS = [
  'المعرّف',
  'الطالب',
  'المعسكر',
  'المبلغ',
  'العملة',
  'الحالة',
  'المزوّد',
  'رقم المرجع',
  'تاريخ الدفع',
] as const;

/** تهريب RFC 4180: حقلٌ فيه فاصلة أو اقتباس أو سطر جديد يُحاط ويُضاعف اقتباسه. */
function cell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * تصدير للمحاسبة. يبدأ بـBOM لأن إكسل على ويندوز يقرأ CSV بترميز النظام بلا
 * هذه العلامة، فتصل الأسماء العربية مشوّهة.
 */
export function paymentsToCsv(rows: FinancePaymentRow[]): string {
  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        cell(row.id),
        cell(row.studentName),
        cell(row.courseTitle),
        cell(row.amount),
        cell(row.currency),
        cell(row.status),
        cell(row.provider),
        cell(row.reference),
        cell(row.paidAt),
      ].join(','),
    );
  }
  return `﻿${lines.join('\n')}\n`;
}
```

- [ ] **Step 4: شغّل الاختبار وتأكّد أنه ينجح**

```bash
pnpm test -- apps/web/prototype/lib/financeCsv.spec.ts
```
المتوقَّع: نجاح الثلاثة.

- [ ] **Step 5: اكتب الشاشة**

أنشئ `apps/web/prototype/pages/financePortal.tsx` على نمط `adminOperations.tsx` — **اقرأه أولاً** وقلّد بنيته وأنماط جلب البيانات وملفات CSS القائمة (`admin-portal.css`, `admin-tables.css`). الشاشة تعرض:

- بطاقات الملخّص من `/api/payments/admin/summary`
- جدول المدفوعات من `/api/payments/admin/page` بفلاتر الحالة والمزوّد والتاريخ
- تبويبات للفواتير والاشتراكات وتقرير الإيرادات
- زر «تصدير CSV» ينادي `paymentsToCsv` وينزّل الملف

**لا تخترع حقولاً لا يردّها الباكند.** إن نقص حقل في الاستجابة فاعرض ما هو موجود، أو وسّع الاستجابة في الباكند صراحةً — لا تلفّق قيمة في الواجهة.

- [ ] **Step 6: أضف المسار وتحقّق من البناء**

في `apps/web/prototype/AppRoutes.tsx` أضف مسار `/finance` للوحة. ثم:

```bash
pnpm --filter @etra/web lint && pnpm --filter @etra/web build
pnpm test
```
المتوقَّع: نجاح الكل.

- [ ] **Step 7: Commit**

```bash
git add apps/web/prototype
git commit -m "feat: لوحة المالية وتصدير CSV"
```

---

## Task 13: نموذج تسجيل التحويل البنكي

**Files:**
- Create: `apps/web/prototype/lib/manualPaymentForm.ts`
- Create: `apps/web/prototype/lib/manualPaymentForm.spec.ts`
- Create: `apps/web/prototype/pages/financeManualPayment.tsx`
- Modify: `apps/web/prototype/AppRoutes.tsx`

**Interfaces:**
- Consumes: `POST /api/payments/admin/manual`
- Produces: `validateManualPayment(values): { ok: true; value: ManualPaymentPayload } | { ok: false; errors: Record<string, string> }`

- [ ] **Step 1: اكتب الاختبار الفاشل**

أنشئ `apps/web/prototype/lib/manualPaymentForm.spec.ts` — اتبع نمط `adminStudentVerificationForm.spec.ts` القائم (**اقرأه أولاً**). غطِّ:

```ts
import { describe, expect, it } from 'vitest';
import { validateManualPayment } from './manualPaymentForm';

const BASE = {
  studentId: '11111111-1111-4111-8111-111111111111',
  courseId: '22222222-2222-4222-8222-222222222222',
  amount: '330',
  reference: 'TRF-2026-0001',
  transferredAt: '2026-09-01',
  note: '',
};

describe('validateManualPayment', () => {
  it('يقبل مدخلاً صحيحاً ويحوّل المبلغ إلى رقم', () => {
    const result = validateManualPayment(BASE);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.amount).toBe(330);
  });

  it('يرفض مبلغاً غير موجب', () => {
    const result = validateManualPayment({ ...BASE, amount: '0' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.amount).toBeTruthy();
  });

  it('يرفض رقم مرجع فارغ', () => {
    const result = validateManualPayment({ ...BASE, reference: '  ' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.reference).toBeTruthy();
  });

  it('يرفض تاريخ تحويل في المستقبل', () => {
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const result = validateManualPayment({ ...BASE, transferredAt: tomorrow });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.transferredAt).toBeTruthy();
  });
});
```

- [ ] **Step 2: شغّل الاختبار وتأكّد أنه يفشل**

```bash
pnpm test -- apps/web/prototype/lib/manualPaymentForm.spec.ts
```

- [ ] **Step 3: اكتب المحقّق**

اكتب `validateManualPayment` بحيث **تطابق رسائلُه ما يرفضه الخادم** في `recordManualPaymentSchema` (Task 6). لا تضف قيداً لا يفرضه الخادم ولا تُسقط قيداً يفرضه — تباعُدهما يعني نموذجاً يقبل ما يرفضه الخادم فيظهر الخطأ بعد الإرسال بلا تفسير.

- [ ] **Step 4: شغّل الاختبار وتأكّد أنه ينجح**

```bash
pnpm test -- apps/web/prototype/lib/manualPaymentForm.spec.ts
```

- [ ] **Step 5: اكتب الشاشة**

أنشئ `apps/web/prototype/pages/financeManualPayment.tsx`: نموذج (طالب، معسكر، مبلغ، رقم مرجع، تاريخ تحويل، ملاحظة) يستعمل `validateManualPayment` قبل الإرسال، ويعرض خطأ الخادم كما هو عند الرفض (خصوصاً `409` للمرجع المكرّر و`400` للتسجيل الذاتي). أضف المسار في `AppRoutes.tsx`.

- [ ] **Step 6: تحقّق**

```bash
pnpm --filter @etra/web lint && pnpm --filter @etra/web build && pnpm test
```

- [ ] **Step 7: Commit**

```bash
git add apps/web/prototype
git commit -m "feat: شاشة تسجيل التحويل البنكي"
```

---

## Task 14: شاشة المقاعد الممنوحة

**Files:**
- Create: `apps/web/prototype/pages/adminAccessGrants.tsx`
- Modify: `apps/web/prototype/AppRoutes.tsx`

**Interfaces:**
- Consumes: `POST/GET/DELETE /api/access-grants/admin` من Task 10

- [ ] **Step 1: اكتب الشاشة**

أنشئ `apps/web/prototype/pages/adminAccessGrants.tsx` على نمط `adminStudentVerification.tsx` (**اقرأه أولاً**):

- **نموذج منح**: طالب + معسكر + سبب (إلزامي) + ملاحظة
- **جدول الدفتر**: الطالب، المعسكر، السبب، من منح، التاريخ، القيمة التقديرية، حالة السحب
- **بطاقة المجموع**: «عدد المقاعد الممنوحة» و«قيمتها التقديرية» من `totalValue`
- **زر سحب** لكل منحة غير مسحوبة، بتأكيد قبل التنفيذ

اعرض في رأس الصفحة سطراً يوضّح أن المقاعد الممنوحة **لا تدخل الإيرادات** — لئلا يقارن أحد هذا المجموع بتقرير الإيرادات ويظنّ أن ثمة نقصاً.

- [ ] **Step 2: أضف المسار**

في `AppRoutes.tsx` أضف مسار `/admin/access-grants`.

- [ ] **Step 3: تحقّق نهائي شامل**

```bash
pnpm --filter @etra/web lint && pnpm --filter @etra/api lint
pnpm typecheck
pnpm --filter @etra/api build && pnpm --filter @etra/web build
pnpm test
```
المتوقَّع: نجاح الكل — بما فيه `admin-rbac.e2e.spec.ts` و`finance-role.e2e.spec.ts`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/prototype
git commit -m "feat: شاشة المقاعد الممنوحة"
```

---

## المراجعة الذاتية للخطة

تغطية المواصفة، قسماً قسماً:

| قسم المواصفة | المهمة |
|---|---|
| ٤.١–٤.٣ الدور والصلاحيات وتوزيعها | Task 1 |
| ٤.٤ تحويل المسارات + استثناء `adminCancel` | Task 2 |
| ٤.٤ حراسة التجاوز داخل الخدمة | Task 3 |
| ٥.١ مخطط التحويل البنكي | Task 4 |
| ٥.٢ تدفّق التسجيل + التحقّقات الخمسة | Tasks 5–6 |
| ٥.٣ استرداد `OFFLINE` | Task 7 |
| ٦.١ مخطط `AccessGrant` | Task 8 |
| ٦.٢ تدفّق المنح + «ما لا يحدث» | Task 9 |
| ٦.٣ الدفتر ومجموع القيمة | Tasks 9–10 |
| ٧ الواجهة (٣ شاشات + CSV) | Tasks 12–14 |
| ٨.١ توسيع مسح الصلاحيات | Task 2 |
| ٨.٢ الحالات الثلاث عشرة | Tasks 1, 3, 5, 7, 9, 11 |

**تناسق الأنواع:** `settlePayment(payment, paid)` علنيّة في Task 5 وتُستهلك فيه · `refundByAdmin` يكتسب وسيطه الرابع في Task 3 ويُمرَّر من الموجّه في Task 2 (بقيمة افتراضية `[]` فلا تنكسر النداءات القائمة) · `reverseReference` يُعرَّف في Task 3 ويُستهلك في Task 7 · `PERMISSIONS.*` كلها من Task 1.

**ترتيب Task 2 و Task 3:** Task 2 يبدّل الحارس فقط ويبقى `tsc` أخضر؛ Task 3
يضيف توقيع الخدمة **ثم** يمرّر الوسائط من الموجّه في نفس المهمة. لكن بينهما
تستطيع المالية أن تسترد بتجاوز الضوابط — فنفّذهما متتاليتين، ولا تدفع Task 2
وحدها إلى الإنتاج.

**Task 12–14 (الواجهة) تعتمد على شكل استجابات الباكند.** الخطة لا تنصّ على
حقول الاستجابة لأنها موجودة في الكود القائم: اقرأ ما يردّه كل مسار فعلاً قبل
كتابة الشاشة، ولا تفترض حقلاً. القاعدة المثبَّتة في هذا المستودع: **لا تختلق
في الواجهة ما لا يعرفه الباكند.**
