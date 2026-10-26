import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { databaseConnection, databasePoolMax } from '../database-tls';
import { poolLimits, TRANSACTION_DEFAULTS } from '../pool-config';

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
    const limits = poolLimits();
    // Keep the platform pool/timeouts; accept the lab pilot alias only as a fallback.
    const max = process.env.DB_POOL_MAX?.trim()
      ? limits.max
      : (databasePoolMax(process.env.DATABASE_POOL_MAX) ?? limits.max);
    super({
      omit: {
        enrollment: {
          certificatePendingPdf: true,
          certificatePendingUploadedById: true,
        },
      },
      transactionOptions: { ...TRANSACTION_DEFAULTS },
      adapter: new PrismaPg({
        ...databaseConnection(
          process.env.DATABASE_URL,
          process.env.DATABASE_CA_CERT,
        ),
        ...limits,
        max,
        // يظهر في pg_stat_activity فيُعرف مصدر كل اتصال.
        application_name: 'etra-api',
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
