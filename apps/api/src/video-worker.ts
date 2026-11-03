/**
 * نقطة دخول عامل ترميز المقاطع: `node apps/api/dist/video-worker.js`.
 *
 * عملية مستقلة عن `main.js`: لا تفتح منفذاً ولا تخدم طلبات، تسحب الرفعات
 * من طابور PostgreSQL وترمّزها بـFFmpeg ثم ترفع HLS إلى CranL Storage.
 * تُنشر تطبيقاً منفصلاً (CranL worker) بـ`Dockerfile.video-worker` في جذر المستودع.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { VideoWorkerModule } from './modules/lesson-videos/processing/video-worker.module';
import { VideoWorkerService } from './modules/lesson-videos/processing/video-worker.service';

async function bootstrap(): Promise<void> {
  if (!process.env.npm_package_version) {
    try {
      const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
        version?: string;
      };
      process.env.npm_package_version = pkg.version;
    } catch {
      /* الإصدار للنبض فقط */
    }
  }
  const app = await NestFactory.createApplicationContext(VideoWorkerModule, {
    bufferLogs: false,
  });
  app.enableShutdownHooks();
  await app.get(VideoWorkerService).start();
}

bootstrap().catch((error: unknown) => {
  new Logger('VideoWorker').error(
    `تعذّر إقلاع عامل الترميز: ${(error as Error)?.message ?? String(error)}`,
  );
  process.exit(1);
});
