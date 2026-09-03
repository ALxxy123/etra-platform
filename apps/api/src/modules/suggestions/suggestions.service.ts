import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ROLES, SUGGESTION_STATUS } from '@etra/constants';
import type {
  CreateSuggestionInput,
  ListSuggestionsQuery,
  UpdateSuggestionInput,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  SUGGESTIONS_REPOSITORY,
  type ISuggestionsRepository,
  type SuggestionPage,
  type SuggestionRow,
} from './suggestions.repository';

/** نافذة كشف التكرار — تكفي للنقر المزدوج ولا تمنع رأياً ثانياً بعد تفكير. */
const DUPLICATE_WINDOW_MS = 5 * 60_000;

/** طول ما يظهر في الإشعار — العنوان لا يحتمل مقالاً. */
const NOTIFICATION_PREVIEW = 120;

@Injectable()
export class SuggestionsService {
  private readonly logger = new Logger(SuggestionsService.name);

  constructor(
    @Inject(SUGGESTIONS_REPOSITORY)
    private readonly suggestions: ISuggestionsRepository,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * إرسال اقتراح — من زائر بلا حساب أو من مستخدم داخل المنصة.
   *
   * لا يفشل الإرسال أبداً بسبب الإشعار: الاقتراح حُفظ، وتعذُّر إبلاغ الأدمن
   * مشكلة تشغيلية تُسجَّل ولا تُرجع خطأً لمن كتب رأيه.
   */
  async submit(
    input: CreateSuggestionInput,
    userId?: string,
  ): Promise<{ id: string }> {
    const email = input.email?.toLowerCase();

    const duplicate = await this.suggestions.findRecentDuplicate({
      message: input.message,
      userId,
      email,
      since: new Date(Date.now() - DUPLICATE_WINDOW_MS),
    });
    // إرسالٌ مكرَّر يُعاد له نجاحٌ صامت: صاحبه فعل الصواب، والقاعدة لا تتّسخ.
    if (duplicate) return { id: duplicate.id };

    const created = await this.suggestions.create({
      message: input.message,
      name: input.name ?? null,
      email: email ?? null,
      ...(userId ? { user: { connect: { id: userId } } } : {}),
    });

    this.logger.log(`اقتراح جديد ${created.id}`);
    await this.notifyAdmins(created.id, input.message);
    return { id: created.id };
  }

  list(query: ListSuggestionsQuery): Promise<SuggestionPage> {
    return this.suggestions.list(query);
  }

  async summary(): Promise<Record<string, number>> {
    const counts = await this.suggestions.countByStatus();
    return {
      new: counts[SUGGESTION_STATUS.NEW] ?? 0,
      reviewing: counts[SUGGESTION_STATUS.REVIEWING] ?? 0,
      accepted: counts[SUGGESTION_STATUS.ACCEPTED] ?? 0,
      declined: counts[SUGGESTION_STATUS.DECLINED] ?? 0,
    };
  }

  /**
   * قرار الأدمن. يُسجَّل من راجع ومتى — فسجلّ القرار جزء من القرار، ولا يصير
   * تغيير الحالة فعلاً مجهول الفاعل.
   */
  async review(
    id: string,
    input: UpdateSuggestionInput,
    adminId: string,
  ): Promise<SuggestionRow> {
    const existing = await this.suggestions.findById(id);
    if (!existing) throw new NotFoundException('الاقتراح غير موجود');

    return this.suggestions.update(id, {
      ...(input.status ? { status: input.status } : {}),
      ...(input.adminNote !== undefined ? { adminNote: input.adminNote } : {}),
      reviewedAt: new Date(),
      reviewedBy: { connect: { id: adminId } },
    });
  }

  async getOrThrow(id: string): Promise<SuggestionRow> {
    const suggestion = await this.suggestions.findById(id);
    if (!suggestion) throw new NotFoundException('الاقتراح غير موجود');
    return suggestion;
  }

  /** الأدمن قد يكون أكثر من واحد — والإشعار داخل المنصة أضمن من البريد. */
  private async notifyAdmins(
    suggestionId: string,
    message: string,
  ): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: ROLES.ADMIN, deletedAt: null, status: 'ACTIVE' },
        select: { id: true },
      });
      const preview =
        message.length > NOTIFICATION_PREVIEW
          ? `${message.slice(0, NOTIFICATION_PREVIEW)}…`
          : message;

      await Promise.all(
        admins.map((admin) =>
          this.notifications.create({
            userId: admin.id,
            type: 'SYSTEM',
            title: 'اقتراح جديد من زائر',
            message: preview,
            data: { suggestionId },
          }),
        ),
      );
    } catch (error) {
      this.logger.warn(
        `تعذّر إشعار الأدمن بالاقتراح ${suggestionId}: ${
          error instanceof Error ? error.message : 'خطأ غير معروف'
        }`,
      );
    }
  }
}
