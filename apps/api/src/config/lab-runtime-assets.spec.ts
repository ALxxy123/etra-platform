import { describe, it, expect, vi } from "vitest";
import { labRuntimeAssets } from "./lab-runtime-assets";
import type { Request, Response } from "express";
function probe(path: string) {
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => {
      headers[k] = v;
    },
    removeHeader: vi.fn(),
  };
  const next = vi.fn();
  labRuntimeAssets(
    {
      path,
      protocol: "https",
      get: () => "etra.example",
      method: "GET",
      query: {},
    } as unknown as Request,
    res as unknown as Response,
    next,
  );
  return { headers, next, res };
}
describe("dedicated public runtime response policy", () => {
  it("does not alter the API or LMS page headers", () => {
    expect(probe("/api/auth/login").headers).toEqual({});
    expect(probe("/index.html").headers).toEqual({});
  });
  it("allows only the separate runner to be framed and eval under an opaque sandbox", () => {
    const p = probe("/runner.html");
    expect(p.res.removeHeader).toHaveBeenCalledWith("X-Frame-Options");
    expect(p.headers["Content-Security-Policy"]).toContain(
      "sandbox allow-scripts",
    );
    expect(p.headers["Cache-Control"]).toBe("no-store");
    expect(p.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });
  it("permits anonymous cross-origin public WASM reads but not credentialed CORS", () => {
    const p = probe("/runtime/pyodide-0.29.3/pyodide.asm.wasm");
    expect(p.headers["Access-Control-Allow-Origin"]).toBe("*");
    expect(p.headers["Access-Control-Allow-Credentials"]).toBeUndefined();
  });
});
