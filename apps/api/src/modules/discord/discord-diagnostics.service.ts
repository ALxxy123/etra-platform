import { Injectable } from '@nestjs/common';
import {
  DiscordApiClient,
  DiscordApiError,
  type DiscordRole,
} from './discord-api.client';
import { isSnowflake } from './discord-snowflake';

/** بتات الصلاحيات — `BigInt` لأن الحقل نصّ ٦٤ بت كالمعرّفات. */
const PERMISSION = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  ADMINISTRATOR: 1n << 3n,
  VIEW_CHANNEL: 1n << 10n,
  MANAGE_ROLES: 1n << 28n,
} as const;

export interface DiagnosticCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface DiagnosticTarget {
  guildId: string;
  roleId: string;
  liveChannelId: string;
}

function parsePermissions(value: string | undefined): bigint {
  try {
    return value && /^\d+$/.test(value) ? BigInt(value) : 0n;
  } catch {
    return 0n;
  }
}

function explain(error: unknown): string {
  if (!(error instanceof DiscordApiError)) return 'خطأ غير متوقع أثناء الفحص.';
  switch (error.kind) {
    case 'not_configured':
      return 'المتغيّر المطلوب غير مضبوط على الخادم.';
    case 'unauthorized':
      return 'Discord رفض بيانات الاعتماد — تحقّق من DISCORD_BOT_TOKEN.';
    case 'forbidden':
      return 'البوت لا يملك صلاحية الوصول إلى هذا العنصر.';
    case 'not_found':
      return 'العنصر غير موجود، أو البوت ليس داخل السيرفر.';
    case 'rate_limited':
      return 'Discord حدّ من الطلبات مؤقتاً — أعد الفحص بعد دقيقة.';
    case 'unavailable':
      return 'تعذّر الوصول إلى Discord الآن.';
    default:
      return 'طلب غير صالح.';
  }
}

/**
 * فحص إعداد Discord لمعسكر — للأدمن وحده. كل بند يقول ما الخطأ وأين يُصلح،
 * بلا ردّ Discord الخام ولا أي سرّ.
 *
 * Discord لا يتيح «هل يستطيع البوت منح هذا الدور؟» مباشرة، فيُشتقّ كما يفعل
 * Discord نفسه: صلاحيات أدوار البوت مجتمعةً (ومعها `@everyone`) تحوي
 * Manage Roles، وأعلى دور للبوت أعلى ترتيباً من دور المعسكر.
 */
@Injectable()
export class DiscordDiagnosticsService {
  constructor(private readonly api: DiscordApiClient) {}

