import { Module } from '@nestjs/common';
import { StudentWalletController } from './student-wallet.controller';
import { StudentWalletService } from './student-wallet.service';
import { StudentWalletPolicyService } from './student-wallet-policy.service';
import { SettingsModule } from '../settings/settings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StudentWalletWorker } from './student-wallet.worker';
import { StudentWalletReportsService } from './student-wallet-reports.service';
import { PaymentLockService } from '../payments/payment-lock.service';
import { StudentWalletGrantsService } from './student-wallet-grants.service';
import { CashbackCatalogService } from './cashback-catalog.service';

@Module({ imports: [SettingsModule, NotificationsModule], controllers: [StudentWalletController], providers: [StudentWalletService, CashbackCatalogService, StudentWalletGrantsService, StudentWalletPolicyService, StudentWalletReportsService, StudentWalletWorker, PaymentLockService], exports: [StudentWalletService] })
export class StudentWalletModule {}
