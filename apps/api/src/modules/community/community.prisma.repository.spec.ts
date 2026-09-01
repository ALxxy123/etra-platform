import { describe, expect, it, vi } from 'vitest';
import { PrismaCommunityRepository } from './community.prisma.repository';

/**
 * حارس على تكرار مساحة المعسكر.
 *
 * أرشفة المعسكر حذفٌ ناعم لا يُشغّل `onDelete: Cascade`، فتبقى مساحته حيّة.
 * وهي تحرّر الـslug أيضاً فيُعاد إنشاء المعسكر صفّاً جديداً بالعنوان نفسه،
 * و`ensureSpacesFor` ينسخ العنوان اسماً للمساحة — فيرى الطالب **مساحتين
 * بالاسم نفسه**. الاستعلامان يستبعدان المؤرشف حتى لا يقع ذلك مرّة أخرى.
 */
describe('PrismaCommunityRepository archived-course filtering', () => {
  type Args = { where?: Record<string, unknown> };

  function build() {
    const seen: { categories?: Args; enrollments?: Args } = {};
    const prisma = {
      forumCategory: {
        findMany: vi.fn((args: Args) => {
          seen.categories = args;
          return Promise.resolve([]);
        }),
      },
      enrollment: {
        findMany: vi.fn((args: Args) => {
          seen.enrollments = args;
          return Promise.resolve([]);
        }),
      },
    };
    return {
      repository: new PrismaCommunityRepository(prisma as never),
      seen,
    };
  }

  it('يستبعد مساحات المعسكرات المؤرشفة ويُبقي المساحات العامة', async () => {
    const { repository, seen } = build();

    await repository.listCategoriesWithOwner(false);

    expect(seen.categories?.where).toMatchObject({
      deletedAt: null,
      isActive: true,
    });
    // المساحة العامة لا معسكر لها يُؤرشف، فتبقى.
    expect(seen.categories?.where?.OR).toEqual([
      { courseId: null },
      { course: { is: { deletedAt: null } } },
    ]);
  });

  it('لا يَعُدّ تسجيلاً في معسكر مؤرشف', async () => {
    const { repository, seen } = build();

    await repository.liveEnrollmentCourseIds('user-1');

    expect(seen.enrollments?.where).toMatchObject({
      studentId: 'user-1',
      deletedAt: null,
      course: { deletedAt: null },
    });
  });
});
