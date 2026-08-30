import "reflect-metadata";
import { ROLES } from "@etra/constants";
import { describe, expect, it } from "vitest";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { CoursesController } from "../courses/courses.controller";
import { StorageController } from "./storage.controller";

/**
 * أدوار رفع صورة المنتج **تتبع أدوار تعديل الدورة**.
 *
 * كان الرفع محصوراً بالأدمن بينما `POST /courses` و`PATCH /courses/:id`
 * يسمحان للمرشد. فيفتح المرشد نموذج الدورة — وفيه رافع الغلاف نفسه — فيصطدم
 * بـ٤٠٣ تظهر له رسالة صلاحية عامة داخل صندوق الرافع بلا تفسير.
 *
 * والدور لا يوسّع الخطر: الرفع محميّ بقائمة أنواع مسموحة (بلا SVG ولا HTML)،
 * وبنوع محتوى مُوقَّع، وبإعادة تحقّق `HEAD` بعد الرفع تحذف ما لا يطابق.
 */
describe("StorageController product image ticket", () => {
  const rolesOf = (handler: unknown) =>
    Reflect.getMetadata(ROLES_KEY, handler as object) as string[];

  it("matches the roles allowed to edit a course", () => {
    const courseRoles = rolesOf(CoursesController.prototype.update);

    expect(rolesOf(StorageController.prototype.productImageUpload)).toEqual(
      courseRoles,
    );
    expect(rolesOf(StorageController.prototype.productImageFinalize)).toEqual(
      courseRoles,
    );
  });

  it("never opens the ticket to students", () => {
    for (const handler of [
      StorageController.prototype.productImageUpload,
      StorageController.prototype.productImageFinalize,
    ]) {
      expect(rolesOf(handler)).toContain(ROLES.ADMIN);
      expect(rolesOf(handler)).not.toContain(ROLES.STUDENT);
    }
  });
});
