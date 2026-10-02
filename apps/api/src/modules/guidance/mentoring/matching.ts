import {
  GUIDANCE_MATCH_WEIGHTS,
  GUIDANCE_TRACK_FAMILY_LABELS,
  type GuidanceMentorStatus,
  type GuidanceTrackFamily,
} from '@etra/validators';

/**
 * المطابقة (§29): شروط أهلية إلزامية، ثم ترتيب بأوزان. الدرجة للترتيب وحده
 * ولا تُعرض — يُعرض للأدمن **لماذا** رُشّح المرشد وما الذي لم يُقس بعد.
 */

export interface MatchContext {
  trackId: string;
  family: GuidanceTrackFamily;
  studentUserId: string;
}

export interface MentorForMatch {
  id: string;
  userId: string;
  fullName: string;
  status: GuidanceMentorStatus;
  families: GuidanceTrackFamily[];
  trackIds: string[];
  maxActive: number;
  /** اشتراكات قائمة معه الآن. */
  active: number;
}

export interface MentorMatch {
  mentorId: string;
  userId: string;
  fullName: string;
  eligible: boolean;
  /** لماذا لا يصلح — لا يدخل الترتيب مهما علت بقية درجاته. */
  blockers: string[];
  /** لماذا يُرشَّح. */
  reasons: string[];
  active: number;
  maxActive: number;
  /** للترتيب وحده. */
  score: number;
}

/** معايير الوثيقة التي لا تملك المنصة بيانات عنها بعد — تُذكر ولا تُختلق. */
export const UNMEASURED_CRITERIA = ['ملاءمة الهدف', 'ملاءمة المستوى', 'التوفر في المواعيد', 'جودة الأداء'] as const;

const ar = (n: number) => n.toLocaleString('ar-SA');

export function evaluateMentor(ctx: MatchContext, mentor: MentorForMatch): MentorMatch {
  const blockers: string[] = [];
  const reasons: string[] = [];
  const familyLabel = GUIDANCE_TRACK_FAMILY_LABELS[ctx.family];

  if (mentor.status !== 'ACTIVE') blockers.push('موقوف عن استقبال طلاب جدد');
  if (mentor.userId === ctx.studentUserId) blockers.push('تعارض مصالح: هو الطالب نفسه');
  const inField = mentor.families.includes(ctx.family);
  if (!inField) blockers.push(`لا يرشد في مجال ${familyLabel}`);
  const free = mentor.maxActive - mentor.active;
  if (free <= 0) blockers.push(`سعته ممتلئة (${ar(mentor.active)} من ${ar(mentor.maxActive)})`);

  let score = 0;
  const exact = mentor.trackIds.includes(ctx.trackId);
  if (inField) {
    score += GUIDANCE_MATCH_WEIGHTS.field;
    reasons.push(`يرشد في مجال ${familyLabel}`);
  }
  if (exact) {
    score += GUIDANCE_MATCH_WEIGHTS.specialization;
    reasons.push('مؤهَّل لهذا المسار تحديداً');
  }
  if (free > 0) {
    score += GUIDANCE_MATCH_WEIGHTS.capacity * (free / mentor.maxActive);
    reasons.push(`سعة متبقية: ${ar(free)} من ${ar(mentor.maxActive)}`);
  }

  return {
    mentorId: mentor.id,
    userId: mentor.userId,
    fullName: mentor.fullName,
    eligible: blockers.length === 0,
    blockers,
    reasons,
    active: mentor.active,
    maxActive: mentor.maxActive,
    score,
  };
}

/** المؤهَّلون أولاً بالدرجة، ثم الأخفّ حملاً، ثم الاسم — ترتيب ثابت لا يتبدّل بين طلبين. */
export function rankMentors(ctx: MatchContext, mentors: MentorForMatch[]): MentorMatch[] {
  return mentors
    .map((m) => evaluateMentor(ctx, m))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.score - a.score ||
        a.active - b.active ||
        a.fullName.localeCompare(b.fullName, 'ar'),
    );
}
