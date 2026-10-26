import type { Prisma } from '@prisma/client';
import type { GuidanceEvidenceFileType, GuidanceEvidenceItem, GuidanceStoredEvidence } from '@etra/validators';
import { definitionSchema, gradeReview } from '@etra/guidance-labs';
import { artifactHash } from '../../guidance-labs/lab-artifact';

type Tx = Prisma.TransactionClient;

interface FileRow {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
}

interface LabRow {
  id: string;
  labId: string;
  enrollmentId: string;
  userId: string;
  labVersion: number;
  definition: unknown;
  payload: unknown;
  review: unknown;
  score: number;
  artifactHash: string;
  reviewedAt: Date;
  reviewedById: string;
}

/**
 * أدلة التسليم كما تُحفظ فيه: الرابط كما هو، والملف بلقطته (اسمه ونوعه وحجمه وبصمته).
 *
 * تُنادى تحت قفل الاشتراك. الملف يجب أن يكون للطالب نفسه في الاشتراك نفسه ولم يدخل تسليماً
 * قبل هذا — وصفّه يُقفل حتى يُربط، فتسليمان لا يتقاسمان ملفاً.
 *
 * نتيجة اللاب تُقرأ تحت قفل صفّها وبملكية الاشتراك والمسار، وتُراجع بصمة مصدرها ونتيجتها.
 * نجاح اللاب لا يُجيز المرحلة؛ يبقى التسليم خاضعاً لمراجعة الـRubric المعتادة.
 * @returns `null` إن كان أحد الملفات أو نتائج اللاب غير صالح للتسليم.
 */
export async function resolveEvidenceInTx(
  tx: Tx,
  input: { enrollmentId: string; userId: string; evidence: GuidanceEvidenceItem[] },
): Promise<{ stored: GuidanceStoredEvidence[]; fileIds: string[] } | null> {
  const fileIds = input.evidence.flatMap((e) => (e.fileId ? [e.fileId] : []));
  if (new Set(fileIds).size !== fileIds.length) return null;
  const labIds = input.evidence.flatMap((e) => (e.guidanceLabAttemptId ? [e.guidanceLabAttemptId] : []));
  if (new Set(labIds).size !== labIds.length) return null;
  const labs = new Map<string, LabRow>();
  if (labIds.length > 0) {
    if (input.evidence.some((e) => e.guidanceLabAttemptId && e.type !== 'LAB_RESULT')) return null;
    const rows = await tx.$queryRaw<LabRow[]>`
      SELECT a.id, a."labId", a."enrollmentId", a."userId", a."labVersion", a.definition,
             a.payload, a.review, a.score, a."artifactHash", a."reviewedAt", a."reviewedById"
      FROM guidance_lab_attempts a
      JOIN guidance_enrollments e ON e.id = a."enrollmentId" AND e."trackId" = a."trackId"
      WHERE a.id = ANY(${labIds}::uuid[])
        AND a."enrollmentId" = ${input.enrollmentId}::uuid
        AND a."userId" = ${input.userId}::uuid AND e."userId" = ${input.userId}::uuid
        AND a.status = 'reviewed' AND a.passed = TRUE
        AND a."artifactHash" IS NOT NULL AND a."reviewedAt" IS NOT NULL AND a."reviewedById" IS NOT NULL
      FOR SHARE OF a`;
    if (rows.length !== labIds.length) return null;
    for (const row of rows) {
      try {
        const definition = definitionSchema.parse(row.definition);
        const grade = gradeReview(definition, row.review);
        if (artifactHash(row) !== row.artifactHash || !grade.passed || grade.score !== row.score) return null;
      } catch {
        return null;
      }
      labs.set(row.id, row);
    }
  }
  const files = new Map<string, FileRow>();
  if (fileIds.length > 0) {
    const rows = await tx.$queryRaw<FileRow[]>`
      SELECT id, "fileName", "contentType", size, sha256
      FROM guidance_evidence_files
      WHERE id = ANY(${fileIds}::uuid[])
        AND "enrollmentId" = ${input.enrollmentId}::uuid
        AND "uploadedById" = ${input.userId}::uuid
        AND "submissionId" IS NULL
      FOR UPDATE`;
    if (rows.length !== fileIds.length) return null;
    for (const row of rows) files.set(row.id, row);
  }
  const stored = input.evidence.map((e): GuidanceStoredEvidence => {
    const note = e.note ? { note: e.note } : {};
    if (e.guidanceLabAttemptId) {
      const lab = labs.get(e.guidanceLabAttemptId)!;
      return {
        type: 'LAB_RESULT',
        lab: {
          attemptId: lab.id,
          labId: lab.labId,
          enrollmentId: lab.enrollmentId,
          labVersion: lab.labVersion,
          title: (lab.definition as { title: string }).title,
          artifactHash: lab.artifactHash,
          score: lab.score,
          reviewedAt: lab.reviewedAt.toISOString(),
          reviewedById: lab.reviewedById,
          review: lab.review,
        },
        ...note,
      };
    }
    if (!e.fileId) return { type: e.type, url: e.url, ...(e.commitSha ? { commitSha: e.commitSha } : {}), ...note };
    const file = files.get(e.fileId)!;
    return {
      type: e.type,
      file: { id: file.id, name: file.fileName, contentType: file.contentType as GuidanceEvidenceFileType, size: file.size, sha256: file.sha256 },
      ...note,
    };
  });
  return { stored, fileIds };
}

/** يربط الملفات بتسليمها — من هنا تثبت مع التسليم ويراها المراجع. */
export async function attachEvidenceFilesInTx(tx: Tx, fileIds: string[], submissionId: string, now: Date): Promise<void> {
  if (fileIds.length === 0) return;
  await tx.guidanceEvidenceFile.updateMany({ where: { id: { in: fileIds }, submissionId: null }, data: { submissionId, attachedAt: now } });
}
