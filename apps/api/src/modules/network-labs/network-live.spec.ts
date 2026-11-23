import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { NetworkLiveRuntime } from "./network-live.runtime";
import { NetworkLiveService } from "./network-live.service";
import { liveLabInput, pilotCommand } from "./network-live.policy";
import type { AuthUser } from "@etra/types";

const student = { id: "student", role: "STUDENT" } as AuthUser;
const mentor = { id: "mentor", role: "MENTOR" } as AuthUser;
const admin = { id: "admin", role: "ADMIN" } as AuthUser;
const lab = {
  id: "lab",
  courseId: "course",
  trackId: null,
  mentorIds: ["mentor"],
  published: true,
  revision: 0,
};
function fixture() {
  const db = {
    course: { findFirst: vi.fn().mockResolvedValue({ id: "course" }) },
    networkLiveLab: {
      findUnique: vi.fn().mockResolvedValue(lab),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([lab]),
    },
    networkLiveAttempt: {
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    enrollment: { findFirst: vi.fn().mockResolvedValue({ id: "enrollment" }) },
    user: { count: vi.fn().mockResolvedValue(1) },
  };
  const runtime = {
    ready: vi.fn().mockReturnValue(true),
    call: vi
      .fn()
      .mockResolvedValue({ output: "Cisco", score: 100, passed: true }),
  };
  const studio = { studentAccess: vi.fn().mockResolvedValue("enrollment") };
  const guidance = { isAvailable: vi.fn().mockResolvedValue(false) };
  const service = new NetworkLiveService(
    db as never,
    runtime as never,
    studio as never,
    guidance as never,
  );
  return { db, runtime, studio, guidance, service };
}
describe("Cisco pilot authorization and input boundaries", () => {
  it("requires exactly one scope", () => {
    const input = {
      title: "Cisco VLAN",
      description: "VLAN exercise",
      mentorIds: [],
    };
    expect(liveLabInput.safeParse(input).success).toBe(false);
    const id = "00000000-0000-4000-8000-000000000001";
    expect(
      liveLabInput.safeParse({ ...input, courseId: id, trackId: id }).success,
    ).toBe(false);
    expect(liveLabInput.safeParse({ ...input, courseId: id }).success).toBe(
      true,
    );
  });
  it.each([
    "show version",
    "configure terminal",
    "interface Ethernet0/2",
    "switchport access vlan 10",
    "write memory",
  ])("accepts exercise command %s", (command) =>
    expect(pilotCommand.safeParse(command).success).toBe(true),
  );
  it.each([
    "show version; bash",
    "tclsh",
    "reload",
    "copy running-config http://x",
    "interface Ethernet0/0",
    "show version\nreload",
    "ping 149.104.71.201",
  ])("rejects host, management and external commands %s", (command) =>
    expect(pilotCommand.safeParse(command).success).toBe(false),
  );
  it("does not let a mentor create their own grant", async () => {
    const f = fixture();
    await expect(f.service.create(mentor, {})).rejects.toThrow();
  });
  it("rejects privilege escalation through a collaborator update", async () => {
    const f = fixture();
    await expect(
      f.service.update(mentor, "lab", 0, true, ["other"]),
    ).rejects.toThrow();
    expect(f.db.networkLiveLab.updateMany).not.toHaveBeenCalled();
  });
  it("keeps bootcamp access independent of the guidance switch", async () => {
    const f = fixture();
    expect((await f.service.list(student)).labs).toHaveLength(1);
    expect(f.guidance.isAvailable).not.toHaveBeenCalled();
  });
  it("hides a lab after enrollment revocation", async () => {
    const f = fixture();
    f.db.enrollment.findFirst.mockResolvedValue(null);
    expect((await f.service.list(student)).labs).toHaveLength(0);
  });
  it("rejects access to another users attempt before contacting the worker", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue(null);
    await expect(
      f.service.action(
        student,
        "someone-else",
        "command",
        "r1",
        "show version",
      ),
    ).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("rechecks mentor assignment for every preview command", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue({
      id: "a",
      preview: true,
      lab: { ...lab, mentorIds: [] },
      state: "running",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(
      f.service.action(mentor, "a", "command", "r1", "show version"),
    ).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("permits owner cleanup after enrollment revocation", async () => {
    const f = fixture();
    f.db.enrollment.findFirst.mockResolvedValue(null);
    f.db.networkLiveAttempt.findFirst.mockResolvedValue({ id: "a", lab });
    await f.service.action(student, "a", "stop");
    expect(f.runtime.call).toHaveBeenCalledWith("a", "stop");
  });
  it("rejects malformed grades rather than storing client-like scores", async () => {
    const f = fixture();
    f.runtime.call.mockResolvedValue({ score: 100, passed: false, output: "" });
    f.db.networkLiveAttempt.findFirst.mockResolvedValue({
      id: "a",
      lab,
      state: "running",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(f.service.action(student, "a", "submit")).rejects.toThrow();
    expect(f.db.networkLiveAttempt.update).not.toHaveBeenCalled();
  });
  it("checks a stale revision on publication changes", async () => {
    const f = fixture();
    f.db.networkLiveLab.updateMany.mockResolvedValue({ count: 0 });
    await expect(f.service.update(admin, "lab", 99, false)).rejects.toThrow();
  });
  it("fails closed when a worker is not configured", async () => {
    const runtime = new NetworkLiveRuntime(new ConfigService({}));
    await expect(runtime.call("id", "start")).rejects.toThrow();
  });
});
