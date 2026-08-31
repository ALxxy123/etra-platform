import { Global, Module, type Provider } from '@nestjs/common';
import { BadgeDispatcher } from './badge.dispatcher';
import { BadgesController } from './badges.controller';
import { PrismaBadgesRepository } from './badges.prisma.repository';
import { BadgesProcessor } from './badges.processor';
import { BADGES_REPOSITORY } from './badges.repository';
import { BadgesService } from './badges.service';

// عامل الطابور يُسجَّل فقط عند تفعيل Redis (وإلا يحاول الاتصال ويغرق الكونسول)
const queueWorkers: Provider[] =
  process.env.REDIS_ENABLED === 'true' ? [BadgesProcessor] : [];

/**
 * وحدة الأوسمة — **عالمية** وتُصدِّر `BadgeDispatcher` وحده.
 *
 * سبب العالمية: خمس وحدات تبثّ أحداث أوسمة (المصادقة، التسجيلات، الشهادات،
 * المدفوعات، الواجبات). استيراد `BadgesModule` في كلٍّ منها كان سينتج دورات
 * استيراد — فالأوسمة تقرأ من جداول تلك الوحدات نفسها. والتصدير محصور بالمُرسِل
 * لأن ما تحتاجه تلك الوحدات هو **بثّ حدث** لا قراءة أوسمة ولا منحها.
 */
@Global()
@Module({
  controllers: [BadgesController],
  providers: [
    BadgesService,
    BadgeDispatcher,
    { provide: BADGES_REPOSITORY, useClass: PrismaBadgesRepository },
    ...queueWorkers,
  ],
  exports: [BadgeDispatcher],
})
export class BadgesModule {}
