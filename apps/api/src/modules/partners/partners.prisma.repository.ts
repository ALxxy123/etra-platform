import { Injectable } from '@nestjs/common';
import type { Partner, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  IPartnersRepository,
  PartnerWithUsage,
  PublicPartnerListItem,
} from './partners.repository';

@Injectable()
export class PrismaPartnersRepository implements IPartnersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listAll(): Promise<PartnerWithUsage[]> {
    const rows = await this.prisma.partner.findMany({
      // المؤرشف في الآخر: القائمة أداة عمل يومية، والأرشيف مرجع.
      orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { name: 'asc' }],
      include: {
        _count: {
          select: { courses: { where: { course: { deletedAt: null } } } },
        },
      },
    });
    return rows.map(({ _count, ...partner }) => ({
      ...partner,
      bootcampCount: _count.courses,
    }));
  }

  async listPublished(): Promise<PublicPartnerListItem[]> {
    const rows = await this.prisma.partner.findMany({
      where: { publishedAt: { not: null }, archivedAt: null },
      orderBy: [{ publishedAt: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        logoUrl: true,
        websiteUrl: true,
        bio: true,
        _count: {
          select: {
            // العدد المعروض للزائر يعدّ ما يستطيع فتحه: المنشور غير المحذوف.
            courses: { where: { course: { status: 'PUBLISHED', deletedAt: null } } },
          },
        },
      },
    });
    return rows.map(({ _count, ...partner }) => ({
      ...partner,
      bootcampCount: _count.courses,
    }));
  }

  findById(id: string): Promise<Partner | null> {
    return this.prisma.partner.findUnique({ where: { id } });
  }

  findBySlug(slug: string): Promise<Partner | null> {
    return this.prisma.partner.findUnique({ where: { slug } });
  }

  create(data: Prisma.PartnerCreateInput): Promise<Partner> {
    return this.prisma.partner.create({ data });
  }

  update(id: string, data: Prisma.PartnerUpdateInput): Promise<Partner> {
    return this.prisma.partner.update({ where: { id }, data });
  }
}
