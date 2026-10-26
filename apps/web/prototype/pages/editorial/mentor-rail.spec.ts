import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MentorRail, splitMentorBio, type EditorialMentor } from "./MentorRail";
import { FEATURED_MENTORS } from "./featuredMentors";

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
    avatarUrl: "/mentors/ahmed.webp",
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

describe("splitMentorBio", () => {
  it("separates the role from the focus areas without rewording either", () => {
    expect(splitMentorBio("محلل بيانات | Python، SQL، Power BI، Excel.")).toEqual({
      role: "محلل بيانات",
      focus: ["Python", "SQL", "Power BI", "Excel"],
    });
  });

  it("keeps a bio without a separator as one role and never invents chips", () => {
    expect(splitMentorBio("مهندسة بيانات")).toEqual({ role: "مهندسة بيانات", focus: [] });
    expect(splitMentorBio(null)).toEqual({ role: null, focus: [] });
    expect(splitMentorBio("   ")).toEqual({ role: null, focus: [] });
  });

  it("gives every featured mentor a role", () => {
    for (const mentor of FEATURED_MENTORS) {
      expect(splitMentorBio(mentor.bio).role, mentor.fullName).toBeTruthy();
    }
  });
});
