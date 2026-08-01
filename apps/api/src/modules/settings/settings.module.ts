import { Global, Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { PricingService } from './pricing.service';

/** عام: الفواتير والدفع والكوبونات والتقارير كلها تقرأ الإعدادات. */
@Global()
@Module({
  controllers: [SettingsController],
  providers: [SettingsService, PricingService],
  exports: [SettingsService, PricingService],
})
export class SettingsModule {}
