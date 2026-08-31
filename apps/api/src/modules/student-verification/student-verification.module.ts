import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { StudentVerificationController } from './student-verification.controller';
import { StudentVerificationService } from './student-verification.service';

/**
 * وحدة التوثيق الطلابي.
 *
 * تُصدِّر الخدمة ليستعملها الصيانة الدورية في مسح الرموز المنتهية. ولا
 * تُصدِّر شيئاً يخصّ **الخصم**: حسابه في `PricingService` وحدها، وقراءة حالة
 * التوثيق هناك تجري من القاعدة مباشرةً بلا مرور بهذه الوحدة — فلا يوجد طريق
 * ثانٍ يمكن أن يختلف عن الأول.
 */
@Module({
  imports: [SettingsModule],
  controllers: [StudentVerificationController],
  providers: [StudentVerificationService],
  exports: [StudentVerificationService],
})
export class StudentVerificationModule {}
