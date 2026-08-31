import { describe, expect, it, vi } from "vitest";
import {
  inspectCacheControl,
  inspectCors,
  inspectCsp,
  inspectHeaders,
  verifyProduction,
} from "./verify-production.mjs";

const STRICT_CSP =
  "default-src 'self'; script-src 'self' 'sha256-abc'; style-src 'self'; " +
  "img-src 'self' data: blob: https://files.etra.sa; object-src 'none'; " +
  "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

function secureHeaders() {
  return {
    "content-security-policy": STRICT_CSP,
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=()",
    "cache-control": "no-store",
  };
}

function jsonResponse(data: unknown, headers = secureHeaders()) {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers,
  });
}

const HEALTH = { status: "ok", db: "up", uptime: 30 };
const EMPTY_PAGE = { items: [], total: 0 };

/** آخر طلب في التدفّق: فحص CORS بأصل غير مصرَّح به. */
function corsProbe(headers: Record<string, string> = {}) {
  return new Response("{}", { status: 200, headers });
}

describe("production verification", () => {
  it("requires the platform security headers", () => {
    const headers = new Headers(secureHeaders());
    expect(inspectHeaders(headers)).toEqual([]);
    headers.delete("permissions-policy");
    expect(inspectHeaders(headers)).toEqual(["permissions-policy"]);
  });

  it("accepts real empty public collections", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(HEALTH))
      .mockResolvedValueOnce(jsonResponse(EMPTY_PAGE))
      .mockResolvedValueOnce(jsonResponse(EMPTY_PAGE))
      .mockResolvedValueOnce(corsProbe());

    await expect(
      verifyProduction("https://etra.sa", request),
    ).resolves.toMatchObject({ courses: 0, posts: 0, corsRestricted: true });
  });

  it("rejects a down database and missing security headers", async () => {
    const downRequest = vi.fn().mockResolvedValue(
      jsonResponse({ status: "degraded", db: "down", uptime: 30 }),
    );
    await expect(
      verifyProduction("https://etra.sa", downRequest),
    ).rejects.toThrow(/database|health/);

    const { "permissions-policy": _dropped, ...withoutPolicy } = secureHeaders();
    const missingHeadersRequest = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(HEALTH))
      .mockResolvedValueOnce(jsonResponse(EMPTY_PAGE, withoutPolicy))
      .mockResolvedValueOnce(jsonResponse(EMPTY_PAGE))
      .mockResolvedValueOnce(corsProbe());
    await expect(
      verifyProduction("https://etra.sa", missingHeadersRequest),
    ).rejects.toThrow(/missing security headers/);
  });
});

describe("CSP inspection", () => {
  it("accepts the hardened policy", () => {
    expect(inspectCsp(STRICT_CSP)).toEqual([]);
  });

  it("catches a return of unsafe-inline scripts", () => {
    const weak = STRICT_CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    expect(inspectCsp(weak)).toContain("script-src allows 'unsafe-inline'");
  });

  it("catches wildcard sources anywhere", () => {
    const weak = STRICT_CSP.replace("img-src 'self'", "img-src 'self' https:");
    expect(inspectCsp(weak)).toContain('img-src allows the wildcard source "https:"');
  });

  it("requires the defensive directives", () => {
    expect(inspectCsp("default-src 'self'")).toEqual(
      expect.arrayContaining(["object-src is not 'none'", "base-uri is not 'self'"]),
    );
  });

  it("reports a missing policy", () => {
    expect(inspectCsp(undefined)).toEqual(["missing Content-Security-Policy"]);
  });
});

describe("cache and CORS inspection", () => {
  it("requires no-store on API responses", () => {
    expect(inspectCacheControl(new Headers({ "cache-control": "no-store" }))).toEqual([]);
    expect(inspectCacheControl(new Headers({ "cache-control": "public, max-age=60" }))).toHaveLength(1);
    expect(inspectCacheControl(new Headers())).toEqual(["missing Cache-Control"]);
  });

  it("rejects any allow header for an unauthorized origin", () => {
    expect(inspectCors(new Headers())).toEqual([]);
    expect(
      inspectCors(new Headers({ "access-control-allow-origin": "*" })),
    ).toContain("unauthorized origin received Access-Control-Allow-Origin: *");
    expect(
      inspectCors(new Headers({ "access-control-allow-credentials": "true" })),
    ).toContain("unauthorized origin received Access-Control-Allow-Credentials");
  });
});
