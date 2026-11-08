import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PERMISSIONS, ROLE_PERMISSIONS, type Permission } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { StudentWalletService } from './student-wallet.service';
import { StudentWalletPolicyService } from './student-wallet-policy.service';
import { StudentWalletReportsService } from './student-wallet-reports.service';
import { ADJUSTMENT_KINDS } from './student-wallet.types';
import { StudentWalletGrantsService } from './student-wallet-grants.service';
import { CashbackCatalogService } from './cashback-catalog.service';
import { Public } from '../../common/decorators/public.decorator';
import { selfApprovalAllowed } from './student-wallet-grant-budget';

const historySchema = z.object({ cursor: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(50).optional(), type: z.string().max(50).optional(), from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), q: z.string().trim().max(100).optional() }).strict();
const adjustmentSchema = z.object({ userId: z.uuid(), amountMinor: z.string().regex(/^[1-9]\d{0,11}$/), direction: z.enum(['CREDIT', 'DEBIT']), category: z.enum(['PROMOTIONAL', 'COMPENSATION', 'REFUND']), kind: z.enum(ADJUSTMENT_KINDS), reason: z.string().trim().min(5).max(500), reference: z.string().trim().min(1).max(180) }).strict();
const policySchema = z.object({ values: z.record(z.string(), z.unknown()), reason: z.string().trim().min(5).max(500), evidenceReference: z.string().trim().max(500).optional() }).strict();
const grantSchema = z.object({ audience: z.enum(['SELECTED', 'ALL']), userIds: z.array(z.uuid()).min(1).max(10_000).optional(), amountMinor: z.string().regex(/^[1-9]\d{0,11}$/),
  kind: z.enum(['GIFT', 'COMPETITION', 'COMPENSATION', 'SPECIAL']), reason: z.string().trim().min(5).max(500), reference: z.string().trim().min(1).max(180) }).strict()
  .refine(input => input.audience === 'SELECTED' ? Boolean(input.userIds?.length) : input.userIds === undefined);
const grantPageSchema = z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(50).optional() }).strict();
const grantRecipientPageSchema = grantPageSchema.extend({ status: z.enum(['PENDING', 'COMPLETED', 'REVIEW', 'CANCELLED']).optional() });
function parse<T>(schema: z.ZodType<T>, value: unknown): T { const parsed = schema.safeParse(value); if (!parsed.success) throw new BadRequestException('INVALID_WALLET_INPUT'); return parsed.data; }
const has = (user: AuthUser, permission: Permission) => ROLE_PERMISSIONS[user.role]?.includes(permission) ?? false;
const uuid = (value: string) => parse(z.uuid(), value);

@ApiTags('student-wallet')
@ApiBearerAuth()
@Controller('student-wallet')
export class StudentWalletController {
  constructor(private readonly wallet: StudentWalletService, private readonly policies: StudentWalletPolicyService,
    private readonly reportsCentre: StudentWalletReportsService, private readonly grants: StudentWalletGrantsService,
    private readonly cashback: CashbackCatalogService) {}

  /** عروض الكاش باك لقائمة المعسكرات كما يراها زائر بلا حساب. */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('cashback/catalog')
  cashbackCatalog() { return this.cashback.catalog(null); }

  /** العروض نفسها لصاحب الحساب: تشمله أثناء الإطلاق التدريجي إن كان في قائمة الاختبار. */
  @Get('cashback/catalog/me')
  cashbackCatalogMine(@CurrentUser('id') userId: string) { return this.cashback.catalog(userId); }

  @Get('admin/reports/liabilities')
  @Permissions(PERMISSIONS.WALLET_REPORTS)
  liabilities() { return this.reportsCentre.liabilities(); }

  @Get('admin/reports/activity')
  @Permissions(PERMISSIONS.WALLET_REPORTS)
  activity(@Query('from') from?: string, @Query('to') to?: string) { return this.reportsCentre.activity(from, to); }

  @Get('admin/reports/reconciliation')
  @Permissions(PERMISSIONS.WALLET_AUDIT_READ)
  ledgerReconciliation() { return this.reportsCentre.reconciliation(); }

