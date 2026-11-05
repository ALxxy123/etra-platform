import { describe, expect, it } from 'vitest';
import { LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS, LOGIN_LOCK_MS, LoginAttempts } from './login-attempts';

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

describe('LoginAttempts', () => {
  it('locks an account after the failure limit and reports remaining minutes', () => {
    const c = clock();
    const attempts = new LoginAttempts(c.now);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT - 1; i += 1) attempts.recordFailure('a@x.sa');
    expect(attempts.lockedMinutes('a@x.sa')).toBe(0);
    attempts.recordFailure('a@x.sa');
    expect(attempts.lockedMinutes('a@x.sa')).toBe(15);
    c.advance(LOGIN_LOCK_MS - 60_000 + 1);
    expect(attempts.lockedMinutes('a@x.sa')).toBe(1);
    c.advance(60_000);
    expect(attempts.lockedMinutes('a@x.sa')).toBe(0);
  });

  it('treats email case and whitespace as the same account', () => {
    const attempts = new LoginAttempts(clock().now);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i += 1) attempts.recordFailure(i % 2 ? ' A@X.SA ' : 'a@x.sa');
    expect(attempts.lockedMinutes('a@x.sa')).toBeGreaterThan(0);
  });

  it('forgets failures older than the window', () => {
    const c = clock();
    const attempts = new LoginAttempts(c.now);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT - 1; i += 1) attempts.recordFailure('a@x.sa');
    c.advance(LOGIN_FAILURE_WINDOW_MS + 1);
    attempts.recordFailure('a@x.sa');
    expect(attempts.lockedMinutes('a@x.sa')).toBe(0);
  });

  it('a successful login clears the counter', () => {
    const attempts = new LoginAttempts(clock().now);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT - 1; i += 1) attempts.recordFailure('a@x.sa');
    attempts.recordSuccess('a@x.sa');
    attempts.recordFailure('a@x.sa');
    expect(attempts.lockedMinutes('a@x.sa')).toBe(0);
  });

  it('keeps accounts independent', () => {
    const attempts = new LoginAttempts(clock().now);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i += 1) attempts.recordFailure('a@x.sa');
    expect(attempts.lockedMinutes('b@x.sa')).toBe(0);
  });
});
