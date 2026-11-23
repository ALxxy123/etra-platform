// UI fixtures test rendering and interactions, not production authentication.
import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
const source = JSON.parse(
  await readFile(
    new URL("./catalog/vlan-connectivity--1.0.0.json", import.meta.url),
    "utf8",
  ),
);
const template = {
  ...Object.fromEntries(
    ["id", "version", "title", "description", "objectives", "links"].map(
      (key) => [key, source[key]],
    ),
  ),
  digest: "a".repeat(64),
  nodes: source.nodes.map(({ id, role }) => ({ id, role })),
};
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHANNEL
    ? { channel: process.env.PLAYWRIGHT_CHANNEL }
    : {}),
});
const lab = {
  id: "lab-1",
  title: "تمرين Cisco: إصلاح اتصال VLAN 10",
  description:
    "افحص السويتش وأصلح اتصال الراوترين عبر VLAN 10 ثم احفظ الإعدادات.",
  courseId: "course-1",
  mentorIds: ["mentor-1"],
  published: true,
  revision: 0,
  template,
};
const options = {
  courses: [{ id: "course-1", title: "معسكر الشبكات التجريبي" }],
  tracks: [{ id: "track-1", title: "إرشاد الشبكات" }],
  mentors: [{ id: "mentor-1", fullName: "مرشد الاختبار" }],
  templates: [template],
};
await mkdir("artifacts/cisco-pilot", { recursive: true });
try {
  for (const role of ["admin", "mentor", "student"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    await page.addInitScript(() =>
      sessionStorage.setItem(
        "etra-access-token",
        "ui-fixture-only-not-a-real-token",
      ),
    );
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/network-labs/live/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith("/options")
        ? options
        : path.endsWith("/start")
          ? {
              id: "attempt-1",
              state: "running",
              template,
              expiresAt: new Date(Date.now() + 45 * 60000).toISOString(),
            }
          : path.endsWith("/action")
            ? {
                output: "Cisco IOS Software, Version 17.12.1\nsw1#",
                score: 100,
                passed: true,
              }
            : path.endsWith("/attempts")
              ? []
              : { labs: [lab], ready: true };
      return route.fulfill({ json: { success: true, data } });
    });
    await page.goto(
      `${process.env.CISCO_UI_BASE_URL ?? "http://127.0.0.1:5317"}/scripts/network-live/preview/index.html?role=${role}`,
    );
    await page.waitForTimeout(1500);
    if (errors.length) throw new Error(errors.join("\n"));
    await page
      .getByRole("button", {
        name:
          role === "student"
            ? "بدء اللاب أو استئنافه"
            : "معاينة كطالب على Cisco",
      })
      .click();
    await page
      .getByRole("textbox", { name: "أمر على sw1" })
      .fill("show version");
    await page.getByRole("button", { name: "إرسال الأمر" }).click();
    await page
      .getByLabel("مخرجات sw1")
      .getByText("Cisco IOS Software", { exact: false })
      .waitFor();
    await page.getByRole("button", { name: "فحص الحل وتسليمه" }).click();
    await page.getByRole("status").filter({ hasText: "100/100" }).waitFor();
    if (
      role === "student" &&
      (await page.getByRole("button", { name: "نشر للمشتركين" }).count())
    )
      throw new Error("Student saw publishing controls");
    if (
      role !== "admin" &&
      (await page.getByRole("button", { name: "إنشاء مسودة التمرين" }).count())
    )
      throw new Error("Non-admin saw assignment controls");
    await page.screenshot({
      path: `artifacts/cisco-pilot/${role}.png`,
      fullPage: true,
    });
    if (role === "student") {
      await page.setViewportSize({ width: 390, height: 844 });
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        )
      )
        throw new Error("Mobile horizontal overflow");
      await page.screenshot({
        path: "artifacts/cisco-pilot/student-mobile.png",
        fullPage: true,
      });
    }
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
    console.log(`PASS: ${role} UI fixtures and console interaction`);
  }
} finally {
  await browser.close();
}
