import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { Reflector } from "@nestjs/core";
import { RolesGuard } from "../../common/guards/roles.guard";
import { SupportController } from "./support.controller";

describe("requester endpoint permissions", () => {
  for (const method of [
    "requesterProfile",
    "requesterSection",
    "staff",
  ] as const) {
    it(`${method} is restricted to admins, including for the ticket owner`, () => {
      const guard = new RolesGuard(new Reflector());
      const context = (role?: string) => ({
        getHandler: () => SupportController.prototype[method],
        getClass: () => SupportController,
        switchToHttp: () => ({
          getRequest: () => ({
            user: role ? { id: "owner", role } : undefined,
          }),
        }),
      });
      expect(guard.canActivate(context("ADMIN") as never)).toBe(true);
      for (const role of [
        undefined,
        "STUDENT",
        "MENTOR",
        "AMBASSADOR",
        "FINANCE",
      ]) {
        expect(() => guard.canActivate(context(role) as never)).toThrow();
      }
    });
  }
});
