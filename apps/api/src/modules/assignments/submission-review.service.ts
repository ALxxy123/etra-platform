import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AssignmentSubmission,
  Prisma,
  SubmissionEventType,
  SubmissionStatus,
} from '@prisma/client';
import { ROLES, SOCKET_EVENTS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { buildPaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import { CertificateDispatcher } from '../certificates/certificate.dispatcher';
import {
  CertificateReadinessService,
  type SubmissionImpact,
  type SubmissionOverride,
} from '../certificates/certificate-readiness.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type {
  ListReviewSubmissionsQuery,
  ReopenSubmissionDto,
  ReviewSubmissionDto,
  SubmissionImpactDto,
} from './dto/assignment.dto';
import {
  loadMentorReviewScope,
  mentorScopeWhere,
  scopeCovers,
} from './mentor-review-scope';
import {
  countsTowardCertificate,
  recordSubmissionEvent,
  riyadhDay,
  staleSubmission,
} from './submission-history';

type Kind = 'HOMEWORK' | 'PROJECT';

/** التسليم مع ما تحتاجه القواعد من مهمته. */
type LoadedSubmission = AssignmentSubmission & {
  assignment: {
    id: string;
    title: string;
    maxScore: number;
    kind: Kind;
    isRequired: boolean;
    courseId: string;
    dueAt: Date | null;
  };
};

/** التبويب ⇒ الحالة. «بانتظار التقييم» = `SUBMITTED`. */
const TAB_STATUS: Record<string, SubmissionStatus | undefined> = {
  PENDING: 'SUBMITTED',
  REVIEWED: 'REVIEWED',
  GRADED: 'GRADED',
  RETURNED: 'RETURNED',
};

const LIST_SELECT = {
  id: true,
  status: true,
  score: true,
  certificatePassed: true,
  submittedAt: true,
  reviewedAt: true,
  attempt: true,
  version: true,
  reopenedAt: true,
  resubmitDueAt: true,
  assignment: {
    select: {
      id: true,
      title: true,
      kind: true,
      maxScore: true,
      isRequired: true,
      dueAt: true,
      course: { select: { id: true, title: true } },
    },
  },
  student: { select: { id: true, fullName: true, avatarUrl: true } },
  reviewedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.AssignmentSubmissionSelect;

/**
 * مركز تسليمات المرشد: كل تسليمات طلابه — لا الجديدة وحدها — بالبحث والتصفية
 * والترقيم من الخادم، وتعديل التقييم بسجلّ، و«إعادة فتح التسليم» لطالبٍ واحد.
 *
 * مفصولة عن `AssignmentsService` لأن الثانية يستدعيها الطالب (التسليم)
 * وإنشاء المهام؛ هذه جهة المراجِع وحده.
 *
 * ثلاثة ضمانات في كل كتابة:
 * 1. **النطاق** من `mentor-review-scope` نفسه الذي يبني القائمة.
 * 2. **لا دهس**: الكتابة مشروطة بـ`version`، وكل كتابة تُسجَّل بلقطتي
 *    قبل/بعد في `AssignmentSubmissionEvent` داخل المعاملة نفسها.
 * 3. **الشهادة**: الأهلية تُعاد من المحرّك المركزي، والشهادة الصادرة لا تُمسّ،
 *    وسحبُ أساسها قرارٌ إداري لا يملكه المرشد.
 */
@Injectable()
export class SubmissionReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly badges: BadgeDispatcher,
    private readonly certificates: CertificateDispatcher,
    private readonly readiness: CertificateReadinessService,
  ) {}

  // ─────────────────────────── النطاق والحارس ───────────────────────────

  private async scopeWhere(
    user: AuthUser,
  ): Promise<Prisma.AssignmentSubmissionWhereInput> {
    if (user.role === ROLES.ADMIN) return {};
    if (user.role !== ROLES.MENTOR)
      throw new ForbiddenException('ليس لديك صلاحية الوصول إلى التسليمات');
    return mentorScopeWhere(await loadMentorReviewScope(this.prisma, user.id));
  }

  /** يحمّل التسليم ويتحقق أن المستخدم يديره — الشرط نفسه الذي يبني القائمة. */
  async ensureCanManage(
    user: AuthUser,
    submissionId: string,
  ): Promise<LoadedSubmission> {
    if (user.role !== ROLES.ADMIN && user.role !== ROLES.MENTOR)
      throw new ForbiddenException('ليس لديك صلاحية مراجعة هذا التسليم');
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: {
        assignment: {
          select: {
            id: true,
            title: true,
            maxScore: true,
            kind: true,
            isRequired: true,
            courseId: true,
            dueAt: true,
            deletedAt: true,
          },
        },
      },
    });
    if (!submission || submission.assignment.deletedAt)
      throw new NotFoundException('التسليم غير موجود');
    if (user.role === ROLES.MENTOR) {
      if (submission.studentId === user.id)
        throw new ForbiddenException('لا يمكنك مراجعة تسليمك');
      const scope = await loadMentorReviewScope(this.prisma, user.id);
      const covered = scopeCovers(scope, {
        studentId: submission.studentId,
        courseId: submission.assignment.courseId,
        kind: submission.assignment.kind,
      });
      if (!covered)
        throw new ForbiddenException(
          submission.assignment.kind === 'PROJECT'
            ? 'لا يمكنك اعتماد مشروع لطالب لا تشرف على تسجيله'
            : 'ليس لديك صلاحية مراجعة هذا التسليم',
        );
    }
    const { deletedAt: _deleted, ...assignment } = submission.assignment;
    return { ...submission, assignment };
  }

  // ─────────────────────────── القائمة ───────────────────────────

  async list(user: AuthUser, query: ListReviewSubmissionsQuery) {
    const scope = await this.scopeWhere(user);
    const base: Prisma.AssignmentSubmissionWhereInput = {
      AND: [
        scope,
        // المسوّدة (`PENDING`) لم تُرسَل قط — ليست تسليماً يُراجَع.
        { status: { not: 'PENDING' } },
        { assignment: { deletedAt: null } },
        ...this.filterClauses(query),
      ],
    };
    const tabStatus = TAB_STATUS[query.tab];
    const where: Prisma.AssignmentSubmissionWhereInput = tabStatus
      ? { AND: [base, { status: tabStatus }] }
      : base;
    const sort = query.sort ?? (query.tab === 'PENDING' ? 'oldest' : 'recent');
    const direction = sort === 'oldest' ? 'asc' : 'desc';

    const [items, total, grouped] = await Promise.all([
      this.prisma.assignmentSubmission.findMany({
        where,
        // `id` بعد الوقت يجعل الترتيب كلّياً — ثابتاً بين صفحة وأخرى.
        orderBy: [{ submittedAt: direction }, { id: direction }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: LIST_SELECT,
      }),
      this.prisma.assignmentSubmission.count({ where }),
      this.prisma.assignmentSubmission.groupBy({
        by: ['status'],
        where: base,
        _count: { _all: true },
      }),
    ]);
    const countOf = (status: SubmissionStatus) =>
      grouped.find((row) => row.status === status)?._count._all ?? 0;
    const counts = {
      PENDING: countOf('SUBMITTED'),
      REVIEWED: countOf('REVIEWED'),
      GRADED: countOf('GRADED'),
      RETURNED: countOf('RETURNED'),
      ALL: 0,
    };
    counts.ALL =
      counts.PENDING + counts.REVIEWED + counts.GRADED + counts.RETURNED;
    return {
      ...buildPaginatedResult(items, total, query.page, query.pageSize),
      counts,
    };
  }

  private filterClauses(
    query: ListReviewSubmissionsQuery,
  ): Prisma.AssignmentSubmissionWhereInput[] {
    const clauses: Prisma.AssignmentSubmissionWhereInput[] = [];
    const q = query.q?.trim();
    if (q)
      clauses.push({
        student: { fullName: { contains: q, mode: 'insensitive' } },
      });
    if (query.courseId)
      clauses.push({ assignment: { courseId: query.courseId } });
    if (query.assignmentId) clauses.push({ assignmentId: query.assignmentId });
    if (query.kind) clauses.push({ assignment: { kind: query.kind } });
    if (query.decision) {
      // قرار الاجتياز خاص بالمشاريع: الواجب لا يحمل قراراً أصلاً.
      clauses.push({
        assignment: { kind: 'PROJECT' },
        certificatePassed:
          query.decision === 'PASSED'
            ? true
            : query.decision === 'NOT_PASSED'
              ? false
              : null,
      });
    }
    const range = (from?: string, to?: string) => {
      if (!from && !to) return null;
      return {
        ...(from ? { gte: riyadhDay(from).from } : {}),
        ...(to ? { lt: riyadhDay(to).to } : {}),
      };
    };
    const submitted = range(query.submittedFrom, query.submittedTo);
    if (submitted) clauses.push({ submittedAt: submitted });
    const reviewed = range(query.reviewedFrom, query.reviewedTo);
    if (reviewed) clauses.push({ reviewedAt: reviewed });
    return clauses;
  }

  /** دورات النطاق ومهامها — لقوائم التصفية، من النطاق نفسه. */
  async filterOptions(user: AuthUser) {
    let courseFilter: Prisma.AssignmentWhereInput;
    if (user.role === ROLES.ADMIN) {
      courseFilter = {};
    } else if (user.role === ROLES.MENTOR) {
      const scope = await loadMentorReviewScope(this.prisma, user.id);
      const supervised = [...new Set(scope.supervised.map((p) => p.courseId))];
      const delegated = [...new Set(scope.delegated.map((p) => p.courseId))];
      if (!supervised.length && !delegated.length) return { courses: [] };
      courseFilter = {
        OR: [
          { courseId: { in: supervised } },
          { courseId: { in: delegated }, kind: 'HOMEWORK' },
        ],
      };
    } else {
      throw new ForbiddenException('ليس لديك صلاحية الوصول إلى التسليمات');
    }
    const assignments = await this.prisma.assignment.findMany({
      where: { deletedAt: null, course: { deletedAt: null }, ...courseFilter },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        title: true,
        kind: true,
        course: { select: { id: true, title: true } },
      },
    });
    const courses = new Map<
      string,
      { id: string; title: string; assignments: Array<{ id: string; title: string; kind: Kind }> }
    >();
    for (const row of assignments) {
      const course =
        courses.get(row.course.id) ??
        { id: row.course.id, title: row.course.title, assignments: [] };
      course.assignments.push({ id: row.id, title: row.title, kind: row.kind });
      courses.set(row.course.id, course);
    }
    return {
      courses: [...courses.values()].sort((a, b) =>
        a.title.localeCompare(b.title, 'ar'),
      ),
    };
  }

  // ─────────────────────────── التفاصيل ───────────────────────────

  async detail(user: AuthUser, submissionId: string) {
    await this.ensureCanManage(user, submissionId);
    const submission = await this.prisma.assignmentSubmission.findUniqueOrThrow({
      where: { id: submissionId },
      include: {
        assignment: {
          select: {
            id: true,
            title: true,
            kind: true,
            maxScore: true,
            isRequired: true,
            dueAt: true,
            description: true,
            requirements: true,
            deliverables: true,
            rubric: true,
            course: { select: { id: true, title: true } },
          },
        },
        student: { select: { id: true, fullName: true, avatarUrl: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
    });
    const events = await this.prisma.assignmentSubmissionEvent.findMany({
      where: { submissionId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const actorIds = [...new Set(events.map((event) => event.actorId))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, fullName: true },
        })
      : [];
    const actorName = new Map(actors.map((a) => [a.id, a.fullName]));
    const impact = await this.readiness.submissionImpact({
      courseId: submission.assignment.course.id,
      studentId: submission.studentId,
      assignmentId: submission.assignmentId,
      after: null,
    });
    return {
      ...submission,
      history: events.map((event) => ({
        id: event.id,
        type: event.type,
        actor: {
          id: event.actorId,
          name: actorName.get(event.actorId) ?? null,
          role: event.actorRole,
        },
        reason: event.reason,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        attempt: event.attempt,
        before: event.before,
        after: event.after,
        metadata: event.metadata,
        createdAt: event.createdAt,
      })),
      certificate: impact
        ? { status: impact.before, issued: impact.certificate }
        : null,
    };
  }

  // ─────────────────────────── معاينة الأثر ───────────────────────────

  async previewImpact(
    user: AuthUser,
    submissionId: string,
    dto: SubmissionImpactDto,
  ) {
    const existing = await this.ensureCanManage(user, submissionId);
    const next =
      dto.action === 'REOPEN'
        ? { status: 'RETURNED' as const, certificatePassed: existing.assignment.kind === 'PROJECT' ? false : existing.certificatePassed }
        : this.nextReviewState(existing, {
            status: dto.status ?? 'GRADED',
            certificatePassed: dto.certificatePassed,
          });
    const impact = await this.impactOf(existing, next, user.id);
    const withdraws = this.withdrawsCertificateBasis(existing, next);
    return {
      impact,
      withdrawsCertificateBasis: withdraws,
      certificateIssued: impact?.certificate?.status === 'ISSUED',
      /** الإجراء متاح لهذا المستخدم بلا إقرار؟ */
      blocked:
        withdraws && impact?.certificate?.status === 'ISSUED'
          ? user.role === ROLES.ADMIN
            ? 'ACKNOWLEDGE_REQUIRED'
            : 'ADMIN_ONLY'
          : null,
    };
  }

  private nextReviewState(
    existing: LoadedSubmission,
    dto: { status: 'REVIEWED' | 'GRADED' | 'RETURNED'; certificatePassed?: boolean },
  ): { status: SubmissionStatus; certificatePassed: boolean | null } {
    return {
      status: dto.status,
      certificatePassed:
        dto.status === 'RETURNED'
          ? existing.assignment.kind === 'PROJECT'
            ? false
            : null
          : (dto.certificatePassed ?? null),
    };
  }

  private impactOf(
    existing: LoadedSubmission,
    next: { status: SubmissionStatus; certificatePassed: boolean | null },
    reviewerId: string,
  ): Promise<SubmissionImpact | null> {
    const after: SubmissionOverride = {
      status: next.status,
      certificatePassed: next.certificatePassed,
      reviewedById: next.status === 'SUBMITTED' ? null : reviewerId,
      submittedAt: existing.submittedAt,
    };
    return this.readiness.submissionImpact({
      courseId: existing.assignment.courseId,
      studentId: existing.studentId,
      assignmentId: existing.assignmentId,
      after,
    });
  }

  private withdrawsCertificateBasis(
    existing: LoadedSubmission,
    next: { status: string; certificatePassed: boolean | null },
  ): boolean {
    return (
      countsTowardCertificate(existing.assignment, existing) &&
      !countsTowardCertificate(existing.assignment, next)
    );
  }

  /**
   * الشهادة الصادرة لا تُعدَّل ولا تُسحب تلقائياً. فإن كان التغيير يسحب
   * أساسها (اعتماد مشروع، أو واجب مطلوب يُعاد) فهو قرار إداري:
   * - المرشد: مرفوض برسالة تشرح لمن يتوجّه.
   * - الأدمن: يلزمه إقرارٌ صريح بأن الشهادة ستبقى كما هي، ويُسجَّل الإقرار.
   */
  private async guardIssuedCertificate(
    user: AuthUser,
    existing: LoadedSubmission,
    next: { status: string; certificatePassed: boolean | null },
    acknowledged: boolean | undefined,
  ): Promise<{ id: string; certificateNumber: string } | null> {
    if (!this.withdrawsCertificateBasis(existing, next)) return null;
    const certificate = await this.prisma.certificate.findFirst({
      where: {
        studentId: existing.studentId,
        courseId: existing.assignment.courseId,
        status: 'ISSUED',
      },
      select: { id: true, certificateNumber: true },
    });
    if (!certificate) return null;
    if (user.role !== ROLES.ADMIN)
      throw new ConflictException({
        code: 'CERTIFICATE_ISSUED_ADMIN_ONLY',
        message:
          'للطالب شهادة صادرة لهذا المعسكر، وهذا الإجراء يسحب أساس اعتمادها — القرار للإدارة. تواصل معها لتنفيذه.',
      });
    if (!acknowledged)
      throw new ConflictException({
        code: 'CERTIFICATE_ISSUED_ACK_REQUIRED',
        message:
          'للطالب شهادة صادرة لهذا المعسكر. أكّد أنك تعلم أنها لن تُعدَّل ولن تُسحب تلقائياً، وأن سحبها إن لزم إجراءٌ منفصل.',
      });
    return certificate;
  }

  // ─────────────────────────── التقييم وتعديله ───────────────────────────

  async review(user: AuthUser, submissionId: string, dto: ReviewSubmissionDto) {
    const existing = await this.ensureCanManage(user, submissionId);
    if (dto.expectedVersion !== undefined && dto.expectedVersion !== existing.version)
      throw staleSubmission();
    if (existing.status === 'PENDING')
      throw new BadRequestException('لم يُرسل الطالب هذا التسليم بعد');
    if (dto.score > existing.assignment.maxScore)
      throw new BadRequestException(
        `لا يمكن أن تتجاوز الدرجة ${existing.assignment.maxScore}`,
      );
    const isProject = existing.assignment.kind === 'PROJECT';
    if (isProject && typeof dto.certificatePassed !== 'boolean')
      throw new BadRequestException('اختر اجتياز المشروع أو طلب التعديل');
    if (dto.status === 'RETURNED' && dto.certificatePassed === true)
      throw new BadRequestException('لا يمكن اعتماد مشروع أُعيد للتعديل');

    /*
     * تعديل تقييمٍ قائم يلزمه سبب. الاستثناء الوحيد: إتمام مراجعة أوّلية
     * (`REVIEWED` ⇒ نهائي أو إرجاع) — هو استكمال لا تعديل.
     */
    const firstReview = existing.status === 'SUBMITTED';
    const finalizingPreliminary =
      existing.status === 'REVIEWED' && dto.status !== 'REVIEWED';
    const isEdit = !firstReview && !finalizingPreliminary;
    if (isEdit && !dto.reason)
      throw new BadRequestException('اكتب سبب تعديل التقييم — يُحفظ في السجلّ');
    // تقييمٌ نهائي يُعاد للطالب من طريقٍ واحد يحفظ السبب والتعليمات والموعد.
    if (
      dto.status === 'RETURNED' &&
      (existing.status === 'GRADED' || existing.status === 'REVIEWED')
    )
      throw new BadRequestException(
        'لإعادة تسليمٍ سبق تقييمه إلى الطالب استعمل «إعادة فتح التسليم»',
      );

    const next = this.nextReviewState(existing, {
      status: dto.status,
      certificatePassed: dto.certificatePassed,
    });
    const acknowledged = await this.guardIssuedCertificate(
      user,
      existing,
      next,
      dto.acknowledgeIssuedCertificate,
    );
    const impact = await this.impactOf(existing, next, user.id);
    const type: SubmissionEventType = isEdit ? 'REVIEW_UPDATED' : 'REVIEWED';

    const { before, after } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: submissionId },
      });
      // بين القراءة والكتابة: نسخةٌ جديدة من الطالب أو تقييم مرشدٍ آخر.
      if (current.version !== existing.version) throw staleSubmission();
      const written = await tx.assignmentSubmission.updateMany({
        where: { id: submissionId, version: current.version },
        data: {
          score: dto.score,
          certificatePassed: next.certificatePassed,
          feedback: dto.feedback ?? null,
          status: next.status,
          reviewedById: user.id,
          reviewedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (written.count !== 1) throw staleSubmission();
      const updated = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: submissionId },
      });
      await recordSubmissionEvent(tx, {
        before: current,
        after: updated,
        courseId: existing.assignment.courseId,
        actor: { id: user.id, role: user.role },
        type,
        reason: dto.reason ?? null,
        metadata: {
          certificateImpact: impact
            ? { before: impact.before.status, after: impact.after.status }
            : null,
          ...(acknowledged
            ? { issuedCertificateAcknowledged: acknowledged.certificateNumber }
            : {}),
        },
      });
      return { before: current, after: updated };
    });

    await this.afterReview(existing, before, after, isEdit);
    return after;
  }

  /** ما بعد الحفظ: الشهادة والإشعار والوسام — لا يُفشل التقييم إن تعثّر. */
  private async afterReview(
    existing: LoadedSubmission,
    before: AssignmentSubmission,
    after: AssignmentSubmission,
    isEdit: boolean,
  ) {
    await this.redispatchCertificate(existing);
    const title = existing.assignment.title;
    const scoreText = `${after.score} من ${existing.assignment.maxScore}`;
    const message = !isEdit
      ? after.status === 'RETURNED'
        ? `طلب مرشدك تعديل "${title}" — راجع ملاحظاته وأرسل نسخة جديدة`
        : `حصلت على ${scoreText} في "${title}"`
      : before.score !== after.score
        ? `عدّل مرشدك تقييم "${title}": الدرجة الآن ${scoreText}`
        : `حدّث مرشدك تقييم "${title}" — راجع الملاحظات`;
    await this.notifications
      .create({
        userId: existing.studentId,
        type: 'ASSIGNMENT',
        title: isEdit ? 'تحديث تقييم مهمتك' : 'تم تصحيح مهمتك',
        message,
        data: { submissionId: after.id, score: after.score },
      })
      .catch(() => undefined);
    this.realtime.emitToUser(
      existing.studentId,
      SOCKET_EVENTS.ASSIGNMENT_REVIEWED,
      { submissionId: after.id, score: after.score },
    );
    // وسام «مشروع مُنجز» عند التقييم النهائي باجتياز (مفتاحه يمنع تكراره).
    if (
      after.status === 'GRADED' &&
      existing.assignment.kind === 'PROJECT' &&
      after.certificatePassed === true
    ) {
      await this.badges
        .dispatch({
          userId: existing.studentId,
          eventType: 'PROJECT_COMPLETED',
          sourceEventId: `submission:${after.id}`,
          data: { submissionId: after.id, score: after.score },
        })
        .catch(() => undefined);
    }
  }

  /**
   * إعادة احتساب الأهلية من المحرّك المركزي (`CertificatesService.generate`
   * عبر الموزّع): يصدر إن اكتملت، ولا يفعل شيئاً إن لم تكتمل، ويعيد الشهادة
   * القائمة كما هي إن وُجدت — فلا تعديل لشهادة صادرة من هنا أبداً.
   */
  private async redispatchCertificate(existing: LoadedSubmission) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId: existing.studentId,
        courseId: existing.assignment.courseId,
        deletedAt: null,
      },
      select: { id: true },
    });
    for (const enrollment of enrollments)
      await this.certificates
        .dispatch({
          enrollmentId: enrollment.id,
          studentId: existing.studentId,
          courseId: existing.assignment.courseId,
        })
        .catch(() => undefined);
  }

  // ─────────────────────────── إعادة الفتح ───────────────────────────

  async reopen(user: AuthUser, submissionId: string, dto: ReopenSubmissionDto) {
    const existing = await this.ensureCanManage(user, submissionId);
    if (dto.expectedVersion !== existing.version) throw staleSubmission();
    if (existing.status !== 'GRADED' && existing.status !== 'REVIEWED')
      throw new BadRequestException(
        existing.status === 'RETURNED'
          ? 'التسليم مفتوح للطالب أصلاً بانتظار نسخته المعدّلة'
          : existing.status === 'SUBMITTED'
            ? 'التسليم بانتظار تقييمك — قيّمه أو أرجعه للتعديل من لوحة التقييم'
            : 'لم يُرسل الطالب هذا التسليم بعد',
      );
    const dueAt = dto.resubmitDueAt ? new Date(dto.resubmitDueAt) : null;
    if (dueAt && dueAt.getTime() <= Date.now())
      throw new BadRequestException('موعد إعادة التسليم يجب أن يكون في المستقبل');

    const next = {
      status: 'RETURNED' as const,
      certificatePassed:
        existing.assignment.kind === 'PROJECT' ? false : existing.certificatePassed,
    };
    const acknowledged = await this.guardIssuedCertificate(
      user,
      existing,
      next,
      dto.acknowledgeIssuedCertificate,
    );
    const impact = await this.impactOf(existing, next, user.id);
    const instructions = dto.instructions?.trim() || null;

    const after = await this.prisma.$transaction(async (tx) => {
      const current = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: submissionId },
      });
      if (current.version !== existing.version) throw staleSubmission();
      const now = new Date();
      const written = await tx.assignmentSubmission.updateMany({
        where: { id: submissionId, version: current.version },
        data: {
          status: 'RETURNED',
          certificatePassed: next.certificatePassed,
          // الدرجة والملاحظات السابقة تبقى كما هي («التقييم السابق»)، واللقطة
          // الكاملة في السجلّ؛ سبب إعادة الفتح وتعليماتها في حقلين مستقلّين.
          reopenInstructions: instructions,
          reopenReason: dto.reason,
          reopenedAt: now,
          reopenedById: user.id,
          resubmitDueAt: dueAt,
          version: { increment: 1 },
        },
      });
      if (written.count !== 1) throw staleSubmission();
      const updated = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: submissionId },
      });
      await recordSubmissionEvent(tx, {
        before: current,
        after: updated,
        courseId: existing.assignment.courseId,
        actor: { id: user.id, role: user.role },
        type: 'REOPENED',
        reason: dto.reason,
        metadata: {
          instructions,
          resubmitDueAt: dueAt?.toISOString() ?? null,
          certificateImpact: impact
            ? { before: impact.before.status, after: impact.after.status }
            : null,
          ...(acknowledged
            ? { issuedCertificateAcknowledged: acknowledged.certificateNumber }
            : {}),
        },
      });
      return updated;
    });

    const due = dueAt
      ? ` — الموعد الجديد: ${new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'medium',
          timeStyle: 'short',
          calendar: 'gregory',
          timeZone: 'Asia/Riyadh',
        }).format(dueAt)}`
      : '';
    await this.notifications
      .create({
        userId: existing.studentId,
        type: 'ASSIGNMENT',
        title: 'أُعيد فتح تسليمك',
        message: `أعاد مرشدك فتح "${existing.assignment.title}" لتعدّله: ${dto.reason}${due}`,
        data: {
          submissionId: after.id,
          assignmentId: existing.assignmentId,
          courseId: existing.assignment.courseId,
          reopened: true,
        },
      })
      .catch(() => undefined);
    this.realtime.emitToUser(
      existing.studentId,
      SOCKET_EVENTS.ASSIGNMENT_REVIEWED,
      { submissionId: after.id, score: after.score },
    );
    return after;
  }
}
