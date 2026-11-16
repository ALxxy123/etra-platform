import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ROLES, SOCKET_EVENTS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { ambassadorAdminReplyEmail, webOrigin } from '../mail/mail.templates';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SettingsService } from '../settings/settings.service';
import { AMBASSADOR_AUDIT, AmbassadorAuditService } from './ambassador-audit.service';
import {
  ADMIN_TEAM_NAME,
  AMBASSADOR_GROUP_THREAD_ID,
  BODY_REJECTION_MESSAGES,
  DUPLICATE_WINDOW_MS,
  GROUP_RULES,
  GROUP_TITLE,
  MAX_PAGE_SIZE,
  MAX_PINNED,
  PAGE_SIZE,
  canAccessDirect,
  canAccessGroup,
  canDeleteOwn,
  excerpt,
  isMuted,
  muteUntil,
  nextReadSeq,
  rateDecision,
  resolveSenderKind,
  sanitizeBody,
  toMessageView,
  validateBody,
  type ChatMembership,
  type ChatViewer,
  type MessageView,
  type StoredMessage,
} from './ambassador-chat.rules';
import { ACTIVE_MEMBERSHIP, ADMITTED_PROFILE, membershipState } from './ambassador-membership';

type Scope = 'GROUP' | 'DIRECT';

export type SendInput = {
  body: string;
  clientMessageId: string;
  replyToId?: string;
  asOfficial?: boolean;
};

export type PageQuery = { before?: number; after?: number; limit?: number };

const SENDER = { select: { id: true, fullName: true, avatarUrl: true } } as const;
const MESSAGE_INCLUDE = {
  sender: SENDER,
  replyTo: { include: { sender: SENDER } },
} as const;

type Thread = {
  id: string;
  kind: Scope;
  ambassadorUserId: string | null;
  lastSeq: number;
  adminLastReadSeq: number;
};

const tooMany = (message: string) => new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);

/**
 * محادثات السفراء: «مجتمع سفراء إترا» والمراسلة الخاصة مع الإدارة.
 *
 * ### ما يضمنه هذا الملف
 * - **الهوية من الجلسة**: لا معرّف سفير يُقبل من جسم الطلب. محادثة السفير
 *   الخاصة تُشتقّ من حسابه، فلا معرّف محادثة يُغيَّر للوصول إلى غيره.
 * - **الترتيب والاستعادة**: التسلسل يُسنَد تحت قفل صفّ المحادثة، فـ«ما بعد
 *   التسلسل N» عند إعادة الاتصال لا يفوّت رسالة ولا يكرّرها.
 * - **الإرسال الآمن للإعادة**: `clientMessageId` فريد لكل مرسل؛ إعادة المحاولة
 *   تعيد الرسالة المحفوظة نفسها.
 * - **الحفظ قبل البثّ**: البثّ اللحظي بعد التزام المعاملة فقط.
 * - **لا محتوى خاصّ في السجلات**: السجل التشغيلي وسجل التدقيق يحملان المعرّفات
 *   لا نصوص الرسائل الخاصة.
 */
@Injectable()
export class AmbassadorChatService {
  private readonly logger = new Logger(AmbassadorChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly audit: AmbassadorAuditService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly mail?: MailService,
  ) {}

  // ───────────────────────────── الهوية والصلاحية ─────────────────────────────

  private viewer(user: AuthUser): ChatViewer {
    return { id: user.id, isAdmin: user.role === ROLES.ADMIN };
  }

  private requireAdmin(user: AuthUser): ChatViewer {
    const viewer = this.viewer(user);
    if (!viewer.isAdmin) throw new ForbiddenException('ليس لديك صلاحية الإشراف على محادثات السفراء');
    return viewer;
  }

  private async assertEnabled(): Promise<void> {
    if (this.settings && !(await this.settings.get('ambassadors.chatEnabled'))) {
      throw new ServiceUnavailableException('محادثات السفراء متوقفة مؤقتاً');
    }
  }

