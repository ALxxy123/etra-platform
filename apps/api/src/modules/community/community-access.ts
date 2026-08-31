import { ROLES } from '@etra/constants';

/**
 * من يدخل مساحة المجتمع.
 *
 * ### لماذا دالّة نقيّة
 *
 * القاعدة تُقرأ في أربعة مواضع (قائمة الفئات، قائمة المواضيع، فتح موضوع،
 * الردّ)، وتفرّقها بينها يعني ثغرة في الموضع الذي يُنسى. وهي هنا بلا قاعدة
 * بيانات ولا Nest، فتُختبر بكل حالاتها في ملّي ثانية.
 *
 * ### القاعدة
 *
 * المجتمع لمشتركي المعسكرات وحدهم (قرار المالك). فالمساحة تُفتح لـ:
 * تسجيل حيّ في معسكرها، أو مرشدها، أو الإدارة إشرافاً.
 *
 * والفئات العامة القديمة (`courseId === null`) لا تُحذف — إتلاف محتوى قائم
 * لا رجعة فيه — لكنها تصير أرشيفاً لا يراه إلا الأدمن.
 */
export type CommunitySpace = {
  courseId: string | null;
  course?: { mentorId: string | null } | null;
};

export type SpaceViewer = { id: string; role: string };

export function canAccessSpace(
  viewer: SpaceViewer,
  space: CommunitySpace,
  enrolledCourseIds: readonly string[],
): boolean {
  if (viewer.role === ROLES.ADMIN) return true;
  if (!space.courseId) return false;
  if (enrolledCourseIds.includes(space.courseId)) return true;
  return space.course?.mentorId === viewer.id;
}

/** تصفية قائمة مساحات على ما يراه هذا المستخدم. */
export function visibleSpaces<T extends CommunitySpace>(
  viewer: SpaceViewer,
  spaces: readonly T[],
  enrolledCourseIds: readonly string[],
): T[] {
  return spaces.filter((space) =>
    canAccessSpace(viewer, space, enrolledCourseIds),
  );
}
