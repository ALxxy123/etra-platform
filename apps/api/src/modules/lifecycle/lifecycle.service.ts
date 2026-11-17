import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma, type LifecycleMessageStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { lifecycleEmail } from '../mail/lifecycle.templates';
import {
  DAY,
  LIFECYCLE_KINDS,
  PREFERENCE_KEYS,
  categoryOf,
  isLifecycleKind,
  type LifecycleKind,
  type PreferenceKey,
} from './lifecycle.rules';

export type LifecycleMode = 'off' | 'dry-run' | 'live';

export interface LifecycleIntent {
  userId: string;
  enrollmentId?: string | null;
  kind: LifecycleKind;
  dedupeKey: string;
  data?: Record<string, unknown>;
}

export type LifecyclePreferences = Record<PreferenceKey, boolean>;

const DEFAULT_PREFERENCES: LifecyclePreferences = {
  reminders: true,
  motivation: true,
  news: true,
};

const UNSUBSCRIBE_TTL_MS = 180 * DAY;
const PAGE_SIZE = 50;

/**
 * صندوق رسائل رحلة المتعلّم ونقاط دخوله.
 *
 * كل مسار ينشئ رسالة يمرّ من `enqueue`، ومفتاح منع التكرار الفريد يجعل
 * تكرار الحدث (webhook مكرر، دورة اكتشاف ثانية، إعادة تشغيل) بلا أثر.
 * والإرسال نفسه في `LifecycleDispatcher` — الإنشاء هنا لا يستدعي المزوّد
 * أبداً، فلا يُبطئ طلب المستخدم ولا يُفشله عطل بريد.
 */
