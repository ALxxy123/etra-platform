import { describe, expect, it } from "vitest";
import {
  hasWorkspaceAccess,
  hasMentorReviewAccess,
  labEnrollmentWhere,
  workspaceEntitlement,
  type LabEnrollment,
} from "./workspace-access";

const now = new Date("2026-10-26T12:00:00Z");
const enrollment = (overrides: Partial<LabEnrollment> = {}): LabEnrollment => ({
  id: "enrollment",
  userId: "student",
  trackId: "track",
  status: "ACTIVE",
  startsAt: new Date("2026-10-01T00:00:00Z"),
  endsAt: new Date("2026-11-01T00:00:00Z"),
  cancelledAt: null,
  entitlementSnapshot: [{ key: "labs.workspace_access", value: 1 }],
  ...overrides,
});

describe("R1 workspace entitlement and expiry", () => {
  it("requires the sold workspace right, not an ACTIVE status or compute credits alone", () => {
    expect(hasWorkspaceAccess(enrollment(), now)).toBe(true);
    expect(
      hasWorkspaceAccess(enrollment({ entitlementSnapshot: [] }), now),
    ).toBe(false);
    expect(
      hasWorkspaceAccess(
        enrollment({
          entitlementSnapshot: [{ key: "labs.credit_limit", value: 600 }],
        }),
        now,
      ),
    ).toBe(false);
  });
  it.each([
    "PAUSED",
    "CANCELLED",
    "DIAGNOSIS",
    "PENDING_MATCH",
    "PENDING_PAYMENT",
  ] as const)("denies %s even with post-access days", (status) => {
    expect(
      hasWorkspaceAccess(
        enrollment({
          status,
          entitlementSnapshot: [
            { key: "labs.workspace_access", value: 1 },
            { key: "labs.post_access_days", value: 30 },
          ],
        }),
        now,
      ),
    ).toBe(false);
  });
  it("denies refunded/cancelled enrollments and activation without start/end", () => {
    expect(hasWorkspaceAccess(enrollment({ cancelledAt: now }), now)).toBe(
      false,
    );
    expect(hasWorkspaceAccess(enrollment({ startsAt: null }), now)).toBe(false);
    expect(hasWorkspaceAccess(enrollment({ endsAt: null }), now)).toBe(false);
    expect(
      hasWorkspaceAccess(
        enrollment({ startsAt: new Date("2026-10-27T00:00:00Z") }),
        now,
      ),
    ).toBe(false);
  });
  it.each(["ACTIVE", "COMPLETED", "EXPIRED"] as const)(
    "honors a bounded grace window for %s without reviving mentor services",
    (status) => {
      const endsAt = new Date("2026-10-01T12:00:00Z");
      const row = enrollment({
        status,
        endsAt,
        entitlementSnapshot: [
          { key: "labs.workspace_access", value: 1 },
          { key: "labs.post_access_days", value: 30 },
        ],
      });
      expect(hasWorkspaceAccess(row, now)).toBe(true);
      expect(hasWorkspaceAccess(row, new Date("2026-10-31T12:00:00Z"))).toBe(
        false,
      );
      expect(
        hasWorkspaceAccess(
          {
            ...row,
            entitlementSnapshot: [{ key: "labs.workspace_access", value: 1 }],
          },
          now,
        ),
      ).toBe(false);
    },
  );
  it("fails closed for malformed, duplicate, fractional or over-limit grants", () => {
    expect(
      workspaceEntitlement(
        [
          { key: "labs.workspace_access", value: 1 },
          { key: "labs.workspace_access", value: 0 },
        ],
        "labs.workspace_access",
      ),
    ).toBe(0);
    expect(
      workspaceEntitlement(
        [{ key: "labs.workspace_access", value: "1" }],
        "labs.workspace_access",
      ),
    ).toBe(0);
    expect(
      workspaceEntitlement(
        [{ key: "labs.workspace_access", value: 0.5 }],
        "labs.workspace_access",
      ),
    ).toBe(0);
    expect(
      hasWorkspaceAccess(
        enrollment({
          status: "EXPIRED",
          entitlementSnapshot: [
            { key: "labs.workspace_access", value: 1 },
            { key: "labs.post_access_days", value: 91 },
          ],
        }),
        now,
      ),
    ).toBe(false);
  });
  it("requires an active programme term for new mentor reviews even when grace practice is available", () => {
    expect(hasMentorReviewAccess(enrollment(), now)).toBe(true);
    for (const status of ["ACTIVE", "COMPLETED", "EXPIRED"] as const) {
      const row = enrollment({
        status,
        endsAt: new Date("2026-10-25T12:00:00Z"),
        entitlementSnapshot: [
          { key: "labs.workspace_access", value: 1 },
          { key: "labs.post_access_days", value: 30 },
        ],
      });
      expect(hasWorkspaceAccess(row, now)).toBe(true);
      expect(hasMentorReviewAccess(row, now)).toBe(false);
    }
    expect(hasMentorReviewAccess(enrollment({ endsAt: now }), now)).toBe(false);
    expect(hasMentorReviewAccess(enrollment({ status: "PAUSED" }), now)).toBe(
      false,
    );
    expect(hasMentorReviewAccess(enrollment({ cancelledAt: now }), now)).toBe(
      false,
    );
  });
  it("binds an attempt to its original owner, track and enrollment", () => {
    expect(labEnrollmentWhere("student", "track", "original")).toEqual(
      expect.objectContaining({
        id: "original",
        userId: "student",
        trackId: "track",
        cancelledAt: null,
      }),
    );
  });
});
