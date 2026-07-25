import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { IUsersRepository } from './users.repository';

/** تنفيذ الـ repository باستخدام Prisma */
@Injectable()
export class PrismaUsersRepository implements IUsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findFirst({ where: { id, deletedAt: null } });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
    });
  }

  create(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return this.prisma.user.update({ where: { id }, data });
  }

  /**
   * حذف ناعم. البريد يحمل قيد تفرّد على مستوى القاعدة، فلو تركناه كما هو بقي
   * العنوان محجوزاً للأبد ولم يستطع صاحبه التسجيل من جديد. نُلحق به وسم حذف
   * ليتحرّر العنوان الأصلي مع بقائه مقروءاً في السجل (نسخة الفاتورة تحتفظ
   * ببريد المشتري وقت الشراء مستقلاً، فلا يتأثر الأثر الضريبي).
   */
  async softDelete(id: string): Promise<User> {
    const current = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: { email: true },
    });
    return this.prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: 'INACTIVE',
        email: `${current.email}#deleted-${Date.now()}`,
      },
    });
  }

  async list(params: {
    skip: number;
    take: number;
    where?: Prisma.UserWhereInput;
    orderBy?: Prisma.UserOrderByWithRelationInput;
  }): Promise<[User[], number]> {
    const where: Prisma.UserWhereInput = { deletedAt: null, ...params.where };
    return this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: params.orderBy ?? { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);
  }
}
