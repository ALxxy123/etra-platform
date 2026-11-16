import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';

const safeFields = { title: true, summary: true, publicUrl: true, credit: true } as const;
const publicCourse = { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null } as const;
const qualifiedSubmission = {
  status: 'GRADED', student: { status: 'ACTIVE', deletedAt: null },
  assignment: { kind: 'PROJECT', deletedAt: null, course: publicCourse },
} as const;
const eligible = {
  certificate: { status: 'ISSUED' },
  submission: qualifiedSubmission,
} as const;
const privateFields = { ...safeFields, submissionId: true, status: true, updatedAt: true } as const;
const courseProjection = {
  submission: { select: { assignment: { select: { course: { select: { title: true, slug: true } } } } } },
} as const;

export type AlumniProjectDraft = { title: string; summary: string; publicUrl: string; credit?: string };

@Injectable()
export class AlumniProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async publicPage(page: number) {
    const pageSize = 18;
    const where = { ...eligible, status: 'APPROVED' } as const;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.alumniProject.findMany({
        where,
        select: { ...safeFields, ...courseProjection, submissionId: true },
        orderBy: [{ reviewedAt: 'desc' }, { submissionId: 'asc' }],
        skip: (page - 1) * pageSize, take: pageSize,
      }),
      this.prisma.alumniProject.count({ where }),
    ]);
    return {
      items: rows.map(({ submission, submissionId, ...row }) => ({
        ...row, id: submissionId, course: submission.assignment.course,
      })),
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async mine(studentId: string) {
    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: { ...qualifiedSubmission, studentId, assignment: {
        ...qualifiedSubmission.assignment, course: {
          ...publicCourse, certificates: { some: { studentId, status: 'ISSUED' } },
        },
      } },
      select: { id: true, assignment: { select: { title: true } }, alumniProject: { select: privateFields } },
      orderBy: { reviewedAt: 'desc' },
      take: 100,
    });
    const drafts = await this.prisma.alumniProject.findMany({
      where: { submission: { studentId } }, select: { ...privateFields, submission: { select: { assignment: { select: { title: true } } } } },
      take: 100,
    });
    const listed = new Set(submissions.map(({ id }) => id));
    return [
      ...submissions.map(({ id, assignment, alumniProject }) => ({ id, assignmentTitle: assignment.title, draft: alumniProject, eligible: true })),
      ...drafts.filter(({ submissionId }) => !listed.has(submissionId)).map(({ submission, ...draft }) => ({
        id: draft.submissionId, assignmentTitle: submission.assignment.title, draft, eligible: false,
      })),
    ];
  }

  save(studentId: string, submissionId: string, input: AlumniProjectDraft) {
    return this.prisma.$transaction(async (tx) => {
      const submission = await tx.assignmentSubmission.findFirst({
        where: { id: submissionId, studentId, ...qualifiedSubmission },
        select: { assignment: { select: { courseId: true } } },
      });
      const certificate = submission ? await tx.certificate.findFirst({
        where: { studentId, courseId: submission.assignment.courseId, status: 'ISSUED' },
        select: { id: true },
      }) : null;
      if (!certificate) throw new NotFoundException('المعرض يقبل المشاريع المقيّمة من معسكر حصلت على شهادته.');
      const data = {
        ...input, credit: input.credit || null, certificateId: certificate.id,
        status: 'PENDING' as const, reviewedAt: null,
      };
      return tx.alumniProject.upsert({
        where: { submissionId },
        create: { submissionId, ...data }, update: data, select: privateFields,
      });
    });
  }

  async remove(studentId: string, submissionId: string) {
    await this.prisma.alumniProject.deleteMany({ where: { submissionId, submission: { studentId } } });
    return { success: true };
  }

  reviewQueue() {
    return this.prisma.alumniProject.findMany({
      where: { ...eligible, status: { in: ['PENDING', 'APPROVED'] } },
      select: { ...privateFields, ...courseProjection },
      orderBy: [{ status: 'asc' }, { updatedAt: 'asc' }, { submissionId: 'asc' }],
      take: 100,
    });
  }

  async review(submissionId: string, approved: boolean, revision: string) {
    const status = approved ? 'APPROVED' : 'REJECTED';
    const result = await this.prisma.alumniProject.updateMany({
      where: {
        ...eligible,
        submissionId,
        status: approved ? 'PENDING' : { in: ['PENDING', 'APPROVED'] },
        updatedAt: new Date(revision),
      },
      data: { status, reviewedAt: new Date() },
    });
    if (result.count !== 1) throw new ConflictException('تغيّر طلب النشر. حدّث القائمة قبل المتابعة.');
    return { status };
  }
}
