import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import {
  NetworkLiveRuntime,
  verifyNetworkHostKey,
} from "./network-live.runtime";
import { createHash } from "node:crypto";
import { NetworkLiveService } from "./network-live.service";
import {
  liveLabInput,
  pilotCommand,
  liveTemplateSchema,
} from "./network-live.policy";
import type { AuthUser } from "@etra/types";

const student = { id: "student", role: "STUDENT" } as AuthUser;
const mentor = { id: "mentor", role: "MENTOR" } as AuthUser;
const admin = { id: "admin", role: "ADMIN" } as AuthUser;
const template = {
  id: "vlan-connectivity",
  version: "1.0.0",
  digest: "a".repeat(64),
  title: "VLAN",
  description: "VLAN exercise",
  objectives: [],
  nodes: [
    { id: "r1", role: "L3" },
    { id: "sw1", role: "L2" },
  ],
  links: [],
};
const lab = {
  id: "lab",
  courseId: "course",
  trackId: null,
  mentorIds: ["mentor"],
  published: true,
  revision: 0,
  template,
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
  it("limits recovery and cleanup listings to their owner", async () => {
    const f = fixture();
    await f.service.ownActive(student);
    expect(f.db.networkLiveAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: student.id }),
      }),
    );
  });
  it("freezes catalog identity in a new attempt and forwards its digest", async () => {
    const f = fixture();
    const create = vi.fn(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        state: "starting",
      }),
    );
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      networkLiveAttempt: {
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
        create,
      },
    };
    Object.assign(f.db, {
      $transaction: async (callback: (db: typeof tx) => unknown) =>
        callback(tx),
    });
    await f.service.start(student, "lab");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({data: expect.objectContaining({template})}));
    expect(f.runtime.call).toHaveBeenCalledWith(expect.any(String), "start", {
      templateId: template.id,
      templateVersion: template.version,
      templateDigest: template.digest,
    });
  });
  it("rejects commands aimed at a node absent from the attempt snapshot", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue({
      id: "a",
      lab,
      template,
      state: "running",
      expiresAt: new Date(Date.now() + 60000),
    });
    await expect(
      f.service.action(student, "a", "command", "foreign", "show version"),
    ).rejects.toThrow();
    expect(f.runtime.call).not.toHaveBeenCalled();
  });
  it("lets an enrolled student finish a pinned attempt after unpublishing", async () => {
    const f = fixture();
    f.db.networkLiveAttempt.findFirst.mockResolvedValue({
      id: "a",
      lab: { ...lab, published: false },
      template,
      state: "running",
      expiresAt: new Date(Date.now() + 60000),
    });
    await f.service.action(student, "a", "command", "r1", "show version");
    expect(f.runtime.call).toHaveBeenCalledWith("a", "command", {
      node: "r1",
      command: "show version",
    });
  });
  it("does not let a mentor select a different catalog version", async () => {
    const f = fixture();
    await expect(
      f.service.update(
        mentor,
        "lab",
        0,
        false,
        undefined,
        "vlan-connectivity",
        "1.0.1",
      ),
    ).rejects.toThrow();
    expect(f.db.networkLiveLab.updateMany).not.toHaveBeenCalled();
  });
  it("pins the SSH server identity and rejects a different key", () => {
    const key = Buffer.from("test server key");
    const fingerprint =
      "SHA256:" +
      createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
    expect(verifyNetworkHostKey(key, fingerprint)).toBe(true);
    expect(verifyNetworkHostKey(Buffer.from("other key"), fingerprint)).toBe(
      false,
    );
  });
  it("never accepts private startup or grading fields in a public catalog entry", () => {
    const template = {
      id: "vlan-connectivity",
      version: "1.0.0",
      digest: "a".repeat(64),
      title: "VLAN",
      description: "VLAN exercise",
      objectives: [],
      links: [],
      nodes: [{ id: "r1", role: "L3" }],
    };
    expect(liveTemplateSchema.safeParse(template).success).toBe(true);
    expect(
      liveTemplateSchema.safeParse({ ...template, checks: [] }).success,
    ).toBe(false);
    expect(
      liveTemplateSchema.safeParse({ ...template, startup: "secret" }).success,
    ).toBe(false);
  });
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
