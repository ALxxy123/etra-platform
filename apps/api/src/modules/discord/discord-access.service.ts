import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { DiscordRoleGrant } from '@prisma/client';
import {
  DiscordApiClient,
  DiscordApiError,
  describeDiscordError,
  type DiscordGuildMember,
} from './discord-api.client';
import {
  DISCORD_REPOSITORY,
  type IDiscordRepository,
  type RoleGrantWrite,
} from './discord.repository';
import { discordAvatarUrl, discordChannelUrl } from './discord-snowflake';

export type CourseSyncOutcome =
  | { kind: 'SYNCED' }
  /** ليس عضواً في السيرفر — إضافته تحتاج رمز OAuth جديداً من الطالب. */
  | { kind: 'NOT_IN_GUILD' }
  /** فشل سابق ما زال في مهلة إعادة المحاولة. */
  | { kind: 'DEFERRED'; code: string | null }
  | { kind: 'FAILED'; code: string };

export type LiveAccessResult =
  | { status: 'READY'; url: string }
  | { status: 'CONNECT_REQUIRED' }
  | { status: 'RECONNECT_REQUIRED' };

export const DISCORD_UNAVAILABLE_MESSAGE =
  'تعذّر تجهيز وصولك إلى مجتمع Discord الآن. أعد المحاولة بعد قليل، وإن تكرّر تواصل مع الدعم.';
const DISCORD_BUSY_MESSAGE =
  'Discord مشغول حالياً — انتظر لحظات ثم أعد المحاولة.';
const NOT_ENTITLED_MESSAGE =
  'لا تملك اشتراكاً فعّالاً في هذا المعسكر، لذلك لا يمكن فتح البث المباشر.';

/** مهلة من ليس عضواً: لا يُصلحها تكرار المحاولة بل ضغطة الطالب. */
const NOT_IN_GUILD_RETRY_MS = 6 * 60 * 60 * 1000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;

type RoleTarget = {
  courseId: string;
  discordUserId: string;
  guildId: string;
  roleId: string;
};

const roleKey = (row: { discordUserId: string; guildId: string; roleId: string }) =>
  `${row.discordUserId}:${row.guildId}:${row.roleId}`;

/** دورٌ ما زال يُحتمل وجوده على الحساب: مُنح (بأي حالة)، أو نزعٌ لم يكتمل. */
const mayBeApplied = (row: DiscordRoleGrant) =>
  row.action === 'GRANT' || row.status !== 'SYNCED';

/**
 * مزامنة أدوار معسكرات Discord مع صلاحية الوصول في إترا.
 *
 * ## مصدر الحقيقة
 *
 * الصلاحية تُقرأ من شرط المنصة الواحد (`studentCourseEntitlementWhere`) لا من
 * أي حدث بعينه — فالشراء والمنح والاسترداد والسحب وانتهاء المدة وإلغاء النشر
 * تنتهي كلها إلى `reconcileUser`، ومهمة المصالحة الدورية تلتقط ما فات.
 *
 * ## متساوية الأثر
 *
 * تشغيلها مرّتين يعطي النتيجة نفسها: الدور الموجود لا يُعاد منحه، والغائب لا
 * يُنزع ثانيةً، وسجلّ `DiscordRoleGrant` صفّ واحد لكل طالب ومعسكر.
 *
 * ## النزع
 *
 * لا يُنزع دور ما دام معسكرٌ آخر صالحٌ للطالب نفسه يستعمل الدور نفسه على
 * الحساب نفسه. وتعطيل الإعداد ليس فقداناً للصلاحية فلا ينزع شيئاً.
 */
