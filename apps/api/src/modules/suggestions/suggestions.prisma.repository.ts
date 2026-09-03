import { Injectable } from '@nestjs/common';
import type { Prisma, Suggestion } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  ISuggestionsRepository,
  SuggestionPage,
  SuggestionRow,
} from './suggestions.repository';

const ROW_INCLUDE = {
  user: { select: { id: true, fullName: true, email: true } },
  reviewedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.SuggestionInclude;

@Injectable()
export class PrismaSuggestionsRepository implements ISuggestionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: Prisma.SuggestionCreateInput): Promise<Suggestion> {
    return this.prisma.suggestion.create({ data });
  }

  findById(id: string): Promise<SuggestionRow | null> {
    return this.prisma.suggestion.findUnique({
      where: { id },
      include: ROW_INCLUDE,
    });
  }

  async list(query: {
    page: number;
    pageSize: number;
    status?: string;
  }): Promise<SuggestionPage> {
    const where: Prisma.SuggestionWhereInput = query.status
      ? { status: query.status as never }
      : {};

    const [items, total] = await this.prisma.$transaction([
      this.prisma.suggestion.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: ROW_INCLUDE,
      }),
      this.prisma.suggestion.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  update(
    id: string,
    data: Prisma.SuggestionUpdateInput,
  ): Promise<SuggestionRow> {
    return this.prisma.suggestion.update({
      where: { id },
      data,
      include: ROW_INCLUDE,
    });
  }

  async countByStatus(): Promise<Record<string, number>> {
    const grouped = await this.prisma.suggestion.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return Object.fromEntries(
      grouped.map((row) => [row.status, row._count._all]),
    );
  }

  findRecentDuplicate(args: {
    message: string;
    userId?: string;
    email?: string;
    since: Date;
  }): Promise<Suggestion | null> {
    /*
     * الزائر المجهول لا مُميِّز له سوى نصّه — ومطابقة النصّ وحدها كافية هنا:
     * اقتراحان بنفس الحروف خلال دقائق هما إرسال مكرَّر، لا رأيان.
     */
    const identity: Prisma.SuggestionWhereInput = args.userId
      ? { userId: args.userId }
      : args.email
        ? { email: args.email }
        : {};

    return this.prisma.suggestion.findFirst({
      where: {
        ...identity,
        message: args.message,
        createdAt: { gte: args.since },
      },
    });
  }
}
