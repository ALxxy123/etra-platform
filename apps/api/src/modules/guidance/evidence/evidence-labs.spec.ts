import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { LAB_TEMPLATES, gradeReview } from '@etra/guidance-labs';
import { guidanceEvidenceItemSchema } from '@etra/validators';
import { artifactHash } from '../../guidance-labs/lab-artifact';
import { resolveEvidenceInTx } from './evidence-files';

const id = '10000000-0000-4000-8000-000000000001';
const enrollmentId = '20000000-0000-4000-8000-000000000002';
const userId = '30000000-0000-4000-8000-000000000003';
const evidence = [{ type: 'LAB_RESULT' as const, guidanceLabAttemptId: id }];
const definition = structuredClone(LAB_TEMPLATES[0]!.definition);
const review = {
  revision: 2,
  verdict: 'reviewed',
  feedback: 'اجتاز العمل معايير اللاب المطلوبة بعد مراجعة المصدر.',
  criteria: definition.rubric.map((c) => ({ id: c.id, points: c.weight, comment: 'مستوفى' })),
};
const row = () => {
  const source = { userId, labVersion: 2, definition, payload: { files: [], links: [], notes: 'عمل الطالب' } };
  return {
    ...source, id, labId: '40000000-0000-4000-8000-000000000004', enrollmentId,
    review, score: gradeReview(definition, review).score, artifactHash: artifactHash(source),
    reviewedAt: new Date('2026-10-20T10:00:00Z'), reviewedById: '50000000-0000-4000-8000-000000000005',
  };
};
const txOf = (rows: unknown[]) => ({ $queryRaw: vi.fn().mockResolvedValue(rows) }) as unknown as Prisma.TransactionClient;

describe('internal lab result evidence contract', () => {
  it('accepts one internal reference only for LAB_RESULT and never accepts client score/snapshot', () => {
    expect(guidanceEvidenceItemSchema.safeParse(evidence[0]).success).toBe(true);
    for (const value of [
      { ...evidence[0], url: 'https://example.com/result' },
      { ...evidence[0], fileId: enrollmentId },
      { ...evidence[0], type: 'FILE' },
      { ...evidence[0], score: 100 },
      { ...evidence[0], lab: { score: 100 } },
    ]) expect(guidanceEvidenceItemSchema.safeParse(value).success).toBe(false);
    expect(guidanceEvidenceItemSchema.safeParse({ type: 'LAB_RESULT', url: 'https://example.com/result' }).success).toBe(true);
  });

  it('copies an independently checked, reviewed version without changing milestone/skill state', async () => {
    const source = row();
    const tx = txOf([source]);
    const result = await resolveEvidenceInTx(tx, { enrollmentId, userId, evidence });
    expect(result).toEqual({ fileIds: [], stored: [{ type: 'LAB_RESULT', lab: {
      attemptId: id, labId: source.labId, enrollmentId, labVersion: 2, title: definition.title,
      artifactHash: source.artifactHash, score: 100, reviewedAt: source.reviewedAt.toISOString(),
      reviewedById: source.reviewedById, review,
    } }] });
    expect(Object.keys(tx)).toEqual(['$queryRaw']);
  });

  it('rejects missing/unauthorized sources, duplicate references, content tampering and altered grades', async () => {
    expect(await resolveEvidenceInTx(txOf([]), { enrollmentId, userId, evidence })).toBeNull();
    const tx = txOf([row()]);
    expect(await resolveEvidenceInTx(tx, { enrollmentId, userId, evidence: [...evidence, ...evidence] })).toBeNull();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    for (const changed of [
      { ...row(), payload: { files: [], links: [], notes: 'مصدر آخر' } },
      { ...row(), score: 70 },
      { ...row(), review: { ...review, verdict: 'changes_requested' } },
      { ...row(), review: { ...review, criteria: [] } },
    ]) expect(await resolveEvidenceInTx(txOf([changed]), { enrollmentId, userId, evidence })).toBeNull();
  });

  it('keeps an external result unverified and never adds an internal result label', async () => {
    const tx = txOf([]);
    expect(await resolveEvidenceInTx(tx, { enrollmentId, userId, evidence: [{ type: 'LAB_RESULT', url: 'https://example.com/result' }] }))
      .toEqual({ fileIds: [], stored: [{ type: 'LAB_RESULT', url: 'https://example.com/result' }] });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
