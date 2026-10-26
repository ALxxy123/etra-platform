import { GUIDANCE_PACKAGE_TIER_LABELS } from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';
import type { AssignResult } from './mentoring.repository';
export function assignmentNotifications(
  enrollmentId: string,
  result: Extract<AssignResult, { ok: true }>,
): CreateNotificationParams[] {
  const rows: CreateNotificationParams[] = [];
  rows.push({
    userId: result.studentUserId,
    type: 'SYSTEM',
    title: result.previousMentorUserId ? 'تغيّر مرشدك في الإرشاد' : 'عُيّن مرشدك في الإرشاد',
    message: `مرشدك ${result.mentorName.trim().split(/\s+/)[0] ?? ''} في مسار ${result.trackTitle}. الخطوة التالية جلسة التشخيص، ولا تبدأ مدة باقتك قبل اعتماد خطتك.`,
    data: { enrollmentId },
    dedupeKey: `guidance-assignment:${result.assignmentId}:student:${result.studentUserId}`,
  });
  rows.push({
    userId: result.mentorUserId,
    type: 'SYSTEM',
    title: 'طالب جديد في الإرشاد',
    message: `${result.studentName} — ${result.trackTitle} (باقة ${GUIDANCE_PACKAGE_TIER_LABELS[result.tier]}). اقرأ تقريره قبل جلسة التشخيص.`,
    data: { enrollmentId },
    dedupeKey: `guidance-assignment:${result.assignmentId}:assigned:${result.mentorUserId}`,
  });
  if (result.previousMentorUserId) {
    rows.push({
      userId: result.previousMentorUserId,
      type: 'SYSTEM',
      title: 'انتهى تعيينك لطالب في الإرشاد',
      message: `نُقل ${result.studentName} (${result.trackTitle}) إلى مرشد آخر.`,
      data: { enrollmentId },
      dedupeKey: `guidance-assignment:${result.assignmentId}:ended:${result.previousMentorUserId}`,
    });
  }
  return rows;
}
