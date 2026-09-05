import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Assignment, AssignmentSubmission } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import type {
  CreateAssignmentDto,
  ReviewSubmissionDto,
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
    private readonly badges: BadgeDispatcher,
  ) {}

  async listForCourse(courseId: string, user: AuthUser): Promise<Assignment[]> {
    await this.access.ensureCanAccessCourse(user, courseId);
    return this.prisma.assignment.findMany({
      where: { courseId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(dto: CreateAssignmentDto, user: AuthUser): Promise<Assignment> {
    const course = await this.prisma.course.findFirst({
      where: { id: dto.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    await this.access.ensureCanManageCourse(user, dto.courseId);

    return this.prisma.assignment.create({
      data: {
        ...dto,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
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
    return this.prisma.assignment.update({
      where: { id },
      data: {
        ...dto,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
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

    const submission = await this.prisma.assignmentSubmission.upsert({
      where: { assignmentId_studentId: { assignmentId, studentId } },
      create: {
        assignmentId,
        studentId,
        content: dto.content,
        fileUrl: dto.fileUrl,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
      update: {
        content: dto.content,
        fileUrl: dto.fileUrl,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
    });

    // إشعار المرشد المشرف على الطالب في هذه الدورة
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId: assignment.courseId,
        ...activeEnrollmentWhere(),
      },
    });
    if (enrollment?.mentorId) {
      await this.notifications.create({
        userId: enrollment.mentorId,
        type: 'ASSIGNMENT',
        title: 'تسليم مهمة جديد',
        message: `قام طالب بتسليم مهمة "${assignment.title}"`,
        data: { submissionId: submission.id, assignmentId },
      });
      this.realtime.emitToUser(
        enrollment.mentorId,
        SOCKET_EVENTS.ASSIGNMENT_SUBMITTED,
        { submissionId: submission.id, assignmentId },
      );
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
  listPendingForMentor(mentorId: string): Promise<AssignmentSubmission[]> {
    return this.prisma.assignmentSubmission.findMany({
      where: {
        status: 'SUBMITTED',
        OR: [
          { student: { assignedMentors: { some: { mentorId } } } },
          {
            assignment: {
              course: {
                OR: [{ mentorId }, { createdById: mentorId }],
              },
            },
          },
        ],
      },
      orderBy: { submittedAt: 'asc' },
      include: {
        assignment: { select: { title: true } },
        student: { select: { fullName: true } },
      },
    });
  }

  /** تصحيح المرشد للتسليم → إشعار الطالب */
  async review(
    user: AuthUser,
    submissionId: string,
    dto: ReviewSubmissionDto,
  ): Promise<AssignmentSubmission> {
    await this.access.ensureCanReviewSubmission(user, submissionId);
    const existing = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: { assignment: { select: { title: true } } },
    });
    if (!existing) throw new NotFoundException('التسليم غير موجود');
    if (user.role !== 'ADMIN' && existing.studentId === user.id) {
      throw new ForbiddenException('لا يمكنك مراجعة تسليمك');
    }

    const submission = await this.prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        score: dto.score,
        feedback: dto.feedback,
        status: dto.status,
        reviewedById: user.id,
        reviewedAt: new Date(),
      },
    });

    await this.notifications.create({
      userId: existing.studentId,
      type: 'ASSIGNMENT',
      title: 'تم تصحيح مهمتك',
      message: `حصلت على ${dto.score} في "${existing.assignment.title}"`,
      data: { submissionId, score: dto.score },
    });
    this.realtime.emitToUser(
      existing.studentId,
      SOCKET_EVENTS.ASSIGNMENT_REVIEWED,
      { submissionId, score: dto.score },
    );

    // وسام «مشروع مُنجز» — عند التصحيح النهائي وحده. `REVIEWED` مراجعة
    // أوّلية و`RETURNED` طلب إعادة، وكلاهما ليس إنجازاً بعد.
    if (dto.status === 'GRADED') {
      await this.badges
        .dispatch({
          userId: existing.studentId,
          eventType: 'PROJECT_COMPLETED',
          sourceEventId: `submission:${submissionId}`,
          data: { submissionId, score: dto.score },
        })
        .catch(() => undefined);
    }

    return submission;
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
}