  /** حالة عضوية المستخدم الآن — تُقرأ من القاعدة عند كل طلب، لا من الرمز. */
  private async membership(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<ChatMembership> {
    const profile = await db.ambassadorProfile.findFirst({
      where: { AND: [ADMITTED_PROFILE, { userId }] },
      select: {
        isActive: true,
        deletedAt: true,
        user: { select: { status: true, deletedAt: true } },
      },
    });
    return membershipState(profile);
  }

  private async groupThread(db: Prisma.TransactionClient = this.prisma): Promise<Thread> {
    const thread = await db.ambassadorChatThread.upsert({
      where: { id: AMBASSADOR_GROUP_THREAD_ID },
      update: {},
      create: { id: AMBASSADOR_GROUP_THREAD_ID, kind: 'GROUP' },
    });
    return thread as Thread;
  }

  /** محادثة السفير الخاصة — تُنشأ عند أول حاجة. الفهرس الفريد يحسم التسابق. */
  private async directThreadFor(ownerId: string): Promise<Thread> {
    const existing = await this.prisma.ambassadorChatThread.findUnique({
      where: { ambassadorUserId: ownerId },
    });
    if (existing) return existing as Thread;
    try {
      return (await this.prisma.ambassadorChatThread.create({
        data: { kind: 'DIRECT', ambassadorUserId: ownerId },
      })) as Thread;
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      return (await this.prisma.ambassadorChatThread.findUniqueOrThrow({
        where: { ambassadorUserId: ownerId },
      })) as Thread;
    }
  }

  /** يرفض الوصول برسالة واحدة لا تفرّق بين «غير موجود» و«ليس لك». */
  private async memberGroup(user: AuthUser): Promise<{ viewer: ChatViewer; thread: Thread }> {
    await this.assertEnabled();
    const viewer = this.viewer(user);
    const membership = viewer.isAdmin ? 'NONE' : await this.membership(viewer.id);
    if (!canAccessGroup(viewer, membership)) {
      throw new ForbiddenException('مجتمع السفراء متاح للسفراء النشطين فقط');
    }
    return { viewer, thread: await this.groupThread() };
  }

  private async memberDirect(user: AuthUser): Promise<{ viewer: ChatViewer; thread: Thread }> {
    await this.assertEnabled();
    const viewer = this.viewer(user);
    // المسؤول يدخل الخاص من صندوق الإدارة لا من مسار السفير.
    if (viewer.isAdmin) throw new ForbiddenException('استعمل صندوق محادثات السفراء');
    const membership = await this.membership(viewer.id);
    if (!canAccessDirect(viewer, membership, viewer.id)) {
      throw new ForbiddenException('التواصل مع الإدارة متاح لسفراء إترا فقط');
    }
    return { viewer, thread: await this.directThreadFor(viewer.id) };
  }

  private async adminDirect(user: AuthUser, threadId: string): Promise<{ viewer: ChatViewer; thread: Thread }> {
    await this.assertEnabled();
    const viewer = this.requireAdmin(user);
    const thread = await this.prisma.ambassadorChatThread.findFirst({
      where: { id: threadId, kind: 'DIRECT' },
    });
    if (!thread) throw new NotFoundException('المحادثة غير موجودة');
    return { viewer, thread: thread as Thread };
  }

  // ───────────────────────────── القراءة ─────────────────────────────

  private async memberRow(threadId: string, userId: string) {
    return this.prisma.ambassadorChatMember.findUnique({
      where: { threadId_userId: { threadId, userId } },
    });
  }

  private unreadCount(threadId: string, viewerId: string, lastReadSeq: number) {
    return this.prisma.ambassadorChatMessage.count({
      where: {
        threadId,
        seq: { gt: lastReadSeq },
        senderId: { not: viewerId },
        hiddenAt: null,
        deletedAt: null,
      },
    });
  }

  private async page(
    thread: Thread,
    viewer: ChatViewer,
    query: PageQuery,
    readSeq: number,
  ) {
    const take = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.limit ?? PAGE_SIZE)));
    const forward = query.after !== undefined;
    const rows = await this.prisma.ambassadorChatMessage.findMany({
      where: {
        threadId: thread.id,
        ...(forward ? { seq: { gt: query.after } } : {}),
        ...(!forward && query.before !== undefined ? { seq: { lt: query.before } } : {}),
      },
      orderBy: { seq: forward ? 'asc' : 'desc' },
      take: take + 1,
      include: MESSAGE_INCLUDE,
    });
    const more = rows.length > take;
    const slice = rows.slice(0, take);
    if (!forward) slice.reverse();
    // تُعاد قراءة آخر تسلسل بعد جلب الصفحة: ما يصل أثناء الجلب يظهر في `lastSeq`
    // فيعرف العميل أن عليه طلب ما بعده.
    const current = await this.prisma.ambassadorChatThread.findUniqueOrThrow({
      where: { id: thread.id },
      select: { lastSeq: true },
    });
    return {
      messages: slice.map((row) => toMessageView(row as unknown as StoredMessage, viewer, thread.kind)),
      /** في الترحيل للخلف: هل توجد رسائل أقدم. في `after`: هل بقي أحدث. */
      hasMore: more,
      lastSeq: current.lastSeq,
      lastReadSeq: readSeq,
    };
  }

  private async pinned(thread: Thread, viewer: ChatViewer): Promise<MessageView[]> {
    const rows = await this.prisma.ambassadorChatMessage.findMany({
      where: { threadId: thread.id, pinnedAt: { not: null }, hiddenAt: null, deletedAt: null },
      orderBy: { pinnedAt: 'desc' },
      take: MAX_PINNED,
      include: MESSAGE_INCLUDE,
    });
    return rows.map((row) => toMessageView(row as unknown as StoredMessage, viewer, 'GROUP'));
  }

  /** ما تحتاجه لوحة السفير لعرض الشارات والاختصارات — بلا نصوص رسائل. */
  async overview(user: AuthUser) {
    const viewer = this.viewer(user);
    if (viewer.isAdmin) throw new ForbiddenException('استعمل لوحة الإدارة');
    const membership = await this.membership(viewer.id);
    if (membership === 'NONE') throw new ForbiddenException('لا تملك ملف سفير');
    const enabled = this.settings ? await this.settings.get('ambassadors.chatEnabled') : true;
    if (!enabled) {
      return { enabled: false, membership, group: null, direct: null };
    }
    const direct = await this.prisma.ambassadorChatThread.findUnique({
      where: { ambassadorUserId: viewer.id },
      select: { id: true, lastMessageAt: true },
    });
    const directMember = direct ? await this.memberRow(direct.id, viewer.id) : null;
    const directUnread = direct
      ? await this.unreadCount(direct.id, viewer.id, directMember?.lastReadSeq ?? 0)
      : 0;
    let group: null | {
      title: string;
      unread: number;
      mutedUntil: Date | null;
      lastMessageAt: Date | null;
    } = null;
    if (membership === 'ACTIVE') {
      const thread = await this.prisma.ambassadorChatThread.findUnique({
        where: { id: AMBASSADOR_GROUP_THREAD_ID },
        select: { lastMessageAt: true },
      });
      const member = await this.memberRow(AMBASSADOR_GROUP_THREAD_ID, viewer.id);
      group = {
        title: GROUP_TITLE,
        unread: await this.unreadCount(AMBASSADOR_GROUP_THREAD_ID, viewer.id, member?.lastReadSeq ?? 0),
        mutedUntil: isMuted(member?.mutedUntil) ? member!.mutedUntil : null,
        lastMessageAt: thread?.lastMessageAt ?? null,
      };
    }
    return {
      enabled: true,
      membership,
      group,
      direct: { unread: directUnread, lastMessageAt: direct?.lastMessageAt ?? null },
    };
  }

  async groupMessages(user: AuthUser, query: PageQuery) {
    const { viewer, thread } = await this.memberGroup(user);
    const member = await this.memberRow(thread.id, viewer.id);
    const [page, pinned, unread] = await Promise.all([
      this.page(thread, viewer, query, member?.lastReadSeq ?? 0),
      this.pinned(thread, viewer),
      this.unreadCount(thread.id, viewer.id, member?.lastReadSeq ?? 0),
    ]);
    return {
      ...page,
      title: GROUP_TITLE,
      rules: GROUP_RULES,
      pinned,
      unread,
      mutedUntil: isMuted(member?.mutedUntil) ? member!.mutedUntil : null,
      muteReason: isMuted(member?.mutedUntil) ? (member!.muteReason ?? null) : null,
      canSend: !isMuted(member?.mutedUntil),
    };
  }

  async directMessages(user: AuthUser, query: PageQuery) {
    const { viewer, thread } = await this.memberDirect(user);
    const member = await this.memberRow(thread.id, viewer.id);
    const [page, unread] = await Promise.all([
      this.page(thread, viewer, query, member?.lastReadSeq ?? 0),
      this.unreadCount(thread.id, viewer.id, member?.lastReadSeq ?? 0),
    ]);
    return { ...page, title: ADMIN_TEAM_NAME, unread, canSend: true };
  }

  // ───────────────────────────── القراءة: المؤشّر ─────────────────────────────

  private async markMemberRead(thread: Thread, viewerId: string, seq: number) {
    const current = await this.prisma.ambassadorChatThread.findUniqueOrThrow({
      where: { id: thread.id },
      select: { lastSeq: true },
    });
    const next = nextReadSeq(0, seq, current.lastSeq);
    await this.prisma.ambassadorChatMember.createMany({
      data: [{ threadId: thread.id, userId: viewerId, lastReadSeq: next }],
      skipDuplicates: true,
    });
    await this.prisma.ambassadorChatMember.updateMany({
      where: { threadId: thread.id, userId: viewerId, lastReadSeq: { lt: next } },
      data: { lastReadSeq: next },
    });
    const lastReadSeq = (await this.memberRow(thread.id, viewerId))?.lastReadSeq ?? next;
    return { lastReadSeq, unread: await this.unreadCount(thread.id, viewerId, lastReadSeq) };
  }

  async markGroupRead(user: AuthUser, seq: number) {
    const { viewer, thread } = await this.memberGroup(user);
    return this.markMemberRead(thread, viewer.id, seq);
  }

  async markDirectRead(user: AuthUser, seq: number) {
    const { viewer, thread } = await this.memberDirect(user);
    return this.markMemberRead(thread, viewer.id, seq);
  }

  // ───────────────────────────── الإرسال ─────────────────────────────

  async sendToGroup(user: AuthUser, input: SendInput) {
    const { viewer, thread } = await this.memberGroup(user);
    return this.send(thread, viewer, input);
  }

  async sendToAdmins(user: AuthUser, input: SendInput) {
    const { viewer, thread } = await this.memberDirect(user);
    return this.send(thread, viewer, { ...input, asOfficial: false });
  }

  async adminReply(user: AuthUser, threadId: string, input: SendInput) {
    const { viewer, thread } = await this.adminDirect(user, threadId);
    return this.send(thread, viewer, { ...input, asOfficial: false });
  }

  private async send(thread: Thread, viewer: ChatViewer, input: SendInput): Promise<MessageView> {
    const body = sanitizeBody(input.body);
    const rejection = validateBody(body, { isAdmin: viewer.isAdmin });
    if (rejection) throw new BadRequestException(BODY_REJECTION_MESSAGES[rejection]);
    if (!viewer.isAdmin && (await this.moderation.findBanned(body))) {
      throw new BadRequestException('الرسالة تحتوي كلمات غير مسموح بها');
    }
    const senderKind = resolveSenderKind(viewer, thread.kind === 'GROUP' && input.asOfficial);

    const result = await this.prisma.$transaction(
      async (tx) => {
        // قفل صفّ المحادثة: يسلسل الإرسال، ويجعل فحص التكرار بعده قاطعاً.
        const locked = await tx.$queryRaw<Array<{ lastSeq: number }>>`
          SELECT "lastSeq" FROM "ambassador_chat_threads" WHERE "id" = ${thread.id}::uuid FOR UPDATE`;
        if (!locked.length) throw new NotFoundException('المحادثة غير موجودة');

        const duplicate = await tx.ambassadorChatMessage.findUnique({
          where: {
            senderId_clientMessageId: { senderId: viewer.id, clientMessageId: input.clientMessageId },
          },
          include: MESSAGE_INCLUDE,
        });
        if (duplicate) {
          if (duplicate.threadId !== thread.id) {
            throw new ConflictException('مفتاح الرسالة مستعمل في محادثة أخرى');
          }
          return { message: duplicate, fresh: false as const, ownerReadSeq: 0, hadUnreadStaff: true };
        }

        if (!viewer.isAdmin) {
          // تُعاد قراءة العضوية داخل المعاملة: إيقاف وقع للتوّ يمنع هذه الرسالة.
          const membership = await this.membership(viewer.id, tx);
          const allowed =
            thread.kind === 'GROUP'
              ? canAccessGroup(viewer, membership)
              : canAccessDirect(viewer, membership, thread.ambassadorUserId ?? '');
          if (!allowed) throw new ForbiddenException('لم تعد هذه المحادثة متاحة لحسابك');
          const member = await tx.ambassadorChatMember.findUnique({
            where: { threadId_userId: { threadId: thread.id, userId: viewer.id } },
          });
          if (thread.kind === 'GROUP' && isMuted(member?.mutedUntil)) {
            throw new ForbiddenException('قُيّدت كتابتك في المجموعة مؤقتاً من قِبل الإدارة');
          }
          const recent = await tx.ambassadorChatMessage.findMany({
            where: {
              senderId: viewer.id,
              threadId: thread.id,
              createdAt: { gt: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
            },
            orderBy: { createdAt: 'desc' },
            take: 12,
            select: { body: true, createdAt: true },
          });
          const decision = rateDecision(recent, body);
          if (decision === 'TOO_FAST') throw tooMany('أرسلت رسائل كثيرة بسرعة — انتظر لحظات ثم أعد المحاولة');
          if (decision === 'DUPLICATE') throw tooMany('أرسلت هذه الرسالة نفسها للتوّ');
        }

        let replyToId: string | null = null;
        if (input.replyToId) {
          const target = await tx.ambassadorChatMessage.findFirst({
            where: { id: input.replyToId, threadId: thread.id },
            select: { id: true },
          });
          // الرد على رسالة من محادثة أخرى يُرفض: لا تسريب مقتطف عبر المحادثات.
          if (!target) throw new BadRequestException('الرسالة المردود عليها غير موجودة في هذه المحادثة');
          replyToId = target.id;
        }

        const seq = locked[0]!.lastSeq + 1;
        const now = new Date();
        const created = await tx.ambassadorChatMessage.create({
          data: {
            threadId: thread.id,
            seq,
            senderId: viewer.id,
            senderKind,
            body,
            replyToId,
            clientMessageId: input.clientMessageId,
            createdAt: now,
          },
          include: MESSAGE_INCLUDE,
        });

        let ownerReadSeq = 0;
        let hadUnreadStaff = false;
        if (thread.kind === 'DIRECT' && thread.ambassadorUserId) {
          const owner = await tx.ambassadorChatMember.findUnique({
            where: { threadId_userId: { threadId: thread.id, userId: thread.ambassadorUserId } },
            select: { lastReadSeq: true },
          });
          ownerReadSeq = owner?.lastReadSeq ?? 0;
          if (viewer.isAdmin) {
            hadUnreadStaff =
              (await tx.ambassadorChatMessage.count({
                where: {
                  threadId: thread.id,
                  seq: { gt: ownerReadSeq, lt: seq },
                  senderKind: { not: 'AMBASSADOR' },
                  hiddenAt: null,
                  deletedAt: null,
                },
              })) > 0;
          }
        }

        await tx.ambassadorChatThread.update({
          where: { id: thread.id },
          data: {
            lastSeq: seq,
            lastMessageAt: now,
            ...(thread.kind === 'DIRECT'
              ? viewer.isAdmin
                ? { needsReply: false, adminLastReadSeq: seq }
                : { needsReply: true, lastAmbassadorSeq: seq, resolvedAt: null, resolvedById: null }
              : {}),
          },
        });
        // من يرسل قرأ ما قبله: مؤشّره يتقدّم إلى رسالته.
        await tx.ambassadorChatMember.upsert({
          where: { threadId_userId: { threadId: thread.id, userId: viewer.id } },
          update: { lastReadSeq: seq },
          create: { threadId: thread.id, userId: viewer.id, lastReadSeq: seq },
        });

        if (senderKind === 'OFFICIAL') {
          await this.audit.record(
            {
              action: AMBASSADOR_AUDIT.CHAT_OFFICIAL_MESSAGE,
              actorId: viewer.id,
              entityType: 'message',
              entityId: created.id,
              metadata: { seq, excerpt: excerpt(body, 120) },
            },
            tx,
          );
        } else if (thread.kind === 'DIRECT' && viewer.isAdmin) {
          // أيّ مسؤول تولّى هذا الرد — المعرّفات فقط، بلا نصّ الرسالة الخاصة.
          await this.audit.record(
            {
              action: AMBASSADOR_AUDIT.CHAT_DIRECT_REPLY,
              actorId: viewer.id,
              targetUserId: thread.ambassadorUserId,
              entityType: 'thread',
              entityId: thread.id,
              metadata: { messageId: created.id, seq },
            },
            tx,
          );
        }
        return { message: created, fresh: true as const, ownerReadSeq, hadUnreadStaff };
      },
      { maxWait: 10_000, timeout: 15_000 },
    );

    const stored = result.message as unknown as StoredMessage;
    if (result.fresh) {
      // بعد التزام المعاملة فقط: لا يُبثّ ما لم يُحفظ.
      await this.afterSend(thread, viewer, stored, result).catch((error: unknown) =>
        this.logger.error(`بثّ رسالة سفراء ${stored.id}: ${String(error)}`),
      );
    }
    return toMessageView(stored, viewer, thread.kind);
  }

  // ───────────────────────────── البثّ والإشعارات ─────────────────────────────

  private async adminIds(): Promise<string[]> {
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    return admins.map((admin) => admin.id);
  }

  private async activeAmbassadorIds(): Promise<string[]> {
    const rows = await this.prisma.ambassadorProfile.findMany({
      where: ACTIVE_MEMBERSHIP,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  /**
   * مستلمو المحادثة **كما هم الآن**: السفير الموقوف يخرج من البثّ فور إيقافه،
   * والمحادثة الخاصة لا تصل إلا صاحبها والمسؤولين.
   */
  private async audience(thread: Thread): Promise<{ admins: Set<string>; members: string[] }> {
    const admins = new Set(await this.adminIds());
    const members =
      thread.kind === 'GROUP'
        ? await this.activeAmbassadorIds()
        : thread.ambassadorUserId
          ? [thread.ambassadorUserId]
          : [];
    return { admins, members: members.filter((id) => !admins.has(id)) };
  }

  private async broadcast(
    thread: Thread,
    event: string,
    build: (viewer: ChatViewer) => unknown,
  ): Promise<void> {
    const { admins, members } = await this.audience(thread);
    await this.realtime.emitToUsers([...admins, ...members], event, (userId) =>
      build({ id: userId, isAdmin: admins.has(userId) }),
    );
  }

  private envelope(thread: Thread, message: StoredMessage, viewer: ChatViewer) {
    return {
      scope: thread.kind === 'GROUP' ? 'group' : 'direct',
      threadId: viewer.isAdmin || thread.kind === 'GROUP' ? thread.id : undefined,
      message: toMessageView(message, viewer, thread.kind),
    };
  }

  private async afterSend(
    thread: Thread,
    sender: ChatViewer,
    message: StoredMessage,
    context: { ownerReadSeq: number; hadUnreadStaff: boolean },
  ): Promise<void> {
    await this.broadcast(thread, SOCKET_EVENTS.AMBASSADOR_CHAT_MESSAGE, (viewer) =>
      this.envelope(thread, message, viewer),
    );

    if (thread.kind === 'GROUP') {
      if (message.senderKind !== 'OFFICIAL') return;
      // الإعلان الرسمي وحده يولّد إشعاراً — لا إشعار لكل رسالة في المجموعة.
      await this.notifications.createForUsers(await this.activeAmbassadorIds(), {
        type: 'SYSTEM',
        title: 'إعلان جديد من إترا في مجتمع السفراء',
        message: excerpt(message.body, 140),
        data: { kind: 'ambassador-chat', scope: 'group', messageId: message.id },
      });
      return;
    }

    const ownerId = thread.ambassadorUserId;
    if (!ownerId) return;
    if (!sender.isAdmin) {
      // إشعار واحد للمسؤولين حتى يقرؤوا: المفتاح يتغيّر بتقدّم قراءة الإدارة.
      await this.notifications.notifyAdmins({
        type: 'SYSTEM',
        title: 'رسالة جديدة من سفير',
        message: `${message.sender.fullName} أرسل رسالة إلى الإدارة.`,
        data: { kind: 'ambassador-chat', scope: 'direct', threadId: thread.id, path: `/admin/ambassadors?tab=inbox&thread=${thread.id}` },
        dedupeKey: `amb-dm:${thread.id}:${thread.adminLastReadSeq}`,
      });
      return;
    }
    // ردّ الإدارة: إشعار وبريد واحد حتى يقرأ السفير، لا مع كل رسالة.
    await this.notifications.create({
      userId: ownerId,
      type: 'SYSTEM',
      title: 'رد جديد من إدارة إترا',
      message: 'وصلك رد في «تواصل مع الإدارة» داخل لوحة السفير.',
      data: { kind: 'ambassador-chat', scope: 'direct' },
      dedupeKey: `amb-dm-reply:${thread.id}:${context.ownerReadSeq}`,
    });
    if (context.hadUnreadStaff || !this.mail) return;
    try {
      const owner = await this.prisma.user.findUnique({
        where: { id: ownerId },
        select: { email: true, fullName: true, role: true },
      });
      if (!owner?.email) return;
      const path =
        owner.role === ROLES.AMBASSADOR
          ? '/ambassador/contact'
          : `/${owner.role === ROLES.MENTOR ? 'mentor' : 'student'}/ambassador?section=contact`;
      await this.mail.send(
        ambassadorAdminReplyEmail({
          to: owner.email,
          fullName: owner.fullName,
          url: `${webOrigin()}${path}`,
        }),
      );
    } catch {
      // الرسالة محفوظة والإشعار داخل المنصة وصل؛ فشل البريد لا يُعيد الإرسال.
      this.logger.warn('تعذّر إرسال بريد رد الإدارة على سفير');
    }
  }

  private async broadcastUpdate(thread: Thread, messageId: string): Promise<void> {
    const row = await this.prisma.ambassadorChatMessage.findUnique({
      where: { id: messageId },
      include: MESSAGE_INCLUDE,
    });
    if (!row) return;
    const message = row as unknown as StoredMessage;
    await this.broadcast(thread, SOCKET_EVENTS.AMBASSADOR_CHAT_UPDATED, (viewer) =>
      this.envelope(thread, message, viewer),
    ).catch((error: unknown) => this.logger.error(`بثّ تحديث رسالة ${messageId}: ${String(error)}`));
  }

  private async loadMessage(messageId: string) {
    const message = await this.prisma.ambassadorChatMessage.findUnique({
      where: { id: messageId },
      include: { thread: true },
    });
    if (!message) throw new NotFoundException('الرسالة غير موجودة');
    return message;
  }

  /** وصول المستخدم إلى محادثة رسالة بعينها — يمنع العمل على رسائل محادثة غيره. */
  private async assertThreadAccess(viewer: ChatViewer, thread: Thread): Promise<void> {
    if (viewer.isAdmin) return;
    const membership = await this.membership(viewer.id);
    const allowed =
      thread.kind === 'GROUP'
        ? canAccessGroup(viewer, membership)
        : canAccessDirect(viewer, membership, thread.ambassadorUserId ?? '');
    // نفس رسالة «غير موجودة»: لا يُكشف وجود رسالة في محادثة لا يملكها.
    if (!allowed) throw new NotFoundException('الرسالة غير موجودة');
  }

  // ───────────────────────────── أفعال السفير على الرسائل ─────────────────────────────

  async deleteOwn(user: AuthUser, messageId: string) {
    await this.assertEnabled();
    const viewer = this.viewer(user);
    const message = await this.loadMessage(messageId);
    const thread = message.thread as Thread;
    await this.assertThreadAccess(viewer, thread);
    if (!canDeleteOwn(viewer, message)) {
      throw new ForbiddenException('لا يمكنك حذف رسالة غيرك');
    }
    if (!message.deletedAt) {
      await this.prisma.ambassadorChatMessage.update({
        where: { id: messageId },
        data: { deletedAt: new Date(), pinnedAt: null, pinnedById: null },
      });
      await this.broadcastUpdate(thread, messageId);
    }
    return { deleted: true };
  }

  async report(user: AuthUser, messageId: string, reason: string) {
    const { viewer } = await this.memberGroup(user);
    const message = await this.loadMessage(messageId);
    if (message.threadId !== AMBASSADOR_GROUP_THREAD_ID) {
      throw new NotFoundException('الرسالة غير موجودة');
    }
    if (message.senderId === viewer.id) throw new BadRequestException('لا يمكنك الإبلاغ عن رسالتك');
    if (message.deletedAt || message.hiddenAt) {
      throw new BadRequestException('هذه الرسالة لم تعد ظاهرة');
    }
    try {
      await this.prisma.ambassadorChatReport.create({
        data: { messageId, reporterId: viewer.id, reason: sanitizeBody(reason).slice(0, 500) },
      });
    } catch (error) {
      // بلاغ مكرّر من الشخص نفسه: مقبول بلا صفّ ثانٍ ولا إشعار ثانٍ.
      if ((error as { code?: string }).code === 'P2002') return { reported: true };
      throw error;
    }
    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: 'بلاغ عن رسالة في مجتمع السفراء',
      message: 'أبلغ سفير عن رسالة تحتاج مراجعتك.',
      data: { kind: 'ambassador-chat', scope: 'reports', messageId, path: '/admin/ambassadors?tab=community' },
      dedupeKey: `amb-chat-report:${messageId}`,
    });
    await this.realtime.emitToUsers(await this.adminIds(), SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, () => ({
      scope: 'reports',
    }));
    return { reported: true };
  }

  // ───────────────────────────── الإشراف: المجموعة ─────────────────────────────

  async adminGroupMessages(user: AuthUser, query: PageQuery & { search?: string }) {
    await this.assertEnabled();
    const viewer = this.requireAdmin(user);
    const thread = await this.groupThread();
    const member = await this.memberRow(thread.id, viewer.id);
    const search = query.search?.trim();
    if (search) {
      const rows = await this.prisma.ambassadorChatMessage.findMany({
        where: {
          threadId: thread.id,
          OR: [
            { body: { contains: search, mode: 'insensitive' } },
            { sender: { fullName: { contains: search, mode: 'insensitive' } } },
          ],
        },
        orderBy: { seq: 'desc' },
        take: 60,
        include: MESSAGE_INCLUDE,
      });
      return {
        messages: rows
          .reverse()
          .map((row) => toMessageView(row as unknown as StoredMessage, viewer, 'GROUP')),
        hasMore: false,
        lastSeq: thread.lastSeq,
        lastReadSeq: member?.lastReadSeq ?? 0,
        search,
      };
    }
    const [page, pinned, unread, openReports] = await Promise.all([
      this.page(thread, viewer, query, member?.lastReadSeq ?? 0),
      this.pinned(thread, viewer),
      this.unreadCount(thread.id, viewer.id, member?.lastReadSeq ?? 0),
      this.prisma.ambassadorChatReport.count({ where: { status: 'OPEN' } }),
    ]);
    return { ...page, title: GROUP_TITLE, rules: GROUP_RULES, pinned, unread, openReports, canSend: true };
  }

  async adminMarkGroupRead(user: AuthUser, seq: number) {
    await this.assertEnabled();
    const viewer = this.requireAdmin(user);
    return this.markMemberRead(await this.groupThread(), viewer.id, seq);
  }

  async adminSendToGroup(user: AuthUser, input: SendInput) {
    await this.assertEnabled();
    const viewer = this.requireAdmin(user);
    return this.send(await this.groupThread(), viewer, input);
  }

  async setHidden(user: AuthUser, messageId: string, hidden: boolean, reason?: string) {
    const viewer = this.requireAdmin(user);
    const message = await this.loadMessage(messageId);
    const thread = message.thread as Thread;
    if (hidden && !reason?.trim()) throw new BadRequestException('اكتب سبب الإخفاء ليُحفظ في السجل');
    if (Boolean(message.hiddenAt) === hidden) return { hidden };
    await this.prisma.$transaction(async (tx) => {
      await tx.ambassadorChatMessage.update({
        where: { id: messageId },
        data: hidden
          ? {
              hiddenAt: new Date(),
              hiddenById: viewer.id,
              hiddenReason: reason!.trim().slice(0, 300),
              pinnedAt: null,
              pinnedById: null,
            }
          : { hiddenAt: null, hiddenById: null, hiddenReason: null },
      });
      if (hidden) {
        await tx.ambassadorChatReport.updateMany({
          where: { messageId, status: 'OPEN' },
          data: { status: 'ACTIONED', handledById: viewer.id, handledAt: new Date() },
        });
      }
      await this.audit.record(
        {
          action: hidden ? AMBASSADOR_AUDIT.CHAT_MESSAGE_HIDDEN : AMBASSADOR_AUDIT.CHAT_MESSAGE_RESTORED,
          actorId: viewer.id,
          targetUserId: message.senderId,
          entityType: 'message',
          entityId: messageId,
          metadata: { scope: thread.kind, seq: message.seq, ...(hidden ? { reason: reason!.trim().slice(0, 300) } : {}) },
        },
        tx,
      );
    });
    await this.broadcastUpdate(thread, messageId);
    return { hidden };
  }

  async setPinned(user: AuthUser, messageId: string, pinned: boolean) {
    const viewer = this.requireAdmin(user);
    const message = await this.loadMessage(messageId);
    const thread = message.thread as Thread;
    if (thread.kind !== 'GROUP') throw new BadRequestException('التثبيت لرسائل المجموعة فقط');
    if (pinned && (message.hiddenAt || message.deletedAt)) {
      throw new BadRequestException('لا تُثبَّت رسالة مخفية أو محذوفة');
    }
    if (Boolean(message.pinnedAt) === pinned) return { pinned };
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ambassador_chat_threads" WHERE "id" = ${thread.id}::uuid FOR UPDATE`;
      if (pinned) {
        const count = await tx.ambassadorChatMessage.count({
          where: { threadId: thread.id, pinnedAt: { not: null }, hiddenAt: null, deletedAt: null },
        });
        if (count >= MAX_PINNED) {
          throw new ConflictException(`يمكن تثبيت ${MAX_PINNED} رسائل كحد أقصى — ألغِ تثبيت رسالة أولاً`);
        }
      }
      await tx.ambassadorChatMessage.update({
        where: { id: messageId },
        data: pinned ? { pinnedAt: new Date(), pinnedById: viewer.id } : { pinnedAt: null, pinnedById: null },
      });
      await this.audit.record(
        {
          action: pinned ? AMBASSADOR_AUDIT.CHAT_MESSAGE_PINNED : AMBASSADOR_AUDIT.CHAT_MESSAGE_UNPINNED,
          actorId: viewer.id,
          entityType: 'message',
          entityId: messageId,
          metadata: { seq: message.seq },
        },
        tx,
      );
    });
    await this.broadcastUpdate(thread, messageId);
    return { pinned };
  }

  /** أعضاء المجموعة مع حالة التقييد — لأدوات الإشراف. */
  async adminMembers(user: AuthUser) {
    this.requireAdmin(user);
    const profiles = await this.prisma.ambassadorProfile.findMany({
      where: ACTIVE_MEMBERSHIP,
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        code: true,
        user: { select: { id: true, fullName: true, avatarUrl: true, email: true } },
      },
    });
    const members = await this.prisma.ambassadorChatMember.findMany({
      where: { threadId: AMBASSADOR_GROUP_THREAD_ID, userId: { in: profiles.map((p) => p.user.id) } },
      select: { userId: true, mutedUntil: true, muteReason: true },
    });
    const byUser = new Map(members.map((m) => [m.userId, m]));
    return profiles.map((profile) => {
      const member = byUser.get(profile.user.id);
      const muted = isMuted(member?.mutedUntil);
      return {
        userId: profile.user.id,
        fullName: profile.user.fullName,
        avatarUrl: profile.user.avatarUrl,
        email: profile.user.email,
        code: profile.code,
        mutedUntil: muted ? member!.mutedUntil : null,
        muteReason: muted ? (member!.muteReason ?? null) : null,
      };
    });
  }

  async mute(user: AuthUser, targetUserId: string, minutes: number, reason: string) {
    const viewer = this.requireAdmin(user);
    const target = await this.membership(targetUserId);
    if (target === 'NONE') throw new NotFoundException('السفير غير موجود');
    const until = muteUntil(minutes);
    const note = reason.trim().slice(0, 300);
    await this.prisma.$transaction(async (tx) => {
      await tx.ambassadorChatThread.upsert({
        where: { id: AMBASSADOR_GROUP_THREAD_ID },
        update: {},
        create: { id: AMBASSADOR_GROUP_THREAD_ID, kind: 'GROUP' },
      });
      await tx.ambassadorChatMember.upsert({
        where: { threadId_userId: { threadId: AMBASSADOR_GROUP_THREAD_ID, userId: targetUserId } },
        update: { mutedUntil: until, mutedById: viewer.id, muteReason: note },
        create: {
          threadId: AMBASSADOR_GROUP_THREAD_ID,
          userId: targetUserId,
          mutedUntil: until,
          mutedById: viewer.id,
          muteReason: note,
        },
      });
      await this.audit.record(
        {
          action: AMBASSADOR_AUDIT.CHAT_MEMBER_MUTED,
          actorId: viewer.id,
          targetUserId,
          entityType: 'member',
          entityId: targetUserId,
          metadata: { until: until.toISOString(), reason: note },
        },
        tx,
      );
    });
    await this.notifications.create({
      userId: targetUserId,
      type: 'SYSTEM',
      title: 'قُيّدت كتابتك في مجتمع السفراء مؤقتاً',
      message: `السبب: ${note}. تستطيع القراءة، والتواصل مع الإدارة من لوحة السفير.`,
      data: { kind: 'ambassador-chat', scope: 'group' },
      dedupeKey: `amb-chat-mute:${targetUserId}:${until.toISOString()}`,
    });
    await this.realtime.emitToUsers([targetUserId], SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, () => ({
      scope: 'group',
      mutedUntil: until.toISOString(),
    }));
    return { userId: targetUserId, mutedUntil: until };
  }

  async unmute(user: AuthUser, targetUserId: string) {
    const viewer = this.requireAdmin(user);
    const member = await this.memberRow(AMBASSADOR_GROUP_THREAD_ID, targetUserId);
    if (!member?.mutedUntil) return { userId: targetUserId, mutedUntil: null };
    await this.prisma.$transaction(async (tx) => {
      await tx.ambassadorChatMember.update({
        where: { id: member.id },
        data: { mutedUntil: null, mutedById: null, muteReason: null },
      });
      await this.audit.record(
        {
          action: AMBASSADOR_AUDIT.CHAT_MEMBER_UNMUTED,
          actorId: viewer.id,
          targetUserId,
          entityType: 'member',
          entityId: targetUserId,
        },
        tx,
      );
    });
    await this.realtime.emitToUsers([targetUserId], SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, () => ({
      scope: 'group',
      mutedUntil: null,
    }));
    return { userId: targetUserId, mutedUntil: null };
  }

  async adminReports(user: AuthUser, status: 'OPEN' | 'ACTIONED' | 'DISMISSED' = 'OPEN') {
    const viewer = this.requireAdmin(user);
    const rows = await this.prisma.ambassadorChatReport.findMany({
      where: { status },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        reporter: { select: { id: true, fullName: true } },
        message: { include: MESSAGE_INCLUDE },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      reason: row.reason,
      status: row.status,
      createdAt: row.createdAt,
      handledAt: row.handledAt,
      reporter: row.reporter,
      message: toMessageView(row.message as unknown as StoredMessage, viewer, 'GROUP'),
    }));
  }

  async handleReport(user: AuthUser, reportId: string, status: 'ACTIONED' | 'DISMISSED') {
    const viewer = this.requireAdmin(user);
    const report = await this.prisma.ambassadorChatReport.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException('البلاغ غير موجود');
    if (report.status !== 'OPEN') return { id: reportId, status: report.status };
    await this.prisma.$transaction(async (tx) => {
      await tx.ambassadorChatReport.update({
        where: { id: reportId },
        data: { status, handledById: viewer.id, handledAt: new Date() },
      });
      await this.audit.record(
        {
          action: AMBASSADOR_AUDIT.CHAT_REPORT_HANDLED,
          actorId: viewer.id,
          targetUserId: report.reporterId,
          entityType: 'report',
          entityId: reportId,
          metadata: { status, messageId: report.messageId },
        },
        tx,
      );
    });
    return { id: reportId, status };
  }

  // ───────────────────────────── صندوق الإدارة ─────────────────────────────

  async inbox(
    user: AuthUser,
    query: { search?: string; filter?: 'all' | 'needsReply' | 'unread' | 'resolved'; page?: number },
  ) {
    await this.assertEnabled();
    this.requireAdmin(user);
    const page = Math.max(1, Math.min(10_000, Math.floor(query.page ?? 1)));
    const take = 30;
    const search = query.search?.trim();
    const filter = query.filter ?? 'all';
    const base: Prisma.AmbassadorChatThreadWhereInput = { kind: 'DIRECT', lastMessageAt: { not: null } };
    const where: Prisma.AmbassadorChatThreadWhereInput = {
      ...base,
      ...(filter === 'needsReply' ? { needsReply: true } : {}),
      ...(filter === 'resolved' ? { resolvedAt: { not: null } } : {}),
      ...(search
        ? {
            ambassador: {
              OR: [
                { fullName: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { ambassadorProfile: { code: { contains: search, mode: 'insensitive' } } },
              ],
            },
          }
        : {}),
    };
    // غير المقروء للإدارة: رسائل السفير بعد آخر تسلسل قرأه الصندوق الموحّد.
    const unreadRows = await this.prisma.$queryRaw<Array<{ threadId: string; unread: number }>>`
      SELECT m."threadId", COUNT(*)::int AS unread
      FROM "ambassador_chat_messages" m
      JOIN "ambassador_chat_threads" t ON t."id" = m."threadId"
      WHERE t."kind" = 'DIRECT' AND m."senderKind" = 'AMBASSADOR'
        AND m."seq" > t."adminLastReadSeq" AND m."hiddenAt" IS NULL AND m."deletedAt" IS NULL
      GROUP BY m."threadId"`;
    const unreadBy = new Map(unreadRows.map((row) => [row.threadId, row.unread]));
    const scoped: Prisma.AmbassadorChatThreadWhereInput =
      filter === 'unread' ? { ...where, id: { in: [...unreadBy.keys()] } } : where;
    const [rows, total, needsReply] = await Promise.all([
      this.prisma.ambassadorChatThread.findMany({
        where: scoped,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * take,
        take,
        include: {
          ambassador: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              email: true,
              status: true,
              deletedAt: true,
              ambassadorProfile: { select: { code: true, isActive: true, deletedAt: true } },
            },
          },
          messages: { orderBy: { seq: 'desc' }, take: 1, include: { sender: SENDER } },
        },
      }),
      this.prisma.ambassadorChatThread.count({ where: scoped }),
      this.prisma.ambassadorChatThread.count({ where: { ...base, needsReply: true } }),
    ]);
    return {
      items: rows.map((row) => {
        const last = row.messages[0];
        const owner = row.ambassador;
        return {
          threadId: row.id,
          ambassador: owner
            ? {
                userId: owner.id,
                fullName: owner.fullName,
                avatarUrl: owner.avatarUrl,
                email: owner.email,
                code: owner.ambassadorProfile?.code ?? null,
                membership: membershipState(
                  owner.ambassadorProfile
                    ? { ...owner.ambassadorProfile, user: { status: owner.status, deletedAt: owner.deletedAt } }
                    : null,
                ),
              }
            : null,
          lastMessage: last
            ? {
                excerpt: last.deletedAt || last.hiddenAt ? 'رسالة غير متاحة' : excerpt(last.body, 110),
                createdAt: last.createdAt,
                fromAmbassador: last.senderKind === 'AMBASSADOR',
                senderName: last.sender.fullName,
              }
            : null,
          lastMessageAt: row.lastMessageAt,
          unread: unreadBy.get(row.id) ?? 0,
          needsReply: row.needsReply,
          resolvedAt: row.resolvedAt,
        };
      }),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / take)),
      counts: { unreadThreads: unreadBy.size, needsReply },
    };
  }

  /** يفتح (أو ينشئ) محادثة سفير بعينه — لتبدأ الإدارة المراسلة. */
  async inboxThreadForUser(user: AuthUser, ambassadorUserId: string) {
    await this.assertEnabled();
    this.requireAdmin(user);
    if ((await this.membership(ambassadorUserId)) === 'NONE') {
      throw new NotFoundException('السفير غير موجود');
    }
    const thread = await this.directThreadFor(ambassadorUserId);
    return { threadId: thread.id };
  }

  async inboxMessages(user: AuthUser, threadId: string, query: PageQuery) {
    const { viewer, thread } = await this.adminDirect(user, threadId);
    const full = await this.prisma.ambassadorChatThread.findUniqueOrThrow({
      where: { id: thread.id },
      include: {
        ambassador: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
            email: true,
            status: true,
            deletedAt: true,
            ambassadorProfile: { select: { code: true, isActive: true, deletedAt: true } },
          },
        },
      },
    });
    const page = await this.page(thread, viewer, query, full.adminLastReadSeq);
    const owner = full.ambassador;
    return {
      ...page,
      threadId: thread.id,
      needsReply: full.needsReply,
      resolvedAt: full.resolvedAt,
      canSend: true,
      ambassador: owner
        ? {
            userId: owner.id,
            fullName: owner.fullName,
            avatarUrl: owner.avatarUrl,
            email: owner.email,
            code: owner.ambassadorProfile?.code ?? null,
            membership: membershipState(
              owner.ambassadorProfile
                ? { ...owner.ambassadorProfile, user: { status: owner.status, deletedAt: owner.deletedAt } }
                : null,
            ),
          }
        : null,
    };
  }

  async inboxMarkRead(user: AuthUser, threadId: string, seq: number) {
    const { thread } = await this.adminDirect(user, threadId);
    const current = await this.prisma.ambassadorChatThread.findUniqueOrThrow({
      where: { id: thread.id },
      select: { lastSeq: true, adminLastReadSeq: true },
    });
    const next = nextReadSeq(current.adminLastReadSeq, seq, current.lastSeq);
    if (next !== current.adminLastReadSeq) {
      const updated = await this.prisma.ambassadorChatThread.updateMany({
        where: { id: thread.id, adminLastReadSeq: { lt: next } },
        data: { adminLastReadSeq: next },
      });
      if (!updated.count) {
        return this.prisma.ambassadorChatThread.findUniqueOrThrow({
          where: { id: thread.id },
          select: { adminLastReadSeq: true },
        });
      }
      // الصندوق موحّد: قراءة مسؤول تُطفئ الشارة عند زملائه.
      await this.realtime.emitToUsers(await this.adminIds(), SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, () => ({
        scope: 'inbox',
        threadId: thread.id,
      }));
    }
    return { adminLastReadSeq: next };
  }

  async inboxResolve(user: AuthUser, threadId: string, resolved: boolean) {
    const { viewer, thread } = await this.adminDirect(user, threadId);
    await this.prisma.$transaction(async (tx) => {
      await tx.ambassadorChatThread.update({
        where: { id: thread.id },
        data: resolved
          ? { resolvedAt: new Date(), resolvedById: viewer.id, needsReply: false }
          : { resolvedAt: null, resolvedById: null },
      });
      await this.audit.record(
        {
          action: resolved ? AMBASSADOR_AUDIT.CHAT_DIRECT_RESOLVED : AMBASSADOR_AUDIT.CHAT_DIRECT_REOPENED,
          actorId: viewer.id,
          targetUserId: thread.ambassadorUserId,
          entityType: 'thread',
          entityId: thread.id,
        },
        tx,
      );
    });
    await this.realtime.emitToUsers(await this.adminIds(), SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, () => ({
      scope: 'inbox',
      threadId: thread.id,
    }));
    return { threadId: thread.id, resolved };
  }

  /** عدّادات شارة القائمة للمسؤول: بلاغات مفتوحة ومحادثات تنتظر الرد. */
  async adminCounts(user: AuthUser) {
    this.requireAdmin(user);
    const enabled = this.settings ? await this.settings.get('ambassadors.chatEnabled') : true;
    const [needsReply, openReports] = await Promise.all([
      this.prisma.ambassadorChatThread.count({ where: { kind: 'DIRECT', needsReply: true } }),
      this.prisma.ambassadorChatReport.count({ where: { status: 'OPEN' } }),
    ]);
    return { enabled, needsReply, openReports };
  }
}
