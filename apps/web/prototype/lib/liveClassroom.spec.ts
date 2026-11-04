import { describe, expect, it } from "vitest";
import { classroomConnectionLabel } from "./liveClassroom";

describe("Classroom connection feedback", () => {
  it.each(["reconnecting", "signalReconnecting"])(
    "announces SDK %s recovery states",
    (state) => {
      expect(classroomConnectionLabel(state)).toContain("جارٍ إعادة الاتصال");
    },
  );
  it("distinguishes connecting, connected and disconnected", () => {
    expect(classroomConnectionLabel("connecting")).toBe("جارٍ الاتصال…");
    expect(classroomConnectionLabel("connected")).toBe("متصل");
    expect(classroomConnectionLabel("disconnected")).toBe("غير متصل");
  });
});
