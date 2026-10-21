import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { KNOWLEDGE_REPOSITORY, type IKnowledgeRepository } from '../src/modules/knowledge/knowledge.repository';
import { KnowledgeService } from '../src/modules/knowledge/knowledge.service';

/**
 * Support knowledge base on a real application and a real PostgreSQL.
 *
 * What only a database can prove: the `(key, locale)` unique constraint, the single-published-revision
 * pointer, race-safe state transitions, version numbering under concurrency, and the foreign-key
 * behaviour of the additive migration (revisions cascade, audit events survive).
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('قاعدة المعرفة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let adminA: string;
  let adminB: string;
  let studentToken: string;

  const mkToken = async (email: string, password: string, role: 'ADMIN' | null) => {
    const codes = await captureOtpCodes(app);
    const registered = await registerAndVerify(http, codes, { fullName: 'اختبار المعرفة', email, password });
    if (!role) return registered;
    await prisma.user.update({ where: { email }, data: { role } });
    // The token carries the role at issue time, so log in again after the promotion.
    const login = await http().post('/api/auth/login').send({ email, password });
    return unwrap<{ accessToken: string }>(login.body).accessToken;
  };
  const api = (token: string) => ({
    get: (url: string) => http().get(`/api/admin/knowledge${url}`).set({ Authorization: `Bearer ${token}` }),
    post: (url: string, body: object = {}) =>
      http().post(`/api/admin/knowledge${url}`).set({ Authorization: `Bearer ${token}` }).send(body),
  });
  const draft = (over: Record<string, unknown> = {}) => ({
    key: 'refund_policy',
    locale: 'ar',
    category: 'POLICY_FINANCIAL',
    title: 'سياسة الاسترجاع',
    body: 'ثلاثة أيام من تاريخ الشراء.',
    sourceUrl: 'https://etra.sa/refund-policy',
    ...over,
  });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    adminA = await mkToken('kb-admin-a@ops.test', 'KbAdminPass123', 'ADMIN');
    adminB = await mkToken('kb-admin-b@ops.test', 'KbAdminPass123', 'ADMIN');
    studentToken = await mkToken('kb-student@ops.test', 'KbStudentPass123', null);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  it('enforces (key, locale) uniqueness in PostgreSQL while allowing the same key in other locales', async () => {
    const identity = { key: 'unique_probe', category: 'FAQ' as const, sensitivity: 'PUBLIC_INFO' as const };
    await prisma.knowledgeEntry.create({ data: { ...identity, locale: 'ar' } });
    await prisma.knowledgeEntry.create({ data: { ...identity, locale: 'en' } });
    await expect(prisma.knowledgeEntry.create({ data: { ...identity, locale: 'ar' } })).rejects.toMatchObject({
      code: 'P2002',
    });
    expect(await prisma.knowledgeEntry.count({ where: { key: 'unique_probe' } })).toBe(2);
  });

  it('denies students and anonymous callers on every knowledge route', async () => {
    // The global throttler counts rejected requests too, so the rate-limited routes (/import, /sync) are
    // probed once here and once by their own tests below; anonymous access is probed on the open-limit routes.
    const routes: Array<['get' | 'post', string, boolean]> = [
      ['get', '/entries', true],
      ['get', '/audit', true],
      ['post', '/drafts', true],
      ['post', '/import', false],
      ['post', '/sync', false],
    ];
    for (const [method, url, probeAnonymous] of routes) {
      const path = `/api/admin/knowledge${url}`;
      const student = await http()[method](path).set({ Authorization: `Bearer ${studentToken}` }).send({});
      expect(student.status, `student ${method} ${url}`).toBe(403);
      if (probeAnonymous) {
        const anonymous = await http()[method](path).send({});
        expect(anonymous.status, `anonymous ${method} ${url}`).toBe(401);
      }
    }
  });

  it('runs the full review workflow with maker-checker and a single published revision', async () => {
    const a = api(adminA);
    const b = api(adminB);
    const first = unwrap<{ revisionId: string; entryId: string }>((await a.post('/drafts', draft({ key: 'flow_policy' }))).body);
    await a.post(`/revisions/${first.revisionId}/submit`).expect(201);
    expect((await a.post(`/revisions/${first.revisionId}/approve`, { confirmedAgainstSource: true })).status).toBe(403);
    expect((await b.post(`/revisions/${first.revisionId}/approve`, {})).status).toBe(409);
    await b.post(`/revisions/${first.revisionId}/approve`, { confirmedAgainstSource: true }).expect(201);
    await b.post(`/revisions/${first.revisionId}/publish`).expect(201);

    const second = unwrap<{ revisionId: string }>(
      (await a.post('/drafts', draft({ key: 'flow_policy', body: 'سبعة أيام من تاريخ الشراء.' }))).body,
    );
    await a.post(`/revisions/${second.revisionId}/submit`).expect(201);
    await b.post(`/revisions/${second.revisionId}/approve`, { confirmedAgainstSource: true }).expect(201);
    await b.post(`/revisions/${second.revisionId}/publish`).expect(201);

    const rows = await prisma.knowledgeRevision.findMany({ where: { entryId: first.entryId }, orderBy: { version: 'asc' } });
    expect(rows.map((r) => `${r.version}:${r.status}`)).toEqual(['1:SUPERSEDED', '2:PUBLISHED']);
    const entry = await prisma.knowledgeEntry.findUniqueOrThrow({ where: { id: first.entryId } });
    expect(entry.publishedRevisionId).toBe(second.revisionId);

    const answer = unwrap<{ status: string; version: number; body: string }>(
      (await a.get('/answerable?key=flow_policy&locale=ar')).body,
    );
    expect(answer).toMatchObject({ status: 'ok', version: 2, body: 'سبعة أيام من تاريخ الشراء.' });

    await b.post(`/entries/${first.entryId}/archive`).expect(201);
    expect(unwrap<{ status: string }>((await a.get('/answerable?key=flow_policy&locale=ar')).body).status).toBe('missing');
  });

  it('applies a concurrent approval and a concurrent publication exactly once', async () => {
    const a = api(adminA);
    const b = api(adminB);
    const { revisionId } = unwrap<{ revisionId: string }>((await a.post('/drafts', draft({ key: 'race_policy' }))).body);
    await a.post(`/revisions/${revisionId}/submit`).expect(201);

    const approvals = await Promise.all([1, 2, 3].map(() => b.post(`/revisions/${revisionId}/approve`, { confirmedAgainstSource: true })));
    expect(approvals.map((r) => r.status).sort()).toEqual([201, 409, 409]);

    const publications = await Promise.all([1, 2, 3].map(() => b.post(`/revisions/${revisionId}/publish`)));
    expect(publications.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await prisma.knowledgeRevision.count({ where: { id: revisionId, status: 'PUBLISHED' } })).toBe(1);
  });

  it('allocates unique, gap-free version numbers when many writers hit a brand-new (key, locale) at once', async () => {
    // Service layer on purpose: the HTTP route is rate-limited, and this test is about the database race.
    // Regression: before the per-entry row lock, 8 parallel writers lost most writes to the unique index.
    const knowledge = app.get(KnowledgeService);
    const writers = Array.from({ length: 12 }, (_, n) => n + 1);
    const results = await Promise.allSettled(
      writers.map((n) =>
        knowledge.ingest(
          {
            key: 'burst_policy',
            locale: 'ar',
            category: 'POLICY_LEGAL',
            title: 'سياسة',
            body: `النص رقم ${n} يختلف عن غيره تماماً`,
            sourceUrl: 'https://etra.sa/terms',
          },
          'REPOSITORY_EXTRACT',
          { id: null },
        ),
      ),
    );
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    const entries = await prisma.knowledgeEntry.findMany({ where: { key: 'burst_policy' } });
    expect(entries).toHaveLength(1);
    const versions = (await prisma.knowledgeRevision.findMany({ where: { entryId: entries[0]!.id }, select: { version: true } }))
      .map((r) => r.version)
      .sort((a, b) => a - b);
    expect(versions).toEqual(writers);
  });

  it('keeps exactly one PUBLISHED revision per entry even if two approved revisions are published at the same instant', async () => {
    // Repository level on purpose: the service never leaves two APPROVED revisions side by side, so this
    // proves the storage guarantee on its own, independent of the service rules above it.
    const repo = app.get<IKnowledgeRepository>(KNOWLEDGE_REPOSITORY);
    const entry = await prisma.knowledgeEntry.create({
      data: { key: 'publish_race', locale: 'ar', category: 'FAQ', sensitivity: 'PUBLIC_INFO' },
    });
    const base = { entryId: entry.id, sourceKind: 'MANUAL' as const, status: 'APPROVED' as const, lastVerifiedAt: new Date(), contentFlags: [] };
    const r1 = await prisma.knowledgeRevision.create({ data: { ...base, version: 1, title: 'a', body: 'نص أول', contentHash: 'h1' } });
    const r2 = await prisma.knowledgeRevision.create({ data: { ...base, version: 2, title: 'b', body: 'نص ثان', contentHash: 'h2' } });

    const outcomes = await Promise.allSettled([
      repo.publish(entry.id, r1.id, new Date()),
      repo.publish(entry.id, r2.id, new Date()),
    ]);
    expect(outcomes.every((o) => o.status === 'fulfilled')).toBe(true);
    const rows = await prisma.knowledgeRevision.findMany({ where: { entryId: entry.id }, orderBy: { version: 'asc' } });
    expect(rows.filter((r) => r.status === 'PUBLISHED')).toHaveLength(1);
    expect(rows.filter((r) => r.status === 'SUPERSEDED')).toHaveLength(1);
    const after = await prisma.knowledgeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after.publishedRevisionId).toBe(rows.find((r) => r.status === 'PUBLISHED')!.id);
  });

  it('imports only DRAFTs, records the importing admin in the audit trail, and keeps audit events when an entry is deleted', async () => {
    const a = api(adminA);
    await a
      .post('/import', {
        schema: 'etra-public-content/1',
        pages: [{ key: 'cascade_probe', locale: 'ar', category: 'COMPANY', title: 'عن إترا', text: 'منصة سعودية للتعلم التقني.', sourceUrl: 'https://etra.sa/about' }],
      })
      .expect(201);
    const entry = await prisma.knowledgeEntry.findUniqueOrThrow({ where: { key_locale: { key: 'cascade_probe', locale: 'ar' } } });
    const revision = await prisma.knowledgeRevision.findFirstOrThrow({ where: { entryId: entry.id } });
    const importer = await prisma.user.findUniqueOrThrow({ where: { email: 'kb-admin-a@ops.test' }, select: { id: true } });
    expect(revision).toMatchObject({ status: 'DRAFT', sourceKind: 'REPOSITORY_EXTRACT', authorId: importer.id });
    expect(revision.contentFlags).toContain('live_source_unverified');
    expect(revision.lastVerifiedAt).toBeNull();
    const eventsBefore = await prisma.knowledgeAuditEvent.findMany({ where: { entryId: entry.id } });
    expect(eventsBefore).toHaveLength(1);
    expect(eventsBefore[0]!.actorId).not.toBeNull();

    await prisma.knowledgeEntry.delete({ where: { id: entry.id } });
    expect(await prisma.knowledgeRevision.count({ where: { entryId: entry.id } })).toBe(0);
    const surviving = await prisma.knowledgeAuditEvent.findMany({ where: { id: eventsBefore[0]!.id } });
    expect(surviving).toHaveLength(1);
    expect(surviving[0]!.entryId).toBeNull();
  });

  it('keeps imported policy text unusable until a different admin names the unverified-source flag and confirms it against the public page', async () => {
    const a = api(adminA);
    const b = api(adminB);
    const imported = await a.post('/import', {
      schema: 'etra-public-content/1',
      pages: [
        { key: 'import_gate_policy', locale: 'ar', category: 'POLICY_FINANCIAL', title: 'سياسة الاسترجاع', text: 'ثلاثة أيام من تاريخ الشراء.', sourceUrl: 'https://etra.sa/refund-policy' },
      ],
    });
    expect(imported.status).toBe(201);
    const { revisionId } = unwrap<{ results: Array<{ revisionId: string }> }>(imported.body).results[0]!;
    const ask = async () => unwrap<{ status: string; lastVerifiedAt?: string }>((await a.get('/answerable?key=import_gate_policy&locale=ar')).body);

    expect((await ask()).status).toBe('missing');
    await a.post(`/revisions/${revisionId}/submit`).expect(201);
    const confirm = { acknowledgedFlags: ['live_source_unverified'], confirmedAgainstSource: true };
    expect((await a.post(`/revisions/${revisionId}/approve`, confirm)).status).toBe(403);
    expect((await b.post(`/revisions/${revisionId}/approve`, { confirmedAgainstSource: true })).status).toBe(409);
    expect((await ask()).status).toBe('missing');

    await b.post(`/revisions/${revisionId}/approve`, confirm).expect(201);
    expect((await ask()).status).toBe('missing'); // approved is not published
    const stored = await prisma.knowledgeRevision.findUniqueOrThrow({ where: { id: revisionId } });
    expect(stored.approvedById).not.toBeNull();
    expect(stored.approvedById).not.toBe(stored.authorId);
    expect(stored.lastVerifiedAt.getTime()).toBeGreaterThan(Date.now() - 60_000); // the reviewer's confirmation, not the import

    await b.post(`/revisions/${revisionId}/publish`).expect(201);
    expect(await ask()).toMatchObject({ status: 'ok' });
  });

  it('keeps the audit trail append-only inside PostgreSQL: no UPDATE or DELETE of an event succeeds, whoever issues it', async () => {
    const event = await prisma.knowledgeAuditEvent.create({ data: { action: 'SYNC_SKIPPED', detail: { probe: true } } });
    await expect(prisma.knowledgeAuditEvent.update({ where: { id: event.id }, data: { action: 'APPROVED' } })).rejects.toThrow(/append-only/);
    await expect(prisma.knowledgeAuditEvent.update({ where: { id: event.id }, data: { detail: {} } })).rejects.toThrow(/append-only/);
    await expect(prisma.knowledgeAuditEvent.delete({ where: { id: event.id } })).rejects.toThrow(/append-only/);
    await expect(prisma.knowledgeAuditEvent.deleteMany({ where: { id: event.id } })).rejects.toThrow(/append-only/);
    const stored = await prisma.knowledgeAuditEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(stored).toMatchObject({ action: 'SYNC_SKIPPED', detail: { probe: true } });
  });

  it('does not let a newer imported draft discard an approved, unpublished revision; publication names the exact revision', async () => {
    const a = api(adminA);
    const b = api(adminB);
    const created = unwrap<{ revisionId: string; entryId: string }>(
      (await a.post('/drafts', draft({ key: 'preserve_policy', category: 'FAQ', sourceUrl: undefined }))).body,
    );
    await a.post(`/revisions/${created.revisionId}/submit`).expect(201);
    await b.post(`/revisions/${created.revisionId}/approve`, {}).expect(201);
    const approved = await prisma.knowledgeRevision.findUniqueOrThrow({ where: { id: created.revisionId } });
    expect(approved).toMatchObject({ status: 'APPROVED' });
    expect(approved.approvedById).not.toBeNull();

    // A newer text arrives from the repository extractor.
    const imported = await a.post('/import', {
      schema: 'etra-public-content/1',
      pages: [{ key: 'preserve_policy', locale: 'ar', category: 'FAQ', title: 'سؤال', text: 'نص أحدث قادم من المصدر.', sourceUrl: 'https://etra.sa/about' }],
    });
    expect(imported.status).toBe(201);
    const newerId = unwrap<{ results: Array<{ revisionId: string }> }>(imported.body).results[0]!.revisionId;

    // Nothing was discarded or published: the approval is exactly as it was, the newer text is an independent DRAFT.
    const unchanged = await prisma.knowledgeRevision.findUniqueOrThrow({ where: { id: created.revisionId } });
    expect(unchanged).toEqual(approved);
    expect((await prisma.knowledgeRevision.findUniqueOrThrow({ where: { id: newerId } })).status).toBe('DRAFT');
    expect(await prisma.knowledgeRevision.count({ where: { entryId: created.entryId, status: 'PUBLISHED' } })).toBe(0);

    // The approved revision is published by id; the draft stays a draft; exactly one revision is published.
    await b.post(`/revisions/${created.revisionId}/publish`).expect(201);
    const rows = await prisma.knowledgeRevision.findMany({ where: { entryId: created.entryId }, orderBy: { version: 'asc' } });
    expect(rows.map((r) => `${r.version}:${r.status}`)).toEqual(['1:PUBLISHED', '2:DRAFT']);
    const entry = await prisma.knowledgeEntry.findUniqueOrThrow({ where: { id: created.entryId } });
    expect(entry.publishedRevisionId).toBe(created.revisionId);
    expect(entry.divergedAt).not.toBeNull(); // a newer source text exists, so the published text is flagged as pending change
    expect(unwrap<{ status: string; pendingChange: boolean }>((await a.get('/answerable?key=preserve_policy&locale=ar')).body)).toMatchObject({
      status: 'ok',
      pendingChange: true,
    });

    // Withdrawal is an explicit, audited decision by an admin; the approval record stays on the row.
    const second = unwrap<{ revisionId: string }>((await a.post('/drafts', draft({ key: 'withdraw_policy', category: 'FAQ', sourceUrl: undefined }))).body);
    await a.post(`/revisions/${second.revisionId}/submit`).expect(201);
    await b.post(`/revisions/${second.revisionId}/approve`, {}).expect(201);
    await b.post(`/revisions/${second.revisionId}/reject`, { reason: 'تبيّن أن النص غير دقيق' }).expect(201);
    const withdrawn = await prisma.knowledgeRevision.findUniqueOrThrow({ where: { id: second.revisionId } });
    expect(withdrawn.status).toBe('REJECTED');
    expect(withdrawn.approvedById).not.toBeNull();
    const event = await prisma.knowledgeAuditEvent.findFirstOrThrow({ where: { revisionId: second.revisionId, action: 'REJECTED' } });
    expect(event.actorId).not.toBeNull();
    expect(JSON.stringify(event.detail)).toContain('تبيّن');
  });

  it('runs a sync with the platform fetch stubbed: only allowlisted public URLs, no private data, loading shell skipped', async () => {
    const calls: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      calls.push(String(input));
      return new Response('<html><head><title>x</title></head><body>جاري تحميل إترا...</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });
    const response = await api(adminA).post('/sync');
    expect(response.status).toBe(201);
    const results = unwrap<Array<{ result: string }>>(response.body);
    expect(results.map((r) => r.result)).toEqual(['unrenderable_shell', 'unrenderable_shell', 'unrenderable_shell', 'unrenderable_shell', 'unrenderable_shell']);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((url) => /^https:\/\/etra\.sa\/(kb\/public-content\.json|privacy|terms|refund-policy|about)$/.test(url))).toBe(true);
    spy.mockRestore();
    expect(await prisma.knowledgeAuditEvent.count({ where: { action: 'SYNC_SKIPPED' } })).toBeGreaterThanOrEqual(5);
  });
});
