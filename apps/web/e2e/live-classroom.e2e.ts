import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { signIn, mockApi, expectNoHorizontalOverflow, waitForCall, COURSE_ID, bootcampFixture } from "./fixtures";

const ID = "22222222-2222-4222-8222-222222222222";
const MEETING = "33333333-3333-4333-8333-333333333333";
const SHOTS = join(process.cwd(), "tmp", "lc2-shots");

async function shot(page: Page, info: TestInfo, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${info.project.name}-${name}.png`), fullPage: false });
}

const status = {
  kind: "CLASSROOM",
  title: "الفصل التجريبي لإترا",
  bootcampTitle: "معسكر الشبكات",
  hostName: "م. سارة",
  state: "RUNNING",
  roomName: "fixture-room",
  canManage: false,
  canPublish: false,
  myRole: "student",
  myIdentity: "etra-11111111-1111-4111-8111-111111111111",
  me: { name: "ريم العتيبي", avatarUrl: "/mentors/ahmed-mubaraki.webp" },
  startAt: new Date(Date.now() - 60_000).toISOString(),
  endAt: new Date(Date.now() + 3_600_000).toISOString(),
};

test("student pre-join requests no capture, explains token errors and leaves to the dashboard", async ({ page, context }, info) => {
  await signIn(context, "STUDENT");
  let captureRequests = 0;
  await context.exposeBinding("captureRequested", () => {
    captureRequests++;
  });
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      await (window as unknown as { captureRequested: () => Promise<void> }).captureRequested();
      throw new Error("Students must not capture media");
    };
  });
  await mockApi(context, ({ path }) => (path === `/live-classroom/${ID}` ? status : undefined));
  await context.route(`**/api/live-classroom/${ID}/token`, (route) =>
    route.fulfill({ status: 403, json: { error: { message: "تم إيقاف وصولك لهذا الفصل" } } }),
  );
  await page.goto(`/student/classroom/${ID}`);
  await expect(page.getByRole("heading", { name: status.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: "جاهز للدخول؟" })).toBeVisible();
  // Dedicated room: the dashboard sidebar is not rendered at all.
  await expect(page.locator(".dash-sidebar")).toHaveCount(0);
  // You see how you will appear: platform name and photo before entering.
  await expect(page.getByLabel("هويتك في الغرفة")).toContainText("ريم العتيبي");
  await expect(page.locator('.room-identity img[src*="ahmed-mubaraki"]')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "student-prejoin");
  await page.getByRole("button", { name: "اختبار السماعة" }).click();
  await expect(page.getByRole("status").filter({ hasText: /النغمة/ })).toBeVisible();
  await page.getByRole("button", { name: "دخول الفصل", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "تم إيقاف وصولك" })).toBeVisible();
  expect(captureRequests).toBe(0);
  await expect(page.getByRole("button", { name: "بدء الفصل", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "لوحتي" }).click();
  await expect(page).toHaveURL(/\/student\/bootcamps\/?$/);
});

test("instructor starts from an honest waiting state into a publisher pre-join", async ({ page, context }, info) => {
  await signIn(context, "MENTOR");
  let current = { ...status, state: "WAITING", canManage: true, canPublish: true, myRole: "host", participants: [{ userId: "s1", identity: "etra-s1", fullName: "طالبة التجربة" }], blockedUserIds: [] as string[] };
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === `/live-classroom/${ID}/start` && method === "POST") current = { ...current, state: "RUNNING" };
    if (path === `/live-classroom/${ID}` || path === `/live-classroom/${ID}/start`) return current;
    return undefined;
  });
  await page.goto(`/mentor/classroom/${ID}`);
  await expect(page.getByRole("heading", { name: "لم يبدأ الفصل بعد" })).toBeVisible();
  await shot(page, info, "instructor-waiting");
  await page.getByRole("button", { name: "بدء الفصل", exact: true }).click();
  await waitForCall(calls, "POST", `/live-classroom/${ID}/start`);
  await expect(page.getByRole("heading", { name: "جاهز للدخول؟" })).toBeVisible();
  await expect(page.getByRole("button", { name: /الميكروفون/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /الكاميرا/ }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "instructor-prejoin");
});

for (const [code, title] of [
  [404, "الغرفة غير متاحة"],
  [403, "لا يمكنك الدخول"],
] as const) {
  test(`an HTTP ${code} renders an actionable state without room controls`, async ({ page, context }) => {
    await signIn(context, "STUDENT");
    await mockApi(context, () => undefined);
    await context.route(`**/api/live-classroom/${ID}`, (route) => route.fulfill({ status: code, json: { error: { message: "انتهى وصولك إلى هذا المعسكر" } } }));
    await page.goto(`/student/classroom/${ID}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("button", { name: "دخول الفصل", exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });
}

