import "reflect-metadata";
import { ROLES } from "@etra/constants";
import { describe, expect, it } from "vitest";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { StorageController } from "./storage.controller";

describe("StorageController product image ticket", () => {
  it("is admin-only", () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      StorageController.prototype.productImageUpload,
    );
    expect(roles).toEqual([ROLES.ADMIN]);
  });

  it("keeps finalization admin-only", () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      StorageController.prototype.productImageFinalize,
    );
    expect(roles).toEqual([ROLES.ADMIN]);
  });
});
