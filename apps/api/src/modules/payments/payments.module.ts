import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AmbassadorsModule } from '../ambassadors/ambassadors.module';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PAYMENT_PROVIDER } from './providers/payment-provider.interface';
import { MockPaymentProvider } from './providers/mock.provider';
import { MoyasarProvider } from './providers/moyasar.provider';

@Module({
  imports: [EnrollmentsModule, SubscriptionsModule, AmbassadorsModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    MockPaymentProvider,
    MoyasarProvider,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (
        config: ConfigService,
        mock: MockPaymentProvider,
        moyasar: MoyasarProvider,
      ) =>
        config.get<string>('PAYMENT_GATEWAY') === 'moyasar'
          ? moyasar
          : mock,
      inject: [ConfigService, MockPaymentProvider, MoyasarProvider],
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
