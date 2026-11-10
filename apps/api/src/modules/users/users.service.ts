import { randomBytes } from "node:crypto";
import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { Prisma, User } from "@prisma/client";
import type { Role, UserStatus } from "@etra/constants";
import type { PaginatedResult } from "@etra/types";
import { PrismaService } from "../../database/prisma/prisma.service";
import { pendingForMentorWhere } from "../assignments/mentor-review-scope";
import { activeEnrollmentWhere } from "../enrollments/enrollment-active";
import { USERS_REPOSITORY, type IUsersRepository } from "./users.repository";
import { DiscordAccessService } from "../discord/discord-access.service";
import { isMissingTotpTable } from "../auth/totp.service";

/** يحذف الحقول الحساسة قبل إرجاع المستخدم للعميل */
export type SafeUser = Omit<User, "passwordHash">;

function toSafeUser(user: User): SafeUser {
  const { passwordHash: _omit, ...safe } = user;
  return safe;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(USERS_REPOSITORY)
    private readonly users: IUsersRepository,
    private readonly prisma: PrismaService,
    // إيقاف الحساب أو حذفه يسحب أدوار مجتمع Discord — لا يُنتظر ولا يرمي.
    @Optional() private readonly discord?: DiscordAccessService,
  ) {}

  async findByIdOrThrow(id: string): Promise<SafeUser> {
    const user = await this.users.findById(id);
    if (!user) throw new NotFoundException("المستخدم غير موجود");
    return toSafeUser(user);
  }

  async list(params: {
    page: number;
    pageSize: number;
    where?: Prisma.UserWhereInput;
  }): Promise<PaginatedResult<SafeUser & { totpEnabled: boolean }>> {
    const page = Math.max(1, params.page);
    const pageSize = Math.min(100, Math.max(1, params.pageSize));
    const [items, total] = await this.users.list({
      skip: (page - 1) * pageSize,
      take: pageSize,
      where: params.where,
    });
    // حالة التحقق بخطوتين لحسابات الطاقم فقط — هي وحدها من يملكه، فلا يُسأل
    // الجدول عن صفحة كلها طلاب. الحالة لا السرّ: `UserTotp` لا يغادر خدمته.
    const staffIds = items
      .filter((user) => user.role === "ADMIN" || user.role === "FINANCE")
      .map((user) => user.id);
    // الهجرة يدوية وقد تتأخر عن النشر: بلا جدول لا أحد مفعّل، والقائمة تبقى تعمل.
    const withTotp = new Set<string>(
      staffIds.length
        ? (
            await this.prisma.userTotp
              .findMany({
                where: { userId: { in: staffIds }, enabledAt: { not: null } },
                select: { userId: true },
              })
              .catch((error: unknown) => {
                if (isMissingTotpTable(error)) return [];
                throw error;
              })
          ).map((row) => row.userId)
        : [],
    );
    return {
      items: items.map((user) => ({
        ...toSafeUser(user),
        totpEnabled: withTotp.has(user.id),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async softDelete(id: string): Promise<SafeUser> {
    await this.findByIdOrThrow(id);
    const deleted = toSafeUser(await this.users.softDelete(id));
    this.discord?.entitlementChanged(id);
    return deleted;
  }

  async adminSummary() {
    const [
      totalUsers,
      activeUsers,
      pendingUsers,
      suspendedUsers,
      students,
      mentors,
      ambassadors,
      admins,
      finance,
    ] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null, status: "ACTIVE" } }),
      this.prisma.user.count({ where: { deletedAt: null, status: "PENDING" } }),
      this.prisma.user.count({
        where: { deletedAt: null, status: "SUSPENDED" },
      }),
      this.prisma.user.count({ where: { deletedAt: null, role: "STUDENT" } }),
      this.prisma.user.count({ where: { deletedAt: null, role: "MENTOR" } }),
      this.prisma.user.count({
        where: { deletedAt: null, role: "AMBASSADOR" },
      }),
      this.prisma.user.count({ where: { deletedAt: null, role: "ADMIN" } }),
      // بدونه لا يساوي مجموع أدوار الرسم «إجمالي المستخدمين» بجواره.
      this.prisma.user.count({ where: { deletedAt: null, role: "FINANCE" } }),
    ]);

    return {
      totalUsers,
      activeUsers,
      pendingUsers,
      suspendedUsers,
      byRole: { students, mentors, ambassadors, admins, finance },
    };
  }

  async mentorDashboard(mentorId: string) {
    const labAssignments = await this.prisma.guidanceLabAssignment.findMany({
      where: { mentorId, revokedAt: null },
      select: { trackId: true },
    });
    const labTracks = await this.prisma.guidanceTrack.findMany({
      where: {
        id: { in: labAssignments.map((a) => a.trackId) },
        deletedAt: null,
      },
      select: { id: true },
    });
    // Authoring a track does not grant access to every learner's submissions.
    // Match the lab review queue: only the mentor's current student assignments.
    const studentAssignments = await this.prisma.guidanceMentorAssignment.findMany({
      where: {
        status: "ACTIVE",
        mentor: {
          userId: mentorId,
          status: "ACTIVE",
          user: { status: "ACTIVE", deletedAt: null },
        },
      },
      select: { enrollmentId: true, enrollment: { select: { trackId: true } } },
    });
    const pendingLabSubmissions = await this.prisma.guidanceLabAttempt.count({
      where: {
        enrollmentId: { in: studentAssignments.map((a) => a.enrollmentId) },
        status: "submitted",
      },
    });
    const accessibleLabTracks = new Set([
      ...labTracks.map((t) => t.id),
      ...studentAssignments.map((a) => a.enrollment.trackId),
    ]);
    const reviewScope = await this.prisma.enrollment.findMany({
      where: { mentorId, ...activeEnrollmentWhere() },
      select: { studentId: true, courseId: true },
    });
    const [students, pendingSubmissions, reviewedSubmissions] =
      await Promise.all([
        this.listStudentsForMentor(mentorId),
        // الشرط نفسه الذي يبني طابور المراجعة — كان هنا شرطٌ أضيق يُغفل طلاب
        // المعسكر، فيقول العدّاد «لا شيء» والطابور ممتلئ.
        this.prisma.assignmentSubmission.count({
          where: pendingForMentorWhere(mentorId, reviewScope),
        }),
        this.prisma.assignmentSubmission.count({
          where: { reviewedById: mentorId },
        }),
      ]);

    return {
      totalStudents: students.length,
      pendingSubmissions,
      pendingLabSubmissions,
      labTrackCount: accessibleLabTracks.size,
      reviewedSubmissions,
      recentStudents: students.slice(0, 6),
    };
  }

  /**
   * ملف الطالب كما يراه مرشده — **في حدود إرشاده**.
   *
   * البوابة علاقة قائمة (إسناد مباشر أو تسجيل نشط يتبعه). وما وراءها يُقيَّد
   * بالنطاق: كان يكفي تسجيلٌ واحد مع المرشد ليرى كل تسجيلات الطالب وكل
   * تسليماته بدرجاتها وتعليقاتها، ومنها ما صحّحه مرشدون آخرون لدورات لا شأن
   * له بها.
   *
   * - **إسناد مباشر** (`MentorStudent`): إرشادٌ شامل للطالب بقرار الأدمن ⇒
   *   الملف كاملاً.
   * - **غير ذلك**: دورات الطالب التي يرشده فيها هذا المرشد (بالتسجيل أو
   *   بإسناد الدورة إليه)، وتسليماته في تلك الدورات وحدها.
   * - الجلسات: ما قدّمه هذا المرشد وحده في الحالتين.
   */
  async mentorStudentDetail(mentorId: string, studentId: string) {
    const link = await this.prisma.user.findFirst({
      where: {
        id: studentId,
        deletedAt: null,
        role: "STUDENT",
        OR: [
          { assignedMentors: { some: { mentorId, deletedAt: null } } },
          // يوافق «طلابي»: من سُحب وصوله لا يُفتح ملفّه برابطٍ محفوظ.
          { enrollments: { some: { mentorId, ...activeEnrollmentWhere() } } },
        ],
      },
      select: {
        id: true,
        assignedMentors: {
          where: { mentorId, deletedAt: null },
          select: { mentorId: true },
        },
      },
    });
    if (!link) {
      throw new NotFoundException("الطالب غير مرتبط بهذا المرشد");
    }

    const direct = (link.assignedMentors?.length ?? 0) > 0;
    const courseIds = direct
      ? null
      : (
          await this.prisma.enrollment.findMany({
            where: {
              studentId,
              deletedAt: null,
              OR: [{ mentorId }, { course: { mentorId } }],
            },
            select: { courseId: true },
          })
        ).map((row) => row.courseId);
    const inScope = courseIds === null ? {} : { courseId: { in: courseIds } };

    const student = await this.prisma.user.findFirst({
      where: { id: studentId, deletedAt: null },
      select: {
        id: true,
        fullName: true,
        email: true,
        avatarUrl: true,
        status: true,
        lastLoginAt: true,
        enrollments: {
          where: { deletedAt: null, ...inScope },
          orderBy: { enrolledAt: "desc" },
          select: {
            id: true,
            status: true,
            progressPercent: true,
            enrolledAt: true,
            completedAt: true,
            course: { select: { id: true, title: true } },
          },
        },
        submissions: {
          where: courseIds === null ? {} : { assignment: inScope },
          orderBy: { updatedAt: "desc" },
          select: {
            id: true,
            status: true,
            score: true,
            feedback: true,
            submittedAt: true,
            reviewedAt: true,
            assignment: { select: { id: true, title: true } },
          },
        },
        sessionParticipation: {
          where: { session: { mentorId, deletedAt: null } },
          orderBy: { session: { startAt: "desc" } },
          select: {
            attended: true,
            goals: true,
            session: {
              select: {
                id: true,
                title: true,
                status: true,
                startAt: true,
                endAt: true,
              },
            },
          },
        },
      },
    });

    if (!student) {
      throw new NotFoundException("الطالب غير مرتبط بهذا المرشد");
    }
    return student;
  }

  async updateRole(id: string, role: Role): Promise<SafeUser> {
    await this.findByIdOrThrow(id);
    const ambassadorCode =
      role === "AMBASSADOR" ? await this.generateAmbassadorCode() : undefined;

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        // من خرج من دور المرشد يخرج من صفحة المرشدين معه: قيمة نشرٍ معلّقة
        // كانت ستعيده للصفحة لحظة عودته مرشداً دون قرار جديد.
        data: {
          role,
          ...(role === "MENTOR" ? {} : { mentorPublishedAt: null }),
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.wallet.upsert({
        where: { userId: id },
        update: {},
        create: { userId: id },
      });

      if (role === "MENTOR") {
        await tx.mentorProfile.upsert({
          where: { userId: id },
          update: {},
          create: { userId: id, expertise: [] },
        });
      }

      if (role === "AMBASSADOR") {
        await tx.ambassadorProfile.upsert({
          where: { userId: id },
          update: {},
          create: { userId: id, code: ambassadorCode ?? `ETRA${Date.now()}` },
        });
      }

      return updated;
    });

    return toSafeUser(user);
  }

  async updateStatus(id: string, status: UserStatus): Promise<SafeUser> {
    await this.findByIdOrThrow(id);
    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id }, data: { status } });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return updated;
    });
    this.discord?.entitlementChanged(id);
    return toSafeUser(user);
  }

  /**
   * منح/سحب إعفاء حساب بعينه من رمز الدخول.
   *
   * السحب لا يكتفي بتصفير العَلَم: يُبطل جلسات الحساب أيضاً. الأدمن الذي يسحب
   * الإعفاء يسحبه عادةً لأن الحساب لم يعد موثوقاً به، وجلسةٌ حيّة أُنشئت تحت
   * الإعفاء كانت ستبقى شهراً بعد سحبه.
   *
   * والمنح لا يمسّ الجلسات: لا شيء فيه يقلّل الثقة بجلسةٍ قائمة.
   *
   * الحساب المحذوف مرفوض ضمناً — `findByIdOrThrow` يمرّ عبر مستودع يستبعد
   * المحذوفين.
   */
  async setLoginOtpExempt(
    id: string,
    exempt: boolean,
    grantedById: string,
  ): Promise<SafeUser> {
    await this.findByIdOrThrow(id);

    const data = exempt
      ? { loginOtpExemptAt: new Date(), loginOtpExemptById: grantedById }
      : { loginOtpExemptAt: null, loginOtpExemptById: null };

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...data,
          ...(!exempt ? { sessionVersion: { increment: 1 } } : {}),
        },
      });
      if (!exempt) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return updated;
    });
    return toSafeUser(user);
  }

  async assignMentor(
    studentId: string,
    params: { mentorId: string; courseId?: string },
  ) {
    const [student, mentor] = await this.prisma.$transaction([
      this.prisma.user.findFirst({
        where: { id: studentId, role: "STUDENT", deletedAt: null },
      }),
      this.prisma.user.findFirst({
        where: { id: params.mentorId, role: "MENTOR", deletedAt: null },
      }),
    ]);
    if (!student) throw new NotFoundException("الطالب غير موجود");
    if (!mentor) throw new NotFoundException("المرشد غير موجود");

    // الإسناد لمعسكر يغيّر التسجيل وحده؛ العلاقة العامة تمنح ملف الطالب كله.
    // نحافظ على أي إرشاد شامل قائم، ولا ننشئه ضمناً من طلب محدد بمعسكر.
    return this.prisma.$transaction(async (tx) => {
      const assignment = params.courseId
        ? null
        : await tx.mentorStudent.upsert({
            where: {
              mentorId_studentId: { mentorId: params.mentorId, studentId },
            },
            update: { deletedAt: null },
            create: { mentorId: params.mentorId, studentId },
          });

      const enrollments = await tx.enrollment.updateMany({
        where: {
          studentId,
          ...activeEnrollmentWhere(),
          ...(params.courseId ? { courseId: params.courseId } : {}),
          course: { deletedAt: null },
        },
        data: { mentorId: params.mentorId },
      });

      if (params.courseId && enrollments.count === 0) {
        throw new NotFoundException("لا يوجد تسجيل نشط للطالب في هذا المعسكر");
      }
      return { assignment, linkedEnrollments: enrollments.count };
    });
  }

  /** تحديث الملف الشخصي للمستخدم الحالي */
  async updateProfile(
    id: string,
    data: {
      fullName?: string;
      phone?: string;
      bio?: string;
      avatarUrl?: string;
    },
  ): Promise<SafeUser> {
    await this.findByIdOrThrow(id);
    // نتجاهل القيم الفارغة حتى لا نمسح حقولاً بالخطأ
    const patch: Prisma.UserUpdateInput = {};
    if (data.fullName) patch.fullName = data.fullName;
    if (data.phone !== undefined) patch.phone = data.phone || null;
    if (data.bio !== undefined) patch.bio = data.bio || null;
    if (data.avatarUrl !== undefined) patch.avatarUrl = data.avatarUrl || null;
    return toSafeUser(await this.users.update(id, patch));
  }

  async listStudentsForMentor(mentorId: string) {
    const [directAssignments, enrollmentAssignments] =
      await this.prisma.$transaction([
        this.prisma.mentorStudent.findMany({
          where: { mentorId, deletedAt: null },
          orderBy: { assignedAt: "desc" },
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                email: true,
                avatarUrl: true,
                status: true,
                lastLoginAt: true,
                enrollments: {
                  where: { deletedAt: null },
                  orderBy: { enrolledAt: "desc" },
                  take: 1,
                  include: { course: { select: { title: true } } },
                },
              },
            },
          },
        }),
        // الملغاة (سحب وصول أو استرداد) والمنتهية ليست من طلاب المرشد.
        this.prisma.enrollment.findMany({
          where: { mentorId, ...activeEnrollmentWhere() },
          orderBy: { enrolledAt: "desc" },
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                email: true,
                avatarUrl: true,
                status: true,
                lastLoginAt: true,
              },
            },
            course: { select: { title: true } },
          },
        }),
      ]);

    const byStudent = new Map<
      string,
      {
        id: string;
        name: string;
        email: string;
        avatarUrl: string | null;
        status: string;
        track: string;
        progress: number;
        lastActive: Date | null;
      }
    >();

    directAssignments.forEach((row) => {
      const latest = row.student.enrollments[0];
      byStudent.set(row.student.id, {
        id: row.student.id,
        name: row.student.fullName,
        email: row.student.email,
        avatarUrl: row.student.avatarUrl,
        status: row.student.status,
        track: latest?.course.title ?? "غير محدد",
        progress: latest?.progressPercent ?? 0,
        lastActive: row.student.lastLoginAt,
      });
    });

    enrollmentAssignments.forEach((row) => {
      byStudent.set(row.student.id, {
        id: row.student.id,
        name: row.student.fullName,
        email: row.student.email,
        avatarUrl: row.student.avatarUrl,
        status: row.student.status,
        track: row.course.title,
        progress: row.progressPercent,
        lastActive: row.student.lastLoginAt,
      });
    });

    return Array.from(byStudent.values());
  }

  private async generateAmbassadorCode(): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const code = `ETRA${randomBytes(3).toString("hex").toUpperCase()}`;
      const exists = await this.prisma.ambassadorProfile.findUnique({
        where: { code },
      });
      if (!exists) return code;
    }
    return `ETRA${Date.now().toString(36).toUpperCase()}`;
  }
}