  @Get('capabilities')
  async capabilities(@CurrentUser() user: AuthUser) {
    return { ...await this.wallet.capabilities(user.id), canReadAdmin: has(user, PERMISSIONS.WALLET_READ), canCreateAdjustment: has(user, PERMISSIONS.WALLET_CREDIT) || has(user, PERMISSIONS.WALLET_DEBIT), canApproveAdjustment: has(user, PERMISSIONS.WALLET_ADJUSTMENT_APPROVE), canManagePolicies: has(user, PERMISSIONS.WALLET_POLICY_MANAGE),
      canReadReports: has(user, PERMISSIONS.WALLET_REPORTS), canReadAudit: has(user, PERMISSIONS.WALLET_AUDIT_READ), canReadDetails: has(user, PERMISSIONS.WALLET_DETAILS),
      canRequestReview: has(user, PERMISSIONS.WALLET_REVIEW_REQUEST), canApproveReview: has(user, PERMISSIONS.WALLET_REVIEW_APPROVE), canRefund: has(user, PERMISSIONS.FINANCE_REFUND),
      canCreateCredit: has(user, PERMISSIONS.WALLET_CREDIT), selfApprovalAllowed: selfApprovalAllowed(),
      adminCreditsEnabled: has(user, PERMISSIONS.WALLET_CREDIT) && await this.grants.creditsEnabled() };
  }

  @Get('admin/recipients')
  @Permissions(PERMISSIONS.WALLET_CREDIT)
  recipients(@CurrentUser('id') actor: string, @Query() query: unknown) {
    return this.grants.recipients(actor, parse(z.object({ q: z.string().trim().max(100).optional(), cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(50).optional() }).strict(), query));
  }

