import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GUIDANCE_LAB_POLICY } from '@etra/validators';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  TEST_DATABASE_URL,
  unwrap,
} from './e2e-setup';
import { auth, publishTrack, seededAccount, seededStudent, setGuidanceEnabled } from './guidance-e2e-helpers';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const sessions = [{ key: 'mentor.sessions.total', value: 2 }];
const workspace = [...sessions, { key: 'labs.workspace_access', value: 1 }];
type Checkout = { enrollmentId: string; paymentId: string; paymentUrl: string };
type Plans = {
  packages: { id: string; requiresLabPolicyAcceptance: boolean; entitlements: { key: string }[] }[];
  labPolicy: { version: string; title: string; paragraphs: string[] };
};

/** Real HTTP, auth, validation and SQL. Only the external payment provider is mocked. */
describeE2E('R1 lab checkout disclosure and sale capability (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: { id: string; token: string };
  let trackId: string;
  let workspacePackage: string;
  let legacyPackage: string;
  let providerLinks = 0;

  async function draftPackage(slug: string, tier: 'BASIC' | 'PRO' | 'ULTIMATE', entitlements: { key: string; value: number }[]) {
    const pkg = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/packages'), admin.token)
      .send({ slug, name: slug, tier }).expect(201)).body);
    const draft = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/packages/${pkg.id}/versions`), admin.token)
      .expect(201)).body);
    await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), admin.token)
      .send({ price: 349, durationWeeks: 4, summary: 'خطة ومراجعة وممارسة ضمن نطاق واضح', outcome: 'مشروع مصغر موثق', entitlements })
      .expect(200);
    return { packageId: pkg.id, versionId: draft.id };
  }

  const checkout = (token: string, packageId: string, extras: Record<string, unknown> = {}) =>
    auth(http().post('/api/guidance/enrollments/checkout'), token)
      .send({ packageId, trackId, checkoutKey: randomUUID(), ...extras });

  beforeAll(async () => {
    // This suite resets its schema: never allow an environment to point it at remote/live data.
    const target = new URL(TEST_DATABASE_URL!);
    if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(target.hostname) || target.pathname !== '/etra_test') {
      throw new Error('Checkout policy integration requires a local, dedicated etra_test database');
    }
    applyTestEnv();
    resetTestSchema();
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('/payment_links')) {
        providerLinks += 1;
        return Response.json({ id: `sp_policy_${providerLinks}`, url: `https://streampay.test/s/sp_policy_${providerLinks}` });
      }
      if (url.includes('/products')) return Response.json({ id: `prod_policy_${randomUUID()}` });
      return Response.json({});
    });
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'policy-admin@ops.test', 'ADMIN');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId } = await publishTrack(http, admin.token, 'policy-backend', ['policy-http', 'policy-sql']));
    const withWorkspace = await draftPackage('policy-workspace', 'PRO', workspace);
    workspacePackage = withWorkspace.packageId;
    await auth(http().post(`/api/guidance/admin/package-versions/${withWorkspace.versionId}/publish`), admin.token).expect(200);
    const withoutWorkspace = await draftPackage('policy-no-workspace', 'BASIC', sessions);
    legacyPackage = withoutWorkspace.packageId;
    await auth(http().post(`/api/guidance/admin/package-versions/${withoutWorkspace.versionId}/publish`), admin.token).expect(200);
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('serves the exact disclosure and requires current explicit acceptance before any hold, ledger or payment write', async () => {
    const plans = unwrap<Plans>((await http().get('/api/guidance/plans').expect(200)).body);
    expect(plans.labPolicy).toEqual(GUIDANCE_LAB_POLICY);
    expect(plans.packages.find((p) => p.id === workspacePackage)?.requiresLabPolicyAcceptance).toBe(true);
    expect(plans.packages.find((p) => p.id === legacyPackage)?.requiresLabPolicyAcceptance).toBe(false);
    const student = await seededStudent(app, prisma, 'policy-missing@test.test');
    const linksBefore = providerLinks;
    const paymentsBefore = await prisma.payment.count();
    await checkout(student.token, workspacePackage).expect(422);
    // A supplied obsolete version fails DTO validation (400); absent consent reaches the business guard (422).
    await checkout(student.token, workspacePackage, { labPolicyVersion: 'stale-policy' }).expect(400);
    expect(await prisma.guidanceEnrollment.count({ where: { userId: student.id } })).toBe(0);
    expect(await prisma.guidanceCreditLedger.count()).toBe(0);
    expect(await prisma.payment.count()).toBe(paymentsBefore);
    expect(providerLinks).toBe(linksBefore);
  });

  it('persists server text/version/time with the bought snapshot; invalid retries do not cancel the existing hold', async () => {
    const student = await seededStudent(app, prisma, 'policy-accepted@test.test');
    const key = randomUUID();
    const before = Date.now();
    const result = unwrap<Checkout>((await checkout(student.token, workspacePackage, {
      checkoutKey: key, labPolicyVersion: GUIDANCE_LAB_POLICY.version,
    }).expect(201)).body);
    const saved = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: result.enrollmentId } });
    const acceptance = saved.labPolicyAcceptance as { version: string; acceptedAt: string; text: string[] };
    expect(acceptance.version).toBe(GUIDANCE_LAB_POLICY.version);
    expect(acceptance.text).toEqual([...GUIDANCE_LAB_POLICY.paragraphs]);
    expect(Date.parse(acceptance.acceptedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(acceptance.acceptedAt)).toBeLessThanOrEqual(Date.now());
    expect(saved.entitlementSnapshot).toContainEqual({ key: 'labs.workspace_access', value: 1 });
    const linksBefore = providerLinks;
    await checkout(student.token, workspacePackage).expect(422);
    await checkout(student.token, workspacePackage, { checkoutKey: key, labPolicyVersion: GUIDANCE_LAB_POLICY.version }).expect(409);
    expect(providerLinks).toBe(linksBefore);
    const after = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: saved.id } });
    expect(after).toMatchObject({ status: 'PENDING_PAYMENT', labPolicyAcceptance: acceptance, cancelledAt: null });
    expect(await prisma.guidanceEnrollment.count({ where: { userId: student.id } })).toBe(1);

    // A later package revision cannot rewrite the student's signed-up terms or access snapshot.
    const next = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/packages/${workspacePackage}/versions`), admin.token)
      .expect(201)).body);
    await auth(http().put(`/api/guidance/admin/package-versions/${next.id}`), admin.token)
      .send({ price: 399, durationWeeks: 4, summary: 'نسخة لاحقة دون مساحة لابات إضافية', outcome: 'مشروع جديد', entitlements: sessions })
      .expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${next.id}/publish`), admin.token).expect(200);
    const unchanged = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: saved.id } });
    expect(unchanged.labPolicyAcceptance).toEqual(acceptance);
    expect(unchanged.entitlementSnapshot).toEqual(saved.entitlementSnapshot);
  });

  it('keeps a non-workspace offer compatible without fabricating acceptance', async () => {
    const student = await seededStudent(app, prisma, 'policy-legacy@test.test');
    const result = unwrap<Checkout>((await checkout(student.token, legacyPackage).expect(201)).body);
    const saved = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: result.enrollmentId } });
    expect(saved.labPolicyAcceptance).toBeNull();
    expect(saved.entitlementSnapshot).toEqual(sessions);
  });

  it('blocks publication, catalog display and direct checkout of unavailable Ultimate, career and metered-compute offers', async () => {
    const student = await seededStudent(app, prisma, 'policy-blocked@test.test');
    for (const [suffix, tier, entitlements] of [
      ['ultimate', 'ULTIMATE', workspace],
      ['compute', 'BASIC', [...sessions, { key: 'labs.credit_limit', value: 600 }]],
      ['career', 'PRO', [...sessions, { key: 'career.portfolio_review', value: 1 }]],
    ] as const) {
      const draft = await draftPackage(`policy-${suffix}`, tier, [...entitlements]);
      await auth(http().post(`/api/guidance/admin/package-versions/${draft.versionId}/publish`), admin.token).expect(422);
      // Simulate an already published historical record, rather than trusting the new publishing guard alone.
      await prisma.guidancePackageVersion.update({
        where: { id: draft.versionId }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: admin.id },
      });
      const plans = unwrap<Plans>((await http().get('/api/guidance/plans').expect(200)).body);
      expect(plans.packages.some((p) => p.id === draft.packageId)).toBe(false);
      await checkout(student.token, draft.packageId, { labPolicyVersion: GUIDANCE_LAB_POLICY.version }).expect(404);
    }
    expect(await prisma.guidanceEnrollment.count({ where: { userId: student.id } })).toBe(0);
  });
});
