import { z } from 'zod';

/**
 * معرّفات Discord (Snowflake) أعداد ٦٤ بت تتجاوز `Number.MAX_SAFE_INTEGER`.
 *
 * تُعامَل **نصوصاً دائماً**: `Number("1549433883014201496")` يعطي
 * `1549433883014201600` — دوراً آخر تماماً. لا `parseInt` ولا `Number()` ولا
 * مقارنة رقمية في أي موضع؛ والتحقق هنا بالنمط النصي وحده.
 */
export const SNOWFLAKE_PATTERN = /^\d{17,20}$/;

export function isSnowflake(value: unknown): value is string {
  return typeof value === 'string' && SNOWFLAKE_PATTERN.test(value);
}

export const snowflakeSchema = z
  .string()
  .trim()
  .regex(SNOWFLAKE_PATTERN, 'معرّف Discord غير صالح (أرقام فقط، ١٧–٢٠ خانة)');

/**
 * رابط قناة البث. يُبنى في الخادم من إعداد المعسكر المحفوظ — لا يُقبل من
 * العميل ولا يُمرَّر معامل حرّ فيه، فلا إعادة توجيه مفتوحة.
 */
export function discordChannelUrl(guildId: string, channelId: string): string {
  if (!isSnowflake(guildId) || !isSnowflake(channelId)) {
    throw new Error('Invalid Discord channel reference');
  }
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

/** صورة الحساب من CDN الخاص بـDiscord — أو `null` لمن لا صورة له. */
export function discordAvatarUrl(
  discordUserId: string,
  avatarHash: string | null | undefined,
): string | null {
  if (!avatarHash || !isSnowflake(discordUserId)) return null;
  if (!/^(a_)?[a-f0-9]{32}$/.test(avatarHash)) return null;
  return `https://cdn.discordapp.com/avatars/${discordUserId}/${avatarHash}.png?size=96`;
}
