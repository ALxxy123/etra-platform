import { ConflictException } from '@nestjs/common';
import type {
  AssignmentSubmission,
  Prisma,
  SubmissionEventType,
} from '@prisma/client';

/**
 * سجلّ التسليمات — قواعد نقيّة يتشاركها مسار الطالب (`submit`) ومسار المرشد
 * (`review` و`reopen`)، فلا يكتب كلٌّ لقطته بشكلٍ مختلف.
 */

/** ما يُحفظ من الصفّ في كل لقطة: كل ما يتغيّر بالتسليم أو بالتقييم. */
export function submissionSnapshot(row: AssignmentSubmission) {
  return {
    status: row.status,
    attempt: row.attempt,
    version: row.version,
    content: row.content,
    fileUrl: row.fileUrl,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    score: row.score,
    feedback: row.feedback,
    certificatePassed: row.certificatePassed,
    reviewedById: row.reviewedById,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reopenReason: row.reopenReason,
    reopenInstructions: row.reopenInstructions,
    reopenedAt: row.reopenedAt?.toISOString() ?? null,
    resubmitDueAt: row.resubmitDueAt?.toISOString() ?? null,
  } satisfies Prisma.InputJsonObject;
}

export type SubmissionSnapshot = ReturnType<typeof submissionSnapshot>;

export function recordSubmissionEvent(
  tx: Prisma.TransactionClient,
  params: {
    before: AssignmentSubmission | null;
    after: AssignmentSubmission;
    courseId: string;
    actor: { id: string; role: string };
    type: SubmissionEventType;
    reason?: string | null;
    metadata?: Prisma.InputJsonObject;
  },
) {
  return tx.assignmentSubmissionEvent.create({
    data: {
      submissionId: params.after.id,
      assignmentId: params.after.assignmentId,
      courseId: params.courseId,
      studentId: params.after.studentId,
      actorId: params.actor.id,
      actorRole: params.actor.role,
      type: params.type,
      reason: params.reason ?? null,
      fromStatus: params.before?.status ?? null,
      toStatus: params.after.status,
      attempt: params.after.attempt,
      before: params.before ? submissionSnapshot(params.before) : undefined,
      after: submissionSnapshot(params.after),
      metadata: params.metadata,
    },
  });
}

export const STALE_SUBMISSION_MESSAGE =
  'تغيّر هذا التسليم منذ فتحته (تقييمٌ آخر أو نسخة جديدة من الطالب) — حدّث الصفحة وراجع آخر نسخة قبل الحفظ';

export function staleSubmission(): ConflictException {
  return new ConflictException({
    message: STALE_SUBMISSION_MESSAGE,
    code: 'SUBMISSION_STALE',
  });
}

/**
 * هل يُعدّ التسليم مستوفياً لشرط الشهادة؟ — مرآة `assertRequiredWorkCompleted`
 * في `certificates.service.ts` للبند الواحد: المشروع بتقييم نهائي واعتماد
 * اجتياز، والواجب المطلوب بأي حالة غير «مطلوب تعديل».
 *
 * تُستعمل لسؤال واحد: هل يسحب هذا التغيير أساس شهادةٍ صدرت؟
 */
export function countsTowardCertificate(
  assignment: { kind: 'HOMEWORK' | 'PROJECT'; isRequired: boolean },
  state: { status: string; certificatePassed: boolean | null },
): boolean {
  if (assignment.kind === 'PROJECT')
    return state.status === 'GRADED' && state.certificatePassed === true;
  if (!assignment.isRequired) return false;
  return ['SUBMITTED', 'REVIEWED', 'GRADED'].includes(state.status);
}

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** يوم الرياض (YYYY-MM-DD) ⇒ [بدايته، نهايته) بتوقيت UTC. */
export function riyadhDay(dayKey: string): { from: Date; to: Date } {
  const from = new Date(
    new Date(`${dayKey}T00:00:00.000Z`).getTime() - RIYADH_OFFSET_MS,
  );
  return { from, to: new Date(from.getTime() + DAY_MS) };
}
