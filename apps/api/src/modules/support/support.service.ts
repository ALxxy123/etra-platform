import {
  ForbiddenException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma, SupportTicket } from "@prisma/client";
import { ROLES } from "@etra/constants";
import type {
  CreateTicketInput,
  ListTicketsQuery,
  ReplyTicketInput,
  UpdateTicketInput,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";

/** ما يُعاد مع التذكرة في القوائم — بلا الرسائل حتى لا تثقل الصفحة. */
const TICKET_SUMMARY = {
  user: { select: { id: true, fullName: true, email: true } },
  assignedTo: { select: { id: true, fullName: true } },
  _count: { select: { messages: true } },
} satisfies Prisma.SupportTicketInclude;

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** فتح تذكرة: أول رسالة تُنشأ في نفس المعاملة فلا توجد تذكرة بلا محتوى. */
  async createTicket(
    userId: string,
    input: CreateTicketInput,
  ): Promise<SupportTicket> {
    const ticket = await this.prisma.supportTicket.create({
      data: {
        userId,
        subject: input.subject,
        category: input.category,
        priority: input.priority,
        messages: { create: { authorId: userId, body: input.body } },
      },
      include: TICKET_SUMMARY,
    });

    this.logger.log(`تذكرة دعم جديدة ${ticket.id} من ${userId}`);
    await this.notifyStaff(ticket.id, input.subject);
    return ticket;
  }

  listMine(userId: string) {
    return this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { lastReplyAt: "desc" },
      include: { _count: { select: { messages: true } } },
    });
  }

  /**
   * تفاصيل التذكرة برسائلها. صاحبها يراها، والأدمن يرى الكل — أي مستخدم آخر
   * يُمنع، فمعرّف التذكرة وحده لا يكفي للاطّلاع على محادثة غيره.
   */
  async getTicket(id: string, userId: string, role: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        ...TICKET_SUMMARY,
        messages: {
          orderBy: { createdAt: "asc" },
          include: {
            author: { select: { id: true, fullName: true, role: true } },
          },
        },
      },
    });
    if (!ticket) throw new NotFoundException("التذكرة غير موجودة");
    if (ticket.userId !== userId && role !== ROLES.ADMIN) {
      throw new ForbiddenException("لا تملك صلاحية على هذه التذكرة");
    }
    return ticket;
  }

  /**
   * ردّ على التذكرة. ردّ الفريق يعيدها إلى OPEN من جهة العميل ويُشعره،
   * وردّ العميل يعيدها إلى قائمة انتظار الفريق.
   */
  async reply(
    id: string,
    userId: string,
    role: string,
    input: ReplyTicketInput,
  ) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true, subject: true },
    });
    if (!ticket) throw new NotFoundException("التذكرة غير موجودة");

    const isStaff = role === ROLES.ADMIN;
    if (ticket.userId !== userId && !isStaff) {
      throw new ForbiddenException("لا تملك صلاحية على هذه التذكرة");
    }
    if (ticket.status === "CLOSED") {
      throw new ForbiddenException("التذكرة مغلقة — افتح تذكرة جديدة");
    }

    const [message] = await this.prisma.$transaction([
      this.prisma.supportMessage.create({
        data: { ticketId: id, authorId: userId, body: input.body, isStaff },
      }),
      this.prisma.supportTicket.update({
        where: { id },
        data: {
          lastReplyAt: new Date(),
          status: isStaff ? "PENDING" : "OPEN",
        },
      }),
    ]);

    if (isStaff) {
      await this.notifications.create({
        userId: ticket.userId,
        type: "SYSTEM",
        title: "ردّ جديد على تذكرتك",
        message: `وصلك ردّ على «${ticket.subject}»`,
        data: { ticketId: id },
      });
    } else {
      await this.notifyStaff(id, ticket.subject);
    }

    return message;
  }

  // ────────────────────────────── إدارة الأدمن ──────────────────────────────

  async listForAdmin(query: ListTicketsQuery) {
    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search, mode: "insensitive" } },
              {
                user: {
                  fullName: { contains: query.search, mode: "insensitive" },
                },
              },
              {
                user: {
                  email: { contains: query.search, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.supportTicket.findMany({
        where,
        orderBy: [{ lastReplyAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: TICKET_SUMMARY,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async updateTicket(id: string, input: UpdateTicketInput) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: { id: true, userId: true, subject: true, status: true },
    });
    if (!ticket) throw new NotFoundException("التذكرة غير موجودة");
    if (input.assignedToId) {
      const staff = await this.prisma.user.findFirst({
        where: {
          id: input.assignedToId,
          role: ROLES.ADMIN,
          status: "ACTIVE",
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!staff)
        throw new BadRequestException("اختر مسؤولاً من فريق الدعم النشط");
    }

    const closing =
      (input.status === "RESOLVED" || input.status === "CLOSED") &&
      ticket.status !== "RESOLVED" &&
      ticket.status !== "CLOSED";

    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data: {
        ...input,
        closedAt:
          input.status === "CLOSED"
            ? new Date()
            : input.status
              ? null
              : undefined,
      },
      include: TICKET_SUMMARY,
    });

    if (closing) {
      await this.notifications.create({
        userId: ticket.userId,
        type: "SYSTEM",
        title: "تم إغلاق تذكرتك",
        message: `أُغلقت التذكرة «${ticket.subject}». إن بقيت المشكلة افتح تذكرة جديدة.`,
        data: { ticketId: id },
      });
    }

    return updated;
  }

  /** لوحة الأدمن: كم تذكرة في كل حالة (للشارات). */
  async adminSummary() {
    const grouped = await this.prisma.supportTicket.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    const counts = Object.fromEntries(
      grouped.map((row) => [row.status, row._count._all]),
    ) as Record<string, number>;
    return {
      open: counts.OPEN ?? 0,
      pending: counts.PENDING ?? 0,
      resolved: counts.RESOLVED ?? 0,
      closed: counts.CLOSED ?? 0,
    };
  }

  staff() {
    return this.prisma.user.findMany({
      where: { role: ROLES.ADMIN, status: "ACTIVE", deletedAt: null },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    });
  }

  /**
   * إشعار فريق الدعم. الأدمن قد يكون أكثر من واحد، والإشعار داخل المنصة
   * أضمن من البريد الذي قد لا يكون مضبوطاً.
   */
  private async notifyStaff(ticketId: string, subject: string): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { role: ROLES.ADMIN, deletedAt: null, status: "ACTIVE" },
      select: { id: true },
    });
    await this.notifications.createForUsers(
      admins.map((admin) => admin.id),
      {
        type: "SYSTEM",
        title: "تذكرة دعم بانتظار الرد",
        message: subject,
        data: { ticketId },
      },
    );
  }
}
