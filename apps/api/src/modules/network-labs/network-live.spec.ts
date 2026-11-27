import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";
import type { AuthUser } from "@etra/types";
import {
  ACTION_TIMEOUT_MS,
  NetworkAgentError,
  NetworkLiveRuntime,
  verifyNetworkHostKey,
} from "./network-live.runtime";
import { MAX_COMMANDS_PER_ATTEMPT, NetworkLiveService } from "./network-live.service";
import {
  commandRisky,
  liveLabInput,
  liveLabUpdate,
  liveTemplateSchema,
  pilotCommand,
  learnerOutput,
  RISKY_KEYWORDS,
} from "./network-live.policy";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const student = { id: "student", role: "STUDENT" } as AuthUser;
const mentor = { id: "mentor", role: "MENTOR" } as AuthUser;
const admin = { id: "admin", role: "ADMIN" } as AuthUser;
const template = {
  id: "vlan-connectivity",
  version: "1.1.0",
  digest: "a".repeat(64),
  title: "VLAN",
  description: "VLAN exercise",
  objectives: [],
  hints: ["show vlan brief"],
  nodes: [
    { id: "r1", role: "L3" },
    { id: "sw1", role: "L2" },
  ],
  links: [],
};
const lab = {
  id: "lab",
  title: "VLAN",
  description: "VLAN exercise",
  courseId: "course",
  trackId: null,
  mentorIds: ["mentor"],
  published: true,
  revision: 0,
  template,
};
const later = () => new Date(Date.now() + 60_000);
const running = (extra: Record<string, unknown> = {}) => ({
  id: "a",
  labId: "lab",
  userId: "student",
  preview: false,
  lab,
  template,
  state: "running",
  expiresAt: later(),
  ...extra,
});

function fixture() {
  const db = {
    course: {
      findMany: vi.fn().mockResolvedValue([{ id: "course", title: "معسكر الشبكات" }]),
    },
    guidanceTrack: { findMany: vi.fn().mockResolvedValue([]) },
    networkLiveLab: {
      findUnique: vi.fn().mockResolvedValue(lab),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([lab]),
      create: vi.fn(async ({ data }: { data: unknown }) => data),
      count: vi.fn().mockResolvedValue(0),
    },
    networkLiveAttempt: {
      findFirst: vi.fn(),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "a", ...data })),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    networkLiveCommand: {
      create: vi.fn().mockResolvedValue({}),
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    },
    enrollment: { findMany: vi.fn().mockResolvedValue([{ courseId: "course" }]) },
    user: {
      count: vi.fn().mockResolvedValue(1),
      findMany: vi.fn().mockResolvedValue([{ id: "student", fullName: "طالب إترا" }]),
    },
  };
  const runtime = {
    ready: vi.fn().mockReturnValue(true),
    call: vi.fn().mockResolvedValue({ output: "Cisco", score: 100, passed: true, state: "starting" }),
  };
  const studio = { studentAccess: vi.fn().mockResolvedValue("enrollment") };
  const guidance = { isAvailable: vi.fn().mockResolvedValue(false) };
  const service = new NetworkLiveService(db as never, runtime as never, studio as never, guidance as never);
  return { db, runtime, studio, guidance, service };
}
function withTransaction(f: ReturnType<typeof fixture>, active: unknown = null) {
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data);
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    networkLiveAttempt: { findFirst: vi.fn().mockResolvedValue(active), create },
  };
  Object.assign(f.db, { $transaction: async (callback: (db: typeof tx) => unknown) => callback(tx) });
  return { tx, create };
}