@Injectable()
export class DiscordAccessService {
  private readonly logger = new Logger(DiscordAccessService.name);
  /** آخر عملية معلّقة لكل مستخدم — انظر `runExclusive`. */
  private readonly userQueues = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(DISCORD_REPOSITORY) private readonly repo: IDiscordRepository,
    private readonly api: DiscordApiClient,
  ) {}

  get isAvailable(): boolean {
    return this.api.isBotConfigured && this.api.isOAuthConfigured;
  }

  // ─────────────────────────── الطالب ───────────────────────────

  /**
   * زرّ «دخول البث المباشر». كل قرار هنا من الخادم: الصلاحية من القاعدة،
   * والسيرفر والدور والقناة من إعداد المعسكر المحفوظ — لا شيء من العميل.
   */
  async liveAccess(userId: string, courseId: string): Promise<LiveAccessResult> {
    const now = new Date();
    const entitled = await this.repo.entitledCourseIds(userId, [courseId], now);
    if (!entitled.has(courseId)) throw new ForbiddenException(NOT_ENTITLED_MESSAGE);

    const config = await this.repo.findConfig(courseId);
    if (!config?.enabled) {
      throw new NotFoundException('مجتمع Discord غير مفعّل لهذا المعسكر.');
    }
    if (!this.isAvailable) throw new ServiceUnavailableException(DISCORD_UNAVAILABLE_MESSAGE);

    const account = await this.repo.findAccountByUserId(userId);
    if (!account) return { status: 'CONNECT_REQUIRED' };

    const outcome = (await this.reconcileUser(userId, { verifyCourseIds: [courseId], now })).get(
      courseId,
    );
    switch (outcome?.kind) {
      case 'SYNCED':
        return { status: 'READY', url: discordChannelUrl(config.guildId, config.liveChannelId) };
      case 'NOT_IN_GUILD':
        return { status: 'RECONNECT_REQUIRED' };
      case 'FAILED':
        throw new ServiceUnavailableException(
          outcome.code === 'rate_limited' ? DISCORD_BUSY_MESSAGE : DISCORD_UNAVAILABLE_MESSAGE,
        );
      default:
        throw new ServiceUnavailableException(DISCORD_UNAVAILABLE_MESSAGE);
    }
  }

  async courseStatus(userId: string, courseId: string) {
    const [config, account] = await Promise.all([
      this.repo.findConfig(courseId),
      this.repo.findAccountByUserId(userId),
    ]);
    return {
      enabled: Boolean(config?.enabled),
      available: this.isAvailable,
      connected: Boolean(account),
    };
  }

  async accountView(userId: string) {
    const account = await this.repo.findAccountByUserId(userId);
    return {
      available: this.isAvailable,
      connected: Boolean(account),
      account: account
        ? {
            username: account.username,
            displayName: account.globalName ?? account.username,
            avatarUrl: discordAvatarUrl(account.discordUserId, account.avatarHash),
            connectedAt: account.connectedAt,
          }
        : null,
    };
  }

  /** «إعادة المزامنة» من صفحة الحساب: فحص حيّ لكل معسكر صالح مفعّل. */
  async resyncAccount(userId: string) {
    if (!this.isAvailable) throw new ServiceUnavailableException(DISCORD_UNAVAILABLE_MESSAGE);
    const account = await this.repo.findAccountByUserId(userId);
    if (!account) return { status: 'CONNECT_REQUIRED' as const };
    const outcomes = [...(await this.reconcileUser(userId, { verifyAll: true })).values()];
    if (outcomes.some((outcome) => outcome.kind === 'NOT_IN_GUILD')) {
      return { status: 'RECONNECT_REQUIRED' as const };
    }
    if (outcomes.some((outcome) => outcome.kind === 'FAILED' || outcome.kind === 'DEFERRED')) {
      throw new ServiceUnavailableException(DISCORD_UNAVAILABLE_MESSAGE);
    }
    return { status: 'SYNCED' as const, bootcamps: outcomes.length };
  }

  /**
   * إلغاء الربط. الأدوار التي منحتها إترا تُنزع **أولاً**؛ فإن تعذّر نزع أيٍّ
   * منها يُرفض الإلغاء — وإلا بقي دور المعسكر فعّالاً على حساب قديم ثم رُبط
   * حساب جديد يأخذ دوراً ثانياً.
   */
  async unlink(userId: string): Promise<{ connected: false }> {
    return this.runExclusive(userId, async () => {
      const account = await this.repo.findAccountByUserId(userId);
      if (!account) return { connected: false as const };
      const failures = await this.releaseManagedRolesExclusive(userId);
      if (failures > 0) {
        throw new ServiceUnavailableException(
          'تعذّر إزالة أدوار المعسكرات من حساب Discord الحالي الآن، لذلك لم يُلغَ الربط. أعد المحاولة بعد قليل.',
        );
      }
      await this.repo.deleteAccount(userId);
      return { connected: false as const };
    });
  }

  /**
   * عمليات المستخدم الواحد (مزامنة، فكّ ربط، ربط حساب جديد) تتتابع ولا
   * تتداخل: مزامنةٌ قرأت الحساب قبل فكّ ربطه كانت ستمنح الدور **بعد** حذفه.
   *
   * القفل داخل العملية وحدها (الإنتاج نسخة واحدة). ولا يُعتمد عليه وحده:
   * المصالحة تنزع أي دور على حساب غير مربوط، وتتحقق بعد كل منح أن الحساب ما
   * زال هو المربوط — فتبقى النتيجة صحيحة ولو تعدّدت النسخ يوماً.
   *
   * غير قابل للدخول المتكرر: لا تستدعِ داخله دالة تأخذ القفل نفسه.
   */
  runExclusive<T>(userId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.userQueues.get(userId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    const tail = run.catch(() => undefined);
    this.userQueues.set(userId, tail);
    void tail.then(() => {
      if (this.userQueues.get(userId) === tail) this.userQueues.delete(userId);
    });
    return run;
  }

  /**
   * ينزع كل دور قد تكون إترا منحته لهذا المستخدم على أي حساب Discord.
   * يعيد عدد ما تعذّر نزعه (صفر = نظيف). **يُستدعى داخل `runExclusive` فقط.**
   */
  async releaseManagedRolesExclusive(userId: string): Promise<number> {
    const rows = (await this.repo.listRoleGrants(userId)).filter(mayBeApplied);
    if (!rows.length) return 0;
    if (!this.api.isBotConfigured) return rows.length;

    const now = new Date();
    const byKey = new Map<string, DiscordRoleGrant[]>();
    for (const row of rows) byKey.set(roleKey(row), [...(byKey.get(roleKey(row)) ?? []), row]);

    let failures = 0;
    for (const group of byKey.values()) {
      const first = group[0]!;
      try {
        await this.api.removeMemberRole(first.guildId, first.discordUserId, first.roleId);
        for (const row of group) await this.save(row.userId, row.courseId, synced(row, 'REVOKE', now));
      } catch (error) {
        failures += group.length;
        for (const row of group) {
          await this.save(row.userId, row.courseId, failed(row, 'REVOKE', error, now));
        }
        this.logFailure('remove', userId, first.courseId, error);
      }
    }
    return failures;
  }

  /**
   * يُستدعى بعد أي تغيّر في صلاحية طالب (شراء، منح، استرداد، سحب، إعادة).
   * **لا يُنتظر ولا يرمي أبداً**: مسار الدفع والتسجيل لا يعتمد على Discord.
   */
  entitlementChanged(userId: string): void {
    if (!this.api.isBotConfigured) return;
    setImmediate(() => {
      this.reconcileUser(userId).catch((error) =>
        this.logger.error(`تعذّرت مزامنة Discord للمستخدم ${userId}: ${describeDiscordError(error)}`),
      );
    });
  }

  // ─────────────────────────── المصالحة ───────────────────────────

  reconcileUser(
    userId: string,
    options: { verifyCourseIds?: string[]; verifyAll?: boolean; now?: Date } = {},
  ): Promise<Map<string, CourseSyncOutcome>> {
    return this.runExclusive(userId, () => this.reconcileExclusive(userId, options));
  }

  private async reconcileExclusive(
    userId: string,
    options: { verifyCourseIds?: string[]; verifyAll?: boolean; now?: Date },
  ): Promise<Map<string, CourseSyncOutcome>> {
    const now = options.now ?? new Date();
    const outcomes = new Map<string, CourseSyncOutcome>();
    if (!this.api.isBotConfigured) return outcomes;

    const [account, configs, grants] = await Promise.all([
      this.repo.findAccountByUserId(userId),
      this.repo.listEnabledConfigs(),
      this.repo.listRoleGrants(userId),
    ]);
    const courseIds = [...new Set([...configs.map((c) => c.courseId), ...grants.map((g) => g.courseId)])];
    const entitled = await this.repo.entitledCourseIds(userId, courseIds, now);
    const grantByCourse = new Map(grants.map((grant) => [grant.courseId, grant]));

    const wanted: RoleTarget[] = account
      ? configs
          .filter((config) => entitled.has(config.courseId))
          .map((config) => ({
            courseId: config.courseId,
            discordUserId: account.discordUserId,
            guildId: config.guildId,
            roleId: config.roleId,
          }))
      : [];
    const wantedByCourse = new Map(wanted.map((target) => [target.courseId, target]));
    const wantedKeys = new Set(wanted.map(roleKey));
    const verify = (courseId: string) =>
      options.verifyAll || (options.verifyCourseIds?.includes(courseId) ?? false);

    // ── ١) النزع: دورٌ مُطبَّق لم يعد مطلوباً على هذا الحساب لهذا المعسكر.
    const blocked = new Set<string>();
    for (const row of grants) {
      if (!mayBeApplied(row)) continue;
      const target = wantedByCourse.get(row.courseId);
      if (target && roleKey(target) === roleKey(row)) continue;
      // صالحٌ لكن الإعداد عُطّل: التعطيل ليس فقداناً للصلاحية — بشرط أن يكون
      // الدور على الحساب المربوط **حالياً**. دورٌ على حساب فُكّ ربطه أو استُبدل
      // يُنزع دائماً، وإلا بقي مجتمع المعسكر مفتوحاً لحساب لم يعد لصاحبه.
      if (
        !target &&
        row.action === 'GRANT' &&
        entitled.has(row.courseId) &&
        account?.discordUserId === row.discordUserId
      ) {
        continue;
      }

      // معسكرٌ آخر صالح يحتاج الدور نفسه على الحساب نفسه ⇒ لا نداء.
      if (wantedKeys.has(roleKey(row))) {
        await this.save(userId, row.courseId, synced(row, 'REVOKE', now));
        continue;
      }
      if (isBackingOff(row, now) && row.action === 'REVOKE' && !verify(row.courseId)) {
        blocked.add(row.courseId);
        continue;
      }
      try {
        await this.api.removeMemberRole(row.guildId, row.discordUserId, row.roleId);
        await this.save(userId, row.courseId, synced(row, 'REVOKE', now));
      } catch (error) {
        blocked.add(row.courseId);
        await this.save(userId, row.courseId, failed(row, 'REVOKE', error, now));
        outcomes.set(row.courseId, { kind: 'FAILED', code: errorCode(error) });
        this.logFailure('remove', userId, row.courseId, error);
      }
    }

    // ── ٢) المنح: عضوية السيرفر ثم الدور — ويُكتفى بالسجلّ ما لم يُطلب فحص حيّ.
    const members = new Map<string, DiscordGuildMember | null>();
    for (const target of wanted) {
      if (blocked.has(target.courseId)) {
        if (!outcomes.has(target.courseId)) outcomes.set(target.courseId, { kind: 'DEFERRED', code: null });
        continue;
      }
      const row = grantByCourse.get(target.courseId);
      const previous =
        row && row.action === 'GRANT' && roleKey(row) === roleKey(target) ? row : null;
      if (previous?.status === 'SYNCED' && !verify(target.courseId)) {
        outcomes.set(target.courseId, { kind: 'SYNCED' });
        continue;
      }
      if (previous && isBackingOff(previous, now) && !verify(target.courseId)) {
        outcomes.set(target.courseId, { kind: 'DEFERRED', code: previous.lastErrorCode });
        continue;
      }

      try {
        const memberKey = `${target.guildId}:${target.discordUserId}`;
        if (!members.has(memberKey)) {
          members.set(memberKey, await this.api.getGuildMember(target.guildId, target.discordUserId));
        }
        const member = members.get(memberKey) ?? null;
        if (!member) {
          await this.save(userId, target.courseId, {
            ...base(target, 'GRANT'),
            status: 'FAILED',
            attempts: (previous?.attempts ?? 0) + 1,
            lastErrorCode: 'not_in_guild',
            lastErrorAt: now,
            nextAttemptAt: new Date(now.getTime() + NOT_IN_GUILD_RETRY_MS),
            syncedAt: previous?.syncedAt ?? null,
          });
          outcomes.set(target.courseId, { kind: 'NOT_IN_GUILD' });
          continue;
        }
        if (!member.roles.includes(target.roleId)) {
          await this.api.addMemberRole(target.guildId, target.discordUserId, target.roleId);
          member.roles.push(target.roleId);
          // شبكة أمان للنسخ المتعدّدة: فُكّ الربط أثناء المنح؟ يُنزع فوراً.
          const current = await this.repo.findAccountByUserId(userId);
          if (current?.discordUserId !== target.discordUserId) {
            await this.api.removeMemberRole(target.guildId, target.discordUserId, target.roleId);
            member.roles.splice(member.roles.indexOf(target.roleId), 1);
            await this.save(userId, target.courseId, {
              ...base(target, 'REVOKE'),
              status: 'SYNCED',
              attempts: 0,
              lastErrorCode: null,
              lastErrorAt: null,
              nextAttemptAt: null,
              syncedAt: now,
            });
            outcomes.set(target.courseId, { kind: 'FAILED', code: 'unlinked' });
            continue;
          }
        }
        await this.save(userId, target.courseId, {
          ...base(target, 'GRANT'),
          status: 'SYNCED',
          attempts: 0,
          lastErrorCode: null,
          lastErrorAt: null,
          nextAttemptAt: null,
          syncedAt: now,
        });
        outcomes.set(target.courseId, { kind: 'SYNCED' });
      } catch (error) {
        await this.save(userId, target.courseId, {
          ...base(target, 'GRANT'),
          ...failure(previous?.attempts ?? 0, error, now),
          syncedAt: previous?.syncedAt ?? null,
        });
        outcomes.set(target.courseId, { kind: 'FAILED', code: errorCode(error) });
        this.logFailure('grant', userId, target.courseId, error);
      }
    }
    return outcomes;
  }

  /** بعد حفظ إعداد معسكر: مزامنة المربوطين الصالحين في الخلفية. */
  resyncCourseInBackground(courseId: string): void {
    if (!this.api.isBotConfigured) return;
    setImmediate(() => {
      void this.resyncCourse(courseId).catch((error) =>
        this.logger.error(`تعذّرت مزامنة معسكر ${courseId}: ${describeDiscordError(error)}`),
      );
    });
  }

  async resyncCourse(courseId: string): Promise<number> {
    const userIds = await this.repo.linkedEntitledUserIds(courseId, new Date());
    for (const userId of userIds) await this.reconcileUser(userId);
    return userIds.length;
  }

  private save(userId: string, courseId: string, data: RoleGrantWrite) {
    return this.repo.saveRoleGrant(userId, courseId, data);
  }

  private logFailure(op: 'grant' | 'remove', userId: string, courseId: string, error: unknown) {
    const detail = `Discord ${op} failed user=${userId} course=${courseId}: ${describeDiscordError(error)}`;
    if (error instanceof DiscordApiError && (error.kind === 'forbidden' || error.kind === 'unauthorized')) {
      // الحالة الأشيع: البوت بلا Manage Roles، أو دوره تحت دور المعسكر.
      this.logger.error(
        `${detail} — تحقّق من توكن البوت وصلاحية Manage Roles وأن دور البوت أعلى من دور المعسكر (لوحة الأدمن ← فحص Discord).`,
      );
      return;
    }
    this.logger.warn(detail);
  }
}

