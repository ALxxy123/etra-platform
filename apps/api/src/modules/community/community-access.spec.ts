import { describe, expect, it } from 'vitest';
import { ROLES } from '@etra/constants';
import { canAccessSpace, type CommunitySpace } from './community-access';

const STUDENT = { id: 'user-1', role: ROLES.STUDENT };
const MENTOR = { id: 'mentor-1', role: ROLES.MENTOR };
const ADMIN = { id: 'admin-1', role: ROLES.ADMIN };

const BOOTCAMP_SPACE: CommunitySpace = {
  courseId: 'course-1',
  course: { mentorId: 'mentor-1' },
};

/** أرشيف: فئة عامة قديمة بلا معسكر. */
const LEGACY_SPACE: CommunitySpace = { courseId: null, course: null };

describe('canAccessSpace', () => {
  /*
   * قرار المالك: المجتمع لمشتركي المعسكرات وحدهم. من لم يشترِ لا يرى محتوى
   * المساحة — لا مواضيعها ولا ردودها.
   */
  it('يمنع من لا تسجيل له في المعسكر', () => {
    expect(canAccessSpace(STUDENT, BOOTCAMP_SPACE, [])).toBe(false);
  });

  it('يسمح لمن له تسجيل حيّ في المعسكر', () => {
    expect(canAccessSpace(STUDENT, BOOTCAMP_SPACE, ['course-1'])).toBe(true);
  });

  it('لا يخلط المعسكرات: تسجيل في معسكر لا يفتح مساحة غيره', () => {
    expect(canAccessSpace(STUDENT, BOOTCAMP_SPACE, ['course-9'])).toBe(false);
  });

  it('يسمح لمرشد المعسكر ولو لم يكن مسجَّلاً فيه', () => {
    expect(canAccessSpace(MENTOR, BOOTCAMP_SPACE, [])).toBe(true);
  });

  /* مرشدٌ لمعسكر آخر ليس مشرفاً على هذا. */
  it('يمنع مرشداً ليس مرشد هذا المعسكر', () => {
    expect(
      canAccessSpace({ id: 'mentor-2', role: ROLES.MENTOR }, BOOTCAMP_SPACE, []),
    ).toBe(false);
  });

  it('يسمح للإدارة في كل مساحة — إشرافاً', () => {
    expect(canAccessSpace(ADMIN, BOOTCAMP_SPACE, [])).toBe(true);
    expect(canAccessSpace(ADMIN, LEGACY_SPACE, [])).toBe(true);
  });

  /*
   * الفئات العامة القديمة لا تُحذف (لا نُتلف محتوى قائماً) لكنها لا تُعرض
   * للطلاب بعد قرار حصر المجتمع بالمعسكرات — تبقى أرشيفاً يراه الأدمن.
   */
  it('يُخفي الفئات العامة القديمة عن غير الإدارة', () => {
    expect(canAccessSpace(STUDENT, LEGACY_SPACE, ['course-1'])).toBe(false);
    expect(canAccessSpace(MENTOR, LEGACY_SPACE, [])).toBe(false);
  });
});
