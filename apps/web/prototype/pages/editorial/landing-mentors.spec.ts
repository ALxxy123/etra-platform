import { describe, expect, it } from "vitest";
import type { Bootcamp, BootcampMentor } from "../../lib/bootcamps";
import { landingMentors, uniqueMentors } from "./LandingPage";
import { FEATURED_MENTORS, normalizeMentorName } from "./featuredMentors";

function row(id: string, mentor: BootcampMentor | null): Bootcamp {
  return {
    state: "UPCOMING",
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 18,
    seatsTaken: 2,
    refundable: true,
    mentor,
    discordUrl: null,
    course: {
      id,
      title: `معسكر ${id}`,
      slug: id,
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 330,
      compareAtPrice: null,
      isFree: false,
      level: "BEGINNER",
      durationMinutes: 0,
      startsAt: "2026-09-07T15:00:00.000Z",
      endsAt: "2026-10-05T15:00:00.000Z",
      seats: 20,
    },
  };
}

const published: BootcampMentor = {
  id: "m-1",
  fullName: "سارة الغامدي",
  avatarUrl: null,
  bio: "مهندسة بيانات",
  publishedOnLanding: true,
};

const unpublished: BootcampMentor = {
  id: "m-2",
  fullName: "مرشد لم يُنشر",
  avatarUrl: null,
  bio: null,
  publishedOnLanding: false,
};

/**
 * كان القسم يُبنى من كل مرشد مربوط بمعسكر منشور، فعُرضت وجوهٌ لم يقرّر
 * الأدمن عرضها. الربط بمعسكر قرارُ تشغيل، والنشر قرارٌ آخر.
 */
describe("mentors on the landing page", () => {
  it("lists only mentors the admin published", () => {
    const mentors = uniqueMentors([
      row("a", published),
      row("b", unpublished),
    ]);
    expect(mentors.map((m) => m.id)).toEqual(["m-1"]);
  });

  it("treats a missing flag as unpublished — silence is not consent", () => {
    const legacy = { id: "m-3", fullName: "استجابة قديمة", avatarUrl: null };
    expect(uniqueMentors([row("c", legacy)])).toEqual([]);
  });

  it("lists a mentor once however many bootcamps he leads", () => {
    const mentors = uniqueMentors([
      row("a", published),
      row("b", published),
      row("a", published),
    ]);
    expect(mentors).toHaveLength(1);
  });

  /**
   * البطاقة تعرّف بالشخص لا ببرنامجه. لو تسرّب عنوان معسكر إليها عادت
   * نسبةٌ لم يطلبها أحد — ولهذا يُحرس الشكل لا الترتيب وحده.
   */
  it("carries no bootcamp attribution on the card", () => {
    const [mentor] = uniqueMentors([row("a", published)]);
    expect(mentor).toEqual({
      id: "m-1",
      fullName: "سارة الغامدي",
      avatarUrl: null,
      bio: "مهندسة بيانات",
    });
  });

  it("keeps a bootcamp with no mentor out of the directory", () => {
    expect(uniqueMentors([row("a", null)])).toEqual([]);
  });
});

/**
 * المرشدون المعرَّفون في الواجهة: بطاقة تعريف بلا حساب ولا باكند، بقرار
 * صاحب المنصة. الخطر الوحيد فيها الازدواج — أن يظهر الوجه مرّتين لو نُشر
 * لصاحبه حسابٌ حقيقي لاحقاً.
 */
describe("front-end defined mentors", () => {
  it("shows them even when no backend mentor is published", () => {
    const mentors = landingMentors([row("a", unpublished)]);
    expect(mentors.map((m) => m.fullName)).toEqual(
      FEATURED_MENTORS.map((m) => m.fullName),
    );
  });

  it("puts them before the mentors the admin published", () => {
    const mentors = landingMentors([row("a", published)]);
    expect(mentors.at(-1)?.id).toBe("m-1");
    expect(mentors).toHaveLength(FEATURED_MENTORS.length + 1);
  });

  it("yields to a published account of the same name — no double face", () => {
    const featured = FEATURED_MENTORS[0]!;
    // الأدمن يكتب الاسم بلا همزة؛ الشخص واحدٌ والبطاقة يجب أن تكون واحدة.
    const sameMan: BootcampMentor = {
      id: "u-99",
      fullName: featured.fullName.replace(/[أإآ]/g, "ا"),
      avatarUrl: null,
      bio: "نبذة من لوحة الأدمن",
      publishedOnLanding: true,
    };
    const mentors = landingMentors([row("a", sameMan)]);
    expect(mentors).toHaveLength(FEATURED_MENTORS.length);
    // الفائزة نسخة الخادم لأنها هي التي يحرّرها الأدمن.
    expect(mentors.some((m) => m.id === "u-99")).toBe(true);
    expect(mentors.some((m) => m.id === featured.id)).toBe(false);
  });

  it("points every featured avatar at a local asset, not a remote host", () => {
    for (const mentor of FEATURED_MENTORS) {
      expect(mentor.avatarUrl).toMatch(/^\/mentors\//);
      expect(mentor.bio.trim().length).toBeGreaterThan(0);
    }
  });

  it("folds the hamza and other Arabic spelling variants", () => {
    expect(normalizeMentorName(" أحمد   مُباركي ")).toBe(
      normalizeMentorName("احمد مباركي"),
    );
  });
});
