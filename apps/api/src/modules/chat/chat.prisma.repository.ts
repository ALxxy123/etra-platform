import { Injectable } from '@nestjs/common';
import type {
  Conversation,
  ConversationParticipant,
  Message,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  ConversationSummary,
  IChatRepository,
  MessageWithSender,
} from './chat.repository';

const CHAT_USER = {
  id: true,
  fullName: true,
  avatarUrl: true,
  role: true,
} as const;

const CONVERSATION_INCLUDE = {
  participants: { include: { user: { select: CHAT_USER } } },
  messages: {
    where: { deletedAt: null },
    include: { sender: { select: { id: true, fullName: true } } },
    orderBy: { createdAt: 'desc' },
    take: 1,
  },
} satisfies Prisma.ConversationInclude;

@Injectable()
export class PrismaChatRepository implements IChatRepository {
  constructor(private readonly prisma: PrismaService) {}

  listForUser(userId: string): Promise<ConversationSummary[]> {
    return this.prisma.conversation.findMany({
      where: { deletedAt: null, participants: { some: { userId } } },
      include: CONVERSATION_INCLUDE,
      // محادثة بلا رسائل بعد تبقى في الأعلى حتى تُستعمل
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
      take: 100,
    }) as Promise<ConversationSummary[]>;
  }

  findById(id: string): Promise<ConversationSummary | null> {
    return this.prisma.conversation.findFirst({
      where: { id, deletedAt: null },
      include: CONVERSATION_INCLUDE,
    }) as Promise<ConversationSummary | null>;
  }

  findDirectBetween(userA: string, userB: string): Promise<Conversation | null> {
    // شرطا `some` منفصلان مقصودان: شرط واحد بـ`in` يطابق محادثة يشارك فيها
    // أحدهما فقط. هنا نطلب وجود الاثنين معاً.
    return this.prisma.conversation.findFirst({
      where: {
        deletedAt: null,
        AND: [
          { participants: { some: { userId: userA } } },
          { participants: { some: { userId: userB } } },
        ],
      },
    });
  }

  createDirect(
    userA: string,
    userB: string,
    subject?: string,
  ): Promise<ConversationSummary> {
    return this.prisma.conversation.create({
      data: {
        subject,
        participants: { create: [{ userId: userA }, { userId: userB }] },
      },
      include: CONVERSATION_INCLUDE,
    }) as Promise<ConversationSummary>;
  }

  findParticipant(
    conversationId: string,
    userId: string,
  ): Promise<ConversationParticipant | null> {
    return this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
  }

  async markRead(
    conversationId: string,
    userId: string,
    at: Date,
  ): Promise<void> {
    await this.prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: at },
    });
  }

  listMessages(params: {
    conversationId: string;
    before?: Date;
    take: number;
  }): Promise<MessageWithSender[]> {
    return this.prisma.message.findMany({
      where: {
        conversationId: params.conversationId,
        deletedAt: null,
        ...(params.before ? { createdAt: { lt: params.before } } : {}),
      },
      include: { sender: { select: CHAT_USER } },
      orderBy: { createdAt: 'desc' },
      take: params.take,
    }) as Promise<MessageWithSender[]>;
  }

  async createMessage(params: {
    conversationId: string;
    senderId: string;
    body: string;
  }): Promise<MessageWithSender> {
    const [message] = await this.prisma.$transaction([
      this.prisma.message.create({
        data: {
          conversationId: params.conversationId,
          senderId: params.senderId,
          body: params.body,
        },
        include: { sender: { select: CHAT_USER } },
      }),
      this.prisma.conversation.update({
        where: { id: params.conversationId },
        data: { lastMessageAt: new Date() },
      }),
      // المُرسِل قرأ رسالته بداهةً — بلا هذا يظهر لنفسه عدّاد غير مقروء
      this.prisma.conversationParticipant.update({
        where: {
          conversationId_userId: {
            conversationId: params.conversationId,
            userId: params.senderId,
          },
        },
        data: { lastReadAt: new Date() },
      }),
    ]);
    return message as MessageWithSender;
  }

  findMessage(id: string): Promise<Message | null> {
    return this.prisma.message.findFirst({ where: { id, deletedAt: null } });
  }

  async softDeleteMessage(id: string): Promise<void> {
    await this.prisma.message.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async countUnread(userId: string): Promise<Map<string, number>> {
    const memberships = await this.prisma.conversationParticipant.findMany({
      where: { userId },
      select: { conversationId: true, lastReadAt: true },
    });
    if (memberships.length === 0) return new Map();

    // استعلام تجميعي واحد بدل استعلام لكل محادثة (N+1). شرط «أحدث من آخر قراءة»
    // يُطبَّق لكل محادثة على حدة عبر OR، وشرط «ليست رسائلي» يستثني ما أرسلته.
    const counts = await this.prisma.message.groupBy({
      by: ['conversationId'],
      where: {
        deletedAt: null,
        senderId: { not: userId },
        OR: memberships.map((membership) => ({
          conversationId: membership.conversationId,
          ...(membership.lastReadAt
            ? { createdAt: { gt: membership.lastReadAt } }
            : {}),
        })),
      },
      _count: { _all: true },
    });

    return new Map(
      counts.map((row) => [row.conversationId, row._count._all]),
    );
  }
}
