import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type StudentWalletJournal } from '@prisma/client';
import { PERMISSIONS, ROLE_PERMISSIONS } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import { cumulativeCashbackReversal } from '../payments/wallet-funding';
import { evaluateBootcamp } from '../courses/bootcamp-status';
import { KeyedQueue } from './keyed-queue';
import { adjustmentBudgetUsed, DAILY_ADJUSTMENT_LIMIT_MINOR, selfApprovalAllowed } from './student-wallet-grant-budget';
import { ADJUSTMENT_LABELS, JOURNAL_LABELS, adjustmentCategoryAllowed, minor, cashbackMinor, type AdjustmentKind, type AmountCommand, type HoldCommand, type WalletCategory, type WalletCommand, type WalletHistoryQuery, type WalletResult, type WalletTx } from './student-wallet.types';

type Category = WalletCategory | 'PLATFORM';
type Bucket = 'AVAILABLE' | 'RESERVED' | 'PENDING' | 'CLEARING';
type Entry = { category: Category; bucket: Bucket; delta: bigint };
const FLAGS = ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'refundToWalletEnabled', 'mixedSpendEnabled', 'providerFinalityVerified'] as const;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value, (_, item) => typeof item === 'bigint' ? item.toString() : item)).digest('hex');

@Injectable()
export class StudentWalletService {
  /** Per-student, per-instance serialization in front of the pool; see transaction(). */
  private readonly queue = new KeyedQueue(64);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Callers with a tx own retrying the entire business transaction. No provider calls here.
   * READ COMMITTED on purpose: every money movement first takes the per-student advisory
   * lock, so statements after it read the latest committed state. Under SERIALIZABLE the
   * snapshot is taken by the lock statement itself, before the wait, and every queued
   * waiter then fails with P2034 (measured: 20 parallel purchases lost valid ones).
   *
   * Waiters hold a pool connection, so a burst can exhaust Prisma's default 2 s `maxWait`
   * (P2028, measured under a 50-operation storm). Retrying is safe: every command is
   * idempotent by its businessKey and a rolled-back attempt left nothing behind. When
   * retries run out the caller gets a retryable 503, never a raw 500.
   *
   * `studentKey` queues the transaction in-process per student first (KeyedQueue), so a
   * burst on one wallet holds one connection per instance instead of the whole pool.
   * Work inside must pass its `tx` to nested wallet calls, never a key: re-queuing on the
   * same key from inside its own job would wait on itself.
   */
  async transaction<T>(work: (tx: WalletTx) => Promise<T>, tx?: WalletTx, studentKey?: string): Promise<T> {
    if (tx) return work(tx);
    if (studentKey) return this.queue.run(studentKey, () => this.transaction(work));
    for (let attempt = 0; ; attempt++) {
      try { return await this.prisma.$transaction(work, { isolationLevel: 'ReadCommitted', maxWait: 10_000, timeout: 20_000 }); }
      catch (error) {
        const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
        if (code !== 'P2034' && code !== 'P2028') throw error;
        if (attempt >= 4) throw new ServiceUnavailableException('WALLET_BUSY');
        await new Promise(resolve => setTimeout(resolve, 10 + Math.random() * 30 * (attempt + 1)));
      }
    }
  }

  private amount(value: string | bigint, zero = false) {
    try { return minor(value, zero); } catch { throw new BadRequestException('INVALID_MINOR_AMOUNT'); }
  }

  async capabilities(userId: string, tx: WalletTx = this.prisma) {
    const rows = await tx.setting.findMany({ where: { key: { startsWith: 'studentWallet.' } } });
    const values = new Map(rows.map(row => [row.key.slice(14), row.value]));
    return this.capabilitiesFromValues(userId, values);
  }

  /**
   * What a visitor without an account would get: the stored switches while the launch is
   * general, and nothing while an allowlist restricts the rollout (no visitor is on it).
   */
  async anonymousCapabilities(tx: WalletTx = this.prisma) {
    return this.capabilities('', tx);
  }

  /** Students who can currently see their wallet; one settings read for the whole batch. */
  async visibleUserIds(userIds: string[]) {
    const rows = await this.prisma.setting.findMany({ where: { key: { startsWith: 'studentWallet.' } } });
    const values = new Map(rows.map(row => [row.key.slice(14), row.value]));
    return new Set(userIds.filter(id => this.capabilitiesFromValues(id, values).visible));
  }

  private capabilitiesFromValues(userId: string, values: Map<string, Prisma.JsonValue>) {
    const allowed = Array.isArray(values.get('allowlist')) && (values.get('allowlist') as unknown[]).includes(userId);
    const result = Object.fromEntries(FLAGS.map(flag => [flag, values.get(flag) === true]));
    // Allowlist restricts rollout when populated; it never overrides a kill switch.
    if (Array.isArray(values.get('allowlist')) && (values.get('allowlist') as unknown[]).length && !allowed)
      for (const flag of FLAGS) result[flag] = false;
    return result as Record<typeof FLAGS[number], boolean>;
  }

  private async lock(userId: string, tx: WalletTx, existingObligation = false) {
    // Shared; policy approval takes it exclusively, so a kill switch never races a money movement.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1293, 1)`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet:${userId}`}, 0))`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, deletedAt: true, status: true } });
    if (!user || (user.deletedAt && !existingObligation)) throw new NotFoundException('WALLET_OWNER_NOT_FOUND');
    // Deleting a profile does not erase financial obligations. Their retained wallet
    // can settle, but this path must never create a wallet for a deleted account.
    if (existingObligation) {
      const wallet = await tx.studentWallet.findUnique({ where: { userId } });
      if (wallet) return wallet;
      if (user.deletedAt) throw new NotFoundException('WALLET_NOT_FOUND');
    }
    return tx.studentWallet.upsert({ where: { userId }, create: { userId }, update: {} });
  }

