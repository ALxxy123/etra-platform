import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SETTINGS_CATALOG, isSettingKey } from '../settings/settings.catalog';
import { StudentWalletService } from './student-wallet.service';

export interface WalletPolicyInput { values: Record<string, unknown>; reason: string; evidenceReference?: string }

@Injectable()
export class StudentWalletPolicyService {
  constructor(private readonly prisma: PrismaService, private readonly wallet: StudentWalletService, private readonly settings: SettingsService) {}

  preview(input: WalletPolicyInput) {
    if (!input.reason?.trim() || input.reason.length > 500 || !Object.keys(input.values ?? {}).length) throw new BadRequestException('POLICY_REASON_REQUIRED');
    const values: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, value] of Object.entries(input.values)) {
      if (!key.startsWith('studentWallet.') || !isSettingKey(key)) throw new BadRequestException('INVALID_WALLET_POLICY');
      const parsed = SETTINGS_CATALOG[key].schema.safeParse(value);
      if (!parsed.success) throw new BadRequestException('INVALID_WALLET_POLICY');
      values[key] = parsed.data as Prisma.InputJsonValue;
    }
    if (values['studentWallet.providerFinalityVerified'] === true && !input.evidenceReference?.trim()) throw new BadRequestException('PROVIDER_FINALITY_EVIDENCE_REQUIRED');
    // Provider sandbox verification is a release gate, not a policy toggle.
    if (values['studentWallet.mixedSpendEnabled'] === true || values['studentWallet.refundToWalletEnabled'] === true)
      throw new ForbiddenException('PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED');
    return { values, reason: input.reason.trim(), evidenceReference: input.evidenceReference?.slice(0, 500), requiresIndependentApproval: true };
  }

  async request(actorId: string, input: WalletPolicyInput) {
    const preview = this.preview(input);
    return this.wallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const request = await tx.studentWalletPolicyChange.create({ data: { requestedById: actorId, values: preview.values, reason: preview.reason, evidenceReference: preview.evidenceReference, expiresAt: new Date(Date.now() + 86_400_000) } });
      await tx.studentWalletAudit.create({ data: { actorId, action: 'POLICY_REQUESTED', reason: input.reason, data: { policyId: request.id, values: preview.values } } });
      return request;
    });
  }

  async approve(actorId: string, id: string) {
    const result = await this.wallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const request = await tx.studentWalletPolicyChange.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('POLICY_NOT_FOUND');
      if (request.requestedById === actorId) throw new ForbiddenException('INDEPENDENT_APPROVAL_REQUIRED');
      if (request.status === 'APPROVED') return request;
      if (request.status !== 'PENDING' || request.expiresAt < new Date()) throw new ConflictException('POLICY_EXPIRED');
      const preview = this.preview({ values: request.values as Record<string, unknown>, reason: request.reason, evidenceReference: request.evidenceReference ?? undefined });
      for (const [key, value] of Object.entries(preview.values)) {
        await tx.setting.upsert({ where: { key }, create: { key, value, group: 'studentWallet' }, update: { value } });
      }
      await tx.studentWalletAudit.create({ data: { actorId, action: 'POLICY_APPROVED', reason: request.reason, data: { policyId: id, values: preview.values } } });
      return tx.studentWalletPolicyChange.update({ where: { id }, data: { approvedById: actorId, approvedAt: new Date(), status: 'APPROVED' } });
    });
    this.settings.invalidate();
    return result;
  }

  async list() { return { items: await this.prisma.studentWalletPolicyChange.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }), nextCursor: null }; }
}
