import type { Prisma } from '@prisma/client';
import type { GuidanceProjectStatus } from '@etra/validators';
import { statusAfterReview } from './project-rules';

type Tx = Prisma.TransactionClient;

export interface ProjectLock {
  id: string;
  enrollmentId: string;
  status: GuidanceProjectStatus;
  requiresDesign: boolean;
  requiresDefense: boolean;
}

/** صفّ المشروع مقفلاً — بعد قفل الاشتراك دائماً. */
export async function lockProjectInTx(tx: Tx, where: { enrollmentId: string } | { id: string }): Promise<ProjectLock | undefined> {
  const rows =
    'id' in where
      ? await tx.$queryRaw<ProjectLock[]>`
          SELECT id, "enrollmentId", status::text AS status, "requiresDesign", "requiresDefense"
          FROM guidance_projects WHERE id = ${where.id}::uuid FOR UPDATE`
      : await tx.$queryRaw<ProjectLock[]>`
          SELECT id, "enrollmentId", status::text AS status, "requiresDesign", "requiresDefense"
          FROM guidance_projects WHERE "enrollmentId" = ${where.enrollmentId}::uuid FOR UPDATE`;
  return rows[0];
}

/**
 * قبول تنفيذ المشروع — بمراجعة المرشد أو بقبول اعتراض: يذهب للدفاع إن شملته الباقة،
 * وإلا يُجتاز. في معاملة المتّصل.
 */
export async function acceptProjectInTx(tx: Tx, project: ProjectLock, now: Date): Promise<GuidanceProjectStatus> {
  const status = statusAfterReview('BUILD', 'PASSED', project.requiresDefense);
  await tx.guidanceProject.update({
    where: { id: project.id },
    data: { status, acceptedAt: now, passedAt: status === 'PASSED' ? now : null },
  });
  return status;
}
