import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  effectiveGuidanceTrackOffer,
  guidanceTrackOfferListSchema,
  GUIDANCE_LAB_POLICY,
  hasGuidanceWorkspaceAccess,
  guidanceDomainPriceListSchema,
  type CreateGuidancePackageInput,
  type GuidanceDomainPrice,
  type GuidanceEnrollmentStatus,
  type GuidanceTrackFamily,
  type GuidancePackageVersionContent,
  type UpdateGuidancePackageInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { LIVE_ENROLLMENT_STATUSES, packageSaleAvailable } from './package-rules';
import { occupyingTrackEnrollments } from './track-capacity';
import type {
  AdminEnrollmentRow,
  GuidancePackagesRepository,
  MyEnrollment,
  OpenCheckoutResult,
  PackageRecord,
  PackageVersionRecord,
  TrackSeats,
  WaitlistEntry,
} from './packages.repository';

type Tx = Prisma.TransactionClient;

const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === 'P2002';

const VERSION_SELECT = {
  id: true,
  packageId: true,
  version: true,
  status: true,
  price: true,
  domainPrices: true,
  currency: true,
  durationWeeks: true,
  billingModel: true,
  creditRolloverPolicy: true,
  perTrackPrices: true,
  perTrackOffers: true,
  summary: true,
  outcome: true,
  entitlements: true,
  publishedAt: true,
  createdAt: true,
} satisfies Prisma.GuidancePackageVersionSelect;

type VersionRow = Prisma.GuidancePackageVersionGetPayload<{ select: typeof VERSION_SELECT }>;

/** أسعار المجالات كما حُفظت — تالفةً تُقرأ فارغة فيعمل السعر الأساسي. */
const domainPricesOf = (raw: unknown): GuidanceDomainPrice[] => {
  const parsed = guidanceDomainPriceListSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
};

const toVersion = (row: VersionRow): PackageVersionRecord => ({
  ...row,
  price: Number(row.price),
  domainPrices: domainPricesOf(row.domainPrices),
  perTrackOffers: guidanceTrackOfferListSchema.parse(row.perTrackOffers),
  perTrackPrices: Array.isArray(row.perTrackPrices) ? row.perTrackPrices as { trackId: string; price: number }[] : [],
});

const PACKAGE_SELECT = {
  id: true,
  slug: true,
  name: true,
  tier: true,
  description: true,
  sortOrder: true,
  archivedAt: true,
  versions: { select: VERSION_SELECT, orderBy: { version: 'desc' } },
} satisfies Prisma.GuidancePackageSelect;

type PackageRow = Prisma.GuidancePackageGetPayload<{ select: typeof PACKAGE_SELECT }>;

const toPackage = (row: PackageRow): PackageRecord => ({ ...row, versions: row.versions.map(toVersion) });

const WAITLIST_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  notifiedAt: true,
  packageId: true,
  track: { select: { id: true, slug: true, title: true } },
} satisfies Prisma.GuidanceWaitlistEntrySelect;

const seatTaken = occupyingTrackEnrollments;

@Injectable()
export class GuidancePackagesPrismaRepository implements GuidancePackagesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listPackages(): Promise<PackageRecord[]> {
    const rows = await this.prisma.guidancePackage.findMany({
      select: PACKAGE_SELECT,
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toPackage);
  }

  async findPackage(id: string): Promise<PackageRecord | null> {
    const row = await this.prisma.guidancePackage.findUnique({ where: { id }, select: PACKAGE_SELECT });
    return row ? toPackage(row) : null;
  }

  async createPackage(input: CreateGuidancePackageInput): Promise<PackageRecord | 'SLUG_TAKEN'> {
    try {
      const row = await this.prisma.guidancePackage.create({
        data: {
          slug: input.slug,
          name: input.name,
          tier: input.tier,
          description: input.description ?? null,
          sortOrder: input.sortOrder,
        },
        select: PACKAGE_SELECT,
      });
      return toPackage(row);
    } catch (error) {
      if (isUniqueViolation(error)) return 'SLUG_TAKEN';
      throw error;
    }
  }

  async updatePackage(id: string, input: UpdateGuidancePackageInput): Promise<PackageRecord | null> {
    const updated = await this.prisma.guidancePackage.updateMany({
      where: { id, archivedAt: null },
      data: input,
    });
    return updated.count === 1 ? this.findPackage(id) : null;
  }

