// Checks that a YouTube lesson can always be enlarged — including where the
// Fullscreen API is unavailable (iPhone, in-app browsers like Telegram's).
//
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   LESSON_TEST_URL=http://127.0.0.1:4199 node scripts/verify-lesson-fullscreen.mjs
//
// API and the YouTube IFrame API are intercepted; no real accounts or network video.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.LESSON_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");

const outDir = "output/lesson-fullscreen";
await mkdir(outDir, { recursive: true });

const courseId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";
const lessonPath = `/student/courses/${courseId}/lessons/${lessonId}`;

const structure = {
  id: courseId,
  title: "معسكر الشبكات والبنية التحتية",
  modules: [
    {
      id: "m1",
      title: "تجهيز البيئة",
      order: 1,
      lessons: [
        {
          id: lessonId,
          title: "تنزيل بيئة EVE-NG",
          type: "VIDEO",
          order: 1,
          isPreview: false,
          videoUrl: "https://www.youtube.com/watch?v=x9MH1-uPnpI",
          durationSeconds: 3049,
          resources: [],
          quizzes: [],
        },
      ],
    },
  ],
};

// A stand-in for www.youtube.com/iframe_api: same surface the player uses.
const fakeYouTubeApi = `
window.YT = { Player: function (host, opts) {
  const frame = document.createElement('iframe');
  frame.style.background = 'linear-gradient(135deg,#1e3a8a,#7c3aed)';
  host.replaceWith(frame);
  let state = -1, time = 434;
  const emit = (data) => opts.events && opts.events.onStateChange && opts.events.onStateChange({ target: self, data });
  const self = {
    playVideo() { state = 1; emit(1); }, pauseVideo() { state = 2; emit(2); },
    seekTo(s) { time = s; }, mute() {}, unMute() {}, isMuted() { return false; },
    setVolume() {}, getVolume() { return 100; }, getDuration() { return 3049; },
    getCurrentTime() { return time; }, getPlayerState() { return state; },
    setPlaybackRate() {}, destroy() {},
  };
  setTimeout(() => opts.events && opts.events.onReady && opts.events.onReady({ target: self, data: 0 }), 0);
  return self;
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;

const browser = await chromium.launch({ headless: true });
const errors = [];

async function openLesson({ viewport, noFullscreenApi, isMobile = false }) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  await context.addInitScript((disable) => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem(
      "etra-user",
      JSON.stringify({ id: "student-fixture", fullName: "رهف", email: "student@example.test", role: "STUDENT" }),
    );
    localStorage.setItem("etra-role", "student");
    if (disable) {
      // What iPhone Safari and WKWebView in-app browsers expose for non-<video> elements.
      Object.defineProperty(Document.prototype, "fullscreenEnabled", { get: () => false, configurable: true });
      Object.defineProperty(Document.prototype, "webkitFullscreenEnabled", { get: () => false, configurable: true });
      Element.prototype.requestFullscreen = undefined;
      Element.prototype.webkitRequestFullscreen = undefined;
    }
  }, noFullscreenApi);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ contentType: "text/javascript", body: fakeYouTubeApi }),
  );
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, "");
    let data = [];
    if (path === `/courses/${courseId}/structure`) data = structure;
    if (path === `/enrollments/${courseId}/progress`)
      data = { id: "enr", progressPercent: 10, status: "ACTIVE", lessonProgress: [] };
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(origin + lessonPath);
  await page.locator(".yt-video__controls").waitFor();
  return { context, page };
}

const fullscreenButton = (page) => page.locator('.yt-video__btn[aria-label="ملء الشاشة"]');
const exitButton = (page) => page.locator('.yt-video__btn[aria-label="إنهاء ملء الشاشة"]');

/** The player must cover the whole viewport and sit above everything else. */
async function assertCoversViewport(page, label) {
  const report = await page.evaluate(() => {
    const player = document.querySelector(".yt-video");
    const rect = player.getBoundingClientRect();
    const probes = [
      [2, 2],
      [window.innerWidth - 2, 2],
      [window.innerWidth / 2, window.innerHeight / 2],
      [2, window.innerHeight - 2],
      [window.innerWidth - 2, window.innerHeight - 2],
    ];
    return {
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      covered: probes.every(([x, y]) => player.contains(document.elementFromPoint(x, y))),
    };
  });
  assert.equal(Math.round(report.rect.left), 0, `${label}: left edge`);
  assert.equal(Math.round(report.rect.top), 0, `${label}: top edge`);
  assert.equal(Math.round(report.rect.width), report.viewport.width, `${label}: width`);
  assert.equal(Math.round(report.rect.height), report.viewport.height, `${label}: height`);
  assert.ok(report.covered, `${label}: something is drawn above the player`);
}

try {
  // 1) iPhone / in-app browser: no Fullscreen API → the player fills the window.
  {
    const { context, page } = await openLesson({
      viewport: { width: 390, height: 844 },
      noFullscreenApi: true,
      isMobile: true,
    });
    await page.screenshot({ path: `${outDir}/iphone-lesson.png`, fullPage: true });
    assert.equal(await fullscreenButton(page).count(), 1, "fullscreen button must be visible without the API");

    await fullscreenButton(page).click();
    await exitButton(page).waitFor();
    assert.ok(await page.locator(".yt-video--window-fullscreen").isVisible());
    await assertCoversViewport(page, "iphone portrait");
    const scrollLocked = await page.evaluate(() => getComputedStyle(document.documentElement).overflow);
    assert.equal(scrollLocked, "hidden", "page behind the player must not scroll");
    await page.screenshot({ path: `${outDir}/iphone-expanded-portrait.png` });

    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(150);
    await assertCoversViewport(page, "iphone landscape");
    await page.screenshot({ path: `${outDir}/iphone-expanded-landscape.png` });

    await exitButton(page).click();
    await fullscreenButton(page).waitFor();
    assert.equal(await page.locator(".yt-video--window-fullscreen").count(), 0);

    // Escape exits as well (keyboards on iPad).
    await fullscreenButton(page).click();
    await exitButton(page).waitFor();
    await page.keyboard.press("Escape");
    await fullscreenButton(page).waitFor();
    await context.close();
  }

  // 2) Tablet width without the API (the reported iPad-in-Telegram case).
  {
    const { context, page } = await openLesson({
      viewport: { width: 768, height: 1024 },
      noFullscreenApi: true,
      isMobile: true,
    });
    await page.screenshot({ path: `${outDir}/ipad-lesson.png`, fullPage: true });
    await fullscreenButton(page).click();
    await exitButton(page).waitFor();
    await assertCoversViewport(page, "ipad");
    await page.screenshot({ path: `${outDir}/ipad-expanded.png` });
    await context.close();
  }

  // 3) Desktop with the real API: native fullscreen, or the window fallback if refused.
  {
    const { context, page } = await openLesson({ viewport: { width: 1440, height: 1050 }, noFullscreenApi: false });
    await page.screenshot({ path: `${outDir}/desktop-lesson.png`, fullPage: true });
    await fullscreenButton(page).click();
    await exitButton(page).waitFor();
    const mode = await page.evaluate(() =>
      document.fullscreenElement?.classList.contains("yt-video") ? "native" : "window",
    );
    console.log(`desktop fullscreen mode: ${mode}`);
    await assertCoversViewport(page, `desktop ${mode}`);
    await page.screenshot({ path: `${outDir}/desktop-expanded.png` });
    await exitButton(page).click();
    await fullscreenButton(page).waitFor();
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  console.log("lesson fullscreen: all checks passed");
} finally {
  await browser.close();
}
