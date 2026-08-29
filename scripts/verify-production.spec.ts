import { describe, expect, it, vi } from "vitest";
import { inspectHeaders, verifyProduction } from "./verify-production.mjs";

function secureHeaders() {
  return {
    "content-security-policy": "default-src 'self'",
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  };
}

describe("production verification", () => {
  it("requires the platform security headers", () => {
    const headers = new Headers(secureHeaders());
    expect(inspectHeaders(headers)).toEqual([]);
    headers.delete("content-security-policy");
    expect(inspectHeaders(headers)).toEqual(["content-security-policy"]);
  });

  it("accepts real empty public collections", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { status: "ok", db: "up", uptime: 30 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { items: [], total: 0 } }),
          {
            status: 200,
            headers: secureHeaders(),
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { items: [], total: 0 } }),
          {
            status: 200,
            headers: secureHeaders(),
          },
        ),
      );

    await expect(
      verifyProduction("https://etra.sa", request),
    ).resolves.toMatchObject({
      courses: 0,
      posts: 0,
    });
  });

  it("rejects a down database and missing security headers", async () => {
    const downRequest = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: { status: "degraded", db: "down", uptime: 30 },
          }),
          { status: 200 },
        ),
      );
    await expect(
      verifyProduction("https://etra.sa", downRequest),
    ).rejects.toThrow(/database|health/);

    const missingHeadersRequest = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { status: "ok", db: "up", uptime: 30 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { items: [], total: 0 } }),
          {
            status: 200,
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { items: [], total: 0 } }),
          {
            status: 200,
            headers: secureHeaders(),
          },
        ),
      );
    await expect(
      verifyProduction("https://etra.sa", missingHeadersRequest),
    ).rejects.toThrow(/missing security headers/);
  });
});
