// UI fixtures test rendering and interactions, not production authentication.
//   node scripts/network-live/start_ui.mjs   (separate terminal)
//   node scripts/network-live/verify_ui.mjs  [screenshot directory]
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const out = process.argv[2] ?? "artifacts/cisco-pilot";
const source = JSON.parse(
  await readFile(new URL("./catalog/vlan-connectivity--1.1.0.json", import.meta.url), "utf8"),
);
const template = {
  ...Object.fromEntries(
    ["id", "version", "title", "description", "objectives", "links", "hints"].map((key) => [key, source[key]]),
  ),
  digest: "a".repeat(64),
  nodes: source.nodes.map(({ id, role }) => ({ id, role })),
};
const lab = {
  id: "lab-1",
  title: "إترا · إصلاح اتصال VLAN 10",
  description: "افحص السويتش وأصلح اتصال الراوترين عبر VLAN 10 ثم احفظ الإعدادات.",
  courseId: "course-1",
  scopeTitle: "معسكر أساسيات الشبكات CCNA",
  mentorIds: ["mentor-1"],
  published: true,
  revision: 0,
  template,
};
const draft = { ...lab, id: "lab-2", title: "مسودة: Trunk بين سويتشين", published: false, revision: 3 };
const options = {
  courses: [
    { id: "course-1", title: "معسكر أساسيات الشبكات CCNA", status: "PUBLISHED", mentorId: "mentor-1" },
    { id: "course-2", title: "معسكر الشبكات المتقدم", status: "DRAFT", mentorId: null },
  ],
  tracks: [{ id: "track-1", title: "إرشاد الشبكات" }],
  mentors: [
    { id: "mentor-1", fullName: "م. سارة العتيبي" },
    { id: "mentor-2", fullName: "م. خالد الحربي" },
  ],
  templates: [template],
};
const expiresAt = () => new Date(Date.now() + 44 * 60000).toISOString();
const launch = { headless: true };
if (process.env.PLAYWRIGHT_CHANNEL) launch.channel = process.env.PLAYWRIGHT_CHANNEL;
if (process.env.PLAYWRIGHT_EXECUTABLE) launch.executablePath = process.env.PLAYWRIGHT_EXECUTABLE;
const browser = await chromium.launch(launch);
await mkdir(out, { recursive: true });
const base = process.env.CISCO_UI_BASE_URL ?? "http://127.0.0.1:5317";
try {
  for (const role of ["admin", "mentor", "student"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.addInitScript(() => sessionStorage.setItem("etra-access-token", "ui-fixture-only-not-a-real-token"));
    const errors = [];
    const calls = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let polls = 0;
    await page.route("**/api/network-labs/live/**", (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace(/^\/api/, "");
      calls.push(`${request.method()} ${path}`);
      const body = request.postDataJSON?.() ?? null;
      let data;
      if (path.endsWith("/options")) data = options;
      else if (path.endsWith("/start"))
        data = { id: "attempt-1", labId: "lab-1", state: "starting", template, expiresAt: expiresAt() };
      else if (path === "/network-labs/live/attempts/attempt-1")
        data = { id: "attempt-1", labId: "lab-1", state: ++polls >= 1 ? "running" : "starting", template, expiresAt: expiresAt() };
      else if (path.endsWith("/action"))
        data =
          body?.action === "command"
            ? { output: `sw1#${body.command}\nVLAN Name                             Status    Ports\n---- -------------------------------- --------- -------------------------------\n1    default                          active    Et0/3\n10   ETRA-LAB                         active    Et0/1\n20   ETRA-GUEST                       active    Et0/2\nsw1#` }
            : { score: 100, passed: true, output: "اجتازت إعداداتك جميع شروط التمرين" };
      else if (path.endsWith("/commands"))
        data = [
          { node: "sw1", command: "show vlan brief", outcome: "ok", createdAt: new Date().toISOString() },
          { node: "sw1", command: "relo", outcome: "rejected", createdAt: new Date().toISOString() },
        ];
      else if (/\/labs\/[^/]+\/attempts$/.test(path))
        data = [
          { id: "r-1", studentName: "عبدالله القحطاني", state: "stopped", score: 100, passed: true, createdAt: new Date().toISOString(), commandCount: 14 },
          { id: "r-2", studentName: "نورة الشمري", state: "running", score: null, passed: null, createdAt: new Date().toISOString(), commandCount: 2 },
        ];
      else if (path.endsWith("/attempts")) data = [];
      else data = { labs: role === "student" ? [lab] : [lab, draft], ready: true };
      return route.fulfill({ json: { success: true, data } });
    });
    await page.goto(`${base}/scripts/network-live/preview/index.html?role=${role}`);
    await page.getByRole("heading", { level: 2, name: lab.title }).waitFor();
    if (role === "admin") await page.getByText("إنشاء لاب جديد وإتاحته لمعسكر").click();
    await page.screenshot({ path: `${out}/${role}-list.png`, fullPage: true });
    if (role !== "student") {
      await page.getByRole("button", { name: "النتائج" }).first().click();
      await page.getByText("عبدالله القحطاني").waitFor();
      await page.getByRole("button", { name: "14" }).click();
      await page.getByText("relo").waitFor();
      await page.screenshot({ path: `${out}/${role}-results.png`, fullPage: true });
      await page.getByRole("button", { name: "إغلاق" }).click();
    }
    await page
      .getByRole("button", { name: role === "student" ? "ابدأ اللاب" : "معاينة كطالب" })
      .first()
      .click();
    await page.getByText("نجهّز أجهزة Cisco").waitFor();
    await page.screenshot({ path: `${out}/${role}-starting.png` });
    await page.getByRole("textbox", { name: "أمر على sw1" }).waitFor({ state: "visible" });
    await page.getByRole("textbox", { name: "أمر على sw1" }).and(page.locator(":enabled")).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "show vlan brief" }).click();
    await page.getByRole("button", { name: "إرسال الأمر" }).click();
    await page.getByLabel("مخرجات sw1").getByText("ETRA-LAB", { exact: false }).waitFor();
    await page.getByRole("button", { name: "فحص الحل وتسليمه" }).click();
    await page.getByRole("status").filter({ hasText: "100/100" }).waitFor();
    if (role === "student" && (await page.getByRole("button", { name: "نشر للمشتركين" }).count()))
      throw new Error("Student saw publishing controls");
    if (role !== "admin" && (await page.getByText("إنشاء لاب جديد").count()))
      throw new Error("Non-admin saw assignment controls");
    await page.screenshot({ path: `${out}/${role}-workspace.png`, fullPage: true });
    if (role === "student") {
      await page.setViewportSize({ width: 390, height: 844 });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
        throw new Error("Mobile horizontal overflow");
      await page.screenshot({ path: `${out}/student-mobile.png`, fullPage: true });
    }
    if (!calls.some((call) => call === "GET /network-labs/live/attempts/attempt-1"))
      throw new Error("Workspace did not poll the starting attempt");
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
    console.log(`PASS: ${role} list, results, async start, console and grading`);
  }
} finally {
  await browser.close();
}
