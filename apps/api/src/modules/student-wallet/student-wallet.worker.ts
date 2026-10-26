import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StudentWalletService } from './student-wallet.service';
import { PaymentLockService } from '../payments/payment-lock.service';
import { StudentWalletGrantsService } from './student-wallet-grants.service';

@Injectable()
export class StudentWalletWorker {
  private readonly logger = new Logger(StudentWalletWorker.name);
  constructor(private readonly prisma: PrismaService, private readonly wallet: StudentWalletService, private readonly notifications: NotificationsService,
    private readonly locks: PaymentLockService, private readonly grants: StudentWalletGrantsService) {}

  /** One worker database-wide: a second instance on the same database skips the cycle. */
  @Cron('27 * * * * *', { name: 'student-wallet-worker' })
  async process() { await this.locks.runSingleton('student-wallet-worker', () => this.processCycle()); }

  private async processCycle() {
    await this.grants.processApproved();
    const lots = await this.prisma.studentWalletLot.findMany({ where: { pendingMinor: { gt: 0n }, availableAt: { lte: new Date() }, wallet: { status: 'ACTIVE' } }, orderBy: { availableAt: 'asc' }, take: 100 });
    for (const lot of lots) {
      try { await this.wallet.maturePendingLot(lot.id); }
      catch (error) { this.logger.error(`Wallet pending release failed: ${lot.id}`, error); }
    }
    const messages = await this.prisma.studentWalletOutbox.findMany({ where: { deliveredAt: null, nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: 100 });
    // A hidden wallet must not be announced by its own notifications (e.g. a grant prepared
    // before launch). Hold them; they are delivered once the wallet is shown to that student.
    const visible = await this.wallet.visibleUserIds([...new Set(messages.map(message => message.userId))]);
    for (const message of messages) {
      if (!visible.has(message.userId)) {
        await this.prisma.studentWalletOutbox.update({ where: { id: message.id }, data: { nextAttemptAt: new Date(Date.now() + 10 * 60_000) } });
        continue;
      }
      try {
        await this.notifications.create({ userId: message.userId, type: 'SYSTEM', title: message.title, message: message.message,
          dedupeKey: `student-wallet:${message.businessKey}`, data: { walletEvent: message.type } });
        await this.prisma.studentWalletOutbox.update({ where: { id: message.id }, data: { deliveredAt: new Date(), attempts: { increment: 1 } } });
      } catch (error) {
        await this.prisma.studentWalletOutbox.update({ where: { id: message.id }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + Math.min(3600, 2 ** Math.min(message.attempts, 10)) * 1000) } });
        this.logger.error(`Wallet notification retry: ${message.id}`, error);
      }
    }
    // Hold finality is reviewed with provider evidence by PaymentsService.reviewWalletHolds.
  }

  @Cron('3 15 * * * *', { name: 'student-wallet-reconciliation' })
  async reconcile() { await this.locks.runSingleton('student-wallet-reconciliation', () => this.reconcileCycle()); }

  private async reconcileCycle() {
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
