import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import type { Payment } from '@prisma/client';
import { DEFAULT_CURRENCY } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { PricingService } from '../settings/pricing.service';
import { PaymentsService } from './payments.service';

export interface RecordManualPaymentInput {
  studentId: string;
  courseId: string;
  amount: number;
  reference: string;
  transferredAt: Date;
  note?: string;
}

/**
 * تسجيل تحويل بنكي تمّ خارج البوابة.
 *
 * الدفعة تُنشأ `PENDING` ثم تُمرَّر على `settlePayment` القائم — لا على نسخة
 * منه. فالتسوية هي من يمنح الوصول ويقيّد حصة المرشد ويُصدر الفاتورة والإيصال
 * ويضبط `settlementPending` لإعادة المحاولة عند التعثّر. إنشاؤها `PAID`
 * ابتداءً كان سيعني دفعةً مقيَّدةً في الإيرادات وطالباً بلا وصول عند أول عطل.
 */
@Injectable()
export class ManualPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly payments: PaymentsService,
    private readonly pricing: PricingService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  async record(
    input: RecordManualPaymentInput,
    actorId: string,
  ): Promise<Payment> {
    // أوضح ثغرة في التسجيل اليدوي: من يقدر أن يقيّد «تحويلاً وصل» يقدر أن
    // يمنح نفسه معسكراً بلا مقابل، ويجعل الدفتر يشهد بأن مالاً دخل ولم يدخل.
    if (input.studentId === actorId) {
      throw new BadRequestException('لا يجوز تسجيل دفعة لنفسك');
    }
    if (!(input.amount > 0)) {
      throw new BadRequestException('مبلغ غير صالح');
    }

    const reference = input.reference.trim();
    // فحصٌ مبكّر لرسالة واضحة. الضمان الحقيقي هو الفهرس الفريد في القاعدة،
    // الذي يلتقط الطلبين المتزامنين اللذين يفوتان هذا الفحص — انظر P2002 أدناه.
    const duplicate = await this.prisma.payment.findUnique({
      where: { offlineReference: reference },
    });
    if (duplicate) {
      throw new ConflictException('رقم المرجع مُسجَّل مسبقاً');
    }

    const student = await this.prisma.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException('الطالب غير موجود');

    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.isFree) {
      throw new BadRequestException('هذا المعسكر مجاني — لا يُسجَّل له تحويل');
    }
    // بلا هذا الفحص يُقيَّد تحويلان لنفس المعسكر: التسجيل يبقى واحداً (قيد
    // فريد) فيدفع الطالب مرّتين مقابل مقعد واحد.
    if (await this.enrollments.hasLiveEnrollment(input.studentId, course.id)) {
      throw new BadRequestException('الطالب مسجّل في هذا المعسكر بالفعل');
    }

    const mentorSharePct = course.mentorId
      ? await this.pricing.mentorSharePct()
      : null;

    let payment: Payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          userId: input.studentId,
          type: 'ONE_TIME',
          status: 'PENDING',
          provider: 'OFFLINE',
          amount: input.amount,
          currency: DEFAULT_CURRENCY,
          courseId: course.id,
          description: `تحويل بنكي: ${course.title}`,
          metadata: { gateway: 'OFFLINE', recordedBy: actorId },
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
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('رقم المرجع مُسجَّل مسبقاً');
      }
      throw error;
    }

    const settled = await this.payments.settlePayment(payment, true);

    await this.prisma.manualPaymentAudit.create({
      data: {
        paymentId: payment.id,
        actorId,
        reference,
        amount: input.amount,
        transferredAt: input.transferredAt,
        note: input.note,
      },
    });

    return settled;
  }
}
