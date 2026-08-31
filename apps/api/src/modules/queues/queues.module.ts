import { BullModule } from '@nestjs/bullmq';
import { DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QUEUES } from '@etra/constants';

/**
 * تسجيل BullMQ + الطوابير — فقط عند REDIS_ENABLED=true.
 * محلياً (بدون Redis) لا يُسجَّل أي اتصال إطلاقاً، فلا أخطاء ECONNREFUSED.
 */
@Module({})
export class QueuesModule {
  static forRoot(): DynamicModule {
    const enabled = process.env.REDIS_ENABLED === 'true';

    if (!enabled) {
      // وحدة فارغة — لا BullMQ ولا اتصال Redis
      return { module: QueuesModule, global: true };
    }

    return {
      module: QueuesModule,
      global: true,
      imports: [
        BullModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (config: ConfigService) => {
            const url = new URL(
              config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
            );
            return {
              connection: {
                host: url.hostname,
                port: Number(url.port || 6379),
                username: url.username || undefined,
                password: url.password || undefined,
                maxRetriesPerRequest: null,
              },
            };
          },
        }),
        BullModule.registerQueue(
          { name: QUEUES.EMAIL },
          { name: QUEUES.CERTIFICATE },
          { name: QUEUES.PAYMENT },
          { name: QUEUES.BADGE },
        ),
      ],
      exports: [BullModule],
    };
  }
}
