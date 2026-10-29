// Serves the exported web app (apps/web/out) the way the API does in production:
// real files first, then `<path>/index.html` and `<path>.html`, then the SPA shell.
// /api/* answers 404 — browser tests intercept the API with page.route().
//
//   node scripts/serve-web-out.mjs            # http://127.0.0.1:4173
//   WEB_OUT_PORT=5000 node scripts/serve-web-out.mjs
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../apps/web/out", import.meta.url)));
const port = Number(process.env.WEB_OUT_PORT ?? 4173);
const host = process.env.WEB_OUT_HOST ?? "127.0.0.1";

if (!existsSync(join(root, "index.html"))) {
  console.error(`No export at ${root} — run "pnpm build:web" first.`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".wasm": "application/wasm",
};

const shell = readFileSync(join(root, "index.html"));

function isFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

function send(res, path) {
  // Match the API's public runtime-asset policy. The code runner has an opaque
  // sandbox origin and fetches these local assets without credentials.
  const runtime = path.startsWith(join(root, 'labs', 'runtime') + sep);
  res.writeHead(200, {
    "Content-Type": TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
    ...(runtime ? { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' } : {}),
  });
  createReadStream(path).pipe(res);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: false, message: "API not served here" }));
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    res.end();
    return;
  }

  const target = resolve(root, `.${decodeURIComponent(url.pathname)}`);
  // Path traversal guard: stay inside the export.
  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403);
    res.end();
    return;
  }

  for (const candidate of [target, join(target, "index.html"), `${target}.html`]) {
    if (url.pathname !== "/" && isFile(candidate)) return send(res, candidate);
  }
  // Unknown path with an extension is a missing asset, not a route.
  if (extname(url.pathname)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-cache" });
  res.end(shell);
});

server.listen(port, host, () => {
  console.log(`Serving ${root} at http://${host}:${server.address().port}`);
});
