import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, Wallet, WalletTransaction } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** يعيد محفظة المستخدم (ينشئها إن لم توجد) */
  async getWallet(userId: string): Promise<Wallet> {
    return this.prisma.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
  }

  async listTransactions(userId: string): Promise<WalletTransaction[]> {
    const wallet = await this.getWallet(userId);
    return this.prisma.walletTransaction.findMany({
      where: { walletId: wallet.id },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * قيد حصّة المرشد عند تسوية دفعة.
   *
   * ## لماذا القيد مرتبط بمرجع
   *
   * **الـwebhook يُعاد إرساله.** البوابة تكرّر الحدث عند انقطاع أو مهلة، وقيدٌ
   * بلا حارس يدفع للمرشد مرّتين عن بيعة واحدة — خطأ مالي لا يُكتشف إلا
   * بمراجعة يدوية. فالمرجع هو معرّف الدفعة، والقيد الفريد في القاعدة
   * `(walletId, type, referenceId)` يجعل التكرار مستحيلاً لا مستبعَداً.
   *
   * والحارس في القاعدة لا في الشيفرة: «افحص ثم اكتب» يترك نافذة سباق بين
   * طلبين متزامنين، وهي بالضبط حالة الـwebhook المكرَّر.
   *
   * ## الذرّية
   *
   * الرصيد والحركة يتغيّران في معاملة واحدة: رصيدٌ زاد بلا حركة تفسّره لا
   * يُراجَع، وحركةٌ بلا رصيد لا تُصرف.
   */
  async creditMentorShare(params: {
    mentorId: string;
    paymentId: string;
    amount: number;
    description?: string;
  }): Promise<WalletTransaction | null> {
    const { mentorId, paymentId, amount } = params;
    // صفر أو سالب ليس دخلاً: قيدٌ بصفر يملأ السجلّ بضجيج بلا معنى.
    if (!Number.isFinite(amount) || amount <= 0) return null;

    const wallet = await this.getWallet(mentorId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const entry = await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            type: 'CREDIT',
            amount,
            referenceId: paymentId,
            description: params.description ?? 'حصة مرشد من عملية بيع',
          },
        });
        await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: { increment: amount } },
        });
        return entry;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        // حدث مكرّر: قُيِّد سابقاً. النجاح الصامت هو السلوك الصحيح هنا.
        this.logger.log(
          `حصّة المرشد للدفعة ${paymentId} مقيَّدة سابقاً — تجاهل التكرار`,
        );
        return null;
      }
      throw error;
    }
  }

  /**
   * عكس حصّة المرشد عند الاسترداد.
   *
   * لا تُحذف الحركة الأصلية بل يُكتب قيد مقابل: السجلّ المالي يُقرأ تاريخاً،
   * ومحو ما حدث يجعل الرصيد غير قابل للتفسير. ولهذا كان القيد الفريد ثلاثياً
   * بالنوع — ليتعايش `DEBIT` مع `CREDIT` على المرجع نفسه.
   *
   * ولا يُشترط أن يكون الرصيد كافياً: المرشد قد يكون صُرف له قبل الاسترداد،
   * والرصيد السالب حقيقة محاسبية تُسوّى لا حالة تُمنع بإخفائها.
   */
  async reverseMentorShare(params: {
    mentorId: string;
    paymentId: string;
    amount: number;
  }): Promise<WalletTransaction | null> {
    const { mentorId, paymentId, amount } = params;
    if (!Number.isFinite(amount) || amount <= 0) return null;

    const wallet = await this.getWallet(mentorId);
    const credit = await this.prisma.walletTransaction.findFirst({
      where: {
        walletId: wallet.id,
        type: 'CREDIT',
        referenceId: paymentId,
      },
    });
    if (!credit) return null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const entry = await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            type: 'DEBIT',
            amount,
            referenceId: paymentId,
            description: 'عكس حصة مرشد بعد استرداد',
          },
        });
        await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: { decrement: amount } },
        });
        return entry;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        this.logger.log(
          `عكس حصّة المرشد للدفعة ${paymentId} مقيَّد سابقاً — تجاهل التكرار`,
        );
        return null;
      }
      throw error;
    }
  }
}

/**
 * يُكتشف خرق القيد الفريد بشكله لا بـ`instanceof`.
 *
 * `PrismaClientKnownRequestError` يصل أحياناً من نسخة عميل أخرى في نفس
 * العملية، فيسقط `instanceof` بصمت — وهو الفخّ نفسه الذي عولج في مرشّح
 * الاستثناءات العام.
 */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as Prisma.PrismaClientKnownRequestError).code;
  return typeof code === 'string' && code === 'P2002';
}
