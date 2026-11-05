import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { StudentWalletGrantsService } from '../src/modules/student-wallet/student-wallet-grants.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { StudentWalletWorker } from '../src/modules/student-wallet/student-wallet.worker';
import { StudentWalletPolicyService } from '../src/modules/student-wallet/student-wallet-policy.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';

const suite = hasTestDatabase ? describe : describe.skip;
suite('admin wallet grant snapshots, independent approval and resumable ledger (database)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let grants: StudentWalletGrantsService;
  let wallet: StudentWalletService;
  let worker: StudentWalletWorker;
  const user = (role: 'STUDENT' | 'ADMIN' | 'MENTOR' = 'STUDENT') => db.user.create({ data: {
    email: `${randomUUID()}@grant.test`, fullName: `Grant ${role}`, role, status: 'ACTIVE', emailVerifiedAt: new Date(),
  } });
  const flag = (key: string, value: boolean | string[]) => db.setting.upsert({ where: { key: `studentWallet.${key}` },
    create: { key: `studentWallet.${key}`, value, group: 'studentWallet' }, update: { value } });
  const input = (ids: string[], amountMinor = '1000') => ({ audience: 'SELECTED' as const, userIds: ids, amountMinor, kind: 'GIFT' as const,
    reason: 'Administrative reviewed gift', reference: `grant-${randomUUID()}` });
  const draft = async (actor: string, ids: string[], amountMinor = '1000') => grants.preview(actor, input(ids, amountMinor));
  const pending = async (actor: string, ids: string[], amountMinor = '1000') => {
    const preview = await draft(actor, ids, amountMinor);
    return grants.request(actor, preview.id, randomUUID());
  };
  const token = (id: string) => app.get(JwtService).sign({ sub: id, sessionVersion: 0 }, { secret: process.env.JWT_ACCESS_SECRET });

  beforeAll(async () => {
    applyTestEnv();
    process.env.SCHEDULER_ENABLED = 'false';
    resetTestSchema();
    ({ app, prisma: db } = await createTestApp());
    grants = app.get(StudentWalletGrantsService);
    wallet = app.get(StudentWalletService);
    worker = app.get(StudentWalletWorker);
  }, 180_000);
  beforeEach(async () => { await flag('creditsEnabled', true); await flag('allowlist', []); });
  afterAll(async () => { vi.restoreAllMocks(); vi.useRealTimers(); await app?.close(); });

  it('guards HTTP grants/recipients and exposes global admin enablement outside rollout', async () => {
    const [admin, student] = await Promise.all([user('ADMIN'), user()]);
    await flag('allowlist', [student.id]);
    const api = () => request(app.getHttpServer());
    await api().get('/api/student-wallet/admin/recipients').set('Authorization', `Bearer ${token(student.id)}`).expect(403);
    await api().post('/api/student-wallet/admin/grants/preview').set('Authorization', `Bearer ${token(student.id)}`).send(input([student.id])).expect(403);
    const caps = await api().get('/api/student-wallet/capabilities').set('Authorization', `Bearer ${token(admin.id)}`).expect(200);
    expect(unwrap(caps.body)).toMatchObject({ creditsEnabled: false, adminCreditsEnabled: true, canCreateCredit: true });
    const result = await api().get('/api/student-wallet/admin/recipients?q=Grant&limit=1').set('Authorization', `Bearer ${token(admin.id)}`).expect(200);
    expect(unwrap<{ items: unknown[] }>(result.body).items).toHaveLength(1);
    await api().post('/api/student-wallet/admin/grants/preview').set('Authorization', `Bearer ${token(admin.id)}`).send({ ...input([student.id]), amountMinor: '1.01' }).expect(400);
  });

  it('previews exact totals without wallets or money and shows unaffordable totals', async () => {
    const [admin, first, second] = await Promise.all([user('ADMIN'), user(), user()]);
    const preview = await draft(admin.id, [first.id, first.id, second.id], '101');
    expect(preview).toMatchObject({ status: 'DRAFT', recipientCount: 2, amountMinor: '101', totalMinor: '202', canSubmit: true });
    expect(await db.studentWallet.count({ where: { userId: { in: [first.id, second.id] } } })).toBe(0);
    expect(await db.studentWalletJournal.count({ where: { sourceId: preview.id } })).toBe(0);
    const tooLarge = await draft(admin.id, [first.id, second.id], '30000');
    expect(tooLarge).toMatchObject({ totalMinor: '60000', canSubmit: false, limits: { dailyLimitMinor: '50000', remainingMinor: '50000' } });
    await expect(grants.request(admin.id, tooLarge.id, randomUUID())).rejects.toThrow('DAILY_ADJUSTMENT_LIMIT');
  });

  it('rejects unknown, nonstudent, inactive, frozen, rollout-ineligible and self selected recipients', async () => {
    const [admin, student, mentor] = await Promise.all([user('ADMIN'), user(), user('MENTOR')]);
    await expect(draft(admin.id, [randomUUID()])).rejects.toThrow('GRANT_INELIGIBLE_RECIPIENT');
    await expect(draft(admin.id, [mentor.id])).rejects.toThrow('GRANT_INELIGIBLE_RECIPIENT');
    await expect(draft(admin.id, [admin.id])).rejects.toThrow('SELF_AWARD_FORBIDDEN');
    await db.user.update({ where: { id: student.id }, data: { status: 'SUSPENDED' } });
    await expect(draft(admin.id, [student.id])).rejects.toThrow('GRANT_INELIGIBLE_RECIPIENT');
    await db.user.update({ where: { id: student.id }, data: { status: 'ACTIVE' } });
    await db.studentWallet.create({ data: { userId: student.id, status: 'FROZEN' } });
    await expect(draft(admin.id, [student.id])).rejects.toThrow('GRANT_INELIGIBLE_RECIPIENT');
    await db.studentWallet.update({ where: { userId: student.id }, data: { status: 'ACTIVE' } });
    await flag('allowlist', [mentor.id]);
    await expect(draft(admin.id, [student.id])).rejects.toThrow('GRANT_INELIGIBLE_RECIPIENT');
  });

  it('freezes an ALL snapshot; new students never join it and exclusions are explicit', async () => {
    const [admin, approver, first, frozen] = await Promise.all([user('ADMIN'), user('ADMIN'), user(), user()]);
    await db.studentWallet.create({ data: { userId: frozen.id, status: 'FROZEN' } });
    await flag('allowlist', [first.id, frozen.id]);
    const preview = await grants.preview(admin.id, { ...input([]), audience: 'ALL', userIds: undefined });
    expect(preview.recipientCount).toBe(1);
    expect(preview.excludedCount).toBeGreaterThan(0);
    expect(preview.sampleRecipients.map(row => row.id)).toEqual([first.id]);
    const late = await user();
    await flag('allowlist', [first.id, frozen.id, late.id]);
    const campaign = await grants.request(admin.id, preview.id, randomUUID());
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED', recipientCount: 1, completedCount: 1 });
    expect((await wallet.getSummary(first.id, true)).availableMinor).toBe('1000');
    expect(await db.studentWallet.findUnique({ where: { userId: late.id } })).toBeNull();
  });

  it('binds idempotency to a preview and requires an independent nonrecipient approver', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const preview = await draft(admin.id, [student.id]); const key = randomUUID();
    const [first, replay] = await Promise.all([grants.request(admin.id, preview.id, key), grants.request(admin.id, preview.id, key)]);
    expect(first.id).toBe(replay.id);
    const other = await draft(admin.id, [student.id]);
    await expect(grants.request(admin.id, other.id, key)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    await expect(grants.approve(admin.id, first.id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    await db.user.update({ where: { id: student.id }, data: { role: 'ADMIN' } });
    await expect(grants.approve(student.id, first.id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    await db.user.update({ where: { id: student.id }, data: { role: 'STUDENT' } });
    await grants.approve(approver.id, first.id);
    await expect(grants.resume(admin.id, first.id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
  });

  it('WALLET_ALLOW_SELF_APPROVAL lets the requester approve and deliver, never a beneficiary', async () => {
    const previous = process.env.WALLET_ALLOW_SELF_APPROVAL;
    process.env.WALLET_ALLOW_SELF_APPROVAL = 'true';
    try {
      const [admin, student, other] = await Promise.all([user('ADMIN'), user(), user()]);
      const api = () => request(app.getHttpServer());
      const caps = await api().get('/api/student-wallet/capabilities').set('Authorization', `Bearer ${token(admin.id)}`).expect(200);
      expect(unwrap(caps.body)).toMatchObject({ selfApprovalAllowed: true });
      const campaign = await pending(admin.id, [student.id]);
      await db.user.update({ where: { id: student.id }, data: { role: 'ADMIN' } });
      await expect(grants.approve(student.id, campaign.id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
      await db.user.update({ where: { id: student.id }, data: { role: 'STUDENT' } });
      await grants.approve(admin.id, campaign.id);
      expect(await grants.get(campaign.id)).toMatchObject({ status: 'COMPLETED', approvedById: admin.id, completedCount: 1 });
      expect((await wallet.getSummary(student.id, true)).availableMinor).toBe('1000');
      const audit = await db.studentWalletAudit.findFirst({ where: { action: 'GRANT_APPROVED', actorId: admin.id }, orderBy: { createdAt: 'desc' } });
      expect(audit?.data).toMatchObject({ grantId: campaign.id, selfApproved: true });
      const adjustment = await wallet.requestAdjustment(admin.id, randomUUID(), { userId: other.id, amountMinor: '500', direction: 'CREDIT',
        category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Self approved gift', reference: randomUUID() });
      await wallet.approveAdjustment(admin.id, adjustment.id);
      expect((await wallet.getSummary(other.id, true)).availableMinor).toBe('500');
    } finally {
      if (previous === undefined) delete process.env.WALLET_ALLOW_SELF_APPROVAL; else process.env.WALLET_ALLOW_SELF_APPROVAL = previous;
    }
  });

  it('serializes concurrent approvals and repeated resume without duplicate ledger entries', async () => {
    const [admin, approver, first, second] = await Promise.all([user('ADMIN'), user('ADMIN'), user(), user()]);
    const campaign = await pending(admin.id, [first.id, second.id], '1251');
    await Promise.all(Array.from({ length: 3 }, () => grants.approve(approver.id, campaign.id)));
    await Promise.all(Array.from({ length: 3 }, () => grants.resume(approver.id, campaign.id)));
    expect(await grants.get(campaign.id)).toMatchObject({ status: 'COMPLETED', completedCount: 2 });
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(2);
    for (const student of [first, second]) {
      expect((await wallet.getSummary(student.id, true)).availableMinor).toBe('1251');
      expect((await wallet.reconcile(student.id)).passed).toBe(true);
    }
  }, 60_000);

  it('keeps partial failures resumable, refuses a changed role and never recredits completed students', async () => {
    const [admin, approver, first, second] = await Promise.all([user('ADMIN'), user('ADMIN'), user(), user()]);
    const campaign = await pending(admin.id, [first.id, second.id]);
    await db.user.update({ where: { id: second.id }, data: { role: 'MENTOR' } });
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'REVIEW', completedCount: 1, failedCount: 1 });
    await db.user.update({ where: { id: second.id }, data: { role: 'STUDENT' } });
    expect(await grants.resume(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED', completedCount: 2, failedCount: 0 });
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(2);
  });

  it('rolls ledger back if bookkeeping fails and safely retries the recipient later', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const campaign = await pending(admin.id, [student.id]);
    const original = wallet.creditApprovedGrant.bind(wallet);
    const fault = vi.spyOn(wallet, 'creditApprovedGrant').mockImplementationOnce(async (...args) => {
      await original(...args); throw new Error('SIMULATED_BOOKKEEPING_FAILURE');
    });
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'REVIEW', completedCount: 0 });
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(0);
    fault.mockRestore();
    expect(await grants.resume(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED', completedCount: 1 });
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(1);
  });

  it('uses one requester daily budget across individual approvals and campaigns under concurrency', async () => {
    const [admin, approver, first, second] = await Promise.all([user('ADMIN'), user('ADMIN'), user(), user()]);
    const campaign = await pending(admin.id, [first.id], '30000');
    const single = await wallet.requestAdjustment(admin.id, randomUUID(), { userId: second.id, amountMinor: '30000', category: 'PROMOTIONAL', direction: 'CREDIT',
      kind: 'GIFT', reason: 'Administrative reviewed gift', reference: randomUUID() });
    const results = await Promise.allSettled([grants.approve(approver.id, campaign.id), wallet.approveAdjustment(approver.id, single.id)]);
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(row => row.status === 'rejected')).toHaveLength(1);
    const total = BigInt((await wallet.getSummary(first.id, true)).availableMinor) + BigInt((await wallet.getSummary(second.id, true)).availableMinor);
    expect(total).toBe(30_000n);
  }, 60_000);

  it('counts payouts today plus unpaid reservations when a campaign spans Riyadh midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-25T20:59:00Z'));
    try {
      const [admin, approver] = await Promise.all([user('ADMIN'), user('ADMIN')]);
      const students = await Promise.all(Array.from({ length: 25 }, () => user()));
      const campaign = await pending(admin.id, students.map(row => row.id));
      expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'PROCESSING', completedCount: 20 });
      vi.setSystemTime(new Date('2026-10-25T21:01:00Z'));
      expect(await grants.resume(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED', completedCount: 25 });
      const recipient = await user();
      const excessive = await wallet.requestAdjustment(admin.id, randomUUID(), { userId: recipient.id, amountMinor: '46000', category: 'PROMOTIONAL', direction: 'CREDIT', kind: 'GIFT', reason: 'New day cap check', reference: randomUUID() });
      await expect(wallet.approveAdjustment(approver.id, excessive.id)).rejects.toThrow('DAILY_ADJUSTMENT_LIMIT');
      const valid = await wallet.requestAdjustment(admin.id, randomUUID(), { userId: recipient.id, amountMinor: '45000', category: 'PROMOTIONAL', direction: 'CREDIT', kind: 'GIFT', reason: 'Remaining daily budget', reference: randomUUID() });
      await wallet.approveAdjustment(approver.id, valid.id);
      expect((await wallet.getSummary(recipient.id, true)).availableMinor).toBe('45000');
    } finally { vi.useRealTimers(); }
  }, 60_000);

  it('rechecks kill switch and freezes money until recipient policy permits resumption', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const campaign = await pending(admin.id, [student.id]);
    await flag('creditsEnabled', false);
    await expect(grants.approve(approver.id, campaign.id)).rejects.toThrow('WALLET_CREDITSENABLED_DISABLED');
    await flag('creditsEnabled', true); await flag('allowlist', [randomUUID()]);
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'REVIEW', completedCount: 0 });
    await flag('allowlist', [student.id]);
    expect(await grants.resume(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED', completedCount: 1 });
  });

  it('lets the requester withdraw or an independent approver reject a pending campaign without money', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const withdrawn = await pending(admin.id, [student.id]);
    expect(await grants.cancel(admin.id, withdrawn.id, 'Requester withdrew the gift')).toMatchObject({ status: 'CANCELLED', cancelledCount: 1, completedCount: 0 });
    await expect(grants.approve(approver.id, withdrawn.id)).rejects.toThrow('GRANT_ALREADY_FINAL');
    await expect(grants.cancel(admin.id, withdrawn.id, 'Second withdrawal attempt')).rejects.toThrow('GRANT_ALREADY_FINAL');
    const rejected = await pending(admin.id, [student.id]);
    await expect(grants.cancel(student.id, rejected.id, 'Recipient tries to reject')).rejects.toThrow();
    const api = () => request(app.getHttpServer()).post(`/api/student-wallet/admin/grants/${rejected.id}/cancel`).set('Authorization', `Bearer ${token(approver.id)}`);
    await api().send({ reason: 'no' }).expect(400);
    expect(unwrap((await api().send({ reason: 'Approver rejected request' }).expect(201)).body)).toMatchObject({ status: 'CANCELLED' });
    expect(await db.studentWalletJournal.count({ where: { sourceId: { in: [withdrawn.id, rejected.id] } } })).toBe(0);
    expect(await db.studentWalletAudit.count({ where: { action: 'GRANT_CANCELLED', data: { path: ['grantId'], equals: rejected.id } } })).toBe(1);
  });

  it('closes an approved remainder, keeps posted credits and releases only the unpaid reservation', async () => {
    const [admin, approver, paid, blocked] = await Promise.all([user('ADMIN'), user('ADMIN'), user(), user()]);
    const campaign = await pending(admin.id, [paid.id, blocked.id], '20000');
    await db.user.update({ where: { id: blocked.id }, data: { role: 'MENTOR' } });
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'REVIEW', completedCount: 1, failedCount: 1 });
    // The stuck recipient still reserves 200 SAR: 400 of the 500 SAR day is taken.
    expect((await grants.get(campaign.id)).limits.remainingMinor).toBe('10000');
    await expect(grants.cancel(admin.id, campaign.id, 'Requester closes own approved grant')).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    expect(await grants.cancel(approver.id, campaign.id, 'Recipient no longer eligible')).toMatchObject({ status: 'CLOSED', completedCount: 1, cancelledCount: 1, failedCount: 0 });
    expect((await grants.get(campaign.id)).limits.remainingMinor).toBe('30000');
    await db.user.update({ where: { id: blocked.id }, data: { role: 'STUDENT' } });
    await expect(grants.resume(approver.id, campaign.id)).rejects.toThrow('GRANT_ALREADY_FINAL');
    await grants.processApproved();
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(1);
    expect((await wallet.getSummary(paid.id, true)).availableMinor).toBe('20000');
    expect(await db.studentWallet.findUnique({ where: { userId: blocked.id } })).toBeNull();
    await expect(db.studentWalletGrant.update({ where: { id: campaign.id }, data: { status: 'PROCESSING' } })).rejects.toThrow();
  });

  it('reports campaign credits in the period breakdown so it sums to admin credits', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const before = new Date(Date.now() - 1000).toISOString();
    // A kind no other test uses, so earlier grants inside the window cannot blur the row.
    const preview = await grants.preview(admin.id, { ...input([student.id], '777'), kind: 'SPECIAL' });
    const campaign = await grants.request(admin.id, preview.id, randomUUID());
    await grants.approve(approver.id, campaign.id);
    const after = new Date(Date.now() + 1000).toISOString();
    const report = await request(app.getHttpServer()).get(`/api/student-wallet/admin/reports/activity?from=${before}&to=${after}`)
      .set('Authorization', `Bearer ${token(admin.id)}`).expect(200);
    const body = unwrap<{ adminCreditsMinor: string; adminAdjustments: { source: string; kind: string; amountMinor: string }[] }>(report.body);
    expect(body.adminAdjustments).toContainEqual(expect.objectContaining({ source: 'GRANT', kind: 'SPECIAL', count: 1, amountMinor: '777' }));
    expect(body.adminAdjustments.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n).toString()).toBe(body.adminCreditsMinor);
  });

  it('one failed student does not stall the rest: the worker keeps delivering the remaining batch', async () => {
    const [admin, approver] = await Promise.all([user('ADMIN'), user('ADMIN')]);
    const students = await Promise.all(Array.from({ length: 22 }, () => user()));
    const campaign = await pending(admin.id, students.map(row => row.id), '100');
    await db.user.update({ where: { id: students[7]!.id }, data: { role: 'MENTOR' } });
    // First bounded batch: at most 20 rows, one of which may fail; PENDING rows remain.
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'PROCESSING' });
    for (let cycle = 0; cycle < 5 && (await grants.get(campaign.id)).status === 'PROCESSING'; cycle++) await grants.processApproved();
    expect(await grants.get(campaign.id)).toMatchObject({ status: 'REVIEW', completedCount: 21, failedCount: 1 });
    expect(await db.studentWalletJournal.count({ where: { sourceId: campaign.id } })).toBe(21);
  }, 60_000);

  it('launch switch: one manager shows or hides the wallet; hidden wallets show nothing and announce nothing', async () => {
    const [admin, approver, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user()]);
    const auth = (id: string) => ({ Authorization: `Bearer ${token(id)}` });
    const toggle = (id: string, body: object) => request(app.getHttpServer()).post('/api/student-wallet/admin/visibility').set(auth(id)).send(body);
    await flag('visible', false);
    try {
      await request(app.getHttpServer()).get('/api/student-wallet/me').set(auth(student.id)).expect(404);
      await toggle(student.id, { visible: true, reason: 'Student tries to launch' }).expect(403);
      await toggle(admin.id, { visible: true, reason: 'no' }).expect(400);
      // A grant prepared before launch reaches the ledger but must not announce the wallet.
      const campaign = await pending(admin.id, [student.id]);
      expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ status: 'COMPLETED' });
      await worker.process();
      expect(await db.notification.count({ where: { userId: student.id } })).toBe(0);
      expect(await db.studentWalletOutbox.count({ where: { userId: student.id, deliveredAt: null } })).toBeGreaterThan(0);
      const shown = unwrap((await toggle(admin.id, { visible: true, reason: 'Official wallet launch' }).expect(201)).body);
      expect(shown).toMatchObject({ visible: true, changed: true, lastChange: { visible: true, reason: 'Official wallet launch' } });
      expect(unwrap((await toggle(admin.id, { visible: true, reason: 'Second click on launch' }).expect(201)).body)).toMatchObject({ changed: false });
      await request(app.getHttpServer()).get('/api/student-wallet/me').set(auth(student.id)).expect(200);
      await db.studentWalletOutbox.updateMany({ where: { userId: student.id, deliveredAt: null }, data: { nextAttemptAt: new Date() } });
      await worker.process();
      expect(await db.notification.count({ where: { userId: student.id } })).toBeGreaterThan(0);
      await toggle(admin.id, { visible: false, reason: 'Pause before announcement' }).expect(201);
      await request(app.getHttpServer()).get('/api/student-wallet/me').set(auth(student.id)).expect(404);
      expect(await db.studentWalletAudit.count({ where: { actorId: admin.id, action: { in: ['WALLET_SHOWN', 'WALLET_HIDDEN'] } } })).toBe(2);
    } finally { await flag('visible', false); }
  }, 60_000);

  it('a stale policy request cannot undo a newer decision; one manager can stop every money switch', async () => {
    const policies = app.get(StudentWalletPolicyService);
    const [a, b, c] = await Promise.all([user('ADMIN'), user('ADMIN'), user('ADMIN')]);
    try {
      const enable = await db.studentWalletPolicyChange.create({ data: { requestedById: a.id, values: { 'studentWallet.spendEnabled': true }, reason: 'Legacy pending launch', expiresAt: new Date(Date.now() + 86400000) } });
      const disable = await policies.request(b.id, { values: { 'studentWallet.spendEnabled': false }, reason: 'Incident: stop spending' });
      await policies.approve(c.id, disable.id);
      await expect(policies.approve(c.id, enable.id)).rejects.toThrow('POLICY_STALE');
      expect((await db.setting.findUnique({ where: { key: 'studentWallet.spendEnabled' } }))?.value).toBe(false);
      await flag('spendEnabled', true);
      const stop = await request(app.getHttpServer()).post('/api/student-wallet/admin/emergency-stop').set('Authorization', `Bearer ${token(a.id)}`)
        .send({ reason: 'Suspicious activity, stop all money' }).expect(201);
      expect(unwrap<{ stopped: string[] }>(stop.body).stopped).toEqual(expect.arrayContaining(['studentWallet.creditsEnabled', 'studentWallet.spendEnabled']));
      for (const key of ['creditsEnabled', 'spendEnabled']) expect((await db.setting.findUnique({ where: { key: `studentWallet.${key}` } }))?.value).toBe(false);
      expect(await db.studentWalletAudit.count({ where: { actorId: a.id, action: 'EMERGENCY_STOP' } })).toBe(1);
    } finally { await flag('spendEnabled', false); }
  });

  it('emergency stop invalidates pending enables even when a money switch was false or absent', async () => {
    const policies = app.get(StudentWalletPolicyService);
    const [requester, approver] = await Promise.all([user('ADMIN'), user('ADMIN')]);
    for (const missing of [false, true]) {
      if (missing) await db.setting.deleteMany({ where: { key: 'studentWallet.spendEnabled' } });
      else await flag('spendEnabled', false);
      const enable = await db.studentWalletPolicyChange.create({ data: { requestedById: requester.id, values: { 'studentWallet.spendEnabled': true }, reason: 'Legacy pending launch', expiresAt: new Date(Date.now() + 86400000) } });
      await policies.emergencyStop(approver.id, 'Emergency stop while launch request pending');
      await expect(policies.approve(approver.id, enable.id)).rejects.toThrow('POLICY_STALE');
      expect((await db.setting.findUniqueOrThrow({ where: { key: 'studentWallet.spendEnabled' } })).value).toBe(false);
    }
    // The stop invalidates prior decisions, not a new independently reviewed decision.
    const fresh = await policies.request(requester.id, { values: { 'studentWallet.spendEnabled': true }, reason: 'Fresh reviewed launch after incident' });
    await policies.approve(approver.id, fresh.id);
    expect((await db.setting.findUniqueOrThrow({ where: { key: 'studentWallet.spendEnabled' } })).value).toBe(true);
    await flag('spendEnabled', false);
  });

  it('exposes failed recipients beyond the twenty-person sample through an authorized snapshot page', async () => {
    const [admin, approver] = await Promise.all([user('ADMIN'), user('ADMIN')]);
    const students = await Promise.all(Array.from({ length: 21 }, () => user()));
    const campaign = await pending(admin.id, students.map(row => row.id), '1');
    const snapshot = await db.studentWalletGrantRecipient.findMany({ where: { grantId: campaign.id }, orderBy: { id: 'asc' } });
    const failed = snapshot[20]!;
    await db.user.update({ where: { id: failed.userId }, data: { status: 'SUSPENDED' } });
    expect(await grants.approve(approver.id, campaign.id)).toMatchObject({ completedCount: 20, status: 'PROCESSING' });
    const result = await grants.resume(approver.id, campaign.id);
    expect(result).toMatchObject({ status: 'REVIEW', failedCount: 1 });
    expect(result.sampleRecipients.map(row => row.id)).not.toContain(failed.userId);
    const api = () => request(app.getHttpServer());
    const path = `/api/student-wallet/admin/grants/${campaign.id}/recipients`;
    // An active student (the suspended one is rejected earlier, with 401).
    const bystander = students.find(row => row.id !== failed.userId)!;
    await api().get(path).set('Authorization', `Bearer ${token(bystander.id)}`).expect(403);
    const response = await api().get(`${path}?status=REVIEW&limit=1`).set('Authorization', `Bearer ${token(approver.id)}`).expect(200);
    expect(unwrap<{ items: Array<{ userId: string; status: string; lastError: string }>; nextCursor: string | null }>(response.body)).toMatchObject({
      items: [{ userId: failed.userId, status: 'REVIEW', lastError: 'GRANT_INELIGIBLE_RECIPIENT' }], nextCursor: null,
    });
    const page1 = await grants.campaignRecipients(campaign.id, { limit: 20 });
    expect(page1.items).toHaveLength(20);
    expect(page1.nextCursor).not.toBeNull();
    await user(); // A newly registered student cannot leak into a historical campaign.
    const page2 = await grants.campaignRecipients(campaign.id, { cursor: page1.nextCursor!, limit: 20 });
    expect(page2.items.map(row => row.userId)).toEqual([failed.userId]);
    expect(page2.nextCursor).toBeNull();
    await api().get(`${path}?status=UNKNOWN`).set('Authorization', `Bearer ${token(approver.id)}`).expect(400);
  }, 60_000);

  it('paginates campaigns without dropping older pending work and batches list projections', async () => {
    const [admin, student] = await Promise.all([user('ADMIN'), user()]);
    const campaigns = [];
    for (let i = 0; i < 4; i++) campaigns.push(await pending(admin.id, [student.id], '1'));
    const sql = vi.spyOn(db, '$queryRaw');
    const recipientCounts = vi.spyOn(db.studentWalletGrantRecipient, 'groupBy');
    const singles = vi.spyOn(db.studentWalletAdjustment, 'groupBy');
    try {
      const page = await grants.list({ limit: 50 });
      expect(page.items.length).toBeGreaterThanOrEqual(4);
      expect(sql).toHaveBeenCalledTimes(2); // All samples + all requester campaign budgets.
      expect(recipientCounts).toHaveBeenCalledTimes(1);
      expect(singles).toHaveBeenCalledTimes(1);
    } finally { sql.mockRestore(); recipientCounts.mockRestore(); singles.mockRestore(); }
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await grants.list({ limit: 2, cursor });
      ids.push(...page.items.map(row => row.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(campaigns.map(row => row.id)));
    const api = () => request(app.getHttpServer());
    await api().get('/api/student-wallet/admin/grants?limit=51').set('Authorization', `Bearer ${token(admin.id)}`).expect(400);
  }, 60_000);

  it('individual adjustments reach student accounts only, and only while the requester is still authorized', async () => {
    const [admin, approver, mentor, student] = await Promise.all([user('ADMIN'), user('ADMIN'), user('MENTOR'), user()]);
    const adjust = (userId: string) => wallet.requestAdjustment(admin.id, randomUUID(), { userId, amountMinor: '1000', direction: 'CREDIT',
      category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Reviewed manual gift', reference: randomUUID() });
    await expect(adjust(mentor.id)).rejects.toThrow('ADJUSTMENT_INELIGIBLE_RECIPIENT');
    expect(await db.studentWallet.findUnique({ where: { userId: mentor.id } })).toBeNull();
    const pendingStudent = await adjust(student.id);
    await db.user.update({ where: { id: student.id }, data: { role: 'MENTOR' } });
    await expect(wallet.approveAdjustment(approver.id, pendingStudent.id)).rejects.toThrow('ADJUSTMENT_INELIGIBLE_RECIPIENT');
    await db.user.update({ where: { id: student.id }, data: { role: 'STUDENT' } });
    await db.user.update({ where: { id: admin.id }, data: { status: 'SUSPENDED' } });
    await expect(wallet.approveAdjustment(approver.id, pendingStudent.id)).rejects.toThrow('REQUESTER_NO_LONGER_AUTHORIZED');
    await db.user.update({ where: { id: admin.id }, data: { status: 'ACTIVE' } });
    await wallet.approveAdjustment(approver.id, pendingStudent.id);
    expect((await wallet.getSummary(student.id, true)).availableMinor).toBe('1000');
  });

  it('expires unconfirmed previews and refuses immutable snapshot edits at the database boundary', async () => {
    const [admin, student] = await Promise.all([user('ADMIN'), user()]);
    const preview = await draft(admin.id, [student.id]);
    await expect(db.studentWalletGrant.update({ where: { id: preview.id }, data: { amountMinor: 2n, totalMinor: 2n } })).rejects.toThrow();
    await expect(db.studentWalletGrantRecipient.updateMany({ where: { grantId: preview.id }, data: { fullName: 'Altered snapshot' } })).rejects.toThrow();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.now() + 16 * 60_000));
    try { await expect(grants.request(admin.id, preview.id, randomUUID())).rejects.toThrow('GRANT_EXPIRED'); }
    finally { vi.useRealTimers(); }
  });
});
