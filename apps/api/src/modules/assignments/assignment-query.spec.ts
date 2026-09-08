import { describe, expect, it } from 'vitest';
import { listPendingSubmissionsQuerySchema } from './dto/assignment.dto';

/**
 * حدود ترقيم طابور المراجعة.
 *
 * السقف هو ما يمنع الالتفاف على الترقيم كلّه بـ`?pageSize=100000` — أي عودة
 * المشكلة التي جاء الترقيم لحلّها، بمعامل استعلام واحد.
 */
describe('listPendingSubmissionsQuerySchema', () => {
  it('يبدأ من الصفحة الأولى بحجم عشرين حين لا يُطلب شيء', () => {
    expect(listPendingSubmissionsQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
    });
  });

  it('يقبل الأرقام نصّاً — معاملات الاستعلام تصل نصوصاً دائماً', () => {
    expect(
      listPendingSubmissionsQuerySchema.parse({ page: '3', pageSize: '50' }),
    ).toEqual({ page: 3, pageSize: 50 });
  });

  it('يقبل السقف ١٠٠ ويرفض ما فوقه', () => {
    expect(
      listPendingSubmissionsQuerySchema.parse({ pageSize: 100 }).pageSize,
    ).toBe(100);
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ pageSize: 101 }).success,
    ).toBe(false);
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ pageSize: 100_000 }).success,
    ).toBe(false);
  });

  /** صفر وسالب يُنتجان `skip` سالباً — ترفضهما القاعدة، ويُرفضان هنا أولاً. */
  it('يرفض الصفحة أو الحجم غير الموجبين', () => {
    for (const bad of [0, -1, -100]) {
      expect(listPendingSubmissionsQuerySchema.safeParse({ page: bad }).success).toBe(
        false,
      );
      expect(
        listPendingSubmissionsQuerySchema.safeParse({ pageSize: bad }).success,
      ).toBe(false);
    }
  });

  it('يرفض الكسور والنصوص غير الرقمية', () => {
    expect(listPendingSubmissionsQuerySchema.safeParse({ page: 1.5 }).success).toBe(
      false,
    );
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ page: 'صفحة' }).success,
    ).toBe(false);
  });
});
