import { describe, expect, it } from "vitest";
import { evaluateMentor, rankMentors, type MentorForMatch } from "./matching";
import {
  guidanceMentorEligibilitySchema,
  assignGuidanceMentorSchema,
  createGuidanceMentorSchema,
  updateGuidanceMentorSchema,
} from "@etra/validators";

const trackId = "11111111-1111-4111-8111-111111111111";
const now = new Date("2026-10-26T09:00:00Z");
const requirements = { language: "ar" as const, levelKey: "foundation" };
const ctx = {
  trackId,
  family: "PROGRAMMING" as const,
  studentUserId: "student",
  requirements,
  now,
};
const eligibility = {
  languages: ["ar" as const],
  tracks: [{ trackId, levelKeys: ["foundation"] }],
  weeklyMinutes: 240,
  availableUntil: "2026-11-26T09:00:00Z",
  verificationNote: "راجع المشرف الخبرة والتوفر مع المرشد",
};

const mentor = (over: Partial<MentorForMatch> = {}): MentorForMatch => ({
  id: "m1",
  userId: "u1",
  fullName: "أحمد",
  status: "ACTIVE",
  families: ["PROGRAMMING"],
  trackIds: [trackId],
  maxActive: 5,
  active: 0,
  eligibility,
  ...over,
});

describe("evaluateMentor — شروط الأهلية", () => {
  it("مؤهَّل بإقرار المستوى واللغة والتوفر والمسار والسعة", () => {
    const m = evaluateMentor(ctx, mentor());
    expect(m.eligible).toBe(true);
    expect(m.reasons).toContain("مؤهَّل لهذا المسار تحديداً");
  });

  it.each([
    [{ status: "PAUSED" as const }, "موقوف عن استقبال طلاب جدد"],
    [{ active: 5 }, "سعته ممتلئة (٥ من ٥)"],
    [{ userId: "student" }, "تعارض مصالح: هو الطالب نفسه"],
    [{ trackIds: [] }, "لم تُوثَّق أهليته لهذا المسار تحديداً"],
    [
      { eligibility: null },
      "إقرار الأهلية والتوفر غير مكتمل — حدّث ملف المرشد",
    ],
    [
      { eligibility: { ...eligibility, availableUntil: now.toISOString() } },
      "انتهت صلاحية تأكيد التوفر — راجع المرشد وحدّث ملفه",
    ],
    [
      { eligibility: { ...eligibility, languages: ["en"] } },
      "لغة الطالب غير مشمولة: العربية",
    ],
    [
      {
        eligibility: {
          ...eligibility,
          tracks: [{ trackId, levelKeys: ["advanced"] }],
        },
      },
      "لم يُؤهَّل المرشد للمستوى المطلوب في هذا المسار",
    ],
  ])("%o ⇒ غير مؤهَّل", (over, blocker) => {
    const m = evaluateMentor(ctx, mentor(over));
    expect(m.eligible).toBe(false);
    expect(m.blockers).toContain(blocker);
  });
  it("لا يخمّن المتطلبات أو التوفر من بقية الملف", () => {
    expect(
      evaluateMentor({ ...ctx, requirements: undefined }, mentor()).blockers,
    ).toContain("أكّد لغة الطالب ومستوى المسار قبل التعيين");
    expect(
      evaluateMentor(
        ctx,
        mentor({ eligibility: { ...eligibility, weeklyMinutes: 0 } }),
      ).eligible,
    ).toBe(false);
    expect(
      evaluateMentor(
        ctx,
        mentor({ eligibility: { ...eligibility, languages: [] } }),
      ).eligible,
    ).toBe(false);
  });
  it("التصنيف التاريخي لا يمنع مرشداً موثقاً لمسار في مجال جديد", () => {
    expect(evaluateMentor(ctx, mentor({ families: [] })).eligible).toBe(true);
  });
  it("السقف الخاص بالمسار يضاف إلى السقف الإجمالي", () => {
    const full = { trackId, maxActive: 2, active: 2 };
    expect(evaluateMentor(ctx, mentor({ trackCapacities: [full] })).eligible).toBe(false);
    expect(evaluateMentor(ctx, mentor({ trackCapacities: [{ ...full, active: 1 }] })).eligible).toBe(true);
    expect(evaluateMentor(ctx, mentor({ active: 5, trackCapacities: [{ ...full, active: 1 }] })).eligible).toBe(false);
    expect(evaluateMentor(ctx, mentor({ trackCapacities: [{ ...full, maxActive: null }] })).eligible).toBe(true);
  });
  it("التوفر يُعاد فحصه باللحظة دون تغيير التعيينات القائمة", () => {
    expect(
      evaluateMentor(
        { ...ctx, now: new Date("2026-11-26T08:59:59Z") },
        mentor(),
      ).eligible,
    ).toBe(true);
    expect(
      evaluateMentor(
        { ...ctx, now: new Date("2026-11-26T09:00:00Z") },
        mentor(),
      ).eligible,
    ).toBe(false);
  });
});

