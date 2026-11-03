import type { Logger } from '@nestjs/common';

/**
 * سجلّ أحداث المقاطع — سطرٌ واحد قابل للبحث لكل حدث: `video_event {...}`.
 *
 * يُعرف منه أين المشكلة: الرفع (`upload.*`)، أو المعالجة (`processing.*`)،
 * أو الحاوية (`storage.*`)، أو صلاحية المشاهدة (`playback.*`). لا يُمرَّر
 * إليه رابطٌ ولا رمز ولا مفتاح: القيم المسموحة أرقام ومعرّفات ورموز أعطال.
 */
export type VideoEventField = string | number | boolean | null | undefined;

const SECRETISH = /(https?:\/\/|X-Amz-|Signature=|token)/i;

export function videoEvent(
  logger: Pick<Logger, 'log' | 'warn'>,
  event: string,
  fields: Record<string, VideoEventField> = {},
): void {
  const safe: Record<string, VideoEventField> = {};
  for (const [key, value] of Object.entries(fields)) {
    safe[key] = typeof value === 'string' && SECRETISH.test(value) ? '[redacted]' : value;
  }
  const line = `video_event ${JSON.stringify({ event, ...safe })}`;
  if (event.endsWith('.failed') || event.endsWith('.denied') || event.endsWith('.error')) {
    logger.warn(line);
  } else {
    logger.log(line);
  }
  bumpCounter(event);
}

/**
 * عدّادات منذ الإقلاع لكل نسخة — للوحة الأدمن. ليست مقياساً دائماً (تُصفَّر
 * مع كل نشر)؛ الإحصاءات الدائمة تُحسب من القاعدة.
 */
const counters = new Map<string, number>();
const bootedAt = new Date();

function bumpCounter(event: string): void {
  counters.set(event, (counters.get(event) ?? 0) + 1);
}

export function videoCounters(): { since: string; counts: Record<string, number> } {
  return { since: bootedAt.toISOString(), counts: Object.fromEntries(counters) };
}
