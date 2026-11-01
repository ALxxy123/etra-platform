// Checks that a lesson whose video cannot play says so in words — never a black
// player stuck at 0:00 — and that the mentor editor flags the broken link.
//
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   LESSON_TEST_URL=http://127.0.0.1:4199 node scripts/verify-lesson-video-links.mjs
//
// API and the YouTube IFrame API are intercepted; no real accounts or network video.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.LESSON_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");

const outDir = "output/lesson-video-links";
await mkdir(outDir, { recursive: true });

const courseId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";
const lessonPath = `/student/courses/${courseId}/lessons/${lessonId}`;
// The real link saved on 2026-11-01 that students saw as a black player.
const DRIVE = "https://drive.google.com/file/d/1vorvQtcTNe6RYul_0E0bEk18Z0gC70Af/view?usp=sharing";

function structureWith(videoUrl) {
  return {
    id: courseId,
    title: "معسكر إترا لبناء الوكلاء الذكيين والأتمتة",
    modules: [
      {
        id: "m1",
        title: "من الإجابة إلى التنفيذ",
        order: 1,
        lessons: [
          {
            id: lessonId,
            title: "إعطاء الوكيل القدرة على الفعل",
            type: "VIDEO",
            order: 1,
            isPreview: false,
            videoUrl,
            bunnyVideoId: null,
            durationSeconds: 2100,
            resources: [],
            quizzes: [],
          },
        ],
      },
    ],
  };
}

// Stand-in for www.youtube.com/iframe_api that fails like an embed-disabled video.
const youtubeApiFailingWith = (code) => `
window.YT = { Player: function (host, opts) {
  const self = { destroy() {} };
  setTimeout(() => opts.events && opts.events.onError && opts.events.onError({ target: self, data: ${code} }), 0);
  return self;
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;

const browser = await chromium.launch({ headless: true });
const errors = [];

async function open({ path, role, viewport, videoUrl, youtube }) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((role) => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem(
      "etra-user",
      JSON.stringify({ id: `${role}-fixture`, fullName: "رهف", email: `${role}@example.test`, role: role.toUpperCase() }),
    );
    localStorage.setItem("etra-role", role);
  }, role);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    youtube === "blocked"
      ? route.abort()
      : route.fulfill({ contentType: "text/javascript", body: youtubeApiFailingWith(youtube ?? 150) }),
  );
  // A direct file that does not exist: the <video> element fails.
  await page.route("https://files.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, "");
    let data = [];
    if (path === `/courses/${courseId}/structure`) data = structureWith(videoUrl);
    if (path === `/enrollments/${courseId}/progress`)
      data = { id: "enr", progressPercent: 0, status: "ACTIVE", lessonProgress: [] };
    if (path === "/courses/admin") data = { items: [{ id: courseId, title: "معسكر إترا لبناء الوكلاء الذكيين والأتمتة" }], total: 1 };
    if (path === "/lesson-videos/availability") data = { enabled: true, remaining: 10, maxUploadMb: 2048 };
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(origin + path);
  return { context, page };
}

const studentCases = [
  { name: "drive", videoUrl: DRIVE, expect: ".student-empty-line--error", text: "رابطه لا يعمل" },
  // Must not blame the student's ad blocker: the video's own settings are at fault.
  { name: "youtube-embed-disabled", videoUrl: "https://youtu.be/Y1EHRVPcg4U", youtube: 150, expect: '[data-failure="unavailable"]', text: "لا بسبب جهازك" },
  { name: "youtube-script-blocked", videoUrl: "https://youtu.be/Y1EHRVPcg4U", youtube: "blocked", expect: '[data-failure="blocked"]', text: "مانع إعلانات" },
  { name: "missing-file", videoUrl: "https://files.example.test/lesson.mp4", expect: ".student-empty-line--error", text: "رابطه لا يعمل" },
];

const viewports = [
  { label: "390", size: { width: 390, height: 844 } },
  { label: "768", size: { width: 768, height: 1024 } },
  { label: "1440", size: { width: 1440, height: 1000 } },
];

try {
  for (const item of studentCases) {
    for (const { label, size } of viewports) {
      const { context, page } = await open({ path: lessonPath, role: "student", viewport: size, ...item });
      const message = page.locator(item.expect);
      await message.waitFor({ timeout: 20_000 });
      const text = (await message.innerText()).replace(/\s+/g, " ");
      assert.ok(text.includes(item.text), `${item.name}@${label}: message text — ${text}`);
      if (item.name === "youtube-embed-disabled") {
        assert.ok(!text.includes("مانع إعلانات"), `${item.name}@${label}: must not blame an ad blocker`);
      }
      assert.equal(await page.locator("video.learn-video-frame").count(), 0, `${item.name}@${label}: no black <video>`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${item.name}@${label}: horizontal overflow ${overflow}px`);
      await page.waitForTimeout(900); // let the page's entrance animation settle
      await page.screenshot({ path: `${outDir}/student-${item.name}-${label}.png`, fullPage: false });
      await context.close();
    }
  }

  // Mentor: the lesson list flags the broken link, the field explains it, saving stops.
  for (const { label, size } of viewports) {
    const { context, page } = await open({ path: "/mentor/content", role: "mentor", viewport: size, videoUrl: DRIVE });
    const warning = page.locator(".mentor-lesson-warning");
    await warning.waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: /^إعطاء الوكيل القدرة على الفعل/ }).click();
    const fieldError = page.locator(".etra-field__error", { hasText: "Google Drive" });
    await fieldError.waitFor();
    let saveCalls = 0;
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().includes("/content/lessons/")) saveCalls += 1;
    });
    await page.getByRole("button", { name: /حفظ/ }).first().click();
    await page.waitForTimeout(300);
    assert.equal(saveCalls, 0, `mentor@${label}: broken link must not be sent`);
    await fieldError.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${outDir}/mentor-drive-${label}.png`, fullPage: false });
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  console.log(`ok — screenshots in ${outDir}`);
} finally {
  await browser.close();
}