test("ended and cancelled sessions are distinguished", async ({ page, context }) => {
  await signIn(context, "STUDENT");
  let state = "ENDED";
  await mockApi(context, ({ path }) => (path === `/live-classroom/${ID}` ? { ...status, state, roomName: null } : undefined));
  await page.goto(`/student/classroom/${ID}`);
  await expect(page.getByRole("heading", { name: "انتهى الفصل" })).toBeVisible();
  state = "CANCELLED";
  await page.reload();
  await expect(page.getByRole("heading", { name: "أُلغيت هذه الجلسة" })).toBeVisible();
});

test("students see one entry per session: the built-in classroom or the external link", async ({ page, context }) => {
  await signIn(context, "STUDENT");
  const bootcamp = bootcampFixture({ state: "RUNNING", enrollmentOpen: false });
  const EXTERNAL_ID = "99999999-9999-4999-8999-999999999999";
  await mockApi(context, ({ path }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: false };
    if (path === `/courses/bootcamps/${COURSE_ID}/enrolled`)
      return {
        ...bootcamp,
        sessions: [
          { id: ID, title: status.title, status: "SCHEDULED", delivery: "ETRA_LIVE", startAt: new Date(Date.now() - 60_000).toISOString(), endAt: new Date(Date.now() + 3_600_000).toISOString(), meetingUrl: null },
          { id: EXTERNAL_ID, title: "جلسة زووم", status: "SCHEDULED", delivery: "EXTERNAL", startAt: new Date(Date.now() + 5 * 60_000).toISOString(), endAt: new Date(Date.now() + 3_700_000).toISOString(), meetingUrl: "https://example.test/existing-meeting" },
        ],
      };
    if (path === `/enrollments/${COURSE_ID}/progress`) return { progressPercent: 0, lessonProgress: [] };
    if (path === `/courses/${COURSE_ID}/structure`) return { modules: [] };
    return undefined;
  });
  await page.goto(`/student/bootcamps/${COURSE_ID}`);
  await expect(page.getByRole("link", { name: /ادخل الفصل المباشر/ }).first()).toHaveAttribute("href", `/student/classroom/${ID}`);
  await expect(page.locator('a[href="https://example.test/existing-meeting"]').first()).toBeVisible();
  // No duplicate classroom button next to an external session.
  await expect(page.locator(`a[href="/student/classroom/${EXTERNAL_ID}"]`)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

const overview = () => ({
  generatedAt: new Date().toISOString(),
  health: { healthy: true, lastSuccessAt: new Date().toISOString(), lastFailureAt: null, consecutiveFailures: 0, lastFailure: null, sfuApiLatencyMs: 14, sfuRoomCount: 2 },
  limits: { classroomParticipants: 20, meetingParticipants: 12, concurrentRooms: 4, retentionDays: 30, guestsEnabled: true },
  totals: { liveRooms: 2, liveParticipants: 9, alerts: 1 },
  live: [
    {
      kind: "CLASSROOM", id: ID, title: "أساسيات توجيه الشبكات", hostName: "م. سارة", bootcamp: { id: COURSE_ID, title: "معسكر الشبكات" },
      scheduledStart: new Date(Date.now() - 1_800_000).toISOString(), scheduledEnd: new Date(Date.now() + 1_800_000).toISOString(), startedAt: new Date(Date.now() - 1_700_000).toISOString(), max: 20,
      live: { source: "sfu", observedAt: new Date().toISOString(), participants: 7, publishers: 1, screenSharing: true, adminPresent: false },
      quality: { source: "client", samples: 7, excellent: 5, good: 1, poor: 1, lost: 0, avgPacketLossPct: 0.8, avgJitterMs: 12, maxRttMs: 140, clientReconnects: 2, rejoins15m: 1 },
      alerts: [{ level: "warning", code: "poor_quality", message: "1 مشارك أبلغ متصفّحه عن اتصال ضعيف" }], rotations: 0,
    },
    {
      kind: "MEETING", id: MEETING, title: "مقابلة مرشد جديد", hostName: "أ. خالد", bootcamp: null,
      scheduledStart: new Date(Date.now() - 600_000).toISOString(), scheduledEnd: new Date(Date.now() + 3_000_000).toISOString(), startedAt: new Date(Date.now() - 500_000).toISOString(), max: 12,
      live: { source: "sfu", observedAt: new Date().toISOString(), participants: 2, publishers: 2, screenSharing: false, adminPresent: true },
      quality: { source: "client", samples: 0, excellent: 0, good: 0, poor: 0, lost: 0, avgPacketLossPct: null, avgJitterMs: null, maxRttMs: null, clientReconnects: 0, rejoins15m: 0 },
      alerts: [], rotations: 0,
    },
  ],
  upcoming: [{ kind: "MEETING", id: "44444444-4444-4444-8444-444444444444", title: "مراجعة الشراكة", hostName: "أ. خالد", bootcamp: null, startAt: new Date(Date.now() + 86_400_000).toISOString(), endAt: null }],
  history: [{ kind: "CLASSROOM", id: "55555555-5555-4555-8555-555555555555", title: "جلسة الأمس", hostName: "م. سارة", bootcamp: null, state: "ENDED", startedAt: new Date(Date.now() - 90_000_000).toISOString(), endedAt: new Date(Date.now() - 86_000_000).toISOString(), endReason: "SESSION_CHANGED", people: 14, interrupted: true }],
  serverMetrics: { available: false, reason: "لا يوجد مصدر قياس موثوق لمعالج وذاكرة خادم البث داخل هذا المستودع؛ لا تُعرض أرقام تقديرية." },
});

test("admin live center shows sourced health, alerts and explicit actions", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  const calls = await mockApi(context, ({ path }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: true };
    if (path === "/live-admin/overview") return overview();
    if (path === `/live-classroom/${ID}/end`) return { ...status, state: "ENDED" };
    return undefined;
  });
  await page.goto("/admin/live");
  await expect(page.getByRole("heading", { name: "إدارة البث والاجتماعات" })).toBeVisible();
  await expect(page.getByText("أساسيات توجيه الشبكات")).toBeVisible();
  await expect(page.getByText("1 مشارك أبلغ متصفّحه عن اتصال ضعيف")).toBeVisible();
  await expect(page.getByRole("link", { name: "انضمام ظاهر" }).first()).toHaveAttribute("href", `/admin/classroom/${ID}`);
  if (info.project.name === "desktop") await expect(page.locator(".dash-sidebar").getByRole("link", { name: "إدارة البث والاجتماعات" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "admin-live-center");
  await page.getByRole("button", { name: "إنهاء للجميع" }).first().click();
  await page.getByRole("button", { name: "نعم، إنهاء" }).click();
  await waitForCall(calls, "POST", `/live-classroom/${ID}/end`);
  await page.getByRole("tab", { name: /السجل/ }).click();
  await expect(page.locator(".live-table").getByText("متعثر")).toBeVisible();
});

const MEETING_PEOPLE = [
  { id: "66666666-6666-4666-8666-666666666666", fullName: "أ. خالد المضيف", email: "host@example.test", role: "MENTOR" },
  { id: "77777777-7777-4777-8777-777777777777", fullName: "ريم المدعوة", email: "reem@example.test", role: "STUDENT" },
];

function meetingRoutes() {
  return ({ path, method }: { path: string; method: string }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: true };
    if (path === "/live-admin/overview") return overview();
    if (path === "/live-meetings/candidates") return MEETING_PEOPLE;
    if (path === "/live-meetings" && method === "POST") return { kind: "MEETING", id: MEETING, title: "x", state: "WAITING", roomName: null, canManage: true, canPublish: true, seats: [], invites: [] };
    if (path === `/live-meetings/${MEETING}/start` && method === "POST") return { kind: "MEETING", id: MEETING, title: "x", state: "RUNNING", roomName: "m-1", canManage: true, canPublish: true };
    if (path === "/live-meetings" && method === "GET") return [];
    if (path === `/live-meetings/${MEETING}`) return { kind: "MEETING", id: MEETING, title: "اجتماع الفريق", state: "WAITING", roomName: null, canManage: true, canPublish: true, hostName: "أ. خالد المضيف", startAt: new Date().toISOString(), endAt: null, seats: [], invites: [], allowGuests: false, lobbyEnabled: true };
    return undefined;
  };
}

test("admin starts an instant meeting in one click and hosts it without picking a host", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  const calls = await mockApi(context, meetingRoutes());
  await page.goto("/admin/meetings");
  await expect(page.getByRole("heading", { name: "ابدأ اجتماعاً الآن" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "admin-meeting-quick");
  await page.getByLabel("العنوان (اختياري)").fill("متابعة سريعة");
  await page.getByRole("button", { name: "ابدأ الآن" }).click();
  const create = await waitForCall(calls, "POST", "/live-meetings");
  expect(create.body).toMatchObject({ title: "متابعة سريعة", inviteeIds: [], lobbyEnabled: true });
  expect(create.body).not.toHaveProperty("hostId");
  expect(create.body).not.toHaveProperty("startsAt");
  await waitForCall(calls, "POST", `/live-meetings/${MEETING}/start`);
  await expect(page).toHaveURL(new RegExp(`/meet/${MEETING}$`));
});

test("admin schedules a meeting for another host with invitees and a preset duration", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  const calls = await mockApi(context, meetingRoutes());
  await page.goto("/admin/meetings?new=1");
  await page.getByLabel("العنوان", { exact: true }).fill("اجتماع الفريق الأسبوعي");
  await page.getByRole("radio", { name: "ساعة ونصف" }).click();
  await page.getByRole("radio", { name: "مضيف آخر" }).click();
  await page.getByLabel("المضيف: بحث").fill("خالد");
  await page.getByRole("option", { name: /خالد/ }).click();
  await page.getByLabel("المدعوون (اختياري): بحث").fill("ريم");
  await page.getByRole("option", { name: /ريم/ }).click();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "admin-meeting-create");
  await page.getByRole("button", { name: "جدولة الاجتماع" }).click();
  const call = await waitForCall(calls, "POST", "/live-meetings");
  expect(call.body).toMatchObject({ title: "اجتماع الفريق الأسبوعي", hostId: MEETING_PEOPLE[0]!.id, inviteeIds: [MEETING_PEOPLE[1]!.id], lobbyEnabled: true, allowGuests: true });
  // Guests default to on when the platform allows them (the overview fixture does); they still wait in the lobby.
  const body = call.body as { startsAt: string; endsAt: string };
  expect(new Date(body.endsAt).getTime() - new Date(body.startsAt).getTime()).toBe(90 * 60_000);
  await expect(page).toHaveURL(new RegExp(`/admin/meetings/${MEETING}$`));
});

