import { describe, expect, it } from "vitest";
import {
  ADMIN_NAV_GROUPS,
  MENTOR_NAV_GROUPS,
  STUDENT_NAV_GROUPS,
  filterNavByFeatures,
} from "./config";
import {
  activeAdminPath,
  activeWorkspacePath,
  filterAdminNavigation,
  workspaceCrumbs,
} from "./adminNavigationModel";

describe("admin navigation", () => {
  it("selects performance without also selecting bootcamps", () => {
    expect(
      activeAdminPath("/admin/bootcamps/performance", ADMIN_NAV_GROUPS),
    ).toBe("/admin/bootcamps/performance");
    expect(
      activeAdminPath(
        "/admin/bootcamps/123/certificate-template",
        ADMIN_NAV_GROUPS,
      ),
    ).toBe("/admin/bootcamps");
    expect(activeAdminPath("/admin", ADMIN_NAV_GROUPS)).toBe("/admin");
    expect(activeAdminPath("/administrator", ADMIN_NAV_GROUPS)).toBeUndefined();
  });
  it("keeps every route and can find a page or a group", () => {
    expect(filterAdminNavigation(ADMIN_NAV_GROUPS, "  ")).toEqual(
      ADMIN_NAV_GROUPS,
    );
    expect(
      filterAdminNavigation(ADMIN_NAV_GROUPS, "التوثيق")
        .flatMap((g) => g.items)
        .map((i) => i.to),
    ).toEqual(["/admin/student-verification"]);
    expect(
      filterAdminNavigation(ADMIN_NAV_GROUPS, "المالية")[0]?.items,
    ).toEqual(ADMIN_NAV_GROUPS[1]?.items);
    expect(filterAdminNavigation(ADMIN_NAV_GROUPS, "غير موجود")).toEqual([]);
  });
});

describe("عناصر الميزات خلف مفتاح إيقاف", () => {
  it("كتالوج الإرشاد يختفي والمفتاح مطفأ، ومجموعته معه", () => {
    const off = filterNavByFeatures(ADMIN_NAV_GROUPS, {});
    expect(
      off.flatMap((g) => g.items).some((i) => i.to === "/admin/guidance"),
    ).toBe(false);
    expect(off.some((g) => g.title.startsWith("إرشاد إترا"))).toBe(false);
  });

  it("مجموعة التجهيز تتبع ترتيب خطوات «ابدأ هنا» وكل عنصر بأيقونة مختلفة", () => {
    const setup = ADMIN_NAV_GROUPS.find((g) => g.title === "إرشاد إترا: التجهيز")!;
    expect(setup.items.slice(0, 5).map((i) => i.to)).toEqual([
      "/admin/guidance/overview", "/admin/guidance", "/admin/guidance/packages", "/admin/guidance/mentors", "/admin/guidance/access",
    ]);
    const guidance = ADMIN_NAV_GROUPS.filter((g) => g.title.startsWith("إرشاد إترا")).flatMap((g) => g.items);
    expect(new Set(guidance.map((i) => i.to)).size).toBe(guidance.length);
    expect(new Set(guidance.map((i) => i.icon)).size).toBe(guidance.length);
    expect(guidance).toHaveLength(16);
  });

  it("ويظهر حين يكون متاحاً", () => {
    const on = filterNavByFeatures(ADMIN_NAV_GROUPS, { guidance: true });
    expect(
      on.flatMap((g) => g.items).some((i) => i.to === "/admin/guidance"),
    ).toBe(true);
  });

  it("لا يمسّ العناصر بلا ميزة", () => {
    const count = (groups: typeof ADMIN_NAV_GROUPS) => groups.flatMap((g) => g.items).length;
    const gatedCount = ADMIN_NAV_GROUPS.flatMap((g) => g.items).filter((item) => item.feature).length;
    expect(count(filterNavByFeatures(ADMIN_NAV_GROUPS, {}))).toBe(count(ADMIN_NAV_GROUPS) - gatedCount);
  });

  it('gates mentoring navigation for both admin and mentor', () => {
    for (const groups of [ADMIN_NAV_GROUPS, MENTOR_NAV_GROUPS]) {
      const off = filterNavByFeatures(groups, {}).flatMap(g => g.items);
      expect(off.some(item => item.to.includes('/guidance'))).toBe(false);
    }
    expect(filterNavByFeatures(ADMIN_NAV_GROUPS, { guidance: true }).flatMap(g => g.items).map(item => item.to)).toEqual(expect.arrayContaining(['/admin/guidance/mentors', '/admin/guidance/matching']));
    expect(filterNavByFeatures(MENTOR_NAV_GROUPS, { guidance: true }).flatMap(g => g.items).map(item => item.to)).toContain('/mentor/guidance/students');
  });

  it("محافظ الطلاب لا تظهر إلا بصلاحية الخادم المستقلة", () => {
    const paths = (enabled: { studentWallet?: boolean; adminWallet?: boolean }) => filterNavByFeatures(ADMIN_NAV_GROUPS, enabled).flatMap(group => group.items).map(item => item.to);
    expect(paths({ studentWallet: true })).not.toContain('/admin/wallet');
    expect(paths({ adminWallet: true })).toContain('/admin/wallet');
  });
});