  async run(target: DiagnosticTarget): Promise<{ ok: boolean; checks: DiagnosticCheck[] }> {
    const checks: DiagnosticCheck[] = [];
    const add = (key: string, label: string, ok: boolean, detail: string) =>
      checks.push({ key, label, ok, detail });
    const finish = () => ({ ok: checks.every((check) => check.ok), checks });

    add(
      'oauth',
      'إعداد OAuth (Client ID / Secret / Redirect URI)',
      this.api.isOAuthConfigured,
      this.api.isOAuthConfigured
        ? `عنوان العودة: ${this.api.redirectUri}`
        : 'اضبط DISCORD_CLIENT_ID وDISCORD_CLIENT_SECRET وDISCORD_REDIRECT_URI على الخادم.',
    );

    const ids: Array<[string, string]> = [
      ['Guild ID', target.guildId],
      ['Role ID', target.roleId],
      ['Live Channel ID', target.liveChannelId],
    ];
    const invalid = ids.filter(([, value]) => !isSnowflake(value));
    add(
      'ids',
      'صيغة المعرّفات',
      invalid.length === 0,
      invalid.length ? `غير صالح: ${invalid.map(([name]) => name).join('، ')}` : 'المعرّفات الثلاثة صالحة.',
    );
    if (invalid.length) return finish();

    if (!this.api.isBotConfigured) {
      add('bot', 'توكن البوت', false, 'اضبط DISCORD_BOT_TOKEN على الخادم.');
      return finish();
    }

    let botId: string;
    try {
      const bot = await this.api.getBotUser();
      botId = bot.id;
      add('bot', 'توكن البوت', true, `البوت: ${bot.username}`);
    } catch (error) {
      add('bot', 'توكن البوت', false, explain(error));
      return finish();
    }

    let ownerId: string | null = null;
    try {
      const guild = await this.api.getGuild(target.guildId);
      ownerId = guild.owner_id ?? null;
      add('guild', 'السيرفر', true, `السيرفر: ${guild.name}`);
    } catch (error) {
      add('guild', 'السيرفر', false, explain(error));
      return finish();
    }

    let botRoleIds: string[] = [];
    try {
      const member = await this.api.getGuildMember(target.guildId, botId);
      if (!member) {
        add('bot_member', 'البوت عضو في السيرفر', false, 'البوت ليس داخل السيرفر — أعد دعوته.');
        return finish();
      }
      botRoleIds = member.roles;
      add('bot_member', 'البوت عضو في السيرفر', true, 'البوت داخل السيرفر.');
    } catch (error) {
      add('bot_member', 'البوت عضو في السيرفر', false, explain(error));
      return finish();
    }

    let roles: DiscordRole[] = [];
    try {
      roles = await this.api.getGuildRoles(target.guildId);
    } catch (error) {
      add('role', 'دور المعسكر', false, explain(error));
      return finish();
    }

    const targetRole = roles.find((role) => role.id === target.roleId);
    if (!targetRole) {
      add('role', 'دور المعسكر', false, 'الدور غير موجود في هذا السيرفر.');
    } else if (targetRole.managed) {
      add('role', 'دور المعسكر', false, `«${targetRole.name}» دور تديره تكاملات Discord ولا يُمنح يدوياً.`);
    } else {
      add('role', 'دور المعسكر', true, `الدور: ${targetRole.name}`);
    }

    // @everyone معرّفه معرّف السيرفر نفسه، وصلاحياته تسري على الجميع.
    const botRoles = roles.filter((role) => role.id === target.guildId || botRoleIds.includes(role.id));
    const permissions = botRoles.reduce((bits, role) => bits | parsePermissions(role.permissions), 0n);
    const isAdmin = (permissions & PERMISSION.ADMINISTRATOR) !== 0n || ownerId === botId;
    const has = (bit: bigint) => isAdmin || (permissions & bit) !== 0n;

    add(
      'manage_roles',
      'صلاحية Manage Roles',
      has(PERMISSION.MANAGE_ROLES),
      has(PERMISSION.MANAGE_ROLES) ? 'البوت يملك إدارة الأدوار.' : 'امنح دور البوت صلاحية Manage Roles.',
    );
    add(
      'create_invite',
      'صلاحية Create Instant Invite',
      has(PERMISSION.CREATE_INSTANT_INVITE),
      has(PERMISSION.CREATE_INSTANT_INVITE)
        ? 'البوت يستطيع إضافة الطلاب إلى السيرفر.'
        : 'إضافة الطالب إلى السيرفر تتطلّب صلاحية Create Instant Invite لدور البوت.',
    );

    if (targetRole) {
      const highest = Math.max(
        0,
        ...roles.filter((role) => botRoleIds.includes(role.id)).map((role) => role.position),
      );
      const above = ownerId === botId || highest > targetRole.position;
      add(
        'hierarchy',
        'ترتيب الأدوار',
        above,
        above
          ? 'أعلى دور للبوت فوق دور المعسكر.'
          : `انقل دور البوت فوق «${targetRole.name}» في إعدادات السيرفر ← Roles.`,
      );
    }

    try {
      const channel = await this.api.getChannel(target.liveChannelId);
      const inGuild = channel.guild_id === target.guildId;
      add(
        'channel',
        'قناة البث',
        inGuild,
        inGuild
          ? `القناة: ${channel.name ?? 'موجودة'}${has(PERMISSION.VIEW_CHANNEL) ? '' : ' (تحقّق من صلاحية View Channels)'}`
          : 'القناة تتبع سيرفراً آخر.',
      );
    } catch (error) {
      add(
        'channel',
        'قناة البث',
        false,
        error instanceof DiscordApiError && error.kind === 'forbidden'
          ? 'القناة موجودة لكن البوت لا يراها — امنحه View Channel على فئة المعسكر.'
          : explain(error),
      );
    }

    return finish();
  }
}
