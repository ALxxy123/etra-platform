import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SETTINGS_CATALOG, isSettingKey } from '../settings/settings.catalog';
import { StudentWalletService } from './student-wallet.service';

const VISIBLE = 'studentWallet.visible';
const MONEY_SWITCHES = ['creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'refundToWalletEnabled', 'holdReleaseEnabled', 'latePaymentRefundEnabled']
  .map(flag => `studentWallet.${flag}`);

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
    // الدفع المختلط قرار مالك موثّق (1.74.1): يُفعَّل بمرجع قرار يُحفظ في سجل التدقيق.
    // StreamPay لا تضمن نهائية الدفع كتابةً؛ الأمان من أن الحجز لا يُحرَّر آلياً أبداً.
    if ((values['studentWallet.providerFinalityVerified'] === true || values['studentWallet.mixedSpendEnabled'] === true) && !input.evidenceReference?.trim())
      throw new BadRequestException('PROVIDER_FINALITY_EVIDENCE_REQUIRED');
    // Refunding external money into wallet credit remains a release gate, not a policy toggle.
    if (values['studentWallet.refundToWalletEnabled'] === true)
      throw new ForbiddenException('PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED');
    return { values, reason: input.reason.trim(), evidenceReference: input.evidenceReference?.slice(0, 500), requiresIndependentApproval: false };
  }

  async request(actorId: string, input: WalletPolicyInput) {
    const preview = this.preview(input);
    const result = await this.wallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      for (const [key, value] of Object.entries(preview.values)) {
        await tx.setting.upsert({ where: { key }, create: { key, value, group: 'studentWallet' }, update: { value } });
      }
      const request = await tx.studentWalletPolicyChange.create({ data: {
        requestedById: actorId, approvedById: actorId, approvedAt: new Date(), status: 'APPROVED',
        values: preview.values, reason: preview.reason, evidenceReference: preview.evidenceReference,
        expiresAt: new Date(Date.now() + 86_400_000),
      } });
      await tx.studentWalletAudit.create({ data: { actorId, action: 'POLICY_APPROVED', reason: preview.reason,
        data: { policyId: request.id, values: preview.values, approvalMode: 'SINGLE_ADMIN' } } });
      return request;
    });
    this.settings.invalidate();
    return result;
  }

  async approve(actorId: string, id: string) {
    const result = await this.wallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const request = await tx.studentWalletPolicyChange.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('POLICY_NOT_FOUND');
      if (request.status === 'APPROVED') return request;
      if (request.status !== 'PENDING' || request.expiresAt < new Date()) throw new ConflictException('POLICY_EXPIRED');
      const preview = this.preview({ values: request.values as Record<string, unknown>, reason: request.reason, evidenceReference: request.evidenceReference ?? undefined });
      // Stamp ordering can share one millisecond. The emergency event also invalidates
      // older financial requests when their switch was already false or absent.
      if (Object.keys(preview.values).some(key => MONEY_SWITCHES.includes(key)) &&
        await tx.studentWalletAudit.count({ where: { action: 'EMERGENCY_STOP', createdAt: { gte: request.createdAt } } }))
        throw new ConflictException('POLICY_STALE');
      // A request is a decision about the values it saw. If any of its keys changed since
      // (e.g. an emergency stop), approving it would silently undo that newer decision.
      if (await tx.setting.count({ where: { key: { in: Object.keys(preview.values) }, updatedAt: { gt: request.createdAt } } }))
        throw new ConflictException('POLICY_STALE');
      for (const [key, value] of Object.entries(preview.values)) {
        await tx.setting.upsert({ where: { key }, create: { key, value, group: 'studentWallet' }, update: { value } });
      }
      await tx.studentWalletAudit.create({ data: { actorId, action: 'POLICY_APPROVED', reason: request.reason, data: { policyId: id, values: preview.values } } });
      return tx.studentWalletPolicyChange.update({ where: { id }, data: { approvedById: actorId, approvedAt: new Date(), status: 'APPROVED' } });
    });
    this.settings.invalidate();
    return result;
  }

  /**
   * القواعد الحالية للكاش باك كما سيقرؤها الشراء: العامة وقواعد المعسكرات والمستثنى،
   * مع أسماء المعسكرات ليختار المشرف منها. قراءة فقط — التعديل يمرّ بسياسة موثّقة.
   */
  async cashbackRules() {
    const keys = ['studentWallet.cashbackRateBps', 'studentWallet.cashbackCapMinor', 'studentWallet.cashbackDelayDays',
      'studentWallet.cashbackExcludedCourseIds', 'studentWallet.cashbackCourseOverrides'] as const;
    const [rows, courses] = await Promise.all([
      this.prisma.setting.findMany({ where: { key: { in: [...keys, 'studentWallet.cashbackEnabled', 'studentWallet.creditsEnabled'] } } }),
      this.prisma.course.findMany({ select: { id: true, title: true, status: true }, orderBy: { title: 'asc' }, take: 500 }),
    ]);
    const stored = new Map(rows.map(row => [row.key, row.value]));
    // Purchases snapshot cashback only while both switches are on (PaymentsService.resolveCashback).
    const enabled = stored.get('studentWallet.cashbackEnabled') === true && stored.get('studentWallet.creditsEnabled') === true;
    const value = <K extends typeof keys[number]>(key: K) => {
      const parsed = SETTINGS_CATALOG[key].schema.safeParse(stored.get(key));
      return (parsed.success ? parsed.data : SETTINGS_CATALOG[key].default) as never;
    };
    return {
      enabled,
      rateBps: value('studentWallet.cashbackRateBps') as number,
      capMinor: value('studentWallet.cashbackCapMinor') as string,
      delayDays: value('studentWallet.cashbackDelayDays') as number,
      excludedCourseIds: value('studentWallet.cashbackExcludedCourseIds') as string[],
      overrides: value('studentWallet.cashbackCourseOverrides') as { courseId: string; rateBps: number; capMinor: string; startsAt?: string; endsAt?: string }[],
      courses,
    };
  }

  async list() {
    const keys = ['studentWallet.creditsEnabled', 'studentWallet.spendEnabled', 'studentWallet.cashbackEnabled',
      'studentWallet.cashbackRateBps', 'studentWallet.cashbackCapMinor', 'studentWallet.cashbackDelayDays',
      'studentWallet.mixedSpendEnabled', 'studentWallet.providerFinalityVerified',
      'studentWallet.holdReleaseEnabled', 'studentWallet.latePaymentRefundEnabled'] as const;
    const [items, rows] = await Promise.all([
      this.prisma.studentWalletPolicyChange.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.setting.findMany({ where: { key: { in: [...keys] } } }),
    ]);
    const stored = new Map(rows.map(row => [row.key, row.value]));
    const currentValues = Object.fromEntries(keys.map(key => {
      const parsed = SETTINGS_CATALOG[key].schema.safeParse(stored.get(key));
      return [key, parsed.success ? parsed.data : SETTINGS_CATALOG[key].default];
    }));
    return { items, nextCursor: null, currentValues };
  }

  /**
   * Launch switch. One policy manager may show or hide the wallet to every student at once.
   * Visibility moves no money and only narrows access (spending and notifications also require
   * it), it applies immediately, as do policy changes. Every change is audited.
   */
  async setVisibility(actorId: string, visible: boolean, reason: string) {
    const changed = await this.wallet.transaction(async tx => {
      // Exclusive policy lock: no money movement reads the flags mid-change.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const current = await tx.setting.findUnique({ where: { key: VISIBLE } });
      if ((current?.value === true) === visible) return false;
      await tx.setting.upsert({ where: { key: VISIBLE }, create: { key: VISIBLE, value: visible, group: 'studentWallet' }, update: { value: visible } });
      await tx.studentWalletAudit.create({ data: { actorId, action: visible ? 'WALLET_SHOWN' : 'WALLET_HIDDEN', reason, data: { key: VISIBLE, from: current?.value === true, to: visible } } });
      return true;
    });
    this.settings.invalidate();
    return { ...await this.visibility(), changed };
  }

  /**
   * Emergency stop: one policy manager turns every money switch off at once. Narrowing access
   * needs no second person; turning anything back on requires an explicit audited policy save.
   * Existing balances, holds and history are untouched.
   */
  async emergencyStop(actorId: string, reason: string) {
    const stopped = await this.wallet.transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const rows = await tx.setting.findMany({ where: { key: { in: MONEY_SWITCHES }, value: { equals: true } } });
      // Mark every switch, including false/missing rows: a pending enable must never
      // survive the stop merely because there was nothing active to turn off.
      for (const key of MONEY_SWITCHES) await tx.setting.upsert({ where: { key },
        create: { key, value: false, group: 'studentWallet' }, update: { value: false } });
      await tx.studentWalletAudit.create({ data: { actorId, action: 'EMERGENCY_STOP', reason, data: { stopped: rows.map(row => row.key) } } });
      return rows.map(row => row.key);
    });
    this.settings.invalidate();
    return { stopped };
  }

  async visibility() {
    const [setting, last] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: VISIBLE } }),
      this.prisma.studentWalletAudit.findFirst({ where: { action: { in: ['WALLET_SHOWN', 'WALLET_HIDDEN'] } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const actor = last?.actorId ? await this.prisma.user.findUnique({ where: { id: last.actorId }, select: { fullName: true } }) : null;
    const allowlist = await this.prisma.setting.findUnique({ where: { key: 'studentWallet.allowlist' } });
    return { visible: setting?.value === true, rolloutCount: Array.isArray(allowlist?.value) ? allowlist.value.length : 0,
      lastChange: last ? { at: last.createdAt.toISOString(), by: actor?.fullName ?? null, reason: last.reason, visible: last.action === 'WALLET_SHOWN' } : null };
  }
}
