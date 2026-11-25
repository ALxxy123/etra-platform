import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomUUID } from "node:crypto";
import { Cron } from "@nestjs/schedule";
import { PaymentLockService } from "./payment-lock.service";
import { assertBootcampCapacity, lockBootcampCapacity } from "./bootcamp-seat-capacity";
import { Prisma, type Payment, type PaymentStatus, type SubscriptionPlan } from "@prisma/client";
import {
  DEFAULT_CURRENCY,
  PERMISSIONS,
  type Permission,
} from "@etra/constants";
import type {
  CreateCoursePaymentInput,
  CreateSubscriptionInput,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { AmbassadorsService } from "../ambassadors/ambassadors.service";
import { EnrollmentsService } from "../enrollments/enrollments.service";
import { isActiveEnrollment } from "../enrollments/enrollment-active";
import { NotificationsService } from "../notifications/notifications.service";
import { SubscriptionsService } from "../subscriptions/subscriptions.service";
import { InvoicesService } from "../invoices/invoices.service";
import { WalletService } from "../wallet/wallet.service";
import { StudentWalletService } from "../student-wallet/student-wallet.service";
import { decimalSarToMinor, mentorShareDrift, mentorShareOnCash, minorToDecimalSar, splitFunding, snapshotCashback } from './wallet-funding';
import { CASHBACK_RULE_KEYS, cashbackPolicyFor, readCashbackRuleValues } from './cashback-rule';
import { assessFinality, type FinalityAssessment, type FinalityState } from './wallet-finality';
import { SETTINGS_CATALOG } from '../settings/settings.catalog';
import { isStudentActive } from '../student-verification/student-status';
import { MailService } from "../mail/mail.service";
import { paymentReceiptEmail } from "../mail/mail.templates";
import { CouponsService } from "../coupons/coupons.service";
import type { PurchaseContext } from "../coupons/coupon-discount";
import { finalize, studentCut, type PriceBreakdown } from "./checkout-pricing";
import { PricingService } from "../settings/pricing.service";
import { BootcampsService } from "../courses/bootcamps.service";
import { assertGuidanceRefundAuthorization } from '../guidance/subscription-actions/guidance-refund-authorization';
import { requestGuidanceProviderRefund } from '../guidance/subscription-actions/guidance-provider-refund';
import { BadgeDispatcher } from "../badges/badge.dispatcher";
import {
  REFUND_WINDOW_DAYS,
  daysSincePayment,
  isWithinRefundWindow,
} from "./refund-window";
import {
  PAYMENT_PROVIDER,
  type CreatePaymentParams,
  type CreatePaymentResult,
  type IPaymentProvider,
  type PaymentBuyer,
  type PaymentLinkState,
  type LinkPaymentObservation,
  type ProviderPaymentState,
  type PaymentProviderName,
  type RefundReason,
  type VerifiedWebhook,
} from "./providers/payment-provider.interface";
import { GatewayDeclinedError, GatewayRequestRejectedError } from "./providers/gateway-errors";
import {
  TABBY_REJECTION_MESSAGES,
  type TabbyRejectionReason,
} from "./providers/tabby/tabby.messages";
import type { PrescoreResult } from "./providers/tabby/tabby.provider";
import { PaymentGatewayRegistry, TABBY_UNAVAILABLE_MESSAGE } from "./payment-gateway.registry";
import { PAYMENT_ERROR_CODES } from "@etra/validators";
import {
  ineligibleException,
  PaymentEligibilityService,
  PaymentMethodIneligibleError,
} from "./payment-eligibility.service";
import { TabbyCheckoutService } from "./tabby-checkout.service";
import {
  CheckoutSessionsService,
  checkoutNeedsReview,
  courseCheckoutKey,
  lockCourseCheckout,
  TABBY_SESSION_MS,
  type LinkAuditEntry,
  type LinkDeactivationMode,
} from "./checkout-sessions.service";
import {
  LINK_CHECK_ESCALATE_AFTER,
  ProviderAuthIncident,
  classifyProviderFailure,
  confirmedLinkClosure,
  nextLinkCheckAt,
} from "./link-reconciliation";
import {
  isSafeReturnPath,
  paymentProductKind,
  PaymentProductRegistry,
  paymentReturnPath,
} from "./payment-products";
import {
  buildAdminPaymentWhere,
  CHECKOUT_IN_PROGRESS_MS,
  diagnosePayment,
  type AdminPaymentFilters,
} from "./admin-payment-insights";
import { ADMIN_SEAT_ORDER, adminSeatOrder, GIFT_VIA_INVITE, isGiftViaInvite } from "./bootcamp-seat-gifts";
import { riyadhPeriodStarts } from "./admin-summary-bounds";

/**
 * أهلية تابي كما تُعرض في صفحة الدفع.
 *
 * `amount_not_eligible` قاعدة المنصة (المبلغ النهائي خارج حدود تابي): الواجهة
 * **تُخفي** الخيار. وأسباب تابي نفسها (الفحص المسبق) تُعطّله برسالتها المعتمدة.
 */
export type TabbyEligibility =
  | { available: true; needsPhone: false }
  | { available: false; needsPhone: true }
  | {
      available: false;
      needsPhone: false;
      reason: TabbyRejectionReason;
      message: string;
    }
  | {
      available: false;
      needsPhone: false;
      reason: "amount_not_eligible";
      message: string;
      minAmountMinor: number | null;
    };

/**
 * كم تبقى دفعة تابي معلّقة قيد المراجعة. الجلسة تنتهي بعد ٢٠ دقيقة والدفعة
 * `EXPIRED` بعد ~٣٠، فالمعلّقة تبلغ حالة نهائية سريعاً وتخرج من المراجعة.
 * الأسبوع لمالٍ محجوز لم يصلنا حدثه (انقطاع طويل للخادم أو للـwebhook):
 * بيومٍ واحد كان يسقط من المراجعة ويبقى محجوزاً بلا وصول.
 */
const TABBY_RECONCILE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** لا تُراجع دفعة عمرها أقلّ من دقيقة: العميل لم يصل صفحة تابي بعد. */
const TABBY_RECONCILE_MIN_AGE_MS = 60 * 1000;

/**
 * مراجعة دفعات روابط الدفع (StreamPay) من البوابة حين لا يصل الـwebhook.
 * الحديثة كل خمس دقائق (المشتري ينتظر)، والأقدم حتى ٣٠ يوماً كل ساعة: مالٌ
 * وصل ولم يُسجَّل يبقى قابلاً للاكتشاف أياً كان طول الانقطاع. والرابط نفسه
 * ينتهي بعد ساعة (`ttlMinutes`)، فالمعلّقة الحقيقية تخرج من المراجعة الحديثة سريعاً.
 */
const LINK_RECONCILE_RECENT_MS = 6 * 60 * 60 * 1000;
const LINK_RECONCILE_SWEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** دقيقتان: لم يكد المشتري يصل صفحة الدفع. */
const LINK_RECONCILE_MIN_AGE_MS = 2 * 60 * 1000;
const LINK_RECONCILE_BATCH = 100;

/** بوابة تابي بالحدّ الأدنى الذي تحتاجه الخدمة (الفحص المسبق). */
type PrescoringGateway = IPaymentProvider & {
  prescore(params: { amount: number; buyer: PaymentBuyer }): Promise<PrescoreResult>;
};

/** فارق ساعة مقبول بين `valid_until` الذي أرسلناه وما تعلنه البوابة. */
const VALID_UNTIL_TOLERANCE_MS = 5 * 60_000;
/** توقّف مراجعة الروابط بعد رفض البوابة المصادقة (401/403). */
const PROVIDER_AUTH_PAUSE_MS = 30 * 60_000;

export type CheckoutJobResult = {
  mode: LinkDeactivationMode;
  /** لم تعمل الدورة: عاملٌ آخر يعمل الآن، أو حادثة مصادقة مع البوابة. */
  skipped?: 'another_worker' | 'integration_paused';
  deactivated: number;
  reported: number;
  confirmed: number;
  closed: number;
  /** روابط أُجّلت بتراجع (عطل مؤقت أو حالة غير معلنة). */
  deferred: number;
};

function emptyJobResult(mode: LinkDeactivationMode): CheckoutJobResult {
  return { mode, deactivated: 0, reported: 0, confirmed: 0, closed: 0, deferred: 0 };
}

type JobTally = {
  result: CheckoutJobResult;
  newlyFlagged: Record<string, number>;
  escalated: number;
};

type LinkAuditBase = Pick<LinkAuditEntry, 'paymentId' | 'providerLinkId' | 'mode' | 'phase'>;

function linkAuditBase(
  payment: Payment,
  mode: LinkAuditEntry['mode'],
  phase: LinkAuditEntry['phase'],
): LinkAuditBase {
  return { paymentId: payment.id, providerLinkId: payment.moyasarPaymentId, mode, phase };
}

/** Legacy array endpoint limit; the admin UI uses listPageForAdmin. */
export const ADMIN_PAYMENTS_LIMIT = 100;

/** ما يُعرض في صفّ المعاملات: العميل بجواله، والمنتج، والكوبون، والفاتورة. */
const ADMIN_PAYMENT_LIST_INCLUDE = {
  user: { select: { id: true, fullName: true, email: true, phone: true } },
  course: { select: { id: true, title: true, slug: true } },
  subscription: { select: { plan: true, status: true } },
  coupon: { select: { code: true } },
  invoice: { select: { number: true } },
  bootcampSeatOrder: ADMIN_SEAT_ORDER,
} as const;

/**
 * ما يحمله الكوبون المطبَّق إلى سجل الدفعة.
 *
 * لم يعد يحمل `amount` ولا `originalAmount`: المبلغ النهائي صار من اختصاص
 * `finalize` وحدها، وترك الكوبون يُرجع مبلغاً نهائياً هو ما جعل الحساب
 * موزّعاً على مواضع تتباعد.
 */
type AppliedCoupon = {
  couponId: string;
  discountAmount: number;
};

/** Course title frozen in the wallet order: renaming the course must not change a retried journal. */
function walletOrderTitle(order: { snapshot: unknown }): string {
  const title = (order.snapshot as { title?: unknown } | null)?.title;
  return typeof title === "string" && title ? title : "معسكر";
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  /** مراجعة الروابط موقوفة حتى هذه اللحظة بعد حادثة مصادقة مع البوابة. */
  private providerPausedUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: IPaymentProvider,
    private readonly enrollments: EnrollmentsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly ambassadors: AmbassadorsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly invoices: InvoicesService,
    private readonly wallet: WalletService,
    private readonly coupons: CouponsService,
    private readonly pricing: PricingService,
    private readonly bootcamps: BootcampsService,
    private readonly badges: BadgeDispatcher,
    private readonly paymentLock: PaymentLockService,
    /** دورة حياة صفحة الدفع: عملية مفتوحة واحدة لكل مشترٍ ومعسكر، وانتهاؤها. */
    private readonly checkouts: CheckoutSessionsService,
    /*
     * اختياريان وفي الذيل عمداً: البوابة الأساسية (`provider`) تبقى كما هي،
     * وغيابهما يعني موقعاً ببوابة واحدة — وهو ما تبنيه اختبارات قائمة.
     */
    @Optional() private readonly gateways?: PaymentGatewayRegistry,
    @Optional() private readonly tabbyCheckout?: TabbyCheckoutService,
    /** منتجات خارج الدورات والاشتراكات (الإرشاد) — غيابه في اختبارات قائمة. */
    @Optional() private readonly products?: PaymentProductRegistry,
    @Optional() private readonly studentWallet?: StudentWalletService,
    /** أهلية الوسائل بالمبلغ — غيابه (اختبارات قائمة) يعني الحدّ الافتراضي لا غياب القاعدة. */
    @Optional() private eligibility?: PaymentEligibilityService,
  ) {}

  /** القاعدة لا تُطفأ بنسيان حقن: بلا خدمة مُحقَنة تُطبَّق القيمة الافتراضية من الكتالوج. */
  private get methodEligibility(): PaymentEligibilityService {
    return (this.eligibility ??= new PaymentEligibilityService());
  }

  /**
   * بوابة **هذه الدفعة** لا البوابة الحالية للموقع. `null` لما لا بوابة له
   * أو لبوابة أُطفئت — ولا تُستبدل بغيرها: استرداد دفعة تابي عبر StreamPay
   * خطأ مالي لا بديل.
   */
  private providerFor(payment: Pick<Payment, "provider">): IPaymentProvider | null {
    if (this.gateways) return this.gateways.forProvider(payment.provider);
    return payment.provider === this.provider.name ? this.provider : null;
  }

  /**
   * يحوّل رمز كوبون اختياري إلى خصمه. بلا كوبون: لا خصم.
   * الاستهلاك لا يُسجَّل هنا — فقط عند نجاح الدفع.
   *
   * ⚠️ `context.amount` المُمرَّر هنا يجب أن يكون **المبلغ بعد خصم الطالب**،
   * فهو الأساس الذي يُقاس عليه `minAmount` ويُحسب عليه خصم الكوبون.
   */
  private async applyCoupon(
    code: string | undefined,
    userId: string,
    context: PurchaseContext,
  ): Promise<AppliedCoupon | null> {
    if (!code) return null;
    const { coupon, discount } = await this.coupons.resolveForPurchase(
      code,
      userId,
      context,
    );
    return { couponId: coupon.id, discountAmount: discount };
  }

  private createReservedCheckout<T>(
    code: string | undefined,
    userId: string,
    context: PurchaseContext,
    create: (
      tx: Prisma.TransactionClient,
      applied: AppliedCoupon | null,
    ) => Promise<T>,
  ): Promise<T> {
    if (!code) return create(this.prisma, null);
    return this.coupons.reserveForPurchase(
      code,
      userId,
      context,
      ({ coupon, discount }, tx) =>
        create(tx, { couponId: coupon.id, discountAmount: discount }),
    );
  }

  /**
   * الحقول المالية المشتركة بين نوعَي الدفعة — مصدر واحد فلا يُكتب أحدها في
   * موضع ويُنسى في الآخر.
   *
   * `originalAmount` يُملأ عند وجود **أي** خصم لا عند وجود كوبون وحده كما كان:
   * دفعة بخصم طالب بلا كوبون كانت ستفقد سعر قائمتها، فتصير الفاتورة عاجزة عن
   * بيان مِمَّ خُصم.
   */
  private discountColumns(breakdown: PriceBreakdown, couponId?: string) {
    const hasDiscount =
      breakdown.studentDiscount > 0 || breakdown.couponDiscount > 0;
    return {
      couponId,
      originalAmount: hasDiscount ? breakdown.listPrice : undefined,
      discountAmount: couponId ? breakdown.couponDiscount : undefined,
      studentDiscountAmount:
        breakdown.studentDiscount > 0 ? breakdown.studentDiscount : undefined,
      studentDiscountPctSnapshot:
        breakdown.studentDiscount > 0
          ? breakdown.studentDiscountPct
          : undefined,
    };
  }

  /**
   * تسعيرة ما سيُدفع، بلا إنشاء دفعة.
   *
   * ### لماذا وُجد هذا المسار أصلاً
   *
   * كانت السلّة تحسب الإجمالي في المتصفّح:
   * `amountDue = سعر الكتالوج − خصم الكوبون`. وكان الرقم يطابق ما يُحاسَب به
   * صدفةً لأن الخصم واحد ومصدر السعر واحد. وبإدخال خصم الطالب انكسرت
   * المصادفة: الخادم يخصم ٢٠٪ إضافية لا تعرف عنها الواجهة شيئاً، فيرى العميل
   * سعراً ويُخصم منه أقلّ — وهو فرق لا يشتكي منه أحد، فلا يُكتشف.
   *
   * فالواجهة لم تعد تطرح شيئاً: تسأل هنا وتعرض ما يُرَدّ.
   */
  async quote(
    userId: string,
    input: {
      courseId?: string;
      plan?: SubscriptionPlan;
      couponCode?: string;
      useWallet?: boolean;
    },
  ): Promise<PriceBreakdown & {
    funding?: { totalMinor: string; walletMinor: string; externalMinor: string; eligible: boolean; reason?: string; availableMinor?: string };
    cashback?: { rateBps: number; awardMinor: string; capMinor: string | null; delayDays: number };
  }> {
    const listPrice = input.courseId
      ? await this.pricing.coursePrice(input.courseId)
      : await this.pricing.planPrice(input.plan!);

    const cut = studentCut(
      listPrice,
      await this.pricing.studentDiscountPct(userId),
    );

    const context: PurchaseContext = input.courseId
      ? { kind: "course", courseId: input.courseId, amount: cut.afterStudent, listAmount: cut.listPrice }
      : { kind: "subscription", amount: cut.afterStudent, listAmount: cut.listPrice };

    const applied = await this.applyCoupon(input.couponCode, userId, context);
    const breakdown = finalize(cut, applied?.discountAmount ?? 0);
    const totalMinor = decimalSarToMinor(String(breakdown.total));
    const funding = input.useWallet ? await this.walletQuoteFunding(userId, totalMinor) : undefined;
    // الكاش باك على النقد الفعلي فقط، كما يُحتسب عند الشراء.
    const eligibleMinor = funding?.eligible ? BigInt(funding.externalMinor) : totalMinor;
    const cashback = input.courseId ? await this.cashbackOffer(userId, input.courseId, eligibleMinor) : null;
    return { ...breakdown, ...(funding ? { funding } : {}), ...(cashback ? { cashback } : {}) };
  }

  /**
   * طرق الدفع المتاحة **لهذا الحساب** — لا شيء سرّي هنا. في الوضع التجريبي
   * لا يظهر تابي إلا لحسابات الفحص، ولا للزائر.
   */
  async paymentMethods(email?: string | null): Promise<{
    tabby: {
      enabled: boolean;
      publicKey: string | null;
      merchantCode: string | null;
      /**
       * حدّ المبلغ بالهللة — لإعلان التقسيط وحده (يُعرض لزائر بلا تسعيرة).
       * الحكم الفعلي عند الدفع على الخادم، لا على هذا الرقم في المتصفّح.
       */
      minAmountMinor: number | null;
    };
  }> {
    const tabby = this.gateways?.tabbyPublicConfig(email) ?? null;
    const rule = tabby ? await this.methodEligibility.ruleFor("tabby") : null;
    return {
      tabby: {
        enabled: tabby !== null,
        publicKey: tabby?.publicKey ?? null,
        merchantCode: tabby?.merchantCode ?? null,
        minAmountMinor: rule?.minAmountMinor ?? null,
      },
    };
  }

  /**
   * الفحص المسبق لتابي (Background pre-scoring) — قبل عرض الخيار.
   *
   * المبلغ من `quote` نفسه فلا يُفحص مبلغ غير الذي سيُحاسَب به.
   *
   * الترتيب مقصود: **قاعدة المبلغ أولاً** — مبلغٌ تحت الحدّ لا يُطلب له جوال
   * ولا يُنادى تابي من أجله (طلبٌ ضائع على حصّة مفاتيحهم). ثم الجوال (تابي
   * تشترطه)، ثم الفحص المسبق.
   */
  async tabbyEligibility(
    userId: string,
    input: { courseId: string; couponCode?: string; phone?: string },
    email?: string | null,
  ): Promise<TabbyEligibility> {
    if (!this.gateways?.tabbyAvailableTo(email) || !this.tabbyCheckout) {
      return {
        available: false,
        needsPhone: false,
        reason: "not_available",
        message: TABBY_REJECTION_MESSAGES.not_available,
      };
    }

    const [price, rule] = await Promise.all([
      this.quote(userId, { courseId: input.courseId, couponCode: input.couponCode }),
      this.methodEligibility.ruleFor("tabby"),
    ]);
    const byAmount = this.methodEligibility.evaluate(rule, "tabby", price.total);
    if (!byAmount.eligible) {
      return {
        available: false,
        needsPhone: false,
        reason: "amount_not_eligible",
        message: byAmount.message,
        minAmountMinor: byAmount.minAmountMinor,
      };
    }

    const { phone } = await this.tabbyCheckout.contactFor(userId, input.phone);
    if (!phone) return { available: false, needsPhone: true };

    const buyer = await this.tabbyCheckout.buyerFor(userId, null, input.phone, {
      persistPhone: false,
    });
    const tabby = this.gateways.forMethod("tabby", email) as PrescoringGateway;
    const result = await tabby.prescore({ amount: price.total, buyer });
    if (result.available) return { available: true, needsPhone: false };
    return {
      available: false,
      needsPhone: false,
      reason: result.reason,
      message: TABBY_REJECTION_MESSAGES[result.reason],
    };
  }

  /** بدء دفع لمرة واحدة لدورة، مع كوبون خصم اختياري */
  async createCoursePayment(
    userId: string,
    input: CreateCoursePaymentInput,
    /** بريد الحساب من الجلسة — يحصر تابي التجريبي في حسابات الفحص */
    email?: string | null,
    idempotencyKey?: string,
  ): Promise<{ payment: Payment; paymentUrl: string }> {
    if (input.useWallet) return this.createWalletCoursePayment(userId, input, idempotencyKey);
    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException("المعسكر غير موجود");
    if (course.isFree) {
      throw new BadRequestException("هذا المعسكر مجاني — سجّل مباشرة");
    }
    // بلا هذا الفحص يستطيع الطالب الدفع مرتين لنفس الدورة: التسجيل يبقى
    // واحداً (قيد فريد) فيدفع مقابل لا شيء.
    if (await this.enrollments.hasLiveEnrollment(userId, course.id)) {
      throw new BadRequestException("أنت مسجّل في هذا المعسكر بالفعل");
    }
    // المعسكر له مقاعد وموعد إقفال. الفحص هنا قبل إرسال العميل للبوابة —
    // ورفضه بعد الدفع كان سيعني عميلاً دفع ولا مقعد له.
    await this.bootcamps.ensurePurchasable(course.id);

    // الترتيب: خصم الطالب أولاً، ثم الكوبون على المبلغ المخفَّض. الحساب كلّه
    // في `checkout-pricing.ts` فلا يتفرّق عن المعاينة التي يراها العميل.
    const cut = studentCut(
      Number(course.price),
      await this.pricing.studentDiscountPct(userId),
    );
    const mentorSharePct = course.mentorId
      ? await this.pricing.mentorSharePct()
      : null;

    /*
     * البوابة باختيار المشتري. وتابي يحتاج المشتري كاملاً (جوال سعودي صالح)
     * — يُتحقَّق منه **قبل** إنشاء السجلّ، فجوالٌ ناقص لا يترك دفعة يتيمة.
     */
    const isTabby = input.method === "tabby";
    const gateway = isTabby
      ? (this.gateways?.forMethod("tabby", email) ??
        (() => {
          throw new BadRequestException({
            message: TABBY_UNAVAILABLE_MESSAGE,
            code: PAYMENT_ERROR_CODES.TABBY_UNAVAILABLE,
          });
        })())
      : this.provider;

    /*
     * أهلية الوسيلة بالمبلغ (تابي ≥ الحدّ). تُقرأ القاعدة مرّة هنا (البطاقة
     * بلا قراءة أصلاً) وتُفرض مرّتين: مبكراً على المبلغ قبل الكوبون — والكوبون لا يرفع المبلغ أبداً،
     * فمبلغٌ غير مؤهَّل قبله غير مؤهَّل بعده، ولا يُحفظ له جوال ولا يُسأل تابي
     * عن مشترٍ — ثم داخل المعاملة على المبلغ النهائي نفسه الذي سيُحفظ.
     */
    const method = isTabby ? "tabby" : "card";
    // من القاعدة الآن لا من الكاش: نقطة فرض، فلا حدّ قديم يفتح جلسة.
    const methodRule = await this.methodEligibility.ruleFor(method, { fresh: true });
    this.methodEligibility.assertEligible(methodRule, method, cut.afterStudent);

    const buyer =
      isTabby && this.tabbyCheckout
        ? await this.tabbyCheckout.buyerFor(userId, null, input.phone)
        : undefined;

    const ambassadorCode = input.ambassadorCode
      ? ((await this.ambassadors.attributionFor(
          input.ambassadorCode,
          userId,
          course,
          input.couponCode,
        )) ?? undefined)
      : undefined;

    /*
     * عملية مفتوحة واحدة لكل مشترٍ ومعسكر (F-01). كان كل نقرٍ على «ادفع»
     * يُنشئ رابطاً جديداً قابلاً للدفع وحجزاً جديداً للكوبون: نقرتان = رابطان
     * يُدفعان معاً، والعودة بعد التخلّي = «استخدمت هذا الكوبون».
     * الآن: الشروط نفسها ⇒ الرابط نفسه؛ شروط جديدة ⇒ يُستبدل القديم ويُوقف.
     */
    const policy = await this.checkouts.policy();
    const now = new Date();
    // `null` when the emergency switch stops sending `valid_until`: the link
    // then behaves as a pre-1.40 link (no reuse, no reminder, held until confirmed).
    const expiresAt = policy.sendLinkExpiry
      ? new Date(
          now.getTime() +
            (isTabby ? Math.min(policy.ttlMs, TABBY_SESSION_MS) : policy.ttlMs),
        )
      : null;
    const opened = await this.checkouts.openCourseCheckout({
      userId,
      courseId: course.id,
      provider: gateway.name,
      reusable: typeof gateway.deactivatePaymentLink === "function",
      couponCode: input.couponCode,
      ambassadorCode,
      context: { kind: "course", courseId: course.id, amount: cut.afterStudent, listAmount: cut.listPrice },
      now,
      expiresAt,
      expectedTotal: (couponDiscount) => finalize(cut, couponDiscount).total,
      create: async (tx, applied, lifecycle) => {
        if (course.kind === "BOOTCAMP" && course.seats != null) {
          await lockBootcampCapacity(tx, course.id);
          await assertBootcampCapacity(tx, course.id, 1, now, userId);
        }
        const breakdown = finalize(cut, applied?.discount ?? 0);
        const amount = breakdown.total;
        /*
         * الحكم النهائي: المبلغ الذي سيُحفظ ويُرسل للبوابة، بعد الكوبون المحجوز
         * في هذه المعاملة نفسها وتحت قفل العملية. الرمي هنا يُلغي المعاملة
         * كلّها — لا دفعة يتيمة، ولا حجز كوبون، ولا استبدال لعملية قائمة.
         */
        this.methodEligibility.assertEligible(methodRule, method, amount);
        const payment = await tx.payment.create({
          data: {
            userId,
            type: "ONE_TIME",
            status: "PENDING",
            provider: gateway.name,
            amount,
            currency: DEFAULT_CURRENCY,
            courseId: course.id,
            // يُحفظ الرمز الصالح وحده: سفير نشط، ليس المشتري نفسه، ومنتج مؤهَّل.
            ambassadorCode,
            description: `شراء معسكر: ${course.title}`,
            metadata: { gateway: gateway.name, ...(await this.cashbackSnapshot(tx, userId, course.id, decimalSarToMinor(String(amount)))) },
            ...this.discountColumns(breakdown, applied?.coupon.id),
            earningMentorId: course.mentorId,
            mentorSharePctSnapshot: mentorSharePct,
            mentorShareAmount: mentorShareOnCash(
              decimalSarToMinor(amount.toFixed(2)),
              mentorSharePct,
            ),
            ...lifecycle,
          },
        });
        return { payment, breakdown };
      },
    });
    if (opened.kind === "reused") {
      return { payment: opened.payment, paymentUrl: opened.payment.checkoutUrl };
    }
    // الإيقاف الفوري للمستبدَل في live وحده؛ وإلا ينتهي الرابط بـ`valid_until`.
    if (opened.superseded && policy.mode === "live") await this.deactivateLink(opened.superseded);
    const { payment, breakdown } = opened.created;
    const amount = breakdown.total;

    if (this.belowGatewayFloor(amount, gateway)) {
      return this.settleFreeCheckout(payment);
    }

    const web = this.webOrigin();
    const { providerPaymentId, paymentUrl } = await this.openGateway(
      payment,
      {
        amount,
        currency: DEFAULT_CURRENCY,
        description: payment.description ?? "ETRA course",
        callbackUrl: isTabby
          ? `${this.callbackUrl(payment.id)}&gateway=tabby`
          : this.callbackUrl(payment.id),
        metadata: { paymentId: payment.id },
        productRef: { kind: "course", id: course.id, name: course.title },
        expiresAt: expiresAt ?? undefined,
        ...(buyer
          ? {
              buyer,
              lineItem: {
                title: course.title,
                listPrice: breakdown.listPrice,
                discount: breakdown.studentDiscount + breakdown.couponDiscount,
                ...(course.slug
                  ? {
                      productUrl: `${web}/bootcamps/${encodeURIComponent(course.slug)}`,
                    }
                  : {}),
                ...(course.thumbnailUrl?.startsWith("https://")
                  ? { imageUrl: course.thumbnailUrl }
                  : {}),
              },
            }
          : {}),
      },
      gateway,
    );

    // الرابط يُحفظ ليُعاد هو نفسه لطلبٍ مكرّر — لا يُنشأ رابط ثانٍ للشراء نفسه.
    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { moyasarPaymentId: providerPaymentId, checkoutUrl: paymentUrl },
    });
    return { payment: updated, paymentUrl };
  }

  private async walletQuoteFunding(userId: string, totalMinor: bigint) {
    // `availableMinor` يُرفق حين يكون الرصيد هو السبب: الواجهة تشرح للطالب كم معه وكم ينقصه.
    const unavailable = (reason: string, availableMinor?: string) => ({ totalMinor: totalMinor.toString(), walletMinor: '0', externalMinor: totalMinor.toString(), eligible: false, reason, ...(availableMinor === undefined ? {} : { availableMinor }) });
    if (!this.studentWallet) return unavailable('WALLET_SPEND_DISABLED');
    const flags = await this.studentWallet.capabilities(userId);
    if (!flags.visible || !flags.spendEnabled) return unavailable('WALLET_SPEND_DISABLED');
    const summary = await this.studentWallet.getSummary(userId);
    if (summary.status !== 'ACTIVE') return unavailable('WALLET_FROZEN');
    const availableMinor = BigInt(summary.availableMinor);
    if (!totalMinor || !availableMinor) return unavailable('INSUFFICIENT_AVAILABLE_BALANCE', summary.availableMinor);
    if (availableMinor < totalMinor && !this.canSplitWalletPayment(flags))
      return unavailable('MIXED_WALLET_DISABLED', summary.availableMinor);
    const split = splitFunding(totalMinor, availableMinor, true, decimalSarToMinor(String(this.provider.minAmount)));
    if (!split.walletMinor) return unavailable('WALLET_EXTERNAL_BELOW_GATEWAY_MINIMUM');
    return { totalMinor: totalMinor.toString(), walletMinor: split.walletMinor.toString(), externalMinor: split.externalMinor.toString(), eligible: true };
  }

  private canSplitWalletPayment(flags: { mixedSpendEnabled: boolean; providerFinalityVerified: boolean }): boolean {
    return flags.mixedSpendEnabled && flags.providerFinalityVerified && this.provider.name === 'STREAMPAY';
  }

  /** Durable request binding survives lost HTTP responses and later price changes. */
  private async createWalletCoursePayment(userId: string, input: CreateCoursePaymentInput, requestKey?: string): Promise<{ payment: Payment; paymentUrl: string }> {
    if (!this.studentWallet) throw new ForbiddenException('WALLET_SPEND_DISABLED');
    if (!requestKey || !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)) throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');
    if (input.method === 'tabby') throw new BadRequestException('WALLET_TABBY_UNAVAILABLE');
    if (!input.expectedTotalMinor) throw new BadRequestException('CHECKOUT_QUOTE_REQUIRED');
    const idempotencyKey = `wallet-course:${userId}:${requestKey}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({
      userId, courseId: input.courseId, couponCode: input.couponCode ?? null,
      ambassadorCode: input.ambassadorCode ?? null, method: input.method ?? 'card',
      expectedTotalMinor: input.expectedTotalMinor,
      expectedWalletMinor: input.expectedWalletMinor,
    })).digest('hex');
    const previous = await this.prisma.studentWalletOrder.findUnique({ where: { idempotencyKey } });
    if (previous) return this.walletCheckoutReplay(previous, fingerprint);
    const course = await this.prisma.course.findFirst({ where: { id: input.courseId, deletedAt: null } });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.isFree) throw new BadRequestException('هذا المعسكر مجاني — سجّل مباشرة');
    await this.bootcamps.ensurePurchasable(course.id);
    const ambassadorCode = input.ambassadorCode
      ? (await this.ambassadors.attributionFor(input.ambassadorCode, userId, course, input.couponCode)) ?? undefined : undefined;
    const policy = await this.checkouts.policy();
    const expiresAt = policy.sendLinkExpiry ? new Date(Date.now() + policy.ttlMs) : null;
    const created = await this.studentWallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`;
      await lockCourseCheckout(tx, userId, course.id);
      const existing = await tx.studentWalletOrder.findUnique({ where: { idempotencyKey } });
      if (existing) return { replay: existing };
      const currentCourse = await tx.course.findUnique({ where: { id: course.id } });
      if (!currentCourse || currentCourse.deletedAt || String(currentCourse.price) !== String(course.price)) throw new ConflictException('CHECKOUT_CHANGED');
      const [enrollment, outstanding] = await Promise.all([
        tx.enrollment.findUnique({ where: { studentId_courseId: { studentId: userId, courseId: course.id } } }),
        tx.payment.findFirst({
          where: { userId, courseId: course.id, type: 'ONE_TIME', OR: [
            { status: 'PAID' },
            { checkoutClosedAt: null, status: { in: ['PENDING', 'FAILED'] } },
          ] },
          orderBy: [{ checkoutKey: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true },
        }),
      ]);
      // Never replace an unresolved external link with wallet funding: it may still settle.
      if (outstanding) throw new ConflictException({ message: 'CHECKOUT_ALREADY_EXISTS', paymentId: outstanding.id });
      if (isActiveEnrollment(enrollment)) throw new ConflictException('CHECKOUT_ALREADY_ENROLLED');
      if (enrollment) throw new ConflictException('CHECKOUT_ALREADY_EXISTS');
      if (currentCourse.kind === "BOOTCAMP" && currentCourse.seats != null) {
        await lockBootcampCapacity(tx, course.id);
        await assertBootcampCapacity(tx, course.id, 1, new Date(), userId);
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1293, 1)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet:${userId}`}, 0))`;
      const flags = await this.studentWallet!.capabilities(userId, tx);
      if (!flags.visible || !flags.spendEnabled) throw new ForbiddenException('WALLET_SPEND_DISABLED');
      const buyer = await tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: { status: true, studentVerifiedAt: true, studentVerifiedUntil: true } });
      if (buyer?.status !== 'ACTIVE') throw new ForbiddenException('WALLET_OWNER_INACTIVE');
      const wallet = await tx.studentWallet.findUnique({ where: { userId }, select: { id: true, status: true } });
      if (wallet && wallet.status !== 'ACTIVE') throw new ConflictException('WALLET_FROZEN');
      const settingRows = await tx.setting.findMany({ where: { key: { in: ['finance.studentDiscountPct', 'finance.mentorSharePct'] } } });
      const pricingSettings = new Map(settingRows.map(row => [row.key, row.value]));
      const discountResult = SETTINGS_CATALOG['finance.studentDiscountPct'].schema.safeParse(pricingSettings.get('finance.studentDiscountPct'));
      const shareResult = SETTINGS_CATALOG['finance.mentorSharePct'].schema.safeParse(pricingSettings.get('finance.mentorSharePct'));
      const cut = studentCut(Number(currentCourse.price), isStudentActive(buyer, new Date())
        ? discountResult.success ? discountResult.data : SETTINGS_CATALOG['finance.studentDiscountPct'].default : 0);
      const mentorSharePct = currentCourse.mentorId ? shareResult.success ? shareResult.data : SETTINGS_CATALOG['finance.mentorSharePct'].default : null;
      const applied = input.couponCode ? await this.coupons.reserveInTransaction(tx, input.couponCode, userId,
        { kind: 'course', courseId: course.id, amount: cut.afterStudent, listAmount: cut.listPrice }) : null;
      const breakdown = finalize(cut, applied?.discount ?? 0);
      const totalMinor = decimalSarToMinor(String(breakdown.total));
      if (!totalMinor || totalMinor.toString() !== input.expectedTotalMinor) throw new ConflictException('CHECKOUT_CHANGED');
      const now = new Date();
      const available = wallet ? await tx.studentWalletLot.aggregate({ where: { walletId: wallet.id,
        availableMinor: { gt: 0n }, availableAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      }, _sum: { availableMinor: true } }) : null;
      const availableMinor = available?._sum.availableMinor ?? 0n;
      if (!availableMinor) throw new ConflictException('INSUFFICIENT_AVAILABLE_BALANCE');
      if (availableMinor < totalMinor && !this.canSplitWalletPayment(flags)) throw new ForbiddenException('MIXED_WALLET_DISABLED');
      const split = splitFunding(totalMinor, availableMinor, true, decimalSarToMinor(String(this.provider.minAmount)));
      if (!split.walletMinor) throw new ConflictException('WALLET_EXTERNAL_BELOW_GATEWAY_MINIMUM');
      if (input.expectedWalletMinor !== undefined && input.expectedWalletMinor !== split.walletMinor.toString()) {
        throw new ConflictException('WALLET_FUNDING_CHANGED');
      }
      const externalAmount = Number(minorToDecimalSar(split.externalMinor));
      const orderId = randomUUID();
      const payment = await tx.payment.create({ data: {
        userId, courseId: course.id, type: 'ONE_TIME', status: 'PENDING',
        provider: split.externalMinor ? this.provider.name : 'WALLET', amount: minorToDecimalSar(split.externalMinor), currency: DEFAULT_CURRENCY,
        ambassadorCode, description: `شراء معسكر: ${course.title}`, metadata: { studentWalletOrderId: orderId,
          ...(await this.cashbackSnapshot(tx, userId, course.id, split.externalMinor)) },
        ...this.discountColumns(breakdown, applied?.coupon.id), earningMentorId: currentCourse.mentorId,
        mentorSharePctSnapshot: mentorSharePct,
        // على النقد المدفوع وحده: جزء المحفظة رصيد تموّله المنصة لا مال وصلها.
        mentorShareAmount: mentorShareOnCash(split.externalMinor, mentorSharePct === null ? null : Number(mentorSharePct)),
        checkoutKey: `course:${userId}:${course.id}`, checkoutExpiresAt: split.externalMinor ? expiresAt : null,
      } });
      const order = await tx.studentWalletOrder.create({ data: {
        id: orderId, userId, courseId: course.id, paymentId: payment.id, totalMinor, ...split,
        idempotencyKey, snapshot: { requestFingerprint: fingerprint, title: course.title, pricing: breakdown },
      } });
      if (split.externalMinor) return { payment, order, externalAmount };
      await this.studentWallet!.spend({ userId, amountMinor: split.walletMinor, businessKey: `order:${order.id}:spend`, sourceId: order.id, reason: `شراء معسكر: ${course.title}` }, tx);
      await tx.studentWalletOrder.update({ where: { id: order.id }, data: { status: 'FUNDED' } });
      const funded = await tx.payment.update({ where: { id: payment.id }, data: { status: 'PAID', paidAt: new Date(), checkoutKey: null, settlementPending: true, settlementRetryAt: new Date() } });
      return { payment: funded, order, externalAmount: 0 };
    }, undefined, userId);
    if ('replay' in created && created.replay) return this.walletCheckoutReplay(created.replay, fingerprint);
    const { payment, order, externalAmount } = created;
    if (!payment || !order) throw new ConflictException('PAYMENT_UNDER_REVIEW');
    if (!externalAmount) {
      const settled = await this.settlePayment(payment, true);
      return { payment: settled, paymentUrl: this.resultUrl(settled) };
    }
    // Keep the same order if the provider's response is lost.
    const result = await this.openGateway(payment, { amount: externalAmount, currency: DEFAULT_CURRENCY,
      description: payment.description!, callbackUrl: this.callbackUrl(payment.id), metadata: { paymentId: payment.id },
      productRef: { kind: 'course', id: course.id, name: course.title }, expiresAt: expiresAt ?? undefined }, this.provider);
    const linked = await this.prisma.payment.update({ where: { id: payment.id }, data: { moyasarPaymentId: result.providerPaymentId, checkoutUrl: result.paymentUrl } });
    return { payment: linked, paymentUrl: result.paymentUrl };
  }

  private async walletCheckoutReplay(order: { paymentId: string | null; snapshot: unknown }, fingerprint: string): Promise<{ payment: Payment; paymentUrl: string }> {
    if ((order.snapshot as Record<string, unknown>).requestFingerprint !== fingerprint) throw new ConflictException('IDEMPOTENCY_CONFLICT');
    const payment = order.paymentId ? await this.prisma.payment.findUnique({ where: { id: order.paymentId } }) : null;
    if (!payment) throw new ConflictException('PAYMENT_UNDER_REVIEW');
    if (payment.status === 'PAID' || payment.status === 'REFUNDED' ||
        (payment.metadata as Record<string, unknown> | null)?.walletFundingRefundAt) {
      const settled = payment.status === 'PAID' && payment.settlementPending ? await this.settlePayment(payment, true) : payment;
      return { payment: settled, paymentUrl: this.resultUrl(settled) };
    }
    if (payment.checkoutUrl && !payment.checkoutClosedAt && !payment.checkoutSupersededAt &&
        !payment.linkDeactivatedAt && !payment.linkDeactivationError && !payment.settlementPending &&
        (!payment.checkoutExpiresAt || payment.checkoutExpiresAt.getTime() > Date.now())) {
      return { payment, paymentUrl: payment.checkoutUrl };
    }
    throw new ConflictException({ message: 'PAYMENT_UNDER_REVIEW', paymentId: payment.id });
  }

  /** Sale value includes wallet funding; Payment.amount always remains external cash. */
  private async saleAmount(payment: Payment): Promise<number> {
    const meta = payment.metadata as Record<string, unknown> | null;
    if (typeof meta?.studentWalletOrderId !== 'string') return Number(payment.amount);
    const order = await this.prisma.studentWalletOrder.findUnique({ where: { paymentId: payment.id } });
    if (!order) throw new ConflictException('WALLET_ORDER_MISSING');
    return Number(minorToDecimalSar(order.totalMinor));
  }

  /**
   * يحلّ سياسة الكاش باك لطالب ومعسكر ومبلغ نقدي مؤهَّل. مصدر واحد للعرض في
   * التسعيرة وللّقطة المجمَّدة عند الشراء، فلا يختلف ما وُعد به الطالب عمّا يُمنح.
   * يعيد `null` حين لا كاش باك لهذا الحساب أو لهذا المبلغ.
   */
  private async resolveCashback(client: Prisma.TransactionClient, userId: string, courseId: string, externalMinor: bigint) {
    if (!this.studentWallet) return null;
    const flags = await this.studentWallet.capabilities(userId, client);
    if (!flags.cashbackEnabled || !flags.creditsEnabled || externalMinor === 0n) return null;
    const rows = await client.setting.findMany({ where: { key: { in: [...CASHBACK_RULE_KEYS] } } });
    const values = readCashbackRuleValues(rows);
    const snapshot = snapshotCashback(cashbackPolicyFor(values, courseId, new Date()), externalMinor);
    return { snapshot, delayDays: values['studentWallet.cashbackDelayDays'] };
  }

  /** Settings values and their hash are frozen with the purchase, never with the webhook. */
  private async cashbackSnapshot(tx: Prisma.TransactionClient, userId: string, courseId: string, externalMinor: bigint): Promise<Record<string, Prisma.InputJsonValue>> {
    if (!this.studentWallet) return {};
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1293, 1)`;
    const resolved = await this.resolveCashback(tx, userId, courseId, externalMinor);
    if (!resolved) return {};
    const course = await tx.course.findUnique({ where: { id: courseId }, select: { kind: true, deliveryMode: true, startsAt: true } });
    return { cashback: { ...resolved.snapshot, delayDays: resolved.delayDays,
      refundNotBefore: course?.kind === 'BOOTCAMP' && course.deliveryMode === 'LIVE' ? course.startsAt?.toISOString() ?? null : null } };
  }

  /** ما سيراه الطالب قبل الدفع: نسبة المكافأة ومقدارها المتوقع. `null` إن لم يكن له كاش باك. */
  private async cashbackOffer(userId: string, courseId: string, externalMinor: bigint) {
    const resolved = await this.resolveCashback(this.prisma, userId, courseId, externalMinor);
    if (!resolved || resolved.snapshot.rateBps === 0 || resolved.snapshot.awardMinor === '0') return null;
    return { rateBps: resolved.snapshot.rateBps, awardMinor: resolved.snapshot.awardMinor, capMinor: resolved.snapshot.capMinor, delayDays: resolved.delayDays };
  }

  /** بدء اشتراك (شهري/سنوي) مع كود سفير وكوبون اختياريين */
  async createSubscriptionPayment(
    userId: string,
    input: CreateSubscriptionInput,
  ): Promise<{ payment: Payment; paymentUrl: string }> {
    // اشتراك نشط قائم: دفعة ثانية تعني اشتراكين متوازيين على نفس الحساب
    // ودفعتين مقابل وصول واحد. التجديد يتم من البوابة لا بشراء جديد.
    if (await this.subscriptions.hasActiveSubscription(userId)) {
      throw new BadRequestException("لديك اشتراك نشط بالفعل");
    }

    const [listPrice, planName, studentPct] = await Promise.all([
      this.pricing.planPrice(input.plan),
      this.pricing.planName(input.plan),
      this.pricing.studentDiscountPct(userId),
    ]);

    // نفس ترتيب شراء الدورة. خامل عملياً اليوم لأن بيع الاشتراك موقوف في
    // `paySubscription`، لكن تركه بلا خصم كان سيعني عودةً صامتة للسعر الكامل
    // يوم يُعاد فتح البيع — وهو بالضبط نوع الفرق الذي لا يلاحظه أحد.
    const cut = studentCut(listPrice, studentPct);

    // ربط السفير إن وُجد كود صالح
    // السفير لا يُحيل نفسه، وشراء بكود السفير الشخصي لا يُنسب لأي سفير.
    const referrer = input.ambassadorCode
      ? await this.ambassadors.findByCode(input.ambassadorCode)
      : null;
    const ambassador =
      referrer &&
      referrer.userId !== userId &&
      !(await this.ambassadors.isPersonalDiscountCode(input.couponCode))
        ? referrer
        : null;

    const payment = await this.createReservedCheckout(
      input.couponCode,
      userId,
      { kind: "subscription", amount: cut.afterStudent, listAmount: cut.listPrice },
      async (tx, applied) => {
        const breakdown = finalize(cut, applied?.discountAmount ?? 0);
        const amount = breakdown.total;
        const subscription = await this.subscriptions.createPending(
          {
            userId,
            plan: input.plan,
            amount,
            ambassadorId: ambassador?.id,
            ambassadorCode: ambassador ? input.ambassadorCode : undefined,
          },
          tx,
        );

        return tx.payment.create({
          data: {
            userId,
            type: "SUBSCRIPTION",
            status: "PENDING",
            provider: this.provider.name,
            amount,
            currency: DEFAULT_CURRENCY,
            subscriptionId: subscription.id,
            ambassadorCode: ambassador ? input.ambassadorCode : undefined,
            description: planName,
            metadata: { gateway: this.provider.name },
            ...this.discountColumns(breakdown, applied?.couponId),
          },
        });
      },
    );
    const amount = Number(payment.amount);

    if (this.belowGatewayFloor(amount)) {
      return this.settleFreeCheckout(payment);
    }

    const { providerPaymentId, paymentUrl } = await this.openGateway(payment, {
      amount,
      currency: DEFAULT_CURRENCY,
      description: payment.description ?? "ETRA subscription",
      callbackUrl: this.callbackUrl(payment.id),
      metadata: { paymentId: payment.id },
      productRef: {
        kind: "subscription",
        id: input.plan,
        name: payment.description ?? planName,
      },
    });

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { moyasarPaymentId: providerPaymentId },
    });
    return { payment: updated, paymentUrl };
  }

  /**
   * دفعة لمنتج يملكه معالج مسجّل (`PaymentProductRegistry`) — الإرشاد أولاً.
   *
   * لا كوبونات ولا خصم طالب ولا تابي هنا: المنتج يحدّد سعره، والبوابة
   * الأساسية وحدها. `link` يُنادى بعد إنشاء الصفّ وقبل فتح البوابة ليربط
   * المنتجُ دفعته (في جدوله لا في `payments`) — ففشله لا يترك عميلاً دفع
   * لشيء لا سجلّ له، وتُعلَّم الدفعة `FAILED`.
   */
  async createProductPayment(
    userId: string,
    input: {
      kind: "guidance_package";
      productId: string;
      name: string;
      amount: number;
      description: string;
      returnPath: string;
      link: (payment: Payment) => Promise<void>;
    },
  ): Promise<{ payment: Payment; paymentUrl: string }> {
    if (!this.products?.has(input.kind)) {
      throw new Error(`لا معالج مسجّل لمنتج الدفع «${input.kind}»`);
    }
    if (!isSafeReturnPath(input.returnPath)) {
      throw new Error(`مسار عودة غير آمن: ${input.returnPath}`);
    }
    const gateway = this.provider;
    // الرابط ينتهي لدى البوابة كرابط المعسكر (P-01): لا يُدفع بسعر باقةٍ تغيّر.
    const { ttlMs, sendLinkExpiry } = await this.checkouts.policy();
    const expiresAt = sendLinkExpiry ? new Date(Date.now() + ttlMs) : null;
    const payment = await this.prisma.payment.create({
      data: {
        userId,
        type: "ONE_TIME",
        status: "PENDING",
        provider: gateway.name,
        amount: input.amount,
        currency: DEFAULT_CURRENCY,
        description: input.description,
        checkoutExpiresAt: expiresAt,
        originalAmount: input.amount,
        metadata: {
          gateway: gateway.name,
          product: input.kind,
          productId: input.productId,
          returnPath: input.returnPath,
        },
      },
    });
    try {
      await input.link(payment);
    } catch (error) {
      await this.prisma.payment
        .update({ where: { id: payment.id }, data: { status: "FAILED" } })
        .catch(() => undefined);
      throw error;
    }

    if (this.belowGatewayFloor(input.amount, gateway)) {
      return this.settleFreeCheckout(payment);
    }

    const { providerPaymentId, paymentUrl } = await this.openGateway(
      payment,
      {
        amount: input.amount,
        currency: DEFAULT_CURRENCY,
        description: input.description,
        callbackUrl: this.callbackUrl(payment.id, input.returnPath),
        metadata: { paymentId: payment.id },
        productRef: { kind: input.kind, id: input.productId, name: input.name },
        expiresAt: expiresAt ?? undefined,
      },
      gateway,
    );
    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { moyasarPaymentId: providerPaymentId },
    });
    return { payment: updated, paymentUrl };
  }

  /**
   * هل سقط المستحقّ تحت أقلّ ما تقبله البوابة؟
   *
   * ### الحادثة
   *
   * معسكر سعره ريال واحد وكوبون ٥٠٪ ⇒ ٠٫٥٠ ﷼. أرسلناها إلى StreamPay فردّت
   * `422 «Value error, greater than or equal to 1»`، فصار الردّ عندنا ٥٠٠
   * و«Internal server error» في وجه العميل. الصفر وحده كان مُعالَجاً
   * (`amount === 0`)، وما بين الصفر والريال كان ثقباً.
   *
   * ### ولماذا يُسوَّى مجاناً لا يُرفض
   *
   * الرفض يعني عميلاً معه كوبون صالح ولا يستطيع الشراء — عيبٌ يراه ولا يفهمه.
   * وما دون الريال أقلّ من رسم أي عملية أصلاً، فتحصيله لا يُغطّي كلفته.
   */
  private belowGatewayFloor(
    amount: number,
    gateway: IPaymentProvider = this.provider,
  ): boolean {
    return amount < gateway.minAmount;
  }

  /** An already reserved order: never open a second gateway link for this payment. */
  async openBootcampSeatCheckout(payment: Payment, courseId: string, quantity: number) {
    if (payment.provider !== this.provider.name || !payment.checkoutExpiresAt) {
      throw new BadRequestException("بوابة شراء المقاعد غير متاحة.");
    }
    const amount = Number(payment.amount);
    if (this.belowGatewayFloor(amount)) throw new BadRequestException("المبلغ أقل من حد بوابة الدفع.");
    const { providerPaymentId, paymentUrl } = await this.openGateway(payment, {
      amount,
      currency: DEFAULT_CURRENCY,
      description: payment.description ?? "ETRA seat order",
      callbackUrl: this.callbackUrl(payment.id, "/student/seat-orders"),
      metadata: { paymentId: payment.id },
      productRef: { kind: "bootcamp_seats", id: courseId, name: `مقاعد إترا × ${quantity} — ${payment.description ?? ""}`.slice(0, 140) },
      expiresAt: payment.checkoutExpiresAt,
    });
    return this.prisma.payment.update({
      where: { id: payment.id },
      data: { moyasarPaymentId: providerPaymentId, checkoutUrl: paymentUrl },
    });
  }

  /**
   * فتح صفحة الدفع لدى البوابة، وترجمة فشلها إلى ما يُفهم.
   *
   * ### أمران يعالجهما هذا الغلاف
   *
   * ١. **الدفعة اليتيمة:** السجلّ يُنشأ قبل نداء البوابة، فكل رفض كان يترك صفّ
   *    `PENDING` لا يكتمل أبداً ولا يفشل — يُفسد إحصاءات اللوحة ويوهم بسلال
   *    معلّقة لا وجود لها. تُعلَّم `FAILED` هنا.
   * ٢. **الرسالة:** خطأ البوابة كان يخرج ٥٠٠ «Internal server error» أجرد.
   *    السبب الحقيقي يبقى في السجلّ للمشغّل، والعميل يُطمأن أن ماله لم يُمسّ.
   */
  private async openGateway(
    payment: Payment,
    params: CreatePaymentParams,
    gateway: IPaymentProvider = this.provider,
  ): Promise<CreatePaymentResult> {
    try {
      /*
       * الطبقة الأخيرة لأهلية الوسيلة، بالمبلغ المُرسل حرفياً. هذا المنفذ
       * الوحيد لكل جلسة لدى أي بوابة (يحرسه `payment-eligibility.architecture.spec.ts`)،
       * فمسار شراء يُضاف لاحقاً ويوجَّه إلى تابي يخضع للقاعدة دون أن يعرفها.
       * الرفض «رفض تجاري» لا عطل: الدفعة `FAILED` بلا حجز كوبون، و٤٢٢ برسالته.
       */
      const allowed = await this.methodEligibility.evaluateForProvider(gateway.name, params.amount);
      if (!allowed.eligible) throw new PaymentMethodIneligibleError(allowed);
      return await gateway.createPayment(params);
    } catch (error) {
      await this.prisma.payment
        .update({
          where: { id: payment.id },
          data: {
            status: "FAILED",
            // لا رابط أُعطي للمشتري، فلا عملية مفتوحة تُعاد له. الحجز (إن
            // كان الطلب ملتبساً) يبقى بـ`couponHoldActive` حتى تنتهي صلاحيته.
            checkoutKey: null,
            ...(paymentProductKind(payment) === "bootcamp_seats" && error instanceof GatewayRequestRejectedError
              ? { checkoutClosedAt: new Date() } : {}),
            ...(payment.couponId &&
            !(error instanceof GatewayDeclinedError) &&
            !(error instanceof GatewayRequestRejectedError)
              ? {
                  metadata: {
                    ...((payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
                    couponHoldActive: true,
                  },
                }
              : {}),
          },
        })
        .catch((updateError: unknown) => {
          this.logger.error(
            `وتعذّر كذلك تعليم الدفعة ${payment.id} فاشلة: ${String(updateError)}`,
          );
        });
      /*
       * رفضُ تابي نتيجة لا عطل (قائمة اعتمادهم): رسالتهم المعتمدة للعميل،
       * و٤٢٢ لا ٥٠٢ — الطلب سليم والمشتري غير مؤهَّل له، ولا تنبيه.
       */
      // الردّ نفسه الذي ترسله معاملة الشراء: رمز ثابت ورسالة بالحدّ الفعلي.
      if (error instanceof PaymentMethodIneligibleError) {
        this.logger.log(`${gateway.name}: الدفعة ${payment.id} خارج حدود الوسيلة (${error.reason})`);
        throw ineligibleException(error.eligibility);
      }
      if (error instanceof GatewayDeclinedError) {
        this.logger.log(
          `${gateway.name} رفض الدفعة ${payment.id} (${error.reason})`,
        );
        throw new UnprocessableEntityException(error.customerMessage);
      }
      this.logger.error(
        `تعذّر فتح صفحة الدفع للدفعة ${payment.id} لدى ${gateway.name}: ${String(error)}`,
      );
      throw new BadGatewayException(
        "تعذّر فتح صفحة الدفع الآن ولم يُخصم منك شيء — حاول بعد قليل أو راسل الدعم.",
      );
    }
  }

  /**
   * شراء لا يمرّ بالبوابة — خصمٌ غطّى المبلغ كاملاً، أو مستحقٌّ دون حدّها
   * الأدنى. نسوّيه محلياً بنفس مسار الدفع المعتاد (تسجيل/تفعيل اشتراك +
   * فاتورة + إشعار) ونعيد رابط صفحة النتيجة مباشرة.
   */
  private async settleFreeCheckout(
    payment: Payment,
  ): Promise<{ payment: Payment; paymentUrl: string }> {
    const settled = await this.paymentLock.run(payment.id, async () => {
      const current = await this.prisma.payment.findUnique({
        where: { id: payment.id },
      });
      if (!current) throw new NotFoundException("الدفعة غير موجودة");
      if (current.status !== "PENDING")
        return this.settlePaymentLocked(current, true);
      // Access is waived, but no cash was collected. Preserve the quoted
      // remainder separately so revenue and commissions use the actual zero.
      const waived = await this.prisma.payment.update({
        where: { id: current.id },
        data: {
          amount: 0,
          originalAmount: current.originalAmount ?? current.amount,
          mentorShareAmount: current.mentorShareAmount === null ? null : 0,
          metadata: {
            ...((current.metadata ?? {}) as Record<
              string,
              Prisma.InputJsonValue
            >),
            gatewayWaived: true,
            waivedAmount: Number(current.amount),
          },
        },
      });
      return this.settlePaymentLocked(waived, true);
    });
    return { payment: settled, paymentUrl: this.resultUrl(settled) };
  }

  /** معالجة webhook الدفع (idempotent) — يتحقق من التوقيع عبر الموفّر */
  async handleWebhook(
    rawBody: string,
    signature?: string,
    /** بوابة المسار الذي وصل عليه الحدث؛ غيابه = البوابة الأساسية */
    gatewayName?: PaymentProviderName,
  ): Promise<void> {
    const gateway = gatewayName
      ? this.gateways?.forProvider(gatewayName)
      : this.provider;
    // بوابة مطفأة لا تُصدَّق أحداثها — ولا تُمرَّر لبوابة أخرى.
    if (!gateway) throw new NotFoundException();

    const verified = await gateway.verifyWebhook(rawBody, signature);

    // إلغاء الاشتراك من طرف البوابة لا يرتبط بدفعة
    if (verified.eventType === "SUBSCRIPTION_CANCELED") {
      await this.cancelSubscriptionFromWebhook(verified);
      return;
    }

    const found = await this.findPaymentForWebhook(verified);
    /*
     * حدث بوابة ثانوية (تابي) لا يُطبَّق إلا على دفعة من البوابة نفسها: مرجعٌ
     * يشير إلى دفعة بطاقة لا يصدر عن تابي أصلاً، فيُعامل كمجهول.
     */
    const payment =
      found && gatewayName && found.provider !== gateway.name ? null : found;
    if (found && !payment) {
      this.logger.error(
        `⚠️ حدث ${gateway.name} يشير إلى الدفعة ${found.id} وبوابتها ${found.provider} — تُجوهل`,
      );
    }
    if (!payment) {
      /*
       * تابي تُرسل الحدث لحظة الدفع، وقد يسبق حفظنا للدفعة. ردٌّ ناجح هنا
       * يُسقط الحدث للأبد؛ و٤٠٤ يجعلها تعيد المحاولة (توثيقهم صراحةً).
       * StreamPay باقٍ على سلوكه: إشعار الأدمن وردّ ناجح.
       */
      if (gateway.name === "TABBY") {
        this.logger.warn(
          `webhook تابي بلا دفعة مطابقة بعد (${verified.providerPaymentId}) — ستعيد تابي المحاولة`,
        );
        throw new NotFoundException();
      }
      await this.reportOrphanWebhook(verified);
      return;
    }

    await this.paymentLock.run(payment.id, async () => {
      const current = await this.prisma.payment.findUnique({
        where: { id: payment.id },
      });
      if (!current) throw new NotFoundException("الدفعة غير موجودة");
      await this.handleVerifiedPayment(current, verified, gateway);
    });
  }

  private async handleVerifiedPayment(
    payment: Payment,
    verified: VerifiedWebhook,
    gateway: IPaymentProvider = this.provider,
  ): Promise<void> {
    if (payment.status === "REFUNDED" && verified.status !== "refunded") return;
    const paymentMetadata = (payment.metadata ?? {}) as Record<string, unknown>;
    const isSeatPack = paymentProductKind(payment) === "bootcamp_seats";
    if (isSeatPack && (verified.status === "paid" || verified.status === "refunded" || verified.eventType === "PAYMENT_PARTIALLY_REFUNDED")) {
      if (gateway.name !== payment.provider) return;
      // A product reference by itself is not financial evidence. The provider
      // link must match ours; for refunds a previously verified charge also binds it.
      if (!payment.moyasarPaymentId) throw new ServiceUnavailableException("لم يكتمل ربط رابط دفع المقاعد بعد.");
      const matchesLink = (verified.providerLinkId ?? verified.providerPaymentId) === payment.moyasarPaymentId;
      const chargeId = verified.verifiedPaymentId ?? verified.providerPaymentId;
      const matchesCharge = typeof paymentMetadata.verifiedProviderPaymentId === "string" &&
        chargeId === paymentMetadata.verifiedProviderPaymentId;
      if (!matchesLink && !(verified.status !== "paid" && matchesCharge)) return;
      if (verified.status === "refunded" && await this.amountMismatch(payment, verified)) return;
    }
    if (payment.status === "REFUNDED" &&
        (paymentMetadata.refundedBeforeSettlementAt || (paymentMetadata.lateRefund as { state?: string } | undefined)?.state === "CONFIRMED")) return;
    /*
     * البوابات التي نقرأ منها الحالة بمعرّف دفعتها (تابي): الحدث يجب أن يخصّ
     * **المعرّف المحفوظ** على دفعتنا — لا مرجعاً يشير إليها فحسب. وإلا
     * حُصّلت دفعة وسُوّيت أخرى.
     */
    if (
      gateway.fetchPayment &&
      (await this.identityMismatch(payment, verified))
    ) {
      return;
    }

    if (verified.status === "refunded") {
      if (paymentMetadata.walletFundingRefundAt) {
        await this.retryWalletFundingRefund(payment);
        return;
      }
      // A refund can overtake the success event: StreamPay retries a failed success
      // delivery for hours, while a dashboard refund notifies at once.
      if (payment.status !== "PAID" && payment.status !== "REFUNDED") {
        await this.refundedBeforeSettlement(payment, verified);
        return;
      }
      const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
      if (metadata.studentWalletOrderId || metadata.cashback) await this.prisma.payment.update({ where: { id: payment.id }, data: {
        status: 'REFUNDED', refundedAt: payment.refundedAt ?? new Date(), settlementPending: true, settlementRetryAt: new Date(),
      } });
      await this.refundPaymentLocked(payment);
      return;
    }

    if (verified.status === "authorized") {
      await this.captureAuthorized(payment, verified, gateway);
      return;
    }

    if (await this.tryRecordRenewal(payment, verified)) return;

    /*
     * `pending` ليس فشلاً — وكان يُعامَل فشلاً.
     *
     * المزوّد يصنّف كل حدث خارج `PAID_EVENTS`/`FAILED_EVENTS` بـ`pending`،
     * وStreamPay ترسل أحداثاً وسيطة (إنشاء فاتورة، دفع قيد المعالجة) قبل
     * `PAYMENT_SUCCEEDED`. فكان `status === 'paid'` يُقيَّم `false` فتُقلب
     * الدفعة `FAILED` والعملية ما زالت جارية: صفحة العودة تتوقّف عن الاستطلاع
     * وتُعلن «تعذّر الدفع» للمشتري الذي دفع فعلاً، وتسقط الدفعة من تذكير
     * السلّة المتروكة الذي يفلتر `PENDING` وحدها.
     *
     * الحدث الحاسم سيصل بعده؛ فالصواب ألّا نلمس الدفعة الآن.
     */
    if (verified.eventType === "PAYMENT_PARTIALLY_REFUNDED") {
      await this.recordGatewayPartialRefund(payment, verified);
      return;
    }

    if (verified.status !== "paid" && verified.status !== "failed") {
      this.logger.log(
        `حدث وسيط للدفعة ${payment.id} (${verified.eventType ?? "بلا نوع"}) — تُركت كما هي`,
      );
      return;
    }

    /*
     * المبلغ المُحصَّل يجب أن يطابق المطلوب.
     *
     * التوقيع يثبت أن الحدث من البوابة، ولا يثبت أنه يخصّ **هذه** الدفعة
     * بمبلغها: حدث نجاح بمبلغ أقلّ (دفع جزئي، أو رابط دفع أعيد استعماله بمبلغ
     * آخر) كان يمنح الوصول كاملاً. والمقارنة بهامش قرش واحد لأن الطرفين
     * يمثّلان الريال بأنواع مختلفة (`Decimal` عندنا، عدد عشري لديهم).
     *
     * والمعاملة لا تُقلب `FAILED`: قد يكون الاختلاف خطأ تهيئة لا احتيالاً،
     * وقلبها فشلاً يمنع التسوية اليدوية. تُترك كما هي ويُبلَّغ الأدمن.
     */
    if (
      verified.status === "paid" &&
      (await this.amountMismatch(payment, verified))
    ) {
      return;
    }

    if (verified.status === "paid" && payment.type === "ONE_TIME" &&
        (!paymentMetadata.walletFundingRefundAt || !paymentMetadata.verifiedProviderPaymentId)) {
      const metadata = (payment.metadata ?? {}) as Record<
        string,
        Prisma.InputJsonValue
      >;
      if (
        metadata.providerPaymentId !== verified.providerPaymentId ||
        (verified.verifiedPaymentId &&
          metadata.verifiedProviderPaymentId !== verified.verifiedPaymentId) ||
        (verified.providerInvoiceId &&
          metadata.invoiceId !== verified.providerInvoiceId)
      ) {
        payment = await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            metadata: {
              ...metadata,
              providerPaymentId: verified.providerPaymentId,
              ...(verified.verifiedPaymentId
                ? { verifiedProviderPaymentId: verified.verifiedPaymentId }
                : {}),
              ...(verified.providerInvoiceId
                ? { invoiceId: verified.providerInvoiceId }
                : {}),
            },
          },
        });
      }
    }

    await this.settlePaymentLocked(payment, verified.status === "paid");
  }

  /**
   * Refund event for a payment we never settled. The provider says the money came
   * and went back, so a success event arriving later must not grant access: the row
   * becomes REFUNDED with nothing to undo. A wallet hold is kept for review — the
   * provider's refund is not proof that no other attempt on the link can settle.
   */
  private async refundedBeforeSettlement(payment: Payment, verified: VerifiedWebhook): Promise<void> {
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    const walletOrderId = typeof metadata.studentWalletOrderId === "string" ? metadata.studentWalletOrderId : null;
    const held = await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: payment.id }, data: {
        status: "REFUNDED", refundedAt: payment.refundedAt ?? new Date(), settlementPending: false,
        checkoutKey: null, checkoutClosedAt: payment.checkoutClosedAt ?? new Date(),
        metadata: { ...metadata, refundedBeforeSettlementAt: new Date().toISOString(),
          ...(verified.providerPaymentId ? { providerPaymentId: verified.providerPaymentId } : {}) },
      } });
      if (!walletOrderId) return false;
      const order = await tx.studentWalletOrder.findUnique({ where: { paymentId: payment.id } });
      if (!order || (order.status !== "PENDING" && order.status !== "RESERVED")) return false;
      await tx.studentWalletOrder.update({ where: { id: order.id }, data: {
        status: order.holdId ? "REFUND_REVIEW" : "LATE_PAYMENT_REFUNDED",
      } });
      return !!order.holdId;
    });
    this.logger.error(`⚠️ refund event before settlement for payment ${payment.id}`);
    await this.notifications.notifyAdmins({
      type: "PAYMENT", title: "استرداد وصل قبل تأكيد الدفع",
      message: `أعلنت البوابة استرداد الدفعة ${payment.id} قبل أن يصلنا نجاحها. لم يُمنح وصول ولن يُمنح.` +
        (held ? " حجز رصيد المحفظة باقٍ حتى المراجعة." : ""),
      dedupeKey: `payment:${payment.id}:refunded-before-settlement`, data: { paymentId: payment.id },
    }).catch(() => undefined);
  }

  /**
   * External payment succeeded for a wallet order whose share is no longer reserved
   * (released, under refund review, or missing). Which way to resolve it — refund the
   * cash, or re-fund the order — is a business decision, so nothing moves here. Recorded
   * once and escalated; returning normally stops webhook retries from looping.
   */
  private async walletSettlementReview(payment: Payment): Promise<void> {
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    if (!metadata.walletSettlementReviewAt) await this.prisma.payment.update({ where: { id: payment.id }, data: {
      metadata: { ...metadata, walletSettlementReviewAt: new Date().toISOString() },
    } });
    this.logger.error(`⚠️ external success for wallet payment ${payment.id} without a reserved wallet share`);
    await this.notifications.notifyAdmins({
      type: "PAYMENT", title: "دفع خارجي لطلب محفظة غير محجوز",
      message: `وصل نجاح الدفعة ${payment.id} وحصة المحفظة لم تعد محجوزة. لم يُمنح وصول. ` +
        "قرّر: استرداد المبلغ الخارجي أو إعادة تمويل الطلب.",
      dedupeKey: `payment:${payment.id}:wallet-settlement-review`, data: { paymentId: payment.id },
    }).catch(() => undefined);
  }

  /**
   * A partial refund made at the gateway (StreamPay dashboard). The event is only a trigger:
   * the cumulative refunded amount is read from the provider (`amount_refunded`), so a
   * duplicated, out-of-order or lost event cannot over- or under-count. The sync-needed flag
   * is durable first and freezes cashback maturity until the read succeeds.
   *
   * Approved policy (architecture.md): cashback follows the refunded share cumulatively.
   * Access and the invoice are a commercial decision not yet taken: unchanged, escalated.
   */
  private async recordGatewayPartialRefund(payment: Payment, _verified: VerifiedWebhook): Promise<void> {
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    await this.prisma.payment.update({ where: { id: payment.id }, data: {
      metadata: { ...metadata, gatewayPartialRefundAt: metadata.gatewayPartialRefundAt ?? new Date().toISOString(),
        gatewayRefundSyncNeededAt: new Date().toISOString() },
    } });
    await this.syncGatewayRefundLocked(payment.id);
  }

  /** Must run under the payment lock. Never throws for provider trouble: the flag stays and a job retries. */
  private async syncGatewayRefundLocked(paymentId: string): Promise<"SYNCED" | "UNCHANGED" | "FULL" | "FAILED"> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return "FAILED";
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    const fail = async (detail: string) => {
      this.logger.error(`⚠️ gateway refund sync failed for ${payment.id}: ${detail}`);
      await this.notifications.notifyAdmins({
        type: "PAYMENT", title: "تعذّرت مزامنة استرداد جزئي",
        message: `استرداد جزئي على الدفعة ${payment.id} لم تُقرأ قيمته من البوابة (${detail}). المكافأة المرتبطة مجمّدة حتى المزامنة.`,
        dedupeKey: `payment:${payment.id}:gateway-refund-sync-failed`, data: { paymentId: payment.id },
      }).catch(() => undefined);
      return "FAILED" as const;
    };
    if (payment.status !== "PAID") return payment.status === "REFUNDED" ? "FULL" : fail(`status ${payment.status}`);
    const gateway = this.providerFor(payment);
    const guidanceIntent = metadata.guidanceRefundIntent as { state?: string; providerPaymentId?: string } | undefined;
    const seatRefundInFlight = paymentProductKind(payment) === "bootcamp_seats" &&
      (metadata.walletRefundIntent as { state?: string } | undefined)?.state === "REQUESTED";
    const providerPaymentId = typeof metadata.verifiedProviderPaymentId === "string" ? metadata.verifiedProviderPaymentId
      : typeof guidanceIntent?.providerPaymentId === 'string' ? guidanceIntent.providerPaymentId : null;
    if (!gateway?.inspectPayment || !providerPaymentId) return fail("no verified provider payment id");
    let state: Awaited<ReturnType<NonNullable<IPaymentProvider["inspectPayment"]>>>;
    try { state = await gateway.inspectPayment(providerPaymentId); }
    catch (error) { return fail(`provider read failed: ${String(error).slice(0, 80)}`); }
    const external = decimalSarToMinor(payment.amount.toString());
    if (state.amountMinor !== external || state.refundedMinor === null) return fail("provider amount or refunded figure does not match");

    if (state.refundedMinor >= external) {
      // Cumulative refunds reached the whole payment: the full-refund path owns it.
      await this.handleVerifiedPayment(payment, {
        providerPaymentId, verifiedPaymentId: providerPaymentId, status: "refunded", amount: Number(payment.amount),
        metadata: {}, eventType: "GATEWAY_REFUND_SYNC", providerLinkId: payment.moyasarPaymentId ?? undefined,
      });
      return "FULL";
    }
    const processed = typeof metadata.gatewayRefundedMinor === "string" ? BigInt(metadata.gatewayRefundedMinor) : 0n;
    const { gatewayRefundSyncNeededAt: _cleared, ...rest } = metadata;
    if (state.refundedMinor <= processed) {
      // A sent guidance refund with no confirmed money movement remains pending.
      // Keep its durable flag so the next reconciliation observes it without resending.
      if ((guidanceIntent && guidanceIntent.state !== 'CONFIRMED') || seatRefundInFlight) return 'UNCHANGED';
      // Duplicate or out-of-order event: the cumulative figure we already applied covers it.
      await this.prisma.payment.update({ where: { id: payment.id }, data: { metadata: rest } });
      return "UNCHANGED";
    }
    if (this.studentWallet && metadata.cashback) await this.studentWallet.adjustCashbackForRefund({
      userId: payment.userId, sourceId: `payment:${payment.id}:cashback`, businessKey: `payment:${payment.id}:cashback:refund-sync`,
      cumulativeRefundedMinor: state.refundedMinor, reason: "استرداد جزئي لعملية الشراء الأصلية",
    });
    await this.prisma.payment.update({ where: { id: payment.id }, data: {
      metadata: { ...rest, gatewayRefundedMinor: state.refundedMinor.toString(), gatewayRefundSyncedAt: new Date().toISOString(),
        ...((guidanceIntent && guidanceIntent.state !== 'CONFIRMED') || seatRefundInFlight ? { gatewayRefundSyncNeededAt: metadata.gatewayRefundSyncNeededAt ?? new Date().toISOString() } : {}) },
    } });
    await this.notifications.notifyAdmins({
      type: "PAYMENT", title: "استرداد جزئي من لوحة البوابة",
      message: `استُرد ${minorToDecimalSar(state.refundedMinor)} ر.س تراكمياً من الدفعة ${payment.id}. سُوّيت مكافأة المحفظة بنسبته؛ ` +
        "الوصول والفاتورة بلا تغيير حتى يُعتمد قرار الاسترجاع الجزئي التجاري.",
      dedupeKey: `payment:${payment.id}:gateway-partial-refund:${state.refundedMinor}`, data: { paymentId: payment.id },
    }).catch(() => undefined);
    return "SYNCED";
  }

  /** Retries partial-refund syncs whose provider read failed. One worker database-wide. */
  @Cron("29 */10 * * * *", { name: "gateway-refund-sync" })
  async syncPendingGatewayRefunds(): Promise<number> {
    const run = await this.paymentLock.runSingleton("gateway-refund-sync", async () => {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM payments WHERE status = 'PAID' AND metadata ? 'gatewayRefundSyncNeededAt' ORDER BY "updatedAt" LIMIT 50`;
      let synced = 0;
      for (const row of rows) {
        const outcome = await this.paymentLock.run(row.id, () => this.syncGatewayRefundLocked(row.id)).catch(() => "FAILED" as const);
        if (outcome !== "FAILED") synced++;
      }
      return synced;
    });
    return run.skipped ? 0 : run.result;
  }

  /**
   * يُبلغ الأدمن ويعيد `true` إن لم يطابق المبلغ **أو العملة** الدفعة.
   * العملة تُقارَن حين تعلنها البوابة، والمبلغ يجب أن يطابق حصة البطاقة بدقة في طلب المحفظة.
   */
  private async amountMismatch(
    payment: Payment,
    verified: VerifiedWebhook,
  ): Promise<boolean> {
    const expected = Number(payment.amount);
    const currencyOk =
      !verified.currency ||
      verified.currency.toUpperCase() === payment.currency.toUpperCase();
    const walletOrder = (payment.metadata as Record<string, unknown> | null)?.studentWalletOrderId;
    const amountOk = walletOrder || paymentProductKind(payment) === "bootcamp_seats"
      ? verified.amount === expected : Math.abs(verified.amount - expected) <= 0.01;
    if (currencyOk && amountOk) return false;
    const got = `${verified.amount} ${verified.currency ?? payment.currency}`;
    const want = `${expected} ${payment.currency}`;
    this.logger.error(
      `⚠️ مبلغ غير مطابق للدفعة ${payment.id}: وصل ${got} والمطلوب ${want}`,
    );
    await this.notifications
      .notifyAdmins({
        type: "PAYMENT",
        title: "مبلغ محصَّل لا يطابق الدفعة",
        message:
          `الدفعة ${payment.id} مطلوبها ${want} ووصل عنها ${got}. ` +
          `لم يُمنح وصول ولم تُغيَّر حالتها — راجعها يدوياً.`,
      })
      .catch(() => undefined);
    return true;
  }

  /** المعرّف الذي أعلنته البوابة ليس المحفوظ على الدفعة ⇒ لا مال ولا وصول. */
  private async identityMismatch(
    payment: Payment,
    verified: VerifiedWebhook,
  ): Promise<boolean> {
    if (
      !payment.moyasarPaymentId ||
      payment.moyasarPaymentId === verified.providerPaymentId
    ) {
      return false;
    }
    this.logger.error(
      `⚠️ حدث دفعة بوابة ${verified.providerPaymentId} يشير إلى الدفعة ${payment.id} والمحفوظ عليها ${payment.moyasarPaymentId} — تُجوهل`,
    );
    await this.notifications
      .notifyAdmins({
        type: "PAYMENT",
        title: "حدث دفع لا يطابق معرّف الدفعة",
        message:
          `حدث من البوابة يشير إلى الدفعة ${payment.id} بمعرّف غير المحفوظ عليها. ` +
          `لم يُحصَّل شيء ولم يُمنح وصول — راجع لوحة البوابة.`,
      })
      .catch(() => undefined);
    return true;
  }

  /**
   * مالٌ محجوز (تابي `AUTHORIZED`): تحصيلٌ ثم تسوية — بهذا الترتيب.
   *
   * - **الحالات للأمام فقط**: حدث «محجوز» متأخّر عن دفعة سُوّيت يُتجاهل.
   * - **المبلغ أولاً**: لا يُحصَّل مبلغ لا يطابق الدفعة.
   * - **فشل التحصيل يُرمى**: لا وصول قبل مال مؤكَّد، والـwebhook يعود ٥xx
   *   فتعيد تابي الإرسال، والمهمة المجدولة تعيد المحاولة بالمفتاح نفسه
   *   (`capture-{id}`) فلا تحصيل مزدوج.
   */
  private async captureAuthorized(
    payment: Payment,
    verified: VerifiedWebhook,
    gateway: IPaymentProvider,
  ): Promise<void> {
    if (payment.status !== "PENDING") return;
    if (await this.amountMismatch(payment, verified)) return;
    if (!gateway.capture) {
      throw new Error(`${gateway.name} لا يدعم تأكيد التحصيل`);
    }

    // الحدث قد يسبق حفظ معرّف البوابة على الدفعة — يُكمَل هنا.
    let current = payment;
    if (!payment.moyasarPaymentId && verified.providerPaymentId) {
      current = await this.prisma.payment.update({
        where: { id: payment.id },
        data: { moyasarPaymentId: verified.providerPaymentId },
      });
    }

    await gateway.capture({
      providerPaymentId: current.moyasarPaymentId ?? verified.providerPaymentId,
      amount: Number(current.amount),
      referenceId: `capture-${current.id}`,
    });
    await this.settlePaymentLocked(current, true);
  }

  /**
   * استرداد يبدأه الأدمن من لوحة إترا.
   *
   * قبله كان الاسترداد يبدأ من لوحة البوابة وحدها، ويصل إلينا حدثاً — فسياسة
   * الاسترداد المعلنة في «الشروط» لم يكن لها زرّ ينفّذها.
   *
   * نسحب الوصول **فوراً** بعد قبول البوابة، ولا ننتظر `PAYMENT_REFUNDED`:
   * الحدث قد يكون غير مفعّل أصلاً في لوحة البوابة، فيبقى العميل مستفيداً من
   * المحتوى وقد استعاد ماله. ووصول الحدث لاحقاً لا يضرّ — `refundPayment`
   * يخرج فوراً إن كانت الدفعة مستردّة.
   */
  async refundByAdmin(
    paymentId: string,
    input: {
      reason: RefundReason;
      note?: string;
      override?: boolean;
      reverseReference?: string;
    },
    actorId: string,
    actorPermissions: Permission[] = [],
  ): Promise<{ status: string }> {
    // المالية تسترد داخل النافذة؛ والتجاوز يحتاج `finance:refund-override`
    // الذي لا يملكه إلا الأدمن. الفحص هنا لا في الديكوريتر: الديكوريتر يحرس
    // المسار كلّه، والمطلوب حراسة وسيطٍ في جسم الطلب.
    //
    // الافتراضي `[]` — فشلٌ مغلق: مُنادٍ لا يُصرّح بصلاحياته لا يُمنح التجاوز
    // ضمناً. ويسبق القفل والقراءة عمداً: رفضٌ مبكّر لا يحجز قفلاً.
    if (
      input.override &&
      !actorPermissions.includes(PERMISSIONS.FINANCE_REFUND_OVERRIDE)
    ) {
      throw new ForbiddenException('تجاوز ضوابط الاسترداد يتطلّب صلاحية إدارية');
    }
    return this.paymentLock.run(paymentId, () =>
      this.refundByAdminLocked(paymentId, input, actorId),
    );
  }

  private async refundByAdminLocked(
    paymentId: string,
    input: {
      reason: RefundReason;
      note?: string;
      override?: boolean;
      reverseReference?: string;
    },
    actorId: string,
  ): Promise<{ status: string }> {
    const { reason, note, override = false } = input;
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
    if (!payment) throw new NotFoundException("الدفعة غير موجودة");
    if (payment.status === "REFUNDED") {
      if (payment.settlementPending) await this.refundPaymentLocked(payment);
      return { status: "REFUNDED" };
    }
    if (payment.status !== "PAID") {
      throw new BadRequestException("لا تُستردّ إلا دفعة مدفوعة");
    }

    /*
     * التحويل البنكي لا معرّف بوابة له، فلا بوابة تُنادى: المال أُعيد في البنك
     * خارج المنصة، والمنصة تسجّل ما حدث لا تُحدثه. ولذلك يُلزَم بمرجع التحويل
     * العكسي — وإلّا صار في الدفتر استردادٌ لا ورقة بنكية تُطابَق به.
     *
     * وما عدا نداء البوابة، يمرّ على المسار نفسه: الضوابط والتجاوز وسحب
     * الوصول ودفتر التدقيق. مسارٌ موازٍ كان سيعني أن إصلاحاً في أحدهما يفوت
     * الآخر.
     */
    const isOffline = payment.provider === "OFFLINE";
    const isWallet = payment.provider === 'WALLET';
    const walletOrder = (payment.metadata as Record<string, unknown> | null)?.studentWalletOrderId
      ? await this.prisma.studentWalletOrder.findUnique({ where: { paymentId: payment.id } }) : null;
    const reverseReference = input.reverseReference?.trim();
    const gateway = isOffline || isWallet ? null : this.providerFor(payment);
    if (isOffline) {
      if (!reverseReference) {
        throw new BadRequestException(
          "استرداد التحويل البنكي يتطلّب رقم مرجع التحويل العكسي",
        );
      }
    } else if (isWallet) {
      if (!walletOrder || walletOrder.externalMinor !== 0n) throw new ConflictException('WALLET_FUNDING_MISMATCH');
    } else if (!payment.moyasarPaymentId) {
      throw new BadRequestException("الدفعة بلا معرّف لدى البوابة");
    } else if (!gateway) {
      throw new BadRequestException(
        `بوابة هذه الدفعة (${payment.provider}) غير مهيّأة — نفّذ الاسترداد من لوحة البوابة.`,
      );
    }

    const { seatOrder, ...gate } = await this.refundGate(payment);
    const seatClaimed = !!seatOrder && seatOrder.remaining < seatOrder.quantity;
    const blocked = gate.outsideWindow || gate.bootcampStarted || seatClaimed;
    if (seatClaimed && !override) {
      throw new ConflictException("استُلمت مقاعد من الطلب. الاسترداد الكامل يتطلّب مراجعة وتجاوزًا موثّقًا.");
    }

    /*
     * التجاوز يرفع الضابطين معاً (المهلة، وانطلاق المعسكر) لأن الحالة
     * الاستثنائية التي وُضع لها — إلغاء المعسكر من طرفنا — تقع غالباً بعد
     * انطلاقه، فرفع المهلة وحدها لا يكفيها.
     *
     * وثمنه ملاحظة إلزامية: تجاوزٌ بلا سبب مكتوب يترك في الدفتر سطراً يقول
     * «حدث» ولا يقول «لماذا»، وهو أسوأ من غياب الدفتر لأنه يوهم بالمساءلة.
     */
    if (override) {
      if (!note?.trim()) {
        throw new BadRequestException(
          "تجاوز ضوابط الاسترداد يتطلّب ملاحظة توضّح السبب.",
        );
      }
    } else if (gate.outsideWindow) {
      throw new BadRequestException(
        `انقضت مهلة الاسترداد (${REFUND_WINDOW_DAYS} أيام من السداد)` +
          (gate.daysSincePayment === null
            ? " — الدفعة بلا تاريخ سداد مسجَّل."
            : ` — مضى ${gate.daysSincePayment} يوماً.`),
      );
    } else if (gate.bootcampStarted) {
      await this.bootcamps.ensureRefundable(seatOrder?.courseId ?? payment.courseId);
    }

    if (gateway && paymentProductKind(payment) === 'guidance_package') {
      const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
      const outcome = await requestGuidanceProviderRefund({ prisma: this.prisma, payment, gateway, actorId, params: {
        providerPaymentId: payment.moyasarPaymentId!,
        verifiedPaymentId: typeof metadata.verifiedProviderPaymentId === 'string' ? metadata.verifiedProviderPaymentId : undefined,
        providerInvoiceId: typeof metadata.invoiceId === 'string' ? metadata.invoiceId : undefined,
        amount: Number(payment.amount), reason, note, referenceId: payment.id,
      } });
      if (outcome === 'PENDING') return { status: 'REFUND_PENDING' };
      const confirmed = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      await this.refundPaymentLocked(confirmed);
      await this.recordRefundAudit(confirmed, { actorId, reason, note, overridden: false, gate });
      return { status: 'REFUNDED' };
    }
    if (gateway) {
      const financialMetadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
      const walletAwareRefund = !!walletOrder || !!financialMetadata.cashback || !!seatOrder;
      const previousIntent = financialMetadata.walletRefundIntent as { state?: string } | undefined;
      if (walletAwareRefund && previousIntent && previousIntent.state !== 'CONFIRMED') throw new ConflictException('REFUND_UNDER_REVIEW');
      if (walletOrder) {
        if (walletOrder.status !== 'FUNDED' && walletOrder.status !== 'REFUND_CONFIRMED') throw new ConflictException('REFUND_UNDER_REVIEW');
        // Once sent, a network failure is ambiguous. Never send a second mixed refund blindly.
        if (walletOrder.status !== 'REFUND_CONFIRMED') await this.prisma.studentWalletOrder.update({ where: { id: walletOrder.id }, data: { status: 'REFUND_REQUESTED' } });
      }
      if (walletAwareRefund && previousIntent?.state !== 'CONFIRMED') await this.prisma.payment.update({ where: { id: payment.id }, data: {
        metadata: {
          ...financialMetadata,
          ...(seatOrder ? { gatewayRefundSyncNeededAt: new Date().toISOString() } : {}),
          walletRefundIntent: {
            state: 'REQUESTED', actorId, reason, requestedAt: new Date().toISOString(),
            ...(seatOrder ? { note: note?.trim() || null, overridden: override && blocked, gate } : {}),
          },
        },
      } });
      const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
      try { if (walletOrder?.status !== 'REFUND_CONFIRMED' && previousIntent?.state !== 'CONFIRMED') {
        const result = await gateway.refund({
        providerPaymentId: payment.moyasarPaymentId!,
        verifiedPaymentId:
          typeof metadata.verifiedProviderPaymentId === "string"
            ? metadata.verifiedProviderPaymentId
            : undefined,
        providerInvoiceId:
          typeof metadata.invoiceId === "string"
            ? metadata.invoiceId
            : undefined,
        amount: Number(payment.amount),
        reason,
        note,
        referenceId: payment.id,
        });
        if (seatOrder) {
          if (result.confirmed !== true) return { status: 'REFUND_PENDING' };
          const confirmed = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
          await this.refundPaymentLocked(confirmed);
          return { status: 'REFUNDED' };
        }
      }
      if (walletOrder) await this.prisma.studentWalletOrder.update({ where: { id: walletOrder.id }, data: { status: 'REFUND_CONFIRMED' } });
      // External money has already been returned. Persist that fact before wallet recovery,
      // so settlement retries cannot send another provider refund after a ledger failure.
      if (walletAwareRefund) await this.prisma.payment.update({ where: { id: payment.id }, data: {
        status: 'REFUNDED', refundedAt: new Date(), settlementPending: true, settlementRetryAt: new Date(),
        metadata: { ...financialMetadata, walletRefundIntent: { state: 'CONFIRMED', actorId, reason, confirmedAt: new Date().toISOString() } },
      } });
      } catch (error) {
        if (walletOrder) await this.prisma.studentWalletOrder.update({ where: { id: walletOrder.id }, data: { status: 'REFUND_REVIEW' } });
        throw error;
      }
    }

    // المرجع العكسي يدخل الدفتر مع الملاحظة: هو الورقة الوحيدة التي تُطابَق
    // بها إعادة المال، ولا عمود خاصّاً له في `PaymentRefundAudit`.
    const auditNote = isOffline
      ? [note?.trim(), `مرجع التحويل العكسي: ${reverseReference}`]
          .filter(Boolean)
          .join(" — ")
      : note;

    if (isOffline) {
      const progress = await this.enrollments.progressSnapshot(payment.userId, payment.courseId);
      // The bank reference is the evidence: commit it with REFUNDED before any side effect.
      const recorded = await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: "REFUNDED", refundedAt: new Date(), settlementPending: true, settlementRetryAt: new Date(),
          refundAudits: { create: {
            actorId, reason, note: auditNote, overridden: override && blocked,
            outsideWindow: gate.outsideWindow, bootcampStarted: gate.bootcampStarted,
            daysSincePayment: gate.daysSincePayment, amount: payment.amount,
            progressPercent: progress?.progressPercent ?? null, watchedSeconds: progress?.watchedSeconds ?? null,
          } },
        },
      });
      await this.refundPaymentLocked(recorded);
    } else {
      await this.refundPaymentLocked(payment);
      await this.recordRefundAudit(payment, {
        actorId, reason, note: auditNote, overridden: override && blocked, gate,
      });
    }

    this.logger.log(
      `استرداد الدفعة ${payment.id} بطلب من الأدمن ${actorId} (${reason})` +
        (override && blocked
          ? ` — ⚠️ تجاوز ضوابط [${gate.outsideWindow ? "المهلة" : ""}${
              gate.outsideWindow && gate.bootcampStarted ? "،" : ""
            }${gate.bootcampStarted ? "انطلاق المعسكر" : ""}]: ${note}`
          : ""),
    );
    return { status: "REFUNDED" };
  }

  /**
   * ما يحتاجه الأدمن ليقرّر: هل يصطدم هذا الاسترداد بضابط، وكم استهلك الطالب.
   *
   * منفصل عن التنفيذ ليُقرأ **قبل** الضغط على الزرّ: قرار الاسترداد يُتّخذ على
   * قدر ما استهلكه الطالب، وعرضه بعد التنفيذ لا يفيد.
   */
  async refundContext(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        user: { select: { fullName: true, email: true } },
        course: { select: { title: true, startsAt: true } },
      },
    });
    if (!payment) throw new NotFoundException("الدفعة غير موجودة");

    const { seatOrder, ...gate } = await this.refundGate(payment);
    const progress = await this.enrollments.progressSnapshot(
      payment.userId,
      payment.courseId,
    );

    return {
      paymentId: payment.id,
      amount: await this.saleAmount(payment),
      status: payment.status,
      paidAt: payment.paidAt,
      customer: payment.user,
      courseTitle: seatOrder?.courseTitle ?? payment.course?.title ?? null,
      ...(seatOrder ? { claimedSeats: seatOrder.quantity - seatOrder.remaining, totalSeats: seatOrder.quantity } : {}),
      provider: payment.provider,
      bootcampStartsAt: payment.course?.startsAt ?? null,
      windowDays: REFUND_WINDOW_DAYS,
      ...gate,
      /*
       * `null` لا أصفار حين لا تسجيل — «لا تختلق ما لا يعرفه الباكند». صفرٌ
       * هنا يُقرأ «طالب لم يشاهد شيئاً» وهو ادّعاء عن اشتراكٍ لا معسكر له.
       */
      progress,
    };
  }

  /** الضابطان معاً بقراءة واحدة — يقرؤهما التنفيذُ والعرضُ ودفترُ التدقيق. */
  private async refundGate(payment: Payment) {
    const guidanceGate = await assertGuidanceRefundAuthorization(this.prisma, payment);
    if (guidanceGate) return { ...guidanceGate, seatOrder: null };
    const days = daysSincePayment(payment.paidAt);
    const seatOrder = paymentProductKind(payment) === "bootcamp_seats"
      ? await this.prisma.bootcampSeatOrder.findUniqueOrThrow({
        where: { paymentId: payment.id },
        select: { courseId: true, courseTitle: true, remaining: true, quantity: true },
      })
      : null;
    const courseId = seatOrder?.courseId ?? payment.courseId;
    const course = courseId
      ? await this.prisma.course.findUnique({
          where: { id: courseId },
          select: { kind: true, deliveryMode: true },
        })
      : null;
    const liveBootcamp =
      course?.kind === "BOOTCAMP" && course.deliveryMode === "LIVE";
    return {
      daysSincePayment: days,
      outsideWindow: !liveBootcamp && !isWithinRefundWindow(payment.paidAt),
      bootcampStarted: await this.bootcamps.hasStarted(courseId),
      seatOrder,
    };
  }

  /**
   * دفتر التدقيق — يُكتب لكل استرداد لا للتجاوزات وحدها: دفترٌ لا يحوي إلا
   * الاستثناءات لا يُقارَن به شيء.
   *
   * فشل الكتابة **لا يُفشل الاسترداد**: المال عاد والوصول سُحب فعلاً، ورمي
   * خطأ بعدهما يوهم الأدمن بأن شيئاً لم يحدث فيعيد الكرّة. يُسجَّل الفشل
   * بمستوى `error` ليُرى.
   */
  private async recordRefundAudit(
    payment: Payment,
    entry: {
      actorId: string;
      reason: RefundReason;
      note?: string;
      overridden: boolean;
      gate: {
        daysSincePayment: number | null;
        outsideWindow: boolean;
        bootcampStarted: boolean;
      };
    },
  ): Promise<void> {
    try {
      const progress = await this.enrollments.progressSnapshot(
        payment.userId,
        payment.courseId,
      );
      await this.prisma.paymentRefundAudit.create({
        data: {
          paymentId: payment.id,
          actorId: entry.actorId,
          reason: entry.reason,
          note: entry.note?.trim() || null,
          overridden: entry.overridden,
          outsideWindow: entry.gate.outsideWindow,
          bootcampStarted: entry.gate.bootcampStarted,
          daysSincePayment: entry.gate.daysSincePayment,
          progressPercent: progress?.progressPercent ?? null,
          watchedSeconds: progress?.watchedSeconds ?? null,
          amount: await this.saleAmount(payment),
        },
      });
    } catch (error) {
      this.logger.error(
        `تعذّر تسجيل تدقيق استرداد الدفعة ${payment.id} — نُفّذ الاسترداد ` +
          `بيد ${entry.actorId}${entry.overridden ? " بتجاوز" : ""}: ${String(error)}`,
      );
    }
  }

  /**
   * استرداد: نسحب ما اشتراه العميل. بدون هذا يبقى وصوله للمحتوى بعد استرجاع ماله.
   * idempotent — تكرار الحدث لا يغيّر شيئاً.
   */
  private async refundPaymentLocked(payment: Payment): Promise<void> {
    if (payment.status === "REFUNDED" && !payment.settlementPending) return;
    // The financial state is durable before side effects. A restart resumes unfinished work.
    if (payment.status !== "PAID" && payment.status !== "REFUNDED") {
      throw new BadRequestException("لا تُستردّ إلا دفعة مدفوعة");
    }
    const refundData: Prisma.PaymentUpdateInput = {
        status: "REFUNDED",
        refundedAt: payment.refundedAt ?? new Date(),
        settlementPending: true,
        settlementRetryAt: new Date(),
    };
    const refundMetadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    const seatIntent = paymentProductKind(payment) === 'bootcamp_seats'
      ? refundMetadata.walletRefundIntent as {
        state: string; actorId: string; reason: RefundReason; note?: string | null; overridden: boolean;
        gate?: { outsideWindow: boolean; bootcampStarted: boolean; daysSincePayment: number | null };
      } | undefined
      : undefined;
    if (seatIntent?.state === 'REQUESTED' && seatIntent.gate) {
      const { gatewayRefundSyncNeededAt: _synced, ...rest } = refundMetadata;
      const actor = await this.prisma.user.findUnique({ where: { id: seatIntent.actorId }, select: { id: true } });
      refundData.metadata = {
        ...rest,
        walletRefundIntent: { ...seatIntent, state: 'CONFIRMED', confirmedAt: new Date().toISOString() },
      };
      refundData.refundAudits = { create: {
        ...(actor ? { actor: { connect: { id: actor.id } } } : {}),
        reason: seatIntent.reason, note: seatIntent.note, overridden: seatIntent.overridden,
        outsideWindow: seatIntent.gate.outsideWindow, bootcampStarted: seatIntent.gate.bootcampStarted,
        daysSincePayment: seatIntent.gate.daysSincePayment, amount: payment.amount,
      } };
    }
    if (refundMetadata.studentWalletOrderId || refundMetadata.cashback) {
      if (!this.studentWallet) throw new ConflictException('WALLET_SETTLEMENT_UNAVAILABLE');
      await this.studentWallet.transaction(async tx => {
        if (refundMetadata.studentWalletOrderId) {
          const order = await tx.studentWalletOrder.findUnique({ where: { paymentId: payment.id } });
          if (!order || order.userId !== payment.userId) throw new ConflictException('WALLET_ORDER_MISSING');
          await this.studentWallet!.refund({ userId: payment.userId, amountMinor: order.walletMinor,
            businessKey: `order:${order.id}:refund`, sourceId: `refund:${order.id}:full`, originalSourceId: order.id, reason: `استرجاع رصيد شراء معسكر: ${walletOrderTitle(order)}` }, tx);
          await tx.studentWalletOrder.update({ where: { id: order.id }, data: { status: 'REFUNDED' } });
        }
        if (refundMetadata.cashback) await this.studentWallet!.reverseCashback({ userId: payment.userId,
          sourceId: `payment:${payment.id}:cashback`, businessKey: `payment:${payment.id}:cashback:reverse` }, tx);
        await tx.payment.update({ where: { id: payment.id }, data: refundData });
      });
    } else await this.prisma.payment.update({ where: { id: payment.id }, data: refundData });
    const refundedSaleAmount = await this.saleAmount(payment);
    let failed = false;
    const step = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
        return true;
      } catch (error) {
        failed = true;
        this.logger.error(`استرداد ${payment.id}: ${name}: ${String(error)}`);
        return false;
      }
    };
    if (paymentProductKind(payment) === 'guidance_package') await step('تأكيد طلب استرداد الإرشاد', () =>
      this.prisma.$transaction(async tx => {
        const changed = await tx.guidanceSubscriptionRequest.updateMany({
          where: { paymentId: payment.id, kind: 'REFUND', status: { in: ['APPROVED', 'PROCESSING'] } }, data: { status: 'REFUNDED' },
        });
        if (changed.count > 0) {
          const intent = refundMetadata.guidanceRefundIntent as { actorId?: string } | undefined;
          await tx.guidanceAudit.create({ data: { actorId: intent?.actorId ?? payment.userId, action: 'subscription.refund.confirmed',
            entityType: 'payment', entityId: payment.id, metadata: { providerRefundConfirmed: true } } });
        }
      }));
    // الوصول الذي بقي لأن مصدراً آخر يموّله (F-03) — من هذه المحاولة أو من
    // محاولة سابقة أكملت الخطوة.
    let retainedBy = (payment.metadata as Record<string, unknown> | null)
      ?.accessRetainedBy as string | undefined;
    const accessRemoved =
      !!payment.accessRevokedAt ||
      (await step("سحب الوصول", async () => {
        const product = this.products?.forPayment(payment);
        if (product) {
          await product.revoke(payment);
        } else if (payment.type === "ONE_TIME" && payment.courseId) {
          const outcome = await this.enrollments.revokeAfterRefund(
            payment.userId,
            payment.courseId,
            payment.id,
          );
          if (!outcome.revoked) retainedBy = outcome.retainedBy;
          if (!outcome.revoked) {
            const current = await this.prisma.payment.findUnique({
              where: { id: payment.id },
              select: { metadata: true },
            });
            await this.prisma.payment.update({
              where: { id: payment.id },
              data: {
                metadata: {
                  ...((current?.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
                  accessRetainedBy: outcome.retainedBy,
                  accessRetainedById: outcome.coveringId,
                },
              },
            });
          }
        } else if (payment.type === "SUBSCRIPTION" && payment.subscriptionId) {
          await this.subscriptions.cancelFromProvider(payment.subscriptionId);
        }
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { accessRevokedAt: new Date() },
        });
      }));
    if (payment.earningMentorId && payment.mentorShareAmount) {
      await step("عكس حصة المرشد", () =>
        this.wallet.reverseMentorShare({
          mentorId: payment.earningMentorId!,
          paymentId: payment.id,
          amount: Number(payment.mentorShareAmount),
        }),
      );
    }
    if (payment.ambassadorCode)
      await step("إلغاء عملية السفير", () =>
        this.ambassadors.voidSale(payment.id),
      );
    if (accessRemoved)
      await step("إشعار الاسترداد", () =>
        this.notifications.create({
          userId: payment.userId,
          type: "PAYMENT",
          title: "تم استرداد مبلغ دفعتك",
          message: retainedBy
            ? `تم استرداد ${refundedSaleAmount} ${payment.currency}. وصولك إلى المعسكر باقٍ لأنه مموَّل بعملية أخرى.`
            : `تم استرداد ${refundedSaleAmount} ${payment.currency}، وأُوقف الوصول المرتبط بهذه العملية.`,
          data: { paymentId: payment.id },
          dedupeKey: `payment:${payment.id}:refunded`,
        }),
      );
    await this.completeSettlementAttempt(payment.id, failed);
  }

  /**
   * حدثٌ من البوابة لا نجد له دفعة عندنا.
   *
   * ### لماذا إشعار لا سطر سجلّ
   *
   * كان يُسجَّل تحذيراً ويمضي الطلب. وحين يكون الحدث **نجاح دفع** فذلك يعني
   * أن مالاً وصل ولا سجلّ له: العميل لم ينل ما اشترى، والإدارة لا تعرف أن
   * عليها تسويةً يدوية. وسطرٌ في سجلٍّ لا يقرأه أحد ليس تبليغاً.
   *
   * ### ولماذا لا نُشعر على الفشل
   *
   * محاولة فاشلة بلا سجلّ لا مال فيها، والإشعار عليها يُغرق الإدارة فتتوقّف
   * عن قراءة ما يهمّ. تبقى في السجلّ وحده.
   *
   * ### ولماذا يبقى الردّ ناجحاً
   *
   * الردّ بخطأ يجعل البوابة تُعيد الإرسال أبداً بلا أن يتغيّر شيء. الحدث
   * وصل وسُجّل؛ والتسوية عمل بشري لا إعادة محاولة آلية.
   */
  private async reportOrphanWebhook(verified: VerifiedWebhook): Promise<void> {
    const event = verified.eventType ?? "غير معروف";
    const refs =
      `link=${verified.providerLinkId ?? "-"} ` +
      `invoice=${verified.providerInvoiceId ?? "-"} ` +
      `payment=${verified.providerPaymentId || "-"}`;

    this.logger.warn(`Webhook (${event}) بلا دفعة مطابقة — ${refs}`);

    if (verified.status !== "paid" && verified.status !== "refunded") return;

    this.logger.error(
      `⚠️ مال بلا سجلّ: حدث ${event} بمبلغ ${verified.amount} — ${refs}`,
    );

    await this.notifications.notifyAdmins({
      type: "PAYMENT",
      title: "دفعة وصلت بلا سجلّ مطابق",
      message:
        `استقبلنا حدث «${event}» من بوابة الدفع ولا دفعة عندنا تطابقه. ` +
        `المبلغ ${verified.amount} — راجع لوحة البوابة وسوّها يدوياً. المراجع: ${refs}`,
    });
  }

  /**
   * يطابق حدث البوابة بدفعة إترا. الترتيب من الأدق للأعمّ:
   * metadata.paymentId → معرّف رابط الدفع (ما نخزّنه) → معرّف الدفعة لدى البوابة
   * → معرّف الاشتراك لدى البوابة (فواتير التجديد لا تحمل شيئاً من سابقاتها).
   */
  private async findPaymentForWebhook(
    verified: VerifiedWebhook,
  ): Promise<Payment | null> {
    const paymentId = verified.metadata.paymentId;
    if (paymentId) {
      const byId = await this.prisma.payment.findUnique({
        where: { id: paymentId },
      });
      if (byId) return byId;
    }

    for (const providerRef of [
      verified.providerLinkId,
      verified.providerPaymentId,
    ]) {
      if (!providerRef) continue;
      const match = await this.prisma.payment.findFirst({
        where: { moyasarPaymentId: providerRef },
      });
      if (match) return match;
    }

    if (verified.providerSubscriptionId) {
      const sub = await this.subscriptions.findByProviderSubscriptionId(
        verified.providerSubscriptionId,
      );
      if (sub) {
        return this.prisma.payment.findFirst({
          where: { subscriptionId: sub.id, status: "PAID" },
          orderBy: { createdAt: "desc" },
        });
      }
    }

    return null;
  }

  /**
   * تجديد دورة اشتراك: StreamPay يرسل `INVOICE_COMPLETED` لكل دورة ناجحة.
   * أول فاتورة = الشراء الأصلي (نسجّل معرّفها على الدفعة)، وأي فاتورة لاحقة
   * بمعرّف مختلف = تجديد → دفعة جديدة + تمديد الاشتراك.
   * @returns true إذا عولج الحدث كتجديد (أو كتكرار لتجديد سابق).
   */
  private async tryRecordRenewal(
    payment: Payment,
    verified: VerifiedWebhook,
  ): Promise<boolean> {
    const invoiceId = verified.providerInvoiceId;
    if (
      verified.status !== "paid" ||
      !invoiceId ||
      payment.type !== "SUBSCRIPTION" ||
      !payment.subscriptionId
    ) {
      return false;
    }

    if (verified.providerSubscriptionId) {
      await this.subscriptions.linkProviderSubscription(
        payment.subscriptionId,
        verified.providerSubscriptionId,
      );
    }

    const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
    const knownInvoiceId = metadata.invoiceId;

    // أول فاتورة نراها لهذه الدفعة = فاتورة الشراء الأصلي، نثبّتها للمقارنة لاحقاً
    if (!knownInvoiceId) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { metadata: { ...metadata, invoiceId } },
      });
      return false;
    }
    if (knownInvoiceId === invoiceId) return false; // تكرار لنفس الفاتورة

    // تجديد: لا نكرّر إن سبق تسجيله (إعادة إرسال webhook)
    const already = await this.prisma.payment.findFirst({
      where: { moyasarPaymentId: invoiceId },
    });
    if (already) return true;

    const renewal = await this.prisma.payment.create({
      data: {
        userId: payment.userId,
        type: "SUBSCRIPTION",
        status: "PAID",
        provider: payment.provider,
        amount: verified.amount > 0 ? verified.amount : payment.amount,
        currency: payment.currency,
        subscriptionId: payment.subscriptionId,
        moyasarPaymentId: invoiceId,
        description: "تجديد اشتراك",
        metadata: { gateway: this.provider.name, renewal: true, invoiceId },
        paidAt: new Date(),
      },
    });

    await this.subscriptions.renew(
      payment.subscriptionId,
      verified.periodEnd,
      verified.providerSubscriptionId,
    );

    await this.notifications.create({
      userId: payment.userId,
      type: "PAYMENT",
      title: "تم تجديد اشتراكك",
      message: `تم تجديد اشتراكك بمبلغ ${Number(renewal.amount)} ${renewal.currency}`,
      data: { paymentId: renewal.id },
    });

    this.logger.log(
      `تجديد اشتراك ${payment.subscriptionId} عبر فاتورة ${invoiceId}`,
    );
    return true;
  }

  private async cancelSubscriptionFromWebhook(
    verified: VerifiedWebhook,
  ): Promise<void> {
    if (!verified.providerSubscriptionId) return;
    const sub = await this.subscriptions.findByProviderSubscriptionId(
      verified.providerSubscriptionId,
    );
    if (!sub || sub.status === "CANCELLED") return;

    await this.subscriptions.cancelFromProvider(sub.id);
    await this.notifications.create({
      userId: sub.userId,
      type: "SUBSCRIPTION",
      title: "تم إلغاء اشتراكك",
      message:
        "تم إلغاء اشتراكك — يبقى وصولك فعّالاً حتى نهاية الدورة الحالية.",
      data: { subscriptionId: sub.id },
    });
  }

  async confirmMockPayment(
    providerPaymentId: string,
    status: "paid" | "failed",
  ): Promise<Payment> {
    const payment = await this.prisma.payment.findFirst({
      where: { moyasarPaymentId: providerPaymentId },
    });
    if (!payment) throw new NotFoundException("عملية الدفع غير موجودة");
    if (payment.provider !== "MOCK") {
      throw new BadRequestException("هذه العملية ليست على بوابة الدفع الوهمية");
    }
    return this.settlePayment(payment, status === "paid");
  }

  listMine(userId: string) {
    return this.prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * حالة دفعة واحدة لصاحبها — لاستطلاع الشراء.
   *
   * ## لماذا مسار مستقلّ
   *
   * كان المتصفّح يستطلع `GET /payments/mine` كل ثانيتين أثناء الشراء: **كل
   * تاريخ دفعات المستخدم** يعبر الشبكة ليُقرأ منه صفٌّ واحد بـ`find`. ومشترٍ
   * قديم له مئة دفعة يدفع ثمن ذلك في أبطأ لحظة يمرّ بها — لحظة انتظار
   * تأكيد دفعه.
   *
   * ## الملكية شرطٌ في الاستعلام لا فحصٌ بعده
   *
   * `userId` داخل `where` على نمط `mentorStudentDetail`: دفعةُ غيرك لا
   * تُقرأ أصلاً، فتعود `null` ويُرمى ٤٠٤. ولو فُحصت الملكية بعد الجلب لصار
   * الفرق بين «غير موجودة» و«ليست لك» مقروءاً في رمز الاستجابة — وهو تسريبٌ
   * يُمكّن من استكشاف معرّفات دفعات المنصّة.
   *
   * ## الحقول
   *
   * `id` و`status` فقط — وهما ما يقرؤه الاستطلاع. الصفّ الكامل يحمل
   * `moyasarPaymentId` و`metadata` البوابة و`mentorShareAmount` وحصص
   * المنصة؛ لا شأن لواجهة الشراء بشيء منها.
   */
  async findMineById(
    userId: string,
    paymentId: string,
  ): Promise<{ id: string; status: PaymentStatus; courseId: string | null }> {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, userId },
      select: { id: true, status: true, courseId: true },
    });
    if (!payment) throw new NotFoundException("عملية الدفع غير موجودة");
    return payment;
  }

  /**
   * مزامنة دفعة المستخدم مع بوابتها — تُنادى من صفحة النتيجة بعد العودة من
   * تابي.
   *
   * الـwebhook هو المسار الأساسي، لكن العميل قد يعود قبله (أو لا يصل الحدث
   * أصلاً). وتابي تشترط التحقق من الخادم لا من رابط العودة: فنقرأ الحالة من
   * واجهتها ونمرّرها في خطّ التسوية نفسه. خطأ البوابة هنا لا يُفشل الصفحة —
   * يبقى الاستطلاع والمهمة المجدولة.
   */
  async syncMine(
    userId: string,
    paymentId: string,
  ): Promise<{ id: string; status: PaymentStatus; courseId: string | null }> {
    const owned = await this.prisma.payment.findFirst({
      where: { id: paymentId, userId },
    });
    if (!owned) throw new NotFoundException("عملية الدفع غير موجودة");

    // محاولة StreamPay الفاشلة لا تُغلق رابطها: الدفع الناجح بعدها يُسوّى أيضاً.
    const reconcilable =
      owned.status === "PENDING" ||
      (owned.status === "FAILED" && !!this.providerFor(owned)?.fetchLinkPayment);
    if (reconcilable) {
      await this.reconcileFromGateway(owned).catch((error: unknown) => {
        this.logger.warn(`تعذّرت مزامنة الدفعة ${owned.id}: ${String(error)}`);
      });
    }
    return this.findMineById(userId, paymentId);
  }

  /**
   * شبكة أمان تابي: دفعة دُفعت ولم يصل حدثها ولم يعد صاحبها (أغلق التبويب
   * بعد رمز التحقق — سيناريو في قائمة اعتمادهم). بلا هذه المهمة تبقى معلّقة
   * والمال محجوز، ولا وصول.
   */
  @Cron("53 */2 * * * *", { name: "tabby-reconciliation" })
  async reconcileTabbyPending(): Promise<void> {
    if (!this.gateways?.tabbyEnabled()) return;
    const now = Date.now();
    const candidates = await this.prisma.payment.findMany({
      where: {
        provider: "TABBY",
        status: "PENDING",
        moyasarPaymentId: { not: null },
        createdAt: {
          gte: new Date(now - TABBY_RECONCILE_WINDOW_MS),
          lte: new Date(now - TABBY_RECONCILE_MIN_AGE_MS),
        },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    for (const candidate of candidates) {
      await this.reconcileFromGateway(candidate).catch((error: unknown) => {
        this.logger.error(`تعذّرت مراجعة دفعة تابي ${candidate.id}: ${String(error)}`);
      });
    }
  }

  /**
   * حالة الدفعة من بوابتها ⇒ خطّ التسوية. النداء الشبكي **خارج** القفل،
   * ثم يُعاد قراءة الصفّ داخله: قد يكون الـwebhook سوّاه في الأثناء.
   */
  private async reconcileFromGateway(payment: Payment): Promise<void> {
    const gateway = this.providerFor(payment);
    if (!gateway || !payment.moyasarPaymentId) return;

    const verified = gateway.fetchPayment
      ? await gateway.fetchPayment(payment.moyasarPaymentId)
      : gateway.fetchLinkPayment
        ? await gateway.fetchLinkPayment(payment.moyasarPaymentId)
        : null;
    if (!verified) return;
    await this.paymentLock.run(payment.id, async () => {
      const current = await this.prisma.payment.findUnique({
        where: { id: payment.id },
      });
      if (!current) return;
      await this.handleVerifiedPayment(current, verified, gateway);
    });
  }

  /** Reopen the same StreamPay link only if the gateway still accepts payment on it. */
  async recoverStreamPayCheckout(payment: Payment, refresh: boolean) {
    const linkId = payment.moyasarPaymentId;
    const gateway = this.providerFor(payment);
    const result = { payment, paymentUrl: null as string | null };
    if (!linkId || !gateway?.inspectPaymentLink || !gateway.listLinkPayments) return result;

    try {
      const [link, attempts] = await Promise.all([
        gateway.inspectPaymentLink(linkId), gateway.listLinkPayments(linkId),
      ]);
      const now = new Date();
      const assessment = assessFinality({
        link, payments: attempts, expectedMinor: decimalSarToMinor(String(payment.amount)), now,
        firstClosedAt: link.status === 'INACTIVE' ? payment.linkDeactivatedAt : null,
      });
      if (refresh && (assessment.state === 'COLLECTED' || (link.amountCollected ?? 0) > 0)) {
        await this.reconcileFromGateway(payment);
      } else if (refresh && assessment.state === 'RELEASE_CANDIDATE' && !attempts.length &&
                 !checkoutNeedsReview({
                   ...payment,
                   linkDeactivationError: payment.linkDeactivationError === 'wallet_finality_review'
                     ? null : payment.linkDeactivationError,
                 })) {
        const policy = await this.checkouts.policy();
        if (policy.mode !== 'off' && assessment.closedAt && now.getTime() - Date.parse(assessment.closedAt) >= policy.graceMs) {
          const closed = await this.closeCheckout(payment.id, payment.updatedAt);
          if (closed) await this.checkouts.audit({
            ...linkAuditBase(payment, policy.mode, 'release'),
            providerStatus: link.status, amountCollected: 0, outcome: 'released',
          });
        }
      }

      const current = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const url = link.paymentUrl ?? current.checkoutUrl;
      if (assessment.state === 'OPEN' && current.moyasarPaymentId === linkId &&
          (current.status === 'PENDING' || current.status === 'FAILED') &&
          !current.checkoutClosedAt && !current.checkoutSupersededAt && !current.linkDeactivatedAt &&
          !checkoutNeedsReview(current) &&
          url?.startsWith('https://') && (!link.validUntil || link.validUntil.getTime() > Date.now())) {
        if (!current.checkoutKey && current.courseId && await this.prisma.payment.findFirst({
          where: {
            userId: current.userId, courseId: current.courseId, type: 'ONE_TIME',
            status: { in: ['PENDING', 'FAILED'] }, checkoutClosedAt: null, checkoutSupersededAt: null,
            OR: [
              { checkoutKey: courseCheckoutKey(current.userId, current.courseId) },
              { createdAt: { gt: current.createdAt } },
              { createdAt: current.createdAt, id: { gt: current.id } },
            ],
            id: { not: current.id },
          },
          select: { id: true },
        })) return { ...result, payment: current };
        return { payment: current, paymentUrl: url };
      }
      return { ...result, payment: current };
    } catch (error) {
      this.logger.warn(`تعذّر التحقق من رابط الدفعة ${payment.id}: ${String(error)}`);
      return result;
    }
  }

  /**
   * شبكة أمان StreamPay: الـwebhook كان **المسار الوحيد** لتسوية دفعاتها.
   * حين انقطع (2026-10-20: الإشعارات مسجّلة على حاوية قديمة) دفع المشترون
   * وبقيت دفعاتهم «غير مكتملة» بلا وصول ولا تنبيه. الآن تُسأل البوابة نفسها
   * عن كل دفعة لم تُسوَّ، وما تعلنه محصَّلاً يمرّ في خطّ التسوية نفسه (مطابقة
   * المبلغ، القفل، المنح، الفاتورة). `FAILED` مشمولة: المحاولة الفاشلة لا تُبطل
   * الرابط، والنجاح بعدها مال وصل.
   */
  @Cron("23 */5 * * * *", { name: "link-payment-reconciliation" })
  async reconcileRecentLinkPayments(now: Date = new Date()): Promise<number> {
    return this.reconcileLinkPayments("recent", now, LINK_RECONCILE_RECENT_MS);
  }

  @Cron("33 20 * * * *", { name: "link-payment-reconciliation-sweep" })
  async reconcileOlderLinkPayments(now: Date = new Date()): Promise<number> {
    return this.reconcileLinkPayments("sweep", now, LINK_RECONCILE_SWEEP_MS, LINK_RECONCILE_RECENT_MS);
  }

  /** @returns عدد الدفعات التي صارت `PAID` في هذه الدورة. */
  private async reconcileLinkPayments(
    run: "recent" | "sweep",
    now: Date,
    maxAgeMs: number,
    minAgeMs: number = LINK_RECONCILE_MIN_AGE_MS,
  ): Promise<number> {
    const providers = [this.provider].filter(
      (gateway) => typeof gateway.fetchLinkPayment === "function",
    );
    if (!providers.length) return 0;

    const job = await this.paymentLock.runSingleton(`link-payment-reconciliation:${run}`, async () => {
      const candidates = await this.prisma.payment.findMany({
        where: {
          provider: { in: providers.map((gateway) => gateway.name) },
          status: { in: ["PENDING", "FAILED"] },
          moyasarPaymentId: { not: null },
          createdAt: {
            gte: new Date(now.getTime() - maxAgeMs),
            lte: new Date(now.getTime() - minAgeMs),
          },
        },
        orderBy: { createdAt: "desc" },
        take: LINK_RECONCILE_BATCH,
      });
      let settled = 0;
      for (const candidate of candidates) {
        try {
          await this.reconcileFromGateway(candidate);
          const after = await this.prisma.payment.findUnique({
            where: { id: candidate.id },
            select: { status: true },
          });
          if (after?.status === "PAID") {
            settled += 1;
            this.logger.warn(
              `⚠️ دفعة ${candidate.id} سُوّيت من البوابة لا من الـwebhook — تحقّق من تسجيل webhook StreamPay`,
            );
          }
        } catch (error) {
          this.logger.error(`تعذّرت مراجعة الدفعة ${candidate.id} من البوابة: ${String(error)}`);
        }
      }
      return settled;
    });
    const settled = job.skipped ? 0 : job.result;
    if (settled > 0) {
      await this.notifications
        .notifyAdmins({
          type: "PAYMENT",
          title: "دفعات سُوّيت من البوابة دون إشعارها",
          message:
            `${settled} دفعة وجدتها المراجعة مدفوعة لدى StreamPay ولم يصل إشعارها (webhook)، ` +
            `فسُوّيت ومُنح أصحابها الوصول. تأكّد أن webhook البوابة مسجّل على https://etra.sa/api/payments/webhook.`,
          dedupeKey: `link-reconciliation:${now.toISOString().slice(0, 13)}`,
        })
        .catch(() => undefined);
    }
    return settled;
  }

  /** Compatibility endpoint. New consumers must use the paginated endpoint. */
  async listAllForAdmin() {
    const items = await this.prisma.payment.findMany({
      orderBy: { createdAt: "desc" },
      take: ADMIN_PAYMENTS_LIMIT,
      include: {
        user: { select: { fullName: true, email: true } },
        course: { select: { title: true } },
        subscription: { select: { plan: true, status: true } },
        bootcampSeatOrder: ADMIN_SEAT_ORDER,
      },
    });
    return items.map((payment) => ({
      ...payment,
      bootcampSeatOrder: adminSeatOrder(payment.bootcampSeatOrder, payment.metadata),
    }));
  }

  async listPageForAdmin(
    page = 1,
    pageSize = 50,
    filters: AdminPaymentFilters = {},
  ) {
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      throw new BadRequestException("رقم الصفحة أو حجمها غير صالح");
    }
    const where = buildAdminPaymentWhere(filters);
    // أرقام الحالات تتجاهل فلتر الحالة نفسه: هي عدّادات تبويباته.
    const scope = buildAdminPaymentWhere({ ...filters, status: undefined });
    const [items, total, byStatus] = await this.prisma.$transaction(
      [
        this.prisma.payment.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: ADMIN_PAYMENT_LIST_INCLUDE,
        }),
        this.prisma.payment.count({ where }),
        /*
         * أرقام الحالة **للفلاتر نفسها** لا للسجلّ كلّه: من يفلتر معسكراً وشهراً
         * يريد نسبة إتمام الدفع فيهما، لا رقماً عامّاً يراه في الملخّص أصلاً.
         */
        this.prisma.payment.groupBy({
          by: ["status"],
          where: scope,
          orderBy: { status: "asc" },
          _count: { _all: true },
          _sum: { amount: true },
        }),
      ],
      /*
       * ⚠️ كان هنا `{ isolationLevel: "RepeatableRead" }` وقد **حُذف لأنه لم
       * يكن يفعل شيئاً**: صيغة المصفوفة من `$transaction` تتجاهل الخيار
       * بالكامل في هذا الإصدار من Prisma — تبقى الجلسة على `READ COMMITTED`
       * سواء مُرّر `RepeatableRead` أو `Serializable`. مقيسٌ في
       * `prisma-isolation.e2e.spec.ts`، والصيغة التفاعلية وحدها تطبّقه.
       *
       * فبقاؤه أسوأ من غيابه: يقرأ القادمُ ضماناً غير قائم فيبني عليه.
       *
       * ولا حاجة إليه أصلاً هنا: قراءات بلا كتابة، وأسوأ ما يقع أن يزيد
       * `total` واحداً عن الصفحة المعروضة إن وصلت دفعة بينها — رقمُ صفحاتٍ
       * يصحّحه الطلب التالي، لا خطأ مالي. والترتيب `[createdAt, id]` كلّي
       * فلا يقفز صفّ بين الصفحات. والأهمّ أن العزل لا يحمي أصلاً من التغيّر
       * **بين** طلبَي صفحتين، وهو الاحتمال الأكبر.
       *
       * تبقى `$transaction` لأنها تُرسل الاستعلامات في جولة واحدة.
       */
    );
    const counts: Record<PaymentStatus, number> = {
      PENDING: 0,
      PAID: 0,
      FAILED: 0,
      REFUNDED: 0,
    };
    const amounts: Record<PaymentStatus, number> = { ...counts };
    for (const row of byStatus) {
      const count = row._count;
      counts[row.status] =
        typeof count === "object" && count ? (count._all ?? 0) : 0;
      amounts[row.status] = Number(row._sum?.amount ?? 0);
    }
    return {
      items: items.map((payment) => ({
        ...payment,
        bootcampSeatOrder: adminSeatOrder(payment.bootcampSeatOrder, payment.metadata),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      stats: { counts, amounts },
    };
  }

  /**
   * كل ما يلزم المشرف ليفهم دفعة واحدة دون فتح لوحة البوابة: تفصيل المبلغ،
   * والعميل، ومحاولاته الأخرى للمنتج نفسه، ودفتر الاسترداد والقيد اليدوي،
   * وتشخيصٌ مقروء للحالة.
   */
  async adminPaymentDetail(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            createdAt: true,
          },
        },
        course: { select: { id: true, title: true, slug: true } },
        bootcampSeatOrder: ADMIN_SEAT_ORDER,
        subscription: { select: { plan: true, status: true } },
        coupon: { select: { code: true, type: true, value: true } },
        invoice: { select: { number: true, issuedAt: true, total: true } },
        refundAudits: {
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { fullName: true } } },
        },
        manualAudits: {
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { fullName: true } } },
        },
      },
    });
    if (!payment) throw new NotFoundException("الدفعة غير موجودة");

    const seatOrder = payment.bootcampSeatOrder;
    const attempts = await this.prisma.payment.findMany({
      where: {
        userId: payment.userId,
        courseId: payment.courseId,
        bootcampSeatOrder: {
          is: seatOrder ? { courseId: seatOrder.courseId, giftRecipientEmail: seatOrder.giftRecipientEmail } : null,
        },
        ...(payment.courseId ? {} : { type: payment.type }),
        ...(seatOrder && isGiftViaInvite(payment.metadata) ? GIFT_VIA_INVITE : {}),
      },
      orderBy: { createdAt: "asc" },
      take: 20,
      select: {
        id: true,
        status: true,
        provider: true,
        amount: true,
        createdAt: true,
        paidAt: true,
      },
    });

    // دفعة المحفظة: `amount` هو الجزء النقدي وحده، وحصة المرشد محسوبة على قيمة
    // البيع كاملة. بلا هذا التفصيل تبدو حصة المرشد أكبر ممّا دفعه العميل.
    const walletOrder = await this.prisma.studentWalletOrder.findUnique({
      where: { paymentId: payment.id },
      select: { totalMinor: true, walletMinor: true, externalMinor: true, status: true },
    });

    const drift = walletOrder ? this.walletShareDrift(payment, walletOrder.externalMinor) : null;

    return {
      ...payment,
      bootcampSeatOrder: adminSeatOrder(seatOrder, payment.metadata),
      attempts,
      mentorShareCorrection: drift
        ? {
            stored: minorToDecimalSar(drift.storedMinor),
            expected: minorToDecimalSar(drift.expectedMinor),
            overpaid: minorToDecimalSar(drift.overpaidMinor),
            blockedReason: this.shareCorrectionBlocker(payment, walletOrder!.status),
          }
        : null,
      walletFunding: walletOrder
        ? {
            total: minorToDecimalSar(walletOrder.totalMinor),
            wallet: minorToDecimalSar(walletOrder.walletMinor),
            external: minorToDecimalSar(walletOrder.externalMinor),
            status: walletOrder.status,
          }
        : null,
      diagnosis: diagnosePayment(payment, attempts),
    };
  }

  private walletShareDrift(payment: Payment, externalMinor: bigint) {
    return mentorShareDrift({
      storedShare: payment.mentorShareAmount?.toString() ?? null,
      sharePct: payment.mentorSharePctSnapshot?.toString() ?? null,
      externalMinor,
    });
  }

  /**
   * ما يمنع تصحيح الحصة آلياً. الاسترداد (كلّي أو جزئي) والتسوية الجارية
   * يقيّدان حصة المرشد بمسارهما، فتعديلها تحتهما يُفسد المقاصّة — تُراجَع يدوياً.
   */
  private shareCorrectionBlocker(payment: Payment, orderStatus: string): string | null {
    const meta = (payment.metadata ?? {}) as Record<string, unknown>;
    if (payment.status !== "PAID") return "PAYMENT_NOT_PAID";
    if (!payment.earningMentorId) return "NO_MENTOR";
    if (payment.settlementPending) return "SETTLEMENT_PENDING";
    if (orderStatus !== "FUNDED") return "WALLET_ORDER_NOT_FUNDED";
    const refunded = typeof meta.gatewayRefundedMinor === "string" && meta.gatewayRefundedMinor !== "0";
    if (refunded || meta.walletRefundIntent || meta.walletFundingRefundAt || meta.walletSettlementReviewAt) {
      return "REFUND_IN_PROGRESS";
    }
    return null;
  }

  /**
   * يصحّح حصة مرشد حُفظت على قيمة البيع (قبل 1.85.0) إلى القاعدة: النسبة ×
   * النقد المدفوع. في معاملة واحدة: تُخفَّض حصة الدفعة، ويُقيَّد الفرق خصماً
   * في محفظة المرشد بمرجع مستقلّ (`mentor-share-correction:<id>`).
   *
   * المرجع المستقل مقصود: عكس الحصة عند الاسترداد يقيّد `DEBIT` بمرجع الدفعة
   * نفسها وبالحصة المصحَّحة، فيصفو الدفتر صفراً (١٦٫٠٠ − ١١٫٣٨ − ٤٫٦٢).
   * متكرّر الأمان: الطلب الثاني يجد الحصة صحيحة فيعيد `corrected: false`.
   */
  async correctWalletMentorShare(paymentId: string, actorId: string) {
    return this.paymentLock.run(paymentId, async () => {
      const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
      if (!payment) throw new NotFoundException("الدفعة غير موجودة");
      const order = await this.prisma.studentWalletOrder.findUnique({
        where: { paymentId },
        select: { externalMinor: true, status: true },
      });
      if (!order) throw new BadRequestException("الدفعة غير مموّلة من المحفظة");
      const drift = this.walletShareDrift(payment, order.externalMinor);
      if (!drift) return { corrected: false as const, mentorShareAmount: payment.mentorShareAmount?.toString() ?? null };
      // الحساب لا يُنتج حصة أقل من الصحيح؛ نقصٌ يعني بيانات لا نفهمها فلا نلمسها.
      if (drift.overpaidMinor < 0n) throw new ConflictException("MENTOR_SHARE_UNDERSTATED");
      const blocked = this.shareCorrectionBlocker(payment, order.status);
      if (blocked) throw new ConflictException(blocked);

      const expected = minorToDecimalSar(drift.expectedMinor);
      const overpaid = minorToDecimalSar(drift.overpaidMinor);
      await this.prisma.$transaction(async (tx) => {
        // شرط الحصة القديمة في التحديث نفسه: سباقٌ مع تصحيح آخر لا يخصم مرتين.
        const updated = await tx.payment.updateMany({
          where: { id: paymentId, mentorShareAmount: payment.mentorShareAmount },
          data: {
            mentorShareAmount: expected,
            metadata: {
              ...((payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
              mentorShareCorrection: {
                from: minorToDecimalSar(drift.storedMinor),
                to: expected,
                rule: "cash-only",
                actorId,
                at: new Date().toISOString(),
              },
            },
          },
        });
        if (updated.count !== 1) throw new ConflictException("PAYMENT_CHANGED");
        const wallet = await tx.wallet.findUnique({ where: { userId: payment.earningMentorId! } });
        const credit = wallet
          ? await tx.walletTransaction.findFirst({
              where: { walletId: wallet.id, type: "CREDIT", referenceId: paymentId },
            })
          : null;
        // بلا قيد إيداع (تسوية لم تكتمل) يكفي تصحيح الدفعة: الإيداع اللاحق يقرأ المصحَّح.
        if (!wallet || !credit) return;
        await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            type: "DEBIT",
            amount: overpaid,
            referenceId: `mentor-share-correction:${paymentId}`,
            description: "تصحيح حصة مرشد: تُحسب على المبلغ المدفوع لا على رصيد المحفظة",
          },
        });
        await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: { decrement: overpaid } },
        });
      });
      this.logger.log(`صُحّحت حصة المرشد للدفعة ${paymentId}: ${minorToDecimalSar(drift.storedMinor)} → ${expected}`);
      return { corrected: true as const, mentorShareAmount: expected, overpaid };
    });
  }

  /**
   * ملخّص اللوحة الرئيسية.
   *
   * - الحدود بتوقيت الرياض، كمنحنى الإيراد وصفحة التقارير (`riyadhPeriodStarts`).
   * - المبالغ أرقام لا `Decimal`: مجموع Prisma يُسلسَل نصّاً (`"2996.28"`)، فكان
   *   المكوّن يعرضه كما هو بأرقام لاتينية بلا فواصل بجوار أرقام التقارير العربية.
   * - «معلّقة» تُقسَم بالعمر كما في صفحة المعاملات: «قيد الدفع» (أقل من
   *   `CHECKOUT_IN_PROGRESS_MS`) و«لم تكتمل» (تُركت). العدّ الكلّي يبقى للتوافق.
   */
  async adminSummary() {
    const now = new Date();
    const { startOfToday, startOfMonth, startOfYear } = riyadhPeriodStarts(now);
    const inProgressSince = new Date(now.getTime() - CHECKOUT_IN_PROGRESS_MS);

    const [today, month, year, total, pending, pendingInProgress, failed] =
      await this.prisma.$transaction([
        this.prisma.payment.aggregate({
          where: { status: "PAID", paidAt: { gte: startOfToday } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.aggregate({
          where: { status: "PAID", paidAt: { gte: startOfMonth } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.aggregate({
          where: { status: "PAID", paidAt: { gte: startOfYear } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.aggregate({
          where: { status: "PAID" },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.count({ where: { status: "PENDING" } }),
        this.prisma.payment.count({
          where: { status: "PENDING", createdAt: { gte: inProgressSince } },
        }),
        this.prisma.payment.count({ where: { status: "FAILED" } }),
      ]);

    return {
      todayRevenue: Number(today._sum.amount ?? 0),
      monthRevenue: Number(month._sum.amount ?? 0),
      yearRevenue: Number(year._sum.amount ?? 0),
      totalRevenue: Number(total._sum.amount ?? 0),
      paidCount: total._count,
      todayPaidCount: today._count,
      monthPaidCount: month._count,
      yearPaidCount: year._count,
      pendingCount: pending,
      pendingInProgressCount: pendingInProgress,
      pendingAbandonedCount: pending - pendingInProgress,
      failedCount: failed,
    };
  }

  private webOrigin(): string {
    return this.config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000";
  }

  private callbackUrl(paymentId: string, returnPath = "/payment/callback"): string {
    return `${this.webOrigin()}${returnPath}?paymentId=${paymentId}`;
  }

  /** صفحة نتيجة الدفع في الواجهة، بالحالة النهائية جاهزة للعرض. */
  resultUrl(payment: Payment): string {
    const web =
      this.config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000";
    const path = paymentReturnPath(payment) ?? "/payment/callback";
    return `${web}${path}?paymentId=${payment.id}&status=${payment.status.toLowerCase()}`;
  }

  /**
   * علنيّة لتستعملها `ManualPaymentsService`: التحويل البنكي يجب أن يمرّ على
   * **نفس** خطّ التسوية لا على نسخةٍ منه — نسختان تعنيان أن أي إصلاح في
   * إحداهما يفوت الأخرى.
   */
  async settlePayment(
    payment: Payment,
    paid: boolean,
  ): Promise<Payment> {
    return this.paymentLock.run(payment.id, async () => {
      const current = await this.prisma.payment.findUnique({
        where: { id: payment.id },
      });
      if (!current) throw new NotFoundException("الدفعة غير موجودة");
      return this.settlePaymentLocked(current, paid);
    });
  }

  private async settlePaymentLocked(
    payment: Payment,
    paid: boolean,
  ): Promise<Payment> {
    if (payment.status === "REFUNDED") return payment;
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    if (metadata.walletFundingRefundAt) return paid ? this.retryWalletFundingRefund(payment) : payment;
    if (!paid) {
      if (payment.status === "PAID" || payment.status === "FAILED")
        return payment;
      // محاولة StreamPay الفاشلة لا تُبطل رابطها: المشتري يعيد المحاولة على
      // الرابط نفسه، فتبقى العملية مفتوحة له حتى ينتهي الرابط. غير ذلك يُغلق.
      const linkStillPayable =
        ((payment.metadata as Record<string, unknown> | null)?.studentWalletOrderId || payment.provider === "STREAMPAY") &&
        !!payment.moyasarPaymentId &&
        !payment.linkDeactivatedAt &&
        !payment.checkoutClosedAt;
      const failedPayment = await this.prisma.payment.update({
          where: { id: payment.id },
        data: {
          status: "FAILED",
          ...(linkStillPayable ? {} : { checkoutKey: null }),
        },
      });
      // تحرير ما حجزه المنتج — فشله لا يغيّر حقيقة أن الدفع فشل.
      await Promise.resolve()
        .then(() => this.products?.forPayment(payment)?.failed?.(failedPayment))
        .catch((error: unknown) =>
          this.logger.error(`فشل الدفعة ${payment.id}: معالج المنتج: ${String(error)}`),
        );
      return failedPayment;
    }
    if (payment.status === "PAID" && !payment.settlementPending) return payment;
    /*
     * تسوية متأخرة: وصل المال بعد أن أُغلقت العملية وحُرِّر حجزها (دفعةٌ كانت
     * جارية لحظة إيقاف الرابط ثم اكتملت بعد المهلة). السياسة المعتمدة
     * (2026-10-18): المال وصل ⇒ يُمنح الوصول كما في تجاوز المقاعد، وتُعلَّم
     * الدفعة ويُبلَّغ الأدمن — لا استرداد آلي، ولا تجاوز صامت للحصة.
     */
    const lateSettlement = !!payment.checkoutClosedAt;
    const paidData: Prisma.PaymentUpdateInput = {
        status: "PAID",
        paidAt: payment.paidAt ?? new Date(),
        settlementPending: true,
        settlementRetryAt: new Date(),
        checkoutKey: null,
        ...(lateSettlement && !metadata.lateSettlementAt
          ? { metadata: { ...metadata, lateSettlementAt: new Date().toISOString() } }
          : {}),
    };
    const updated = typeof metadata.studentWalletOrderId === 'string'
      ? await this.prisma.$transaction(async tx => {
          if (!this.studentWallet) throw new ConflictException('WALLET_SETTLEMENT_UNAVAILABLE');
          const order = await tx.studentWalletOrder.findUnique({ where: { paymentId: payment.id } });
          if (!order || order.userId !== payment.userId || order.courseId !== payment.courseId ||
              decimalSarToMinor(payment.amount.toString()) !== order.externalMinor) throw new ConflictException('WALLET_FUNDING_MISMATCH');
          if (order.status !== 'FUNDED') {
            const command = { userId: payment.userId, sourceId: order.id, reason: `استخدام الرصيد في شراء معسكر: ${walletOrderTitle(order)}` };
            if (order.status === 'PENDING' && !order.holdId && order.externalMinor > 0n) {
              try {
                await this.studentWallet.spend({ ...command, amountMinor: order.walletMinor, businessKey: `order:${order.id}:spend` }, tx);
              } catch (error) {
                // These eligibility checks happen before any wallet postings. Unexpected errors roll back and retry settlement.
                if (!(error instanceof ConflictException || error instanceof ForbiddenException || error instanceof NotFoundException) ||
                    !['INSUFFICIENT_AVAILABLE_BALANCE', 'WALLET_FROZEN', 'WALLET_OWNER_INACTIVE', 'WALLET_OWNER_NOT_FOUND', 'WALLET_SPENDENABLED_DISABLED'].includes(error.message)) throw error;
                return tx.payment.update({ where: { id: payment.id }, data: {
                  status: 'PENDING', settlementPending: true, settlementRetryAt: new Date(),
                  metadata: { ...metadata, walletFundingRefundAt: new Date().toISOString(), walletFundingFailure: error.message },
                } });
              }
            } else {
              const hold = order.holdId ? await tx.studentWalletHold.findUnique({ where: { id: order.holdId } }) : null;
              if (!hold || order.status !== 'RESERVED' || hold.status !== 'RESERVED') return null;
              await this.studentWallet.capture({ ...command, holdId: hold.id, businessKey: `order:${order.id}:capture` }, tx);
            }
            await tx.studentWalletOrder.update({ where: { id: order.id }, data: { status: 'FUNDED' } });
          }
          return tx.payment.update({ where: { id: payment.id }, data: paidData });
        })
      : await this.prisma.payment.update({ where: { id: payment.id }, data: paidData });
    if (!updated) {
      await this.walletSettlementReview(payment);
      return payment;
    }
    if ((updated.metadata as Record<string, unknown> | null)?.walletFundingRefundAt) {
      return this.retryWalletFundingRefund(updated);
    }
    const saleAmount = await this.saleAmount(updated);
    let failed = false;
    const step = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        failed = true;
        this.logger.error(`تسوية ${payment.id}: ${name}: ${String(error)}`);
      }
    };
    if (!payment.accessGrantedAt)
      await step("منح الوصول", async () => {
        const product = this.products?.forPayment(payment);
        if (product) {
          await product.grant(updated);
        } else if (payment.type === "ONE_TIME" && payment.courseId) {
          await this.enrollments.enrollAfterPayment(
            payment.userId,
            payment.courseId,
          );
          await this.bootcamps.noteOversellAtSettlement(
            payment.courseId,
            payment.userId,
          );
        } else if (payment.type === "SUBSCRIPTION" && payment.subscriptionId) {
          const sub = await this.subscriptions.activate(payment.subscriptionId);
          if (sub.ambassadorId && Number(payment.amount) > 0)
            await this.ambassadors.recordReferral({
              ambassadorId: sub.ambassadorId,
              subscriptionId: sub.id,
              referredUserId: payment.userId,
            });
        }
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { accessGrantedAt: new Date() },
        });
      });
    // دفعتان مدفوعتان للمعسكر نفسه (رابطٌ مستبدَل دُفع متأخراً، أو تحويلٌ بنكي
    // ودفعٌ إلكتروني)، أو تحويلٌ قُيِّد وللطالب عملية إلكترونية لم تُحسم: لا
    // يُمنع مالٌ وصل، لكنه لا يمرّ صامتاً — يُعلَّم ويُبلَّغ الأدمن ليقرّر
    // الاسترداد. الوصول يبقى سليماً: الاسترداد يخصّ الدفعة (F-03).
    if (payment.type === "ONE_TIME" && payment.courseId)
      await step("كشف تداخل مصادر الدفع", async () => {
        const meta = (updated.metadata ?? {}) as Record<string, unknown>;
        const overlaps = Array.isArray(meta.overlapsOnlinePaymentIds)
          ? (meta.overlapsOnlinePaymentIds as string[])
          : [];
        const duplicate = await this.prisma.payment.findFirst({
          where: {
            userId: payment.userId,
            courseId: payment.courseId,
            type: "ONE_TIME",
            status: "PAID",
            id: { not: payment.id },
          },
          orderBy: { paidAt: "asc" },
          select: { id: true },
        });
        if (!duplicate && overlaps.length === 0) return;
        if (duplicate && meta.duplicateOfPaymentId !== duplicate.id) {
          const current = await this.prisma.payment.findUnique({
            where: { id: payment.id },
            select: { metadata: true },
          });
          await this.prisma.payment.update({
            where: { id: payment.id },
            data: {
              metadata: {
                ...((current?.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
                duplicateOfPaymentId: duplicate.id,
              },
            },
          });
        }
        await this.notifications.notifyAdmins({
          type: "PAYMENT",
          title: duplicate
            ? "دفعتان مدفوعتان للمعسكر نفسه — راجع الاسترداد"
            : "تحويل بنكي قُيِّد وللطالب دفع إلكتروني لم يُحسم",
          message: duplicate
            ? `الدفعة ${payment.id} سُوّيت وللطالب دفعة مدفوعة أخرى (${duplicate.id}) للمعسكر نفسه. الوصول سليم؛ قرّر استرداد إحداهما.`
            : `الدفعة ${payment.id} قُيِّدت وللطالب عمليات إلكترونية لم تُغلق بعد (${overlaps.join("، ")}). إن اكتملت إحداها ستظهر دفعة مكرّرة.`,
          data: { paymentId: payment.id, duplicateOf: duplicate?.id ?? null, overlaps },
          dedupeKey: `payment:${payment.id}:payment-overlap`,
        });
      });
    let couponOverQuota = false;
    if (payment.couponId)
      await step("تسجيل الكوبون", async () => {
        const redemption = await this.coupons.recordRedemption({
          couponId: payment.couponId!,
          userId: payment.userId,
          paymentId: payment.id,
          discountAmount: Number(payment.discountAmount ?? 0),
        });
        if (!redemption?.overQuota) return;
        couponOverQuota = true;
        const current = await this.prisma.payment.findUnique({
          where: { id: payment.id },
          select: { metadata: true },
        });
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            metadata: {
              ...((current?.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
              couponOverQuota: true,
            },
          },
        });
      });
    if (lateSettlement || couponOverQuota)
      await step("تنبيه التسوية المتأخرة", () =>
        this.notifications.notifyAdmins({
          type: "PAYMENT",
          title: couponOverQuota
            ? "دفعة متأخرة تجاوزت حدّ الكوبون"
            : "دفعة وصلت بعد إغلاق عمليتها",
          message:
            `الدفعة ${payment.id} سُوّيت ${lateSettlement ? "بعد إغلاق عملية الدفع وتحرير حجزها" : ""}` +
            `${couponOverQuota ? " وتجاوز بها الكوبون حدّه" : ""}. راجع حالة العملية والمقاعد المتاحة.`,
          data: { paymentId: payment.id },
          dedupeKey: `payment:${payment.id}:late-settlement`,
        }),
      );
    if (saleAmount > 0 && payment.earningMentorId && payment.mentorShareAmount)
      await step("حصة المرشد", () =>
        this.wallet.creditMentorShare({
          mentorId: payment.earningMentorId!,
          paymentId: payment.id,
          amount: Number(payment.mentorShareAmount),
        }),
      );
    if (saleAmount > 0 && payment.ambassadorCode && payment.type === "ONE_TIME")
      await step("عملية السفير", () => this.ambassadors.recordSale({ ...updated, amount: new Prisma.Decimal(saleAmount) }));
    const cashback = metadata.cashback as { awardMinor?: string; rateBps?: number; capMinor?: string; eligibleExternalMinor?: string; delayDays?: number; refundNotBefore?: string | null } | undefined;
    if (this.studentWallet && cashback?.awardMinor && BigInt(cashback.awardMinor) > 0n)
      await step('مكافأة المحفظة', async () => {
        const delayedUntil = (updated.paidAt ?? new Date()).getTime() + Math.max(7, cashback.delayDays ?? 7) * 86_400_000;
        const refundableUntil = cashback.refundNotBefore ? Date.parse(cashback.refundNotBefore) : delayedUntil;
        await this.studentWallet!.awardCashback({ userId: payment.userId, sourceId: `payment:${payment.id}:cashback`,
          businessKey: `payment:${payment.id}:cashback`, eligibleExternalMinor: cashback.eligibleExternalMinor!, reason: `كاش باك بعد ${payment.description ?? "شراء معسكر"}`,
          rateBps: cashback.rateBps!, capMinor: cashback.capMinor ?? undefined,
          availableAt: new Date(Math.max(delayedUntil, refundableUntil)) });
        // A partial refund synchronized before this step ran must not leave the full award.
        const refunded = ((await this.prisma.payment.findUnique({ where: { id: payment.id }, select: { metadata: true } }))?.metadata as Record<string, unknown> | null)?.gatewayRefundedMinor;
        if (typeof refunded === "string") await this.studentWallet!.adjustCashbackForRefund({ userId: payment.userId,
          sourceId: `payment:${payment.id}:cashback`, businessKey: `payment:${payment.id}:cashback:refund-sync`, cumulativeRefundedMinor: refunded });
      });
    for (const eventType of ["FIRST_PURCHASE", "PURCHASE_COUNT"] as const) {
      await step("وسام الشراء", () =>
        this.badges.dispatch({
          userId: payment.userId,
          eventType,
          sourceEventId: `payment:${payment.id}:${eventType}`,
          data: {
            paymentId: payment.id,
            amount: saleAmount,
            courseId: payment.courseId ?? undefined,
          },
        }),
      );
    }
    await step("إشعار الدفع", () =>
      this.notifications.create({
        userId: payment.userId,
        type: "PAYMENT",
        title: "تم استلام الدفع",
        message: `تم تأكيد دفعتك بمبلغ ${saleAmount} ${payment.currency}`,
        data: { paymentId: payment.id },
        dedupeKey: `payment:${payment.id}:paid`,
      }),
    );
    // تنبيه الأدمن (داخل المنصة + جواله) — خارج `step` عمداً: فشله لا يجعل
    // التسوية «تحتاج استكمالاً»، والمفتاح الفريد يمنع تكراره في إعادة المحاولة.
    if (saleAmount > 0) await this.notifyAdminsOfSale(updated, saleAmount);
    // Independent from notification delivery: a failed notification cannot prevent the invoice.
    await step("الفاتورة والإيصال", () => this.emailReceipt(updated));
    await this.completeSettlementAttempt(payment.id, failed);
    return { ...updated, settlementPending: failed };
  }

  /** «عملية دفع جديدة» للأدمن: من دفع، كم، ولأي شيء. */
  private async notifyAdminsOfSale(payment: Payment, amount: number): Promise<void> {
    try {
      const buyer = await this.prisma.user.findUnique({
        where: { id: payment.userId },
        select: { fullName: true },
      });
      const item = payment.description?.trim() ||
        (payment.type === "SUBSCRIPTION" ? "اشتراك" : "طلب شراء");
      const via = payment.provider === "OFFLINE" ? " (تحويل بنكي)"
        : payment.provider === "TABBY" ? " (تابي)" : "";
      await this.notifications.notifyAdmins({
        type: "PAYMENT",
        title: "عملية دفع جديدة",
        message: `${buyer?.fullName?.trim() || "مستخدم"} دفع ${amount} ${payment.currency}${via} — ${item}`,
        data: { paymentId: payment.id, link: "/admin/transactions" },
        dedupeKey: `payment:${payment.id}:admin-sale`,
      });
    } catch (error) {
      this.logger.warn(`تعذّر تنبيه الأدمن بالدفعة ${payment.id}: ${String(error)}`);
    }
  }

  private async completeSettlementAttempt(
    paymentId: string,
    failed: boolean,
  ): Promise<void> {
    await this.prisma.payment.update({
      where: { id: paymentId },
      data: {
        settlementPending: failed,
        settlementRetryAt: failed ? new Date(Date.now() + 60_000) : null,
      },
    });
    if (failed)
      await this.notifications.notifyAdmins({
        type: "PAYMENT",
        title: "عملية مالية تحتاج استكمالاً",
        message: `تعثّرت بعض خطوات العملية ${paymentId}. ستُعاد المحاولة تلقائياً؛ راجعها إذا استمر التعثّر.`,
        data: { paymentId },
        dedupeKey: `payment:${paymentId}:reconciliation`,
      });
  }

  @Cron("43 * * * * *", { name: "payment-reconciliation" })
  async retryPendingSettlements(): Promise<void> {
    const candidates = await this.prisma.payment.findMany({
      where: {
        settlementPending: true,
        OR: [
          { settlementRetryAt: null },
          { settlementRetryAt: { lte: new Date() } },
        ],
        status: { in: ["PAID", "REFUNDED", "PENDING", "FAILED"] },
      },
      orderBy: [{ settlementRetryAt: "asc" }, { id: "asc" }],
      take: 50,
    });
    for (const candidate of candidates) {
      try {
        await this.paymentLock.run(candidate.id, async () => {
          const current = await this.prisma.payment.findUnique({
            where: { id: candidate.id },
          });
          if (!current?.settlementPending) return;
          if ((current.metadata as Record<string, unknown> | null)?.walletFundingRefundAt)
            await this.retryWalletFundingRefund(current);
          else if (current.status === "REFUNDED")
            await this.refundPaymentLocked(current);
          else if (current.status === "PAID")
            await this.settlePaymentLocked(current, true);
        });
      } catch (error) {
        this.logger.error(`تعذّر استكمال ${candidate.id}: ${String(error)}`);
      }
    }
  }

  /**
   * Finality evidence for mixed wallet orders whose hold review is due.
   *
   * Reads the link and every attempt on it, records the verdict on the payment, settles a
   * collected payment through the normal path, and escalates anything else. It **never
   * releases** a hold: StreamPay documents no settlement bound, so a release needs an
   * approved policy and a human. One worker database-wide.
   */
  @Cron("57 */10 * * * *", { name: "wallet-hold-finality-review" })
  async reviewWalletHolds(now: Date = new Date()): Promise<number> {
    if (!this.studentWallet) return 0;
    const run = await this.paymentLock.runSingleton("wallet-hold-finality-review", async () => {
      const holds = await this.prisma.studentWalletHold.findMany({
        where: { status: "RESERVED", nextReviewAt: { lte: now } }, orderBy: { nextReviewAt: "asc" }, take: 50,
      });
      let reviewed = 0;
      for (const hold of holds) {
        try { await this.reviewWalletHold(hold.id, now); reviewed++; }
        catch (error) { this.logger.error(`wallet hold review failed ${hold.id}: ${String(error)}`); }
      }
      return reviewed;
    });
    return run.skipped ? 0 : run.result;
  }

  private async reviewWalletHold(holdId: string, now: Date): Promise<FinalityState | null> {
    const later = (ms: number) => this.prisma.studentWalletHold.updateMany({
      where: { id: holdId, status: "RESERVED" }, data: { nextReviewAt: new Date(now.getTime() + ms) },
    });
    const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId } });
    const payment = order?.paymentId ? await this.prisma.payment.findUnique({ where: { id: order.paymentId } }) : null;
    if (!order || !payment) { await later(6 * 3_600_000); return null; }
    if (payment.status === "PAID" || payment.status === "REFUNDED") {
      // A settled payment with a still-reserved hold is a ledger inconsistency, not a finality question.
      await this.escalateWalletHold(payment.id, holdId, "UNKNOWN", `الدفعة ${payment.status} والحجز ما زال قائماً`);
      await later(6 * 3_600_000);
      return "UNKNOWN";
    }
    const { assessment } = await this.walletFinalityEvidence(payment, order.externalMinor, now);
    if (assessment.state === "COLLECTED") await this.reconcileFromGateway(payment);
    else if (assessment.state === "RELEASE_CANDIDATE")
      await this.escalateWalletHold(payment.id, holdId, assessment.state,
        "الرابط مغلق ولا تحصيل ولا محاولة جارية منذ أكثر من 24 ساعة. لا يُحرَّر الحجز تلقائياً: نهائية StreamPay غير موثّقة.");
    else if (assessment.state === "UNKNOWN" || assessment.state === "REFUNDED")
      await this.escalateWalletHold(payment.id, holdId, assessment.state, assessment.reason);
    const quietLeft = assessment.quietUntil ? Date.parse(assessment.quietUntil) - now.getTime() : 0;
    await later(assessment.state === "OPEN" || assessment.state === "IN_FLIGHT" ? 15 * 60_000
      : assessment.state === "QUIET" ? Math.max(quietLeft, 15 * 60_000) : 6 * 3_600_000);
    return assessment.state;
  }

  /**
   * Fresh provider evidence for the external leg of a wallet order, recorded on the payment
   * (`metadata.walletFinality`). Provider reads happen outside the payment lock.
   */
  async walletFinalityEvidence(payment: Payment, externalMinor: bigint, now: Date = new Date()): Promise<{
    assessment: FinalityAssessment; link: PaymentLinkState | null; attempts: LinkPaymentObservation[]; checkedAt: string;
  }> {
    const gateway = this.providerFor(payment);
    const prior = (payment.metadata as { walletFinality?: { closedAt?: string | null } } | null)?.walletFinality;
    let assessment: FinalityAssessment;
    let link: PaymentLinkState | null = null;
    let attempts: LinkPaymentObservation[] = [];
    if (!payment.moyasarPaymentId || !gateway?.inspectPaymentLink || !gateway.listLinkPayments) {
      // No provider link id: the creation response may have been lost after the link existed.
      assessment = { state: "UNKNOWN", reason: "no provider link to inspect", closedAt: null, quietUntil: null };
    } else {
      try {
        [link, attempts] = await Promise.all([
          gateway.inspectPaymentLink(payment.moyasarPaymentId), gateway.listLinkPayments(payment.moyasarPaymentId),
        ]);
        assessment = assessFinality({ link, payments: attempts, expectedMinor: externalMinor, now,
          firstClosedAt: payment.linkDeactivatedAt ?? (prior?.closedAt ? new Date(prior.closedAt) : null) });
      } catch (error) {
        assessment = { state: "UNKNOWN", reason: `provider read failed: ${String(error).slice(0, 120)}`, closedAt: prior?.closedAt ?? null, quietUntil: null };
      }
    }
    const checkedAt = now.toISOString();
    // Recording is informational: if a webhook or a decision holds the payment lock right
    // now, skip the write rather than fail the read (the verdict is still returned).
    await this.paymentLock.run(payment.id, async () => {
      const current = await this.prisma.payment.findUnique({ where: { id: payment.id } });
      if (!current) return;
      const metadata = (current.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
      await this.prisma.payment.update({ where: { id: payment.id }, data: {
        metadata: { ...metadata, walletFinality: { ...assessment, checkedAt } },
      } });
    }).catch((error: unknown) => {
      if (!(error instanceof ServiceUnavailableException)) throw error;
    });
    return { assessment, link, attempts, checkedAt };
  }

  /**
   * Release a mixed-order hold after an approved two-person review. Everything is re-checked
   * under the payment lock, which webhooks and reconciliation also take: a late success that
   * got there first leaves the payment PAID and this refuses; one arriving after finds the
   * share released and becomes a late-payment case (never access, never a wallet debit).
   */
  async executeWalletHoldRelease(holdId: string, reviewId: string): Promise<{ journalId: string; paymentId: string }> {
    if (!this.studentWallet) throw new ConflictException("WALLET_SETTLEMENT_UNAVAILABLE");
    const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId } });
    if (!order?.paymentId) throw new ConflictException("HOLD_WITHOUT_ORDER");
    return this.paymentLock.run(order.paymentId, () => this.studentWallet!.transaction(async (tx) => {
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: order.paymentId! } });
      const current = await tx.studentWalletOrder.findUniqueOrThrow({ where: { id: order.id } });
      const hold = await tx.studentWalletHold.findUniqueOrThrow({ where: { id: holdId } });
      const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
      if (payment.status === "PAID" || payment.status === "REFUNDED" || metadata.walletSettlementReviewAt)
        throw new ConflictException("PAYMENT_SETTLED_OR_UNDER_REVIEW");
      if (current.status !== "RESERVED" || hold.status !== "RESERVED") throw new ConflictException("HOLD_NOT_RESERVED");
      const result = await this.studentWallet!.release({ userId: payment.userId, holdId, finalityConfirmed: true,
        businessKey: `review:${reviewId}:release`, sourceId: order.id, reason: "إعادة رصيد محجوز لطلب لم يكتمل دفعه" }, tx);
      await tx.studentWalletOrder.update({ where: { id: order.id }, data: { status: "RELEASED" } });
      await tx.payment.update({ where: { id: payment.id }, data: {
        status: "FAILED", checkoutKey: null, checkoutClosedAt: payment.checkoutClosedAt ?? new Date(),
        metadata: { ...metadata, walletHoldReleasedAt: new Date().toISOString(), walletHoldReleaseReviewId: reviewId },
      } });
      return { journalId: result.journalId, paymentId: payment.id };
    }, undefined, order.userId));
  }

  /** Provider truth for a late external payment: status, amount and cumulative refunds. */
  async latePaymentEvidence(paymentId: string): Promise<{ payment: Payment; state: ProviderPaymentState | null; error?: string }> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException("PAYMENT_NOT_FOUND");
    const gateway = this.providerFor(payment);
    const providerPaymentId = (payment.metadata as Record<string, unknown> | null)?.verifiedProviderPaymentId;
    if (!gateway?.inspectPayment || typeof providerPaymentId !== "string") return { payment, state: null, error: "no verified provider payment id" };
    try { return { payment, state: await gateway.inspectPayment(providerPaymentId) }; }
    catch (error) { return { payment, state: null, error: String(error).slice(0, 120) }; }
  }

  /**
   * Refund a late external payment to its source after an approved review. Never twice:
   * the provider's cumulative refunded figure is re-read under the lock, and the intent is
   * recorded before the call. An ambiguous failure (network) leaves the intent REQUESTED and
   * blocks another submission until the provider confirms completion. A zero cumulative
   * refunded amount, even after a long delay, does not prove that the original request failed.
   * Never touches the wallet and never grants access.
   */
  async executeLatePaymentRefund(paymentId: string, reviewId: string, note: string): Promise<{ alreadyRefunded: boolean }> {
    return this.paymentLock.run(paymentId, async () => {
      const result = await this.refundUnfundedWalletPayment(paymentId, note, reviewId);
      if (!result) throw new ConflictException("REFUND_OUTCOME_PENDING");
      return { alreadyRefunded: result.alreadyRefunded };
    });
  }

  private async retryWalletFundingRefund(payment: Payment): Promise<Payment> {
    try {
      const result = await this.refundUnfundedWalletPayment(payment.id, "تعذّر خصم حصة المحفظة بعد نجاح دفع البطاقة");
      if (result) {
        await this.notifications.create({
          userId: payment.userId, type: "PAYMENT", title: "تم استرداد دفعة البطاقة",
          message: "تعذّر إكمال الشراء برصيد المحفظة، فأُعيد مبلغ البطاقة إلى وسيلة الدفع الأصلية.",
          data: { paymentId: payment.id }, dedupeKey: `payment:${payment.id}:wallet-funding-refund`,
        }).catch((error: unknown) => this.logger.warn(`Refund notification ${payment.id}: ${String(error)}`));
        return result.payment;
      }
    } catch (error) {
      this.logger.warn(`Wallet funding refund ${payment.id}: ${String(error)}`);
    }
    return this.prisma.payment.update({ where: { id: payment.id }, data: {
      settlementRetryAt: new Date(Date.now() + 60_000),
    } });
  }

  /** Called under the payment lock by the automatic refund and legacy review paths. */
  private async refundUnfundedWalletPayment(paymentId: string, note: string, reviewId?: string) {
    const { payment, state, error } = await this.latePaymentEvidence(paymentId);
    const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
    const eligible = reviewId
      ? metadata.walletSettlementReviewAt && !metadata.walletFundingRefundAt
      : metadata.walletFundingRefundAt;
    if (!eligible || payment.status === "PAID" || payment.status === "REFUNDED")
      throw new ConflictException("NOT_A_LATE_PAYMENT_CASE");
    const external = decimalSarToMinor(payment.amount.toString());
    if (!state || state.amountMinor !== external || state.refundedMinor === null)
      throw new ConflictException(`PROVIDER_EVIDENCE_UNAVAILABLE${error ? `: ${error}` : ""}`);
    const review = reviewId ? { reviewId } : {};
    const close = async (alreadyRefunded: boolean) => {
      const closed = await this.prisma.$transaction(async (tx) => {
        await tx.studentWalletOrder.updateMany({ where: { paymentId: payment.id }, data: { status: "LATE_PAYMENT_REFUNDED" } });
        return tx.payment.update({ where: { id: payment.id }, data: {
          status: "REFUNDED", refundedAt: payment.refundedAt ?? new Date(), settlementPending: false,
          checkoutKey: null, checkoutClosedAt: payment.checkoutClosedAt ?? new Date(), settlementRetryAt: null,
          metadata: { ...metadata, lateRefund: { state: "CONFIRMED", ...review, alreadyRefunded, confirmedAt: new Date().toISOString() } },
        } });
      });
      return { alreadyRefunded, payment: closed };
    };
    if (state.refundedMinor >= external) return close(true);
    const prior = metadata.lateRefund as { state?: string } | undefined;
    if (prior?.state === "REQUESTED") return null;
    if (!["SUCCEEDED", "SETTLED"].includes(state.status)) throw new ConflictException(`PROVIDER_STATUS_${state.status}`);
    if (state.refundedMinor > 0n) throw new ConflictException("PARTIALLY_REFUNDED_AT_PROVIDER");
    const gateway = this.providerFor(payment);
    if (!gateway || !payment.moyasarPaymentId) throw new ConflictException("GATEWAY_UNAVAILABLE");
    await this.prisma.payment.update({ where: { id: payment.id }, data: {
      metadata: { ...metadata, lateRefund: { state: "REQUESTED", ...review, requestedAt: new Date().toISOString() } },
    } });
    try {
      const result = await gateway.refund({ providerPaymentId: payment.moyasarPaymentId, verifiedPaymentId: state.id, amount: Number(payment.amount),
        reason: "OTHER", note: note.slice(0, 400), referenceId: `late-refund-${payment.id}` });
      if (!reviewId && !result.confirmed) return null;
    } catch (failure) {
      this.logger.error(`⚠️ late-payment refund outcome unknown for ${payment.id}: ${String(failure)}`);
      await this.notifications.notifyAdmins({
        type: "PAYMENT", title: "نتيجة استرداد غير معروفة",
        message: `تعذّر تأكيد استرداد الدفعة المتأخرة ${payment.id}. لا تُعِد المحاولة قبل التحقق من لوحة البوابة.`,
        dedupeKey: `payment:${payment.id}:late-refund-unknown`, data: { paymentId: payment.id },
      }).catch(() => undefined);
      throw new ConflictException("REFUND_OUTCOME_UNKNOWN");
    }
    const refreshed = (await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).metadata as Record<string, Prisma.InputJsonValue>;
    Object.assign(metadata, refreshed);
    return close(false);
  }

  private async escalateWalletHold(paymentId: string, holdId: string, state: FinalityState, detail: string): Promise<void> {
    await this.notifications.notifyAdmins({
      type: "PAYMENT", title: "حجز محفظة يحتاج قراراً",
      message: `حجز المحفظة للدفعة ${paymentId} (${state}): ${detail}`,
      dedupeKey: `wallet-hold:${holdId}:${state}`, data: { paymentId, holdId, finality: state },
    }).catch(() => undefined);
  }

  /**
   * دورة حياة روابط الدفع (F-01 / P-01) — ثلاث مراحل لا تُدمج، يحكمها مفتاح
   * `payments.checkout.linkDeactivationMode`:
   *
   * ١. **الإيقاف** (live وحده): روابط لا تنتهي بنفسها — ما قبل 1.40.0 بلا
   *    `valid_until`، والمستبدلة قبل انتهائها — تُوقف بـPATCH، ولا يُعدّ
   *    الإيقاف مؤكَّداً إلا بحالة `INACTIVE` تعلنها البوابة. في dry-run تُسجَّل
   *    مرّة واحدة («كانت ستُوقف») مع قراءةٍ لحالتها وما حُصّل عليها.
   * ٢. **التأكيد** (dry-run وlive، قراءة فقط): رابطٌ انقضى `valid_until` الذي
   *    أرسلناه يُسأل عنه. حالةٌ لا تعلنها البوابة صراحةً (`UNKNOWN`، أو غياب
   *    `valid_until`) **غير محسومة**: تُعاد المحاولة بتراجع، لا تُحرَّر ولا تُعلَّم.
   * ٣. **التحرير** بعد مهلة من التأكيد، وبقراءة أخيرة: لا مال محصَّل على الرابط.
   *
   * أعطال البوابة تُصنَّف (`link-reconciliation.ts`): 401/403 حادثة تكامل توقف
   * الدورة كلها؛ 404 ورفضٌ دائم ⇒ مراجعة يدوية (خطأ HTTP ليس دليلاً على أن
   * لا مال حُصّل)؛ 408/429/5xx/شبكة ⇒ إعادة بتراجع أُسّي، وتصعيدٌ واحد بعد
   * استنفاد المحاولات. الروابط المتعثّرة تُؤجَّل فلا تحتكر الدفعة.
   *
   * عاملٌ واحد في كل لحظة على مستوى قاعدة البيانات (`runSingleton`)، و`off`
   * يوقف كل شيء: لا نداء للبوابة ولا تحرير.
   */
  @Cron("37 */5 * * * *", { name: "checkout-expiry" })
  async expireStaleCheckouts(now: Date = new Date()): Promise<CheckoutJobResult> {
    const run = await this.paymentLock.runSingleton("checkout-lifecycle", () =>
      this.runCheckoutLifecycle(now),
    );
    if (!run.skipped) return run.result;
    const policy = await this.checkouts.policy();
    return { ...emptyJobResult(policy.mode), skipped: "another_worker" };
  }

  private async runCheckoutLifecycle(now: Date): Promise<CheckoutJobResult> {
    const policy = await this.checkouts.policy();
    const result = emptyJobResult(policy.mode);
    if (policy.mode === "off") return result;
    // Read under the database-wide job lock; every replica observes the same
    // pause even after a restart. This internal key is not an admin setting.
    const incident = await this.prisma.setting.findUnique({
      where: { key: "internal.checkout.providerAuthPauseUntil" },
    });
    const pauseValue = incident?.value as { until?: unknown } | string | undefined;
    const until = typeof pauseValue === "string" ? pauseValue : pauseValue?.until;
    const sharedPause = typeof until === "string" ? Date.parse(until) : 0;
    this.providerPausedUntil = Math.max(this.providerPausedUntil, sharedPause || 0);
    if (now.getTime() < this.providerPausedUntil) {
      return { ...result, skipped: "integration_paused" };
    }
    // The pause has elapsed: this run is the probe; a new 401/403 re-arms it.
    this.providerPausedUntil = 0;
    const mode = policy.mode;
    const providers = [this.provider].filter(
      (gateway) => typeof gateway.inspectPaymentLink === "function",
    ).map((gateway) => gateway.name);
    const tally: JobTally = { result, newlyFlagged: {}, escalated: 0 };

    try {
      for (const candidate of await this.checkouts.linksToDeactivate(now, policy, providers, {
        skipDryRunReported: mode === "dry-run",
      })) {
        if (mode === "live") {
          if (await this.deactivateLink(candidate, now, tally)) result.deactivated += 1;
        } else if (await this.reportWouldDeactivate(candidate, now, tally)) {
          result.reported += 1;
        }
      }
      for (const candidate of await this.checkouts.linksToConfirm(now, policy, providers)) {
        if (await this.confirmExpiredLink(candidate, mode, now, tally)) result.confirmed += 1;
      }
      for (const candidate of await this.checkouts.checkoutsToClose(now, policy)) {
        try {
          if (await this.releaseCheckout(candidate, mode, now, tally)) result.closed += 1;
        } catch (error) {
          if (error instanceof ProviderAuthIncident) throw error;
          this.logger.error(`تعذّر إغلاق العملية ${candidate.id}: ${String(error)}`);
        }
      }
    } catch (error) {
      if (!(error instanceof ProviderAuthIncident)) throw error;
      await this.onProviderAuthIncident(now, error);
      result.skipped = "integration_paused";
    }

    await this.sendJobSummaryAlerts(now, tally);
    if (!result.skipped && (result.confirmed || result.deactivated || result.reported || result.closed)) {
      await this.prisma.setting.deleteMany({ where: { key: "internal.checkout.providerAuthPauseUntil" } });
    }
    if (result.deactivated || result.reported || result.confirmed || result.closed || result.deferred) {
      this.logger.log(
        `روابط الدفع (${mode}): أُوقف ${result.deactivated}، رُصد ${result.reported}، ` +
          `تأكّد ${result.confirmed}، حُرّر ${result.closed}، أُجّل ${result.deferred}`,
      );
    }
    return result;
  }

  /** تقرير الترحيل قبل تفعيل الإيقاف الحيّ — قراءة من القاعدة وحدها. */
  checkoutLifecycleReport() {
    return this.checkouts.lifecycleReport();
  }

  /** dry-run: ما كان سيُوقف، مع قراءةٍ لحالته وما حُصّل عليه — بلا أي تعديل لدى البوابة. */
  private async reportWouldDeactivate(payment: Payment, now: Date, tally: JobTally): Promise<boolean> {
    const gateway = this.providerFor(payment);
    if (!gateway?.inspectPaymentLink || !payment.moyasarPaymentId) return false;
    const base = linkAuditBase(payment, "dry-run", "deactivate");
    let state: PaymentLinkState;
    try {
      state = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
    } catch (error) {
      await this.onProviderFailure(payment, base, error, now, tally, "provider_rejected");
      return false;
    }
    await this.checkouts.audit({
      ...base,
      outcome: "would_deactivate",
      providerStatus: state.status,
      amountCollected: state.amountCollected,
      detail: (state.amountCollected ?? 0) > 0 || state.status === "COMPLETED"
        ? "collected_at_provider — مالٌ على الرابط بلا تسوية عندنا: راجعه قبل live"
        : state.amountCollected === null
          ? "collected_unknown"
          : payment.couponId
            ? "holds_coupon"
            : undefined,
    });
    await this.clearLinkCheck(payment.id);
    return true;
  }

  /**
   * live: PATCH ثم **تأكيد**. `true` = أكّدت البوابة أن الرابط `INACTIVE`.
   * النداء الشبكي **خارج** قفل الدفعة: webhook يصل أثناءه لا يُرَدّ بـ503.
   */
  private async deactivateLink(payment: Payment, now: Date = new Date(), tally?: JobTally): Promise<boolean> {
    const gateway = this.providerFor(payment);
    if (!gateway?.deactivatePaymentLink || !payment.moyasarPaymentId) {
      return false;
    }
    const base = linkAuditBase(payment, "live", "deactivate");
    let state: PaymentLinkState = { status: "UNKNOWN", validUntil: null, amountCollected: null };
    let alreadyClosed = false;
    let confirmedAt = now;
    try {
      if (gateway.inspectPaymentLink) {
        state = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
        alreadyClosed = confirmedLinkClosure(state, now) !== null;
        if ((state.amountCollected ?? 0) > 0 || (state.status === "COMPLETED" && !alreadyClosed)) {
          await this.checkouts.audit({ ...base, outcome: "collected_at_provider", providerStatus: state.status, amountCollected: state.amountCollected });
          await this.flagForReview(payment, "completed_at_provider", "الرابط مكتمل دون دليل انتهاء غير محصّل، أو عليه مال محصّل", tally);
          return false;
        }
        if (!alreadyClosed && state.status === "UNKNOWN") {
          await this.deferLinkCheck(payment, base, "unverified_state_before_deactivation", now, tally);
          return false;
        }
      }
      if (!alreadyClosed) {
        try {
          state = await gateway.deactivatePaymentLink(payment.moyasarPaymentId);
        } catch (error) {
          // The link can expire between GET and PATCH. A 403 alone proves
          // nothing; only a fresh authenticated read can resolve that race.
          if (!(error instanceof GatewayRequestRejectedError) || error.status !== 403 || !gateway.inspectPaymentLink) throw error;
          const fresh = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
          confirmedAt = new Date(Math.max(now.getTime(), Date.now()));
          alreadyClosed = confirmedLinkClosure(fresh, confirmedAt) !== null;
          if (!alreadyClosed && !((fresh.amountCollected ?? 0) > 0)) throw error;
          state = fresh;
        }
        if (state.status !== "INACTIVE" && !alreadyClosed && gateway.inspectPaymentLink) {
          state = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
          alreadyClosed = confirmedLinkClosure(state, now) !== null;
        }
      }
    } catch (error) {
      await this.onProviderFailure(payment, base, error, now, tally, "rejected_by_gateway");
      return false;
    }
    if ((state.status === "COMPLETED" && !alreadyClosed) || (state.amountCollected ?? 0) > 0) {
      await this.checkouts.audit({ ...base, outcome: "collected_at_provider", providerStatus: state.status, amountCollected: state.amountCollected });
      await this.flagForReview(payment, "completed_at_provider", "الرابط مكتمل لدى البوابة أو عليه مال محصَّل", tally);
      return false;
    }
    if (state.status !== "INACTIVE" && !alreadyClosed) {
      // أُرسل الطلب ولم تؤكّد البوابة الحالة: لا شيء يُعدّ موقوفاً.
      await this.deferLinkCheck(payment, base, `unconfirmed_deactivation status=${state.status}`, now, tally);
      return false;
    }
    const recorded = await this.recordLinkClosed(payment.id, new Date(Math.max(confirmedAt.getTime(), Date.now())));
    await this.checkouts.audit({
      ...base,
      outcome: recorded ? (alreadyClosed ? "confirmed_closed" : "deactivated") : "deactivated_already_settled",
      providerStatus: state.status,
    });
    if (recorded && alreadyClosed && tally) tally.result.confirmed += 1;
    return recorded && !alreadyClosed;
  }

  /** قراءةٌ فقط: رابطٌ انقضى `valid_until` الذي أرسلناه — هل تؤكّد البوابة ذلك صراحةً؟ */
  private async confirmExpiredLink(
    payment: Payment,
    mode: "dry-run" | "live",
    now: Date,
    tally: JobTally,
  ): Promise<boolean> {
    const gateway = this.providerFor(payment);
    if (!gateway?.inspectPaymentLink || !payment.moyasarPaymentId) return false;
    const base = linkAuditBase(payment, mode, "confirm");
    let state: PaymentLinkState;
    try {
      state = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
    } catch (error) {
      await this.onProviderFailure(payment, base, error, now, tally, "provider_rejected");
      return false;
    }
    const audited = { ...base, providerStatus: state.status, amountCollected: state.amountCollected };
    const closure = confirmedLinkClosure(state, now);
    if ((state.status === "COMPLETED" && !closure) || (state.amountCollected ?? 0) > 0) {
      await this.checkouts.audit({ ...audited, outcome: "collected_at_provider" });
      await this.flagForReview(payment, "collected_at_provider", "مال محصَّل على رابط منتهٍ بلا تسوية", tally);
      return false;
    }
    let closedAt: Date | null = state.status === "COMPLETED" && closure ? now : null;
    if (state.status === "INACTIVE") {
      closedAt = now;
    } else if (state.status === "ACTIVE" && state.validUntil) {
      if (state.validUntil.getTime() <= now.getTime()) {
        closedAt = state.validUntil;
      } else if (
        payment.checkoutExpiresAt &&
        state.validUntil.getTime() - payment.checkoutExpiresAt.getTime() > VALID_UNTIL_TOLERANCE_MS
      ) {
        // دليلٌ صريح: البوابة تعدّ الرابط صالحاً بعد الموعد الذي أرسلناه.
        await this.checkouts.audit({ ...audited, outcome: "still_active_after_expiry" });
        await this.flagForReview(
          payment,
          "still_active_after_expiry",
          `البوابة تعلن الرابط ACTIVE حتى ${state.validUntil.toISOString()} وقد أرسلنا ${payment.checkoutExpiresAt.toISOString()}`,
          tally,
        );
        return false;
      }
    }
    if (!closedAt) {
      // حالة غير معلنة صراحةً (UNKNOWN، أو ACTIVE بلا valid_until، أو فارق
      // ساعة) — لا تُفسَّر فعّالةً ولا مغلقة. تُعاد لاحقاً بتراجع.
      await this.deferLinkCheck(
        payment,
        audited,
        `unverified_state status=${state.status} valid_until=${state.validUntil?.toISOString() ?? "missing"}`,
        now,
        tally,
      );
      return false;
    }
    const recorded = await this.recordLinkClosed(payment.id, closedAt);
    await this.checkouts.audit({ ...audited, outcome: recorded ? "confirmed_closed" : "already_settled" });
    return recorded;
  }

  /** يسجّل التأكيد تحت قفل الدفعة — لا يمسّ دفعةً سُوّيت في الأثناء. */
  private recordLinkClosed(paymentId: string, closedAt: Date): Promise<boolean> {
    return this.paymentLock
      .run(paymentId, async () => {
        const current = await this.prisma.payment.findUnique({ where: { id: paymentId } });
        if (
          !current ||
          current.linkDeactivatedAt ||
          (current.status !== "PENDING" && current.status !== "FAILED")
        ) {
          return false;
        }
        await this.prisma.payment.update({
          where: { id: paymentId },
          data: {
            linkDeactivatedAt: closedAt,
            checkoutKey: null,
            linkCheckAttempts: 0,
            linkCheckNextAt: null,
            linkCheckLastError: null,
          },
        });
        return true;
      })
      .catch((error: unknown) => {
        // الحالة لدى البوابة لم تتغيّر بسببنا؛ التأكيد يُعاد في الدورة التالية.
        this.logger.warn(`تأكيد إغلاق رابط ${paymentId} لم يُسجَّل بعد: ${String(error)}`);
        return false;
      });
  }

  /**
   * عطل بوابة لرابطٍ بعينه. 401/403 لا يخصّ الرابط فيوقف الدورة؛ 404 ورفضٌ
   * دائم ⇒ مراجعة يدوية؛ ما عداهما يُؤجَّل بتراجع.
   */
  private async onProviderFailure(
    payment: Payment,
    base: LinkAuditBase,
    error: unknown,
    now: Date,
    tally: JobTally | undefined,
    rejectedCode: string,
  ): Promise<void> {
    const kind = classifyProviderFailure(error);
    if (kind === "auth") throw new ProviderAuthIncident(error);
    if (kind === "not_found") {
      await this.checkouts.audit({ ...base, outcome: "link_not_found", detail: String(error) });
      await this.flagForReview(payment, "link_not_found", "البوابة لا تعرف الرابط (404) — طابِقه يدوياً قبل أي تحرير", tally, false);
      return;
    }
    if (kind === "rejected") {
      await this.checkouts.audit({ ...base, outcome: "rejected", detail: String(error) });
      await this.flagForReview(payment, rejectedCode, String(error), tally, rejectedCode === "rejected_by_gateway");
      return;
    }
    await this.deferLinkCheck(payment, base, String(error), now, tally);
  }

  /**
   * يؤجّل الرابط بتراجع أُسّي. يُدوَّن في الدفتر أول تعثّر والتصعيد وحدهما
   * (لا سطر لكل محاولة)، ويُصعَّد مرّة واحدة بعد استنفاد المحاولات — ولا يُحرَّر.
   */
  private async deferLinkCheck(
    payment: Payment,
    base: LinkAuditBase & { providerStatus?: string | null; amountCollected?: number | null },
    detail: string,
    now: Date,
    tally: JobTally | undefined,
  ): Promise<void> {
    const attempts = payment.linkCheckAttempts + 1;
    const escalate = attempts >= LINK_CHECK_ESCALATE_AFTER && !payment.linkCheckEscalatedAt;
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        linkCheckAttempts: attempts,
        linkCheckNextAt: attempts >= LINK_CHECK_ESCALATE_AFTER ? null : nextLinkCheckAt(now, attempts),
        linkCheckLastError: detail.slice(0, 300),
        ...(escalate ? { linkCheckEscalatedAt: now } : {}),
      },
    });
    if (tally) tally.result.deferred += 1;
    if (attempts === 1) {
      await this.checkouts.audit({ ...base, outcome: "retry_scheduled", detail });
    }
    if (escalate) {
      await this.checkouts.audit({ ...base, outcome: "escalated_unresolved", detail: `${attempts} attempts: ${detail}` });
      if (tally) tally.escalated += 1;
      this.logger.error(`⚠️ رابط الدفعة ${payment.id} لم يُحسم بعد ${attempts} محاولة: ${detail}`);
    }
  }

  private async clearLinkCheck(paymentId: string): Promise<void> {
    await this.prisma.payment.updateMany({
      where: { id: paymentId, linkCheckAttempts: { gt: 0 } },
      data: { linkCheckAttempts: 0, linkCheckNextAt: null, linkCheckLastError: null },
    });
  }

  private async onProviderAuthIncident(now: Date, error: ProviderAuthIncident): Promise<void> {
    this.providerPausedUntil = now.getTime() + PROVIDER_AUTH_PAUSE_MS;
    const previous = await this.prisma.setting.findUnique({
      where: { key: "internal.checkout.providerAuthPauseUntil" },
    });
    const prior = previous?.value as { since?: unknown } | undefined;
    const since = typeof prior?.since === "string" ? prior.since : now.toISOString();
    const value = { until: new Date(this.providerPausedUntil).toISOString(), since };
    await this.prisma.setting.upsert({
      where: { key: "internal.checkout.providerAuthPauseUntil" },
      create: { key: "internal.checkout.providerAuthPauseUntil", value, group: "internal" },
      update: { value },
    });
    this.logger.error(`⚠️ بوابة الدفع رفضت المصادقة — أُوقفت مراجعة الروابط مؤقتاً: ${String(error.providerError)}`);
    await this.notifications
      .notifyAdmins({
        type: "PAYMENT",
        title: "بوابة الدفع رفضت مفاتيح إترا (401/403)",
        message:
          "توقّفت مراجعة روابط الدفع لأن البوابة رفضت المصادقة. لم يُحرَّر أي حجز ولم يُعلَّم أي رابط. " +
          "راجع مفاتيح StreamPay — تُستأنف المحاولة تلقائياً بعد ٣٠ دقيقة.",
        dedupeKey: `payment-provider:auth-incident:${since}`,
      })
      .catch(() => undefined);
  }

  /** تنبيهٌ واحد لكل نوع في اليوم بدل تنبيه لكل رابط (404، رفض قراءة، تصعيد). */
  private async sendJobSummaryAlerts(now: Date, tally: JobTally): Promise<void> {
    const day = now.toISOString().slice(0, 10);
    const groups = Object.entries(tally.newlyFlagged).filter(([, count]) => count > 0);
    if (tally.escalated > 0) groups.push(["escalated_unresolved", tally.escalated]);
    for (const [code, count] of groups) {
      await this.notifications
        .notifyAdmins({
          type: "PAYMENT",
          title: "روابط دفع تحتاج مراجعة — حجوزها باقية",
          message:
            `${count} رابط دفع (${code}) لم تُحسم حالتها لدى البوابة. لم يُحرَّر أي حجز. ` +
            "التفاصيل في تقرير دورة حياة الروابط.",
          dedupeKey: `checkout-lifecycle:summary:${code}:${day}`,
        })
        .catch(() => undefined);
    }
  }

  /** مراجعة يدوية: لا تحرير آلي ولا إعادة محاولة لهذا الرابط بعدها. */
  private async flagForReview(
    payment: Payment,
    code: string,
    detail: string,
    tally?: JobTally,
    notifyIndividually = true,
  ): Promise<void> {
    const flagged = await this.paymentLock
      .run(payment.id, async () => {
        const current = await this.prisma.payment.findUnique({ where: { id: payment.id } });
        if (!current || current.linkDeactivationError || current.checkoutClosedAt) return false;
        if (current.status === "PAID" || current.status === "REFUNDED") return false;
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { linkDeactivationError: code, linkCheckNextAt: null },
        });
        return true;
      })
      .catch(() => false);
    if (!flagged) return;
    this.logger.error(`⚠️ رابط الدفعة ${payment.id} يحتاج مراجعة (${code}): ${detail}`);
    if (!notifyIndividually) {
      if (tally) tally.newlyFlagged[code] = (tally.newlyFlagged[code] ?? 0) + 1;
      return;
    }
    await this.notifications
      .notifyAdmins({
        type: "PAYMENT",
        title: "رابط دفع يحتاج مراجعة — حجزه باقٍ",
        message:
          `الدفعة ${payment.id}: ${detail}. قد يكون دُفع ولم يصلنا حدثه. ` +
          `حجز الكوبون باقٍ حتى تُراجَع في لوحة البوابة.`,
        data: { paymentId: payment.id, reason: code },
        dedupeKey: `payment:${payment.id}:link-review:${code}`,
      })
      .catch(() => undefined);
  }

  /**
   * يحرّر حجز عملية انقضت مهلتها بعد قراءة أخيرة: لا مال محصَّل على رابطها.
   * المعلّقة تمرّ بمسار الفشل نفسه أولاً.
   */
  private async releaseCheckout(
    payment: Payment,
    mode: "dry-run" | "live",
    now: Date,
    tally: JobTally,
  ): Promise<boolean> {
    const base = linkAuditBase(payment, mode, "release");
    // A lost creation response can hide a real link and captured money. Local
    // expiry is never sufficient evidence to release its reservation.
    if (!payment.moyasarPaymentId) {
      await this.checkouts.audit({ ...base, outcome: "unverified_creation" });
      await this.flagForReview(payment, "unverified_creation", "لم يرجع معرّف الرابط — طابق طلب الإنشاء والمدفوعات لدى البوابة قبل تحرير الحجز", tally, false);
      return false;
    }
    let collected: number | null = null;
    let providerStatus: string | null = null;
    if (payment.moyasarPaymentId) {
      const gateway = this.providerFor(payment);
      if (!gateway?.inspectPaymentLink) return false;
      let state: PaymentLinkState;
      try {
        state = await gateway.inspectPaymentLink(payment.moyasarPaymentId);
      } catch (error) {
        await this.onProviderFailure(payment, base, error, now, tally, "provider_rejected");
        return false;
      }
      collected = state.amountCollected;
      providerStatus = state.status;
      const closure = confirmedLinkClosure(state, now);
      const newerExpiry = closure !== null && state.status !== "INACTIVE" &&
        state.validUntil !== null && payment.linkDeactivatedAt !== null &&
        state.validUntil.getTime() > payment.linkDeactivatedAt.getTime();
      if (!closure || newerExpiry) {
        await this.prisma.payment.updateMany({
          where: { id: payment.id, status: { in: ["PENDING", "FAILED"] }, checkoutClosedAt: null },
          data: { linkDeactivatedAt: null },
        });
      }
      if (newerExpiry) {
        await this.deferLinkCheck(payment, { ...base, providerStatus }, "newer_provider_expiry_at_release", now, tally);
        return false;
      }
      if ((collected ?? 0) > 0 || (providerStatus === "COMPLETED" && !closure)) {
        await this.checkouts.audit({ ...base, outcome: "collected_at_provider", providerStatus, amountCollected: collected });
        await this.flagForReview(payment, "collected_at_provider", "مال محصَّل على الرابط بلا تسوية عندنا", tally);
        return false;
      }
      const stillClosed = closure !== null;
      if (!stillClosed) {
        // A changed/unverifiable final state invalidates the old confirmation.
        // A later closure must earn a fresh grace period; the old timestamp
        // cannot cover payments started after a provider reactivation.
        await this.deferLinkCheck(payment, { ...base, providerStatus }, "unverified_closure_at_release", now, tally);
        return false;
      }
      if (collected === null) {
        await this.deferLinkCheck(payment, { ...base, providerStatus }, "unverified_collected", now, tally);
        return false;
      }
    }
    const released = await this.closeCheckout(payment.id);
    await this.checkouts.audit({
      ...base,
      outcome: released ? (payment.moyasarPaymentId ? "released" : "released_no_link") : "release_skipped",
      providerStatus,
      amountCollected: collected,
    });
    return released;
  }

  /** يحرّر حجز عملية انقضت مهلتها. المعلّقة تمرّ بمسار الفشل نفسه أولاً. */
  private closeCheckout(paymentId: string, expectedUpdatedAt?: Date): Promise<boolean> {
    return this.paymentLock.run(paymentId, async () => {
      const current = await this.prisma.payment.findUnique({
        where: { id: paymentId },
      });
      if (
        !current ||
        current.checkoutClosedAt ||
        (expectedUpdatedAt && (current.settlementPending || current.updatedAt.getTime() !== expectedUpdatedAt.getTime())) ||
        (current.status !== "PENDING" && current.status !== "FAILED")
      ) {
        return false;
      }
      const walletOrderId = (current.metadata as Record<string, unknown> | null)?.studentWalletOrderId;
      if (typeof walletOrderId === 'string') {
        if (expectedUpdatedAt) {
          const courseId = current.courseId;
          const externalMinor = decimalSarToMinor(String(current.amount));
          if (!courseId || externalMinor <= 0n) return false;
          // Only a fresh closed/zero/no-attempts result can cancel an order with no hold.
          // A later success sees the cancelled order and goes to wallet settlement review.
          return this.prisma.$transaction(async (tx) => {
            const cancelled = await tx.studentWalletOrder.updateMany({
              where: {
                id: walletOrderId, paymentId, userId: current.userId, courseId,
                status: 'PENDING', holdId: null, externalMinor,
              },
              data: { status: 'CANCELLED' },
            });
            if (!cancelled.count) return false;
            await tx.payment.update({
              where: { id: paymentId },
              data: {
                status: 'FAILED', checkoutClosedAt: new Date(), checkoutKey: null, linkDeactivationError: null,
                metadata: {
                  ...(current.metadata as Record<string, Prisma.InputJsonValue>),
                  checkoutClosedReason: 'expired',
                },
              },
            });
            return true;
          });
        }
        // Provider closure plus elapsed grace has no contractual finality proof here.
        // Keep both the wallet reserve and unique checkout key until reviewed.
        await this.prisma.payment.update({ where: { id: current.id }, data: { linkDeactivationError: 'wallet_finality_review' } });
        return false;
      }
      const failed =
        current.status === "PENDING"
          ? await this.settlePaymentLocked(current, false)
          : current;
      await this.prisma.payment.update({
        where: { id: paymentId },
        data: {
          checkoutClosedAt: new Date(),
          checkoutKey: null,
          metadata: {
            ...((failed.metadata ?? {}) as Record<string, Prisma.InputJsonValue>),
            checkoutClosedReason: "expired",
          },
        },
      });
      return true;
    });
  }

  /**
   * فاتورة + إيصال بالبريد. الاثنان لا يُسقطان عملية دُفعت فعلاً:
   * الفشل يُسجَّل فقط، لأن العميل دفع ووصوله للمحتوى أهم من إشعار.
   */
  private async emailReceipt(payment: Payment): Promise<void> {
    const invoice = await this.invoices.issueForPayment(payment);
    if (payment.receiptSentAt || !this.mail.isConfigured) return;
    const user = await this.prisma.user.findUnique({
      where: { id: payment.userId },
      select: { email: true, fullName: true },
    });
    if (!user) return;
    const webOrigin = this.config.get<string>("WEB_ORIGIN");
    const sent = await this.mail.send(
      paymentReceiptEmail({
        to: user.email,
        fullName: user.fullName,
        description: payment.description ?? "عملية شراء في إترا",
        amount: await this.saleAmount(payment),
        currency: payment.currency,
        paymentId: payment.id,
        invoiceUrl:
          invoice && webOrigin
            ? `${webOrigin}/student/invoices?id=${invoice.id}`
            : undefined,
      }),
    );
    if (!sent) throw new Error("تعذّر إرسال إيصال الدفع");
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: { receiptSentAt: new Date() },
    });
  }
}
