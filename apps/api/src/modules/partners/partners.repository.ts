import type { Partner, Prisma } from '@prisma/client';

export const PARTNERS_REPOSITORY = Symbol('PARTNERS_REPOSITORY');

/** الشريك في قائمة الأدمن — ومعه عدد المعسكرات المرتبطة به. */
export type PartnerWithUsage = Partner & { bootcampCount: number };

export interface IPartnersRepository {
  listAll(): Promise<PartnerWithUsage[]>;
  findById(id: string): Promise<Partner | null>;
  findBySlug(slug: string): Promise<Partner | null>;
  create(data: Prisma.PartnerCreateInput): Promise<Partner>;
  update(id: string, data: Prisma.PartnerUpdateInput): Promise<Partner>;
}
