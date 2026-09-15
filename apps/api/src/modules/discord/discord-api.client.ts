import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isSnowflake } from './discord-snowflake';

const API_BASE = 'https://discord.com/api/v10';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const OAUTH_SCOPES = 'identify guilds.join';
const REQUEST_TIMEOUT_MS = 8_000;
/** انتظارٌ داخل الطلب نفسه لا يتجاوز هذا — ما زاد يُعاد للمستدعي ليؤجّله. */
const MAX_INLINE_RETRY_MS = 1_500;

export type DiscordErrorKind =
  | 'not_configured'
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'unavailable';

/**
 * خطأ Discord مصنَّف. **رسالته لا تحمل أي سرّ ولا ردّ Discord الخام**: المسار
 * بقالبه (بلا رموز) والحالة ورمز خطأ Discord الرقمي فقط — فهو آمن للسجلات.
 */
export class DiscordApiError extends Error {
  constructor(
    readonly kind: DiscordErrorKind,
    readonly route: string,
    readonly status: number | null,
    readonly discordCode: number | null = null,
    readonly retryAfterMs: number | null = null,
  ) {
    super(
      `Discord ${route} failed: ${kind}` +
        (status ? ` (HTTP ${status}` + (discordCode ? `, code ${discordCode})` : ')') : ''),
    );
    this.name = 'DiscordApiError';
  }
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  bot?: boolean;
}

export interface DiscordGuildMember {
  roles: string[];
  pending?: boolean;
}

export interface DiscordRole {
  id: string;
  name: string;
  position: number;
  permissions: string;
  managed: boolean;
}

export interface DiscordGuild {
  id: string;
  name: string;
  owner_id: string;
}

export interface DiscordChannel {
  id: string;
  type: number;
  guild_id?: string;
  name?: string;
}

type Auth = { kind: 'bot' } | { kind: 'bearer'; token: string } | { kind: 'none' };

/**
 * كل نداءات Discord HTTP في مكان واحد.
 *
 * - الأسرار (`DISCORD_CLIENT_SECRET`، `DISCORD_BOT_TOKEN`) تُقرأ من البيئة عند
 *   كل نداء ولا تُخزَّن في حقول ولا تُطبع ولا تدخل رسالة خطأ.
 * - 429: يُحترم `retry_after`. انتظارٌ قصير يُعاد مرّة واحدة فقط؛ الأطول يُرمى
 *   `rate_limited` بموعده ليقرّر المستدعي — لا حلقات إعادة داخل طلب مستخدم.
 */
@Injectable()
export class DiscordApiClient {
  private readonly logger = new Logger(DiscordApiClient.name);

  /** قابلان للاستبدال في الاختبارات فقط. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  constructor(private readonly config: ConfigService) {}

  private env(key: string): string | undefined {
    return this.config.get<string>(key)?.trim() || undefined;
  }

  get clientId(): string | undefined {
    return this.env('DISCORD_CLIENT_ID');
  }

  get redirectUri(): string | undefined {
    const value = this.env('DISCORD_REDIRECT_URI');
    return value && /^https?:\/\//.test(value) && URL.canParse(value) ? value : undefined;
  }

  /** السيرفر الرسمي — ينضمّ إليه الطالب عند الربط ولو لم يكن مشتركاً بعد. */
  get defaultGuildId(): string | undefined {
    const id = this.env('DISCORD_GUILD_ID');
    return isSnowflake(id) ? id : undefined;
  }

  get isOAuthConfigured(): boolean {
    return Boolean(
      isSnowflake(this.clientId) &&
        this.env('DISCORD_CLIENT_SECRET') &&
        this.redirectUri,
    );
  }

  get isBotConfigured(): boolean {
    return Boolean(this.env('DISCORD_BOT_TOKEN'));
  }

  authorizeUrl(state: string): string {
    if (!this.isOAuthConfigured) {
      throw new DiscordApiError('not_configured', 'oauth2/authorize', null);
    }
    const params = new URLSearchParams({
      client_id: this.clientId!,
      redirect_uri: this.redirectUri!,
      response_type: 'code',
      scope: OAUTH_SCOPES,
      state,
      prompt: 'consent',
    });
    return `${AUTHORIZE_URL}?${params.toString()}`;
  }

