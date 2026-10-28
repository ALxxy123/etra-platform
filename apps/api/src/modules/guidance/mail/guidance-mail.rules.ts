import type { LifecycleIntent } from '../../lifecycle/lifecycle.service';
import { sessionReminderMetadata } from '../sessions/session-reminder-validity';

/**
 * بريد انتقالات الإرشاد (§41) — دوال نقيّة.
 *
 * إشعار الطالب داخل المنصة هو المصدر: كل إشعار إرشاد يصل طالباً يُنسخ إلى صندوق رسائل
 * الرحلة برسالة بريد واحدة، بمفتاح منع تكرار من معرّف الإشعار. فشل البريد لا يمسّ حالة
 * العمل ولا الإشعار — البريد قناة ثانية لا شرطاً.
 */

/** كل مفاتيح إشعارات الإرشاد تبدأ بها — وبها يُعرف إشعار الإرشاد من غيره. */
export const GUIDANCE_NOTICE_PREFIX = 'guidance-';

/** لا يُنسخ إلى البريد إشعار أقدم من هذا: تعطّلٌ أطول منه لا يُعوَّض برسائل فات أوانها. */
export const RELAY_WINDOW_MS = 2 * 3_600_000;

export interface RelayNotice {
  id: string;
  userId: string;
  title: string;
  message: string;
  dedupeKey: string | null;
  data: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (data: unknown, key: string): string | null => {
  const value = data && typeof data === 'object' ? (data as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && UUID.test(value) ? value : null;
};

/** خطوة المتابعة المساعدة (تنبيه تعثّر) رسالة اختيارية يوقفها الطالب؛ ما سواها رسائل خدمة. */
export function mailKind(dedupeKey: string): 'guidance_update' | 'guidance_nudge' {
  return /^guidance-risk:.+:student$/.test(dedupeKey) ? 'guidance_nudge' : 'guidance_update';
}

/**
 * صفحة الإجراء في المنصة — داخل «إرشادي» دائماً، فتمرّ بصلاحيات الحساب. بطاقة الاشتراك
 * تعرض «الإجراء التالي»، فهي الوجهة ما لم يحمل الإشعار ما يحدّد صفحة أدقّ.
 */
export function mailPath(dedupeKey: string, data: unknown): string {
  if (dedupeKey.startsWith('guidance-intro:')) return '/guidance/intro';
  if (dedupeKey.startsWith('guidance-waitlist:')) return '/guidance/plans';
  if (dedupeKey.startsWith('guidance-lab:')) {
    const attemptId = id(data, 'attemptId');
    return attemptId ? `/student/guidance/labs?attemptId=${attemptId}` : '/student/guidance/labs';
  }
  const enrollmentId = id(data, 'enrollmentId');
  const inquiryId = id(data, 'inquiryId');
  if (enrollmentId && inquiryId) return `/student/guidance/${enrollmentId}/inquiries/${inquiryId}`;
  if (enrollmentId && dedupeKey.startsWith('guidance-certificate:')) return `/student/guidance/${enrollmentId}/report`;
  if (enrollmentId && dedupeKey.startsWith('guidance-session:')) return `/student/guidance/${enrollmentId}`;
  return '/student/guidance';
}

/**
 * تأكيد الاشتراك بعد الدفع يبقى داخل المنصة: إيصال الدفع يصل الطالب بالبريد من مسار الدفع
 * نفسه في اللحظة ذاتها، ورسالتان عن حدث واحد إزعاج لا خدمة.
 */
const COVERED_BY_RECEIPT = /^guidance-enrollment:[^:]+:paid$/;

/** إشعار إرشاد لطالب ← رسالة بريد واحدة؛ `null` لما ليس إشعار إرشاد أو له بريده. */
export function toMailIntent(notice: RelayNotice): LifecycleIntent | null {
  if (!notice.dedupeKey?.startsWith(GUIDANCE_NOTICE_PREFIX) || COVERED_BY_RECEIPT.test(notice.dedupeKey)) return null;
  const isSessionReminder = notice.dedupeKey.startsWith('guidance-session:') && notice.dedupeKey.includes(':reminder:');
  const reminder = isSessionReminder ? sessionReminderMetadata(notice.data) : null;
  // A reminder without the exact booking identity cannot be revalidated safely on a retry.
  if (isSessionReminder && !reminder) return null;
  return {
    userId: notice.userId,
    kind: mailKind(notice.dedupeKey),
    // من معرّف الإشعار: الإشعار الواحد رسالة واحدة مهما أُعيد النسخ.
    dedupeKey: `guidance-mail:${notice.id}`,
    data: {
      title: notice.title,
      message: notice.message,
      path: mailPath(notice.dedupeKey, notice.data),
      ...(id(notice.data, 'enrollmentId') ? { guidanceEnrollmentId: id(notice.data, 'enrollmentId') } : {}),
      ...(reminder ? { guidanceSessionReminder: reminder } : {}),
    },
  };
}
