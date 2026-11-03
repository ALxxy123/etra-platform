import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma/prisma.module';
import { CranlS3VideoStore } from '../storage/cranl-s3.store';
import { VIDEO_OBJECT_STORE } from '../storage/video-object-store';
import {
  VideoWorkerService,
  WORKER_SETTINGS,
  workerSettings,
} from './video-worker.service';

/**
 * وحدة العامل وحدها — لا HTTP ولا مسارات ولا جدولة الـAPI ولا مفاتيح الدفع.
 *
 * لذلك لا تمرّ بـ`validateEnv` الكامل: العامل يحتاج `DATABASE_URL` و`VIDEO_S3_*`
 * فقط، ومطالبته بمفاتيح StreamPay والبريد تعني نسخ أسرارٍ لا يستعملها إلى
 * حاوية إضافية.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    { provide: VIDEO_OBJECT_STORE, useFactory: () => new CranlS3VideoStore(process.env) },
    {
      provide: WORKER_SETTINGS,
      useFactory: () => workerSettings(process.env, process.env.npm_package_version ?? 'unknown'),
    },
    VideoWorkerService,
  ],
})
export class VideoWorkerModule {}
