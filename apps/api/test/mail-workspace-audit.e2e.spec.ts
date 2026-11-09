import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { MailWorkspaceService } from "../src/modules/mail-workspace/mail-workspace.service";
import { MailWorkspaceDispatcher } from "../src/modules/mail-workspace/mail-workspace.dispatcher";
import { mailDraftSchema } from "../src/modules/mail-workspace/mail-workspace.dto";

// Dedicated disposable loopback database only; never inherit DATABASE_URL or .env.
const url = process.env.MAIL_AUDIT_DATABASE_URL;
const suite = url ? describe : describe.skip;
if (url) {
  const target = new URL(url);
  if (
    target.hostname !== "127.0.0.1" ||
    target.port !== "55471" ||
    target.pathname !== "/etra_mail_audit" ||
    target.username !== "mail_audit"
  ) {
    throw new Error(
      "Mail audit must target its dedicated disposable database on 127.0.0.1:55471",
    );
  }
}

suite(
  "mail release audit on real PostgreSQL with a restricted runtime role",
  () => {
    let owner: Client;
    let db: PrismaClient;
    let service: MailWorkspaceService;
    const mail = {
      isConfigured: true,
      senderIdentity: "info@etra.test",
      send: vi.fn(async () => true),
    };
    const content = (subject = "اختبار مراسلة", count = 3) =>
      mailDraftSchema.parse({
        subject,
        body: "محتوى موثوق للاختبار فقط",
        recipients: Array.from(
          { length: count },
          (_, i) => `person${i}@example.test`,
        ),
      });
    const create = (subject?: string, count?: number) =>
      service.create(randomUUID(), content(subject, count));

    beforeAll(async () => {
      owner = new Client({ connectionString: url });
      await owner.connect();
      await owner.query(
        "DROP TABLE IF EXISTS mail_workspace_deliveries, mail_workspace_messages CASCADE",
      );
      await owner.query(
        readFileSync(
          new URL(
            "../prisma/migrations/20261109000100_mail_workspace/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await owner.query(
        `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mail_runtime_audit') THEN CREATE ROLE mail_runtime_audit LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF; END $$`,
      );
      await owner.query(
        "REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO mail_runtime_audit; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mail_runtime_audit",
      );
      const runtime = new URL(url!);
      runtime.username = "mail_runtime_audit";
      db = new PrismaClient({
        adapter: new PrismaPg({ connectionString: runtime.href, max: 12 }),
        transactionOptions: { maxWait: 15000, timeout: 15000 },
      });
      await db.$connect();
      service = new MailWorkspaceService(db as never, mail as never);
    });
    beforeEach(async () => {
      await db.mailWorkspaceMessage.deleteMany();
      mail.send.mockReset().mockResolvedValue(true);
      mail.isConfigured = true;
    });
    afterAll(async () => {
      await db?.$disconnect();
      await owner?.end();
    });

    it("applies the exact migration and supports CRUD without granting DDL to runtime", async () => {
      const row = await create();
      expect(row.revision).toBe(0);
      await expect(
        db.$executeRaw`CREATE TABLE forbidden_runtime_table (id int)`,
      ).rejects.toThrow();
      const updated = await service.update(
        row.id,
        content("نسخة أحدث"),
        row.revision,
      );
      expect(updated.revision).toBe(1);
      await expect(
        service.update(row.id, content("نسخة قديمة"), row.revision),
      ).rejects.toThrow();
      expect((await service.get(row.id)).subject).toBe("نسخة أحدث");
      await expect(service.remove(row.id, row.revision)).rejects.toThrow();
      await service.remove(row.id, updated.revision);
      await expect(service.get(row.id)).rejects.toThrow();
    });

    it("allows exactly one of two simultaneous saves of the same revision", async () => {
      const row = await create();
      const results = await Promise.allSettled([
        service.update(row.id, content("مسؤول أول"), row.revision),
        service.update(row.id, content("مسؤول ثانٍ"), row.revision),
      ]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === "rejected"),
      ).toHaveLength(1);
      expect((await service.get(row.id)).revision).toBe(1);
    });

    it("submits a draft only once across eight concurrent requests and freezes content", async () => {
      const row = await create();
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () => service.queue(row.id, row.revision)),
      );
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        await db.mailWorkspaceDelivery.count({ where: { messageId: row.id } }),
      ).toBe(3);
      await expect(
        service.update(row.id, content("تعديل بعد الإرسال"), 1),
      ).rejects.toThrow();
      await expect(service.remove(row.id, row.revision)).rejects.toThrow();
    });

    it("serializes saving versus sending without mixing message content and recipients", async () => {
      const row = await create();
      const modified = {
        ...content("المحتوى المعدل"),
        recipients: ["different@example.test"],
      };
      const results = await Promise.allSettled([
        service.update(row.id, modified, row.revision),
        service.queue(row.id, row.revision),
      ]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      const current = await service.get(row.id);
      if (current.state === "QUEUED") {
        expect(current.subject).toBe(row.subject);
        expect(current.deliveries.map((item) => item.email).sort()).toEqual(
          row.recipients.sort(),
        );
      } else {
        expect(current.subject).toBe(modified.subject);
        expect(current.recipients).toEqual(modified.recipients);
        expect(current.deliveries).toHaveLength(0);
      }
    });

    it("lets two workers claim separate batches and sends all 33 deliveries exactly once", async () => {
      for (let i = 0; i < 3; i++) {
        const row = await create(`رسالة ${i}`, 11);
        await service.queue(row.id, row.revision);
      }
      const first = new MailWorkspaceDispatcher(db as never, mail as never);
      const second = new MailWorkspaceDispatcher(db as never, mail as never);
      for (let i = 0; i < 2; i++)
        await Promise.all([first.process(), second.process()]);
      expect(mail.send).toHaveBeenCalledTimes(33);
      expect(
        await db.mailWorkspaceDelivery.count({ where: { status: "SENT" } }),
      ).toBe(33);
      expect(
        new Set(mail.send.mock.calls.map((args) => JSON.stringify(args))),
      ).toHaveProperty("size", 33);
    });

    it("never replays a provider-accepted message after recording its outcome fails", async () => {
      const row = await create("فشل التسجيل بعد القبول", 1);
      await service.queue(row.id, row.revision);
      const dispatcherDb = {
        mailWorkspaceMessage: db.mailWorkspaceMessage,
        mailWorkspaceDelivery: {
          updateMany: async (
            query: Prisma.MailWorkspaceDeliveryUpdateManyArgs,
          ) => {
            if (query.where?.id)
              throw new Error(
                "simulated database failure after provider acceptance",
              );
            return db.mailWorkspaceDelivery.updateMany(query);
          },
        },
        $queryRaw: db.$queryRaw.bind(db),
      };
      await new MailWorkspaceDispatcher(
        dispatcherDb as never,
        mail as never,
      ).process();
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect((await service.get(row.id)).deliveries[0]?.status).toBe("SENDING");
      await db.mailWorkspaceDelivery.updateMany({
        data: { claimedAt: new Date(0) },
      });
      await new MailWorkspaceDispatcher(db as never, mail as never).process();
      expect((await service.get(row.id)).deliveries[0]?.status).toBe(
        "UNCERTAIN",
      );
      expect(mail.send).toHaveBeenCalledTimes(1);
    });

    it("validates search pagination and never sends when provider is absent", async () => {
      const row = await create();
      mail.isConfigured = false;
      await expect(service.queue(row.id, row.revision)).rejects.toThrow();
      expect(await db.mailWorkspaceDelivery.count()).toBe(0);
      expect(mail.send).not.toHaveBeenCalled();
      const list = await service.list({
        folder: "DRAFT",
        search: row.recipients[0]!,
        page: 1,
      });
      expect(list.total).toBe(1);
      expect(list.items[0]?.revision).toBe(0);
    });
  },
);