  async archivePackage(id: string): Promise<boolean> {
    const updated = await this.prisma.guidancePackage.updateMany({
      where: { id, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    return updated.count === 1;
  }

  async findVersion(id: string): Promise<PackageVersionRecord | null> {
    const row = await this.prisma.guidancePackageVersion.findUnique({ where: { id }, select: VERSION_SELECT });
    return row ? toVersion(row) : null;
  }

  async createDraft(
    packageId: string,
    actorId: string,
    initial: GuidancePackageVersionContent,
  ): Promise<PackageVersionRecord | 'DRAFT_EXISTS'> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lock(tx, `guidance-package-version:${packageId}`);
        const latest = await tx.guidancePackageVersion.findFirst({
          where: { packageId },
          orderBy: { version: 'desc' },
          select: VERSION_SELECT,
        });
        if (latest?.status === 'DRAFT') return 'DRAFT_EXISTS' as const;
        const source = latest
          ? {
              price: latest.price,
              domainPrices: latest.domainPrices as Prisma.InputJsonValue,
              durationWeeks: latest.durationWeeks,
              billingModel: 'MONTHLY' as const,
              creditRolloverPolicy: latest.creditRolloverPolicy,
              perTrackPrices: latest.perTrackPrices as Prisma.InputJsonValue,
              perTrackOffers: latest.perTrackOffers as Prisma.InputJsonValue,
              summary: latest.summary,
              outcome: latest.outcome,
              entitlements: latest.entitlements as Prisma.InputJsonValue,
            }
          : {
              ...initial,
              billingModel: initial.billingModel ?? 'MONTHLY',
              perTrackPrices: (initial.perTrackPrices ?? []) as Prisma.InputJsonValue,
              perTrackOffers: (initial.perTrackOffers ?? []) as Prisma.InputJsonValue,
              domainPrices: initial.domainPrices as Prisma.InputJsonValue,
              entitlements: initial.entitlements as Prisma.InputJsonValue,
            };
        const row = await tx.guidancePackageVersion.create({
          data: { packageId, version: (latest?.version ?? 0) + 1, createdById: actorId, ...source },
          select: VERSION_SELECT,
        });
        return toVersion(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'DRAFT_EXISTS';
      throw error;
    }
  }

  async updateDraft(id: string, content: GuidancePackageVersionContent): Promise<'ok' | 'not_draft'> {
    const trackIds = [...new Set([...(content.perTrackPrices ?? []).map(o => o.trackId), ...(content.perTrackOffers ?? []).map(o => o.trackId)])];
    if (trackIds.length && await this.prisma.guidanceTrack.count({ where: { id: { in: trackIds }, deletedAt: null } }) !== trackIds.length) {
      throw new BadRequestException('أحد المسارات المحددة في العرض غير موجود أو محذوف');
    }
    const updated = await this.prisma.guidancePackageVersion.updateMany({
      where: { id, status: 'DRAFT' },
      data: {
        ...content,
        billingModel: content.billingModel ?? 'MONTHLY',
        creditRolloverPolicy: content.creditRolloverPolicy ?? null,
        perTrackPrices: (content.perTrackPrices ?? []) as Prisma.InputJsonValue,
        perTrackOffers: (content.perTrackOffers ?? []) as Prisma.InputJsonValue,
        domainPrices: content.domainPrices as Prisma.InputJsonValue,
        entitlements: content.entitlements as Prisma.InputJsonValue,
      },
    });
    return updated.count === 1 ? 'ok' : 'not_draft';
  }

  async publish(id: string, actorId: string): Promise<'ok' | 'not_draft' | 'conflict'> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ packageId: string; status: string }[]>`
          SELECT "packageId", status::text FROM guidance_package_versions WHERE id = ${id}::uuid FOR UPDATE`;
        const row = rows[0];
        if (!row || row.status !== 'DRAFT') return 'not_draft' as const;
        const now = new Date();
        await tx.guidancePackageVersion.updateMany({
          where: { packageId: row.packageId, status: 'PUBLISHED' },
          data: { status: 'RETIRED', retiredAt: now },
        });
        await tx.guidancePackageVersion.update({
          where: { id },
          data: { status: 'PUBLISHED', publishedAt: now, publishedById: actorId },
        });
        return 'ok' as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'conflict';
      throw error;
    }
  }

  async audit(entry: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    metadata?: object;
  }): Promise<void> {
    await this.prisma.guidanceAudit.create({
      data: { ...entry, reason: entry.reason ?? null, metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined },
    });
  }

  async listOnSale() {
    const rows = await this.prisma.guidancePackage.findMany({
      where: { archivedAt: null, versions: { some: { status: 'PUBLISHED' } } },
      select: { ...PACKAGE_SELECT, versions: { where: { status: 'PUBLISHED' }, select: VERSION_SELECT, take: 1 } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.filter((pkg) => packageSaleAvailable(pkg.tier, pkg.versions[0]?.entitlements))
      .map(({ versions, ...pkg }) => ({ ...pkg, version: toVersion(versions[0]!) }));
  }

  async trackSeats(now: Date): Promise<TrackSeats[]> {
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: { deletedAt: null, versions: { some: { status: 'PUBLISHED' } } },
      select: {
        id: true,
        slug: true,
        title: true,
        family: true,
        enrollmentCapacity: true,
        _count: {
          select: {
            enrollments: { where: seatTaken(now) },
            waitlist: { where: { status: 'WAITING' } },
          },
        },
      },
      orderBy: { title: 'asc' },
    });
    return tracks.map((t) => ({
      id: t.id,
      slug: t.slug,
      title: t.title,
      family: t.family,
      capacity: t.enrollmentCapacity,
      used: t._count.enrollments,
      waiting: t._count.waitlist,
    }));
  }

  async openCheckout(input: {
    userId: string;
    trackId: string;
    packageId: string;
    checkoutKey: string;
    labPolicyVersion?: string;
    holdUntil: Date;
    now: Date;
  }): Promise<OpenCheckoutResult> {
    try {
      return await this.prisma.$transaction(async (tx): Promise<OpenCheckoutResult> => {
        // محاولات الطالب الواحد تصطفّ: نقرتان لا تُلغي إحداهما الأخرى.
        await lock(tx, `guidance-checkout:${input.userId}`);
        const duplicate = await tx.guidanceEnrollment.findUnique({
          where: { checkoutKey: input.checkoutKey },
          select: { id: true },
        });
        if (duplicate) return { ok: false, reason: 'DUPLICATE' };

        // قفل صفّ المسار: فحص السعة ثم الإدراج لا يتخلّله اشتراك متزامن.
        const tracks = await tx.$queryRaw<
          { id: string; title: string; family: GuidanceTrackFamily; enrollmentCapacity: number | null }[]
        >`
          SELECT id, title, family::text AS family, "enrollmentCapacity" FROM guidance_tracks
          WHERE id = ${input.trackId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
        const track = tracks[0];
        if (!track) return { ok: false, reason: 'TRACK_UNAVAILABLE' };
        const launch = await tx.guidanceTrack.findUnique({ where: { id: track.id }, select: { launchState: true, emergencyDisabled: true } });
        if (!launch || launch.launchState !== 'OPEN' || launch.emergencyDisabled) return { ok: false, reason: 'TRACK_UNAVAILABLE' };
        const trackVersion = await tx.guidanceTrackVersion.findFirst({
          where: { trackId: track.id, status: 'PUBLISHED' },
          select: { id: true },
        });
        if (!trackVersion) return { ok: false, reason: 'TRACK_UNAVAILABLE' };

        const pkg = await tx.guidancePackage.findFirst({
          where: { id: input.packageId, archivedAt: null },
          select: { id: true, name: true, tier: true, versions: { where: { status: 'PUBLISHED' }, select: VERSION_SELECT, take: 1 } },
        });
        const version = pkg?.versions[0];
        if (!pkg || !version || version.billingModel !== 'MONTHLY') return { ok: false, reason: 'PACKAGE_UNAVAILABLE' };
        const chosenOffer = effectiveGuidanceTrackOffer({ ...version, price: Number(version.price), domainPrices: domainPricesOf(version.domainPrices),
          perTrackPrices: Array.isArray(version.perTrackPrices) ? version.perTrackPrices as { trackId: string; price: number }[] : [],
          perTrackOffers: guidanceTrackOfferListSchema.parse(version.perTrackOffers ?? []),
        }, track.id, track.family);
        if (!packageSaleAvailable(pkg.tier, chosenOffer.entitlements)) return { ok: false, reason: 'PACKAGE_UNAVAILABLE' };
        const requiresLabPolicy = hasGuidanceWorkspaceAccess(chosenOffer.entitlements);
        if (requiresLabPolicy && input.labPolicyVersion !== GUIDANCE_LAB_POLICY.version) {
          return { ok: false, reason: 'LAB_POLICY_REQUIRED' };
        }

        const live = await tx.guidanceEnrollment.findFirst({
          where: { userId: input.userId, trackId: track.id, status: { in: [...LIVE_ENROLLMENT_STATUSES, 'EXPIRED'] } },
          select: { id: true, status: true },
        });
        if (live && live.status !== 'PENDING_PAYMENT') return { ok: false, reason: 'ALREADY_ENROLLED' };
        if (live) {
          // محاولة سابقة لم تُدفع تُستبدل؛ إن وصلت دفعتها لاحقاً تُحيى في التسوية.
          await tx.guidanceEnrollment.update({
            where: { id: live.id },
            data: { status: 'CANCELLED', cancelledAt: input.now, cancelReason: 'replaced' },
          });
        }

        if (track.enrollmentCapacity !== null) {
          const used = await tx.guidanceEnrollment.count({ where: { trackId: track.id, ...seatTaken(input.now) } });
          if (used >= track.enrollmentCapacity) return { ok: false, reason: 'TRACK_FULL' };
        }

        // السعر المستحق: سعر الإصدار في مجال المسار، يُثبَّت على الاشتراك.
        const price = chosenOffer.price;
        const result = await tx.guidanceAssessmentResult.findFirst({
          where: { userId: input.userId, trackVersion: { trackId: track.id } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        const enrollment = await tx.guidanceEnrollment.create({
          data: {
            userId: input.userId,
            trackId: track.id,
            trackVersionId: trackVersion.id,
            packageId: pkg.id,
            packageVersionId: version.id,
            assessmentResultId: result?.id ?? null,
            checkoutKey: input.checkoutKey,
            price,
            entitlementSnapshot: chosenOffer.entitlements as Prisma.InputJsonValue,
            ...(requiresLabPolicy ? { labPolicyAcceptance: {
              version: GUIDANCE_LAB_POLICY.version,
              acceptedAt: input.now.toISOString(),
              text: [...GUIDANCE_LAB_POLICY.paragraphs],
            } } : {}),
            holdExpiresAt: input.holdUntil,
          },
          select: { id: true },
        });
        return {
          ok: true,
          checkout: {
            enrollmentId: enrollment.id,
            packageId: pkg.id,
            packageName: pkg.name,
            packageVersionId: version.id,
            price,
            trackTitle: track.title,
          },
        };
      });
    } catch (error) {
      // اشتراك حيّ ثانٍ بطلب متزامن من جلسة أخرى، أو المفتاح نفسه.
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE' };
      throw error;
    }
  }

  async linkPayment(input: { enrollmentId: string; paymentId: string; amount: number }): Promise<void> {
    await this.prisma.guidanceEnrollmentPayment.create({
      data: {
        enrollmentId: input.enrollmentId,
        paymentId: input.paymentId,
        purpose: 'PURCHASE',
        amount: input.amount,
        idempotencyKey: `enrollment:${input.enrollmentId}:purchase`,
      },
    });
  }

  async abandonCheckout(enrollmentId: string, reason: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.guidanceEnrollmentPayment.updateMany({
        where: { enrollmentId, status: 'PENDING' },
        data: { status: 'FAILED' },
      }),
      this.prisma.guidanceEnrollment.updateMany({
        where: { id: enrollmentId, status: 'PENDING_PAYMENT' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
      }),
    ]);
  }

  async findByCheckoutKey(userId: string, checkoutKey: string) {
    const row = await this.prisma.guidanceEnrollment.findFirst({
      where: { userId, checkoutKey },
      select: { id: true, payments: { select: { paymentId: true }, take: 1 } },
    });
    return row ? { enrollmentId: row.id, paymentId: row.payments[0]?.paymentId ?? null } : null;
  }

  async listMine(userId: string): Promise<MyEnrollment[]> {
    const rows = await this.prisma.guidanceEnrollment.findMany({
      where: {
        userId,
        // محاولات أُلغيت قبل أي دفع ضجيج — تظهر المدفوعة والحيّة وحدها.
        OR: [{ status: { not: 'CANCELLED' } }, { paidAt: { not: null } }],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        createdAt: true,
        paidAt: true,
        startsAt: true,
        endsAt: true,
        holdExpiresAt: true,
        cancelReason: true,
        accessOrigin: true,
        price: true,
        entitlementSnapshot: true,
        track: { select: { id: true, slug: true, title: true } },
        package: { select: { id: true, name: true, tier: true } },
        packageVersion: { select: { durationWeeks: true, billingModel: true, perTrackPrices: true, price: true } },
        balances: { select: { key: true, granted: true, reserved: true, consumed: true }, orderBy: { key: 'asc' } },
        payments: { select: { paymentId: true, status: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        assignments: {
          where: { status: 'ACTIVE' },
          select: { mentor: { select: { user: { select: { fullName: true } } } } },
          take: 1,
        },
      },
    });
    return rows.map(({ packageVersion, payments, price, assignments, ...row }) => ({
      ...row,
      price: row.accessOrigin === 'INTERNAL_GRANT' ? 0 : Number(price ?? packageVersion.price),
      durationWeeks: packageVersion.durationWeeks,
      billingModel: packageVersion.billingModel,
      payment: payments[0] ?? null,
      mentor: assignments[0] ? { fullName: assignments[0].mentor.user.fullName.trim().split(/\s+/)[0] ?? '' } : null,
    }));
  }

  async joinWaitlist(input: { userId: string; trackId: string; packageId?: string }) {
    const track = await this.prisma.guidanceTrack.findFirst({
      where: { id: input.trackId, deletedAt: null, versions: { some: { status: 'PUBLISHED' } } },
      select: { id: true },
    });
    if (!track) return 'TRACK_UNAVAILABLE' as const;
    try {
      return await this.prisma.guidanceWaitlistEntry.create({
        data: { userId: input.userId, trackId: input.trackId, packageId: input.packageId ?? null },
        select: WAITLIST_SELECT,
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'ALREADY_WAITING' as const;
      throw error;
    }
  }

  myWaitlist(userId: string): Promise<WaitlistEntry[]> {
    return this.prisma.guidanceWaitlistEntry.findMany({
      where: { userId, status: { in: ['WAITING', 'NOTIFIED'] } },
      select: WAITLIST_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelWaitlist(userId: string, id: string): Promise<boolean> {
    const updated = await this.prisma.guidanceWaitlistEntry.updateMany({
      where: { id, userId, status: { in: ['WAITING', 'NOTIFIED'] } },
      data: { status: 'CANCELLED' },
    });
    return updated.count === 1;
  }

  async setCapacity(trackId: string, capacity: number | null): Promise<boolean> {
    const updated = await this.prisma.guidanceTrack.updateMany({
      where: { id: trackId, deletedAt: null },
      data: { enrollmentCapacity: capacity },
    });
    return updated.count === 1;
  }

  async markWaitlistNotified(trackId: string, limit: number) {
    return this.prisma.$transaction(async (tx) => {
      // من اشترك في المسار بطريق آخر لا يأخذ إشعار مقعد من غيره.
      const waiting = await tx.$queryRaw<{ id: string; userId: string }[]>`
        SELECT w.id, w."userId" FROM guidance_waitlist_entries w
        WHERE w."trackId" = ${trackId}::uuid AND w.status = 'WAITING'
          AND NOT EXISTS (
            SELECT 1 FROM guidance_enrollments e
            WHERE e."userId" = w."userId" AND e."trackId" = w."trackId"
              AND (e.status IN ('PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED')
                OR (e.status = 'PENDING_PAYMENT' AND e."holdExpiresAt" > NOW())
                OR (e.status = 'EXPIRED' AND EXISTS (
                  SELECT 1 FROM guidance_billing_periods p WHERE p."enrollmentId" = e.id
                    AND p.purpose = 'RENEWAL' AND p.status = 'PENDING' AND p."holdExpiresAt" > NOW()))))
        ORDER BY w."createdAt" ASC LIMIT ${limit} FOR UPDATE OF w SKIP LOCKED`;
      if (waiting.length === 0) return [];
      await tx.guidanceWaitlistEntry.updateMany({
        where: { id: { in: waiting.map((w) => w.id) } },
        data: { status: 'NOTIFIED', notifiedAt: new Date() },
      });
      const track = await tx.guidanceTrack.findUniqueOrThrow({ where: { id: trackId }, select: { title: true } });
      return waiting.map((w) => ({ userId: w.userId, trackTitle: track.title }));
    });
  }

  async listEnrollments(status?: GuidanceEnrollmentStatus): Promise<AdminEnrollmentRow[]> {
    const rows = await this.prisma.guidanceEnrollment.findMany({
      where: status ? { status } : { OR: [{ status: { not: 'CANCELLED' } }, { paidAt: { not: null } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        status: true,
        createdAt: true,
        paidAt: true,
        accessOrigin: true,
        price: true,
        user: { select: { id: true, fullName: true, email: true } },
        track: { select: { title: true } },
        package: { select: { name: true, tier: true } },
        packageVersion: { select: { price: true } },
      },
    });
    return rows.map(({ user, packageVersion, price, ...row }) => ({
      ...row,
      student: user,
      price: Number(price ?? packageVersion.price),
    }));
  }
}
