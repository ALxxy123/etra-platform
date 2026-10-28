import type { Prisma } from '@prisma/client';

/** A new editable version gets independent copies; existing learner attempts and
 * the old published bank keep their IDs and snapshots. */
export async function cloneScopedQuestionsInTx(tx: Prisma.TransactionClient, fromVersionId: string, toVersionId: string) {
  const questions = await tx.guidanceQuestion.findMany({ where: { trackVersionId: fromVersionId, archivedAt: null } });
  if (!questions.length) return;
  await tx.guidanceQuestion.createMany({ data: questions.map((question) => ({
    trackVersionId: toVersionId,
    kind: question.kind,
    skillId: question.skillId,
    difficulty: question.difficulty,
    variantGroup: question.variantGroup,
    prompt: question.prompt,
    options: question.options as Prisma.InputJsonValue,
  })) });
}
