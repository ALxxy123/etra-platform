import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";

type Account = { id: string; email: string; fullName: string; role: string };
type Run = {
  baseURL: string;
  sessionId: string;
  courseId: string;
  password: string;
  accounts: Record<"MENTOR" | "STUDENT" | "ADMIN", Account>;
};
type Actor = { context: BrowserContext; page: Page; accessToken: string };

const out = (name: string) => join(process.env.LIVE_CLASSROOM_PRIVATE_OUTPUT!, name);
const measurements: Record<string, unknown> = {};

/** Inbound video statistics over a fixed window, read from the browser's own WebRTC stack. */
async function inboundVideo(page: Page, windowMs = 6_000) {
  return page.evaluate(async (windowMs) => {
    const pcs = (window as unknown as { __etraPcs?: RTCPeerConnection[] }).__etraPcs ?? [];
    const read = async () => {
      const rows: { id: string; bytes: number; frames: number; width?: number; height?: number; fps?: number; lost: number; jitter?: number; codec?: string }[] = [];
      for (const pc of pcs) {
        const report = await pc.getStats();
        report.forEach((s) => {
          if (s.type === "inbound-rtp" && s.kind === "video")
            rows.push({
              id: s.id, bytes: s.bytesReceived ?? 0, frames: s.framesDecoded ?? 0, width: s.frameWidth, height: s.frameHeight, fps: s.framesPerSecond,
              lost: s.packetsLost ?? 0, jitter: s.jitter,
              codec: s.codecId ? (report.get(s.codecId) as { mimeType?: string } | undefined)?.mimeType : undefined,
            });
        });
      }
      return rows;
    };
    const a = await read();
    await new Promise((r) => setTimeout(r, windowMs));
    const b = await read();
    return b
      .map((row) => {
        const prev = a.find((x) => x.id === row.id);
        if (!prev) return null;
        return {
          width: row.width,
          height: row.height,
          fps: row.fps,
          kbps: Math.round(((row.bytes - prev.bytes) * 8) / windowMs),
          framesInWindow: row.frames - prev.frames,
          packetsLostInWindow: row.lost - prev.lost,
          jitterMs: row.jitter != null ? Math.round(row.jitter * 1000) : undefined,
          codec: row.codec,
        };
      })
      .filter((row) => row && row.framesInWindow > 0);
  }, windowMs);
}

