import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { GuidanceAccessGrant, Prisma } from '@prisma/client';
import { effectiveGuidanceTrackOffer, guidanceDomainPriceListSchema, guidanceTrackOfferListSchema, guidanceTrackPriceListSchema, type GuidanceTrackFamily } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { counterGrants, LIVE_ENROLLMENT_STATUSES, packageSaleAvailable } from '../packages/package-rules';
import { occupyingTrackEnrollments } from '../packages/track-capacity';
import { releaseOpenSessionsInTx } from '../sessions/open-sessions';
import type {
  CreateGuidanceAccessGrantDto,
  ExtendGuidanceAccessGrantDto,
  UpdateGuidanceTrackLaunchDto,
} from './access-grants.dto';

type Tx = Prisma.TransactionClient;
const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

/** Administrative access is an auditable learning entitlement, never a payment. */
@Injectable()
export class GuidanceAccessGrantsService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: GuidanceEntitlementLedger) {}

  /** Active students for the grant picker: listed without a query, narrowed by name or email. */
  async candidates(query: string, now = new Date()) {
    const q = query.trim().slice(0, 200);
    const rows = await this.prisma.user.findMany({
      where: {
        role: 'STUDENT', status: 'ACTIVE', deletedAt: null,
        ...(q ? { OR: [{ email: { contains: q, mode: 'insensitive' as const } }, { fullName: { contains: q, mode: 'insensitive' as const } }] } : {}),
      },
      select: {
        id: true, fullName: true, email: true, avatarUrl: true,
        _count: { select: { guidancePrivateGrants: { where: { status: 'ACTIVE', revokedAt: null, endsAt: { gt: now } } } } },
      },
      orderBy: { fullName: 'asc' }, take: 60,
    });
    return rows.map(({ _count, ...row }) => ({ ...row, activeGrants: _count.guidancePrivateGrants }));
  }

  async options() {
    const [tracks, versions] = await Promise.all([
      this.prisma.guidanceTrack.findMany({
        where: { deletedAt: null },
        select: {
          id: true, title: true, slug: true, launchState: true, emergencyDisabled: true, emergencyReason: true,
          versions: { where: { status: 'PUBLISHED' }, select: { id: true, version: true }, take: 1 },
        },
        orderBy: { title: 'asc' },
      }),
      this.prisma.guidancePackageVersion.findMany({
        where: { status: 'PUBLISHED', package: { archivedAt: null } },
        select: {
          id: true, version: true, billingModel: true, entitlements: true, perTrackOffers: true, summary: true,
          package: { select: { id: true, name: true, tier: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      tracks,
      packageVersions: versions.filter((v) => packageSaleAvailable(v.package.tier, v.entitlements)).map((v) => ({
        ...v, packageId: v.package.id, packageName: v.package.name, tier: v.package.tier,
      })),
    };
  }

  async list() {
    const grants = await this.prisma.guidanceAccessGrant.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    if (!grants.length) return [];
    const [users, tracks, versions] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: [...new Set(grants.flatMap((g) => [g.userId, g.grantedById, ...(g.revokedById ? [g.revokedById] : [])]))] } },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.guidanceTrack.findMany({ where: { id: { in: [...new Set(grants.map((g) => g.trackId))] } }, select: { id: true, title: true } }),
      this.prisma.guidancePackageVersion.findMany({
        where: { id: { in: [...new Set(grants.map((g) => g.packageVersionId))] } },
        select: { id: true, version: true, package: { select: { id: true, name: true, tier: true } } },
      }),
    ]);
    const now = new Date();
    return grants.map((grant) => ({
      ...grant,
      effectiveStatus: grant.status === 'REVOKED' ? 'REVOKED' : grant.startsAt > now ? 'SCHEDULED' : grant.endsAt <= now ? 'EXPIRED' : 'ACTIVE',
      user: users.find((u) => u.id === grant.userId),
      student: users.find((u) => u.id === grant.userId),
      grantedBy: users.find((u) => u.id === grant.grantedById),
      revokedBy: users.find((u) => u.id === grant.revokedById) ?? null,
      track: tracks.find((t) => t.id === grant.trackId),
      packageVersion: versions.find((v) => v.id === grant.packageVersionId),
    }));
  }

  async create(actorId: string, input: CreateGuidanceAccessGrantDto) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const now = new Date();
    if (endsAt <= startsAt || endsAt <= now) throw new UnprocessableEntityException('نهاية المنح يجب أن تكون مستقبلاً وبعد بدايته');
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Same account lock as checkout, then the track row: new commitments cannot race capacity.
        await lock(tx, `guidance-checkout:${input.userId}`);
        const prior = await tx.guidanceAccessGrant.findUnique({ where: { requestKey: input.requestKey } });
        if (prior) return this.replay(prior, input, tx);
        const track = await this.lockTrack(tx, input.trackId);
        if (!track || track.emergencyDisabled || !['PRIVATE', 'OPEN'].includes(track.launchState)) {
          throw new ConflictException('جهّز محتوى المسار وفعّل تجربته الخاصة قبل منح وصول جديد');
        }
        const user = await tx.user.findFirst({ where: { id: input.userId, role: 'STUDENT', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
        if (!user) throw new NotFoundException('حساب الطالب النشط غير موجود');
        const version = await tx.guidanceTrackVersion.findFirst({ where: { trackId: track.id, status: 'PUBLISHED' }, select: { id: true } });
        if (!version) throw new ConflictException('المسار يحتاج إصدار محتوى منشوراً ومعتمداً');
        const packageVersion = await tx.guidancePackageVersion.findFirst({
          where: { id: input.packageVersionId, status: 'PUBLISHED', package: { archivedAt: null } },
          include: { package: { select: { id: true, tier: true } } },
        });
        if (!packageVersion) {
          throw new ConflictException('إصدار الباقة غير متاح أو يتضمن خدمات غير جاهزة');
        }
        const offer = effectiveGuidanceTrackOffer({
          price: Number(packageVersion.price), entitlements: packageVersion.entitlements,
          domainPrices: guidanceDomainPriceListSchema.parse(packageVersion.domainPrices),
          perTrackPrices: guidanceTrackPriceListSchema.parse(packageVersion.perTrackPrices),
          perTrackOffers: guidanceTrackOfferListSchema.parse(packageVersion.perTrackOffers),
        }, track.id, track.family);
        if (!packageSaleAvailable(packageVersion.package.tier, offer.entitlements)) throw new ConflictException('استحقاقات هذه الباقة في المسار تتضمن خدمات غير جاهزة');
        const live = await tx.guidanceEnrollment.findFirst({
          where: { userId: user.id, trackId: track.id, status: { in: [...LIVE_ENROLLMENT_STATUSES] } }, select: { id: true },
        });
        const oldGrant = await tx.guidanceAccessGrant.findFirst({ where: { userId: user.id, trackId: track.id, status: 'ACTIVE' }, select: { id: true } });
        if (live || oldGrant) throw new ConflictException('للطالب اشتراك أو منح قائم في المسار؛ مدّد المنح القائم بدلاً من تكراره');
        if (track.enrollmentCapacity !== null) {
          const occupied = await tx.guidanceEnrollment.count({
            where: {
              trackId: track.id,
              ...occupyingTrackEnrollments(now),
            },
          });
          if (occupied >= track.enrollmentCapacity) throw new ConflictException('اكتملت سعة المسار ولا يمكن قبول التزام جديد');
        }
        const result = await tx.guidanceAssessmentResult.findFirst({
          where: { userId: user.id, trackVersion: { trackId: track.id } }, orderBy: { createdAt: 'desc' }, select: { id: true },
        });
        const enrollment = await tx.guidanceEnrollment.create({
          data: {
            userId: user.id, trackId: track.id, trackVersionId: version.id,
            packageId: packageVersion.packageId, packageVersionId: packageVersion.id,
            assessmentResultId: result?.id ?? null, status: 'PENDING_MATCH', accessOrigin: 'INTERNAL_GRANT',
            startsAt, endsAt, entitlementSnapshot: offer.entitlements as Prisma.InputJsonValue,
            // Null price/paidAt are intentional: this is not a sale or provider transaction.
          },
        });
        const grant = await tx.guidanceAccessGrant.create({
          data: {
            userId: user.id, trackId: track.id, packageVersionId: packageVersion.id,
            enrollmentId: enrollment.id, requestKey: input.requestKey,
            startsAt, endsAt, reason: input.reason, grantedById: actorId,
          },
        });
        for (const credit of counterGrants(offer.entitlements)) {
          await this.ledger.grantInTx(tx, {
            enrollmentId: enrollment.id, key: credit.key, quantity: credit.quantity,
            idempotencyKey: `trial-grant:${grant.id}:${credit.key}`, reason: 'INTERNAL_TEST', actorId,
          });
        }
        await this.audit(tx, actorId, 'access.grant.create', grant.id, input.reason, {
          userId: user.id, trackId: track.id, enrollmentId: enrollment.id, packageVersionId: packageVersion.id,
          startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), accessOrigin: 'INTERNAL_GRANT',
        });
        return { ...grant, replayed: false };
      });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const prior = await this.prisma.guidanceAccessGrant.findUnique({ where: { requestKey: input.requestKey } });
      if (prior) return this.replay(prior, input);
      throw new ConflictException('تعارض المنح مع اشتراك متزامن؛ حدّث قائمة المنح');
    }
  }

  async extend(actorId: string, id: string, input: ExtendGuidanceAccessGrantDto) {
    const grant = await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `guidance-checkout:${grant.userId}`);
      const priorAssignment = await tx.guidanceMentorAssignment.findFirst({ where: { enrollmentId: grant.enrollmentId, status: 'ACTIVE' }, select: { mentorId: true } });
      // Revival competes for the same mentor seats as assignment and monthly renewal.
      // Always acquire mentor capacity before track/enrollment rows, then recheck the assignment.
      if (priorAssignment) await lock(tx, `guidance-mentor-capacity:${priorAssignment.mentorId}`);
      const track = await this.lockTrack(tx, grant.trackId);
      await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${grant.enrollmentId}::uuid FOR UPDATE`;
      const current = await tx.guidanceAccessGrant.findUniqueOrThrow({ where: { id } });
      if (current.status !== 'ACTIVE') throw new ConflictException('المنح المسحوب لا يُمدّد');
      if (!track || track.emergencyDisabled) throw new ConflictException('المسار موقوف أمنياً أو غير متاح');
      const endsAt = new Date(input.endsAt);
      if (endsAt <= current.endsAt || endsAt <= new Date()) throw new ConflictException('التمديد يجب أن يزيد تاريخ النهاية إلى وقت مستقبلي');
      const enrollment = await tx.guidanceEnrollment.findUniqueOrThrow({
        where: { id: current.enrollmentId },
        select: {
          status: true, accessOrigin: true,
          plans: { where: { status: 'ACTIVE' }, select: { id: true }, take: 1 },
          assignments: { where: { status: 'ACTIVE' }, select: { id: true, mentorId: true }, take: 1 },
        },
      });
      if (enrollment.accessOrigin !== 'INTERNAL_GRANT' || enrollment.status === 'CANCELLED') throw new ConflictException('لا يمكن تمديد هذا الاشتراك بمنح تجريبي');
      // A new paid enrollment may have appeared after expiry. Never revive a second live enrollment.
      const other = await tx.guidanceEnrollment.count({ where: { userId: current.userId, trackId: current.trackId, id: { not: current.enrollmentId }, status: { in: [...LIVE_ENROLLMENT_STATUSES] } } });
      if (other) throw new ConflictException('يوجد اشتراك آخر قائم في المسار');
      if (enrollment.status === 'EXPIRED') {
        if ((enrollment.assignments[0]?.mentorId ?? null) !== (priorAssignment?.mentorId ?? null)) throw new ConflictException('تغيّر تعيين المرشد أثناء التمديد؛ أعد المحاولة');
        const now = new Date();
        const held = await tx.guidanceBillingPeriod.findMany({
          where: { purpose: 'RENEWAL', status: 'PENDING', holdExpiresAt: { gt: now }, enrollmentId: { not: current.enrollmentId }, enrollment: { status: 'EXPIRED' } },
          select: { enrollmentId: true, enrollment: { select: { trackId: true, assignments: { where: { status: 'ACTIVE' }, select: { mentorId: true } } } } },
        });
        const occupied = await tx.guidanceEnrollment.count({
          where: {
            trackId: current.trackId,
            OR: [{ status: { in: ['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'] } }, { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: now } }],
          },
        });
        if (track.enrollmentCapacity !== null && occupied + held.filter((p) => p.enrollment.trackId === current.trackId).length >= track.enrollmentCapacity) throw new ConflictException('اكتملت سعة المسار؛ لا يمكن إعادة تفعيل منح منتهٍ الآن');
        if (priorAssignment) {
          const mentor = await tx.guidanceMentor.findUnique({ where: { id: priorAssignment.mentorId }, include: { tracks: true, user: { select: { status: true, role: true, deletedAt: true } } } });
          const trackAssignment = mentor?.tracks.find((t) => t.trackId === current.trackId);
          if (!mentor || mentor.status !== 'ACTIVE' || mentor.user.status !== 'ACTIVE' || mentor.user.role !== 'MENTOR' || mentor.user.deletedAt || !trackAssignment) throw new ConflictException('راجع توفر المرشد وتكليفه بالمسار قبل إعادة تفعيل المنح');
          const active = await tx.guidanceMentorAssignment.findMany({
            where: { mentorId: mentor.id, status: 'ACTIVE', enrollmentId: { not: current.enrollmentId }, enrollment: { status: { in: ['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'] } } },
            select: { enrollment: { select: { trackId: true } } },
          });
          const heldForMentor = held.filter((p) => p.enrollment.assignments.some((a) => a.mentorId === mentor.id));
          if (active.length + heldForMentor.length >= mentor.maxActive) throw new ConflictException('اكتملت سعة المرشد؛ لا يمكن إعادة تفعيل المنح الآن');
          if (trackAssignment.maxActive !== null && active.filter((a) => a.enrollment.trackId === current.trackId).length + heldForMentor.filter((p) => p.enrollment.trackId === current.trackId).length >= trackAssignment.maxActive) throw new ConflictException('اكتملت سعة المرشد في المسار؛ لا يمكن إعادة تفعيل المنح الآن');
        }
      }
      const updated = await tx.guidanceAccessGrant.update({ where: { id }, data: { endsAt } });
      await tx.guidanceEnrollment.update({
        where: { id: current.enrollmentId },
        data: { endsAt, ...(enrollment.status === 'EXPIRED' ? { status: !enrollment.assignments.length ? 'PENDING_MATCH' : enrollment.plans.length ? 'ACTIVE' : 'DIAGNOSIS' } : {}) },
      });
      await this.audit(tx, actorId, 'access.grant.extend', id, input.reason, { previousEndsAt: current.endsAt.toISOString(), endsAt: endsAt.toISOString() });
      return updated;
    });
  }

  async revoke(actorId: string, id: string, reason: string) {
    const grant = await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `guidance-checkout:${grant.userId}`);
      await this.lockTrack(tx, grant.trackId);
      await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${grant.enrollmentId}::uuid FOR UPDATE`;
      const current = await tx.guidanceAccessGrant.findUniqueOrThrow({ where: { id } });
      if (current.status === 'REVOKED') return { ...current, replayed: true };
      const now = new Date();
      await releaseOpenSessionsInTx(tx, this.ledger, { enrollmentId: current.enrollmentId, reason: 'سُحب الوصول التجريبي', actorId });
      const balances = await tx.guidanceEntitlementBalance.findMany({ where: { enrollmentId: current.enrollmentId }, select: { key: true }, orderBy: { key: 'asc' } });
      for (const { key } of balances) {
        await this.ledger.revokeAvailableInTx(tx, { enrollmentId: current.enrollmentId, key, idempotencyKey: `trial-grant:${id}:revoke:${key}`, reason, actorId });
      }
      await tx.guidanceMentorAssignment.updateMany({ where: { enrollmentId: current.enrollmentId, status: 'ACTIVE' }, data: { status: 'ENDED', endedAt: now, endReason: 'سُحب الوصول التجريبي' } });
      await tx.guidanceEnrollment.update({ where: { id: current.enrollmentId }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: 'trial_grant_revoked' } });
      const updated = await tx.guidanceAccessGrant.update({ where: { id }, data: { status: 'REVOKED', revokedAt: now, revokedById: actorId } });
      await this.audit(tx, actorId, 'access.grant.revoke', id, reason, { enrollmentId: current.enrollmentId, revokedAt: now.toISOString(), noGrace: true });
      return { ...updated, replayed: false };
    });
  }

  async updateLaunch(actorId: string, trackId: string, input: UpdateGuidanceTrackLaunchDto) {
    return this.prisma.$transaction(async (tx) => {
      const track = await this.lockTrack(tx, trackId);
      if (!track) throw new NotFoundException('المسار غير موجود');
      if (['PRIVATE', 'OPEN'].includes(input.launchState)) {
        const published = await tx.guidanceTrackVersion.count({ where: { trackId, status: 'PUBLISHED' } });
        if (!published) throw new ConflictException('نشر المحتوى المعتمد شرط لتفعيل التجربة أو فتح الاشتراكات');
      }
      const updated = await tx.guidanceTrack.update({
        where: { id: trackId },
        data: { launchState: input.launchState, emergencyDisabled: input.emergencyDisabled, emergencyReason: input.emergencyDisabled ? input.reason : null },
        select: { id: true, title: true, launchState: true, emergencyDisabled: true, emergencyReason: true },
      });
      await this.audit(tx, actorId, 'track.launch.update', trackId, input.reason, {
        before: { launchState: track.launchState, emergencyDisabled: track.emergencyDisabled },
        after: { launchState: input.launchState, emergencyDisabled: input.emergencyDisabled },
        existingEnrollmentsPreserved: true,
      }, 'track');
      return updated;
    });
  }

  private async replay(prior: GuidanceAccessGrant, input: CreateGuidanceAccessGrantDto, tx: Tx | PrismaService = this.prisma) {
    // Extensions mutate current bounds; retry the original grant request against its immutable audit snapshot.
    const original = await tx.guidanceAudit.findFirst({ where: { entityId: prior.id, action: 'access.grant.create' }, select: { metadata: true } });
    const originalEnd = original?.metadata && typeof original.metadata === 'object' && !Array.isArray(original.metadata)
      && typeof original.metadata['endsAt'] === 'string' ? new Date(original.metadata['endsAt']) : prior.endsAt;
    if (prior.userId !== input.userId || prior.trackId !== input.trackId || prior.packageVersionId !== input.packageVersionId
      || prior.startsAt.getTime() !== new Date(input.startsAt).getTime() || originalEnd.getTime() !== new Date(input.endsAt).getTime() || prior.reason !== input.reason) {
      throw new ConflictException('مفتاح منع التكرار مستعمل لمنح مختلف');
    }
    return { ...prior, replayed: true };
  }

  private async find(id: string) {
    const row = await this.prisma.guidanceAccessGrant.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('المنح غير موجود');
    return row;
  }

  private async lockTrack(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<{ id: string; family: GuidanceTrackFamily; launchState: string; emergencyDisabled: boolean; enrollmentCapacity: number | null }[]>`
      SELECT id, family::text AS family, "launchState", "emergencyDisabled", "enrollmentCapacity" FROM guidance_tracks
      WHERE id = ${id}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
    return rows[0] ?? null;
  }

  private audit(tx: Tx, actorId: string, action: string, entityId: string, reason: string, metadata: Prisma.InputJsonObject, entityType = 'access_grant') {
    return tx.guidanceAudit.create({ data: { actorId, action, entityType, entityId, reason, metadata } });
  }
}
