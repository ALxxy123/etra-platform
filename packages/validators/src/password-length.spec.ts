import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema, PASSWORD_MAX_LENGTH } from './auth.schema';

const register = (password: string) =>
  registerSchema.safeParse({ fullName: 'طالب تجربة', email: 'a@example.test', password });

describe('password length bounds', () => {
  it('accepts up to the maximum and rejects one character more', () => {
    const ok = 'Aa1' + 'x'.repeat(PASSWORD_MAX_LENGTH - 3);
    expect(register(ok).success).toBe(true);
    expect(register(ok + 'x').success).toBe(false);
  });

  it('bounds login input without rejecting any password the policy allows', () => {
    expect(loginSchema.safeParse({ email: 'a@example.test', password: 'p'.repeat(PASSWORD_MAX_LENGTH) }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@example.test', password: 'p'.repeat(1025) }).success).toBe(false);
  });
});
