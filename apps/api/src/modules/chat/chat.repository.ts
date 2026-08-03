import type { Conversation, ConversationParticipant, Message } from '@prisma/client';

export const CHAT_REPOSITORY = Symbol('CHAT_REPOSITORY');

export type ChatUser = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
};

export type ConversationSummary = Conversation & {
  participants: Array<ConversationParticipant & { user: ChatUser }>;
  /** آخر رسالة فقط — قائمة المحادثات لا تحمّل السجل كاملاً */
  messages: Array<Message & { sender: { id: string; fullName: string } }>;
};

export type MessageWithSender = Message & { sender: ChatUser };

export interface IChatRepository {
  listForUser(userId: string): Promise<ConversationSummary[]>;
  findById(id: string): Promise<ConversationSummary | null>;
  /** المحادثة الثنائية القائمة بين شخصين، إن وُجدت — يمنع تكرار المحادثات. */
  findDirectBetween(userA: string, userB: string): Promise<Conversation | null>;
  createDirect(
    userA: string,
    userB: string,
    subject?: string,
  ): Promise<ConversationSummary>;

  findParticipant(
    conversationId: string,
    userId: string,
  ): Promise<ConversationParticipant | null>;
  markRead(conversationId: string, userId: string, at: Date): Promise<void>;

  listMessages(params: {
    conversationId: string;
    before?: Date;
    take: number;
  }): Promise<MessageWithSender[]>;
  /** ينشئ الرسالة ويحدّث `lastMessageAt` في معاملة واحدة. */
  createMessage(params: {
    conversationId: string;
    senderId: string;
    body: string;
  }): Promise<MessageWithSender>;
  findMessage(id: string): Promise<Message | null>;
  softDeleteMessage(id: string): Promise<void>;

  /** عدد الرسائل غير المقروءة لكل محادثة يشارك فيها المستخدم. */
  countUnread(userId: string): Promise<Map<string, number>>;
}
