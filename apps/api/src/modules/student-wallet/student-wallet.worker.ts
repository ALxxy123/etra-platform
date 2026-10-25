import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StudentWalletService } from './student-wallet.service';

@Injectable()
export class StudentWalletWorker {
  private readonly logger = new Logger(StudentWalletWorker.name);
  constructor(private readonly prisma: PrismaService, private readonly wallet: StudentWalletService, private readonly notifications: NotificationsService) {}

  @Cron('*/1 * * * *')
  async process() {
    const lots = await this.prisma.studentWalletLot.findMany({ where: { pendingMinor: { gt: 0n }, availableAt: { lte: new Date() }, wallet: { status: 'ACTIVE' } }, orderBy: { availableAt: 'asc' }, take: 100 });
    for (const lot of lots) {
      try { await this.wallet.maturePendingLot(lot.id); }
      catch (error) { this.logger.error(`Wallet pending release failed: ${lot.id}`, error); }
    }
    const messages = await this.prisma.studentWalletOutbox.findMany({ where: { deliveredAt: null, nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: 100 });
    for (const message of messages) {
      try {
        await this.notifications.create({ userId: message.userId, type: 'SYSTEM', title: message.title, message: message.message,
          dedupeKey: `student-wallet:${message.businessKey}`, data: { walletEvent: message.type } });
        await this.prisma.studentWalletOutbox.update({ where: { id: message.id }, data: { deliveredAt: new Date(), attempts: { increment: 1 } } });
      } catch (error) {
        await this.prisma.studentWalletOutbox.update({ where: { id: message.id }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + Math.min(3600, 2 ** Math.min(message.attempts, 10)) * 1000) } });
        this.logger.error(`Wallet notification retry: ${message.id}`, error);
      }
    }
    // Never infer provider finality from elapsed time. Escalate due holds, never release them here.
    const holds = await this.prisma.studentWalletHold.findMany({ where: { status: 'RESERVED', nextReviewAt: { lte: new Date() } }, take: 100 });
    for (const hold of holds) {
      await this.notifications.notifyAdmins({ type: 'SYSTEM', title: 'حجز محفظة يحتاج مراجعة', message: 'تحقق من نهائية حالة الدفع قبل تحرير حجز المحفظة.', dedupeKey: `wallet-hold-review:${hold.id}`, data: { holdId: hold.id } });
      await this.prisma.studentWalletHold.updateMany({ where: { id: hold.id, status: 'RESERVED' }, data: { nextReviewAt: new Date(Date.now() + 3_600_000) } });
    }
  }

  @Cron('0 * * * *')
  async reconcile() {
    // Full cursor walk; existing obligations continue to be audited with flags off.
    let cursor: string | undefined;
    for (;;) {
      const rows = await this.prisma.studentWallet.findMany({ ...(cursor ? { where: { id: { gt: cursor } } } : {}), orderBy: { id: 'asc' }, take: 100 });
      if (!rows.length) break;
      for (const wallet of rows) {
        try {
          const result = await this.wallet.reconcile(wallet.userId);
          if (!result.passed) await this.notifications.notifyAdmins({ type: 'SYSTEM', title: 'اختلاف في مطابقة محفظة إترا', message: 'أوقف النظام الكتابة على المحفظة لحين مراجعة السجل.', dedupeKey: `wallet-reconciliation:${wallet.id}`, data: { walletId: wallet.id } });
        } catch (error) { this.logger.error(`Wallet reconciliation failed: ${wallet.id}`, error); }
      }
      cursor = rows.at(-1)!.id;
    }
  }
}
