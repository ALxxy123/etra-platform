import type { INestApplication } from '@nestjs/common';
import * as argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { AuthService, isOtpChallenge } from '../src/modules/auth/auth.service';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('authentication token race regressions', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let auth: AuthService;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    auth = app.get(AuthService);
    await captureOtpCodes(app);
  }, 180_000);

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  async function user(email: string) {
    return prisma.user.create({ data: {
      email, fullName: 'Auth regression user', status: 'ACTIVE',
      passwordHash: await argon2.hash('OriginalPassword123!'),
      emailVerifiedAt: new Date(), loginOtpExemptAt: new Date(),
    } });
  }

  it('changes a password once under concurrent reset and invalidates old access/refresh tokens', async () => {
    const account = await user('reset-race@auth.test');
    const session = await auth.login({ email: account.email, password: 'OriginalPassword123!' });
    if (isOtpChallenge(session)) throw new Error('Expected exempt login');
    await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${session.accessToken}`).expect(200);
    const reset = await auth.requestPasswordReset(account.email, false);
    if (!reset) throw new Error('Expected reset token');

    // Let both reads complete before either request hashes or claims the token.
    const findUnique = prisma.passwordResetToken.findUnique.bind(prisma.passwordResetToken);
    let reads = 0;
    let release!: () => void;
    const bothRead = new Promise<void>(resolve => { release = resolve; });
    const readSpy = vi.spyOn(prisma.passwordResetToken, 'findUnique').mockImplementation(async args => {
      const record = await findUnique(args);
      if (++reads === 2) release();
      await bothRead;
      return record;
    });
    const passwords = ['ReplacementPassword123!', 'SecondPassword123!'];
    let responses: request.Response[];
    try {
      responses = await Promise.all(passwords.map(password => request(app.getHttpServer()).post('/api/auth/reset-password').send({ token: reset.token, password })));
    } finally {
      readSpy.mockRestore();
    }
    expect(responses.map(response => response.status).sort()).toEqual([200, 401]);
    const winner = responses.findIndex(response => response.status === 200);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: account.id } });
    expect(updated.sessionVersion).toBe(account.sessionVersion + 1);
    expect(await argon2.verify(updated.passwordHash!, passwords[winner]!)).toBe(true);
    expect(await prisma.refreshToken.count({ where: { userId: account.id, revokedAt: null } })).toBe(0);
    await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${session.accessToken}`).expect(401);
    await expect(auth.refresh(session.refreshToken)).rejects.toThrow();
  });

  it('grants only one session when the same valid OTP is submitted concurrently', async () => {
    const account = await user('otp-race@auth.test');
    await prisma.emailOtp.create({ data: {
      userId: account.id, purpose: 'LOGIN', codeHash: await argon2.hash('123456'),
      expiresAt: new Date(Date.now() + 60_000),
    } });
    const responses = await Promise.all([1, 2].map(() => request(app.getHttpServer()).post('/api/auth/verify-otp').send({ email: account.email, purpose: 'LOGIN', code: '123456' })));
    expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
    expect(await prisma.refreshToken.count({ where: { userId: account.id, revokedAt: null } })).toBe(1);
  });
});
