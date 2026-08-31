import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';

/** كم يبقى التوكن المنتهي أو المُبطل قبل الحذف — نافذة تكفي لتحرّي إساءة الاستخدام */
const REFRESH_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
/** توكن استعادة كلمة المرور قصير العمر أصلاً، فلا داعي لإبقائه بعد يوم */
const RESET_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * جداول التوكنات تنمو مع كل تسجيل دخول ولا شيء كان يحذف منها، فتتضخّم بلا حد
 * ويبطؤ البحث فيها. هذه المهمة تكنسها دورياً.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'purge-expired-tokens' })
  async purgeExpiredTokens(): Promise<void> {
    const now = Date.now();
    const refreshCutoff = new Date(now - REFRESH_GRACE_MS);
    const resetCutoff = new Date(now - RESET_GRACE_MS);

    try {
      const [refresh, reset, otps, studentOtps] = await this.prisma.$transaction([
        this.prisma.refreshToken.deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: refreshCutoff } },
              { revokedAt: { lt: refreshCutoff } },
            ],
          },
        }),
        this.prisma.passwordResetToken.deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: resetCutoff } },
              { usedAt: { lt: resetCutoff } },
            ],
          },
        }),
        // رموز التحقق تُنشأ عند كل تسجيل ودخول — أكثرها تراكماً
        this.prisma.emailOtp.deleteMany({
          where: { expiresAt: { lt: new Date(now - RESET_GRACE_MS) } },
        }),
        // رموز البريد الجامعي: أقلّ عدداً لكنها تحمل عنواناً شخصياً، فحذفها
        // بعد انتهائها تقليل لما نحتفظ به بلا حاجة.
        this.prisma.studentEmailOtp.deleteMany({
          where: { expiresAt: { lt: new Date(now - RESET_GRACE_MS) } },
        }),
      ]);

      if (
        refresh.count > 0 ||
        reset.count > 0 ||
        otps.count > 0 ||
        studentOtps.count > 0
      ) {
        this.logger.log(
          `حذف توكنات منتهية: ${refresh.count} تجديد، ${reset.count} استعادة كلمة مرور، ${otps.count} رمز تحقق، ${studentOtps.count} رمز بريد جامعي`,
        );
      }
    } catch (error) {
      // التنظيف مهمة خلفية — فشلها لا يجوز أن يُسقط العملية
      this.logger.error('فشل تنظيف التوكنات المنتهية', error as Error);
    }
  }
}
