import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  guidanceVersionContentSchema,
  type CreateGuidanceSkillInput,
  type CreateGuidanceTrackInput,
  type GuidanceVersionContent,
  type GuidanceVersionContentInput,
  type GuidanceVersionTransitionInput,
  type UpdateGuidanceSkillInput,
  type UpdateGuidanceTrackInput,
} from '@etra/validators';
import {
  GUIDANCE_CATALOG_REPOSITORY,
  type GuidanceCatalogRepository,
  type VersionRecord,
  type VersionTransitionPatch,
} from './catalog.repository';
import { isVersionEditable, isVersionOpen, transitionVersion } from './track-version-status';
import {
  contentCompletenessIssues,
  contentReferenceIssues,
} from './version-content-validation';

/**
 * كتالوج الإرشاد — المسارات والمهارات وإصدارات المحتوى.
 *
 * كل فعل إداري يُكتب معه قيد تدقيق في المعاملة نفسها (المستودع يضمن ذلك).
 * الإصدار المنشور لا يُمسّ: التعديل = إصدار جديد يمرّ بالمراجعة من جديد.
 */
@Injectable()
export class GuidanceCatalogService {
  constructor(
    @Inject(GUIDANCE_CATALOG_REPOSITORY)
    private readonly repo: GuidanceCatalogRepository,
  ) {}

  // ─────────────────────────────── المسارات ───────────────────────────────

  listTracks() {
    return this.repo.listTracks();
  }

  async getTrack(id: string) {
    const track = await this.repo.findTrack(id);
    if (!track) throw new NotFoundException('المسار غير موجود');
    return track;
  }

  async createTrack(input: CreateGuidanceTrackInput, actorId: string) {
    if (await this.repo.activeTrackSlugTaken(input.slug)) {
      throw new ConflictException('يوجد مسار بهذا المعرّف');
    }
    return this.repo.createTrackWithDraft(input, {
      actorId,
      action: 'catalog.track.create',
      entityType: 'track',
      entityId: '',
    });
  }

  async updateTrack(id: string, input: UpdateGuidanceTrackInput, actorId: string) {
    await this.getTrack(id);
    return this.repo.updateTrack(id, input, {
      actorId,
      action: 'catalog.track.update',
      entityType: 'track',
      entityId: id,
      metadata: { fields: Object.keys(input) },
    });
  }

  /** أرشفة (حذف ناعم). المسار ذو إصدار منشور يُوقف إصداره أولاً — لا يختفي من تحت طلابه. */
  async archiveTrack(id: string, reason: string, actorId: string) {
    const track = await this.getTrack(id);
    if (track.versions.some((v) => v.status === 'PUBLISHED')) {
      throw new ConflictException('أوقف الإصدار المنشور قبل أرشفة المسار');
    }
    await this.repo.softDeleteTrack(id, {
      actorId,
      action: 'catalog.track.archive',
      entityType: 'track',
      entityId: id,
      reason,
    });
  }

  // ─────────────────────────────── المهارات ───────────────────────────────

  listSkills() {
    return this.repo.listSkills();
  }

  async createSkill(input: CreateGuidanceSkillInput, actorId: string) {
    if (await this.repo.activeSkillSlugTaken(input.slug)) {
      throw new ConflictException('توجد مهارة بهذا المعرّف');
    }
    return this.repo.createSkill(input, {
      actorId,
      action: 'catalog.skill.create',
      entityType: 'skill',
      entityId: '',
    });
  }

  async updateSkill(id: string, input: UpdateGuidanceSkillInput, actorId: string) {
    if (!(await this.repo.findSkill(id))) throw new NotFoundException('المهارة غير موجودة');
    return this.repo.updateSkill(id, input, {
      actorId,
      action: 'catalog.skill.update',
      entityType: 'skill',
      entityId: id,
      metadata: { fields: Object.keys(input) },
    });
  }

  /** المهارة المستعملة في أي إصدار لا تُؤرشف — ستنكسر مراجع ذلك الإصدار. */
  async archiveSkill(id: string, reason: string, actorId: string) {
    if (!(await this.repo.findSkill(id))) throw new NotFoundException('المهارة غير موجودة');
    if (await this.repo.skillInUse(id)) {
      throw new ConflictException('المهارة مستعملة في إصدار مسار — أزلها منه أولاً');
    }
    await this.repo.softDeleteSkill(id, {
      actorId,
      action: 'catalog.skill.archive',
      entityType: 'skill',
      entityId: id,
      reason,
    });
  }

  // ─────────────────────────────── الإصدارات ───────────────────────────────

  private async getVersionRecord(id: string): Promise<VersionRecord> {
    const version = await this.repo.findVersion(id);
    if (!version) throw new NotFoundException('الإصدار غير موجود');
    return version;
  }

  /** الإصدار بمحتواه، ومعه ما ينقصه للمراجعة — تعرضه اللوحة قبل الإرسال. */
  async getVersion(id: string) {
    const version = await this.getVersionRecord(id);
    const content = await this.repo.getVersionContent(id);
    return {
      ...version,
      editable: isVersionEditable(version.status),
      content,
      reviewIssues: contentCompletenessIssues(content),
    };
  }

