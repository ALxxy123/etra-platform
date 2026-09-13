import type { Partner, Prisma } from '@prisma/client';

export const PARTNERS_REPOSITORY = Symbol('PARTNERS_REPOSITORY');

/** الشريك في قائمة الأدمن — ومعه عدد المعسكرات المرتبطة به. */
export type PartnerWithUsage = Partner & { bootcampCount: number };

/** الشريك في القائمة العامة — ما يُعرض للزائر وحده، ومعه معسكراته المنشورة. */
export type PublicPartnerListItem = Pick<
  Partner,
  'id' | 'slug' | 'name' | 'logoUrl' | 'websiteUrl' | 'bio'
> & { bootcampCount: number };

export interface IPartnersRepository {
  listAll(): Promise<PartnerWithUsage[]>;
  /** المنشورون غير المؤرشفين، بترتيب نشرهم — الأقدم شراكةً أولاً. */
  listPublished(): Promise<PublicPartnerListItem[]>;
  findById(id: string): Promise<Partner | null>;
  findBySlug(slug: string): Promise<Partner | null>;
  create(data: Prisma.PartnerCreateInput): Promise<Partner>;
  update(id: string, data: Prisma.PartnerUpdateInput): Promise<Partner>;
}
