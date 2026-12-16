import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Assignment, AssignmentSubmission } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import {
  buildPaginatedResult,
  type PaginatedResult,
} from '../../common/interfaces/paginated-result.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CourseAccessService,
  studentCourseEntitlementWhere,
} from '../courses/course-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CertificateDispatcher } from '../certificates/certificate.dispatcher';
import {
  loadMentorReviewScope,
  pendingForMentorWhere,
} from './mentor-review-scope';
import { recordSubmissionEvent } from './submission-history';
import type {
  CreateAssignmentDto,
  ListPendingSubmissionsQuery,
  SubmitAssignmentDto,
  UpdateAssignmentDto,
} from './dto/assignment.dto';

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly access: CourseAccessService,
    private readonly certificates: CertificateDispatcher,
  ) {}

  async listForCourse(courseId: string, user: AuthUser): Promise<Assignment[]> {
    await this.access.ensureCanAccessCourse(user, courseId);
    const where = { courseId, deletedAt: null };
    const orderBy = { createdAt: 'asc' } as const;
    // عدد التسليمات للمرشد وحده: يعرف به من سلّم قبل الموعد، والطالب لا يعنيه
    // نشاط زملائه.
    if (user.role === 'STUDENT') {
      return this.prisma.assignment.findMany({ where, orderBy });
    }
    return this.prisma.assignment.findMany({
      where,
      orderBy,
      include: {
        _count: {
          select: { submissions: { where: { status: { not: 'PENDING' } } } },
        },
      },
    });
  }

  async create(dto: CreateAssignmentDto, user: AuthUser): Promise<Assignment> {
    const course = await this.prisma.course.findFirst({
      where: { id: dto.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    await this.access.ensureCanManageCourse(user, dto.courseId);
    await this.ensureLessonBelongsToCourse(dto.lessonId, dto.courseId);

    return this.prisma.assignment.create({
      data: {
        ...dto,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : dto.dueAt,
      },
    });
  }

  async update(
    id: string,
    dto: UpdateAssignmentDto,
    user: AuthUser,
  ): Promise<Assignment> {
    const assignment = await this.ensureAssignment(id);
    await this.access.ensureCanManageCourse(user, assignment.courseId);
    await this.ensureLessonBelongsToCourse(dto.lessonId, assignment.courseId);
    return this.prisma.assignment.update({
      where: { id },
      data: {
        ...dto,
        dueAt:
          dto.dueAt === null
            ? null
            : dto.dueAt
              ? new Date(dto.dueAt)
              : undefined,
      },
    });
  }

  async delete(id: string, user: AuthUser): Promise<Assignment> {
    const assignment = await this.ensureAssignment(id);
    await this.access.ensureCanManageCourse(user, assignment.courseId);
    return this.prisma.assignment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /** تسليم الطالب لمهمة → إشعار المرشد المشرف (إن وُجد) */
  async submit(
    studentId: string,
    assignmentId: string,
    dto: SubmitAssignmentDto,
  ): Promise<AssignmentSubmission> {
    const assignment = await this.prisma.assignment.findFirst({
      where: { id: assignmentId, deletedAt: null },
    });
    if (!assignment) throw new NotFoundException('المهمة غير موجودة');
    await this.access.ensureStudentCourseEnrollment(
      studentId,
      assignment.courseId,
    );

    /*
     * إعادة التسليم تصفّر المراجعة على الصفّ — والنسخة السابقة بتقييمها تبقى
     * في `AssignmentSubmissionEvent` (لقطة «قبل»)، فلا يضيع عمل ولا درجة.
     *
     * وبعد التقييم النهائي (`GRADED`) يُقفل التسليم: الطالب لا يمحو درجةً
     * مُنحت. طريق نسخة جديدة هو «إعادة فتح التسليم» من المرشد (`RETURNED`).
     *
     * الكتابة مشروطة بنسخة الصفّ (`version`): تسليمٌ يتزامن مع تقييم المرشد
     * لا يدهس أحدهما الآخر بصمت — الخاسر يتلقّى 409 ويعيد بعد التحديث.
     */
    const submission = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId, studentId } },
      });
      if (previous?.status === 'GRADED') {
        throw new BadRequestException(
          'قُيّمت هذه المهمة نهائياً — تواصل مع مرشدك إن احتجت تعديلها',
        );
      }
      const now = new Date();
      const content = dto.content ?? null;
      const fileUrl = dto.fileUrl ?? null;
      let saved;
      if (!previous) {
        saved = await tx.assignmentSubmission.create({
          data: {
            assignmentId,
            studentId,
            content,
            fileUrl,
            status: 'SUBMITTED',
            submittedAt: now,
          },
        });
      } else {
        // مسوّدة لم تُرسل قط ليست «نسخة» جديدة؛ ما سواها يُعدّ إعادة تسليم.
        const resubmission = previous.status !== 'PENDING';
        const written = await tx.assignmentSubmission.updateMany({
          where: { id: previous.id, version: previous.version },
          data: {
            content,
            fileUrl,
            status: 'SUBMITTED',
            submittedAt: now,
            score: null,
            certificatePassed: null,
            feedback: null,
            reviewedById: null,
            reviewedAt: null,
            reopenReason: null,
            reopenInstructions: null,
            resubmitDueAt: null,
            ...(resubmission ? { attempt: { increment: 1 } } : {}),
            version: { increment: 1 },
          },
        });
        if (written.count !== 1)
          throw new ConflictException(
            'تغيّر تسليمك للتوّ (ربما يقيّمه المرشد الآن) — حدّث الصفحة ثم أعد الإرسال',
          );
        saved = await tx.assignmentSubmission.findUniqueOrThrow({
          where: { id: previous.id },
        });
      }
      await recordSubmissionEvent(tx, {
        before: previous,
        after: saved,
        courseId: assignment.courseId,
        actor: { id: studentId, role: 'STUDENT' },
        type: previous && previous.status !== 'PENDING' ? 'RESUBMITTED' : 'SUBMITTED',
        metadata: previous?.reopenedAt
          ? { afterReopen: true, reopenedAt: previous.reopenedAt.toISOString() }
          : undefined,
      });
      return saved;
    });
    const isResubmission = submission.attempt > 1;

    // إشعار المرشد المشرف على الطالب في هذه الدورة
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId: assignment.courseId,
        ...activeEnrollmentWhere(),
      },
    });
    const mentorId =
      enrollment?.mentorId ??
      (
        await this.prisma.course.findUnique({
          where: { id: assignment.courseId },
          select: { mentorId: true },
        })
      )?.mentorId;
    if (mentorId) {
      await this.notifications
        .create({
          userId: mentorId,
          type: 'ASSIGNMENT',
          title: isResubmission ? 'نسخة معدّلة من تسليم' : 'تسليم مهمة جديد',
          message: isResubmission
            ? `أرسل طالب نسخة معدّلة (رقم ${submission.attempt}) من "${assignment.title}" — عادت إلى «بانتظار التقييم»`
            : `قام طالب بتسليم مهمة "${assignment.title}"`,
          data: { submissionId: submission.id, assignmentId },
        })
        .catch(() => undefined);
      this.realtime.emitToUser(mentorId, SOCKET_EVENTS.ASSIGNMENT_SUBMITTED, {
        submissionId: submission.id,
        assignmentId,
      });
    }

    if (assignment.isRequired && enrollment) {
      await this.certificates
        .dispatch({
          enrollmentId: enrollment.id,
          studentId,
          courseId: assignment.courseId,
        })
        .catch(() => undefined);
    }

    return submission;
  }

  /**
   * قائمة التسليمات بانتظار المراجعة (للمرشد).
   *
   * الشرط `OR` لا `assignedMentors` وحده: الإسناد المباشر (`MentorStudent`)
   * يغطّي الإرشاد الفردي، لكن مرشد المعسكر لا يُسنَد إليه الطلاب فرداً فرداً —
   * علاقته بهم عبر الدورة نفسها (`Course.mentorId`). فبالشرط الأول وحده كانت
   * قائمة مراجعة مرشد المعسكر تبقى فارغة أبداً مهما سلّم طلابه، وهو ما يجعل
   * `ensureCanReviewSubmission` بلا مدخل يقود إليه.
   */
  async listPendingForMentor(
    mentorId: string,
    query: ListPendingSubmissionsQuery = { page: 1, pageSize: 20 },
  ): Promise<PaginatedResult<AssignmentSubmission>> {
    /*
     * شرط الرؤية كما هو حرفاً — التصفية والصلاحية لم تتغيّرا، الترقيم وحده
     * أُضيف. ويُبنى مرّة ليُستعمل في العدّ والجلب معاً: شرطان متفرّقان
     * يتباعدان يوم يُعدَّل أحدهما، فيصير `total` لا يصف الصفحات التي تُعرض.
     */
    const where = pendingForMentorWhere(
      await loadMentorReviewScope(this.prisma, mentorId),
    );

    const [items, total] = await this.prisma.$transaction([
      this.prisma.assignmentSubmission.findMany({
        where,
        /*
         * `submittedAt` وحده لا يكفي فاصلاً: تسليمان في الملّي ثانية نفسها
         * (وهو وارد في دفعةٍ آلية) يترتّبان كما تشاء القاعدة، فيقفز أحدهما
         * بين الصفحتين ويُعرض مرّتين أو لا يُعرض أبداً. `id` بعده يجعل
         * الترتيب كلّياً — أي ثابتاً بين نداءَي الصفحة الأولى والثانية.
         *
         * والاتجاه `asc` كما كان: الطابور يُراجَع من أقدم تسليم.
         */
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          assignment: {
            select: {
              title: true,
              maxScore: true,
              kind: true,
              description: true,
              requirements: true,
              deliverables: true,
              rubric: true,
            },
          },
          student: { select: { fullName: true } },
        },
      }),
      this.prisma.assignmentSubmission.count({ where }),
    ]);

    /*
     * ⚠️ `$transaction` هنا **تجميعُ نداءين لا لقطةٌ موحّدة**.
     *
     * مستوى العزل الافتراضي في PostgreSQL هو `READ COMMITTED`، وفيه **لكل
     * جملة لقطتها**: تسليمٌ يصل بين `findMany` و`count` يظهر في الثاني ولا
     * يظهر في الأول. وصيغة المصفوفة من `$transaction` **تتجاهل**
     * `isolationLevel` أصلاً (مُتحقَّق منه في `prisma-isolation.e2e.spec.ts`)
     * — الرفع إلى `RepeatableRead` لا يعمل إلا بالصيغة التفاعلية
     * `$transaction(async (tx) => …)`.
     *
     * والاتساق الصارم غير مطلوب هنا عن قصد: طابور المراجعة هدفٌ متحرّك أصلاً،
     * وأسوأ ما يقع أن يزيد `totalPages` أو ينقص واحداً لعرضةٍ واحدة يصحّحها
     * الجلب التالي. ولا يحمي العزلُ من التغيّر **بين** طلبَي صفحتين، وهو
     * الاحتمال الأكبر بمراحل. فثمنُ معاملة تفاعلية (اتصال محجوز وجولتا
     * BEGIN/COMMIT إضافيتان) لا يشتري ضماناً ذا قيمة للقارئ.
     *
     * ولو لزم الاتساق الصارم يوماً: الصيغة التفاعلية بـ`RepeatableRead` —
     * لا `Serializable`، فلا كتابة هنا تُبرّر خطر `40001`.
     */
    return buildPaginatedResult(items, total, query.page, query.pageSize);
  }

  /**
   * مهام كل معسكرات الطالب السارية، كلٌّ بتسليمه إن وُجد — لصفحة «الواجبات
   * والاختبارات». `/assignments/mine` يقرأ التسليمات وحدها، فمهمة لم يبدأها
   * الطالب لا تظهر فيه أبداً، وهي أحقّ ما يُعرض.
   */
  async listEnrolledWork(studentId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, ...studentCourseEntitlementWhere() },
      select: { courseId: true },
    });
    const courseIds = [...new Set(enrollments.map((row) => row.courseId))];
    if (!courseIds.length) return [];
    const rows = await this.prisma.assignment.findMany({
      where: { courseId: { in: courseIds }, deletedAt: null },
      // الأقرب موعداً أولاً، وبلا موعد في الآخر (PostgreSQL يضع NULL آخراً تصاعدياً).
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: {
        course: { select: { id: true, title: true } },
        submissions: {
          where: { studentId },
          take: 1,
          select: {
            id: true,
            assignmentId: true,
            status: true,
            content: true,
            fileUrl: true,
            score: true,
            feedback: true,
            certificatePassed: true,
            submittedAt: true,
            reviewedAt: true,
            attempt: true,
            reopenReason: true,
            reopenInstructions: true,
            reopenedAt: true,
            resubmitDueAt: true,
          },
        },
      },
    });
    return rows.map(({ submissions, ...assignment }) => ({
      ...assignment,
      submission: submissions[0] ?? null,
    }));
  }

  listMySubmissions(studentId: string): Promise<AssignmentSubmission[]> {
    return this.prisma.assignmentSubmission.findMany({
      where: { studentId },
      orderBy: { createdAt: 'desc' },
      include: { assignment: { select: { title: true, courseId: true } } },
    });
  }

  private async ensureAssignment(id: string): Promise<Assignment> {
    const assignment = await this.prisma.assignment.findFirst({
      where: { id, deletedAt: null },
    });
    if (!assignment) throw new NotFoundException('المهمة غير موجودة');
    return assignment;
  }

  private async ensureLessonBelongsToCourse(
    lessonId: string | null | undefined,
    courseId: string,
  ): Promise<void> {
    if (!lessonId) return;
    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: lessonId,
        deletedAt: null,
        module: { courseId, deletedAt: null },
      },
      select: { id: true },
    });
    if (!lesson) throw new BadRequestException('الدرس لا ينتمي إلى المعسكر');
  }
}
