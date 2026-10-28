import type {
  CreateGuidanceSkillInput,
  CreateGuidanceTrackInput,
  GuidanceContentStatus,
  GuidanceTrackFamily,
  GuidanceVersionContent,
  UpdateGuidanceSkillInput,
  UpdateGuidanceTrackInput,
} from '@etra/validators';

export const GUIDANCE_CATALOG_REPOSITORY = Symbol('GUIDANCE_CATALOG_REPOSITORY');

/** قيد تدقيق يُكتب في معاملة الفعل نفسه — لا فعل بلا أثر في السجلّ. */
export interface GuidanceAuditEntry {
  actorId: string;
  action: string;
  entityType: 'track' | 'skill' | 'track_version';
  entityId: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  /** Internal scope, rechecked inside every author mutation transaction. */
  authoring?: boolean;
}

export interface VersionSummary {
  id: string;
  version: number;
  status: GuidanceContentStatus;
  publishedAt: Date | null;
  updatedAt: Date;
}

export interface TrackRecord {
  id: string;
  slug: string;
  title: string;
  family: GuidanceTrackFamily;
  domainId?: string | null;
  domain?: { id: string; slug: string; name: string } | null;
  summary: string | null;
  createdAt: Date;
  updatedAt: Date;
  versions: VersionSummary[];
}

export interface SkillRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VersionRecord {
  id: string;
  trackId: string;
  version: number;
  status: GuidanceContentStatus;
  changeNote: string | null;
  reviewNote: string | null;
  createdById: string | null;
  submittedAt: Date | null;
  approvedById: string | null;
  approvedAt: Date | null;
  publishedAt: Date | null;
  deprecatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** حقول تُكتب مع انتقال الحالة. */
export interface VersionTransitionPatch {
  reviewNote?: string | null;
  submittedAt?: Date;
  approvedById?: string;
  approvedAt?: Date;
  publishedAt?: Date;
  deprecatedAt?: Date;
}

/** المسار المنشور كما يراه الزائر — بلا خبرة المرشد ولا نصوص التعلّم. */
export interface PublishedTrackOutline {
  slug: string;
  title: string;
  family: GuidanceTrackFamily;
  domainId?: string | null;
  domain?: { id: string; slug: string; name: string } | null;
  summary: string | null;
  version: number;
  publishedAt: Date | null;
  levels: { key: string; title: string; description: string | null }[];
  skills: { name: string; slug: string; targetLevel: number; levelKey: string | null }[];
  milestones: {
    key: string;
    title: string;
    expectedOutput: string;
    estimatedHours: number;
    levelKey: string | null;
    isRequired: boolean;
  }[];
}

export interface GuidanceCatalogRepository {
  // المسارات
  listTracks(): Promise<TrackRecord[]>;
  findTrack(id: string): Promise<TrackRecord | null>;
  activeTrackSlugTaken(slug: string): Promise<boolean>;
  /** ينشئ المسار ومسودته الأولى (الإصدار ١) في معاملة واحدة. */
  createTrackWithDraft(
    input: CreateGuidanceTrackInput,
    audit: GuidanceAuditEntry,
  ): Promise<{ track: TrackRecord; versionId: string }>;
  updateTrack(id: string, input: UpdateGuidanceTrackInput, audit: GuidanceAuditEntry): Promise<TrackRecord>;
  softDeleteTrack(id: string, audit: GuidanceAuditEntry): Promise<void>;

  // المهارات
  listSkills(): Promise<SkillRecord[]>;
  findSkill(id: string): Promise<SkillRecord | null>;
  activeSkillSlugTaken(slug: string): Promise<boolean>;
  /** المعرّفات النشطة (غير المحذوفة) من القائمة المعطاة. */
  activeSkillIds(ids: string[]): Promise<string[]>;
  skillInUse(id: string): Promise<boolean>;
  createSkill(input: CreateGuidanceSkillInput, audit: GuidanceAuditEntry): Promise<SkillRecord>;
  updateSkill(id: string, input: UpdateGuidanceSkillInput, audit: GuidanceAuditEntry): Promise<SkillRecord>;
  softDeleteSkill(id: string, audit: GuidanceAuditEntry): Promise<void>;

  // الإصدارات
  findVersion(id: string): Promise<VersionRecord | null>;
  getVersionContent(id: string): Promise<GuidanceVersionContent>;
  /**
   * يستبدل محتوى الإصدار كاملاً في معاملة، بعد قفل صفّه والتحقق أنه ما زال
   * قابلاً للتحرير. يعيد false إن تغيّرت حالته في الأثناء (تعارض).
   */
  replaceVersionContent(
    id: string,
    content: GuidanceVersionContent,
    audit: GuidanceAuditEntry,
  ): Promise<boolean>;
  /** إصدار جديد برقم تالٍ، محتواه نسخة من المستند المعطى. */
  createVersion(
    trackId: string,
    content: GuidanceVersionContent,
    createdById: string,
    audit: Omit<GuidanceAuditEntry, 'entityId'>,
  ): Promise<string>;
  /**
   * ينقل الحالة شرط أن تكون ما زالت `from` (تحكّم متفائل). عند النشر يُوقف
   * المنشور السابق في المعاملة نفسها. يعيد false عند التعارض.
   */
  transitionVersion(
    id: string,
    from: GuidanceContentStatus,
    to: GuidanceContentStatus,
    patch: VersionTransitionPatch,
    audit: GuidanceAuditEntry,
  ): Promise<boolean>;

  // العرض العام والتدقيق
  listPublishedOutlines(visibleTrackIds?: string[]): Promise<PublishedTrackOutline[]>;
  findPublishedOutline(slug: string, visibleTrackIds?: string[]): Promise<PublishedTrackOutline | null>;
  listAudit(entityType: string, entityId: string): Promise<
    {
      id: string;
      action: string;
      reason: string | null;
      metadata: unknown;
      createdAt: Date;
      actor: { id: string; fullName: string };
    }[]
  >;
}
