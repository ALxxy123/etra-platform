import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Must match `GUEST_HEADER` in live-meeting.controller.ts (and the web roomApi). */
const GUEST_HEADER = 'x-etra-meeting-guest';
/** Guest keys are 32 random bytes in base64url (live-meeting.service.ts). */
const GUEST_KEY = /^[A-Za-z0-9_-]{43}$/;
const GUEST_ROUTE = /\/live-meetings\/guest\//;

type TrackedRequest = {
  headers?: Record<string, string | string[] | undefined>;
  originalUrl?: string;
  url?: string;
};

function header(req: TrackedRequest, name: string) {
  const value = req.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

/** `sub` of a valid, unexpired HS256 access token, or null. Never trusts an unverified token. */
function verifiedSubject(token: string, secret: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, signature] = parts as [string, string, string];
  try {
    const alg = (JSON.parse(Buffer.from(head, 'base64url').toString('utf8')) as { alg?: unknown }).alg;
    if (alg !== 'HS256') return null;
    const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest();
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { sub?: unknown; exp?: unknown };
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

/**
 * Who a request is, for rate limiting. Behind Cloudflare and CranL's ingress,
 * `req.ip` is the same proxy address for every visitor unless `TRUST_PROXY` is
 * measured and set (docs/operations/deploy.md). So an IP bucket was one bucket for
 * the whole platform: during a meeting all guests shared 40 status checks a minute,
 * exhausted them, and every guest's page dropped the room at once.
 *
 * - A signed-in user is keyed by their verified id (signature and expiry checked;
 *   a forged bearer gets nothing and falls back to the address).
 * - A meeting guest, on guest routes only, is keyed by a hash of their guest key.
 * - Everyone else keeps the address (login, OTP, public pages).
 */
export function throttleTracker(req: TrackedRequest, secret: string | undefined): string | null {
  const authorization = header(req, 'authorization');
  if (secret && authorization?.startsWith('Bearer ')) {
    const subject = verifiedSubject(authorization.slice(7).trim(), secret);
    if (subject) return `user:${subject}`;
  }
  const guestKey = header(req, GUEST_HEADER);
  if (guestKey && GUEST_KEY.test(guestKey) && GUEST_ROUTE.test(req.originalUrl ?? req.url ?? '')) {
    return `guest:${createHash('sha256').update(guestKey).digest('hex')}`;
  }
  return null;
}

@Injectable()
export class EtraThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    return throttleTracker(req as TrackedRequest, process.env.JWT_ACCESS_SECRET) ?? super.getTracker(req);
  }
}