test("real ETRA classroom + meeting: auth, PostgreSQL, LiveKit media, moderation, chat and recovery", async ({ browser }) => {
  test.setTimeout(420_000);
  const path = process.env.LIVE_CLASSROOM_PRIVATE_DATA;
  if (!path) throw new Error("Run pnpm test:classroom:real to create isolated services first");
  const run: Run = JSON.parse(readFileSync(path, "utf8"));
  if (new URL(run.baseURL).hostname !== "127.0.0.1") throw new Error("Real private tests require a loopback application");
  const contexts: BrowserContext[] = [];

  async function open(): Promise<{ context: BrowserContext; page: Page }> {
    const context = await browser.newContext({ baseURL: run.baseURL, permissions: ["camera", "microphone"] });
    contexts.push(context);
    // Capture peer connections for measurement only (no credentials are read).
    await context.addInitScript(() => {
      const Native = window.RTCPeerConnection;
      const list: RTCPeerConnection[] = [];
      (window as unknown as { __etraPcs: RTCPeerConnection[] }).__etraPcs = list;
      window.RTCPeerConnection = function (this: unknown, ...args: ConstructorParameters<typeof RTCPeerConnection>) {
        const pc = new Native(...args);
        list.push(pc);
        return pc;
      } as unknown as typeof RTCPeerConnection;
      window.RTCPeerConnection.prototype = Native.prototype;
    });
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const safe = message
        .text()
        .replace(/([?&](?:access_token|token)=)[^&\s'"]+/gi, "$1[redacted]")
        .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, "[redacted-jwt]");
      console.log("Browser error:", safe);
    });
    return { context, page };
  }
  async function login(role: "MENTOR" | "STUDENT" | "ADMIN"): Promise<Actor> {
    const { context, page } = await open();
    const response = await context.request.post("/api/auth/login", {
      headers: { Origin: run.baseURL },
      data: { email: run.accounts[role].email, password: run.password },
    });
    expect(response.status()).toBe(200);
    const session = (await response.json()).data;
    await context.addInitScript((session) => {
      sessionStorage.setItem("etra-auth", "1");
      sessionStorage.setItem("etra-access-token", session.accessToken);
      sessionStorage.setItem("etra-user", JSON.stringify(session.user));
      localStorage.setItem("etra-role", session.user.role.toLowerCase());
    }, session);
    return { context, page, accessToken: session.accessToken as string };
  }
  const api = (actor: Actor, method: "GET" | "POST" | "DELETE", url: string, data?: unknown) =>
    actor.context.request.fetch(`/api${url}`, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, Origin: run.baseURL }, ...(data !== undefined ? { data } : {}) });
  const connected = (page: Page) => expect(page.locator(".room-conn").filter({ hasText: /^\s*متصل\s*$/ }).first()).toBeVisible({ timeout: 40_000 });
  const firstVideoPlaying = (page: Page) =>
    expect
      .poll(() => page.locator(".room-root video").evaluateAll((videos) => videos.some((v) => (v as HTMLVideoElement).readyState >= 2 && (v as HTMLVideoElement).videoWidth > 0)), { timeout: 40_000 })
      .toBe(true);

  const apiRequire = createRequire(new URL("../../api/package.json", import.meta.url));
  const { RoomServiceClient } = apiRequire("livekit-server-sdk");
  const sfu = new RoomServiceClient(process.env.LIVEKIT_URL!.replace(/^ws:/, "http:"), process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET);

  try {
    const instructor = await login("MENTOR");
    const student = await login("STUDENT");
    const admin = await login("ADMIN");
    const classroom = `/live-classroom/${run.sessionId}`;

    await test.step("instructor starts, previews devices and publishes camera + microphone", async () => {
      await instructor.page.goto(`/mentor/classroom/${run.sessionId}`);
      await instructor.page.getByRole("button", { name: "بدء الفصل", exact: true }).click();
      await expect(instructor.page.getByRole("heading", { name: "جاهز للدخول؟" })).toBeVisible();
      await expect(instructor.page.getByRole("meter", { name: "مستوى الميكروفون" })).toBeVisible();
      await instructor.page.getByRole("button", { name: "تشغيل الكاميرا" }).click();
      await expect(instructor.page.locator(".room-prejoin video")).toBeVisible();
      await instructor.page.screenshot({ path: out("instructor-prejoin.png") });
      await instructor.page.getByRole("button", { name: "دخول الفصل", exact: true }).click();
      await connected(instructor.page);
    });

    await test.step("student enters subscribe-only, receives real video and audio", async () => {
      await student.page.goto(`/student/classroom/${run.sessionId}`);
      await student.page.getByRole("button", { name: "دخول الفصل", exact: true }).click();
      await connected(student.page);
      await firstVideoPlaying(student.page);
      await expect.poll(() => student.page.locator(".room-root audio").count(), { timeout: 15_000 }).toBeGreaterThan(0);
      await expect
        .poll(() => student.page.locator(".room-root audio").first().evaluate((a: HTMLAudioElement) => a.currentTime), { timeout: 15_000 })
        .toBeGreaterThan(0.2);
      await expect(student.page.getByRole("button", { name: "تشغيل الميكروفون" })).toHaveCount(0);
      await expect(student.page.getByRole("button", { name: "مشاركة الشاشة" })).toHaveCount(0);
      const state = await api(instructor, "GET", classroom);
      const roomName = (await state.json()).data.roomName;
      const peers: { identity: string; attributes?: Record<string, string>; permission?: { canPublish: boolean; canSubscribe: boolean; canPublishData: boolean } }[] = await sfu.listParticipants(roomName);
      expect(peers.find((p) => p.identity === `etra-${run.accounts.STUDENT.id}`)).toMatchObject({
        // The platform photo travels as a server-signed attribute, not from the browser.
        attributes: { role: "student", avatar: "/mentors/ahmed-mubaraki.webp" },
        permission: { canPublish: false, canSubscribe: true, canPublishData: false },
      });
      expect(peers.find((p) => p.identity === `etra-${run.accounts.MENTOR.id}`)?.attributes?.role).toBe("host");
      measurements.cameraInbound = await inboundVideo(student.page);
      await student.page.screenshot({ path: out("student-desktop-camera.png") });
    });

    await test.step("chat and questions are delivered by the server to a subscribe-only student", async () => {
      await student.page.getByRole("button", { name: "المحادثة" }).click();
      await student.page.getByRole("radio", { name: "سؤال" }).click();
      await student.page.getByLabel("نص الرسالة").fill("ما الفرق بين TCP و UDP؟ <b>test</b>");
      await student.page.getByRole("button", { name: "إرسال" }).click();
      await instructor.page.getByRole("button", { name: "المحادثة" }).click();
      const question = instructor.page.locator(".room-message--question").filter({ hasText: "ما الفرق بين TCP" });
      await expect(question).toBeVisible({ timeout: 15_000 });
      await expect(question.locator("b")).toHaveCount(0); // rendered as text, never HTML
      await question.getByRole("button", { name: "تمت الإجابة" }).click();
      await expect(student.page.locator(".room-message--question .room-badge--ok")).toBeVisible({ timeout: 15_000 });
      await instructor.page.getByRole("radio", { name: "إعلان" }).click();
      await instructor.page.getByLabel("نص الرسالة").fill("استراحة خمس دقائق بعد هذا المثال");
      await instructor.page.getByRole("button", { name: "إرسال" }).click();
      await expect(student.page.locator(".room-announcement")).toContainText("استراحة خمس دقائق", { timeout: 15_000 });
      await student.page.getByRole("button", { name: "رفع اليد" }).click();
      await instructor.page.getByRole("button", { name: "المشاركون" }).click();
      await expect(instructor.page.getByRole("button", { name: `خفض يد ${run.accounts.STUDENT.fullName}` })).toBeVisible({ timeout: 15_000 });
      // The student's platform photo is shown in the list; the mentor (no photo) gets an initial.
      await expect(instructor.page.locator('.room-person .room-avatar img[src*="ahmed-mubaraki"]')).toBeVisible();
      await expect(instructor.page.locator(".room-person .room-avatar span").first()).toBeVisible();
      await instructor.page.screenshot({ path: out("instructor-participants-photos.png") });
      await instructor.page.getByRole("button", { name: `خفض يد ${run.accounts.STUDENT.fullName}` }).click();
      await expect(student.page.getByRole("button", { name: "رفع اليد" })).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
    });

    await test.step("the host grants a student screen sharing live, the room is not rotated, and withdrawing stops it", async () => {
      const name = run.accounts.STUDENT.fullName;
      const studentIdentity = `etra-${run.accounts.STUDENT.id}`;
      const roomBefore = (await (await api(instructor, "GET", classroom)).json()).data.roomName;
      await expect(student.page.getByRole("button", { name: "مشاركة الشاشة" })).toHaveCount(0);
      await instructor.page.getByRole("button", { name: `السماح لـ${name} بمشاركة الشاشة` }).click();
      // The student's toolbar gains the controls without reconnecting.
      await expect(student.page.getByRole("button", { name: "مشاركة الشاشة" })).toBeVisible({ timeout: 15_000 });
      await expect(student.page.getByRole("button", { name: "تشغيل الميكروفون" })).toBeVisible();
      const granted = (await sfu.listParticipants(roomBefore)).find((p: { identity: string }) => p.identity === studentIdentity) as { permission?: { canPublish: boolean; canPublishSources: number[] } } | undefined;
      expect(granted?.permission?.canPublish).toBe(true);
      expect(granted?.permission?.canPublishSources).toEqual(expect.arrayContaining([3]));
      // The reconciler runs every few seconds and rotates a room on any permission
      // it does not expect. A grant must be one it expects.
      await new Promise((r) => setTimeout(r, 12_000));
      expect((await (await api(instructor, "GET", classroom)).json()).data.roomName).toBe(roomBefore);
      await expect(student.page.locator(".room-conn").filter({ hasText: /^\s*متصل\s*$/ }).first()).toBeVisible();

      await student.page.evaluate(() => {
        document.title = "ETRA private classroom capture";
      });
      await student.page.getByRole("button", { name: "مشاركة الشاشة" }).click();
      await expect(student.page.getByRole("button", { name: "إيقاف المشاركة" })).toBeVisible({ timeout: 20_000 });
      const shared = instructor.page.locator(".room-screen video");
      await expect(shared).toHaveCount(1, { timeout: 20_000 });
      await expect.poll(() => shared.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
      await instructor.page.screenshot({ path: out("instructor-sees-student-share.png") });

      await instructor.page.getByRole("button", { name: `إيقاف مشاركة ${name} للشاشة` }).click();
      await expect(shared).toHaveCount(0, { timeout: 20_000 });
      await expect(student.page.getByRole("button", { name: "مشاركة الشاشة" })).toHaveCount(0, { timeout: 15_000 });
      await expect(student.page.getByRole("button", { name: "تشغيل الميكروفون" })).toHaveCount(0);
    });

    await test.step("polls: the host publishes, a student votes, counts arrive live and nobody sees who voted", async () => {
      await instructor.page.getByRole("button", { name: "المحادثة" }).click();
      await instructor.page.getByRole("button", { name: "إنشاء تصويت" }).click();
      await instructor.page.getByLabel("السؤال").fill("هل الشرح واضح حتى الآن؟");
      await instructor.page.getByRole("button", { name: "مدى الوضوح" }).click();
      await instructor.page.getByRole("button", { name: "نشر التصويت للجميع" }).click();
      const studentPoll = student.page.getByRole("region", { name: "تصويت: هل الشرح واضح حتى الآن؟" });
      await expect(studentPoll).toBeVisible({ timeout: 15_000 });
      // Results stay hidden until the student votes.
      await expect(studentPoll.locator(".room-poll__share")).toHaveCount(0);
      await studentPoll.getByRole("button", { name: "واضح", exact: true }).click();
      await expect(studentPoll.getByRole("button", { name: /واضح.*١٠٠٪/ })).toBeVisible({ timeout: 15_000 });
      const hostPoll = instructor.page.getByRole("region", { name: "تصويت: هل الشرح واضح حتى الآن؟" });
      await expect(hostPoll).toContainText("١ صوت", { timeout: 15_000 });
      await instructor.page.screenshot({ path: out("instructor-poll.png") });
      await student.page.screenshot({ path: out("student-poll.png") });
      // The API returns counts only — never voter identities.
      const listed = JSON.stringify((await (await api(instructor, "GET", `${classroom}/polls`)).json()).data);
      expect(listed).not.toContain(run.accounts.STUDENT.id);
      await hostPoll.getByRole("button", { name: "إنهاء التصويت" }).click();
      // The latest poll stays on screen with its final result after closing.
      await expect(studentPoll).toContainText("انتهى التصويت", { timeout: 15_000 });
      await expect(studentPoll).toContainText("النتائج النهائية");
      // Leave the host where later steps expect them: the people panel.
      await instructor.page.getByRole("button", { name: "المشاركون" }).click();
    });

    await test.step("screen share takes the stage with readable scaling, zoom, focus and fullscreen", async () => {
      await instructor.page.evaluate(() => {
        document.title = "ETRA private classroom capture";
      });
      await instructor.page.getByRole("button", { name: "مشاركة الشاشة" }).click();
      await expect(instructor.page.getByRole("button", { name: "إيقاف المشاركة" })).toBeVisible({ timeout: 20_000 });
      const screen = student.page.locator(".room-screen video");
      await expect(screen).toHaveCount(1, { timeout: 20_000 });
      await expect.poll(() => screen.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
      await expect(student.page.locator(".room-pip")).toBeVisible();
      measurements.screenShareInbound = await inboundVideo(student.page, 8_000);
      await student.page.screenshot({ path: out("student-desktop-screenshare.png") });
      await student.page.getByRole("button", { name: "تكبير" }).click();
      await expect(student.page.locator(".room-screen__zoom")).toHaveText("100٪");
      await student.page.getByRole("button", { name: "ملاءمة للشاشة" }).click();
      await student.page.getByRole("button", { name: "وضع التركيز" }).click();
      await expect(student.page.locator(".room-top")).toHaveCount(0);
      await expect(student.page.locator(".room-panel")).toHaveCount(0);
      await student.page.screenshot({ path: out("student-focus-mode.png") });
      await student.page.getByRole("button", { name: "الخروج من وضع التركيز" }).click();
      await student.page.getByRole("button", { name: "ملء الشاشة" }).click();
      // Native fullscreen resolves asynchronously; wait for either outcome before branching.
      await expect
        .poll(() => student.page.evaluate(() => !!document.fullscreenElement || !!document.querySelector(".room-shell--immersive")), { timeout: 10_000 })
        .toBe(true);
      const full = await student.page.evaluate(() => !!document.fullscreenElement);
      measurements.fullscreenNative = full;
      if (full) {
        await student.page.screenshot({ path: out("student-fullscreen.png") });
        await student.page.getByRole("button", { name: "الخروج من ملء الشاشة" }).click();
        await expect.poll(() => student.page.evaluate(() => !!document.fullscreenElement)).toBe(false);
      } else {
        await expect(student.page.locator(".room-shell--immersive")).toBeVisible();
        await student.page.screenshot({ path: out("student-fullscreen-fallback.png") });
        await student.page.getByRole("button", { name: "الخروج من وضع التركيز" }).click();
      }
      await student.page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => student.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await student.page.screenshot({ path: out("student-mobile-screenshare.png") });
      await student.page.setViewportSize({ width: 844, height: 390 });
      await student.page.screenshot({ path: out("student-mobile-landscape.png") });
      await student.page.setViewportSize({ width: 1280, height: 720 });
      await instructor.page.screenshot({ path: out("instructor-desktop-sharing.png") });
      await instructor.page.getByRole("button", { name: "إيقاف المشاركة" }).click();
      await expect(student.page.locator(".room-screen video")).toHaveCount(0, { timeout: 15_000 });
      await expect(student.page.locator(".room-toast").filter({ hasText: "مشاركة الشاشة" }).first()).toBeVisible({ timeout: 10_000 });
    });

    await test.step("admin joins visibly, the host mutes them remotely (no remote unmute exists)", async () => {
      await admin.page.goto(`/admin/classroom/${run.sessionId}`);
      await expect(admin.page.getByText("دخولك ظاهر لجميع المشاركين")).toBeVisible();
      await admin.page.getByRole("button", { name: "دخول الفصل", exact: true }).click();
      await connected(admin.page);
      await expect(student.page.locator(".room-toast").filter({ hasText: "من إدارة إترا" }).first()).toBeVisible({ timeout: 15_000 });
      const muteAdmin = instructor.page.getByRole("button", { name: `كتم ${run.accounts.ADMIN.fullName}` });
      await expect(muteAdmin).toBeVisible({ timeout: 20_000 });
      await muteAdmin.click();
      await expect(admin.page.locator(".room-toast").filter({ hasText: "كتم المضيف الميكروفون" }).first()).toBeVisible({ timeout: 15_000 });
      await expect(admin.page.getByRole("button", { name: "تشغيل الميكروفون" })).toBeVisible();
      // The admin center reads the reconciler's SFU snapshot (<= 5 s old) by design.
      const liveRoom = async () =>
        ((await (await api(admin, "GET", "/live-admin/overview")).json()).data.live as { id: string; live: { participants: number; adminPresent: boolean } }[]).find((r) => r.id === run.sessionId)?.live;
      await expect.poll(liveRoom, { timeout: 15_000 }).toMatchObject({ participants: 3, adminPresent: true });
      const audit = await (await api(admin, "GET", `/live-admin/rooms/classroom/${run.sessionId}`)).json();
      expect(audit.data.audit.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(["ROOM_STARTED", "ADMIN_JOINED", "TRACK_MUTED"]));
      await admin.page.getByRole("button", { name: "مغادرة" }).click();
      await admin.page.getByRole("menuitem", { name: /مغادرة فقط/ }).click();
    });

    await test.step("network loss is reported honestly and recovers without a manual JWT", async () => {
      await student.context.setOffline(true);
      await expect(student.page.locator(".room-conn--warn, .room-conn--bad, .room-state--network").first()).toBeVisible({ timeout: 30_000 });
      await student.context.setOffline(false);
      const recovered = Date.now();
      await connected(student.page).catch(async () => {
        // If LiveKit gave up during the outage, the bounded re-admission or the visible button recovers.
        const retry = student.page.getByRole("button", { name: /إعادة المحاولة|دخول الفصل/ }).first();
        if (await retry.isVisible()) await retry.click();
        await connected(student.page);
      });
      measurements.networkRecoveryMs = Date.now() - recovered;
      await firstVideoPlaying(student.page);
    });

    await test.step("blocking rotates the room; the instructor is re-admitted automatically and the student is denied", async () => {
      await instructor.page.getByRole("button", { name: `إيقاف وصول ${run.accounts.STUDENT.fullName}` }).click();
      await instructor.page.getByRole("button", { name: "تأكيد" }).click();
      await expect(student.page.getByRole("heading", { name: "لا يمكنك الدخول" })).toBeVisible({ timeout: 30_000 });
      const denied = await api(student, "POST", `${classroom}/token`, {});
      expect(denied.status()).toBe(403);
      await connected(instructor.page); // auto re-admission into the rotated room
      await instructor.page.getByText("إدارة الوصول").click();
      await instructor.page.getByRole("button", { name: "السماح بالدخول" }).click();
      await student.page.getByRole("button", { name: "إعادة المحاولة" }).click();
      await expect(student.page.getByRole("button", { name: "دخول الفصل", exact: true })).toBeVisible({ timeout: 20_000 });
      await student.page.getByRole("button", { name: "دخول الفصل", exact: true }).click();
      await connected(student.page);
      await firstVideoPlaying(student.page);
    });

    await test.step("attendance is recorded from real media admission", async () => {
      const attendee = await api(student, "GET", `/sessions/${run.sessionId}`);
      expect(attendee.status()).toBe(200);
      expect((await attendee.json()).data.participants.find((p: { studentId: string }) => p.studentId === run.accounts.STUDENT.id).attended).toBe(true);
    });

    let meetingId = "";
    await test.step("admin creates an independent meeting; a guest waits in the lobby and is admitted", async () => {
      const created = await api(admin, "POST", "/live-meetings", {
        title: "اجتماع مراجعة تقنية",
        hostId: run.accounts.MENTOR.id,
        inviteeIds: [run.accounts.STUDENT.id],
        allowGuests: true,
        lobbyEnabled: true,
        participantsCanShare: false,
      });
      expect(created.status()).toBe(201);
      meetingId = (await created.json()).data.id;
      const link = (await (await api(admin, "POST", `/live-meetings/${meetingId}/links`, { expiresInHours: 1, maxUses: 3, allowGuests: true })).json()).data;
      expect(link.path).toMatch(/^\/meet\/join\/[A-Za-z0-9_-]{43}$/);
      expect((await api(instructor, "POST", `/live-meetings/${meetingId}/start`, {})).status()).toBe(200);

      await instructor.page.goto(`/meet/${meetingId}`);
      await instructor.page.getByRole("button", { name: "دخول الاجتماع" }).click();
      await connected(instructor.page);

      const guest = await open();
      await guest.page.goto(link.path);
      await expect(guest.page.getByRole("heading", { name: "ما اسمك؟" })).toBeVisible({ timeout: 15_000 });
      await guest.page.getByLabel("اسمك كما سيظهر للمشاركين").fill("ضيف الشريك");
      await guest.page.getByRole("button", { name: "طلب الانضمام" }).click();
      await expect(guest.page.getByRole("heading", { name: "أنت في غرفة الانتظار" })).toBeVisible({ timeout: 20_000 });
      await guest.page.screenshot({ path: out("meeting-guest-lobby.png") });
      // The people panel is open by default at desktop width (≥ 1100 px).
      await expect(instructor.page.locator(".room-lobby")).toContainText("ضيف الشريك", { timeout: 20_000 });
      await instructor.page.locator(".room-lobby").getByRole("button", { name: "قبول" }).click();
      await expect(guest.page.getByRole("button", { name: "دخول الاجتماع" })).toBeVisible({ timeout: 20_000 });
      await guest.page.getByRole("button", { name: "دخول الاجتماع" }).click();
      await connected(guest.page);
      await firstVideoPlaying(guest.page).catch(() => undefined);

      await student.page.goto(`/meet/${meetingId}`);
      await student.page.getByRole("button", { name: "دخول الاجتماع" }).click();
      await connected(student.page);
      const status = (await (await api(instructor, "GET", `/live-meetings/${meetingId}`)).json()).data;
      const peers: { identity: string; attributes?: Record<string, string>; permission?: { canPublish: boolean; canPublishSources: number[] } }[] = await sfu.listParticipants(status.roomName);
      const guestPeer = peers.find((p) => p.identity.startsWith("guest-"));
      expect(guestPeer?.attributes?.role).toBe("guest");
      expect(guestPeer?.permission?.canPublish).toBe(true);
      expect(peers.find((p) => p.identity === `etra-${run.accounts.STUDENT.id}`)?.attributes?.role).toBe("participant");
      await instructor.page.screenshot({ path: out("meeting-host-desktop.png") });
      await guest.page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => guest.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await guest.page.screenshot({ path: out("meeting-guest-mobile.png") });

      // A forwarded link is not an admin credential; a forged one is rejected.
      const forged = await guest.context.request.post("/api/live-meetings/guest/join", { headers: { Origin: run.baseURL }, data: { invite: "A".repeat(43), displayName: "مزيف" } });
      expect(forged.status()).toBe(404);
      const noKey = await guest.context.request.get(`/api/live-meetings/guest/${meetingId}`);
      expect(noKey.status()).toBe(401);

      await instructor.page.getByRole("button", { name: "مغادرة" }).click();
      await instructor.page.getByRole("menuitem", { name: /إنهاء الاجتماع للجميع/ }).click();
      await instructor.page.getByRole("button", { name: "نعم، إنهاء للجميع" }).click();
      await expect(guest.page.getByRole("heading", { name: "انتهى الاجتماع" })).toBeVisible({ timeout: 30_000 });
      const reuse = await guest.context.request.post("/api/live-meetings/guest/join", { headers: { Origin: run.baseURL }, data: { invite: link.path.split("/").pop(), displayName: "بعد النهاية" } });
      // The real link holder is told why: the meeting ended (410), not a bare 404.
      expect(reuse.status()).toBe(410);
    });

    await test.step("admin control center lists live and ended rooms; ending the classroom reaches every participant", async () => {
      await student.page.goto(`/student/classroom/${run.sessionId}`);
      await student.page.getByRole("button", { name: "دخول الفصل", exact: true }).click({ timeout: 20_000 });
      await connected(student.page);
      await admin.page.goto("/admin/live");
      await expect(admin.page.getByRole("heading", { name: "إدارة البث والاجتماعات" })).toBeVisible();
      await expect(admin.page.locator(".live-card").first()).toBeVisible({ timeout: 20_000 });
      await admin.page.screenshot({ path: out("admin-live-center.png"), fullPage: true });
      // The PostgreSQL suite leaves its own classroom in this disposable database; target ours by title.
      await admin.page.locator(".live-card").filter({ hasText: "فصل إترا الحقيقي الخاص" }).getByRole("button", { name: "إنهاء للجميع" }).click();
      await admin.page.getByRole("button", { name: "نعم، إنهاء" }).click();
      await expect(student.page.getByRole("heading", { name: "انتهى الفصل" })).toBeVisible({ timeout: 30_000 });
      await admin.page.getByRole("tab", { name: /السجل/ }).click();
      await expect(admin.page.locator(".live-table")).toContainText("اجتماع مراجعة تقنية");
      await admin.page.goto(`/admin/meetings/${meetingId}`);
      await admin.page.screenshot({ path: out("admin-meeting-detail.png"), fullPage: true });
    });

    await test.step("Google-Meet-style: an admin starts a meeting in one click and anyone with the link asks to join", async () => {
      await admin.page.goto("/admin/meetings");
      await admin.page.getByLabel("العنوان (اختياري)").fill("اجتماع فوري برابط");
      await admin.page.getByRole("button", { name: "ابدأ الآن" }).click();
      await expect(admin.page).toHaveURL(/\/meet\/[0-9a-f-]{36}$/, { timeout: 20_000 });
      const quickId = admin.page.url().split("/").pop()!;
      await admin.page.getByRole("button", { name: "دخول الاجتماع", exact: true }).click();
      await connected(admin.page);
      // Alone in a fresh meeting: the link is offered at once.
      const ready = admin.page.locator(".room-ready");
      await expect(ready.locator("code")).toContainText("/meet/join/", { timeout: 15_000 });
      await admin.page.screenshot({ path: out("meeting-admin-ready.png") });
      const shareUrl = (await ready.locator("code").textContent())!.trim();
      // Copying again gives the same link (it is derived, not shown-once).
      const again = await api(admin, "GET", `/live-meetings/${quickId}/share-link`);
      expect(new URL(shareUrl).pathname).toBe((await again.json()).data.path);
      // Only admins can obtain it: the host role alone is not enough.
      expect((await api(instructor, "GET", `/live-meetings/${quickId}/share-link`)).status()).toBe(403);

      // Someone with no ETRA account at all: a "start now" meeting accepts guests
      // by default, so the same link asks for a name and puts them in the lobby.
      const outsider = await open();
      await outsider.page.goto(new URL(shareUrl).pathname);
      await expect(outsider.page.getByRole("heading", { name: "ما اسمك؟" })).toBeVisible({ timeout: 15_000 });
      await outsider.page.getByLabel("اسمك كما سيظهر للمشاركين").fill("زائر بلا حساب");
      await outsider.page.getByRole("button", { name: "طلب الانضمام" }).click();
      await expect(outsider.page.getByRole("heading", { name: "أنت في غرفة الانتظار" })).toBeVisible({ timeout: 20_000 });
      await outsider.page.screenshot({ path: out("meeting-outsider-lobby.png") });

      await student.page.goto(new URL(shareUrl).pathname);
      await expect(student.page).toHaveURL(new RegExp(`/meet/${quickId}$`), { timeout: 20_000 });
      await expect(student.page.getByRole("heading", { name: "أنت في غرفة الانتظار" })).toBeVisible({ timeout: 20_000 });
      const seats = (await (await api(admin, "GET", `/live-meetings/${quickId}`)).json()).data.seats as { id: string; userId: string | null; status: string }[];
      const waiting = seats.find((s) => s.userId === run.accounts.STUDENT.id && s.status === "PENDING")!;
      expect(waiting).toBeTruthy();
      expect((await api(admin, "POST", `/live-meetings/${quickId}/seats/${waiting.id}/decision`, { decision: "ADMIT" })).ok()).toBe(true);
      await student.page.getByRole("button", { name: "دخول الاجتماع", exact: true }).click({ timeout: 30_000 });
      await connected(student.page);
      // Someone joined: the "ready" card steps aside; the link stays in the participants panel.
      await expect(ready).toHaveCount(0, { timeout: 15_000 });
      // The people panel opens by default at desktop width; open it only if closed.
      const invite = admin.page.getByLabel("دعوة أشخاص");
      if (!(await invite.isVisible())) await admin.page.getByRole("button", { name: "المشاركون" }).click();
      await expect(invite.locator("code")).toContainText("/meet/join/");
      await admin.page.screenshot({ path: out("meeting-admin-invite-panel.png") });
      await api(admin, "POST", `/live-meetings/${quickId}/end`, {});
    });
  } finally {
    writeFileSync(out("measurements.json"), JSON.stringify(measurements, null, 2));
    await Promise.all(contexts.map((context) => context.close()));
  }
});
