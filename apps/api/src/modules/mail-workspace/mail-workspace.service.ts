import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import {
  mailDraftSchema,
  readyDraftSchema,
  type MailDraft,
  type MailListDto,
} from "./mail-workspace.dto";
import { renderCorrespondence } from "./mail-workspace.template";

@Injectable()
export class MailWorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  settings() {
    return {
      configured: this.mail.isConfigured,
      sender: this.mail.senderIdentity,
      maxRecipients: 100,
    };
  }

  async list(query: MailListDto) {
    const where: Prisma.MailWorkspaceMessageWhereInput = {
      ...(query.folder === "DRAFT" ? { state: "DRAFT" } : {}),
      ...(query.folder === "SENT" ? { state: "QUEUED" } : {}),
      ...(query.folder === "FAILED"
        ? { deliveries: { some: { status: { in: ["FAILED", "UNCERTAIN"] } } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search, mode: "insensitive" } },
              { recipients: { has: query.search.toLowerCase() } },
              {
                deliveries: {
                  some: {
                    email: { contains: query.search, mode: "insensitive" },
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.mailWorkspaceMessage.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * 20,
        take: 20,
        select: {
          id: true,
          subject: true,
          state: true,
          revision: true,
          recipients: true,
          sender: true,
          createdAt: true,
          updatedAt: true,
          queuedAt: true,
          deliveries: { select: { status: true } },
        },
      }),
      this.prisma.mailWorkspaceMessage.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: 20 };
  }

  async get(id: string) {
    const row = await this.prisma.mailWorkspaceMessage.findUnique({
      where: { id },
      include: { deliveries: { orderBy: { email: "asc" } } },
    });
    if (!row) throw new NotFoundException("الرسالة غير موجودة");
    return row;
  }

  create(adminId: string, input: MailDraft) {
    const draft = mailDraftSchema.parse(input);
    return this.prisma.mailWorkspaceMessage.create({
      data: {
        createdById: adminId,
        subject: draft.subject,
        content: draft,
        recipients: draft.recipients,
      },
    });
  }

  async update(id: string, input: MailDraft, revision: number) {
    const draft = mailDraftSchema.parse(input);
    // Keep the row lock through the read: the returned version must belong to this save.
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.mailWorkspaceMessage.updateMany({
        where: { id, state: "DRAFT", revision },
        data: {
          subject: draft.subject,
          content: draft,
          recipients: draft.recipients,
          revision: { increment: 1 },
        },
      });
      if (!result.count)
        throw new ConflictException(
          "تغيرت المسودة في تبويب آخر أو أُرسلت أو حُذفت. احتفظ بنصك وافتح أحدث نسخة قبل الحفظ.",
        );
      return tx.mailWorkspaceMessage.findUniqueOrThrow({
        where: { id },
        include: { deliveries: { orderBy: { email: "asc" } } },
      });
    });
  }

  async remove(id: string, revision: number) {
    const result = await this.prisma.mailWorkspaceMessage.deleteMany({
      where: { id, state: "DRAFT", revision },
    });
    if (!result.count)
      throw new ConflictException(
        "تغيرت المسودة أو أُرسلت أو حُذفت. افتح أحدث نسخة قبل الحذف.",
      );
    return { deleted: true };
  }

  preview(input: MailDraft) {
    return renderCorrespondence(mailDraftSchema.parse(input));
  }

  async queue(id: string, revision: number) {
    this.assertConfigured();
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.mailWorkspaceMessage.findUnique({ where: { id } });
      if (!row) throw new NotFoundException("الرسالة غير موجودة");
      if (row.state !== "DRAFT" || row.revision !== revision)
        throw new ConflictException(
          "تغيرت المسودة أو سبق إرسالها. افتح أحدث نسخة قبل الإرسال.",
        );
      const parsed = readyDraftSchema.safeParse(row.content);
      if (!parsed.success)
        throw new BadRequestException(
          parsed.error.issues.map((issue) => issue.message).join("؛ "),
        );
      const draft = parsed.data;
      const rendered = renderCorrespondence(draft);
      const result = await tx.mailWorkspaceMessage.updateMany({
        where: { id, state: "DRAFT", revision },
        data: {
          state: "QUEUED",
          revision: { increment: 1 },
          sender: this.mail.senderIdentity,
          queuedAt: new Date(),
          ...rendered,
        },
      });
      if (!result.count)
        throw new ConflictException("تغيرت المسودة أو سبق إرسالها");
      await tx.mailWorkspaceDelivery.createMany({
        data: draft.recipients.map((email) => ({ messageId: id, email })),
      });
    });
    return this.get(id);
  }

  async test(input: MailDraft, email: string) {
    this.assertConfigured();
    const draft = readyDraftSchema.safeParse({ ...input, recipients: [email] });
    if (!draft.success)
      throw new BadRequestException("أكمل الموضوع والمحتوى وبريد التجربة");
    try {
      const accepted = await this.mail.send(
        {
          to: email,
          subject: `[تجربة] ${draft.data.subject}`,
          ...renderCorrespondence(draft.data),
        },
        { throwOnUncertain: true },
      );
      return { status: accepted ? "SENT" : "FAILED" };
    } catch {
      return { status: "UNCERTAIN" };
    }
  }

  private assertConfigured() {
    if (!this.mail.isConfigured)
      throw new ServiceUnavailableException(
        "مزوّد البريد غير مهيأ؛ احفظ الرسالة كمسودة حتى تكتمل الإعدادات",
      );
  }
}
