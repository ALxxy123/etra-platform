import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AmbassadorAuditService } from './ambassador-audit.service';
import {
  AmbassadorAdminChatController,
  AmbassadorChatController,
} from './ambassador-chat.controller';
import { AmbassadorChatService } from './ambassador-chat.service';
import {
  AmbassadorAdminDiscountController,
  AmbassadorDiscountController,
} from './ambassador-discount.controller';
import { AmbassadorDiscountService } from './ambassador-discount.service';
import { AmbassadorPerformanceService } from './ambassador-performance.service';
import {
  AmbassadorProgramController,
  AmbassadorsController,
} from './ambassadors.controller';
import { AmbassadorsService } from './ambassadors.service';

@Module({
  imports: [AuthModule],
  // المتحكّمات ذات المسارات الثابتة (`admin/chat`, `admin/personal-discounts`)
  // قبل `AmbassadorsController` حتى لا تلتقطها مساراته ذات المعاملات.
  controllers: [
    AmbassadorAdminChatController,
    AmbassadorAdminDiscountController,
    AmbassadorChatController,
    AmbassadorDiscountController,
    AmbassadorsController,
    AmbassadorProgramController,
  ],
  providers: [
    AmbassadorsService,
    AmbassadorAuditService,
    AmbassadorDiscountService,
    AmbassadorChatService,
    AmbassadorPerformanceService,
  ],
  exports: [AmbassadorsService, AmbassadorDiscountService, AmbassadorAuditService],
})
export class AmbassadorsModule {}