describe("rankMentors", () => {
  it("المؤهل الأخف حملاً يسبق وغير المؤهل آخر مهما علت بقية درجاته", () => {
    const ranked = rankMentors(ctx, [
      mentor({ id: "busy", fullName: "ب", active: 3 }),
      mentor({ id: "exact", fullName: "ج", trackIds: [], active: 4 }),
      mentor({ id: "light", fullName: "د", active: 0 }),
      mentor({ id: "full", fullName: "ه", active: 5 }),
    ]);
    expect(ranked.map((m) => m.mentorId)).toEqual([
      "light",
      "busy",
      "full",
      "exact",
    ]);
    expect(ranked[0]!.reasons).toContain("مؤهَّل لهذا المسار تحديداً");
  });

  it("لا نسبة توافق في الأسباب", () => {
    const [m] = rankMentors(ctx, [mentor()]);
    expect(m!.reasons.join(" ")).not.toMatch(/[%٪]/);
  });
});

describe("إقرار أهلية قابل للتدقيق", () => {
  it("السعة لكل مسار اختيارية ومحدودة ولا يكرر الطلب المسار", () => {
    const body = { userId: trackId, families: [], trackIds: [trackId], maxActive: 5,
      trackCapacities: [{ trackId, maxActive: 2 }] };
    expect(createGuidanceMentorSchema.safeParse(body).success).toBe(true);
    expect(createGuidanceMentorSchema.safeParse({ ...body, trackCapacities: [{ trackId, maxActive: 0 }] }).success).toBe(false);
    expect(createGuidanceMentorSchema.safeParse({ ...body, trackCapacities: [body.trackCapacities[0], body.trackCapacities[0]] }).success).toBe(false);
    expect(updateGuidanceMentorSchema.parse({ bio: "تحديث النبذة" })).not.toHaveProperty("trackCapacities");
    expect(updateGuidanceMentorSchema.parse({ trackCapacities: [{ trackId, maxActive: null }] })).toEqual({ trackCapacities: [{ trackId, maxActive: null }] });
  });
  it("يرفض التكرار والوقت غير الموثق ومفتاح المستوى الفارغ", () => {
    expect(guidanceMentorEligibilitySchema.safeParse(eligibility).success).toBe(
      true,
    );
    expect(
      guidanceMentorEligibilitySchema.safeParse({
        ...eligibility,
        languages: ["ar", "ar"],
      }).success,
    ).toBe(false);
    expect(
      guidanceMentorEligibilitySchema.safeParse({
        ...eligibility,
        weeklyMinutes: 0,
      }).success,
    ).toBe(false);
    expect(
      guidanceMentorEligibilitySchema.safeParse({
        ...eligibility,
        tracks: [{ trackId, levelKeys: [""] }],
      }).success,
    ).toBe(false);
  });
  it("التعيين يتطلب لغة ومستوى صريحين", () => {
    const input = {
      mentorId: trackId,
      replaceMentorId: null,
      reason: "سبب موثق لاعتماد المرشد",
    };
    expect(assignGuidanceMentorSchema.safeParse(input).success).toBe(false);
    expect(
      assignGuidanceMentorSchema.parse({ ...input, requirements }).requirements,
    ).toEqual(requirements);
  });
});
