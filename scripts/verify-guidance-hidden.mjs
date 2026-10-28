// يثبت أن «إرشاد إترا» مخفي بالكامل والمفتاح مطفأ — على API **حقيقي** بلا معاينة.
//
//   1) PORT=4615 node apps/api/dist/main.js        (بلا GUIDANCE_PREVIEW، و guidance.service.enabled=false)
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-hidden.mjs
//
// لكل دور ولكل عرض: صفحات الإرشاد تعرض 404 الموقع بلا كلمة «إرشاد»، والقائمة بلا أي
// عنصر للإرشاد، والخادم يردّ 404 على مساراته.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const require = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const origin = process.env.WEB_TEST_URL ?? "http://127.0.0.1:4199";
const api = process.env.GUIDANCE_API ?? "http://127.0.0.1:4615";
const dbUrl = process.env.DATABASE_URL;
for (const url of [origin, api, dbUrl]) {
  assert.ok(url && ["localhost", "127.0.0.1"].includes(new URL(url).hostname), `local only: ${url}`);
}
const secret = /^JWT_ACCESS_SECRET="?([^"\n]+)"?/m.exec(readFileSync("apps/api/.env", "utf8"))?.[1];
assert.ok(secret, "JWT_ACCESS_SECRET in apps/api/.env");

const availability = await (await fetch(`${api}/api/guidance-availability`)).json();
assert.equal(availability.data?.available, false, "guidance must be OFF for this check (no GUIDANCE_PREVIEW)");
for (const path of ["/api/guidance/plans", "/api/guidance/tracks", "/api/guidance/admin/mentors", "/api/guidance/admin/matching", "/api/guidance/mentor/students", "/api/guidance/mentor/reviews", "/api/guidance/admin/appeals", "/api/guidance/certificates/verify/ABCDEFGHJKMNPQRS", "/api/guidance/admin/certificates", "/api/guidance/mentor/dashboard", "/api/guidance/mentor/inquiries", "/api/guidance/admin/inquiries", "/api/guidance/mentor/risk-flags", "/api/guidance/admin/risk-flags", "/api/guidance/admin/overview", "/api/guidance/evidence-files/00000000-0000-4000-8000-000000000000", "/api/guidance/mentor/evidence-files/00000000-0000-4000-8000-000000000000"]) {
  assert.equal((await fetch(`${api}${path}`)).status, 404, `${path} must be 404`);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const pick = (role) => prisma.user.findFirst({ where: { role, deletedAt: null }, orderBy: { createdAt: "asc" } });
const users = { STUDENT: await pick("STUDENT"), MENTOR: await pick("MENTOR"), ADMIN: await pick("ADMIN") };
await prisma.$disconnect();

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(user, role) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role, fullName: user.fullName, iat: now, exp: now + 900 })}`;
  return `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

const CASES = [
  { role: null, pages: ["/guidance", "/guidance/plans", "/guidance/start", "/guidance/intro", "/guidance/verify/ABCDEFGHJKMNPQRS"], home: "/" },
  { role: "STUDENT", pages: ["/student/guidance", "/student/guidance/00000000-0000-4000-8000-000000000000", "/student/guidance/00000000-0000-4000-8000-000000000000/plan", "/student/guidance/00000000-0000-4000-8000-000000000000/milestones", "/student/guidance/00000000-0000-4000-8000-000000000000/milestones/00000000-0000-4000-8000-000000000000", "/student/guidance/00000000-0000-4000-8000-000000000000/project", "/student/guidance/00000000-0000-4000-8000-000000000000/report", "/student/guidance/00000000-0000-4000-8000-000000000000/inquiries", "/student/guidance/00000000-0000-4000-8000-000000000000/inquiries/00000000-0000-4000-8000-000000000000", "/guidance/plans"], home: "/student" },
  { role: "MENTOR", pages: ["/mentor/guidance", "/mentor/guidance/intro", "/mentor/guidance/students", "/mentor/guidance/students/00000000-0000-4000-8000-000000000000", "/mentor/guidance/sessions", "/mentor/guidance/reviews", "/mentor/guidance/reviews/00000000-0000-4000-8000-000000000000", "/mentor/guidance/students/00000000-0000-4000-8000-000000000000/project", "/mentor/guidance/students/00000000-0000-4000-8000-000000000000/completion", "/mentor/guidance/inquiries", "/mentor/guidance/inquiries/00000000-0000-4000-8000-000000000000", "/mentor/guidance/risk"], home: "/mentor" },
  { role: "ADMIN", pages: ["/admin/guidance", "/admin/guidance/packages", "/admin/guidance/mentors", "/admin/guidance/matching", "/admin/guidance/sessions", "/admin/guidance/appeals", "/admin/guidance/enrollments/00000000-0000-4000-8000-000000000000/project", "/admin/guidance/enrollments/00000000-0000-4000-8000-000000000000/report", "/admin/guidance/certificates", "/admin/guidance/inquiries", "/admin/guidance/inquiries/00000000-0000-4000-8000-000000000000", "/admin/guidance/risk", "/admin/guidance/overview"], home: "/admin" },
];

const out = "output/guidance-hidden";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  for (const { role, pages, home } of CASES) {
    const user = role ? users[role] : null;
    if (role && !user) {
      console.log(`• لا ${role} في القاعدة — تُخطّى`);
      continue;
    }
    for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
      const token = user ? sign(user, role) : null;
      const context = await browser.newContext({ viewport: { width, height }, locale: "ar-SA" });
      if (user) {
        await context.addInitScript(
          ([t, u, r]) => {
            sessionStorage.setItem("etra-auth", "1");
            sessionStorage.setItem("etra-access-token", t);
            sessionStorage.setItem("etra-user", JSON.stringify(u));
            localStorage.setItem("etra-role", r);
          },
          [token, { id: user.id, fullName: user.fullName, email: user.email, role }, role.toLowerCase()],
        );
      }
      await context.route("**/api/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const headers = { ...request.headers(), ...(token ? { authorization: `Bearer ${token}` } : {}) };
        await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers }) });
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(`${role ?? "visitor"} ${width}: ${error.message}`));
      for (const path of pages) {
        await page.goto(`${origin}${path}`);
        await page.getByRole("heading", { name: "الصفحة غير موجودة" }).waitFor();
        const main = await page.locator("#main-content").last().innerText();
        assert.ok(!main.includes("إرشاد"), `${path} leaks the feature name`);
        if (width === 1440 || path === pages[0]) {
          await page.screenshot({ path: `${out}/${role ?? "visitor"}-${path.replaceAll("/", "_")}-${width}.png`, fullPage: true });
        }
      }
      // القائمة: لا عنصر يقود للإرشاد.
      await page.goto(`${origin}${home}`);
      await page.waitForLoadState("networkidle");
      const links = await page.locator('a[href*="/guidance"]').count();
      assert.equal(links, 0, `${role ?? "visitor"} ${width}: ${links} guidance link(s) in ${home}`);
      await context.close();
    }
  }
  assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
  console.log(`✔ guidance hidden for visitor/student/mentor/admin — screenshots in ${out}/`);
} finally {
  await browser.close();
}
