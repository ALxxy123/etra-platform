import { ConflictException, Inject, Injectable, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import { GuidanceAccessService } from '../core/guidance-access.service';
import {
  GUIDANCE_ENTITLEMENTS,
  type GuidanceCheckoutInput,
  type GuidanceEntitlementKey,
  type JoinGuidanceWaitlistInput,
} from '@etra/validators';
import { PaymentsService } from '../../payments/payments.service';
import { SettingsService } from '../../settings/settings.service';
import { displayEntitlements } from './package-rules';
import { GUIDANCE_PACKAGES_REPOSITORY, type GuidancePackagesRepository } from './packages.repository';

/** صفحة العودة من البوابة — داخل الإرشاد لا صفحة المعسكرات. */
export const GUIDANCE_CHECKOUT_RETURN_PATH = '/guidance/checkout/result';

const CHECKOUT_REFUSALS = {
  DUPLICATE: () => new ConflictException('طلب الدفع هذا قيد الإنشاء — حدّث الصفحة'),
  ALREADY_ENROLLED: () => new ConflictException('أنت مشترك في هذا المسار بالفعل'),
  TRACK_FULL: () => new ConflictException('اكتملت مقاعد هذا المسار حالياً — انضم لقائمة الانتظار'),
  TRACK_UNAVAILABLE: () => new NotFoundException('المسار غير متاح للاشتراك'),
  PACKAGE_UNAVAILABLE: () => new NotFoundException('الباقة غير متاحة للاشتراك'),
  LAB_POLICY_REQUIRED: () => new UnprocessableEntityException('اقرأ حدود تنفيذ اللابات ووافق عليها قبل بدء الدفع'),
} as const;

/**
 * اشتراك الطالب: بدء الدفع بحجز مقعد، واشتراكاته وأرصدته، وقائمة الانتظار.
 * المنح نفسه في `GuidanceEnrollmentSettlement` بعد تأكيد الدفع لا هنا.
 */
@Injectable()
export class GuidanceEnrollmentService {
  constructor(
    @Inject(GUIDANCE_PACKAGES_REPOSITORY) private readonly repo: GuidancePackagesRepository,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  async checkout(userId: string, input: GuidanceCheckoutInput) {
    const holdMinutes = await this.settings.get('guidance.checkout.holdMinutes');
    const now = new Date();
    const opened = await this.repo.openCheckout({
      userId,
      trackId: input.trackId,
      packageId: input.packageId,
      checkoutKey: input.checkoutKey,
      labPolicyVersion: input.labPolicyVersion,
      holdUntil: new Date(now.getTime() + holdMinutes * 60_000),
      now,
    });
    if (!opened.ok) throw CHECKOUT_REFUSALS[opened.reason]();

    const { checkout } = opened;
    try {
      const { payment, paymentUrl } = await this.payments.createProductPayment(userId, {
        kind: 'guidance_package',
        productId: checkout.packageVersionId,
        name: `إرشاد إترا — ${checkout.packageName}`,
        amount: checkout.price,
        description: `إرشاد إترا: باقة ${checkout.packageName} — ${checkout.trackTitle}`,
        returnPath: GUIDANCE_CHECKOUT_RETURN_PATH,
        link: (p) => this.repo.linkPayment({ enrollmentId: checkout.enrollmentId, paymentId: p.id, amount: checkout.price }),
      });
      return { enrollmentId: checkout.enrollmentId, paymentId: payment.id, paymentUrl };
    } catch (error) {
      // البوابة لم تُفتح: المقعد يعود فوراً بدل انتظار المهلة.
      await this.repo.abandonCheckout(checkout.enrollmentId, 'gateway_failed');
      throw error;
    }
  }

  async mine(userId: string) {
    const actor = { id: userId, role: 'STUDENT' };
    const [allEnrollments, allWaitlist, visibleIds, managementIds] = await Promise.all([this.repo.listMine(userId), this.repo.myWaitlist(userId), this.access?.visibleTrackIds(actor), this.access?.managementEnrollmentIds(actor) ?? Promise.resolve([] as string[])]);
    const candidates = allEnrollments.filter(row => !visibleIds || visibleIds.includes(row.track.id) || managementIds.includes(row.id));
    const enrollments = [];
    for (const row of candidates) {
      if (this.access && row.accessOrigin === 'INTERNAL_GRANT') {
        try { await this.access.assertEnrollment(actor, row.id, false); }
        catch (error) { if (error instanceof NotFoundException) continue; throw error; }
      }
      enrollments.push(row);
    }
    const waitlist = allWaitlist.filter(row => !visibleIds || visibleIds.includes(row.track.id));
    return {
      enrollments: enrollments.map(({ entitlementSnapshot, balances, ...row }) => ({
        ...row,
        entitlements: displayEntitlements(entitlementSnapshot),
        balances: balances.map((b) => ({
          ...b,
          label: GUIDANCE_ENTITLEMENTS[b.key as GuidanceEntitlementKey]?.label ?? b.key,
          available: b.granted - b.reserved - b.consumed,
        })),
      })),
      waitlist,
    };
  }

  async joinWaitlist(userId: string, input: JoinGuidanceWaitlistInput) {
    const entry = await this.repo.joinWaitlist({ userId, ...input });
    if (entry === 'TRACK_UNAVAILABLE') throw new NotFoundException('المسار غير متاح');
    if (entry === 'ALREADY_WAITING') throw new ConflictException('أنت في قائمة انتظار هذا المسار بالفعل');
    return entry;
  }

  async cancelWaitlist(userId: string, id: string) {
    if (!(await this.repo.cancelWaitlist(userId, id))) throw new NotFoundException('الطلب غير موجود');
  }
}
