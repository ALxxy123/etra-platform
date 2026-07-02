import type { Prisma, User } from '@prisma/client';

/** رمز الحقن (DI token) للـ repository */
export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

/**
 * عقد الوصول لبيانات المستخدمين (abstraction).
 * الـ services تعتمد على هذا العقد لا على Prisma مباشرة (Dependency Inversion).
 */
export interface IUsersRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: Prisma.UserCreateInput): Promise<User>;
  update(id: string, data: Prisma.UserUpdateInput): Promise<User>;
  softDelete(id: string): Promise<User>;
  list(params: {
    skip: number;
    take: number;
    where?: Prisma.UserWhereInput;
    orderBy?: Prisma.UserOrderByWithRelationInput;
  }): Promise<[User[], number]>;
}