  /** يبادل `code` برمز وصول — خادماً لخادم. الرمز يعيش في ذاكرة الطلب وحده. */
  async exchangeCode(code: string): Promise<string> {
    if (!this.isOAuthConfigured) {
      throw new DiscordApiError('not_configured', 'oauth2/token', null);
    }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri!,
      client_id: this.clientId!,
      client_secret: this.env('DISCORD_CLIENT_SECRET')!,
    });
    const payload = await this.request<{ access_token?: string; scope?: string }>(
      'POST',
      '/oauth2/token',
      'oauth2/token',
      { kind: 'none' },
      body,
    );
    const scopes = new Set((payload?.scope ?? '').split(' '));
    if (!payload?.access_token || !scopes.has('identify') || !scopes.has('guilds.join')) {
      throw new DiscordApiError('bad_request', 'oauth2/token', null);
    }
    return payload.access_token;
  }

  /** سحب رمز الوصول بعد انتهاء الحاجة إليه — أفضل جهد، لا يرمي. */
  async revokeToken(accessToken: string): Promise<void> {
    if (!this.isOAuthConfigured) return;
    try {
      await this.request(
        'POST',
        '/oauth2/token/revoke',
        'oauth2/token/revoke',
        { kind: 'none' },
        new URLSearchParams({
          token: accessToken,
          token_type_hint: 'access_token',
          client_id: this.clientId!,
          client_secret: this.env('DISCORD_CLIENT_SECRET')!,
        }),
      );
    } catch (error) {
      this.logger.warn(`تعذّر سحب رمز Discord: ${describeDiscordError(error)}`);
    }
  }

  async getCurrentUser(accessToken: string): Promise<DiscordUser> {
    const user = await this.request<DiscordUser>(
      'GET',
      '/users/@me',
      'users/@me',
      { kind: 'bearer', token: accessToken },
    );
    if (!user || !isSnowflake(user.id) || typeof user.username !== 'string') {
      throw new DiscordApiError('bad_request', 'users/@me', null);
    }
    return user;
  }

  async getBotUser(): Promise<DiscordUser> {
    const user = await this.request<DiscordUser>('GET', '/users/@me', 'users/@me (bot)', {
      kind: 'bot',
    });
    if (!user || !isSnowflake(user.id)) {
      throw new DiscordApiError('bad_request', 'users/@me (bot)', null);
    }
    return user;
  }

  /**
   * إضافة المستخدم إلى السيرفر برمزه (نطاق `guilds.join`) وتوثيق البوت.
   * 201 = أُضيف، 204 = عضو أصلاً — كلاهما نجاح.
   */
  async addGuildMember(
    guildId: string,
    discordUserId: string,
    accessToken: string,
  ): Promise<'added' | 'already_member'> {
    assertIds(guildId, discordUserId);
    const route = 'guilds/:guild/members/:user (join)';
    const result = await this.requestRaw(
      'PUT',
      `/guilds/${guildId}/members/${discordUserId}`,
      route,
      { kind: 'bot' },
      JSON.stringify({ access_token: accessToken }),
    );
    return result.status === 201 ? 'added' : 'already_member';
  }

  /** العضوية ببوت المنصة. `null` = ليس عضواً (Unknown Member). */
  async getGuildMember(
    guildId: string,
    discordUserId: string,
  ): Promise<DiscordGuildMember | null> {
    assertIds(guildId, discordUserId);
    try {
      const member = await this.request<DiscordGuildMember>(
        'GET',
        `/guilds/${guildId}/members/${discordUserId}`,
        'guilds/:guild/members/:user',
        { kind: 'bot' },
      );
      return { roles: Array.isArray(member?.roles) ? member.roles.map(String) : [], pending: member?.pending };
    } catch (error) {
      // 10007 = Unknown Member. سيرفر أو بوت مجهول (10004…) خطأ إعداد لا «ليس عضواً».
      if (
        error instanceof DiscordApiError &&
        error.kind === 'not_found' &&
        (error.discordCode === 10007 || error.discordCode === null)
      ) {
        return null;
      }
      throw error;
    }
  }

  /** PUT مُتساوي الأثر: الدور الموجود أصلاً يعيد 204 أيضاً. */
  async addMemberRole(guildId: string, discordUserId: string, roleId: string): Promise<void> {
    assertIds(guildId, discordUserId, roleId);
    await this.requestRaw(
      'PUT',
      `/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`,
      'guilds/:guild/members/:user/roles/:role (add)',
      { kind: 'bot' },
      undefined,
      'منح دور معسكر من منصة إترا',
    );
  }

  /**
   * نزع الدور. عضوٌ غادر السيرفر، أو دورٌ حُذف، أو سيرفر لم يعد البوت فيه —
   * كلها تعني أن الدور غير موجود على الحساب: `absent` لا خطأ.
   */
  async removeMemberRole(
    guildId: string,
    discordUserId: string,
    roleId: string,
  ): Promise<'removed' | 'absent'> {
    assertIds(guildId, discordUserId, roleId);
    try {
      await this.requestRaw(
        'DELETE',
        `/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`,
        'guilds/:guild/members/:user/roles/:role (remove)',
        { kind: 'bot' },
        undefined,
        'انتهى وصول الطالب إلى المعسكر في منصة إترا',
      );
      return 'removed';
    } catch (error) {
      if (error instanceof DiscordApiError && error.kind === 'not_found') return 'absent';
      throw error;
    }
  }

  async getGuild(guildId: string): Promise<DiscordGuild> {
    assertIds(guildId);
    return this.request<DiscordGuild>('GET', `/guilds/${guildId}`, 'guilds/:guild', { kind: 'bot' });
  }

  async getGuildRoles(guildId: string): Promise<DiscordRole[]> {
    assertIds(guildId);
    const roles = await this.request<DiscordRole[]>('GET', `/guilds/${guildId}/roles`, 'guilds/:guild/roles', {
      kind: 'bot',
    });
    return Array.isArray(roles) ? roles : [];
  }

  async getChannel(channelId: string): Promise<DiscordChannel> {
    assertIds(channelId);
    return this.request<DiscordChannel>('GET', `/channels/${channelId}`, 'channels/:channel', { kind: 'bot' });
  }

  // ─────────────────────────── النقل ───────────────────────────

  private async request<T>(
    method: string,
    path: string,
    route: string,
    auth: Auth,
    body?: string | URLSearchParams,
  ): Promise<T> {
    const response = await this.requestRaw(method, path, route, auth, body);
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new DiscordApiError('unavailable', route, response.status);
    }
  }

  private async requestRaw(
    method: string,
    path: string,
    route: string,
    auth: Auth,
    body?: string | URLSearchParams,
    auditReason?: string,
  ): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const response = await this.send(method, path, route, auth, body, auditReason);
      if (response.ok) return response;

      const discordCode = await readDiscordCode(response);
      if (response.status === 429) {
        const retryAfterMs = retryAfter(response, discordCode.retryAfterSeconds);
        if (attempt === 0 && retryAfterMs <= MAX_INLINE_RETRY_MS) {
          await this.sleep(retryAfterMs);
          continue;
        }
        throw new DiscordApiError('rate_limited', route, 429, discordCode.code, retryAfterMs);
      }
      throw new DiscordApiError(classify(response.status), route, response.status, discordCode.code);
    }
  }

  private async send(
    method: string,
    path: string,
    route: string,
    auth: Auth,
    body?: string | URLSearchParams,
    auditReason?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'User-Agent': 'DiscordBot (https://etra.sa, 1.0)',
    };
    if (auth.kind === 'bot') {
      const token = this.env('DISCORD_BOT_TOKEN');
      if (!token) throw new DiscordApiError('not_configured', route, null);
      headers.Authorization = `Bot ${token}`;
    } else if (auth.kind === 'bearer') {
      headers.Authorization = `Bearer ${auth.token}`;
    }
    if (body instanceof URLSearchParams) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    // سجل التدقيق في Discord يقرأ الترويسة مُرمَّزة (تقبل العربية كذلك).
    if (auditReason) headers['X-Audit-Log-Reason'] = encodeURIComponent(auditReason);

    try {
      return await this.fetchImpl(`${API_BASE}${path}`, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      // خطأ الشبكة قد يحمل عنوان الطلب؛ لا نمرّره كما هو.
      throw new DiscordApiError('unavailable', route, null);
    }
  }
}

