import { describe, expect, it } from "vitest";
import { isActiveEnrollment, activeEnrollmentWhere } from "./enrollment-active";

describe("active enrollment boundary", () => {
  const now = new Date("2026-09-05T12:00:00Z");
  it.each(["ACTIVE", "COMPLETED"])(
    "accepts %s only before expiry",
    (status) => {
      expect(
        isActiveEnrollment(
          { status, expiresAt: new Date(now.getTime() + 1) },
          now,
        ),
      ).toBe(true);
      expect(isActiveEnrollment({ status, expiresAt: now }, now)).toBe(false);
      expect(
        isActiveEnrollment(
          { status, expiresAt: new Date(now.getTime() - 1) },
          now,
        ),
      ).toBe(false);
      expect(isActiveEnrollment({ status, expiresAt: null }, now)).toBe(true);
    },
  );
  it("rejects cancelled and deleted access", () => {
    expect(isActiveEnrollment({ status: "CANCELLED" }, now)).toBe(false);
    expect(isActiveEnrollment({ status: "ACTIVE", deletedAt: now }, now)).toBe(
      false,
    );
    expect(isActiveEnrollment(null, now)).toBe(false);
  });
  it("uses the same strict expiry boundary in database queries", () => {
    expect(activeEnrollmentWhere(now)).toMatchObject({
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    });
  });
});
