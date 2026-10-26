import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { FAMILIES } from "@etra/guidance-labs";
const schema = z
  .object({
    paged: z.enum(["1", "0"]).optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(),
    pageSize: z.coerce.number().int().min(1).max(50).optional(),
    q: z.string().trim().max(100).optional(),
    family: z.enum([...FAMILIES, "all"]).optional(),
    status: z
      .enum(["all", "draft", "submitted", "reviewed", "changes_requested"])
      .optional(),
    archived: z.enum(["active", "archived", "all"]).optional(),
    enrollmentId: z.string().uuid().optional(),
  })
  .strict();
export type LabListQuery = z.infer<typeof schema>;
export function labListQuery(raw: unknown): LabListQuery {
  const p = schema.safeParse(raw);
  if (!p.success)
    throw new BadRequestException("مرشحات أو أرقام صفحات غير صالحة");
  return p.data;
}
export function listWindow(q: LabListQuery, legacy: number) {
  const size = q.paged === "1" ? (q.pageSize ?? 20) : legacy,
    page = q.paged === "1" ? (q.page ?? 1) : 1;
  return { size, page, skip: (page - 1) * size };
}
export function pageOf<T>(
  items: T[],
  total: number,
  page: number,
  size: number,
) {
  return {
    items,
    total,
    page,
    pageSize: size,
    totalPages: Math.ceil(total / size),
  };
}
