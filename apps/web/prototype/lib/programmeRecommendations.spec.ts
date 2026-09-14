import { describe, expect, it } from "vitest";
import type { Bootcamp } from "./bootcamps";
import {
  hasKnownDuration,
  recommendProgrammes,
  topicSuggestions,
} from "./programmeRecommendations";

function bootcamp(
  title: string,
  options: {
    open?: boolean;
    level?: string;
    minutes?: number;
    description?: string;
  } = {},
): Bootcamp {
  return {
    state: "UPCOMING",
    enrollmentOpen: options.open ?? true,
    closedReason: options.open === false ? "ENROLLMENT_CLOSED" : null,
    seatsLeft: 10,
    seatsTaken: 0,
    refundable: true,
    mentor: null,
    discordUrl: null,
    course: {
      id: title,
      title,
      slug: title,
      shortDescription: options.description ?? null,
      description: null,
      thumbnailUrl: null,
      price: 0,
      compareAtPrice: null,
      isFree: true,
      level: options.level ?? "BEGINNER",
      durationMinutes: options.minutes ?? 480,
      startsAt: null,
      endsAt: null,
      seats: 10,
    },
  };
}

describe("recommendProgrammes", () => {
  const preferences = {
    goal: "تحليل البيانات",
    level: "BEGINNER",
    duration: "SHORT" as const,
  };

  it("ranks stronger catalogue evidence first and explains the match", () => {
    const results = recommendProgrammes(
      [
        bootcamp("مدخل إلى البيانات", { description: "تعلّم التحليل" }),
        bootcamp("تحليل البيانات للمبتدئين"),
      ],
      preferences,
    );

    expect(results.map((result) => result.bootcamp.course.title)).toEqual([
      "تحليل البيانات للمبتدئين",
      "مدخل إلى البيانات",
    ]);
    expect(results[0]?.reasons).toContain(
      "مصنّف في الكتالوج لمستوى مبتدئ",
    );
  });

  it("never recommends closed enrolment or the wrong level or duration", () => {
    const results = recommendProgrammes(
      [
        bootcamp("تحليل البيانات المغلق", { open: false }),
        bootcamp("تحليل البيانات المتقدم", { level: "ADVANCED" }),
        bootcamp("تحليل البيانات الطويل", { minutes: 2400 }),
        bootcamp("تحليل البيانات المناسب"),
      ],
      preferences,
    );

    expect(results.map((result) => result.bootcamp.course.title)).toEqual([
      "تحليل البيانات المناسب",
    ]);
  });

  it("returns no phantom match when the goal has no catalogue evidence", () => {
    expect(
      recommendProgrammes([bootcamp("تجربة المستخدم")], preferences),
    ).toEqual([]);
    expect(
      recommendProgrammes([bootcamp("تحليل البيانات")], {
        ...preferences,
        goal: "أريد أن أتعلم في مجال",
      }),
    ).toEqual([]);
  });

  it("matches the Arabic level labels returned by legacy live catalogue data", () => {
    const rows = [
      bootcamp("معسكر تحليل البيانات", { level: "مبتدئ إلى متوسط" }),
    ];

    expect(recommendProgrammes(rows, preferences)).toHaveLength(1);
    expect(
      recommendProgrammes(rows, { ...preferences, level: "INTERMEDIATE" }),
    ).toHaveLength(1);
    expect(
      recommendProgrammes(rows, { ...preferences, level: "ADVANCED" }),
    ).toHaveLength(0);
  });

  it("rejects unknown duration for a duration choice and never fabricates an hour", () => {
    const zero = bootcamp("معسكر تحليل البيانات", { minutes: 0,
    });
    const invalid = bootcamp("تحليل البيانات المتقدم", { minutes: Number.NaN,
    });

    expect(recommendProgrammes([zero, invalid], preferences)).toEqual([]);
    const anyDuration = recommendProgrammes([zero], {
      ...preferences,
      duration: "ANY",
    });
    expect(anyDuration).toHaveLength(1);
    expect(anyDuration[0]?.reasons.join(" ")).not.toContain("ساعة");
  });
});

describe("recommendation reasons", () => {
  it("quotes the learner's own words, not the normalised search tokens", () => {
    const [result] = recommendProgrammes([bootcamp("البنية التحتية للشبكات")], {
      goal: "البنية التحتية",
      level: "BEGINNER",
      duration: "ANY",
    });
    expect(result?.reasons[0]).toBe("يتناول «البنية التحتية»");
  });
});

describe("topicSuggestions", () => {
  it("derives short topics from open bootcamp titles only", () => {
    expect(
      topicSuggestions([
        bootcamp("معسكر إترا لتصميم الشبكات للمؤسسات"),
        bootcamp("معسكر إترا للبنية التحتية والشبكات"),
        bootcamp("معسكر إترا لأدوات الذكاء الاصطناعي", { open: false }),
        bootcamp("تحليل البيانات"),
      ]),
    ).toEqual(["تصميم الشبكات للمؤسسات", "البنية التحتية والشبكات", "تحليل البيانات"]);
  });

  it("every suggestion matches its own bootcamp", () => {
    const rows = [bootcamp("معسكر إترا للتحليل الذكي للبيانات")];
    const [topic] = topicSuggestions(rows);
    expect(
      recommendProgrammes(rows, { goal: topic!, level: "BEGINNER", duration: "ANY" }),
    ).toHaveLength(1);
  });
});

describe("hasKnownDuration", () => {
  it("is false when no open bootcamp records a duration", () => {
    expect(hasKnownDuration([bootcamp("أ", { minutes: 0 }), bootcamp("ب", { minutes: 600, open: false })])).toBe(false);
    expect(hasKnownDuration([bootcamp("أ", { minutes: 480 })])).toBe(true);
  });
});
