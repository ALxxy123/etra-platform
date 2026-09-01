import { describe, expect, it } from "vitest";
import type { Bootcamp, BootcampMentor } from "../../lib/bootcamps";
import { uniqueMentors } from "./LandingPage";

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

  it("collects every programme a published mentor leads, once each", () => {
    const mentors = uniqueMentors([
      row("a", published),
      row("b", published),
      row("a", published),
    ]);
    expect(mentors).toHaveLength(1);
    expect(mentors[0].programmes).toEqual(["معسكر a", "معسكر b"]);
  });

  it("keeps a bootcamp with no mentor out of the directory", () => {
    expect(uniqueMentors([row("a", null)])).toEqual([]);
  });
});
