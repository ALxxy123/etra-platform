import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { AuthUser } from '@etra/types';
import { guidanceScopedQuestionSchema, type GuidanceScopedQuestionInput } from '@etra/validators';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { assertAuthorInTx } from '../catalog/catalog.prisma.repository';

type Tx = Prisma.TransactionClient;
type Author = Pick<AuthUser, 'id' | 'role'>;

/** Version-bound assessment authoring. Shared/global questions are deliberately
 * excluded so one track author cannot change another track's assessment. */
@Injectable()
export class GuidanceQuestionsAuthoringService {
  constructor(private readonly prisma: PrismaService) {}

  private async version(tx: Tx, actor: Author, versionId: string, write: boolean) {
    if (write) await tx.$queryRaw`SELECT id FROM guidance_track_versions WHERE id = ${versionId}::uuid FOR UPDATE`;
    const version = await tx.guidanceTrackVersion.findFirst({
      where: { id: versionId, track: { deletedAt: null } },
      select: { id: true, trackId: true, status: true },
    });
    if (!version) throw new NotFoundException('الإصدار غير موجود');
    if (actor.role !== 'ADMIN') {
      if (actor.role !== 'MENTOR') throw new NotFoundException('الإصدار غير موجود');
      await assertAuthorInTx(tx, actor.id, version.trackId);
    }
    if (write && !['DRAFT', 'CHANGES_REQUESTED'].includes(version.status)) {
      throw new ConflictException('أسئلة الإصدار المعتمد ثابتة — أنشئ إصداراً جديداً');
    }
    return version;
  }

  async list(actor: Author, versionId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.version(tx, actor, versionId, false);
      const questions = await tx.guidanceQuestion.findMany({ where: { trackVersionId: versionId, archivedAt: null }, orderBy: [{ variantGroup: 'asc' }, { createdAt: 'asc' }], take: 500 });
      const ids = questions.map((question) => question.id);
      const presented = ids.length ? await tx.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT q->>'id' AS id FROM guidance_assessment_attempts a, jsonb_array_elements(a.questions) q
        WHERE q->>'id' = ANY(${ids}::text[])` : [];
      const used = new Set(presented.map((row) => row.id));
      return questions.map((row) => ({ ...row, used: used.has(row.id) }));
    });
  }

  async save(actor: Author, versionId: string, input: GuidanceScopedQuestionInput, questionId?: string) {
    const checked = guidanceScopedQuestionSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      await this.version(tx, actor, versionId, true);
      if (!(await tx.guidanceTrackSkill.count({ where: { versionId, skillId: checked.skillId, skill: { deletedAt: null } } }))) {
        throw new UnprocessableEntityException('المهارة ليست ضمن إصدار المسار');
      }
      if (questionId) {
        const existing = await tx.guidanceQuestion.findFirst({ where: { id: questionId, trackVersionId: versionId, archivedAt: null } });
        if (!existing) throw new NotFoundException('السؤال غير موجود');
        if (existing.kind !== checked.kind) throw new UnprocessableEntityException('لا يتغيّر نوع السؤال');
      }
      const data = { ...checked, options: checked.options as Prisma.InputJsonValue };
      const question = questionId
        ? await tx.guidanceQuestion.update({ where: { id: questionId, trackVersionId: versionId }, data })
        : await tx.guidanceQuestion.create({ data: { ...data, trackVersionId: versionId } });
      await tx.guidanceAudit.create({ data: { actorId: actor.id, action: questionId ? 'assessment.version-question.update' : 'assessment.version-question.create', entityType: 'question', entityId: question.id, metadata: { trackVersionId: versionId } } });
      return question;
    });
  }

  async archive(actor: Author, versionId: string, questionId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.version(tx, actor, versionId, true);
      const question = await tx.guidanceQuestion.findFirst({ where: { id: questionId, trackVersionId: versionId, archivedAt: null } });
      if (!question) throw new NotFoundException('السؤال غير موجود');
      await tx.guidanceQuestion.update({ where: { id: question.id }, data: { archivedAt: new Date() } });
      await tx.guidanceAudit.create({ data: { actorId: actor.id, action: 'assessment.version-question.archive', entityType: 'question', entityId: question.id, reason, metadata: { trackVersionId: versionId } } });
      return { ok: true };
    });
  }
}
