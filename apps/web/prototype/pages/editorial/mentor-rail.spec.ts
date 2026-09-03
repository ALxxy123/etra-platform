import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MentorRail, type EditorialMentor } from "./MentorRail";

const mentors: EditorialMentor[] = [
  {
    id: "m-1",
    fullName: "سارة الغامدي",
    avatarUrl: null,
    bio: "مهندسة بيانات",
  },
  {
    id: "m-2",
    fullName: "أحمد علي",
    avatarUrl: "/mentors/ahmed.png",
    bio: null,
  },
];

describe("MentorRail", () => {
  it("renders one semantic group and one hidden visual duplicate", () => {
    const markup = renderToStaticMarkup(createElement(MentorRail, { mentors }));

    expect(markup.match(/class="editorial-mentor-card"/g)).toHaveLength(4);
    expect(markup).toContain('data-mentor-copy="source"');
    expect(markup).toContain(
      'data-mentor-copy="duplicate" aria-hidden="true"',
    );
    expect(markup).toContain("--mentor-rail-duration:32s");
  });

  it("centers one mentor without creating a duplicate", () => {
    const markup = renderToStaticMarkup(
      createElement(MentorRail, { mentors: mentors.slice(0, 1) }),
    );

    expect(markup.match(/class="editorial-mentor-card"/g)).toHaveLength(1);
    expect(markup).toContain("editorial-mentors__viewport--static");
    expect(markup).not.toContain('data-mentor-copy="duplicate"');
  });
});
