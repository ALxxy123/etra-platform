import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';

const suite = hasTestDatabase ? describe : describe.skip;
const seedSql = readFileSync(new URL('../prisma/migrations/20261031000000_guidance_software_engineering_domain/migration.sql', import.meta.url), 'utf8');

suite('owner-requested software engineering taxonomy (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: { id: string; token: string };
  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    ({ app, prisma } = await createTestApp());
    admin = await seededAccount(app, prisma, 'domain-default-admin@guidance.test', 'ADMIN');
    await setGuidanceEnabled(() => request(app.getHttpServer()), admin.token, true);
  }, 300_000);
  afterAll(async () => { await app?.close(); });

  it('adds the editable domain once and lets admin create a private preparation track under it', async () => {
    const domains = unwrap<Array<{ id: string; slug: string; name: string }>>((await auth(request(app.getHttpServer()).get('/api/guidance/admin/domains'), admin.token).expect(200)).body);
    const engineering = domains.filter(domain => domain.slug === 'software-engineering');
    expect(engineering).toHaveLength(1);
    expect(engineering[0]!.name).toBe('هندسة البرمجيات');
    const response = await auth(request(app.getHttpServer()).post('/api/guidance/admin/tracks'), admin.token)
      .send({ slug: 'domain-software-quality', title: 'جودة البرمجيات', family: 'PROGRAMMING', domainId: engineering[0]!.id }).expect(201);
    const { track } = unwrap<{ track: { id: string } }>(response.body);
    expect(await prisma.guidanceTrack.findUniqueOrThrow({ where: { id: track.id } })).toMatchObject({ domainId: engineering[0]!.id, launchState: 'PREPARATION', family: 'PROGRAMMING' });
    expect(await prisma.guidanceAccessGrant.count()).toBe(0);
    await request(app.getHttpServer()).get('/api/guidance/admin/domains').expect(401);
  });

  it('reapplying the data seed preserves existing edits and archived state', async () => {
    const archivedAt = new Date('2026-10-29T00:00:00Z');
    await prisma.guidanceDomain.update({ where: { slug: 'software-engineering' }, data: { name: 'هندسة البرمجيات والمنتجات', description: 'وصف اعتمدته الإدارة', archivedAt } });
    await prisma.$executeRawUnsafe(seedSql);
    await prisma.$executeRawUnsafe(seedSql);
    expect(await prisma.guidanceDomain.count({ where: { slug: 'software-engineering' } })).toBe(1);
    expect(await prisma.guidanceDomain.findUniqueOrThrow({ where: { slug: 'software-engineering' } })).toMatchObject({ name: 'هندسة البرمجيات والمنتجات', description: 'وصف اعتمدته الإدارة', archivedAt });
  });

  it('does not duplicate the same named domain when an administrator uses a different slug', async () => {
    await prisma.guidanceDomain.update({ where: { slug: 'software-engineering' }, data: { slug: 'existing-software-domain', name: 'هندسة البرمجيات' } });
    await prisma.$executeRawUnsafe(seedSql);
    expect(await prisma.guidanceDomain.count({ where: { name: 'هندسة البرمجيات' } })).toBe(1);
    expect(await prisma.guidanceDomain.findUnique({ where: { slug: 'software-engineering' } })).toBeNull();
  });
});
