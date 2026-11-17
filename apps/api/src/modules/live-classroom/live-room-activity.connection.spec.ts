import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma/prisma.service";
import type { LivekitService } from "./livekit.service";
import { LiveRoomActivityService, type RoomActor } from "./live-room-activity.service";

const actor: RoomActor = {
  kind: "MEETING",
  ref: "11111111-1111-4111-8111-111111111111",
  roomName: "etra-meeting-v1-fixture",
  identity: "guest-22222222-2222-4222-8222-222222222222",
  name: "ضيف",
  role: "guest",
  userId: null,
  canManage: false,
  chatEnabled: true,
};

function setup(recent: number) {
  const audit = {
    count: vi.fn(async () => recent),
    create: vi.fn(async () => ({})),
  };
  const service = new LiveRoomActivityService({ liveRoomAudit: audit } as unknown as PrismaService, {} as LivekitService);
  return { service, audit };
}

describe("browser connection reports", () => {
  it("are stored as CLIENT_* audit rows against the reporting participant, with typed detail only", async () => {
    const { service, audit } = setup(0);
    await expect(service.connectionEvent(actor, { event: "rejoined", reason: "SIGNAL_CLOSE", downMs: 41_000, online: true })).resolves.toEqual({ accepted: true });
    expect(audit.create).toHaveBeenCalledWith({
      data: {
        roomKind: "MEETING",
        roomRef: actor.ref,
        actorId: null,
        actorRole: "guest",
        action: "CLIENT_REJOINED",
        targetIdentity: actor.identity,
        detail: JSON.stringify({ reason: "SIGNAL_CLOSE", downMs: 41_000, online: true }),
      },
    });
    // Counted per participant and per room, over CLIENT_* rows only.
    expect(audit.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ roomRef: actor.ref, targetIdentity: actor.identity, action: { startsWith: "CLIENT_" } }),
    });
  });

  it("are capped per participant so a flapping client cannot flood the room audit", async () => {
    const { service, audit } = setup(24);
    await expect(service.connectionEvent(actor, { event: "reconnecting" })).resolves.toEqual({ accepted: false });
    expect(audit.create).not.toHaveBeenCalled();
  });
});
