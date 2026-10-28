import {
  GUIDANCE_MATCH_WEIGHTS,
  GUIDANCE_LANGUAGE_LABELS,
  guidanceMentorEligibilitySchema,
  type GuidanceMatchingRequirements,
  type GuidanceMentorStatus,
  type GuidanceTrackFamily,
} from "@etra/validators";

/**
 * المطابقة (§29): شروط أهلية إلزامية، ثم ترتيب بأوزان. الدرجة للترتيب وحده
 * ولا تُعرض — يُعرض للأدمن **لماذا** رُشّح المرشد وما الذي لم يُقس بعد.
 */

export interface MatchContext {
  trackId: string;
  family: GuidanceTrackFamily;
  studentUserId: string;
  requirements?: GuidanceMatchingRequirements;
  now?: Date;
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
  trackCapacities?: { trackId: string; maxActive: number | null; active: number }[];
  eligibility?: unknown;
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
export const UNMEASURED_CRITERIA = ["ملاءمة الهدف", "جودة الأداء"] as const;

const ar = (n: number) => n.toLocaleString("ar-SA");

export function evaluateMentor(
  ctx: MatchContext,
  mentor: MentorForMatch,
): MentorMatch {
  const blockers: string[] = [];
  const reasons: string[] = [];

  if (mentor.status !== "ACTIVE") blockers.push("موقوف عن استقبال طلاب جدد");
  if (mentor.userId === ctx.studentUserId)
    blockers.push("تعارض مصالح: هو الطالب نفسه");
  const exact = mentor.trackIds.includes(ctx.trackId);
  if (!exact) blockers.push("لم تُوثَّق أهليته لهذا المسار تحديداً");
  const eligibility = guidanceMentorEligibilitySchema.safeParse(
    mentor.eligibility,
  );
  if (!ctx.requirements)
    blockers.push("أكّد لغة الطالب ومستوى المسار قبل التعيين");
  if (!eligibility.success) {
    blockers.push("إقرار الأهلية والتوفر غير مكتمل — حدّث ملف المرشد");
  } else {
    const declaration = eligibility.data;
    if (
      new Date(declaration.availableUntil).getTime() <=
      (ctx.now ?? new Date()).getTime()
    )
      blockers.push("انتهت صلاحية تأكيد التوفر — راجع المرشد وحدّث ملفه");
    else
      reasons.push(`توفر أسبوعي موثّق: ${ar(declaration.weeklyMinutes)} دقيقة`);
    if (ctx.requirements) {
      if (!declaration.languages.includes(ctx.requirements.language))
        blockers.push(
          `لغة الطالب غير مشمولة: ${GUIDANCE_LANGUAGE_LABELS[ctx.requirements.language]}`,
        );
      else
        reasons.push(
          `لغة الإرشاد مؤكدة: ${GUIDANCE_LANGUAGE_LABELS[ctx.requirements.language]}`,
        );
      if (
        !declaration.tracks
          .find((t) => t.trackId === ctx.trackId)
          ?.levelKeys.includes(ctx.requirements.levelKey)
      )
        blockers.push("لم يُؤهَّل المرشد للمستوى المطلوب في هذا المسار");
      else reasons.push("مستوى الطالب ضمن أهلية المسار الموثقة");
    }
  }
  const free = mentor.maxActive - mentor.active;
  const trackCapacity = mentor.trackCapacities?.find((t) => t.trackId === ctx.trackId);
  if (trackCapacity?.maxActive !== null && trackCapacity?.maxActive !== undefined && trackCapacity.active >= trackCapacity.maxActive)
    blockers.push(`سعته في هذا المسار ممتلئة (${ar(trackCapacity.active)} من ${ar(trackCapacity.maxActive)})`);
  if (free <= 0)
    blockers.push(
      `سعته ممتلئة (${ar(mentor.active)} من ${ar(mentor.maxActive)})`,
    );

  let score = 0;
  if (exact) {
    score += GUIDANCE_MATCH_WEIGHTS.field + GUIDANCE_MATCH_WEIGHTS.specialization;
    reasons.push("مؤهَّل لهذا المسار تحديداً");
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
export function rankMentors(
  ctx: MatchContext,
  mentors: MentorForMatch[],
): MentorMatch[] {
  return mentors
    .map((m) => evaluateMentor(ctx, m))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.score - a.score ||
        a.active - b.active ||
        a.fullName.localeCompare(b.fullName, "ar"),
    );
}
