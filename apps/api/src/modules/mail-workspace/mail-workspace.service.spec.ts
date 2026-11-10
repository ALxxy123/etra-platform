import { CONTACT } from "@etra/constants";
import { describe, expect, it, vi } from "vitest";
import { MailWorkspaceService } from "./mail-workspace.service";
import { MailWorkspaceDispatcher } from "./mail-workspace.dispatcher";
import { MailWorkspaceController } from "./mail-workspace.controller";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { mailDraftSchema } from "./mail-workspace.dto";

const content = mailDraftSchema.parse({
  subject: "تواصل رسمي",
  body: "محتوى الرسالة",
  recipients: ["a@example.com"],
});
function fixture() {
  const row = {
    id: "message",
    content,
    recipients: content.recipients,
    state: "DRAFT",
    revision: 0,
    updatedAt: new Date("2026-11-09T10:00:00Z"),
  };
  const table = {
    findUnique: vi.fn(async () => row),
    findUniqueOrThrow: vi.fn(async () => row),
    updateMany: vi.fn<(...args: unknown[]) => Promise<{ count: number }>>(
      async () => ({ count: 1 }),
    ),
    create: vi.fn(),
    deleteMany: vi.fn(),
  };
  const delivery = {
    createMany: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
  };
  const db = {
    mailWorkspaceMessage: table,
    mailWorkspaceDelivery: delivery,
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn) => fn(db));
  const mail = {
    isConfigured: true,
    senderIdentity: CONTACT.email,
    send: vi.fn(async () => true),
  };
  return {
    row,
    table,
    delivery,
    db,
    mail,
    service: new MailWorkspaceService(db as never, mail as never),
  };
}
describe("mail workspace safety", () => {
  it("is restricted to administrators at the controller level", () => {
    expect(Reflect.getMetadata(ROLES_KEY, MailWorkspaceController)).toEqual([
      "ADMIN",
    ]);
  });
  it("atomically queues each normalized recipient once and freezes the exact template", async () => {
    const f = fixture();
    await f.service.queue("message", f.row.revision);
    expect(f.table.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "message", state: "DRAFT", revision: f.row.revision },
        data: expect.objectContaining({
          state: "QUEUED",
          sender: CONTACT.email,
          html: expect.stringContaining("OFFICIAL CORRESPONDENCE"),
        }),
      }),
    );
    expect(f.delivery.createMany).toHaveBeenCalledWith({
      data: [{ messageId: "message", email: "a@example.com" }],
    });
    f.table.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(f.service.queue("message", f.row.revision)).rejects.toThrow();
    expect(f.delivery.createMany).toHaveBeenCalledTimes(1);
  });
  it("does not enqueue when provider is absent or draft version changed", async () => {
    const f = fixture();
    f.mail.isConfigured = false;
    await expect(f.service.queue("message", f.row.revision)).rejects.toThrow();
    expect(f.delivery.createMany).not.toHaveBeenCalled();
    f.mail.isConfigured = true;
    await expect(f.service.queue("message", 99)).rejects.toThrow();
  });
  it("cannot edit or delete queued messages", async () => {
    const f = fixture();
    f.table.updateMany.mockResolvedValue({ count: 0 });
    f.table.deleteMany.mockResolvedValue({ count: 0 });
    await expect(f.service.update("message", content, 0)).rejects.toThrow();
    await expect(f.service.remove("message", 0)).rejects.toThrow();
    expect(f.table.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "message", state: "DRAFT", revision: 0 },
      }),
    );
  });
  it("returns a saved draft snapshot from the same transaction as its update", async () => {
    const f = fixture();
    await f.service.update("message", content, 0);
    expect(f.db.$transaction).toHaveBeenCalledTimes(1);
    expect(f.table.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "message" } }),
    );
  });
  it("refuses a stale editor save instead of overwriting another admin's draft", async () => {
    const f = fixture();
    f.table.updateMany.mockImplementation(async (query: unknown) => ({
      count:
        (query as { where: { revision?: number } }).where.revision === 0
          ? 0
          : 1,
    }));
    await expect(f.service.update("message", content, 0)).rejects.toThrow();
  });
  it.each([
    [true, "SENT"],
    [false, "FAILED"],
    ["throw", "UNCERTAIN"],
  ])(
    "records transport result %s as %s without retry",
    async (outcome, status) => {
      const f = fixture();
      f.db.$queryRaw.mockResolvedValue([
        { id: "delivery", messageId: "message", email: "a@example.com" },
      ]);
      f.table.findUnique.mockResolvedValue({
        ...f.row,
        state: "QUEUED",
        sender: CONTACT.email,
        html: "<p>safe</p>",
        text: "safe",
        subject: "موضوع",
      } as never);
      if (outcome === "throw")
        f.mail.send.mockRejectedValue(new Error("secret provider details"));
      else f.mail.send.mockResolvedValue(outcome as boolean);
      await new MailWorkspaceDispatcher(
        f.db as never,
        f.mail as never,
      ).process();
      expect(f.mail.send).toHaveBeenCalledTimes(1);
      expect(f.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "delivery", status: "SENDING" },
          data: expect.objectContaining({ status }),
        }),
      );
      expect(JSON.stringify(f.delivery.updateMany.mock.calls)).not.toContain(
        "secret provider details",
      );
    },
  );
  it("recovers abandoned claims to uncertainty, never pending", async () => {
    const f = fixture();
    f.db.$queryRaw.mockResolvedValue([]);
    await new MailWorkspaceDispatcher(f.db as never, f.mail as never).process();
    expect(f.delivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "SENDING" }),
        data: expect.objectContaining({ status: "UNCERTAIN" }),
      }),
    );
  });
});
