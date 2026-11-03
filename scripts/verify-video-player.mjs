// تحقّق متصفّح حقيقي من مشغّل مقاطع CranL ورافع المرشد ولوحة الأدمن (1.57.0).
//
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   VIDEO_TEST_URL=http://127.0.0.1:4199 node scripts/verify-video-player.mjs
//
// المقطع HLS حقيقي يولّده FFmpeg بأوامر العامل نفسها (fMP4، جودتان، صوت، ترجمة).
// الـAPI والحاوية مُحاكَيان بـpage.route: لا حسابات ولا CranL. لذلك يُثبت هذا
// السكربت سلوك المشغّل والواجهة، لا سلوك CranL الحقيقي (روابطها وCORS).
//
// يحتاج متصفّحاً يشغّل H.264/AAC: Chromium المضمَّن في Playwright لا يفعل،
// فيُستعمل Edge ثم Chrome (`VIDEO_TEST_CHANNEL` لاختيار غيرهما).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const origin = process.env.VIDEO_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const outDir = "output/video-player";
await mkdir(outDir, { recursive: true });

const BUCKET = "https://bucket.example.test";
const courseId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";
const uploadId = "44444444-4444-4444-8444-444444444444";
const lessonPath = `/student/courses/${courseId}/lessons/${lessonId}`;

// ── مقطع HLS حقيقي ──
const work = await mkdtemp(join(tmpdir(), "etra-player-"));
const hls = join(work, "hls");
await mkdir(hls, { recursive: true });
function ffmpeg(args) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { windowsHide: true });
  assert.equal(run.status, 0, run.stderr?.toString());
}
const source = join(work, "source.mp4");
ffmpeg([
  "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
  "-t", "24", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", source,
]);
ffmpeg([
  "-i", source,
  "-filter_complex", "[0:v:0]split=2[s0][s1];[s0]scale=1280:720,setsar=1,format=yuv420p[v0];[s1]scale=640:360,setsar=1,format=yuv420p[v1]",
  "-map", "[v0]", "-map", "0:a:0", "-map", "[v1]", "-map", "0:a:0",
  "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "high", "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
  "-force_key_frames", "expr:gte(t,n_forced*2)",
  "-b:v:0", "2800k", "-maxrate:v:0", "2996k", "-bufsize:v:0", "4200k",
  "-b:v:1", "800k", "-maxrate:v:1", "856k", "-bufsize:v:1", "1200k",
  "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000",
  "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4",
  "-hls_flags", "independent_segments", "-hls_fmp4_init_filename", "init.mp4",
  "-hls_segment_filename", `${hls.replace(/\\/g, "/")}/%v/seg_%05d.m4s`,
  "-master_pl_name", "master.m3u8",
  "-var_stream_map", "v:0,a:0,name:720p v:1,a:1,name:360p",
  `${hls.replace(/\\/g, "/")}/%v/index.m3u8`,
]);
ffmpeg(["-ss", "3", "-i", source, "-frames:v", "1", "-vf", "scale=1280:-2", join(hls, "thumb.jpg")]);
await writeFile(join(hls, "ar.vtt"), "WEBVTT\n\n00:00:00.500 --> 00:00:20.000\nترجمة تجريبية للدرس\n");
const master = await readFile(join(hls, "master.m3u8"), "utf8");
const variants = {};
for (const name of ["720p", "360p"]) variants[name] = await readFile(join(hls, name, "index.m3u8"), "utf8");

const CONTENT_TYPES = { ".m4s": "video/iso.segment", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".vtt": "text/vtt" };
const cors = { "Access-Control-Allow-Origin": "*" };

function signedVariant(name, token) {
  // كما يفعل `signVariantPlaylist`: كل ملف رابط مطلق على «الحاوية».
  return variants[name]
    .replace(/URI="([^"]+)"/, (_m, file) => `URI="${BUCKET}/${token}/${name}/${file}"`)
    .split("\n")
    .map((line) => (/^seg_\d+\.m4s$/.test(line.trim()) ? `${BUCKET}/${token}/${name}/${line.trim()}` : line))
    .join("\n");
}

function session(token) {
  return {
    format: "hls",
    src: `/lesson-videos/stream/${token}/master.m3u8`,
    poster: `${BUCKET}/${token}/thumb.jpg`,
    durationSeconds: 24,
    width: 1280,
    height: 720,
    renditions: ["720p", "360p"],
    subtitles: [{ language: "ar", label: "العربية", src: `${BUCKET}/${token}/ar.vtt` }],
    expiresAt: new Date(Date.now() + 7200_000).toISOString(),
  };
}

