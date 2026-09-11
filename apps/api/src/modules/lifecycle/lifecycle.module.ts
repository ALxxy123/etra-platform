import { Global, Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { LifecycleController } from './lifecycle.controller';
import { LifecycleDispatcher } from './lifecycle.dispatcher';
import { LifecycleScheduler } from './lifecycle.scheduler';
import { LifecycleService } from './lifecycle.service';

/**
 * رسائل رحلة المتعلّم. عامّة (`@Global`) لأن نقاط الأحداث (`enrollmentActivated`،
 * `sessionChanged`، استبعاد بريد الإعلانات) تُستدعى من وحدات عدة، واستيرادها
 * في كلٍّ منها يخلق حلقات اعتماد مع وحدات تستورد بعضها أصلاً.
 */
@Global()
@Module({
  imports: [MailModule],
  controllers: [LifecycleController],
  providers: [LifecycleService, LifecycleDispatcher, LifecycleScheduler],
  exports: [LifecycleService],
})
export class LifecycleModule {}
