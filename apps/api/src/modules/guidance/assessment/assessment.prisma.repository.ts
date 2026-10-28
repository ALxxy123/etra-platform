import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  GuidanceAttemptStage,
  GuidanceAttemptStatus,
  GuidanceQuestionInput,
  GuidanceQuestionKind,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import type {
  AdminQuestionRecord,
  AttemptRecord,
  AttemptWrite,
  GuidanceAssessmentRepository,
  NewAttempt,
  ResultRecord,
} from './assessment.repository';
import type {
  BankQuestion,
  GuidanceBrief,
  QuestionOption,
  QuestionSnapshot,
  SkillResult,
  TrackContext,
} from './assessment-types';

type Tx = Prisma.TransactionClient;

const VERSION_CONTEXT = {
  id: true,
  version: true,
  requirements: true,
  track: { select: { id: true, slug: true, title: true } },
  levels: { orderBy: { position: 'asc' }, select: { key: true, title: true } },
  skills: {
    orderBy: { position: 'asc' },
    select: {
      skillId: true,
      targetLevel: true,
      level: { select: { key: true } },
      skill: { select: { name: true } },
    },
  },
  milestones: {
    orderBy: { position: 'asc' },
    select: {
      title: true,
      expectedOutput: true,
      estimatedHours: true,
      isRequired: true,
      level: { select: { key: true } },
    },
  },
} satisfies Prisma.GuidanceTrackVersionSelect;

type VersionContextRow = Prisma.GuidanceTrackVersionGetPayload<{ select: typeof VERSION_CONTEXT }>;

function toTrackContext(row: VersionContextRow): TrackContext {
  return {
    trackId: row.track.id,
    trackSlug: row.track.slug,
    trackTitle: row.track.title,
    versionId: row.id,
    version: row.version,
    requirements: row.requirements ?? [],
    levels: row.levels,
    skills: row.skills.map((s) => ({
      skillId: s.skillId,
      name: s.skill.name,
      targetLevel: s.targetLevel,
      levelKey: s.level?.key ?? null,
    })),
    milestones: row.milestones.map((m) => ({
      title: m.title,
      expectedOutput: m.expectedOutput,
      estimatedHours: m.estimatedHours,
      isRequired: m.isRequired,
      levelKey: m.level?.key ?? null,
    })),
  };
}

type QuestionRow = {
  id: string;
  kind: GuidanceQuestionKind;
  skillId: string | null;
  difficulty: number | null;
  variantGroup: string;
  prompt: string;
  options: Prisma.JsonValue;
};

function toBankQuestion(row: QuestionRow): BankQuestion {
  return {
    id: row.id,
    kind: row.kind,
    skillId: row.skillId,
    difficulty: row.difficulty,
    variantGroup: row.variantGroup,
    prompt: row.prompt,
    options: row.options as unknown as QuestionOption[],
  };
}

const ATTEMPT_INCLUDE = {
  answers: { select: { questionId: true, optionKey: true } },
} satisfies Prisma.GuidanceAssessmentAttemptInclude;

type AttemptRow = Prisma.GuidanceAssessmentAttemptGetPayload<{ include: typeof ATTEMPT_INCLUDE }>;

function toAttempt(row: AttemptRow): AttemptRecord {
  return {
    id: row.id,
    userId: row.userId,
    status: row.status,
    stage: row.stage,
    rulesVersion: row.rulesVersion,
    goal: row.goal,
    background: row.background,
    weeklyHours: row.weeklyHours,
    targetRole: row.targetRole,
    chosenTrackId: row.chosenTrackId,
    recommendedTrackId: row.recommendedTrackId,
    trackVersionId: row.trackVersionId,
    questions: row.questions as unknown as QuestionSnapshot[],
    answers: new Map(row.answers.map((a) => [a.questionId, a.optionKey])),
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    updatedAt: row.updatedAt,
  };
}

