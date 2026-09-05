import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from "@nestjs/common";
import type { Payment } from "@prisma/client";
import { DEFAULT_CURRENCY } from "@etra/constants";
import { PrismaService } from "../../database/prisma/prisma.service";
import { EnrollmentsService } from "../enrollments/enrollments.service";
import { PricingService } from "../settings/pricing.service";
import { PaymentsService } from "./payments.service";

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

  async record(
    input: RecordManualPaymentInput,
    actorId: string,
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

    const mentorSharePct = course.mentorId
      ? await this.pricing.mentorSharePct()
      : null;

    let payment: Payment;
    try {
      payment = await this.prisma.payment.create({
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
              amount: input.amount,
              transferredAt: input.transferredAt,
              note: input.note,
            },
          },
          provider: "OFFLINE",
          amount: input.amount,
          currency: DEFAULT_CURRENCY,
          courseId: course.id,
          description: `تحويل بنكي: ${course.title}`,
          metadata: { gateway: "OFFLINE", recordedBy: actorId },
          offlineReference: reference,
          offlineTransferredAt: input.transferredAt,
          earningMentorId: course.mentorId,
          mentorSharePctSnapshot: mentorSharePct,
          mentorShareAmount:
            mentorSharePct === null
              ? null
              : Math.round(((input.amount * mentorSharePct) / 100) * 100) / 100,
        },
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