test("an instant meeting from the full form is hosted by the admin and opens the room", async ({ page, context }) => {
  await signIn(context, "ADMIN");
  const calls = await mockApi(context, meetingRoutes());
  await page.goto("/admin/meetings?new=1");
  await page.getByLabel("العنوان", { exact: true }).fill("مقابلة شريك");
  await page.getByRole("radio", { name: "الآن" }).click();
  await page.getByLabel("المدعوون (اختياري): بحث").fill("ريم");
  await page.getByRole("option", { name: /ريم/ }).click();
  await page.getByRole("button", { name: "إنشاء والدخول الآن" }).click();
  const call = await waitForCall(calls, "POST", "/live-meetings");
  expect(call.body).toMatchObject({ title: "مقابلة شريك", inviteeIds: [MEETING_PEOPLE[1]!.id] });
  expect(call.body).not.toHaveProperty("hostId");
  await waitForCall(calls, "POST", `/live-meetings/${MEETING}/start`);
  await expect(page).toHaveURL(new RegExp(`/meet/${MEETING}$`));
});

test("admins copy a permanent meeting link any time, reset it and choose who may enter", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  let token = "B".repeat(43);
  let lobby = true;
  const meeting = () => ({
    kind: "MEETING", id: MEETING, title: "اجتماع الشراكة", state: "RUNNING", roomName: "r", canManage: true, canPublish: true, hostName: "أ. خالد",
    startAt: new Date().toISOString(), endAt: null, allowGuests: false, lobbyEnabled: lobby, seats: [], invites: [],
  });
  const link = () => ({ inviteId: "share-1", path: `/meet/join/${token}`, allowGuests: false, guestsAvailable: false, lobbyEnabled: lobby, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), useCount: 3 });
  const calls = await mockApi(context, ({ path, method, body }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: true };
    if (path === `/live-meetings/${MEETING}/share-link` && method === "GET") return link();
    if (path === `/live-meetings/${MEETING}/share-link/reset` && method === "POST") {
      token = "C".repeat(43);
      return link();
    }
    if (path === `/live-meetings/${MEETING}/access` && method === "POST") {
      lobby = (body as { lobbyEnabled?: boolean }).lobbyEnabled ?? lobby;
      return meeting();
    }
    if (path === `/live-meetings/${MEETING}`) return meeting();
    return undefined;
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
  await page.goto(`/admin/meetings/${MEETING}`);
  const card = page.getByRole("region", { name: "رابط الاجتماع" });
  await expect(card.locator("code")).toContainText(`/meet/join/${"B".repeat(43)}`);
  await expect(card).toContainText("استُخدم ٣ مرة");
  // Guests are off platform-wide: say so, and keep the switch disabled.
  await expect(card).toContainText("معطّل على مستوى المنصة");
  await expect(card.getByRole("checkbox")).toBeDisabled();
  await card.getByRole("button", { name: "نسخ الرابط" }).click();
  await expect(card.getByRole("button", { name: "نُسخ" })).toBeVisible();
  await expect(card.getByRole("link", { name: "واتساب" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "admin-meeting-share");
  // Open access, then a fresh link after confirming.
  await card.getByRole("radio", { name: "دخول مباشر" }).click();
  const access = await waitForCall(calls, "POST", `/live-meetings/${MEETING}/access`);
  expect(access.body).toEqual({ lobbyEnabled: false });
  await card.getByRole("button", { name: "رابط جديد" }).click();
  await page.getByRole("button", { name: "نعم، رابط جديد" }).click();
  await waitForCall(calls, "POST", `/live-meetings/${MEETING}/share-link/reset`);
  await expect(card.locator("code")).toContainText(`/meet/join/${"C".repeat(43)}`);
});

test("meeting invite links are shown once, copyable and revocable", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  let invites: unknown[] = [];
  const meeting = () => ({
    kind: "MEETING", id: MEETING, title: "مراجعة تقنية", state: "RUNNING", roomName: "r", canManage: true, canPublish: true, hostName: "أ. خالد",
    startAt: new Date().toISOString(), endAt: null, allowGuests: true, lobbyEnabled: true,
    seats: [
      { id: "s1", identity: "etra-a", userId: "a", name: "أ. خالد", email: "host@example.test", role: "HOST", status: "ADMITTED", guest: false, createdAt: new Date().toISOString() },
      { id: "s2", identity: "guest-s2", userId: null, name: "زائر الشريك", email: null, role: "GUEST", status: "PENDING", guest: true, createdAt: new Date().toISOString() },
    ],
    invites,
  });
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: true };
    if (path === `/live-meetings/${MEETING}/links` && method === "POST") {
      invites = [{ id: "i1", label: "فريق الشريك", allowGuests: true, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), revokedAt: null, maxUses: 5, useCount: 0, createdAt: new Date().toISOString(), active: true }];
      return { token: "A".repeat(43), path: `/meet/join/${"A".repeat(43)}` };
    }
    if (path === `/live-meetings/${MEETING}/links/i1` && method === "DELETE") {
      invites = [{ ...(invites[0] as object), revokedAt: new Date().toISOString(), active: false }];
      return meeting();
    }
    if (path === `/live-meetings/${MEETING}`) return meeting();
    return undefined;
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
  await page.goto(`/admin/meetings/${MEETING}`);
  await expect(page.getByRole("heading", { name: "مراجعة تقنية" })).toBeVisible();
  await expect(page.getByText("زائر الشريك")).toBeVisible();
  await page.getByLabel("وصف (اختياري)").fill("فريق الشريك");
  await page.getByRole("button", { name: "إنشاء رابط" }).click();
  await expect(page.getByText("انسخ الرابط الآن — لن يظهر مرة أخرى.")).toBeVisible();
  await expect(page.locator(".live-secret code")).toContainText(`/meet/join/${"A".repeat(43)}`);
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "admin-meeting-detail");
  await page.getByRole("button", { name: "إلغاء", exact: true }).first().click();
  await page.getByRole("button", { name: "تأكيد" }).click();
  await waitForCall(calls, "DELETE", `/live-meetings/${MEETING}/links/i1`);
  await expect(page.getByText("ملغى").first()).toBeVisible();
});

