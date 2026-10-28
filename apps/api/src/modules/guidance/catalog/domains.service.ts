import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateGuidanceDomainInput, UpdateGuidanceDomainInput } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';

/** Editable product taxonomy; the legacy family remains a compatibility field. */
@Injectable()
export class GuidanceDomainsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.guidanceDomain.findMany({ orderBy: { name: 'asc' } });
  }

  async create(input: CreateGuidanceDomainInput, actorId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const domain = await tx.guidanceDomain.create({ data: input });
        await tx.guidanceAudit.create({ data: { actorId, action: 'catalog.domain.create', entityType: 'domain', entityId: domain.id, metadata: input } });
        return domain;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('يوجد مجال بهذا المعرّف');
      throw error;
    }
  }

  async update(id: string, input: UpdateGuidanceDomainInput, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM guidance_domains WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('المجال غير موجود');
      const domain = await tx.guidanceDomain.update({ where: { id }, data: input });
      await tx.guidanceAudit.create({ data: { actorId, action: 'catalog.domain.update', entityType: 'domain', entityId: id, metadata: input } });
      return domain;
    });
  }

  async archive(id: string, reason: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM guidance_domains WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('المجال غير موجود');
      if (await tx.guidanceTrack.count({ where: { domainId: id, deletedAt: null } })) throw new ConflictException('انقل المسارات القائمة إلى مجال آخر قبل أرشفته');
      const domain = await tx.guidanceDomain.update({ where: { id }, data: { archivedAt: new Date() } });
      await tx.guidanceAudit.create({ data: { actorId, action: 'catalog.domain.archive', entityType: 'domain', entityId: id, reason } });
      return domain;
    });
  }
}
