import { BadRequestException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpService } from './otp.service';

vi.mock('argon2', () => ({ verify: vi.fn().mockResolvedValue(true) }));
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });

function setup() {
  const record = { id: 'otp-1', codeHash: 'hash', consumedAt: null as Date | null, expiresAt: new Date(Date.now() + 60_000), attempts: 0 };
  const emailOtp = {
    findFirst: vi.fn(async () => ({ ...record })),
    update: vi.fn(async ({ data }) => {
      if (data.attempts) record.attempts += 1;
      if (data.consumedAt) record.consumedAt = data.consumedAt;
    }),
    updateMany: vi.fn(async ({ where, data }) => {
      if (record.consumedAt || record.expiresAt <= where.expiresAt.gt || record.attempts >= where.attempts.lt) return { count: 0 };
      record.consumedAt = data.consumedAt;
      return { count: 1 };
    }),
  };
  const service = new OtpService({ emailOtp } as never, {} as never);
  return { service, emailOtp, record };
}

describe('OTP atomic consumption', () => {
  it('accepts a valid code only once when verification overlaps', async () => {
    const { service, record } = setup();
    const results = await Promise.allSettled([service.verify('u', 'LOGIN', '123456'), service.verify('u', 'LOGIN', '123456')]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: expect.any(BadRequestException) });
    expect(record.consumedAt).toBeInstanceOf(Date);
  });

  it('rejects a code which expires while Argon2 verifies it', async () => {
    vi.useFakeTimers();
    const { service, record } = setup();
    vi.mocked(argon2.verify).mockImplementationOnce(async () => { vi.setSystemTime(Date.now() + 60_000); return true; });
    await expect(service.verify('u', 'LOGIN', '123456')).rejects.toBeInstanceOf(BadRequestException);
    expect(record.consumedAt).toBeNull();
  });

  it('rejects an otherwise valid code after concurrent failed attempts exhausted its limit', async () => {
    const { service, record } = setup();
    vi.mocked(argon2.verify).mockImplementationOnce(async () => { record.attempts = 5; return true; });
    await expect(service.verify('u', 'LOGIN', '123456')).rejects.toBeInstanceOf(BadRequestException);
    expect(record.consumedAt).toBeNull();
  });

  it('still counts incorrect codes without consuming a usable code', async () => {
    const { service, record } = setup();
    vi.mocked(argon2.verify).mockResolvedValueOnce(false);
    await expect(service.verify('u', 'LOGIN', '000000')).rejects.toBeInstanceOf(BadRequestException);
    expect(record.attempts).toBe(1);
    expect(record.consumedAt).toBeNull();
  });
});
