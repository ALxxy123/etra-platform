import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CreateGuidanceSkillInput,
  CreateGuidanceTrackInput,
  GuidanceContentStatus,
  GuidanceVersionContent,
  UpdateGuidanceSkillInput,
  UpdateGuidanceTrackInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { cloneContentAssetsInTx } from '../content-assets/content-assets.service';
import { cloneScopedQuestionsInTx } from '../assessment/question-clone';
import type {
  GuidanceAuditEntry,
  GuidanceCatalogRepository,
  PublishedTrackOutline,
  SkillRecord,
  TrackRecord,
  VersionRecord,
  VersionTransitionPatch,
} from './catalog.repository';

type Tx = Prisma.TransactionClient;

const EDITABLE: GuidanceContentStatus[] = ['DRAFT', 'CHANGES_REQUESTED'];

const TRACK_SELECT = {
  id: true,
  slug: true,
  title: true,
  family: true,
  domainId: true,
  domain: { select: { id: true, slug: true, name: true } },
  summary: true,
  createdAt: true,
  updatedAt: true,
  versions: {
    select: { id: true, version: true, status: true, publishedAt: true, updatedAt: true },
    orderBy: { version: 'desc' },
  },
} satisfies Prisma.GuidanceTrackSelect;

const SKILL_SELECT = {
  id: true,
  slug: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.GuidanceSkillSelect;

function writeAudit(tx: Tx, entry: GuidanceAuditEntry) {
  return tx.guidanceAudit.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      reason: entry.reason ?? null,
      metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

@Injectable()
export class GuidanceCatalogPrismaRepository implements GuidanceCatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────────── المسارات ───────────────────────────────

  listTracks(): Promise<TrackRecord[]> {
    return this.prisma.guidanceTrack.findMany({
      where: { deletedAt: null },
      select: TRACK_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  findTrack(id: string): Promise<TrackRecord | null> {
    return this.prisma.guidanceTrack.findFirst({
      where: { id, deletedAt: null },
      select: TRACK_SELECT,
    });
  }

  async activeTrackSlugTaken(slug: string): Promise<boolean> {
    return (await this.prisma.guidanceTrack.count({ where: { slug, deletedAt: null } })) > 0;
  }

  createTrackWithDraft(input: CreateGuidanceTrackInput, audit: GuidanceAuditEntry) {
    return this.prisma.$transaction(async (tx) => {
      await assertDomainInTx(tx, input.domainId);
      const created = await tx.guidanceTrack.create({
        data: {
          slug: input.slug,
          title: input.title,
          family: input.family,
          domainId: input.domainId ?? null,
          summary: input.summary ?? null,
        },
      });
      const version = await tx.guidanceTrackVersion.create({
        data: { trackId: created.id, version: 1, createdById: audit.actorId },
      });
      await writeAudit(tx, { ...audit, entityId: created.id, metadata: { slug: input.slug } });
      const track = await tx.guidanceTrack.findUniqueOrThrow({
        where: { id: created.id },
        select: TRACK_SELECT,
      });
      return { track, versionId: version.id };
    });
  }

  updateTrack(id: string, input: UpdateGuidanceTrackInput, audit: GuidanceAuditEntry) {
    return this.prisma.$transaction(async (tx) => {
      await assertDomainInTx(tx, input.domainId);
      await tx.guidanceTrack.update({ where: { id }, data: input });
      await writeAudit(tx, audit);
      return tx.guidanceTrack.findUniqueOrThrow({ where: { id }, select: TRACK_SELECT });
    });
  }

  async softDeleteTrack(id: string, audit: GuidanceAuditEntry): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.guidanceTrack.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAudit(tx, audit);
    });
  }

  // ─────────────────────────────── المهارات ───────────────────────────────

  listSkills(): Promise<SkillRecord[]> {
    return this.prisma.guidanceSkill.findMany({
      where: { deletedAt: null },
      select: SKILL_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  findSkill(id: string): Promise<SkillRecord | null> {
    return this.prisma.guidanceSkill.findFirst({ where: { id, deletedAt: null }, select: SKILL_SELECT });
  }

  async activeSkillSlugTaken(slug: string): Promise<boolean> {
    return (await this.prisma.guidanceSkill.count({ where: { slug, deletedAt: null } })) > 0;
  }

  async activeSkillIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.guidanceSkill.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async skillInUse(id: string): Promise<boolean> {
    const [trackSkills, prereqs, milestones] = await Promise.all([
      this.prisma.guidanceTrackSkill.count({ where: { skillId: id } }),
      this.prisma.guidanceSkillPrerequisite.count({
        where: { OR: [{ skillId: id }, { requiresSkillId: id }] },
      }),
      this.prisma.guidanceMilestoneSkill.count({ where: { skillId: id } }),
    ]);
    return trackSkills + prereqs + milestones > 0;
  }

  createSkill(input: CreateGuidanceSkillInput, audit: GuidanceAuditEntry) {
    return this.prisma.$transaction(async (tx) => {
      const skill = await tx.guidanceSkill.create({
        data: { slug: input.slug, name: input.name, description: input.description ?? null },
        select: SKILL_SELECT,
      });
      await writeAudit(tx, { ...audit, entityId: skill.id, metadata: { slug: input.slug } });
      return skill;
    });
  }

  updateSkill(id: string, input: UpdateGuidanceSkillInput, audit: GuidanceAuditEntry) {
    return this.prisma.$transaction(async (tx) => {
      const skill = await tx.guidanceSkill.update({ where: { id }, data: input, select: SKILL_SELECT });
      await writeAudit(tx, audit);
      return skill;
    });
  }

  async softDeleteSkill(id: string, audit: GuidanceAuditEntry): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.guidanceSkill.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAudit(tx, audit);
    });
  }

  // ─────────────────────────────── الإصدارات ───────────────────────────────

  findVersion(id: string): Promise<VersionRecord | null> {
    return this.prisma.guidanceTrackVersion.findUnique({
      where: { id },
      select: {
        id: true,
        trackId: true,
        version: true,
        status: true,
        changeNote: true,
        reviewNote: true,
        createdById: true,
        submittedAt: true,
        approvedById: true,
        approvedAt: true,
        publishedAt: true,
        deprecatedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async getVersionContent(id: string): Promise<GuidanceVersionContent> {
    const version = await this.prisma.guidanceTrackVersion.findUniqueOrThrow({
      where: { id },
      include: {
        levels: { orderBy: { position: 'asc' } },
        skills: { orderBy: { position: 'asc' }, include: { level: { select: { key: true } } } },
        prerequisites: true,
        rubrics: { include: { criteria: { orderBy: { position: 'asc' } } } },
        milestones: {
          orderBy: { position: 'asc' },
          include: {
            level: { select: { key: true } },
            rubric: { select: { key: true } },
            skills: { select: { skillId: true } },
            challenges: {
              orderBy: { position: 'asc' },
              include: { rubric: { select: { key: true } } },
            },
          },
        },
      },
    });

    return {
      changeNote: version.changeNote ?? undefined,
      requirements: version.requirements,
      levels: version.levels.map((level) => ({
        key: level.key,
        title: level.title,
        description: level.description ?? undefined,
      })),
      skills: version.skills.map((skill) => ({
        skillId: skill.skillId,
        levelKey: skill.level?.key,
        targetLevel: skill.targetLevel,
      })),
      prerequisites: version.prerequisites.map((p) => ({
        skillId: p.skillId,
        requiresSkillId: p.requiresSkillId,
      })),
      rubrics: [...version.rubrics]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((rubric) => ({
          key: rubric.key,
          title: rubric.title,
          passingScore: rubric.passingScore,
          criteria: rubric.criteria.map((c) => ({
            title: c.title,
            description: c.description ?? undefined,
            weight: c.weight,
            isCritical: c.isCritical,
          })),
        })),
      milestones: version.milestones.map((m) => ({
        key: m.key,
        levelKey: m.level?.key,
        title: m.title,
        problem: m.problem,
        expectedOutput: m.expectedOutput,
        concept: m.concept ?? undefined,
        demo: m.demo ?? undefined,
        practice: m.practice ?? undefined,
        acceptanceCriteria: m.acceptanceCriteria,
        mentorInsight: m.mentorInsight ?? undefined,
        estimatedHours: m.estimatedHours,
        evidenceTypes: m.evidenceTypes,
        rubricKey: m.rubric?.key,
        isRequired: m.isRequired,
        skillIds: m.skills.map((s) => s.skillId),
        resources: (m.resources as { title: string; url: string }[] | null) ?? [],
        challenges: m.challenges.map((c) => ({
          key: c.key,
          title: c.title,
          prompt: c.prompt,
          evidenceTypes: c.evidenceTypes,
          rubricKey: c.rubric?.key,
          isBaseline: c.isBaseline,
        })),
      })),
    };
  }

  async replaceVersionContent(
    id: string,
    content: GuidanceVersionContent,
    audit: GuidanceAuditEntry,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // قفل صفّ الإصدار: حفظان متزامنان لا يتداخلان، وانتقال حالة متزامن
      // (إرسال للمراجعة) ينتظر ثم يرى المحتوى الجديد كاملاً.
      const locked = await tx.$queryRaw<{ status: GuidanceContentStatus }[]>`
        SELECT status FROM guidance_track_versions WHERE id = ${id}::uuid FOR UPDATE`;
      if (audit.authoring) {
        const v = await tx.guidanceTrackVersion.findUnique({ where: { id }, select: { trackId: true } });
        if (!v) return false;
        await assertAuthorInTx(tx, audit.actorId, v.trackId);
      }
      const status = locked[0]?.status;
      if (!status || !EDITABLE.includes(status)) return false;

      await tx.guidanceMilestone.deleteMany({ where: { versionId: id } });
      await tx.guidanceRubric.deleteMany({ where: { versionId: id } });
      await tx.guidanceSkillPrerequisite.deleteMany({ where: { versionId: id } });
      await tx.guidanceTrackSkill.deleteMany({ where: { versionId: id } });
      await tx.guidanceTrackLevel.deleteMany({ where: { versionId: id } });

      await this.insertContent(tx, id, content);
      await tx.guidanceTrackVersion.update({
        where: { id },
        data: { changeNote: content.changeNote ?? null, requirements: content.requirements },
      });
      await writeAudit(tx, audit);
      return true;
    });
  }

  async createVersion(
    trackId: string,
    content: GuidanceVersionContent,
    createdById: string,
    audit: Omit<GuidanceAuditEntry, 'entityId'>,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      // قفل المسار يسلسل إنشاء الإصدارات: الرقم التالي لا يُحسب مرتين.
      await tx.$queryRaw`SELECT id FROM guidance_tracks WHERE id = ${trackId}::uuid FOR UPDATE`;
      if (audit.authoring) await assertAuthorInTx(tx, audit.actorId, trackId);
      const last = await tx.guidanceTrackVersion.aggregate({
        where: { trackId },
        _max: { version: true },
      });
      const version = await tx.guidanceTrackVersion.create({
        data: {
          trackId,
          version: (last._max.version ?? 0) + 1,
          createdById,
          changeNote: content.changeNote ?? null,
          requirements: content.requirements,
        },
      });
      await this.insertContent(tx, version.id, content);
      if (last._max.version !== null) {
        const source = await tx.guidanceTrackVersion.findUnique({ where: { trackId_version: { trackId, version: last._max.version } }, select: { id: true } });
        if (source) {
          await cloneContentAssetsInTx(tx, source.id, version.id, createdById);
          await cloneScopedQuestionsInTx(tx, source.id, version.id);
        }
      }
      await writeAudit(tx, { ...audit, entityId: version.id });
      return version.id;
    });
  }

  async transitionVersion(
    id: string,
    from: GuidanceContentStatus,
    to: GuidanceContentStatus,
    patch: VersionTransitionPatch,
    audit: GuidanceAuditEntry,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Same order as author saves/questions: version row, then mentor scope.
      await tx.$queryRaw`SELECT id FROM guidance_track_versions WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.guidanceTrackVersion.findUnique({
        where: { id },
        select: { trackId: true },
      });
      if (!current) return false;
      if (audit.authoring) await assertAuthorInTx(tx, audit.actorId, current.trackId);

      if (to === 'PUBLISHED') {
        // المنشور السابق يُوقف أولاً — الفهرس الجزئي لا يقبل منشورَين.
        await tx.guidanceTrackVersion.updateMany({
          where: { trackId: current.trackId, status: 'PUBLISHED' },
          data: { status: 'DEPRECATED', deprecatedAt: new Date() },
        });
      }

      const updated = await tx.guidanceTrackVersion.updateMany({
        where: { id, status: from },
        data: { status: to, ...patch },
      });
      if (updated.count === 0) {
        // تعارض: الحالة تغيّرت منذ القراءة — نُلغي كل ما سبق في المعاملة.
        throw new StaleVersionError();
      }
      await writeAudit(tx, audit);
      return true;
    }).catch((error: unknown) => {
      if (error instanceof StaleVersionError) return false;
      throw error;
    });
  }

  private async insertContent(tx: Tx, versionId: string, content: GuidanceVersionContent) {
    const levelIds = new Map<string, string>();
    for (const [position, level] of content.levels.entries()) {
      const row = await tx.guidanceTrackLevel.create({
        data: {
          versionId,
          key: level.key,
          title: level.title,
          description: level.description ?? null,
          position,
        },
      });
      levelIds.set(level.key, row.id);
    }

    if (content.skills.length > 0) {
      await tx.guidanceTrackSkill.createMany({
        data: content.skills.map((skill, position) => ({
          versionId,
          skillId: skill.skillId,
          levelId: skill.levelKey ? (levelIds.get(skill.levelKey) ?? null) : null,
          targetLevel: skill.targetLevel,
          position,
        })),
      });
    }

    if (content.prerequisites.length > 0) {
      await tx.guidanceSkillPrerequisite.createMany({
        data: content.prerequisites.map((p) => ({
          versionId,
          skillId: p.skillId,
          requiresSkillId: p.requiresSkillId,
        })),
      });
    }

    const rubricIds = new Map<string, string>();
    for (const rubric of content.rubrics) {
      const row = await tx.guidanceRubric.create({
        data: {
          versionId,
          key: rubric.key,
          title: rubric.title,
          passingScore: rubric.passingScore,
          criteria: {
            create: rubric.criteria.map((criterion, position) => ({
              title: criterion.title,
              description: criterion.description ?? null,
              weight: criterion.weight,
              isCritical: criterion.isCritical,
              position,
            })),
          },
        },
      });
      rubricIds.set(rubric.key, row.id);
    }

    for (const [position, milestone] of content.milestones.entries()) {
      await tx.guidanceMilestone.create({
        data: {
          versionId,
          key: milestone.key,
          position,
          levelId: milestone.levelKey ? (levelIds.get(milestone.levelKey) ?? null) : null,
          title: milestone.title,
          problem: milestone.problem,
          expectedOutput: milestone.expectedOutput,
          concept: milestone.concept ?? null,
          demo: milestone.demo ?? null,
          practice: milestone.practice ?? null,
          acceptanceCriteria: milestone.acceptanceCriteria,
          mentorInsight: milestone.mentorInsight ?? null,
          estimatedHours: milestone.estimatedHours,
          evidenceTypes: milestone.evidenceTypes,
          rubricId: milestone.rubricKey ? (rubricIds.get(milestone.rubricKey) ?? null) : null,
          isRequired: milestone.isRequired,
          resources: milestone.resources as Prisma.InputJsonValue,
          skills: { create: milestone.skillIds.map((skillId) => ({ skillId })) },
          challenges: {
            create: milestone.challenges.map((challenge, challengePosition) => ({
              key: challenge.key,
              position: challengePosition,
              title: challenge.title,
              prompt: challenge.prompt,
              evidenceTypes: challenge.evidenceTypes,
              rubricId: challenge.rubricKey ? (rubricIds.get(challenge.rubricKey) ?? null) : null,
              isBaseline: challenge.isBaseline,
            })),
          },
        },
      });
    }
  }

  // ─────────────────────────────── العرض العام ───────────────────────────────

  async listPublishedOutlines(visibleTrackIds?: string[]): Promise<PublishedTrackOutline[]> {
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: { deletedAt: null, ...(visibleTrackIds ? { id: { in: visibleTrackIds } } : {}), versions: { some: { status: 'PUBLISHED' } } },
      select: { slug: true },
      orderBy: { createdAt: 'asc' },
    });
    const outlines = await Promise.all(tracks.map((t) => this.findPublishedOutline(t.slug)));
    return outlines.filter((o): o is PublishedTrackOutline => o !== null);
  }

  async findPublishedOutline(slug: string, visibleTrackIds?: string[]): Promise<PublishedTrackOutline | null> {
    const track = await this.prisma.guidanceTrack.findFirst({
      where: { slug, deletedAt: null, ...(visibleTrackIds ? { id: { in: visibleTrackIds } } : {}) },
      select: {
        slug: true,
        title: true,
        family: true,
        domainId: true,
        domain: { select: { id: true, slug: true, name: true } },
        summary: true,
        versions: {
          where: { status: 'PUBLISHED' },
          take: 1,
          select: {
            version: true,
            publishedAt: true,
            levels: { orderBy: { position: 'asc' } },
            skills: {
              orderBy: { position: 'asc' },
              select: {
                targetLevel: true,
                level: { select: { key: true } },
                skill: { select: { name: true, slug: true } },
              },
            },
            milestones: {
              orderBy: { position: 'asc' },
              select: {
                key: true,
                title: true,
                expectedOutput: true,
                estimatedHours: true,
                isRequired: true,
                level: { select: { key: true } },
              },
            },
          },
        },
      },
    });
    const version = track?.versions[0];
    if (!track || !version) return null;
    return {
      slug: track.slug,
      title: track.title,
      family: track.family,
      domainId: track.domainId,
      domain: track.domain,
      summary: track.summary,
      version: version.version,
      publishedAt: version.publishedAt,
      levels: version.levels.map((l) => ({ key: l.key, title: l.title, description: l.description })),
      skills: version.skills.map((s) => ({
        name: s.skill.name,
        slug: s.skill.slug,
        targetLevel: s.targetLevel,
        levelKey: s.level?.key ?? null,
      })),
      milestones: version.milestones.map((m) => ({
        key: m.key,
        title: m.title,
        expectedOutput: m.expectedOutput,
        estimatedHours: m.estimatedHours,
        levelKey: m.level?.key ?? null,
        isRequired: m.isRequired,
      })),
    };
  }

  listAudit(entityType: string, entityId: string) {
    return this.prisma.guidanceAudit.findMany({
      where: { entityType, entityId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        action: true,
        reason: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
      },
    });
  }
}

class StaleVersionError extends Error {}

/** Assignment edits and author writes share the mentor capacity lock. */
export async function assertAuthorInTx(tx: Tx, userId: string, trackId: string): Promise<void> {
  const mentor = await tx.guidanceMentor.findUnique({ where: { userId }, select: { id: true } });
  if (!mentor) throw new NotFoundException('المسار غير موجود');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'guidance-mentor-capacity:' + mentor.id}))`;
  const assigned = await tx.guidanceMentorTrack.findFirst({
    where: { mentorId: mentor.id, trackId, track: { deletedAt: null }, mentor: { status: 'ACTIVE', user: { role: 'MENTOR', status: 'ACTIVE', deletedAt: null } } },
    select: { trackId: true },
  });
  if (!assigned) throw new NotFoundException('المسار غير موجود');
}

async function assertDomainInTx(tx: Tx, domainId: string | null | undefined) {
  if (!domainId) return;
  await tx.$queryRaw`SELECT id FROM guidance_domains WHERE id = ${domainId}::uuid FOR UPDATE`;
  if (!(await tx.guidanceDomain.count({ where: { id: domainId, archivedAt: null } }))) throw new NotFoundException('المجال غير موجود أو مؤرشف');
}
