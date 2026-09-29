import { describe, expect, it } from "vitest";
import { ADMIN_NAV_GROUPS } from "./config";
import { activeAdminPath, filterAdminNavigation } from "./adminNavigationModel";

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