  private async requireFlag(userId: string, flag: typeof FLAGS[number], tx: WalletTx) {
    if (!(await this.capabilities(userId, tx))[flag]) throw new ForbiddenException(`WALLET_${flag.toUpperCase()}_DISABLED`);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true, deletedAt: true } });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') throw new ForbiddenException('WALLET_OWNER_INACTIVE');
  }

  private assertActive(status: string) {
    if (status !== 'ACTIVE') throw new ConflictException('WALLET_FROZEN');
  }

  private validateCommand(command: WalletCommand) {
    if (!command.businessKey || command.businessKey.length > 180 || !command.sourceId || command.sourceId.length > 180)
      throw new BadRequestException('INVALID_WALLET_REFERENCE');
  }

  private async replay(command: WalletCommand, type: string, extra: unknown, tx: WalletTx) {
    this.validateCommand(command);
    const fingerprint = digest({ ...command, type, extra });
    const previous = await tx.studentWalletJournal.findUnique({ where: { businessKey: command.businessKey } });
    if (previous && previous.fingerprint !== fingerprint) throw new ConflictException('IDEMPOTENCY_CONFLICT');
    return { fingerprint, previous: previous ? previous.result as unknown as WalletResult : undefined };
  }

  private async post(walletId: string, command: WalletCommand, type: string, amount: bigint, signed: bigint, fingerprint: string,
    entries: Entry[], tx: WalletTx, holdId?: string, actorId?: string) {
    if (entries.reduce((sum, entry) => sum + entry.delta, 0n) !== 0n || entries.length < 2)
      throw new Error('UNBALANCED_JOURNAL');
    const available = await tx.studentWalletAccount.aggregate({ where: { walletId, bucket: 'AVAILABLE' }, _sum: { balanceMinor: true } });
    const after = (available._sum.balanceMinor ?? 0n) + entries.filter(e => e.bucket === 'AVAILABLE').reduce((s, e) => s + e.delta, 0n);
    const result: WalletResult = { journalId: randomUUID(), amountMinor: amount.toString(), ...(holdId ? { holdId } : {}) };
    await tx.studentWalletJournal.create({ data: {
      id: result.journalId, walletId, businessKey: command.businessKey, fingerprint, type, sourceId: command.sourceId,
      reason: command.reason?.slice(0, 500) || type, actorId, amountMinor: amount, signedAmountMinor: signed,
      balanceAfterMinor: after, result: result as unknown as Prisma.InputJsonValue,
    } });
    for (const entry of entries) {
      if (entry.delta === 0n) continue;
      const account = await tx.studentWalletAccount.upsert({ where: { walletId_category_bucket: { walletId, category: entry.category, bucket: entry.bucket } },
        create: { walletId, category: entry.category, bucket: entry.bucket }, update: {} });
      // A SQL insert trigger updates the projection; callers cannot silently mint balance.
      await tx.studentWalletPosting.create({ data: { journalId: result.journalId, accountId: account.id,
        creditMinor: entry.delta > 0n ? entry.delta : 0n, debitMinor: entry.delta < 0n ? -entry.delta : 0n } });
    }
    await tx.studentWallet.update({ where: { id: walletId }, data: { version: { increment: 1 } } });
    if (!['HOLD', 'RELEASE', 'CASHBACK'].includes(type)) {
      await tx.studentWalletOutbox.create({ data: { businessKey: `journal:${result.journalId}`, userId: command.userId, type,
        title: type === 'PURCHASE' || type === 'CAPTURE' ? 'تم استخدام رصيد المحفظة' : 'تحديث محفظة إترا',
        message: 'لديك حركة جديدة في سجل محفظة إترا. يمكنك مراجعة تفاصيلها من حسابك.' } });
    }
    return result;
  }

  private async allocate(walletId: string, amount: bigint, tx: WalletTx, category?: WalletCategory) {
    const now = new Date();
    const lots = await tx.studentWalletLot.findMany({ where: { walletId, ...(category ? { category } : {}),
      availableMinor: { gt: 0n }, availableAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }] });
    let remaining = amount;
    const allocations: { lot: typeof lots[number]; amount: bigint }[] = [];
    for (const lot of lots) { const take = lot.availableMinor < remaining ? lot.availableMinor : remaining;
      if (take) allocations.push({ lot, amount: take }); remaining -= take; if (!remaining) break; }
    if (remaining) throw new ConflictException('INSUFFICIENT_AVAILABLE_BALANCE');
    return allocations;
  }

  async reserve(command: AmountCommand, tx?: WalletTx) {
    const amount = this.amount(command.amountMinor);
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client);
      const replay = await this.replay(command, 'HOLD', amount.toString(), client); if (replay.previous) return replay.previous;
      await this.requireFlag(command.userId, 'spendEnabled', client); await this.requireFlag(command.userId, 'mixedSpendEnabled', client);
      await this.requireFlag(command.userId, 'providerFinalityVerified', client); this.assertActive(wallet.status);
      const allocations = await this.allocate(wallet.id, amount, client);
      const hold = await client.studentWalletHold.create({ data: { walletId: wallet.id, sourceId: command.sourceId, amountMinor: amount, nextReviewAt: new Date(Date.now() + 15 * 60_000) } });
      const entries: Entry[] = allocations.flatMap(a => [{ category: a.lot.category as WalletCategory, bucket: 'AVAILABLE', delta: -a.amount }, { category: a.lot.category as WalletCategory, bucket: 'RESERVED', delta: a.amount }]);
      const result = await this.post(wallet.id, command, 'HOLD', amount, 0n, replay.fingerprint, entries, client, hold.id);
      for (const a of allocations) {
        await client.studentWalletLot.update({ where: { id: a.lot.id }, data: { availableMinor: { decrement: a.amount }, reservedMinor: { increment: a.amount } } });
        await client.studentWalletLotAllocation.create({ data: { lotId: a.lot.id, journalId: result.journalId, holdId: hold.id, amountMinor: a.amount, kind: 'RESERVE' } });
      }
      return result;
    }, tx, command.userId);
  }

  async spend(command: AmountCommand, tx?: WalletTx) {
    return this.debit(command, 'PURCHASE', undefined, undefined, tx);
  }

  private async debit(command: AmountCommand, type: string, category?: WalletCategory, actorId?: string, tx?: WalletTx) {
    const amount = this.amount(command.amountMinor);
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client);
      const replay = await this.replay(command, type, { amount: amount.toString(), category }, client); if (replay.previous) return replay.previous;
      await this.requireFlag(command.userId, 'spendEnabled', client); this.assertActive(wallet.status);
      const allocations = await this.allocate(wallet.id, amount, client, category);
      const entries: Entry[] = allocations.map(a => ({ category: a.lot.category as WalletCategory, bucket: 'AVAILABLE', delta: -a.amount }));
      entries.push({ category: 'PLATFORM', bucket: 'CLEARING', delta: amount });
      const result = await this.post(wallet.id, command, type, amount, -amount, replay.fingerprint, entries, client, undefined, actorId);
      for (const a of allocations) {
        await client.studentWalletLot.update({ where: { id: a.lot.id }, data: { availableMinor: { decrement: a.amount }, consumedMinor: { increment: a.amount } } });
        await client.studentWalletLotAllocation.create({ data: { lotId: a.lot.id, journalId: result.journalId, amountMinor: a.amount, kind: 'SPEND' } });
      }
      return result;
    }, tx, command.userId);
  }

  async capture(command: HoldCommand, tx?: WalletTx) { return this.finishHold(command, true, tx); }
  async release(command: HoldCommand & { finalityConfirmed: true }, tx?: WalletTx) {
    if (command.finalityConfirmed !== true) throw new ConflictException('PAYMENT_UNDER_REVIEW');
    return this.finishHold(command, false, tx);
  }

  private async finishHold(command: HoldCommand, capture: boolean, tx?: WalletTx) {
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client, true);
      const type = capture ? 'CAPTURE' : 'RELEASE';
      const replay = await this.replay(command, type, command.holdId, client); if (replay.previous) return replay.previous;
      // Existing obligations settle even when a flag is disabled or the wallet frozen.
      const hold = await client.studentWalletHold.findFirst({ where: { id: command.holdId, walletId: wallet.id } });
      if (!hold) throw new NotFoundException('HOLD_NOT_FOUND');
      if (hold.status !== 'RESERVED') throw new ConflictException('HOLD_ALREADY_FINAL');
      const allocations = await client.studentWalletLotAllocation.findMany({ where: { holdId: hold.id, kind: 'RESERVE' }, include: { lot: true } });
      const entries: Entry[] = allocations.flatMap(a => [{ category: a.lot.category as WalletCategory, bucket: 'RESERVED' as const, delta: -a.amountMinor },
        { category: capture ? 'PLATFORM' as const : a.lot.category as WalletCategory, bucket: capture ? 'CLEARING' as const : 'AVAILABLE' as const, delta: a.amountMinor }]);
      const result = await this.post(wallet.id, command, type, hold.amountMinor, capture ? -hold.amountMinor : 0n, replay.fingerprint, entries, client, hold.id);
      for (const a of allocations) {
        await client.studentWalletLot.update({ where: { id: a.lotId }, data: { reservedMinor: { decrement: a.amountMinor },
          ...(capture ? { consumedMinor: { increment: a.amountMinor } } : { availableMinor: { increment: a.amountMinor } }) } });
        await client.studentWalletLotAllocation.create({ data: { lotId: a.lotId, journalId: result.journalId, holdId: hold.id, amountMinor: a.amountMinor, kind: type } });
        if (!capture) await this.settleRestoredRecovery(command, a.lotId, a.amountMinor, client);
      }
      await client.studentWalletHold.update({ where: { id: hold.id }, data: { status: capture ? 'CAPTURED' : 'RELEASED' } });
      return result;
    }, tx, command.userId);
  }

  private async credit(command: AmountCommand, category: WalletCategory, type: string, availableAt: Date, actorId?: string, tx?: WalletTx) {
    const amount = this.amount(command.amountMinor);
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client);
      const replay = await this.replay(command, type, { amount: amount.toString(), category, availableAt: availableAt.toISOString() }, client); if (replay.previous) return replay.previous;
      if (type !== 'REFUND') { await this.requireFlag(command.userId, 'creditsEnabled', client); this.assertActive(wallet.status); }
      const pending = availableAt > new Date();
      const result = await this.post(wallet.id, command, type, amount, amount, replay.fingerprint,
        [{ category, bucket: pending ? 'PENDING' : 'AVAILABLE', delta: amount }, { category: 'PLATFORM', bucket: 'CLEARING', delta: -amount }], client, undefined, actorId);
      await client.studentWalletLot.create({ data: { walletId: wallet.id, category, sourceId: command.sourceId, originalMinor: amount,
        availableMinor: pending ? 0n : amount, pendingMinor: pending ? amount : 0n, availableAt } });
      return result;
    }, tx, command.userId);
  }

  async awardCashback(command: WalletCommand & { eligibleExternalMinor: string | bigint; rateBps: number; capMinor?: string | bigint; availableAt: Date }, tx?: WalletTx) {
    let amount: bigint; try { amount = cashbackMinor(command.eligibleExternalMinor, command.rateBps, command.capMinor); } catch { throw new BadRequestException('INVALID_CASHBACK'); }
    if (!amount) return null;
    return this.transaction(async client => {
      // Settlement needs a final outcome. An award that can no longer be paid (kill switch,
      // rollout, frozen wallet, inactive account) is recorded as forfeited once, instead of
      // failing settlement into an endless retry and paying later at a stale rate.
      const forfeited = () => client.studentWalletAudit.findFirst({ where: { userId: command.userId, action: 'CASHBACK_FORFEITED', data: { path: ['sourceId'], equals: command.sourceId } } });
      const forfeit = async (cause: string) => {
        if (!await forfeited()) await client.studentWalletAudit.create({ data: { userId: command.userId, action: 'CASHBACK_FORFEITED',
          reason: 'لم تُمنح مكافأة الشراء لأن شروط المنح لم تكن متاحة عند تسوية الدفع', data: { sourceId: command.sourceId, amountMinor: amount.toString(), cause } } });
        return null;
      };
      if (await forfeited()) return null;
      const owner = await client.user.findUnique({ where: { id: command.userId }, select: { status: true, deletedAt: true } });
      if (!owner || owner.deletedAt || owner.status !== 'ACTIVE') return forfeit('OWNER_INACTIVE');
      const wallet = await this.lock(command.userId, client);
      const existing = await client.studentWalletCashbackAward.findUnique({ where: { walletId_sourceId: { walletId: wallet.id, sourceId: command.sourceId } } });
      if (existing?.status === 'REVERSED') return null;
      if (!existing) {
        const flags = await this.capabilities(command.userId, client);
        if (!flags.cashbackEnabled || !flags.creditsEnabled) return forfeit('CASHBACK_DISABLED');
        if (wallet.status !== 'ACTIVE') return forfeit(`WALLET_${wallet.status}`);
      }
      if (existing) {
        if (existing.eligibleExternalMinor !== this.amount(command.eligibleExternalMinor, true) || existing.rateBps !== command.rateBps || existing.amountMinor !== amount)
          throw new ConflictException('IDEMPOTENCY_CONFLICT');
        const journal = await client.studentWalletJournal.findFirst({ where: { walletId: wallet.id, sourceId: command.sourceId, type: 'CASHBACK' } });
        return journal?.result as unknown as WalletResult;
      }
      await this.requireFlag(command.userId, 'cashbackEnabled', client);
      const result = await this.credit({ ...command, amountMinor: amount }, 'PROMOTIONAL', 'CASHBACK', command.availableAt, undefined, client);
      if (!existing) await client.studentWalletCashbackAward.create({ data: { walletId: wallet.id, sourceId: command.sourceId,
        eligibleExternalMinor: this.amount(command.eligibleExternalMinor, true), rateBps: command.rateBps,
        capMinor: command.capMinor === undefined ? null : this.amount(command.capMinor, true), amountMinor: amount,
        availableAt: command.availableAt, status: command.availableAt > new Date() ? 'PENDING' : 'AVAILABLE' } });
      return result;
    }, tx, command.userId);
  }

  /** Full refund of the purchase: the whole award is withdrawn. */
  async reverseCashback(command: WalletCommand, tx?: WalletTx) {
    return this.adjustCashbackForRefund({ ...command, cumulativeRefundedMinor: 'ALL' }, tx);
  }

  /**
   * Bring an award in line with how much of its purchase has been refunded so far
   * (approved policy, architecture.md): entitlement = cashback(eligible − refunded),
   * computed cumulatively so rounding never drifts across several partial refunds.
   *
   * The withdrawal takes unspent reward first (pending, then available). What the
   * student already spent is recorded as `recoveryMinor` — never a negative balance,
   * never taken from other money. Idempotent: replaying the same cumulative level, or a
   * lower one arriving out of order, moves nothing because `reversedMinor` already covers it.
   */
  async adjustCashbackForRefund(command: WalletCommand & { cumulativeRefundedMinor: string | bigint | 'ALL' }, tx?: WalletTx) {
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client, true);
      const award = await client.studentWalletCashbackAward.findUnique({ where: { walletId_sourceId: { walletId: wallet.id, sourceId: command.sourceId } } });
      if (!award) return { reversedMinor: '0', recoveryMinor: '0' };
      const refunded = command.cumulativeRefundedMinor === 'ALL' ? award.eligibleExternalMinor
        : (() => { const value = this.amount(command.cumulativeRefundedMinor, true); return value > award.eligibleExternalMinor ? award.eligibleExternalMinor : value; })();
      const target = refunded === award.eligibleExternalMinor ? award.amountMinor
        : cumulativeCashbackReversal(award.eligibleExternalMinor, refunded, award.rateBps, award.capMinor ?? undefined);
      const delta = target - award.reversedMinor;
      if (delta <= 0n) return { reversedMinor: '0', recoveryMinor: award.recoveryMinor.toString() };

      const lots = await client.studentWalletLot.findMany({ where: { walletId: wallet.id, sourceId: command.sourceId, category: 'PROMOTIONAL' }, orderBy: { createdAt: 'asc' } });
      const takes: { lotId: string; pending: bigint; available: bigint }[] = [];
      let remaining = delta;
      for (const lot of lots) {
        const pending = lot.pendingMinor < remaining ? lot.pendingMinor : remaining; remaining -= pending;
        const available = lot.availableMinor < remaining ? lot.availableMinor : remaining; remaining -= available;
        if (pending || available) takes.push({ lotId: lot.id, pending, available });
        if (!remaining) break;
      }
      const taken = delta - remaining;
      let journalId: string | null = null;
      if (taken) {
        const reversal = { ...command, businessKey: `${command.sourceId}:reversal:${target}`, reason: command.reason || 'إلغاء مكافأة مرتبطة بعملية شراء مسترجعة' };
        const replay = await this.replay(reversal, 'CASHBACK_REVERSAL', { awardId: award.id, target: target.toString() }, client);
        if (replay.previous) return { reversedMinor: '0', recoveryMinor: award.recoveryMinor.toString() };
        const pendingTotal = takes.reduce((sum, take) => sum + take.pending, 0n);
        const availableTotal = takes.reduce((sum, take) => sum + take.available, 0n);
        const entries: Entry[] = [{ category: 'PLATFORM', bucket: 'CLEARING', delta: taken }];
        if (pendingTotal) entries.push({ category: 'PROMOTIONAL', bucket: 'PENDING', delta: -pendingTotal });
        if (availableTotal) entries.push({ category: 'PROMOTIONAL', bucket: 'AVAILABLE', delta: -availableTotal });
        journalId = (await this.post(wallet.id, reversal, 'CASHBACK_REVERSAL', taken, -taken, replay.fingerprint, entries, client)).journalId;
        for (const take of takes) await client.studentWalletLot.update({ where: { id: take.lotId }, data: {
          pendingMinor: { decrement: take.pending }, availableMinor: { decrement: take.available }, consumedMinor: { increment: take.pending + take.available } } });
      }
      const reversed = award.reversedMinor + delta;
      await client.studentWalletCashbackAward.update({ where: { id: award.id }, data: {
        reversedMinor: reversed, recoveryMinor: { increment: remaining }, ...(reversed === award.amountMinor ? { status: 'REVERSED' } : {}) } });
      await client.studentWalletAudit.create({ data: { userId: command.userId, action: reversed === award.amountMinor ? 'CASHBACK_REVERSED' : 'CASHBACK_PARTIALLY_REVERSED',
        reason: command.reason || 'استرجاع الشراء الأصلي', data: { awardId: award.id, refundedEligibleMinor: refunded.toString(),
          withdrawnMinor: taken.toString(), recoveryMinor: remaining.toString(), journalId } } });
      return { reversedMinor: delta.toString(), recoveryMinor: (award.recoveryMinor + remaining).toString() };
    }, tx, command.userId);
  }

  /**
   * Mirrors PaymentsService.refundGate, read live: a postponed bootcamp, or one without a start
   * date, stays refundable, so its cashback must not become spendable yet. Otherwise the
   * student could spend the reward, then refund the purchase and leave an unrecoverable gap.
   */
  private async stillRefundable(payment: { courseId: string | null }, tx: WalletTx) {
    // Other purchases are refundable for REFUND_WINDOW_DAYS (3) after payment, while cashback is
    // held at least 7 days (catalog minimum), so only a LIVE bootcamp can still be refundable here.
    const course = payment.courseId ? await tx.course.findFirst({ where: { id: payment.courseId, deletedAt: null },
      select: { kind: true, deliveryMode: true, startsAt: true, endsAt: true, enrollmentClosesAt: true, seats: true } }) : null;
    return course?.kind === 'BOOTCAMP' && course.deliveryMode === 'LIVE' && evaluateBootcamp(course, 0).refundable;
  }

  async maturePendingLot(lotId: string) {
    const owner = await this.prisma.studentWalletLot.findUnique({ where: { id: lotId }, select: { wallet: { select: { userId: true } } } });
    if (!owner) return;
    return this.transaction(async tx => {
      const initial = await tx.studentWalletLot.findUnique({ where: { id: lotId }, include: { wallet: true } });
      if (!initial) return;
      const wallet = await this.lock(initial.wallet.userId, tx);
      const lot = await tx.studentWalletLot.findUniqueOrThrow({ where: { id: lotId } });
      if (!lot.pendingMinor || lot.availableAt > new Date()) return;
      // Cashback matures only while its purchase still stands: a refund whose wallet
      // settlement is still pending, or a gateway refund not yet synchronized into the
      // award, freezes it for a day. A synchronized partial refund has already reduced it.
      const source = /^payment:([0-9a-f-]{36}):cashback$/.exec(lot.sourceId)?.[1];
      if (source) {
        const payment = await tx.payment.findUnique({ where: { id: source }, select: { status: true, metadata: true, courseId: true } });
        const flags = (payment?.metadata ?? {}) as Record<string, unknown>;
        if (payment?.status !== 'PAID' || flags.gatewayRefundSyncNeededAt || flags.walletSettlementReviewAt || await this.stillRefundable(payment, tx)) {
          await tx.studentWalletLot.update({ where: { id: lot.id }, data: { availableAt: new Date(Date.now() + 86_400_000) } });
          return;
        }
      }
      const command = { userId: initial.wallet.userId, businessKey: `mature:${lot.id}`, sourceId: lot.sourceId, reason: 'أصبحت المكافأة متاحة للاستخدام' };
      const replay = await this.replay(command, 'CASHBACK_AVAILABLE', lot.id, tx); if (replay.previous) return;
      const result = await this.post(wallet.id, command, 'CASHBACK_AVAILABLE', lot.pendingMinor, 0n, replay.fingerprint,
        [{ category: lot.category as WalletCategory, bucket: 'PENDING', delta: -lot.pendingMinor }, { category: lot.category as WalletCategory, bucket: 'AVAILABLE', delta: lot.pendingMinor }], tx);
      await tx.studentWalletLot.update({ where: { id: lot.id }, data: { pendingMinor: 0n, availableMinor: { increment: lot.pendingMinor } } });
      await tx.studentWalletCashbackAward.updateMany({ where: { walletId: wallet.id, sourceId: lot.sourceId, status: 'PENDING' }, data: { status: 'AVAILABLE' } });
      return result;
    }, undefined, owner.wallet.userId);
  }

  /** Refund only prior wallet funding, preserving original lot category and cumulative cap. */
  async refund(command: AmountCommand & { originalSourceId: string }, tx?: WalletTx) {
    const amount = this.amount(command.amountMinor);
    return this.transaction(async client => {
      const wallet = await this.lock(command.userId, client, true);
      const replay = await this.replay(command, 'REFUND', { amount: amount.toString(), originalSourceId: command.originalSourceId }, client); if (replay.previous) return replay.previous;
      const spent = await client.studentWalletLotAllocation.findMany({ where: { journal: { walletId: wallet.id, sourceId: command.originalSourceId, type: { in: ['PURCHASE', 'CAPTURE'] } }, kind: { in: ['SPEND', 'CAPTURE'] } }, include: { lot: true } });
      const refunds = await client.studentWalletLotAllocation.findMany({ where: { kind: `REFUND:${command.originalSourceId}`, journal: { walletId: wallet.id } } });
      const refunded = new Map<string, bigint>(); for (const r of refunds) refunded.set(r.lotId, (refunded.get(r.lotId) ?? 0n) + r.amountMinor);
      let remaining = amount; const allocations: { lot: typeof spent[number]['lot']; amount: bigint }[] = [];
      for (const s of spent) { const rest = s.amountMinor - (refunded.get(s.lotId) ?? 0n); const take = rest < remaining ? rest : remaining;
        if (take > 0n) { allocations.push({ lot: s.lot, amount: take }); remaining -= take; } if (!remaining) break; }
      if (remaining) throw new ConflictException('REFUND_EXCEEDS_WALLET_FUNDING');
      const entries: Entry[] = allocations.map(a => ({ category: a.lot.category as WalletCategory, bucket: 'AVAILABLE', delta: a.amount })); entries.push({ category: 'PLATFORM', bucket: 'CLEARING', delta: -amount });
      const result = await this.post(wallet.id, command, 'REFUND', amount, amount, replay.fingerprint, entries, client);
      for (const a of allocations) {
        await client.studentWalletLot.update({ where: { id: a.lot.id }, data: { consumedMinor: { decrement: a.amount }, availableMinor: { increment: a.amount },
          ...(a.lot.expiresAt && a.lot.expiresAt < new Date() ? { expiresAt: new Date(Date.now() + 30 * 86_400_000) } : {}) } });
        await client.studentWalletLotAllocation.create({ data: { lotId: a.lot.id, journalId: result.journalId, amountMinor: a.amount, kind: `REFUND:${command.originalSourceId}` } });
        await this.settleRestoredRecovery(command, a.lot.id, a.amount, client);
      }
      return result;
    }, tx, command.userId);
  }

  async getSummary(userId: string, admin = false) {
    const featureCapabilities = await this.capabilities(userId);
    if (!admin && !featureCapabilities.visible) throw new NotFoundException('WALLET_NOT_AVAILABLE');
    const wallet = await this.prisma.studentWallet.findUnique({ where: { userId }, include: { accounts: true } });
    const sum = (bucket: string) => wallet?.accounts.filter(a => a.bucket === bucket).reduce((s, a) => s + a.balanceMinor, 0n).toString() ?? '0';
    const [earned, spent] = wallet ? await Promise.all([
      this.prisma.studentWalletJournal.aggregate({ where: { walletId: wallet.id, type: { in: ['CASHBACK', 'ADJUSTMENT_CREDIT'] } }, _sum: { amountMinor: true } }),
      this.prisma.studentWalletJournal.aggregate({ where: { walletId: wallet.id, type: { in: ['PURCHASE', 'CAPTURE'] } }, _sum: { amountMinor: true } }),
    ]) : [null, null];
    const recovery = wallet ? await this.prisma.studentWalletCashbackAward.aggregate({ where: { walletId: wallet.id }, _sum: { recoveryMinor: true } }) : null;
    return { userId, availableMinor: sum('AVAILABLE'), reservedMinor: sum('RESERVED'), pendingMinor: sum('PENDING'), rewardRecoveryMinor: (recovery?._sum.recoveryMinor ?? 0n).toString(),
      totalEarnedMinor: (earned?._sum.amountMinor ?? 0n).toString(), totalSpentMinor: (spent?._sum.amountMinor ?? 0n).toString(),
      currency: 'SAR', status: wallet?.status ?? 'ACTIVE', asOf: new Date().toISOString(), version: wallet?.version ?? 0, featureCapabilities };
  }

  async history(userId: string, query: WalletHistoryQuery = {}, admin = false) {
    if (!admin && !(await this.capabilities(userId)).visible) throw new NotFoundException('WALLET_NOT_AVAILABLE');
    const take = Math.min(Math.max(query.limit ?? 20, 1), 50);
    const filter: Prisma.StudentWalletJournalWhereInput = { wallet: { userId } };
    if (query.cursor) { if (!/^\d+$/.test(query.cursor)) throw new BadRequestException('INVALID_CURSOR'); filter.sequence = { lt: BigInt(query.cursor) }; }
    if (query.type) {
      if (query.type === 'CREDIT') filter.signedAmountMinor = { gt: 0n };
      else if (query.type === 'DEBIT') filter.signedAmountMinor = { lt: 0n };
      else filter.type = query.type;
    }
    if (query.from || query.to) { const from = query.from ? new Date(query.from) : undefined; const to = query.to ? new Date(query.to) : undefined;
      if ((from && !Number.isFinite(+from)) || (to && !Number.isFinite(+to))) throw new BadRequestException('INVALID_DATE'); filter.createdAt = { gte: from, lte: to }; }
    if (query.q?.trim()) {
      const search = query.q.trim().slice(0, 100);
      const isReference = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search);
      filter.OR = [{ reason: { contains: search, mode: 'insensitive' } }, { sourceId: { contains: search, mode: 'insensitive' } },
        ...(isReference ? [{ id: search }] : [])];
    }
    const rows = await this.prisma.studentWalletJournal.findMany({ where: filter, orderBy: { sequence: 'desc' }, take: take + 1 });
    return { items: await this.publicJournals(rows.slice(0, take)), nextCursor: rows.length > take ? rows[take - 1]!.sequence.toString() : null };
  }

  /** Accounting posting state is immutable; reward/hold lifecycle is separate current state. */
  private async publicJournals(rows: StudentWalletJournal[]) {
    if (!rows.length) return [];
    const sources = rows.map(row => ({ walletId: row.walletId, sourceId: row.sourceId }));
    const holdReferences = rows.flatMap(row => {
      const result = row.result as Record<string, unknown> | null;
      return typeof result?.holdId === 'string' ? [{ id: result.holdId, walletId: row.walletId }] : [];
    });
    const [awards, holds] = await Promise.all([
      this.prisma.studentWalletCashbackAward.findMany({ where: { OR: sources },
        select: { walletId: true, sourceId: true, status: true, reversedMinor: true, availableAt: true } }),
      holdReferences.length ? this.prisma.studentWalletHold.findMany({ where: { OR: holdReferences },
        select: { id: true, walletId: true, status: true } }) : [],
    ]);
    const awardBySource = new Map(awards.map(award => [`${award.walletId}:${award.sourceId}`, award]));
    const holdById = new Map(holds.map(hold => [`${hold.walletId}:${hold.id}`, hold]));
    return rows.map(row => {
      const award = awardBySource.get(`${row.walletId}:${row.sourceId}`);
      const result = row.result as Record<string, unknown> | null;
      const hold = holdById.get(`${row.walletId}:${String(result?.holdId ?? '')}`);
      return { ...this.publicJournal(row), postingStatus: 'POSTED' as const,
        rewardStatus: award ? award.status === 'REVERSED' ? 'REVERSED' : award.reversedMinor > 0n ? 'PARTIALLY_REVERSED' : award.status : null,
        rewardAvailability: award?.status ?? null, availableAt: award?.availableAt.toISOString() ?? null,
        holdStatus: hold?.status ?? null };
    });
  }

  private publicJournal(row: { id: string; type: string; amountMinor: bigint; signedAmountMinor: bigint; reason: string; sourceId: string; createdAt: Date; balanceAfterMinor: bigint }) {
    return { id: row.id, publicId: row.id, type: row.type, amountMinor: row.amountMinor.toString(), signedAmountMinor: row.signedAmountMinor.toString(),
      // Journal reasons are written for the student; a bare type code gets its Arabic label.
      reason: !row.reason || row.reason === row.type ? JOURNAL_LABELS[row.type] ?? 'عملية محفظة' : row.reason,
      sourceId: row.sourceId, status: 'POSTED', createdAt: row.createdAt.toISOString(), balanceAfterMinor: row.balanceAfterMinor.toString() };
  }

  async detail(userId: string, id: string) {
    if (!(await this.capabilities(userId)).visible) throw new NotFoundException('WALLET_NOT_AVAILABLE');
    const row = await this.prisma.studentWalletJournal.findFirst({ where: { id, wallet: { userId } } });
    if (!row) throw new NotFoundException('TRANSACTION_NOT_FOUND'); return (await this.publicJournals([row]))[0]!;
  }

  async requestAdjustment(actorId: string, businessKey: string, input: { userId: string; amountMinor: string; direction: 'CREDIT' | 'DEBIT'; category: WalletCategory; kind: AdjustmentKind; reason: string; reference: string }) {
    const amount = this.amount(input.amountMinor);
    if (actorId === input.userId) throw new ForbiddenException('SELF_AWARD_FORBIDDEN');
    if (input.category === 'REFUND') throw new ForbiddenException('EXTERNAL_REFUND_TO_WALLET_DISABLED');
    if (!(input.kind in ADJUSTMENT_LABELS) || (input.direction === 'DEBIT' && input.kind !== 'SETTLEMENT') || !adjustmentCategoryAllowed(input.kind, input.category))
      throw new BadRequestException('INVALID_ADJUSTMENT_KIND');
    return this.transaction(async tx => {
      // Checked before lock(), which would otherwise create a wallet for any account.
      await this.assertAdjustmentTarget(input.userId, input.direction, tx);
      await this.lock(input.userId, tx); const fingerprint = digest({ actorId, input });
      const previous = await tx.studentWalletAdjustment.findUnique({ where: { businessKey } });
      if (previous) { if (previous.fingerprint !== fingerprint) throw new ConflictException('IDEMPOTENCY_CONFLICT'); return this.adjustmentDto(previous); }
      const result = await tx.studentWalletAdjustment.create({ data: { ...input, requestedById: actorId, businessKey, fingerprint, amountMinor: amount, expiresAt: new Date(Date.now() + 86_400_000) } });
      await tx.studentWalletAudit.create({ data: { actorId, userId: input.userId, action: 'ADJUSTMENT_REQUESTED', reason: input.reason, data: { adjustmentId: result.id } } });
      return this.adjustmentDto(result);
    }, undefined, input.userId);
  }

  private adjustmentDto<T extends { amountMinor: bigint }>(row: T) { return { ...row, amountMinor: row.amountMinor.toString() }; }

  /** Manual balance changes are for student accounts only. A credit also needs an active
   * account; a corrective debit may settle a suspended student's balance. FOR SHARE holds
   * the row until commit so a concurrent promotion cannot slip in between check and posting. */
  private async assertAdjustmentTarget(userId: string, direction: string, tx: WalletTx) {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM users
      WHERE id=${userId}::uuid AND role='STUDENT' AND "deletedAt" IS NULL FOR SHARE`;
    if (!rows.length || (direction === 'CREDIT' && rows[0]!.status !== 'ACTIVE')) throw new ForbiddenException('ADJUSTMENT_INELIGIBLE_RECIPIENT');
  }

  /** The requester's authority is re-checked at approval, as campaigns do. */
  private async assertActiveRequester(requesterId: string, direction: string, tx: WalletTx) {
    const requester = await tx.user.findUnique({ where: { id: requesterId }, select: { role: true, status: true, deletedAt: true } });
    const permission = direction === 'CREDIT' ? PERMISSIONS.WALLET_CREDIT : PERMISSIONS.WALLET_DEBIT;
    if (!requester || requester.deletedAt || requester.status !== 'ACTIVE' || !ROLE_PERMISSIONS[requester.role]?.includes(permission))
      throw new ForbiddenException('REQUESTER_NO_LONGER_AUTHORIZED');
  }

  async approveAdjustment(actorId: string, id: string) {
    const owner = await this.prisma.studentWalletAdjustment.findUnique({ where: { id }, select: { userId: true } });
    if (!owner) throw new NotFoundException('ADJUSTMENT_NOT_FOUND');
    return this.transaction(async tx => {
      const initial = await tx.studentWalletAdjustment.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException('ADJUSTMENT_NOT_FOUND');
      await this.lock(initial.userId, tx);
      // The daily limit spans every student this requester touched; the student lock alone
      // does not serialize two approvals for different students.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet-requester:${initial.requestedById}`}, 0))`;
      // Re-read under the locks: a concurrent approval may have finished while we waited.
      const request = await tx.studentWalletAdjustment.findUniqueOrThrow({ where: { id } });
      if ((request.requestedById === actorId && !selfApprovalAllowed()) || request.userId === actorId) throw new ForbiddenException('INDEPENDENT_APPROVAL_REQUIRED');
      if (request.status === 'APPROVED') return this.adjustmentDto(request);
      if (request.status !== 'PENDING' || request.expiresAt < new Date()) throw new ConflictException('ADJUSTMENT_EXPIRED');
      // Manual changes need an independent approver unless self-approval is switched on. Above 1000 SAR is deferred until step-up exists.
      if (request.amountMinor > 100_000n) throw new ForbiddenException('SENIOR_STEP_UP_REQUIRED');
      await this.assertAdjustmentTarget(request.userId, request.direction, tx);
      await this.assertActiveRequester(request.requestedById, request.direction, tx);
      // Calendar day in Asia/Riyadh (UTC+3, no DST).
      if (await adjustmentBudgetUsed(tx, request.requestedById) + request.amountMinor > DAILY_ADJUSTMENT_LIMIT_MINOR) throw new ForbiddenException('DAILY_ADJUSTMENT_LIMIT');
      const command = { userId: request.userId, amountMinor: request.amountMinor, businessKey: `adjustment:${id}`, sourceId: id,
        reason: ADJUSTMENT_LABELS[request.kind as AdjustmentKind] ?? JOURNAL_LABELS[`ADJUSTMENT_${request.direction}`] };
      const result = request.direction === 'CREDIT'
        ? await this.credit(command, request.category as WalletCategory, 'ADJUSTMENT_CREDIT', new Date(0), actorId, tx)
        : await this.debit(command, 'ADJUSTMENT_DEBIT', request.category as WalletCategory, actorId, tx);
      const approved = await tx.studentWalletAdjustment.update({ where: { id }, data: { status: 'APPROVED', approvedById: actorId, approvedAt: new Date(), journalId: result.journalId } });
      await tx.studentWalletAudit.create({ data: { actorId, userId: request.userId, action: 'ADJUSTMENT_APPROVED', reason: request.reason, data: { adjustmentId: id, journalId: result.journalId, selfApproved: request.requestedById === actorId } } });
      return this.adjustmentDto(approved);
    }, undefined, owner.userId);
  }

  async adjustments(userId?: string) { const items = await this.prisma.studentWalletAdjustment.findMany({ where: userId ? { userId } : {}, orderBy: { createdAt: 'desc' }, take: 50 }); return { items: items.map(row => this.adjustmentDto(row)), nextCursor: null }; }

  /** Internal delivery boundary. Only an independently approved immutable snapshot
   * may reach the existing credit ledger; this is not an unrestricted credit API.
   */
  async creditApprovedGrant(grantId: string, userId: string, tx: WalletTx) {
    const grant = await tx.studentWalletGrant.findUniqueOrThrow({ where: { id: grantId } });
    const recipient = await tx.studentWalletGrantRecipient.findUnique({ where: { grantId_userId: { grantId, userId } } });
    if (!grant.approvedAt || !grant.approvedById || !recipient || grant.requestedById === userId || grant.approvedById === userId || (grant.approvedById === grant.requestedById && !selfApprovalAllowed()))
      throw new ForbiddenException('INDEPENDENT_APPROVAL_REQUIRED');
    await this.lock(userId, tx);
    // Profile writers do not take the wallet advisory lock. Hold the user row until
    // credit commits, so promotion/deactivation cannot race the role eligibility check.
    const student = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id=${userId}::uuid
      AND role='STUDENT' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE`;
    if (!student.length) throw new ForbiddenException('GRANT_INELIGIBLE_RECIPIENT');
    return this.credit({ userId, amountMinor: grant.amountMinor, businessKey: `grant:${grantId}:${userId}`, sourceId: grantId,
      reason: ADJUSTMENT_LABELS[grant.kind as AdjustmentKind] }, grant.kind === 'COMPENSATION' ? 'COMPENSATION' : 'PROMOTIONAL',
    'ADJUSTMENT_CREDIT', new Date(0), grant.approvedById, tx);
  }

  async listWallets(query: WalletHistoryQuery = {}) {
    const limit = Math.min(query.limit ?? 20, 50);
    const wallets = await this.prisma.studentWallet.findMany({ where: { ...(query.q ? { user: { OR: [{ fullName: { contains: query.q, mode: 'insensitive' } }, { email: { contains: query.q, mode: 'insensitive' } }] } } : {}), ...(query.cursor ? { id: { gt: query.cursor } } : {}) },
      include: { accounts: true, user: { select: { id: true, fullName: true, email: true } } }, orderBy: { id: 'asc' }, take: limit + 1 });
    const page = wallets.slice(0, limit);
    if (!page.length) return { items: [], nextCursor: null };
    const walletIds = page.map(wallet => wallet.id);
    const [earned, spent, recovery, settings] = await Promise.all([
      this.prisma.studentWalletJournal.groupBy({ by: ['walletId'], where: { walletId: { in: walletIds }, type: { in: ['CASHBACK', 'ADJUSTMENT_CREDIT'] } }, _sum: { amountMinor: true } }),
      this.prisma.studentWalletJournal.groupBy({ by: ['walletId'], where: { walletId: { in: walletIds }, type: { in: ['PURCHASE', 'CAPTURE'] } }, _sum: { amountMinor: true } }),
      this.prisma.studentWalletCashbackAward.groupBy({ by: ['walletId'], where: { walletId: { in: walletIds } }, _sum: { recoveryMinor: true } }),
      this.prisma.setting.findMany({ where: { key: { startsWith: 'studentWallet.' } } }),
    ]);
    const earnedById = new Map(earned.map(row => [row.walletId, row._sum.amountMinor ?? 0n]));
    const spentById = new Map(spent.map(row => [row.walletId, row._sum.amountMinor ?? 0n]));
    const recoveryById = new Map(recovery.map(row => [row.walletId, row._sum.recoveryMinor ?? 0n]));
    const values = new Map(settings.map(row => [row.key.slice(14), row.value]));
    const asOf = new Date().toISOString();
    return { items: page.map(wallet => {
      const sum = (bucket: string) => wallet.accounts.filter(account => account.bucket === bucket).reduce((total, account) => total + account.balanceMinor, 0n).toString();
      return { userId: wallet.userId, availableMinor: sum('AVAILABLE'), reservedMinor: sum('RESERVED'), pendingMinor: sum('PENDING'),
        rewardRecoveryMinor: (recoveryById.get(wallet.id) ?? 0n).toString(), totalEarnedMinor: (earnedById.get(wallet.id) ?? 0n).toString(),
        totalSpentMinor: (spentById.get(wallet.id) ?? 0n).toString(), currency: 'SAR', status: wallet.status, asOf, version: wallet.version,
        featureCapabilities: this.capabilitiesFromValues(wallet.userId, values), user: { ...wallet.user, name: wallet.user.fullName } };
    }), nextCursor: wallets.length > limit ? wallets[limit - 1]!.id : null };
  }

  async reports(query: WalletHistoryQuery = {}) {
    const rows = await this.prisma.studentWalletAccount.groupBy({ by: ['category', 'bucket'], _sum: { balanceMinor: true } });
    const history = await this.prisma.studentWalletJournal.groupBy({ by: ['type'], where: { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } }, _sum: { amountMinor: true, signedAmountMinor: true }, _count: true });
    return { asOf: new Date().toISOString(), currency: 'SAR', balances: rows.filter(r => r.category !== 'PLATFORM').map(r => ({ category: r.category, bucket: r.bucket, amountMinor: (r._sum.balanceMinor ?? 0n).toString() })), walletCount: await this.prisma.studentWallet.count(),
      historical: { from: query.from ?? null, to: query.to ?? null, totals: history.map(row => ({ type: row.type, amountMinor: (row._sum.amountMinor ?? 0n).toString(), netMinor: (row._sum.signedAmountMinor ?? 0n).toString(), count: row._count })) } };
  }

  async setStatus(actorId: string, userId: string, status: 'ACTIVE' | 'FROZEN', reason: string) {
    return this.transaction(async tx => {
      // Freezing a student without a wallet creates a frozen one; never a wallet for staff.
      if (!await tx.studentWallet.findUnique({ where: { userId }, select: { id: true } })) await this.assertAdjustmentTarget(userId, 'DEBIT', tx);
      const wallet = await this.lock(userId, tx);
      if (status === 'ACTIVE') {
        const check = await this.reconcile(userId, tx);
        if (!check.passed) throw new ConflictException('WALLET_RECONCILIATION_FAILED');
      }
      await tx.studentWallet.update({ where: { id: wallet.id }, data: { status } });
      await tx.studentWalletAudit.create({ data: { actorId, userId, action: 'STATUS_CHANGED', reason, data: { before: wallet.status, after: status } } });
      return { status };
    }, undefined, userId);
  }

  audit() { return this.prisma.studentWalletAudit.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }); }

  async reconcile(userId: string, existingTx?: WalletTx) {
    return this.transaction(async tx => {
      const wallet = await this.lock(userId, tx, true);
      const accounts = await tx.studentWalletAccount.findMany({ where: { walletId: wallet.id }, include: { postings: true } });
      const lots = await tx.studentWalletLot.findMany({ where: { walletId: wallet.id } });
      const differences: string[] = [];
      for (const account of accounts) {
        if (account.postings.reduce((s, p) => s + p.creditMinor - p.debitMinor, 0n) !== account.balanceMinor) differences.push(`PROJECTION:${account.id}`);
        if (account.category === 'PLATFORM') continue;
        const property = account.bucket === 'AVAILABLE' ? 'availableMinor' : account.bucket === 'RESERVED' ? 'reservedMinor' : 'pendingMinor';
        if (lots.filter(l => l.category === account.category).reduce((s, l) => s + l[property], 0n) !== account.balanceMinor) differences.push(`LOTS:${account.id}`);
      }
      if (differences.length) await tx.studentWallet.update({ where: { id: wallet.id }, data: { status: 'FROZEN' } });
      return tx.studentWalletReconciliation.create({ data: { walletId: wallet.id, passed: !differences.length, differences } });
    }, existingTx, userId);
  }

  /** A restored promotional source can satisfy only its own revoked reward recovery. */
  private async settleRestoredRecovery(command: WalletCommand, lotId: string, restoredMinor: bigint, tx: WalletTx) {
    const lot = await tx.studentWalletLot.findUniqueOrThrow({ where: { id: lotId } });
    if (lot.category !== 'PROMOTIONAL') return;
    const award = await tx.studentWalletCashbackAward.findUnique({ where: { walletId_sourceId: { walletId: lot.walletId, sourceId: lot.sourceId } } });
    // A partial refund leaves the award AVAILABLE/PENDING while still revoking part
    // of its already consumed/reserved source. Restoration must settle that exact
    // outstanding amount even before the award becomes fully REVERSED.
    if (!award || award.recoveryMinor <= 0n) return;
    const amount = restoredMinor < award.recoveryMinor ? restoredMinor : award.recoveryMinor;
    const reversal = { userId: command.userId, businessKey: `recovery:${digest({ businessKey: command.businessKey, lotId })}`, sourceId: lot.sourceId,
      reason: 'تسوية مكافأة معكوسة من رصيدها الترويجي المسترجع' };
    const replay = await this.replay(reversal, 'RECOVERY_SETTLEMENT', amount.toString(), tx); if (replay.previous) return;
    await this.post(lot.walletId, reversal, 'RECOVERY_SETTLEMENT', amount, -amount, replay.fingerprint,
      [{ category: 'PROMOTIONAL', bucket: 'AVAILABLE', delta: -amount }, { category: 'PLATFORM', bucket: 'CLEARING', delta: amount }], tx);
    await tx.studentWalletLot.update({ where: { id: lot.id }, data: { availableMinor: { decrement: amount }, consumedMinor: { increment: amount } } });
    await tx.studentWalletCashbackAward.update({ where: { id: award.id }, data: { recoveryMinor: { decrement: amount } } });
  }
}
