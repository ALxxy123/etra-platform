import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';

import { activeEnrollmentWhere } from '../enrollments/enrollment-active';

/**
 * شرط «يملك الطالب وصولاً سارياً لهذا المعسكر» — **مصدر واحد** يقرؤه حارس
 * المحتوى أدناه وتكامل Discord معاً، فلا يفترق دور المجتمع عن الوصول الفعلي.
 */
export function studentCourseEntitlementWhere(now = new Date()) {
  return {
    ...activeEnrollmentWhere(now),
    course: { deletedAt: null, status: 'PUBLISHED' as const },
  };
}

@Injectable()
export class CourseAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * صلاحية إدارة **المحتوى** — لا التجارة.
   *
   * المرشد يدير ما أنشأه، وما أسنده إليه الأدمن عبر `mentorId` (وهو ما يربط
   * المرشد بالمعسكر). السعر والنشر والاسترداد تبقى للأدمن وحده، ولذلك
   * تُحرسها الأدوار على المسارات نفسها لا هذه الدالة.
   */
  async ensureCanManageCourse(user: AuthUser, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { id: true, status: true, createdById: true, mentorId: true },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (user.role === ROLES.ADMIN) return course;
    if (
      user.role === ROLES.MENTOR &&
      (course.createdById === user.id || course.mentorId === user.id)
    ) {
      return course;
    }
    throw new ForbiddenException('ليس لديك صلاحية إدارة هذا المعسكر');
  }

  async ensureCanAccessCourse(user: AuthUser, courseId: string) {
    if (user.role === ROLES.ADMIN || user.role === ROLES.MENTOR) {
      return this.ensureCanManageCourse(user, courseId);
    }
    if (user.role === ROLES.STUDENT) {
      return this.ensureStudentCourseEnrollment(user.id, courseId);
    }
    throw new ForbiddenException('ليس لديك صلاحية الوصول لهذا المعسكر');
  }

  async ensureStudentCourseEnrollment(studentId: string, courseId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId,
        ...studentCourseEntitlementWhere(),
      },
      select: { id: true, courseId: true, expiresAt: true },
    });
    if (!enrollment) {
      throw new ForbiddenException('لست مسجلاً في هذا المعسكر');
    }
    return enrollment;
  }

  /**
   * درس المعاينة المجانية كما يراه **زائر بلا حساب**.
   *
   * الشرطان معاً ولا ثالث لهما: المرشد علّم الدرس `isPreview`، والمعسكر منشور.
   * أي درس آخر يردّ ٤٠٤ نفسها لدرسٍ لا وجود له — المسار العام لا يدلّ على
   * وجود درس مدفوع ولا على عنوانه.
   */
  async findPublicPreviewLesson(lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null, isPreview: true },
      include: { module: { include: { course: true } } },
    });
    if (
      !lesson ||
      lesson.module.deletedAt ||
      lesson.module.course.deletedAt ||
      lesson.module.course.status !== 'PUBLISHED'
    ) {
      throw new NotFoundException('الدرس غير متاح للمعاينة');
    }
    return lesson;
  }

  async ensureCanAccessLesson(user: AuthUser, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      include: { module: { include: { course: true } } },
    });
    if (!lesson || lesson.module.deletedAt || lesson.module.course.deletedAt) {
      throw new NotFoundException('الدرس غير موجود');
    }
    if (
      lesson.isPreview &&
      lesson.module.course.status === 'PUBLISHED' &&
      user.role !== ROLES.AMBASSADOR
    ) {
      return lesson;
    }
    await this.ensureCanAccessCourse(user, lesson.module.courseId);
    return lesson;
  }

  async ensureCanAccessVideo(user: AuthUser, videoId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { bunnyVideoId: videoId, deletedAt: null },
      include: { module: { include: { course: true } } },
    });
    if (!lesson || lesson.module.deletedAt || lesson.module.course.deletedAt) {
      throw new NotFoundException('الفيديو غير موجود');
    }
    if (
      lesson.isPreview &&
      lesson.module.course.status === 'PUBLISHED' &&
      user.role !== ROLES.AMBASSADOR
    ) {
      return { ...lesson, accessExpiresAt: null };
    }
    const access = await this.ensureCanAccessCourse(user, lesson.module.courseId);
    return { ...lesson, accessExpiresAt: 'expiresAt' in access ? access.expiresAt : null };
  }

  /**
   * صلاحية مشاهدة مقطع CranL في درسٍ بعينه — القواعد نفسها لـ`ensureCanAccessVideo`.
   *
   * هناك يُبحث عن الدرس بمعرّف Bunny؛ هنا بالدرس نفسه، ثم يُشترط أن مقطعه
   * المعتمد هو المطلوب. ويعيد `accessExpiresAt` لتُقصّ مهلة الجلسة عليه:
   * اشتراكٌ ينتهي بعد ساعة لا يُعطى رابطاً يعيش ساعتين.
   */
  async ensureCanAccessLessonVideo(user: AuthUser, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      include: { module: { include: { course: true } } },
    });
    if (!lesson || lesson.module.deletedAt || lesson.module.course.deletedAt) {
      throw new NotFoundException('الدرس غير موجود');
    }
    if (
      lesson.isPreview &&
      lesson.module.course.status === 'PUBLISHED' &&
      user.role !== ROLES.AMBASSADOR
    ) {
      return { lesson, accessExpiresAt: null as Date | null };
    }
    const access = await this.ensureCanAccessCourse(user, lesson.module.courseId);
    return {
      lesson,
      accessExpiresAt: ('expiresAt' in access ? access.expiresAt : null) as Date | null,
    };
  }

  async ensureCanReviewSubmission(user: AuthUser, submissionId: string) {
    if (user.role === ROLES.ADMIN) return;
    if (user.role !== ROLES.MENTOR) {
      throw new ForbiddenException('ليس لديك صلاحية مراجعة هذا التسليم');
    }

    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: { assignment: { select: { courseId: true, deletedAt: true } } },
    });
    if (!submission || submission.assignment.deletedAt) {
      throw new NotFoundException('التسليم غير موجود');
    }

    const assignment = await this.prisma.mentorStudent.findFirst({
      where: {
        mentorId: user.id,
        studentId: submission.studentId,
        deletedAt: null,
      },
      select: { id: true },
    });
    // تسجيلٌ **نشط** لا مجرد سطر: السطر يبقى بعد الاسترداد وسحب الوصول، فبقي
    // المرشد يقيّم ويعدّل درجات طالبٍ انتهت علاقته به.
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId: submission.studentId,
        courseId: submission.assignment.courseId,
        ...activeEnrollmentWhere(),
        AND: [{ OR: [{ mentorId: user.id }, { course: { mentorId: user.id } }] }],
      },
      select: { id: true },
    });

    if (!assignment && !enrollment) {
      throw new ForbiddenException('ليس لديك صلاحية مراجعة هذا التسليم');
    }
  }
}
