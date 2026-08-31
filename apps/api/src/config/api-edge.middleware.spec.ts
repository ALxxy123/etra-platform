import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { corsHeadersFor, createApiEdgeMiddleware } from './api-edge.middleware';

const ALLOWED = ['https://etra.sa', 'https://www.etra.sa'];

function fakeResponse(): Response & { headers: Record<string, string> } {
  const headers: Record<string, string> = {};
  return {
    headers,
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    getHeader(name: string) {
      return headers[name];
    },
    end: vi.fn(),
  } as unknown as Response & { headers: Record<string, string> };
}

function run(
  origin: string | undefined,
  method = 'GET',
): { res: ReturnType<typeof fakeResponse>; next: NextFunction } {
  const req = {
    method,
    headers: origin ? { origin } : {},
  } as unknown as Request;
  const res = fakeResponse();
  const next = vi.fn() as unknown as NextFunction;
  createApiEdgeMiddleware(ALLOWED)(req, res, next);
  return { res, next };
}

describe('ترويسات CORS', () => {
  it('لا ترويسات إطلاقاً بلا ترويسة Origin — وهي حالة الإنتاج الطبيعية', () => {
    expect(corsHeadersFor(undefined, ALLOWED)).toEqual({});
    const { res } = run(undefined);
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
    // الاقتران الذي رصده ZAP: لا يجوز إرسال هذه بلا أصل مصرَّح
    expect(res.headers['Access-Control-Allow-Credentials']).toBeUndefined();
  });

  it('يرفض أصلاً غير مصرَّح به', () => {
    const { res } = run('https://evil-example.com');
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(res.headers['Access-Control-Allow-Credentials']).toBeUndefined();
  });

  it('يعكس الأصل المصرَّح به وحده', () => {
    const { res } = run('https://etra.sa');
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://etra.sa');
    expect(res.headers['Access-Control-Allow-Credentials']).toBe('true');
    expect(res.headers['Access-Control-Allow-Headers']).toBe(
      'Content-Type, Authorization',
    );
  });

  it('لا يعيد النجمة أبداً', () => {
    for (const origin of [
      undefined,
      'https://evil-example.com',
      'https://etra.sa',
    ]) {
      const { res } = run(origin);
      expect(res.headers['Access-Control-Allow-Origin']).not.toBe('*');
    }
  });
});

describe('الكاش وVary', () => {
  it('يمنع تخزين استجابات الـAPI', () => {
    expect(run('https://etra.sa').res.headers['Cache-Control']).toBe(
      'no-store',
    );
    expect(run(undefined).res.headers['Cache-Control']).toBe('no-store');
  });

  it('يضيف Vary: Origin دائماً', () => {
    expect(run(undefined).res.headers.Vary).toBe('Origin');
  });

  it('لا يمحو قيمة Vary قائمة', () => {
    const req = { method: 'GET', headers: {} } as unknown as Request;
    const res = fakeResponse();
    res.setHeader('Vary', 'Accept-Encoding');
    createApiEdgeMiddleware(ALLOWED)(
      req,
      res,
      vi.fn() as unknown as NextFunction,
    );
    expect(res.headers.Vary).toBe('Accept-Encoding, Origin');
  });
});

describe('الطلب الاستطلاعي', () => {
  it('يُنهى بـ204 ولا يمرّ إلى المسارات', () => {
    const { res, next } = run('https://etra.sa', 'OPTIONS');
    expect(res.statusCode).toBe(204);
    expect(res.end).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('استطلاع من أصل غير مصرَّح لا يحمل ترويسات سماح', () => {
    const { res } = run('https://evil-example.com', 'OPTIONS');
    expect(res.statusCode).toBe(204);
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });
});
