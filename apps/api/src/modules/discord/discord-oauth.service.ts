import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DiscordAccessService, DISCORD_UNAVAILABLE_MESSAGE } from './discord-access.service';
import { DiscordApiClient, describeDiscordError } from './discord-api.client';
import {
  DISCORD_REPOSITORY,
  DiscordAccountTakenError,
  type IDiscordRepository,
} from './discord.repository';

export const DISCORD_STATE_TTL_MS = 10 * 60 * 1000;

/**
 * نتيجة العودة من Discord — تصير معامل `discord=` في صفحة العودة. قائمة
 * مغلقة: الواجهة تعرض لكلٍّ رسالته، ولا يمرّ نصّ من Discord إلى المستخدم.
 */
export type DiscordConnectOutcome =
  | 'connected'
  | 'reconnect'
  | 'denied'
  | 'invalid_state'
  | 'already_linked'
  | 'unlink_failed'
  | 'discord_error'
  | 'disabled';

export interface DiscordConnectResult {
  outcome: DiscordConnectOutcome;
  /** مسار داخلي في الواجهة من قائمة مسموحة — لا يُؤخذ من الطلب. */
  returnPath: string;
}

const ACCOUNT_PATH = '/student/profile';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hashState(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

function sameState(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** صفحة العودة من قائمة مسموحة وحدها: صفحة المعسكر أو صفحة الحساب. */
export function discordReturnPath(courseId: string | null | undefined): string {
  return courseId && UUID_PATTERN.test(courseId) ? `/student/bootcamps/${courseId}` : ACCOUNT_PATH;
}

/**
 * تدفّق OAuth2 (Authorization Code) لربط حساب Discord.
 *
 * ## الحماية من CSRF
 *
 * `state` = ٣٢ بايتاً عشوائية. تُحفظ **بصمتها** في القاعدة مربوطةً بالمستخدم
 * الذي بدأ الربط وبمهلة عشر دقائق، وتُستهلك مرّة واحدة ذرّياً؛ وتُحفظ قيمتها
 * في كوكي HttpOnly على المتصفح نفسه. العودة تشترط الاثنين معاً: رابط عودة
 * مسروق لا يعمل في متصفح آخر، ولا يُعاد استعماله في المتصفح نفسه.
 *
 * ## الرموز
 *
 * رمز الوصول يلزم لإضافة الطالب إلى السيرفر وحدها، فيعيش في ذاكرة هذا الطلب
 * ثم يُسحب. لا يُخزَّن ولا يُطبع، ولا يُطلب رمز تجديد أصلاً.
 */
@Injectable()
export class DiscordOAuthService {
  private readonly logger = new Logger(DiscordOAuthService.name);

  constructor(
    @Inject(DISCORD_REPOSITORY) private readonly repo: IDiscordRepository,
    private readonly api: DiscordApiClient,
    private readonly access: DiscordAccessService,
  ) {}

  async start(userId: string, courseId: string | null): Promise<{ url: string; state: string }> {
    if (!this.access.isAvailable) {
      throw new ServiceUnavailableException(DISCORD_UNAVAILABLE_MESSAGE);
    }
    const state = randomBytes(32).toString('base64url');
    await this.repo.createOAuthState({
      stateHash: hashState(state),
      userId,
      courseId: courseId && UUID_PATTERN.test(courseId) ? courseId : null,
      expiresAt: new Date(Date.now() + DISCORD_STATE_TTL_MS),
    });
    return { url: this.api.authorizeUrl(state), state };
  }

  async complete(input: {
    state?: string;
    cookieState?: string;
    code?: string;
    error?: string;
  }): Promise<DiscordConnectResult> {
    const { state, cookieState } = input;
    if (!state || !cookieState || state.length > 200 || !sameState(state, cookieState)) {
      return { outcome: 'invalid_state', returnPath: ACCOUNT_PATH };
    }
    const claimed = await this.repo.consumeOAuthState(hashState(state), new Date());
    if (!claimed) return { outcome: 'invalid_state', returnPath: ACCOUNT_PATH };

    const returnPath = discordReturnPath(claimed.courseId);
    const done = (outcome: DiscordConnectOutcome) => ({ outcome, returnPath });
    if (input.error) return done('denied');
    if (!input.code || input.code.length > 200) return done('invalid_state');
    if (!this.access.isAvailable) return done('disabled');

    let accessToken: string;
    try {
      accessToken = await this.api.exchangeCode(input.code);
    } catch (error) {
      this.logger.warn(`تعذّر تبادل رمز Discord: ${describeDiscordError(error)}`);
      return done('discord_error');
    }

    try {
      const me = await this.api.getCurrentUser(accessToken);
      const userId = claimed.userId;

      // الفحص والنزع والحفظ عملية واحدة لا تتداخل مع مزامنة أو فكّ ربط للمستخدم نفسه.
      const blocked = await this.access.runExclusive(userId, async () => {
        const owner = await this.repo.findAccountByDiscordId(me.id);
        if (owner && owner.userId !== userId) return 'already_linked' as const;

        // حساب مختلف عن المربوط حالياً: أدوار القديم تُنزع قبل أي ربط جديد.
        const current = await this.repo.findAccountByUserId(userId);
        if (current && current.discordUserId !== me.id) {
          if ((await this.access.releaseManagedRolesExclusive(userId)) > 0) return 'unlink_failed' as const;
        }

        try {
          await this.repo.saveAccount(userId, {
            discordUserId: me.id,
            username: me.username.slice(0, 100),
            globalName: me.global_name?.slice(0, 100) ?? null,
            avatarHash: me.avatar ?? null,
          });
        } catch (error) {
          if (error instanceof DiscordAccountTakenError) return 'already_linked' as const;
          throw error;
        }
        return null;
      });
      if (blocked) return done(blocked);

      await this.joinGuilds(userId, me.id, accessToken);

      /*
       * فحص حيّ لكل معسكر صالح لا لمعسكر البداية وحده. الربط تفويضٌ جديد
       * أعاد الطالب إلى السيرفر للتوّ، فمهلة فشل سابقة (`not_in_guild` حتى
       * ٦ ساعات) لم يعد لها سبب — وتركها كان يعني «نجح الربط» بلا دور حين
       * يأتي الربط من الملف الشخصي (بلا معسكر).
       */
      const outcomes = await this.access.reconcileUser(userId, { verifyAll: true });
      if ([...outcomes.values()].some((outcome) => outcome.kind === 'NOT_IN_GUILD')) {
        return done('reconnect');
      }
      return done('connected');
    } catch (error) {
      this.logger.warn(`تعذّر إكمال ربط Discord: ${describeDiscordError(error)}`);
      return done('discord_error');
    } finally {
      await this.api.revokeToken(accessToken);
    }
  }

  /**
   * الانضمام إلى السيرفر الرسمي وإلى سيرفر كل معسكر مفعّل يملك الطالب
   * وصوله. العضو القائم (204) ليس خطأ. فشل الانضمام لا يُسقط الربط: المصالحة
   * بعده تكشفه وتطلب إعادة الربط عند الحاجة.
   */
  private async joinGuilds(userId: string, discordUserId: string, accessToken: string) {
    const configs = await this.repo.listEnabledConfigs();
    const entitled = await this.repo.entitledCourseIds(
      userId,
      configs.map((config) => config.courseId),
      new Date(),
    );
    const guildIds = new Set<string>();
    if (this.api.defaultGuildId) guildIds.add(this.api.defaultGuildId);
    for (const config of configs) if (entitled.has(config.courseId)) guildIds.add(config.guildId);

    for (const guildId of guildIds) {
      try {
        await this.api.addGuildMember(guildId, discordUserId, accessToken);
      } catch (error) {
        this.logger.warn(`تعذّر ضمّ المستخدم ${userId} إلى سيرفر Discord: ${describeDiscordError(error)}`);
      }
    }
  }
}
