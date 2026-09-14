import { describe, expect, it } from "vitest";
import { userListWhere } from "./user-list-filter";

describe("userListWhere", () => {
  it("returns no filter when neither role nor search is given", () => {
    expect(userListWhere({})).toBeUndefined();
    expect(userListWhere({ role: "", q: "   " })).toBeUndefined();
  });

  it("filters by a known role", () => {
    expect(userListWhere({ role: "MENTOR" })).toEqual({ role: "MENTOR" });
  });

  it("ignores an unknown role instead of passing it to Prisma", () => {
    expect(userListWhere({ role: "SUPERUSER" })).toBeUndefined();
  });

  it("searches name or email case-insensitively, trimmed", () => {
    expect(userListWhere({ q: "  Joury " })).toEqual({
      OR: [
        { fullName: { contains: "Joury", mode: "insensitive" } },
        { email: { contains: "Joury", mode: "insensitive" } },
      ],
    });
  });

  it("combines role and search", () => {
    expect(userListWhere({ role: "STUDENT", q: "gmail" })).toEqual({
      role: "STUDENT",
      OR: [
        { fullName: { contains: "gmail", mode: "insensitive" } },
        { email: { contains: "gmail", mode: "insensitive" } },
      ],
    });
  });

  it("caps the search term length", () => {
    const where = userListWhere({ q: "a".repeat(500) });
    expect(where?.OR?.[0]).toEqual({
      fullName: { contains: "a".repeat(200), mode: "insensitive" },
    });
  });
});