function base(target: RoleTarget, action: 'GRANT' | 'REVOKE') {
  return {
    discordUserId: target.discordUserId,
    guildId: target.guildId,
    roleId: target.roleId,
    action,
  } as const;
}

function synced(row: DiscordRoleGrant, action: 'GRANT' | 'REVOKE', now: Date): RoleGrantWrite {
  return {
    ...base(row, action),
    status: 'SYNCED',
    attempts: 0,
    lastErrorCode: null,
    lastErrorAt: null,
    nextAttemptAt: null,
    syncedAt: now,
  };
}

function failed(row: DiscordRoleGrant, action: 'GRANT' | 'REVOKE', error: unknown, now: Date): RoleGrantWrite {
  const previousAttempts = row.action === action ? row.attempts : 0;
  return { ...base(row, action), ...failure(previousAttempts, error, now), syncedAt: row.syncedAt };
}

function failure(previousAttempts: number, error: unknown, now: Date) {
  const attempts = previousAttempts + 1;
  const retryAfterMs =
    error instanceof DiscordApiError && error.kind === 'rate_limited'
      ? Math.max(error.retryAfterMs ?? 0, 60_000)
      : Math.min(60_000 * 2 ** attempts, MAX_BACKOFF_MS);
  return {
    status: 'FAILED' as const,
    attempts,
    lastErrorCode: errorCode(error),
    lastErrorAt: now,
    nextAttemptAt: new Date(now.getTime() + retryAfterMs),
  };
}

function errorCode(error: unknown): string {
  return error instanceof DiscordApiError ? error.kind : 'internal';
}

function isBackingOff(row: DiscordRoleGrant, now: Date): boolean {
  return row.status === 'FAILED' && !!row.nextAttemptAt && row.nextAttemptAt > now;
}
