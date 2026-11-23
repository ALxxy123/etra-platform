import { describe, expect, it } from "vitest";
import {
  filterBootcampModules,
  lessonVideoStatus,
  matchesVideoFilter,
  type BootcampVideoLesson,
} from "./bootcampVideos";

const MENTOR = { id: "m1", name: "سارة" };
const ADMIN = { id: "a1", name: "الإدارة" };

function lesson(overrides: Partial<BootcampVideoLesson> = {}): BootcampVideoLesson {
  return {
    id: "l1",
    title: "المتغيّرات",
    type: "VIDEO",
    order: 0,
    source: "NONE",
    hasLink: false,
    current: null,
    pending: [],
    ...overrides,
  };
}

const pendingBy = (by: typeof MENTOR, complete = true) => ({
  uploadId: `u-${by.id}`,
  fileName: "شرح.mp4",
  uploadedBy: by,
  byAdmin: by === ADMIN,
  complete,
  processingStatus: complete ? "READY" : "UPLOADING",
  processingProgress: null,
});

describe("lessonVideoStatus", () => {
  it("درس فيديو بلا مقطع", () => {
    expect(lessonVideoStatus(lesson())).toMatchObject({ tone: "gray", label: "بلا مقطع" });
  });

  it("درس نصّي لا يُوصف بأنه بلا مقطع", () => {
    expect(lessonVideoStatus(lesson({ type: "TEXT" })).label).toBe("نص");
  });

  it("يذكر أن المقطع الحالي رفعته الإدارة", () => {
    const status = lessonVideoStatus(
      lesson({
        source: "UPLOAD",
        current: { uploadId: "u", fileName: "a.mp4", uploadedBy: ADMIN, byAdmin: true },
      }),
    );
    expect(status).toMatchObject({ tone: "success", label: "مرفوع من الإدارة" });
    expect(status.detail).toContain("رفعه الإدارة");
  });

  it("رفعة الأدمن الجارية تسبق مقطع المرشد المنتظر", () => {
    const status = lessonVideoStatus(
      lesson({ pending: [pendingBy(MENTOR), pendingBy(ADMIN, false)] }),
    );
    expect(status).toMatchObject({ tone: "brand", label: "رفعتك لم تكتمل" });
  });

  it("ينبّه لمقطع المرشد المكتمل الذي ينتظر المراجعة", () => {
    expect(lessonVideoStatus(lesson({ pending: [pendingBy(MENTOR)] }))).toMatchObject({
      tone: "warning",
      detail: "«شرح.mp4» — سارة",
    });
  });

  it("رفعة المرشد التي لم تكتمل لا تُعرض كأنها تنتظر المراجعة", () => {
    const l = lesson({ source: "LINK", pending: [pendingBy(MENTOR, false)] });
    expect(lessonVideoStatus(l).label).toBe("رابط خارجي");
    expect(matchesVideoFilter(l, "review")).toBe(false);
  });
});

describe("filterBootcampModules", () => {
  const modules = [
    {
      id: "m1",
      title: "الأسبوع الأول",
      order: 0,
      lessons: [
        lesson({ id: "a" }),
        lesson({ id: "b", source: "UPLOAD" }),
        lesson({ id: "c", type: "TEXT" }),
      ],
    },
    { id: "m2", title: "الأسبوع الثاني", order: 1, lessons: [lesson({ id: "d", source: "LINK" })] },
  ];

  it("«بلا مقطع» يُبقي دروس الفيديو الناقصة ويخفي الوحدات الخالية", () => {
    const result = filterBootcampModules(modules, "missing");
    expect(result.map((m) => m.id)).toEqual(["m1"]);
    expect(result[0]!.lessons.map((l) => l.id)).toEqual(["a"]);
  });

  it("«كل الدروس» يُبقي كل شيء", () => {
    expect(filterBootcampModules(modules, "all")).toHaveLength(2);
  });
});
