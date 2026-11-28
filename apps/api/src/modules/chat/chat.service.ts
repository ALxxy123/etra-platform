import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ROLES, SOCKET_EVENTS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { ModerationService } from '../moderation/moderation.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { chatMessageEmail } from './chat-mail.template';
import { ChatAccessService } from './chat-access.service';
import { ChatMediaService, type ChatAttachmentView } from './chat-media.service';
import {
  CHAT_REPOSITORY,
  type ConversationSummary,
  type IChatRepository,
  type MessageWithSender,
} from './chat.repository';
import type { RequestChatUploadDto, StartConversationDto } from './dto/chat.dto';

const PAGE_SIZE = 50;

/** الرسالة كما تصل للعميل: مرفقاتها بروابط موقّعة، بلا مفاتيح التخزين. */
export type ChatMessageView = Omit<MessageWithSender, 'attachments'> & {
  attachments: ChatAttachmentView[];
};

type SendInput = { body: string; attachmentIds?: readonly string[] };

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(CHAT_REPOSITORY) private readonly repository: IChatRepository,
    private readonly access: ChatAccessService,
    private readonly realtime: RealtimeGateway,
    private readonly moderation: ModerationService,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly media: ChatMediaService,
  ) {}

  /**
   * قائمة المحادثات مع عدّاد غير المقروء لكل واحدة، و`canSend` لكلٍّ منها:
   * المحادثة التي انتهت علاقتها تبقى للقراءة، والواجهة تُخفي خانة الكتابة.
   */
  async listMine(user: AuthUser) {
    const [conversations, unread] = await Promise.all([
      this.repository.listForUser(user.id),
      this.repository.countUnread(user.id),
    ]);
    const writable = await this.access.writableConversationIds(user, conversations);
    return conversations.map((conversation) => ({
      ...conversation,
      unreadCount: unread.get(conversation.id) ?? 0,
      canSend: writable.has(conversation.id),
    }));
  }

  /** المرشدون الذين يستطيع الطالب أن يبدأ مراسلتهم — راجع `studentContacts`. */
  contacts(user: AuthUser) {
    return this.access.studentContacts(user);
  }

  /**
   * يفتح محادثة مع طرف، أو يعيد القائمة بينهما إن وُجدت.
   * إعادة استعمال المحادثة القائمة مقصودة: نسختان لنفس الطرفين تشتّتان السجل
   * وتجعلان «غير المقروء» بلا معنى.
   */
  async start(user: AuthUser, dto: StartConversationDto) {
    await this.access.ensureCanStartWith(user, dto.userId);

    const existing = await this.repository.findDirectBetween(user.id, dto.userId);
    const conversation = existing
      ? await this.getOrThrow(existing.id)
      : await this.repository.createDirect(user.id, dto.userId, dto.subject);

    if (!existing) {
      this.realtime.emitToUser(
        dto.userId,
        SOCKET_EVENTS.CHAT_CONVERSATION_NEW,
        { conversationId: conversation.id },
      );
    }
    if (dto.message) {
      await this.sendMessage(user, conversation.id, { body: dto.message });
    }
    return this.getOne(user, conversation.id);
  }

  async getOne(
    user: AuthUser,
    id: string,
  ): Promise<ConversationSummary & { canSend: boolean }> {
    const conversation = await this.getOrThrow(id);
    this.ensureMember(user, conversation);
    const writable = await this.access.writableConversationIds(user, [conversation]);
    return { ...conversation, canSend: writable.has(conversation.id) };
  }

  /**
   * الرسائل من الأحدث للأقدم مع ترحيل بالمؤشّر الزمني.
   * الترحيل بالإزاحة يتخطّى رسائل أو يكرّرها حين تصل رسالة جديدة أثناء التصفّح،
   * فالمؤشّر (`before`) هو الصحيح هنا.
   */
  async listMessages(
    user: AuthUser,
    conversationId: string,
    before?: string,
  ): Promise<ChatMessageView[]> {
    const conversation = await this.getOrThrow(conversationId);
    this.ensureMember(user, conversation);

    const cursor = before ? new Date(before) : undefined;
    const rows = await this.repository.listMessages({
      conversationId,
      before: cursor && !Number.isNaN(cursor.getTime()) ? cursor : undefined,
      take: PAGE_SIZE,
    });
    return Promise.all(rows.map((row) => this.present(row)));
  }

  /**
   * تذكرة رفع صورة أو مقطع لهذه المحادثة. الشروط شروط الإرسال نفسها: عضوٌ
   * يملك الكتابة الآن — محادثة انتهت علاقتها لا تقبل رفعاً كما لا تقبل نصاً.
   */
  async requestUpload(user: AuthUser, conversationId: string, dto: RequestChatUploadDto) {
    const conversation = await this.getOrThrow(conversationId);
    this.ensureMember(user, conversation);
    await this.access.ensureCanSend(user, conversation);
    return this.media.createUpload(user.id, conversationId, dto);
  }

  /** إزالة مرفق من الدرج قبل الإرسال — يُحذف ملفه فوراً لا بعد يوم. */
  discardUpload(user: AuthUser, attachmentId: string): Promise<void> {
    return this.media.discardPending(user.id, attachmentId);
  }

  async sendMessage(
    user: AuthUser,
    conversationId: string,
    dto: SendInput,
  ): Promise<ChatMessageView> {
    const conversation = await this.getOrThrow(conversationId);
    this.ensureMember(user, conversation);
    // العضوية تكفي للقراءة لا للكتابة: العلاقة قد انتهت منذ فُتحت المحادثة.
    await this.access.ensureCanSend(user, conversation);

    const body = dto.body.trim();
    const attachmentIds = [...new Set(dto.attachmentIds ?? [])];
    if (!body && !attachmentIds.length) {
      throw new BadRequestException('اكتب رسالة أو أرفق صورة أو مقطعاً');
    }
    if (body) {
      const banned = await this.moderation.findBanned(body);
      if (banned) {
        throw new ForbiddenException('الرسالة تحتوي كلمات غير مسموح بها');
      }
    }
    if (attachmentIds.length) {
      await this.media.assertAttachable(user.id, conversationId, attachmentIds);
    }

    const message = await this.present(
      await this.repository.createMessage({
        conversationId,
        senderId: user.id,
        body,
        attachmentIds,
      }),
    );

    for (const participant of conversation.participants) {
      if (participant.userId === user.id) continue;
      this.realtime.emitToUser(
        participant.userId,
        SOCKET_EVENTS.CHAT_MESSAGE_NEW,
        message,
      );
    }
    // Only saved, authorized messages trigger email, including the first message.
    await this.notifyByEmail(user, conversation);
    return message;
  }

  private async notifyByEmail(user: AuthUser, conversation: ConversationSummary): Promise<void> {
    const senderName = conversation.participants.find((p) => p.userId === user.id)?.user.fullName ?? 'مستخدم إترا';
    for (const participant of conversation.participants) {
      if (participant.userId === user.id) continue;
      if (participant.user.role !== ROLES.STUDENT && participant.user.role !== ROLES.MENTOR) continue;
      try {
        // Fetch email privately; never add it to the public conversation payload.
        const recipient = await this.prisma.user.findUnique({
          where: { id: participant.userId },
          select: { email: true, fullName: true },
        });
        if (!recipient?.email) continue;
        const accepted = await this.mail.send(chatMessageEmail({
          to: recipient.email,
          fullName: recipient.fullName,
          senderName,
          role: participant.user.role === ROLES.MENTOR ? 'mentor' : 'student',
          conversationId: conversation.id,
        }));
        if (!accepted) this.logger.warn('Chat email was not accepted by the mail provider');
      } catch {
        // The chat message is already committed; email failure must not invite a duplicate send.
        this.logger.warn('Chat email notification failed; chat message remains saved');
      }
    }
  }

  async markRead(user: AuthUser, conversationId: string): Promise<void> {
    const conversation = await this.getOrThrow(conversationId);
    this.ensureMember(user, conversation);
    await this.repository.markRead(conversationId, user.id, new Date());
  }

  /** حذف رسالة: كاتبها أو المدير. الحذف ناعم ليبقى أثر الإشراف. */
  async deleteMessage(user: AuthUser, messageId: string): Promise<void> {
    const message = await this.repository.findMessage(messageId);
    if (!message) throw new NotFoundException('الرسالة غير موجودة');
    if (message.senderId !== user.id && user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('لا تملك صلاحية حذف هذه الرسالة');
    }
    await this.repository.softDeleteMessage(messageId);
  }

  // ─────────────────────────────── مساعدات ───────────────────────────────

  private async present(row: MessageWithSender): Promise<ChatMessageView> {
    const { attachments, ...message } = row;
    return { ...message, attachments: await this.media.present(attachments ?? []) };
  }

  private async getOrThrow(id: string): Promise<ConversationSummary> {
    const conversation = await this.repository.findById(id);
    if (!conversation) throw new NotFoundException('المحادثة غير موجودة');
    return conversation;
  }

  /**
   * العضوية شرط الوصول — والمدير ليس استثناءً هنا عمداً: قراءة رسائل خاصة بين
   * طرفين آخرين ليست صلاحية إدارية، وأي تدخّل يبدأ بمحادثة يُدعى إليها.
   */
  private ensureMember(user: AuthUser, conversation: ConversationSummary): void {
    const member = conversation.participants.some((p) => p.userId === user.id);
    if (!member) throw new ForbiddenException('لست طرفاً في هذه المحادثة');
  }
}
