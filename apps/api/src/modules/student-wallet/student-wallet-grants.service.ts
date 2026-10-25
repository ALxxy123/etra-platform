import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { type StudentWalletGrant } from '@prisma/client';
import { PERMISSIONS, ROLE_PERMISSIONS } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import { StudentWalletService } from './student-wallet.service';
import { minor, type WalletTx } from './student-wallet.types';
import { adjustmentBudgetUsed, DAILY_ADJUSTMENT_LIMIT_MINOR, MAX_ADJUSTMENT_MINOR } from './student-wallet-grant-budget';

type GrantInput = {
  audience: 'SELECTED' | 'ALL'; userIds?: string[]; amountMinor: string;
  kind: 'GIFT' | 'COMPETITION' | 'COMPENSATION' | 'SPECIAL'; reason: string; reference: string;
};
const MAX_RECIPIENTS = 10_000;
const BATCH_SIZE = 20;
const FINAL = ['COMPLETED', 'CANCELLED', 'CLOSED'];
const OPEN_RECIPIENT = ['PENDING', 'REVIEW'];
const activeStudent = { role: 'STUDENT' as const, status: 'ACTIVE' as const, deletedAt: null };
const digest = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

@Injectable()
export class StudentWalletGrantsService {
  private readonly logger = new Logger(StudentWalletGrantsService.name);
  constructor(private readonly prisma: PrismaService, private readonly wallet: StudentWalletService) {}

  private async campaignLock(tx: WalletTx, id: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet-grant:${id}`}, 0))`;
  }

  private async actor(tx: WalletTx, id: string, approve = false) {
    const user = await tx.user.findUnique({ where: { id }, select: { role: true, status: true, deletedAt: true } });
    const permission = approve ? PERMISSIONS.WALLET_ADJUSTMENT_APPROVE : PERMISSIONS.WALLET_CREDIT;
    if (!user || user.deletedAt || user.status !== 'ACTIVE' || !ROLE_PERMISSIONS[user.role]?.includes(permission))
      throw new ForbiddenException('WALLET_PERMISSION_REQUIRED');
  }

  async recipients(actorId: string, query: { q?: string; cursor?: string; limit?: number }) {
    await this.actor(this.prisma, actorId);
    const limit = Math.min(query.limit ?? 20, 50);
    const rows = await this.prisma.user.findMany({ where: { ...activeStudent, id: { ...(query.cursor ? { gt: query.cursor } : {}), not: actorId },
      ...(query.q ? { OR: [{ fullName: { contains: query.q, mode: 'insensitive' } }, { email: { contains: query.q, mode: 'insensitive' } }] } : {}) },
      select: { id: true, fullName: true, email: true }, orderBy: { id: 'asc' }, take: limit + 1 });
    return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
  }

  private async snapshot(tx: WalletTx, actorId: string, input: GrantInput) {
    const selected = [...new Set(input.userIds ?? [])].sort();
    if (input.audience === 'SELECTED' && !selected.length) throw new BadRequestException('GRANT_RECIPIENTS_REQUIRED');
    if (selected.includes(actorId)) throw new ForbiddenException('SELF_AWARD_FORBIDDEN');
    const settings = await tx.setting.findMany({ where: { key: { in: ['studentWallet.creditsEnabled', 'studentWallet.allowlist'] } } });
    const enabled = settings.find(row => row.key === 'studentWallet.creditsEnabled')?.value === true;
    if (!enabled) throw new ForbiddenException('WALLET_CREDITSENABLED_DISABLED');
    const rollout = settings.find(row => row.key === 'studentWallet.allowlist')?.value;
    const allowlist = Array.isArray(rollout) && rollout.length ? rollout.filter((id): id is string => typeof id === 'string') : null;
    const audience = { ...activeStudent, id: input.audience === 'ALL' ? { not: actorId } : { in: selected } };
    // Eligibility is filtered in the query, so the recipient cap counts only students who will
    // actually be credited; a staged rollout over a large student body still previews.
    const eligibleWhere = { AND: [audience, { OR: [{ studentWallet: null }, { studentWallet: { status: 'ACTIVE' as const } }] }, ...(allowlist ? [{ id: { in: allowlist } }] : [])] };
    const [eligible, audienceCount] = await Promise.all([
      tx.user.findMany({ where: eligibleWhere, select: { id: true, fullName: true, email: true }, orderBy: { id: 'asc' }, take: MAX_RECIPIENTS + 1 }),
      tx.user.count({ where: audience }),
    ]);
    if (eligible.length > MAX_RECIPIENTS) throw new BadRequestException('GRANT_RECIPIENT_LIMIT');
    if (input.audience === 'SELECTED' && eligible.length !== selected.length) throw new BadRequestException('GRANT_INELIGIBLE_RECIPIENT');
    if (!eligible.length) throw new BadRequestException('GRANT_NO_ELIGIBLE_RECIPIENTS');
    return { eligible, excludedCount: audienceCount - eligible.length };
  }