describe("Cisco lab authorization and input boundaries", () => {
  it("limits recovery listings to their owner and expires stale attempts first", async () => {
    const f = fixture();
    await f.service.ownActive(student);
    expect(f.db.networkLiveAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: student.id }), data: { state: "expired" } }),
    );
    expect(f.db.networkLiveAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: student.id }) }),
    );
  });
  it("starts asynchronously, freezes the catalog identity and forwards its digest", async () => {
    const f = fixture();
    const { create } = withTransaction(f);
    const attempt = await f.service.start(student, "lab");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ template, state: "starting" }) }),
    );
    expect(f.runtime.call).toHaveBeenCalledWith(expect.any(String), "start", {
      templateId: template.id,
      templateVersion: template.version,
      templateDigest: template.digest,
    });
    expect(attempt.state).toBe("starting");
  });
  it("resumes an open attempt on the same lab without a second deployment", async () => {
    const f = fixture();
    withTransaction(f, running({ state: "starting" }));
    expect((await f.service.start(student, "lab")).id).toBe("a");
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("refuses a second lab while another attempt is open", async () => {
    const f = fixture();
    withTransaction(f, running({ labId: "other" }));
    await expect(f.service.start(student, "lab")).rejects.toThrow("محاولة مفتوحة");
  });
  it("reports worker capacity distinctly and marks the attempt failed", async () => {
    const f = fixture();
    withTransaction(f);
    f.runtime.call.mockRejectedValue(new NetworkAgentError("capacity", 429));
    await expect(f.service.start(student, "lab")).rejects.toThrow("مشغولة");
    expect(f.db.networkLiveAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ state: "error" }) }),
    );
  });
  it("polls a starting attempt into running with the worker's expiry", async () => {
    const f = fixture();
    const expires = Math.floor(Date.now() / 1000) + 30;
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running({ state: "starting" }));
    f.runtime.call.mockResolvedValue({ state: "running", expiresAt: expires });
    const value = await f.service.attempt(student, "a");
    expect(value.state).toBe("running");
    expect((value.expiresAt as Date).getTime()).toBe(expires * 1000);
  });
  it("marks an attempt past its window as expired", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running({ expiresAt: new Date(Date.now() - 1) }));
    expect((await f.service.attempt(student, "a")).state).toBe("expired");
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("rejects commands aimed at a node absent from the attempt snapshot", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    await expect(f.service.action(student, "a", "command", "foreign", "show version")).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("audits refused commands without contacting the worker", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    await expect(f.service.action(student, "a", "command", "sw1", "relo")).rejects.toThrow("غير متاح");
    expect(f.db.networkLiveCommand.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ command: "relo", outcome: "rejected", node: "sw1" }),
    });
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("audits accepted commands and returns only device output", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running({ lab: { ...lab, published: false } }));
    f.runtime.call.mockResolvedValue({ output: "sw1#", state: "x" });
    expect(await f.service.action(student, "a", "command", "sw1", "show vlan brief")).toEqual({ output: "sw1#" });
    expect(f.runtime.call).toHaveBeenCalledWith("a", "command", { node: "sw1", command: "show vlan brief" });
    expect(f.db.networkLiveCommand.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ outcome: "ok" }),
    });
  });
  it("redacts version and credentials from an older worker's config output", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    f.runtime.call.mockResolvedValue({ output: "version 17.12\nusername pilot secret HASH\ninterface Ethernet0/1" });
    const result = (await f.service.action(student, "a", "command", "sw1", "show running-config")) as { output: string };
    expect(result.output).not.toContain("17.12");
    expect(result.output).not.toContain("HASH");
    expect(result.output).toContain("interface Ethernet0/1");
    expect(learnerOutput("Cisco IOS Software, Version 17.12.1")).not.toContain("17.12.1");
  });
  it("blocks version commands before contacting the worker", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    await expect(f.service.action(student, "a", "command", "sw1", "sh ver")).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
    expect(f.db.networkLiveCommand.create).toHaveBeenCalledWith({ data: expect.objectContaining({ outcome: "rejected" }) });
  });
  it("caps commands per attempt", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    f.db.networkLiveCommand.count.mockResolvedValue(MAX_COMMANDS_PER_ATTEMPT);
    await expect(f.service.action(student, "a", "command", "sw1", "show version")).rejects.toThrow("الحد الأقصى");
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("blocks commands while devices are still starting", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running({ state: "starting" }));
    await expect(f.service.action(student, "a", "command", "sw1", "show version")).rejects.toThrow("قيد التجهيز");
  });
  it("resets asynchronously and clears the previous grade", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    f.runtime.call.mockResolvedValue({ state: "starting" });
    await f.service.action(student, "a", "reset");
    expect(f.db.networkLiveAttempt.update).toHaveBeenCalledWith({
      where: { id: "a" },
      data: { state: "starting", score: null, passed: null },
    });
  });
  it("records the first learner pass without replacing a previous pass", async () => {
    const f = fixture();
    Object.assign(f.db, { $transaction: async (callback: (tx: typeof f.db) => unknown) => callback(f.db) });
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    await f.service.action(student, "a", "submit");
    expect(f.db.networkLiveAttempt.update).toHaveBeenCalledWith({
      where: { id: "a" }, data: { score: 100, passed: true },
    });
    expect(f.db.networkLiveAttempt.updateMany).toHaveBeenCalledWith({
      where: { id: "a", firstPassedAt: null }, data: { firstPassedAt: expect.any(Date) },
    });
  });
  it("records a session the worker already expired", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    f.runtime.call.mockRejectedValue(new NetworkAgentError("expired", 410));
    await expect(f.service.action(student, "a", "submit")).rejects.toThrow("انتهت");
    expect(f.db.networkLiveAttempt.update).toHaveBeenCalledWith({ where: { id: "a" }, data: { state: "expired" } });
  });
  it("does not let a mentor select a different catalog version", async () => {
    const f = fixture();
    await expect(
      f.service.update(mentor, "lab", { revision: 0, published: false, templateId: "vlan-connectivity", templateVersion: "1.0.1" }),
    ).rejects.toThrow();
    expect(f.db.networkLiveLab.updateMany).not.toHaveBeenCalled();
  });
  it("keeps the admin's own title when the exercise version changes", async () => {
    const f = fixture();
    f.runtime.call.mockResolvedValue({ templates: [{ ...template, version: "1.2.0", title: "Catalog title" }] });
    await f.service.update(admin, "lab", { revision: 0, published: false, templateId: template.id, templateVersion: "1.2.0" });
    const data = f.db.networkLiveLab.updateMany.mock.calls[0]![0].data;
    expect(data.template.version).toBe("1.2.0");
    expect(data).not.toHaveProperty("title");
  });
  it("lets an admin rename a lab but not a mentor", async () => {
    const f = fixture();
    await expect(f.service.update(mentor, "lab", { revision: 0, published: true, title: "اسم جديد" })).rejects.toThrow();
    await f.service.update(admin, "lab", { revision: 0, published: true, title: "اسم جديد" });
    expect(f.db.networkLiveLab.updateMany.mock.calls[0]![0].data.title).toBe("اسم جديد");
  });
  it("lets an assigned mentor publish", async () => {
    const f = fixture();
    f.db.networkLiveLab.findUnique.mockResolvedValue({ ...lab, published: false });
    await f.service.update(mentor, "lab", { revision: 0, published: true });
    expect(f.db.networkLiveLab.updateMany.mock.calls[0]![0].data.published).toBe(true);
  });
  it("pins the SSH server identity and rejects a different key", () => {
    const key = Buffer.from("test server key");
    const fingerprint = "SHA256:" + createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
    expect(verifyNetworkHostKey(key, fingerprint)).toBe(true);
    expect(verifyNetworkHostKey(Buffer.from("other key"), fingerprint)).toBe(false);
  });
  it("never accepts private startup or grading fields in a public catalog entry", () => {
    const entry = { ...template, hints: undefined };
    expect(liveTemplateSchema.safeParse(entry).success).toBe(true);
    expect(liveTemplateSchema.safeParse({ ...entry, checks: [] }).success).toBe(false);
    expect(liveTemplateSchema.safeParse({ ...entry, commands: [] }).success).toBe(false);
    expect(liveTemplateSchema.safeParse({ ...entry, startup: "secret" }).success).toBe(false);
  });
  it("requires exactly one scope and an explicit exercise version", () => {
    const input = { title: "Cisco VLAN", description: "VLAN exercise", mentorIds: [], templateId: "vlan-connectivity", templateVersion: "1.1.0" };
    const id = "00000000-0000-4000-8000-000000000001";
    expect(liveLabInput.safeParse(input).success).toBe(false);
    expect(liveLabInput.safeParse({ ...input, courseId: id, trackId: id }).success).toBe(false);
    expect(liveLabInput.safeParse({ ...input, courseId: id }).success).toBe(true);
    const { templateVersion: _v, ...unversioned } = input;
    expect(liveLabInput.safeParse({ ...unversioned, courseId: id }).success).toBe(false);
    expect(liveLabUpdate.safeParse({ revision: 0, published: false, templateId: "vlan-connectivity" }).success).toBe(false);
  });
  it.each([
    "show ip interface brief",
    "switchport trunk allowed vlan 10,20,30",
    "configure terminal",
    "interface Ethernet0/2",
    "switchport access vlan 10",
    "write memory",
    "ping 10.250.10.2 repeat 5",
    "name SALES",
  ])("accepts exercise command %s", (command) => expect(pilotCommand.safeParse(command).success).toBe(true));
  it.each([
    "show version", "sh ver", "s v", "SHOW VERSION", "show hardware", "show tech-support",
    "show version; bash",
    "tclsh",
    "reload",
    "relo",
    "cop run start",
    "copy running-config http://x",
    "interface Ethernet0/0",
    "int e0/0",
    "int Et 0/0",
    "write erase",
    "enable secret x",
    "line vty 0 4",
    "show version\nreload",
    "ping 203.0.113.10",
    "pin 8.8.8.8",
  ])("rejects host, management, abbreviated and external commands %s", (command) =>
    expect(pilotCommand.safeParse(command).success).toBe(false),
  );
  it("keeps the API keyword list identical to the lab worker", () => {
    const source = readFileSync(join(__dirname, "../../../../../scripts/network-live/catalog.py"), "utf8");
    const block = /RISKY_KEYWORDS = \(([\s\S]*?)\)/.exec(source)![1]!;
    const worker = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(worker).toEqual([...RISKY_KEYWORDS]);
    expect(commandRisky("show running-config")).toBe(false);
  });
  it("does not let a mentor create their own grant", async () => {
    const f = fixture();
    await expect(f.service.create(mentor, {})).rejects.toThrow();
  });
  it("rejects privilege escalation through a collaborator update", async () => {
    const f = fixture();
    await expect(f.service.update(mentor, "lab", { revision: 0, published: true, mentorIds: [] })).rejects.toThrow();
    expect(f.db.networkLiveLab.updateMany).not.toHaveBeenCalled();
  });
  it("lists a bootcamp lab with its bootcamp name, independent of the guidance switch", async () => {
    const f = fixture();
    const { labs } = await f.service.list(student);
    expect(labs).toHaveLength(1);
    expect(labs[0]).toMatchObject({ scopeTitle: "معسكر الشبكات" });
    expect(labs[0]).not.toHaveProperty("mentorIds");
    expect(f.guidance.isAvailable).not.toHaveBeenCalled();
  });
  it("hides a lab after enrollment revocation and from the student menu", async () => {
    const f = fixture();
    f.db.networkLiveLab.count.mockResolvedValue(1);
    expect((await f.service.access(student)).allowed).toBe(true);
    f.db.enrollment.findMany.mockResolvedValue([]);
    expect((await f.service.list(student)).labs).toHaveLength(0);
    expect((await f.service.access(student)).allowed).toBe(false);
  });
  it("hides a lab whose bootcamp was deleted", async () => {
    const f = fixture();
    f.db.course.findMany.mockResolvedValue([]);
    expect((await f.service.list(admin)).labs).toHaveLength(0);
  });
  it("shows student names and command counts in results", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findMany.mockResolvedValue([
      { id: "a", userId: "student", state: "running", score: 100, passed: true, _count: { commands: 7 } },
    ]);
    const [row] = await f.service.attempts(mentor, "lab");
    expect(row).toMatchObject({ studentName: "طالب إترا", commandCount: 7 });
  });
  it("rejects access to another user's attempt before contacting the worker", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(null);
    await expect(f.service.action(student, "someone-else", "command", "r1", "show version")).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("rechecks mentor assignment for every preview command", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running({ preview: true, lab: { ...lab, mentorIds: [] } }));
    await expect(f.service.action(mentor, "a", "command", "r1", "show version")).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("permits owner cleanup after enrollment revocation, even if the worker is unreachable", async () => {
    const f = fixture();
    f.db.enrollment.findMany.mockResolvedValue([]);
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    f.runtime.call.mockRejectedValue(new NetworkAgentError("unreachable"));
    expect(await f.service.action(student, "a", "stop")).toMatchObject({ state: "stopped" });
    expect(f.runtime.call).toHaveBeenCalledWith("a", "stop");
  });
  it("rejects malformed grades rather than storing client-like scores", async () => {
    const f = fixture();
    f.runtime.call.mockResolvedValue({ score: 100, passed: false, output: "" });
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(running());
    await expect(f.service.action(student, "a", "submit")).rejects.toThrow();
    expect(f.db.networkLiveAttempt.update).not.toHaveBeenCalled();
  });
  it("checks a stale revision on publication changes", async () => {
    const f = fixture();
    f.db.networkLiveLab.updateMany.mockResolvedValue({ count: 0 });
    await expect(f.service.update(admin, "lab", { revision: 99, published: false })).rejects.toThrow();
  });
  it("fails closed when a worker is not configured", async () => {
    const runtime = new NetworkLiveRuntime(new ConfigService({}));
    await expect(runtime.call("id", "start")).rejects.toMatchObject({ code: "disabled" });
  });
  it("keeps every worker exchange under the reverse-proxy limit", () => {
    for (const timeout of Object.values(ACTION_TIMEOUT_MS)) expect(timeout).toBeLessThan(90_000);
  });
});
