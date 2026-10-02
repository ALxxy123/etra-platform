import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  GuidanceContentStatus,
  GuidanceVersionContent,
} from '@etra/validators';
import { SKILL, completeContent } from './catalog.fixtures';
import type {
  GuidanceAuditEntry,
  GuidanceCatalogRepository,
  SkillRecord,
  TrackRecord,
  VersionRecord,
} from './catalog.repository';
import { GuidanceCatalogService } from './catalog.service';

const ACTOR = '11111111-1111-4111-8111-111111111111';

/** مستودع في الذاكرة يحاكي قيود القاعدة المهمة (منشور واحد، تحكّم متفائل). */
class FakeRepo implements GuidanceCatalogRepository {
  tracks = new Map<string, Omit<TrackRecord, 'versions'> & { deleted: boolean }>();
  skills = new Map<string, SkillRecord & { deleted: boolean }>();
  versions = new Map<string, VersionRecord>();
  contents = new Map<string, GuidanceVersionContent>();
  audits: GuidanceAuditEntry[] = [];
  private seq = 0;

  private id() {
    this.seq += 1;
    return `00000000-0000-4000-9000-${String(this.seq).padStart(12, '0')}`;
  }

  private withVersions(trackId: string): TrackRecord {
    const { deleted: _deleted, ...track } = this.tracks.get(trackId)!;
    const versions = [...this.versions.values()]
      .filter((v) => v.trackId === trackId)
      .sort((a, b) => b.version - a.version)
      .map(({ id, version, status, publishedAt, updatedAt }) => ({ id, version, status, publishedAt, updatedAt }));
    return { ...track, versions };
  }

  private newVersion(trackId: string, version: number, content: GuidanceVersionContent): string {
    const id = this.id();
    const now = new Date();
    this.versions.set(id, {
      id, trackId, version, status: 'DRAFT', changeNote: null, reviewNote: null,
      createdById: ACTOR, submittedAt: null, approvedById: null, approvedAt: null,
      publishedAt: null, deprecatedAt: null, createdAt: now, updatedAt: now,
    });
    this.contents.set(id, structuredClone(content));
    return id;
  }

  async listTracks() {
    return [...this.tracks.values()].filter((t) => !t.deleted).map((t) => this.withVersions(t.id));
  }
  async findTrack(id: string) {
    const track = this.tracks.get(id);
    return track && !track.deleted ? this.withVersions(id) : null;
  }
  async activeTrackSlugTaken(slug: string) {
    return [...this.tracks.values()].some((t) => t.slug === slug && !t.deleted);
  }
  async createTrackWithDraft(input: { slug: string; title: string; family: TrackRecord['family']; summary?: string }, audit: GuidanceAuditEntry) {
    const id = this.id();
    const now = new Date();
    this.tracks.set(id, { id, slug: input.slug, title: input.title, family: input.family, summary: input.summary ?? null, createdAt: now, updatedAt: now, deleted: false });
    const versionId = this.newVersion(id, 1, completeContent({ levels: [], skills: [], prerequisites: [], rubrics: [], milestones: [] }));
    this.audits.push({ ...audit, entityId: id });
    return { track: this.withVersions(id), versionId };
  }
  async updateTrack(id: string, input: Partial<TrackRecord>, audit: GuidanceAuditEntry) {
    Object.assign(this.tracks.get(id)!, input);
    this.audits.push(audit);
    return this.withVersions(id);
  }
  async softDeleteTrack(id: string, audit: GuidanceAuditEntry) {
    this.tracks.get(id)!.deleted = true;
    this.audits.push(audit);
  }
  async listSkills() {
    return [...this.skills.values()].filter((s) => !s.deleted);
  }
  async findSkill(id: string) {
    const skill = this.skills.get(id);
    return skill && !skill.deleted ? skill : null;
  }
  async activeSkillSlugTaken(slug: string) {
    return [...this.skills.values()].some((s) => s.slug === slug && !s.deleted);
  }
  async activeSkillIds(ids: string[]) {
    return ids.filter((id) => this.skills.has(id) && !this.skills.get(id)!.deleted);
  }
  async skillInUse(id: string) {
    return [...this.contents.values()].some((c) => c.skills.some((s) => s.skillId === id));
  }
  async createSkill(input: { slug: string; name: string; description?: string }, audit: GuidanceAuditEntry) {
    const id = this.id();
    const now = new Date();
    const skill = { id, slug: input.slug, name: input.name, description: input.description ?? null, createdAt: now, updatedAt: now, deleted: false };
    this.skills.set(id, skill);
    this.audits.push({ ...audit, entityId: id });
    return skill;
  }
  async updateSkill(id: string, input: Partial<SkillRecord>, audit: GuidanceAuditEntry) {
    Object.assign(this.skills.get(id)!, input);
    this.audits.push(audit);
    return this.skills.get(id)!;
  }
  async softDeleteSkill(id: string, audit: GuidanceAuditEntry) {
    this.skills.get(id)!.deleted = true;
    this.audits.push(audit);
  }
  async findVersion(id: string) {
    return this.versions.get(id) ?? null;
  }
  async getVersionContent(id: string) {
    return structuredClone(this.contents.get(id)!);
  }
  async replaceVersionContent(id: string, content: GuidanceVersionContent, audit: GuidanceAuditEntry) {
    const status = this.versions.get(id)?.status;
    if (status !== 'DRAFT' && status !== 'CHANGES_REQUESTED') return false;
    this.contents.set(id, structuredClone(content));
    this.audits.push(audit);
    return true;
  }
  async createVersion(trackId: string, content: GuidanceVersionContent, _createdById: string, audit: Omit<GuidanceAuditEntry, 'entityId'>) {
    const max = Math.max(0, ...[...this.versions.values()].filter((v) => v.trackId === trackId).map((v) => v.version));
    const id = this.newVersion(trackId, max + 1, content);
    this.audits.push({ ...audit, entityId: id });
    return id;
  }
  async transitionVersion(id: string, from: GuidanceContentStatus, to: GuidanceContentStatus, patch: object, audit: GuidanceAuditEntry) {
    const version = this.versions.get(id)!;
    if (version.status !== from) return false;
    if (to === 'PUBLISHED') {
      for (const v of this.versions.values()) {
        if (v.trackId === version.trackId && v.status === 'PUBLISHED') v.status = 'DEPRECATED';
      }
    }
    Object.assign(version, patch, { status: to });
    this.audits.push(audit);
    return true;
  }
  async listPublishedOutlines() { return []; }
  async findPublishedOutline() { return null; }
  async listAudit() { return []; }
}

