import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from "@nestjs/common";
import type { Payment } from "@prisma/client";
import { DEFAULT_CURRENCY, PERMISSIONS, type Permission } from "@etra/constants";
import { PrismaService } from "../../database/prisma/prisma.service";
import { roundSar } from "../coupons/coupon-discount";
import { EnrollmentsService } from "../enrollments/enrollments.service";
import { PricingService } from "../settings/pricing.service";
import { studentCut } from "./checkout-pricing";
import { decimalSarToMinor, mentorShareOnCash } from "./wallet-funding";
import {
  IN_FLIGHT_MS,
  lockCourseCheckout,
} from "./checkout-sessions.service";
import { riyadhTime } from "../mail/mail.templates";
import { PaymentsService } from "./payments.service";

/** A written reason, not a placeholder, must accompany an underpayment. */
export const UNDERPAYMENT_REASON_MIN = 10;
/** An unresolved electronic collection requires explicit administrative review. */
export const OVERLAP_REASON_MIN = 10;

export interface RecordManualPaymentInput {
  studentId: string;
  courseId: string;
  amount: number;
  reference: string;
  transferredAt: Date;
  note?: string;
}

/** Confirmed transfers and audits are committed together, then reconciled durably. */
@Injectable()
export class ManualPaymentsService {
  private readonly logger = new Logger(ManualPaymentsService.name);
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly payments: PaymentsService,
    private readonly pricing: PricingService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  async options(kind: "students" | "courses", query: string) {
    if (kind === "students") {
      const rows = await this.prisma.user.findMany({
        where: {
          deletedAt: null,
          status: "ACTIVE",
          OR: [
            { fullName: { contains: query, mode: "insensitive" } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        select: { id: true, fullName: true, email: true },
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        take: 20,
      });
      return rows.map((row) => ({
        id: row.id,
        label: `${row.fullName} — ${row.email}`,
      }));
    }
    const rows = await this.prisma.course.findMany({
      where: {
        deletedAt: null,
        status: "PUBLISHED",
        isFree: false,
        title: { contains: query, mode: "insensitive" },
      },
      select: { id: true, title: true, price: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      take: 20,
    });
    return rows.map((row) => ({
      id: row.id,
      label: `${row.title} — ${Number(row.price)} ر.س`,
    }));
  }

  /**
   * يقيّد تحويلاً بنكياً ويمنح الوصول عبر خطّ التسوية نفسه.
   *
   * ## قيمة الدفعة يحسبها الخادم (F-04)
   *
   * `finance:record` صلاحيةُ **قيدِ مالٍ وصل**، لا صلاحية منح وصول. وكان قيدُ
   * ٠٫٠١ ر.س يفتح معسكراً بـ٣٣٠ — أي منحاً مجانياً من دور حُجبت عنه المنح
   * عمداً (`access:grant`). فالمستحق يُحسب هنا بمصدر سعر الشراء نفسه (سعر
   * القائمة بعد خصم الطالب الموثَّق)، وما دونه:
   * - يُرفض لمن لا يملك `access:grant` (المالية)؛
   * - ويُقبل للأدمن بسبب مكتوب، ويُعلَّم في الدفتر `underpayment` مع المستحق.
   * لا دفعات جزئية: الدفعة الواحدة تمنح وصولاً كاملاً.
   *
   * B1: وجود عملية إلكترونية غير محسومة يتطلّب أيضاً `access:grant`
   * وسبباً مكتوباً مهما بلغت قيمة التحويل. الرابط القابل للدفع يمنع القيد.
   * يُحفظ الاعتماد في سطر التدقيق باسم المنفّذ وملاحظته مع معرّفات التداخل.
   *
   * الافتراضي `[]` فشلٌ مغلق على نمط `refundByAdmin`.
   */
  async record(
    input: RecordManualPaymentInput,
    actorId: string,
    actorPermissions: Permission[] = [],
  ): Promise<Payment> {
    // أوضح ثغرة في التسجيل اليدوي: من يقدر أن يقيّد «تحويلاً وصل» يقدر أن
    // يمنح نفسه معسكراً بلا مقابل، ويجعل الدفتر يشهد بأن مالاً دخل ولم يدخل.
    if (input.studentId === actorId) {
      throw new BadRequestException("لا يجوز تسجيل دفعة لنفسك");
    }
    if (!(input.amount > 0)) {
      throw new BadRequestException("مبلغ غير صالح");
    }

    const reference = input.reference.trim();
    // فحصٌ مبكّر لرسالة واضحة. الضمان الحقيقي هو الفهرس الفريد في القاعدة،
    // الذي يلتقط الطلبين المتزامنين اللذين يفوتان هذا الفحص — انظر P2002 أدناه.
    const duplicate = await this.prisma.payment.findUnique({
      where: { offlineReference: reference },
    });
    if (duplicate) {
      throw new ConflictException("رقم المرجع مُسجَّل مسبقاً");
    }

    const student = await this.prisma.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException("الطالب غير موجود");

    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null, status: "PUBLISHED" },
    });
    if (!course) throw new NotFoundException("المعسكر غير موجود");
    if (course.isFree) {
      throw new BadRequestException("هذا المعسكر مجاني — لا يُسجَّل له تحويل");
    }
    // بلا هذا الفحص يُقيَّد تحويلان لنفس المعسكر: التسجيل يبقى واحداً (قيد
    // فريد) فيدفع الطالب مرّتين مقابل مقعد واحد.
    if (await this.enrollments.hasLiveEnrollment(input.studentId, course.id)) {
      throw new BadRequestException("الطالب مسجّل في هذا المعسكر بالفعل");
    }

    const expectedAmount = studentCut(
      Number(course.price),
      await this.pricing.studentDiscountPct(input.studentId),
    ).afterStudent;
    const amount = roundSar(input.amount);
    const underpayment = amount < expectedAmount;
    if (underpayment) {
      if (!actorPermissions.includes(PERMISSIONS.ACCESS_GRANT)) {
        throw new ForbiddenException(
          `المبلغ ${amount} ر.س أقل من المستحق ${expectedAmount} ر.س — ` +
            "قيد مبلغ أقل من المستحق يتطلّب اعتماداً إدارياً.",
        );
      }
      if ((input.note?.trim().length ?? 0) < UNDERPAYMENT_REASON_MIN) {
        throw new BadRequestException(
          `قيد مبلغ أقل من المستحق (${expectedAmount} ر.س) يتطلّب سبباً مكتوباً في الملاحظة.`,
        );
      }
    }

    const mentorSharePct = course.mentorId
      ? await this.pricing.mentorSharePct()
      : null;

    let payment: Payment;
    try {
      payment = await this.prisma.$transaction(async (tx) => {
        // نفس قفل صفحة الدفع: قيدان متزامنان للطالب نفسه، أو قيدٌ وعملية
        // دفع إلكترونية، لا يمرّان معاً قبل أن يُنشأ التسجيل.
        await lockCourseCheckout(tx, input.studentId, course.id);
        const now = new Date();
        const online = {
          userId: input.studentId,
          courseId: course.id,
          type: "ONE_TIME" as const,
          provider: { not: "OFFLINE" as const },
          checkoutClosedAt: null,
        };
        const [paid, payable, unresolved] = await Promise.all([
          tx.payment.findFirst({
            where: { userId: input.studentId, courseId: course.id, status: "PAID" },
            select: { id: true },
          }),
          // يقبل دفعاً **جديداً** الآن: رابطٌ لم تنقضِ صلاحيته لدى البوابة، أو
          // عمليةٌ تُنشأ في هذه اللحظة. انتظارها قصير (عمر الرابط).
          tx.payment.findFirst({
            where: {
              ...online,
              status: { in: ["PENDING", "FAILED"] },
              linkDeactivatedAt: null,
              checkoutSupersededAt: null,
              OR: [
                { checkoutExpiresAt: { gt: now } },
                {
                  status: "PENDING",
                  moyasarPaymentId: null,
                  checkoutUrl: null,
                  createdAt: { gt: new Date(now.getTime() - IN_FLIGHT_MS) },
                },
              ],
            },
            select: { id: true, checkoutExpiresAt: true },
          }),
          // B1: انتهاء الرابط لا يثبت أن دفعةً جارية لن تكتمل. هذه لا تمنع
          // القيد إلى الأبد، بل تحتاج اعتماداً إدارياً بسبب مكتوب، وتُسجَّل
          // على الدفعة ويُنبَّه بها الأدمن. غياب معرّف الرابط بعد فشل الإنشاء
          // لا ينفي وصول الطلب للبوابة وتحصيلها؛ يُعامل أيضاً كخطر غير محسوم.
          tx.payment.findMany({
            where: {
              ...online,
              OR: [
                { status: "PENDING" },
                { status: "FAILED", provider: "STREAMPAY" },
              ],
            },
            select: { id: true },
            orderBy: { createdAt: "asc" },
            take: 20,
          }),
        ]);
        if (paid) {
          throw new ConflictException(
            "للطالب دفعة مدفوعة لهذا المعسكر — راجعها قبل قيد تحويل جديد",
          );
        }
        if (payable) {
          throw new ConflictException(
            "للطالب صفحة دفع إلكترونية ما زالت تقبل الدفع لهذا المعسكر" +
              (payable.checkoutExpiresAt
                ? ` حتى ${riyadhTime(payable.checkoutExpiresAt)} بتوقيت الرياض`
                : "") +
              " — انتظر انتهاءها حتى لا يُحصَّل منه مرّتين",
          );
        }
        const overlaps = unresolved.map((row) => row.id);
        if (overlaps.length) {
          if (!actorPermissions.includes(PERMISSIONS.ACCESS_GRANT)) {
            throw new ForbiddenException(
              "للطالب عمليات دفع إلكترونية لم تُحسم — قيد التحويل يتطلّب اعتماداً إدارياً بسبب مكتوب.",
            );
          }
          if ((input.note?.trim().length ?? 0) < OVERLAP_REASON_MIN) {
            throw new BadRequestException(
              "قيد تحويل مع وجود دفع إلكتروني غير محسوم يتطلّب سبباً مكتوباً للمراجعة في الملاحظة.",
            );
          }
        }
        return tx.payment.create({
          data: {
            userId: input.studentId,
            type: "ONE_TIME",
            status: "PAID",
            paidAt: new Date(),
            settlementPending: true,
            settlementRetryAt: new Date(),
            manualAudits: {
              create: {
                actorId,
                reference,
                amount,
                expectedAmount,
                underpayment,
                transferredAt: input.transferredAt,
                note: input.note,
              },
            },
            provider: "OFFLINE",
            amount,
            currency: DEFAULT_CURRENCY,
            courseId: course.id,
            description: `تحويل بنكي: ${course.title}`,
            metadata: {
              gateway: "OFFLINE",
              recordedBy: actorId,
              expectedAmount,
              ...(underpayment ? { underpayment: true } : {}),
              ...(overlaps.length ? { overlapsOnlinePaymentIds: overlaps } : {}),
            },
            offlineReference: reference,
            offlineTransferredAt: input.transferredAt,
            earningMentorId: course.mentorId,
            mentorSharePctSnapshot: mentorSharePct,
            // المبلغ المحوَّل فعلاً هو النقد الذي يُقسَم بين المنصة والمرشد.
            mentorShareAmount: mentorShareOnCash(
              decimalSarToMinor(amount.toFixed(2)),
              mentorSharePct,
            ),
          },
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException("رقم المرجع مُسجَّل مسبقاً");
      }
      throw error;
    }

    try {
      return await this.payments.settlePayment(payment, true);
    } catch (error) {
      this.logger.error(
        `Manual payment ${payment.id} queued for reconciliation: ${String(error)}`,
      );
      return payment;
    }
  }
}
