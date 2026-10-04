import type { Prisma } from '@prisma/client';
import type { GuidanceEvidenceFileType, GuidanceEvidenceItem, GuidanceStoredEvidence } from '@etra/validators';

type Tx = Prisma.TransactionClient;

interface FileRow {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
}

/**
 * أدلة التسليم كما تُحفظ فيه: الرابط كما هو، والملف بلقطته (اسمه ونوعه وحجمه وبصمته).
 *
 * تُنادى تحت قفل الاشتراك. الملف يجب أن يكون للطالب نفسه في الاشتراك نفسه ولم يدخل تسليماً
 * قبل هذا — وصفّه يُقفل حتى يُربط، فتسليمان لا يتقاسمان ملفاً.
 *
 * @returns `null` إن كان أحد الملفات غير صالح للتسليم.
 */
export async function resolveEvidenceInTx(
  tx: Tx,
  input: { enrollmentId: string; userId: string; evidence: GuidanceEvidenceItem[] },
): Promise<{ stored: GuidanceStoredEvidence[]; fileIds: string[] } | null> {
  const fileIds = input.evidence.flatMap((e) => (e.fileId ? [e.fileId] : []));
  if (new Set(fileIds).size !== fileIds.length) return null;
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