@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  /**
   * `off`: لا اكتشاف ولا إرسال. `dry-run`: تُنشأ الرسائل وتُفحص أهليتها
   * ولا يُستدعى المزوّد — لقياس الأثر قبل الإطلاق. `live`: إرسال فعلي.
   */
  get mode(): LifecycleMode {
    const mode = this.config.get<string>('LIFECYCLE_MODE');
    return mode === 'live' || mode === 'dry-run' ? mode : 'off';
  }

  webOrigin(): string {
    return (this.config.get<string>('WEB_ORIGIN') ?? 'https://etra.sa').replace(/\/+$/, '');
  }

  // ─────────────────────────────── الصندوق ───────────────────────────────

  /** @returns عدد الرسائل الجديدة فعلاً — المكرّر يُتجاهل بقيد التفرّد. */
  async enqueueMany(intents: LifecycleIntent[]): Promise<number> {
    if (this.mode === 'off' || !intents.length) return 0;
    const result = await this.prisma.lifecycleMessage.createMany({
      data: intents.map((intent) => ({
        userId: intent.userId,
        enrollmentId: intent.enrollmentId ?? null,
        kind: intent.kind,
        category: categoryOf(intent.kind),
        dedupeKey: intent.dedupeKey,
        data: (intent.data ?? {}) as Prisma.InputJsonObject,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  /** بداية تشغيل المحرك: الأحداث التي سبقتها لا تُصنع لها رسائل بأثر رجعي. */
  async launchedAt(): Promise<Date> {
    const state = await this.prisma.lifecycleState.upsert({
      where: { key: 'launch' },
      create: { key: 'launch' },
      update: {},
    });
    return state.startedAt;
  }

  // ───────────────────────────── نقاط الأحداث ─────────────────────────────
  // لا ترمي أبداً: رسالة فائتة أهون من تسجيل أو جلسة فشل حفظها بسبب البريد.

  /** تأكيد التسجيل بتاريخي بداية الوصول ونهايته — يُستدعى بعد كل تفعيل. */
  async enrollmentActivated(enrollmentId: string): Promise<void> {
    if (this.mode === 'off') return;
    try {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { id: enrollmentId },
        select: {
          id: true,
          studentId: true,
          courseId: true,
          activeGrantId: true,
          accessStartsAt: true,
          expiresAt: true,
          course: { select: { title: true, deliveryMode: true } },
        },
      });
      if (!enrollment) return;
      if (enrollment.activeGrantId && await this.prisma.lifecycleMessage.findUnique({
        where: { dedupeKey: `seat-gift:${enrollment.activeGrantId}` }, select: { id: true },
      })) return;
      await this.enqueueMany([
        {
          userId: enrollment.studentId,
          enrollmentId: enrollment.id,
          kind: 'welcome',
          // النافذة جزء من المفتاح: إعادة تفعيل بالنافذة نفسها لا تكرّر الترحيب.
          dedupeKey: `welcome:${enrollment.id}:${enrollment.expiresAt?.toISOString() ?? 'legacy'}`,
          data: compact({
            courseId: enrollment.courseId,
            courseTitle: enrollment.course.title,
            deliveryMode: enrollment.course.deliveryMode,
            accessStartsAt: enrollment.accessStartsAt?.toISOString(),
            expiresAt: enrollment.expiresAt?.toISOString(),
          }),
        },
      ]);
    } catch (error) {
      this.logger.warn(`تعذّرت جدولة رسالة تأكيد التسجيل ${enrollmentId}: ${String(error)}`);
    }
  }

  /** تغيير موعد جلسة أو إلغاؤها — لمن ما زال يحقّ له حضورها. */
  async sessionChanged(input: {
    sessionId: string;
    courseId: string | null;
    title: string;
    startAt: Date;
    change: 'rescheduled' | 'cancelled';
    recipients: string[];
  }): Promise<void> {
    if (this.mode === 'off' || !input.recipients.length) return;
    try {
      await this.enqueueMany(
        [...new Set(input.recipients)].map((userId) => ({
          userId,
          kind: 'session_updated' as const,
          dedupeKey: `session_updated:${input.sessionId}:${userId}:${input.change}:${input.startAt.toISOString()}`,
          data: compact({
            sessionId: input.sessionId,
            courseId: input.courseId ?? undefined,
            sessionTitle: input.title,
            startAt: input.startAt.toISOString(),
            change: input.change,
          }),
        })),
      );
    } catch (error) {
      this.logger.warn(`تعذّرت جدولة رسائل تحديث الجلسة ${input.sessionId}: ${String(error)}`);
    }
  }

  // ───────────────────────────── التفضيلات ─────────────────────────────

  async preferences(userId: string): Promise<LifecyclePreferences> {
    const row = await this.prisma.lifecyclePreference.findUnique({ where: { userId } });
    return row
      ? { reminders: row.reminders, motivation: row.motivation, news: row.news }
      : { ...DEFAULT_PREFERENCES };
  }

  async setPreferences(
    userId: string,
    changes: Partial<LifecyclePreferences>,
  ): Promise<LifecyclePreferences> {
    await this.prisma.lifecyclePreference.upsert({
      where: { userId },
      create: { userId, ...changes },
      update: changes,
    });
    return this.preferences(userId);
  }

  /** من أوقف بريد الإعلانات — يستبعدهم بثّ الإعلانات. */
  async newsOptedOut(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const rows = await this.prisma.lifecyclePreference.findMany({
      where: { userId: { in: userIds }, news: false },
      select: { userId: true },
    });
    return new Set(rows.map((row) => row.userId));
  }

  // ──────────────────────── روابط الإيقاف الموقّعة ────────────────────────

  /** رابط إيقاف فئة بلا تسجيل دخول — موقّع ومحدود المدة (١٨٠ يوماً). */
  unsubscribeUrl(userId: string, key: PreferenceKey): string {
    return `${this.webOrigin()}/email/unsubscribe?token=${encodeURIComponent(this.token(userId, key))}`;
  }

  token(userId: string, key: PreferenceKey, now = Date.now()): string {
    const payload = Buffer.from(
      JSON.stringify({ u: userId, k: key, exp: now + UNSUBSCRIBE_TTL_MS }),
    ).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  verifyToken(token: string, now = Date.now()): { userId: string; key: PreferenceKey } {
    try {
      if (!token || token.length > 1024) throw new Error('length');
      const [payload, signature, extra] = token.split('.');
      if (!payload || !signature || extra !== undefined) throw new Error('shape');
      const expected = Buffer.from(this.sign(payload), 'base64url');
      const actual = Buffer.from(signature, 'base64url');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        throw new Error('signature');
      }
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        u?: unknown;
        k?: unknown;
        exp?: unknown;
      };
      if (
        typeof parsed.u !== 'string' ||
        !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(parsed.u) ||
        !PREFERENCE_KEYS.includes(parsed.k as PreferenceKey) ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= now
      ) {
        throw new Error('payload');
      }
      return { userId: parsed.u, key: parsed.k as PreferenceKey };
    } catch {
      throw new BadRequestException('رابط الإيقاف غير صالح أو انتهت مدته');
    }
  }

  async unsubscribe(token: string): Promise<{ key: PreferenceKey }> {
    const { userId, key } = this.verifyToken(token);
    await this.setPreferences(userId, { [key]: false });
    return { key };
  }

  /**
   * مفتاح التوقيع: `LIFECYCLE_UNSUBSCRIBE_SECRET` إن ضُبط، وإلا مشتقّ من سرّ
   * JWT بوسم خاص بهذا الغرض — فلا يتعطّل الإيقاف لغياب إعداد، ولا يصلح توقيعٌ
   * لغرضٍ لتوقيع غرض آخر.
   */
  private sign(payload: string): string {
    const explicit = this.config.get<string>('LIFECYCLE_UNSUBSCRIBE_SECRET');
    const key =
      explicit ??
      createHmac('sha256', this.config.getOrThrow<string>('JWT_ACCESS_SECRET'))
        .update('etra:lifecycle-unsubscribe:v1')
        .digest();
    return createHmac('sha256', key).update(payload).digest('base64url');
  }

  // ─────────────────────────────── الإدارة ───────────────────────────────

  async overview() {
    const since = new Date(Date.now() - 30 * DAY);
    const [overrides, byStatus, reasons, byKind] = await Promise.all([
      this.prisma.lifecycleRule.findMany(),
      this.prisma.lifecycleMessage.groupBy({
        by: ['status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.lifecycleMessage.groupBy({
        by: ['lastError'],
        where: { createdAt: { gte: since }, status: 'CANCELLED' },
        _count: { _all: true },
        orderBy: { _count: { lastError: 'desc' } },
        take: 8,
      }),
      this.prisma.lifecycleMessage.groupBy({
        by: ['kind', 'status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);
    const enabled = new Map(overrides.map((rule) => [rule.kind, rule.enabled]));
    return {
      mode: this.mode,
      mailConfigured: this.mail.isConfigured,
      windowDays: 30,
      rules: (Object.keys(LIFECYCLE_KINDS) as LifecycleKind[]).map((kind) => ({
        kind,
        label: LIFECYCLE_KINDS[kind].label,
        category: LIFECYCLE_KINDS[kind].category,
        enabled: enabled.get(kind) ?? true,
        counts: Object.fromEntries(
          byKind.filter((row) => row.kind === kind).map((row) => [row.status, row._count._all]),
        ),
      })),
      counts: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      cancellationReasons: reasons.map((row) => ({
        reason: row.lastError ?? 'unknown',
        count: row._count._all,
      })),
    };
  }

  async listMessages(query: { cursor?: string; status?: LifecycleMessageStatus; kind?: string }) {
    const rows = await this.prisma.lifecycleMessage.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        userId: true,
        kind: true,
        category: true,
        status: true,
        scheduledAt: true,
        attempts: true,
        lastError: true,
        acceptedAt: true,
        createdAt: true,
      },
    });
    const items = rows.slice(0, PAGE_SIZE);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(items.map((row) => row.userId))] } },
      select: { id: true, fullName: true, email: true },
    });
    const byId = new Map(users.map((user) => [user.id, user]));
    return {
      items: items.map((row) => ({ ...row, recipient: byId.get(row.userId) ?? null })),
      nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1]!.id : null,
    };
  }

  async setRule(actorId: string, kind: string, enabled: boolean, reason: string) {
    if (!isLifecycleKind(kind)) throw new NotFoundException('قاعدة غير معروفة');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.lifecycleRule.findUnique({ where: { kind } });
      const rule = await tx.lifecycleRule.upsert({
        where: { kind },
        create: { kind, enabled },
        update: { enabled },
      });
      await tx.lifecycleAudit.create({
        data: {
          actorId,
          action: 'rule_updated',
          target: kind,
          reason,
          data: { before: before?.enabled ?? true, after: enabled },
        },
      });
      return rule;
    });
  }

  /**
   * إعادة رسالة **فشلت يقيناً** إلى الصندوق. الملتبسة (قد تكون وصلت) لا تُعاد
   * من هنا: إعادتها بلا مراجعة سجل المزوّد تعني رسالة مكررة للمستخدم.
   * وتمرّ الرسالة المعادة بفحص الأهلية كاملاً من جديد وقت الإرسال.
   */
  async retry(actorId: string, id: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.lifecycleMessage.updateMany({
        where: { id, status: 'FAILED' },
        data: {
          status: 'SCHEDULED',
          attempts: 0,
          scheduledAt: new Date(),
          dispatchStartedAt: null,
          lastError: null,
        },
      });
      if (!changed.count) {
        throw new BadRequestException('لا تُعاد إلا الرسائل التي فشل إرسالها يقيناً');
      }
      await tx.lifecycleAudit.create({
        data: { actorId, action: 'manual_retry', target: id, reason },
      });
      return { success: true };
    });
  }

  preview(kind: string) {
    if (!isLifecycleKind(kind)) throw new NotFoundException('قاعدة غير معروفة');
    return lifecycleEmail(kind, sampleData(kind));
  }

  /**
   * يرسل معاينة القالب إلى بريد الأدمن نفسه — للتحقق من العرض في عملاء بريد
   * حقيقيين. لا يمسّ أي مستخدم آخر ولا يعتمد على وضع المحرك.
   */
  async sendTest(adminId: string, kind: string): Promise<{ sent: boolean; to: string }> {
    const preview = this.preview(kind);
    const admin = await this.prisma.user.findUniqueOrThrow({
      where: { id: adminId },
      select: { email: true },
    });
    if (!this.mail.isConfigured) {
      throw new BadRequestException('لا مزوّد بريد مهيّأ على الخادم — لا يمكن الإرسال التجريبي');
    }
    const sent = await this.mail.send({
      to: admin.email,
      ...preview,
      subject: `[تجربة] ${preview.subject}`,
    });
    return { sent, to: admin.email };
  }
}

