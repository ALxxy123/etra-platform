import { Global, Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { StaffAlertsService } from './staff-alerts.service';

/**
 * تنبيهات الفريق عند انضمام مشترك جديد.
 *
 * عامّة (`@Global`) لأن نقاط الاستدعاء موزّعة على ثلاث وحدات — التسجيل والدفع
 * والمقاعد الممنوحة — واستيرادها في كلٍّ منها يخلق حلقات اعتماد بين وحدات
 * يستورد بعضُها بعضاً أصلاً. وهو نفس سبب عالمية `LifecycleModule`.
 */
@Global()
@Module({
  imports: [MailModule],
  providers: [StaffAlertsService],
  exports: [StaffAlertsService],
})
export class StaffAlertsModule {}
