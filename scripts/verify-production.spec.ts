import { describe, expect, it, vi } from "vitest";
import {
  inspectBuild,
  inspectCacheControl,
  inspectCors,
  inspectCsp,
  inspectHeaders,
  sameCommit,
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

describe("build fingerprint — which code is actually live", () => {
  const LIVE = "4948ef074ad17bdbad8bf1bb7f4fa9157e429675";
  const STALE = "8b2209f2f158c1b3cae99f5cd5ce999b180834a0";

  it("matches full and abbreviated hashes, case-insensitively", () => {
    expect(sameCommit(LIVE, "4948EF0")).toBe(true);
    expect(sameCommit("4948ef0", LIVE)).toBe(true);
    expect(sameCommit(LIVE, STALE)).toBe(false);
    // A 3-character prefix is not an identity.
    expect(sameCommit(LIVE, "494")).toBe(false);
    expect(sameCommit(null, LIVE)).toBe(false);
  });

  it("passes without an expectation, and when the live commit is the expected one", () => {
    expect(inspectBuild({ ...HEALTH, commit: STALE })).toEqual([]);
    expect(inspectBuild({ ...HEALTH, commit: LIVE }, "4948ef0")).toEqual([]);
  });

  it("names the stale commit when the platform kept serving the previous build", () => {
    expect(inspectBuild({ ...HEALTH, commit: STALE }, LIVE)).toEqual([
      `serving commit 8b2209f, expected 4948ef0 — the deploy did not reach production`,
    ]);
  });

  it("refuses to guess when the live build carries no fingerprint", () => {
    expect(inspectBuild(HEALTH, LIVE)).toEqual([
      "health reports no commit — cannot prove which build is live",
    ]);
  });

  it("fails verification end-to-end on a stale build", async () => {
    const request = vi.fn().mockResolvedValueOnce(jsonResponse({ ...HEALTH, commit: STALE }));
    await expect(
      verifyProduction("https://etra.sa", request, { expectCommit: LIVE }),
    ).rejects.toThrow(/serving commit 8b2209f/);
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
