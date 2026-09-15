import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { snowflakeSchema } from '../discord-snowflake';

/**
 * بدء الربط. المعسكر اختياري وتُبنى منه صفحة العودة في الخادم — لا يُقبل
 * رابط عودة حرّ من العميل.
 */
export const connectDiscordSchema = z.object({
  courseId: z.string().uuid().optional(),
});
export class ConnectDiscordDto extends createZodDto(connectDiscordSchema) {}

/**
 * إعداد Discord للمعسكر. المعرّفات نصوص بنمط Snowflake — لا تحويل رقمي.
 * `enabled` يتطلب المعرّفات الثلاثة صالحة (يفرضها المخطط نفسه).
 */
export const bootcampDiscordConfigSchema = z.object({
  enabled: z.boolean(),
  guildId: snowflakeSchema,
  roleId: snowflakeSchema,
  liveChannelId: snowflakeSchema,
});
export class BootcampDiscordConfigDto extends createZodDto(bootcampDiscordConfigSchema) {}

export const discordDiagnosticsSchema = z.object({
  guildId: z.string().trim().max(32).optional(),
  roleId: z.string().trim().max(32).optional(),
  liveChannelId: z.string().trim().max(32).optional(),
});
export class DiscordDiagnosticsDto extends createZodDto(discordDiagnosticsSchema) {}
