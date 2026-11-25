import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { PaymentBuyer, PaymentHistoryEntry } from './providers/payment-provider.interface';
import { normalizeSaudiMobile } from './providers/tabby/tabby.messages';
import { PAYMENT_ERROR_CODES } from '@etra/validators';

/**
 * سقف ما يُقرأ من سجلّ المشتري. تابي تريد ٥–١٠ طلبات سابقة، و«مستوى الولاء»
 * عدد مشترياته الناجحة كلها — مئة صفّ تكفي أيّ طالب واقعياً دون مسح جدول.
 */
const HISTORY_SCAN = 100;

export const PHONE_REQUIRED_MESSAGE = 'أدخل رقم جوال سعودي صالح لإتمام التقسيط.';

/** ٤٠٠ برمز ثابت: الواجهة تطلب الجوال بهذا الرمز وحده، لا بأي ٤٠٠. */
function phoneRequired(): BadRequestException {
  return new BadRequestException({ message: PHONE_REQUIRED_MESSAGE, code: PAYMENT_ERROR_CODES.TABBY_PHONE_REQUIRED });
}

/**
 * بيانات المشتري كما يحتاجها تابي — من القاعدة لا من المتصفّح.
 *
 * بلا منطق دفع: `PaymentsService` يقرّر متى يُطلب ذلك. وكل ما يُرسل حقيقي؛
 * ما لا نعرفه (تاريخ الميلاد، التحقق من الجوال) لا يُرسل أصلاً.
 */
@Injectable()
export class TabbyCheckoutService {
  constructor(private readonly prisma: PrismaService) {}

  /** للفحص المسبق — لا كتابة، والجوال `null` إن لم يُعرف. */
  async contactFor(
    userId: string,
    phoneInput?: string,
  ): Promise<{ user: BuyerUser; phone: string | null }> {
    const user = await this.loadUser(userId);
    return { user, phone: this.pickPhone(user, phoneInput) };
  }

  /**
   * المشتري كاملاً لجلسة الدفع.
   *
   * الجوال المُدخل يُحفظ في الحساب **إن لم يكن فيه جوال** — طلبه مرّة واحدة
   * لا في كل شراء. ولا يُكتب فوق جوال محفوظ: رقمٌ لهذه العملية وحدها لا يغيّر
   * بيانات الحساب بصمت.
   */
  async buyerFor(
    userId: string,
    excludePaymentId: string | null,
    phoneInput?: string,
    /** الفحص المسبق يقرأ ولا يكتب — الحفظ عند الشراء وحده */
    options: { persistPhone?: boolean } = {},
  ): Promise<PaymentBuyer> {
    const user = await this.loadUser(userId);
    const phone = this.pickPhone(user, phoneInput);
    if (!phone) throw phoneRequired();

    if ((options.persistPhone ?? true) && !user.phone?.trim() && phoneInput) {
      await this.prisma.user.update({ where: { id: userId }, data: { phone } });
    }

    return {
      userId,
      name: user.fullName,
      email: user.email,
      phone,
      registeredSince: user.createdAt,
      emailVerified: Boolean(user.emailVerifiedAt),
      socialConnected: Boolean(user.googleId),
      history: await this.history(userId, excludePaymentId),
    };
  }

  private async loadUser(userId: string): Promise<BuyerUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        fullName: true,
        email: true,
        phone: true,
        createdAt: true,
        emailVerifiedAt: true,
        googleId: true,
      },
    });
    if (!user) throw new NotFoundException('المستخدم غير موجود');
    return user;
  }

  /** المُدخل أولاً (العميل اختار رقماً لهذه العملية)، ثم المحفوظ. */
  private pickPhone(user: BuyerUser, phoneInput?: string): string | null {
    if (phoneInput !== undefined && phoneInput.trim() !== '') {
      const typed = normalizeSaudiMobile(phoneInput);
      if (!typed) throw phoneRequired();
      return typed;
    }
    return normalizeSaudiMobile(user.phone);
  }

  private async history(
    userId: string,
    excludePaymentId: string | null,
  ): Promise<PaymentHistoryEntry[]> {
    const rows = await this.prisma.payment.findMany({
      where: {
        userId,
        ...(excludePaymentId ? { id: { not: excludePaymentId } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_SCAN,
      select: {
        createdAt: true,
        paidAt: true,
        amount: true,
        status: true,
        provider: true,
        description: true,
        course: { select: { title: true } },
      },
    });
    return rows.map((row) => ({
      purchasedAt: row.paidAt ?? row.createdAt,
      amount: Number(row.amount),
      status: row.status,
      provider: row.provider,
      title: row.course?.title ?? row.description ?? 'ETRA',
    }));
  }
}

type BuyerUser = {
  fullName: string;
  email: string;
  phone: string | null;
  createdAt: Date;
  emailVerifiedAt: Date | null;
  googleId: string | null;
};
