import { describe, expect, it, vi } from 'vitest';
import { CoursesService } from './courses.service';

function makeService(overrides: {
  list?: ReturnType<typeof vi.fn>;
  findPublicBySlug?: ReturnType<typeof vi.fn>;
}) {
  const repository = {
    list: overrides.list ?? vi.fn().mockResolvedValue([[], 0]),
    findPublicBySlug: overrides.findPublicBySlug ?? vi.fn(),
  };
  const access = { ensureCanManageCourse: vi.fn() };
  const service = new CoursesService(repository as never, access as never);
  return { service, repository };
}

/*
 * سقط وصفُ «فصل المعسكرات عن كتالوج الدورات» بأكمله مع حذف الدورات:
 * اختباراته كانت تحرس `getBySlugOrThrow` وفلترَ `kind: COURSE` في القائمة
 * العامة، وقد حُذف كلاهما — لم يبقَ كتالوجُ دورات يُفصَل عنه شيء. حجبُ
 * المسودّة وعدمُ تسريب الحقول الخاصة ما زالا مغطّيين في
 * `courses.service.spec.ts` و`bootcamps.service.spec.ts`.
 */

/**
 * كتالوج المتجر — **كل ما يُباع**.
 *
 * لا فلتر نوع بعد حذف الدورات: كل صفّ في `courses` معسكر، ومرشّحٌ خيارُه
 * واحد يُوهم بتصنيفٍ لا وجود له. والاختبار أدناه يحرس ألّا يعود الفلتر
 * خِلسةً فيُفرِّغ المتجر كما فعل يوم كان `kind: 'COURSE'` ثابتاً هنا.
 */
describe('CoursesService — مرشّحات كتالوج المتجر', () => {
  const whereOf = (list: ReturnType<typeof vi.fn>) =>
    (list.mock.calls[0]?.[0] as { where: Record<string, unknown> }).where;
  const orderOf = (list: ReturnType<typeof vi.fn>) =>
    (list.mock.calls[0]?.[0] as { orderBy?: unknown }).orderBy;

  it('لا فلتر نوع البتّة — المتجر يعرض كل ما يُباع', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10 });

    const where = whereOf(list);
    expect(where.status).toBe('PUBLISHED');
    expect(where).not.toHaveProperty('kind');
  });

  it('مرشّح «مجاني» يلتقط `isFree` والسعر الصفري معاً', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10, priceBand: 'free' });

    expect(whereOf(list).OR).toEqual([{ isFree: true }, { price: 0 }]);
  });

  it('نطاقات المدّة تستبعد الصفر — «غير محدّدة» ليست «قصيرة»', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10, durationBand: 'short' });

    expect(whereOf(list).durationMinutes).toEqual({ gt: 0, lte: 600 });
  });

  it('الترتيب يصل إلى الاستعلام لا يُطبَّق على الصفحة المحمّلة', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10, sort: 'priceAsc' });

    expect(orderOf(list)).toEqual({ price: 'asc' });
  });

  it('بلا مرشّحات: لا شروط سعر أو مدّة مقحَمة', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10 });

    const where = whereOf(list);
    expect(where).not.toHaveProperty('OR');
    expect(where).not.toHaveProperty('durationMinutes');
    expect(orderOf(list)).toBeUndefined();
  });
});