function structure() {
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
            videoUrl: null,
            bunnyVideoId: null,
            videoUploadId: uploadId,
            durationSeconds: 24,
            resources: [],
            quizzes: [],
          },
        ],
      },
    ],
  };
}

const channel = process.env.VIDEO_TEST_CHANNEL ?? "msedge";
let browser;
try {
  browser = await chromium.launch({ headless: true, channel });
} catch {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
}
const errors = [];
const results = [];

async function open({ path, role, viewport, api }) {
  const context = await browser.newContext({ viewport, locale: "ar-SA" });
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
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => errors.push(`${path}: ${error.message}`));
  const state = { sessions: 0, segmentRequests: 0, putBytes: [], expiredOnce: false, ...api.state };
  await page.route(`${BUCKET}/**`, async (route) => {
    const url = new URL(route.request().url());
    const [, token, ...rest] = url.pathname.split("/");
    if (route.request().method() === "PUT") {
      state.putBytes.push(route.request().postDataBuffer()?.length ?? 0);
      await new Promise((r) => setTimeout(r, api.putDelayMs ?? 0));
      return route.fulfill({ status: 200, headers: { ...cors, ETag: '"x"' }, body: "" });
    }
    if (api.expireFirstToken && token === "token-1" && rest[0] !== "thumb.jpg") {
      state.expiredOnce = true;
      return route.fulfill({ status: 403, headers: cors, body: "expired" });
    }
    if (rest.at(-1)?.endsWith(".m4s")) state.segmentRequests += 1;
    const file = join(hls, ...rest);
    const ext = file.slice(file.lastIndexOf("."));
    return route.fulfill({ status: 200, headers: { ...cors, "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream" }, body: await readFile(file) });
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const stream = /^\/lesson-videos\/stream\/([^/]+)\/(?:(\d+p)\/index|master)\.m3u8$/.exec(path);
    if (stream) {
      const [, token, rendition] = stream;
      return route.fulfill({
        status: 200,
        headers: { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "private, no-store" },
        body: rendition ? signedVariant(rendition, token) : master,
      });
    }
    const handled = await api.handle?.(path, route.request(), state);
    if (handled && "status" in handled) {
      return route.fulfill({ status: handled.status, json: { success: false, error: { message: handled.message } } });
    }
    let data = handled?.data ?? [];
    if (!handled) {
      if (path === `/courses/${courseId}/structure`) data = structure();
      if (path === `/enrollments/${courseId}/progress`) data = { id: "enr", progressPercent: 0, status: "ACTIVE", lessonProgress: [] };
      if (path === "/lesson-videos/playback-session") {
        state.sessions += 1;
        data = session(`token-${state.sessions}`);
      }
    }
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto(origin + path);
  return { context, page, state };
}

const viewports = [
  { label: "390", size: { width: 390, height: 844 } },
  { label: "768", size: { width: 768, height: 1024 } },
  { label: "1440", size: { width: 1440, height: 1000 } },
];

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const videoState = (page) =>
  page.evaluate(() => {
    const v = document.querySelector(".etra-player__video");
    return v && { t: v.currentTime, paused: v.paused, h: v.videoHeight, w: v.videoWidth, rate: v.playbackRate, tracks: [...v.textTracks].map((t) => t.mode) };
  });

try {
  // ── ١) الطالب: تشغيل HLS حقيقي، الجودة، السرعة، التقديم، الترجمة، الاستكمال ──
  for (const { label, size } of viewports) {
    const { context, page, state } = await open({ path: lessonPath, role: "student", viewport: size, api: {} });
    await page.locator(".etra-player").waitFor({ timeout: 30_000 });
    await page.locator(".etra-player__big-play").waitFor();
    assert.equal(state.segmentRequests, 0, `${label}: no segments before play (no wasted data)`);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${outDir}/student-poster-${label}.png` });

    await page.locator(".etra-player__big-play").click();
    await page.waitForFunction(() => {
      const v = document.querySelector(".etra-player__video");
      return v && !v.paused && v.currentTime > 1.2;
    }, null, { timeout: 30_000 });
    const playing = await videoState(page);
    assert.ok(playing.w > 0 && playing.h > 0, `${label}: frames decoded (${playing.w}x${playing.h})`);
    assert.ok(state.segmentRequests > 0, `${label}: segments fetched from the bucket`);

    if (label === "1440") {
      const pip = page.getByRole("button", { name: "صورة داخل صورة", exact: true });
      if (await pip.count()) {
        await pip.click();
        const entered = await page.waitForFunction(() => document.pictureInPictureElement === document.querySelector(".etra-player__video"), null,
          { timeout: 3000 }).then(() => true, () => false);
        if (entered) {
          await pip.click();
          await page.waitForFunction(() => !document.pictureInPictureElement);
          results.push("picture-in-picture: actual browser entry and exit verified");
        } else results.push("NOT VALIDATED: browser refused picture-in-picture after an actual user click");
      } else results.push("NOT VALIDATED: picture-in-picture unavailable in this browser");
    }

    // التقديم ١٠ ثوانٍ بالزرّ وبلوحة المفاتيح.
    const before = (await videoState(page)).t;
    await page.getByRole("button", { name: "تقديم ١٠ ثوانٍ" }).click();
    await page.waitForFunction((b) => document.querySelector(".etra-player__video").currentTime > b + 8, before);
    await page.locator(".etra-player").press("j");
    const afterBack = (await videoState(page)).t;
    assert.ok(afterBack < before + 8, `${label}: j seeks back`);

    // A focused control keeps its own keyboard action; Space must not start or
    // pause the video while the learner operates volume/quality with a keyboard.
    const speedControl = page.getByRole("button", { name: /سرعة التشغيل/ });
    await speedControl.focus();
    await page.keyboard.press("Space");
    assert.equal((await videoState(page)).paused, false, `${label}: focused control Space leaves playback running`);
    assert.equal(await speedControl.getAttribute("aria-expanded"), "true", `${label}: Space activates focused speed control`);
    await page.keyboard.press("Escape");
    assert.equal(await speedControl.getAttribute("aria-expanded"), "false", `${label}: Escape closes menu`);

    // السرعة.
    await page.getByRole("button", { name: /سرعة التشغيل/ }).click();
    await page.getByRole("menuitemradio", { name: "1.5×" }).click();
    assert.equal((await videoState(page)).rate, 1.5, `${label}: speed 1.5`);

    // الجودة اليدوية 360p.
    await page.getByRole("button", { name: "جودة الفيديو" }).click();
    await page.screenshot({ path: `${outDir}/student-quality-menu-${label}.png` });
    await page.getByRole("menuitemradio", { name: "360p" }).click();
    await page.waitForFunction(() => document.querySelector(".etra-player__video").videoHeight === 360, null, { timeout: 30_000 });

    // الترجمة.
    await page.getByRole("button", { name: "الترجمة" }).click();
    assert.deepEqual((await videoState(page)).tracks, ["showing"], `${label}: captions on`);

    const clipped = await page.evaluate(() => {
      const player = document.querySelector(".etra-player").getBoundingClientRect();
      return ["ملء الشاشة", "تشغيل", "إيقاف مؤقّت", "جودة الفيديو", "الترجمة"]
        .map((name) => document.querySelector(`.etra-player [aria-label="${name}"]`))
        .filter(Boolean)
        .filter((el) => getComputedStyle(el).display !== "none")
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < player.left - 1 || r.right > player.right + 1 || r.width === 0;
        })
        .map((el) => el.getAttribute("aria-label"));
    });
    assert.deepEqual(clipped, [], `${label}: controls clipped: ${clipped}`);
    assert.ok(await page.getByRole("button", { name: "ملء الشاشة" }).isVisible(), `${label}: fullscreen visible`);
    await page.mouse.move(size.width / 2, 200);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${outDir}/student-playing-${label}.png` });
    assert.ok((await overflow(page)) <= 1, `${label}: no horizontal overflow`);

    // الاستكمال بعد إعادة التحميل: موضعٌ ضمن نطاقه (بعد ٥ث وقبل آخر ١٠ث).
    await page.locator(".etra-player").press("Home");
    await page.locator(".etra-player").press("l");
    await page.waitForFunction(() => document.querySelector(".etra-player__video").currentTime >= 9.5);
    await page.locator(".etra-player").press("k");
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator(".etra-player__resume").waitFor({ timeout: 20_000 });
    const resumeText = await page.locator(".etra-player__resume").innerText();
    assert.ok(resumeText.includes("نكمل من"), `${label}: resume notice — ${resumeText}`);
    await page.locator(".etra-player__big-play").click();
    await page.waitForFunction(() => {
      const v = document.querySelector(".etra-player__video");
      return v && !v.paused && v.currentTime >= 9;
    }, null, { timeout: 30_000 });
    await page.waitForTimeout(900); // دخول الصفحة المتحرّك
    await page.screenshot({ path: `${outDir}/student-resume-${label}.png` });
    results.push(`student ${label}: HLS played ${playing.w}x${playing.h}, seek/speed/quality/captions/resume ok`);
    await context.close();
  }

  // Failed session -> retry -> real playback. Keep media event bindings alive
  // across the error screen, and allow retry after the automatic retry budget.
  {
    let denied = true;
    const { context, page } = await open({ path: lessonPath, role: "student", viewport: viewports[2].size, api: {
      handle: (path) => path === "/lesson-videos/playback-session" && denied
        ? { status: 503, message: "تعذّر تجهيز المقطع مؤقتاً" } : null,
    } });
    await page.getByRole("alert").filter({ hasText: "تعذّر تجهيز المقطع مؤقتاً" }).waitFor();
    denied = false;
    await page.getByRole("button", { name: "إعادة المحاولة", exact: true }).click();
    await page.locator(".etra-player__big-play").click();
    await page.waitForFunction(() => {
      const v = document.querySelector(".etra-player__video");
      return v && !v.paused && v.currentTime > 1;
    }, null, { timeout: 30_000 });
    assert.ok(await page.getByRole("button", { name: "إيقاف مؤقّت", exact: true }).isVisible(), "retry restored media event handlers");
    await page.getByRole("button", { name: "إيقاف مؤقّت", exact: true }).click();
    assert.equal((await videoState(page)).paused, true);
    // Native fullscreen unavailable: fills the window and Escape exits it.
    await page.evaluate(() => {
      Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
      Object.defineProperty(document, "webkitFullscreenEnabled", { configurable: true, value: false });
    });
    await page.getByRole("button", { name: "ملء الشاشة", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".etra-player")?.classList.contains("etra-player--window"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".etra-player")?.getAttribute("data-fullscreen") === "false");
    results.push("session retry: playback, media events, pause and fullscreen fallback recovered");
    await context.close();
  }

  // ── ٢) انتهاء الجلسة: 403 على الأجزاء ⇒ جلسة جديدة والتشغيل يستمر ──
  {
    const { context, page, state } = await open({
      path: lessonPath,
      role: "student",
      viewport: viewports[2].size,
      api: { expireFirstToken: true },
    });
    await page.locator(".etra-player__big-play").click();
    await page.waitForFunction(() => {
      const v = document.querySelector(".etra-player__video");
      return v && !v.paused && v.currentTime > 1;
    }, null, { timeout: 30_000 });
    assert.ok(state.expiredOnce, "first token was rejected");
    assert.ok(state.sessions >= 2, `session refreshed (${state.sessions})`);
    results.push(`expired session: refreshed to ${state.sessions} sessions and kept playing`);
    await context.close();
  }

  // ── ٣) طالب بلا صلاحية: رسالة واضحة، ولا مشغّل ──
  {
    const { context, page } = await open({
      path: lessonPath,
      role: "student",
      viewport: viewports[0].size,
      api: {
        handle: (path) =>
          path === "/lesson-videos/playback-session" ? { status: 403, message: "لست مسجلاً في هذا المعسكر" } : null,
      },
    });
    const message = page.locator(".etra-player--message");
    await message.waitFor({ timeout: 20_000 });
    assert.ok((await message.innerText()).includes("لست مسجلاً"), "403 message shown");
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${outDir}/student-denied-390.png` });
    results.push("unauthorized student: denial message shown");
    await context.close();
  }

  // ── ٤) المرشد: رفع حقيقي بالأجزاء ثم حالة المعالجة ──
  const smallFile = join(work, "محاضرة قصيرة.mp4");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24", "-t", "3", "-c:v", "libx264", "-preset", "ultrafast", smallFile]);
  const fileSize = (await readFile(smallFile)).length;
  const posterFile = join(hls, "thumb.jpg");
  const posterBytes = (await readFile(posterFile)).length;
  for (const { label, size } of viewports) {
    let completed = false;
    let ready = false;
    let posterFinalized = false;
    const mentorApi = {
      putDelayMs: 1200,
      handle: (path, request) => {
        if (path === "/lesson-videos/availability")
          return { data: { enabled: true, provider: "CRANL", processingMode: "hls", maxUploadMb: 2048, quota: 10, used: 2 } };
        if (path.startsWith("/lesson-videos/mine"))
          return {
            data: completed
              ? [{ id: uploadId, provider: "CRANL", fileName: "محاضرة قصيرة.mp4", status: "PENDING", reviewNote: null, sizeMb: 1, processingStatus: ready ? "READY" : "PROCESSING", processingProgress: ready ? 100 : 40, subtitles: [] }]
              : [],
          };
        if (path === "/lesson-videos/upload" && request.method() === "POST") {
          const body = request.postDataJSON();
          assert.equal(body.sizeBytes, fileSize);
          assert.ok(body.clientRequestId, "clientRequestId sent for idempotent resume");
          return { data: { uploadId, provider: "CRANL", partSize: 8 * 1024 * 1024, partCount: 1, concurrency: 4 } };
        }
        if (path === `/lesson-videos/${uploadId}/parts` && request.method() === "GET") return { data: { uploaded: [] } };
        if (path === `/lesson-videos/${uploadId}/parts`)
          return { data: { parts: [{ partNumber: 1, size: fileSize, url: `${BUCKET}/__part/1` }] } };
        if (path === `/lesson-videos/${uploadId}/complete`) {
          completed = true;
          return { data: { id: uploadId, processingStatus: "QUEUED" } };
        }
        if (path === `/lesson-videos/${uploadId}/thumbnail/upload`) {
          const body = request.postDataJSON();
          assert.deepEqual(body, { contentType: "image/jpeg", sizeBytes: posterBytes });
          return { data: { uploadUrl: `${BUCKET}/__thumbnail/${uploadId}.jpg`, contentType: "image/jpeg", token: "thumbnail-ticket-fixture" } };
        }
        if (path === `/lesson-videos/${uploadId}/thumbnail/finalize`) {
          assert.deepEqual(request.postDataJSON(), { token: "thumbnail-ticket-fixture" });
          posterFinalized = true;
          return { data: { ok: true } };
        }
        if (path === "/courses/admin") return { data: { items: [{ id: courseId, title: "معسكر إترا لبناء الوكلاء الذكيين والأتمتة" }], total: 1 } };
        if (path === `/courses/${courseId}/structure`) return { data: structure() };
        return null;
      },
    };
    const { context, page, state } = await open({ path: "/mentor/content", role: "mentor", viewport: size, api: mentorApi });
    await page.getByRole("button", { name: /^إعطاء الوكيل القدرة على الفعل/ }).click({ timeout: 30_000 });
    const drop = page.locator(".lvu-drop");
    await drop.waitFor({ timeout: 20_000 });
    await drop.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${outDir}/mentor-dropzone-${label}.png` });
    await page.locator('.lvu-drop input[type="file"]').setInputFiles(smallFile);
    await page.locator(".lvu-file").waitFor();
    assert.ok((await page.locator(".lvu-file").innerText()).includes("محاضرة قصيرة.mp4"), "file name shown");
    await page.getByRole("button", { name: "ابدأ الرفع" }).click();
    await page.locator(".lvu-progress").waitFor({ timeout: 10_000 });
    await page.screenshot({ path: `${outDir}/mentor-uploading-${label}.png` });
    await page.locator(".lvu-status").waitFor({ timeout: 20_000 });
    assert.ok((await page.locator(".lvu-status").innerText()).includes("جارٍ تجهيز المقطع"), "processing status shown");
    assert.deepEqual(state.putBytes, [fileSize], "one part PUT with the exact file size");
    assert.ok((await overflow(page)) <= 1, `mentor ${label}: no horizontal overflow`);
    await page.screenshot({ path: `${outDir}/mentor-processing-${label}.png` });
    results.push(`mentor ${label}: multipart upload sent ${state.putBytes[0]} bytes, processing state shown`);

    // Ready mentor video: select a real JPEG, preview its decoded pixels, upload
    // to the private mock bucket and finalize using the server-issued ticket.
    ready = true;
    await page.reload();
    await page.getByRole("button", { name: /^إعطاء الوكيل القدرة على الفعل/ }).click({ timeout: 30_000 });
    const thumbnailInput = page.getByLabel("الصورة المصغّرة المخصّصة", { exact: true });
    await thumbnailInput.setInputFiles(posterFile);
    assert.equal(await thumbnailInput.evaluate((input) => input.files[0].name), "thumb.jpg", `${label}: selected poster filename`);
    const localPreview = page.getByRole("img", { name: "معاينة الصورة المصغّرة المختارة", exact: true });
    await localPreview.waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector('img[alt="معاينة الصورة المصغّرة المختارة"]');
      return image?.complete && image.naturalWidth > 0;
    });
    await page.getByRole("button", { name: "حفظ الصورة المصغّرة", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "حُفظت الصورة المصغّرة." }).last().waitFor();
    assert.equal(posterFinalized, true, `${label}: server finalize completed`);
    assert.deepEqual(state.putBytes, [fileSize, posterBytes], `${label}: exact video and thumbnail bytes reached private bucket`);
    assert.equal(await localPreview.count(), 0, `${label}: temporary preview released after save`);
    await page.screenshot({ path: `${outDir}/mentor-thumbnail-saved-${label}.png` });
    results.push(`mentor ${label}: real JPEG preview, private upload (${posterBytes} bytes), ticket finalize and success verified`);
    await context.close();
  }

  // ── ٥) الأدمن: الطابور والإحصاءات والجاهزية ──
  for (const { label, size } of viewports) {
    const row = (overrides) => ({
      id: uploadId,
      provider: "CRANL",
      fileName: "محاضرة.mp4",
      status: "PENDING",
      sizeMb: 412,
      durationSeconds: 2460,
      processingStatus: "READY",
      renditions: [{ name: "1080p" }, { name: "720p" }, { name: "480p" }, { name: "360p" }],
      createdAt: new Date().toISOString(),
      uploadedBy: { id: "m", fullName: "أحمد المرشد", email: "m@example.test" },
      lesson: { id: lessonId, title: "إعطاء الوكيل القدرة على الفعل", module: { course: { id: courseId, title: "معسكر الوكلاء" } } },
      ...overrides,
    });
    const adminApi = {
      handle: (path) => {
        if (path === "/lesson-videos/admin/pending")
          return { data: [row({}), row({ id: "55555555-5555-4555-8555-555555555555", processingStatus: "PROCESSING", processingProgress: 62, renditions: null, fileName: "الدرس الثاني.mov" }), row({ id: "66666666-6666-4666-8666-666666666666", processingStatus: "FAILED", processingErrorCode: "TIMEOUT", renditions: null }), row({ id: "77777777-7777-4777-8777-777777777777", provider: "BUNNY", processingStatus: null, renditions: null })] };
        if (path === "/lesson-videos/admin/stats")
          return { data: { storage: { videos: 9, originalsMb: 6200, renditionsMb: 3100 }, last30Days: { uploadSuccessRate: 0.92, transcodeFailureRate: 0.05, avgProcessingMs: 540000, attempts: { succeeded: 19, failed: 1, abandoned: 0 } }, queue: { depth: 2, oldestQueuedAt: null, stuck: 0 }, cleanupFailures: 0 } };
        if (path === "/lesson-videos/admin/health")
          return { data: { uploadProvider: "CRANL", processingMode: "hls", storage: { configured: true, reachable: true, error: null }, bunny: { configured: true }, workers: { online: 1 } } };
        if (path === `/lesson-videos/admin/${uploadId}/preview`) return { data: { kind: "player", session: session("token-admin") } };
        return null;
      },
    };
    const { context, page } = await open({ path: "/admin/lesson-videos", role: "admin", viewport: size, api: adminApi });
    await page.locator(".admin-stat-grid").waitFor({ timeout: 30_000 });
    const approveButtons = page.getByRole("button", { name: "اعتماد" });
    assert.equal(await approveButtons.count(), 4);
    assert.equal(await approveButtons.nth(1).isDisabled(), true, "processing row cannot be approved");
    assert.equal(await approveButtons.nth(0).isDisabled(), false, "ready row can be approved");
    await page.screenshot({ path: `${outDir}/admin-queue-${label}.png`, fullPage: true });
    if (label === "1440") {
      await page.getByRole("button", { name: "معاينة" }).first().click();
      await page.locator(".etra-player").waitFor({ timeout: 20_000 });
      await page.screenshot({ path: `${outDir}/admin-preview-1440.png` });
    }
    results.push(`admin ${label}: queue/stats/health rendered, approve gated on READY`);
    await context.close();
  }
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}

const relevant = errors.filter((e) => !/ResizeObserver|posthog|sentry/i.test(e));
assert.deepEqual(relevant, [], `page errors:\n${relevant.join("\n")}`);
console.log(results.join("\n"));
console.log(`screenshots: ${(await readdir(outDir)).length} in ${outDir}`);
