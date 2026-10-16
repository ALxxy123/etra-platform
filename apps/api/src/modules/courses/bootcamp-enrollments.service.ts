import { BadRequestException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { isActiveEnrollment } from "../enrollments/enrollment-active";

@Injectable()
export class BootcampEnrollmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: { q?: string; courseId?: string; page?: string }) {
    const page = Number(query.page ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      throw new BadRequestException("رقم الصفحة غير صالح");
    }
    const q = query.q?.trim() ?? "";
    if (q.length > 200) throw new BadRequestException("نص البحث طويل جداً");
    const where: Prisma.EnrollmentWhereInput = {
      deletedAt: null,
      student: {
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      ...(query.courseId ? { courseId: query.courseId } : {}),
    };
    // Include historical registrations, with access shown separately from status.
    const [items, total, courses] = await this.prisma.$transaction([
      this.prisma.enrollment.findMany({
        where,
        skip: (page - 1) * 50,
        take: 50,
        orderBy: [{ enrolledAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          status: true,
          enrolledAt: true,
          expiresAt: true,
          student: { select: { id: true, fullName: true, email: true } },
          course: { select: { id: true, title: true, deletedAt: true } },
        },
      }),
      this.prisma.enrollment.count({ where }),
      this.prisma.course.findMany({
        where: {
          enrollments: {
            some: { deletedAt: null, student: { deletedAt: null } },
          },
        },
        select: { id: true, title: true },
        orderBy: [{ title: "asc" }, { id: "asc" }],
      }),
    ]);
    const now = new Date();
    return {
      items: items.map((item) => ({
        ...item,
        hasAccess: !item.course.deletedAt && isActiveEnrollment(item, now),
        accessExpired: !!item.expiresAt && item.expiresAt <= now,
      })),
      total,
      page,
      pageSize: 50,
      courses,
    };
  }
}