  async saveContent(id: string, input: GuidanceVersionContentInput, actorId: string, authoring = false) {
    const version = await this.getVersionRecord(id);
    if (!isVersionEditable(version.status)) {
      throw new ConflictException('الإصدار ليس قابلاً للتحرير في حالته الحالية');
    }
    const content = guidanceVersionContentSchema.parse(input);
    await this.assertReferences(content);

    const saved = await this.repo.replaceVersionContent(id, content, {
      actorId,
      action: 'catalog.version.save',
      authoring,
      entityType: 'track_version',
      entityId: id,
      metadata: {
        levels: content.levels.length,
        skills: content.skills.length,
        milestones: content.milestones.length,
      },
    });
    if (!saved) {
      throw new ConflictException('تغيّرت حالة الإصدار أثناء الحفظ — أعد التحميل');
    }
    return this.getVersion(id);
  }

  /**
   * إصدار جديد لمسار منشور، محتواه نسخة من آخر إصدار. واحد مفتوح فقط لكل مسار
   * (والقاعدة تفرض ذلك أيضاً بفهرس جزئي).
   */
  async createNextVersion(trackId: string, actorId: string, authoring = false) {
    const track = await this.getTrack(trackId);
    const open = track.versions.find((v) => isVersionOpen(v.status));
    if (open) {
      throw new ConflictException(`يوجد إصدار مفتوح بالفعل (الإصدار ${open.version})`);
    }
    const latest = track.versions[0];
    const content: GuidanceVersionContent = latest
      ? { ...(await this.repo.getVersionContent(latest.id)), changeNote: undefined }
      : guidanceVersionContentSchema.parse({});
    const versionId = await this.repo.createVersion(trackId, content, actorId, {
      actorId,
      action: 'catalog.version.create',
      authoring,
      entityType: 'track_version',
      metadata: { trackId, fromVersion: latest?.version ?? null },
    });
    return this.getVersion(versionId);
  }

  async transition(id: string, input: GuidanceVersionTransitionInput, actorId: string, authoring = false) {
    const version = await this.getVersionRecord(id);
    const result = transitionVersion(version.status, input.action, input.reason);
    if (!result.ok) {
      throw result.error === 'REASON_REQUIRED'
        ? new UnprocessableEntityException('هذا الإجراء يتطلب سبباً')
        : new ConflictException('لا يمكن تنفيذ هذا الإجراء في حالة الإصدار الحالية');
    }

    // الإرسال والاعتماد والنشر كلها تشترط محتوى مكتملاً — يُعاد الفحص عند كل
    // خطوة لا عند الإرسال وحده، فمهارة أُرشفت في الأثناء لا تمرّ إلى النشر.
    if (input.action === 'SUBMIT' || input.action === 'APPROVE' || input.action === 'PUBLISH') {
      const content = await this.repo.getVersionContent(id);
      await this.assertReferences(content);
      const issues = contentCompletenessIssues(content);
      if (issues.length > 0) {
        throw new UnprocessableEntityException({
          message: 'الإصدار غير مكتمل للمراجعة',
          issues,
        });
      }
    }

    const now = new Date();
    const patch: VersionTransitionPatch = {};
    if (input.action === 'SUBMIT') Object.assign(patch, { submittedAt: now, reviewNote: null });
    if (input.action === 'REQUEST_CHANGES') patch.reviewNote = input.reason?.trim() ?? null;
    if (input.action === 'APPROVE') Object.assign(patch, { approvedById: actorId, approvedAt: now });
    if (input.action === 'PUBLISH') patch.publishedAt = now;
    if (input.action === 'DEPRECATE') patch.deprecatedAt = now;

    const moved = await this.repo.transitionVersion(id, version.status, result.to, patch, {
      actorId,
      action: `catalog.version.${input.action.toLowerCase()}`,
      authoring,
      entityType: 'track_version',
      entityId: id,
      reason: input.reason?.trim() || undefined,
      metadata: { from: version.status, to: result.to, trackId: version.trackId },
    });
    if (!moved) {
      throw new ConflictException('تغيّرت حالة الإصدار في الأثناء — أعد التحميل');
    }
    return this.getVersion(id);
  }

  // ─────────────────────────────── العرض العام والتدقيق ───────────────────────────────

  listPublished(visibleTrackIds?: string[]) {
    return this.repo.listPublishedOutlines(visibleTrackIds);
  }

  async getPublished(slug: string, visibleTrackIds?: string[]) {
    const outline = await this.repo.findPublishedOutline(slug, visibleTrackIds);
    if (!outline) throw new NotFoundException('المسار غير موجود');
    return outline;
  }

  listAudit(entityType: string, entityId: string) {
    return this.repo.listAudit(entityType, entityId);
  }

  /** مراجع المستند سليمة، وكل مهاراته موجودة وغير مؤرشفة. */
  private async assertReferences(content: GuidanceVersionContent) {
    const issues = contentReferenceIssues(content);
    const referenced = [
      ...new Set([
        ...content.skills.map((s) => s.skillId),
        ...content.prerequisites.flatMap((p) => [p.skillId, p.requiresSkillId]),
        ...content.milestones.flatMap((m) => m.skillIds),
      ]),
    ];
    const active = new Set(await this.repo.activeSkillIds(referenced));
    if (referenced.some((id) => !active.has(id))) {
      issues.push('يشير المحتوى إلى مهارة غير موجودة أو مؤرشفة');
    }
    if (issues.length > 0) {
      throw new UnprocessableEntityException({ message: 'محتوى الإصدار غير سليم', issues });
    }
  }
}
