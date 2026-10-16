import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { OtpPurpose, User } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { otpEmail } from '../mail/mail.templates';

/** عمر الرمز — قصير كفاية ليقلّ خطر التقاطه، وطويل كفاية لبريد بطيء. */
const OTP_TTL_MS = 10 * 60 * 1000;
/** أقصى محاولات خاطئة قبل إبطال الرمز — يمنع تخمين مليون احتمال. */
const MAX_ATTEMPTS = 5;
/**
 * أقل فاصل بين طلبَي إرسال — يمنع استخدام منصتك كأداة إزعاج بريدي.
 * دقيقتان: تكفي لوصول رسالة متأخرة قبل أن يطلب المستخدم بديلاً عنها.
 * أي تغيير هنا يجب أن يقابله تغيير `RESEND_COOLDOWN_SECONDS` في `OtpForm`.
 */
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /**
   * يُصدر رمزاً جديداً ويرسله. الرموز السابقة لنفس الغرض تُستهلك أولاً، فلا
   * يبقى رمزان صالحان في وقت واحد.
   *
   * @throws HttpException 429 إن طُلب قبل انقضاء فترة التهدئة
   */
  async issue(user: User, purpose: OtpPurpose): Promise<{ sent: boolean }> {
    const recent = await this.prisma.emailOtp.findFirst({
      where: { userId: user.id, purpose },
      orderBy: { createdAt: 'desc' },
    });
    if (
      recent &&
      Date.now() - recent.createdAt.getTime() < RESEND_COOLDOWN_MS &&
      !recent.consumedAt
    ) {
      const wait = Math.ceil(
        (RESEND_COOLDOWN_MS - (Date.now() - recent.createdAt.getTime())) / 1000,
      );
      throw new HttpException(
        `انتظر ${wait} ثانية قبل طلب رمز جديد`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // رقم عشوائي آمن تشفيرياً — Math.random قابل للتنبؤ ولا يُستخدم لأسرار
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

    await this.prisma.$transaction([
      this.prisma.emailOtp.updateMany({
        where: { userId: user.id, purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.prisma.emailOtp.create({
        data: {
          userId: user.id,
          purpose,
          codeHash: await argon2.hash(code),
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
        },
      }),
    ]);

    const sent = await this.mail.send(
      otpEmail({
        to: user.email,
        fullName: user.fullName,
        code,
        purpose,
        minutes: OTP_TTL_MS / 60_000,
        resendMinutes: RESEND_COOLDOWN_MS / 60_000,
      }),
    );

    if (!sent) {
      this.logger.error(
        `تعذّر إرسال رمز التحقق إلى ${user.email} — مزوّد البريد غير مهيّأ أو رفض الرسالة`,
      );
    }
    return { sent };
  }

  /**
   * يتحقق من الرمز ويستهلكه. الاستهلاك جزء من التحقق نفسه: رمز صحيح لا
   * يُقبل مرتين حتى لو أُعيد إرساله في نفس اللحظة.
   */
  async verify(
    userId: string,
    purpose: OtpPurpose,
    code: string,
  ): Promise<void> {
    const otp = await this.prisma.emailOtp.findFirst({
      where: { userId, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    // رسالة واحدة لكل حالات الفشل: التمييز بينها يكشف للمهاجم أي بريد
    // له رمز معلّق وأيها لا
    const invalid = new BadRequestException('الرمز غير صحيح أو منتهي الصلاحية');
    if (!otp) throw invalid;

    if (otp.expiresAt <= new Date()) {
      await this.consume(otp.id);
      throw invalid;
    }

    if (otp.attempts >= MAX_ATTEMPTS) {
      await this.consume(otp.id);
      throw new BadRequestException(
        'تجاوزت عدد المحاولات — اطلب رمزاً جديداً',
      );
    }

    const matches = await argon2.verify(otp.codeHash, code.trim());
    if (!matches) {
      await this.prisma.emailOtp.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      throw invalid;
    }

    // Recheck after Argon2: concurrent verification must consume the code once,
    // and expiry or exhausted attempts during hashing must still reject it.
    const now = new Date();
    const claimed = await this.prisma.emailOtp.updateMany({
      where: {
        id: otp.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: MAX_ATTEMPTS },
      },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) throw invalid;
  }

  /** حذف الرموز المنتهية — يُستدعى من مهمة الصيانة الدورية. */
  async purgeExpired(): Promise<number> {
    const { count } = await this.prisma.emailOtp.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return count;
  }

  private async consume(id: string): Promise<void> {
    await this.prisma.emailOtp.update({
      where: { id },
      data: { consumedAt: new Date() },
    });
  }
}