  @Post('admin/grants/preview')
  @Permissions(PERMISSIONS.WALLET_CREDIT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  grantPreview(@CurrentUser('id') actor: string, @Body() body: unknown) { return this.grants.preview(actor, parse(grantSchema, body)); }

  @Post('admin/grants')
  @Permissions(PERMISSIONS.WALLET_CREDIT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  grantRequest(@CurrentUser('id') actor: string, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown) {
    const input = parse(z.object({ previewId: z.uuid() }).strict(), body);
    if (!key || key.length > 128 || !/^[A-Za-z0-9:_-]+$/.test(key)) throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');
    return this.grants.request(actor, input.previewId, `admin:${actor}:${key}`);
  }

  @Get('admin/grants')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  grantList(@Query() query: unknown) { return this.grants.list(parse(grantPageSchema, query)); }

  @Get('admin/grants/:id/recipients')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  grantRecipients(@Param('id') id: string, @Query() query: unknown) { return this.grants.campaignRecipients(uuid(id), parse(grantRecipientPageSchema, query)); }

  @Get('admin/grants/:id')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  grantDetail(@Param('id') id: string) { return this.grants.get(uuid(id)); }

  @Post('admin/grants/:id/approve')
  @Permissions(PERMISSIONS.WALLET_ADJUSTMENT_APPROVE)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  grantApprove(@CurrentUser('id') actor: string, @Param('id') id: string) { return this.grants.approve(actor, uuid(id)); }

  @Post('admin/grants/:id/resume')
  @Permissions(PERMISSIONS.WALLET_ADJUSTMENT_APPROVE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  grantResume(@CurrentUser('id') actor: string, @Param('id') id: string) { return this.grants.resume(actor, uuid(id)); }

  /** Requester withdraws, or an independent approver rejects / closes the unpaid remainder; the service checks which. */
  @Post('admin/grants/:id/cancel')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  grantCancel(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() body: unknown) {
    return this.grants.cancel(actor, uuid(id), parse(z.object({ reason: z.string().trim().min(5).max(500) }).strict(), body).reason);
  }

  @Get('me')
  summary(@CurrentUser('id') id: string) { return this.wallet.getSummary(id); }

  @Get('me/transactions')
  history(@CurrentUser('id') id: string, @Query() query: unknown) { return this.wallet.history(id, parse(historySchema, query)); }

  @Get('me/transactions/:id')
  detail(@CurrentUser('id') userId: string, @Param('id') id: string) { return this.wallet.detail(userId, uuid(id)); }

  @Get('admin/wallets')
  @Permissions(PERMISSIONS.WALLET_READ)
  wallets(@Query() query: unknown) { return this.wallet.listWallets(parse(historySchema, query)); }

  @Get('admin/wallets/:userId')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  adminSummary(@Param('userId') userId: string) { return this.wallet.getSummary(uuid(userId), true); }

  @Get('admin/wallets/:userId/transactions')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  adminHistory(@Param('userId') userId: string, @Query() query: unknown) { return this.wallet.history(uuid(userId), parse(historySchema, query), true); }

  @Get('admin/adjustments')
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  adjustments(@Query('userId') userId?: string) { return this.wallet.adjustments(userId ? uuid(userId) : undefined); }

  @Post('admin/adjustments')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async adjustment(@CurrentUser() user: AuthUser, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown) {
    const input = parse(adjustmentSchema, body);
    if (!has(user, input.direction === 'CREDIT' ? PERMISSIONS.WALLET_CREDIT : PERMISSIONS.WALLET_DEBIT)) throw new ForbiddenException('WALLET_PERMISSION_REQUIRED');
    if (!key || key.length > 128 || !/^[A-Za-z0-9:_-]+$/.test(key)) throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED');
    return this.wallet.requestAdjustment(user.id, `admin:${user.id}:${key}`, input);
  }

  @Post('admin/adjustments/:id/approve')
  @Permissions(PERMISSIONS.WALLET_ADJUSTMENT_APPROVE)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  approve(@CurrentUser('id') actorId: string, @Param('id') id: string) { return this.wallet.approveAdjustment(actorId, uuid(id)); }

  @Get('admin/reports')
  @Permissions(PERMISSIONS.WALLET_REPORTS)
  reports(@Query() query: unknown) { return this.wallet.reports(parse(historySchema, query)); }

  @Post('admin/wallets/:userId/status')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  status(@CurrentUser('id') actor: string, @Param('userId') id: string, @Body() body: unknown) {
    const input = parse(z.object({ status: z.enum(['ACTIVE', 'FROZEN']), reason: z.string().trim().min(5).max(500) }).strict(), body);
    return this.wallet.setStatus(actor, uuid(id), input.status, input.reason);
  }

  @Get('admin/audit')
  @Permissions(PERMISSIONS.WALLET_AUDIT_READ)
  audit() { return this.wallet.audit(); }

  @Post('admin/wallets/:userId/reconcile')
  @Permissions(PERMISSIONS.WALLET_AUDIT_READ)
  reconcile(@Param('userId') id: string) { return this.wallet.reconcile(uuid(id)); }

  @Get('admin/visibility')
  @Permissions(PERMISSIONS.WALLET_READ)
  visibility() { return this.policies.visibility(); }

  /** Launch switch: shows or hides the wallet to students immediately (audited, no money moves). */
  @Post('admin/visibility')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  setVisibility(@CurrentUser('id') actor: string, @Body() body: unknown) {
    const input = parse(z.object({ visible: z.boolean(), reason: z.string().trim().min(5).max(500) }).strict(), body);
    return this.policies.setVisibility(actor, input.visible, input.reason);
  }

  /** One-person emergency stop of every money switch (audited); re-enabling needs two people. */
  @Post('admin/emergency-stop')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  emergencyStop(@CurrentUser('id') actor: string, @Body() body: unknown) {
    return this.policies.emergencyStop(actor, parse(z.object({ reason: z.string().trim().min(5).max(500) }).strict(), body).reason);
  }

  @Get('admin/cashback-rules')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  cashbackRules() { return this.policies.cashbackRules(); }

  @Get('admin/policies')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  policiesList() { return this.policies.list(); }

  @Post('admin/policies/preview')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  preview(@Body() body: unknown) { return this.policies.preview(parse(policySchema, body)); }

  @Post('admin/policies')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  policy(@CurrentUser('id') actor: string, @Body() body: unknown) { return this.policies.request(actor, parse(policySchema, body)); }

  @Post('admin/policies/:id/approve')
  @Permissions(PERMISSIONS.WALLET_POLICY_MANAGE)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  policyApprove(@CurrentUser('id') actor: string, @Param('id') id: string) { return this.policies.approve(actor, uuid(id)); }
}
