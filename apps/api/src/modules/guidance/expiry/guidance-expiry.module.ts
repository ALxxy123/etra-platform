import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import { GuidanceExpiryScheduler } from './guidance-expiry.scheduler';

/** نهاية مدة الباقة (AC-13) — مهمة مجدولة تستعمل دفتر الاستحقاقات لتحرير الجلسات المحجوزة. */
@Module({
  imports: [GuidancePackagesModule],
  providers: [GuidanceExpiryScheduler],
  exports: [GuidanceExpiryScheduler],
})
export class GuidanceExpiryModule {}
