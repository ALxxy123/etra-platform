import { Body, BadRequestException, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { GUIDANCE_LAB_POLICY, hasGuidanceWorkspaceAccess } from '@etra/validators';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { PaymentsService } from '../../payments/payments.service';
import { SettingsService } from '../../settings/settings.service';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { counterGrants, packageSaleAvailable } from '../packages/package-rules';
import { releaseOpenSessionsInTx } from '../sessions/open-sessions';
import { addBillingMonth, GUIDANCE_CONTENT_GRACE_MS, monthlyAccess } from './monthly-rules';

type Tx = Prisma.TransactionClient;

/** Same mentor-capacity -> track -> enrollment lock order as assignment and sales. */
export async function lockRenewalScopeInTx(tx: Tx, enrollmentId: string): Promise<void> {
  const scope = await tx.guidanceEnrollment.findUnique({ where: { id: enrollmentId }, select: { trackId: true,
    assignments: { where: { status: 'ACTIVE' }, select: { mentorId: true }, take: 1 } } });
  if (!scope) throw new NotFoundException();
  const mentorId = scope.assignments[0]?.mentorId;
  if (mentorId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'guidance-mentor-capacity:' + mentorId}))`;
  await tx.$queryRaw`SELECT id FROM guidance_tracks WHERE id = ${scope.trackId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${enrollmentId}::uuid FOR UPDATE`;
  const assignment = await tx.guidanceMentorAssignment.findFirst({ where: { enrollmentId, status: 'ACTIVE' }, include: { mentor: { include: { tracks: true, user: { select: { status: true } } } } } });
  if (!assignment || assignment.mentorId !== mentorId || assignment.mentor.status !== 'ACTIVE' || assignment.mentor.user.status !== 'ACTIVE') throw new ConflictException('راجع تعيين المرشد وتوفره قبل التجديد');
  const live = ['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'] as const;
  const reserved = await tx.guidanceBillingPeriod.findMany({
    where: { purpose: 'RENEWAL', status: 'PENDING', holdExpiresAt: { gt: new Date() }, enrollmentId: { not: enrollmentId }, enrollment: { status: 'EXPIRED' } },
    select: { enrollmentId: true, enrollment: { select: { trackId: true,
      assignments: { where: { status: 'ACTIVE', mentorId }, select: { id: true } },
    } } },
  });
  const track = await tx.guidanceTrack.findUniqueOrThrow({ where: { id: scope.trackId } });
  if (track.deletedAt || track.emergencyDisabled || !['OPEN', 'ENROLLMENT_PAUSED'].includes(track.launchState)) throw new ConflictException('التجديد غير متاح للمسار');
  const occupiedTrack = await tx.guidanceEnrollment.count({ where: { id: { not: enrollmentId }, trackId: scope.trackId,
    OR: [{ status: { in: [...live] } }, { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: new Date() } }] } });
  if (track.enrollmentCapacity !== null && occupiedTrack + reserved.filter(p => p.enrollment.trackId === scope.trackId).length >= track.enrollmentCapacity) throw new ConflictException('اكتملت سعة المسار؛ لا يمكن إنشاء التزام جديد');
  const occupied = await tx.guidanceMentorAssignment.findMany({ where: { mentorId, status: 'ACTIVE', enrollmentId: { not: enrollmentId }, enrollment: { status: { in: [...live] } } }, select: { enrollment: { select: { trackId: true } } } });
  const held = reserved.filter(p => p.enrollment.assignments.length > 0);
  if (occupied.length + held.length >= assignment.mentor.maxActive) throw new ConflictException('اكتملت سعة المرشد؛ راجع الإدارة للتجديد');
  const trackCap = assignment.mentor.tracks.find(t => t.trackId === scope.trackId)?.maxActive;
  if (trackCap !== null && trackCap !== undefined && occupied.filter(p => p.enrollment.trackId === scope.trackId).length + held.filter(p => p.enrollment.trackId === scope.trackId).length >= trackCap) throw new ConflictException('اكتملت سعة المرشد في هذا المسار');
}

/** Called only under the enrollment row lock and after verified payment settlement. */
export async function createInitialMonthlyInTx(tx: Tx, enrollmentId: string, paymentId: string, paidAt: Date): Promise<void> {
  const e = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, include: { packageVersion: true } });
  if (e.packageVersion.billingModel !== 'MONTHLY' || ['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin)) return;
  const subscription = await tx.guidanceSubscription.upsert({
    where: { enrollmentId }, update: {}, create: { enrollmentId, packageVersionId: e.packageVersionId,
      entitlementSnapshot: e.entitlementSnapshot as Prisma.InputJsonValue, price: e.price ?? e.packageVersion.price,
      currency: e.packageVersion.currency, billingAnchorDay: paidAt.getUTCDate(), creditRolloverPolicy: e.packageVersion.creditRolloverPolicy },
  });
  const period = await tx.guidanceBillingPeriod.upsert({ where: { idempotencyKey: `initial:${enrollmentId}` }, update: {}, create: {
    enrollmentId, subscriptionId: subscription.id, paymentId, sequence: 1, purpose: 'INITIAL',
    price: subscription.price, currency: subscription.currency, packageVersionId: subscription.packageVersionId,
    entitlementSnapshot: subscription.entitlementSnapshot as Prisma.InputJsonValue, creditRolloverPolicy: subscription.creditRolloverPolicy,
    paidAt, idempotencyKey: `initial:${enrollmentId}`,
  } });
  await tx.guidanceSubscription.update({ where: { id: subscription.id }, data: { currentPeriodId: period.id } });
  await tx.guidanceEnrollmentPayment.update({ where: { paymentId }, data: { billingPeriodId: period.id } });
}

/** Initial activation follows first approved plan; trial administrative bounds are immutable here. */
export async function activateInitialMonthlyInTx(tx: Tx, enrollmentId: string, now: Date): Promise<boolean> {
  const e = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, include: { packageVersion: true } });
  if (['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin)) return true;
  if (e.packageVersion.billingModel !== 'MONTHLY') return false;
  const subscription = await tx.guidanceSubscription.findUnique({ where: { enrollmentId } });
  if (!subscription || !subscription.currentPeriodId) throw new ConflictException('الفترة الشهرية المدفوعة غير جاهزة للتفعيل');
  const endsAt = addBillingMonth(now);
  await tx.guidanceBillingPeriod.update({ where: { id: subscription.currentPeriodId }, data: { startsAt: now, endsAt, status: 'ACTIVE' } });
  await tx.guidanceSubscription.update({ where: { id: subscription.id }, data: { startsAt: now, endsAt,
    billingAnchorDay: now.getUTCDate(), graceEndsAt: new Date(endsAt.getTime() + GUIDANCE_CONTENT_GRACE_MS), status: 'ACTIVE' } });
  await tx.guidanceEnrollment.update({ where: { id: enrollmentId }, data: { startsAt: now, endsAt } });
  return true;
}

/** Renewal never replaces enrollment/plan/progress; each verified payment grants once. */
export async function settleRenewalInTx(tx: Tx, ledger: GuidanceEntitlementLedger, paymentId: string, now: Date): Promise<void> {
  const link = await tx.guidanceEnrollmentPayment.findUniqueOrThrow({ where: { paymentId }, include: { billingPeriod: true } });
  const p = link.billingPeriod;
  if (!p || p.purpose !== 'RENEWAL') throw new ConflictException('فترة التجديد غير موجودة');
  if (p.status === 'ACTIVE' || p.status === 'REFUNDED') return;
  if (p.status !== 'PENDING' || !p.holdExpiresAt || p.holdExpiresAt <= now) throw new ConflictException('انتهى حجز التجديد؛ تحتاج الدفعة تسوية إدارية دون منح حقوق إضافية');
  const e = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: link.enrollmentId }, include: { subscription: true } });
  if (!e.subscription || ['PAUSED', 'CANCELLED', 'COMPLETED'].includes(e.status) || ['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin)) {
    throw new ConflictException('وصلت دفعة تجديد لحالة تحتاج مراجعة الإدارة؛ لم يُمدد الوصول');
  }
  const current = e.subscription.currentPeriodId ? await tx.guidanceBillingPeriod.findUnique({ where: { id: e.subscription.currentPeriodId }, select: { sequence: true } }) : null;
  if (current && current.sequence >= p.sequence) throw new ConflictException('دفعة متأخرة لفترة أقدم تحتاج تسوية إدارية؛ لم تمنح فترة إضافية');
  const start = e.endsAt && e.endsAt > now ? e.endsAt : now;
  // A lapsed subscription starts a fresh calendar month now; an uninterrupted
  // boundary preserves its original anchor across February and short months.
  const anchorDay = e.endsAt && e.endsAt.getTime() === start.getTime() ? e.subscription.billingAnchorDay : start.getUTCDate();
  const endsAt = addBillingMonth(start, anchorDay);
  // Existing future bookings are released before credit expiry. No carryover is inferred.
  await releaseOpenSessionsInTx(tx, ledger, { enrollmentId: e.id, reason: 'انتقال إلى الفترة الشهرية الجديدة' });
  if (p.creditRolloverPolicy === 'EXPIRE_UNUSED') {
    const balances = await tx.guidanceEntitlementBalance.findMany({ where: { enrollmentId: e.id }, select: { key: true } });
    for (const b of balances) await ledger.revokeAvailableInTx(tx, { enrollmentId: e.id, key: b.key,
      idempotencyKey: `period:${p.id}:expire:${b.key}`, reason: 'monthly credit policy: expire unused' });
  } else if (p.creditRolloverPolicy !== 'CARRY_OVER') {
    const unused = await tx.guidanceEntitlementBalance.findFirst({ where: { enrollmentId: e.id }, select: { id: true } });
    // Query exact available sums below; no single-row CHECK is the credit authority.
    const balances = unused ? await tx.guidanceEntitlementBalance.findMany({ where: { enrollmentId: e.id } }) : [];
    if (balances.some(b => b.granted > b.reserved + b.consumed)) throw new ConflictException('سياسة ترحيل الأرصدة لم تعتمد');
  }
  for (const grant of counterGrants(p.entitlementSnapshot)) await ledger.grantInTx(tx, { enrollmentId: e.id, key: grant.key,
    quantity: grant.quantity, idempotencyKey: `period:${p.id}:grant:${grant.key}`, reason: 'monthly renewal' });
  await tx.guidanceBillingPeriod.updateMany({ where: { subscriptionId: p.subscriptionId, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
  await tx.guidanceBillingPeriod.update({ where: { id: p.id }, data: { startsAt: start, endsAt, paidAt: now, status: 'ACTIVE' } });
  await tx.guidanceSubscription.update({ where: { id: p.subscriptionId }, data: { status: 'ACTIVE', currentPeriodId: p.id, billingAnchorDay: anchorDay,
    endsAt, graceEndsAt: new Date(endsAt.getTime() + GUIDANCE_CONTENT_GRACE_MS) } });
  await tx.guidanceEnrollment.update({ where: { id: e.id }, data: { status: 'ACTIVE', endsAt, cancelledAt: null, cancelReason: null } });
  await tx.guidanceEnrollmentPayment.update({ where: { paymentId }, data: { status: 'PAID' } });
  await tx.guidanceAudit.create({ data: { actorId: e.userId, action: 'subscription.renewal.settle', entityType: 'GuidanceBillingPeriod', entityId: p.id,
    metadata: { enrollmentId: e.id, paymentId, startsAt: start.toISOString(), endsAt: endsAt.toISOString() } } });
}

const renewalSchema = z.object({ checkoutKey: z.string().uuid(), labPolicyVersion: z.string().optional() }).strict();

@Injectable()
export class GuidanceBillingService {
  constructor(private readonly prisma: PrismaService, private readonly payments: PaymentsService, private readonly settings: SettingsService) {}

  async view(userId: string, enrollmentId: string) {
    const e = await this.prisma.guidanceEnrollment.findFirst({ where: { id: enrollmentId, userId }, include: { subscription: true, packageVersion: true,
      billingPeriods: { orderBy: { sequence: 'desc' } } } });
    if (!e) throw new NotFoundException();
    return { billingModel: ['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin) ? 'TRIAL' : e.packageVersion.billingModel, subscription: e.subscription,
      accessOrigin: e.accessOrigin, startsAt: e.startsAt, endsAt: e.endsAt,
      awaitingActivation: !e.startsAt && !!e.paidAt && ['PENDING_MATCH', 'DIAGNOSIS'].includes(e.status),
      periods: e.billingPeriods, access: monthlyAccess({ startsAt: e.startsAt, endsAt: e.endsAt, status: e.status }),
      capabilities: { automaticRenewal: false, manualRenewal: e.packageVersion.billingModel === 'MONTHLY' && !['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin)
        && !['PAUSED', 'CANCELLED', 'COMPLETED', 'PENDING_PAYMENT', 'PENDING_MATCH', 'DIAGNOSIS'].includes(e.status) },
      requiresLabPolicyAcceptance: hasGuidanceWorkspaceAccess(e.entitlementSnapshot), labPolicy: GUIDANCE_LAB_POLICY,
      renewalRule: 'التجديد اليدوي عند انتهاء الفترة؛ تقدّمك وخطتك محفوظان. التجديد التلقائي غير مفعّل.' };
  }

  async renew(userId: string, enrollmentId: string, body: unknown) {
    const parsed = renewalSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('طلب تجديد غير صالح؛ التجديد التلقائي غير متاح');
    const input = parsed.data;
    const holdMinutes = await this.settings.get('guidance.checkout.holdMinutes');
    const now = new Date();
    const opened = await this.prisma.$transaction(async tx => {
      await lockRenewalScopeInTx(tx, enrollmentId);
      const e = await tx.guidanceEnrollment.findFirst({ where: { id: enrollmentId, userId }, include: { subscription: true, track: true, package: true } });
      if (!e || !e.subscription || ['TRIAL', 'INTERNAL_GRANT'].includes(e.accessOrigin)) throw new NotFoundException();
      const sub = e.subscription;
      if (e.package.archivedAt || !packageSaleAvailable(e.package.tier, sub.entitlementSnapshot)) throw new ConflictException('الباقة غير متاحة لفترة جديدة');

      if (e.track.emergencyDisabled || !['OPEN', 'ENROLLMENT_PAUSED'].includes(e.track.launchState)) throw new ConflictException('التجديد غير متاح لهذا المسار');
      if (!['ACTIVE', 'EXPIRED'].includes(e.status) || sub.status === 'FROZEN' || !e.endsAt) throw new ConflictException('الاشتراك غير قابل للتجديد حالياً');
      if (e.endsAt > new Date()) throw new ConflictException('يمكن التجديد اليدوي عند انتهاء الفترة الحالية');
      const refundPending = await tx.guidanceSubscriptionRequest.count({ where: { enrollmentId, kind: 'REFUND', status: { in: ['PENDING', 'APPROVED', 'PROCESSING'] } } });
      if (refundPending) throw new ConflictException('يوجد طلب استرداد يحتاج إغلاقه قبل التجديد');
      if (hasGuidanceWorkspaceAccess(sub.entitlementSnapshot) && input.labPolicyVersion !== GUIDANCE_LAB_POLICY.version) throw new ConflictException('اقرأ حدود اللابات ووافق عليها قبل التجديد');
      const balances = await tx.guidanceEntitlementBalance.findMany({ where: { enrollmentId } });
      if (!sub.creditRolloverPolicy && balances.some(b => b.granted > b.reserved + b.consumed)) throw new ConflictException('سياسة ترحيل الجلسات والأرصدة غير المستخدمة لم تعتمد بعد');
      await tx.guidanceBillingPeriod.updateMany({ where: { subscriptionId: sub.id, purpose: 'RENEWAL', status: 'PENDING',
        OR: [{ holdExpiresAt: { lte: now } }, { holdExpiresAt: null, createdAt: { lte: new Date(now.getTime() - holdMinutes * 60_000) } }] }, data: { status: 'EXPIRED' } });
      const pending = await tx.guidanceBillingPeriod.findFirst({ where: { subscriptionId: sub.id, purpose: 'RENEWAL', status: 'PENDING' } });
      if (pending) {
        const payment = pending.paymentId ? await tx.payment.findUnique({ where: { id: pending.paymentId } }) : null;
        const url = (payment?.metadata as Record<string, unknown> | null)?.guidanceRenewalCheckoutUrl;
        if (payment?.status === 'PENDING' && typeof url === 'string') return { period: pending, packageName: e.package.name, reuse: { paymentId: payment.id, paymentUrl: url } };
        throw new ConflictException('طلب التجديد قيد الإنشاء أو التحقق من الدفع؛ أعد تحميل تفاصيل الاشتراك');
      }
      const priorKey = await tx.guidanceBillingPeriod.findUnique({ where: { idempotencyKey: `renewal:${input.checkoutKey}` }, select: { id: true } });
      if (priorKey) throw new ConflictException('انتهت محاولة الدفع السابقة؛ ابدأ طلب تجديد جديد');
      const last = await tx.guidanceBillingPeriod.aggregate({ where: { subscriptionId: sub.id }, _max: { sequence: true } });
      const period = await tx.guidanceBillingPeriod.create({ data: { enrollmentId, subscriptionId: sub.id, sequence: (last._max.sequence ?? 0) + 1,
        purpose: 'RENEWAL', holdExpiresAt: new Date(now.getTime() + holdMinutes * 60_000), price: sub.price, currency: sub.currency, entitlementSnapshot: sub.entitlementSnapshot as Prisma.InputJsonValue,
        packageVersionId: sub.packageVersionId, creditRolloverPolicy: sub.creditRolloverPolicy, idempotencyKey: `renewal:${input.checkoutKey}` } });
      await tx.guidanceAudit.create({ data: { actorId: userId, action: 'subscription.renewal.open', entityType: 'GuidanceBillingPeriod', entityId: period.id,
        metadata: { enrollmentId, price: String(sub.price), policyVersion: input.labPolicyVersion ?? null } } });
      return { period, packageName: e.package.name };
    });
    if (opened.reuse) return { payment: { id: opened.reuse.paymentId }, paymentId: opened.reuse.paymentId, paymentUrl: opened.reuse.paymentUrl, enrollmentId };
    try {
      const result = await this.payments.createProductPayment(userId, { kind: 'guidance_package', productId: opened.period.packageVersionId,
        name: `إرشاد إترا — تجديد ${opened.packageName}`, amount: Number(opened.period.price), description: 'تجديد اشتراك الإرشاد الشهري',
        returnPath: '/guidance/checkout/result', link: async payment => {
          await this.prisma.$transaction(async tx => {
            await tx.guidanceBillingPeriod.update({ where: { id: opened.period.id }, data: { paymentId: payment.id } });
            await tx.guidanceEnrollmentPayment.create({ data: { enrollmentId, paymentId: payment.id, billingPeriodId: opened.period.id,
              purpose: 'RENEWAL', amount: opened.period.price, idempotencyKey: `period:${opened.period.id}:payment` } });
          });
        } });
      // Persist the trusted gateway URL so reloading the page resumes the same payment.
      await this.prisma.$executeRaw`UPDATE payments SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('guidanceRenewalCheckoutUrl', ${result.paymentUrl}::text) WHERE id = ${result.payment.id}::uuid`;
      return { payment: { id: result.payment.id }, paymentId: result.payment.id, paymentUrl: result.paymentUrl, enrollmentId };
    } catch (error) {
      await this.prisma.guidanceBillingPeriod.updateMany({ where: { id: opened.period.id, status: 'PENDING', paidAt: null }, data: { status: 'EXPIRED' } });
      throw error;
    }
  }
}

@GuidanceFeature()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance/enrollments/:id')
export class GuidanceBillingController {
  constructor(private readonly billing: GuidanceBillingService) {}
  @Get('billing')
  view(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) { return this.billing.view(userId, id); }
  @Post('renewals')
  renew(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) { return this.billing.renew(userId, id, body); }
}

