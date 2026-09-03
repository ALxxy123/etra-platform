import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { describe, expect, it, vi } from 'vitest';
import { CommunityService } from './community.service';

const admin = { id: 'admin-1', role: ROLES.ADMIN } as AuthUser;
const student = { id: 'student-1', role: ROLES.STUDENT } as AuthUser;

const bootcampSpace = {
  id: 'space-1',
  name: 'معسكر الذكاء الاصطناعي',
  slug: 'bootcamp-abc',
  courseId: 'course-1',
  course: { mentorId: 'mentor-1' },
};

function makeService(overrides: Record<string, unknown> = {}) {
  const repository = {
    liveEnrollmentCourseIds: vi.fn().mockResolvedValue([]),
    liveBootcampIds: vi.fn().mockResolvedValue(['course-1', 'course-2']),
    ensureSpacesFor: vi.fn().mockResolvedValue(undefined),
    listCategoriesWithOwner: vi.fn().mockResolvedValue([bootcampSpace]),
    ...overrides,
  };
  return {
    repository,
    service: new CommunityService(
      repository as never,
      {} as never,
      {} as never,
    ),
  };
}

/*
 * رُصد في الإنتاج (2026-09-03): الأدمن ينشر معسكراً ثم يفتح «المجتمع
 * والإشراف» فلا يجد له مساحة ولا تفسيراً. السبب أن ضمان المساحات كان
 * مشروطاً بقائمة تسجيلات المستخدم — والأدمن لا تسجيل له، فالشرط لا يتحقّق
 * أبداً في مساره. المساحة كانت تُخلق فعلياً بأول زيارة **طالب**، وهو ترتيب
 * مقلوب: المشرف آخر من يعلم.
 */
describe('CommunityService.listCategories — ضمان المساحات', () => {
  it('يضمن الأدمن مساحات كل المعسكرات الحيّة لا ما هو مسجَّل فيه', async () => {
    const { repository, service } = makeService();

    await service.listCategories(admin);

    expect(repository.liveBootcampIds).toHaveBeenCalled();
    expect(repository.ensureSpacesFor).toHaveBeenCalledWith([
      'course-1',
      'course-2',
    ]);
  });

  it('لا يستطلع الأدمن تسجيلات لا يملكها', async () => {
    const { repository, service } = makeService();

    await service.listCategories(admin);

    expect(repository.liveEnrollmentCourseIds).not.toHaveBeenCalled();
  });

  it('يضمن الطالب مساحات معسكراته وحدها', async () => {
    const { repository, service } = makeService({
      liveEnrollmentCourseIds: vi.fn().mockResolvedValue(['course-1']),
    });

    await service.listCategories(student);

    expect(repository.ensureSpacesFor).toHaveBeenCalledWith(['course-1']);
    expect(repository.liveBootcampIds).not.toHaveBeenCalled();
  });

  it('لا ينشئ شيئاً لطالب بلا تسجيل حيّ', async () => {
    const { repository, service } = makeService();

    await service.listCategories(student);

    expect(repository.ensureSpacesFor).not.toHaveBeenCalled();
  });

  /** الضمان لا يُغيّر قاعدة الوصول: الطالب غير المسجَّل لا يرى المساحة. */
  it('يبقى الترشيح على قاعدة الوصول بعد الضمان', async () => {
    const { service } = makeService();

    expect(await service.listCategories(student)).toEqual([]);
    expect(await service.listCategories(admin)).toEqual([bootcampSpace]);
  });
});
