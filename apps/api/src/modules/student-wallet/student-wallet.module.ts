import { Module } from '@nestjs/common';
import { StudentWalletController } from './student-wallet.controller';
import { StudentWalletService } from './student-wallet.service';
import { StudentWalletPolicyService } from './student-wallet-policy.service';
import { SettingsModule } from '../settings/settings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StudentWalletWorker } from './student-wallet.worker';

@Module({ imports: [SettingsModule, NotificationsModule], controllers: [StudentWalletController], providers: [StudentWalletService, StudentWalletPolicyService, StudentWalletWorker], exports: [StudentWalletService] })
export class StudentWalletModule {}
