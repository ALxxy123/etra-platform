import type { Prisma } from '@prisma/client';
import { GUIDANCE_MILESTONE_INITIAL_ATTEMPTS, type GuidanceMilestoneStatus } from '@etra/validators';
import { unlockChanges } from './progress-rules';

type Tx = Prisma.TransactionClient;

/** يسجّل انتقالاً في سجلّ الأحداث (للإضافة فقط) مع تحديث الحالة — في معاملة المتّصل. */
export async function transitionInTx(
  tx: Tx,
  input: {
    progressId: string;
    from: GuidanceMilestoneStatus | null;
    to: GuidanceMilestoneStatus;
    kind: string;
    actorId?: string | null;
    note?: string | null;
    data?: Prisma.GuidanceMilestoneProgressUncheckedUpdateInput;
  },
): Promise<void> {
  if (input.from !== input.to || input.data) {
    await tx.guidanceMilestoneProgress.update({
      where: { id: input.progressId },
      data: { status: input.to, ...input.data },
    });
  }
  await tx.guidanceProgressEvent.create({
    data: {
      progressId: input.progressId,
      fromStatus: input.from,
      toStatus: input.to,
      kind: input.kind,
      actorId: input.actorId ?? null,
      note: input.note ?? null,
    },
  });
}

/** يفتح أول مرحلة غير مجتازة بترتيب الخطة — بعد اعتماد خطة أو اجتياز مرحلة. */
export async function unlockNextInTx(tx: Tx, enrollmentId: string, actorId?: string | null): Promise<void> {
  const rows = await tx.guidanceMilestoneProgress.findMany({
    where: { enrollmentId, inPlan: true },
    orderBy: { position: 'asc' },
    select: { id: true, status: true },
  });
  for (const change of unlockChanges(rows)) {
    await transitionInTx(tx, {
      progressId: change.id,
      from: change.from,
      to: change.to,
      kind: change.to === 'AVAILABLE' ? 'unlocked' : 'relocked',
      actorId,
    });
  }
}

/**
 * يطابق حالات المراحل مع الخطة المعتمدة للتو (في معاملة الاعتماد):
 * مرحلة جديدة في الخطة تُنشأ مقفلة، والقائمة تأخذ ترتيبها الجديد، وما أُزيل من
 * الخطة يخرج منها بلا حذف تاريخه (تسليماته ومراجعاته باقية). ثم تُفتح الأولى.
 */
export async function syncProgressWithPlanInTx(
  tx: Tx,
  input: { enrollmentId: string; planId: string; actorId?: string | null },
): Promise<void> {
  const [items, existing] = await Promise.all([
    tx.guidancePlanItem.findMany({
      where: { planId: input.planId },
      orderBy: { position: 'asc' },
      select: { milestoneId: true, position: true },
    }),
    tx.guidanceMilestoneProgress.findMany({
      where: { enrollmentId: input.enrollmentId },
      select: { id: true, milestoneId: true, status: true, inPlan: true },
    }),
  ]);
  const byMilestone = new Map(existing.map((row) => [row.milestoneId, row]));
  const inPlan = new Set(items.map((i) => i.milestoneId));

  // ما خرج من الخطة أولاً — وإلا اصطدم ترتيبه بترتيب الداخل.
  for (const row of existing) {
    if (row.inPlan && !inPlan.has(row.milestoneId)) {
      await tx.guidanceMilestoneProgress.update({ where: { id: row.id }, data: { inPlan: false } });
      await tx.guidanceProgressEvent.create({
        data: { progressId: row.id, fromStatus: row.status, toStatus: row.status, kind: 'removed-from-plan', actorId: input.actorId ?? null },
      });
    }
  }
  for (const item of items) {
    const row = byMilestone.get(item.milestoneId);
    if (row) {
      await tx.guidanceMilestoneProgress.update({
        where: { id: row.id },
        data: { position: item.position, inPlan: true },
      });
    } else {
      const created = await tx.guidanceMilestoneProgress.create({
        data: {
          enrollmentId: input.enrollmentId,
          milestoneId: item.milestoneId,
          position: item.position,
          attemptsAllowed: GUIDANCE_MILESTONE_INITIAL_ATTEMPTS,
        },
        select: { id: true },
      });
      await tx.guidanceProgressEvent.create({
        data: { progressId: created.id, fromStatus: null, toStatus: 'LOCKED', kind: 'added-to-plan', actorId: input.actorId ?? null },
      });
    }
  }
  await unlockNextInTx(tx, input.enrollmentId, input.actorId);
}
