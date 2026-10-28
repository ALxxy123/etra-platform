import type { Request, Response, NextFunction } from "express";
import { runtimeCsp } from "@etra/guidance-labs";
/** Only public lab static files. Never change /api CORS or the LMS page CSP. */
export function labRuntimeAssets(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.path === "/runner.html") {
    const origin = new URL(`${req.protocol}://${req.get("host")}`).origin;
    res.setHeader("Content-Security-Policy", runtimeCsp(origin));
    res.setHeader("Cache-Control", "no-store");
    res.removeHeader("X-Frame-Options");
  } else if (req.path.startsWith("/runtime/")) {
    if (
      !["GET", "HEAD"].includes(req.method) ||
      Object.keys(req.query).length
    ) {
      res.status(400).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader(
      "Cache-Control",
      req.path.startsWith("/runtime/pyodide-0.29.3/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    );
  }
  next();
}
