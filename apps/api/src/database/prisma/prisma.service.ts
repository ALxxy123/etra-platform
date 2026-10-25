import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { databaseConnection, databasePoolMax } from '../database-tls';

/**
 * PrismaService — نقطة الوصول الوحيدة لقاعدة البيانات.
 * يُحقن في الـ repositories فقط (Dependency Inversion).
 *
 * Prisma 7: لم يعد يتصل عبر `datasource.url`، بل عبر driver adapter.
 * نستخدم PrismaPg (يعتمد على pg) ونمرّر connection string من البيئة.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      omit: {
        enrollment: {
          certificatePendingPdf: true,
          certificatePendingUploadedById: true,
        },
      },
      adapter: new PrismaPg({
        ...databaseConnection(
          process.env.DATABASE_URL,
          process.env.DATABASE_CA_CERT,
        ),
        max: databasePoolMax(process.env.DATABASE_POOL_MAX),
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Prisma connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Prisma disconnected');
  }
}