  async preview(actorId: string, input: GrantInput) {
    let amount: bigint;
    try { amount = minor(input.amountMinor); } catch { throw new BadRequestException('INVALID_MINOR_AMOUNT'); }
    if (amount > MAX_ADJUSTMENT_MINOR) throw new ForbiddenException('SENIOR_STEP_UP_REQUIRED');
    return this.wallet.transaction(async tx => {
      await this.actor(tx, actorId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1293, 1)`;
      const { eligible, excludedCount } = await this.snapshot(tx, actorId, input);
      const total = amount * BigInt(eligible.length);
      const record = await tx.studentWalletGrant.create({ data: {
        requestedById: actorId, audience: input.audience, amountMinor: amount, totalMinor: total, recipientCount: eligible.length,
        excludedCount, kind: input.kind, reason: input.reason, reference: input.reference,
        fingerprint: digest({ ...input, userIds: eligible.map(user => user.id) }), expiresAt: new Date(Date.now() + 15 * 60_000),
        recipients: { createMany: { data: eligible.map(user => ({ userId: user.id, fullName: user.fullName, email: user.email })) } },
      } });
      return this.dto(record, tx);
    });
  }

  async request(actorId: string, previewId: string, businessKey: string) {
    return this.wallet.transaction(async tx => {
      await this.actor(tx, actorId);
      // One key may never refer to another preview. Global key lock also serializes two
      // simultaneous confirmations before either unique record is visible.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet-grant-key:${businessKey}`}, 0))`;
      const previous = await tx.studentWalletGrant.findUnique({ where: { businessKey } });
      if (previous) { if (previous.id !== previewId || previous.requestedById !== actorId) throw new ConflictException('IDEMPOTENCY_CONFLICT'); return this.dto(previous, tx); }
      await this.campaignLock(tx, previewId);
      const record = await tx.studentWalletGrant.findUnique({ where: { id: previewId } });
      if (!record || record.requestedById !== actorId) throw new NotFoundException('GRANT_NOT_FOUND');
      if (record.status !== 'DRAFT') throw new ConflictException('GRANT_ALREADY_SUBMITTED');
      if (record.expiresAt <= new Date()) throw new ConflictException('GRANT_EXPIRED');
      if (record.totalMinor > DAILY_ADJUSTMENT_LIMIT_MINOR - await adjustmentBudgetUsed(tx, actorId)) throw new ForbiddenException('DAILY_ADJUSTMENT_LIMIT');
      if (await tx.studentWalletGrantRecipient.count({ where: { grantId: record.id } }) !== record.recipientCount) throw new ConflictException('GRANT_SNAPSHOT_INVALID');
      const pending = await tx.studentWalletGrant.update({ where: { id: record.id }, data: { status: 'PENDING', businessKey, expiresAt: new Date(Date.now() + 86_400_000) } });
      await tx.studentWalletAudit.create({ data: { actorId, action: 'GRANT_REQUESTED', reason: record.reason,
        data: { grantId: record.id, recipientCount: record.recipientCount, amountMinor: record.amountMinor.toString(), totalMinor: record.totalMinor.toString(), reference: record.reference } } });
      return this.dto(pending, tx);
    });
  }

  /** Every open campaign (it may still need approval, resumption or closing), then recent finished ones. */
  async list() {
    const [open, finished] = await Promise.all([
      this.prisma.studentWalletGrant.findMany({ where: { status: { in: ['PENDING', 'APPROVED', 'PROCESSING', 'REVIEW'] } }, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.studentWalletGrant.findMany({ where: { status: { in: FINAL } }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    return { items: await Promise.all([...open, ...finished].map(row => this.dto(row))), nextCursor: null };
  }

  async get(id: string) {
    const record = await this.prisma.studentWalletGrant.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('GRANT_NOT_FOUND');
    return this.dto(record);
  }

  async approve(actorId: string, id: string) {
    await this.wallet.transaction(async tx => {
      await this.campaignLock(tx, id);
      const record = await tx.studentWalletGrant.findUnique({ where: { id } });
      if (!record) throw new NotFoundException('GRANT_NOT_FOUND');
      await this.assertIndependent(tx, record, actorId);
      if (record.approvedAt) {
        if (record.approvedById !== actorId) throw new ForbiddenException('GRANT_ORIGINAL_APPROVER_REQUIRED');
        return;
      }
      if (record.status === 'CANCELLED') throw new ConflictException('GRANT_ALREADY_FINAL');
      if (record.status !== 'PENDING' || record.expiresAt <= new Date()) throw new ConflictException('GRANT_EXPIRED');
      await this.actor(tx, record.requestedById);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-wallet-requester:${record.requestedById}`}, 0))`;
      if (await adjustmentBudgetUsed(tx, record.requestedById) + record.totalMinor > DAILY_ADJUSTMENT_LIMIT_MINOR)
        throw new ForbiddenException('DAILY_ADJUSTMENT_LIMIT');
      // No wallet lock is taken here: reservation and delivery are separate transactions.
      const policy = await tx.setting.findUnique({ where: { key: 'studentWallet.creditsEnabled' } });
      if (policy?.value !== true) throw new ForbiddenException('WALLET_CREDITSENABLED_DISABLED');
      await tx.studentWalletGrant.update({ where: { id }, data: { approvedById: actorId, approvedAt: new Date(), status: 'APPROVED' } });
      await tx.studentWalletAudit.create({ data: { actorId, action: 'GRANT_APPROVED', reason: record.reason,
        data: { grantId: id, recipientCount: record.recipientCount, totalMinor: record.totalMinor.toString() } } });
    });
    return this.process(id, actorId);
  }

  private async assertIndependent(tx: WalletTx, record: StudentWalletGrant, actorId: string) {
    await this.actor(tx, actorId, true);
    if (record.requestedById === actorId || await tx.studentWalletGrantRecipient.count({ where: { grantId: record.id, userId: actorId } }))
      throw new ForbiddenException('INDEPENDENT_APPROVAL_REQUIRED');
  }

  async resume(actorId: string, id: string) {
    const record = await this.prisma.studentWalletGrant.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('GRANT_NOT_FOUND');
    await this.assertIndependent(this.prisma, record, actorId);
    if (!record.approvedAt || record.approvedById !== actorId) throw new ForbiddenException('GRANT_ORIGINAL_APPROVER_REQUIRED');
    if (record.status === 'CLOSED') throw new ConflictException('GRANT_ALREADY_FINAL');
    return this.process(id, actorId);
  }

  /** Stops money that has not moved yet; posted recipients keep their ledger entries.
   * Before approval the requester may withdraw or an independent approver may reject.
   * After approval only an independent approver may close the unpaid remainder, which
   * releases its share of the requester's daily budget.
   */
  async cancel(actorId: string, id: string, reason: string) {
    await this.wallet.transaction(async tx => {
      await this.campaignLock(tx, id);
      const record = await tx.studentWalletGrant.findUnique({ where: { id } });
      if (!record || record.status === 'DRAFT') throw new NotFoundException('GRANT_NOT_FOUND');
      if (FINAL.includes(record.status)) throw new ConflictException('GRANT_ALREADY_FINAL');
      if (!record.approvedAt && record.requestedById === actorId) await this.actor(tx, actorId);
      else await this.assertIndependent(tx, record, actorId);
      const stopped = await tx.studentWalletGrantRecipient.updateMany({ where: { grantId: id, status: { in: OPEN_RECIPIENT } }, data: { status: 'CANCELLED' } });
      await tx.studentWalletGrant.update({ where: { id }, data: { status: record.approvedAt ? 'CLOSED' : 'CANCELLED', cancelledById: actorId, cancelledAt: new Date(), cancelReason: reason } });
      await tx.studentWalletAudit.create({ data: { actorId, action: record.approvedAt ? 'GRANT_CLOSED' : 'GRANT_CANCELLED', reason,
        data: { grantId: id, stoppedRecipients: stopped.count } } });
    });
    return this.get(id);
  }

  async creditsEnabled() { return (await this.prisma.setting.findUnique({ where: { key: 'studentWallet.creditsEnabled' } }))?.value === true; }

  /** At most one bounded batch; each recipient's ledger and completion commit together.
   * A crash before that commit leaves neither; after it a retry skips the completed row.
   */
  private async process(id: string, actorId: string) {
    const rows = await this.prisma.studentWalletGrantRecipient.findMany({ where: { grantId: id, status: 'PENDING' }, orderBy: { id: 'asc' }, take: BATCH_SIZE });
    if (!rows.length) rows.push(...await this.prisma.studentWalletGrantRecipient.findMany({ where: { grantId: id, status: 'REVIEW' }, orderBy: { id: 'asc' }, take: BATCH_SIZE }));
    for (const recipient of rows) {
      try {
        await this.wallet.transaction(async tx => {
          await this.campaignLock(tx, id);
          const record = await tx.studentWalletGrant.findUniqueOrThrow({ where: { id } });
          if (!record.approvedAt || record.approvedById !== actorId) throw new ForbiddenException('GRANT_ORIGINAL_APPROVER_REQUIRED');
          if (FINAL.includes(record.status)) return;
          await this.assertIndependent(tx, record, actorId);
          const current = await tx.studentWalletGrantRecipient.findUniqueOrThrow({ where: { id: recipient.id } });
          if (!OPEN_RECIPIENT.includes(current.status)) return;
          const student = await tx.user.findFirst({ where: { ...activeStudent, id: current.userId }, select: { id: true } });
          if (!student) throw new ForbiddenException('GRANT_INELIGIBLE_RECIPIENT');
          const result = await this.wallet.creditApprovedGrant(id, current.userId, tx);
          await tx.studentWalletGrantRecipient.update({ where: { id: current.id }, data: { status: 'COMPLETED', journalId: result.journalId, completedAt: new Date(), lastError: null } });
          await tx.studentWalletAudit.create({ data: { actorId, userId: current.userId, action: 'GRANT_RECIPIENT_CREDITED', reason: record.reason,
            data: { grantId: id, recipientId: current.id, journalId: result.journalId } } });
          await tx.studentWalletGrant.update({ where: { id }, data: { status: 'PROCESSING' } });
        }, undefined, recipient.userId);
      } catch (error) {
        const message = error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'GRANT_EXECUTION_FAILED';
        // Financial tx rolled back. Never overwrite a completed or cancelled row from another actor.
        await this.wallet.transaction(async tx => {
          await this.campaignLock(tx, id);
          await tx.studentWalletGrantRecipient.updateMany({ where: { id: recipient.id, status: { in: OPEN_RECIPIENT } }, data: { status: 'REVIEW', lastError: message } });
        });
      }
    }
    await this.wallet.transaction(async tx => {
      await this.campaignLock(tx, id);
      const record = await tx.studentWalletGrant.findUniqueOrThrow({ where: { id } });
      if (!record.approvedAt) throw new ConflictException('GRANT_NOT_APPROVED');
      if (FINAL.includes(record.status)) return;
      const waiting = await tx.studentWalletGrantRecipient.count({ where: { grantId: id, status: 'PENDING' } });
      const failure = await tx.studentWalletGrantRecipient.findFirst({ where: { grantId: id, status: 'REVIEW' }, select: { lastError: true } });
      // One failed student must not stall the rest: the worker keeps PROCESSING campaigns
      // moving, and only a campaign whose every unfinished row failed waits for a person.
      await tx.studentWalletGrant.update({ where: { id }, data: { status: waiting ? 'PROCESSING' : failure ? 'REVIEW' : 'COMPLETED', lastError: failure?.lastError ?? null } });
    });
    return this.get(id);
  }

  async processApproved() {
    const records = await this.prisma.studentWalletGrant.findMany({ where: { status: { in: ['APPROVED', 'PROCESSING'] }, approvedById: { not: null } }, orderBy: { approvedAt: 'asc' }, take: 5 });
    for (const record of records) {
      // A busy or failing campaign must not stop the other campaigns or the rest of the worker cycle.
      try { await this.process(record.id, record.approvedById!); }
      catch (error) { this.logger.warn(`grant ${record.id} batch deferred: ${error instanceof Error ? error.message : 'unknown'}`); }
    }
  }

  private async dto(record: StudentWalletGrant, tx: WalletTx = this.prisma) {
    const [states, sampleRecipients, used] = await Promise.all([
      tx.studentWalletGrantRecipient.groupBy({ by: ['status'], where: { grantId: record.id }, _count: { _all: true } }),
      tx.studentWalletGrantRecipient.findMany({ where: { grantId: record.id }, orderBy: { id: 'asc' }, take: 20, select: { userId: true, fullName: true, email: true } }),
      adjustmentBudgetUsed(tx, record.requestedById),
    ]);
    const { fingerprint: _fingerprint, businessKey: _businessKey, ...publicFields } = record;
    const remaining = DAILY_ADJUSTMENT_LIMIT_MINOR - used;
    return { ...publicFields, status: ['DRAFT', 'PENDING'].includes(record.status) && record.expiresAt <= new Date() ? 'EXPIRED' : record.status,
      amountMinor: record.amountMinor.toString(), totalMinor: record.totalMinor.toString(), createdAt: record.createdAt.toISOString(), expiresAt: record.expiresAt.toISOString(),
      completedCount: states.find(row => row.status === 'COMPLETED')?._count._all ?? 0, failedCount: states.find(row => row.status === 'REVIEW')?._count._all ?? 0,
      cancelledCount: states.find(row => row.status === 'CANCELLED')?._count._all ?? 0,
      sampleRecipients: sampleRecipients.map(({ userId, ...student }) => ({ id: userId, ...student })),
      canSubmit: record.totalMinor <= remaining,
      exclusionReason: record.excludedCount ? 'FROZEN_OR_OUTSIDE_ROLLOUT' : null,
      limits: { dailyLimitMinor: DAILY_ADJUSTMENT_LIMIT_MINOR.toString(), remainingMinor: (remaining > 0n ? remaining : 0n).toString() } };
  }
}