test("the meeting link asks a guest for their name and sends a join request", async ({ page, context }, info) => {
  const calls = await mockApi(context, ({ path }) => {
    if (path === "/live-meetings/guest/preview") return { title: "اجتماع الشراكة", state: "RUNNING", startAt: new Date().toISOString(), guestsAllowed: true, lobby: true };
    if (path === "/live-meetings/guest/join") return { meetingId: MEETING, guestKey: "k".repeat(43), status: "PENDING" };
    return undefined;
  });
  await page.goto("/meet/join/not-a-valid-link");
  await expect(page.getByRole("heading", { name: "رابط الدعوة غير صالح" })).toBeVisible();
  await page.goto(`/meet/join/${"B".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "اجتماع الشراكة" })).toBeVisible();
  await expect(page.getByText("الاجتماع جارٍ الآن")).toBeVisible();
  await expect(page.getByRole("heading", { name: "ما اسمك؟" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "meeting-join");
  await page.getByLabel("اسمك كما سيظهر للمشاركين").fill("أحمد محمد");
  await page.getByRole("button", { name: "طلب الانضمام" }).click();
  const call = await waitForCall(calls, "POST", "/live-meetings/guest/join");
  expect(call.body).toEqual({ invite: "B".repeat(43), displayName: "أحمد محمد" });
  await expect(page).toHaveURL(new RegExp(`/meet/${MEETING}\\?guest=1$`));
});

test("a members-only meeting link offers sign-in, not a guest form that would be refused", async ({ page, context }) => {
  await mockApi(context, ({ path }) => {
    if (path === "/live-meetings/guest/preview") return { title: "اجتماع داخلي", state: "WAITING", startAt: new Date(Date.now() + 3_600_000).toISOString(), guestsAllowed: false, lobby: true };
    return undefined;
  });
  await page.goto(`/meet/join/${"B".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "سجّل الدخول للانضمام" })).toBeVisible();
  await expect(page.getByText(/يبدأ /)).toBeVisible();
  await expect(page.getByRole("link", { name: "إنشاء حساب مجاني" })).toHaveAttribute("href", `/register?next=${encodeURIComponent(`/meet/join/${"B".repeat(43)}`)}`);
  await expect(page.getByLabel("اسمك كما سيظهر للمشاركين")).toHaveCount(0);
});

