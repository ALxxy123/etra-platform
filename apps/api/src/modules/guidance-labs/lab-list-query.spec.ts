import { describe, it, expect } from "vitest";
import { labListQuery, listWindow, pageOf } from "./lab-list-query";
import { assertLabPilot } from "./lab-pilot";
describe("bounded lab pagination", () => {
  it("validates and bounds every untrusted query field", () => {
    for (const q of [
      { page: "0" },
      { pageSize: "500" },
      { family: "NETWORKS" },
      { status: "passed" },
      { role: "ADMIN" },
      { page: "1.2" },
    ])
      expect(() => labListQuery(q)).toThrow();
  });
  it("preserves legacy list contracts and opts into deterministic pages", () => {
    expect(listWindow({}, 50)).toEqual({ size: 50, page: 1, skip: 0 });
    expect(
      listWindow(labListQuery({ paged: "1", page: "3", pageSize: "15" }), 50),
    ).toEqual({ size: 15, page: 3, skip: 30 });
    expect(pageOf([], 31, 3, 15).totalPages).toBe(3);
  });
  it("pilot access is server enforced and fails closed on invalid configuration", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(() => assertLabPilot(id, id)).not.toThrow();
    expect(() => assertLabPilot("another", id)).toThrow("تجربة محدودة");
    expect(() => assertLabPilot(id, "*")).toThrow("غير صالح");
  });
});
