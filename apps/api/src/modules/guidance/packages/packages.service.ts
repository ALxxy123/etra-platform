import {
  ConflictException,
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  effectiveGuidanceTrackOffer,
  GUIDANCE_LAB_POLICY,
  hasGuidanceWorkspaceAccess,
  type CreateGuidancePackageInput,
  type GuidanceEnrollmentStatus,
  type GuidancePackageVersionContent,
  type UpdateGuidancePackageInput,
} from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { GuidanceAccessService, type GuidanceActor } from '../core/guidance-access.service';
import { displayEntitlements, packageSaleAvailable, publishIssues, seatState } from './package-rules';
import {
  GUIDANCE_PACKAGES_REPOSITORY,
  type GuidancePackagesRepository,
  type PackageRecord,
  type PackageVersionRecord,
} from './packages.repository';

/** قيم المسودة الأولى لباقة بلا إصدار سابق — تُحرَّر قبل النشر. */
const FIRST_DRAFT: GuidancePackageVersionContent = {
  price: 349,
  domainPrices: [],
  durationWeeks: 4,
  billingModel: 'MONTHLY',
  perTrackPrices: [],
  perTrackOffers: [],
  creditRolloverPolicy: null,
  summary: 'اكتب ما تقدّمه الباقة للمتدرب في جملتين.',
  outcome: 'المخرج المتوقع في نهاية الباقة',
  entitlements: [
    { key: 'mentor.sessions.total', value: 2 },
    { key: 'mentor.session_minutes', value: 30 },
  ],
};

const asContent = (v: PackageVersionRecord): GuidancePackageVersionContent => ({
  price: v.price,
  domainPrices: v.domainPrices,
  durationWeeks: v.durationWeeks,
  billingModel: v.billingModel,
  perTrackPrices: v.perTrackPrices,
  perTrackOffers: v.perTrackOffers,
  creditRolloverPolicy: v.creditRolloverPolicy as GuidancePackageVersionContent['creditRolloverPolicy'],
  summary: v.summary,
  outcome: v.outcome,
  entitlements: v.entitlements as GuidancePackageVersionContent['entitlements'],
});

/**
 * الباقات: كتالوج الأدمن بإصداراته، والعرض العام (`/guidance/plans`).
 *
 * المنشور لا يُعدَّل — التعديل مسودة جديدة تنسخ آخر إصدار، ونشرها يُقاعد
 * السابق. الاشتراكات القائمة على لقطتها فلا يمسّها شيء (§12).
 */
