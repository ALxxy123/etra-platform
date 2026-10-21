import 'reflect-metadata';
import { CONTACT } from '@etra/constants';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import type { FetchLike } from './knowledge-source';
import { KNOWLEDGE_FETCH, KnowledgeSyncService } from './knowledge-sync.service';
import { KnowledgeController } from './knowledge.controller';
import { InMemoryKnowledgeRepository } from './knowledge.in-memory.repository';
import { KNOWLEDGE_REPOSITORY } from './knowledge.repository';
import { KnowledgeService } from './knowledge.service';

// Composes only the HTTP/auth/validation boundary, with the production guard order. AppModule would
// start the database, queues and external integrations.
describe('Knowledge base HTTP boundary (isolated, in-memory storage, mocked network)', () => {
  let app: INestApplication;
  let repo: InMemoryKnowledgeRepository;
  let fetchCalls: string[];
  let globalFetch: ReturnType<typeof vi.spyOn>;
  const secret = 'isolated-knowledge-controller-test-secret';
  const jwt = new JwtService({ secret });
  const users = new Map<string, Record<string, unknown>>();

  const ADMIN_A = '10000000-0000-4000-8000-00000000000a';
  const ADMIN_B = '10000000-0000-4000-8000-00000000000b';

  const token = (role: string, id: string) => {
    users.set(id, { id, email: `${id}@example.test`, fullName: 'Tester', role, status: 'ACTIVE', sessionVersion: 0 });
    return jwt.sign({ sub: id, role, sessionVersion: 0 }, { expiresIn: '5m' });
  };
  const as = (bearer: string | undefined) => ({
    get: (url: string) => withAuth(request(app.getHttpServer()).get(`/api/admin/knowledge${url}`), bearer),
    post: (url: string, body: unknown = {}) =>
      withAuth(request(app.getHttpServer()).post(`/api/admin/knowledge${url}`), bearer).send(body as object),
  });
  function withAuth<T extends request.Test>(req: T, bearer: string | undefined): T {
    if (bearer) req.set('Authorization', `Bearer ${bearer}`);
    return req;
  }

  const draftBody = {
    key: 'refund_policy',
    locale: 'ar',
    category: 'POLICY_FINANCIAL',
    title: 'سياسة الاسترجاع',
    body: 'ثلاثة أيام من تاريخ الشراء.',
    sourceUrl: 'https://etra.sa/refund-policy',
  };

  beforeEach(async () => {
    users.clear();
    repo = new InMemoryKnowledgeRepository();
    fetchCalls = [];
    // The platform fetch must never be used by these tests; the synchronizer gets an injected fake.
    globalFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('real network access is forbidden in this test');
    });
    const fakeFetch: FetchLike = async (url) => {
      fetchCalls.push(url);
      return new Response('<html><head><title>x</title></head><body>جاري تحميل إترا...</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };
    const config = new ConfigService({ JWT_ACCESS_SECRET: secret });
    const module = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
      ],
      controllers: [KnowledgeController],
      providers: [
        KnowledgeService,
        KnowledgeSyncService,
        { provide: KNOWLEDGE_REPOSITORY, useValue: repo },
        { provide: KNOWLEDGE_FETCH, useValue: fakeFetch },
        { provide: ConfigService, useValue: config },
        {
          provide: JwtStrategy,
          useFactory: () =>
            new JwtStrategy(config, {
              user: {
                findFirst: vi.fn(async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null),
              },
            } as never),
        },
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
  });

  describe('access control', () => {
    const routes: Array<['get' | 'post', string]> = [
      ['get', '/entries'],
      ['get', '/answerable?key=refund_policy&locale=ar'],
      ['get', '/audit'],
      ['post', '/drafts'],
      ['post', '/revisions/20000000-0000-4000-8000-000000000001/approve'],
      ['post', '/revisions/20000000-0000-4000-8000-000000000001/publish'],
      ['post', '/entries/20000000-0000-4000-8000-000000000001/archive'],
      ['post', '/import'],
      ['post', '/sync'],
    ];

    it.each(routes)('%s %s rejects absent or invalid credentials with 401', async (method, url) => {
      expect((await as(undefined)[method](url)).status).toBe(401);
      expect((await as('invalid-token')[method](url)).status).toBe(401);
    });

    for (const role of ['STUDENT', 'MENTOR', 'FINANCE', 'AMBASSADOR']) {
      it.each(routes)(`${role}: %s %s is forbidden (403)`, async (method, url) => {
        expect((await as(token(role, `30000000-0000-4000-8000-0000000000${role.length}`))[method](url)).status).toBe(403);
      });
    }

    it('uses the stored role, not a stale admin claim in a signed token', async () => {
      users.set(ADMIN_A, { id: ADMIN_A, email: 'a@example.test', fullName: 'X', role: 'STUDENT', status: 'ACTIVE', sessionVersion: 0 });
      const stale = jwt.sign({ sub: ADMIN_A, role: 'ADMIN', sessionVersion: 0 }, { expiresIn: '5m' });
      expect((await as(stale).get('/entries')).status).toBe(403);
    });

    it('exposes no public or student-facing route at all', async () => {
      const controller = readFileSync(path.join(__dirname, 'knowledge.controller.ts'), 'utf8');
      expect(controller).toContain('@Roles(ROLES.ADMIN)');
      expect(controller).not.toMatch(/@Public\(/);
      expect((await request(app.getHttpServer()).get('/api/knowledge/entries')).status).toBe(404);
    });
  });

  describe('workflow over HTTP', () => {
    it('runs draft → submit → approve → publish with maker-checker enforced from the token identity', async () => {
      const a = as(token('ADMIN', ADMIN_A));
      const b = as(token('ADMIN', ADMIN_B));

      const created = await a.post('/drafts', draftBody);
      expect(created.status).toBe(201);
      const revisionId = created.body.revisionId as string;

      expect((await a.post(`/revisions/${revisionId}/submit`)).status).toBe(201);
      // The author cannot approve their own text.
      const selfApproval = await a.post(`/revisions/${revisionId}/approve`, { confirmedAgainstSource: true });
      expect(selfApproval.status).toBe(403);
      // A second admin must confirm the source for financial/legal text.
      expect((await b.post(`/revisions/${revisionId}/approve`, {})).status).toBe(409);
      expect((await b.post(`/revisions/${revisionId}/approve`, { confirmedAgainstSource: true })).status).toBe(201);
      expect((await b.post(`/revisions/${revisionId}/publish`)).status).toBe(201);

      const answer = await a.get('/answerable?key=refund_policy&locale=ar');
      expect(answer.status).toBe(200);
      expect(answer.body).toMatchObject({ status: 'ok', version: 1, sourceUrl: 'https://etra.sa/refund-policy' });

      const audit = await a.get('/audit');
      expect(audit.body.map((e: { action: string }) => e.action).reverse()).toEqual([
        'DRAFT_CREATED',
        'SUBMITTED',
        'APPROVED',
        'PUBLISHED',
      ]);
    });

    it('lists entries and filters by locale and published state', async () => {
      const a = as(token('ADMIN', ADMIN_A));
      await a.post('/drafts', draftBody);
      await a.post('/drafts', { ...draftBody, locale: 'en', title: 'Refund policy', body: 'Three days.' });
      expect((await a.get('/entries')).body).toHaveLength(2);
      expect((await a.get('/entries?locale=en')).body).toHaveLength(1);
      expect((await a.get('/entries?published=true')).body).toHaveLength(0);
    });
  });

  describe('input validation', () => {
    const admin = () => as(token('ADMIN', ADMIN_A));

    it.each([
      ['unknown property', { ...draftBody, role: 'ADMIN' }],
      ['bad key', { ...draftBody, key: 'Refund Policy' }],
      ['unsupported locale', { ...draftBody, locale: 'fr' }],
      ['unknown category', { ...draftBody, category: 'SECRETS' }],
      ['empty title', { ...draftBody, title: '  ' }],
      ['oversized body', { ...draftBody, body: 'x'.repeat(20_001) }],
      ['source outside etra.sa', { ...draftBody, sourceUrl: 'https://evil.example/refund' }],
      ['source on a private area', { ...draftBody, sourceUrl: 'https://etra.sa/student/invoices' }],
      ['source over http', { ...draftBody, sourceUrl: 'http://etra.sa/privacy' }],
    ])('rejects a draft with %s (400) and stores nothing', async (_name, body) => {
      expect((await admin().post('/drafts', body)).status).toBe(400);
      expect(repo.revisions.size).toBe(0);
    });

    it('rejects malformed ids and unknown acknowledgement flags', async () => {
      expect((await admin().post('/revisions/not-a-uuid/submit')).status).toBe(400);
      expect(
        (await admin().post('/revisions/20000000-0000-4000-8000-000000000001/approve', { acknowledgedFlags: ['made_up'] })).status,
      ).toBe(400);
    });

    it('refuses credential-looking text outright', async () => {
      const response = await admin().post('/drafts', { ...draftBody, body: 'key sk-or-v1-abcdef' });
      expect(response.status).toBe(400);
      expect(repo.entries.size).toBe(0);
    });
  });

  describe('import and sync', () => {
    const admin = () => as(token('ADMIN', ADMIN_A));
    const extracted = (over: Record<string, unknown> = {}) => ({
      schema: 'etra-public-content/1',
      contact: { email: CONTACT.email },
      pages: [
        {
          key: 'terms_and_conditions',
          locale: 'ar',
          category: 'POLICY_LEGAL',
          title: 'الشروط والأحكام',
          text: 'تنظّم هذه الشروط علاقتك بالمنصة.',
          sourceUrl: 'https://etra.sa/terms',
          sourceFile: 'apps/web/prototype/pages/legalScreens.tsx',
          contentHash: 'ignored-extra-field',
          ...over,
        },
      ],
    });

    it('imports extractor output as DRAFT revisions only, authored by and audited under the importing admin', async () => {
      const response = await admin().post('/import', extracted());
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ imported: 1 });
      const revision = [...repo.revisions.values()][0]!;
      expect(revision).toMatchObject({ status: 'DRAFT', sourceKind: 'REPOSITORY_EXTRACT', authorId: ADMIN_A });
      expect(revision.contentFlags).toContain('live_source_unverified');
      expect(revision.lastVerifiedAt).toBeNull();
      expect(repo.audit[0]!.actorId).toBe(ADMIN_A);
      expect([...repo.entries.values()][0]!.publishedRevisionId).toBeNull();
    });

    it('does not let the importing admin approve the import; a different admin must name the flag and confirm the source', async () => {
      const importer = admin();
      const reviewer = as(token('ADMIN', ADMIN_B));
      const { results } = (await importer.post('/import', extracted())).body as { results: Array<{ revisionId: string }> };
      const id = results[0]!.revisionId;
      await importer.post(`/revisions/${id}/submit`).expect(201);
      const confirm = { acknowledgedFlags: ['live_source_unverified'], confirmedAgainstSource: true };
      expect((await importer.post(`/revisions/${id}/approve`, confirm)).status).toBe(403);
      // The reviewer must still name the provenance flag and confirm against the public page.
      expect((await reviewer.post(`/revisions/${id}/approve`, { confirmedAgainstSource: true })).status).toBe(409);
      expect((await reviewer.post(`/revisions/${id}/approve`, { acknowledgedFlags: ['live_source_unverified'] })).status).toBe(409);
      expect((await reviewer.post(`/revisions/${id}/approve`, confirm)).status).toBe(201);
      expect((await reviewer.post(`/revisions/${id}/publish`)).status).toBe(201);
      const answer = await reviewer.get('/answerable?key=terms_and_conditions&locale=ar');
      expect(answer.body).toMatchObject({ status: 'ok', sourceKind: 'REPOSITORY_EXTRACT' });
    });

    it('refuses an import whose provenance link is outside the allowlist', async () => {
      expect((await admin().post('/import', extracted({ sourceUrl: 'https://evil.example/terms' }))).status).toBe(400);
      expect(repo.revisions.size).toBe(0);
    });

    it('runs a sync through the injected fetch only, and reports the loading shell honestly', async () => {
      const response = await admin().post('/sync');
      expect(response.status).toBe(201);
      expect(response.body[0]).toMatchObject({ url: 'https://etra.sa/kb/public-content.json' });
      expect(fetchCalls.every((url) => url.startsWith('https://etra.sa/'))).toBe(true);
      expect(globalFetch).not.toHaveBeenCalled();
      expect(repo.revisions.size).toBe(0);
    });
  });

  describe('the knowledge base is isolated from AI and outbound messaging', () => {
    it('imports nothing from the AI, notifications, mail or queue modules and never names the model provider', () => {
      const sources = readdirSync(__dirname)
        .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
        .map((file) => readFileSync(path.join(__dirname, file), 'utf8'))
        .join('\n');
      // `WHATSAPP_URL` (the official link, used only to recognise it in content checks) is a constant, not a channel.
      expect(sources).not.toMatch(/from ['"][^'"]*(ai-support|notifications|\/mail\/|queues)[^'"]*['"]/);
      expect(sources).not.toMatch(/openrouter|LlmClient|MessagingService|MessageChannel|nodemailer/i);
    });

    it('performs zero outbound requests for every read/review/publish operation (only sync may fetch, via injection)', async () => {
      const a = as(token('ADMIN', ADMIN_A));
      const b = as(token('ADMIN', ADMIN_B));
      const created = await a.post('/drafts', draftBody);
      const id = created.body.revisionId as string;
      await a.post(`/revisions/${id}/submit`);
      await b.post(`/revisions/${id}/approve`, { confirmedAgainstSource: true });
      await b.post(`/revisions/${id}/publish`);
      await a.get('/entries');
      await a.get('/answerable?key=refund_policy&locale=ar');
      await a.get('/audit');
      expect(globalFetch).not.toHaveBeenCalled();
      expect(fetchCalls).toEqual([]);
    });
  });
});