describe("mentor workspace navigation", () => {
  it("keeps wallet access independent of guidance and lab authoring flags", () => {
    const studentPaths = filterNavByFeatures(STUDENT_NAV_GROUPS, { guidance: false, studentWallet: true })
      .flatMap((group) => group.items).map((item) => item.to);
    expect(studentPaths).toContain("/student/wallet");
    expect(studentPaths).not.toContain("/student/guidance/labs");
    const adminPaths = filterNavByFeatures(ADMIN_NAV_GROUPS, { guidance: true, adminWallet: false })
      .flatMap((group) => group.items).map((item) => item.to);
    expect(adminPaths).toContain("/admin/guidance");
    expect(adminPaths).not.toContain("/admin/wallet");
  });
  it("hides cached lab authoring access when guidance is switched off", () => {
    const items = filterNavByFeatures(MENTOR_NAV_GROUPS, {
      guidance: false,
      guidanceLabs: true,
      networkLabs: true,
    }).flatMap((group) => group.items);
    expect(items.some((item) => item.to.includes("/guidance"))).toBe(false);
  });
  it("shows general labs only for an assigned guidance author", () => {
    const visible = (features: Parameters<typeof filterNavByFeatures>[1]) =>
      filterNavByFeatures(MENTOR_NAV_GROUPS, features)
        .flatMap((g) => g.items)
        .some((i) => i.to === "/mentor/guidance/labs");
    expect(visible({ guidance: true })).toBe(false);
    expect(visible({ guidance: true, guidanceLabs: true })).toBe(true);
  });
  it("shows lab authoring only for an assigned network mentor", () => {
    const path = "/mentor/network-labs";
    const visible = (features: Parameters<typeof filterNavByFeatures>[1]) =>
      filterNavByFeatures(MENTOR_NAV_GROUPS, features)
        .flatMap((g) => g.items)
        .some((i) => i.to === path);
    expect(visible({ guidance: true })).toBe(false);
    expect(visible({ guidance: true, networkLabs: false })).toBe(false);
    expect(visible({ guidance: true, networkLabs: true })).toBe(true);
    expect(visible({ guidance: false, networkLabs: true })).toBe(true);
  });
  it("keeps the guidance simulator studio behind the guidance switch and its own assignment", () => {
    const path = "/mentor/guidance/network-labs";
    const visible = (features: Parameters<typeof filterNavByFeatures>[1]) =>
      filterNavByFeatures(MENTOR_NAV_GROUPS, features)
        .flatMap((g) => g.items)
        .some((i) => i.to === path);
    expect(visible({ guidance: true, networkLabs: true })).toBe(false);
    expect(visible({ guidance: false, networkStudio: true })).toBe(false);
    expect(visible({ guidance: true, networkStudio: true })).toBe(true);
  });
  it("shows students the Cisco lab only when a lab is available to them", () => {
    const visible = (features: Parameters<typeof filterNavByFeatures>[1]) =>
      filterNavByFeatures(STUDENT_NAV_GROUPS, features)
        .flatMap((g) => g.items)
        .some((i) => i.to === "/student/network-labs");
    expect(visible({})).toBe(false);
    expect(visible({ networkLabs: true })).toBe(true);
  });
  it("highlights the deepest mentor section and builds the page trail", () => {
    expect(activeWorkspacePath("/mentor", MENTOR_NAV_GROUPS, "/mentor")).toBe(
      "/mentor",
    );
    expect(
      activeWorkspacePath("/mentor/students/abc", MENTOR_NAV_GROUPS, "/mentor"),
    ).toBe("/mentor/students");
    expect(workspaceCrumbs("/mentor", MENTOR_NAV_GROUPS, "/mentor")).toEqual([
      { label: "الرئيسية" },
    ]);
    expect(
      workspaceCrumbs("/mentor/students/abc", MENTOR_NAV_GROUPS, "/mentor"),
    ).toEqual([
      { label: "طلابي", to: "/mentor/students" },
      { label: "التفاصيل" },
    ]);
    expect(
      workspaceCrumbs(
        "/mentor/preview/courses/1",
        MENTOR_NAV_GROUPS,
        "/mentor",
      ),
    ).toEqual([{ label: "التفاصيل" }]);
  });
  it("keeps the wallet with earnings, not sessions", () => {
    const group = MENTOR_NAV_GROUPS.find((g) =>
      g.items.some((i) => i.to === "/mentor/wallet"),
    );
    expect(group?.title).toBe("الحساب والأرباح");
    expect(
      filterAdminNavigation(MENTOR_NAV_GROUPS, "محفظ")
        .flatMap((g) => g.items)
        .map((i) => i.to),
    ).toEqual(["/mentor/wallet"]);
  });
});
