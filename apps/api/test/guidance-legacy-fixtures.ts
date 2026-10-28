import { GUIDANCE_ENTITLEMENTS, guidanceEntitlementListSchema } from '@etra/validators';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceEntitlementLedger } from '../src/modules/guidance/packages/entitlement-ledger.service';

/**
 * Historical contracts only: full Ultimate is closed to new sales in R1.
 * These fixtures represent old paid subscriptions whose sold snapshot must still
 * be honored by the learning/project/certificate APIs. They never call checkout,
 * republish Ultimate, mutate product capability flags or fabricate a new payment.
 */
export async function historicalUltimatePackage(
  prisma: PrismaService,
  actorId: string,
  slug: string,
  sessions: number,
  price: number,
  extra: { key: string; value: number }[],
): Promise<string> {
  const now = new Date();
  const publishedAt = new Date(now.getTime() - 86_400_000);
  const entitlements = guidanceEntitlementListSchema.parse([
    { key: 'mentor.sessions.total', value: sessions }, ...extra,
  ]);
  const pkg = await prisma.guidancePackage.create({
    data: {
      slug,
      name: `${slug} — historical contract fixture`,
      tier: 'ULTIMATE',
      archivedAt: now,
      createdAt: publishedAt,
      versions: {
        create: {
          version: 1,
          status: 'RETIRED',
          price,
          durationWeeks: 4,
          summary: 'عقد سابق محفوظ لاختبار استمرار حقوق الطالب، غير معروض للبيع',
          outcome: 'مشروع ودفاع وتقرير وفق لقطة الاستحقاقات السابقة',
          entitlements,
          createdById: actorId,
          publishedById: actorId,
          createdAt: publishedAt,
          publishedAt,
          retiredAt: now,
        },
      },
    },
    select: { id: true },
  });
  return pkg.id;
}

export async function historicalUltimateEnrollment(
  prisma: PrismaService,
  studentId: string,
  packageId: string,
  trackId: string,
): Promise<{ enrollmentId: string }> {
  const ledger = new GuidanceEntitlementLedger(prisma);
  return prisma.$transaction(async (tx) => {
    const pkg = await tx.guidancePackage.findUniqueOrThrow({
      where: { id: packageId },
      select: { tier: true, archivedAt: true, versions: { where: { status: 'RETIRED' }, orderBy: { version: 'asc' }, take: 1 } },
    });
    const version = pkg.versions[0];
    if (pkg.tier !== 'ULTIMATE' || !pkg.archivedAt || !version?.publishedAt) {
      throw new Error('Historical fixture requires an archived Ultimate package with a retired sold version');
    }
    const trackVersion = await tx.guidanceTrackVersion.findFirstOrThrow({
      where: { trackId, status: 'PUBLISHED' }, select: { id: true },
    });
    const snapshot = guidanceEntitlementListSchema.parse(version.entitlements);
    const enrolled = await tx.guidanceEnrollment.create({
      data: {
        userId: studentId,
        trackId,
        trackVersionId: trackVersion.id,
        packageId,
        packageVersionId: version.id,
        status: 'PENDING_MATCH',
        paidAt: version.publishedAt,
        createdAt: version.publishedAt,
        price: version.price,
        entitlementSnapshot: snapshot,
      },
      select: { id: true },
    });
    for (const entitlement of snapshot) {
      if (GUIDANCE_ENTITLEMENTS[entitlement.key].kind !== 'counter' || entitlement.value === 0) continue;
      await ledger.grantInTx(tx, {
        enrollmentId: enrolled.id,
        key: entitlement.key,
        quantity: entitlement.value,
        idempotencyKey: `legacy-fixture:${enrolled.id}:grant:${entitlement.key}`,
        reason: 'historical_contract_fixture',
        actorId: version.createdById,
      });
    }
    return { enrollmentId: enrolled.id };
  });
}
