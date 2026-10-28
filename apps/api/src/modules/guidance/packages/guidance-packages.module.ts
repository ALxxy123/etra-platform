import { GuidanceBillingController, GuidanceBillingService } from '../billing/guidance-billing.service';
import { Module } from '@nestjs/common';
import { PaymentsModule } from '../../payments/payments.module';
import { GuidanceEnrollmentSettlement } from './enrollment-settlement.service';
import { GuidanceEnrollmentService } from './enrollment.service';
import { GuidanceEntitlementLedger } from './entitlement-ledger.service';
import {
  GuidanceEnrollmentController,
  GuidancePackagesAdminController,
  GuidancePlansController,
} from './packages.controller';
import { GUIDANCE_PACKAGES_REPOSITORY } from './packages.repository';
import { GuidancePackagesPrismaRepository } from './packages.prisma.repository';
import { GuidancePackagesService } from './packages.service';

/**
 * الباقات والاشتراك ودفتر الاستحقاقات. تستورد وحدة الدفع (لإنشاء الدفعة
 * وتسجيل معالج التسوية)، ولا تستوردها وحدة الدفع — فلا تبعية دائرية.
 */
@Module({
  imports: [PaymentsModule],
  controllers: [GuidanceBillingController, GuidancePlansController, GuidanceEnrollmentController, GuidancePackagesAdminController],
  providers: [
    GuidancePackagesService,
    GuidanceBillingService,
    GuidanceEnrollmentService,
    GuidanceEntitlementLedger,
    GuidanceEnrollmentSettlement,
    { provide: GUIDANCE_PACKAGES_REPOSITORY, useClass: GuidancePackagesPrismaRepository },
  ],
  exports: [GuidanceEntitlementLedger],
})
export class GuidancePackagesModule {}
