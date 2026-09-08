import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * مستوى العزل الفعلي لكل صيغة من `$transaction` — **اختبار توصيف** لسلوك
 * Prisma لا لسلوكنا.
 *
 * ## لماذا يستحقّ ملفاً
 *
 * كُتب في هذا المستودع أكثر من مرّة أن وضع `findMany` و`count` في
 * `$transaction([...])` يضمن أنهما من لقطة واحدة. **وهذا غير صحيح مرّتين:**
 *
 *   1. الافتراضي في PostgreSQL هو `READ COMMITTED`، وفيه لكل جملة لقطتها.
 *   2. صيغة المصفوفة **تتجاهل** `isolationLevel` بالكامل — تمريره لا يرفع
 *      شيئاً، لا إلى `RepeatableRead` ولا إلى `Serializable`.
 *
 * فمن قرأ الافتراض ولم يقس، بنى عليه. وهذا الملف يقيس، فيبقى الافتراض
 * مكتوباً بنتيجته لا بالظنّ.
 *
 * وهو اختبار توصيف عمداً: إن أصلحت Prisma الصيغة المصفوفية في إصدار لاحق
 * **فسيسقط هذا الملف** — وذلك هو المقصود، إشارةً لمراجعة كل موضع بُني على
 * السلوك القديم.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى توصيف مستوى العزل.',
  );
}

type IsolationRow = { transaction_isolation: string };

describeE2E('مستوى العزل الفعلي لصيغتي $transaction (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const probe = () =>
    prisma.$queryRaw<IsolationRow[]>`show transaction_isolation`;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('القاعدة نفسها على READ COMMITTED افتراضاً', async () => {
    const [row] = await probe();
    expect(row?.transaction_isolation).toBe('read committed');
  });

  it('صيغة المصفوفة تتجاهل isolationLevel — لا ترفع العزل', async () => {
    const [plain] = await prisma.$transaction([probe()]);
    expect(plain[0]?.transaction_isolation).toBe('read committed');

    const [repeatable] = await prisma.$transaction([probe()], {
      isolationLevel: 'RepeatableRead',
    });
    expect(repeatable[0]?.transaction_isolation).toBe('read committed');

    const [serializable] = await prisma.$transaction([probe()], {
      isolationLevel: 'Serializable',
    });
    expect(serializable[0]?.transaction_isolation).toBe('read committed');
  });

  it('الصيغة التفاعلية وحدها ترفع العزل فعلاً', async () => {
    const asDefault = await prisma.$transaction(
      async (tx) => (await tx.$queryRaw<IsolationRow[]>`show transaction_isolation`)[0],
    );
    expect(asDefault?.transaction_isolation).toBe('read committed');

    const asRepeatable = await prisma.$transaction(
      async (tx) => (await tx.$queryRaw<IsolationRow[]>`show transaction_isolation`)[0],
      { isolationLevel: 'RepeatableRead' },
    );
    expect(asRepeatable?.transaction_isolation).toBe('repeatable read');
  });

  /**
   * الأثر العملي: عدّان متتاليان داخل معاملة تفاعلية على `READ COMMITTED`
   * يريان صفّاً أُدرج بينهما من اتصال آخر، وعلى `RepeatableRead` لا يريانه.
   * هذا ما يجعل «المعاملة تضمن اللقطة» عبارةً خاطئة بلا تحديد المستوى.
   *
   * لا رعشة في التوقيت: الإدراج يقع **بين** جملتين مُنتظَرتين بالترتيب، لا
   * بالتوازي معهما.
   */
  it('يُظهر الفرق العملي بين المستويين على عدّ صفوف', async () => {
    const seenUnderReadCommitted = await prisma.$transaction(async (tx) => {
      const before = await tx.user.count();
      await prisma.user.create({
        data: {
          email: `iso-rc-${Date.now()}@etra.test`,
          passwordHash: 'x',
          fullName: 'قارئ',
          role: 'STUDENT',
        },
      });
      const after = await tx.user.count();
      return { before, after };
    });
    expect(seenUnderReadCommitted.after).toBe(
      seenUnderReadCommitted.before + 1,
    );

    const seenUnderRepeatableRead = await prisma.$transaction(
      async (tx) => {
        const before = await tx.user.count();
        await prisma.user.create({
          data: {
            email: `iso-rr-${Date.now()}@etra.test`,
            passwordHash: 'x',
            fullName: 'قارئ',
            role: 'STUDENT',
          },
        });
        const after = await tx.user.count();
        return { before, after };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    expect(seenUnderRepeatableRead.after).toBe(seenUnderRepeatableRead.before);
  });
});