/** يحذف المفاتيح الفارغة — البيانات المخزّنة لا تحمل `undefined`. */
export function compact(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined && value !== null),
  );
}

/** بيانات معاينة واقعية لكل قالب — تواريخ نسبية لليوم. */
function sampleData(kind: LifecycleKind): Record<string, unknown> {
  const now = Date.now();
  return {
    name: 'متعلّم تجريبي',
    courseTitle: 'معسكر تطوير الويب',
    accessStartsAt: new Date(now).toISOString(),
    expiresAt: new Date(now + (kind === 'expired' ? -DAY : 7 * DAY)).toISOString(),
    deliveryMode: 'LIVE',
    progressPercent: 45,
    nextLessonTitle: 'بناء أول مكوّن تفاعلي',
    assignmentTitle: 'مشروع صفحة الهبوط',
    dueAt: new Date(now + DAY).toISOString(),
    sessionTitle: 'جلسة المراجعة الأسبوعية',
    startAt: new Date(now + DAY).toISOString(),
    change: 'rescheduled',
    ticketSubject: 'استفسار عن الشهادة',
    description: 'معسكر تطوير الويب',
    amount: 299,
    currency: 'SAR',
    paymentId: 'PAY-SAMPLE',
    camps: [
      { title: 'معسكر تطوير الويب', progressPercent: 45, expiresAt: new Date(now + 20 * DAY).toISOString() },
      { title: 'معسكر تحليل البيانات', progressPercent: 10, expiresAt: new Date(now + 50 * DAY).toISOString() },
    ],
    pendingReviews: 4,
    inactiveStudents: 2,
    activeStudents: 18,
    failed: 1,
    uncertain: 0,
    grantsPending: 0,
  };
}