@Injectable()
export class GuidancePackagesService {
  constructor(
    @Inject(GUIDANCE_PACKAGES_REPOSITORY) private readonly repo: GuidancePackagesRepository,
    private readonly notifications: NotificationsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  async listAdmin() {
    const packages = await this.repo.listPackages();
    return packages.map((pkg) => this.withIssues(pkg));
  }

  async getAdmin(id: string) {
    const pkg = await this.repo.findPackage(id);
    if (!pkg) throw new NotFoundException('الباقة غير موجودة');
    return this.withIssues(pkg);
  }

  async create(actorId: string, input: CreateGuidancePackageInput) {
    const created = await this.repo.createPackage(input);
    if (created === 'SLUG_TAKEN') throw new ConflictException('المعرّف مستعمل لباقة أخرى');
    await this.repo.audit({ actorId, action: 'package.create', entityType: 'GuidancePackage', entityId: created.id });
    return this.withIssues(created);
  }

  async update(actorId: string, id: string, input: UpdateGuidancePackageInput) {
    const updated = await this.repo.updatePackage(id, input);
    if (!updated) throw new NotFoundException('الباقة غير موجودة أو مؤرشفة');
    await this.repo.audit({ actorId, action: 'package.update', entityType: 'GuidancePackage', entityId: id, metadata: input });
    return this.withIssues(updated);
  }

  async archive(actorId: string, id: string, reason: string) {
    if (!(await this.repo.archivePackage(id))) throw new NotFoundException('الباقة غير موجودة أو مؤرشفة');
    await this.repo.audit({ actorId, action: 'package.archive', entityType: 'GuidancePackage', entityId: id, reason });
  }

  async createDraft(actorId: string, packageId: string) {
    const pkg = await this.repo.findPackage(packageId);
    if (!pkg || pkg.archivedAt) throw new NotFoundException('الباقة غير موجودة أو مؤرشفة');
    const draft = await this.repo.createDraft(packageId, actorId, FIRST_DRAFT);
    if (draft === 'DRAFT_EXISTS') throw new ConflictException('للباقة مسودة مفتوحة — حرّرها أو انشرها');
    await this.repo.audit({ actorId, action: 'package.version.create', entityType: 'GuidancePackageVersion', entityId: draft.id });
    return draft;
  }

  async updateDraft(actorId: string, versionId: string, content: GuidancePackageVersionContent) {
    if ((await this.repo.updateDraft(versionId, content)) === 'not_draft') {
      throw new ConflictException('الإصدار منشور أو غير موجود — المنشور لا يُعدَّل');
    }
    await this.repo.audit({ actorId, action: 'package.version.update', entityType: 'GuidancePackageVersion', entityId: versionId });
    return this.repo.findVersion(versionId);
  }

  async publish(actorId: string, versionId: string) {
    const version = await this.repo.findVersion(versionId);
    if (!version || version.status !== 'DRAFT') throw new ConflictException('لا مسودة بهذا المعرّف');
    const pkg = await this.repo.findPackage(version.packageId);
    if (!pkg || pkg.archivedAt) throw new NotFoundException('الباقة غير موجودة أو مؤرشفة');
    const issues = this.issuesOf(version, pkg.tier);
    if (issues.length > 0) {
      throw new UnprocessableEntityException({ message: 'الإصدار لا يصلح للبيع بعد', issues });
    }
    const result = await this.repo.publish(versionId, actorId);
    if (result !== 'ok') throw new ConflictException('تعذّر النشر — حدّث الصفحة وأعد المحاولة');
    await this.repo.audit({
      actorId,
      action: 'package.version.publish',
      entityType: 'GuidancePackageVersion',
      entityId: versionId,
      metadata: { price: version.price, domainPrices: version.domainPrices, version: version.version },
    });
    return this.repo.findVersion(versionId);
  }

  /**
   * صفحة الباقات العامة. المقاعد حالةٌ لا أرقام (السعة شأن تشغيلي)،
   * والاستحقاقات المفعّلة وحدها (AC-16). السعر لكل مسار بحسب مجاله
   * (`trackPrices`)، و`priceFrom` أقلّها لعرض «يبدأ من» قبل اختيار المسار.
   */
  async plans(actor?: GuidanceActor) {
    const [packages, allTracks, visibleIds, packageIds] = await Promise.all([this.repo.listOnSale(), this.repo.trackSeats(new Date()), this.access?.visibleTrackIds(actor) ?? Promise.resolve([] as string[]), this.access?.visiblePackageIds(actor) ?? Promise.resolve([] as string[])]);
    const tracks = allTracks.filter(track => visibleIds.includes(track.id));
    return {
      labPolicy: GUIDANCE_LAB_POLICY,
      packages: packages.filter((pkg) => pkg.version.billingModel === 'MONTHLY' && (packageIds === null || packageIds.includes(pkg.id)) && packageSaleAvailable(pkg.tier, pkg.version.entitlements)).map((pkg) => {
        const trackPrices = Object.fromEntries(
          tracks.map((t) => [t.id, effectiveGuidanceTrackOffer(pkg.version, t.id, t.family).price]),
        );
        const prices = Object.values(trackPrices);
        return {
          id: pkg.id,
          slug: pkg.slug,
          name: pkg.name,
          tier: pkg.tier,
          description: pkg.description,
          price: pkg.version.price,
          priceFrom: prices.length > 0 ? Math.min(...prices) : pkg.version.price,
          trackPrices,
          trackOffers: Object.fromEntries(tracks.map(t => {
            const offer = effectiveGuidanceTrackOffer(pkg.version, t.id, t.family);
            return [t.id, { price: offer.price, entitlements: displayEntitlements(offer.entitlements), requiresLabPolicyAcceptance: hasGuidanceWorkspaceAccess(offer.entitlements) }];
          })),
          currency: pkg.version.currency,
          durationWeeks: pkg.version.durationWeeks,
          billingModel: pkg.version.billingModel,
          creditRolloverPolicy: pkg.version.creditRolloverPolicy,
          summary: pkg.version.summary,
          outcome: pkg.version.outcome,
          entitlements: displayEntitlements(pkg.version.entitlements),
          requiresLabPolicyAcceptance: hasGuidanceWorkspaceAccess(pkg.version.entitlements),
        };
      }),
      tracks: tracks.map((t) => ({ id: t.id, slug: t.slug, title: t.title, family: t.family, seats: seatState(t.capacity, t.used) })),
    };
  }

  async capacity() {
    const tracks = await this.repo.trackSeats(new Date());
    return tracks.map((t) => ({ ...t, seats: seatState(t.capacity, t.used) }));
  }

  async setCapacity(actorId: string, trackId: string, capacity: number | null) {
    if (!(await this.repo.setCapacity(trackId, capacity))) throw new NotFoundException('المسار غير موجود');
    await this.repo.audit({ actorId, action: 'track.capacity', entityType: 'GuidanceTrack', entityId: trackId, metadata: { capacity } });
    return this.capacity();
  }

  /** يُبلغ المنتظرين بقدر المقاعد المتاحة (أو ٥٠ في المسار بلا حدّ). */
  async notifyWaitlist(actorId: string, trackId: string) {
    const track = (await this.repo.trackSeats(new Date())).find((t) => t.id === trackId);
    if (!track) throw new NotFoundException('المسار غير منشور');
    const free = track.capacity === null ? 50 : Math.max(track.capacity - track.used, 0);
    if (free === 0) throw new ConflictException('لا مقاعد متاحة في المسار — ارفع السعة أولاً');
    const notified = await this.repo.markWaitlistNotified(trackId, free);
    for (const entry of notified) {
      await this.notifications.create({
        userId: entry.userId,
        type: 'SYSTEM',
        title: 'توفّر مقعد في مسار إرشاد',
        message: `فُتحت مقاعد في مسار ${entry.trackTitle}. المقاعد لمن يكمل الاشتراك أولاً.`,
        data: { trackId },
        dedupeKey: `guidance-waitlist:${trackId}:${entry.userId}:${new Date().toISOString().slice(0, 10)}`,
      });
    }
    await this.repo.audit({
      actorId,
      action: 'track.waitlist.notify',
      entityType: 'GuidanceTrack',
      entityId: trackId,
      metadata: { notified: notified.length },
    });
    return { notified: notified.length };
  }

  enrollments(status?: GuidanceEnrollmentStatus) {
    return this.repo.listEnrollments(status);
  }

  /** نواقص النشر: قواعد الاستحقاقات، ونصّ المسودة الأولى إن لم يُستبدل. */
  private issuesOf(version: PackageVersionRecord, tier?: PackageRecord['tier']): string[] {
    const issues = publishIssues(asContent(version), tier);
    if (version.summary === FIRST_DRAFT.summary || version.outcome === FIRST_DRAFT.outcome) {
      issues.push('اكتب ما تقدّمه الباقة ومخرجها بدل النص المبدئي');
    }
    return issues;
  }

  private withIssues(pkg: PackageRecord) {
    return {
      ...pkg,
      versions: pkg.versions.map((v) => ({
        ...v,
        issues: v.status === 'DRAFT' ? this.issuesOf(v, pkg.tier) : [],
      })),
    };
  }
}