test("a link to a meeting that ended says so plainly", async ({ page, context }, info) => {
  await mockApi(context, () => undefined);
  // Registered after mockApi, so it wins for this path: the real 410 shape.
  await context.route("**/api/live-meetings/guest/preview", (route) =>
    route.fulfill({
      status: 410,
      json: { success: false, statusCode: 410, error: { message: "انتهى هذا الاجتماع. اطلب من المنظّم رابط الاجتماع الجديد.", error: "Gone", statusCode: 410 } },
    }),
  );
  await page.goto(`/meet/join/${"B".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "انتهى هذا الاجتماع" })).toBeVisible();
  await expect(page.getByText("اطلب من المنظّم رابط الاجتماع الجديد")).toBeVisible();
  await shot(page, info, "meeting-join-ended");
});

test("a pending meeting participant sees the waiting room, not media", async ({ page, context }, info) => {
  await signIn(context, "STUDENT");
  await mockApi(context, ({ path }) =>
    path === `/live-meetings/${MEETING}`
      ? { kind: "MEETING", id: MEETING, title: "مقابلة القبول", state: "RUNNING", roomName: null, canManage: false, canPublish: true, myRole: "participant", myStatus: "PENDING", hostName: "أ. خالد" }
      : undefined,
  );
  await page.goto(`/meet/${MEETING}`);
  await expect(page.getByRole("heading", { name: "أنت في غرفة الانتظار" })).toBeVisible();
  await expect(page.getByRole("button", { name: "دخول الاجتماع" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await shot(page, info, "meeting-lobby");
});

test("an admin sees a mass drop explained: who dropped, who came back, and that no platform action caused it", async ({ page, context }, info) => {
  await signIn(context, "ADMIN");
  const t = (hms: string) => `2026-11-16T${hms}.000Z`;
  await mockApi(context, ({ path }) => {
    if (path === "/live-classroom/availability") return { enabled: true, meetings: true, admin: true };
    if (path === `/live-admin/rooms/meeting/${MEETING}`)
      return {
        kind: "MEETING", id: MEETING, title: "لقاء التعريف بالمعسكر", hostName: "أ. خالد المضيف", bootcamp: null,
        state: "ENDED", startedAt: t("13:48:32"), endedAt: t("14:52:49"), endReason: "HOST", chatEnabled: true, rotations: 0,
        scheduledStart: t("14:00:00"), scheduledEnd: t("23:59:00"),
        live: { observedAt: null, participants: [] },
        presence: [
          { identity: "guest-1", name: "ضيف ١", role: "guest", joinedAt: t("14:27:04"), leftAt: t("14:45:05"), quality: "excellent", reconnects: 1 },
          { identity: "guest-1", name: "ضيف ١", role: "guest", joinedAt: t("14:18:52"), leftAt: t("14:26:19"), quality: "excellent", reconnects: 0 },
          { identity: "etra-host", name: "أ. خالد المضيف", role: "host", joinedAt: t("14:18:53"), leftAt: t("14:33:54"), quality: "excellent", reconnects: 0 },
        ],
        audit: [{ id: "a1", action: "ROOM_ENDED", actorName: "أ. خالد المضيف", actorRole: "ADMIN", targetIdentity: null, detail: null, createdAt: t("14:52:49") }],
        connection: [
          { id: "c2", event: "REJOINED", identity: "guest-1", name: "ضيف ١", role: "guest", reason: "SIGNAL_CLOSE", downMs: 44_000, online: true, createdAt: t("14:27:05") },
          { id: "c1", event: "DISCONNECTED", identity: "guest-1", name: "ضيف ١", role: "guest", reason: "SIGNAL_CLOSE", downMs: null, online: true, createdAt: t("14:26:58") },
          { id: "c0", event: "RECONNECTING", identity: "guest-1", name: "ضيف ١", role: "guest", reason: null, downMs: null, online: true, createdAt: t("14:26:12") },
        ],
        incidents: [
          {
            startedAt: t("14:26:19"), endedAt: t("14:26:49"), recoveredAt: t("14:27:04"), dropped: 8, rejoined: 7,
            names: ["ضيف ١", "ضيف ٢", "ضيف ٣", "ضيف ٤", "ضيف ٥", "ضيف ٦", "ضيف ٧", "ضيف ٨"], hostStayed: true, platformActions: [],
          },
        ],
        messages: { MESSAGE: 12 },
        diagnostics: { roomFingerprint: null, reconciler: { healthy: true, sfuApiLatencyMs: 12, lastSuccessAt: t("14:52:45") } },
      };
    return undefined;
  });
  await page.goto(`/admin/live/meeting/${MEETING}`);
  const incidents = page.getByRole("region", { name: "انقطاعات جماعية" });
  await expect(incidents).toBeVisible();
  await expect(incidents.getByText(/انقطع 8 مشاركين خلال 30 ثانية، وعاد 7 منهم/)).toBeVisible();
  await expect(incidents.getByText(/لم تُسجَّل أي إجراءات من المنصة .* وبقي المضيف متصلاً/)).toBeVisible();
  await expect(page.getByText("أُعيد إدخاله تلقائياً")).toBeVisible();
  await expect(page.getByText("بعد انقطاع 44 ث")).toBeVisible();
  await expect(page.getByText("انقطع خط الإشارة مع خادم البث").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await incidents.scrollIntoViewIfNeeded();
  await shot(page, info, "admin-room-incident");
});
