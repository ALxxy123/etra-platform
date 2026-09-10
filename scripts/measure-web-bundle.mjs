// Measures the JavaScript a real browser downloads for key routes of the
// exported web app — the number that matters for first load, not chunk sizes
// on disk. The API is stubbed so every screen renders its empty state.
//
//   pnpm build:web
//   node scripts/serve-web-out.mjs &      # or any server for apps/web/out
//   node scripts/measure-web-bundle.mjs   # WEB_URL=http://127.0.0.1:4173
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const origin = process.env.WEB_URL ?? "http://127.0.0.1:4173";

const ROUTES = [
  { name: "home (visitor)", path: "/", role: null },
  { name: "student dashboard", path: "/student", role: "STUDENT" },
  { name: "student bootcamp", path: "/student/bootcamps/11111111-1111-4111-8111-111111111111", role: "STUDENT" },
  { name: "admin dashboard", path: "/admin", role: "ADMIN" },
];

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

const browser = await chromium.launch({ headless: true });
const rows = [];
try {
  for (const route of ROUTES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (route.role) {
      await context.addInitScript((role) => {
        sessionStorage.setItem("etra-auth", "1");
        sessionStorage.setItem("etra-access-token", "measure-fixture");
        sessionStorage.setItem(
          "etra-user",
          JSON.stringify({ id: "u-1", fullName: "قياس", email: "m@example.test", role }),
        );
        localStorage.setItem("etra-role", role.toLowerCase());
      }, route.role);
    }
    const page = await context.newPage();
    await page.route("**/api/**", (r) =>
      r.fulfill({ json: { success: true, data: { items: [], total: 0 } } }),
    );
    const scripts = new Map();
    page.on("response", async (response) => {
      if (response.request().resourceType() !== "script") return;
      try {
        const body = await response.body();
        scripts.set(response.url(), { raw: body.length, gzip: gzipSync(body).length });
      } catch {
        // a script aborted by navigation has no body — not part of the load
      }
    });
    await page.goto(origin + route.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const totals = [...scripts.values()].reduce(
      (sum, s) => ({ raw: sum.raw + s.raw, gzip: sum.gzip + s.gzip }),
      { raw: 0, gzip: 0 },
    );
    rows.push({ route: route.name, files: scripts.size, raw: kb(totals.raw), gzip: kb(totals.gzip) });
    await context.close();
  }
} finally {
  await browser.close();
}
console.table(rows);