describe('GuidanceCatalogService', () => {
  let repo: FakeRepo;
  let service: GuidanceCatalogService;

  /** مهارات الـfixture موجودة في الكتالوج بمعرّفاتها الثابتة. */
  function seedFixtureSkills() {
    for (const [slug, id] of Object.entries(SKILL)) {
      const now = new Date();
      repo.skills.set(id, { id, slug, name: slug, description: null, createdAt: now, updatedAt: now, deleted: false });
    }
  }

  async function draftTrack() {
    const { track, versionId } = await service.createTrack(
      { slug: 'backend', title: 'تطوير Backend', family: 'PROGRAMMING' },
      ACTOR,
    );
    return { trackId: track.id, versionId };
  }

  async function publishedTrack() {
    const { trackId, versionId } = await draftTrack();
    await service.saveContent(versionId, completeContent(), ACTOR);
    for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH'] as const) {
      await service.transition(versionId, { action }, ACTOR);
    }
    return { trackId, versionId };
  }

  beforeEach(() => {
    repo = new FakeRepo();
    service = new GuidanceCatalogService(repo);
    seedFixtureSkills();
  });

  it('إنشاء مسار يُنشئ مسودته الأولى ويُسجَّل في التدقيق', async () => {
    const { trackId, versionId } = await draftTrack();
    expect(repo.versions.get(versionId)).toMatchObject({ trackId, version: 1, status: 'DRAFT' });
    expect(repo.audits.at(-1)).toMatchObject({ action: 'catalog.track.create', entityId: trackId });
  });

  it('slug مكرّر بين المسارات النشطة ⇒ 409', async () => {
    await draftTrack();
    await expect(draftTrack()).rejects.toBeInstanceOf(ConflictException);
  });

  it('الحفظ يرفض مرجعاً لمهارة غير موجودة ⇒ 422 بقائمة المشكلات', async () => {
    const { versionId } = await draftTrack();
    repo.skills.delete(SKILL.api);
    const error = await service.saveContent(versionId, completeContent(), ACTOR).catch((e) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(error.getResponse().issues).toContain('يشير المحتوى إلى مهارة غير موجودة أو مؤرشفة');
  });

  it('الإرسال للمراجعة يرفض المحتوى الناقص ⇒ 422 ولا تتغيّر الحالة', async () => {
    const { versionId } = await draftTrack();
    const error = await service.transition(versionId, { action: 'SUBMIT' }, ACTOR).catch((e) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(error.getResponse().issues).toContain('أضف مستوى واحداً على الأقل');
    expect(repo.versions.get(versionId)!.status).toBe('DRAFT');
  });

  it('الدورة الكاملة: حفظ ⇒ إرسال ⇒ اعتماد ⇒ نشر، مع التواريخ والمعتمِد', async () => {
    const { versionId } = await publishedTrack();
    const version = repo.versions.get(versionId)!;
    expect(version.status).toBe('PUBLISHED');
    expect(version.submittedAt).toBeInstanceOf(Date);
    expect(version.approvedById).toBe(ACTOR);
    expect(version.publishedAt).toBeInstanceOf(Date);
    expect(repo.audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['catalog.version.submit', 'catalog.version.approve', 'catalog.version.publish']),
    );
  });

  it('الإصدار المنشور لا يُحرَّر ⇒ 409 (AC-05)', async () => {
    const { versionId } = await publishedTrack();
    await expect(service.saveContent(versionId, completeContent(), ACTOR)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('طلب التعديل يشترط سبباً ويحفظه ملاحظةً، ثم يعود الإصدار قابلاً للتحرير', async () => {
    const { versionId } = await draftTrack();
    await service.saveContent(versionId, completeContent(), ACTOR);
    await service.transition(versionId, { action: 'SUBMIT' }, ACTOR);
    await expect(
      service.transition(versionId, { action: 'REQUEST_CHANGES' }, ACTOR),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    const result = await service.transition(
      versionId,
      { action: 'REQUEST_CHANGES', reason: 'أضف مرحلة للاختبارات' },
      ACTOR,
    );
    expect(result).toMatchObject({ status: 'CHANGES_REQUESTED', reviewNote: 'أضف مرحلة للاختبارات', editable: true });
    expect(repo.audits.at(-1)).toMatchObject({ reason: 'أضف مرحلة للاختبارات' });
  });

  it('إصدار جديد ينسخ محتوى المنشور، ونشره يُوقف السابق — منشور واحد دائماً', async () => {
    const { trackId, versionId: v1 } = await publishedTrack();
    const v2 = await service.createNextVersion(trackId, ACTOR);
    expect(v2).toMatchObject({ version: 2, status: 'DRAFT' });
    expect(v2.content.milestones).toHaveLength(1);

    for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH'] as const) {
      await service.transition(v2.id, { action }, ACTOR);
    }
    const statuses = [...repo.versions.values()].filter((v) => v.trackId === trackId).map((v) => v.status);
    expect(statuses.filter((s) => s === 'PUBLISHED')).toHaveLength(1);
    expect(repo.versions.get(v1)!.status).toBe('DEPRECATED');
  });

  it('لا إصدار جديد بينما يوجد إصدار مفتوح', async () => {
    const { trackId } = await draftTrack();
    await expect(service.createNextVersion(trackId, ACTOR)).rejects.toBeInstanceOf(ConflictException);
  });

  it('تعارض الحالة (تغيّرت في الأثناء) ⇒ 409', async () => {
    const { versionId } = await draftTrack();
    await service.saveContent(versionId, completeContent(), ACTOR);
    repo.transitionVersion = async () => false;
    await expect(service.transition(versionId, { action: 'SUBMIT' }, ACTOR)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('الاعتماد يعيد فحص الاكتمال — مهارة أُرشفت بعد الإرسال تمنع الاعتماد', async () => {
    const { versionId } = await draftTrack();
    await service.saveContent(versionId, completeContent(), ACTOR);
    await service.transition(versionId, { action: 'SUBMIT' }, ACTOR);
    repo.skills.get(SKILL.http)!.deleted = true;
    await expect(service.transition(versionId, { action: 'APPROVE' }, ACTOR)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('المسار ذو الإصدار المنشور لا يُؤرشف قبل إيقافه', async () => {
    const { trackId, versionId } = await publishedTrack();
    await expect(service.archiveTrack(trackId, 'تجربة', ACTOR)).rejects.toBeInstanceOf(ConflictException);
    await service.transition(versionId, { action: 'DEPRECATE', reason: 'استُبدل' }, ACTOR);
    await service.archiveTrack(trackId, 'انتهى', ACTOR);
    await expect(service.getTrack(trackId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('المهارة المستعملة في إصدار لا تُؤرشف', async () => {
    const { versionId } = await draftTrack();
    await service.saveContent(versionId, completeContent(), ACTOR);
    await expect(service.archiveSkill(SKILL.http, 'مكرّرة', ACTOR)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await service.archiveSkill(SKILL.db, 'غير مستعملة', ACTOR);
    expect(repo.skills.get(SKILL.db)!.deleted).toBe(true);
  });
});
