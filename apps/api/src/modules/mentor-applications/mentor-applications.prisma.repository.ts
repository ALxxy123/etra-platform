import { Injectable } from '@nestjs/common';
import type { MentorApplication, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  IMentorApplicationsRepository,
  MentorApplicationRow,
} from './mentor-applications.repository';

const REVIEWER = { select: { id: true, fullName: true } } as const;

@Injectable()
export class PrismaMentorApplicationsRepository
  implements IMentorApplicationsRepository
{
  constructor(private readonly prisma: PrismaService) {}

  list(status?: string): Promise<MentorApplicationRow[]> {
    return this.prisma.mentorApplication.findMany({
      where: status ? { status: status as never } : {},
      // المعلَّق أولاً — هو وحده ما ينتظر قراراً، ثم الأحدث فالأقدم.
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: { reviewedBy: REVIEWER },
    });
  }

  findById(id: string): Promise<MentorApplicationRow | null> {
    return this.prisma.mentorApplication.findUnique({
      where: { id },
      include: { reviewedBy: REVIEWER },
    });
  }

  findPendingByEmail(email: string): Promise<MentorApplication | null> {
    return this.prisma.mentorApplication.findFirst({
      where: { email, status: 'PENDING' },
    });
  }

  create(
    data: Prisma.MentorApplicationCreateInput,
  ): Promise<MentorApplication> {
    return this.prisma.mentorApplication.create({ data });
  }

  update(
    id: string,
    data: Prisma.MentorApplicationUpdateInput,
  ): Promise<MentorApplication> {
    return this.prisma.mentorApplication.update({ where: { id }, data });
  }
}
