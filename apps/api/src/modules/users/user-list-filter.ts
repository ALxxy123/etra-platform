import type { Prisma } from "@prisma/client";
import { ROLES, type Role } from "@etra/constants";

const MAX_SEARCH_LENGTH = 200;
const KNOWN_ROLES = new Set<string>(Object.values(ROLES));

/**
 * شرط قائمة المستخدمين في لوحة الإدارة: دور معروف و/أو بحث بالاسم أو البريد.
 *
 * دورٌ غير معروف يُهمَل بدل تمريره لـPrisma — كان يُمرَّر كما هو فيسقط الطلب
 * بخطأ 500 عند قيمة خاطئة في العنوان.
 */
export function userListWhere(params: {
  role?: string;
  q?: string;
}): Prisma.UserWhereInput | undefined {
  const where: Prisma.UserWhereInput = {};
  if (params.role && KNOWN_ROLES.has(params.role)) {
    where.role = params.role as Role;
  }
  const term = params.q?.trim().slice(0, MAX_SEARCH_LENGTH);
  if (term) {
    where.OR = [
      { fullName: { contains: term, mode: "insensitive" } },
      { email: { contains: term, mode: "insensitive" } },
    ];
  }
  return Object.keys(where).length ? where : undefined;
}
