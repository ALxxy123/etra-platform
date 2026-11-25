import { InvoicesModule } from '../invoices/invoices.module';
import { WalletModule } from '../wallet/wallet.module';
import { Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module';
import { CoursesModule } from '../courses/courses.module';
import { ConfigService } from '@nestjs/config';
import { AmbassadorsModule } from '../ambassadors/ambassadors.module';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { PaymentsController } from './payments.controller';
import { WalletReviewsController } from './wallet-reviews.controller';
import { WalletReviewsService } from './wallet-reviews.service';
import { PaymentsService } from './payments.service';
import { ManualPaymentsService } from './manual-payments.service';
import { PaymentLockService } from './payment-lock.service';
import { AbandonedCheckoutService } from './abandoned-checkout.service';
import { PAYMENT_PROVIDER } from './providers/payment-provider.interface';
import { MockPaymentProvider } from './providers/mock.provider';
import { MoyasarProvider } from './providers/moyasar.provider';
import { StreamPayProvider } from './providers/streampay.provider';
import { TabbyProvider } from './providers/tabby/tabby.provider';
import { PaymentGatewayRegistry } from './payment-gateway.registry';
import { PaymentEligibilityService } from './payment-eligibility.service';
import { TabbyCheckoutService } from './tabby-checkout.service';
import { PaymentProductRegistry } from './payment-products';
import { CheckoutSessionsService } from './checkout-sessions.service';
import { StudentWalletModule } from '../student-wallet/student-wallet.module';
import { AccessGrantsModule } from '../access-grants/access-grants.module';
import { BootcampSeatOrdersController } from './bootcamp-seat-orders.controller';
import { BootcampSeatOrdersService } from './bootcamp-seat-orders.service';

@Module({
  imports: [
    StudentWalletModule,
    WalletModule,
    InvoicesModule,
    EnrollmentsModule,
    SubscriptionsModule,
    AmbassadorsModule,
    CouponsModule,
    CoursesModule,
    AccessGrantsModule,
  ],
  controllers: [PaymentsController, WalletReviewsController, BootcampSeatOrdersController],
  providers: [
    PaymentsService,
    BootcampSeatOrdersService,
    ManualPaymentsService,
    PaymentLockService,
    CheckoutSessionsService,
    WalletReviewsService,
    AbandonedCheckoutService,
    MockPaymentProvider,
    MoyasarProvider,
    StreamPayProvider,
    // تابي بوابة ثانية بجانب الأساسية، تُحلّ بحسب الدفعة عبر السجلّ.
    TabbyProvider,
    PaymentGatewayRegistry,
    // أهلية الوسائل بالمبلغ — مصدر القرار الوحيد (الحدّ من الإعدادات).
    PaymentEligibilityService,
    TabbyCheckoutService,
    PaymentProductRegistry,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (
        config: ConfigService,
        mock: MockPaymentProvider,
        moyasar: MoyasarProvider,
        streampay: StreamPayProvider,
      ) => {
        switch (config.get<string>('PAYMENT_GATEWAY')) {
          case 'streampay':
            return streampay;
          case 'moyasar':
            return moyasar;
          default:
            return mock;
        }
      },
      inject: [
        ConfigService,
        MockPaymentProvider,
        MoyasarProvider,
        StreamPayProvider,
      ],
    },
  ],
  exports: [PaymentsService, ManualPaymentsService, PaymentProductRegistry],
})
export class PaymentsModule {}