/** يقفل صفّ المحاولة ويتحقق من حالتها ومرحلتها قبل أي كتابة. */
async function lockAttempt(
  tx: Tx,
  id: string,
  stage: GuidanceAttemptStage | null,
): Promise<AttemptWrite> {
  const rows = await tx.$queryRaw<{ status: GuidanceAttemptStatus; stage: GuidanceAttemptStage }[]>`
    SELECT status, stage FROM guidance_assessment_attempts WHERE id = ${id}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row || row.status !== 'IN_PROGRESS') return 'not_in_progress';
  if (stage && row.stage !== stage) return 'wrong_stage';
  return 'ok';
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

@Injectable()
export class GuidanceAssessmentPrismaRepository implements GuidanceAssessmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────────── سياق المسار ───────────────────────────────

  async publishedTrackContext(slug: string): Promise<TrackContext | null> {
    const row = await this.prisma.guidanceTrackVersion.findFirst({
      where: { status: 'PUBLISHED', track: { slug, deletedAt: null } },
      select: VERSION_CONTEXT,
    });
    return row ? toTrackContext(row) : null;
  }

  async trackContextByVersion(versionId: string): Promise<TrackContext | null> {
    const row = await this.prisma.guidanceTrackVersion.findUnique({
      where: { id: versionId },
      select: VERSION_CONTEXT,
    });
    return row ? toTrackContext(row) : null;
  }

  async publishedTracks() {
    const rows = await this.prisma.guidanceTrack.findMany({
      where: { deletedAt: null, versions: { some: { status: 'PUBLISHED' } } },
      select: { id: true, slug: true, title: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows;
  }

  // ─────────────────────────────── البنك ───────────────────────────────

  async activeSkillQuestions(skillIds: string[], trackVersionId?: string): Promise<BankQuestion[]> {
    if (skillIds.length === 0) return [];
    const rows = await this.prisma.guidanceQuestion.findMany({
      where: { skillId: { in: skillIds }, archivedAt: null, kind: { in: ['KNOWLEDGE', 'SCENARIO'] },
        OR: [{ trackVersionId: null }, ...(trackVersionId ? [{ trackVersionId }] : [])] },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toBankQuestion);
  }

  async activeExplorationQuestions(): Promise<BankQuestion[]> {
    const rows = await this.prisma.guidanceQuestion.findMany({
      where: { kind: 'EXPLORATION', archivedAt: null, trackVersionId: null },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toBankQuestion);
  }

  async seenQuestionIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT q->>'id' AS id
      FROM guidance_assessment_attempts a, jsonb_array_elements(a.questions) q
      WHERE a."userId" = ${userId}::uuid`;
    return rows.map((r) => r.id);
  }

  // ─────────────────────────────── المحاولات ───────────────────────────────

  async findInProgress(userId: string): Promise<AttemptRecord | null> {
    const row = await this.prisma.guidanceAssessmentAttempt.findFirst({
      where: { userId, status: 'IN_PROGRESS' },
      include: ATTEMPT_INCLUDE,
    });
    return row ? toAttempt(row) : null;
  }

  countCompletedSince(userId: string, since: Date): Promise<number> {
    return this.prisma.guidanceAssessmentAttempt.count({
      where: { userId, status: 'COMPLETED', completedAt: { gte: since } },
    });
  }

  async createAttempt(data: NewAttempt): Promise<AttemptRecord | null> {
    try {
      const row = await this.prisma.guidanceAssessmentAttempt.create({
        data: { ...data, questions: json(data.questions) },
        include: ATTEMPT_INCLUDE,
      });
      return toAttempt(row);
    } catch (error) {
      // الفهرس الجزئي: محاولة جارية أُنشئت بطلب متزامن.
      if ((error as { code?: string }).code === 'P2002') return null;
      throw error;
    }
  }

  async findAttempt(id: string): Promise<AttemptRecord | null> {
    const row = await this.prisma.guidanceAssessmentAttempt.findUnique({
      where: { id },
      include: ATTEMPT_INCLUDE,
    });
    return row ? toAttempt(row) : null;
  }

  async listAttempts(userId: string): Promise<AttemptRecord[]> {
    const rows = await this.prisma.guidanceAssessmentAttempt.findMany({
      where: { userId },
      include: ATTEMPT_INCLUDE,
      orderBy: { startedAt: 'desc' },
      take: 20,
    });
    return rows.map(toAttempt);
  }

  saveAnswer(attemptId: string, stage: GuidanceAttemptStage, questionId: string, optionKey: string) {
    return this.prisma.$transaction(async (tx) => {
      const state = await lockAttempt(tx, attemptId, stage);
      if (state !== 'ok') return state;
      await tx.guidanceAssessmentAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId } },
        create: { attemptId, questionId, optionKey },
        update: { optionKey, answeredAt: new Date() },
      });
      // لمس المحاولة: `updatedAt` هو «آخر نشاط» للاستئناف ومؤشرات التعثّر.
      await tx.guidanceAssessmentAttempt.update({ where: { id: attemptId }, data: {} });
      return 'ok' as const;
    });
  }

  enterSkillsStage(
    attemptId: string,
    data: { chosenTrackId: string; recommendedTrackId: string | null; trackVersionId: string; questions: QuestionSnapshot[] },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const state = await lockAttempt(tx, attemptId, 'EXPLORATION');
      if (state !== 'ok') return state;
      const current = await tx.guidanceAssessmentAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        select: { questions: true },
      });
      await tx.guidanceAssessmentAttempt.update({
        where: { id: attemptId },
        data: {
          stage: 'SKILLS',
          chosenTrackId: data.chosenTrackId,
          recommendedTrackId: data.recommendedTrackId,
          trackVersionId: data.trackVersionId,
          questions: json([...(current.questions as unknown as QuestionSnapshot[]), ...data.questions]),
        },
      });
      return 'ok' as const;
    });
  }

  completeAttempt(attemptId: string, result: Omit<ResultRecord, 'id' | 'createdAt' | 'attemptId'>) {
    return this.prisma.$transaction(async (tx) => {
      const state = await lockAttempt(tx, attemptId, 'SKILLS');
      if (state !== 'ok') return state;
      await tx.guidanceAssessmentAttempt.update({
        where: { id: attemptId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      await tx.guidanceAssessmentResult.create({
        data: {
          attemptId,
          userId: result.userId,
          trackVersionId: result.trackVersionId,
          rulesVersion: result.rulesVersion,
          recommendedLevelKey: result.recommendedLevelKey,
          skills: json(result.skills),
          brief: json(result.brief),
        },
      });
      return 'ok' as const;
    });
  }

  abandonAttempt(attemptId: string) {
    return this.prisma.$transaction(async (tx) => {
      const state = await lockAttempt(tx, attemptId, null);
      if (state !== 'ok') return state;
      await tx.guidanceAssessmentAttempt.update({ where: { id: attemptId }, data: { status: 'ABANDONED' } });
      return 'ok' as const;
    });
  }

  async findResult(attemptId: string): Promise<ResultRecord | null> {
    const row = await this.prisma.guidanceAssessmentResult.findUnique({ where: { attemptId } });
    if (!row) return null;
    return {
      ...row,
      skills: row.skills as unknown as SkillResult[],
      brief: row.brief as unknown as GuidanceBrief,
    };
  }

  // ─────────────────────────────── إدارة البنك ───────────────────────────────

  private async usedIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const answered = await this.prisma.guidanceAssessmentAnswer.findMany({
      where: { questionId: { in: ids } },
      select: { questionId: true },
      distinct: ['questionId'],
    });
    const presented = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT q->>'id' AS id
      FROM guidance_assessment_attempts a, jsonb_array_elements(a.questions) q
      WHERE q->>'id' = ANY(${ids}::text[])`;
    return new Set([...answered.map((a) => a.questionId), ...presented.map((p) => p.id)]);
  }

  async listQuestions(filter: { skillId?: string; kind?: GuidanceQuestionKind; includeArchived?: boolean }) {
    const rows = await this.prisma.guidanceQuestion.findMany({
      where: {
        skillId: filter.skillId,
        kind: filter.kind,
        archivedAt: filter.includeArchived ? undefined : null,
        trackVersionId: null,
      },
      orderBy: [{ variantGroup: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
    const used = await this.usedIds(rows.map((r) => r.id));
    return rows.map((row) => ({
      ...toBankQuestion(row),
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      used: used.has(row.id),
    }));
  }

  async findQuestion(id: string): Promise<AdminQuestionRecord | null> {
    const row = await this.prisma.guidanceQuestion.findFirst({ where: { id, trackVersionId: null } });
    if (!row) return null;
    const used = await this.usedIds([id]);
    return { ...toBankQuestion(row), archivedAt: row.archivedAt, createdAt: row.createdAt, used: used.has(id) };
  }

  private questionData(input: GuidanceQuestionInput) {
    return {
      kind: input.kind,
      skillId: input.kind === 'EXPLORATION' ? null : input.skillId,
      difficulty: input.kind === 'EXPLORATION' ? null : input.difficulty,
      variantGroup: input.variantGroup,
      prompt: input.prompt,
      options: json(input.options),
    };
  }

  async createQuestion(input: GuidanceQuestionInput, actorId: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.guidanceQuestion.create({ data: this.questionData(input) });
      await tx.guidanceAudit.create({
        data: { actorId, action: 'assessment.question.create', entityType: 'question', entityId: created.id },
      });
      return created;
    });
    return { ...toBankQuestion(row), archivedAt: null, createdAt: row.createdAt, used: false };
  }

  async updateQuestion(id: string, input: GuidanceQuestionInput, actorId: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.guidanceQuestion.update({ where: { id, trackVersionId: null }, data: this.questionData(input) });
      await tx.guidanceAudit.create({
        data: { actorId, action: 'assessment.question.update', entityType: 'question', entityId: id },
      });
      return updated;
    });
    return { ...toBankQuestion(row), archivedAt: row.archivedAt, createdAt: row.createdAt, used: false };
  }

  async archiveQuestion(id: string, reason: string, actorId: string) {
    await this.prisma.$transaction([
      this.prisma.guidanceQuestion.update({ where: { id, trackVersionId: null }, data: { archivedAt: new Date() } }),
      this.prisma.guidanceAudit.create({
        data: { actorId, action: 'assessment.question.archive', entityType: 'question', entityId: id, reason },
      }),
    ]);
  }

  async activeSkillExists(skillId: string): Promise<boolean> {
    return (await this.prisma.guidanceSkill.count({ where: { id: skillId, deletedAt: null } })) > 0;
  }
}
