import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../database/prisma/prisma.service";
import { MailService } from "../mail/mail.service";

@Injectable()
export class MailWorkspaceDispatcher {
  private running = false;
  private readonly logger = new Logger(MailWorkspaceDispatcher.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  @Cron("*/10 * * * * *", { name: "mail-workspace-outbox" })
  async process(): Promise<number> {
    if (this.running || !this.mail.isConfigured) return 0;
    this.running = true;
    try {
      // A dead worker might have submitted the message. Never replay an expired claim.
      await this.prisma.mailWorkspaceDelivery.updateMany({
        where: {
          status: "SENDING",
          claimedAt: { lt: new Date(Date.now() - 300_000) },
        },
        data: {
          status: "UNCERTAIN",
          lastError: "انقطع الإرسال؛ ربما قُبلت الرسالة. لم تُعَد تلقائيًا.",
        },
      });
      const rows = await this.prisma.$queryRaw<
        Array<{ id: string; messageId: string; email: string }>
      >`
        UPDATE mail_workspace_deliveries SET status = 'SENDING', "claimedAt" = NOW()
        WHERE id IN (SELECT id FROM mail_workspace_deliveries WHERE status = 'PENDING'
          ORDER BY "createdAt", id FOR UPDATE SKIP LOCKED LIMIT 10)
        RETURNING id, "messageId", email
      `;
      // Ten concurrent requests, bounded to 15s each by MailService, well below the lease.
      await Promise.all(rows.map((row) => this.dispatch(row)));
      return rows.length;
    } catch {
      this.logger.error(
        "تعذرت معالجة صندوق بريد اترا؛ ستبقى الرسائل المحفوظة في السجل",
      );
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async dispatch(row: {
    id: string;
    messageId: string;
    email: string;
  }) {
    let status = "FAILED";
    let lastError: string | null = null;
    let sentAt: Date | null = null;
    try {
      const message = await this.prisma.mailWorkspaceMessage.findUnique({
        where: { id: row.messageId },
      });
      if (!message?.html || !message.text || message.state !== "QUEUED")
        lastError = "محتوى الرسالة غير متاح";
      else if (message.sender !== this.mail.senderIdentity)
        lastError =
          "تغير عنوان المرسل بعد اعتماد الرسالة؛ أنشئ مسودة جديدة بالإعدادات الحالية";
      else {
        const accepted = await this.mail.send(
          {
            to: row.email,
            subject: message.subject,
            html: message.html,
            text: message.text,
          },
          { throwOnUncertain: true },
        );
        status = accepted ? "SENT" : "FAILED";
        lastError = accepted
          ? null
          : "لم يقبل مزوّد البريد الرسالة أو مُنعت في بيئة المعاينة";
        sentAt = accepted ? new Date() : null;
      }
    } catch {
      status = "UNCERTAIN";
      lastError = "تعذر تأكيد قبول الرسالة؛ ربما وصلت. لم تُعَد تلقائيًا.";
    }
    await this.prisma.mailWorkspaceDelivery.updateMany({
      where: { id: row.id, status: "SENDING" },
      data: { status, lastError, sentAt },
    });
  }
}