function assertIds(...ids: string[]): void {
  for (const id of ids) {
    if (!isSnowflake(id)) throw new DiscordApiError('bad_request', 'invalid snowflake', null);
  }
}

function classify(status: number): DiscordErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'unavailable';
  return 'bad_request';
}

async function readDiscordCode(
  response: Response,
): Promise<{ code: number | null; retryAfterSeconds: number | null }> {
  try {
    const body = (await response.clone().json()) as { code?: unknown; retry_after?: unknown };
    return {
      code: typeof body.code === 'number' ? body.code : null,
      retryAfterSeconds: typeof body.retry_after === 'number' ? body.retry_after : null,
    };
  } catch {
    return { code: null, retryAfterSeconds: null };
  }
}

function retryAfter(response: Response, bodySeconds: number | null): number {
  const header = Number.parseFloat(response.headers.get('retry-after') ?? '');
  const seconds = bodySeconds ?? (Number.isFinite(header) ? header : 5);
  return Math.max(0, Math.ceil(seconds * 1000));
}

/** وصف آمن للسجلات: لا يمرّر رسالة خطأ مجهول المصدر قد تحمل رمزاً. */
export function describeDiscordError(error: unknown): string {
  if (error instanceof DiscordApiError) return error.message;
  return error instanceof Error ? error.name : 'unknown error';
}
